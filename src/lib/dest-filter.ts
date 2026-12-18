import { first } from "./db";
import type { DestFilter } from "./dest-filter-core";

export type { DestFilter } from "./dest-filter-core";
export { destMatchParams, destMatchSql } from "./dest-filter-core";

/**
 * `dest` trên API là id mẫu (dst_dk) hoặc mã nước (DK).
 * Trả về cả hai để một lựa chọn khớp mọi ca đi nước đó.
 */
export async function resolveDestFilter(db: D1Database, raw: string | undefined | null): Promise<DestFilter | null> {
  const v = String(raw || "").trim();
  if (!v) return null;
  const byId = await first<{ id: string; country_code: string | null }>(
    db,
    "SELECT id, country_code FROM destination_templates WHERE id = ?",
    v,
  );
  if (byId) return { id: byId.id, code: String(byId.country_code || "").toUpperCase() };
  const byCode = await first<{ id: string; country_code: string | null }>(
    db,
    `SELECT id, country_code FROM destination_templates
      WHERE upper(country_code) = upper(?) AND IFNULL(is_active, 1) = 1
      ORDER BY CASE WHEN id = ? THEN 0 ELSE 1 END, id
      LIMIT 1`,
    v,
    `dst_${v.toLowerCase()}`,
  );
  if (byCode) return { id: byCode.id, code: String(byCode.country_code || "").toUpperCase() };
  return { id: v, code: /^[A-Za-z]{2}$/.test(v) ? v.toUpperCase() : "" };
}
