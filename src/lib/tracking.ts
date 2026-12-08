import { all, first, run } from "./db";
import { newId, nowIso } from "./ids";
import type { AppUser } from "./types";

export const DEPOSIT_STATUSES = ["none", "deposited", "paid_full"] as const;
export const CUSTODY_TYPES = ["staff", "customer", "vet_clinic", "authority", "airline_agent", "courier", "other"] as const;
export const CURRENCIES = ["VND", "USD", "EUR"] as const;

export const CUSTODY_LABELS: Record<string, string> = {
  staff: "Nhân viên Petvisa",
  customer: "Khách hàng",
  vet_clinic: "Phòng khám thú y",
  authority: "Chi cục Chăn nuôi và Thú y",
  airline_agent: "Hãng bay / đại lý",
  courier: "Chuyển phát",
  other: "Khác",
};

export const MILESTONE_LABELS: Record<string, string> = {
  microchip: "Cấy microchip",
  rabies_vaccine: "Tiêm dại",
  rabies_booster: "Tiêm nhắc dại",
  titer_sample: "Lấy mẫu titer",
  titer_result: "Kết quả titer",
  cdc_form: "CDC Dog Import Form",
  import_permit: "Giấy phép nhập cảnh",
  health_cert: "Giấy chứng nhận sức khỏe",
  authority_endorsement: "Chi cục xác nhận",
  flight_booking: "Đặt chỗ bay cho bé",
  flight: "Ngày bay",
  custom: "Mốc khác",
};

export const MILESTONE_KEYS = Object.keys(MILESTONE_LABELS);

/** Canada (anh Huy chốt): mốc "Chi cục xác nhận" chính là giấy kiểm dịch xuất cảnh. */
export const CA_AUTHORITY_LABEL = "Giấy kiểm dịch (Chi cục Thú y cấp)";
export function milestoneLabelFor(key: string, countryCode?: string | null): string {
  if (key === "authority_endorsement" && String(countryCode || "").toUpperCase() === "CA") return CA_AUTHORITY_LABEL;
  return MILESTONE_LABELS[key];
}

/** Trường theo dõi tiền / báo giá có ghi lịch sử. */
export const TRACKED_FIELDS = [
  "quote_amount",
  "currency",
  "quote_date",
  "deposit_status",
  "deposit_amount",
  "deposit_date",
  "paid_full_date",
] as const;

export async function logTracking(
  db: D1Database,
  caseId: string,
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  user: AppUser,
  note?: string | null,
): Promise<number> {
  let n = 0;
  const now = nowIso();
  for (const field of TRACKED_FIELDS) {
    if (!(field in after)) continue;
    const oldV = before[field] == null ? null : String(before[field]);
    const newV = after[field] == null ? null : String(after[field]);
    if (oldV === newV) continue;
    await run(
      db,
      `INSERT INTO case_tracking_log (id, case_id, field, old_value, new_value, note, changed_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      newId("ctl"),
      caseId,
      field,
      oldV,
      newV,
      note ?? null,
      user.id,
      now,
    );
    n++;
  }
  return n;
}

type TemplateFlags = {
  requires_microchip?: number;
  requires_rabies_vaccine?: number;
  requires_titer?: number;
  requires_health_cert?: number;
  requires_import_permit?: number;
  country_code?: string;
};

/** Danh sách mốc mặc định theo mẫu điểm đến (EU cần titer; Mỹ cần CDC form). */
export function defaultMilestoneKeys(t: TemplateFlags | null, species?: string | null): string[] {
  const keys: string[] = [];
  // Mỹ: CDC Dog Import Form và titer/RNATT chỉ áp dụng cho chó (mèo không theo quy định CDC cho chó).
  const usNonDog = Boolean(t && String(t.country_code || "").toUpperCase() === "US" && species && species !== "dog");
  if (!t || Number(t.requires_microchip ?? 1) === 1) keys.push("microchip");
  if (!t || Number(t.requires_rabies_vaccine ?? 1) === 1) keys.push("rabies_vaccine");
  if (t && Number(t.requires_titer) === 1 && !usNonDog) keys.push("titer_sample", "titer_result");
  if (t && String(t.country_code || "").toUpperCase() === "US" && !usNonDog) keys.push("cdc_form");
  if (t && Number(t.requires_import_permit) === 1) keys.push("import_permit");
  if (!t || Number(t.requires_health_cert ?? 1) === 1) keys.push("health_cert");
  keys.push("authority_endorsement", "flight_booking", "flight");
  return keys;
}

export async function ensureDefaultMilestones(db: D1Database, caseId: string, user: AppUser): Promise<number> {
  const cse = await first<{ destination_template_id: string | null; travel_date: string | null; species: string | null }>(
    db,
    "SELECT cs.destination_template_id, cs.travel_date, p.species FROM cases cs LEFT JOIN pets p ON p.id = cs.pet_id WHERE cs.id = ?",
    caseId,
  );
  if (!cse) return 0;
  const tpl = cse.destination_template_id
    ? await first<TemplateFlags>(db, "SELECT * FROM destination_templates WHERE id = ?", cse.destination_template_id)
    : null;
  const existing = new Set(
    (await all<{ milestone_key: string }>(db, "SELECT milestone_key FROM case_milestones WHERE case_id = ?", caseId)).map(
      (r) => r.milestone_key,
    ),
  );
  const now = nowIso();
  let n = 0;
  const keys = defaultMilestoneKeys(tpl, cse.species);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (existing.has(key)) continue;
    await run(
      db,
      `INSERT OR IGNORE INTO case_milestones (id, case_id, milestone_key, label, planned_date, sort_order, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      newId("mst"),
      caseId,
      key,
      milestoneLabelFor(key, tpl?.country_code),
      key === "flight" ? cse.travel_date : null,
      (i + 1) * 10,
      user.id,
      now,
      now,
    );
    n++;
  }
  return n;
}

/** Tiền đã thu ròng (giống paymentState: trừ hoàn tiền) và còn lại so với báo giá. */
/** Số tiền thanh toán quy ra VND (snapshot tỷ giá lúc ghi nhận). */
export const PAYMENT_VND_SQL = `COALESCE(pm.amount_vnd, CASE WHEN IFNULL(pm.currency, 'VND') = 'VND' THEN pm.amount END, 0)`;

export const PAID_TOTAL_SQL = `(SELECT COALESCE(SUM(CASE WHEN pm.kind = 'refund' THEN -${PAYMENT_VND_SQL} ELSE ${PAYMENT_VND_SQL} END), 0)
   FROM payments pm WHERE pm.case_id = cs.id AND pm.paid_at IS NOT NULL)`;

/** Báo giá / cọc quy ra VND của case (cột snapshot; VND cũ chưa backfill thì lấy số gốc). */
export const QUOTE_VND_SQL = `COALESCE(cs.quote_amount_vnd, CASE WHEN IFNULL(cs.currency, 'VND') = 'VND' THEN cs.quote_amount END)`;
export const DEPOSIT_VND_SQL = `COALESCE(cs.deposit_amount_vnd, CASE WHEN IFNULL(cs.currency, 'VND') = 'VND' THEN cs.deposit_amount END, 0)`;

/** Còn lại (VND) = báo giá VND - max(đã thu VND, cọc VND khi đã cọc); 0 khi đã thanh toán đủ. */
export const REMAINING_VND_SQL = `CASE WHEN ${QUOTE_VND_SQL} IS NULL THEN NULL
         WHEN cs.deposit_status = 'paid_full' THEN 0
         ELSE MAX(${QUOTE_VND_SQL} - MAX(${PAID_TOTAL_SQL}, CASE WHEN cs.deposit_status = 'deposited' THEN ${DEPOSIT_VND_SQL} ELSE 0 END), 0)
    END`;

export function isoDate(value: unknown): string | null {
  if (value == null || value === "") return null;
  const s = String(value).trim();
  if (!/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const err = new Error(`Ngày không hợp lệ: ${s} (định dạng YYYY-MM-DD)`);
    (err as Error & { status: number }).status = 400;
    throw err;
  }
  return s.slice(0, 10);
}

export function badRequest(message: string): Error {
  const err = new Error(message);
  (err as Error & { status: number }).status = 400;
  return err;
}
