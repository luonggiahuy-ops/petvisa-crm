import { Hono } from "hono";
import { all, first, run } from "../lib/db";
import { nowIso } from "../lib/ids";
import { writeAudit } from "../lib/audit";
import { referredCustomerIds } from "../lib/scope";
import type { AppUser } from "../lib/types";
import { CASE_NOT_HIDDEN_SQL } from "../lib/case-hidden";

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };

/**
 * v1.11 Lưu trữ (ẩn, không xóa) ca và khách.
 * Admin: mọi ca / khách. Sales: ca mình phụ trách (owner_sales_id) / khách mình phụ trách (owner_user_id).
 * Viewer, đối tác và vai trò khác: không được.
 */
function canArchive(user: AppUser, ownerId: string | null | undefined): boolean {
  if (user.user_kind === "partner") return false;
  const base = user.base_role || user.role;
  if (base === "admin") return true;
  if (base === "sales") return Boolean(ownerId) && ownerId === user.id;
  return false;
}
const DENY = "Chỉ Admin hoặc Sales phụ trách được ẩn / khôi phục";

function reasonOf(body: Record<string, unknown>): string | null {
  const r = String(body.reason || "").trim().slice(0, 500);
  return r || null;
}

export const archiveCases = new Hono<AppEnv>();

archiveCases.post("/:id/archive", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const cs = await first<{ id: string; case_number: string; owner_sales_id: string | null; archived_at: string | null; customer_id: string }>(
    c.env.DB, "SELECT id, case_number, owner_sales_id, archived_at, customer_id FROM cases WHERE id = ?", id,
  );
  if (!cs) return c.json({ ok: false, error: "Không tìm thấy hồ sơ" }, 404);
  if (!canArchive(user, cs.owner_sales_id)) return c.json({ ok: false, error: DENY }, 403);
  if (cs.archived_at) return c.json({ ok: false, error: "Ca đã được ẩn" }, 400);
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const reason = reasonOf(body);
  const now = new Date().toISOString();
  await run(c.env.DB, "UPDATE cases SET archived_at = ?, archived_by = ?, archive_reason = ?, updated_at = ? WHERE id = ?", now, user.id, reason, now, id);
  await writeAudit(c.env.DB, { user, action: "archive", entityType: "case", entityId: id, caseId: id, summary: `Ẩn ca ${cs.case_number}${reason ? `: ${reason}` : ""}`, after: { archived_at: now, archive_reason: reason }, request: c.req.raw });
  return c.json({ ok: true, data: { id, archived_at: now, archived_by: user.id, archive_reason: reason } });
});

archiveCases.post("/:id/restore", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const cs = await first<{ id: string; case_number: string; owner_sales_id: string | null; archived_at: string | null; archive_reason: string | null; customer_id: string }>(
    c.env.DB, "SELECT id, case_number, owner_sales_id, archived_at, archive_reason, customer_id FROM cases WHERE id = ?", id,
  );
  if (!cs) return c.json({ ok: false, error: "Không tìm thấy hồ sơ" }, 404);
  if (!canArchive(user, cs.owner_sales_id)) return c.json({ ok: false, error: DENY }, 403);
  if (!cs.archived_at) return c.json({ ok: false, error: "Ca chưa được ẩn" }, 400);
  const cust = await first<{ archived_at: string | null }>(c.env.DB, "SELECT archived_at FROM customers WHERE id = ?", cs.customer_id);
  const now = nowIso();
  await run(c.env.DB, "UPDATE cases SET archived_at = NULL, archived_by = NULL, archive_reason = NULL, updated_at = ? WHERE id = ?", now, id);
  await writeAudit(c.env.DB, { user, action: "restore", entityType: "case", entityId: id, caseId: id, summary: `Khôi phục ca ${cs.case_number}`, before: { archived_at: cs.archived_at, archive_reason: cs.archive_reason }, request: c.req.raw });
  return c.json({ ok: true, data: { id, restored_at: now, customer_archived: Boolean(cust?.archived_at) } });
});

export const archiveCustomers = new Hono<AppEnv>();

/** Số ca chưa lưu trữ của khách (để hỏi có lưu trữ luôn không). */
archiveCustomers.get("/:id/archive-preview", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const allowed = await referredCustomerIds(c.env.DB, user);
  if (allowed && !allowed.includes(id)) return c.json({ ok: false, error: "Không tìm thấy khách" }, 404);
  const cu = await first<{ id: string; archived_at: string | null }>(c.env.DB, "SELECT id, archived_at FROM customers WHERE id = ?", id);
  if (!cu) return c.json({ ok: false, error: "Không tìm thấy khách" }, 404);
  const rows = await all<{ id: string; case_number: string; current_stage: string; pet_name: string }>(
    c.env.DB,
    `SELECT cs.id, cs.case_number, cs.current_stage, p.name AS pet_name FROM cases cs JOIN pets p ON p.id = cs.pet_id
     WHERE cs.customer_id = ? AND cs.archived_at IS NULL AND ${CASE_NOT_HIDDEN_SQL} AND IFNULL(cs.is_cancelled, 0) = 0 ORDER BY cs.created_at`,
    id,
  );
  const archivedWith = cu.archived_at
    ? await all<{ id: string; case_number: string; pet_name: string }>(
        c.env.DB,
        `SELECT cs.id, cs.case_number, p.name AS pet_name FROM cases cs JOIN pets p ON p.id = cs.pet_id WHERE cs.customer_id = ? AND cs.archived_at = ?`,
        id, cu.archived_at,
      )
    : [];
  return c.json({
    ok: true,
    data: {
      open_cases: rows.filter((r) => r.current_stage !== "complete"),
      done_cases: rows.filter((r) => r.current_stage === "complete"),
      archived_with_customer: archivedWith,
    },
  });
});

archiveCustomers.post("/:id/archive", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const cu = await first<{ id: string; full_name: string; owner_user_id: string | null; archived_at: string | null }>(
    c.env.DB, "SELECT id, full_name, owner_user_id, archived_at FROM customers WHERE id = ?", id,
  );
  if (!cu) return c.json({ ok: false, error: "Không tìm thấy khách" }, 404);
  if (!canArchive(user, cu.owner_user_id)) return c.json({ ok: false, error: DENY }, 403);
  if (cu.archived_at) return c.json({ ok: false, error: "Khách đã được ẩn" }, 400);
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const reason = reasonOf(body);
  const scope = String(body.cases || "none"); // none | open | all
  const now = new Date().toISOString(); // có mili giây: phân biệt đợt lưu trữ theo khách
  await run(c.env.DB, "UPDATE customers SET archived_at = ?, archived_by = ?, archive_reason = ?, updated_at = ? WHERE id = ?", now, user.id, reason, now, id);
  let archivedCases: { id: string; case_number: string }[] = [];
  if (scope === "open" || scope === "all") {
    archivedCases = await all<{ id: string; case_number: string }>(
      c.env.DB,
      `SELECT id, case_number FROM cases WHERE customer_id = ? AND archived_at IS NULL AND IFNULL(is_cancelled, 0) = 0 AND NOT EXISTS (SELECT 1 FROM case_hidden h WHERE h.case_id = cases.id)${scope === "open" ? " AND current_stage <> 'complete'" : ""}`,
      id,
    );
    const caseReason = `Theo khách ${cu.full_name}${reason ? `: ${reason}` : ""}`;
    for (const cs of archivedCases) {
      // Cùng mốc thời gian với khách để khôi phục kèm theo khi chọn.
      await run(c.env.DB, "UPDATE cases SET archived_at = ?, archived_by = ?, archive_reason = ?, updated_at = ? WHERE id = ?", now, user.id, caseReason, now, cs.id);
      await writeAudit(c.env.DB, { user, action: "archive", entityType: "case", entityId: cs.id, caseId: cs.id, summary: `Ẩn ca ${cs.case_number} (theo khách)`, after: { archived_at: now, archive_reason: caseReason }, request: c.req.raw });
    }
  }
  await writeAudit(c.env.DB, {
    user, action: "archive", entityType: "customer", entityId: id,
    summary: `Ẩn khách ${cu.full_name}${reason ? `: ${reason}` : ""}${archivedCases.length ? `, kèm ${archivedCases.length} ca` : ""}`,
    after: { archived_at: now, archive_reason: reason, cases: archivedCases.map((x) => x.case_number) }, request: c.req.raw,
  });
  return c.json({ ok: true, data: { id, archived_at: now, archived_cases: archivedCases.length } });
});

archiveCustomers.post("/:id/restore", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const cu = await first<{ id: string; full_name: string; owner_user_id: string | null; archived_at: string | null; archive_reason: string | null }>(
    c.env.DB, "SELECT id, full_name, owner_user_id, archived_at, archive_reason FROM customers WHERE id = ?", id,
  );
  if (!cu) return c.json({ ok: false, error: "Không tìm thấy khách" }, 404);
  if (!canArchive(user, cu.owner_user_id)) return c.json({ ok: false, error: DENY }, 403);
  if (!cu.archived_at) return c.json({ ok: false, error: "Khách chưa được ẩn" }, 400);
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const now = nowIso();
  let restored: { id: string; case_number: string }[] = [];
  if (body.restore_cases === true) {
    // Chỉ khôi phục các ca được lưu trữ cùng lúc với khách (không đụng ca lưu trữ riêng trước đó).
    restored = await all<{ id: string; case_number: string }>(c.env.DB, "SELECT id, case_number FROM cases WHERE customer_id = ? AND archived_at = ?", id, cu.archived_at);
    for (const cs of restored) {
      await run(c.env.DB, "UPDATE cases SET archived_at = NULL, archived_by = NULL, archive_reason = NULL, updated_at = ? WHERE id = ?", now, cs.id);
      await writeAudit(c.env.DB, { user, action: "restore", entityType: "case", entityId: cs.id, caseId: cs.id, summary: `Khôi phục ca ${cs.case_number} (theo khách)`, request: c.req.raw });
    }
  }
  await run(c.env.DB, "UPDATE customers SET archived_at = NULL, archived_by = NULL, archive_reason = NULL, updated_at = ? WHERE id = ?", now, id);
  await writeAudit(c.env.DB, {
    user, action: "restore", entityType: "customer", entityId: id,
    summary: `Khôi phục khách ${cu.full_name}${restored.length ? `, kèm ${restored.length} ca` : ""}`,
    before: { archived_at: cu.archived_at, archive_reason: cu.archive_reason }, request: c.req.raw,
  });
  return c.json({ ok: true, data: { id, restored_cases: restored.length } });
});
