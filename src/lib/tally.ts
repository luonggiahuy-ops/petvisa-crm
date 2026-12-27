import { refreshCaseNumber } from "./case-number";
import { getAirport, templateForAirport } from "./airports";
import { all, first, run } from "./db";
import { newId, nowIso } from "./ids";
import type { AppUser } from "./types";
import { SYSTEM_USER_ID } from "./permissions";
import { writeAudit } from "./audit";
import { MAX_ATTACHMENT_BYTES, allowedFileType, safeName } from "./files";
import { MAX_CASE_PETS, casePetsReady } from "./case-pets";
import { instantiateChecklist } from "./checklist";
import {
  type FlyingWith,
  type FormSource,
  type TallyField,
  type TripKind,
  canonicalPetLabel,
  caseKindFromTrip,
  findField,
  flyingWithLabel,
  formSource,
  formSourceTag,
  formatUnmappedNotes,
  isNonChipAnswer,
  norm,
  normEmail,
  normPhone,
  parseChipNumber,
  parseDateOrAge,
  parseFlyingWith,
  parseTripKind,
  parseWeightKg,
  petIndexFromLabel,
  phoneMatchCandidates,
  resolveAirport,
  resolveCountry,
  resolveDestinationId,
  resolveTravelMode,
  shouldAutoCreateCase,
  shouldSkipUnmapped,
} from "./tally-map";

export type { TallyField } from "./tally-map";
export { formSource, formSourceTag, norm, normEmail, normPhone } from "./tally-map";

export type TallyPayload = {
  eventId?: string;
  eventType?: string;
  createdAt?: string;
  data?: {
    responseId?: string;
    submissionId?: string;
    formId?: string;
    formName?: string;
    createdAt?: string;
    submissionPreviewUrl?: string;
    submissionPdfUrl?: string;
    fields?: TallyField[];
  };
};

export type { TallyMapping } from "./tally-defaults";
export { DEFAULT_MAPPING, mergeMapping, validateMapping } from "./tally-defaults";
import { DEFAULT_MAPPING, mergeMapping, validateMapping, type TallyMapping } from "./tally-defaults";
import { CASE_NOT_HIDDEN_SQL } from "./case-hidden";

/** Ghi chú cho ca đi nước chưa có mẫu giấy tờ: nhắc nhân viên checklist đang trống. */
export const NO_REQUIREMENTS_NOTE = "Chưa có bộ yêu cầu nhập cảnh riêng: checklist để trống, Petvisa kiểm tra yêu cầu và thêm giấy tờ thủ công.";

export async function loadMapping(db: D1Database): Promise<TallyMapping> {
  const row = await first<{ value_json: string }>(db, "SELECT value_json FROM app_settings WHERE key = 'tally_mapping'");
  if (!row) return DEFAULT_MAPPING;
  try {
    return mergeMapping(validateMapping(JSON.parse(row.value_json)));
  } catch {
    return DEFAULT_MAPPING;
  }
}

/** Giá trị hiển thị của một trường Tally (lựa chọn → text, tệp → danh sách tên). */
export function fieldText(f: TallyField): string {
  const v = f.value;
  if (v == null) return "";
  if (Array.isArray(v)) {
    if (v.length && typeof v[0] === "object") return (v as { name?: string }[]).map((x) => x.name || "").join(", ");
    const opts = f.options || [];
    return (v as unknown[]).map((id) => opts.find((o) => o.id === id)?.text ?? String(id)).join(", ");
  }
  if (typeof v === "object") return JSON.stringify(v);
  return String(v).trim();
}

export type MappedPet = {
  name?: string;
  species?: string;
  breed?: string;
  date_of_birth?: string;
  age_text?: string;
  microchip_number?: string;
  weight_kg?: number;
  sex?: string;
  color?: string;
  notes?: string;
  index: number;
};

export type MappedSubmission = {
  customer: Record<string, string>;
  pet: Record<string, string>;
  pets: MappedPet[];
  destination_text: string | null;
  destination_id: string | null;
  /** v1.14: mã nước khi điểm đến là "Nước khác" (dst_other); null = chưa rõ (XX). */
  destination_country_code?: string | null;
  /** v1.14: ghi chú khi mở ca "Nước khác" (nước chưa có bộ yêu cầu / chưa rõ nước). */
  destination_note?: string | null;
  travel_date: string | null;
  origin_airport: string | null;
  destination_airport: string | null;
  pet_travel_mode: "petc" | "avih" | "cargo" | null;
  notes: string | null;
  files: { field: string; name: string; url: string; mimeType?: string; size?: number; pet_index?: number }[];
  matched_fields: Record<string, string>;
  unmapped_fields: { label: string; value: string }[];
  form_source: FormSource;
  trip_type: TripKind | null;
  case_kind: "export" | "import" | "domestic";
  flying_with: FlyingWith | null;
  pet_count: string | null;
  dest_provided: boolean;
};

function speciesOf(raw: string, mapping: TallyMapping): string {
  const n = norm(raw);
  let sp = "other";
  for (const [key, words] of Object.entries(mapping.species_values || {})) {
    if (words.some((w) => n.includes(norm(w)))) {
      sp = key;
      break;
    }
  }
  return ["dog", "cat", "other"].includes(sp) ? sp : "other";
}

function mapOnePet(fields: TallyField[], mapping: TallyMapping, index: number, used: Set<string>, matched: Record<string, string>): MappedPet {
  const pet: MappedPet = { index };
  const pick = (target: string, cands: string[] | undefined): string => {
    const f = findField(fields, cands || [], fieldText);
    if (!f) return "";
    used.add(f.key);
    matched[index === 1 ? `pet.${target}` : `pet${index}.${target}`] = f.label || f.key;
    return fieldText(f);
  };
  for (const [k, cands] of Object.entries(mapping.pet)) {
    if (k === "weight_kg" || k === "date_of_birth" || k === "microchip_number") continue;
    const v = pick(k, cands);
    if (v) (pet as Record<string, unknown>)[k] = v;
  }
  if (pet.species) pet.species = speciesOf(pet.species, mapping);
  const dobRaw = pick("date_of_birth", mapping.pet.date_of_birth);
  if (dobRaw) {
    const parsed = parseDateOrAge(dobRaw);
    if (parsed.date) pet.date_of_birth = parsed.date;
    else if (parsed.ageText) pet.age_text = parsed.ageText;
  }
  const chipRaw = pick("microchip_number", mapping.pet.microchip_number);
  const chip = parseChipNumber(chipRaw);
  if (chip) pet.microchip_number = chip;
  else if (chipRaw && isNonChipAnswer(chipRaw)) {
    pet.notes = [pet.notes, `Microchip: ${chipRaw}`].filter(Boolean).join(" · ");
  } else if (chipRaw) {
    // Không phải số chip hợp lệ (ví dụ "Chưa") — không ghi vào microchip_number.
    pet.notes = [pet.notes, `Microchip: ${chipRaw}`].filter(Boolean).join(" · ");
  }
  const wRaw = pick("weight_kg", mapping.pet.weight_kg);
  const w = parseWeightKg(wRaw);
  if (w != null) pet.weight_kg = w;
  if (pet.age_text) pet.notes = [pet.notes, `Tuổi (từ form): ${pet.age_text}`].filter(Boolean).join(" · ");
  return pet;
}

export async function mapSubmission(db: D1Database, payload: TallyPayload, mapping: TallyMapping): Promise<MappedSubmission> {
  const fields = payload.data?.fields || [];
  const used = new Set<string>();
  const matched: Record<string, string> = {};
  const pick = (target: string, cands: string[] | undefined, pool = fields): string => {
    const f = findField(pool, cands || [], fieldText);
    if (!f) return "";
    used.add(f.key);
    matched[target] = f.label || f.key;
    return fieldText(f);
  };
  const customer: Record<string, string> = {};
  for (const [k, cands] of Object.entries(mapping.customer)) {
    const v = pick(`customer.${k}`, cands);
    if (v) customer[k] = v;
  }

  const maxPet = Math.max(1, ...fields.map((f) => petIndexFromLabel(f.label || "")));
  const pets: MappedPet[] = [];
  for (let i = 1; i <= maxPet; i++) {
    const group = fields.filter((f) => petIndexFromLabel(f.label || "") === i).map((f) => ({
      ...f,
      label: canonicalPetLabel(f.label || ""),
    }));
    // Với bé 1, cũng thử cả trường gốc (nhãn chưa strip) — group đã là idx 1.
    const mapped = mapOnePet(group, mapping, i, used, matched);
    if (mapped.name || mapped.microchip_number || i === 1) pets.push(mapped);
  }
  // Bỏ bé 1 rỗng nếu không có tên và không có bé nào khác? Giữ bé 1 để tương thích.
  const destText = pick("destination", mapping.destination) || null;
  const destAirRaw = pick("destination_airport", mapping.destination_airport);
  const originRaw = pick("origin_airport", mapping.origin_airport);
  const tripRaw = pick("trip_type", mapping.trip_type);
  const flyRaw = pick("flying_with", mapping.flying_with);
  const countRaw = pick("pet_count", mapping.pet_count);
  let travel = pick("travel_date", mapping.travel_date) || null;
  if (travel && !/^\d{4}-\d{2}-\d{2}/.test(travel)) travel = null;
  const tripKind = parseTripKind(tripRaw) || parseTripKind(destText);
  const flying = parseFlyingWith(flyRaw);
  const dests = await all<{ id: string; country_code: string; country_name: string }>(
    db,
    "SELECT id, country_code, country_name FROM destination_templates WHERE is_active = 1",
  );
  const hintText = destText
    || (tripKind === "import" ? "Nhập về Việt Nam" : tripKind === "domestic" ? "Nội địa Việt Nam" : null);
  let destinationId = destText ? resolveDestinationId(destText, dests) : (hintText ? resolveDestinationId(hintText, dests) : null);
  let destCountry: string | null = null;
  let destNote: string | null = null;
  const destProvided = Boolean(destText || destAirRaw || tripRaw);
  if (!destinationId && dests.some((d) => d.id === "dst_other") && (destProvided || travel)) {
    // Chỉ gắn dst_other khi khách đã cho điểm đến, loại chuyến, sân bay, hoặc ngày bay.
    const sourceText = destText || hintText;
    const QUOTE = sourceText ? `"${sourceText}"` : "";
    const other = NO_REQUIREMENTS_NOTE;
    const apCode = destAirRaw ? resolveAirport(destAirRaw) : null;
    const ap = apCode ? await getAirport(db, apCode) : null;
    if (ap) {
      destinationId = (await templateForAirport(db, ap)).id;
      destCountry = ap.country_code;
      if (destinationId === "dst_other") destNote = `Điểm đến từ Tally${QUOTE ? " " + QUOTE : ""}: ${ap.country} (sân bay ${ap.iata}). ${other}`;
    } else {
      const countries = await all<{ country_code: string; country: string; is_eu: number }>(
        db,
        "SELECT country_code, MIN(country) AS country, MAX(is_eu) AS is_eu FROM airports GROUP BY country_code",
      ).catch(() => [] as { country_code: string; country: string; is_eu: number }[]);
      const pc = sourceText ? resolveCountry(sourceText, countries) : null;
      if (pc) {
        const row = countries.find((c) => c.country_code === pc.code);
        const tpl = Number(row?.is_eu) === 1 && dests.some((d) => d.id === "dst_eu") ? "dst_eu" : dests.find((d) => d.country_code === pc.code)?.id;
        destinationId = tpl || "dst_other";
        destCountry = pc.code;
        if (destinationId === "dst_other") {
          const name = pc.code === "VN" ? (pc.vn === "domestic" ? "Việt Nam (bay nội địa)" : "Việt Nam (nhập về Việt Nam)") : row?.country || sourceText;
          destNote = `Điểm đến từ Tally ${QUOTE}: ${name}. ${other}`;
        }
      } else {
        destinationId = "dst_other";
        destNote = sourceText
          ? `Điểm đến từ Tally ${QUOTE} chưa xác định được nước. Chọn sân bay đến ở mục Tuyến bay để cập nhật nước đến.`
          : "Bài nộp Tally có ngày bay nhưng chưa có điểm đến. Chọn sân bay đến ở mục Tuyến bay để cập nhật nước đến.";
      }
    }
  }
  const notesField = pick("notes", mapping.notes) || null;
  const modeRaw = pick("pet_travel_mode", mapping.pet_travel_mode);
  const files: MappedSubmission["files"] = [];
  const wanted = mapping.file_fields === "all" || !mapping.file_fields ? null : mapping.file_fields.map(norm);
  for (const f of fields) {
    if (f.type !== "FILE_UPLOAD" && f.type !== "SIGNATURE") continue;
    if (wanted && !wanted.includes(norm(f.label)) && !wanted.includes(norm(f.key))) continue;
    if (!Array.isArray(f.value)) continue;
    used.add(f.key);
    const pIdx = petIndexFromLabel(f.label || "");
    for (const item of f.value as { name?: string; url?: string; mimeType?: string; size?: number }[]) {
      if (item && item.url) files.push({ field: f.label || f.key, name: item.name || "tally-file", url: item.url, mimeType: item.mimeType, size: item.size, pet_index: pIdx });
    }
  }
  const unmapped = fields
    .filter((f) => !used.has(f.key) && !shouldSkipUnmapped(f, fieldText(f)))
    .map((f) => ({ label: f.label || f.key, value: fieldText(f) }));
  const extras: string[] = [];
  const flyLabel = flyingWithLabel(flying);
  if (flyLabel) extras.push(`Bay cùng bé: ${flyLabel}`);
  if (countRaw) extras.push(`Số lượng bé (form): ${countRaw}`);
  if (tripRaw && tripKind) {
    const tripLabel = tripKind === "import" ? "Ca nhập" : tripKind === "domestic" ? "Bay nội địa Việt Nam" : "Ca xuất";
    extras.push(`Loại chuyến: ${tripLabel}`);
  }
  const src = formSource(payload.data?.formId, payload.data?.formName);
  extras.push(`Nguồn: ${src.label}${src.form_id ? ` (${src.form_id})` : ""}`);
  const noteParts = [notesField, extras.join(" · "), formatUnmappedNotes(unmapped)].filter(Boolean);
  const notes = noteParts.length ? noteParts.join("\n") : null;
  const firstPet = pets.find((p) => p.name) || pets[0] || { index: 1 };
  const petRecord: Record<string, string> = {};
  for (const [k, v] of Object.entries(firstPet)) {
    if (k === "index" || k === "notes" || k === "age_text" || k === "weight_kg") continue;
    if (v) petRecord[k] = String(v);
  }
  if (firstPet.weight_kg != null) petRecord.weight_kg = String(firstPet.weight_kg);
  return {
    customer,
    pet: petRecord,
    pets,
    destination_text: destText,
    destination_id: destinationId,
    destination_country_code: destCountry,
    destination_note: destNote,
    travel_date: travel ? travel.slice(0, 10) : null,
    origin_airport: originRaw ? resolveAirport(originRaw) : null,
    destination_airport: destAirRaw ? resolveAirport(destAirRaw) : null,
    pet_travel_mode: modeRaw ? resolveTravelMode(modeRaw, mapping.travel_mode_values) : null,
    notes,
    files,
    matched_fields: matched,
    unmapped_fields: unmapped,
    form_source: src,
    trip_type: tripKind,
    case_kind: caseKindFromTrip(tripKind),
    flying_with: flying,
    pet_count: countRaw || null,
    dest_provided: destProvided,
  };
}

/** Chỉ tải tệp từ kho của Tally (chặn SSRF). Khi dev local cho phép mọi http(s). */
export function isAllowedFileUrl(url: string, devMode: boolean): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (devMode) return u.protocol === "http:" || u.protocol === "https:";
  if (u.protocol !== "https:") return false;
  if (u.hostname === "tally.so" || u.hostname.endsWith(".tally.so")) return true;
  return u.hostname === "storage.googleapis.com" && u.pathname.startsWith("/tally-");
}

export { tallySigningSecrets, verifyTallySignature, verifyTallySignatureAny } from "./tally-sign";

export type ProcessPetResult = {
  pet_id: string;
  pet_match: "created" | "existing";
  case_id: string | null;
  case_match: "created" | "existing" | null;
  name: string;
  index: number;
};

export type ProcessResult = {
  customer_id: string | null;
  customer_match: "created" | "existing" | null;
  pet_id: string | null;
  pet_match: "created" | "existing" | null;
  case_id: string | null;
  case_match: "created" | "existing" | null;
  pets: ProcessPetResult[];
  warnings: string[];
};

export type CaseCreator = (body: Record<string, unknown>) => Promise<Record<string, unknown>>;

function petNotes(mapped: MappedPet): string {
  const parts = ["Nhập từ Tally"];
  if (mapped.notes) parts.push(mapped.notes);
  return parts.join(" · ");
}

async function hasColumn(db: D1Database, table: string, column: string): Promise<boolean> {
  const rows = await all<{ name: string }>(db, `PRAGMA table_info(${table})`);
  return rows.some((r) => r.name === column);
}

type CustomerRow = {
  id: string;
  full_name: string | null;
  phone: string | null;
  email: string | null;
  zalo_id: string | null;
  city: string | null;
  notes: string | null;
  source: string | null;
  source_detail: string | null;
};

async function findCustomerByPhoneOrEmail(db: D1Database, phone: string, email: string): Promise<{ id: string; by: "phone" | "email" } | null> {
  if (phone) {
    const cands = phoneMatchCandidates(phone);
    const rows = await all<{ id: string; phone: string | null }>(db, "SELECT id, phone FROM customers WHERE phone IS NOT NULL AND phone <> ''");
    const hit = rows.find((r) => {
      const n = normPhone(r.phone);
      return n === phone || cands.includes(String(r.phone || "")) || (n && cands.includes(n));
    });
    if (hit) return { id: hit.id, by: "phone" };
  }
  if (email) {
    const hit = await first<{ id: string }>(db, "SELECT id FROM customers WHERE lower(trim(email)) = ? LIMIT 1", email);
    if (hit) return { id: hit.id, by: "email" };
  }
  return null;
}

async function fillCustomerEmpty(
  db: D1Database,
  customerId: string,
  incoming: Record<string, string>,
  notes: string | null,
  sourceDetail: string | null,
  actor: AppUser,
  request?: Request,
): Promise<void> {
  const cur = await first<CustomerRow>(
    db,
    "SELECT id, full_name, phone, email, zalo_id, city, notes, source, source_detail FROM customers WHERE id = ?",
    customerId,
  );
  if (!cur) return;
  const changes: string[] = [];
  const next: Record<string, string | null> = {
    full_name: cur.full_name,
    phone: cur.phone,
    email: cur.email,
    zalo_id: cur.zalo_id,
    city: cur.city,
    notes: cur.notes,
    source_detail: cur.source_detail,
  };
  const fill = (field: string, label: string, value: string | null | undefined) => {
    const v = value == null ? "" : String(value).trim();
    if (!v) return;
    const prev = String(next[field] || "").trim();
    if (prev) return;
    // Không ghi email/SĐT nếu đã thuộc khách khác.
    next[field] = field === "email" ? normEmail(v) : field === "phone" ? (normPhone(v) || v) : v;
    changes.push(`${label}: bổ sung "${next[field]}"`);
  };
  const incPhone = normPhone(incoming.phone) || (incoming.phone || "").trim();
  const incEmail = normEmail(incoming.email);
  if (incPhone && !String(cur.phone || "").trim()) {
    const clash = (await all<{ id: string; phone: string | null }>(db, "SELECT id, phone FROM customers WHERE id <> ? AND phone IS NOT NULL AND phone <> ''", customerId))
      .find((r) => normPhone(r.phone) === normPhone(incPhone));
    if (!clash) fill("phone", "SĐT", incPhone);
  }
  if (incEmail) {
    if (!String(cur.email || "").trim()) {
      const clash = await first<{ id: string }>(db, "SELECT id FROM customers WHERE id <> ? AND lower(trim(email)) = ? LIMIT 1", customerId, incEmail);
      if (!clash) fill("email", "Email", incEmail);
    }
  }
  const placeholder = !cur.full_name || /^khách từ tally$/i.test(cur.full_name.trim());
  if (incoming.full_name && placeholder) {
    next.full_name = incoming.full_name.trim();
    changes.push(`Họ tên: bổ sung "${next.full_name}"`);
  }
  fill("zalo_id", "Zalo", incoming.zalo_id);
  fill("city", "Tỉnh / thành", incoming.city);
  const prevNotes = String(cur.notes || "");
  if (notes && !prevNotes.includes(notes.slice(0, 80))) {
    next.notes = [prevNotes, notes].filter(Boolean).join("\n\n");
    changes.push("Ghi chú: thêm nội dung từ form");
  }
  if (sourceDetail && !String(cur.source_detail || "").trim()) {
    next.source_detail = sourceDetail;
    changes.push("Chi tiết nguồn: bổ sung nguồn form Tally");
  }
  if (!changes.length) return;
  await run(
    db,
    `UPDATE customers SET full_name = ?, phone = ?, email = ?, zalo_id = ?, city = ?, notes = ?, source_detail = ?, updated_at = ? WHERE id = ?`,
    next.full_name,
    next.phone,
    next.email,
    next.zalo_id,
    next.city,
    next.notes,
    next.source_detail,
    nowIso(),
    customerId,
  );
  await writeAudit(db, {
    user: actor,
    action: "update",
    entityType: "customer",
    entityId: customerId,
    summary: `Cập nhật khách từ Tally (chỉ điền ô trống): ${changes.join("; ")}`,
    before: { full_name: cur.full_name, phone: cur.phone, email: cur.email, city: cur.city, source_detail: cur.source_detail },
    after: next,
    request,
  });
}

async function findSimilarOpenCase(
  db: D1Database,
  customerId: string,
  petIds: string[],
  destinationId: string | null,
  destCountry: string | null,
): Promise<{ id: string } | null> {
  if (!customerId || !destinationId) return null;
  const petList = petIds.filter(Boolean);
  const otherCode = destinationId === "dst_other" ? (destCountry || "XX") : null;
  const destSpecific = destinationId !== "dst_other" || (otherCode != null && otherCode !== "XX");
  const params: unknown[] = [customerId];
  const destSql = otherCode
    ? "cs.destination_template_id = 'dst_other' AND IFNULL(cs.destination_country_code, 'XX') = ?"
    : "cs.destination_template_id = ?";
  params.push(otherCode || destinationId);
  let matchSql = `(${destSql})`;
  // Cùng điểm đến. Nếu điểm đến cụ thể (không phải XX) thì gộp cả ca chưa có bé này.
  // Nếu chỉ là Nước khác / XX thì chỉ gộp khi trùng bé — tránh gộp ca Nhật với ca điểm lạ.
  if (!destSpecific) {
    if (!petList.length) return null;
    const ph = petList.map(() => "?").join(",");
    matchSql = `(${destSql} AND (cs.pet_id IN (${ph}) OR cp.pet_id IN (${ph})))`;
    params.push(...petList, ...petList);
  }
  return first<{ id: string }>(
    db,
    `SELECT cs.id FROM cases cs
     LEFT JOIN case_pets cp ON cp.case_id = cs.id AND cp.removed_at IS NULL
     WHERE cs.customer_id = ?
       AND IFNULL(cs.is_cancelled, 0) = 0
       AND IFNULL(cs.current_stage, '') <> 'complete'
       AND cs.archived_at IS NULL AND ${CASE_NOT_HIDDEN_SQL}
       AND ${matchSql}
     ORDER BY cs.created_at DESC LIMIT 1`,
    ...params,
  );
}

async function attachSecondaryPet(
  db: D1Database,
  caseId: string,
  petId: string,
  travelMode: string | null,
  actor: AppUser,
): Promise<boolean> {
  if (!(await casePetsReady(db))) return false;
  const onCase = await first<{ id: string }>(
    db,
    "SELECT id FROM case_pets WHERE case_id = ? AND pet_id = ? AND removed_at IS NULL",
    caseId,
    petId,
  );
  if (onCase) return false;
  const n = await first<{ n: number }>(db, "SELECT COUNT(*) AS n FROM case_pets WHERE case_id = ? AND removed_at IS NULL", caseId);
  if (Number(n?.n || 0) >= MAX_CASE_PETS) return false;
  const now = nowIso();
  await run(
    db,
    `INSERT OR IGNORE INTO case_pets (id, case_id, pet_id, role, travel_mode, created_by, created_at, updated_at)
     VALUES (?, ?, ?, 'secondary', ?, ?, ?, ?)`,
    newId("cpt"),
    caseId,
    petId,
    travelMode || "tbd",
    actor.id === SYSTEM_USER_ID ? null : actor.id,
    now,
    now,
  );
  await instantiateChecklist(db, caseId).catch(() => ({ created: 0 }));
  await run(db, "UPDATE cases SET updated_at = ? WHERE id = ?", now, caseId);
  await refreshCaseNumber(db, caseId, actor.id === SYSTEM_USER_ID ? null : actor.id).catch(() => null); // v1.52
  return true;
}

async function setCaseIntakeSource(db: D1Database, caseId: string, source: string): Promise<void> {
  if (!(await hasColumn(db, "cases", "intake_source"))) return;
  await run(db, "UPDATE cases SET intake_source = COALESCE(NULLIF(intake_source, ''), ?) WHERE id = ?", source, caseId);
}

async function setSubmissionFormSource(db: D1Database, submissionId: string, source: string): Promise<void> {
  if (!(await hasColumn(db, "tally_submissions", "form_source"))) return;
  await run(db, "UPDATE tally_submissions SET form_source = ? WHERE id = ?", source, submissionId);
}


/** Form "Nhận checklist ca" (X55EpV): chỉ tạo khách, không tạo bé / ca. */
export const CHECKLIST_SOURCE_LABEL = "Tally checklist";

function vnStamp(iso: string | null | undefined): string {
  const t = Date.parse(String(iso || ""));
  if (!Number.isFinite(t)) return "";
  const d = new Date(t + 7 * 3600e3).toISOString();
  return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)} ${d.slice(11, 16)}`;
}

/** Đọc ô "Đồng ý liên hệ" (checkbox). null = form không có ô này. */
function checklistConsent(payload: TallyPayload): boolean | null {
  const fields = payload.data?.fields || [];
  const hits = fields.filter((f) => norm(f.label).startsWith("dong y lien he"));
  if (!hits.length) return null;
  for (const f of hits) {
    const v = f.value as unknown;
    if (v === true) return true;
    if (Array.isArray(v) && v.length) return true;
    if (typeof v === "string" && v.trim() && !/^(false|no|khong)$/i.test(norm(v))) return true;
  }
  return false;
}

function checklistNote(payload: TallyPayload, consent: boolean | null, linkedExisting: boolean): string {
  const when = vnStamp(payload.data?.createdAt || payload.createdAt) ;
  const rid = payload.data?.responseId || payload.data?.submissionId || "";
  const consentText = consent === null ? "" : consent ? "Đồng ý liên hệ: có" : "Đồng ý liên hệ: không";
  const parts = [
    `${CHECKLIST_SOURCE_LABEL}${when ? ` · gửi lúc ${when} (giờ VN)` : ""}${rid ? ` · mã ${rid}` : ""}`,
    consentText,
    linkedExisting ? "SĐT / email trùng khách đã có: gắn bài nộp vào khách này, không tạo khách mới" : "",
  ].filter(Boolean);
  return parts.join(" · ");
}

/**
 * Map bài nộp → khách (dò trùng SĐT / email) → các bé (dò số chip / tên trong khách) → ca lead.
 * Gọi lại nhiều lần an toàn: dùng lại khách / bé / ca đã gắn; không nhân bản khi bấm Xử lý lại.
 */
export type NewTallyCustomerInfo = { submissionId: string; customerId: string; name: string; phone: string | null };

export async function processSubmission(
  db: D1Database,
  submissionId: string,
  actor: AppUser,
  createCase: CaseCreator,
  overrides: { customer_id?: string | null; destination_id?: string | null; create_case?: boolean } = {},
  request?: Request,
  hooks?: { onNewCustomer?: (info: NewTallyCustomerInfo) => Promise<void> },
): Promise<ProcessResult> {
  const sub = await first<Record<string, string | null>>(db, "SELECT * FROM tally_submissions WHERE id = ?", submissionId);
  if (!sub) throw new Error("Không tìm thấy bài nộp Tally");
  const payload = JSON.parse(String(sub.raw_json)) as TallyPayload;
  const mapping = await loadMapping(db);
  const mapped = await mapSubmission(db, payload, mapping);
  if (overrides.destination_id) {
    if (overrides.destination_id !== mapped.destination_id) {
      mapped.destination_id = overrides.destination_id;
      if (overrides.destination_id !== "dst_other") { mapped.destination_country_code = null; mapped.destination_note = null; }
    }
    mapped.dest_provided = true;
  }
  const warnings: string[] = [];
  const now = nowIso();
  const res: ProcessResult = {
    customer_id: sub.customer_id,
    customer_match: (sub.customer_match as "created" | "existing" | null) ?? null,
    pet_id: sub.pet_id,
    pet_match: null,
    case_id: sub.case_id,
    case_match: sub.case_id ? "existing" : null,
    pets: [],
    warnings,
  };

  if (res.customer_id) res.customer_match = "existing";
  if (overrides.customer_id) {
    const c = await first(db, "SELECT id FROM customers WHERE id = ?", overrides.customer_id);
    if (!c) throw new Error("Không tìm thấy khách hàng được chọn");
    res.customer_id = overrides.customer_id;
    res.customer_match = "existing";
  }
  const formSrc = mapped.form_source || formSource(payload.data?.formId, payload.data?.formName);
  const sourceDetail = `${formSourceTag(formSrc)} · Tally: ${payload.data?.formName || payload.data?.formId || "form"} (${payload.data?.responseId || ""})`;
  const checklistOnly = formSrc.code === "tally_checklist";
  const consent = checklistOnly ? checklistConsent(payload) : null;
  const detailForCustomer = checklistOnly ? CHECKLIST_SOURCE_LABEL : sourceDetail;
  await setSubmissionFormSource(db, submissionId, formSrc.code);

  if (!res.customer_id) {
    const phone = normPhone(mapped.customer.phone);
    const email = normEmail(mapped.customer.email);
    const found = await findCustomerByPhoneOrEmail(db, phone, email);
    if (found) {
      res.customer_id = found.id;
      res.customer_match = "existing";
      if (phone && email) {
        const other = await first<{ id: string }>(db, "SELECT id FROM customers WHERE id <> ? AND lower(trim(email)) = ? LIMIT 1", found.id, email);
        if (found.by === "phone" && other) warnings.push("Email trên form đang thuộc khách khác: không ghi đè, nhân viên kiểm tra giúp");
      }
    } else if (mapped.customer.full_name || mapped.customer.phone || mapped.customer.email) {
      const id = newId("cus");
      const name = mapped.customer.full_name || mapped.customer.email || mapped.customer.phone || "Khách từ Tally";
      await run(
        db,
        `INSERT INTO customers (id, full_name, phone, email, zalo_id, source, source_detail, city, notes, status, owner_user_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'lead', ?, ?, ?)`,
        id,
        name,
        phone || mapped.customer.phone || null,
        email || null,
        mapped.customer.zalo_id || null,
        mapping.customer_source || "website",
        detailForCustomer,
        mapped.customer.city || null,
        checklistOnly ? checklistNote(payload, consent, false) : mapped.notes,
        mapping.default_assignee_id || null,
        now,
        now,
      );
      res.customer_id = id;
      res.customer_match = "created";
      await writeAudit(db, { user: actor, action: "create", entityType: "customer", entityId: id, summary: `Tạo khách từ Tally (${formSrc.label}): ${name}`, request });
      if (hooks?.onNewCustomer) {
        try {
          await hooks.onNewCustomer({ submissionId, customerId: id, name, phone: phone || mapped.customer.phone || null });
        } catch {
          /* Thông báo lỗi không được làm hỏng xử lý bài nộp. */
        }
      }
    } else {
      warnings.push("Không tìm thấy họ tên / SĐT / email trong bài nộp: kiểm tra mapping");
    }
  }
  if (res.customer_id && res.customer_match !== "created") {
    // Xử lý lại bài nộp đã từng tạo khách này: không coi là "trùng khách đã có".
    const linkedExisting = !(sub.customer_id && sub.customer_match === "created");
    const existingNotes = checklistOnly ? checklistNote(payload, consent, linkedExisting) : mapped.notes;
    await fillCustomerEmpty(db, res.customer_id, mapped.customer, existingNotes, detailForCustomer, actor, request);
  }

  const wantCase = !checklistOnly && (overrides.create_case ?? mapping.create_case ?? true);
  const namedPets = checklistOnly ? [] : (mapped.pets || []).filter((p) => p.name);
  if (res.customer_id && !namedPets.length && !checklistOnly) warnings.push("Chưa có tên bé: thêm bé thủ công rồi mở ca");
  if (checklistOnly) {
    warnings.push(
      res.customer_match === "existing" && !(sub.customer_id && sub.customer_match === "created")
        ? "Tally checklist: SĐT / email trùng khách đã có, đã gắn bài nộp vào khách này (không tạo khách mới, không tạo bé / ca)"
        : "Tally checklist: chỉ tạo khách, không tạo bé / ca",
    );
  }

  for (const mp of namedPets) {
    let petId: string | null = null;
    let petMatch: "created" | "existing" = "created";
    const chip = mp.microchip_number || "";
    if (chip) {
      const byChip = await first<{ id: string }>(db, "SELECT id FROM pets WHERE microchip_number = ?", chip);
      if (byChip) { petId = byChip.id; petMatch = "existing"; }
    }
    if (!petId) {
      const byName = await first<{ id: string }>(
        db,
        `SELECT p.id FROM pets p JOIN pet_owners po ON po.pet_id = p.id
         WHERE po.customer_id = ? AND lower(p.name) = lower(?) LIMIT 1`,
        res.customer_id,
        mp.name,
      );
      if (byName) { petId = byName.id; petMatch = "existing"; }
    }
    if (petId) {
      await run(
        db,
        "INSERT OR IGNORE INTO pet_owners (id, pet_id, customer_id, relation, is_primary, notes, created_by, created_at, updated_at) VALUES (?, ?, ?, 'co_owner', 0, 'Gắn từ Tally', ?, ?, ?)",
        newId("po"),
        petId,
        res.customer_id,
        actor.id,
        now,
        now,
      );
      const cur = await first<{ microchip_number: string | null; weight_kg: number | null; notes: string | null }>(
        db, "SELECT microchip_number, weight_kg, notes FROM pets WHERE id = ?", petId,
      );
      const chipNow = cur?.microchip_number || "";
      const shouldClearBadChip = !parseChipNumber(chipNow) && Boolean(chipNow);
      const nextChip = chip || (shouldClearBadChip ? null : chipNow) || null;
      const nextWeight = cur?.weight_kg != null ? cur.weight_kg : (mp.weight_kg ?? null);
      let nextNotes = cur?.notes || "";
      const add = petNotes(mp);
      if (add && !nextNotes.includes("Tuổi (từ form)") && mp.age_text) nextNotes = [nextNotes, `Tuổi (từ form): ${mp.age_text}`].filter(Boolean).join(" · ");
      await run(
        db,
        "UPDATE pets SET microchip_number = ?, weight_kg = COALESCE(weight_kg, ?), notes = ?, updated_at = ? WHERE id = ?",
        nextChip,
        nextWeight,
        nextNotes || cur?.notes || null,
        now,
        petId,
      );
    } else {
      petId = newId("pet");
      petMatch = "created";
      await run(
        db,
        `INSERT INTO pets (id, customer_id, name, species, breed, date_of_birth, microchip_number, weight_kg, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        petId,
        res.customer_id,
        mp.name,
        mp.species || "other",
        mp.breed || null,
        mp.date_of_birth || null,
        chip || null,
        mp.weight_kg ?? null,
        petNotes(mp),
        now,
        now,
      );
      await writeAudit(db, { user: actor, action: "create", entityType: "pet", entityId: petId, summary: `Tạo bé từ Tally: ${mp.name}`, request });
    }

    res.pets.push({ pet_id: petId!, pet_match: petMatch, case_id: null, case_match: null, name: mp.name || "", index: mp.index });
  }

  const primaryPet = res.pets[0];
  if (primaryPet) {
    res.pet_id = primaryPet.pet_id;
    res.pet_match = primaryPet.pet_match;
  }

  const canCase = wantCase && shouldAutoCreateCase({
    hasNamedPet: res.pets.length > 0,
    destProvided: mapped.dest_provided,
    travelDate: mapped.travel_date,
  });
  if (wantCase && res.customer_id && res.pets.length && mapped.destination_id === "dst_other" && mapped.destination_note) {
    warnings.push(mapped.destination_note);
  }
  if (wantCase && res.customer_id && res.pets.length && !canCase) {
    warnings.push(
      mapped.destination_text
        ? `Chưa khớp điểm đến "${mapped.destination_text}" và chưa có ngày bay: chọn điểm đến rồi bấm Xử lý lại`
        : "Bài nộp có bé nhưng chưa có điểm đến hoặc ngày bay: chưa mở ca, nhân viên bổ sung sau",
    );
  }
  if (canCase && res.customer_id && mapped.destination_id) {
    const petIds = res.pets.map((p) => p.pet_id);
    // Ưu tiên ca đang mở cùng điểm đến (vd. nhân viên chọn tay Nhật Bản).
    // Chỉ giữ ca đã gắn trên bài nộp khi không có ca phù hợp hơn.
    const similar = await findSimilarOpenCase(db, res.customer_id, petIds, mapped.destination_id, mapped.destination_country_code || null)
      || (res.case_id ? { id: res.case_id } : null);
    let caseId: string | null = null;
    let caseMatch: "created" | "existing" | null = null;
    if (similar) {
      caseId = similar.id;
      caseMatch = "existing";
      await run(
        db,
        `UPDATE cases SET
           origin_airport = COALESCE(origin_airport, ?),
           destination_airport = COALESCE(destination_airport, ?),
           travel_date = COALESCE(travel_date, ?),
           pet_travel_mode = CASE WHEN pet_travel_mode IS NULL OR pet_travel_mode = 'tbd' THEN COALESCE(?, pet_travel_mode) ELSE pet_travel_mode END,
           notes = CASE WHEN notes IS NULL OR notes = '' THEN ? ELSE notes END,
           updated_at = ?
         WHERE id = ?`,
        mapped.origin_airport,
        mapped.destination_airport,
        mapped.travel_date,
        mapped.pet_travel_mode,
        mapped.notes ? `Từ Tally ${payload.data?.responseId || ""} · ${mapped.notes}` : null,
        now,
        caseId,
      );
    } else {
      const created = await createCase({
        customer_id: res.customer_id,
        pet_id: res.pets[0].pet_id,
        destination_id: mapped.destination_id,
        case_kind: mapped.case_kind,
        ...(mapped.destination_country_code ? { destination_country_code: mapped.destination_country_code } : {}),
        travel_date: mapped.travel_date,
        origin_airport: mapped.origin_airport,
        destination_airport: mapped.destination_airport,
        pet_travel_mode: mapped.pet_travel_mode || undefined,
        notes: [`Từ Tally ${payload.data?.responseId || ""} · ${formSrc.label}`.trim(), mapped.destination_note, mapped.notes].filter(Boolean).join(" · "),
        assigned_sales_id: mapping.default_assignee_id || undefined,
      });
      caseId = String(created.id);
      caseMatch = "created";
      // Nước có điểm đến riêng (PVCB-41) nhưng chưa có mẫu giấy tờ: ca mở với checklist trống.
      // Ghi chú như ca "Nước khác" để nhân viên biết phải thêm giấy tờ tay.
      // Đếm mục thật trên ca, vì ca nhập có thể nhận checklist ở bước khác nên checklist_created = 0 dù ca có giấy tờ.
      const ckCount = mapped.destination_id !== "dst_other"
        ? await first<{ n: number }>(db, "SELECT COUNT(*) AS n FROM case_checklist_items WHERE case_id = ? AND IFNULL(tpl_hidden, 0) = 0", caseId).catch(() => null)
        : null;
      if (ckCount && Number(ckCount.n) === 0) {
        await run(
          db,
          "UPDATE cases SET notes = CASE WHEN IFNULL(notes, '') = '' THEN ? ELSE notes || ' · ' || ? END, updated_at = ? WHERE id = ?",
          NO_REQUIREMENTS_NOTE, NO_REQUIREMENTS_NOTE, nowIso(), caseId,
        );
        warnings.push(NO_REQUIREMENTS_NOTE);
      }
    }
    if (caseId) {
      await setCaseIntakeSource(db, caseId, formSrc.code);
      for (let i = 0; i < res.pets.length; i++) {
        const p = res.pets[i];
        if (i > 0) {
          const attached = await attachSecondaryPet(db, caseId, p.pet_id, mapped.pet_travel_mode, actor);
          if (!attached) {
            const n = await first<{ n: number }>(db, "SELECT COUNT(*) AS n FROM case_pets WHERE case_id = ? AND removed_at IS NULL", caseId);
            if (Number(n?.n || 0) >= MAX_CASE_PETS) warnings.push(`Ca chỉ gắn tối đa ${MAX_CASE_PETS} bé; bé ${p.name} chưa gắn vào ca, nhân viên kiểm tra giúp`);
          }
        }
        p.case_id = caseId;
        p.case_match = caseMatch;
      }
      res.case_id = caseId;
      res.case_match = caseMatch;
    }
  }

  await run(
    db,
    `UPDATE tally_submissions SET customer_id = ?, customer_match = ?, pet_id = ?, case_id = ?, mapped_json = ?, result_json = ?,
       error = NULL, updated_at = ? WHERE id = ?`,
    res.customer_id,
    res.customer_match,
    res.pet_id,
    res.case_id,
    JSON.stringify(mapped),
    JSON.stringify(res),
    nowIso(),
    submissionId,
  );
  if (res.case_id || res.pet_id) {
    // Gắn tệp chung vào bé / ca đầu; tệp theo bé được ingestSubmissionFiles gán lại.
    await run(
      db,
      "UPDATE attachments SET case_id = COALESCE(case_id, ?), pet_id = COALESCE(pet_id, ?) WHERE tally_submission_id = ?",
      res.case_id,
      res.pet_id,
      submissionId,
    );
  }
  return res;
}

/** Lưu link xem bài nộp + tải các tệp FILE_UPLOAD vào R2. Chạy nền (waitUntil). */
export async function ingestSubmissionFiles(env: Env, submissionId: string, devMode: boolean): Promise<{ saved: number; failed: number }> {
  const db = env.DB;
  const sub = await first<Record<string, string | null>>(db, "SELECT * FROM tally_submissions WHERE id = ?", submissionId);
  if (!sub) return { saved: 0, failed: 0 };
  const payload = JSON.parse(String(sub.raw_json)) as TallyPayload;
  const mapped = sub.mapped_json ? (JSON.parse(sub.mapped_json) as MappedSubmission) : await mapSubmission(db, payload, await loadMapping(db));
  const now = nowIso();
  const existing = await all<{ url: string | null; label: string | null }>(db, "SELECT url, label FROM attachments WHERE tally_submission_id = ?", submissionId);
  const have = new Set(existing.map((e) => e.url || ""));
  const preview = payload.data?.submissionPreviewUrl;
  if (preview && !have.has(preview)) {
    await run(
      db,
      `INSERT INTO attachments (id, kind, case_id, pet_id, tally_submission_id, label, url, source, uploaded_by, created_at)
       VALUES (?, 'link', ?, ?, ?, ?, ?, 'tally', ?, ?)`,
      newId("att"), sub.case_id, sub.pet_id, submissionId, "Bài nộp Tally (xem)", preview, SYSTEM_USER_ID, now,
    );
  }
  const pdf = payload.data?.submissionPdfUrl;
  if (pdf && !have.has(pdf)) {
    await run(
      db,
      `INSERT INTO attachments (id, kind, case_id, pet_id, tally_submission_id, label, url, source, uploaded_by, created_at)
       VALUES (?, 'link', ?, ?, ?, ?, ?, 'tally', ?, ?)`,
      newId("att"), sub.case_id, sub.pet_id, submissionId, "Bài nộp Tally (PDF)", pdf, SYSTEM_USER_ID, now,
    );
  }
  let saved = 0;
  let failed = 0;
  for (const f of mapped.files) {
    if (have.has(f.url)) continue;
    const label = `${f.field}: ${f.name}`;
    const mime = allowedFileType(f.name, f.mimeType);
    let ok = false;
    let reason = "";
    if (!mime) reason = "kiểu tệp không cho phép";
    else if (f.size && f.size > MAX_ATTACHMENT_BYTES) reason = "tệp lớn hơn 25 MB";
    else if (!isAllowedFileUrl(f.url, devMode)) reason = "nguồn tệp không phải Tally";
    else {
      try {
        const resp = await fetch(f.url, { redirect: "follow" });
        const len = Number(resp.headers.get("content-length") || 0);
        if (!resp.ok) reason = `HTTP ${resp.status}`;
        else if (len > MAX_ATTACHMENT_BYTES) reason = "tệp lớn hơn 25 MB";
        else {
          const buf = await resp.arrayBuffer();
          if (buf.byteLength > MAX_ATTACHMENT_BYTES) reason = "tệp lớn hơn 25 MB";
          else {
            const id = newId("att");
            const key = `attachments/tally/${submissionId}/${id}/${safeName(f.name)}`;
            await env.FILES.put(key, buf, { httpMetadata: { contentType: mime! }, customMetadata: { attachmentId: id, originalName: f.name, source: "tally" } });
            await run(
              db,
              `INSERT INTO attachments (id, kind, case_id, pet_id, tally_submission_id, label, url, r2_key, file_name, content_type, size_bytes, source, uploaded_by, created_at)
               VALUES (?, 'file', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'tally', ?, ?)`,
              id, sub.case_id, sub.pet_id, submissionId, label, f.url, key, f.name, mime, buf.byteLength, SYSTEM_USER_ID, now,
            );
            ok = true;
            saved++;
          }
        }
      } catch (err) {
        reason = (err as Error).message || "lỗi tải tệp";
      }
    }
    if (!ok) {
      failed++;
      await run(
        db,
        `INSERT INTO attachments (id, kind, case_id, pet_id, tally_submission_id, label, url, source, uploaded_by, created_at)
         VALUES (?, 'link', ?, ?, ?, ?, ?, 'tally', ?, ?)`,
        newId("att"), sub.case_id, sub.pet_id, submissionId, `${label} (chưa tải được: ${reason})`, f.url, SYSTEM_USER_ID, now,
      );
    }
  }
  return { saved, failed };
}
