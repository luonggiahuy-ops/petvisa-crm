import { all, first, run } from "./db";

/**
 * v1.54: mã tạm của bé (BE-0001...). Bé mới tạo ở bất kỳ đâu (form, Tally, nhập CSV, thêm vào ca) chưa có mã
 * sẽ được cấp mã khi danh sách / chi tiết được mở. Không lỗi nếu chưa chạy migration 0034.
 */
let lastRun = 0;
export async function ensurePetCodes(db: D1Database): Promise<void> {
  if (Date.now() - lastRun < 3000) return; // tránh chạy dồn trong cùng một lượt
  lastRun = Date.now();
  try {
    const missing = await all<{ id: string }>(db, "SELECT id FROM pets WHERE pet_code IS NULL ORDER BY created_at, id LIMIT 200");
    if (!missing.length) return;
    const max = await first<{ n: number | null }>(db, "SELECT MAX(CAST(substr(pet_code, 4) AS INTEGER)) AS n FROM pets WHERE pet_code LIKE 'BE-%'");
    let n = Number(max?.n || 0);
    for (const p of missing) {
      n += 1;
      await run(db, "UPDATE pets SET pet_code = ? WHERE id = ? AND pet_code IS NULL", `BE-${String(n).padStart(4, "0")}`, p.id);
    }
  } catch { /* chưa có cột pet_code */ }
}

/** Mã hiển thị: số chip nếu có, không thì mã tạm. */
export function petIdLabel(p: { microchip_number?: unknown; pet_code?: unknown }): string {
  const chip = String(p.microchip_number || "").trim();
  return chip || String(p.pet_code || "");
}
