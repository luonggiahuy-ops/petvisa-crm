import { Hono } from "hono";
import { all, first, run } from "../lib/db";
import { nowIso } from "../lib/ids";
import { writeAudit } from "../lib/audit";
import { hasPerm } from "../lib/permissions";
import { isExternalViewer } from "../lib/scope";
import { todayVN } from "../lib/settings";
import { addDays } from "../lib/dates";
import { CASE_NOT_HIDDEN_SQL } from "../lib/case-hidden";
import { claimCase, primaryOwnerReady } from "../lib/case-claim";
import { todayLayout } from "../lib/staff-ux-batch2";
import { listDocsDeadlines, listDocsQueue, listOpsFlights, listStuckCases } from "../lib/staff-ux-batch2-db";
import type { AppUser } from "../lib/types";

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };

/**
 * v1.47 "Hôm nay của tôi": việc quá hạn, đến hạn hôm nay, ca sắp bay 14 ngày, lead chờ nhận.
 * "Hạn" = việc nội bộ (todos.due_date), mốc chưa xong (case_milestones.planned_date),
 * việc trong ca (tasks.due_at) và phản ánh đang mở (tickets.due_date, khi có quyền xem phản ánh).
 * Phạm vi "của tôi" giống Việc của tôi: ca tôi phụ trách (Sales / Giấy tờ / Vận hành / phụ trách chính)
 * hoặc mục giao thẳng cho tôi. Admin bật "Xem cả nhóm" (scope=team) để xem toàn bộ.
 */
export const today = new Hono<AppEnv>();

const DEST_NAME = `(CASE WHEN dt.id = 'dst_other' THEN COALESCE((SELECT ap.country FROM airports ap WHERE ap.iata = cs.destination_airport), dt.country_name) ELSE dt.country_name END)`;
const NOT_LOST_SQL = `NOT EXISTS (SELECT 1 FROM customers cu2 WHERE cu2.id = cs.customer_id AND IFNULL(cu2.is_lost, 0) = 1)`;
const LIVE = `cs.archived_at IS NULL AND IFNULL(cs.is_cancelled, 0) = 0 AND cs.current_stage <> 'complete' AND ${CASE_NOT_HIDDEN_SQL} AND ${NOT_LOST_SQL}`;
const OWNS = "(cs.owner_sales_id = ? OR cs.owner_document_id = ? OR cs.owner_operation_id = ? OR cs.primary_owner_id = ?)";
const CLAIM_LEAD_ROLES = ["admin", "sales", "document_staff"];
const VN_DAY = (col: string) => `date(${col}, '+7 hours')`;

function staffOnly(user: AppUser): boolean {
  return !isExternalViewer(user) && user.user_kind !== "partner";
}
export function canTeamView(user: AppUser): boolean {
  return user.role === "admin";
}
function canClaimLead(user: AppUser): boolean {
  return CLAIM_LEAD_ROLES.includes(user.role) && hasPerm(user, "records.edit");
}
function isoDay(v: unknown): string | null {
  const m = String(v || "").trim().match(/^(\d{4}-\d{2}-\d{2})$/);
  if (!m) return null;
  const t = Date.parse(m[1] + "T00:00:00Z");
  return Number.isNaN(t) ? null : m[1];
}
function dayDiff(a: string, b: string): number {
  return Math.round((Date.parse(a + "T00:00:00Z") - Date.parse(b + "T00:00:00Z")) / 86400000);
}
function vnStamp(iso: string): string {
  const d = new Date(Date.parse(iso) + 7 * 3600000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getUTCHours())}:${p(d.getUTCMinutes())} ${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
}
function vnDate(day: string | null | undefined): string {
  if (!day) return "";
  const [y, m, d] = String(day).slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

const CASE_COLS = `cs.id AS case_id, cs.case_number, cs.current_stage AS stage, p.name AS pet_name, c.id AS customer_id, c.full_name AS customer_name, c.phone, c.zalo_id, ${DEST_NAME} AS destination_name, cs.travel_date`;
const CASE_JOINS = `JOIN pets p ON p.id = cs.pet_id JOIN customers c ON c.id = cs.customer_id LEFT JOIN destination_templates dt ON dt.id = cs.destination_template_id`;

type Item = Record<string, unknown> & { kind: string; id: string; due: string };

async function feed(db: D1Database, user: AppUser, team: boolean, t: string, horizon = 14) {
  // v1.53: lấy luôn việc sắp tới (tới `horizon` ngày) cho phần Lịch trình.
  const upTo = addDays(t, horizon);
  const me = user.id;
  const mine5 = team ? [] : [me, me, me, me, me];
  const items: Item[] = [];

  // 1) Việc nội bộ: tôi tạo hoặc được giao.
  const todoScope = team ? "" : `AND (td.created_by = ? OR EXISTS (SELECT 1 FROM todo_assignees a WHERE a.todo_id = td.id AND a.user_id = ?))`;
  const todos = await all<Item>(
    db,
    `SELECT 'todo' AS kind, td.id, td.title, td.due_date AS due,
            cs.id AS case_id, cs.case_number, cs.current_stage AS stage, p.name AS pet_name,
            COALESCE(cu.id, cc.id) AS customer_id, COALESCE(cu.full_name, cc.full_name) AS customer_name,
            COALESCE(cu.phone, cc.phone) AS phone, COALESCE(cu.zalo_id, cc.zalo_id) AS zalo_id, NULL AS destination_name, cs.travel_date,
            (SELECT GROUP_CONCAT(u.full_name, ', ') FROM todo_assignees a JOIN users u ON u.id = a.user_id WHERE a.todo_id = td.id) AS assignee_name
     FROM todos td
     LEFT JOIN customers cu ON cu.id = td.customer_id
     LEFT JOIN cases cs ON cs.id = td.case_id
     LEFT JOIN pets p ON p.id = cs.pet_id
     LEFT JOIN customers cc ON cc.id = cs.customer_id
     WHERE td.status = 'open' AND IFNULL(td.due_date, '') <> '' AND substr(td.due_date, 1, 10) <= ? ${todoScope}
       AND IFNULL(cu.is_lost, 0) = 0 AND IFNULL(cc.is_lost, 0) = 0
       AND (td.case_id IS NULL OR (cs.archived_at IS NULL AND IFNULL(cs.is_cancelled, 0) = 0))
     ORDER BY td.due_date LIMIT 200`,
    upTo, ...(team ? [] : [me, me]),
  );
  items.push(...todos);

  // 2) Mốc chưa xong của ca tôi phụ trách / giao cho tôi.
  const msScope = team ? "" : `AND (m.assignee_id = ? OR (IFNULL(m.assignee_id, '') = '' AND ${OWNS}))`;
  items.push(...(await all<Item>(
    db,
    `SELECT 'milestone' AS kind, m.id, m.label AS title, substr(m.planned_date, 1, 10) AS due, m.milestone_key, u.full_name AS assignee_name, ${CASE_COLS}
     FROM case_milestones m JOIN cases cs ON cs.id = m.case_id ${CASE_JOINS} LEFT JOIN users u ON u.id = m.assignee_id
     WHERE IFNULL(m.actual_date, '') = '' AND IFNULL(m.planned_date, '') <> '' AND substr(m.planned_date, 1, 10) <= ?
       AND ${LIVE} ${msScope}
     ORDER BY m.planned_date LIMIT 200`,
    upTo, ...mine5,
  )));

  // 3) Việc trong ca (bảng tasks cũ).
  const taskScope = team ? "" : `AND (tk.assignee_id = ? OR (IFNULL(tk.assignee_id, '') = '' AND ${OWNS}))`;
  items.push(...(await all<Item>(
    db,
    `SELECT 'task' AS kind, tk.id, tk.title, substr(tk.due_at, 1, 10) AS due, u.full_name AS assignee_name, ${CASE_COLS}
     FROM tasks tk JOIN cases cs ON cs.id = tk.case_id ${CASE_JOINS} LEFT JOIN users u ON u.id = tk.assignee_id
     WHERE tk.status IN ('open', 'in_progress') AND IFNULL(tk.due_at, '') <> '' AND substr(tk.due_at, 1, 10) <= ?
       AND ${LIVE} ${taskScope}
     ORDER BY tk.due_at LIMIT 200`,
    upTo, ...mine5,
  )));

  // 4) Phản ánh có hạn (chỉ khi được xem phản ánh).
  const seeTickets = hasPerm(user, "tickets.view");
  if (seeTickets) {
    const tkScope = team ? "" : `AND (t.assignee_id = ? OR (IFNULL(t.assignee_id, '') = '' AND (t.case_id IS NULL OR ${OWNS})))`;
    items.push(...(await all<Item>(
      db,
      `SELECT 'ticket' AS kind, t.id, t.ticket_number || ' · ' || t.title AS title, substr(t.due_date, 1, 10) AS due, u.full_name AS assignee_name,
              cs.id AS case_id, cs.case_number, cs.current_stage AS stage, p.name AS pet_name,
              COALESCE(c.id, tc.id) AS customer_id, COALESCE(c.full_name, tc.full_name) AS customer_name,
              COALESCE(c.phone, tc.phone) AS phone, COALESCE(c.zalo_id, tc.zalo_id) AS zalo_id, ${DEST_NAME} AS destination_name, cs.travel_date
       FROM tickets t
       LEFT JOIN cases cs ON cs.id = t.case_id
       LEFT JOIN pets p ON p.id = cs.pet_id
       LEFT JOIN customers c ON c.id = cs.customer_id
       LEFT JOIN customers tc ON tc.id = t.customer_id
       LEFT JOIN destination_templates dt ON dt.id = cs.destination_template_id
       LEFT JOIN users u ON u.id = t.assignee_id
       WHERE t.status IN ('open', 'in_progress', 'waiting_customer') AND IFNULL(t.due_date, '') <> '' AND substr(t.due_date, 1, 10) <= ?
         AND (t.case_id IS NULL OR (${LIVE}))
         ${tkScope}
       ORDER BY t.due_date LIMIT 200`,
      upTo, ...mine5,
    )));
  }

  const write = hasPerm(user, "records.edit");
  for (const it of items) {
    const due = String(it.due || "").slice(0, 10);
    it.due = due;
    it.days_overdue = due < t ? dayDiff(t, due) : 0;
    // Xong / Dời: việc nội bộ (mọi nhân viên), mốc và việc trong ca (cần quyền sửa ca).
    // Mốc "Ngày bay" không dời ở đây vì sẽ đổi ngày bay của ca. Phản ánh: mở phản ánh để xử lý.
    it.can_done = it.kind === "todo" || ((it.kind === "milestone" || it.kind === "task") && write);
    it.can_snooze = it.kind === "todo" || (it.kind === "task" && write) || (it.kind === "milestone" && write && it.milestone_key !== "flight");
  }
  const overdue = items.filter((x) => x.due < t).sort((a, b) => a.due.localeCompare(b.due) || String(a.title).localeCompare(String(b.title)));
  const dueToday = items.filter((x) => x.due === t).sort((a, b) => String(a.title).localeCompare(String(b.title)));
  const upcoming = items.filter((x) => x.due > t).sort((a, b) => a.due.localeCompare(b.due) || String(a.title).localeCompare(String(b.title)));

  // Đã xong hôm nay (giờ VN), chỉ tính mục có hạn tới hôm nay.
  const doneTodos = await first<{ n: number }>(
    db,
    `SELECT COUNT(*) AS n FROM todos td WHERE td.status = 'done' AND IFNULL(td.completed_at, '') <> '' AND ${VN_DAY("td.completed_at")} = ?
       AND IFNULL(td.due_date, '') <> '' AND substr(td.due_date, 1, 10) <= ? ${todoScope}`,
    t, t, ...(team ? [] : [me, me]),
  );
  const doneMs = await first<{ n: number }>(
    db,
    `SELECT COUNT(*) AS n FROM case_milestones m JOIN cases cs ON cs.id = m.case_id
     WHERE substr(IFNULL(m.actual_date, ''), 1, 10) = ? AND IFNULL(m.planned_date, '') <> '' AND substr(m.planned_date, 1, 10) <= ?
       AND ${LIVE} ${msScope}`,
    t, t, ...mine5,
  );
  const doneTasks = await first<{ n: number }>(
    db,
    `SELECT COUNT(*) AS n FROM tasks tk JOIN cases cs ON cs.id = tk.case_id
     WHERE tk.status = 'done' AND IFNULL(tk.completed_at, '') <> '' AND ${VN_DAY("tk.completed_at")} = ?
       AND IFNULL(tk.due_at, '') <> '' AND substr(tk.due_at, 1, 10) <= ? ${taskScope}`,
    t, t, ...mine5,
  );
  let doneTickets = 0;
  if (seeTickets) {
    const tkScope = team ? "" : `AND (t.assignee_id = ? OR (IFNULL(t.assignee_id, '') = '' AND (t.case_id IS NULL OR EXISTS (SELECT 1 FROM cases cs WHERE cs.id = t.case_id AND ${OWNS}))))`;
    doneTickets = Number((await first<{ n: number }>(
      db,
      `SELECT COUNT(*) AS n FROM tickets t WHERE IFNULL(t.resolved_at, '') <> '' AND ${VN_DAY("t.resolved_at")} = ?
         AND IFNULL(t.due_date, '') <> '' AND substr(t.due_date, 1, 10) <= ? ${tkScope}`,
      t, t, ...mine5,
    ))?.n || 0);
  }
  const done = Number(doneTodos?.n || 0) + Number(doneMs?.n || 0) + Number(doneTasks?.n || 0) + doneTickets;

  // Sắp bay trong 14 ngày (theo ngày bay của ca).
  const caseScope = team ? "" : `AND ${OWNS}`;
  const flights = await all<Record<string, unknown>>(
    db,
    `SELECT ${CASE_COLS}, CAST(julianday(substr(cs.travel_date, 1, 10)) - julianday(?) AS INTEGER) AS days_left,
       /* v1.89: cho thẻ vé máy bay: mã sân bay (ca hoặc chặng đầu / cuối) + tiến độ giấy tờ */
       COALESCE(NULLIF(cs.origin_airport, ''), (SELECT f.origin FROM flight_segments f WHERE f.case_id = cs.id ORDER BY f.seq, f.depart_date LIMIT 1)) AS route_from_iata,
       COALESCE(NULLIF(cs.destination_airport, ''), (SELECT f.destination FROM flight_segments f WHERE f.case_id = cs.id ORDER BY f.seq DESC, f.depart_date DESC LIMIT 1)) AS route_to_iata,
       (SELECT COUNT(*) FROM case_checklist_items k WHERE k.case_id = cs.id AND IFNULL(k.pet_hidden, 0) = 0 AND IFNULL(k.kind_hidden, 0) = 0 AND IFNULL(k.tpl_hidden, 0) = 0) AS docs_total,
       (SELECT COUNT(*) FROM case_checklist_items k WHERE k.case_id = cs.id AND IFNULL(k.pet_hidden, 0) = 0 AND IFNULL(k.kind_hidden, 0) = 0 AND IFNULL(k.tpl_hidden, 0) = 0
          AND k.status IN ('received', 'verified', 'not_applicable')) AS docs_done
     FROM cases cs ${CASE_JOINS}
     WHERE ${LIVE} AND cs.current_stage <> 'flight' AND IFNULL(cs.travel_date, '') <> ''
       AND substr(cs.travel_date, 1, 10) BETWEEN ? AND ? ${caseScope}
     ORDER BY cs.travel_date, cs.case_number LIMIT 60`,
    t, t, addDays(t, Math.max(14, horizon)), ...(team ? [] : [me, me, me, me]),
  );

  // v1.53: tổng quan ca đang mở theo giai đoạn (của tôi hoặc cả nhóm).
  const pipeline = await all<{ stage: string; n: number }>(
    db,
    `SELECT cs.current_stage AS stage, COUNT(*) AS n FROM cases cs WHERE ${LIVE} ${caseScope} GROUP BY cs.current_stage`,
    ...(team ? [] : [me, me, me, me]),
  );

  return {
    overdue,
    due_today: dueToday,
    upcoming,
    pipeline,
    flights,
    progress: { done, total: done + overdue.length + dueToday.length },
  };
}

/** Khách mới chờ nhận: ca đang mở chưa có phụ trách chính, và khách chưa có phụ trách mà chưa có ca đang mở. */
async function leads(db: D1Database, user: AppUser) {
  if (!staffOnly(user) || !CLAIM_LEAD_ROLES.includes(user.role)) return { rows: [] as Record<string, unknown>[], count: 0 };
  const rows: Record<string, unknown>[] = [];
  if (await primaryOwnerReady(db)) {
    rows.push(...(await all<Record<string, unknown>>(
      db,
      `SELECT 'case' AS kind, cs.id, cs.created_at, ${CASE_COLS}
       FROM cases cs ${CASE_JOINS}
       WHERE ${LIVE} AND IFNULL(cs.primary_owner_id, '') = ''
       ORDER BY cs.created_at LIMIT 60`,
    )));
  }
  rows.push(...(await all<Record<string, unknown>>(
    db,
    `SELECT 'customer' AS kind, c.id, c.created_at, NULL AS case_id, NULL AS case_number, NULL AS stage, NULL AS pet_name,
            c.id AS customer_id, c.full_name AS customer_name, c.phone, c.zalo_id, NULL AS destination_name, NULL AS travel_date, c.source, c.source_detail
     FROM customers c
     WHERE IFNULL(c.owner_user_id, '') = '' AND IFNULL(c.is_lost, 0) = 0 AND c.archived_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM cases cs WHERE cs.customer_id = c.id AND cs.archived_at IS NULL AND IFNULL(cs.is_cancelled, 0) = 0 AND cs.current_stage <> 'complete')
     ORDER BY c.created_at LIMIT 60`,
  )));
  const now = Date.now();
  for (const r of rows) {
    const t = Date.parse(String(r.created_at || ""));
    r.wait_hours = Number.isNaN(t) ? null : Math.max(0, Math.floor((now - t) / 3600000));
  }
  rows.sort((a, b) => String(a.created_at || "").localeCompare(String(b.created_at || "")));
  return { rows, count: rows.length };
}

today.get("/", async (c) => {
  const user = c.get("user");
  if (!staffOnly(user)) return c.json({ ok: false, error: "Mục này dành cho nhân viên Petvisa" }, 403);
  const wantTeam = c.req.query("scope") === "team";
  if (wantTeam && !canTeamView(user)) return c.json({ ok: false, error: "Chỉ quản lý xem được việc của cả nhóm" }, 403);
  const t = todayVN();
  const db = c.env.DB;
  // v1.53: horizon = số ngày của phần Lịch trình (mặc định 14, tối đa 60; màn Lịch trình dùng 30).
  const horizon = Math.max(1, Math.min(60, Number(c.req.query("horizon") || 14) || 14));
  const [f, l, stuck, docsQueue, docsDeadlines, opsFlights] = await Promise.all([
    feed(db, user, wantTeam, t, horizon),
    leads(db, user),
    listStuckCases(db, user, wantTeam, t),
    listDocsQueue(db, user, wantTeam),
    listDocsDeadlines(db, user, wantTeam, t),
    listOpsFlights(db, user, wantTeam, t),
  ]);
  return c.json({
    ok: true,
    data: {
      today: t,
      scope: wantTeam ? "team" : "me",
      can_team: canTeamView(user),
      can_claim: canClaimLead(user),
      role: user.role,
      layout: todayLayout(user.role),
      ...f,
      leads: l.rows,
      stuck_cases: stuck.rows,
      stuck_limit: stuck.limit,
      docs_queue: docsQueue,
      docs_deadlines: docsDeadlines,
      ops_flights: opsFlights,
      counts: {
        overdue: f.overdue.length,
        due_today: f.due_today.length,
        flights: f.flights.length,
        leads: l.count,
        stuck: stuck.rows.length,
        docs_queue: docsQueue.length,
        docs_deadlines: docsDeadlines.length,
        ops_flights: opsFlights.length,
      },
    },
  });
});

today.get("/badge", async (c) => {
  const user = c.get("user");
  if (!staffOnly(user)) return c.json({ ok: true, data: { leads: 0 } });
  const l = await leads(c.env.DB, user);
  return c.json({ ok: true, data: { leads: l.count } });
});

type ActBody = { kind?: string; id?: string; due_date?: string };

async function loadTarget(db: D1Database, kind: string, id: string) {
  if (kind === "todo") return first<Record<string, unknown>>(db, "SELECT id, title, due_date AS due, status, case_id FROM todos WHERE id = ?", id);
  if (kind === "milestone") return first<Record<string, unknown>>(db, "SELECT id, label AS title, planned_date AS due, actual_date, milestone_key, case_id FROM case_milestones WHERE id = ?", id);
  if (kind === "task") return first<Record<string, unknown>>(db, "SELECT id, title, due_at AS due, status, case_id FROM tasks WHERE id = ?", id);
  return null;
}
function permFor(user: AppUser, kind: string): string | null {
  if (!staffOnly(user)) return "Chỉ nhân viên Petvisa thao tác được";
  if (kind === "todo") return null;
  if ((kind === "milestone" || kind === "task") && hasPerm(user, "records.edit")) return null;
  if (kind === "milestone" || kind === "task") return "Tài khoản này không được sửa ca";
  return "Loại mục không hỗ trợ";
}
const KIND_VI: Record<string, string> = { todo: "việc", milestone: "mốc", task: "việc trong ca" };

/** Xong: việc nội bộ -> done; mốc -> ngày thực tế = hôm nay; việc trong ca -> done. Ghi lịch sử. */
today.post("/done", async (c) => {
  const user = c.get("user");
  const body = await c.req.json<ActBody>().catch(() => ({} as ActBody));
  const kind = String(body.kind || "");
  const id = String(body.id || "");
  if (!["todo", "milestone", "task"].includes(kind) || !id) return c.json({ ok: false, error: "Thiếu loại hoặc mã mục" }, 400);
  const deny = permFor(user, kind);
  if (deny) return c.json({ ok: false, error: deny }, 403);
  const db = c.env.DB;
  const row = await loadTarget(db, kind, id);
  if (!row) return c.json({ ok: false, error: "Không tìm thấy mục" }, 404);
  const now = nowIso();
  const t = todayVN();
  let res;
  if (kind === "todo") res = await run(db, "UPDATE todos SET status = 'done', completed_at = ?, completed_by = ?, updated_at = ? WHERE id = ? AND status = 'open'", now, user.id, now, id);
  else if (kind === "milestone") res = await run(db, "UPDATE case_milestones SET actual_date = ?, updated_at = ? WHERE id = ? AND IFNULL(actual_date, '') = ''", t, now, id);
  else res = await run(db, "UPDATE tasks SET status = 'done', completed_at = ?, updated_at = ? WHERE id = ? AND status IN ('open', 'in_progress')", now, now, id);
  if ((res.meta?.changes ?? 0) === 0) return c.json({ ok: false, error: "Mục này đã xong hoặc đã đóng trước đó" }, 409);
  await writeAudit(db, {
    user, action: "update", entityType: kind, entityId: id, caseId: (row.case_id as string) || null,
    summary: `Xong ${KIND_VI[kind]}: ${String(row.title)} (từ Hôm nay)`,
    before: { due: row.due }, after: kind === "milestone" ? { actual_date: t } : { status: "done" }, request: c.req.raw,
  });
  return c.json({ ok: true, data: { kind, id, done: true } });
});

/** Dời: đổi hạn sang ngày mới (từ hôm nay trở đi). Ghi lịch sử ngày cũ -> ngày mới. */
today.post("/snooze", async (c) => {
  const user = c.get("user");
  const body = await c.req.json<ActBody>().catch(() => ({} as ActBody));
  const kind = String(body.kind || "");
  const id = String(body.id || "");
  if (!["todo", "milestone", "task"].includes(kind) || !id) return c.json({ ok: false, error: "Thiếu loại hoặc mã mục" }, 400);
  const day = isoDay(body.due_date);
  if (!day) return c.json({ ok: false, error: "Ngày mới phải dạng yyyy-mm-dd" }, 400);
  const t = todayVN();
  if (day < t) return c.json({ ok: false, error: "Ngày mới phải từ hôm nay trở đi" }, 400);
  const deny = permFor(user, kind);
  if (deny) return c.json({ ok: false, error: deny }, 403);
  const db = c.env.DB;
  const row = await loadTarget(db, kind, id);
  if (!row) return c.json({ ok: false, error: "Không tìm thấy mục" }, 404);
  if (kind === "milestone" && row.milestone_key === "flight") return c.json({ ok: false, error: "Mốc ngày bay đổi trong chi tiết ca" }, 400);
  const now = nowIso();
  let res;
  if (kind === "todo") res = await run(db, "UPDATE todos SET due_date = ?, updated_at = ? WHERE id = ? AND status = 'open'", day, now, id);
  else if (kind === "milestone") res = await run(db, "UPDATE case_milestones SET planned_date = ?, updated_at = ? WHERE id = ? AND IFNULL(actual_date, '') = ''", day, now, id);
  else res = await run(db, "UPDATE tasks SET due_at = ?, updated_at = ? WHERE id = ? AND status IN ('open', 'in_progress')", day, now, id);
  if ((res.meta?.changes ?? 0) === 0) return c.json({ ok: false, error: "Mục này đã xong hoặc đã đóng" }, 409);
  await writeAudit(db, {
    user, action: "update", entityType: kind, entityId: id, caseId: (row.case_id as string) || null,
    summary: `Dời hạn ${KIND_VI[kind]} "${String(row.title)}": ${vnDate(String(row.due || ""))} → ${vnDate(day)}`,
    before: { due: row.due }, after: { due: day }, request: c.req.raw,
  });
  return c.json({ ok: true, data: { kind, id, due: day } });
});

/** Nhận lead một chạm. Ca: dùng claimCase (cập nhật có điều kiện). Khách: chỉ gán khi chưa có phụ trách. */
today.post("/claim", async (c) => {
  const user = c.get("user");
  if (!staffOnly(user) || !canClaimLead(user)) return c.json({ ok: false, error: "Chỉ Sales, Giấy tờ hoặc Admin nhận được lead" }, 403);
  const body = await c.req.json<{ case_id?: string; customer_id?: string }>().catch(() => ({} as { case_id?: string; customer_id?: string }));
  const db = c.env.DB;
  const name = user.name || user.email;
  const now = nowIso();
  if (body.case_id) {
    const caseId = String(body.case_id);
    try {
      const r = await claimCase(c.env, user, caseId, c.req.raw);
      if (!r.already) {
        const row = await first<{ case_number: string }>(db, "SELECT case_number FROM cases WHERE id = ?", caseId);
        await writeAudit(db, {
          user, action: "claim_lead", entityType: "case", entityId: caseId, caseId,
          summary: `${name} đã nhận lead ${row?.case_number || ""} lúc ${vnStamp(now)}`.replace("  ", " "), request: c.req.raw,
        });
      }
      return c.json({ ok: true, data: { kind: "case", id: caseId, owner_id: user.id, owner_name: r.primary_owner_name, already: Boolean(r.already) } });
    } catch (err) {
      const st = (err as Error & { status?: number }).status || 500;
      if (st === 409) {
        const o = await first<{ full_name: string | null }>(db, "SELECT u.full_name FROM cases cs LEFT JOIN users u ON u.id = cs.primary_owner_id WHERE cs.id = ?", caseId);
        return c.json({ ok: false, error: o?.full_name ? `Khách này vừa được ${o.full_name} nhận` : (err as Error).message, code: "claimed" }, 409);
      }
      return c.json({ ok: false, error: (err as Error).message }, st as 400 | 403 | 404 | 503);
    }
  }
  if (body.customer_id) {
    const id = String(body.customer_id);
    const cu = await first<{ id: string; full_name: string; owner_user_id: string | null }>(db, "SELECT id, full_name, owner_user_id FROM customers WHERE id = ?", id);
    if (!cu) return c.json({ ok: false, error: "Không tìm thấy khách" }, 404);
    if (cu.owner_user_id === user.id) return c.json({ ok: true, data: { kind: "customer", id, owner_id: user.id, owner_name: name, already: true } });
    const res = await run(
      db,
      "UPDATE customers SET owner_user_id = ?, updated_at = ? WHERE id = ? AND IFNULL(owner_user_id, '') = '' AND archived_at IS NULL AND IFNULL(is_lost, 0) = 0",
      user.id, now, id,
    );
    if ((res.meta?.changes ?? 0) === 0) {
      const o = await first<{ full_name: string | null }>(db, "SELECT u.full_name FROM customers c LEFT JOIN users u ON u.id = c.owner_user_id WHERE c.id = ?", id);
      return c.json({ ok: false, error: o?.full_name ? `Khách này vừa được ${o.full_name} nhận` : "Không nhận được lead này", code: "claimed" }, 409);
    }
    await writeAudit(db, {
      user, action: "claim_lead", entityType: "customer", entityId: id,
      summary: `${name} đã nhận lead ${cu.full_name} lúc ${vnStamp(now)}`,
      before: { owner_user_id: null }, after: { owner_user_id: user.id }, request: c.req.raw,
    });
    return c.json({ ok: true, data: { kind: "customer", id, owner_id: user.id, owner_name: name } });
  }
  return c.json({ ok: false, error: "Thiếu mã ca hoặc mã khách" }, 400);
});
