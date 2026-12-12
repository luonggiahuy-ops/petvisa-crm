/* v1.83: ngày bay có 3 nơi: ngày bay của ca (cases.travel_date), mốc "Ngày bay" và chặng bay.
   Chặng bay là thông tin cụ thể nhất → khi thêm / sửa / xoá chặng, ngày bay của ca = ngày khởi hành
   của chặng đầu tiên, và mốc "Ngày bay" (chưa bay) đi theo. Trả về ngày mới nếu có thay đổi. */
export async function syncTravelDateFromSegments(db: D1Database, caseId: string): Promise<string | null> {
  const seg = await db.prepare(
    "SELECT MIN(substr(depart_date, 1, 10)) AS d FROM flight_segments WHERE case_id = ? AND length(IFNULL(depart_date, '')) >= 10",
  ).bind(caseId).first<{ d: string | null }>();
  const d = seg?.d || null;
  if (!d) return null;
  const cs = await db.prepare("SELECT travel_date FROM cases WHERE id = ?").bind(caseId).first<{ travel_date: string | null }>();
  if (!cs) return null;
  const now = new Date().toISOString();
  const changed = String(cs.travel_date || "").slice(0, 10) !== d;
  if (changed) await db.prepare("UPDATE cases SET travel_date = ?, updated_at = ? WHERE id = ?").bind(d, now, caseId).run();
  await db.prepare(
    "UPDATE case_milestones SET planned_date = ?, updated_at = ? WHERE case_id = ? AND milestone_key = 'flight' AND IFNULL(actual_date, '') = '' AND IFNULL(planned_date, '') <> ?",
  ).bind(d, now, caseId, d).run();
  return changed ? d : null;
}

/* v1.83: mã vé ba mẹ và chỗ cho bé có 2 nơi: trên ca (form nhanh "Việc của khách": owner_ticket_ref, pet_space_ref)
   và trên chặng bay (owner_pnr, space_ref / space_status). Nơi nào lưu sau cùng thì nơi kia đi theo, xét chặng đầu tiên. */
type FirstSeg = { id: string; owner_pnr: string | null; space_ref: string | null; space_status: string | null };
async function firstSegment(db: D1Database, caseId: string): Promise<FirstSeg | null> {
  return db.prepare("SELECT id, owner_pnr, space_ref, space_status FROM flight_segments WHERE case_id = ? ORDER BY seq, depart_date, created_at LIMIT 1")
    .bind(caseId).first<FirstSeg>();
}
const PLACEHOLDER = "Đã có xác nhận"; // form nhanh ghi chữ này khi chỉ tải ảnh xác nhận, chưa có mã

/** Ca → chặng đầu tiên (gọi sau khi sửa owner_ticket_ref / pet_space_ref trên ca). */
export async function pushCaseRefsToSegment(db: D1Database, caseId: string, refs: { owner_ticket_ref?: unknown; pet_space_ref?: unknown }, userId: string | null): Promise<void> {
  const seg = await firstSegment(db, caseId);
  if (!seg) return; // chưa có chặng: giữ trên ca, khi thêm chặng sẽ được lấy sang
  const sets: string[] = []; const vals: unknown[] = [];
  if ("owner_ticket_ref" in refs) {
    const v = String(refs.owner_ticket_ref ?? "").trim() || null;
    if ((v || null) !== (seg.owner_pnr || null)) { sets.push("owner_pnr = ?"); vals.push(v); }
  }
  if ("pet_space_ref" in refs) {
    const raw = String(refs.pet_space_ref ?? "").trim();
    const v = raw && raw !== PLACEHOLDER ? raw : null;
    if (v !== (seg.space_ref || null) && (v || !raw)) { sets.push("space_ref = ?"); vals.push(v); }
    if (raw && seg.space_status !== "confirmed") { sets.push("space_status = 'confirmed'"); }
  }
  if (!sets.length) return;
  await db.prepare(`UPDATE flight_segments SET ${sets.join(", ")}, updated_by = COALESCE(?, updated_by), updated_at = ? WHERE id = ?`)
    .bind(...vals, userId, new Date().toISOString(), seg.id).run();
}

/** Chặng đầu tiên → ca (gọi sau khi thêm / sửa / xoá chặng). Chặng chưa có mã thì không xoá mã đang có trên ca. */
export async function pullSegmentRefsToCase(db: D1Database, caseId: string): Promise<void> {
  const seg = await firstSegment(db, caseId);
  if (!seg) return;
  const cs = await db.prepare("SELECT owner_ticket_ref, pet_space_ref FROM cases WHERE id = ?").bind(caseId).first<{ owner_ticket_ref: string | null; pet_space_ref: string | null }>();
  if (!cs) return;
  const sets: string[] = []; const vals: unknown[] = [];
  if (seg.owner_pnr && seg.owner_pnr !== cs.owner_ticket_ref) { sets.push("owner_ticket_ref = ?"); vals.push(seg.owner_pnr); }
  const seat = seg.space_ref || (seg.space_status === "confirmed" ? (cs.pet_space_ref || PLACEHOLDER) : null);
  if (seat && seat !== cs.pet_space_ref) { sets.push("pet_space_ref = ?"); vals.push(seat); }
  if (!sets.length) return;
  await db.prepare(`UPDATE cases SET ${sets.join(", ")}, updated_at = ? WHERE id = ?`).bind(...vals, new Date().toISOString(), caseId).run();
}
