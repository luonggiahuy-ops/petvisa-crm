import { Hono } from "hono";
import { all, first, run } from "../lib/db";
import { newId, nowIso } from "../lib/ids";
import { writeAudit } from "../lib/audit";
import { notifyUser } from "../lib/notify";
import { isExternalViewer } from "../lib/scope";
import type { AppUser } from "../lib/types";

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };

export const todos = new Hono<AppEnv>();

type TodoRow = {
  id: string;
  title: string;
  description: string | null;
  customer_id: string | null;
  case_id: string | null;
  ticket_id: string | null;
  due_date: string | null;
  status: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  customer_name?: string | null;
  case_number?: string | null;
  ticket_number?: string | null;
  created_by_name?: string | null;
};

const TODO_SELECT = `SELECT t.*, cu.full_name AS customer_name, cs.case_number, tk.ticket_number, u.full_name AS created_by_name
  FROM todos t
  LEFT JOIN customers cu ON cu.id = t.customer_id
  LEFT JOIN cases cs ON cs.id = t.case_id
  LEFT JOIN tickets tk ON tk.id = t.ticket_id
  LEFT JOIN users u ON u.id = t.created_by`;

async function assigneesOf(db: D1Database, ids: string[]) {
  const map: Record<string, { id: string; name: string }[]> = {};
  for (let i = 0; i < ids.length; i += 80) {
    const chunk = ids.slice(i, i + 80);
    const rows = await all<{ todo_id: string; user_id: string; name: string }>(
      db,
      `SELECT a.todo_id, a.user_id, u.full_name AS name
       FROM todo_assignees a JOIN users u ON u.id = a.user_id
       WHERE a.todo_id IN (${chunk.map(() => "?").join(",")})
       ORDER BY u.full_name`,
      ...chunk,
    );
    for (const r of rows) {
      (map[r.todo_id] ||= []).push({ id: r.user_id, name: r.name });
    }
  }
  return map;
}

async function withAssignees(db: D1Database, rows: TodoRow[]) {
  const map = await assigneesOf(db, rows.map((r) => r.id));
  return rows.map((r) => ({ ...r, assignees: map[r.id] || [] }));
}

function staffOnly(user: AppUser) {
  return !isExternalViewer(user) && user.user_kind !== "partner";
}

function isoDay(v: unknown): string | null {
  const s = String(v || "").trim();
  if (!s) return null;
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

todos.get("/", async (c) => {
  const user = c.get("user");
  if (!staffOnly(user)) return c.json({ ok: false, error: "Mục này dành cho nhân viên Petvisa" }, 403);
  const ticketId = c.req.query("ticket_id");
  const customerId = c.req.query("customer_id");
  const mine = c.req.query("mine") === "1";
  const status = c.req.query("status") || "open";
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (ticketId) { clauses.push("t.ticket_id = ?"); params.push(ticketId); }
  if (customerId) { clauses.push("t.customer_id = ?"); params.push(customerId); }
  if (status === "open" || status === "done" || status === "cancelled") {
    clauses.push("t.status = ?");
    params.push(status);
  }
  if (mine) {
    clauses.push(`(t.created_by = ? OR EXISTS (SELECT 1 FROM todo_assignees a WHERE a.todo_id = t.id AND a.user_id = ?))`);
    params.push(user.id, user.id);
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const rows = await all<TodoRow>(
    c.env.DB,
    `${TODO_SELECT} ${where}
     ORDER BY CASE WHEN IFNULL(t.due_date, '') = '' THEN 1 ELSE 0 END, t.due_date, t.created_at DESC
     LIMIT 200`,
    ...params,
  );
  return c.json({ ok: true, data: await withAssignees(c.env.DB, rows) });
});

todos.get("/:id", async (c) => {
  const user = c.get("user");
  if (!staffOnly(user)) return c.json({ ok: false, error: "Mục này dành cho nhân viên Petvisa" }, 403);
  const row = await first<TodoRow>(c.env.DB, `${TODO_SELECT} WHERE t.id = ?`, c.req.param("id"));
  if (!row) return c.json({ ok: false, error: "Không tìm thấy việc" }, 404);
  const [data] = await withAssignees(c.env.DB, [row]);
  return c.json({ ok: true, data });
});

todos.post("/", async (c) => {
  const user = c.get("user");
  if (!staffOnly(user)) return c.json({ ok: false, error: "Chỉ nhân viên tạo được việc" }, 403);
  const body = await c.req.json<{
    title?: string;
    description?: string;
    customer_id?: string;
    case_id?: string;
    ticket_id?: string;
    due_date?: string;
    assignee_ids?: string[];
  }>().catch(() => ({} as Record<string, never>));
  const title = String(body.title || "").trim();
  if (!title) return c.json({ ok: false, error: "Thiếu nội dung việc" }, 400);
  const due = isoDay(body.due_date);
  if (body.due_date && !due) return c.json({ ok: false, error: "Ngày hạn phải dạng yyyy-mm-dd" }, 400);

  let customerId = body.customer_id ? String(body.customer_id) : null;
  let caseId = body.case_id ? String(body.case_id) : null;
  const ticketId = body.ticket_id ? String(body.ticket_id) : null;
  if (ticketId) {
    const tk = await first<{ id: string; case_id: string | null; customer_id: string | null }>(
      c.env.DB,
      "SELECT id, case_id, customer_id FROM tickets WHERE id = ?",
      ticketId,
    );
    if (!tk) return c.json({ ok: false, error: "Không tìm thấy phản ánh" }, 404);
    if (!caseId && tk.case_id) caseId = tk.case_id;
    if (!customerId && tk.customer_id) customerId = tk.customer_id;
  }
  if (caseId) {
    const cs = await first<{ customer_id: string }>(c.env.DB, "SELECT customer_id FROM cases WHERE id = ?", caseId);
    if (!cs) return c.json({ ok: false, error: "Không tìm thấy ca" }, 404);
    if (!customerId) customerId = cs.customer_id;
  }
  if (customerId) {
    const cu = await first<{ id: string }>(c.env.DB, "SELECT id FROM customers WHERE id = ?", customerId);
    if (!cu) return c.json({ ok: false, error: "Không tìm thấy khách" }, 404);
  }

  const assigneeIds = Array.isArray(body.assignee_ids)
    ? [...new Set(body.assignee_ids.map((x) => String(x)).filter(Boolean))]
    : [];
  const now = nowIso();
  const id = newId("todo");
  await run(
    c.env.DB,
    `INSERT INTO todos (id, title, description, customer_id, case_id, ticket_id, due_date, status, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?)`,
    id, title, body.description ? String(body.description).trim() || null : null,
    customerId, caseId, ticketId, due, user.id, now, now,
  );
  for (const uid of assigneeIds) {
    const u = await first<{ id: string }>(c.env.DB, "SELECT id FROM users WHERE id = ?", uid);
    if (u) await run(c.env.DB, "INSERT OR IGNORE INTO todo_assignees (todo_id, user_id) VALUES (?, ?)", id, uid);
  }
  await writeAudit(c.env.DB, {
    user, action: "create", entityType: "todo", entityId: id, caseId,
    summary: `Tạo việc: ${title}`, request: c.req.raw,
  });
  /* v1.91: thông báo ghi rõ việc thuộc ca / ba mẹ nào để người nhận biết mở lại đâu */
  const ctx = assigneeIds.some((u) => u !== user.id) && (caseId || customerId)
    ? await first<{ case_number: string | null; customer_name: string | null }>(
        c.env.DB,
        `SELECT (SELECT case_number FROM cases WHERE id = ?) AS case_number, (SELECT full_name FROM customers WHERE id = ?) AS customer_name`,
        caseId, customerId,
      )
    : null;
  const where = [ctx?.case_number ? `Ca ${ctx.case_number}` : "", ctx?.customer_name ? `Ba mẹ ${ctx.customer_name}` : ""].filter(Boolean).join(" · ");
  const dueTxt = due ? `Hạn ${due.slice(8, 10)}/${due.slice(5, 7)}/${due.slice(0, 4)}` : "";
  for (const uid of assigneeIds) {
    if (uid === user.id) continue;
    await notifyUser(c.env, {
      userId: uid,
      kind: "todo_assigned",
      severity: "info",
      title: `Việc được giao: ${title}`,
      body: [dueTxt, where].filter(Boolean).join(" · ") || "Việc nội bộ",
      caseId,
      ticketId,
      customerId,
      dedupeKey: `todo:${id}:${uid}`,
      dueDate: due,
    });
  }
  const row = await first<TodoRow>(c.env.DB, `${TODO_SELECT} WHERE t.id = ?`, id);
  const [data] = await withAssignees(c.env.DB, row ? [row] : []);
  return c.json({ ok: true, data }, 201);
});

todos.patch("/:id", async (c) => {
  const user = c.get("user");
  if (!staffOnly(user)) return c.json({ ok: false, error: "Chỉ nhân viên sửa được việc" }, 403);
  const id = c.req.param("id");
  const existing = await first<TodoRow>(c.env.DB, "SELECT * FROM todos WHERE id = ?", id);
  if (!existing) return c.json({ ok: false, error: "Không tìm thấy việc" }, 404);
  const body = await c.req.json<{
    title?: string;
    description?: string | null;
    due_date?: string | null;
    status?: string;
    assignee_ids?: string[];
  }>().catch(() => ({} as Record<string, never>));
  const now = nowIso();
  const sets: string[] = ["updated_at = ?"];
  const params: unknown[] = [now];
  if (body.title != null) {
    const title = String(body.title).trim();
    if (!title) return c.json({ ok: false, error: "Thiếu nội dung việc" }, 400);
    sets.push("title = ?");
    params.push(title);
  }
  if (body.description !== undefined) {
    sets.push("description = ?");
    params.push(body.description ? String(body.description).trim() || null : null);
  }
  if (body.due_date !== undefined) {
    const due = body.due_date ? isoDay(body.due_date) : null;
    if (body.due_date && !due) return c.json({ ok: false, error: "Ngày hạn phải dạng yyyy-mm-dd" }, 400);
    sets.push("due_date = ?");
    params.push(due);
  }
  if (body.status) {
    if (!["open", "done", "cancelled"].includes(body.status)) return c.json({ ok: false, error: "Trạng thái không hợp lệ" }, 400);
    sets.push("status = ?");
    params.push(body.status);
    if (body.status === "done") {
      sets.push("completed_at = ?", "completed_by = ?");
      params.push(now, user.id);
    } else if (body.status === "open") {
      sets.push("completed_at = NULL", "completed_by = NULL");
    }
  }
  params.push(id);
  await run(c.env.DB, `UPDATE todos SET ${sets.join(", ")} WHERE id = ?`, ...params);

  if (Array.isArray(body.assignee_ids)) {
    const next = [...new Set(body.assignee_ids.map((x) => String(x)).filter(Boolean))];
    const prev = await all<{ user_id: string }>(c.env.DB, "SELECT user_id FROM todo_assignees WHERE todo_id = ?", id);
    const prevSet = new Set(prev.map((p) => p.user_id));
    await run(c.env.DB, "DELETE FROM todo_assignees WHERE todo_id = ?", id);
    for (const uid of next) {
      await run(c.env.DB, "INSERT OR IGNORE INTO todo_assignees (todo_id, user_id) VALUES (?, ?)", id, uid);
      if (!prevSet.has(uid) && uid !== user.id) {
        await notifyUser(c.env, {
          userId: uid,
          kind: "todo_assigned",
          severity: "info",
          title: `Việc được giao: ${existing.title}`,
          body: "Việc nội bộ",
          caseId: existing.case_id,
          ticketId: existing.ticket_id,
          customerId: existing.customer_id,
          dedupeKey: `todo:${id}:${uid}`,
          dueDate: existing.due_date,
        });
      }
    }
  }
  await writeAudit(c.env.DB, {
    user, action: "update", entityType: "todo", entityId: id, caseId: existing.case_id,
    summary: `Cập nhật việc: ${body.title || existing.title}`, request: c.req.raw,
  });
  const row = await first<TodoRow>(c.env.DB, `${TODO_SELECT} WHERE t.id = ?`, id);
  const [data] = await withAssignees(c.env.DB, row ? [row] : []);
  return c.json({ ok: true, data });
});
