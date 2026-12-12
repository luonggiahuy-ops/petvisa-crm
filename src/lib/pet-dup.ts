import { all } from "./db";

/** Chuẩn hóa số microchip để so trùng: bỏ khoảng trắng, gạch, chấm; viết hoa. */
export function normChip(v: unknown): string {
  return String(v ?? "").replace(/[\s\-.]/g, "").toUpperCase();
}
/** Chuẩn hóa tên bé để so trùng: bỏ dấu cách thừa, chữ thường (giữ dấu tiếng Việt). */
export function normPetName(v: unknown): string {
  return String(v ?? "").normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("vi");
}

export type PetDuplicate = {
  reason: "microchip" | "name_owner";
  pet: {
    id: string; name: string; species: string; breed: string | null; microchip_number: string | null;
    date_of_birth: string | null; owner_names: string | null; is_owner: boolean;
  };
};

type Row = { id: string; name: string; species: string; breed: string | null; microchip_number: string | null; date_of_birth: string | null; owner_names: string | null };
const PET_COLS = `p.id, p.name, p.species, p.breed, p.microchip_number, p.date_of_birth,
  (SELECT GROUP_CONCAT(cu.full_name, ', ') FROM pet_owners po2 JOIN customers cu ON cu.id = po2.customer_id WHERE po2.pet_id = p.id) AS owner_names`;

/**
 * Tìm bé có thể trùng trước khi tạo mới.
 * - Cùng số microchip (đã chuẩn hóa): trùng chắc chắn, không cho tạo.
 * - Cùng tên với một bé của chính khách này: cảnh báo, cho tạo nếu người dùng xác nhận.
 */
export async function findPetDuplicate(
  db: D1Database,
  opts: { customerId?: string | null; name?: string | null; microchip?: unknown; excludeId?: string | null },
): Promise<PetDuplicate | null> {
  const chip = normChip(opts.microchip);
  if (chip) {
    const rows = await all<Row>(
      db,
      `SELECT ${PET_COLS} FROM pets p
       WHERE IFNULL(p.microchip_number, '') <> ''
         AND UPPER(REPLACE(REPLACE(REPLACE(p.microchip_number, ' ', ''), '-', ''), '.', '')) = ?
         AND (? IS NULL OR p.id <> ?) LIMIT 1`,
      chip, opts.excludeId ?? null, opts.excludeId ?? null,
    );
    if (rows[0]) return { reason: "microchip", pet: { ...rows[0], is_owner: await isOwner(db, rows[0].id, opts.customerId) } };
  }
  const name = normPetName(opts.name);
  if (name && opts.customerId) {
    const rows = await all<Row>(
      db,
      `SELECT ${PET_COLS} FROM pets p JOIN pet_owners po ON po.pet_id = p.id WHERE po.customer_id = ? AND (? IS NULL OR p.id <> ?)`,
      opts.customerId, opts.excludeId ?? null, opts.excludeId ?? null,
    );
    const hit = rows.find((r) => normPetName(r.name) === name);
    if (hit) return { reason: "name_owner", pet: { ...hit, is_owner: true } };
  }
  return null;
}

async function isOwner(db: D1Database, petId: string, customerId?: string | null): Promise<boolean> {
  if (!customerId) return false;
  const r = await all<{ x: number }>(db, "SELECT 1 AS x FROM pet_owners WHERE pet_id = ? AND customer_id = ?", petId, customerId);
  return r.length > 0;
}

/** Nội dung trả về 409 thống nhất cho mọi chỗ tạo bé. */
export function petDuplicateBody(dup: PetDuplicate) {
  const p = dup.pet;
  const error = dup.reason === "microchip"
    ? `Số microchip ${p.microchip_number} đã thuộc bé ${p.name}${p.owner_names ? ` (ba mẹ: ${p.owner_names})` : ""}. Hãy gắn bé có sẵn thay vì tạo mới.`
    : `Khách này đã có bé tên ${p.name}. Mở bé có sẵn, hoặc xác nhận đây là bé khác cùng tên.`;
  return { ok: false, code: "pet_duplicate", reason: dup.reason, can_force: dup.reason === "name_owner", error, existing_pet: p, existing_pet_id: p.id };
}
