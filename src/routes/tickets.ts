import { Hono } from "hono";
import { writeAudit } from "../lib/audit";
import { all, first, run } from "../lib/db";
import { newId, nowIso } from "../lib/ids";
import type { AppUser } from "../lib/types";
import { assertViewerCanAccess, redactForViewer, referredCustomerIds } from "../lib/scope";
import { isoDate } from "../lib/tracking";
import { hasPerm } from "../lib/permissions";
import { listTeamStaffIds, notifyUsers, resolveByDedupePrefix } from "../lib/notify";

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };

const tickets = new Hono<AppEnv>();

// Không có quyền tickets.view (mặc định: viewer, đối tác) thì ẩn hẳn ticket.
tickets.use("*", async (c, next) => {
  if (!hasPerm(c.get("user"), "tickets.view")) {
    return c.json({ ok: false, error: "Tài khoản này không xem được ticket" }, 403);
  }
  await next();
});

export const TICKET_TYPES = ["doc_issue", "pet_health", "titer_lab", "flight_airline", "payment", "other"] as const;
export const TICKET_PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export const TICKET_STATUSES = ["open", "in_progress", "waiting_customer", "resolved", "closed"] as const;
const OPEN_STATUSES = ["open", "in_progress", "waiting_customer"];

const STATUS_VI: Record<string, string> = {
  open: "Mới",
  in_progress: "Đang xử lý",
  waiting_customer: "Chờ khách",
  resolved: "Đã giải quyết",
  closed: "Đã đóng",
};

/** Ai được tạo / sửa ticket: theo ma trận quyền (tickets.edit, hoặc tickets.edit_payment cho ticket Thanh toán). */
function canEditTicket(user: AppUser, ticketType?: string): boolean {
  if (!hasPerm(user, "tickets.view")) return false;
  if (hasPerm(user, "tickets.edit")) return true;
  if (hasPerm(user, "tickets.edit_payment")) return !ticketType || ticketType === "payment";
  return false;
}

function canComment(user: AppUser): boolean {
  return hasPerm(user, "tickets.view") && (hasPerm(user, "tickets.edit") || hasPerm(user, "tickets.edit_payment"));
}

const TICKET_SELECT = `
  SELECT t.*,
    cs.case_number, p.name AS pet_name, cu.full_name AS customer_name,
    ua.full_name AS assignee_name, ur.full_name AS reporter_name,
    d.title AS document_title,
    CASE WHEN t.due_date IS NOT NULL AND t.due_date < date('now', '+7 hours') AND t.status IN ('open','in_progress','waiting_customer')
         THEN 1 ELSE 0 END AS is_overdue,
    (SELECT COUNT(*) FROM ticket_comments tc WHERE tc.ticket_id = t.id AND tc.kind = 'comment') AS comment_count
  FROM tickets t
  LEFT JOIN cases cs ON cs.id = t.case_id
  LEFT JOIN pets p ON p.id = t.pet_id
  LEFT JOIN customers cu ON cu.id = t.customer_id
  LEFT JOIN users ua ON ua.id = t.assignee_id
  LEFT JOIN users ur ON ur.id = t.reporter_id
  LEFT JOIN documents d ON d.id = t.document_id
`;

tickets.get("/", async (c) => {
  const user = c.get("user");
  const clauses: string[] = [];
  const params: unknown[] = [];
  const allowed = await referredCustomerIds(c.env.DB, user);
  if (allowed) {
    if (!allowed.length) return c.json({ ok: true, data: [] });
    clauses.push(`t.customer_id IN (${allowed.map(() => "?").join(",")})`);
    params.push(...allowed);
  }
  const status = c.req.query("status");
  if (status === "open_all") {
    clauses.push("t.status IN ('open','in_progress','waiting_customer')");
  } else if (status) {
    clauses.push("t.status = ?");
    params.push(status);
  }
  for (const key of ["case_id", "pet_id", "priority", "ticket_type", "customer_id"] as const) {
    const v = c.req.query(key);
    if (v) {
      clauses.push(`t.${key} = ?`);
      params.push(v);
    }
  }
  const assignee = c.req.query("assignee");
  if (assignee === "me") {
    clauses.push("t.assignee_id = ?");
    params.push(user.id);
  } else if (assignee) {
    clauses.push("t.assignee_id = ?");
    params.push(assignee);
  }
  if (c.req.query("overdue") === "1") {
    clauses.push("t.due_date IS NOT NULL AND t.due_date < date('now', '+7 hours') AND t.status IN ('open','in_progress','waiting_customer')");
  }
  const q = c.req.query("q")?.trim();
  if (q) {
    clauses.push("(t.title LIKE ? OR t.ticket_number LIKE ? OR IFNULL(cs.case_number,'') LIKE ? OR IFNULL(p.name,'') LIKE ?)");
    const like = `%${q}%`;
    params.push(like, like, like, like);
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const rows = await all(
    c.env.DB,
    `${TICKET_SELECT} ${where}
     ORDER BY CASE WHEN t.status IN ('resolved','closed') THEN 1 ELSE 0 END,
              CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END,
              IFNULL(t.due_date, '9999-12-31'), t.created_at DESC
     LIMIT 300`,
    ...params,
  );
  return c.json({ ok: true, data: redactForViewer(rows, user) });
});

tickets.get("/:id", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const row = await first<Record<string, unknown>>(c.env.DB, `${TICKET_SELECT} WHERE t.id = ?`, id);
  if (!row) return c.json({ ok: false, error: "Không tìm thấy ticket" }, 404);
  const allowed = await referredCustomerIds(c.env.DB, user);
  try {
    assertViewerCanAccess(row.customer_id as string | null, allowed);
  } catch (err) {
    return c.json({ ok: false, error: (err as Error).message }, 404);
  }
  const comments = await all(
    c.env.DB,
    `SELECT tc.*, u.full_name AS author_name FROM ticket_comments tc LEFT JOIN users u ON u.id = tc.author_id
     WHERE tc.ticket_id = ? ORDER BY tc.created_at ASC`,
    id,
  );
  return c.json({ ok: true, data: redactForViewer({ ...row, comments }, user) });
});

tickets.post("/", async (c) => {
  const user = c.get("user");
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const type = String(body.ticket_type || body.type || "");
  if (!TICKET_TYPES.includes(type as (typeof TICKET_TYPES)[number])) {
    return c.json({ ok: false, error: "Loại ticket không hợp lệ" }, 400);
  }
  if (!canEditTicket(user, type)) return c.json({ ok: false, error: "Không đủ quyền tạo ticket" }, 403);
  const priority = String(body.priority || "normal");
  if (!TICKET_PRIORITIES.includes(priority as (typeof TICKET_PRIORITIES)[number])) {
    return c.json({ ok: false, error: "Mức ưu tiên không hợp lệ" }, 400);
  }
  const title = String(body.title || "").trim();
  if (!title) return c.json({ ok: false, error: "Thiếu tiêu đề ticket" }, 400);
  let caseId = body.case_id ? String(body.case_id) : null;
  let petId = body.pet_id ? String(body.pet_id) : null;
  const documentId = body.document_id ? String(body.document_id) : null;
  let customerId: string | null = null;
  if (documentId) {
    const doc = await first<{ case_id: string; pet_id: string | null }>(c.env.DB, "SELECT case_id, pet_id FROM documents WHERE id = ?", documentId);
    if (!doc) return c.json({ ok: false, error: "Không tìm thấy tài liệu" }, 404);
    caseId = caseId || doc.case_id;
    petId = petId || doc.pet_id;
  }
  if (caseId) {
    const cse = await first<{ customer_id: string; pet_id: string }>(c.env.DB, "SELECT customer_id, pet_id FROM cases WHERE id = ?", caseId);
    if (!cse) return c.json({ ok: false, error: "Không tìm thấy hồ sơ" }, 404);
    customerId = cse.customer_id;
    petId = petId || cse.pet_id;
  } else if (petId) {
    const pet = await first<{ customer_id: string }>(c.env.DB, "SELECT customer_id FROM pets WHERE id = ?", petId);
    if (!pet) return c.json({ ok: false, error: "Không tìm thấy thú cưng" }, 404);
    customerId = pet.customer_id;
  } else {
    return c.json({ ok: false, error: "Ticket cần gắn với một hồ sơ hoặc một bé" }, 400);
  }
  let dueDate: string | null;
  try {
    dueDate = isoDate(body.due_date);
  } catch (err) {
    return c.json({ ok: false, error: (err as Error).message }, 400);
  }
  const assigneeId = body.assignee_id ? String(body.assignee_id) : null;
  if (assigneeId) {
    const u = await first(c.env.DB, "SELECT id FROM users WHERE id = ? AND is_active = 1", assigneeId);
    if (!u) return c.json({ ok: false, error: "Không tìm thấy người phụ trách" }, 400);
  }
  const now = nowIso();
  const rec = {
    id: newId("tkt"),
    ticket_number: await nextTicketNumber(c.env.DB),
    case_id: caseId,
    pet_id: petId,
    document_id: documentId,
    customer_id: customerId,
    ticket_type: type,
    priority,
    status: "open",
    title,
    description: body.description ? String(body.description) : null,
    assignee_id: assigneeId,
    reporter_id: user.id,
    due_date: dueDate,
    created_at: now,
    updated_at: now,
  };
  await run(
    c.env.DB,
    `INSERT INTO tickets (id, ticket_number, case_id, pet_id, document_id, customer_id, ticket_type, priority, status, title,
       description, assignee_id, reporter_id, due_date, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    rec.id, rec.ticket_number, rec.case_id, rec.pet_id, rec.document_id, rec.customer_id, rec.ticket_type, rec.priority,
    rec.status, rec.title, rec.description, rec.assignee_id, rec.reporter_id, rec.due_date, rec.created_at, rec.updated_at,
  );
  await addComment(c.env.DB, rec.id, user.id, "system", `Tạo ticket (${STATUS_VI.open})`);
  await writeAudit(c.env.DB, {
    user,
    action: "create",
    entityType: "ticket",
    entityId: rec.id,
    caseId,
    summary: `Tạo ticket ${rec.ticket_number}: ${title}`,
    after: rec,
    request: c.req.raw,
  });
  if (priority === "urgent") {
    const team = await listTeamStaffIds(c.env.DB);
    await notifyUsers(c.env, team, {
      kind: "ticket_urgent",
      severity: "danger",
      title: `Phản ánh khẩn ${rec.ticket_number}`,
      body: title,
      caseId: rec.case_id,
      ticketId: rec.id,
      dedupeKey: `ticket_urgent:${rec.id}`,
    });
  }
  return c.json({ ok: true, data: rec }, 201);
});

tickets.patch("/:id", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const existing = await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM tickets WHERE id = ?", id);
  if (!existing) return c.json({ ok: false, error: "Không tìm thấy ticket" }, 404);
  if (!canEditTicket(user, String(existing.ticket_type))) return c.json({ ok: false, error: "Không đủ quyền sửa ticket" }, 403);
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const sets: string[] = [];
  const params: unknown[] = [];
  const after: Record<string, unknown> = { ...existing };
  const events: string[] = [];
  const now = nowIso();
  if ("status" in body) {
    const st = String(body.status);
    if (!TICKET_STATUSES.includes(st as (typeof TICKET_STATUSES)[number])) return c.json({ ok: false, error: "Trạng thái không hợp lệ" }, 400);
    if (st !== existing.status) {
      sets.push("status = ?");
      params.push(st);
      after.status = st;
      events.push(`Trạng thái: ${STATUS_VI[String(existing.status)]} → ${STATUS_VI[st]}`);
      if (st === "resolved") { sets.push("resolved_at = ?"); params.push(now); after.resolved_at = now; }
      if (st === "closed") { sets.push("closed_at = ?"); params.push(now); after.closed_at = now; }
      if (OPEN_STATUSES.includes(st)) { sets.push("resolved_at = NULL", "closed_at = NULL"); after.resolved_at = null; after.closed_at = null; }
    }
  }
  if ("priority" in body) {
    const pr = String(body.priority);
    if (!TICKET_PRIORITIES.includes(pr as (typeof TICKET_PRIORITIES)[number])) return c.json({ ok: false, error: "Mức ưu tiên không hợp lệ" }, 400);
    if (pr !== existing.priority) { sets.push("priority = ?"); params.push(pr); after.priority = pr; events.push(`Ưu tiên: ${String(existing.priority)} → ${pr}`); }
  }
  if ("ticket_type" in body) {
    const tp = String(body.ticket_type);
    if (!TICKET_TYPES.includes(tp as (typeof TICKET_TYPES)[number])) return c.json({ ok: false, error: "Loại ticket không hợp lệ" }, 400);
    sets.push("ticket_type = ?"); params.push(tp); after.ticket_type = tp;
  }
  if ("assignee_id" in body) {
    const a = body.assignee_id ? String(body.assignee_id) : null;
    if (a) {
      const u = await first(c.env.DB, "SELECT id FROM users WHERE id = ? AND is_active = 1", a);
      if (!u) return c.json({ ok: false, error: "Không tìm thấy người phụ trách" }, 400);
    }
    if (a !== existing.assignee_id) {
      sets.push("assignee_id = ?"); params.push(a); after.assignee_id = a;
      const nm = a ? await first<{ full_name: string }>(c.env.DB, "SELECT full_name FROM users WHERE id = ?", a) : null;
      events.push(`Giao cho: ${nm?.full_name || "chưa giao"}`);
    }
  }
  if ("due_date" in body) {
    let d: string | null;
    try { d = isoDate(body.due_date); } catch (err) { return c.json({ ok: false, error: (err as Error).message }, 400); }
    if (d !== existing.due_date) { sets.push("due_date = ?"); params.push(d); after.due_date = d; events.push(`Hạn xử lý: ${d || "bỏ hạn"}`); }
  }
  for (const k of ["title", "description", "resolution"] as const) {
    if (k in body) {
      const v = body[k] === "" ? null : body[k];
      if (k === "title" && !v) return c.json({ ok: false, error: "Tiêu đề không được trống" }, 400);
      sets.push(`${k} = ?`); params.push(v); after[k] = v;
    }
  }
  if (!sets.length) return c.json({ ok: false, error: "Không có thay đổi" }, 400);
  sets.push("updated_at = ?");
  params.push(now, id);
  after.updated_at = now;
  await run(c.env.DB, `UPDATE tickets SET ${sets.join(", ")} WHERE id = ?`, ...params);
  for (const e of events) await addComment(c.env.DB, id, user.id, "system", e);
  if (body.comment) await addComment(c.env.DB, id, user.id, "comment", String(body.comment));
  await writeAudit(c.env.DB, {
    user,
    action: "update",
    entityType: "ticket",
    entityId: id,
    caseId: (existing.case_id as string | null) ?? null,
    summary: `Cập nhật ticket ${String(existing.ticket_number)}${events.length ? ": " + events.join("; ") : ""}`,
    before: existing,
    after,
    request: c.req.raw,
  });
  if (String(after.priority) === "urgent" && String(existing.priority) !== "urgent") {
    const team = await listTeamStaffIds(c.env.DB);
    await notifyUsers(c.env, team, {
      kind: "ticket_urgent",
      severity: "danger",
      title: `Phản ánh khẩn ${String(existing.ticket_number)}`,
      body: String(after.title || existing.title || ""),
      caseId: (after.case_id as string | null) ?? (existing.case_id as string | null) ?? null,
      ticketId: id,
      dedupeKey: `ticket_urgent:${id}`,
    });
  } else if (String(existing.priority) === "urgent" && String(after.priority) !== "urgent") {
    await resolveByDedupePrefix(c.env.DB, `ticket_urgent:${id}`);
  }
  return c.json({ ok: true, data: after });
});

tickets.post("/:id/comments", async (c) => {
  const user = c.get("user");
  if (!canComment(user)) return c.json({ ok: false, error: "Không đủ quyền bình luận" }, 403);
  const id = c.req.param("id");
  const existing = await first<Record<string, unknown>>(c.env.DB, "SELECT id, ticket_number, case_id FROM tickets WHERE id = ?", id);
  if (!existing) return c.json({ ok: false, error: "Không tìm thấy ticket" }, 404);
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const text = String(body.body || "").trim();
  if (!text) return c.json({ ok: false, error: "Nội dung trống" }, 400);
  const rec = await addComment(c.env.DB, id, user.id, "comment", text);
  await run(c.env.DB, "UPDATE tickets SET updated_at = ? WHERE id = ?", nowIso(), id);
  await writeAudit(c.env.DB, {
    user,
    action: "comment",
    entityType: "ticket",
    entityId: id,
    caseId: (existing.case_id as string | null) ?? null,
    summary: `Bình luận ticket ${String(existing.ticket_number)}`,
    after: rec,
    request: c.req.raw,
  });
  return c.json({ ok: true, data: { ...rec, author_name: user.name } }, 201);
});

async function addComment(db: D1Database, ticketId: string, authorId: string, kind: "comment" | "system", body: string) {
  const rec = { id: newId("tcm"), ticket_id: ticketId, author_id: authorId, kind, body, created_at: nowIso() };
  await run(
    db,
    "INSERT INTO ticket_comments (id, ticket_id, author_id, kind, body, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    rec.id, rec.ticket_id, rec.author_id, rec.kind, rec.body, rec.created_at,
  );
  return rec;
}

async function nextTicketNumber(db: D1Database): Promise<string> {
  const year = new Date().getFullYear();
  const prefix = `TK-${year}-`;
  const row = await first<{ ticket_number: string }>(
    db,
    "SELECT ticket_number FROM tickets WHERE ticket_number LIKE ? ORDER BY ticket_number DESC LIMIT 1",
    `${prefix}%`,
  );
  const last = row?.ticket_number ? Number(row.ticket_number.slice(prefix.length)) : 0;
  return `${prefix}${String((Number.isFinite(last) ? last : 0) + 1).padStart(4, "0")}`;
}

export { tickets };

/* v1.71: admin xoá hẳn phản ánh (kèm trao đổi + nhắc việc liên quan); việc cần làm gắn với phản ánh được giữ lại, chỉ bỏ liên kết. */
tickets.delete("/:id", async (c) => {
  const user = c.get("user");
  if (user.role !== "admin") return c.json({ ok: false, error: "Chỉ admin được xoá phản ánh" }, 403);
  const id = c.req.param("id");
  const existing = await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM tickets WHERE id = ?", id);
  if (!existing) return c.json({ ok: false, error: "Không tìm thấy phản ánh" }, 404);
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE todos SET ticket_id = NULL WHERE ticket_id = ?").bind(id),
    c.env.DB.prepare("DELETE FROM notifications WHERE ticket_id = ?").bind(id),
    c.env.DB.prepare("DELETE FROM ticket_comments WHERE ticket_id = ?").bind(id),
    c.env.DB.prepare("DELETE FROM tickets WHERE id = ?").bind(id),
  ]);
  await writeAudit(c.env.DB, {
    user,
    action: "delete",
    entityType: "ticket",
    entityId: id,
    caseId: (existing.case_id as string | null) ?? null,
    summary: `Xoá phản ánh ${String(existing.ticket_number)} · ${String(existing.title || "")}`,
    before: existing,
    after: null,
    request: c.req.raw,
  });
  return c.json({ ok: true });
});
