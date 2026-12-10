import { Hono } from "hono";
import { all, first, run } from "../lib/db";
import { newId, nowIso } from "../lib/ids";
import { hasPerm } from "../lib/permissions";
import { assertViewerCanAccess, isExternalViewer, referredCustomerIds } from "../lib/scope";
import type { AppUser } from "../lib/types";

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };

/**
 * Ghi chú cuộc gọi (click-to-call). Lưu trong activity_logs:
 *   action = 'call', entity_type = 'customer', entity_id = customer_id, case_id = ca (nếu gọi từ ca),
 *   after_json = { outcome, note, phone, started_at, duration_sec, duration_approx, callback_at, todo_id }
 * Không cần migration.
 */
export const calls = new Hono<AppEnv>();

export const CALL_OUTCOMES: Record<string, string> = {
  answered: "Nghe máy",
  no_answer: "Không nghe máy",
  callback: "Hẹn gọi lại",
  wrong_number: "Sai số",
  // v1.48: thêm 2 kết quả hay gặp; "zalo" dùng khi bấm Zalo rồi quay lại app.
  quoted: "Đã tư vấn, gửi báo giá",
  zalo: "Đã nhắn Zalo",
};

type CallBody = {
  customer_id?: string;
  case_id?: string | null;
  phone?: string;
  outcome?: string;
  note?: string;
  started_at?: string;
  duration_sec?: number | null;
  callback_at?: string | null;
  create_todo?: boolean;
};

function staffOnly(user: AppUser) {
  return !isExternalViewer(user) && user.user_kind !== "partner";
}

function isoOrNull(v: unknown): string | null {
  const s = String(v || "").trim();
  if (!s) return null;
  const t = Date.parse(s);
  return Number.isFinite(t) ? new Date(t).toISOString().replace(/\.\d{3}Z$/, "Z") : null;
}

/** Ngày (giờ VN) của một mốc ISO, dạng yyyy-mm-dd. */
function vnDay(iso: string): string {
  const d = new Date(Date.parse(iso) + 7 * 3600e3);
  return d.toISOString().slice(0, 10);
}
function vnTime(iso: string): string {
  const d = new Date(Date.parse(iso) + 7 * 3600e3);
  return d.toISOString().slice(11, 16);
}

function parseDetails(raw: string | null): Record<string, unknown> {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw);
    return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

calls.post("/", async (c) => {
  const user = c.get("user");
  if (!staffOnly(user) || !hasPerm(user, "records.edit")) {
    return c.json({ ok: false, error: "Chỉ nhân viên Petvisa ghi được ghi chú cuộc gọi" }, 403);
  }
  const body = await c.req.json<CallBody>().catch(() => ({} as CallBody));
  const outcome = String(body.outcome || "").trim();
  if (!CALL_OUTCOMES[outcome]) {
    return c.json({ ok: false, error: "Chọn kết quả cuộc gọi: " + Object.values(CALL_OUTCOMES).join(", ") }, 400);
  }
  let customerId = body.customer_id ? String(body.customer_id) : null;
  const caseId = body.case_id ? String(body.case_id) : null;
  let caseNumber: string | null = null;
  if (caseId) {
    const cs = await first<{ id: string; customer_id: string; case_number: string }>(
      c.env.DB, "SELECT id, customer_id, case_number FROM cases WHERE id = ?", caseId,
    );
    if (!cs) return c.json({ ok: false, error: "Không tìm thấy ca" }, 404);
    if (customerId && customerId !== cs.customer_id) {
      return c.json({ ok: false, error: "Ca không thuộc khách này" }, 400);
    }
    customerId = cs.customer_id;
    caseNumber = cs.case_number;
  }
  if (!customerId) return c.json({ ok: false, error: "Thiếu khách hàng" }, 400);
  const cu = await first<{ id: string; full_name: string; phone: string | null }>(
    c.env.DB, "SELECT id, full_name, phone FROM customers WHERE id = ?", customerId,
  );
  if (!cu) return c.json({ ok: false, error: "Không tìm thấy khách hàng" }, 404);

  const note = String(body.note || "").trim().slice(0, 2000);
  const phone = String(body.phone || cu.phone || "").trim().slice(0, 32) || null;
  const startedAt = isoOrNull(body.started_at) || nowIso();
  let duration: number | null = null;
  if (body.duration_sec != null && Number.isFinite(Number(body.duration_sec))) {
    duration = Math.max(0, Math.min(6 * 3600, Math.round(Number(body.duration_sec))));
  }
  const callbackAt = outcome === "callback" ? isoOrNull(body.callback_at) : null;
  const now = nowIso();

  // v1.48: "Không nghe máy" và "Hẹn gọi lại" (kể cả khi chưa chọn giờ) đều tạo được việc gọi lại.
  //  - Hẹn gọi lại có giờ: hạn = ngày hẹn.  - Không giờ / Không nghe máy: hạn = ngày mai (giờ VN).
  const wantsTodo = Boolean(body.create_todo) && (outcome === "callback" || outcome === "no_answer");
  let todoId: string | null = null;
  if (wantsTodo) {
    todoId = newId("todo");
    const tomorrow = vnDay(new Date(Date.now() + 24 * 3600e3).toISOString());
    const due = callbackAt ? vnDay(callbackAt) : tomorrow;
    const title = callbackAt
      ? `Gọi lại ${cu.full_name} lúc ${vnTime(callbackAt)}`
      : outcome === "no_answer"
        ? `Gọi lại ${cu.full_name} (lần trước không nghe máy)`
        : `Gọi lại ${cu.full_name}`;
    const desc = [note ? `Ghi chú cuộc gọi: ${note}` : "", phone ? `SĐT: ${phone}` : ""].filter(Boolean).join("\n") || null;
    await run(
      c.env.DB,
      `INSERT INTO todos (id, title, description, customer_id, case_id, ticket_id, due_date, status, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, NULL, ?, 'open', ?, ?, ?)`,
      todoId, title, desc, customerId, caseId, due, user.id, now, now,
    );
    await run(c.env.DB, "INSERT OR IGNORE INTO todo_assignees (todo_id, user_id) VALUES (?, ?)", todoId, user.id);
  }

  const details = {
    outcome,
    outcome_label: CALL_OUTCOMES[outcome],
    note: note || null,
    phone,
    started_at: startedAt,
    duration_sec: duration,
    duration_approx: true,
    callback_at: callbackAt,
    todo_id: todoId,
    case_number: caseNumber,
  };
  const summary = [`Cuộc gọi ${cu.full_name}: ${CALL_OUTCOMES[outcome]}`, note].filter(Boolean).join(" · ").slice(0, 500);
  const id = newId("aud");
  await run(
    c.env.DB,
    `INSERT INTO activity_logs (id, actor_user_id, action, entity_type, entity_id, case_id, summary, before_json, after_json, ip, created_at)
     VALUES (?, ?, 'call', 'customer', ?, ?, ?, NULL, ?, NULL, ?)`,
    id, user.id, customerId, caseId, summary, JSON.stringify(details), now,
  );
  return c.json({ ok: true, data: { id, customer_id: customerId, case_id: caseId, created_at: now, actor_name: user.name, ...details } }, 201);
});

/** Danh sách cuộc gọi của một khách (mọi ca) hoặc của một ca. */
calls.get("/", async (c) => {
  const user = c.get("user");
  if (!staffOnly(user)) return c.json({ ok: false, error: "Mục này dành cho nhân viên Petvisa" }, 403);
  const customerId = c.req.query("customer_id") || "";
  const caseId = c.req.query("case_id") || "";
  if (!customerId && !caseId) return c.json({ ok: false, error: "Thiếu customer_id hoặc case_id" }, 400);
  const allowed = await referredCustomerIds(c.env.DB, user);
  let scopeCustomer = customerId;
  if (caseId && !scopeCustomer) {
    const cs = await first<{ customer_id: string }>(c.env.DB, "SELECT customer_id FROM cases WHERE id = ?", caseId);
    if (!cs) return c.json({ ok: false, error: "Không tìm thấy ca" }, 404);
    scopeCustomer = cs.customer_id;
  }
  try {
    assertViewerCanAccess(scopeCustomer, allowed);
  } catch (err) {
    return c.json({ ok: false, error: (err as Error).message }, 404);
  }
  const where = caseId ? "a.case_id = ?" : "a.entity_type = 'customer' AND a.entity_id = ?";
  const rows = await all<{
    id: string; case_id: string | null; entity_id: string; created_at: string; actor_name: string | null; after_json: string | null; case_number: string | null;
  }>(
    c.env.DB,
    `SELECT a.id, a.case_id, a.entity_id, a.created_at, u.full_name AS actor_name, a.after_json, cs.case_number
     FROM activity_logs a
     LEFT JOIN users u ON u.id = a.actor_user_id
     LEFT JOIN cases cs ON cs.id = a.case_id
     WHERE a.action = 'call' AND ${where}
     ORDER BY a.created_at DESC LIMIT 100`,
    caseId || customerId,
  );
  const data = rows.map((r) => {
    const d = parseDetails(r.after_json);
    return {
      id: r.id,
      customer_id: r.entity_id,
      case_id: r.case_id,
      case_number: r.case_number,
      created_at: r.created_at,
      actor_name: r.actor_name,
      outcome: d.outcome ?? null,
      outcome_label: d.outcome_label ?? (typeof d.outcome === "string" ? CALL_OUTCOMES[d.outcome] : null) ?? null,
      note: d.note ?? null,
      phone: d.phone ?? null,
      started_at: d.started_at ?? null,
      duration_sec: d.duration_sec ?? null,
      callback_at: d.callback_at ?? null,
      todo_id: d.todo_id ?? null,
    };
  });
  return c.json({ ok: true, data });
});
