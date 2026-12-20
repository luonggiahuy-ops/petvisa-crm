/** Nước đến đang lọc: id mẫu điểm đến (có thể rỗng) và mã nước (US, DK, EU, XX…). */
export type DestFilter = { id: string; code: string };

/**
 * Ca khớp nước đến khi:
 * - đúng mẫu điểm đến đã chọn, hoặc
 * - mã nước của ca / mẫu trùng mã đã chọn (mọi mẫu của nước đó), hoặc
 * - sân bay đến thuộc nước đó.
 * EU và "Nước khác" (XX) không kéo theo mọi sân bay châu Âu / nước lạ.
 * Không cần JOIN sẵn `destination_templates`: mã mẫu nằm trong subquery.
 * Mã rỗng không khớp ca thiếu nước đến.
 */
export function destMatchSql(cs = "cs"): string {
  return `(
    (${cs}.destination_template_id = ? AND ? <> '')
    OR (? <> '' AND upper(IFNULL(${cs}.destination_country_code, '')) = ?)
    OR (? <> '' AND EXISTS (
      SELECT 1 FROM destination_templates dt
      WHERE dt.id = ${cs}.destination_template_id
        AND upper(IFNULL(dt.country_code, '')) = ?
    ))
    OR (
      ? NOT IN ('EU', 'XX', '')
      AND EXISTS (
        SELECT 1 FROM airports ap
        WHERE upper(ap.iata) = upper(IFNULL(${cs}.destination_airport, ''))
          AND upper(ap.country_code) = ?
      )
    )
  )`;
}

export function destMatchParams(f: DestFilter): string[] {
  const id = f.id || "";
  const code = String(f.code || "").toUpperCase();
  return [id, id, code, code, code, code, code, code];
}
