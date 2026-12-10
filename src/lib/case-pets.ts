/** v1.18: bé trong ca (bé chính + bé phụ), loại vận chuyển theo bé, cảnh báo 2 bé cùng PETC. */
import { all, first, run } from "./db";
import { newId, nowIso } from "./ids";
import { getSetting } from "./settings";
import type { AppUser } from "./types";
import { hasPerm } from "./permissions";

export const PET_MODES = ["petc", "avih", "cargo", "tbd"] as const;
/** v1.52: 1 ca nhiều bé (trước đây tối đa 2). */
export const MAX_CASE_PETS = 9;
export { DEFAULT_CASE_PET_SETTINGS, petcWarning } from "./petc-warning";
export type { CasePetSettings, PetWarning } from "./petc-warning";
import { DEFAULT_CASE_PET_SETTINGS, type CasePetSettings } from "./petc-warning";

export type CasePetRow = {
  id: string; case_id: string; pet_id: string; role: "primary" | "secondary"; travel_mode: string;
  name: string; species: string; breed: string | null; sex: string | null; date_of_birth: string | null;
  color: string | null; microchip_number: string | null; weight_kg: number | null; pet_code?: string | null;
};

export function httpErr(status: number, message: string): Error {
  const e = new Error(message);
  (e as Error & { status: number }).status = status;
  return e;
}

/** Ca cũ / ca tạo từ đường khác chưa có dòng bé chính thì tạo; giữ bé chính khớp cases.pet_id. */
export async function ensureCasePets(db: D1Database, caseId: string): Promise<void> {
  const cs = await first<{ pet_id: string | null; pet_travel_mode: string | null; created_at: string }>(
    db, "SELECT pet_id, pet_travel_mode, created_at FROM cases WHERE id = ?", caseId,
  );
  if (!cs || !cs.pet_id) return;
  const prim = await first<{ id: string; pet_id: string }>(db, "SELECT id, pet_id FROM case_pets WHERE case_id = ? AND role = 'primary' AND removed_at IS NULL", caseId);
  const now = nowIso();
  if (!prim) {
    // Bé đang là bé phụ mà lại là bé của ca (đổi bé ngoài luồng): chuyển dòng đó thành bé chính.
    const asSec = await first<{ id: string }>(db, "SELECT id FROM case_pets WHERE case_id = ? AND pet_id = ? AND removed_at IS NULL", caseId, cs.pet_id);
    if (asSec) await run(db, "UPDATE case_pets SET role = 'primary', updated_at = ? WHERE id = ?", now, asSec.id);
    else await run(db, `INSERT INTO case_pets (id, case_id, pet_id, role, travel_mode, created_at, updated_at) VALUES (?, ?, ?, 'primary', ?, ?, ?)`,
      newId("cpt"), caseId, cs.pet_id, cs.pet_travel_mode || "tbd", now, now);
    return;
  }
  if (prim.pet_id !== cs.pet_id) {
    const clash = await first<{ id: string }>(db, "SELECT id FROM case_pets WHERE case_id = ? AND pet_id = ? AND removed_at IS NULL AND id <> ?", caseId, cs.pet_id, prim.id);
    if (clash) {
      // Bé phụ được chọn làm bé của ca: đổi vai hai dòng.
      await run(db, "UPDATE case_pets SET role = 'secondary', updated_at = ? WHERE id = ?", now, prim.id);
      await run(db, "UPDATE case_pets SET role = 'primary', updated_at = ? WHERE id = ?", now, clash.id);
    } else {
      await run(db, "UPDATE case_pets SET pet_id = ?, updated_at = ? WHERE id = ?", cs.pet_id, now, prim.id);
      await run(db, "UPDATE case_checklist_items SET pet_id = ? WHERE case_id = ? AND (pet_id = ? OR pet_id IS NULL)", cs.pet_id, caseId, prim.pet_id);
    }
  }
}

export async function listCasePets(db: D1Database, caseId: string): Promise<CasePetRow[]> {
  await ensureCasePets(db, caseId);
  const sql = (code: string) => `SELECT cp.id, cp.case_id, cp.pet_id, cp.role,
            CASE WHEN cp.role = 'primary' THEN COALESCE(cs.pet_travel_mode, cp.travel_mode, 'tbd') ELSE cp.travel_mode END AS travel_mode,
            p.name, p.species, p.breed, p.sex, p.date_of_birth, p.color, p.microchip_number, p.weight_kg${code}
     FROM case_pets cp JOIN pets p ON p.id = cp.pet_id JOIN cases cs ON cs.id = cp.case_id
     WHERE cp.case_id = ? AND cp.removed_at IS NULL
     ORDER BY CASE cp.role WHEN 'primary' THEN 0 ELSE 1 END`;
  // v1.54: kèm mã tạm của bé (pet_code); bản chưa chạy migration 0034 vẫn chạy được.
  return all<CasePetRow>(db, sql(", p.pet_code"), caseId).catch(() => all<CasePetRow>(db, sql(""), caseId));
}

export async function casePetSettings(db: D1Database): Promise<CasePetSettings> {
  return getSetting(db, "case_pets", DEFAULT_CASE_PET_SETTINGS);
}

/** Admin: mọi ca. Sales: ca mình phụ trách hoặc chưa giao. Vai trò khác có quyền sửa: ca mình đang phụ trách. */
export function canEditCasePets(user: AppUser, cs: Record<string, unknown>): boolean {
  if (user.role === "admin") return true;
  if (!hasPerm(user, "records.edit")) return false;
  const mine = [cs.owner_sales_id, cs.owner_document_id, cs.owner_operation_id].includes(user.id);
  if (user.role === "sales") return mine || !cs.owner_sales_id;
  return mine;
}


/** True khi đã chạy migration 0020. Các chỗ gọi ca nhiều bé phải kiểm tra, để bản không có bảng vẫn chạy. */
const _ready = new WeakMap<object, boolean>();
export async function casePetsReady(db: D1Database): Promise<boolean> {
  const hit = _ready.get(db);
  if (hit != null) return hit;
  const row = await first<{ n: number }>(db, "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'case_pets'");
  const ok = Number(row?.n || 0) > 0;
  _ready.set(db, ok);
  return ok;
}
