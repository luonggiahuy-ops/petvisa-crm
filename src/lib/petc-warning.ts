/** Cảnh báo (không chặn) khi cả hai bé cùng chọn cabin (PETC). */
export const DEFAULT_CASE_PET_SETTINGS = { petc_max_kg: 8, carrier_kg: 1.5 };
export type CasePetSettings = typeof DEFAULT_CASE_PET_SETTINGS;
export type PetcPet = { name: string; travel_mode: string; weight_kg: number | null };
export type PetWarning = { level: "warn"; code: "both_petc"; text: string; suggestion: string; heavy: string[]; unknown: string[] } | null;

/** Nhẹ = cân nặng + lồng không quá ngưỡng (mặc định 8 kg gồm lồng 1,5 kg). */
export function petcWarning(pets: PetcPet[], cfg: CasePetSettings): PetWarning {
  const petc = pets.filter((p) => p.travel_mode === "petc");
  if (pets.length < 2 || petc.length < 2) return null;
  const limit = Number(cfg.petc_max_kg) || 8;
  const carrier = Number(cfg.carrier_kg) || 0;
  const heavy = petc.filter((p) => p.weight_kg != null && Number(p.weight_kg) + carrier > limit).map((p) => p.name);
  const unknown = petc.filter((p) => p.weight_kg == null || Number(p.weight_kg) <= 0).map((p) => p.name);
  const lim = `${limit} kg gồm lồng`;
  let suggestion: string;
  if (heavy.length === 2) suggestion = `Cả 2 bé nặng hơn mức cabin (${lim}). Gợi ý: cả 2 bé đi AVIH.`;
  else if (heavy.length === 1) {
    const light = petc.find((p) => !heavy.includes(p.name));
    suggestion = `Bé ${heavy[0]} nặng hơn mức cabin (${lim}). Gợi ý: ${light ? `bé ${light.name} đi PETC, ` : ""}bé ${heavy[0]} đi AVIH; nếu hãng không nhận thì cả 2 bé đi AVIH.`;
  } else if (unknown.length) suggestion = `Chưa đủ cân nặng (${unknown.join(", ")}). Nếu cả 2 bé nhẹ (dưới ${lim}): 1 bé PETC + 1 bé AVIH; nếu nặng: cả 2 bé đi AVIH.`;
  else suggestion = `Cả 2 bé nhẹ (dưới ${lim}). Gợi ý: 1 bé PETC + 1 bé AVIH.`;
  return {
    level: "warn", code: "both_petc",
    text: "Cả 2 bé đang chọn đi cabin (PETC). Thường mỗi hành khách chỉ mang được 1 bé trong cabin.",
    suggestion, heavy, unknown,
  };
}
