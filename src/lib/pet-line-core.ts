/** Dòng tên bé dưới tên ba mẹ trong danh sách ca / khách. */

export type PetRef = { name?: string | null; species?: string | null };

const SPECIES_VI: Record<string, { one: string; many: string }> = {
  cat: { one: "Mèo", many: "mèo" },
  dog: { one: "Chó", many: "chó" },
};

function speciesKey(raw?: string | null): string {
  const s = String(raw || "").trim().toLowerCase();
  if (s === "cat" || s === "mèo" || s === "meo") return "cat";
  if (s === "dog" || s === "chó" || s === "cho") return "dog";
  return "";
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] || "";
  if (names.length === 2) return `${names[0]} & ${names[1]}`;
  return `${names.slice(0, -1).join(", ")} & ${names[names.length - 1]}`;
}

/** "Mèo Bobo", "2 mèo (Bobo & Bibi)", "Mèo Bobo, Chó Kiki". Loài không rõ thì chỉ hiện tên. */
export function formatPetLine(pets: PetRef[] | null | undefined): string {
  const list = (pets || [])
    .map((p) => ({ name: String(p.name || "").trim(), species: speciesKey(p.species) }))
    .filter((p) => p.name);
  if (!list.length) return "";
  const groups: { species: string; names: string[] }[] = [];
  const idx = new Map<string, number>();
  for (const p of list) {
    const key = p.species;
    if (key && idx.has(key)) {
      groups[idx.get(key)!].names.push(p.name);
      continue;
    }
    if (key) idx.set(key, groups.length);
    groups.push({ species: key, names: [p.name] });
  }
  return groups
    .map((g) => {
      const lab = SPECIES_VI[g.species];
      if (!lab) return g.names.join(", ");
      if (g.names.length === 1) return `${lab.one} ${g.names[0]}`;
      return `${g.names.length} ${lab.many} (${joinNames(g.names)})`;
    })
    .join(", ");
}

export function parsePetsJson(raw: unknown): PetRef[] {
  if (Array.isArray(raw)) return raw as PetRef[];
  if (typeof raw === "string" && raw.trim()) {
    try {
      const v = JSON.parse(raw);
      return Array.isArray(v) ? v : [];
    } catch {
      return [];
    }
  }
  return [];
}
