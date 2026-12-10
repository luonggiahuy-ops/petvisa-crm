/**
 * v1.52: mã ca HSYYMMDD-XXYZZZ
 *   HS      = hồ sơ
 *   YYMMDD  = ngày tạo ca (giờ Việt Nam)
 *   XX      = số thứ tự hồ sơ trong tháng (01, 02, ...; quá 99 thì thành 3 chữ số)
 *   Y       = số bé trong ca (tối đa hiển thị 9)
 *   ZZZ     = CHO (toàn chó), MEO (toàn mèo), MIX (lẫn loài hoặc có loài khác)
 * Phần HSYYMMDD-XX cố định từ lúc tạo; Y và ZZZ tự đổi khi thêm / bớt bé.
 */
import { all, first, run } from "./db";
import { newId, nowIso } from "./ids";

export const CASE_NUMBER_RE = /^HS(\d{6})-(\d{2,})(\d)(CHO|MEO|MIX)$/;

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

/** Phần cố định "HSYYMMDD-XX" của một mã mới, hoặc null nếu là mã kiểu cũ. */
export function caseNumberBase(num: string | null | undefined): string | null {
  const m = CASE_NUMBER_RE.exec(String(num || ""));
  return m ? `HS${m[1]}-${m[2]}` : null;
}

export function buildCaseNumber(base: string, petCount: number, species: (string | null | undefined)[]): string {
  return `${base}${petCountDigit(petCount)}${speciesCode(species)}`;
}

/** Số thứ tự tiếp theo trong tháng (yyMM) của mã HS. */
export async function nextMonthSeq(db: D1Database, yymm: string): Promise<number> {
  const rows = await all<{ case_number: string }>(
    db,
    "SELECT case_number FROM cases WHERE case_number LIKE ?",
    `HS${yymm}%`,
  );
  let max = 0;
  for (const r of rows) {
    const m = CASE_NUMBER_RE.exec(r.case_number);
    if (m && m[1].slice(0, 4) === yymm) max = Math.max(max, Number(m[2]));
  }
  return max + 1;
}

/** Mã cho ca mới tạo (thường 1 bé lúc tạo; bé thêm sau sẽ đổi Y / ZZZ). */
export async function newCaseNumber(db: D1Database, petCount: number, species: (string | null | undefined)[], createdAt?: string): Promise<string> {
  const ymd = vnYmd(createdAt);
  const seq = await nextMonthSeq(db, ymd.slice(0, 4));
  return buildCaseNumber(`HS${ymd}-${String(seq).padStart(2, "0")}`, petCount, species);
}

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

/**
 * Cập nhật Y / ZZZ theo các bé hiện có. Chỉ áp dụng cho mã kiểu HS (mã kiểu cũ PV-... giữ nguyên
 * cho tới khi Admin đổi mã hàng loạt). Trả về mã mới nếu có đổi.
 */
export async function refreshCaseNumber(db: D1Database, caseId: string, by: string | null = null): Promise<string | null> {
  const cs = await first<{ case_number: string }>(db, "SELECT case_number FROM cases WHERE id = ?", caseId);
  if (!cs) return null;
  const base = caseNumberBase(cs.case_number);
  if (!base) return null;
  const species = await casePetSpecies(db, caseId);
  const next = buildCaseNumber(base, species.length || 1, species);
  if (next === cs.case_number) return null;
  await run(db, "UPDATE cases SET case_number = ?, updated_at = ? WHERE id = ?", next, nowIso(), caseId);
  await writeHistory(db, caseId, cs.case_number, next, "Số bé / loài thay đổi", by);
  return next;
}

/** Đổi mã kiểu cũ của mọi ca sang HS... Ngày và thứ tự theo ngày tạo ca. dry=true chỉ trả danh sách. */
export async function renumberLegacyCases(db: D1Database, by: string | null, dry: boolean) {
  const rows = await all<{ id: string; case_number: string; created_at: string }>(
    db,
    "SELECT id, case_number, created_at FROM cases WHERE case_number NOT LIKE 'HS%' ORDER BY created_at, case_number",
  );
  const seqByMonth = new Map<string, number>();
  const out: { id: string; old_number: string; new_number: string }[] = [];
  for (const r of rows) {
    const ymd = vnYmd(r.created_at);
    const yymm = ymd.slice(0, 4);
    let seq = seqByMonth.get(yymm);
    if (seq == null) seq = await nextMonthSeq(db, yymm);
    seqByMonth.set(yymm, seq + 1);
    const species = await casePetSpecies(db, r.id);
    const num = buildCaseNumber(`HS${ymd}-${String(seq).padStart(2, "0")}`, species.length || 1, species);
    out.push({ id: r.id, old_number: r.case_number, new_number: num });
  }
  if (!dry) {
    for (const x of out) {
      await run(db, "UPDATE cases SET case_number = ? WHERE id = ?", x.new_number, x.id);
      await writeHistory(db, x.id, x.old_number, x.new_number, "Đổi sang mã HSYYMMDD-XXYZZZ", by);
    }
  }
  return out;
}

/** SQL con: ca có mã cũ khớp (để ô tìm vẫn ra ca theo mã PV-... cũ). Tham số: 1 chuỗi LIKE. */
export const OLD_NUMBER_MATCH_SQL = "EXISTS (SELECT 1 FROM case_number_history h WHERE h.case_id = cs.id AND h.old_number LIKE ?)";
