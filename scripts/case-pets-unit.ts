import { petcWarning, DEFAULT_CASE_PET_SETTINGS } from "../src/lib/petc-warning.ts";

let fail = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) console.log("PASS  " + name);
  else { console.log("FAIL  " + name + (detail ? " " + detail : "")); fail++; }
}

const cfg = DEFAULT_CASE_PET_SETTINGS;
function pet(name: string, mode: string, kg: number | null, role: "primary" | "secondary" = "primary") {
  return {
    id: "cpt_" + name, case_id: "cas_x", pet_id: "pet_" + name, role, travel_mode: mode,
    name, species: "dog", breed: null, sex: null, date_of_birth: null, color: null, microchip_number: null, weight_kg: kg,
  };
}

check("một bé PETC: không cảnh báo", petcWarning([pet("A", "petc", 3)], cfg) === null);
check("hai bé, một PETC một AVIH: không cảnh báo", petcWarning([pet("A", "petc", 3), pet("B", "avih", 3, "secondary")], cfg) === null);
const light = petcWarning([pet("Luna", "petc", 3), pet("Milo", "petc", 3.5, "secondary")], cfg);
check("cả 2 PETC nhẹ: cảnh báo both_petc", Boolean(light && light.code === "both_petc"));
check("cả 2 PETC nhẹ: gợi ý 1 PETC + 1 AVIH", Boolean(light && /1 bé PETC \+ 1 bé AVIH/.test(light.suggestion)));
const heavy = petcWarning([pet("A", "petc", 12), pet("B", "petc", 11, "secondary")], cfg);
check("cả 2 PETC nặng: gợi ý cả 2 AVIH", Boolean(heavy && /cả 2 bé đi AVIH/.test(heavy.suggestion || "")));
const mixed = petcWarning([pet("A", "petc", 3), pet("B", "petc", 12, "secondary")], cfg);
check("một bé nặng: gợi ý bé nặng AVIH", Boolean(mixed && /bé B đi AVIH/.test(mixed.suggestion || "") && mixed.heavy.includes("B")));
const unknown = petcWarning([pet("A", "petc", null), pet("B", "petc", 3, "secondary")], cfg);
check("thiếu cân nặng: gợi ý đủ hai trường hợp", Boolean(unknown && /Chưa đủ cân nặng/.test(unknown.suggestion || "") && unknown.unknown.includes("A")));

if (fail) { console.log("Result: failed " + fail); process.exit(1); }
console.log("Result: 7 passed");
