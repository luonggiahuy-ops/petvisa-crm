import { first } from "./db";

import { CASE_NOT_HIDDEN_SQL } from "./case-hidden";
/** Ca đang mở: chưa lưu trữ, chưa hủy, chưa hoàn tất. */
export const DUE_LIVE_SQL =
  `cs.archived_at IS NULL AND IFNULL(cs.is_cancelled, 0) = 0 AND cs.current_stage <> 'complete' AND ${CASE_NOT_HIDDEN_SQL}`;

const OWNS = "(cs.owner_sales_id = ? OR cs.owner_document_id = ? OR cs.owner_operation_id = ? OR cs.primary_owner_id = ?)";

function day(today: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(today) ? today : "1970-01-01";
}

export type DueWorkCounts = { today: number; overdue: number };

export type DueWorkOpts = {
  today: string;
  /** Thêm AND ... vào truy vấn ca (ví dụ phạm vi đối tác). */
  caseSql?: string;
  caseParams?: unknown[];
  includeTickets?: boolean;
  ticketSql?: string;
  ticketParams?: unknown[];
  /** Nếu có: chỉ việc giao cho người này, hoặc chưa giao trong ca người đó phụ trách. */
  mineId?: string;
};

/**
 * Một việc quá hạn / hôm nay là:
 * - mốc chưa có ngày thực tế, có ngày dự kiến;
 * - việc (tasks) đang mở (open / in_progress), có hạn;
 * - phản ánh đang mở (open / in_progress / waiting_customer), có hạn;
 * chỉ tính ca đang mở.
 * "Quá hạn" = hạn < hôm nay (giờ VN). "Hôm nay" = hạn đúng hôm nay.
 * Số đếm là số việc, không phải số ca.
 */
export async function dueWorkCounts(db: D1Database, opts: DueWorkOpts): Promise<DueWorkCounts> {
  const t = day(opts.today);
  const caseSql = opts.caseSql || "";
  const caseParams = opts.caseParams || [];
  const includeTickets = opts.includeTickets !== false;
  const ticketSql = opts.ticketSql || "";
  const ticketParams = opts.ticketParams || [];
  const mine = opts.mineId;

  const mineMs = mine ? `AND (m.assignee_id = ? OR (IFNULL(m.assignee_id, '') = '' AND ${OWNS}))` : "";
  const mineTask = mine ? `AND (tk.assignee_id = ? OR (IFNULL(tk.assignee_id, '') = '' AND ${OWNS}))` : "";
  const mineTicket = mine
    ? `AND (t.assignee_id = ? OR (IFNULL(t.assignee_id, '') = '' AND (t.case_id IS NULL OR ${OWNS})))`
    : "";
  const mineParams = mine ? [mine, mine, mine, mine, mine] : [];

  const ticketBranch = includeTickets
    ? `UNION ALL
       SELECT substr(t.due_date, 1, 10) AS d
       FROM tickets t
       LEFT JOIN cases cs ON cs.id = t.case_id
       WHERE t.status IN ('open', 'in_progress', 'waiting_customer')
         AND IFNULL(t.due_date, '') <> ''
         AND (t.case_id IS NULL OR (${DUE_LIVE_SQL}))
         ${mineTicket} ${ticketSql}`
    : "";

  const row = await first<{ today_n: number; overdue_n: number }>(
    db,
    `SELECT
       SUM(CASE WHEN d = ? THEN 1 ELSE 0 END) AS today_n,
       SUM(CASE WHEN d < ? THEN 1 ELSE 0 END) AS overdue_n
     FROM (
       SELECT substr(m.planned_date, 1, 10) AS d
       FROM case_milestones m
       JOIN cases cs ON cs.id = m.case_id
       WHERE ${DUE_LIVE_SQL}
         AND IFNULL(m.actual_date, '') = '' AND IFNULL(m.planned_date, '') <> ''
         ${mineMs} ${caseSql}
       UNION ALL
       SELECT substr(tk.due_at, 1, 10) AS d
       FROM tasks tk
       JOIN cases cs ON cs.id = tk.case_id
       WHERE ${DUE_LIVE_SQL}
         AND tk.status IN ('open', 'in_progress')
         AND IFNULL(tk.due_at, '') <> ''
         ${mineTask} ${caseSql}
       ${ticketBranch}
     )`,
    t,
    t,
    ...mineParams,
    ...caseParams,
    ...mineParams,
    ...caseParams,
    ...(includeTickets ? [...(mine ? mineParams : []), ...ticketParams] : []),
  );

  return {
    today: Number(row?.today_n || 0),
    overdue: Number(row?.overdue_n || 0),
  };
}
