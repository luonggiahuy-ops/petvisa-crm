import { Hono } from "hono";
import { all, first } from "../lib/db";
import { isExternalViewer } from "../lib/scope";
import { todayVN } from "../lib/settings";
import type { AppUser } from "../lib/types";
import { listExtraSql } from "./cases";
import { dueWorkCounts } from "../lib/due-work";
import { CASE_NOT_HIDDEN_SQL } from "../lib/case-hidden";

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };

/** v1.16 "Việc của tôi": việc / mốc quá hạn, giấy tờ sắp đến hạn, ca cần theo dõi của người đang đăng nhập. */
export const myWork = new Hono<AppEnv>();

const DEST_NAME = `(CASE WHEN dt.id = 'dst_other' THEN COALESCE((SELECT ap.country FROM airports ap WHERE ap.iata = cs.destination_airport), dt.country_name) ELSE dt.country_name END)`;
const NOT_LOST_SQL = `NOT EXISTS (SELECT 1 FROM customers cu WHERE cu.id = cs.customer_id AND IFNULL(cu.is_lost, 0) = 1)`;
const LIVE = `cs.archived_at IS NULL AND IFNULL(cs.is_cancelled, 0) = 0 AND cs.current_stage <> 'complete' AND ${CASE_NOT_HIDDEN_SQL} AND ${NOT_LOST_SQL}`;
const OWNS = "(cs.owner_sales_id = ? OR cs.owner_document_id = ? OR cs.owner_operation_id = ? OR cs.primary_owner_id = ?)";

myWork.get("/", async (c) => {
  const user = c.get("user");
  if (isExternalViewer(user)) return c.json({ ok: false, error: "Mục này dành cho nhân viên Petvisa" }, 403);
  const all_ = c.req.query("scope") === "all" && user.role === "admin";
  const staleDays = Math.min(60, Math.max(3, Number(c.req.query("stale_days")) || 7));
  const today = todayVN();
  const t = /^\d{4}-\d{2}-\d{2}$/.test(today) ? today : "1970-01-01";
  const db = c.env.DB;
  const me = user.id;

  const caseCols = `cs.id AS case_id, cs.case_number, p.name AS pet_name, c.full_name AS customer_name, ${DEST_NAME} AS destination_name, cs.travel_date`;
  const joins = `JOIN pets p ON p.id = cs.pet_id JOIN customers c ON c.id = cs.customer_id LEFT JOIN destination_templates dt ON dt.id = cs.destination_template_id`;

  // Việc quá hạn: hạn < hôm nay. Giao cho tôi, hoặc chưa giao trong ca tôi phụ trách (trừ khi scope=all).
  const taskScope = all_ ? "" : `AND (t.assignee_id = ? OR (IFNULL(t.assignee_id, '') = '' AND ${OWNS}))`;
  const tasks = await all<Record<string, unknown>>(
    db,
    `SELECT 'task' AS kind, t.id, t.title, substr(t.due_at, 1, 10) AS due, u.full_name AS assignee_name, ${caseCols}
     FROM tasks t JOIN cases cs ON cs.id = t.case_id ${joins} LEFT JOIN users u ON u.id = t.assignee_id
     WHERE t.status IN ('open', 'in_progress') AND IFNULL(t.due_at, '') <> '' AND substr(t.due_at, 1, 10) < ?
       AND ${LIVE} ${taskScope}
     ORDER BY t.due_at LIMIT 60`,
    t, ...(all_ ? [] : [me, me, me, me, me]),
  );
  const msScope = all_ ? "" : `AND (m.assignee_id = ? OR (IFNULL(m.assignee_id, '') = '' AND ${OWNS}))`;
  const milestones = await all<Record<string, unknown>>(
    db,
    `SELECT 'milestone' AS kind, m.id, m.label AS title, m.planned_date AS due, u.full_name AS assignee_name, ${caseCols}
     FROM case_milestones m JOIN cases cs ON cs.id = m.case_id ${joins} LEFT JOIN users u ON u.id = m.assignee_id
     WHERE IFNULL(m.actual_date, '') = '' AND IFNULL(m.planned_date, '') <> '' AND substr(m.planned_date, 1, 10) < ?
       AND ${LIVE} ${msScope}
     ORDER BY m.planned_date LIMIT 60`,
    t, ...(all_ ? [] : [me, me, me, me, me]),
  );
  const ticketScope = all_ ? "" : `AND (tk.assignee_id = ? OR (IFNULL(tk.assignee_id, '') = '' AND (tk.case_id IS NULL OR ${OWNS})))`;
  const tickets = await all<Record<string, unknown>>(
    db,
    `SELECT 'ticket' AS kind, tk.id, tk.title, substr(tk.due_date, 1, 10) AS due, u.full_name AS assignee_name,
            cs.id AS case_id, cs.case_number, p.name AS pet_name, c.full_name AS customer_name, ${DEST_NAME} AS destination_name, cs.travel_date
     FROM tickets tk
     LEFT JOIN cases cs ON cs.id = tk.case_id
     LEFT JOIN pets p ON p.id = cs.pet_id
     LEFT JOIN customers c ON c.id = cs.customer_id
     LEFT JOIN destination_templates dt ON dt.id = cs.destination_template_id
     LEFT JOIN users u ON u.id = tk.assignee_id
     WHERE tk.status IN ('open', 'in_progress', 'waiting_customer')
       AND IFNULL(tk.due_date, '') <> '' AND substr(tk.due_date, 1, 10) < ?
       AND (tk.case_id IS NULL OR (${LIVE}))
       ${ticketScope}
     ORDER BY tk.due_date LIMIT 60`,
    t, ...(all_ ? [] : [me, me, me, me, me]),
  );
  const overdue = [...tasks, ...milestones, ...tickets].sort((a, b) => String(a.due).localeCompare(String(b.due))).slice(0, 80);
  const dueCounts = await dueWorkCounts(db, {
    today: t,
    includeTickets: true,
    mineId: all_ ? undefined : me,
  });

  // Giấy tờ bắt buộc còn thiếu, hạn = ngày bay - số ngày cần trước; quá hạn hoặc trong 14 ngày tới.
  const caseScope = all_ ? "" : `AND ${OWNS}`;
  const docs = await all<Record<string, unknown>>(
    db,
    `SELECT * FROM (
       SELECT ci.id, ci.label AS title, ci.status, date(cs.travel_date, '-' || ci.due_days_before_flight || ' days') AS due, ${caseCols}
       FROM case_checklist_items ci JOIN cases cs ON cs.id = ci.case_id ${joins}
       WHERE ci.is_required = 1 AND ci.status NOT IN ('verified', 'not_applicable')
         AND ci.due_days_before_flight IS NOT NULL AND IFNULL(cs.travel_date, '') <> ''
         AND ${LIVE} ${caseScope}
     ) x WHERE x.due <= date(?, '+14 days') ORDER BY x.due LIMIT 80`,
    ...(all_ ? [] : [me, me, me, me]), t,
  );

  // Ca cần theo dõi: ca đang mở tôi phụ trách có điểm ưu tiên, bay trong 14 ngày hoặc lâu không cập nhật.
  const follow = await all<Record<string, unknown>>(
    db,
    `SELECT * FROM (
       SELECT ${caseCols}, cs.current_stage AS stage, cs.updated_at,
         CAST(julianday(?) - julianday(substr(cs.updated_at, 1, 10)) AS INTEGER) AS days_idle,
         ${listExtraSql(t)}
       FROM cases cs ${joins}
       WHERE ${LIVE} ${caseScope}
     ) x
     WHERE x.priority_score > 0 OR (IFNULL(x.travel_date, '') <> '' AND x.travel_date BETWEEN ? AND date(?, '+14 days')) OR x.days_idle >= ?
     ORDER BY x.priority_score DESC, CASE WHEN IFNULL(x.travel_date, '') = '' THEN 1 ELSE 0 END, x.travel_date, x.updated_at
     LIMIT 40`,
    t, ...(all_ ? [] : [me, me, me, me]), t, t, staleDays,
  );
  // v1.17: số ca chưa giao Sales (giữ cho bộ lọc cũ). Ca chưa nhận = chưa có phụ trách chính.
  const unassigned = ["admin", "sales"].includes(user.role)
    ? Number((await first<{ n: number }>(c.env.DB, `SELECT COUNT(*) AS n FROM cases cs WHERE ${LIVE} AND IFNULL(cs.owner_sales_id, '') = ''`))?.n || 0)
    : 0;
  const canSeeUnclaimed = ["admin", "sales", "document_staff"].includes(user.role);
  const unclaimed_cases = canSeeUnclaimed
    ? await all<Record<string, unknown>>(
        db,
        `SELECT cs.id AS case_id, cs.case_number, p.name AS pet_name, c.full_name AS customer_name, ${DEST_NAME} AS destination_name, cs.travel_date, cs.current_stage AS stage, cs.created_at
         FROM cases cs ${joins}
         WHERE ${LIVE} AND IFNULL(cs.primary_owner_id, '') = ''
         ORDER BY cs.created_at DESC LIMIT 40`,
      )
    : [];
  const unclaimed = canSeeUnclaimed
    ? Number((await first<{ n: number }>(db, `SELECT COUNT(*) AS n FROM cases cs WHERE ${LIVE} AND IFNULL(cs.primary_owner_id, '') = ''`))?.n || 0)
    : 0;
  // PVCB-45: việc nội bộ (không bắt buộc gắn ca). Của tôi = tôi tạo hoặc được giao.
  const todoScope = all_ ? "" : `AND (td.created_by = ? OR EXISTS (SELECT 1 FROM todo_assignees a WHERE a.todo_id = td.id AND a.user_id = ?))`;
  const todoRows = await all<Record<string, unknown>>(
    db,
    `SELECT td.id, td.title, td.due_date, td.status, td.customer_id, td.case_id, td.ticket_id,
            cu.full_name AS customer_name, cs.case_number, tk.ticket_number,
            (SELECT GROUP_CONCAT(u.full_name, ', ') FROM todo_assignees a JOIN users u ON u.id = a.user_id WHERE a.todo_id = td.id) AS assignee_names
     FROM todos td
     LEFT JOIN customers cu ON cu.id = td.customer_id
     LEFT JOIN cases cs ON cs.id = td.case_id
     LEFT JOIN tickets tk ON tk.id = td.ticket_id
     WHERE td.status = 'open' ${todoScope}
       AND (td.customer_id IS NULL OR NOT EXISTS (SELECT 1 FROM customers cu WHERE cu.id = td.customer_id AND IFNULL(cu.is_lost, 0) = 1))
       AND (td.case_id IS NULL OR NOT EXISTS (SELECT 1 FROM cases cs JOIN customers cu ON cu.id = cs.customer_id WHERE cs.id = td.case_id AND IFNULL(cu.is_lost, 0) = 1))
     ORDER BY CASE WHEN IFNULL(td.due_date, '') = '' THEN 1 ELSE 0 END, td.due_date, td.created_at DESC
     LIMIT 80`,
    ...(all_ ? [] : [me, me]),
  );

  return c.json({
    ok: true,
    data: {
      today: t, scope: all_ ? "all" : "me", stale_days: staleDays,
      overdue, docs, follow, unassigned, unclaimed, unclaimed_cases,
      todos: todoRows,
      counts: {
        overdue: dueCounts.overdue,
        docs_overdue: docs.filter((d) => String(d.due) < t).length,
        docs_soon: docs.filter((d) => String(d.due) >= t).length,
        follow: follow.length,
        unclaimed,
      },
    },
  });
});