import { Hono } from "hono";
import { writeAudit } from "../lib/audit";
import { first, run } from "../lib/db";
import { newId, nowIso } from "../lib/ids";
import type { AppUser } from "../lib/types";
import { requireRole } from "../middleware/rbac";

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };

const importer = new Hono<AppEnv>();

const SOURCES = new Set(["zalo_oa", "facebook", "website", "referral", "other"]);
const STAGES = new Set(["lead", "consult_quote", "deposit", "documents", "operation", "flight", "complete"]);

importer.post("/csv", requireRole("admin", "sales"), async (c) => {
  const user = c.get("user");
  const form = await c.req.formData();
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return c.json({ ok: false, error: "Thiếu file CSV (trường file)" }, 400);
  }
  const text = await file.text();
  const rows = parseCsv(text);
  if (!rows.length) return c.json({ ok: false, error: "CSV không có dòng dữ liệu" }, 400);

  const results: Array<Record<string, unknown>> = [];
  const now = nowIso();
  let createdCustomers = 0;
  let createdPets = 0;
  let createdCases = 0;

  for (const [index, row] of rows.entries()) {
    const line = index + 2;
    const fullName = cell(row, "ho_ten_khach", "full_name");
    if (!fullName) {
      results.push({ line, ok: false, error: "Thiếu ho_ten_khach" });
      continue;
    }
    const phone = emptyToNull(cell(row, "dien_thoai", "phone"));
    const email = emptyToNull(cell(row, "email", "email_khach"));
    let customer = await findCustomer(c.env.DB, phone, email);
    if (!customer) {
      const source = cell(row, "nguon", "source") || "other";
      if (!SOURCES.has(source)) {
        results.push({ line, ok: false, error: `nguon không hợp lệ: ${source}` });
        continue;
      }
      const ownerEmail = cell(row, "email_nguoi_phu_trach");
      const referrerEmail = cell(row, "email_nguoi_gioi_thieu");
      const owner = ownerEmail
        ? await first<{ id: string }>(c.env.DB, "SELECT id FROM users WHERE lower(email) = lower(?)", ownerEmail)
        : { id: user.id };
      const referrer = referrerEmail
        ? await first<{ id: string }>(c.env.DB, "SELECT id FROM users WHERE lower(email) = lower(?)", referrerEmail)
        : null;
      const id = newId("cus");
      await run(
        c.env.DB,
        `INSERT INTO customers (
          id, full_name, phone, email, source, city, notes, status, owner_user_id, referred_by_user_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'lead', ?, ?, ?, ?)`,
        id,
        fullName,
        phone,
        email,
        source,
        emptyToNull(cell(row, "thanh_pho", "city")),
        emptyToNull(cell(row, "ghi_chu_khach", "notes")),
        owner?.id ?? user.id,
        referrer?.id ?? null,
        now,
        now,
      );
      customer = { id };
      createdCustomers += 1;
    }

    const petName = cell(row, "ten_thu_cung", "pet_name");
    let petId: string | null = null;
    if (petName) {
      const species = cell(row, "loai", "species") || "dog";
      if (!["dog", "cat", "other"].includes(species)) {
        results.push({ line, ok: false, error: `loai phải là dog, cat hoặc other` });
        continue;
      }
      const existingPet = await first<{ id: string }>(
        c.env.DB,
        "SELECT id FROM pets WHERE customer_id = ? AND name = ?",
        customer.id,
        petName,
      );
      if (existingPet) {
        petId = existingPet.id;
      } else {
        petId = newId("pet");
        await run(
          c.env.DB,
          `INSERT INTO pets (
            id, customer_id, name, species, breed, sex, date_of_birth, microchip_number, notes, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          petId,
          customer.id,
          petName,
          species,
          emptyToNull(cell(row, "giong", "breed")),
          emptyToNull(cell(row, "gioi_tinh", "sex")) || "unknown",
          emptyToNull(cell(row, "ngay_sinh", "date_of_birth")),
          emptyToNull(cell(row, "microchip", "microchip_number")),
          null,
          now,
          now,
        );
        createdPets += 1;
      }
    }

    const caseNumber = cell(row, "so_ho_so", "case_number");
    const country = cell(row, "ma_nuoc_den", "destination_country_code");
    if (caseNumber || country) {
      if (!petId || !country) {
        results.push({ line, ok: false, error: "Mở hồ sơ cần ten_thu_cung và ma_nuoc_den" });
        continue;
      }
      const stage = cell(row, "giai_doan", "current_stage") || "lead";
      if (!STAGES.has(stage)) {
        results.push({ line, ok: false, error: `giai_doan không hợp lệ: ${stage}` });
        continue;
      }
      const template = await first<{ id: string; country_code: string }>(
        c.env.DB,
        "SELECT id, country_code FROM destination_templates WHERE upper(country_code) = upper(?) AND is_active = 1 ORDER BY id LIMIT 1",
        country,
      );
      if (!template) {
        results.push({ line, ok: false, error: `Không tìm thấy mẫu điểm đến cho mã ${country}` });
        continue;
      }
      let finalNumber = caseNumber;
      if (!finalNumber) {
        const year = new Date().getFullYear();
        const prefix = `PV-${year}-`;
        const last = await first<{ case_number: string }>(
          c.env.DB,
          "SELECT case_number FROM cases WHERE case_number LIKE ? ORDER BY case_number DESC LIMIT 1",
          `${prefix}%`,
        );
        const n = last?.case_number ? Number(last.case_number.slice(prefix.length)) + 1 : 1;
        finalNumber = `${prefix}${String(n).padStart(4, "0")}`;
      } else {
        const dup = await first(c.env.DB, "SELECT id FROM cases WHERE case_number = ?", finalNumber);
        if (dup) {
          results.push({ line, ok: false, error: `Số hồ sơ ${finalNumber} đã tồn tại` });
          continue;
        }
      }
      const caseId = newId("case");
      const salesEmail = cell(row, "email_ai_sales");
      const opsEmail = cell(row, "email_ai_ops");
      const sales = salesEmail
        ? await first<{ id: string }>(c.env.DB, "SELECT id FROM users WHERE lower(email) = lower(?)", salesEmail)
        : { id: user.id };
      const ops = opsEmail
        ? await first<{ id: string }>(c.env.DB, "SELECT id FROM users WHERE lower(email) = lower(?)", opsEmail)
        : null;
      const clinicEmail = cell(row, "email_phong_kham");
      const clinic = clinicEmail
        ? await first<{ id: string }>(c.env.DB, "SELECT id FROM users WHERE lower(email) = lower(?)", clinicEmail)
        : null;
      await run(
        c.env.DB,
        `INSERT INTO cases (
          id, case_number, customer_id, pet_id, destination_country_code, destination_template_id,
          service_type, current_stage, stage_status, owner_sales_id, owner_operation_id, travel_date, origin_airport, notes,
          fee_service_vnd, fee_owner_ticket_vnd, fee_pet_space_vnd, quote_amount,
          primary_source, net_service_fee_vnd, ticket_sell_vnd, ticket_net_vnd, ticket_fees_vnd,
          agent_margin_vnd, difficulty_level, clinic_user_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'in_progress', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        caseId,
        finalNumber,
        customer.id,
        petId,
        template.country_code,
        template.id,
        cell(row, "loai_dich_vu", "service_type") || "relocation",
        stage,
        sales?.id ?? user.id,
        ops?.id ?? null,
        emptyToNull(cell(row, "ngay_khoi_hanh", "travel_date")),
        emptyToNull(cell(row, "san_bay_di", "origin_airport")),
        emptyToNull(cell(row, "ghi_chu_ho_so")),
        num(cell(row, "phi_dich_vu_vnd")),
        num(cell(row, "phi_ve_chu_vnd")),
        num(cell(row, "phi_cho_thu_cung_vnd")),
        num(cell(row, "tong_bao_gia_vnd", "quote_amount")),
        emptyToNull(cell(row, "nguon_chinh", "primary_source")),
        num(cell(row, "phi_dv_rong_vnd", "net_service_fee_vnd")),
        num(cell(row, "gia_ban_ve_vnd", "ticket_sell_vnd")),
        num(cell(row, "gia_net_ve_vnd", "ticket_net_vnd")),
        num(cell(row, "phi_xuat_ve_vnd", "ticket_fees_vnd")),
        num(cell(row, "bien_dai_ly_vnd", "agent_margin_vnd")),
        emptyToNull(cell(row, "cap_do_kho", "difficulty_level")),
        clinic?.id ?? null,
        now,
        now,
      );
      createdCases += 1;
      results.push({ line, ok: true, customer_id: customer.id, pet_id: petId, case_id: caseId, case_number: finalNumber });
    } else {
      results.push({ line, ok: true, customer_id: customer.id, pet_id: petId });
    }
  }

  await writeAudit(c.env.DB, {
    user,
    action: "import",
    entityType: "csv",
    entityId: newId("imp"),
    summary: `Nhập CSV: ${createdCustomers} khách, ${createdPets} thú cưng, ${createdCases} hồ sơ`,
    after: { createdCustomers, createdPets, createdCases, rows: rows.length },
    request: c.req.raw,
  });
  return c.json({
    ok: true,
    data: { createdCustomers, createdPets, createdCases, rows: rows.length, results },
  });
});

importer.post("/documents-manifest", requireRole("admin", "document_staff", "sales"), async (c) => {
  const user = c.get("user");
  const body = await c.req.json<{ items?: Array<Record<string, string>> }>();
  const items = body.items || [];
  if (!items.length) return c.json({ ok: false, error: "Thiếu items" }, 400);
  const now = nowIso();
  const results: Array<Record<string, unknown>> = [];
  for (const item of items) {
    const caseNumber = item.case_number || item.so_ho_so;
    const r2Key = item.r2_key;
    const title = item.title || item.tieu_de || item.file_name;
    if (!caseNumber || !r2Key || !title) {
      results.push({ ok: false, error: "Mỗi dòng cần case_number, r2_key, title", item });
      continue;
    }
    const cse = await first<{ id: string; pet_id: string }>(
      c.env.DB,
      "SELECT id, pet_id FROM cases WHERE case_number = ?",
      caseNumber,
    );
    if (!cse) {
      results.push({ ok: false, error: `Không thấy hồ sơ ${caseNumber}` });
      continue;
    }
    const object = await c.env.FILES.head(r2Key);
    if (!object) {
      results.push({ ok: false, error: `Không thấy tệp R2 ${r2Key}` });
      continue;
    }
    const id = newId("doc");
    await run(
      c.env.DB,
      `INSERT INTO documents (
        id, case_id, pet_id, doc_type, title, review_status, r2_key, file_name,
        content_type, file_size_bytes, uploaded_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'uploaded', ?, ?, ?, ?, ?, ?, ?)`,
      id,
      cse.id,
      cse.pet_id,
      item.doc_type || "other",
      title,
      r2Key,
      item.file_name || r2Key.split("/").pop() || title,
      object.httpMetadata?.contentType || "application/octet-stream",
      object.size,
      user.id,
      now,
      now,
    );
    results.push({ ok: true, id, case_id: cse.id, r2_key: r2Key });
  }
  await writeAudit(c.env.DB, {
    user,
    action: "import",
    entityType: "document_manifest",
    entityId: newId("imp"),
    summary: `Đăng ký ${results.filter((r) => r.ok).length} tệp R2`,
    after: { count: results.length },
    request: c.req.raw,
  });
  return c.json({ ok: true, data: results });
});

async function findCustomer(db: D1Database, phone: string | null, email: string | null) {
  if (phone) {
    const row = await first<{ id: string }>(db, "SELECT id FROM customers WHERE phone = ?", phone);
    if (row) return row;
  }
  if (email) {
    return first<{ id: string }>(db, "SELECT id FROM customers WHERE lower(email) = lower(?)", email);
  }
  return null;
}

function cell(row: Record<string, string>, ...keys: string[]): string {
  for (const key of keys) {
    const direct = row[key] ?? row[key.toLowerCase()];
    if (direct && direct.trim()) return direct.trim();
  }
  return "";
}

function emptyToNull(value: string): string | null {
  return value ? value : null;
}

function num(value: string): number | null {
  if (!value) return null;
  const n = Number(String(value).replace(/[.\s]/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

export function parseCsv(text: string): Array<Record<string, string>> {
  const raw = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const lines = raw.split("\n").filter((line) => line.trim().length > 0);
  if (!lines.length) return [];
  const delim = lines[0].includes(";") && !lines[0].includes(",") ? ";" : ",";
  const headers = splitCsvLine(lines[0], delim).map((h) => h.trim().toLowerCase());
  const rows: Array<Record<string, string>> = [];
  for (const line of lines.slice(1)) {
    const cols = splitCsvLine(line, delim);
    const row: Record<string, string> = {};
    headers.forEach((h, i) => {
      row[h] = (cols[i] || "").trim();
    });
    rows.push(row);
  }
  return rows;
}

function splitCsvLine(line: string, delim: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delim && !inQuotes) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

export { importer };
