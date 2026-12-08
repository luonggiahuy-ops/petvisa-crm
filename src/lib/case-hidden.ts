import { first, run } from "./db";
import { newId, nowIso } from "./ids";
import { writeAudit } from "./audit";
import { todayVN } from "./settings";
import type { AppUser } from "./types";

/** Ca chưa bị ẩn mềm (PVCB-44). Dùng với alias `cs`. */
export const CASE_NOT_HIDDEN_SQL = "NOT EXISTS (SELECT 1 FROM case_hidden h WHERE h.case_id = cs.id)";

export function caseNotHiddenSql(alias = "cs"): string {
  return `NOT EXISTS (SELECT 1 FROM case_hidden h WHERE h.case_id = ${alias}.id)`;
}

/** Ticket không gắn ca ẩn/lưu trữ. */
export const TICKET_CASE_VISIBLE_SQL = `(t.case_id IS NULL OR (
  NOT EXISTS (SELECT 1 FROM cases ax WHERE ax.id = t.case_id AND ax.archived_at IS NOT NULL)
  AND NOT EXISTS (SELECT 1 FROM case_hidden h WHERE h.case_id = t.case_id)
))`;

function day(today: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(today) ? today : "1970-01-01";
}

/**
 * "Quá hạn" đúng bộ lọc Quá hạn trên màn Ca:
 * có mốc / việc / phản ánh gắn ca đã quá hạn (hạn < hôm nay, giờ VN).
 * Không gồm ca Hoàn tất (Đã bay), ca hủy, ca lưu trữ.
 */
export function caseOverdueSql(today: string, alias = "cs"): string {
  const t = day(today);
  return `(
    ${alias}.current_stage <> 'complete'
    AND IFNULL(${alias}.is_cancelled, 0) = 0
    AND ${alias}.archived_at IS NULL
    AND (
      EXISTS (
        SELECT 1 FROM case_milestones m
        WHERE m.case_id = ${alias}.id
          AND IFNULL(m.actual_date, '') = ''
          AND IFNULL(m.planned_date, '') <> ''
          AND substr(m.planned_date, 1, 10) < '${t}'
      )
      OR EXISTS (
        SELECT 1 FROM tasks tk
        WHERE tk.case_id = ${alias}.id
          AND tk.status IN ('open', 'in_progress')
          AND IFNULL(tk.due_at, '') <> ''
          AND substr(tk.due_at, 1, 10) < '${t}'
      )
      OR EXISTS (
        SELECT 1 FROM tickets ti
        WHERE ti.case_id = ${alias}.id
          AND ti.status IN ('open', 'in_progress', 'waiting_customer')
          AND IFNULL(ti.due_date, '') <> ''
          AND substr(ti.due_date, 1, 10) < '${t}'
      )
    )
  )`;
}

export type HiddenRow = {
  case_id: string;
  hidden_at: string;
  hidden_by: string | null;
  reason: string | null;
  hidden_by_name?: string | null;
};

export type CaseOwnerIds = {
  primary_owner_id?: string | null;
  owner_sales_id?: string | null;
  owner_document_id?: string | null;
  owner_operation_id?: string | null;
};

export function isAdminUser(user: AppUser): boolean {
  return user.role === "admin" || user.base_role === "admin";
}

/** Admin, hoặc nhân viên được gán ca (phụ trách chính / sales / hồ sơ / vận hành). Không gồm đối tác. */
export function canHideOverdueCase(user: AppUser, row: CaseOwnerIds): boolean {
  if (user.user_kind === "partner") return false;
  if (isAdminUser(user)) return true;
  return [row.primary_owner_id, row.owner_sales_id, row.owner_document_id, row.owner_operation_id].includes(user.id);
}

export function canRestoreHiddenCase(user: AppUser): boolean {
  return user.user_kind !== "partner" && isAdminUser(user);
}

export async function getHidden(db: D1Database, caseId: string): Promise<HiddenRow | null> {
  return first<HiddenRow>(
    db,
    `SELECT h.case_id, h.hidden_at, h.hidden_by, h.reason, u.full_name AS hidden_by_name
     FROM case_hidden h LEFT JOIN users u ON u.id = h.hidden_by
     WHERE h.case_id = ?`,
    caseId,
  );
}

export async function isCaseOverdue(db: D1Database, caseId: string, today = todayVN()): Promise<boolean> {
  const row = await first<{ ok: number }>(
    db,
    `SELECT 1 AS ok FROM cases cs WHERE cs.id = ? AND ${caseOverdueSql(today)}`,
    caseId,
  );
  return Boolean(row);
}

export async function hideOverdueCase(
  db: D1Database,
  user: AppUser,
  caseId: string,
  reason: string | null,
  request?: Request,
): Promise<{ hidden_at: string }> {
  const cs = await first<{
    id: string;
    case_number: string;
    current_stage: string;
    is_cancelled: number;
    archived_at: string | null;
    primary_owner_id: string | null;
    owner_sales_id: string | null;
    owner_document_id: string | null;
    owner_operation_id: string | null;
  }>(
    db,
    `SELECT id, case_number, current_stage, is_cancelled, archived_at,
            primary_owner_id, owner_sales_id, owner_document_id, owner_operation_id
     FROM cases WHERE id = ?`,
    caseId,
  );
  if (!cs) throw Object.assign(new Error("Không tìm thấy hồ sơ"), { status: 404 });
  if (!canHideOverdueCase(user, cs)) throw Object.assign(new Error("Chỉ Admin hoặc nhân viên phụ trách ca được ẩn ca quá hạn"), { status: 403 });
  if (Number(cs.is_cancelled) === 1) throw Object.assign(new Error("Ca đã hủy, không ẩn kiểu này"), { status: 400 });
  if (cs.archived_at) throw Object.assign(new Error("Ca đang ẩn. Khôi phục nếu cần, hoặc để nguyên ở mục Đã ẩn"), { status: 400 });
  if (await getHidden(db, caseId)) throw Object.assign(new Error("Ca đã được ẩn"), { status: 400 });
  if (cs.current_stage === "complete") throw Object.assign(new Error("Ca đã hoàn tất / đã bay, không ẩn bằng thao tác này"), { status: 400 });
  if (!(await isCaseOverdue(db, caseId))) {
    throw Object.assign(new Error("Chỉ ẩn được ca đang quá hạn (có mốc, việc hoặc phản ánh quá hạn)"), { status: 400 });
  }
  const now = nowIso();
  const why = reason ? reason.trim().slice(0, 500) : "";
  await run(db, "INSERT INTO case_hidden (case_id, hidden_at, hidden_by, reason) VALUES (?, ?, ?, ?)", caseId, now, user.id, why || null);
  await run(
    db,
    `INSERT INTO case_stage_history (id, case_id, from_stage, to_stage, changed_by, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    newId("csh"),
    caseId,
    cs.current_stage,
    cs.current_stage,
    user.id,
    `Ẩn ca quá hạn${why ? `: ${why}` : ""}`,
    now,
  );
  await run(db, "UPDATE notifications SET resolved_at = COALESCE(resolved_at, ?) WHERE case_id = ? AND resolved_at IS NULL", now, caseId);
  await writeAudit(db, {
    user,
    action: "hide_overdue",
    entityType: "case",
    entityId: caseId,
    caseId,
    summary: `Ẩn ca quá hạn ${cs.case_number}${why ? `: ${why}` : ""}`,
    after: { hidden_at: now, reason: why || null },
    request,
  });
  return { hidden_at: now };
}

export async function restoreHiddenCase(
  db: D1Database,
  user: AppUser,
  caseId: string,
  request?: Request,
): Promise<{ restored_at: string }> {
  if (!canRestoreHiddenCase(user)) throw Object.assign(new Error("Chỉ Admin được khôi phục ca đã ẩn"), { status: 403 });
  const cs = await first<{ id: string; case_number: string; current_stage: string }>(
    db,
    "SELECT id, case_number, current_stage FROM cases WHERE id = ?",
    caseId,
  );
  if (!cs) throw Object.assign(new Error("Không tìm thấy hồ sơ"), { status: 404 });
  const hid = await getHidden(db, caseId);
  if (!hid) throw Object.assign(new Error("Ca này không nằm trong mục đã xoá"), { status: 400 });
  const now = nowIso();
  await run(db, "DELETE FROM case_hidden WHERE case_id = ?", caseId);
  await run(
    db,
    `INSERT INTO case_stage_history (id, case_id, from_stage, to_stage, changed_by, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    newId("csh"),
    caseId,
    cs.current_stage,
    cs.current_stage,
    user.id,
    "Khôi phục ca đã ẩn",
    now,
  );
  await writeAudit(db, {
    user,
    action: "restore_hidden",
    entityType: "case",
    entityId: caseId,
    caseId,
    summary: `Khôi phục ca đã ẩn ${cs.case_number}`,
    before: { hidden_at: hid.hidden_at, reason: hid.reason },
    request,
  });
  return { restored_at: now };
}
