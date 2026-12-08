import { first } from "./db";

export type Airport = { iata: string; name: string; city: string; country: string; country_code: string; is_eu: number; is_active: number };

export function normIata(v: unknown): string {
  return String(v ?? "").trim().toUpperCase();
}

export async function getAirport(db: D1Database, code: unknown): Promise<Airport | null> {
  const iata = normIata(code);
  if (!/^[A-Z]{3}$/.test(iata)) return null;
  return first<Airport>(db, "SELECT iata, name, city, country, country_code, is_eu, is_active FROM airports WHERE iata = ?", iata);
}

/**
 * Bộ yêu cầu điểm đến suy từ sân bay đến: nước EU -> dst_eu; nước có bộ yêu cầu riêng -> bộ đó;
 * còn lại -> dst_other (checklist trống, Petvisa kiểm tra thủ công).
 */
export async function templateForAirport(db: D1Database, ap: Airport): Promise<{ id: string; country_code: string }> {
  if (Number(ap.is_eu) === 1) {
    const eu = await first<{ id: string }>(db, "SELECT id FROM destination_templates WHERE id = 'dst_eu' AND is_active = 1");
    if (eu) return { id: eu.id, country_code: "EU" };
  }
  const t = await first<{ id: string; country_code: string }>(
    db,
    "SELECT id, country_code FROM destination_templates WHERE country_code = ? AND is_active = 1 ORDER BY id LIMIT 1",
    ap.country_code,
  );
  if (t) return t;
  return { id: "dst_other", country_code: ap.country_code };
}
