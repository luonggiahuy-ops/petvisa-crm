/** Unit tests for Tally mapping helpers. Run: node --experimental-strip-types scripts/tally-unit.ts */
import {
  canonicalPetLabel,
  caseKindFromTrip,
  findField,
  flyingWithLabel,
  formSource,
  formSourceTag,
  formatUnmappedNotes,
  isPerOptionCheckbox,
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
  stripPetSuffix,
} from "../src/lib/tally-map.ts";
import { readFileSync } from "node:fs";
import { tallySigningSecrets, verifyTallySignature, verifyTallySignatureAny } from "../src/lib/tally-sign.ts";

let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) { console.log("PASS  " + name); pass++; }
  else { console.log("FAIL  " + name + (detail ? " — " + detail : "")); fail++; }
}

const dests = [
  { id: "dst_us", country_code: "US", country_name: "Hoa Kỳ" },
  { id: "dst_eu", country_code: "EU", country_name: "Liên minh châu Âu (nhập từ nước thứ ba, diện phi thương mại)" },
  { id: "dst_jp", country_code: "JP", country_name: "Nhật Bản" },
  { id: "dst_ca", country_code: "CA", country_name: "Canada" },
];
// v1.48: danh sách nước đầy đủ có tên dễ khớp nhầm.
const destsFull = dests.concat([
  { id: "dst_gs", country_code: "GS", country_name: "Nam Georgia và Quần đảo Nam Sandwich" },
  { id: "dst_ge", country_code: "GE", country_name: "Gruzia" },
  { id: "dst_ne", country_code: "NE", country_name: "Niger" },
  { id: "dst_ng", country_code: "NG", country_name: "Nigeria" },
  { id: "dst_gn", country_code: "GN", country_name: "Guinea" },
  { id: "dst_pg", country_code: "PG", country_name: "Papua New Guinea" },
  { id: "dst_kr", country_code: "KR", country_name: "Hàn Quốc" },
]);

check("Georgia → Gruzia (không phải Nam Georgia)", resolveDestinationId("Georgia", destsFull) === "dst_ge", String(resolveDestinationId("Georgia", destsFull)));
check("Nigeria → Nigeria (không phải Niger)", resolveDestinationId("Nigeria", destsFull) === "dst_ng", String(resolveDestinationId("Nigeria", destsFull)));
check("Papua New Guinea → PG", resolveDestinationId("Papua New Guinea", destsFull) === "dst_pg", String(resolveDestinationId("Papua New Guinea", destsFull)));
check("South Korea → Hàn Quốc", resolveDestinationId("South Korea", destsFull) === "dst_kr");
check("đi Canada tháng 3 → dst_ca", resolveDestinationId("đi Canada tháng 3", destsFull) === "dst_ca");
check("Sandwich không khớp gì", resolveDestinationId("Sandwich", destsFull) === null, String(resolveDestinationId("Sandwich", destsFull)));
check("USA → dst_us", resolveDestinationId("USA", dests) === "dst_us");
check("US → dst_us", resolveDestinationId("US", dests) === "dst_us");
check("Mỹ → dst_us", resolveDestinationId("Mỹ", dests) === "dst_us");
check("Hoa Kỳ → dst_us", resolveDestinationId("Hoa Kỳ", dests) === "dst_us");
check("America → dst_us", resolveDestinationId("America", dests) === "dst_us");
check("EU → dst_eu", resolveDestinationId("EU", dests) === "dst_eu");
check("châu Âu → dst_eu", resolveDestinationId("châu Âu", dests) === "dst_eu");
check("Đức → dst_eu", resolveDestinationId("Đức", dests) === "dst_eu");
check("Pháp → dst_eu", resolveDestinationId("Pháp", dests) === "dst_eu");
check("Nhật Bản không phải EU/US", resolveDestinationId("Nhật Bản", dests) === "dst_jp");
check("accent-insensitive Hoa Ky", resolveDestinationId("Hoa Ky", dests) === "dst_us");
check("Canada → dst_ca", resolveDestinationId("Canada", dests) === "dst_ca");
check("Ca-na-đa → dst_ca", resolveDestinationId("Ca-na-đa", dests) === "dst_ca");
check("Gia Nã Đại → dst_ca", resolveDestinationId("Gia Nã Đại", dests) === "dst_ca");
check("CA → dst_ca", resolveDestinationId("CA", dests) === "dst_ca");
check("ca lowercase → dst_ca", resolveDestinationId("ca", dests) === "dst_ca");
check("US không bị CA lấy", resolveDestinationId("US", dests) === "dst_us");

check("Sân bay Tân Sơn Nhất → SGN", resolveAirport("Tân Sơn Nhất (TP.HCM)") === "SGN");
check("LAX giữ nguyên", resolveAirport("LAX") === "LAX");
check("Nội Bài → HAN", resolveAirport("Nội Bài") === "HAN");

check("PETC cabin", resolveTravelMode("PETC – Đi cùng trên cabin") === "petc");
check("AVIH hành lý", resolveTravelMode("AVIH – Hành lý ký gửi") === "avih");

check("chip 15 số", parseChipNumber("981 000 000 000 000") === "981000000000000");
check("Chưa không phải số chip", parseChipNumber("Chưa") === null && isNonChipAnswer("Chưa"));
check("Có không phải số chip", isNonChipAnswer("Có"));

check("ngày sinh ISO", parseDateOrAge("2023-03-05").date === "2023-03-05");
check("tuổi giữ text", parseDateOrAge("1 tuổi").date === null && parseDateOrAge("1 tuổi").ageText === "1 tuổi");
check("cân nặng 5", parseWeightKg(5) === 5 && parseWeightKg("5 kg") === 5);

check("bé 2 index", petIndexFromLabel("Tên bé (bé 2)") === 2);
check("bé 1 mặc định", petIndexFromLabel("Tên bé") === 1);
check("strip hậu tố bé", stripPetSuffix("Cân nặng ước tính (kg) (bé 2)") === "Cân nặng ước tính (kg)");

const textOf = (f: { value?: unknown }) => String(f.value ?? "");
const fields = [
  { key: "question_41PvEX", label: "Số microchip (15 số)", type: "INPUT_TEXT", value: "" },
  { key: "question_r02LqN", label: "Bé đã có microchip chưa?", type: "MULTIPLE_CHOICE", value: "Chưa" },
  { key: "question_p0yyQ1", label: "Tên bé", type: "INPUT_TEXT", value: "Test" },
];
const chipField = findField(fields, ["question_41PvEX", "Số microchip (15 số)", "Số microchip"], textOf);
check("key ưu tiên, ô số chip trống không bị thay bằng Câu hỏi Có/Chưa", chipField === null || chipField.key === "question_41PvEX");
const greedy = findField(fields, ["Microchip"], textOf);
check("không khớp tham lam 'Microchip' với 'Bé đã có microchip chưa?'", greedy === null);

const yesNo = findField(fields, ["Bé đã có microchip chưa?"], textOf);
check("vẫn khớp đúng nhãn yes/no khi hỏi đúng", yesNo?.key === "question_r02LqN");

check("norm bỏ dấu", norm("Hoa Kỳ") === "hoa ky" && norm("Mỹ") === "my");

const skip = { key: "question_X_4d092c0d-f1a0-47fb-aa97-0655399fd271", label: "Xác nhận (Tôi xác nhận thông tin trên là đúng sự thật)", type: "CHECKBOXES", value: true };
check("bỏ checkbox từng lựa chọn", isPerOptionCheckbox(skip));
check("bỏ xác nhận", shouldSkipUnmapped(skip as never, "true"));
check("ghi chú đọc được", formatUnmappedNotes([{ label: "Bạn biết đến Pet Visa từ đâu?", value: "Google" }]) === "Bạn biết đến Pet Visa từ đâu?: Google");

// v1.14: nước chưa có bộ yêu cầu
const withOther = [...dests, { id: "dst_other", country_code: "XX", country_name: "Nước khác (chưa có bộ yêu cầu)" }];
check("Ý vẫn → dst_eu khi có Nước khác", resolveDestinationId("Ý", withOther) === "dst_eu");
check("chữ ngắn không khớp Nước khác", resolveDestinationId("co", withOther) === null && resolveDestinationId("Nước khác", withOther) === null);
const ctry = [{ country: "Thái Lan", country_code: "TH" }, { country: "Nhật Bản", country_code: "JP" }, { country: "Moldova", country_code: "MD" }, { country: "Hàn Quốc", country_code: "KR" }];
const rc = (t: string) => { const r = resolveCountry(t, ctry); return r ? r.code + (r.vn ? ":" + r.vn : "") : null; };
check("Thái Lan → TH", rc("Thái Lan") === "TH");
check("Singapore → SG", rc("Singapore") === "SG");
check("Nhật Bản → JP", rc("Nhật Bản") === "JP");
check("Brazil → BR", rc("Brazil") === "BR");
check("Moldova → MD", rc("Moldova") === "MD");
check("Thailand → TH", rc("Thailand") === "TH");
check("Nhập về Việt Nam → VN import", rc("Nhập về Việt Nam") === "VN:import");
check("Import to Vietnam → VN import", rc("Import to Vietnam") === "VN:import");
check("Nội địa Việt Nam → VN domestic", rc("Nội địa Việt Nam") === "VN:domestic");
check("đi Hàn Quốc tháng 3 → KR", rc("đi Hàn Quốc tháng 3") === "KR");
check("không rõ → null", rc("chưa biết") === null && rc("") === null);


check("form MeZzyE → tally_vi", formSource("MeZzyE").code === "tally_vi" && formSource("mezzye").label.includes("Việt"));
check("form pexZzZ → tally_en", formSource("pexZzZ").code === "tally_en" && formSourceTag(formSource("pexZzZ")).startsWith("tally_en"));
check("form lạ → tally_other", formSource("frmSMOKE", "Đăng ký tư vấn Petvisa").code === "tally_other");

check("SĐT +84", normPhone("+84 912 000 089") === "0912000089");
check("SĐT 0084", normPhone("0084912000089") === "0912000089");
check("SĐT 0 giữ nguyên", normPhone("0912-000-089") === "0912000089");
check("SĐT ứng viên 84", phoneMatchCandidates("+84912000089").includes("0912000089") && phoneMatchCandidates("0912000089").includes("84912000089"));
check("email chữ thường", normEmail("  Alex.Rivera@Example.com ") === "alex.rivera@example.com");

check("bé 2 index (cũ)", petIndexFromLabel("Tên bé (bé 2)") === 2);
check("2nd pet index", petIndexFromLabel("Pet's name (2nd pet)") === 2);
check("pet 2 index", petIndexFromLabel("Vaccination record photo (pet 2)") === 2);
check("your 2nd pet index", petIndexFromLabel("Does your 2nd pet already have a microchip?") === 2);
check("Pet 1 prefix", petIndexFromLabel("Pet 1 vaccination record photo") === 1);
check("strip (2nd pet)", stripPetSuffix("Estimated weight (kg) (2nd pet)") === "Estimated weight (kg)");
check("canonical 2nd pet câu giữa", canonicalPetLabel("Does your 2nd pet already have a microchip?") === "Does your pet already have a microchip?");

const en2 = { key: "en_pet2_chipq", label: canonicalPetLabel("Does your 2nd pet already have a microchip?"), type: "MULTIPLE_CHOICE", value: "No" };
check("khớp nhãn bé 2 tiếng Anh sau canonical", findField([en2], ["Does your pet already have a microchip?"], textOf)?.key === "en_pet2_chipq");

check("trip import EN", parseTripKind("Import to Vietnam") === "import" && caseKindFromTrip("import") === "import");
check("trip quốc tế", parseTripKind("International") === "export");
check("trip nội địa", parseTripKind("Domestic within Vietnam") === "domestic" && caseKindFromTrip("domestic") === "domestic");
check("trip nội địa VN", parseTripKind("Nội địa Việt Nam") === "domestic" && caseKindFromTrip(parseTripKind("Nội địa Việt Nam")) === "domestic");
check("bay cùng: Yes", parseFlyingWith("Yes") === "with" && flyingWithLabel("with")?.includes("Có"));
check("bay cùng: Không", parseFlyingWith("Không") === "without");
check("bay cùng: Chưa biết", parseFlyingWith("Chưa biết") === "unknown");

check("mở ca khi có bé + điểm đến", shouldAutoCreateCase({ hasNamedPet: true, destProvided: true, travelDate: null }) === true);
check("mở ca khi có bé + ngày bay", shouldAutoCreateCase({ hasNamedPet: true, destProvided: false, travelDate: "2026-08-20" }) === true);
check("không mở ca khi chỉ có bé", shouldAutoCreateCase({ hasNamedPet: true, destProvided: false, travelDate: null }) === false);
check("không mở ca khi không có bé", shouldAutoCreateCase({ hasNamedPet: false, destProvided: true, travelDate: "2026-08-20" }) === false);

const defSrc = readFileSync(new URL("../src/lib/tally-defaults.ts", import.meta.url), "utf8");
check("DEFAULT có form EN", defSrc.includes("Your full name") && defSrc.includes("Phone number (Zalo / WhatsApp / Viber)") && defSrc.includes("Where are you taking your pet?"));
check("DEFAULT vẫn có key MeZzyE", defSrc.includes("question_WeEELe") && defSrc.includes("Họ và tên"));
check("mergeMapping có trong defaults", defSrc.includes("export function mergeMapping"));

check("tallySigningSecrets bỏ trống", tallySigningSecrets({}).length === 0);
check("tallySigningSecrets gộp 2 secret", tallySigningSecrets({ TALLY_SIGNING_SECRET: "aaa", TALLY_SIGNING_SECRET_2: "bbb" }).join(",") === "aaa,bbb");
check("tallySigningSecrets không trùng", tallySigningSecrets({ TALLY_SIGNING_SECRET: "aaa", TALLY_SIGNING_SECRETS: "aaa, ccc" }).join(",") === "aaa,ccc");

const sigBody = '{"hello":"tally"}';
const s1 = await verifyTallySignature(sigBody, await (async () => {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode("secret-one"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(sigBody)));
  let bin = ""; for (const b of mac) bin += String.fromCharCode(b);
  return btoa(bin);
})(), "secret-one");
check("chữ ký secret đúng", s1 === true);
const anyOk = await verifyTallySignatureAny(sigBody, await (async () => {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode("secret-two"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(sigBody)));
  let bin = ""; for (const b of mac) bin += String.fromCharCode(b);
  return btoa(bin);
})(), ["secret-one", "secret-two"]);
check("chữ ký khớp secret thứ hai", anyOk === true);
const anyNo = await verifyTallySignatureAny(sigBody, "aaaa", ["secret-one", "secret-two"]);
check("chữ ký sai cả hai secret", anyNo === false);

console.log(`\nUnit Tally: ${pass} pass, ${fail} fail`);
if (fail) process.exit(1);
