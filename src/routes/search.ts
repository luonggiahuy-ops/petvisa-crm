import { Hono } from "hono";
import { all } from "../lib/db";
import type { AppUser } from "../lib/types";
import { hasPerm } from "../lib/permissions";
import { referredCustomerIds } from "../lib/scope";
import { CASE_NOT_HIDDEN_SQL } from "../lib/case-hidden";

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };

/** Bỏ dấu tiếng Việt, chữ thường: "Phạm Thị Đào" -> "pham thi dao". */
export function fold(s: unknown): string {
  return String(s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function normPhone(v: unknown): string {
  return String(v ?? "").replace(/\D/g, "").replace(/^84/, "0");
}


const LIMIT = 8;
const SCAN = 5000;

const SPECIES: Record<string, string> = { dog: "Chó", cat: "Mèo", other: "Khác" };
const TICKET_ST: Record<string, string> = { open: "Mới", in_progress: "Đang xử lý", waiting_customer: "Chờ khách", resolved: "Đã xử lý", closed: "Đã đóng" };
const STAGE: Record<string, string> = { lead: "Lead", consult_quote: "Tư vấn / báo giá", deposit: "Đặt cọc", documents: "Hồ sơ", operation: "Vận hành", flight: "Bay", complete: "Hoàn tất" };

type Item = { id: string; kind: string; title: string; subtitle: string; case_id?: string };

export const search = new Hono<AppEnv>();

search.get("/", async (c) => {
  const user = c.get("user");
  const db = c.env.DB;
  const raw = String(c.req.query("q") || "").trim().slice(0, 80);
  const empty = { customers: [], pets: [], cases: [], documents: [], quotes: [], tickets: [] };
  if (raw.length < 2) return c.json({ ok: true, data: { q: raw, groups: empty, total: 0 } });
  const fq = fold(raw);
  const digits = raw.replace(/\D/g, "");
  const phone = normPhone(raw);
  const upper = raw.toUpperCase().replace(/\s+/g, "");
  const allowed = await referredCustomerIds(db, user); // null = không giới hạn; mảng = đối tác chỉ thấy khách mình giới thiệu
  if (allowed && !allowed.length) return c.json({ ok: true, data: { q: raw, groups: empty, total: 0 } });
  const inIds = (col: string) => (allowed ? ` AND ${col} IN (${allowed.map(() => "?").join(",")})` : "");
  const idParams = allowed || [];

  // --- Khách hàng: tên (không dấu), SĐT chuẩn hóa, email
  // PVCB-45: ô chọn nơi lưu tệp (picker=1) không gợi ý ba mẹ đã mất; ô tìm kiếm chung vẫn thấy.
  const pickerOnly = c.req.query("picker") === "1";
  const custRows = await all<{ id: string; full_name: string; phone: string | null; email: string | null; city: string | null }>(
    db,
    `SELECT id, full_name, phone, email, city FROM customers WHERE archived_at IS NULL${pickerOnly ? " AND IFNULL(is_lost, 0) = 0" : ""}${inIds("id")} ORDER BY updated_at DESC LIMIT ${SCAN}`,
    ...idParams,
  );
  let passportIds = new Set<string>();
  if (hasPerm(user, "passports.view") && upper.length >= 4) {
    const psp = await all<{ customer_id: string }>(
      db,
      `SELECT DISTINCT customer_id FROM customer_passports WHERE replace(replace(IFNULL(passport_number,''), ' ', ''), '-', '') LIKE ?${inIds("customer_id")} LIMIT ${SCAN}`,
      `%${upper}%`,
      ...idParams,
    );
    passportIds = new Set(psp.map((r) => r.customer_id));
  }
  const custHit = custRows.filter((r) =>
    fold(r.full_name).includes(fq) ||
    (phone.length >= 4 && normPhone(r.phone).includes(phone)) ||
    (raw.length >= 3 && String(r.email || "").toLowerCase().includes(raw.toLowerCase())) ||
    passportIds.has(r.id),
  );
  const customers: Item[] = custHit.slice(0, LIMIT).map((r) => ({ id: r.id, kind: "customer", title: r.full_name, subtitle: [r.phone, r.email, r.city, passportIds.has(r.id) ? "trùng số hộ chiếu" : ""].filter(Boolean).join(" · ") }));

  // --- Bé: tên (không dấu), microchip
  type PetHitRow = { id: string; name: string; species: string; breed: string | null; microchip_number: string | null; pet_code?: string | null; owner: string | null };
  const petRows = await all<PetHitRow>(
    db,
    `SELECT p.id, p.name, p.species, p.breed, p.microchip_number, p.pet_code, cu.full_name AS owner
     FROM pets p LEFT JOIN customers cu ON cu.id = p.customer_id
     WHERE 1 = 1${allowed ? ` AND EXISTS (SELECT 1 FROM pet_owners po WHERE po.pet_id = p.id AND po.customer_id IN (${allowed.map(() => "?").join(",")}))` : ""}
     ORDER BY p.updated_at DESC LIMIT ${SCAN}`,
    ...idParams,
  ).catch(() => all<PetHitRow>(
    db,
    `SELECT p.id, p.name, p.species, p.breed, p.microchip_number, cu.full_name AS owner
     FROM pets p LEFT JOIN customers cu ON cu.id = p.customer_id
     WHERE 1 = 1${allowed ? ` AND EXISTS (SELECT 1 FROM pet_owners po WHERE po.pet_id = p.id AND po.customer_id IN (${allowed.map(() => "?").join(",")}))` : ""}
     ORDER BY p.updated_at DESC LIMIT ${SCAN}`,
    ...idParams,
  ));
  const petHit = petRows.filter((r) => fold(r.name).includes(fq) || (digits.length >= 4 && String(r.microchip_number || "").includes(digits)) || (fq.length >= 3 && fold(String(r.pet_code || "")).includes(fq)));
  const pets: Item[] = petHit.slice(0, LIMIT).map((r) => ({
    id: r.id, kind: "pet", title: r.name,
    subtitle: [SPECIES[r.species] || r.species, r.breed, r.microchip_number ? `chip ${r.microchip_number}` : (r.pet_code || ""), r.owner ? `ba mẹ: ${r.owner}` : ""].filter(Boolean).join(" · "),
  }));

  // --- Hồ sơ: mã hồ sơ, hoặc hồ sơ của khách / bé vừa khớp
  const custIds = custHit.slice(0, 50).map((r) => r.id);
  const petIds = petHit.slice(0, 50).map((r) => r.id);
  // v1.52: tìm cả theo mã ca cũ (PV-...) đã đổi sang HS...
  const ors = ["UPPER(cs.case_number) LIKE ?", "EXISTS (SELECT 1 FROM case_number_history h WHERE h.case_id = cs.id AND UPPER(h.old_number) LIKE ?)"];
  const params: unknown[] = [`%${upper}%`, `%${upper}%`];
  if (custIds.length) ors.push(`cs.customer_id IN (${custIds.map(() => "?").join(",")})`), params.push(...custIds);
  if (petIds.length) {
    ors.push(`cs.pet_id IN (${petIds.map(() => "?").join(",")})`), params.push(...petIds);
    // v1.52: bé phụ của ca nhiều bé
    ors.push(`EXISTS (SELECT 1 FROM case_pets cpx WHERE cpx.case_id = cs.id AND cpx.removed_at IS NULL AND cpx.pet_id IN (${petIds.map(() => "?").join(",")}))`), params.push(...petIds);
  }
  const caseRows = await all<{ id: string; case_number: string; current_stage: string; travel_date: string | null; pet_name: string; customer_name: string; destination: string | null; is_cancelled: number }>(
    db,
    `SELECT cs.id, cs.case_number, cs.current_stage, cs.travel_date, cs.is_cancelled, p.name AS pet_name, cu.full_name AS customer_name,
            COALESCE(dt.country_name, cs.destination_country_code) AS destination
     FROM cases cs JOIN pets p ON p.id = cs.pet_id JOIN customers cu ON cu.id = cs.customer_id
     LEFT JOIN destination_templates dt ON dt.id = cs.destination_template_id
     WHERE (${ors.join(" OR ")}) AND cs.archived_at IS NULL${pickerOnly ? " AND IFNULL(cu.is_lost, 0) = 0" : ""} AND ${CASE_NOT_HIDDEN_SQL}${inIds("cs.customer_id")}
     ORDER BY CASE WHEN UPPER(cs.case_number) LIKE ? THEN 0 ELSE 1 END, cs.updated_at DESC LIMIT ${LIMIT}`,
    ...params, ...idParams, `%${upper}%`,
  );
  const cases: Item[] = caseRows.map((r) => ({
    id: r.id, kind: "case", title: `${r.case_number} · bé ${r.pet_name}`,
    subtitle: [r.customer_name, r.destination, STAGE[r.current_stage] || r.current_stage, r.travel_date ? `bay ${r.travel_date.slice(0, 10).split("-").reverse().join("/")}` : "", r.is_cancelled ? "đã hủy" : ""].filter(Boolean).join(" · "),
  }));

  // --- Báo giá / hợp đồng (cần quyền xem tiền hoặc lập báo giá)
  let quotes: Item[] = [];
  if (!allowed && (hasPerm(user, "money.view") || hasPerm(user, "quotes.manage")) && upper.length >= 3) {
    const rows = await all<{ id: string; case_id: string; quote_number: string; version: number; status: string; contract_number: string | null; case_number: string; pet_name: string }>(
      db,
      `SELECT q.id, q.case_id, q.quote_number, q.version, q.status, q.contract_number, cs.case_number, p.name AS pet_name
       FROM case_quotes q JOIN cases cs ON cs.id = q.case_id JOIN pets p ON p.id = cs.pet_id
       WHERE UPPER(q.quote_number) LIKE ? OR UPPER(IFNULL(q.contract_number, '')) LIKE ?
       ORDER BY q.created_at DESC LIMIT ${LIMIT}`,
      `%${upper}%`, `%${upper}%`,
    );
    quotes = rows.map((r) => ({
      id: r.id, kind: "quote", case_id: r.case_id,
      title: r.contract_number && r.contract_number.toUpperCase().includes(upper) ? `Hợp đồng ${r.contract_number}` : `Báo giá ${r.quote_number} v${r.version}`,
      subtitle: `${r.case_number} · bé ${r.pet_name}`,
    }));
  }

  // --- Ticket: mã ticket hoặc tiêu đề (không dấu)
  let tickets: Item[] = [];
  if (!allowed && hasPerm(user, "tickets.view")) {
    const rows = await all<{ id: string; ticket_number: string; title: string; status: string; case_number: string | null }>(
      db,
      `SELECT t.id, t.ticket_number, t.title, t.status, cs.case_number FROM tickets t LEFT JOIN cases cs ON cs.id = t.case_id
       ORDER BY t.updated_at DESC LIMIT ${SCAN}`,
    );
    tickets = rows
      .filter((r) => r.ticket_number.toUpperCase().includes(upper) || (fq.length >= 3 && fold(r.title).includes(fq)))
      .slice(0, LIMIT)
      .map((r) => ({ id: r.id, kind: "ticket", title: `${r.ticket_number} · ${r.title}`, subtitle: [r.case_number, TICKET_ST[r.status] || r.status].filter(Boolean).join(" · ") }));
  }

  // --- Giấy tờ (v1.12): tệp / link gắn với ca, bé, khách; tìm theo tên tệp hoặc nhãn (không dấu). Chỉ nhân viên nội bộ.
  let documents: Item[] = [];
  if (!allowed && fq.length >= 2) {
    const docRows = await all<{ id: string; label: string | null; file_name: string | null; case_id: string | null; pet_id: string | null; customer_id: string | null; case_number: string | null; pet_name: string | null; customer_name: string | null }>(
      db,
      `SELECT * FROM (
         SELECT a.id, a.label, a.file_name, a.case_id, COALESCE(a.pet_id, cs.pet_id) AS pet_id, cs.customer_id AS customer_id,
                cs.case_number, p.name AS pet_name, cu.full_name AS customer_name, a.created_at
         FROM attachments a
         LEFT JOIN cases cs ON cs.id = a.case_id
         LEFT JOIN pets p ON p.id = COALESCE(a.pet_id, cs.pet_id)
         LEFT JOIN customers cu ON cu.id = COALESCE(cs.customer_id, p.customer_id)
         WHERE a.deleted_at IS NULL AND (cs.id IS NULL OR (cs.archived_at IS NULL AND ${CASE_NOT_HIDDEN_SQL}))
         UNION ALL
         SELECT ca.id, ca.label, ca.file_name, NULL, NULL, ca.customer_id, NULL, NULL, cu.full_name, ca.created_at
         FROM customer_attachments ca JOIN customers cu ON cu.id = ca.customer_id
         WHERE ca.deleted_at IS NULL AND cu.archived_at IS NULL
       ) ORDER BY created_at DESC LIMIT ${SCAN}`,
    );
    documents = docRows
      .filter((r) => fold(`${r.label || ""} ${r.file_name || ""}`).includes(fq))
      .slice(0, LIMIT)
      .map((r) => {
        const kind = r.case_id ? "doc" : r.pet_id ? "pet" : "customer";
        const id = r.case_id ? r.id : (r.pet_id || r.customer_id || r.id);
        return {
          id, kind, case_id: r.case_id || undefined,
          title: r.label || r.file_name || "Tệp",
          subtitle: ["Giấy tờ", r.case_number, r.pet_name ? `bé ${r.pet_name}` : "", r.customer_name, r.label && r.file_name && r.label !== r.file_name ? r.file_name : ""].filter(Boolean).join(" · "),
        };
      });
  }

  const groups = { customers, pets, cases, documents, quotes, tickets };
  const total = Object.values(groups).reduce((t, g) => t + g.length, 0);
  return c.json({ ok: true, data: { q: raw, groups, total } });
});
