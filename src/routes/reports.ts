import { Hono } from "hono";
import { hasPerm } from "../lib/permissions";
import { redactForViewer } from "../lib/scope";
import { all, first } from "../lib/db";
import type { AppUser } from "../lib/types";
import { isExternalViewer, referredCustomerIds } from "../lib/scope";
import { canSeeAllCommissions, canSeeClinicCk } from "../middleware/rbac";

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };

const reports = new Hono<AppEnv>();

reports.get("/summary", async (c) => {
  const user = c.get("user");
  const allowed = await referredCustomerIds(c.env.DB, user);
  if (allowed) {
    const n = allowed.length;
    return c.json({
      ok: true,
      data: {
        leads: null,
        customers: n,
        open_cases: null,
        pending_documents: null,
        referred_customers: n,
        scope: "referred_only",
      },
    });
  }
  const leads = await first<{ n: number }>(
    c.env.DB,
    "SELECT COUNT(*) AS n FROM customers WHERE status = 'lead'",
  );
  const customers = await first<{ n: number }>(
    c.env.DB,
    "SELECT COUNT(*) AS n FROM customers WHERE status IN ('active', 'inactive')",
  );
  const openCases = await first<{ n: number }>(
    c.env.DB,
    "SELECT COUNT(*) AS n FROM cases WHERE current_stage <> 'complete'",
  );
  const pendingDocs = await first<{ n: number }>(
    c.env.DB,
    "SELECT COUNT(*) AS n FROM documents WHERE review_status IN ('uploaded', 'in_review')",
  );
  const unpaid = await first<{ n: number; total: number | null }>(
    c.env.DB,
    "SELECT COUNT(*) AS n, COALESCE(SUM(COALESCE(amount_vnd, amount)), 0) AS total FROM payments WHERE paid_at IS NULL",
  );
  return c.json({
    ok: true,
    data: redactForViewer({
      leads: leads?.n ?? 0,
      customers: customers?.n ?? 0,
      open_cases: openCases?.n ?? 0,
      pending_documents: pendingDocs?.n ?? 0,
      unpaid_payments: unpaid?.n ?? 0,
      unpaid_amount_vnd: unpaid?.total ?? 0,
    }, user),
  });
});

reports.get("/cases-by-stage", async (c) => {
  const rows = await all(
    c.env.DB,
    "SELECT current_stage AS stage, COUNT(*) AS n FROM cases GROUP BY current_stage ORDER BY n DESC",
  );
  return c.json({ ok: true, data: rows });
});

reports.get("/leads", async (c) => {
  const rows = await all(
    c.env.DB,
    `SELECT city, COUNT(*) AS n
     FROM customers
     WHERE status = 'lead'
     GROUP BY city
     ORDER BY n DESC`,
  );
  return c.json({ ok: true, data: rows });
});

reports.get("/audit", async (c) => {
  const user = c.get("user");
  if (isExternalViewer(user) || !hasPerm(user, "audit.view")) {
    return c.json({ ok: false, error: "Tài khoản này không xem được nhật ký audit" }, 403);
  }
  const entityType = c.req.query("entity_type");
  const entityId = c.req.query("entity_id");
  const caseId = c.req.query("case_id");
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (entityType) {
    clauses.push("entity_type = ?");
    params.push(entityType);
  }
  if (entityId) {
    clauses.push("entity_id = ?");
    params.push(entityId);
  }
  if (caseId) {
    clauses.push("case_id = ?");
    params.push(caseId);
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const rows = await all(
    c.env.DB,
    `SELECT a.*, u.full_name AS actor_name
     FROM activity_logs a
     LEFT JOIN users u ON u.id = a.actor_user_id
     ${where}
     ORDER BY a.created_at DESC
     LIMIT 100`,
    ...params,
  );
  return c.json({ ok: true, data: rows });
});

reports.get("/payroll", async (c) => {
  const user = c.get("user");
  if (!canSeeAllCommissions(user)) {
    return c.json({ ok: false, error: "Chỉ Giám đốc và Kế toán xem báo cáo lương HH/CK" }, 403);
  }
  const period = c.req.query("period") || c.req.query("month");
  if (!period || !/^\d{4}-\d{2}$/.test(period)) {
    return c.json({ ok: false, error: "Thiếu period dạng YYYY-MM (kỳ lương)" }, 400);
  }
  const sales = await all(
    c.env.DB,
    `SELECT com.user_id, u.full_name, u.email,
            SUM(CASE WHEN com.layer = 'sales' THEN com.amount ELSE 0 END) AS sales_amount,
            SUM(CASE WHEN com.layer = 'ops' THEN com.amount ELSE 0 END) AS ops_amount,
            SUM(CASE WHEN com.layer = 'bonus' THEN com.amount ELSE 0 END) AS bonus_amount,
            SUM(com.amount) AS total_amount,
            SUM(CASE WHEN com.status = 'paid' THEN com.amount ELSE 0 END) AS paid_amount,
            SUM(CASE WHEN com.status IN ('pending', 'approved') THEN com.amount ELSE 0 END) AS open_amount
     FROM commissions com
     LEFT JOIN users u ON u.id = com.user_id
     WHERE com.payroll_period = ?
     GROUP BY com.user_id, u.full_name, u.email
     ORDER BY u.full_name`,
    period,
  );
  const lines = await all(
    c.env.DB,
    `SELECT com.*, u.full_name AS beneficiary_name, cs.case_number
     FROM commissions com
     LEFT JOIN users u ON u.id = com.user_id
     LEFT JOIN cases cs ON cs.id = com.case_id
     WHERE com.payroll_period = ?
     ORDER BY u.full_name, com.layer, com.created_at`,
    period,
  );
  let clinic_ck: unknown[] = [];
  if (canSeeClinicCk(user)) {
    clinic_ck = await all(
      c.env.DB,
      `SELECT s.*, u.full_name AS clinic_name, u.partner_org
       FROM clinic_ck_settlements s
       LEFT JOIN users u ON u.id = s.clinic_user_id
       WHERE s.payroll_period = ? OR s.period_month = ?
       ORDER BY s.amount_vnd DESC`,
      period,
      period,
    );
  }
  return c.json({
    ok: true,
    data: {
      period,
      by_person: sales,
      lines,
      clinic_ck,
    },
  });
});

export { reports };
