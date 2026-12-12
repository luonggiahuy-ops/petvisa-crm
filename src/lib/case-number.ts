/**
 * Mã ca (v1.61): HSYYMMDD-XX hoặc BGYYMMDD-XX
 *   HS      = hồ sơ (chưa có báo giá)
 *   BG      = đã có báo giá (đã phát hành báo giá hoặc đã có số tiền / ngày báo giá)
 *   YYMMDD  = ngày tạo ca (giờ Việt Nam)
 *   XX      = số thứ tự hồ sơ trong tháng (01, 02, ...; quá 99 thành 3 chữ số), dùng chung cho HS và BG
 * Bỏ hậu tố số bé + loài (1CHO / 2MIX...) của bản v1.52; mã cũ có hậu tố vẫn đọc được và tự chuẩn hoá.
 */
import { all, first, run } from "./db";
import { newId, nowIso } from "./ids";

/** nhóm: 1 = HS|BG, 2 = YYMMDD, 3 = XX, 4 = hậu tố cũ (nếu có) */
export const CASE_NUMBER_RE = /^(HS|BG)(\d{6})-(\d{2,}?)(\d(?:CHO|MEO|MIX))?$/;

/** yyMMdd theo giờ Việt Nam. */
export function vnYmd(iso?: string | null): string {
  const t = iso ? Date.parse(iso) : Date.now();
  const d = new Date((Number.isFinite(t) ? t : Date.now()) + 7 * 3600e3);
  return d.toISOString().slice(2, 10).replace(/-/g, "");
}

/** CHO / MEO / MIX theo danh sách loài của các bé. */
export function speciesCode(species: (string | null | undefined)[]): "CHO" | "MEO" | "MIX" {
  const list = species.map((s) => String(s || "").toLowerCase()).filter(Boolean);
  if (!list.length) return "MIX";
  if (list.every((s) => s === "dog")) return "CHO";
  if (list.every((s) => s === "cat")) return "MEO";
  return "MIX";
}

export function petCountDigit(n: number): string {
  return String(Math.max(1, Math.min(9, Math.round(n) || 1)));
}

/** Phần "YYMMDD-XX" của mã kiểu mới (HS hoặc BG, có hay không hậu tố cũ), hoặc null nếu là mã PV-... */
export function caseNumberCore(num: string | null | undefined): string | null {
  const m = CASE_NUMBER_RE.exec(String(num || ""));
  return m ? `${m[2]}-${m[3]}` : null;
}
/** Giữ tên cũ cho chỗ khác đang dùng: trả "HSYYMMDD-XX". */
export function caseNumberBase(num: string | null | undefined): string | null {
  const core = caseNumberCore(num);
  return core ? `HS${core}` : null;
}

export function buildCaseNumber(prefix: "HS" | "BG", core: string): string {
  return `${prefix}${core}`;
}

/** Số thứ tự tiếp theo trong tháng (yyMM), đếm chung HS và BG. */
export async function nextMonthSeq(db: D1Database, yymm: string): Promise<number> {
  const rows = await all<{ case_number: string }>(
    db,
    "SELECT case_number FROM cases WHERE case_number LIKE ? OR case_number LIKE ?",
    `HS${yymm}%`, `BG${yymm}%`,
  );
  let max = 0;
  for (const r of rows) {
    const m = CASE_NUMBER_RE.exec(r.case_number);
    if (m && m[2].slice(0, 4) === yymm) max = Math.max(max, Number(m[3]));
  }
  return max + 1;
}

/** Mã cho ca mới tạo: luôn HS (chưa có báo giá). Tham số số bé / loài giữ cho tương thích, không còn dùng. */
export async function newCaseNumber(db: D1Database, _petCount?: number, _species?: (string | null | undefined)[], createdAt?: string): Promise<string> {
  const ymd = vnYmd(createdAt);
  const seq = await nextMonthSeq(db, ymd.slice(0, 4));
  return buildCaseNumber("HS", `${ymd}-${String(seq).padStart(2, "0")}`);
}

/** Ca đã có báo giá chưa: có số tiền / ngày báo giá, hoặc có báo giá đã phát hành / khách đồng ý. */
export const HAS_QUOTE_SQL = `(IFNULL(cs.quote_amount, 0) > 0 OR IFNULL(cs.quote_date, '') <> ''
  OR EXISTS (SELECT 1 FROM case_quotes q WHERE q.case_id = cs.id AND q.status IN ('issued', 'accepted')))`;

/** Loài của các bé đang trong ca (bé chính + bé phụ chưa bỏ); ca chưa có case_pets thì lấy bé chính. */
export async function casePetSpecies(db: D1Database, caseId: string): Promise<string[]> {
  const rows = await all<{ species: string | null }>(
    db,
    `SELECT p.species FROM case_pets cp JOIN pets p ON p.id = cp.pet_id
      WHERE cp.case_id = ? AND cp.removed_at IS NULL`,
    caseId,
  ).catch(() => [] as { species: string | null }[]);
  if (rows.length) return rows.map((r) => String(r.species || ""));
  const one = await first<{ species: string | null }>(db, "SELECT p.species FROM cases cs JOIN pets p ON p.id = cs.pet_id WHERE cs.id = ?", caseId);
  return one ? [String(one.species || "")] : [];
}

async function writeHistory(db: D1Database, caseId: string, oldNumber: string, newNumber: string, reason: string, by: string | null) {
  await run(
    db,
    `INSERT INTO case_number_history (id, case_id, old_number, new_number, reason, changed_by, changed_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    newId("cnh"), caseId, oldNumber, newNumber, reason, by, nowIso(),
  ).catch(() => {});
}

/** Chuẩn hoá mã 1 ca: HS ↔ BG theo báo giá, bỏ hậu tố cũ. Mã PV-... giữ nguyên. Trả về mã mới nếu có đổi. */
export async function refreshCaseNumber(db: D1Database, caseId: string, by: string | null = null): Promise<string | null> {
  const cs = await first<{ case_number: string; has_quote: number }>(
    db,
    `SELECT cs.case_number, CASE WHEN ${HAS_QUOTE_SQL} THEN 1 ELSE 0 END AS has_quote FROM cases cs WHERE cs.id = ?`,
    caseId,
  ).catch(() => first<{ case_number: string; has_quote: number }>(db,
    "SELECT case_number, CASE WHEN IFNULL(quote_amount, 0) > 0 OR IFNULL(quote_date, '') <> '' THEN 1 ELSE 0 END AS has_quote FROM cases WHERE id = ?", caseId));
  if (!cs) return null;
  const core = caseNumberCore(cs.case_number);
  if (!core) return null;
  const next = buildCaseNumber(Number(cs.has_quote) ? "BG" : "HS", core);
  if (next === cs.case_number) return null;
  await run(db, "UPDATE cases SET case_number = ?, updated_at = ? WHERE id = ?", next, nowIso(), caseId);
  const reason = next.startsWith("BG") && !cs.case_number.startsWith("BG") ? "Đã có báo giá: HS → BG" : "Chuẩn hoá mã (bỏ hậu tố số bé / loài)";
  await writeHistory(db, caseId, cs.case_number, next, reason, by);
  return next;
}

/** Chuẩn hoá mã mọi ca kiểu HS/BG (chạy 1 lần mỗi lần máy chủ khởi động, rồi chỉ khi có thay đổi). */
let normalizedOnce = false;
export async function normalizeAllCaseNumbers(db: D1Database): Promise<number> {
  if (normalizedOnce) return 0;
  const rows = await all<{ id: string; case_number: string; has_quote: number }>(
    db,
    `SELECT cs.id, cs.case_number, CASE WHEN ${HAS_QUOTE_SQL} THEN 1 ELSE 0 END AS has_quote
       FROM cases cs WHERE cs.case_number LIKE 'HS%' OR cs.case_number LIKE 'BG%'`,
  ).catch(() => null);
  if (!rows) return 0;
  let n = 0;
  for (const r of rows) {
    const core = caseNumberCore(r.case_number);
    if (!core) continue;
    const next = buildCaseNumber(Number(r.has_quote) ? "BG" : "HS", core);
    if (next === r.case_number) continue;
    try { await run(db, "UPDATE cases SET case_number = ? WHERE id = ?", next, r.id); } catch { continue; } // trùng mã (hiếm): giữ nguyên
    await writeHistory(db, r.id, r.case_number, next, next.startsWith("BG") ? "Đã có báo giá: HS → BG" : "Chuẩn hoá mã (bỏ hậu tố số bé / loài)", null);
    n++;
  }
  normalizedOnce = true;
  return n;
}

/** Đổi mã kiểu cũ PV-... của mọi ca sang HS/BG. Ngày và thứ tự theo ngày tạo ca. dry=true chỉ trả danh sách. */
export async function renumberLegacyCases(db: D1Database, by: string | null, dry: boolean) {
  const rows = await all<{ id: string; case_number: string; created_at: string; has_quote: number }>(
    db,
    `SELECT cs.id, cs.case_number, cs.created_at, CASE WHEN ${HAS_QUOTE_SQL} THEN 1 ELSE 0 END AS has_quote
       FROM cases cs WHERE cs.case_number NOT LIKE 'HS%' AND cs.case_number NOT LIKE 'BG%' ORDER BY cs.created_at, cs.case_number`,
  );
  const seqByMonth = new Map<string, number>();
  const out: { id: string; old_number: string; new_number: string }[] = [];
  for (const r of rows) {
    const ymd = vnYmd(r.created_at);
    const yymm = ymd.slice(0, 4);
    let seq = seqByMonth.get(yymm);
    if (seq == null) seq = await nextMonthSeq(db, yymm);
    seqByMonth.set(yymm, seq + 1);
    const num = buildCaseNumber(Number(r.has_quote) ? "BG" : "HS", `${ymd}-${String(seq).padStart(2, "0")}`);
    out.push({ id: r.id, old_number: r.case_number, new_number: num });
  }
  if (!dry) {
    for (const x of out) {
      await run(db, "UPDATE cases SET case_number = ? WHERE id = ?", x.new_number, x.id);
      await writeHistory(db, x.id, x.old_number, x.new_number, "Đổi sang mã HS/BG YYMMDD-XX", by);
    }
  }
  return out;
}

/** SQL con: ca có mã cũ khớp (để ô tìm vẫn ra ca theo mã PV-... cũ). Tham số: 1 chuỗi LIKE. */
export const OLD_NUMBER_MATCH_SQL = "EXISTS (SELECT 1 FROM case_number_history h WHERE h.case_id = cs.id AND h.old_number LIKE ?)";
