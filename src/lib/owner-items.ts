/* v1.83: giấy tờ của BA MẸ (không phải của bé) — mỗi ca chỉ có 1 mục, không nhân theo từng bé.
   Gồm giấy tờ tuỳ thân (hộ chiếu, CCCD…), vé máy bay của ba mẹ, tờ khai phi thương mại do ba mẹ ký. */
const IDENTITY_KEYS = new Set(["owner_passport", "imp_parent_id", "owner_id_card", "owner_cccd", "owner_identity"]);
const OWNER_KEYS = new Set([...IDENTITY_KEYS, "owner_ticket", "imp_ticket", "owner_declaration"]);

export function baseKey(itemKey: unknown): string {
  return String(itemKey || "").split("__")[0]; // mục theo từng bé có hậu tố __pet_…
}

/** Giấy tờ tuỳ thân của ba mẹ (lưu ở dữ liệu khách). */
export function isIdentityItem(it: { item_key: string; label: string; pet_id?: string | null }): boolean {
  if (IDENTITY_KEYS.has(baseKey(it.item_key))) return true;
  const l = String(it.label || "").toLowerCase();
  if (/thú cưng|pet passport|của bé|\bbé\b/.test(l)) return false;
  return /hộ chiếu|passport|cccd|căn cước|cmnd|chứng minh nhân dân|giấy tờ tu[ỳy] thân/.test(l);
}

/** Mục chỉ cần 1 lần cho cả ca (của ba mẹ). Chỉ xét MÃ mục cố định — không đoán theo tên mục,
    để mục mẫu mới của bé có chữ "hộ chiếu" / "passport" không bị bỏ sót ở bé phụ. */
export function isOwnerLevelItem(it: { item_key: unknown; label?: unknown }): boolean {
  return OWNER_KEYS.has(baseKey(it.item_key));
}

type DbLike = D1Database;
const OPEN_CASE_SQL = `SELECT id FROM cases WHERE customer_id = ? AND current_stage <> 'complete' AND IFNULL(is_cancelled, 0) = 0 AND archived_at IS NULL`;

/** v1.83: khách đã có hộ chiếu của ba mẹ (có ảnh hoặc có số) → mục "Hộ chiếu / giấy tờ tuỳ thân của ba mẹ"
    ở các ca đang mở của khách đang "Thiếu" tự chuyển "Đã nhận". Trả về số mục đã cập nhật. */
export async function syncIdentityFromPassports(db: DbLike, userId: string | null, customerId: string): Promise<number> {
  const has = await db.prepare(
    `SELECT 1 AS x FROM customer_passports WHERE customer_id = ? AND traveler_role = 'primary'
       AND (IFNULL(photo_r2_key, '') <> '' OR IFNULL(passport_number, '') <> '') LIMIT 1`,
  ).bind(customerId).first();
  if (!has) return 0;
  const now = new Date().toISOString();
  const res = await db.prepare(
    `UPDATE case_checklist_items SET status = 'received', received_at = COALESCE(received_at, ?), updated_by = ?, updated_at = ?
     WHERE status = 'missing' AND case_id IN (${OPEN_CASE_SQL})
       AND (CASE WHEN instr(item_key, '__') > 0 THEN substr(item_key, 1, instr(item_key, '__') - 1) ELSE item_key END)
           IN (${[...IDENTITY_KEYS].map(() => "?").join(", ")})`,
  ).bind(now, userId, now, customerId, ...IDENTITY_KEYS).run();
  return Number(res.meta?.changes || 0);
}
