import { Hono } from "hono";
import { writeAudit } from "../lib/audit";
import {
  loadClinicTiers,
  loadOpsRules,
  loadSalesRules,
  previewFromBody,
  settleClinicCk,
} from "../lib/commissions";
import { all, first, run } from "../lib/db";
import { newId, nowIso } from "../lib/ids";
import { isExternalViewer } from "../lib/scope";
import type { AppUser } from "../lib/types";
import { canSeeAllCommissions, canSeeClinicCk, canSeeOwnCommissions, requireFinance, requirePerm } from "../middleware/rbac";

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };

const commissions = new Hono<AppEnv>();
const commissionRules = new Hono<AppEnv>();
const compensationPolicy = new Hono<AppEnv>();
const clinicCk = new Hono<AppEnv>();

commissions.post("/preview", requireFinance, async (c) => {
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({}));
  const result = await previewFromBody(c.env.DB, body);
  return c.json({ ok: true, data: result });
});

commissions.get("/", async (c) => {
  const user = c.get("user");
  if (!canSeeOwnCommissions(user)) {
    return c.json({ ok: false, error: "Tài khoản này không xem được HH/CK" }, 403);
  }
  const params: unknown[] = [];
  let where = "WHERE IFNULL(com.layer, '') <> 'clinic'";
  if (!canSeeAllCommissions(user)) {
    where += " AND com.user_id = ?";
    params.push(user.id);
  }
  const rows = await all(
    c.env.DB,
    `SELECT com.*, u.full_name AS beneficiary_name, u.email AS beneficiary_email,
            cs.case_number, r.name AS rule_name, r.is_sample
     FROM commissions com
     LEFT JOIN users u ON u.id = com.user_id
     LEFT JOIN cases cs ON cs.id = com.case_id
     LEFT JOIN commission_rules r ON r.id = com.rule_id
     ${where}
     ORDER BY com.created_at DESC
     LIMIT 500`,
    ...params,
  );
  return c.json({ ok: true, data: rows });
});

commissions.post("/:id/approve", requireFinance, async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const row = await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM commissions WHERE id = ?", id);
  if (!row) return c.json({ ok: false, error: "Không tìm thấy khoản HH/CK" }, 404);
  if (row.status !== "pending") return c.json({ ok: false, error: "Chỉ duyệt khoản đang chờ" }, 400);
  const now = nowIso();
  await run(
    c.env.DB,
    "UPDATE commissions SET status = 'approved', approved_by = ?, approved_at = ?, updated_at = ? WHERE id = ?",
    user.id,
    now,
    now,
    id,
  );
  await writeAudit(c.env.DB, {
    user,
    action: "approve",
    entityType: "commission",
    entityId: id,
    caseId: String(row.case_id),
    summary: `Duyệt HH/CK ${String(row.code)}`,
    before: { status: row.status },
    after: { status: "approved" },
    request: c.req.raw,
  });
  return c.json({ ok: true, data: { ...row, status: "approved", approved_by: user.id, approved_at: now } });
});

commissions.post("/:id/pay", requireFinance, async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const row = await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM commissions WHERE id = ?", id);
  if (!row) return c.json({ ok: false, error: "Không tìm thấy khoản HH/CK" }, 404);
  if (row.status !== "approved") return c.json({ ok: false, error: "Chỉ chi khoản đã duyệt" }, 400);
  if (Number(row.is_payable) !== 1) {
    return c.json({ ok: false, error: "Chưa đủ điều kiện chi (chưa hoàn tất và thanh toán đủ, hoặc vé chưa thu đủ)" }, 400);
  }
  const body = await c.req.json<{ reference?: string }>().catch(() => ({ reference: undefined }));
  const now = nowIso();
  await run(
    c.env.DB,
    "UPDATE commissions SET status = 'paid', paid_at = ?, paid_reference = ?, updated_at = ? WHERE id = ?",
    now,
    body.reference ? String(body.reference) : null,
    now,
    id,
  );
  await writeAudit(c.env.DB, {
    user,
    action: "pay",
    entityType: "commission",
    entityId: id,
    caseId: String(row.case_id),
    summary: `Chi HH/CK ${String(row.code)}`,
    before: { status: row.status },
    after: { status: "paid" },
    request: c.req.raw,
  });
  return c.json({ ok: true, data: { ...row, status: "paid", paid_at: now } });
});

commissionRules.get("/", async (c) => {
  const user = c.get("user");
  if (isExternalViewer(user) || !canSeeOwnCommissions(user)) {
    return c.json({ ok: false, error: "Không có quyền xem quy tắc HH/CK" }, 403);
  }
  const rows = await all(
    c.env.DB,
    "SELECT * FROM commission_rules WHERE IFNULL(is_sample, 0) = 0 ORDER BY effective_from DESC, code",
  );
  if (!canSeeAllCommissions(user)) {
    const slim = (rows as Record<string, unknown>[]).map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      is_active: r.is_active,
      effective_from: r.effective_from,
      basis_type: r.basis_type,
      notes: r.notes,
    }));
    return c.json({ ok: true, data: slim });
  }
  return c.json({ ok: true, data: rows });
});

commissionRules.post("/", requirePerm("settings.manage"), async (c) => {
  const user = c.get("user");
  const body = await c.req.json<Record<string, unknown>>();
  const code = String(body.code || "").trim();
  const name = String(body.name || "").trim();
  if (!code || !name) return c.json({ ok: false, error: "Thiếu code hoặc name" }, 400);
  const now = nowIso();
  const record = {
    id: newId("rule"),
    code,
    name,
    effective_from: String(body.effective_from || "2026-11-01"),
    effective_to: body.effective_to ? String(body.effective_to) : null,
    rule_json: body.rule_json ? JSON.stringify(body.rule_json) : null,
    is_active: body.is_active === 0 || body.is_active === false ? 0 : 1,
    notes: body.notes ? String(body.notes) : null,
    beneficiary_type: body.beneficiary_type ? String(body.beneficiary_type) : "role",
    beneficiary_role: body.beneficiary_role ? String(body.beneficiary_role) : null,
    beneficiary_user_id: body.beneficiary_user_id ? String(body.beneficiary_user_id) : null,
    basis_type: body.basis_type ? String(body.basis_type) : "percent_service_fee",
    service_line: body.service_line ? String(body.service_line) : null,
    percent_bps: body.percent_bps != null ? Number(body.percent_bps) : null,
    fixed_amount_vnd: body.fixed_amount_vnd != null ? Number(body.fixed_amount_vnd) : null,
    accrue_event: "complete",
    payable_when: body.payable_when ? String(body.payable_when) : "full_payment",
    is_sample: 0,
    created_at: now,
    updated_at: now,
  };
  await run(
    c.env.DB,
    `INSERT INTO commission_rules (
      id, code, name, effective_from, effective_to, rule_json, is_active, notes,
      beneficiary_type, beneficiary_role, beneficiary_user_id, basis_type, service_line,
      percent_bps, fixed_amount_vnd, accrue_event, payable_when, is_sample, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    record.id,
    record.code,
    record.name,
    record.effective_from,
    record.effective_to,
    record.rule_json,
    record.is_active,
    record.notes,
    record.beneficiary_type,
    record.beneficiary_role,
    record.beneficiary_user_id,
    record.basis_type,
    record.service_line,
    record.percent_bps,
    record.fixed_amount_vnd,
    record.accrue_event,
    record.payable_when,
    record.is_sample,
    record.created_at,
    record.updated_at,
  );
  await writeAudit(c.env.DB, {
    user,
    action: "create",
    entityType: "commission_rule",
    entityId: record.id,
    summary: `Tạo quy tắc ${code}`,
    after: record,
    request: c.req.raw,
  });
  return c.json({ ok: true, data: record }, 201);
});

commissionRules.patch("/:id", requirePerm("settings.manage"), async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const existing = await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM commission_rules WHERE id = ?", id);
  if (!existing) return c.json({ ok: false, error: "Không tìm thấy quy tắc" }, 404);
  const body = await c.req.json<Record<string, unknown>>();
  const fields = [
    "name",
    "effective_from",
    "effective_to",
    "is_active",
    "notes",
    "beneficiary_type",
    "beneficiary_role",
    "beneficiary_user_id",
    "basis_type",
    "service_line",
    "percent_bps",
    "fixed_amount_vnd",
    "payable_when",
  ] as const;
  const updates: string[] = [];
  const params: unknown[] = [];
  const after = { ...existing };
  for (const field of fields) {
    if (field in body) {
      updates.push(`${field} = ?`);
      let value: unknown = body[field];
      if (field === "is_active") value = value ? 1 : 0;
      if (value === "") value = null;
      params.push(value);
      after[field] = value;
    }
  }
  if (!updates.length) return c.json({ ok: false, error: "Không có trường nào để cập nhật" }, 400);
  updates.push("updated_at = ?");
  const now = nowIso();
  params.push(now, id);
  after.updated_at = now;
  await run(c.env.DB, `UPDATE commission_rules SET ${updates.join(", ")} WHERE id = ?`, ...params);
  await writeAudit(c.env.DB, {
    user,
    action: "update",
    entityType: "commission_rule",
    entityId: id,
    summary: `Sửa quy tắc ${String(existing.code)}`,
    before: existing,
    after,
    request: c.req.raw,
  });
  return c.json({ ok: true, data: after });
});

compensationPolicy.get("/", async (c) => {
  const user = c.get("user");
  if (isExternalViewer(user)) {
    return c.json({ ok: false, error: "Không có quyền xem chính sách HH/CK" }, 403);
  }
  const asOf = c.req.query("as_of") || nowIso().slice(0, 10);
  const policy = await all(c.env.DB, "SELECT * FROM compensation_policy ORDER BY effective_from DESC");
  const sources = await all(c.env.DB, "SELECT * FROM compensation_sources ORDER BY sort_order");
  const sales = await loadSalesRules(c.env.DB, asOf);
  const ops = await loadOpsRules(c.env.DB, asOf);
  const tiers = canSeeClinicCk(user) ? await loadClinicTiers(c.env.DB, asOf) : [];
  const bonuses = canSeeAllCommissions(user)
    ? await all(c.env.DB, "SELECT * FROM bonus_types ORDER BY code")
    : [];
  return c.json({
    ok: true,
    data: {
      policy,
      sources,
      sales_rules: sales,
      ops_difficulty_rules: ops,
      clinic_ck_tiers: tiers,
      bonus_types: bonuses,
      visibility: {
        own_only: !canSeeAllCommissions(user),
        clinic_ck: canSeeClinicCk(user),
      },
    },
  });
});

async function patchTable(
  db: D1Database,
  table: string,
  id: string,
  body: Record<string, unknown>,
  fields: readonly string[],
  user: AppUser,
  request: Request,
) {
  const existing = await first<Record<string, unknown>>(db, `SELECT * FROM ${table} WHERE id = ?`, id);
  if (!existing) return { error: "Không tìm thấy bản ghi", status: 404 as const };
  const updates: string[] = [];
  const params: unknown[] = [];
  const after = { ...existing };
  for (const field of fields) {
    if (field in body) {
      updates.push(`${field} = ?`);
      let value: unknown = body[field];
      if (field === "is_active" || field.endsWith("_found")) value = value ? 1 : 0;
      if (value === "") value = null;
      params.push(value);
      after[field] = value;
    }
  }
  if (!updates.length) return { error: "Không có trường nào để cập nhật", status: 400 as const };
  const now = nowIso();
  updates.push("updated_at = ?");
  params.push(now, id);
  after.updated_at = now;
  await run(db, `UPDATE ${table} SET ${updates.join(", ")} WHERE id = ?`, ...params);
  await writeAudit(db, {
    user,
    action: "update",
    entityType: table,
    entityId: id,
    summary: `Cập nhật ${table} ${id}`,
    before: existing,
    after,
    request,
  });
  return { data: after };
}

compensationPolicy.patch("/sales-rules/:id", requirePerm("settings.manage"), async (c) => {
  const result = await patchTable(
    c.env.DB,
    "sales_comp_rules",
    c.req.param("id"),
    await c.req.json(),
    [
      "is_active",
      "effective_from",
      "effective_to",
      "fixed_vnd",
      "net_fee_percent_bps",
      "ticket_share_bps",
      "ticket_cap_vnd",
      "agent_share_bps",
      "agent_cap_vnd",
      "agent_self_found_share_bps",
      "agent_self_found_cap_vnd",
      "kiem_nhiem_ops_bps",
      "notes",
    ],
    c.get("user"),
    c.req.raw,
  );
  if ("error" in result) return c.json({ ok: false, error: result.error }, result.status);
  return c.json({ ok: true, data: result.data });
});

compensationPolicy.patch("/ops-rules/:id", requirePerm("settings.manage"), async (c) => {
  const result = await patchTable(
    c.env.DB,
    "ops_difficulty_rules",
    c.req.param("id"),
    await c.req.json(),
    ["is_active", "label", "criteria", "bonus_vnd", "kiem_nhiem_bonus_vnd", "notes", "effective_from", "effective_to"],
    c.get("user"),
    c.req.raw,
  );
  if ("error" in result) return c.json({ ok: false, error: result.error }, result.status);
  return c.json({ ok: true, data: result.data });
});

compensationPolicy.patch("/clinic-ck-tiers/:id", requirePerm("settings.manage"), async (c) => {
  const result = await patchTable(
    c.env.DB,
    "clinic_ck_tiers",
    c.req.param("id"),
    await c.req.json(),
    ["is_active", "min_monthly_net_fee_vnd", "max_monthly_net_fee_vnd", "rate_bps", "notes", "effective_from", "effective_to"],
    c.get("user"),
    c.req.raw,
  );
  if ("error" in result) return c.json({ ok: false, error: result.error }, result.status);
  return c.json({ ok: true, data: result.data });
});

compensationPolicy.patch("/bonus-types/:id", requirePerm("settings.manage"), async (c) => {
  const result = await patchTable(
    c.env.DB,
    "bonus_types",
    c.req.param("id"),
    await c.req.json(),
    ["is_active", "name", "amount_vnd", "paid_to", "notes"],
    c.get("user"),
    c.req.raw,
  );
  if ("error" in result) return c.json({ ok: false, error: result.error }, result.status);
  return c.json({ ok: true, data: result.data });
});

clinicCk.get("/", async (c) => {
  const user = c.get("user");
  if (!canSeeClinicCk(user)) {
    return c.json({ ok: false, error: "Chỉ Giám đốc và Kế toán được xem CK phòng khám" }, 403);
  }
  const month = c.req.query("month");
  const rows = month
    ? await all(
        c.env.DB,
        `SELECT s.*, u.full_name AS clinic_name, u.partner_org
         FROM clinic_ck_settlements s
         LEFT JOIN users u ON u.id = s.clinic_user_id
         WHERE s.period_month = ?
         ORDER BY s.amount_vnd DESC`,
        month,
      )
    : await all(
        c.env.DB,
        `SELECT s.*, u.full_name AS clinic_name, u.partner_org
         FROM clinic_ck_settlements s
         LEFT JOIN users u ON u.id = s.clinic_user_id
         ORDER BY s.period_month DESC, s.amount_vnd DESC
         LIMIT 200`,
      );
  const tiers = await loadClinicTiers(c.env.DB);
  return c.json({ ok: true, data: rows, tiers });
});

clinicCk.post("/settle", requireFinance, async (c) => {
  const user = c.get("user");
  const body = await c.req.json<{ month?: string }>().catch(() => ({ month: undefined }));
  const month = String(body.month || nowIso().slice(0, 7));
  if (!/^\d{4}-\d{2}$/.test(month)) return c.json({ ok: false, error: "month phải dạng YYYY-MM" }, 400);
  const data = await settleClinicCk(c.env.DB, month, user, c.req.raw);
  return c.json({ ok: true, data });
});

clinicCk.post("/:id/approve", requireFinance, async (c) => {
  const id = c.req.param("id");
  const row = await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM clinic_ck_settlements WHERE id = ?", id);
  if (!row) return c.json({ ok: false, error: "Không tìm thấy bản chốt CK" }, 404);
  if (row.status !== "pending") return c.json({ ok: false, error: "Chỉ duyệt bản đang chờ" }, 400);
  const now = nowIso();
  await run(c.env.DB, "UPDATE clinic_ck_settlements SET status = 'approved', updated_at = ? WHERE id = ?", now, id);
  return c.json({ ok: true, data: { ...row, status: "approved" } });
});

clinicCk.post("/:id/pay", requireFinance, async (c) => {
  const id = c.req.param("id");
  const row = await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM clinic_ck_settlements WHERE id = ?", id);
  if (!row) return c.json({ ok: false, error: "Không tìm thấy bản chốt CK" }, 404);
  if (row.status !== "approved") return c.json({ ok: false, error: "Chỉ chi bản đã duyệt" }, 400);
  const now = nowIso();
  await run(c.env.DB, "UPDATE clinic_ck_settlements SET status = 'paid', updated_at = ? WHERE id = ?", now, id);
  return c.json({ ok: true, data: { ...row, status: "paid" } });
});

export { clinicCk, commissionRules, commissions, compensationPolicy };
