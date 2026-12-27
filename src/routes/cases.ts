import { Hono, type Context } from "hono";
import { writeAudit } from "../lib/audit";
import { all, first, run } from "../lib/db";
import { newId, nowIso } from "../lib/ids";
import { CASE_STAGES, DIFFICULTY_LEVELS, PRIMARY_SOURCES, type AppUser } from "../lib/types";
import { findTransition } from "../lib/workflow";
import { isAdjacent, stageFlowForCase } from "../lib/stage-flow";
import { getAirport, normIata, templateForAirport } from "../lib/airports";
import { SYSTEM_USER_ID, hasPerm } from "../lib/permissions";
import { refreshQuoteVnd, requireRate } from "../lib/fx";
import { ensureSurveyOnComplete } from "../lib/surveys";
import { accrueCommissionsForCase, clawbackForCase, lockCompensation, refreshPayable, ticketProfit } from "../lib/commissions";
import { assertViewerCanAccess, isExternalViewer, redactForViewer, referredCustomerIds } from "../lib/scope";
import {
  CURRENCIES,
  CUSTODY_TYPES,
  DEPOSIT_STATUSES,
  MILESTONE_KEYS,
  MILESTONE_LABELS,
  PAID_TOTAL_SQL,
  REMAINING_VND_SQL,
  TRACKED_FIELDS,
  badRequest,
  ensureDefaultMilestones,
  isoDate,
  logTracking,
} from "../lib/tracking";
import { requirePerm, requireWrite } from "../middleware/rbac";
import { withMilestoneStatus } from "../lib/milestones";
import { newCaseNumber, normalizeAllCaseNumbers, OLD_NUMBER_MATCH_SQL, refreshCaseNumber } from "../lib/case-number";
import { ensurePetCodes } from "../lib/pet-code";
import { MAX_CASE_PETS, canEditCasePets, casePetSettings, casePetsReady, ensureCasePets, listCasePets, petcWarning } from "../lib/case-pets";
import { costsPayload } from "./case-pets";
import { attachPetPhotos } from "./pets";
import { assignCase, bulkAssign, CASE_OWNER_FIELDS, checkAssignee } from "../lib/assign";
import { autoAssignNewCase, claimCase, setPrimaryOwner } from "../lib/case-claim";
import { checklistGaps, checklistSummaries, instantiateChecklist, speciesMismatch } from "../lib/checklist";
import { parseCaseKindExtended } from "../lib/doc-templates";
import { evaluateCases } from "../lib/rules";
import { hideOwnerTicketSecrets } from "../lib/flights";
import { DEFAULT_DISCLAIMER, DEFAULT_REMINDERS, getSetting, todayVN } from "../lib/settings";
import { segmentMetrics, segmentWarnings, type Segment } from "../lib/flights";
import { dueWorkCounts } from "../lib/due-work";
import { destMatchParams, destMatchSql, resolveDestFilter } from "../lib/dest-filter";
import { isOwnerLevelItem } from "../lib/owner-items";
import { pushCaseRefsToSegment } from "../lib/flight-sync";
import { isForwardStage } from "../lib/staff-ux-batch2";
import { advancePreview, applyAdvanceFill, notifyDepositHandover, type AdvanceFill } from "../lib/staff-ux-batch2-db";
import {
  CASE_NOT_HIDDEN_SQL,
  canHideOverdueCase,
  canRestoreHiddenCase,
  getHidden,
  isAdminUser,
  isCaseOverdue,
} from "../lib/case-hidden";

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };

const cases = new Hono<AppEnv>();

const COMP_FIELDS = [
  "primary_source",
  "difficulty_level",
  "net_service_fee_vnd",
  "ticket_sell_vnd",
  "ticket_net_vnd",
  "ticket_fees_vnd",
  "ticket_issued_at",
  "agent_margin_vnd",
  "agent_self_found",
  "google_review_5star",
  "google_review_bonus_user_id",
  "airport_support_fee_vnd",
  "airport_support_user_id",
  "split_sales_bps",
  "split_ops_bps",
  "clinic_user_id",
] as const;

const SOURCE_LOCK_FIELDS = new Set(["primary_source", "owner_sales_id", "owner_operation_id"]);
const FULL_LOCK_FIELDS = new Set([
  ...SOURCE_LOCK_FIELDS,
  ...COMP_FIELDS,
  "difficulty_proposed_by",
  "difficulty_approved_by",
  "difficulty_approved_at",
]);


export const WORK_TABS: Record<string, string[]> = {
  tu_van: ["lead", "consult_quote"],
  da_coc: ["deposit"],
  giay_to: ["documents"],
  cho_bay: ["operation", "flight"],
  da_bay: ["complete"],
};

const CASE_SORTS: Record<string, string> = {
  updated_at: "cs.updated_at",
  travel_date: "cs.travel_date",
  pet_name: "p.name",
  created_at: "cs.created_at",
};

/* v1.9: cột tính thêm cho danh sách Ca (lọc giấy tờ, việc tiếp theo, mức ưu tiên).
   {T} được thay bằng ngày hôm nay (YYYY-MM-DD do server tạo, không lấy từ người dùng). */
const OPEN_REQ_SQL = `(SELECT COUNT(*) FROM case_checklist_items ci
  WHERE ci.case_id = cs.id AND ci.is_required = 1 AND ci.status NOT IN ('verified', 'not_applicable')
    AND IFNULL(ci.species_hidden,0)=0 AND IFNULL(ci.rule_hidden,0)=0 AND IFNULL(ci.pet_hidden,0)=0 AND IFNULL(ci.kind_hidden,0)=0 AND IFNULL(ci.tpl_hidden,0)=0)`;
const CK_TOTAL_SQL = `(SELECT COUNT(*) FROM case_checklist_items ci WHERE ci.case_id = cs.id
    AND IFNULL(ci.species_hidden,0)=0 AND IFNULL(ci.rule_hidden,0)=0 AND IFNULL(ci.pet_hidden,0)=0 AND IFNULL(ci.kind_hidden,0)=0 AND IFNULL(ci.tpl_hidden,0)=0)`;
const OVERDUE_DOCS_SQL = `(SELECT COUNT(*) FROM case_checklist_items ci
  WHERE ci.case_id = cs.id AND ci.is_required = 1 AND ci.status NOT IN ('verified', 'not_applicable')
    AND IFNULL(ci.species_hidden,0)=0 AND IFNULL(ci.rule_hidden,0)=0 AND IFNULL(ci.pet_hidden,0)=0 AND IFNULL(ci.kind_hidden,0)=0 AND IFNULL(ci.tpl_hidden,0)=0
    AND ci.due_days_before_flight IS NOT NULL AND IFNULL(cs.travel_date, '') <> ''
    AND date(cs.travel_date, '-' || ci.due_days_before_flight || ' days') < '{T}')`;
const OVERDUE_MS_SQL = `(SELECT COUNT(*) FROM case_milestones m
  WHERE m.case_id = cs.id AND IFNULL(m.actual_date, '') = '' AND IFNULL(m.planned_date, '') <> '' AND m.planned_date < '{T}')`;
const OPEN_TASK_TITLE_SQL = `(SELECT t.title FROM tasks t WHERE t.case_id = cs.id AND t.status IN ('open', 'in_progress')
  ORDER BY CASE WHEN IFNULL(t.due_at, '') = '' THEN 1 ELSE 0 END, t.due_at LIMIT 1)`;
const OPEN_TASK_DUE_SQL = `(SELECT t.due_at FROM tasks t WHERE t.case_id = cs.id AND t.status IN ('open', 'in_progress')
  ORDER BY CASE WHEN IFNULL(t.due_at, '') = '' THEN 1 ELSE 0 END, t.due_at LIMIT 1)`;
const OVERDUE_TASK_SQL = `(SELECT COUNT(*) FROM tasks t WHERE t.case_id = cs.id AND t.status IN ('open', 'in_progress')
  AND IFNULL(t.due_at, '') <> '' AND substr(t.due_at, 1, 10) < '{T}')`;
const OPEN_COMPLAINT_SQL = `(SELECT COUNT(*) FROM tickets tk WHERE tk.case_id = cs.id AND tk.status NOT IN ('resolved', 'closed'))`;
const TODAY_MS_SQL = `(SELECT COUNT(*) FROM case_milestones m
  WHERE m.case_id = cs.id AND IFNULL(m.actual_date, '') = '' AND IFNULL(m.planned_date, '') <> '' AND substr(m.planned_date, 1, 10) = '{T}')`;
const TODAY_TASK_SQL = `(SELECT COUNT(*) FROM tasks t WHERE t.case_id = cs.id AND t.status IN ('open', 'in_progress')
  AND IFNULL(t.due_at, '') <> '' AND substr(t.due_at, 1, 10) = '{T}')`;
const TODAY_TICKET_SQL = `(SELECT COUNT(*) FROM tickets tk WHERE tk.case_id = cs.id AND tk.status IN ('open','in_progress','waiting_customer')
  AND IFNULL(tk.due_date, '') <> '' AND substr(tk.due_date, 1, 10) = '{T}')`;
const OVERDUE_TICKET_SQL = `(SELECT COUNT(*) FROM tickets tk WHERE tk.case_id = cs.id AND tk.status IN ('open','in_progress','waiting_customer')
  AND IFNULL(tk.due_date, '') <> '' AND substr(tk.due_date, 1, 10) < '{T}')`;

/** Mức ưu tiên 0-100: bay gần + thiếu giấy tờ + quá hạn. Ca đã bay / hoàn tất = 0. */
const PRIORITY_SQL = `CASE WHEN cs.current_stage = 'complete' THEN 0 ELSE MIN(100,
    (CASE
      WHEN IFNULL(cs.travel_date, '') = '' THEN 0
      WHEN cs.travel_date < '{T}' THEN 0
      WHEN cs.travel_date <= date('{T}', '+7 days') THEN 40
      WHEN cs.travel_date <= date('{T}', '+14 days') THEN 25
      WHEN cs.travel_date <= date('{T}', '+30 days') THEN 12
      ELSE 0 END)
    + MIN(${OPEN_REQ_SQL}, 10) * 2
    + MIN(${OVERDUE_DOCS_SQL}, 3) * 8
    + (CASE WHEN ${OVERDUE_MS_SQL} > 0 OR ${OVERDUE_TASK_SQL} > 0 THEN 15 ELSE 0 END)
    + (CASE WHEN ${OPEN_COMPLAINT_SQL} > 0 THEN 5 ELSE 0 END)
  ) END`;

export function listExtraSql(today: string): string {
  const t = /^\d{4}-\d{2}-\d{2}$/.test(today) ? today : "1970-01-01";
  return [
    `${CK_TOTAL_SQL} AS ck_total_sql`,
    `${OPEN_REQ_SQL} AS missing_docs`,
    `${OVERDUE_DOCS_SQL} AS overdue_docs`,
    `${OVERDUE_MS_SQL} AS overdue_milestones`,
    `${OVERDUE_TASK_SQL} AS overdue_tasks`,
    `${OPEN_TASK_TITLE_SQL} AS next_task_title`,
    `${OPEN_TASK_DUE_SQL} AS next_task_due`,
    `${PRIORITY_SQL} AS priority_score`,
    `${TODAY_MS_SQL} AS today_milestones`,
    `${TODAY_TASK_SQL} AS today_tasks`,
    `${TODAY_TICKET_SQL} AS today_tickets`,
    `${OVERDUE_TICKET_SQL} AS overdue_tickets`,
  ].join(",\n    ").split("{T}").join(t);
}

/** Bộ lọc thêm (v1.9). Trả về mệnh đề WHERE ở truy vấn bọc ngoài, dùng cột tính sẵn. */
function docsOuterClause(docs: string | undefined): string | null {
  if (docs === "du") return "x.ck_total_sql > 0 AND x.missing_docs = 0";
  if (docs === "thieu") return "x.missing_docs > 0";
  if (docs === "qua_han") return "x.overdue_docs > 0";
  if (docs === "chua_co") return "x.ck_total_sql = 0";
  return null;
}

/** Lọc ca có việc hôm nay / quá hạn (mốc, việc, phản ánh gắn ca). */
function dueOuterClause(due: string | undefined): string | null {
  if (due === "today") return "(x.today_milestones > 0 OR x.today_tasks > 0 OR x.today_tickets > 0)";
  if (due === "overdue") return "(x.overdue_milestones > 0 OR x.overdue_tasks > 0 OR x.overdue_tickets > 0)";
  return null;
}

const CASE_LIST_SQL = `
  SELECT cs.*,
    c.full_name AS customer_name,
    c.phone AS customer_phone,
    c.zalo_id AS customer_zalo_id,
    p.name AS pet_name,
    p.species AS pet_species,
    dt.country_code AS destination_code,
    (CASE WHEN dt.id = 'dst_other' THEN COALESCE((SELECT ap.country FROM airports ap WHERE ap.iata = cs.destination_airport), dt.country_name) ELSE dt.country_name END) AS destination_name,
    (SELECT t.name FROM ck_templates t WHERE t.id = cs.applied_checklist_template_id) AS applied_checklist_template_name,
    ${PAID_TOTAL_SQL} AS paid_total,
    ${REMAINING_VND_SQL} AS remaining_balance,
    (SELECT COUNT(*) FROM tickets t WHERE t.case_id = cs.id AND t.status NOT IN ('resolved', 'closed')) AS open_ticket_count,
    cu.full_name AS custody_holder_user_name,
    us.full_name AS owner_sales_name,
    ud.full_name AS owner_document_name,
    uo.full_name AS owner_operation_name,
    (SELECT m.label FROM case_milestones m
      WHERE m.case_id = cs.id AND (m.actual_date IS NULL OR m.actual_date = '')
      ORDER BY CASE WHEN m.planned_date IS NULL OR m.planned_date = '' THEN 1 ELSE 0 END, m.planned_date, m.sort_order
      LIMIT 1) AS next_milestone_label,
    (SELECT m.planned_date FROM case_milestones m
      WHERE m.case_id = cs.id AND (m.actual_date IS NULL OR m.actual_date = '')
      ORDER BY CASE WHEN m.planned_date IS NULL OR m.planned_date = '' THEN 1 ELSE 0 END, m.planned_date, m.sort_order
      LIMIT 1) AS next_milestone_due
  FROM cases cs
  JOIN customers c ON c.id = cs.customer_id
  JOIN pets p ON p.id = cs.pet_id
  LEFT JOIN destination_templates dt ON dt.id = cs.destination_template_id
  LEFT JOIN users cu ON cu.id = cs.custody_holder_user_id
  LEFT JOIN users us ON us.id = cs.owner_sales_id
  LEFT JOIN users ud ON ud.id = cs.owner_document_id
  LEFT JOIN users uo ON uo.id = cs.owner_operation_id
`;



/**
 * v1.55: dữ liệu cho thẻ ca kiểu mới: cờ nước đi / nước đến, khứ hồi, danh xưng chủ.
 * Lấy bằng truy vấn riêng (D1 giới hạn số cột kết quả nên không ghép vào CASE_LIST_SQL).
 */
const HONORIFIC_MR = /^(anh|chú|bác trai|ông|mr\.?|sir)\s/i;
const HONORIFIC_MS = /^(chị|cô|bà|mrs\.?|ms\.?|miss)\s/i;
export function guessSalutation(name: string): "mr" | "ms" | null {
  const n = String(name || "").trim();
  if (HONORIFIC_MR.test(n)) return "mr";
  if (HONORIFIC_MS.test(n)) return "ms";
  return null;
}
async function attachCardMeta(db: D1Database, rows: Record<string, unknown>[]): Promise<void> {
  if (!rows.length) return;
  const ids = [...new Set(rows.map((r) => String(r.id)))];
  const custIds = [...new Set(rows.map((r) => String(r.customer_id || "")).filter(Boolean))];
  const segs: { case_id: string; seq: number; origin: string | null; destination: string | null }[] = [];
  for (let i = 0; i < ids.length; i += 80) {
    const chunk = ids.slice(i, i + 80);
    segs.push(...await all<{ case_id: string; seq: number; origin: string | null; destination: string | null }>(db,
      `SELECT case_id, seq, origin, destination FROM flight_segments WHERE case_id IN (${chunk.map(() => "?").join(",")}) ORDER BY case_id, seq`, ...chunk)
      .catch(() => [] as { case_id: string; seq: number; origin: string | null; destination: string | null }[]));
  }
  // v1.68: sân bay quá cảnh
  {
    const tmap = new Map<string, string>();
    for (let i = 0; i < ids.length; i += 80) {
      const chunk = ids.slice(i, i + 80);
      (await all<{ case_id: string; transit_airport: string | null }>(db,
        `SELECT case_id, transit_airport FROM case_transit WHERE case_id IN (${chunk.map(() => "?").join(",")})`, ...chunk)
        .catch(() => [] as { case_id: string; transit_airport: string | null }[]))
        .forEach((x) => { if (x.transit_airport) tmap.set(x.case_id, x.transit_airport); });
    }
    rows.forEach((r) => { r.transit_airport = tmap.get(String(r.id)) || null; });
  }
  const iatas = new Set<string>();
  rows.forEach((r) => { if (r.origin_airport) iatas.add(String(r.origin_airport).toUpperCase()); if (r.destination_airport) iatas.add(String(r.destination_airport).toUpperCase()); });
  segs.forEach((g) => { if (g.origin) iatas.add(g.origin.toUpperCase()); if (g.destination) iatas.add(g.destination.toUpperCase()); });
  const apCountry = new Map<string, string>();
  const ap = [...iatas];
  for (let i = 0; i < ap.length; i += 80) {
    const chunk = ap.slice(i, i + 80);
    const found = await all<{ iata: string; country_code: string }>(db, `SELECT iata, country_code FROM airports WHERE iata IN (${chunk.map(() => "?").join(",")})`, ...chunk).catch(() => []);
    found.forEach((x) => apCountry.set(x.iata, String(x.country_code || "").toUpperCase()));
  }
  const sal = new Map<string, string | null>();
  for (let i = 0; i < custIds.length; i += 80) {
    const chunk = custIds.slice(i, i + 80);
    const found = await all<{ id: string; salutation: string | null }>(db, `SELECT id, salutation FROM customers WHERE id IN (${chunk.map(() => "?").join(",")})`, ...chunk).catch(() => []);
    found.forEach((x) => sal.set(x.id, x.salutation));
  }
  const segBy = new Map<string, typeof segs>();
  segs.forEach((g) => { const l = segBy.get(g.case_id) || []; l.push(g); segBy.set(g.case_id, l); });
  for (const r of rows) {
    const list = segBy.get(String(r.id)) || [];
    const c = (iata: unknown) => (iata ? apCountry.get(String(iata).toUpperCase()) || "" : "");
    const kind = String(r.case_kind || "export");
    let origin = c(r.origin_airport) || c(list[0]?.origin) || (kind === "export" || kind === "domestic" ? "VN" : "");
    let dest = c(r.destination_airport) || "";
    const tplCode = String(r.destination_code || "").toUpperCase();
    if (!dest) dest = tplCode && tplCode !== "XX" ? tplCode : "";
    if (kind === "import" && !dest) dest = "VN";
    if (!origin && kind === "import" && tplCode && tplCode !== "VN" && tplCode !== "XX") origin = tplCode;
    // Khứ hồi: có chặng bay quay về nước đi ban đầu.
    const firstOrigin = c(list[0]?.origin);
    const roundTrip = list.length >= 2 && Boolean(firstOrigin) && list.slice(1).some((g) => c(g.destination) === firstOrigin);
    r.route_from = origin || null;
    r.route_to = dest || null;
    r.round_trip = roundTrip ? 1 : 0;
    // v1.58: mã sân bay (IATA) dưới cờ: sân bay đi, sân bay đến (chặng đầu tiên chạm nước đến)
    const up = (v: unknown) => (v ? String(v).toUpperCase() : "");
    r.route_from_iata = up(r.origin_airport) || up(list[0]?.origin) || null;
    r.route_to_iata = up(r.destination_airport)
      || up(list.find((g) => dest && c(g.destination) === dest)?.destination)
      || up(roundTrip ? list[0]?.destination : list[list.length - 1]?.destination)
      || null;
    const s = sal.get(String(r.customer_id || ""));
    r.customer_salutation = s === "mr" || s === "ms" ? s : guessSalutation(String(r.customer_name || ""));
  }
}

async function attachCasePets(db: D1Database, rows: Record<string, unknown>[]): Promise<void> {
  if (!rows.length) return;
  await ensurePetCodes(db); // v1.54
  const ids = [...new Set(rows.map((r) => String(r.id)))];
  type PetRow = { case_id: string; pet_id: string; name: string; species: string | null; sex?: string | null; role: string; microchip_number: string | null; pet_code: string | null };
  const found: PetRow[] = [];
  const docs = new Map<string, { total: number; done: number }>();
  const reqItems = new Map<string, { i: string; k: string; p: string | null; s: string; l: string; d: number | null; f?: number }[]>();
  for (let i = 0; i < ids.length; i += 80) {
    const chunk = ids.slice(i, i + 80);
    const ph = chunk.map(() => "?").join(",");
    const part = await all<PetRow>(
      db,
      `SELECT cp.case_id, p.id AS pet_id, p.name, p.species, p.sex, cp.role, p.microchip_number, p.pet_code
       FROM case_pets cp
       JOIN pets p ON p.id = cp.pet_id
       WHERE cp.removed_at IS NULL AND cp.case_id IN (${ph})
       ORDER BY CASE cp.role WHEN 'primary' THEN 0 ELSE 1 END, p.name`,
      ...chunk,
    ).catch(async () => (await all<PetRow>(
      db,
      `SELECT cp.case_id, p.id AS pet_id, p.name, p.species, p.sex, cp.role, p.microchip_number, NULL AS pet_code
       FROM case_pets cp JOIN pets p ON p.id = cp.pet_id
       WHERE cp.removed_at IS NULL AND cp.case_id IN (${ph})
       ORDER BY CASE cp.role WHEN 'primary' THEN 0 ELSE 1 END, p.name`,
      ...chunk,
    )));
    found.push(...part);
    // v1.54: giấy tờ theo từng bé (đã có / tổng), để hiện trên sơ đồ cây.
    const dc = await all<{ case_id: string; pet_id: string | null; total: number; done: number }>(
      db,
      `SELECT case_id, pet_id, COUNT(*) AS total,
              SUM(CASE WHEN status IN ('received', 'verified', 'not_applicable') THEN 1 ELSE 0 END) AS done
       FROM case_checklist_items
       WHERE case_id IN (${ph}) AND IFNULL(pet_hidden, 0) = 0 AND IFNULL(kind_hidden, 0) = 0 AND IFNULL(tpl_hidden, 0) = 0
       GROUP BY case_id, pet_id`,
      ...chunk,
    ).catch(() => [] as { case_id: string; pet_id: string | null; total: number; done: number }[]);
    for (const d of dc) docs.set(`${d.case_id}|${d.pet_id || ""}`, { total: Number(d.total || 0), done: Number(d.done || 0) });
    // v1.57: trạng thái từng giấy tờ (gọn) để vẽ biểu tượng trạng thái trên thẻ / dòng ca
    const it = await all<{ id: string; case_id: string; pet_id: string | null; item_key: string; status: string; label: string; due_days_before_flight: number | null }>(
      db,
      `SELECT id, case_id, pet_id, item_key, status, label, due_days_before_flight,
              (SELECT COUNT(*) FROM attachments a WHERE a.checklist_item_id = case_checklist_items.id AND a.deleted_at IS NULL) AS f
       FROM case_checklist_items
       WHERE case_id IN (${ph}) AND IFNULL(pet_hidden, 0) = 0 AND IFNULL(kind_hidden, 0) = 0 AND IFNULL(tpl_hidden, 0) = 0
         AND IFNULL(species_hidden, 0) = 0 AND IFNULL(rule_hidden, 0) = 0
       ORDER BY sort_order`,
      ...chunk,
    ).catch(() => [] as { id: string; case_id: string; pet_id: string | null; item_key: string; status: string; label: string; due_days_before_flight: number | null }[]);
    for (const x of it) {
      const list = reqItems.get(x.case_id) || [];
      list.push({ i: x.id, k: String(x.item_key || "").split("__")[0], p: x.pet_id || null, s: x.status, l: x.label, d: x.due_days_before_flight ?? null, f: Number((x as { f?: number }).f || 0) });
      reqItems.set(x.case_id, list);
    }
  }
  const byCase = new Map<string, Record<string, unknown>[]>();
  for (const p of found) {
    const list = byCase.get(p.case_id) || [];
    const dd = docs.get(`${p.case_id}|${p.pet_id}`) || (p.role === "primary" ? docs.get(`${p.case_id}|`) : undefined);
    list.push({ id: p.pet_id, name: p.name, species: p.species, sex: p.sex ?? null, role: p.role, microchip_number: p.microchip_number, pet_code: p.pet_code,
      docs_total: dd ? dd.total : null, docs_done: dd ? dd.done : null });
    byCase.set(p.case_id, list);
  }
  for (const r of rows) r.req_items = reqItems.get(String(r.id)) || [];
  for (const r of rows) {
    const list = byCase.get(String(r.id));
    r.pets = list?.length
      ? list
      : (r.pet_name ? [{ id: r.pet_id, name: String(r.pet_name), species: String(r.pet_species || "") }] : []);
  }  await attachPetPhotos(db, rows.flatMap((r) => (r.pets as Record<string, unknown>[]) || [])); // v1.56
}

async function attachPrimaryOwners(db: D1Database, rows: Record<string, unknown>[]): Promise<void> {
  for (const r of rows) {
    if (r.stage == null && r.current_stage != null) r.stage = r.current_stage;
  }
  const ids = [...new Set(rows.map((r) => r.primary_owner_id).filter(Boolean).map(String))];
  if (!ids.length) {
    for (const r of rows) { if (!("primary_owner_name" in r)) { r.primary_owner_name = null; r.primary_owner_role = null; } }
    return;
  }
  const users = await all<{ id: string; full_name: string; role: string }>(
    db,
    `SELECT id, full_name, role FROM users WHERE id IN (${ids.map(() => "?").join(",")})`,
    ...ids,
  );
  const map = new Map(users.map((u) => [u.id, u]));
  for (const r of rows) {
    const u = r.primary_owner_id ? map.get(String(r.primary_owner_id)) : undefined;
    r.primary_owner_name = u?.full_name ?? null;
    r.primary_owner_role = u?.role ?? null;
  }
}

cases.get("/", async (c) => {
  await normalizeAllCaseNumbers(c.env.DB).catch(() => 0); // v1.61: chuẩn hoá mã HS/BG, bỏ hậu tố (1 lần / lần khởi động)
  const stage = c.req.query("stage");
  const workTab = c.req.query("work_tab");
  const customerId = c.req.query("customer_id");
  const q = c.req.query("q")?.trim();
  const sortKey = CASE_SORTS[c.req.query("sort") || "updated_at"] || CASE_SORTS.updated_at;
  const dir = c.req.query("dir") === "asc" ? "ASC" : "DESC";
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (workTab && WORK_TABS[workTab]) {
    const stages = WORK_TABS[workTab];
    clauses.push(`cs.current_stage IN (${stages.map(() => "?").join(",")})`);
    params.push(...stages);
  } else if (stage) {
    clauses.push("cs.current_stage = ?");
    params.push(stage);
  }
  if (customerId) {
    clauses.push("cs.customer_id = ?");
    params.push(customerId);
  }
  const petId = c.req.query("pet_id");
  if (petId) {
    clauses.push("cs.pet_id = ?");
    params.push(petId);
  }
  const depositStatus = c.req.query("deposit_status");
  if (depositStatus) {
    clauses.push("cs.deposit_status = ?");
    params.push(depositStatus);
  }
  const caseKind = c.req.query("case_kind") || c.req.query("kind");
  if (caseKind === "export" || caseKind === "import" || caseKind === "domestic") {
    clauses.push("cs.case_kind = ?");
    params.push(caseKind);
  }
  const custody = c.req.query("custody_holder_type");
  if (custody) {
    clauses.push(custody === "unknown" ? "cs.custody_holder_type IS NULL" : "cs.custody_holder_type = ?");
    if (custody !== "unknown") params.push(custody);
  }
  if (q) {
    // PVCB-45 (t145u): ô chọn ca gõ tay tìm theo mã ca, tên ba mẹ, SĐT, tên bé.
    clauses.push(`(cs.case_number LIKE ? OR c.full_name LIKE ? OR p.name LIKE ? OR IFNULL(c.phone, '') LIKE ? OR EXISTS (SELECT 1 FROM case_pets cpq JOIN pets pq ON pq.id = cpq.pet_id WHERE cpq.case_id = cs.id AND cpq.removed_at IS NULL AND pq.name LIKE ?) OR ${OLD_NUMBER_MATCH_SQL})`);
    const like = `%${q}%`;
    params.push(like, like, like, like, like, like);
  }
  const user = c.get("user");
  const today = todayVN();
  // Nước đến: id mẫu hoặc mã nước. Khớp mọi ca đi nước đó, kể cả sân bay đến.
  const destRaw = (c.req.query("dest") || c.req.query("destination_id") || c.req.query("country") || "").trim();
  const destFilter = destRaw ? await resolveDestFilter(c.env.DB, destRaw) : null;
  if (destFilter) {
    clauses.push(destMatchSql("cs"));
    params.push(...destMatchParams(destFilter));
  }
  const salesQ = c.req.query("sales")?.trim();
  if (salesQ && !isExternalViewer(user)) {
    if (salesQ === "none") clauses.push("IFNULL(cs.owner_sales_id, '') = ''");
    else {
      clauses.push("(cs.owner_sales_id = ? OR cs.primary_owner_id = ?)");
      const sid = salesQ === "me" ? user.id : salesQ;
      params.push(sid, sid);
    }
  }
  if ((c.req.query("unclaimed") === "1" || c.req.query("unclaimed") === "true") && !isExternalViewer(user)) {
    clauses.push("IFNULL(cs.primary_owner_id, '') = ''");
  }
  const flightQ = c.req.query("flight");
  if (flightQ === "none") clauses.push("IFNULL(cs.travel_date, '') = ''");
  else if (flightQ === "past") { clauses.push("IFNULL(cs.travel_date, '') <> '' AND cs.travel_date < ?"); params.push(today); }
  else if (flightQ === "7d" || flightQ === "30d") {
    clauses.push(`cs.travel_date >= ? AND cs.travel_date <= date(?, '+${flightQ === "7d" ? 7 : 30} days')`);
    params.push(today, today);
  } else if (flightQ === "range") {
    const from = c.req.query("flight_from");
    const to = c.req.query("flight_to");
    if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) { clauses.push("cs.travel_date >= ?"); params.push(from); }
    if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) { clauses.push("cs.travel_date <= ?"); params.push(to); }
  }
  const docsOuter = docsOuterClause(c.req.query("docs"));
  const dueOuter = dueOuterClause(c.req.query("due"));
  const outerParts = [docsOuter, dueOuter].filter(Boolean) as string[];
  const outerWhere = outerParts.length ? `WHERE ${outerParts.join(" AND ")}` : "";
  const allowed = await referredCustomerIds(c.env.DB, user);
  if (allowed) {
    if (!allowed.length) return c.json({ ok: true, data: [], work_counts: { tu_van: 0, da_coc: 0, giay_to: 0, cho_bay: 0, da_bay: 0 }, due_counts: { today: 0, overdue: 0 } });
    // Subquery thay cho IN (?, ?, ...): không vướng giới hạn số biến của D1.
    clauses.push("cs.customer_id IN (SELECT id FROM customers WHERE referred_by_user_id = ?)");
    params.push(user.id);
  }
  if (c.req.query("cancelled") !== "1") {
    clauses.push("IFNULL(cs.is_cancelled, 0) = 0");
  }
  // PVCB-45: ẩn ca của ba mẹ đã mất khỏi danh sách Ca và ô chọn.
  // Bộ lọc Admin "Ca đã xoá" (hidden=1) giữ nguyên, không thêm điều kiện này.
  if (c.req.query("hidden") !== "1") {
    clauses.push("IFNULL(c.is_lost, 0) = 0");
  }
  // v1.11 Lưu trữ: mặc định ẩn ca đã lưu trữ; archived=1 chỉ xem ca đã lưu trữ.
  const archivedOnly = c.req.query("archived") === "1";
  clauses.push(archivedOnly ? "cs.archived_at IS NOT NULL" : "cs.archived_at IS NULL");
  // PVCB-44: ẩn mềm ca quá hạn. hidden=1 chỉ Admin xem mục "Ca đã xoá".
  const hiddenOnly = c.req.query("hidden") === "1";
  if (hiddenOnly) {
    if (!isAdminUser(user) || isExternalViewer(user)) {
      return c.json({ ok: false, error: "Chỉ Admin xem được ca đã xoá" }, 403);
    }
    clauses.push("EXISTS (SELECT 1 FROM case_hidden h WHERE h.case_id = cs.id)");
  } else {
    clauses.push(CASE_NOT_HIDDEN_SQL);
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const sortParam = c.req.query("sort") || "updated_at";
  const extra = listExtraSql(today);
  const orderBy = sortParam === "priority"
    ? `x.priority_score ${c.req.query("dir") === "asc" ? "ASC" : "DESC"}, CASE WHEN IFNULL(x.travel_date, '') = '' THEN 1 ELSE 0 END, x.travel_date ASC, x.updated_at DESC`
    : sortParam === "travel_date"
      ? `CASE WHEN IFNULL(x.travel_date, '') = '' THEN 1 ELSE 0 END, x.travel_date ${dir}, x.updated_at DESC`
      : `${sortKey.replace(/^p\./, "x.pet_").replace(/^cs\./, "x.")} ${dir}`;
  const rankedOrder = `${orderBy}, x.id`;
  // Bước 1: lọc + sắp xếp trên truy vấn gọn (D1 giới hạn số cột kết quả, nên không ghép vào CASE_LIST_SQL).
  // PVCB-43: gom ca cùng ba mẹ. Vị trí nhóm theo ca xếp hạng cao nhất trong bộ lọc/sắp xếp hiện tại;
  // các ca còn lại của cùng khách đứng ngay sau, vẫn theo thứ tự đó. Không thêm cột vào CASE_LIST_SQL.
  const idRows = await all<Record<string, unknown>>(
    c.env.DB,
    `SELECT * FROM (
       SELECT z.*, MIN(z.rn) OVER (PARTITION BY z.customer_id) AS owner_grp
       FROM (
         SELECT x.*, ROW_NUMBER() OVER (ORDER BY ${rankedOrder}) AS rn
         FROM (
           SELECT cs.id, cs.customer_id, cs.updated_at, cs.travel_date, cs.created_at, p.name AS pet_name,
             ${extra}
           FROM cases cs
           JOIN customers c ON c.id = cs.customer_id
           JOIN pets p ON p.id = cs.pet_id
           LEFT JOIN destination_templates dt ON dt.id = cs.destination_template_id
           ${where}
         ) x ${outerWhere}
       ) z
     ) g ORDER BY g.owner_grp, g.rn
     LIMIT 200`,
    ...params,
  );
  // Bước 2: lấy đủ cột theo id, chia nhóm 80 để không vượt giới hạn biến SQL của D1.
  const byId: Record<string, Record<string, unknown>> = {};
  const idList = idRows.map((r) => String(r.id));
  for (let i = 0; i < idList.length; i += 80) {
    const chunk = idList.slice(i, i + 80);
    const full = await all<Record<string, unknown>>(
      c.env.DB,
      `${CASE_LIST_SQL} WHERE cs.id IN (${chunk.map(() => "?").join(",")})`,
      ...chunk,
    );
    for (const r of full) byId[String(r.id)] = r;
  }
  const EXTRA_KEYS = ["missing_docs", "overdue_docs", "overdue_milestones", "overdue_tasks", "overdue_tickets", "today_milestones", "today_tasks", "today_tickets", "next_task_title", "next_task_due", "priority_score"];
  const rows: Record<string, unknown>[] = [];
  for (const ir of idRows) {
    const r = byId[String(ir.id)];
    if (!r) continue;
    for (const k of EXTRA_KEYS) r[k] = ir[k];
    rows.push(r);
  }
  await attachPrimaryOwners(c.env.DB, rows);
  await attachCasePets(c.env.DB, rows);
  await attachCardMeta(c.env.DB, rows).catch(() => null); // v1.55
  if (rows.length && hiddenOnly) {
    const ids = rows.map((r) => String(r.id));
    const hidRows = await all<{ case_id: string; hidden_at: string; reason: string | null; hidden_by_name: string | null }>(
      c.env.DB,
      `SELECT h.case_id, h.hidden_at, h.reason, u.full_name AS hidden_by_name
       FROM case_hidden h LEFT JOIN users u ON u.id = h.hidden_by
       WHERE h.case_id IN (${ids.map(() => "?").join(",")})`,
      ...ids,
    );
    const byHid = Object.fromEntries(hidRows.map((h) => [h.case_id, h]));
    for (const r of rows) {
      const h = byHid[String(r.id)];
      r.hidden_at = h?.hidden_at ?? null;
      r.hidden_reason = h?.reason ?? null;
      r.hidden_by_name = h?.hidden_by_name ?? null;
      r.can_restore = canRestoreHiddenCase(user);
    }
  }
  for (const r of rows) {
    const overdue =
      Number(r.overdue_milestones || 0) > 0 ||
      Number(r.overdue_tasks || 0) > 0 ||
      Number(r.overdue_tickets || 0) > 0;
    const live = String(r.current_stage || "") !== "complete" && Number(r.is_cancelled || 0) === 0 && !r.archived_at && !r.hidden_at;
    r.is_overdue = overdue && live;
    r.can_hide = Boolean(r.is_overdue) && canHideOverdueCase(user, r as { primary_owner_id?: string | null; owner_sales_id?: string | null; owner_document_id?: string | null; owner_operation_id?: string | null });
  }
  if (rows.length) {
    const ids = rows.map((r) => String(r.id));
    const checks = await checklistSummaries(c.env.DB, ids);
    const evals = hasPerm(user, "rules.view") ? await evaluateCases(c.env.DB, ids) : {};
    for (const r of rows) {
      const ev = evals[String(r.id)];
      const ck = checks[String(r.id)];
      r.checklist_total = ck?.total ?? 0;
      r.checklist_open = ck?.required_open ?? 0;
      if (ev) {
        r.rule_status = ev.status;
        r.rule_red = ev.red ?? 0;
        r.rule_yellow = ev.yellow ?? 0;
        r.earliest_flight = ev.earliest_flight ?? null;
      }
    }
  }
  const countClauses = clauses.filter((cl) => !cl.startsWith("cs.current_stage"));
  const countParams = params.slice();
  // drop stage/work_tab params from the front
  let drop = 0;
  if (workTab && WORK_TABS[workTab]) drop = WORK_TABS[workTab].length;
  else if (stage) drop = 1;
  const countParams2 = countParams.slice(drop);
  const countWhere = countClauses.length ? `WHERE ${countClauses.join(" AND ")}` : "";
  const tSafe = /^\d{4}-\d{2}-\d{2}$/.test(today) ? today : "1970-01-01";
  const stageRows = await all<{ stage: string; n: number }>(
    c.env.DB,
    `SELECT x.stage, COUNT(*) AS n FROM (
       SELECT cs.current_stage AS stage,
              ${CK_TOTAL_SQL} AS ck_total_sql,
              ${OPEN_REQ_SQL} AS missing_docs,
              ${OVERDUE_DOCS_SQL.split("{T}").join(tSafe)} AS overdue_docs
       FROM cases cs
       JOIN customers c ON c.id = cs.customer_id
       JOIN pets p ON p.id = cs.pet_id
       LEFT JOIN destination_templates dt ON dt.id = cs.destination_template_id
       ${countWhere}
     ) x ${docsOuter ? `WHERE ${docsOuter}` : ""}
     GROUP BY x.stage`,
    ...countParams2,
  );
  const work_counts: Record<string, number> = { tu_van: 0, da_coc: 0, giay_to: 0, cho_bay: 0, da_bay: 0 };
  const byStage = Object.fromEntries(stageRows.map((r) => [r.stage, Number(r.n)]));
  for (const [tab, stages] of Object.entries(WORK_TABS)) {
    work_counts[tab] = stages.reduce((s, st) => s + (byStage[st] || 0), 0);
  }
  const archRow = await first<{ n: number }>(
    c.env.DB,
    `SELECT COUNT(*) AS n FROM cases cs WHERE cs.archived_at IS NOT NULL AND IFNULL(cs.is_cancelled, 0) = 0 AND ${CASE_NOT_HIDDEN_SQL}${allowed ? " AND cs.customer_id IN (SELECT id FROM customers WHERE referred_by_user_id = ?)" : ""}`,
    ...(allowed ? [user.id] : []),
  );
  const hidRow = await first<{ n: number }>(
    c.env.DB,
    `SELECT COUNT(*) AS n FROM case_hidden h JOIN cases cs ON cs.id = h.case_id WHERE IFNULL(cs.is_cancelled, 0) = 0${allowed ? " AND cs.customer_id IN (SELECT id FROM customers WHERE referred_by_user_id = ?)" : ""}`,
    ...(allowed ? [user.id] : []),
  );
  const dueScopeSql = allowed ? " AND cs.customer_id IN (SELECT id FROM customers WHERE referred_by_user_id = ?)" : "";
  const dueScopeParams = allowed ? [user.id] : [];
  const dueDestSql = destFilter ? ` AND ${destMatchSql("cs")}` : "";
  const dueDestParams = destFilter ? destMatchParams(destFilter) : [];
  const due_counts = await dueWorkCounts(c.env.DB, {
    today: tSafe,
    caseSql: dueScopeSql + dueDestSql,
    caseParams: [...dueScopeParams, ...dueDestParams],
    includeTickets: !isExternalViewer(user),
    ticketSql: dueScopeSql + dueDestSql,
    ticketParams: [...dueScopeParams, ...dueDestParams],
  });
  return c.json({ ok: true, data: redactForViewer(rows, user), work_counts, due_counts, archived_count: archRow?.n ?? 0, hidden_count: isAdminUser(user) && !isExternalViewer(user) ? (hidRow?.n ?? 0) : 0 });
});

cases.get("/:id/advance-preview", async (c) => {
  const user = c.get("user");
  if (user.role === "viewer" && user.user_kind === "partner") return c.json({ ok: false, error: "Không có quyền" }, 403);
  const toStage = String(c.req.query("to_stage") || "").trim();
  if (!toStage) return c.json({ ok: false, error: "Thiếu to_stage" }, 400);
  const preview = await advancePreview(c.env.DB, c.req.param("id"), toStage);
  if (!preview) return c.json({ ok: false, error: "Không tìm thấy ca" }, 404);
  return c.json({ ok: true, data: preview });
});

cases.get("/:id", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  const [row, allowed] = await Promise.all([
    first<{ customer_id: string }>(c.env.DB, `${CASE_LIST_SQL} WHERE cs.id = ?`, id),
    referredCustomerIds(c.env.DB, user),
  ]);
  if (!row) return c.json({ ok: false, error: "Không tìm thấy ca" }, 404);
  try {
    assertViewerCanAccess(row.customer_id, allowed);
  } catch (err) {
    const status = (err as Error & { status?: number }).status || 404;
    return c.json({ ok: false, error: (err as Error).message }, status as 404);
  }
  /* v1.88: các truy vấn độc lập chạy song song (trước chạy nối tiếp, mở 1 ca mất ~1,5 giây) */
  const [, , hid, overdue] = await Promise.all([
    attachPrimaryOwners(c.env.DB, [row as Record<string, unknown>]),
    attachCasePets(c.env.DB, [row as Record<string, unknown>]),
    getHidden(c.env.DB, id),
    isCaseOverdue(c.env.DB, id, todayVN()),
  ]);
  if (hid && (!isAdminUser(user) || isExternalViewer(user))) {
    return c.json({ ok: false, error: "Không tìm thấy ca" }, 404);
  }
  const rec = row as Record<string, unknown>;
  rec.hidden_at = hid?.hidden_at ?? null;
  rec.hidden_by = hid?.hidden_by ?? null;
  rec.hidden_by_name = hid?.hidden_by_name ?? null;
  rec.hidden_reason = hid?.reason ?? null;
  rec.is_overdue = overdue && !hid && !rec.archived_at && Number(rec.is_cancelled || 0) === 0 && rec.current_stage !== "complete";
  rec.can_hide = Boolean(rec.is_overdue) && canHideOverdueCase(user, rec as { primary_owner_id?: string | null; owner_sales_id?: string | null; owner_document_id?: string | null; owner_operation_id?: string | null });
  rec.can_restore = Boolean(hid) && canRestoreHiddenCase(user);

  const partner = user.role === "viewer" && user.user_kind === "partner";
  const petId = (row as { pet_id?: string }).pet_id;
  const destId = (row as { destination_template_id?: string }).destination_template_id;
  const today = todayVN();

  const [
    history,
    stageRows,
    documents,
    tasks,
    payments,
    template,
    owners,
    custody_log,
    tracking_log,
    milestones,
    tickets,
    attachments,
    rulesPack,
    checklist,
    flightPack,
    quotes,
    portal_tokens,
  ] = await Promise.all([
    all(
      c.env.DB,
      `SELECT h.*, u.full_name AS changed_by_name
       FROM case_stage_history h
       LEFT JOIN users u ON u.id = h.changed_by
       WHERE h.case_id = ?
       ORDER BY h.created_at ASC`,
      id,
    ),
    all(c.env.DB, "SELECT * FROM case_stages WHERE case_id = ? ORDER BY entered_at", id),
    all(
      c.env.DB,
      `SELECT doc.*, doc.review_status AS status, u.full_name AS uploaded_by_name
       FROM documents doc
       LEFT JOIN users u ON u.id = doc.uploaded_by
       WHERE doc.case_id = ?
       ORDER BY doc.created_at DESC`,
      id,
    ),
    all(c.env.DB, "SELECT * FROM tasks WHERE case_id = ? ORDER BY due_at", id),
    all(c.env.DB, "SELECT * FROM payments WHERE case_id = ? ORDER BY created_at", id),
    first(c.env.DB, "SELECT * FROM destination_templates WHERE id = ?", destId),
    all(
      c.env.DB,
      `SELECT po.customer_id, po.relation, po.is_primary, cu.full_name, cu.phone, cu.email
       FROM pet_owners po JOIN customers cu ON cu.id = po.customer_id
       WHERE po.pet_id = ? ORDER BY po.is_primary DESC, cu.full_name`,
      petId,
    ),
    all(
      c.env.DB,
      `SELECT l.*, fu.full_name AS from_user_name, tu.full_name AS to_user_name, rb.full_name AS recorded_by_name
       FROM document_custody_log l
       LEFT JOIN users fu ON fu.id = l.from_user_id
       LEFT JOIN users tu ON tu.id = l.to_user_id
       LEFT JOIN users rb ON rb.id = l.recorded_by
       WHERE l.case_id = ? ORDER BY l.moved_at DESC, l.created_at DESC`,
      id,
    ),
    all(
      c.env.DB,
      `SELECT l.*, u.full_name AS changed_by_name FROM case_tracking_log l
       LEFT JOIN users u ON u.id = l.changed_by WHERE l.case_id = ? ORDER BY l.created_at DESC`,
      id,
    ),
    all(
      c.env.DB,
      `SELECT m.*, u.full_name AS assignee_name FROM case_milestones m
       LEFT JOIN users u ON u.id = m.assignee_id WHERE m.case_id = ? ORDER BY m.sort_order, m.planned_date`,
      id,
    ),
    all(
      c.env.DB,
      `SELECT t.id, t.ticket_number, t.ticket_type, t.priority, t.status, t.title, t.due_date, t.assignee_id,
              u.full_name AS assignee_name, t.created_at
       FROM tickets t LEFT JOIN users u ON u.id = t.assignee_id
       WHERE t.case_id = ? OR (t.case_id IS NULL AND t.pet_id = ?)
       ORDER BY CASE t.status WHEN 'resolved' THEN 1 WHEN 'closed' THEN 2 ELSE 0 END, t.created_at DESC`,
      id,
      petId,
    ),
    all(
      c.env.DB,
      `SELECT a.id, a.kind, a.case_id, a.pet_id, a.document_id, a.tally_submission_id, a.label, a.url, a.file_name,
              a.content_type, a.size_bytes, a.source, a.created_at, a.checklist_item_id, a.generated_kind, u.full_name AS uploaded_by_name
       FROM attachments a LEFT JOIN users u ON u.id = a.uploaded_by
       WHERE a.deleted_at IS NULL AND (a.case_id = ? OR (a.case_id IS NULL AND a.pet_id = ?))
       ORDER BY a.created_at DESC`,
      id,
      petId,
    ),
    hasPerm(user, "rules.view")
      ? Promise.all([
          evaluateCases(c.env.DB, [id]),
          getSetting(c.env.DB, "rules_disclaimer", DEFAULT_DISCLAIMER),
        ]).then(([ev, disc]) => ({ rules: ev[id] ?? null, rules_disclaimer: disc }))
      : Promise.resolve(null),
    !partner
      ? all(
          c.env.DB,
          `SELECT ci.*, u.full_name AS reviewer_name FROM case_checklist_items ci LEFT JOIN users u ON u.id = ci.reviewer_id
           WHERE ci.case_id = ? ORDER BY ci.sort_order, ci.label`,
          id,
        )
      : Promise.resolve(undefined),
    hasPerm(user, "flights.view")
      ? Promise.all([
          getSetting(c.env.DB, "reminders", DEFAULT_REMINDERS),
          all<Segment>(c.env.DB, "SELECT * FROM flight_segments WHERE case_id = ? ORDER BY seq, depart_date", id),
        ]).then(([cfg, segs]) => segs.map((sg) => ({ ...sg, ...segmentMetrics(sg), warnings: segmentWarnings(sg, today, cfg) })))
      : Promise.resolve(undefined),
    hasPerm(user, "money.view")
      ? all(
          c.env.DB,
          `SELECT q.id, q.quote_number, q.version, q.status, q.currency, q.fx_rate, q.issue_date, q.valid_until, q.subtotal, q.discount,
                  q.total, q.total_vnd, q.pdf_attachment_id, q.contract_number, q.contract_attachment_id, q.contract_generated_at,
                  q.issued_at, q.created_at, q.updated_at, u.full_name AS created_by_name, iu.full_name AS issued_by_name
           FROM case_quotes q LEFT JOIN users u ON u.id = q.created_by LEFT JOIN users iu ON iu.id = q.issued_by
           WHERE q.case_id = ? ORDER BY q.version DESC`,
          id,
        )
      : Promise.resolve(undefined),
    hasPerm(user, "portal.manage")
      ? all(
          c.env.DB,
          `SELECT t.id, t.token_hint, t.show_money, t.expires_at, t.created_at, t.revoked_at, t.last_viewed_at, t.view_count,
                  u.full_name AS created_by_name
           FROM case_portal_tokens t LEFT JOIN users u ON u.id = t.created_by WHERE t.case_id = ? ORDER BY t.created_at DESC`,
          id,
        )
      : Promise.resolve(undefined),
  ]);

  const extras: Record<string, unknown> = {};
  if (rulesPack) {
    extras.rules = rulesPack.rules;
    extras.rules_disclaimer = rulesPack.rules_disclaimer;
  }
  /* v1.88: phần còn lại cũng chạy song song */
  const petsPart = (async () => {
    if (!(await casePetsReady(c.env.DB))) return;
    // v1.18: bé chính + bé phụ; cảnh báo 2 bé cùng PETC. Bỏ qua nếu chưa chạy migration 0020.
    const [cpets, cpCfg, costs] = await Promise.all([
      listCasePets(c.env.DB, id), casePetSettings(c.env.DB),
      hasPerm(user, "money.view") ? costsPayload(c.env.DB, id) : Promise.resolve(undefined),
    ]);
    extras.case_pets = cpets;
    extras.pet_warning = petcWarning(cpets, cpCfg);
    extras.can_edit_pets = !partner && canEditCasePets(user, row as Record<string, unknown>);
    extras.case_pets_max = MAX_CASE_PETS; // v1.52
    if (costs !== undefined) extras.pet_extra_costs = costs;
  })();
  const [, species, stageFlow, transit] = await Promise.all([
    petsPart,
    checklist !== undefined ? speciesMismatch(c.env.DB, id) : Promise.resolve(undefined),
    stageFlowForCase(c.env.DB, user, row as Record<string, unknown>),
    first<{ transit_airport: string | null }>(c.env.DB, "SELECT transit_airport FROM case_transit WHERE case_id = ?", id).catch(() => null),
  ]);
  if (checklist !== undefined) {
    extras.checklist = checklist;
    extras.checklist_species = species;
  }
  if (flightPack !== undefined) extras.flight_segments = flightPack.map((s) => hideOwnerTicketSecrets(s as Record<string, unknown>, user));
  if (quotes !== undefined) extras.quotes = quotes;
  if (portal_tokens !== undefined) extras.portal_tokens = portal_tokens;

  extras.stage_flow = stageFlow;
  extras.transit_airport = transit?.transit_airport ?? null;

  return c.json({
    ok: true,
    data: redactForViewer(
      {
        ...row,
        ...extras,
        attachments,
        history,
        stages: stageRows,
        documents,
        tasks,
        payments,
        destination_template: template,
        owners,
        custody_log,
        tracking_log,
        milestones: (milestones || []).map((m) => withMilestoneStatus(m as { planned_date?: string | null; actual_date?: string | null }, todayVN())),
        tickets: hasPerm(user, "tickets.view") ? tickets : undefined,
      },
      user,
    ),
  });
});

cases.get("/:id/tasks", async (c) => {
  const rows = await all(c.env.DB, "SELECT * FROM tasks WHERE case_id = ? ORDER BY due_at", c.req.param("id"));
  return c.json({ ok: true, data: rows });
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function createCaseInternal(c: Context<AppEnv>, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const user = c.get("user");
  if (!hasPerm(user, "cases.create")) {
    throw httpError(403, "Tài khoản này không có quyền mở ca mới (quyền cases.create).");
  }
  const preCur = String(body.currency || "VND").toUpperCase();
  if (preCur !== "VND" && (body.quote_amount != null && body.quote_amount !== "") && hasPerm(user, "money.edit")) {
    await requireRate(c.env.DB, preCur, body.quote_date ? String(body.quote_date) : null);
  }
  const customerId = String(body.customer_id || "");
  const petId = String(body.pet_id || "");
  let destinationTemplateId = String(body.destination_id || body.destination_template_id || "");
  // v1.13: sân bay đi / đến (mã IATA trong bảng airports). Không chọn nước thì suy từ sân bay đến.
  const originRaw = body.origin_city || body.origin_airport;
  const originAp = originRaw ? await getAirport(c.env.DB, originRaw) : null;
  // Tally / nhập file: mã lạ giữ nguyên chữ gốc như trước; form CRM (POST /api/cases) thì kiểm chặt.
  const strictAp = body.strict_airports === true;
  if (strictAp && originRaw && !originAp) throw httpError(400, `Sân bay đi "${String(originRaw)}" không có trong danh sách`);
  const destAp = body.destination_airport ? await getAirport(c.env.DB, body.destination_airport) : null;
  if (strictAp && body.destination_airport && !destAp) throw httpError(400, `Sân bay đến "${String(body.destination_airport)}" không có trong danh sách`);
  if (!destinationTemplateId && destAp) destinationTemplateId = (await templateForAirport(c.env.DB, destAp)).id;
  // PVCB-41: Bay nội địa -> điểm đến là Việt Nam (không bắt chọn nước ngoài).
  if (String(body.case_kind || "") === "domestic") {
    const vn = await first<{ id: string }>(c.env.DB, "SELECT id FROM destination_templates WHERE country_code = 'VN' AND is_active = 1 ORDER BY id LIMIT 1");
    if (vn) destinationTemplateId = vn.id;
  }
  if ("case_kind" in body && body.case_kind != null && String(body.case_kind).trim() !== ""
      && !["export", "import", "domestic"].includes(String(body.case_kind))) {
    throw httpError(400, "Loại ca phải là Ca xuất hoặc Ca nhập");
  }
  if (!customerId || !petId || !destinationTemplateId) {
    throw httpError(400, "Thiếu customer_id, pet_id hoặc destination_template_id");
  }
  const owner = await first(
    c.env.DB,
    "SELECT 1 AS ok FROM pet_owners WHERE pet_id = ? AND customer_id = ?",
    petId,
    customerId,
  );
  if (!owner) {
    throw httpError(400, "Thú cưng không thuộc khách hàng này");
  }
  const dest = await first<{ id: string; country_code: string }>(
    c.env.DB,
    "SELECT id, country_code FROM destination_templates WHERE id = ?",
    destinationTemplateId,
  );
  if (!dest) throw httpError(400, "Không tìm thấy điểm đến");

  // v1.52: mã HSYYMMDD-XXYZZZ; lúc tạo có 1 bé, thêm bé sau sẽ tự đổi Y / ZZZ.
  const petSpecies = await first<{ species: string | null }>(c.env.DB, "SELECT species FROM pets WHERE id = ?", petId);
  const caseNumber = await newCaseNumber(c.env.DB, 1, [petSpecies?.species || ""]);
  const now = nowIso();
  const record = {
    id: newId("case"),
    case_number: caseNumber,
    customer_id: customerId,
    pet_id: petId,
    destination_country_code:
      dest.id === "dst_other" && destAp ? destAp.country_code
      : dest.id === "dst_other" && /^[A-Z]{2}$/.test(String(body.destination_country_code || "")) ? String(body.destination_country_code)
      : dest.country_code,
    destination_template_id: dest.id,
    service_type: body.service_type ? String(body.service_type) : "relocation",
    current_stage: "lead",
    stage_status: "in_progress",
    owner_sales_id: body.assigned_sales_id || body.owner_sales_id
      ? String(body.assigned_sales_id || body.owner_sales_id)
      : null,
    owner_document_id: body.owner_document_id ? String(body.owner_document_id) : null,
    owner_operation_id: body.owner_operation_id ? String(body.owner_operation_id) : null,
    travel_date: body.travel_date ? String(body.travel_date) : null,
    origin_airport: originAp ? originAp.iata : originRaw ? String(originRaw) : null,
    destination_airport: destAp ? destAp.iata : body.destination_airport ? String(body.destination_airport) : null,
    pet_travel_mode: body.pet_travel_mode ? String(body.pet_travel_mode) : "tbd",
    notes: body.notes ? String(body.notes) : null,
    case_kind: parseCaseKindExtended(body.case_kind),
    primary_owner_id: null as string | null,
    assign_mode: null as string | null,
    created_at: now,
    updated_at: now,
  };
  // v1.17: người phụ trách chọn ở form phải là nhân viên đang hoạt động.
  if (user.id !== SYSTEM_USER_ID) {
    for (const f of CASE_OWNER_FIELDS) {
      if (record[f] && record[f] !== user.id) record[f] = await checkAssignee(c.env.DB, record[f]);
    }
  }
  await run(
    c.env.DB,
    `INSERT INTO cases (
      id, case_number, customer_id, pet_id, destination_country_code, destination_template_id,
      service_type, current_stage, stage_status, owner_sales_id, owner_document_id, owner_operation_id,
      travel_date, origin_airport, destination_airport, pet_travel_mode, notes, case_kind, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    record.id,
    record.case_number,
    record.customer_id,
    record.pet_id,
    record.destination_country_code,
    record.destination_template_id,
    record.service_type,
    record.current_stage,
    record.stage_status,
    record.owner_sales_id,
    record.owner_document_id,
    record.owner_operation_id,
    record.travel_date,
    record.origin_airport,
    record.destination_airport,
    record.pet_travel_mode,
    record.notes,
    record.case_kind,
    record.created_at,
    record.updated_at,
  );
  if (await casePetsReady(c.env.DB)) {
    await run(
      c.env.DB,
      `INSERT OR IGNORE INTO case_pets (id, case_id, pet_id, role, travel_mode, created_by, created_at, updated_at) VALUES (?, ?, ?, 'primary', ?, ?, ?, ?)`,
      newId("cpt"), record.id, record.pet_id, record.pet_travel_mode || "tbd", user.id === SYSTEM_USER_ID ? null : user.id, record.created_at, record.created_at,
    );
  }
  for (const stage of CASE_STAGES) {
    await run(
      c.env.DB,
      `INSERT INTO case_stages (id, case_id, stage_key, status, entered_at, notes)
       VALUES (?, ?, ?, ?, ?, ?)`,
      newId("cst"),
      record.id,
      stage,
      stage === "lead" ? "in_progress" : "pending",
      stage === "lead" ? now : null,
      stage === "lead" ? "Mở ca" : null,
    );
  }
  await run(
    c.env.DB,
    `INSERT INTO case_stage_history (id, case_id, from_stage, to_stage, changed_by, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    newId("csh"),
    record.id,
    null,
    "lead",
    user.id,
    "Mở ca",
    now,
  );
  const tracking = await applyInitialTracking(c.env.DB, record.id, body, user);
  const milestones_created = await ensureDefaultMilestones(c.env.DB, record.id, user);
  const inst = await instantiateChecklist(c.env.DB, record.id);
  const checklist_created = inst.created;
  await writeAudit(c.env.DB, {
    user,
    action: "create",
    entityType: "case",
    entityId: record.id,
    caseId: record.id,
    summary: `Mở ca ${caseNumber}`,
    after: { ...record, ...tracking },
    request: c.req.raw,
  });
  // Người tạo chọn rõ "Chưa giao" (gửi owner_sales_id rỗng, không có phụ trách giấy tờ): không tự giao cho Sales.
  // Không gửi trường này (Tally, nhập file) thì vẫn theo cài đặt Tự giao ca mới.
  const blankOwner = (v: unknown) => v === "" || v === null;
  const explicitUnassigned = (("owner_sales_id" in body && blankOwner(body.owner_sales_id))
      || ("assigned_sales_id" in body && blankOwner(body.assigned_sales_id)))
    && !body.owner_sales_id && !body.assigned_sales_id && !body.owner_document_id;
  const auto = await autoAssignNewCase(c.env, record, user, c.req.raw, { explicitUnassigned });
  if (auto.primary_owner_id) {
    record.primary_owner_id = auto.primary_owner_id;
    if (auto.mode === "single") record.owner_sales_id = auto.primary_owner_id;
  } else {
    record.primary_owner_id = null;
  }
  record.assign_mode = auto.mode;
  return { ...record, ...tracking, stage: record.current_stage, milestones_created, checklist_created };
}

function httpError(status: number, message: string): Error {
  const err = new Error(message);
  (err as Error & { status: number }).status = status;
  return err;
}

/** v1.48: ca đang mở (chưa xong, chưa huỷ, chưa ẩn/lưu trữ) của một bé, để cảnh báo khi tạo ca trùng. */
async function openCasesForPet(db: D1Database, petId: string) {
  return all<{ id: string; case_number: string; current_stage: string; pet_name: string | null }>(
    db,
    `SELECT DISTINCT cs.id, cs.case_number, cs.current_stage, p.name AS pet_name
       FROM cases cs
       LEFT JOIN pets p ON p.id = ?
      WHERE cs.archived_at IS NULL AND IFNULL(cs.is_cancelled, 0) = 0 AND cs.current_stage <> 'complete'
        AND ${CASE_NOT_HIDDEN_SQL}
        AND (cs.pet_id = ? OR EXISTS (SELECT 1 FROM case_pets cp WHERE cp.case_id = cs.id AND cp.pet_id = ? AND cp.removed_at IS NULL))
      ORDER BY cs.created_at DESC LIMIT 5`,
    petId, petId, petId,
  );
}

cases.post("/", requireWrite, async (c) => {
  const body = await c.req.json<Record<string, unknown>>();
  // v1.48: bé đã có ca đang mở thì hỏi lại trước khi tạo (gửi confirm_duplicate=true để vẫn tạo).
  const petForDup = String(body.pet_id || "").trim();
  if (petForDup && body.confirm_duplicate !== true && body.confirm_duplicate !== "true") {
    const open = await openCasesForPet(c.env.DB, petForDup).catch(() => []);
    if (open.length) {
      const name = open[0].pet_name || "Bé";
      return c.json({
        ok: false,
        code: "open_case_exists",
        error: `${name} đã có ca đang mở: ${open.map((o) => o.case_number).join(", ")}.`,
        cases: open,
      }, 409);
    }
  }
  delete body.confirm_duplicate;
  const data = await createCaseInternal(c, { ...body, strict_airports: true });
  return c.json({ ok: true, data }, 201);
});

/** Nhận ca làm phụ trách chính. Ai nhận trước thì được; người sau nhận thông báo ca đã có người. */
cases.post("/:id/claim", requireWrite, async (c) => {
  const r = await claimCase(c.env, c.get("user"), c.req.param("id"), c.req.raw);
  return c.json({ ok: true, data: r });
});

/** Chỉ Admin đổi người phụ trách chính. */
cases.patch("/:id/primary-owner", requireWrite, async (c) => {
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const r = await setPrimaryOwner(c.env.DB, c.get("user"), c.req.param("id"), body.user_id == null || body.user_id === "" ? null : String(body.user_id), c.req.raw);
  return c.json({ ok: true, data: r });
});

/** v1.17: giao người phụ trách (Sales / Giấy tờ / Vận hành) cho một ca. */
cases.patch("/:id/assign", requireWrite, async (c) => {
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const input: Record<string, unknown> = {};
  for (const f of CASE_OWNER_FIELDS) if (f in body) input[f] = body[f];
  if (!Object.keys(input).length) return c.json({ ok: false, error: "Chưa chọn người phụ trách" }, 400);
  const r = await assignCase(c.env.DB, c.get("user"), c.req.param("id"), input, c.req.raw);
  return c.json({ ok: true, data: r, changed: Boolean(r) });
});

/** v1.17: giao phụ trách nhiều ca một lần (Chọn nhiều → Gán phụ trách). */
cases.post("/bulk-assign", requireWrite, async (c) => {
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const input: Record<string, unknown> = {};
  for (const f of CASE_OWNER_FIELDS) if (f in body) input[f] = body[f];
  if (!Object.keys(input).length) return c.json({ ok: false, error: "Chưa chọn người phụ trách" }, 400);
  for (const f of Object.keys(input)) await checkAssignee(c.env.DB, input[f]);
  const user = c.get("user");
  const out = await bulkAssign(body.ids, (id) => assignCase(c.env.DB, user, id, input, c.req.raw));
  return c.json({ ok: true, data: out });
});

cases.patch("/:id", requireWrite, async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const existing = await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM cases WHERE id = ?", id);
  if (!existing) return c.json({ ok: false, error: "Không tìm thấy ca" }, 404);
  const body = await c.req.json<Record<string, unknown>>();
  if ("stage" in body || "current_stage" in body) {
    return c.json({ ok: false, error: "Đổi giai đoạn phải dùng POST /api/cases/:id/transition" }, 400);
  }
  // v1.68: sân bay quá cảnh lưu bảng riêng case_transit (bảng cases đã gần giới hạn cột của D1)
  if ("transit_airport" in body) {
    const raw = normIata(body.transit_airport);
    let iata: string | null = null;
    if (raw) {
      const ap = await getAirport(c.env.DB, raw);
      if (!ap) return c.json({ ok: false, error: `Sân bay "${raw}" không có trong danh sách` }, 400);
      iata = ap.iata;
    }
    await run(c.env.DB,
      `INSERT INTO case_transit (case_id, transit_airport, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(case_id) DO UPDATE SET transit_airport = excluded.transit_airport, updated_at = excluded.updated_at`,
      id, iata, nowIso());
    delete body.transit_airport;
    if (!Object.keys(body).length) return c.json({ ok: true, data: { ...existing, transit_airport: iata } });
  }
  if (Number(existing.compensation_locked) === 1) {
    const attempted = Object.keys(body).filter((k) => FULL_LOCK_FIELDS.has(k));
    if (attempted.length) {
      return c.json({ ok: false, error: "Ca đã khóa HH/CK lúc Hoàn tất, không sửa nguồn / vai trò / cấp độ / số liệu tính thù lao" }, 400);
    }
  }
  // Đợt 3: nguồn / Sales / Ops chỉ khóa lúc Hoàn tất (compensation_locked), không khóa khi đặt cọc.
  const moneyAttempt = TRACKED_FIELDS.filter((k) => k in body);
  const feeAttempt = MONEY_COMP_FIELDS.filter((k) => k in body);
  if ((moneyAttempt.length || feeAttempt.length) && !hasPerm(user, "money.edit")) {
    return c.json({ ok: false, error: "Tài khoản này không có quyền sửa tiền (báo giá / cọc / phí)" }, 403);
  }
  try {
    normalizeTracking(body);
    await assertRateFor(c.env.DB, existing, body);
  } catch (err) {
    return c.json({ ok: false, error: (err as Error).message }, 400);
  }
  if ("destination_id" in body && !("destination_template_id" in body)) {
    body.destination_template_id = body.destination_id;
  }
  // PVCB-41: chuyển sang Bay nội địa -> điểm đến về Việt Nam. Chuyển từ nội địa sang loại khác mà điểm đến vẫn là
  // Việt Nam và không gửi điểm đến mới -> giữ nguyên (nhân viên tự chọn lại nếu cần).
  if ("case_kind" in body && String(body.case_kind) === "domestic") {
    const vn = await first<{ id: string }>(c.env.DB, "SELECT id FROM destination_templates WHERE country_code = 'VN' AND is_active = 1 ORDER BY id LIMIT 1");
    if (vn && vn.id !== existing.destination_template_id) body.destination_template_id = vn.id;
  }
  if ("case_kind" in body) {
    const raw = body.case_kind == null || body.case_kind === "" ? "export" : String(body.case_kind);
    if (raw !== "export" && raw !== "import" && raw !== "domestic") return c.json({ ok: false, error: "Loại ca phải là Ca xuất, Ca nhập hoặc Bay nội địa" }, 400);
    body.case_kind = raw;
  }
  if (body.primary_source && !PRIMARY_SOURCES.includes(body.primary_source as (typeof PRIMARY_SOURCES)[number])) {
    return c.json({ ok: false, error: "primary_source không hợp lệ" }, 400);
  }
  if (body.difficulty_level && !DIFFICULTY_LEVELS.includes(body.difficulty_level as (typeof DIFFICULTY_LEVELS)[number])) {
    return c.json({ ok: false, error: "difficulty_level phải là easy, medium hoặc hard" }, 400);
  }
  const fields = [
    "service_type",
    "stage_status",
    "travel_date",
    "origin_airport",
    "destination_airport",
    "pet_travel_mode",
    "airline_code",
    "owner_ticket_ref",
    "pet_space_ref",
    "quote_amount",
    "deposit_amount",
    "notes",
    "case_kind",
    "owner_sales_id",
    "owner_document_id",
    "owner_operation_id",
    "destination_template_id",
    "fee_service_vnd",
    "fee_owner_ticket_vnd",
    "fee_pet_space_vnd",
    "pet_travel_mode",
    "currency",
    "quote_date",
    "deposit_status",
    "deposit_date",
    "paid_full_date",
    ...COMP_FIELDS,
  ] as const;
  const updates: string[] = [];
  const params: unknown[] = [];
  const after = { ...existing };
  if (body.origin_city && !("origin_airport" in body)) body.origin_airport = body.origin_city;
  // v1.13: kiểm mã sân bay; ca "Nước khác" lấy mã nước theo sân bay đến.
  for (const k of ["origin_airport", "destination_airport"] as const) {
    if (!(k in body)) continue;
    const raw = normIata(body[k]);
    if (!raw) { body[k] = null; continue; }
    if (raw === normIata(existing[k])) { body[k] = raw; continue; }
    const ap = await getAirport(c.env.DB, raw);
    if (!ap) return c.json({ ok: false, error: `Sân bay "${raw}" không có trong danh sách` }, 400);
    body[k] = ap.iata;
  }
  // Ca xuất đã có điểm đến riêng mà đổi sân bay đến sang nước khác: điểm đến đi theo sân bay
  // (như khi chọn lại nước), để không còn ca ghi Thái Lan mà bay tới Moldova. Ca "Nước khác" giữ cách cũ
  // (chỉ đổi mã nước). Ca nhập / nội địa không đổi, vì sân bay đến của chúng là Việt Nam.
  if ("destination_airport" in body && body.destination_airport && body.destination_airport !== existing.destination_airport
      && !("destination_template_id" in body) && String(existing.destination_template_id || "") !== "dst_other") {
    const kindAfter = String(body.case_kind ?? existing.case_kind ?? "export") || "export";
    if (kindAfter === "export") {
      const ap = await getAirport(c.env.DB, body.destination_airport);
      if (ap) {
        const apTpl = await templateForAirport(c.env.DB, ap);
        if (apTpl.id !== "dst_other" && apTpl.id !== existing.destination_template_id) body.destination_template_id = apTpl.id;
      }
    }
  }
  {
    const tplChanged = "destination_template_id" in body && body.destination_template_id && body.destination_template_id !== existing.destination_template_id;
    const apChanged = "destination_airport" in body && body.destination_airport !== existing.destination_airport;
    if (tplChanged || apChanged) {
      const tplAfter = String(body.destination_template_id || existing.destination_template_id || "");
      const tpl = await first<{ id: string; country_code: string }>(c.env.DB, "SELECT id, country_code FROM destination_templates WHERE id = ?", tplAfter);
      if (tplChanged && !tpl) return c.json({ ok: false, error: "Điểm đến không hợp lệ" }, 400);
      const ap = body.destination_airport || existing.destination_airport ? await getAirport(c.env.DB, body.destination_airport ?? existing.destination_airport) : null;
      const cc = tpl?.id === "dst_other" ? ap?.country_code || null : tplChanged ? tpl?.country_code : null;
      if (cc && cc !== existing.destination_country_code) { updates.push("destination_country_code = ?"); params.push(cc); }
    }
  }
  if (body.assigned_sales_id && !("owner_sales_id" in body)) body.owner_sales_id = body.assigned_sales_id;
  if ("ticket_issued" in body && body.ticket_issued && !existing.ticket_issued_at) {
    body.ticket_issued_at = nowIso();
  }
  if ("difficulty_level" in body && user.role !== "admin") {
    body.difficulty_proposed_by = user.id;
    updates.push("difficulty_proposed_by = ?");
    params.push(user.id);
    after.difficulty_proposed_by = user.id;
  }
  if (body.approve_difficulty && user.role === "admin" && (body.difficulty_level || existing.difficulty_level)) {
    const ts = nowIso();
    updates.push("difficulty_approved_by = ?", "difficulty_approved_at = ?");
    params.push(user.id, ts);
    after.difficulty_approved_by = user.id;
    after.difficulty_approved_at = ts;
  }
  if (body.confirm_agent_self_found && user.role === "admin") {
    const ts = nowIso();
    updates.push("agent_self_found = 1", "agent_self_found_confirmed_by = ?", "agent_self_found_confirmed_at = ?");
    params.push(user.id, ts);
    after.agent_self_found = 1;
    after.agent_self_found_confirmed_by = user.id;
    after.agent_self_found_confirmed_at = ts;
  }
  if ("pet_id" in body) {
    // v1.9: gắn bé có sẵn của khách vào ca (bé là bản ghi riêng trong bảng pets).
    const newPet = String(body.pet_id || "").trim();
    if (!newPet) return c.json({ ok: false, error: "Thiếu bé" }, 400);
    if (newPet !== String(existing.pet_id)) {
      if (String(existing.current_stage) === "complete" || Number(existing.is_cancelled) === 1) {
        return c.json({ ok: false, error: "Ca đã hoàn tất hoặc đã hủy, không đổi bé được" }, 400);
      }
      const owned = await first<{ ok: number }>(
        c.env.DB,
        "SELECT 1 AS ok FROM pet_owners WHERE pet_id = ? AND customer_id = ?",
        newPet,
        String(existing.customer_id),
      );
      if (!owned) {
        // v1.11: gắn bé có sẵn của khách khác vào ca: thêm khách của ca làm đồng chủ (không tạo bé mới).
        if (body.link_owner !== true) return c.json({ ok: false, error: "Bé này chưa gắn với khách của ca. Gắn bé cho khách trước." }, 400);
        const pet = await first<{ id: string; name: string }>(c.env.DB, "SELECT id, name FROM pets WHERE id = ?", newPet);
        if (!pet) return c.json({ ok: false, error: "Không tìm thấy bé" }, 404);
        const ts = nowIso();
        await run(
          c.env.DB,
          `INSERT OR IGNORE INTO pet_owners (id, pet_id, customer_id, relation, is_primary, created_by, created_at, updated_at)
           VALUES (?, ?, ?, 'co_owner', 0, ?, ?, ?)`,
          newId("po"), newPet, String(existing.customer_id), c.get("user").id, ts, ts,
        );
        await writeAudit(c.env.DB, {
          user: c.get("user"), action: "link_owner", entityType: "pet", entityId: newPet, caseId: id,
          summary: `Gắn bé ${pet.name} vào ca ${String(existing.case_number)}, thêm khách của ca làm đồng chủ`,
          after: { pet_id: newPet, customer_id: existing.customer_id, relation: "co_owner" }, request: c.req.raw,
        });
      }
      updates.push("pet_id = ?");
      params.push(newPet);
      after.pet_id = newPet;
    }
  }
  for (const field of fields) {
    if (field in body) {
      updates.push(`${field} = ?`);
      const value = body[field] === "" || body[field] === undefined ? null : body[field];
      params.push(value);
      after[field] = value;
    }
  }
  const sell = Number(after.ticket_sell_vnd ?? 0);
  const tnet = Number(after.ticket_net_vnd ?? 0);
  const tfees = Number(after.ticket_fees_vnd ?? 0);
  if ("ticket_sell_vnd" in body || "ticket_net_vnd" in body || "ticket_fees_vnd" in body) {
    const profit = ticketProfit(sell, tnet, tfees);
    updates.push("ticket_profit_vnd = ?");
    params.push(profit);
    after.ticket_profit_vnd = profit;
  }
  if ("agent_self_found" in body) {
    const idx = updates.indexOf("agent_self_found = ?");
    if (idx >= 0) params[idx] = body.agent_self_found ? 1 : 0;
    after.agent_self_found = body.agent_self_found ? 1 : 0;
  }
  if ("google_review_5star" in body) {
    const idx = updates.indexOf("google_review_5star = ?");
    if (idx >= 0) params[idx] = body.google_review_5star ? 1 : 0;
    after.google_review_5star = body.google_review_5star ? 1 : 0;
  }
  if (!updates.length) return c.json({ ok: false, error: "Không có trường nào để cập nhật" }, 400);
  const now = nowIso();
  updates.push("updated_at = ?");
  params.push(now, id);
  after.updated_at = now;
  await run(c.env.DB, `UPDATE cases SET ${updates.join(", ")} WHERE id = ?`, ...params);
  if (moneyAttempt.length) {
    const changed: Record<string, unknown> = {};
    for (const k of moneyAttempt) changed[k] = after[k];
    await logTracking(c.env.DB, id, existing, changed, user, body.tracking_note ? String(body.tracking_note) : null);
    await refreshQuoteVnd(c.env.DB, id, QUOTE_KEYS.some((k) => k in body));
  }
  if ("travel_date" in body) await syncFlightMilestone(c.env.DB, id, (after.travel_date as string | null) ?? null);
  if ("owner_ticket_ref" in body || "pet_space_ref" in body) { /* v1.83: mã vé / chỗ cho bé → chặng bay đầu tiên */
    const refs: Record<string, unknown> = {};
    if ("owner_ticket_ref" in body) refs.owner_ticket_ref = after.owner_ticket_ref;
    if ("pet_space_ref" in body) refs.pet_space_ref = after.pet_space_ref;
    await pushCaseRefsToSegment(c.env.DB, id, refs, user.id).catch(() => {});
  }
  if (("pet_id" in body || "pet_travel_mode" in body) && await casePetsReady(c.env.DB)) {
    await ensureCasePets(c.env.DB, id);
    if ("pet_travel_mode" in body) await run(c.env.DB, "UPDATE case_pets SET travel_mode = ?, updated_at = ? WHERE case_id = ? AND role = 'primary' AND removed_at IS NULL", after.pet_travel_mode || "tbd", now, id);
  }
  if ("pet_id" in body || "quote_amount" in body || "quote_date" in body) { // v1.61: có báo giá → HS đổi thành BG
    const renamed = await refreshCaseNumber(c.env.DB, id, user.id);
    if (renamed) after.case_number = renamed;
  }
  if ("destination_template_id" in body || ("case_kind" in body && String(body.case_kind) !== String(existing.case_kind || "export"))) {
    await instantiateChecklist(c.env.DB, id);
  }
  await writeAudit(c.env.DB, {
    user,
    action: "update",
    entityType: "case",
    entityId: id,
    caseId: id,
    summary: `Cập nhật ca ${String(existing.case_number)}`,
    before: existing,
    after,
    request: c.req.raw,
  });
  return c.json({ ok: true, data: after });
});

cases.post("/:id/transition", async (c) => {
  const user = c.get("user");
  if (user.role !== "admin" && !(user.permissions || []).some((p) => p.startsWith("workflow."))) {
    return c.json({ ok: false, error: "Tài khoản này không được chuyển giai đoạn ca" }, 403);
  }
  const id = c.req.param("id");
  const body = await c.req.json<{
    to_stage?: string;
    note?: string;
    override_reason?: string;
    fill?: AdvanceFill;
    owner_document_id?: string | null;
    owner_operation_id?: string | null;
  }>();
  const toStage = String(body.to_stage || "").trim();
  if (!toStage) return c.json({ ok: false, error: "Thiếu to_stage" }, 400);
  let existing = await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM cases WHERE id = ?", id);
  if (!existing) return c.json({ ok: false, error: "Không tìm thấy ca" }, 404);
  if (Number(existing.is_cancelled) === 1) {
    return c.json({ ok: false, error: "Ca đã hủy, không chuyển giai đoạn được" }, 400);
  }
  if (existing.archived_at) {
    return c.json({ ok: false, error: "Ca đã ẩn, khôi phục trước khi chuyển giai đoạn" }, 400);
  }
  const fromStage = String(existing.current_stage);
  if (fromStage === toStage) {
    return c.json({ ok: false, error: "Ca đã ở giai đoạn này" }, 400);
  }
  if (isForwardStage(fromStage, toStage) && (body.fill || body.owner_document_id || body.owner_operation_id)) {
    try {
      await applyAdvanceFill(c.env.DB, id, {
        ...(body.fill || {}),
        owner_document_id: body.owner_document_id ?? body.fill?.owner_document_id,
        owner_operation_id: body.owner_operation_id ?? body.fill?.owner_operation_id,
      });
    } catch (err) {
      const st = (err as Error & { status?: number }).status || 400;
      return c.json({ ok: false, error: (err as Error).message }, st as 400 | 403 | 404);
    }
    existing = (await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM cases WHERE id = ?", id)) || existing;
  }
  if (fromStage === "complete") {
    return c.json({ ok: false, error: "Không thể chuyển giai đoạn từ trạng thái hoàn tất" }, 400);
  }
  if (!isAdjacent(fromStage, toStage)) {
    return c.json({ ok: false, error: "Chỉ được chuyển sang giai đoạn kế tiếp hoặc quay lại giai đoạn trước" }, 400);
  }
  const rule = await findTransition(c.env.DB, fromStage, toStage);
  if (!rule) {
    return c.json({ ok: false, error: `Không có quy trình từ ${fromStage} sang ${toStage}` }, 400);
  }
  if (!hasPerm(user, `workflow.${rule.id}`)) {
    return c.json(
      { ok: false, error: `Role ${user.role} không được chuyển từ ${fromStage} sang ${toStage}` },
      403,
    );
  }
  // v1.48: từ bước Tư vấn, báo giá trở đi phải có nước đến thật (không để trống / "Nước khác").
  {
    const order = CASE_STAGES as readonly string[];
    const forward = order.indexOf(toStage) > order.indexOf(fromStage);
    const tpl = String(existing.destination_template_id || "");
    if (forward && order.indexOf(toStage) >= order.indexOf("consult_quote") && (!tpl || tpl === "dst_other")) {
      return c.json({
        ok: false,
        code: "destination_required",
        error: "Chọn nước đến cho ca trước khi chuyển sang bước này (đang để trống hoặc \"Nước khác\"). Mở ca, sửa mục Điểm đến rồi chuyển lại.",
      }, 400);
    }
  }
  let gateOverride: { reason: string; missing: { id: string; label: string; status: string }[] } | null = null;
  if (toStage === "flight") {
    const gaps = await checklistGaps(c.env.DB, id);
    if (gaps.length) {
      const reason = String(body.override_reason || "").trim();
      if (!reason) {
        return c.json({
          ok: false,
          error: `Cần ghi lý do khi chuyển sang Đã bay mà còn giấy tờ bắt buộc chưa kiểm tra (${gaps.map((g) => g.label).join(", ")})`,
          code: "checklist_incomplete",
          missing: gaps,
          can_override: true,
        }, 400);
      }
      if (reason.length < 5) {
        return c.json({
          ok: false,
          error: "Lý do cho qua phải rõ ràng (ít nhất 5 ký tự)",
          code: "checklist_incomplete",
          missing: gaps,
          can_override: true,
        }, 400);
      }
      gateOverride = { reason, missing: gaps };
    }
  }
  // Đợt 3: nguồn chia HH + Sales + Ops chỉ bắt buộc lúc Hoàn tất (khi khóa và tính HH/CK).
  // Trước đó được chuyển giai đoạn, có cảnh báo để bổ sung sau.
  if (toStage === "complete") {
    const missing: string[] = [];
    if (!existing.primary_source) missing.push("nguồn chia HH");
    if (!existing.owner_sales_id) missing.push("người phụ trách Sales");
    if (!existing.owner_operation_id) missing.push("người phụ trách Vận hành");
    if (missing.length) {
      return c.json({
        ok: false,
        error: `Trước khi hoàn tất phải bổ sung ${missing.join(", ")} để tính HH/CK`,
        code: "hh_source_required",
        missing,
      }, 400);
    }
  }
  const now = nowIso();
  const closedAt = toStage === "complete" ? now : null;
  const stageStatus = toStage === "complete" ? "done" : "in_progress";
  const depositAt = toStage === "deposit" ? (existing.deposit_paid_at || now) : existing.deposit_paid_at;
  const sourceLockedAt = existing.source_locked_at;
  const sourceLockedBy = existing.source_locked_by;
  await run(
    c.env.DB,
    `UPDATE cases
     SET current_stage = ?, stage_status = ?, updated_at = ?, closed_at = ?,
         deposit_paid_at = ?, source_locked_at = ?, source_locked_by = ?
     WHERE id = ?`,
    toStage,
    stageStatus,
    now,
    closedAt,
    depositAt,
    sourceLockedAt,
    sourceLockedBy,
    id,
  );
  await run(
    c.env.DB,
    `UPDATE case_stages
     SET status = 'done', completed_at = ?, completed_by = ?
     WHERE case_id = ? AND stage_key = ?`,
    now,
    user.id,
    id,
    fromStage,
  );
  await run(
    c.env.DB,
    `UPDATE case_stages
     SET status = 'in_progress', entered_at = COALESCE(entered_at, ?), notes = COALESCE(?, notes)
     WHERE case_id = ? AND stage_key = ?`,
    now,
    body.note ? String(body.note) : null,
    id,
    toStage,
  );
  if (toStage === "complete") {
    await run(
      c.env.DB,
      `UPDATE case_stages SET status = 'done', completed_at = ?, completed_by = ?
       WHERE case_id = ? AND stage_key = 'complete'`,
      now,
      user.id,
      id,
    );
  }
  const histNote = (() => {
    const extra = body.note ? String(body.note).trim() : "";
    if (gateOverride) {
      const labels = gateOverride.missing.map((g) => g.label).join(", ");
      const base = `Cho qua giấy tờ (${labels}). Lý do: ${gateOverride.reason}`;
      return extra ? `${base}. ${extra}` : base;
    }
    return extra || null;
  })();
  await run(
    c.env.DB,
    `INSERT INTO case_stage_history (id, case_id, from_stage, to_stage, changed_by, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    newId("csh"),
    id,
    fromStage,
    toStage,
    user.id,
    histNote,
    now,
  );
  const after: Record<string, unknown> = {
    ...existing,
    current_stage: toStage,
    stage: toStage,
    stage_status: stageStatus,
    updated_at: now,
    closed_at: closedAt,
  };
  await writeAudit(c.env.DB, {
    user,
    action: "transition",
    entityType: "case",
    entityId: id,
    caseId: id,
    summary: `Chuyển ${String(existing.case_number)} từ ${fromStage} sang ${toStage}`,
    before: { current_stage: fromStage },
    after: { current_stage: toStage, note: histNote, override_reason: gateOverride?.reason ?? null, missing: gateOverride?.missing ?? null },
    request: c.req.raw,
  });
  if (gateOverride) {
    await run(
      c.env.DB,
      `INSERT INTO stage_gate_overrides (id, case_id, from_stage, to_stage, reason, missing_json, user_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      newId("sgo"), id, fromStage, toStage, gateOverride.reason, JSON.stringify(gateOverride.missing), user.id, now,
    );
    await writeAudit(c.env.DB, {
      user,
      action: "gate_override",
      entityType: "case",
      entityId: id,
      caseId: id,
      summary: `Cho qua checklist khi chuyển ${String(existing.case_number)} sang ${toStage}: ${gateOverride.reason}`.slice(0, 500),
      before: { missing: gateOverride.missing },
      after: { to_stage: toStage, reason: gateOverride.reason },
      request: c.req.raw,
    });
    after.gate_override = gateOverride;
  }
  let commissions_created = 0;
  if (toStage === "complete") {
    await lockCompensation(c.env.DB, id, user, c.req.raw);
    after.compensation_locked = 1;
    after.compensation_locked_at = now;
    after.compensation_locked_by = user.id;
    commissions_created = await accrueCommissionsForCase(c.env.DB, id, user, c.req.raw);
    after.survey_created = await ensureSurveyOnComplete(c.env.DB, id, user.id);
  }
  if (toStage === "deposit") {
    after.deposit_paid_at = depositAt;
    after.source_locked_at = sourceLockedAt;
    after.source_locked_by = sourceLockedBy;
  }
  // v1.53: tự tạo việc khi sang bước mới (đi tới, không phải lùi), giao cho người phù hợp, hạn ngày mai.
  if (CASE_STAGES.indexOf(toStage as typeof CASE_STAGES[number]) > CASE_STAGES.indexOf(fromStage as typeof CASE_STAGES[number])) {
    await autoStageTodo(c.env.DB, id, toStage, existing, user).catch(() => null);
  }
  if (toStage === "deposit") {
    await notifyDepositHandover(c.env, id).catch(() => null);
  }
  const warnings: { code: string; text: string }[] = [];
  if (toStage !== "complete") {
    if (!existing.primary_source) {
      warnings.push({ code: "missing_source", text: "Chưa có nguồn chia HH. Ca chuyển giai đoạn được; bổ sung nguồn trước khi hoàn tất." });
    }
    if (!existing.owner_sales_id || !existing.owner_operation_id) {
      warnings.push({ code: "missing_owners", text: "Chưa giao đủ Sales hoặc Vận hành. Có thể giao sau; ca chưa giao hiện trong Việc của tôi." });
    }
  }
  return c.json({ ok: true, data: after, commissions_created, warnings });
});

/** v1.16: đánh dấu việc của ca đã xong (từ "Bước tiếp theo" / "Việc của tôi"). Không xóa việc. */
cases.patch("/:id/tasks/:taskId", requireWrite, async (c) => {
  const user = c.get("user");
  const caseId = c.req.param("id");
  const task = await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM tasks WHERE id = ? AND case_id = ?", c.req.param("taskId"), caseId);
  if (!task) return c.json({ ok: false, error: "Không tìm thấy việc" }, 404);
  const cs = await first<{ archived_at: string | null }>(c.env.DB, "SELECT archived_at FROM cases WHERE id = ?", caseId);
  if (cs?.archived_at) return c.json({ ok: false, error: "Ca đã ẩn: khôi phục trước khi sửa" }, 409);
  const body = await c.req.json<{ status?: string }>().catch(() => ({} as { status?: string }));
  const status = String(body.status || "");
  if (!["open", "done"].includes(status)) return c.json({ ok: false, error: "Trạng thái việc phải là open hoặc done" }, 400);
  const now = nowIso();
  await run(c.env.DB, "UPDATE tasks SET status = ?, completed_at = ?, updated_at = ? WHERE id = ?", status, status === "done" ? now : null, now, task.id);
  await writeAudit(c.env.DB, { user, action: "update", entityType: "task", entityId: String(task.id), summary: `${status === "done" ? "Xong việc" : "Mở lại việc"}: ${task.title}`, before: task, after: { ...task, status }, request: c.req.raw });
  return c.json({ ok: true, data: await first(c.env.DB, "SELECT * FROM tasks WHERE id = ?", task.id) });
});

cases.post("/:id/tasks", requireWrite, async (c) => {
  const user = c.get("user");
  const caseId = c.req.param("id");
  const found = await first(c.env.DB, "SELECT id FROM cases WHERE id = ?", caseId);
  if (!found) return c.json({ ok: false, error: "Không tìm thấy ca" }, 404);
  const body = await c.req.json<{
    title?: string;
    description?: string;
    due_date?: string;
    due_at?: string;
    assignee_user_id?: string;
    assignee_id?: string;
    task_type?: string;
  }>();
  const title = String(body.title || "").trim();
  if (!title) return c.json({ ok: false, error: "Thiếu tiêu đề công việc" }, 400);
  const now = nowIso();
  const record = {
    id: newId("tsk"),
    case_id: caseId,
    title,
    description: body.description ? String(body.description) : null,
    task_type: body.task_type ? String(body.task_type) : "other",
    status: "open",
    due_at: body.due_at || body.due_date ? String(body.due_at || body.due_date) : null,
    assignee_id: body.assignee_id || body.assignee_user_id ? String(body.assignee_id || body.assignee_user_id) : null,
    created_by: user.id,
    created_at: now,
    updated_at: now,
  };
  await run(
    c.env.DB,
    `INSERT INTO tasks (id, case_id, title, description, task_type, status, due_at, assignee_id, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    record.id,
    record.case_id,
    record.title,
    record.description,
    record.task_type,
    record.status,
    record.due_at,
    record.assignee_id,
    record.created_by,
    record.created_at,
    record.updated_at,
  );
  await writeAudit(c.env.DB, {
    user,
    action: "create",
    entityType: "task",
    entityId: record.id,
    caseId,
    summary: `Tạo việc: ${title}`,
    after: record,
    request: c.req.raw,
  });
  return c.json({ ok: true, data: record }, 201);
});


cases.post("/:id/cancel", requirePerm("cases.cancel"), async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const existing = await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM cases WHERE id = ?", id);
  if (!existing) return c.json({ ok: false, error: "Không tìm thấy ca" }, 404);
  if (Number(existing.is_cancelled) === 1) {
    return c.json({ ok: false, error: "Ca đã được hủy" }, 400);
  }
  const body = await c.req.json<{ reason?: string }>().catch(() => ({ reason: undefined }));
  const now = nowIso();
  await run(
    c.env.DB,
    `UPDATE cases
     SET is_cancelled = 1, cancelled_at = ?, cancelled_by = ?, cancel_reason = ?, stage_status = 'done', updated_at = ?
     WHERE id = ?`,
    now,
    user.id,
    body.reason ? String(body.reason) : null,
    now,
    id,
  );
  const clawbacks = await clawbackForCase(c.env.DB, id, user, body.reason ? String(body.reason) : "hủy ca", c.req.raw);
  await writeAudit(c.env.DB, {
    user,
    action: "cancel",
    entityType: "case",
    entityId: id,
    caseId: id,
    summary: `Hủy ca ${String(existing.case_number)}`,
    before: { is_cancelled: 0 },
    after: { is_cancelled: 1, reason: body.reason ?? null },
    request: c.req.raw,
  });
  return c.json({ ok: true, data: { ...existing, is_cancelled: 1, cancelled_at: now, cancelled_by: user.id }, clawbacks });
});

cases.post("/:id/payments", async (c) => {
  const user = c.get("user");
  if (!hasPerm(user, "money.edit")) {
    return c.json({ ok: false, error: "Không có quyền ghi nhận thanh toán" }, 403);
  }
  const caseId = c.req.param("id");
  const found = await first<{ id: string; is_cancelled: number }>(c.env.DB, "SELECT id, is_cancelled FROM cases WHERE id = ?", caseId);
  if (!found) return c.json({ ok: false, error: "Không tìm thấy ca" }, 404);
  if (Number(found.is_cancelled) === 1) return c.json({ ok: false, error: "Ca đã hủy" }, 400);
  const body = await c.req.json<{
    kind?: string;
    amount?: number;
    method?: string;
    paid_at?: string | null;
    reference?: string;
    notes?: string;
    currency?: string;
  }>();
  const amount = Number(body.amount);
  if (!Number.isFinite(amount) || amount <= 0) return c.json({ ok: false, error: "amount phải là số dương" }, 400);
  const payCur = String(body.currency || "VND").toUpperCase();
  if (!CURRENCIES.includes(payCur as (typeof CURRENCIES)[number])) {
    return c.json({ ok: false, error: "currency phải là VND, USD hoặc EUR" }, 400);
  }
  const kind = String(body.kind || "deposit");
  const allowed = ["deposit", "balance", "refund", "extra", "ticket", "other"];
  if (!allowed.includes(kind)) return c.json({ ok: false, error: "kind không hợp lệ" }, 400);
  const now = nowIso();
  const paidAtValue = body.paid_at === null ? null : String(body.paid_at || now);
  let fxRate: number;
  try {
    fxRate = await requireRate(c.env.DB, payCur, paidAtValue || now);
  } catch (err) {
    return c.json({ ok: false, error: (err as Error).message }, 400);
  }
  const record = {
    id: newId("pay"),
    case_id: caseId,
    kind,
    amount: payCur === "VND" ? Math.round(amount) : amount,
    currency: payCur,
    amount_vnd: Math.round(amount * fxRate),
    fx_rate_to_vnd: fxRate,
    method: body.method ? String(body.method) : "bank_transfer",
    paid_at: paidAtValue,
    reference: body.reference ? String(body.reference) : null,
    notes: body.notes ? String(body.notes) : null,
    recorded_by: user.id,
    created_at: now,
    updated_at: now,
  };
  await run(
    c.env.DB,
    `INSERT INTO payments (id, case_id, kind, amount, currency, amount_vnd, fx_rate_to_vnd, method, paid_at, reference, notes, recorded_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    record.id,
    record.case_id,
    record.kind,
    record.amount,
    record.currency,
    record.amount_vnd,
    record.fx_rate_to_vnd,
    record.method,
    record.paid_at,
    record.reference,
    record.notes,
    record.recorded_by,
    record.created_at,
    record.updated_at,
  );
  await refreshPayable(c.env.DB, caseId);
  await autoDepositStatus(c.env.DB, caseId, kind, record.paid_at, user);
  await syncAfterDeposit(c.env.DB, caseId, user, c.env).catch((e) => console.warn("syncAfterDeposit", e));
  let clawbacks = 0;
  if (kind === "refund") {
    const cse = await first<{ current_stage: string }>(c.env.DB, "SELECT current_stage FROM cases WHERE id = ?", caseId);
    if (cse && cse.current_stage === "complete") {
      clawbacks = await clawbackForCase(c.env.DB, caseId, user, "hoàn tiền", c.req.raw);
    }
  }
  await writeAudit(c.env.DB, {
    user,
    action: "create",
    entityType: "payment",
    entityId: record.id,
    caseId,
    summary: payCur === "VND" ? `Ghi nhận thanh toán ${record.amount} đ` : `Ghi nhận thanh toán ${amount} ${payCur} (= ${record.amount_vnd} đ, tỷ giá ${fxRate})`,
    after: record,
    request: c.req.raw,
  });
  return c.json({ ok: true, data: record, clawbacks }, 201);
});

/** Trường phí / số liệu tiền tính HH/CK: cần quyền money.edit. */
const MONEY_COMP_FIELDS = [
  "fee_service_vnd",
  "fee_owner_ticket_vnd",
  "fee_pet_space_vnd",
  "net_service_fee_vnd",
  "ticket_sell_vnd",
  "ticket_net_vnd",
  "ticket_fees_vnd",
  "agent_margin_vnd",
  "airport_support_fee_vnd",
] as const;

/** Đổi các trường này thì chụp lại tỷ giá báo giá. */
const QUOTE_KEYS = ["quote_amount", "currency", "quote_date"];

/** Báo giá ngoại tệ phải có tỷ giá hiệu lực trước khi lưu. */
async function assertRateFor(db: D1Database, existing: Record<string, unknown>, input: Record<string, unknown>): Promise<void> {
  const touches = ["quote_amount", "deposit_amount", "currency", "quote_date"].some((k) => k in input);
  if (!touches) return;
  const cur = String(("currency" in input ? input.currency : existing.currency) || "VND").toUpperCase();
  if (cur === "VND") return;
  const quote = "quote_amount" in input ? input.quote_amount : existing.quote_amount;
  const dep = "deposit_amount" in input ? input.deposit_amount : existing.deposit_amount;
  if (quote == null && dep == null) return;
  const changed = QUOTE_KEYS.some((k) => k in input) || existing.quote_fx_rate == null;
  if (!changed) return;
  const day = ("quote_date" in input ? input.quote_date : existing.quote_date) as string | null;
  await requireRate(db, cur, day);
}

function normalizeTracking(body: Record<string, unknown>): void {
  if ("deposit_status" in body && body.deposit_status != null &&
      !DEPOSIT_STATUSES.includes(String(body.deposit_status) as (typeof DEPOSIT_STATUSES)[number])) {
    throw badRequest("deposit_status phải là none, deposited hoặc paid_full");
  }
  if ("currency" in body && body.currency != null) {
    const cur = String(body.currency).toUpperCase();
    if (!CURRENCIES.includes(cur as (typeof CURRENCIES)[number])) throw badRequest("currency phải là VND, USD hoặc EUR");
    body.currency = cur;
  }
  for (const k of ["quote_amount", "deposit_amount"]) {
    if (k in body && body[k] !== null && body[k] !== "") {
      const n = Number(body[k]);
      if (!Number.isFinite(n) || n < 0) throw badRequest(`${k} phải là số không âm`);
      body[k] = Math.round(n);
    }
  }
  for (const k of ["quote_date", "deposit_date", "paid_full_date"]) {
    if (k in body) body[k] = isoDate(body[k]);
  }
  if (body.deposit_status === "deposited" && !body.deposit_date && !("deposit_date" in body)) {
    body.deposit_date = new Date().toISOString().slice(0, 10);
  }
  if (body.deposit_status === "paid_full" && !body.paid_full_date && !("paid_full_date" in body)) {
    body.paid_full_date = new Date().toISOString().slice(0, 10);
  }
}

async function applyInitialTracking(
  db: D1Database,
  caseId: string,
  body: Record<string, unknown>,
  user: AppUser,
): Promise<Record<string, unknown>> {
  const input: Record<string, unknown> = {};
  for (const k of TRACKED_FIELDS) if (k in body && body[k] !== "" && body[k] != null) input[k] = body[k];
  if (!Object.keys(input).length) return {};
  if (!hasPerm(user, "money.edit")) return {};
  normalizeTracking(input);
  if (input.quote_amount != null && !input.quote_date) input.quote_date = new Date().toISOString().slice(0, 10);
  const keys = Object.keys(input);
  await run(db, `UPDATE cases SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`, ...keys.map((k) => input[k]), caseId);
  await logTracking(db, caseId, {}, input, user, "Khi mở ca");
  await refreshQuoteVnd(db, caseId, true);
  const snap = await first<Record<string, unknown>>(db, "SELECT quote_fx_rate, quote_amount_vnd, deposit_amount_vnd FROM cases WHERE id = ?", caseId);
  return { ...input, ...(snap || {}) };
}

async function syncFlightMilestone(db: D1Database, caseId: string, travelDate: string | null): Promise<void> {
  await run(
    db,
    "UPDATE case_milestones SET planned_date = ?, updated_at = ? WHERE case_id = ? AND milestone_key = 'flight' AND actual_date IS NULL",
    travelDate ? String(travelDate).slice(0, 10) : null,
    nowIso(),
    caseId,
  );
}


/* v1.83: đã thu cọc (ghi nhận thanh toán hoặc sửa trạng thái cọc) thì dữ liệu khác đi theo:
   - ca đang ở Tiếp nhận / Tư vấn, báo giá: tự chuyển từng bước hợp lệ tới "Đã cọc" (cần có nước đến thật);
   - ba mẹ đang là "Khách mới" (lead): chuyển thành khách đang làm. Mỗi thay đổi đều ghi lịch sử. */
async function syncAfterDeposit(db: D1Database, caseId: string, user: AppUser, env?: Env): Promise<void> {
  const cs = await first<Record<string, unknown>>(db, "SELECT * FROM cases WHERE id = ?", caseId);
  if (!cs) return;
  const dep = String(cs.deposit_status || "none");
  if (dep === "none") return;
  const now = nowIso();
  const tpl = String(cs.destination_template_id || "");
  let from = String(cs.current_stage || "");
  if ((from === "lead" || from === "consult_quote") && tpl && tpl !== "dst_other" && !Number(cs.is_cancelled || 0)) {
    for (const to of (from === "lead" ? ["consult_quote", "deposit"] : ["deposit"])) {
      await run(db, `UPDATE cases SET current_stage = ?, stage_status = 'in_progress', updated_at = ?,
                       deposit_paid_at = CASE WHEN ? = 'deposit' THEN COALESCE(deposit_paid_at, ?) ELSE deposit_paid_at END WHERE id = ?`,
        to, now, to, now, caseId);
      await run(db, "UPDATE case_stages SET status = 'done', completed_at = ?, completed_by = ? WHERE case_id = ? AND stage_key = ?", now, user.id, caseId, from).catch(() => {});
      await run(db, "UPDATE case_stages SET status = 'in_progress', entered_at = COALESCE(entered_at, ?) WHERE case_id = ? AND stage_key = ?", now, caseId, to).catch(() => {});
      await run(db, `INSERT INTO case_stage_history (id, case_id, from_stage, to_stage, changed_by, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        newId("csh"), caseId, from, to, user.id, "Tự chuyển khi ghi nhận cọc", now);
      await writeAudit(db, { user, action: "transition", entityType: "case", entityId: caseId, caseId,
        summary: `Tự chuyển ${String(cs.case_number)} từ ${from} sang ${to} (đã ghi nhận cọc)`, before: { current_stage: from }, after: { current_stage: to } });
      from = to;
    }
    if (env) await notifyDepositHandover(env, caseId).catch(() => null);
  }
  const cu = await first<{ id: string; status: string }>(db, "SELECT id, status FROM customers WHERE id = ?", String(cs.customer_id));
  if (cu && cu.status === "lead") {
    await run(db, "UPDATE customers SET status = 'active', updated_at = ? WHERE id = ?", now, cu.id);
    await writeAudit(db, { user, action: "convert", entityType: "customer", entityId: cu.id,
      summary: `Ba mẹ thành khách đang làm (ca ${String(cs.case_number)} đã có cọc)`, before: { status: "lead" }, after: { status: "active" } });
  }
}

async function autoDepositStatus(db: D1Database, caseId: string, kind: string, paidAt: string | null, user: AppUser): Promise<void> {
  if (!paidAt) return;
  const cse = await first<Record<string, unknown>>(
    db,
    "SELECT deposit_status, deposit_date, paid_full_date, fully_paid_at FROM cases WHERE id = ?",
    caseId,
  );
  if (!cse) return;
  const day = paidAt.slice(0, 10);
  const changes: Record<string, unknown> = {};
  if (cse.fully_paid_at && cse.deposit_status !== "paid_full") {
    changes.deposit_status = "paid_full";
    changes.paid_full_date = cse.paid_full_date || String(cse.fully_paid_at).slice(0, 10);
    if (!cse.deposit_date) changes.deposit_date = day;
  } else if (cse.deposit_status === "none" && (kind === "deposit" || kind === "balance")) {
    changes.deposit_status = "deposited";
    changes.deposit_date = cse.deposit_date || day;
  }
  const keys = Object.keys(changes);
  if (!keys.length) return;
  await run(db, `UPDATE cases SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`, ...keys.map((k) => changes[k]), nowIso(), caseId);
  await logTracking(db, caseId, cse, changes, user, "Tự cập nhật khi ghi nhận thanh toán");
}

/** Cập nhật báo giá / cọc (có lịch sử). Kế toán cũng dùng được. */
cases.patch("/:id/tracking", async (c) => {
  const user = c.get("user");
  if (!hasPerm(user, "money.edit")) {
    return c.json({ ok: false, error: "Tài khoản này không có quyền sửa báo giá / cọc" }, 403);
  }
  const id = c.req.param("id");
  const existing = await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM cases WHERE id = ?", id);
  if (!existing) return c.json({ ok: false, error: "Không tìm thấy ca" }, 404);
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const input: Record<string, unknown> = {};
  for (const k of TRACKED_FIELDS) if (k in body) input[k] = body[k] === "" ? null : body[k];
  if (!Object.keys(input).length) return c.json({ ok: false, error: "Không có trường báo giá / cọc nào để cập nhật" }, 400);
  if ("quote_amount" in input && input.quote_amount != null && !("quote_date" in input) && !existing.quote_date) {
    input.quote_date = new Date().toISOString().slice(0, 10);
  }
  try {
    normalizeTracking(input);
    await assertRateFor(c.env.DB, existing, input);
  } catch (err) {
    return c.json({ ok: false, error: (err as Error).message }, 400);
  }
  const keys = Object.keys(input);
  const now = nowIso();
  await run(
    c.env.DB,
    `UPDATE cases SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`,
    ...keys.map((k) => input[k]),
    now,
    id,
  );
  const logged = await logTracking(c.env.DB, id, existing, input, user, body.note ? String(body.note) : null);
  await refreshQuoteVnd(c.env.DB, id, QUOTE_KEYS.some((k) => k in input));
  await writeAudit(c.env.DB, {
    user,
    action: "update_tracking",
    entityType: "case",
    entityId: id,
    caseId: id,
    summary: `Cập nhật báo giá / cọc ${String(existing.case_number)}`,
    before: Object.fromEntries(keys.map((k) => [k, existing[k] ?? null])),
    after: input,
    request: c.req.raw,
  });
  if ("deposit_status" in input) await syncAfterDeposit(c.env.DB, id, user, c.env).catch((e) => console.warn("syncAfterDeposit", e));
  const row = await first(c.env.DB, `${CASE_LIST_SQL} WHERE cs.id = ?`, id);
  if (row) {
    await attachPrimaryOwners(c.env.DB, [row as Record<string, unknown>]);
    await attachCasePets(c.env.DB, [row as Record<string, unknown>]);
  }
  return c.json({ ok: true, data: row, logged });
});

/** Bàn giao hồ sơ gốc: ghi người đang giữ + nhật ký. */
cases.post("/:id/custody", requireWrite, async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const existing = await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM cases WHERE id = ?", id);
  if (!existing) return c.json({ ok: false, error: "Không tìm thấy ca" }, 404);
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const toType = String(body.to_type || "");
  if (!CUSTODY_TYPES.includes(toType as (typeof CUSTODY_TYPES)[number])) {
    return c.json({ ok: false, error: "to_type phải là staff, customer, vet_clinic, authority, airline_agent, courier hoặc other" }, 400);
  }
  const toUserId = body.to_user_id ? String(body.to_user_id) : null;
  if (toType === "staff") {
    if (!toUserId) return c.json({ ok: false, error: "Chọn nhân viên đang giữ hồ sơ" }, 400);
    const u = await first(c.env.DB, "SELECT id FROM users WHERE id = ? AND is_active = 1", toUserId);
    if (!u) return c.json({ ok: false, error: "Không tìm thấy nhân viên" }, 400);
  }
  const toName = body.to_name ? String(body.to_name).trim() : null;
  if (toType !== "staff" && toType !== "customer" && !toName) {
    return c.json({ ok: false, error: "Ghi tên nơi giữ hồ sơ (phòng khám, Chi cục, hãng bay, đơn vị chuyển phát...)" }, 400);
  }
  const now = nowIso();
  const movedAt = body.moved_at ? String(body.moved_at) : now;
  const rec = {
    id: newId("cdl"),
    case_id: id,
    from_type: (existing.custody_holder_type as string | null) ?? null,
    from_user_id: (existing.custody_holder_user_id as string | null) ?? null,
    from_name: (existing.custody_holder_name as string | null) ?? null,
    to_type: toType,
    to_user_id: toType === "staff" ? toUserId : null,
    to_name: toName,
    moved_at: movedAt,
    note: body.note ? String(body.note) : null,
    recorded_by: user.id,
    created_at: now,
  };
  await run(
    c.env.DB,
    `INSERT INTO document_custody_log (id, case_id, from_type, from_user_id, from_name, to_type, to_user_id, to_name, moved_at, note, recorded_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    rec.id, rec.case_id, rec.from_type, rec.from_user_id, rec.from_name, rec.to_type, rec.to_user_id, rec.to_name,
    rec.moved_at, rec.note, rec.recorded_by, rec.created_at,
  );
  await run(
    c.env.DB,
    `UPDATE cases SET custody_holder_type = ?, custody_holder_user_id = ?, custody_holder_name = ?, custody_since = ?, updated_at = ? WHERE id = ?`,
    rec.to_type, rec.to_user_id, rec.to_name, rec.moved_at, now, id,
  );
  await writeAudit(c.env.DB, {
    user,
    action: "custody_transfer",
    entityType: "case",
    entityId: id,
    caseId: id,
    summary: `Bàn giao hồ sơ gốc ${String(existing.case_number)}: ${rec.from_type || "chưa ghi nhận"} → ${rec.to_type}`,
    before: { custody_holder_type: rec.from_type, custody_holder_user_id: rec.from_user_id, custody_holder_name: rec.from_name },
    after: { custody_holder_type: rec.to_type, custody_holder_user_id: rec.to_user_id, custody_holder_name: rec.to_name, note: rec.note },
    request: c.req.raw,
  });
  return c.json({ ok: true, data: rec }, 201);
});

cases.get("/:id/custody", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const cse = await first<{ customer_id: string }>(c.env.DB, "SELECT customer_id FROM cases WHERE id = ?", id);
  if (!cse) return c.json({ ok: false, error: "Không tìm thấy ca" }, 404);
  const allowed = await referredCustomerIds(c.env.DB, user);
  try { assertViewerCanAccess(cse.customer_id, allowed); } catch (err) {
    return c.json({ ok: false, error: (err as Error).message }, 404);
  }
  const rows = await all(
    c.env.DB,
    `SELECT l.*, tu.full_name AS to_user_name, fu.full_name AS from_user_name
     FROM document_custody_log l
     LEFT JOIN users tu ON tu.id = l.to_user_id LEFT JOIN users fu ON fu.id = l.from_user_id
     WHERE l.case_id = ? ORDER BY l.moved_at DESC`,
    id,
  );
  return c.json({ ok: true, data: redactForViewer(rows, user) });
});

/** Mốc thời gian của case. */
cases.get("/:id/milestones", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const cse = await first<{ customer_id: string }>(c.env.DB, "SELECT customer_id FROM cases WHERE id = ?", id);
  if (!cse) return c.json({ ok: false, error: "Không tìm thấy ca" }, 404);
  const allowed = await referredCustomerIds(c.env.DB, user);
  try { assertViewerCanAccess(cse.customer_id, allowed); } catch (err) {
    return c.json({ ok: false, error: (err as Error).message }, 404);
  }
  const rows = await all(
    c.env.DB,
    `SELECT m.*, u.full_name AS assignee_name FROM case_milestones m LEFT JOIN users u ON u.id = m.assignee_id
     WHERE m.case_id = ? ORDER BY m.sort_order, m.planned_date`,
    id,
  );
  return c.json({ ok: true, data: redactForViewer(rows, user) });
});

cases.post("/:id/milestones/defaults", requireWrite, async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const cse = await first<{ case_number: string }>(c.env.DB, "SELECT case_number FROM cases WHERE id = ?", id);
  if (!cse) return c.json({ ok: false, error: "Không tìm thấy ca" }, 404);
  const created = await ensureDefaultMilestones(c.env.DB, id, user);
  if (created) {
    await writeAudit(c.env.DB, {
      user, action: "create", entityType: "milestone", entityId: id, caseId: id,
      summary: `Tạo ${created} mốc mặc định cho ${cse.case_number}`, request: c.req.raw,
    });
  }
  return c.json({ ok: true, data: { created } });
});

cases.post("/:id/milestones", requireWrite, async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const cse = await first<{ case_number: string }>(c.env.DB, "SELECT case_number FROM cases WHERE id = ?", id);
  if (!cse) return c.json({ ok: false, error: "Không tìm thấy ca" }, 404);
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const key = String(body.milestone_key || "custom");
  if (!MILESTONE_KEYS.includes(key)) return c.json({ ok: false, error: "milestone_key không hợp lệ" }, 400);
  const label = String(body.label || MILESTONE_LABELS[key] || "").trim();
  if (!label) return c.json({ ok: false, error: "Thiếu tên mốc" }, 400);
  let planned: string | null;
  let actual: string | null;
  try {
    planned = isoDate(body.planned_date);
    actual = isoDate(body.actual_date);
  } catch (err) {
    return c.json({ ok: false, error: (err as Error).message }, 400);
  }
  const now = nowIso();
  const maxRow = await first<{ m: number | null }>(c.env.DB, "SELECT MAX(sort_order) AS m FROM case_milestones WHERE case_id = ?", id);
  const rec = {
    id: newId("mst"),
    case_id: id,
    milestone_key: key,
    label,
    planned_date: planned,
    actual_date: actual,
    assignee_id: body.assignee_id ? String(body.assignee_id) : null,
    notes: body.notes ? String(body.notes) : null,
    sort_order: body.sort_order != null ? Number(body.sort_order) : (maxRow?.m ?? 0) + 10,
    created_by: user.id,
    created_at: now,
    updated_at: now,
  };
  try {
    await run(
      c.env.DB,
      `INSERT INTO case_milestones (id, case_id, milestone_key, label, planned_date, actual_date, assignee_id, notes, sort_order, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      rec.id, rec.case_id, rec.milestone_key, rec.label, rec.planned_date, rec.actual_date, rec.assignee_id,
      rec.notes, rec.sort_order, rec.created_by, rec.created_at, rec.updated_at,
    );
  } catch {
    return c.json({ ok: false, error: "Mốc này đã có trong ca; sửa mốc cũ thay vì thêm mới" }, 409);
  }
  await writeAudit(c.env.DB, {
    user, action: "create", entityType: "milestone", entityId: rec.id, caseId: id,
    summary: `Thêm mốc "${label}" cho ${cse.case_number}`, after: rec, request: c.req.raw,
  });
  return c.json({ ok: true, data: rec }, 201);
});

cases.patch("/:id/milestones/:mid", requireWrite, async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const mid = c.req.param("mid");
  const existing = await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM case_milestones WHERE id = ? AND case_id = ?", mid, id);
  if (!existing) return c.json({ ok: false, error: "Không tìm thấy mốc" }, 404);
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const after: Record<string, unknown> = { ...existing };
  const sets: string[] = [];
  const params: unknown[] = [];
  try {
    for (const k of ["label", "planned_date", "actual_date", "assignee_id", "notes", "sort_order"]) {
      if (!(k in body)) continue;
      let v: unknown = body[k] === "" ? null : body[k];
      if (k === "planned_date" || k === "actual_date") v = isoDate(v);
      if (k === "label" && !v) throw badRequest("Tên mốc không được trống");
      sets.push(`${k} = ?`);
      params.push(v);
      after[k] = v;
    }
  } catch (err) {
    return c.json({ ok: false, error: (err as Error).message }, 400);
  }
  if (!sets.length) return c.json({ ok: false, error: "Không có trường nào để cập nhật" }, 400);
  const now = nowIso();
  await run(c.env.DB, `UPDATE case_milestones SET ${sets.join(", ")}, updated_at = ? WHERE id = ?`, ...params, now, mid);
  after.updated_at = now;
  if (existing.milestone_key === "flight" && "planned_date" in body) {
    await run(c.env.DB, "UPDATE cases SET travel_date = ?, updated_at = ? WHERE id = ?", after.planned_date, now, id);
  }
  await writeAudit(c.env.DB, {
    user, action: "update", entityType: "milestone", entityId: mid, caseId: id,
    summary: `Cập nhật mốc "${String(existing.label)}"`, before: existing, after, request: c.req.raw,
  });
  return c.json({ ok: true, data: after });
});

cases.delete("/:id/milestones/:mid", requireWrite, async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const mid = c.req.param("mid");
  const existing = await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM case_milestones WHERE id = ? AND case_id = ?", mid, id);
  if (!existing) return c.json({ ok: false, error: "Không tìm thấy mốc" }, 404);
  await run(c.env.DB, "DELETE FROM case_milestones WHERE id = ?", mid);
  await writeAudit(c.env.DB, {
    user, action: "delete", entityType: "milestone", entityId: mid, caseId: id,
    summary: `Xóa mốc "${String(existing.label)}"`, before: existing, request: c.req.raw,
  });
  return c.json({ ok: true, data: { id: mid, deleted: true } });
});


/**
 * v1.52: gộp các ca tách theo từng bé (cùng ba mẹ) vào 1 ca, để cả chuyến có 1 báo giá.
 * Ca nguồn: bé chuyển sang ca đích (làm bé phụ), giấy tờ của các bé đó, tệp, tài liệu, phản ánh, việc,
 * ghi chú / cuộc gọi chuyển theo; ca nguồn được ẩn với lý do "Đã gộp vào ...".
 * Không gộp nếu ca nguồn đã có thanh toán hoặc hoa hồng (cần xử lý tay). Báo giá của ca nguồn không chuyển.
 */
/** v1.53: việc tự tạo khi ca sang bước mới. Không tạo trùng nếu ca đã có việc cùng tên đang mở. */
const STAGE_TODOS: Record<string, { title: string; who: "document" | "operation" | "sales" }> = {
  deposit: { title: "Lên lịch tiêm / xét nghiệm và xin giấy tờ còn thiếu", who: "document" },
  documents: { title: "Kiểm tra đủ giấy tờ theo yêu cầu nước đến", who: "document" },
  operation: { title: "Đặt chỗ cho bé với hãng bay và xác nhận lịch với ba mẹ", who: "operation" },
  flight: { title: "Nhắn ba mẹ lịch trình ngày bay và giấy tờ mang theo", who: "operation" },
};
async function autoStageTodo(db: D1Database, caseId: string, toStage: string, cs: Record<string, unknown>, user: AppUser) {
  const rule = STAGE_TODOS[toStage];
  if (!rule) return;
  const dup = await first(db, "SELECT 1 AS x FROM todos WHERE case_id = ? AND title = ? AND status = 'open'", caseId, rule.title);
  if (dup) return;
  const owner = rule.who === "document" ? cs.owner_document_id : rule.who === "operation" ? cs.owner_operation_id : cs.owner_sales_id;
  const assignee = String(owner || cs.primary_owner_id || user.id);
  const now = nowIso();
  const tomorrow = new Date(Date.now() + 31 * 3600e3).toISOString().slice(0, 10);
  const id = newId("todo");
  await run(db, `INSERT INTO todos (id, title, description, customer_id, case_id, ticket_id, due_date, status, created_by, created_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, NULL, ?, 'open', ?, ?, ?)`,
    id, rule.title, `Tự tạo khi ca ${String(cs.case_number)} chuyển bước`, cs.customer_id ?? null, caseId, tomorrow, user.id === SYSTEM_USER_ID ? null : user.id, now, now);
  await run(db, "INSERT OR IGNORE INTO todo_assignees (todo_id, user_id) VALUES (?, ?)", id, assignee);
}

cases.post("/:id/merge", requireWrite, async (c) => {
  const user = c.get("user");
  if (user.role !== "admin" && !hasPerm(user, "records.edit")) return c.json({ ok: false, error: "Không có quyền gộp ca" }, 403);
  const db = c.env.DB;
  const targetId = c.req.param("id");
  const body = await c.req.json<{ source_ids?: string[] }>().catch(() => ({} as { source_ids?: string[] }));
  const sourceIds = [...new Set((body.source_ids || []).map(String).filter((x) => x && x !== targetId))];
  if (!sourceIds.length) return c.json({ ok: false, error: "Chọn ít nhất 1 ca để gộp vào" }, 400);
  const target = await first<Record<string, unknown>>(db, "SELECT * FROM cases WHERE id = ?", targetId);
  if (!target) return c.json({ ok: false, error: "Không tìm thấy ca giữ lại" }, 404);
  if (Number(target.is_cancelled) === 1 || target.current_stage === "complete" || target.archived_at) {
    return c.json({ ok: false, error: "Ca giữ lại phải đang mở (chưa hoàn tất, chưa huỷ, chưa ẩn)" }, 400);
  }
  await ensureCasePets(db, targetId);
  const now = nowIso();
  const merged: string[] = [];
  const notes: string[] = [];
  for (const sid of sourceIds) {
    const src = await first<Record<string, unknown>>(db, "SELECT * FROM cases WHERE id = ?", sid);
    if (!src) return c.json({ ok: false, error: "Không tìm thấy ca nguồn" }, 404);
    if (src.customer_id !== target.customer_id) return c.json({ ok: false, error: `Ca ${String(src.case_number)} không cùng ba mẹ` }, 400);
    const money = await first<{ n: number }>(db,
      `SELECT (SELECT COUNT(*) FROM payments WHERE case_id = ?) + (SELECT COUNT(*) FROM commissions WHERE case_id = ?)
            + (SELECT COUNT(*) FROM pet_extra_costs WHERE case_id = ? AND deleted_at IS NULL) AS n`, sid, sid, sid).catch(() => ({ n: 0 }));
    if (Number(money?.n || 0) > 0) {
      return c.json({ ok: false, error: `Ca ${String(src.case_number)} đã có thanh toán, hoa hồng hoặc chi phí phụ. Xử lý tay trước khi gộp.` }, 400);
    }
  }
  for (const sid of sourceIds) {
    const src = (await first<Record<string, unknown>>(db, "SELECT * FROM cases WHERE id = ?", sid))!;
    await ensureCasePets(db, sid);
    const srcPets = await all<{ pet_id: string; travel_mode: string; role: string }>(db,
      "SELECT pet_id, travel_mode, role FROM case_pets WHERE case_id = ? AND removed_at IS NULL", sid);
    if (!srcPets.length && src.pet_id) srcPets.push({ pet_id: String(src.pet_id), travel_mode: String(src.pet_travel_mode || "tbd"), role: "primary" });
    for (const sp of srcPets) {
      const on = await first(db, "SELECT 1 AS x FROM case_pets WHERE case_id = ? AND pet_id = ? AND removed_at IS NULL", targetId, sp.pet_id);
      if (!on) {
        await run(db, `INSERT INTO case_pets (id, case_id, pet_id, role, travel_mode, created_by, created_at, updated_at) VALUES (?, ?, ?, 'secondary', ?, ?, ?, ?)`,
          newId("cpt"), targetId, sp.pet_id, sp.role === "primary" ? String(src.pet_travel_mode || sp.travel_mode || "tbd") : sp.travel_mode || "tbd", user.id, now, now);
      }
      // Giấy tờ của bé: chuyển sang ca đích, đổi khoá để không trùng giấy tờ của bé chính bên ca đích.
      const items = await all<{ id: string; item_key: string; label: string }>(db, "SELECT id, item_key, label FROM case_checklist_items WHERE case_id = ? AND pet_id = ?", sid, sp.pet_id);
      for (const it of items) {
        /* v1.83: giấy tờ của ba mẹ: ca đích đã có thì giữ mục của ca đích (tệp đính kèm chuyển sang mục đó) */
        if (isOwnerLevelItem(it)) {
          const keep = await first<{ id: string }>(db, `SELECT id FROM case_checklist_items WHERE case_id = ? AND (item_key = ? OR item_key LIKE ?) ORDER BY length(item_key) LIMIT 1`, targetId, it.item_key.split("__")[0], `${it.item_key.split("__")[0]}__%`);
          if (keep) { await run(db, "UPDATE attachments SET checklist_item_id = ? WHERE checklist_item_id = ?", keep.id, it.id).catch(() => {}); continue; }
          /* ca đích chưa có: chuyển sang, gắn bé chính của ca đích, mã gốc */
          await run(db, "UPDATE case_checklist_items SET case_id = ?, item_key = ?, pet_id = (SELECT pet_id FROM cases WHERE id = ?), updated_at = ? WHERE id = ?",
            targetId, it.item_key.split("__")[0], targetId, now, it.id);
          continue;
        }
        const key = it.item_key.endsWith(`__${sp.pet_id}`) ? it.item_key : `${it.item_key}__${sp.pet_id}`;
        const clash = await first(db, "SELECT 1 AS x FROM case_checklist_items WHERE case_id = ? AND item_key = ?", targetId, key);
        if (!clash) await run(db, "UPDATE case_checklist_items SET case_id = ?, item_key = ?, updated_at = ? WHERE id = ?", targetId, key, now, it.id);
      }
    }
    // Tệp, tài liệu, phản ánh, việc, bài nộp Tally, ghi chú / cuộc gọi.
    for (const t of ["attachments", "documents", "tickets", "todos", "tasks", "tally_submissions"]) {
      await run(db, `UPDATE ${t} SET case_id = ? WHERE case_id = ?`, targetId, sid).catch(() => {});
    }
    await run(db, "UPDATE activity_logs SET case_id = ? WHERE case_id = ? AND action IN ('call', 'note')", targetId, sid).catch(() => {});
    // Ngày bay / sân bay còn trống ở ca đích thì lấy từ ca nguồn.
    await run(db, `UPDATE cases SET travel_date = COALESCE(travel_date, ?), origin_airport = COALESCE(origin_airport, ?),
                    destination_airport = COALESCE(destination_airport, ?), updated_at = ? WHERE id = ?`,
      src.travel_date ?? null, src.origin_airport ?? null, src.destination_airport ?? null, now, targetId);
    { /* v1.83: ngày bay vừa lấy từ ca nguồn → mốc "Ngày bay" đi theo */
      const t = await first<{ travel_date: string | null }>(db, "SELECT travel_date FROM cases WHERE id = ?", targetId);
      if (t?.travel_date) await syncFlightMilestone(db, targetId, t.travel_date);
    }
    const hasQuote = await first<{ n: number }>(db, "SELECT COUNT(*) AS n FROM case_quotes WHERE case_id = ? AND status <> 'cancelled'", sid).catch(() => ({ n: 0 }));
    if (Number(hasQuote?.n || 0) > 0) notes.push(`Ca ${String(src.case_number)} có báo giá riêng: báo giá đó không chuyển sang, lập lại báo giá cho ca gộp (đủ các bé).`);
    await run(db, `INSERT OR REPLACE INTO case_hidden (case_id, hidden_at, hidden_by, reason) VALUES (?, ?, ?, ?)`,
      sid, now, user.id, `Đã gộp vào ca ${String(target.case_number)}`);
    await writeAudit(db, { user, action: "merge", entityType: "case", entityId: sid, caseId: sid,
      summary: `Gộp ca ${String(src.case_number)} vào ca ${String(target.case_number)}`, request: c.req.raw });
    merged.push(String(src.case_number));
  }
  await instantiateChecklist(db, targetId).catch(() => ({ created: 0 }));
  const renamed = await refreshCaseNumber(db, targetId, user.id);
  await writeAudit(db, { user, action: "merge", entityType: "case", entityId: targetId, caseId: targetId,
    summary: `Gộp ${merged.join(", ")} vào ca ${renamed || String(target.case_number)}`, after: { merged }, request: c.req.raw });
  return c.json({ ok: true, data: { id: targetId, case_number: renamed || target.case_number, merged, notes } });
});

export { cases };
