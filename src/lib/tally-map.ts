/** Hàm thuần cho map Tally: alias điểm đến, khớp trường, sân bay, ghi chú. Không phụ thuộc D1. */

export type TallyField = {
  key: string;
  label?: string;
  type?: string;
  value?: unknown;
  options?: { id: string; text: string }[];
};

/** Chuẩn hóa để so khớp nhãn: bỏ dấu, chữ thường, gộp khoảng trắng. */
export function norm(v: unknown): string {
  return String(v ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Bỏ phần trong ngoặc để so "Số điện thoại (Zalo)" với "Số điện thoại". */
export function normLabel(v: unknown): string {
  return norm(String(v ?? "").replace(/\([^)]*\)/g, " "));
}

export const DEST_ALIASES: Record<string, string[]> = {
  dst_us: [
    "usa", "us", "u s", "u s a", "my", "hoa ky", "hoa ky my", "america",
    "united states", "united states of america", "hop chung quoc", "hoa kỳ",
  ],
  dst_ca: [
    "canada", "ca", "ca-na-da", "ca na da", "gia na dai",
    "Canada", "Ca-na-đa", "Gia Nã Đại", "CA",
  ],
  dst_eu: [
    "eu", "chau au", "lien minh chau au", "europe", "european union", "europa",
    "duc", "germany", "phap", "france", "ha lan", "holland", "netherlands",
    "y", "italia", "italy", "tay ban nha", "spain", "bi", "belgium",
    "ao", "austria", "thuy dien", "sweden", "phan lan", "finland",
    "dan mach", "denmark", "ireland", "bo dao nha", "portugal",
    "ba lan", "poland", "sec", "czech", "czechia", "hungary", "hungari",
    "hy lap", "greece", "romania", "rumani", "bulgaria", "croatia",
    "slovakia", "slovenia", "lithuania", "latvia", "estonia",
    "luxembourg", "malta", "cyprus", "sip",
  ],
  // v1.48: tên tiếng Anh / cách gọi khác của các nước có tên tiếng Việt khác hẳn.
  dst_ge: ["georgia", "gruzia", "gru di a"],
  dst_kr: ["korea", "south korea", "han quoc", "nam han"],
  dst_jp: ["japan", "nhat", "nhat ban"],
  dst_au: ["australia", "uc", "nuoc uc"],
  dst_nz: ["new zealand", "niu di lan", "tan tay lan"],
  dst_gb: ["uk", "united kingdom", "england", "anh quoc", "vuong quoc anh", "britain", "great britain"],
  dst_sg: ["singapore", "sing", "xin ga po"],
  dst_tw: ["taiwan", "dai loan"],
  dst_th: ["thailand", "thai lan"],
  dst_ru: ["russia", "nga", "lien bang nga"],
  dst_ch: ["switzerland", "thuy si"],
};

export function resolveDestinationId(
  text: string,
  dests: { id: string; country_code: string; country_name: string }[],
): string | null {
  const n = norm(text);
  if (!n) return null;
  // "Nước khác" không bao giờ khớp theo chữ (tên dài, dễ khớp nhầm chữ ngắn như "Ý").
  dests = dests.filter((d) => d.id !== "dst_other" && d.country_code !== "XX");
  // 1) Khớp đúng tên / mã / id.
  const exact = dests.find((d) => norm(d.country_name) === n || norm(d.country_code) === n || norm(d.id) === n);
  if (exact) return exact.id;
  // 2) Alias khớp đúng (vd "Georgia" -> Gruzia, "USA" -> Hoa Kỳ).
  const aliasEntries = Object.entries(DEST_ALIASES).filter(([destId]) => dests.some((d) => d.id === destId));
  for (const [destId, aliases] of aliasEntries) {
    if (aliases.some((a) => norm(a) && norm(a) === n)) return destId;
  }
  // 3) Chữ khách gõ CHỨA nguyên tên nước (vd "đi Canada tháng 3"). Lấy tên dài nhất theo nguyên từ
  //    để "Nigeria" không khớp nhầm "Niger".
  const hasWord = (hay: string, needle: string) => (" " + hay + " ").includes(" " + needle + " ");
  const contains = dests
    .filter((d) => { const name = norm(d.country_name); return name.length >= 4 && hasWord(n, name); })
    .sort((a, b) => norm(b.country_name).length - norm(a.country_name).length);
  if (contains.length) return contains[0].id;
  for (const [destId, aliases] of aliasEntries) {
    if (aliases.some((a) => { const x = norm(a); return x.length >= 4 && hasWord(n, x); })) return destId;
  }
  // 4) Tên nước BẮT ĐẦU bằng chữ khách gõ (vd "Liên minh" -> Liên minh châu Âu). Không khớp giữa tên nữa:
  //    v1.48 sửa lỗi "Georgia" bị gán "Nam Georgia và Quần đảo Nam Sandwich".
  if (n.length >= 4) {
    const prefix = dests
      .filter((d) => norm(d.country_name).startsWith(n + " ") || norm(d.country_name) === n)
      .sort((a, b) => norm(a.country_name).length - norm(b.country_name).length);
    if (prefix.length) return prefix[0].id;
  }
  return null;
}

export const AIRPORT_ALIASES: Record<string, string[]> = {
  SGN: ["sgn", "tan son nhat", "tan son nhat tp hcm", "tsn", "ho chi minh", "hcm", "tp hcm", "tphcm", "sai gon"],
  HAN: ["han", "noi bai", "ha noi", "hanoi"],
  DAD: ["dad", "da nang"],
  CXR: ["cxr", "cam ranh", "nha trang"],
  PQC: ["pqc", "phu quoc"],
};

export function resolveAirport(text: string): string | null {
  const raw = String(text || "").trim();
  if (!raw) return null;
  const n = norm(raw);
  for (const [code, aliases] of Object.entries(AIRPORT_ALIASES)) {
    if (aliases.some((a) => {
      const an = norm(a);
      return n === an || (an.length >= 4 && n.includes(an));
    })) return code;
  }
  const m = raw.toUpperCase().match(/\b([A-Z]{3})\b/);
  if (m && !["THE", "AND", "FOR", "BAY"].includes(m[1])) return m[1];
  return raw;
}

export function resolveTravelMode(
  text: string,
  values?: Record<string, string[]>,
): "petc" | "avih" | "cargo" | null {
  const n = norm(text);
  if (!n) return null;
  const map = values || {
    petc: ["petc", "cabin", "di cung tren cabin", "khoang khach"],
    avih: ["avih", "hanh ly", "ky gui", "checked"],
    cargo: ["cargo", "hang hoa"],
  };
  for (const key of ["petc", "avih", "cargo"] as const) {
    const words = map[key] || [];
    if (words.some((w) => {
      const a = norm(w);
      return a && (n === a || n.includes(a));
    })) return key;
  }
  return null;
}

/** Số microchip thật (9–15 chữ số), không phải câu trả lời Có/Chưa. */
export function parseChipNumber(v: unknown): string | null {
  const s = String(v ?? "").trim();
  if (!s) return null;
  const digits = s.replace(/\s/g, "");
  if (/^\d{9,15}$/.test(digits)) return digits;
  return null;
}

export function isNonChipAnswer(v: unknown): boolean {
  const n = norm(v);
  return ["chua", "chua co", "co", "roi", "yes", "no", "chua biet", "da co", "chua ro"].includes(n);
}

export function parseDateOrAge(v: unknown): { date: string | null; ageText: string | null } {
  const s = String(v ?? "").trim();
  if (!s) return { date: null, ageText: null };
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return { date: s.slice(0, 10), ageText: null };
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (m) return { date: `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`, ageText: null };
  return { date: null, ageText: s };
}

export function parseWeightKg(v: unknown): number | null {
  const s = String(v ?? "").replace(",", ".").replace(/[^\d.]/g, " ").trim();
  const m = s.match(/(\d+(?:\.\d+)?)/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 && n < 200 ? Math.round(n * 10) / 10 : null;
}

/** Nhóm bé: "(bé 2)", "(2nd pet)", "(pet 2)", "your 2nd pet", "Pet 2 …". Không hậu tố = bé 1. */
const PET_ORDINAL: Record<string, number> = { first: 1, second: 2, third: 3, "1st": 1, "2nd": 2, "3rd": 3, "4th": 4 };

function petOrdinal(raw: string): number | null {
  const k = String(raw || "").trim().toLowerCase();
  if (PET_ORDINAL[k]) return PET_ORDINAL[k];
  const n = Number(k);
  return Number.isInteger(n) && n >= 1 && n <= 9 ? n : null;
}

export function petIndexFromLabel(label: string): number {
  const s = String(label || "");
  const suffixBe = /\(\s*bé\s*(\d+)\s*\)\s*$/i.exec(s);
  if (suffixBe) return Number(suffixBe[1]);
  const suffixNth = /\(\s*(1st|2nd|3rd|4th|first|second|third)\s+pet\s*\)\s*$/i.exec(s);
  if (suffixNth) return petOrdinal(suffixNth[1]) || 1;
  const suffixPetN = /\(\s*pet\s*(\d+)\s*\)\s*$/i.exec(s);
  if (suffixPetN) return Number(suffixPetN[1]);
  const mid = /\b(?:your\s+)?(1st|2nd|3rd|4th|first|second|third|\d+)\s+pet\b/i.exec(s);
  if (mid) {
    const n = petOrdinal(mid[1]);
    if (n) return n;
  }
  const pref = /^\s*pet\s*(\d+)\b/i.exec(s);
  if (pref) return Number(pref[1]);
  return 1;
}

export function stripPetSuffix(label: string): string {
  return String(label || "")
    .replace(/\s*\(\s*bé\s*\d+\s*\)\s*$/i, "")
    .replace(/\s*\(\s*(?:1st|2nd|3rd|4th|first|second|third)\s+pet\s*\)\s*$/i, "")
    .replace(/\s*\(\s*pet\s*\d+\s*\)\s*$/i, "")
    .trim();
}

/** Đưa nhãn bé 2 (Anh/Việt) về cùng dạng nhãn bé 1 để khớp mapping. */
export function canonicalPetLabel(label: string): string {
  return stripPetSuffix(label)
    .replace(/\byour\s+(1st|2nd|3rd|4th|first|second|third|\d+)\s+pet\b/gi, "your pet")
    .replace(/^\s*pet\s*\d+\s+/i, "")
    .trim();
}

/**
 * Khớp trường: ưu tiên key đúng, rồi nhãn đúng (và nhãn bỏ ngoặc).
 * Không dùng includes() kiểu tham lam — tránh "Microchip" dính "Bé đã có microchip chưa?".
 */
export function findField(fields: TallyField[], candidates: string[], textOf: (f: TallyField) => string): TallyField | null {
  if (!candidates.length) return null;
  for (const cand of candidates) {
    const byKey = fields.find((f) => f.key === cand);
    if (byKey) return byKey;
  }
  const exact = candidates.map(norm).filter(Boolean);
  const exactLabel = candidates.map(normLabel).filter(Boolean);
  for (const n of exact) {
    const hit = fields.find((f) => norm(f.label) === n && textOf(f));
    if (hit) return hit;
  }
  for (const n of exactLabel) {
    const hit = fields.find((f) => normLabel(f.label) === n && textOf(f));
    if (hit) return hit;
  }
  return null;
}

const OPTION_KEY = /_[0-9a-f]{8}-[0-9a-f-]{27}$/i;

export function isPerOptionCheckbox(f: TallyField): boolean {
  if (f.type !== "CHECKBOXES") return false;
  if (OPTION_KEY.test(f.key || "")) return true;
  const label = String(f.label || "");
  return /\(.+\)\s*$/.test(label) && (typeof f.value === "boolean" || f.value === true || f.value === false);
}

export function isConfirmationField(f: TallyField): boolean {
  const n = normLabel(f.label);
  return n === "xac nhan" || n.startsWith("xac nhan ");
}

export function shouldSkipUnmapped(f: TallyField, text: string): boolean {
  if (!text) return true;
  if (f.type === "HIDDEN_FIELDS" || f.type === "CALCULATED_FIELDS" || f.type === "FILE_UPLOAD" || f.type === "SIGNATURE") return true;
  if (isPerOptionCheckbox(f) || isConfirmationField(f)) return true;
  return false;
}

export function formatUnmappedNotes(items: { label: string; value: string }[]): string {
  return items
    .map((x) => `${x.label.replace(/\s+/g, " ").trim()}: ${x.value}`.trim())
    .filter(Boolean)
    .join("\n");
}

/** Tên nước (Việt / Anh) → mã nước, dùng khi điểm đến chưa có bộ yêu cầu riêng. */
export const COUNTRY_ALIASES: Record<string, string[]> = {
  TH: ["thai lan", "thailand", "thai"], SG: ["singapore", "sing", "xin ga po", "singapo"], JP: ["nhat ban", "nhat", "japan"],
  BR: ["brazil", "brasil"], MD: ["moldova", "moldavia"], KR: ["han quoc", "korea", "south korea"], CN: ["trung quoc", "china"],
  TW: ["dai loan", "taiwan"], HK: ["hong kong", "hongkong"], MO: ["ma cao", "macau", "macao"], PH: ["philippines", "phi lip pin", "philippin"],
  MY: ["malaysia", "ma lai", "malaixia"], ID: ["indonesia", "in do ne xi a"], KH: ["campuchia", "cambodia"], LA: ["lao", "laos"],
  MM: ["myanmar", "mien dien"], IN: ["an do", "india"], GB: ["anh", "uk", "united kingdom", "england", "vuong quoc anh", "britain", "great britain", "scotland", "london"],
  CH: ["thuy si", "switzerland"], NO: ["na uy", "norway"], NZ: ["new zealand", "niu di lan"], AU: ["uc", "australia"],
  AE: ["uae", "dubai", "abu dhabi", "united arab emirates", "a rap thong nhat"], TR: ["tho nhi ky", "turkey", "turkiye"], RU: ["nga", "russia"],
  MX: ["mexico"], AR: ["argentina"], CL: ["chile"], CO: ["colombia"], PE: ["peru"], IL: ["israel"], ZA: ["nam phi", "south africa"],
  QA: ["qatar"], SA: ["a rap xe ut", "saudi arabia", "saudi"], IS: ["iceland"], RS: ["serbia"], UA: ["ukraine"], MN: ["mong co", "mongolia"],
  NP: ["nepal"], LK: ["sri lanka"], BD: ["bangladesh"], PK: ["pakistan"], MV: ["maldives"], BN: ["brunei"], EG: ["ai cap", "egypt"],
  KE: ["kenya"], NG: ["nigeria"], MA: ["maroc", "morocco"], ET: ["ethiopia"], FJ: ["fiji"], KW: ["kuwait"], BH: ["bahrain"], OM: ["oman"],
  TL: ["dong timor", "timor leste", "east timor"], US: ["my", "hoa ky", "usa", "united states", "america"], CA: ["canada"],
};

export type ParsedCountry = { code: string; vn: "import" | "domestic" | null };

/** Đoán mã nước từ chữ điểm đến của Tally. "Nhập về Việt Nam" / "Nội địa" → VN. Không đoán được → null. */
export function resolveCountry(text: string, countries: { country: string; country_code: string }[] = []): ParsedCountry | null {
  const n = norm(text);
  if (!n) return null;
  if (/\bnoi dia\b|\bdomestic\b|\bwithin viet ?nam\b/.test(n)) return { code: "VN", vn: "domestic" };
  if (/\bnhap (ve|vao|khau)\b|\bimport\b|\bve viet ?nam\b|\bto viet ?nam\b|\bvao viet ?nam\b/.test(n)) return { code: "VN", vn: "import" };
  if (/^(viet ?nam|vn)$/.test(n)) return { code: "VN", vn: "import" };
  for (const c of countries) if (norm(c.country) === n) return { code: c.country_code, vn: null };
  for (const [code, aliases] of Object.entries(COUNTRY_ALIASES)) if (aliases.some((a) => n === a)) return { code, vn: null };
  const word = (a: string) => new RegExp(`(^| )${a.replace(/ /g, " ")}( |$)`).test(n);
  for (const c of countries) { const cn = norm(c.country); if (cn.length >= 4 && word(cn)) return { code: c.country_code, vn: null }; }
  for (const [code, aliases] of Object.entries(COUNTRY_ALIASES)) if (aliases.some((a) => a.length >= 4 && word(a))) return { code, vn: null };
  return null;
}

export type FormSourceCode = "tally_vi" | "tally_en" | "tally_checklist" | "tally_other";

export type FormSource = {
  code: FormSourceCode;
  form_id: string;
  label: string;
};

const FORM_IDS: Record<string, { code: FormSourceCode; label: string }> = {
  mezzye: { code: "tally_vi", label: "Form Tally tiếng Việt" },
  pexzzz: { code: "tally_en", label: "Form Tally tiếng Anh" },
  x55epv: { code: "tally_checklist", label: "Tally checklist" },
};

/** MeZzyE = form tiếng Việt, pexZzZ = form tiếng Anh, X55EpV = form "Nhận checklist hồ sơ". Form khác → tally_other. */
export function formSource(formId?: string | null, formName?: string | null): FormSource {
  const id = String(formId || "").trim();
  const known = FORM_IDS[id.toLowerCase()];
  if (known) return { code: known.code, form_id: id || known.code, label: known.label };
  const name = norm(formName || "");
  if (/tieng viet|tiếng việt|dang ky tu van/.test(name) && /pet visa/.test(name)) {
    return { code: "tally_vi", form_id: id || "MeZzyE", label: "Form Tally tiếng Việt" };
  }
  if (/pet travel consultation|english/.test(name) && /pet visa/.test(name)) {
    return { code: "tally_en", form_id: id || "pexZzZ", label: "Form Tally tiếng Anh" };
  }
  if (/nhan checklist ho so/.test(name)) {
    return { code: "tally_checklist", form_id: id || "X55EpV", label: "Tally checklist" };
  }
  return { code: "tally_other", form_id: id, label: "Form Tally" };
}

export function formSourceTag(src: FormSource): string {
  return [src.code, src.form_id].filter(Boolean).join(" · ");
}

/** Chuẩn hóa SĐT Việt Nam: giữ số, +84/84/0084 → 0… */
export function normPhone(v: unknown): string {
  let d = String(v ?? "").replace(/\D+/g, "");
  if (!d) return "";
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("84") && d.length >= 9) d = "0" + d.slice(2);
  return d.length >= 8 ? d : "";
}

/** Các dạng SĐT thường gặp để dò trùng (0…, 84…, +84…). */
export function phoneMatchCandidates(v: unknown): string[] {
  const n = normPhone(v);
  if (!n) return [];
  const out = new Set<string>([n]);
  if (n.startsWith("0")) {
    const rest = n.slice(1);
    out.add("84" + rest);
    out.add("+84" + rest);
  }
  return [...out];
}

export function normEmail(v: unknown): string {
  return String(v ?? "").trim().toLowerCase();
}

export type TripKind = "export" | "import" | "domestic";

/** Quốc tế / xuất cảnh → export; nhập về Việt Nam → import; nội địa → domestic. */
export function parseTripKind(text: string | null | undefined): TripKind | null {
  const n = norm(text || "");
  if (!n) return null;
  if (/\bnhap (ve|vao|khau)\b|\bimport\b|\bve viet ?nam\b|\bto viet ?nam\b|\bvao viet ?nam\b/.test(n)) return "import";
  if (/\bnoi dia\b|\bdomestic\b|\bwithin viet ?nam\b/.test(n)) return "domestic";
  if (/\bquoc te\b|\binternational\b|\bxuat (canh|khau)\b/.test(n)) return "export";
  return null;
}

export type FlyingWith = "with" | "without" | "unknown";

export function parseFlyingWith(text: string | null | undefined): FlyingWith | null {
  const n = norm(text || "");
  if (!n) return null;
  if (/\bchua biet\b|\bnot sure\b|\bunknown\b|\btbd\b|\bchưa biết\b/.test(n)) return "unknown";
  if (/^(khong|no|without)$|\bkhong (bay )?cung\b|\bunaccompanied\b|\bnot flying with\b|\bseparately\b/.test(n)) return "without";
  if (/^(co|yes)$|\bbay cung\b|\bflying with\b|\bwith (my )?pet\b|\bcung be\b/.test(n)) return "with";
  if (/\bkhong\b/.test(n)) return "without";
  if (/\bco\b|\byes\b/.test(n)) return "with";
  return null;
}

export function flyingWithLabel(v: FlyingWith | null | undefined): string | null {
  if (v === "with") return "Có, bay cùng bé";
  if (v === "without") return "Không bay cùng bé";
  if (v === "unknown") return "Chưa biết";
  return null;
}

export function caseKindFromTrip(trip: TripKind | null | undefined): "export" | "import" | "domestic" {
  if (trip === "import") return "import";
  if (trip === "domestic") return "domestic";
  return "export";
}

/** Khách đã cho điểm đến (chữ, sân bay, loại chuyến) hoặc ngày bay thì mới đủ điều kiện mở ca. */
export function shouldAutoCreateCase(opts: {
  hasNamedPet: boolean;
  destProvided: boolean;
  travelDate?: string | null;
}): boolean {
  return Boolean(opts.hasNamedPet && (opts.destProvided || opts.travelDate));
}

function uniqStrings(a: string[] = [], b: string[] = []): string[] {
  const out: string[] = [];
  for (const x of [...a, ...b]) if (x && !out.includes(x)) out.push(x);
  return out;
}

export function unionLabelLists(base: string[] = [], extra: string[] = []): string[] {
  return uniqStrings(base, extra);
}

export function unionLabelMap(base: Record<string, string[]> = {}, extra: Record<string, string[]> = {}): Record<string, string[]> {
  const keys = new Set([...Object.keys(base), ...Object.keys(extra)]);
  const out: Record<string, string[]> = {};
  for (const k of keys) out[k] = uniqStrings(base[k], extra[k]);
  return out;
}
