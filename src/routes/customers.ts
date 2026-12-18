import { getAirport } from "../lib/airports";
import { ensurePetCodes } from "../lib/pet-code";
import { Hono } from "hono";
import { writeAudit } from "../lib/audit";
import { all, first, run } from "../lib/db";
import { newId, nowIso } from "../lib/ids";
import type { AppUser } from "../lib/types";
import { assertViewerCanAccess, redactForViewer, referredCustomerIds } from "../lib/scope";
import { hasPerm } from "../lib/permissions";
import { nextFlightDate, presentPassport } from "./passports";
import { hideOwnerTicketSecrets } from "../lib/flights";
import { requireWrite } from "../middleware/rbac";
import { assignCustomer, bulkAssign, checkAssignee } from "../lib/assign";
import { createCaseInternal } from "./cases";
import { findPetDuplicate, normChip, petDuplicateBody } from "../lib/pet-dup";
import { parsePetsJson } from "../lib/pet-line-core";
import { attachPetPhotos } from "./pets";
import { CASE_NOT_HIDDEN_SQL } from "../lib/case-hidden";
import { destMatchParams, destMatchSql, resolveDestFilter } from "../lib/dest-filter";

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };

const customers = new Hono<AppEnv>();
const SOURCES = new Set(["zalo_oa", "facebook", "website", "referral", "other"]);
/** status API gồm 'lost'. Trong D1, 'lost' là is_lost=1; cột status vẫn lead/active/inactive. */
const STATUSES = new Set(["lead", "active", "inactive", "lost"]);
const STORED_STATUSES = new Set(["lead", "active", "inactive"]);
const SORTS: Record<string, string> = {
  updated_at: "c.updated_at",
  created_at: "c.created_at",
  full_name: "c.full_name",
  open_cases: "open_case_count",
};

function customerKindExpr() {
  return `CASE WHEN IFNULL(c.is_lost, 0) = 1 THEN 'lost' WHEN c.status = 'lead' THEN 'lead' ELSE 'customer' END`;
}

export function presentCustomer<T extends Record<string, unknown>>(row: T): T {
  const lost = Number(row.is_lost || 0) === 1;
  const pets = parsePetsJson(row.pets ?? row.pets_json);
  const pj = (v: unknown) => { if (typeof v !== "string" || !v) return null; try { return JSON.parse(v); } catch { return null; } };
  const travelers = (pj(row.travelers_json) || []).filter((x: { n?: string }) => x && x.n);
  const lastCase = pj(row.last_case_json);
  return {
    ...row,
    travelers,
    last_case: lastCase && lastCase.id ? lastCase : null,
    stored_status: row.status,
    status: lost ? "lost" : row.status,
    kind: lost ? "lost" : row.status === "lead" ? "lead" : "customer",
    pets,
  };
}

customers.get("/", async (c) => {
  const kind = c.req.query("kind");
  const status = c.req.query("status");
  const q = c.req.query("q")?.trim();
  const source = c.req.query("source")?.trim();
  const sortKey = SORTS[c.req.query("sort") || "updated_at"] || SORTS.updated_at;
  const dir = c.req.query("dir") === "asc" ? "ASC" : "DESC";
  const clauses: string[] = [];
  const params: unknown[] = [];
  // PVCB-45: ba mẹ đã mất ẩn khỏi danh sách Khách và ô chọn.
  // Tìm lại bằng ô tìm kiếm chung (/api/search). Chi tiết GET /:id vẫn mở được.
  const showLost = c.req.query("include_lost") === "1";
  if (kind === "lead") {
    clauses.push("IFNULL(c.is_lost, 0) = 0 AND c.status = 'lead'");
  } else if (kind === "customer") {
    clauses.push("IFNULL(c.is_lost, 0) = 0 AND c.status IN ('active', 'inactive')");
  } else if (kind === "lost" || status === "lost") {
    // Tab Đã mất đã gỡ; không trả danh sách mất trừ khi include_lost=1 (không dùng trên giao diện).
    if (!showLost) clauses.push("1 = 0");
    else clauses.push("IFNULL(c.is_lost, 0) = 1");
  } else if (status) {
    if (!STORED_STATUSES.has(status) && !STATUSES.has(status)) {
      return c.json({ ok: false, error: "status không hợp lệ" }, 400);
    }
    clauses.push("IFNULL(c.is_lost, 0) = 0 AND c.status = ?");
    params.push(status);
  } else {
    clauses.push("IFNULL(c.is_lost, 0) = 0");
  }
  if (source) {
    if (source === "tally") {
      clauses.push("IFNULL(c.source_detail, '') LIKE 'Tally:%'");
    } else {
      clauses.push("c.source = ?");
      params.push(source);
    }
  }
  // v1.12 màn Khách: lọc theo phụ trách và có ca đang mở.
  const ownerQ = c.req.query("owner")?.trim();
  if (ownerQ === "none") clauses.push("c.owner_user_id IS NULL");
  else if (ownerQ) { clauses.push("c.owner_user_id = ?"); params.push(ownerQ); }
  const openQ = c.req.query("has_open");
  const openExpr = `EXISTS (SELECT 1 FROM cases cs WHERE cs.customer_id = c.id AND cs.current_stage <> 'complete' AND IFNULL(cs.is_cancelled, 0) = 0 AND cs.archived_at IS NULL AND ${CASE_NOT_HIDDEN_SQL})`;
  if (openQ === "1") clauses.push(openExpr);
  else if (openQ === "0") clauses.push(`NOT ${openExpr}`);
  // Khách có ít nhất một ca đi nước đã chọn (kể cả khi ba mẹ còn ca đi nước khác).
  const destinationRaw = (c.req.query("destination_id") || c.req.query("dest") || c.req.query("country") || "").trim();
  const destFilter = destinationRaw ? await resolveDestFilter(c.env.DB, destinationRaw) : null;
  const destSql = destMatchSql("cs");
  if (destFilter) {
    clauses.push(
      `EXISTS (SELECT 1 FROM cases cs WHERE cs.customer_id = c.id AND IFNULL(cs.is_cancelled, 0) = 0 AND ${CASE_NOT_HIDDEN_SQL} AND ${destSql})`,
    );
    params.push(...destMatchParams(destFilter));
  }
  if (q) {
    const like = `%${q}%`;
    const passportQ = q.replace(/[\s-]+/g, "").toUpperCase();
    const passportClause = hasPerm(c.get("user"), "passports.view")
      ? ` OR EXISTS (SELECT 1 FROM customer_passports cp WHERE cp.customer_id = c.id AND replace(replace(IFNULL(cp.passport_number,''), ' ', ''), '-', '') LIKE ?)`
      : "";
    clauses.push(
      `(c.full_name LIKE ? OR IFNULL(c.email,'') LIKE ? OR IFNULL(c.phone,'') LIKE ? OR EXISTS (
         SELECT 1 FROM pet_owners po JOIN pets p ON p.id = po.pet_id
         WHERE po.customer_id = c.id AND p.name LIKE ?
       )${passportClause})`,
    );
    params.push(like, like, like, like);
    if (hasPerm(c.get("user"), "passports.view")) params.push(`%${passportQ}%`);
  }
  const user = c.get("user");
  const allowed = await referredCustomerIds(c.env.DB, user);
  if (allowed) {
    if (!allowed.length) return c.json({ ok: true, data: [], counts: { lead: 0, active: 0, inactive: 0, lost: 0 } });
    clauses.push(`c.id IN (${allowed.map(() => "?").join(",")})`);
    params.push(...allowed);
  }
  // v1.11 Lưu trữ: mặc định ẩn khách đã lưu trữ; archived=1 chỉ xem khách đã lưu trữ.
  const archivedOnly = c.req.query("archived") === "1";
  clauses.push(archivedOnly ? "c.archived_at IS NOT NULL" : "c.archived_at IS NULL");
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  // Thẻ khách hiện cờ của ca đi đúng nước đang lọc, rồi mới tới ca đang mở.
  const leadParams: unknown[] = [];
  const lastCaseOrder = destFilter
    ? `CASE WHEN ${destSql} THEN 1 ELSE 0 END DESC, (cs.current_stage <> 'complete' AND cs.archived_at IS NULL) DESC, cs.created_at DESC`
    : `(cs.current_stage <> 'complete' AND cs.archived_at IS NULL) DESC, cs.created_at DESC`;
  if (destFilter) leadParams.push(...destMatchParams(destFilter));
  const destNameSql = `CASE
              WHEN upper(IFNULL(dt.country_code, '')) IN ('EU', 'XX') OR dt.id = 'dst_other'
                THEN COALESCE((SELECT ap.country FROM airports ap WHERE upper(ap.iata) = upper(cs.destination_airport)), dt.country_name)
              ELSE dt.country_name END`;
  const rows = await all(
    c.env.DB,
    `SELECT c.*, u.full_name AS owner_name,
            ${customerKindExpr()} AS kind,
            r.full_name AS referred_by_name,
            (SELECT pt.name FROM partners pt WHERE pt.id = c.referrer_partner_id) AS referrer_name,
            (SELECT COUNT(*) FROM pet_owners po WHERE po.customer_id = c.id) AS pet_count,
            (SELECT COUNT(*) FROM cases cs WHERE cs.customer_id = c.id AND cs.current_stage <> 'complete' AND IFNULL(cs.is_cancelled, 0) = 0 AND cs.archived_at IS NULL AND ${CASE_NOT_HIDDEN_SQL}) AS open_case_count,
            (SELECT GROUP_CONCAT(p.name, ', ') FROM pet_owners po JOIN pets p ON p.id = po.pet_id WHERE po.customer_id = c.id) AS pet_names,
            (SELECT json_group_array(json_object('name', x.name, 'species', IFNULL(x.species, '')))
              FROM (SELECT p.name, p.species FROM pet_owners po JOIN pets p ON p.id = po.pet_id
                    WHERE po.customer_id = c.id ORDER BY p.created_at, p.name) x) AS pets_json,
            (SELECT GROUP_CONCAT(DISTINCT ${destNameSql}) FROM cases cs LEFT JOIN destination_templates dt ON dt.id = cs.destination_template_id
              WHERE cs.customer_id = c.id AND IFNULL(cs.is_cancelled, 0) = 0 AND ${CASE_NOT_HIDDEN_SQL}) AS destination_names,
            CASE WHEN IFNULL(c.source_detail, '') LIKE 'Tally:%' THEN 1 ELSE 0 END AS from_tally,
            (SELECT json_group_array(json_object('n', cp.full_name, 'r', CASE WHEN IFNULL(cp.is_proxy, 0) = 1 THEN 'proxy' ELSE 'companion' END))
               FROM customer_passports cp WHERE cp.customer_id = c.id AND cp.traveler_role = 'companion') AS travelers_json,
            (SELECT json_object('id', cs.id, 'no', cs.case_number, 'kind', IFNULL(cs.case_kind, 'export'), 'stage', cs.current_stage,
                    'open', CASE WHEN cs.current_stage <> 'complete' AND cs.archived_at IS NULL THEN 1 ELSE 0 END,
                    'dest', ${destNameSql},
                    'dcode', CASE WHEN IFNULL(cs.destination_country_code, '') NOT IN ('', 'XX') THEN cs.destination_country_code ELSE dt.country_code END,
                    'dap', (SELECT ap.country_code FROM airports ap WHERE upper(ap.iata) = upper(cs.destination_airport)),
                    'oap', (SELECT ap.country_code FROM airports ap WHERE upper(ap.iata) = upper(cs.origin_airport)))
               FROM cases cs LEFT JOIN destination_templates dt ON dt.id = cs.destination_template_id
              WHERE cs.customer_id = c.id AND IFNULL(cs.is_cancelled, 0) = 0 AND ${CASE_NOT_HIDDEN_SQL}
              ORDER BY ${lastCaseOrder} LIMIT 1) AS last_case_json
     FROM customers c
     LEFT JOIN users u ON u.id = c.owner_user_id
     LEFT JOIN users r ON r.id = c.referred_by_user_id
     ${where}
     ORDER BY ${sortKey} ${dir}
     LIMIT 200`,
    ...leadParams,
    ...params,
  );
  const countWhereParts: string[] = ["c.archived_at IS NULL"];
  const countParams: unknown[] = [];
  if (allowed) {
    countWhereParts.push(`c.id IN (${allowed.map(() => "?").join(",")})`);
    countParams.push(...allowed);
  }
  const countWhere = countWhereParts.length ? `WHERE ${countWhereParts.join(" AND ")}` : "";
  const countRows = await all<{ k: string; n: number }>(
    c.env.DB,
    `SELECT CASE WHEN IFNULL(c.is_lost, 0) = 1 THEN 'lost' ELSE c.status END AS k, COUNT(*) AS n
     FROM customers c ${countWhere} GROUP BY k`,
    ...countParams,
  );
  const counts = { lead: 0, active: 0, inactive: 0, lost: 0 };
  for (const r of countRows) {
    if (r.k in counts) counts[r.k as keyof typeof counts] = Number(r.n);
  }
  const archRow = await first<{ n: number }>(
    c.env.DB,
    `SELECT COUNT(*) AS n FROM customers c WHERE c.archived_at IS NOT NULL${allowed ? ` AND c.id IN (${allowed.map(() => "?").join(",")})` : ""}`,
    ...(allowed || []),
  );
  const presented = (rows as Record<string, unknown>[]).map((r) => presentCustomer(r));
  // v1.55: thẻ khách hiện từng bé (bấm vào mở bé) với mã bé: chip (4 số cuối) hoặc mã tạm.
  const cids = presented.map((r) => String(r.id));
  type PetMini = { customer_id: string; id: string; name: string; species: string | null; microchip_number: string | null; pet_code: string | null };
  const petRows: PetMini[] = [];
  for (let i = 0; i < cids.length; i += 80) {
    const chunk = cids.slice(i, i + 80);
    const sql = (code: string) => `SELECT po.customer_id, p.id, p.name, p.species, p.sex, p.microchip_number${code}
       FROM pet_owners po JOIN pets p ON p.id = po.pet_id WHERE po.customer_id IN (${chunk.map(() => "?").join(",")}) ORDER BY p.created_at`;
    petRows.push(...await all<PetMini>(c.env.DB, sql(", p.pet_code"), ...chunk).catch(() => all<PetMini>(c.env.DB, sql(", NULL AS pet_code"), ...chunk)));
  }
  for (const r of presented) {
    r.pets = petRows.filter((p) => p.customer_id === r.id).map(({ customer_id: _c, ...p }) => p);
  }
  await attachPetPhotos(c.env.DB, presented.flatMap((r) => (r.pets as Record<string, unknown>[]) || [])); // v1.56
  return c.json({ ok: true, data: redactForViewer(presented, user), counts, archived_count: archRow?.n ?? 0 });
});

customers.get("/duplicates", requireWrite, async (c) => {
  const rows = await findDuplicates(c.env.DB, c.req.query("phone"), c.req.query("email"), c.req.query("exclude_id"));
  return c.json({ ok: true, data: rows });
});

customers.get("/:id", async (c) => {
  await ensurePetCodes(c.env.DB); // v1.54
  const id = c.req.param("id");
  const user = c.get("user");
  const [allowed, row] = await Promise.all([
    referredCustomerIds(c.env.DB, user),
    first(
      c.env.DB,
      `SELECT c.*, u.full_name AS owner_name,
              ${customerKindExpr()} AS kind,
              r.full_name AS referred_by_name,
              (SELECT pt.name FROM partners pt WHERE pt.id = c.referrer_partner_id) AS referrer_name,
              (SELECT pt.phone FROM partners pt WHERE pt.id = c.referrer_partner_id) AS referrer_phone
       FROM customers c
       LEFT JOIN users u ON u.id = c.owner_user_id
       LEFT JOIN users r ON r.id = c.referred_by_user_id
       WHERE c.id = ?`,
      id,
    ),
  ]);
  if (!row) return c.json({ ok: false, error: "Không tìm thấy khách hàng" }, 404);
  try {
    assertViewerCanAccess(id, allowed);
  } catch (err) {
    return c.json({ ok: false, error: (err as Error).message }, 404);
  }
  const [pets, cases, flightDate, passportsRaw, flightsRaw] = await Promise.all([
    all(
      c.env.DB,
      `SELECT p.*, po.relation, po.is_primary,
              (SELECT GROUP_CONCAT(cu.full_name, ', ') FROM pet_owners po2 JOIN customers cu ON cu.id = po2.customer_id
                WHERE po2.pet_id = p.id AND po2.customer_id <> ?) AS other_owners
       FROM pet_owners po JOIN pets p ON p.id = po.pet_id
       WHERE po.customer_id = ? ORDER BY p.name`,
      id,
      id,
    ),
    all(
      c.env.DB,
      `SELECT cs.*, cs.current_stage AS stage, (CASE WHEN dt.id = 'dst_other' THEN COALESCE((SELECT ap.country FROM airports ap WHERE ap.iata = cs.destination_airport), dt.country_name) ELSE dt.country_name END) AS destination_name, p.name AS pet_name,
              (SELECT GROUP_CONCAT(DISTINCT cp.travel_mode) FROM case_pets cp WHERE cp.case_id = cs.id AND cp.removed_at IS NULL) AS pet_travel_modes
       FROM cases cs
       LEFT JOIN destination_templates dt ON dt.id = cs.destination_template_id
       JOIN pets p ON p.id = cs.pet_id
       WHERE cs.customer_id = ? AND ${CASE_NOT_HIDDEN_SQL}
       ORDER BY cs.created_at DESC`,
      id,
    ),
    nextFlightDate(c.env.DB, id),
    all<Record<string, unknown>>(
      c.env.DB,
      `SELECT * FROM customer_passports WHERE customer_id = ? ORDER BY CASE traveler_role WHEN 'primary' THEN 0 ELSE 1 END, created_at`,
      id,
    ),
    hasPerm(user, "flights.view")
      ? all<Record<string, unknown>>(
          c.env.DB,
          `SELECT fs.*, cs.case_number, cs.case_number AS case_label, p.name AS pet_name
           FROM flight_segments fs
           JOIN cases cs ON cs.id = fs.case_id
           JOIN pets p ON p.id = cs.pet_id
           WHERE cs.customer_id = ? AND IFNULL(cs.is_cancelled, 0) = 0
           ORDER BY fs.depart_date, fs.seq, fs.created_at`,
          id,
        )
      : Promise.resolve([] as Record<string, unknown>[]),
  ]);
  const passports = passportsRaw.map((r) => presentPassport(r, user, flightDate));
  const flights = (flightsRaw || []).map((s) => hideOwnerTicketSecrets(s, user));
  // v1.54: sơ đồ cây Khách → Ca → Bé: mỗi ca kèm danh sách bé (bé chính + bé phụ).
  const cpRows = await all<{ case_id: string; pet_id: string; role: string }>(
    c.env.DB,
    `SELECT cp.case_id, cp.pet_id, cp.role FROM case_pets cp JOIN cases cs ON cs.id = cp.case_id
      WHERE cs.customer_id = ? AND cp.removed_at IS NULL ORDER BY CASE cp.role WHEN 'primary' THEN 0 ELSE 1 END, cp.created_at`,
    id,
  ).catch(() => [] as { case_id: string; pet_id: string; role: string }[]);
  for (const cs of cases as Record<string, unknown>[]) {
    const ids = cpRows.filter((x) => x.case_id === cs.id).map((x) => x.pet_id);
    cs.pet_ids = ids.length ? ids : (cs.pet_id ? [cs.pet_id] : []);
  }
  /* v1.89: hàng ảnh tròn các bé: ảnh đại diện + giấy tờ của bé trong các ca đang mở (đã có / tổng) */
  const petRecs = pets as Record<string, unknown>[];
  const [, petDocs] = await Promise.all([
    attachPetPhotos(c.env.DB, petRecs).catch(() => {}),
    all<{ pet_id: string; total: number; done: number }>(
      c.env.DB,
      `SELECT k.pet_id, COUNT(*) AS total, SUM(CASE WHEN k.status IN ('received', 'verified', 'not_applicable') THEN 1 ELSE 0 END) AS done
         FROM case_checklist_items k JOIN cases cs ON cs.id = k.case_id
        WHERE cs.customer_id = ? AND cs.current_stage <> 'complete' AND IFNULL(cs.is_cancelled, 0) = 0 AND cs.archived_at IS NULL
          AND IFNULL(k.pet_hidden, 0) = 0 AND IFNULL(k.kind_hidden, 0) = 0 AND IFNULL(k.tpl_hidden, 0) = 0 AND k.pet_id IS NOT NULL
        GROUP BY k.pet_id`,
      id,
    ).catch(() => [] as { pet_id: string; total: number; done: number }[]),
  ]);
  const docMap = new Map(petDocs.map((d) => [d.pet_id, d]));
  for (const p of petRecs) {
    const d = docMap.get(String(p.id));
    p.docs_total = d ? Number(d.total || 0) : null;
    p.docs_done = d ? Number(d.done || 0) : null;
  }
  // v1.59: giấy tờ từng bé theo từng ca (biểu tượng chip / tiêm / xét nghiệm… trên sơ đồ cây)
  const caseIds = (cases as Record<string, unknown>[]).map((x) => String(x.id)).slice(0, 60);
  if (caseIds.length) {
    const items = await all<{ id: string; case_id: string; pet_id: string | null; item_key: string; status: string; label: string; due_days_before_flight: number | null }>(
      c.env.DB,
      `SELECT id, case_id, pet_id, item_key, status, label, due_days_before_flight,
         (SELECT COUNT(*) FROM attachments a WHERE a.checklist_item_id = case_checklist_items.id AND a.deleted_at IS NULL) AS f FROM case_checklist_items
       WHERE case_id IN (${caseIds.map(() => "?").join(",")}) AND IFNULL(pet_hidden, 0) = 0 AND IFNULL(kind_hidden, 0) = 0
         AND IFNULL(tpl_hidden, 0) = 0 AND IFNULL(species_hidden, 0) = 0 AND IFNULL(rule_hidden, 0) = 0
       ORDER BY sort_order`,
      ...caseIds,
    ).catch(() => []);
    for (const cs of cases as Record<string, unknown>[]) {
      cs.req_items = items.filter((x) => x.case_id === cs.id).map((x) => ({ i: x.id, k: String(x.item_key || "").split("__")[0], p: x.pet_id || null, s: x.status, l: x.label, d: x.due_days_before_flight ?? null, f: Number((x as { f?: number }).f || 0) }));
    }
  }
  return c.json({ ok: true, data: redactForViewer({ ...presentCustomer(row as Record<string, unknown>), pets, cases, passports, flights, next_flight_date: flightDate }, user) });
});

export function normPhone(v: unknown): string {
  return String(v ?? "").replace(/\D/g, "").replace(/^84/, "0");
}

export async function findDuplicates(db: D1Database, phone: unknown, email: unknown, excludeId?: string) {
  const p = normPhone(phone);
  const e = String(email ?? "").trim().toLowerCase();
  if (!p && !e) return [];
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (p.length >= 8) {
    // So sánh theo chữ số: bỏ khoảng trắng, dấu chấm, +84.
    clauses.push(
      "(CASE WHEN substr(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(IFNULL(phone,''),' ',''),'.',''),'-',''),'+',''),'(',''),1,2) = '84' THEN '0' || substr(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(IFNULL(phone,''),' ',''),'.',''),'-',''),'+',''),'(',''),3) ELSE REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(IFNULL(phone,''),' ',''),'.',''),'-',''),'+',''),'(','') END) = ?",
    );
    params.push(p);
  }
  if (e) {
    clauses.push("lower(IFNULL(email,'')) = ?");
    params.push(e);
  }
  if (!clauses.length) return [];
  const rows = await all<Record<string, unknown>>(
    db,
    `SELECT id, full_name, phone, email, status, city, created_at FROM customers WHERE (${clauses.join(" OR ")}) LIMIT 10`,
    ...params,
  );
  return rows.filter((r) => r.id !== excludeId);
}

const RELATIONS = new Set(["primary", "co_owner", "receiver", "other"]);
const SPECIES = new Set(["dog", "cat", "other"]);

/**
 * Thêm khách mới trong một bước: khách (hoặc khách có sẵn) + bé mới / bé có sẵn + mở case.
 * Trùng SĐT/email → 409 kèm danh sách, trừ khi gửi confirm_duplicate=true.
 */
customers.post("/intake", requireWrite, async (c) => {
  const user = c.get("user");
  const body = await c.req.json<Record<string, any>>().catch(() => ({} as Record<string, any>));
  const db = c.env.DB;
  const now = nowIso();
  const cust = (body.customer || {}) as Record<string, unknown>;
  let customerId = body.customer_id ? String(body.customer_id) : "";
  const existingCustomer = Boolean(body.customer_id);
  let customerName = "";
  const statements: D1PreparedStatement[] = [];
  const audit: Array<{ action: string; entityType: string; entityId: string; summary: string; after: unknown; caseId?: string }> = [];

  if (customerId) {
    const ex = await first<{ full_name: string }>(db, "SELECT full_name FROM customers WHERE id = ?", customerId);
    if (!ex) return c.json({ ok: false, error: "Không tìm thấy khách hàng" }, 404);
    customerName = ex.full_name;
  } else {
    const fullName = String(cust.full_name || "").trim();
    if (!fullName) return c.json({ ok: false, error: "Thiếu họ tên khách" }, 400);
    if (!cust.phone && !cust.email && !cust.zalo_id) {
      return c.json({ ok: false, error: "Cần ít nhất một liên hệ: SĐT, email hoặc Zalo" }, 400);
    }
    const source = cust.source ? String(cust.source) : null;
    if (source && !SOURCES.has(source)) return c.json({ ok: false, error: "Nguồn khách không hợp lệ" }, 400);
    const dups = await findDuplicates(db, cust.phone, cust.email);
    if (dups.length && !body.confirm_duplicate) {
      return c.json({ ok: false, error: "Có thể trùng khách đã có (SĐT hoặc email)", duplicates: dups }, 409);
    }
    const status = String(cust.status || (body.case ? "active" : "lead"));
    if (!STATUSES.has(status)) return c.json({ ok: false, error: "status không hợp lệ" }, 400);
    customerId = newId("cus");
    customerName = fullName;
    const rec = {
      id: customerId,
      full_name: fullName,
      email: cust.email ? String(cust.email).trim() : null,
      phone: cust.phone ? String(cust.phone).trim() : null,
      zalo_id: cust.zalo_id ? String(cust.zalo_id) : null,
      facebook_psid: cust.facebook_psid ? String(cust.facebook_psid) : null,
      source,
      source_detail: cust.source_detail ? String(cust.source_detail) : null,
      city: cust.city ? String(cust.city) : null,
      notes: cust.notes ? String(cust.notes) : null,
      status,
      owner_user_id: "owner_user_id" in cust
        ? (await checkAssignee(db, cust.owner_user_id)) || (user.role === "admin" ? null : user.id)
        : user.id,
      referred_by_user_id: cust.referred_by_user_id ? String(cust.referred_by_user_id) : null,
    };
    statements.push(
      db.prepare(
        `INSERT INTO customers (id, full_name, email, phone, zalo_id, facebook_psid, source, source_detail, city, notes, status,
           owner_user_id, referred_by_user_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(rec.id, rec.full_name, rec.email, rec.phone, rec.zalo_id, rec.facebook_psid, rec.source, rec.source_detail,
        rec.city, rec.notes, rec.status, rec.owner_user_id, rec.referred_by_user_id, now, now),
    );
    if (cust.referrer_partner_id) {
      statements.push(db.prepare("UPDATE customers SET referrer_partner_id = ? WHERE id = ?").bind(String(cust.referrer_partner_id), rec.id));
    }
    audit.push({ action: "create", entityType: "customer", entityId: customerId, summary: `Thêm khách mới ${fullName}`, after: rec });
  }

  const petIds: string[] = [];
  const seenChips = new Set<string>();
  const pets = Array.isArray(body.pets) ? body.pets : [];
  for (const raw of pets) {
    const pet = (raw || {}) as Record<string, unknown>;
    const relation = String(pet.relation || "primary");
    if (!RELATIONS.has(relation)) return c.json({ ok: false, error: "Quan hệ chủ không hợp lệ" }, 400);
    if (pet.existing_pet_id) {
      const pid = String(pet.existing_pet_id);
      const ex = await first<{ name: string }>(db, "SELECT name FROM pets WHERE id = ?", pid);
      if (!ex) return c.json({ ok: false, error: "Không tìm thấy bé có sẵn" }, 404);
      const already = await first(db, "SELECT 1 AS x FROM pet_owners WHERE pet_id = ? AND customer_id = ?", pid, customerId);
      if (!already) {
        const rel = relation === "primary" ? "co_owner" : relation;
        statements.push(
          db.prepare(
            `INSERT INTO pet_owners (id, pet_id, customer_id, relation, is_primary, created_by, created_at, updated_at)
             VALUES (?, ?, ?, ?, 0, ?, ?, ?)`,
          ).bind(newId("po"), pid, customerId, rel, user.id, now, now),
        );
        audit.push({ action: "link_owner", entityType: "pet", entityId: pid, summary: `Gắn ${customerName} làm ${rel} của bé ${ex.name}`, after: { pet_id: pid, customer_id: customerId, relation: rel } });
      }
      petIds.push(pid);
      continue;
    }
    const name = String(pet.name || "").trim();
    const species = String(pet.species || "");
    if (!name) return c.json({ ok: false, error: "Thiếu tên bé" }, 400);
    if (!SPECIES.has(species)) return c.json({ ok: false, error: "Loài phải là chó, mèo hoặc khác" }, 400);
    // Chống tạo trùng: microchip đã có (chặn); khách có sẵn đã có bé cùng tên (hỏi xác nhận bằng confirm_pet_duplicate).
    const dupPet = await findPetDuplicate(db, { customerId: existingCustomer ? customerId : null, name, microchip: pet.microchip_number });
    if (dupPet && !(dupPet.reason === "name_owner" && body.confirm_pet_duplicate === true)) {
      return c.json({ ...petDuplicateBody(dupPet), pet_index: petIds.length }, 409);
    }
    const chipKey = normChip(pet.microchip_number);
    if (chipKey) {
      if (seenChips.has(chipKey)) return c.json({ ok: false, code: "pet_duplicate", reason: "microchip", error: `Số microchip ${String(pet.microchip_number)} bị nhập hai lần trong cùng phiếu` }, 409);
      seenChips.add(chipKey);
    }
    const pid = newId("pet");
    const rec = {
      id: pid,
      customer_id: customerId,
      name,
      species,
      breed: pet.breed ? String(pet.breed) : null,
      sex: pet.sex ? String(pet.sex) : "unknown",
      date_of_birth: pet.date_of_birth ? String(pet.date_of_birth) : null,
      color: pet.color ? String(pet.color) : null,
      microchip_number: pet.microchip_number ? String(pet.microchip_number) : null,
      weight_kg: pet.weight_kg != null && pet.weight_kg !== "" ? Number(pet.weight_kg) : null,
      notes: pet.notes ? String(pet.notes) : null,
    };
    statements.push(
      db.prepare(
        `INSERT INTO pets (id, customer_id, name, species, breed, sex, date_of_birth, color, microchip_number, weight_kg, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(rec.id, rec.customer_id, rec.name, rec.species, rec.breed, rec.sex, rec.date_of_birth, rec.color,
        rec.microchip_number, rec.weight_kg, rec.notes, now, now),
    );
    // Trigger trg_pets_primary_owner tạo dòng chủ chính; nếu quan hệ khác "primary" thì cập nhật nhãn.
    if (relation !== "primary") {
      statements.push(db.prepare("UPDATE pet_owners SET relation = ? WHERE pet_id = ? AND customer_id = ?").bind(relation, pid, customerId));
    }
    audit.push({ action: "create", entityType: "pet", entityId: pid, summary: `Thêm bé ${name}`, after: rec });
    petIds.push(pid);
  }

  let caseInfo: Record<string, unknown> | null = null;
  if (body.case) {
    if (!hasPerm(user, "cases.create")) {
      return c.json({ ok: false, error: "Tài khoản này không có quyền mở ca mới; hãy để Sales hoặc Admin mở." }, 403);
    }
    if (!petIds.length) return c.json({ ok: false, error: "Mở case cần ít nhất một bé" }, 400);
    const cs = body.case as Record<string, unknown>;
    const destId = String(cs.destination_id || cs.destination_template_id || "");
    const dest = await first<{ id: string }>(db, "SELECT id FROM destination_templates WHERE id = ?", destId);
    if (!dest) return c.json({ ok: false, error: "Chọn điểm đến cho case" }, 400);
    caseInfo = cs;
  }

  if (statements.length) await db.batch(statements);
  for (const a of audit) {
    await writeAudit(db, { user, action: a.action, entityType: a.entityType, entityId: a.entityId, summary: a.summary, after: a.after, request: c.req.raw });
  }

  const createdCases: unknown[] = [];
  if (caseInfo) {
    // Mở case qua chính API /api/cases để dùng chung kiểm tra, số ca, mốc mặc định.
    const casePets = caseInfo.pet_ids && Array.isArray(caseInfo.pet_ids) ? (caseInfo.pet_ids as string[]) : [petIds[0]];
    for (const pid of casePets) {
      const res = await createCaseInternal(c, { ...caseInfo, customer_id: customerId, pet_id: pid });
      createdCases.push(res);
    }
  }

  return c.json({ ok: true, data: { customer_id: customerId, pet_ids: petIds, cases: createdCases } }, 201);
});

/** Tạo nhanh: tên ba mẹ, SĐT, tên bé, loài, nước đến → khách + bé + ca (có mốc mặc định). */
customers.post("/quick", requireWrite, async (c) => {
  const user = c.get("user");
  if (!hasPerm(user, "cases.create")) {
    return c.json({ ok: false, error: "Tài khoản này không có quyền mở ca mới; hãy để Sales hoặc Admin mở." }, 403);
  }
  const raw = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const fullName = String(raw.full_name || "").trim();
  const phone = String(raw.phone || "").trim();
  const petName = String(raw.pet_name || "").trim();
  const species = String(raw.species || "other");
  const destinationId = String(raw.destination_id || "");
  let customerId = raw.customer_id ? String(raw.customer_id) : "";
  if (!customerId && !fullName) return c.json({ ok: false, error: "Nhập tên ba mẹ" }, 400);
  if (!customerId && !phone) return c.json({ ok: false, error: "Nhập số điện thoại" }, 400);
  if (!petName) return c.json({ ok: false, error: "Nhập tên bé" }, 400);
  if (!SPECIES.has(species)) return c.json({ ok: false, error: "Loài phải là chó, mèo hoặc khác" }, 400);
  const dest = await first<{ id: string }>(c.env.DB, "SELECT id FROM destination_templates WHERE id = ?", destinationId);
  if (!dest) return c.json({ ok: false, error: "Chọn nước đến" }, 400);
  for (const k of ["origin_airport", "destination_airport"]) {
    if (raw[k] && !(await getAirport(c.env.DB, raw[k]))) return c.json({ ok: false, error: `Sân bay "${String(raw[k])}" không có trong danh sách` }, 400);
  }
  const db = c.env.DB;
  const now = nowIso();
  // v1.17: người phụ trách chọn ở form (mặc định người tạo; Admin có thể để Chưa giao).
  const hasOwner = "owner_sales_id" in raw;
  const ownerId = hasOwner ? await checkAssignee(db, raw.owner_sales_id) : user.id;
  const ownerFinal = ownerId || (user.role === "admin" ? null : user.id);
  if (customerId) {
    const ex = await first(db, "SELECT id FROM customers WHERE id = ?", customerId);
    if (!ex) return c.json({ ok: false, error: "Không tìm thấy khách hàng" }, 404);
  } else {
    const dups = await findDuplicates(db, phone, null);
    if (dups.length && !raw.confirm_duplicate) {
      return c.json({ ok: false, error: "Số điện thoại đã có trong hệ thống. Gắn vào khách đã có, hoặc xác nhận đây là ba mẹ khác.", duplicates: dups }, 409);
    }
    customerId = newId("cus");
    await run(
      db,
      `INSERT INTO customers (id, full_name, phone, source, status, owner_user_id, created_at, updated_at)
       VALUES (?, ?, ?, 'other', 'active', ?, ?, ?)`,
      customerId, fullName, phone, ownerFinal, now, now,
    );
    await writeAudit(db, { user, action: "create", entityType: "customer", entityId: customerId, summary: `Thêm nhanh khách ${fullName}`, after: { full_name: fullName, phone }, request: c.req.raw });
  }
  if (raw.customer_id) {
    const dupPet = await findPetDuplicate(db, { customerId, name: petName });
    if (dupPet && raw.confirm_pet_duplicate !== true) return c.json(petDuplicateBody(dupPet), 409);
  }
  const petId = newId("pet");
  await run(
    db,
    `INSERT INTO pets (id, customer_id, name, species, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
    petId, customerId, petName, species, now, now,
  );
  await writeAudit(db, { user, action: "create", entityType: "pet", entityId: petId, summary: `Thêm nhanh bé ${petName}`, after: { name: petName, species }, request: c.req.raw });
  const created = await createCaseInternal(c, {
    customer_id: customerId, pet_id: petId, destination_id: destinationId, strict_airports: true,
    ...(hasOwner ? { owner_sales_id: ownerFinal } : {}),
    ...(raw.origin_airport ? { origin_airport: raw.origin_airport } : {}),
    ...(raw.destination_airport ? { destination_airport: raw.destination_airport } : {}),
  });
  return c.json({ ok: true, data: { customer_id: customerId, pet_ids: [petId], cases: [created] } }, 201);
});

customers.post("/", requireWrite, async (c) => {
  const user = c.get("user");
  const body = await c.req.json<Record<string, unknown>>();
  const fullName = String(body.full_name || "").trim();
  if (!fullName) return c.json({ ok: false, error: "Thiếu họ tên" }, 400);
  let status = String(body.status || (body.kind === "customer" ? "active" : "lead"));
  if (body.kind === "lead") status = "lead";
  if (!STATUSES.has(status)) return c.json({ ok: false, error: "status không hợp lệ" }, 400);
  const source = body.source ? String(body.source) : null;
  if (source && !SOURCES.has(source)) {
    return c.json({ ok: false, error: "source phải là zalo_oa, facebook, website, referral hoặc other" }, 400);
  }
  const id = newId("cus");
  const now = nowIso();
  const record = {
    id,
    full_name: fullName,
    email: body.email ? String(body.email) : null,
    phone: body.phone ? String(body.phone) : null,
    zalo_id: body.zalo_id ? String(body.zalo_id) : null,
    facebook_psid: body.facebook_psid ? String(body.facebook_psid) : null,
    source,
    source_detail: body.source_detail ? String(body.source_detail) : null,
    city: body.city ? String(body.city) : null,
    notes: body.notes ? String(body.notes) : null,
    status,
    owner_user_id: body.owner_user_id ? String(body.owner_user_id) : user.id,
    referred_by_user_id: body.referred_by_user_id ? String(body.referred_by_user_id) : null,
    created_at: now,
    updated_at: now,
  };
  await run(
    c.env.DB,
    `INSERT INTO customers (
      id, full_name, email, phone, zalo_id, facebook_psid, source, source_detail,
      city, notes, status, owner_user_id, referred_by_user_id, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    record.id,
    record.full_name,
    record.email,
    record.phone,
    record.zalo_id,
    record.facebook_psid,
    record.source,
    record.source_detail,
    record.city,
    record.notes,
    record.status,
    record.owner_user_id,
    record.referred_by_user_id,
    record.created_at,
    record.updated_at,
  );
  if (body.referrer_partner_id) {
    await run(c.env.DB, "UPDATE customers SET referrer_partner_id = ? WHERE id = ?", String(body.referrer_partner_id), id).catch(() => undefined);
  }
  await writeAudit(c.env.DB, {
    user,
    action: "create",
    entityType: "customer",
    entityId: id,
    summary: `Tạo ${status === "lead" ? "lead" : "khách hàng"} ${fullName}`,
    after: record,
    request: c.req.raw,
  });
  return c.json({ ok: true, data: { ...record, kind: status === "lead" ? "lead" : "customer" } }, 201);
});

/** v1.17: giao người phụ trách cho một khách. */
customers.patch("/:id/assign", requireWrite, async (c) => {
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  if (!("owner_user_id" in body)) return c.json({ ok: false, error: "Chưa chọn người phụ trách" }, 400);
  const r = await assignCustomer(c.env.DB, c.get("user"), c.req.param("id"), body.owner_user_id, c.req.raw);
  return c.json({ ok: true, data: r, changed: Boolean(r) });
});

/** v1.17: giao phụ trách nhiều khách một lần. */
customers.post("/bulk-assign", requireWrite, async (c) => {
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  if (!("owner_user_id" in body)) return c.json({ ok: false, error: "Chưa chọn người phụ trách" }, 400);
  await checkAssignee(c.env.DB, body.owner_user_id);
  const user = c.get("user");
  const out = await bulkAssign(body.ids, (id) => assignCustomer(c.env.DB, user, id, body.owner_user_id, c.req.raw));
  return c.json({ ok: true, data: out });
});

customers.patch("/:id", requireWrite, async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const existing = await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM customers WHERE id = ?", id);
  if (!existing) return c.json({ ok: false, error: "Không tìm thấy khách hàng" }, 404);
  const body = await c.req.json<Record<string, unknown>>();
  if (body.kind === "customer" && !("status" in body)) body.status = "active";
  if (body.kind === "lead") body.status = "lead";
  const fields = [
    "full_name",
    "email",
    "phone",
    "zalo_id",
    "facebook_psid",
    "source",
    "source_detail",
    "city",
    "notes",
    "status",
    "owner_user_id",
    "referred_by_user_id",
    "referrer_partner_id", // v1.71: người giới thiệu trong danh bạ đối tác
    "lost_reason",
    "salutation", // v1.55: mr / ms
  ] as const;
  const updates: string[] = [];
  const params: unknown[] = [];
  const after: Record<string, unknown> = { ...existing };
  const now = nowIso();
  const nextStatus = "status" in body ? String(body.status) : null;
  if (nextStatus === "lost") {
    const reason = String(body.lost_reason ?? existing.lost_reason ?? "").trim();
    if (!reason) return c.json({ ok: false, error: "Cần nhập lý do mất" }, 400);
    updates.push("is_lost = 1", "lost_reason = ?", "lost_at = ?", "lost_by = ?");
    params.push(reason, now, user.id);
    after.is_lost = 1;
    after.lost_reason = reason;
    after.lost_at = now;
    after.lost_by = user.id;
    after.status = "lost";
  } else if (nextStatus && !STORED_STATUSES.has(nextStatus)) {
    return c.json({ ok: false, error: "status không hợp lệ" }, 400);
  } else if (nextStatus) {
    updates.push("status = ?", "is_lost = 0", "lost_reason = NULL", "lost_at = NULL", "lost_by = NULL");
    params.push(nextStatus);
    after.status = nextStatus;
    after.is_lost = 0;
    after.lost_reason = null;
    after.lost_at = null;
    after.lost_by = null;
  }
  for (const field of fields) {
    if (field === "status") continue;
    if (field === "lost_reason" && nextStatus === "lost") continue;
    if (field in body) {
      if (field === "source" && body.source && !SOURCES.has(String(body.source))) {
        return c.json({ ok: false, error: "source không hợp lệ" }, 400);
      }
      if (field === "lost_reason" && nextStatus && nextStatus !== "lost") continue;
      if (field === "salutation" && !("salutation" in existing)) continue; // chưa chạy migration 0035
      if (field === "salutation" && body.salutation && !["mr", "ms"].includes(String(body.salutation))) {
        return c.json({ ok: false, error: "Danh xưng chỉ nhận MR hoặc MS" }, 400);
      }
      updates.push(`${field} = ?`);
      const value = body[field] === "" || body[field] === undefined ? null : body[field];
      params.push(value);
      after[field] = value;
    }
  }
  if (!updates.length) return c.json({ ok: false, error: "Không có trường nào để cập nhật" }, 400);
  updates.push("updated_at = ?");
  params.push(now, id);
  after.updated_at = now;
  await run(c.env.DB, `UPDATE customers SET ${updates.join(", ")} WHERE id = ?`, ...params);
  await writeAudit(c.env.DB, {
    user,
    action: "update",
    entityType: "customer",
    entityId: id,
    summary: `Cập nhật khách hàng ${String(existing.full_name)}`,
    before: existing,
    after,
    request: c.req.raw,
  });
  return c.json({ ok: true, data: presentCustomer(after) });
});

customers.post("/:id/convert", requireWrite, async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const existing = await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM customers WHERE id = ?", id);
  if (!existing) return c.json({ ok: false, error: "Không tìm thấy lead" }, 404);
  const now = nowIso();
  await run(c.env.DB, "UPDATE customers SET status = 'active', updated_at = ? WHERE id = ?", now, id);
  const after = { ...existing, status: "active", updated_at: now, kind: "customer" };
  await writeAudit(c.env.DB, {
    user,
    action: "convert",
    entityType: "customer",
    entityId: id,
    summary: `Chuyển lead ${String(existing.full_name)} thành khách hàng`,
    before: existing,
    after,
    request: c.req.raw,
  });
  return c.json({ ok: true, data: after });
});

export { customers };
