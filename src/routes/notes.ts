import { Hono } from "hono";
import { all, first, run } from "../lib/db";
import { newId, nowIso } from "../lib/ids";
import { hasPerm } from "../lib/permissions";
import { assertViewerCanAccess, isExternalViewer, referredCustomerIds } from "../lib/scope";
import type { AppUser } from "../lib/types";

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };

/**
 * v1.48: Ghi chú khách dạng dòng thời gian. Mỗi ghi chú là một dòng trong activity_logs:
 *   action = 'note', entity_type = 'customer', entity_id = customer_id, case_id = ca (nếu ghi từ ca),
 *   after_json = { text, case_number }
 * Không cần migration. Ô "Ghi chú" cũ của khách (customers.notes) vẫn giữ nguyên và hiện thành mục
 * "Ghi chú ban đầu" ở cuối dòng thời gian.
 */
export const notes = new Hono<AppEnv>();

function staffOnly(user: AppUser) {
  return !isExternalViewer(user) && user.user_kind !== "partner";
}

notes.get("/", async (c) => {
  const user = c.get("user");
  if (!staffOnly(user)) return c.json({ ok: false, error: "Mục này dành cho nhân viên Petvisa" }, 403);
  const customerId = String(c.req.query("customer_id") || "");
  if (!customerId) return c.json({ ok: false, error: "Thiếu customer_id" }, 400);
  const allowed = await referredCustomerIds(c.env.DB, user);
  try { assertViewerCanAccess(customerId, allowed); } catch (err) {
    return c.json({ ok: false, error: (err as Error).message }, 404);
  }
  const rows = await all<{ id: string; case_id: string | null; created_at: string; actor_name: string | null; after_json: string | null; case_number: string | null }>(
    c.env.DB,
    `SELECT a.id, a.case_id, a.created_at, u.full_name AS actor_name, a.after_json, cs.case_number
       FROM activity_logs a
       LEFT JOIN users u ON u.id = a.actor_user_id
       LEFT JOIN cases cs ON cs.id = a.case_id
      WHERE a.action = 'note' AND a.entity_type = 'customer' AND a.entity_id = ?
      ORDER BY a.created_at DESC LIMIT 200`,
    customerId,
  );
  const data = rows.map((r) => {
    let text = "";
    try { text = String((JSON.parse(r.after_json || "{}") as { text?: string }).text || ""); } catch { /* */ }
    return { id: r.id, case_id: r.case_id, case_number: r.case_number, created_at: r.created_at, actor_name: r.actor_name, text };
  });
  return c.json({ ok: true, data });
});

notes.post("/", async (c) => {
  const user = c.get("user");
  if (!staffOnly(user) || !hasPerm(user, "records.edit")) {
    return c.json({ ok: false, error: "Chỉ nhân viên Petvisa thêm được ghi chú" }, 403);
  }
  const body = await c.req.json<{ customer_id?: string; case_id?: string | null; text?: string }>().catch(() => ({} as { customer_id?: string; case_id?: string | null; text?: string }));
  const text = String(body.text || "").trim().slice(0, 4000);
  if (!text) return c.json({ ok: false, error: "Ghi chú đang trống" }, 400);
  let customerId = body.customer_id ? String(body.customer_id) : "";
  const caseId = body.case_id ? String(body.case_id) : null;
  let caseNumber: string | null = null;
  if (caseId) {
    const cs = await first<{ customer_id: string; case_number: string }>(c.env.DB, "SELECT customer_id, case_number FROM cases WHERE id = ?", caseId);
    if (!cs) return c.json({ ok: false, error: "Không tìm thấy ca" }, 404);
    if (customerId && customerId !== cs.customer_id) return c.json({ ok: false, error: "Ca không thuộc khách này" }, 400);
    customerId = cs.customer_id;
    caseNumber = cs.case_number;
  }
  if (!customerId) return c.json({ ok: false, error: "Thiếu khách hàng" }, 400);
  const cu = await first<{ full_name: string }>(c.env.DB, "SELECT full_name FROM customers WHERE id = ?", customerId);
  if (!cu) return c.json({ ok: false, error: "Không tìm thấy khách hàng" }, 404);
  const id = newId("aud");
  const now = nowIso();
  await run(
    c.env.DB,
    `INSERT INTO activity_logs (id, actor_user_id, action, entity_type, entity_id, case_id, summary, before_json, after_json, ip, created_at)
     VALUES (?, ?, 'note', 'customer', ?, ?, ?, NULL, ?, NULL, ?)`,
    id, user.id, customerId, caseId, `Ghi chú ${cu.full_name}: ${text}`.slice(0, 500), JSON.stringify({ text, case_number: caseNumber }), now,
  );
  return c.json({ ok: true, data: { id, case_id: caseId, case_number: caseNumber, created_at: now, actor_name: user.name, text } }, 201);
});
