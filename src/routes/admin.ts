import { Hono } from "hono";
import { writeAudit } from "../lib/audit";
import { all, first, run } from "../lib/db";
import { newId, nowIso } from "../lib/ids";
import type { AppUser } from "../lib/types";
import { PERMISSIONS, PERM_ROLES, SYSTEM_USER_ID, hasPerm } from "../lib/permissions";
import { FX_CURRENCIES, backfillMissingSnapshots } from "../lib/fx";
import { ensureDefaultMilestones } from "../lib/tracking";
import { AUTO_ASSIGN_KEY, DEFAULT_AUTO_ASSIGN, getAutoAssignMode } from "../lib/auto-assign-setting";
import { putSetting } from "../lib/settings";
import { renumberLegacyCases } from "../lib/case-number";
import { requirePerm, requireRole } from "../middleware/rbac";

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };

const STAGE_VI: Record<string, string> = {
  lead: "Tiếp nhận",
  consult_quote: "Tư vấn, báo giá",
  deposit: "Đặt cọc",
  documents: "Giấy tờ",
  operation: "Vận hành",
  flight: "Bay",
  complete: "Hoàn tất",
};
const SALES_STAGES = new Set(["lead", "consult_quote", "deposit"]);

function workflowGroup(from: string, to: string): string {
  if (to === "complete") return "Chuyển giai đoạn: Hoàn tất";
  if (SALES_STAGES.has(from) && SALES_STAGES.has(to)) return "Chuyển giai đoạn: Bán hàng";
  if (from === "documents" || to === "documents") return "Chuyển giai đoạn: Giấy tờ";
  return "Chuyển giai đoạn: Vận hành";
}

/* ------------------------------------------------------------------ Phân quyền (chỉ admin) */
export const admin = new Hono<AppEnv>();

admin.get("/permissions", requireRole("admin"), async (c) => {
  const wf = await all<{ id: string; from_stage: string; to_stage: string }>(
    c.env.DB,
    "SELECT id, from_stage, to_stage FROM workflow_transitions ORDER BY id",
  );
  const order = Object.keys(STAGE_VI);
  wf.sort((a, b) => order.indexOf(a.from_stage) - order.indexOf(b.from_stage) || order.indexOf(a.to_stage) - order.indexOf(b.to_stage));
  const catalog = [
    ...PERMISSIONS.map((p) => ({ key: p.key, group: p.group, label: p.label, defaults: p.defaults })),
    ...wf.map((w) => ({
      key: `workflow.${w.id}`,
      group: workflowGroup(w.from_stage, w.to_stage),
      label: `${STAGE_VI[w.from_stage] || w.from_stage} → ${STAGE_VI[w.to_stage] || w.to_stage}`,
      defaults: [] as string[],
    })),
  ];
  const rows = await all<{ role: string; permission: string; allowed: number; updated_at: string; updated_by_name: string | null }>(
    c.env.DB,
    `SELECT rp.role, rp.permission, rp.allowed, rp.updated_at, u.full_name AS updated_by_name
     FROM role_permissions rp LEFT JOIN users u ON u.id = rp.updated_by`,
  );
  const matrix: Record<string, Record<string, boolean>> = {};
  for (const role of PERM_ROLES) {
    matrix[role] = {};
    for (const p of catalog) {
      const row = rows.find((r) => r.role === role && r.permission === p.key);
      matrix[role][p.key] = role === "admin" ? true : row ? Number(row.allowed) === 1 : p.defaults.includes(role);
    }
  }
  const counts = await all<{ role: string; n: number }>(
    c.env.DB,
    `SELECT CASE WHEN IFNULL(is_accountant, 0) = 1 THEN 'accountant' ELSE role END AS role, COUNT(*) AS n
     FROM users WHERE is_active = 1 AND id <> ? GROUP BY 1`,
    SYSTEM_USER_ID,
  );
  return c.json({
    ok: true,
    data: {
      roles: PERM_ROLES.map((r) => ({ key: r, locked: r === "admin", active_users: counts.find((x) => x.role === r)?.n ?? 0 })),
      catalog,
      matrix,
      last_change: rows.filter((r) => r.updated_by_name).sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))[0] ?? null,
    },
  });
});

admin.put("/permissions", requireRole("admin"), async (c) => {
  const user = c.get("user");
  const body = await c.req.json<{ changes?: { role: string; permission: string; allowed: boolean }[] }>().catch(() => ({} as { changes?: never }));
  const changes = Array.isArray(body.changes) ? body.changes : [];
  if (!changes.length) return c.json({ ok: false, error: "Không có thay đổi" }, 400);
  if (changes.length > 300) return c.json({ ok: false, error: "Quá nhiều thay đổi một lần" }, 400);
  const wf = await all<{ id: string }>(c.env.DB, "SELECT id FROM workflow_transitions");
  const valid = new Set([...PERMISSIONS.map((p) => p.key), ...wf.map((w) => `workflow.${w.id}`)]);
  for (const ch of changes) {
    if (!PERM_ROLES.includes(ch.role as (typeof PERM_ROLES)[number])) return c.json({ ok: false, error: `Role không hợp lệ: ${ch.role}` }, 400);
    if (ch.role === "admin") return c.json({ ok: false, error: "Quyền của Admin luôn đầy đủ, không chỉnh được (tránh tự khóa)" }, 400);
    if (!valid.has(ch.permission)) return c.json({ ok: false, error: `Quyền không hợp lệ: ${ch.permission}` }, 400);
  }
  const now = nowIso();
  const before = await all<{ role: string; permission: string; allowed: number }>(c.env.DB, "SELECT role, permission, allowed FROM role_permissions");
  const applied: { role: string; permission: string; from: boolean | null; to: boolean }[] = [];
  const stmts = [];
  for (const ch of changes) {
    const prev = before.find((b) => b.role === ch.role && b.permission === ch.permission);
    const to = Boolean(ch.allowed);
    const from = prev ? Number(prev.allowed) === 1 : null;
    if (from === to) continue;
    applied.push({ role: ch.role, permission: ch.permission, from, to });
    stmts.push(
      c.env.DB.prepare(
        `INSERT INTO role_permissions (role, permission, allowed, updated_by, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(role, permission) DO UPDATE SET allowed = excluded.allowed, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
      ).bind(ch.role, ch.permission, to ? 1 : 0, user.id, now),
    );
  }
  if (stmts.length) await c.env.DB.batch(stmts);
  if (applied.length) {
    await writeAudit(c.env.DB, {
      user,
      action: "update_permissions",
      entityType: "role_permissions",
      entityId: applied.map((a) => a.role).filter((v, i, arr) => arr.indexOf(v) === i).join(","),
      summary: applied.map((a) => `${a.role}: ${a.permission} ${a.to ? "bật" : "tắt"}`).join("; ").slice(0, 500),
      before: applied.map((a) => ({ role: a.role, permission: a.permission, allowed: a.from })),
      after: applied.map((a) => ({ role: a.role, permission: a.permission, allowed: a.to })),
      request: c.req.raw,
    });
  }
  return c.json({ ok: true, data: { changed: applied.length, applied } });
});

/** Tạo mốc mặc định cho ca chưa có mốc nào (idempotent). */
admin.post("/milestones/backfill", requirePerm("settings.manage"), async (c) => {
  const user = c.get("user");
  const targets = await all<{ id: string }>(
    c.env.DB,
    `SELECT cs.id FROM cases cs WHERE IFNULL(cs.is_cancelled, 0) = 0
       AND NOT EXISTS (SELECT 1 FROM case_milestones m WHERE m.case_id = cs.id)`,
  );
  let created = 0;
  for (const t of targets) created += await ensureDefaultMilestones(c.env.DB, t.id, user);
  if (targets.length) {
    await writeAudit(c.env.DB, {
      user, action: "backfill", entityType: "case_milestones", entityId: "all",
      summary: `Tạo mốc mặc định cho ${targets.length} ca cũ (${created} mốc)`, request: c.req.raw,
    });
  }
  return c.json({ ok: true, data: { cases: targets.length, milestones_created: created } });
});

/* ------------------------------------------------------------------ Người dùng */
export const users = new Hono<AppEnv>();
const BASE_ROLES = ["admin", "sales", "document_staff", "operation", "viewer"];

const USER_SELECT = `SELECT id, email, full_name AS name, role AS base_role,
        CASE WHEN IFNULL(is_accountant, 0) = 1 THEN 'accountant' ELSE role END AS role,
        CASE is_active WHEN 1 THEN 'active' ELSE 'disabled' END AS status,
        IFNULL(is_accountant, 0) AS is_accountant, IFNULL(user_kind, 'internal') AS user_kind, partner_org,
        last_login_at, created_at, updated_at, alt_email, phone, IFNULL(signup_status, 'approved') AS signup_status
   FROM users`;

users.use("*", requirePerm("users.manage"));

users.get("/", async (c) => {
  const rows = await all(c.env.DB, `${USER_SELECT} WHERE id <> ? AND IFNULL(signup_status, 'approved') = 'approved' ORDER BY is_active DESC, full_name`, SYSTEM_USER_ID);
  return c.json({ ok: true, data: rows });
});

type UserInput = {
  email?: string;
  name?: string;
  role?: string;
  is_accountant?: boolean | number;
  active?: boolean;
  status?: "active" | "disabled";
  user_kind?: string;
  partner_org?: string | null;
  alt_email?: string | null;
};

function normalizeUserInput(body: UserInput, existing?: Record<string, unknown>) {
  let role = body.role ?? (existing?.base_role as string | undefined) ?? "viewer";
  let isAccountant = body.is_accountant !== undefined ? Boolean(Number(body.is_accountant) || body.is_accountant === true) : Number(existing?.is_accountant || 0) === 1;
  if (role === "accountant") {
    // Tương thích cũ: role "accountant" = viewer + cờ Kế toán.
    role = (existing?.base_role as string) && existing?.base_role !== "admin" ? String(existing?.base_role) : "viewer";
    isAccountant = true;
  }
  if (!BASE_ROLES.includes(role)) throw new Error("Role phải là admin, sales, document_staff, operation hoặc viewer");
  let active = existing ? existing.status === "active" : true;
  if (body.active !== undefined) active = Boolean(body.active);
  if (body.status !== undefined) active = body.status !== "disabled";
  const email = body.email !== undefined ? String(body.email).trim().toLowerCase() : String(existing?.email || "");
  const name = body.name !== undefined ? String(body.name).trim() : String(existing?.name || "");
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("Email không hợp lệ");
  if (!name) throw new Error("Thiếu tên");
  const kind = body.user_kind !== undefined ? String(body.user_kind) : String(existing?.user_kind || "internal");
  if (!["internal", "partner"].includes(kind)) throw new Error("user_kind phải là internal hoặc partner");
  if (kind === "partner" && role !== "viewer") throw new Error("Tài khoản đối tác chỉ dùng role viewer");
  const partnerOrg = body.partner_org !== undefined ? (body.partner_org ? String(body.partner_org).trim() : null) : ((existing?.partner_org as string | null) ?? null);
  const altRaw = body.alt_email !== undefined ? (body.alt_email ? String(body.alt_email).trim().toLowerCase() : null) : ((existing?.alt_email as string | null) ?? null);
  if (altRaw && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(altRaw)) throw new Error("Email phụ không hợp lệ");
  if (altRaw && altRaw === email) throw new Error("Email phụ phải khác email chính");
  return { email, name, role, isAccountant: kind === "partner" ? false : isAccountant, active, kind, partnerOrg, altEmail: altRaw };
}

/** Email (chính hoặc phụ) đã thuộc tài khoản khác chưa. */
async function emailTaken(db: D1Database, email: string, excludeId: string): Promise<boolean> {
  const r = await first(db, "SELECT id FROM users WHERE (lower(email) = lower(?) OR lower(IFNULL(alt_email, '')) = lower(?)) AND id <> ?", email, email, excludeId);
  return Boolean(r);
}

async function activeAdminCount(db: D1Database, excludeId?: string): Promise<number> {
  const r = await first<{ n: number }>(db, "SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND is_active = 1 AND id <> ?", excludeId || "");
  return r?.n ?? 0;
}

users.post("/", async (c) => {
  const actor = c.get("user");
  const body = await c.req.json<UserInput>().catch(() => ({} as UserInput));
  let v;
  try {
    v = normalizeUserInput(body);
  } catch (err) {
    return c.json({ ok: false, error: (err as Error).message }, 400);
  }
  if (v.role === "admin" && actor.role !== "admin") return c.json({ ok: false, error: "Chỉ Admin tạo được Admin" }, 403);
  if (await emailTaken(c.env.DB, v.email, "")) return c.json({ ok: false, error: "Email đã tồn tại" }, 409);
  if (v.altEmail && (await emailTaken(c.env.DB, v.altEmail, ""))) return c.json({ ok: false, error: "Email phụ đã thuộc tài khoản khác" }, 409);
  const id = newId("usr");
  const now = nowIso();
  await run(
    c.env.DB,
    `INSERT INTO users (id, email, full_name, role, is_active, is_accountant, user_kind, partner_org, alt_email, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, v.email, v.name, v.role, v.active ? 1 : 0, v.isAccountant ? 1 : 0, v.kind, v.partnerOrg, v.altEmail, now, now,
  );
  const record = await first(c.env.DB, `${USER_SELECT} WHERE id = ?`, id);
  await writeAudit(c.env.DB, { user: actor, action: "create", entityType: "user", entityId: id, summary: `Thêm user ${v.email}`, after: record, request: c.req.raw });
  return c.json({ ok: true, data: record }, 201);
});

users.patch("/:id", async (c) => {
  const actor = c.get("user");
  const id = c.req.param("id");
  if (id === SYSTEM_USER_ID) return c.json({ ok: false, error: "Không sửa user hệ thống" }, 400);
  const existing = await first<Record<string, unknown>>(c.env.DB, `${USER_SELECT} WHERE id = ?`, id);
  if (!existing) return c.json({ ok: false, error: "Không tìm thấy người dùng" }, 404);
  const body = await c.req.json<UserInput>().catch(() => ({} as UserInput));
  let v;
  try {
    v = normalizeUserInput(body, existing);
  } catch (err) {
    return c.json({ ok: false, error: (err as Error).message }, 400);
  }
  const wasAdmin = existing.base_role === "admin";
  if ((wasAdmin || v.role === "admin") && actor.role !== "admin") return c.json({ ok: false, error: "Chỉ Admin sửa được tài khoản Admin" }, 403);
  if (id === actor.id && (!v.active || v.role !== existing.base_role)) {
    return c.json({ ok: false, error: "Không tự khóa hoặc tự đổi role của chính mình" }, 400);
  }
  if (wasAdmin && (v.role !== "admin" || !v.active) && (await activeAdminCount(c.env.DB, id)) === 0) {
    return c.json({ ok: false, error: "Phải còn ít nhất một Admin đang hoạt động" }, 400);
  }
  if (existing.signup_status !== "approved") return c.json({ ok: false, error: "Tài khoản đang chờ duyệt / bị từ chối: dùng mục Chờ duyệt" }, 400);
  if (v.email !== existing.email && (await emailTaken(c.env.DB, v.email, id))) return c.json({ ok: false, error: "Email đã tồn tại" }, 409);
  if (v.altEmail && (await emailTaken(c.env.DB, v.altEmail, id))) return c.json({ ok: false, error: "Email phụ đã thuộc tài khoản khác" }, 409);
  await run(
    c.env.DB,
    `UPDATE users SET email = ?, full_name = ?, role = ?, is_active = ?, is_accountant = ?, user_kind = ?, partner_org = ?, alt_email = ?, updated_at = ? WHERE id = ?`,
    v.email, v.name, v.role, v.active ? 1 : 0, v.isAccountant ? 1 : 0, v.kind, v.partnerOrg, v.altEmail, nowIso(), id,
  );
  const after = await first(c.env.DB, `${USER_SELECT} WHERE id = ?`, id);
  await writeAudit(c.env.DB, { user: actor, action: "update", entityType: "user", entityId: id, summary: `Cập nhật user ${v.email}`, before: existing, after, request: c.req.raw });
  return c.json({ ok: true, data: after });
});

/* ------------------------------------------------------------------ Tỷ giá */
export const fx = new Hono<AppEnv>();

fx.get("/", async (c) => {
  const user = c.get("user");
  if (!hasPerm(user, "money.view") && !hasPerm(user, "settings.manage")) return c.json({ ok: false, error: "Không đủ quyền xem tỷ giá" }, 403);
  const rows = await all(
    c.env.DB,
    `SELECT r.*, u.full_name AS created_by_name FROM fx_rates r LEFT JOIN users u ON u.id = r.created_by
     ORDER BY r.currency, r.effective_date DESC, r.created_at DESC LIMIT 200`,
  );
  const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  const current: Record<string, unknown> = {};
  for (const cur of FX_CURRENCIES) {
    current[cur] = await first(
      c.env.DB,
      "SELECT currency, rate_to_vnd, effective_date FROM fx_rates WHERE currency = ? AND effective_date <= ? ORDER BY effective_date DESC, created_at DESC LIMIT 1",
      cur,
      today,
    );
  }
  const missing = await first<{ cases: number; payments: number }>(
    c.env.DB,
    `SELECT (SELECT COUNT(*) FROM cases WHERE IFNULL(currency,'VND') <> 'VND' AND quote_amount IS NOT NULL AND quote_amount_vnd IS NULL) AS cases,
            (SELECT COUNT(*) FROM payments WHERE IFNULL(currency,'VND') <> 'VND' AND amount_vnd IS NULL) AS payments`,
  );
  return c.json({ ok: true, data: { rates: rows, current, today, missing_snapshots: missing } });
});

fx.post("/", requirePerm("settings.manage"), async (c) => {
  const user = c.get("user");
  const body = await c.req.json<{ currency?: string; rate_to_vnd?: number; effective_date?: string; note?: string }>().catch(() => ({} as Record<string, never>));
  const cur = String(body.currency || "").toUpperCase();
  if (!FX_CURRENCIES.includes(cur as (typeof FX_CURRENCIES)[number])) return c.json({ ok: false, error: "currency phải là USD hoặc EUR" }, 400);
  const rate = Number(body.rate_to_vnd);
  if (!Number.isFinite(rate) || rate <= 0 || rate > 10_000_000) return c.json({ ok: false, error: "rate_to_vnd phải là số dương (VND cho 1 đơn vị)" }, 400);
  const day = String(body.effective_date || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return c.json({ ok: false, error: "effective_date dạng YYYY-MM-DD" }, 400);
  const id = newId("fx");
  const now = nowIso();
  await run(
    c.env.DB,
    "INSERT INTO fx_rates (id, currency, rate_to_vnd, effective_date, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    id, cur, rate, day, body.note ? String(body.note) : null, user.id, now,
  );
  const filled = await backfillMissingSnapshots(c.env.DB, cur);
  const rec = { id, currency: cur, rate_to_vnd: rate, effective_date: day, note: body.note ?? null, created_by: user.id, created_at: now };
  await writeAudit(c.env.DB, {
    user, action: "create", entityType: "fx_rate", entityId: id,
    summary: `Tỷ giá ${cur} = ${rate} đ từ ${day}${filled.cases || filled.payments ? ` (quy đổi bù ${filled.cases} báo giá, ${filled.payments} thanh toán)` : ""}`,
    after: rec, request: c.req.raw,
  });
  return c.json({ ok: true, data: { ...rec, backfilled: filled } }, 201);
});

/* ------------------------------------------------------------------ Mẫu điểm đến */
export const destinationsAdmin = new Hono<AppEnv>();
const DEST_FIELDS = [
  "country_name", "entry_type", "requires_microchip", "requires_rabies_vaccine", "rabies_min_age_days", "rabies_wait_days",
  "requires_titer", "titer_lab_notes", "titer_wait_days", "requires_health_cert", "health_cert_validity_days",
  "requires_import_permit", "requires_quarantine", "quarantine_notes", "endorsing_authority_notes",
  "airline_pet_policy_notes", "other_notes", "is_active",
];

destinationsAdmin.patch("/:id", requirePerm("settings.manage"), async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const existing = await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM destination_templates WHERE id = ?", id);
  if (!existing) return c.json({ ok: false, error: "Không tìm thấy mẫu điểm đến" }, 404);
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const keys = DEST_FIELDS.filter((k) => k in body);
  if (!keys.length) return c.json({ ok: false, error: "Không có trường nào để cập nhật" }, 400);
  const vals = keys.map((k) => (k.startsWith("requires_") || k === "is_active" ? (body[k] ? 1 : 0) : body[k] === "" ? null : body[k]));
  await run(c.env.DB, `UPDATE destination_templates SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`, ...vals, nowIso(), id);
  const after = await first(c.env.DB, "SELECT * FROM destination_templates WHERE id = ?", id);
  await writeAudit(c.env.DB, { user, action: "update", entityType: "destination_template", entityId: id, summary: `Sửa mẫu điểm đến ${existing.country_name}`, before: existing, after, request: c.req.raw });
  return c.json({ ok: true, data: after });
});

/** v1.47: Tự giao ca mới. Chỉ Admin xem và đổi. single = Cho Sales duy nhất (mặc định), off = Tắt. */
admin.get("/auto-assign", requireRole("admin"), async (c) => {
  return c.json({ ok: true, data: { mode: await getAutoAssignMode(c.env.DB), default_mode: DEFAULT_AUTO_ASSIGN.mode } });
});

admin.put("/auto-assign", requireRole("admin"), async (c) => {
  const user = c.get("user");
  const body = await c.req.json<{ mode?: string }>().catch(() => ({} as { mode?: string }));
  if (body.mode !== "single" && body.mode !== "off") return c.json({ ok: false, error: "Chế độ phải là single (Cho Sales duy nhất) hoặc off (Tắt)" }, 400);
  const before = await getAutoAssignMode(c.env.DB);
  const label = (m: string) => (m === "off" ? "Tắt" : "Cho Sales duy nhất");
  if (before !== body.mode) {
    await putSetting(c.env.DB, AUTO_ASSIGN_KEY, { mode: body.mode }, user.id);
    await writeAudit(c.env.DB, {
      user, action: "update", entityType: "app_setting", entityId: AUTO_ASSIGN_KEY,
      summary: `Tự giao ca mới: ${label(before)} → ${label(body.mode)}`,
      before: { mode: before }, after: { mode: body.mode }, request: c.req.raw,
    });
  }
  return c.json({ ok: true, data: { mode: body.mode, changed: before !== body.mode } });
});

/**
 * v1.48: Kiểm tra dữ liệu. Chỉ ĐỌC, không sửa gì. Liệt kê:
 *  - bé có nhiều hơn 1 ca đang mở (có thể trùng);
 *  - ca đang mở có nước đến lạ (không nằm trong danh sách nước hay đi) hoặc "Nước khác";
 *  - ca xuất (export) mà nước đến là Việt Nam;
 *  - bé chưa có tên / tên tạm ("không biết tên", "chưa có", ...).
 */
const COMMON_DEST = new Set(["VN", "US", "CA", "AU", "NZ", "JP", "KR", "SG", "GB", "EU", "TW", "TH", "HK", "CN", "MY", "CH", "AE"]);
const OPEN_CASE_SQL = `cs.archived_at IS NULL AND IFNULL(cs.is_cancelled, 0) = 0 AND cs.current_stage <> 'complete'
  AND NOT EXISTS (SELECT 1 FROM case_hidden h WHERE h.case_id = cs.id)`;

admin.get("/data-check", requireRole("admin"), async (c) => {
  const db = c.env.DB;
  const dupPets = await all<{ pet_id: string; pet_name: string | null; customer_name: string | null; customer_id: string | null; n: number; cases: string }>(
    db,
    `SELECT x.pet_id, p.name AS pet_name, cu.full_name AS customer_name, cu.id AS customer_id, COUNT(DISTINCT x.case_id) AS n,
            GROUP_CONCAT(DISTINCT x.case_id || '|' || x.case_number || '|' || x.current_stage) AS cases
       FROM (
         SELECT cs.pet_id AS pet_id, cs.id AS case_id, cs.case_number, cs.current_stage FROM cases cs WHERE ${OPEN_CASE_SQL} AND cs.pet_id IS NOT NULL
         UNION
         SELECT cp.pet_id, cs.id, cs.case_number, cs.current_stage FROM case_pets cp JOIN cases cs ON cs.id = cp.case_id
          WHERE cp.removed_at IS NULL AND ${OPEN_CASE_SQL}
       ) x
       JOIN pets p ON p.id = x.pet_id
       LEFT JOIN pet_owners po ON po.pet_id = p.id AND po.is_primary = 1
       LEFT JOIN customers cu ON cu.id = po.customer_id
      GROUP BY x.pet_id HAVING COUNT(DISTINCT x.case_id) > 1
      ORDER BY n DESC LIMIT 100`,
  ).catch(() => []);

  const destRows = await all<{ id: string; case_number: string; current_stage: string; case_kind: string | null; country_code: string | null; country_name: string | null; template_id: string | null; customer_name: string | null; pet_name: string | null }>(
    db,
    `SELECT cs.id, cs.case_number, cs.current_stage, cs.case_kind, dt.country_code, dt.country_name, dt.id AS template_id,
            cu.full_name AS customer_name, p.name AS pet_name
       FROM cases cs
       LEFT JOIN destination_templates dt ON dt.id = cs.destination_template_id
       LEFT JOIN customers cu ON cu.id = cs.customer_id
       LEFT JOIN pets p ON p.id = cs.pet_id
      WHERE ${OPEN_CASE_SQL}
      ORDER BY cs.created_at DESC LIMIT 500`,
  ).catch(() => []);
  const oddDest = destRows.filter((r) => r.template_id === "dst_other" || !r.country_code || !COMMON_DEST.has(String(r.country_code).toUpperCase()))
    .map((r) => ({ ...r, reason: r.template_id === "dst_other" || !r.country_code ? "Nước khác / chưa rõ nước" : "Nước ít gặp, kiểm tra lại" }));
  const exportToVn = destRows.filter((r) => (r.case_kind || "export") === "export" && String(r.country_code || "").toUpperCase() === "VN");

  const oddPets = await all<{ id: string; name: string | null; species: string | null; customer_name: string | null; customer_id: string | null }>(
    db,
    `SELECT p.id, p.name, p.species, cu.full_name AS customer_name, cu.id AS customer_id
       FROM pets p
       LEFT JOIN pet_owners po ON po.pet_id = p.id AND po.is_primary = 1
       LEFT JOIN customers cu ON cu.id = po.customer_id
      WHERE TRIM(IFNULL(p.name, '')) = ''
         OR LOWER(p.name) LIKE '%không biết%' OR LOWER(p.name) LIKE '%khong biet%'
         OR LOWER(p.name) LIKE '%chưa có%' OR LOWER(p.name) LIKE '%chua co%'
         OR LOWER(p.name) LIKE '%chưa rõ%' OR LOWER(p.name) LIKE '%chua ro%'
         OR LOWER(p.name) LIKE '%chưa đặt%' OR LOWER(p.name) IN ('pet', 'bé', 'be', 'chó', 'mèo', 'cho', 'meo', '?', '-')
      ORDER BY p.updated_at DESC LIMIT 100`,
  ).catch(() => []);

  // v1.52: ca nên gộp: cùng ba mẹ, cùng ngày bay (hoặc cùng chưa có ngày), cùng điểm đến, đang mở, mỗi ca 1 phần bé.
  type MergeRow = { id: string; case_number: string; customer_id: string; customer_name: string | null; travel_date: string | null;
    destination_template_id: string | null; country_name: string | null; current_stage: string; pet_names: string | null; created_at: string;
    has_money: number };
  const mergeRows: MergeRow[] = await all<{ id: string; case_number: string; customer_id: string; customer_name: string | null; travel_date: string | null;
    destination_template_id: string | null; country_name: string | null; current_stage: string; pet_names: string | null; created_at: string;
    has_money: number }>(
    db,
    `SELECT cs.id, cs.case_number, cs.customer_id, cu.full_name AS customer_name, cs.travel_date, cs.destination_template_id, dt.country_name,
            cs.current_stage, cs.created_at,
            (SELECT GROUP_CONCAT(p.name, ', ') FROM case_pets cp JOIN pets p ON p.id = cp.pet_id WHERE cp.case_id = cs.id AND cp.removed_at IS NULL) AS pet_names,
            (CASE WHEN EXISTS (SELECT 1 FROM payments pm WHERE pm.case_id = cs.id) OR EXISTS (SELECT 1 FROM commissions cm WHERE cm.case_id = cs.id) THEN 1 ELSE 0 END) AS has_money
       FROM cases cs
       LEFT JOIN customers cu ON cu.id = cs.customer_id
       LEFT JOIN destination_templates dt ON dt.id = cs.destination_template_id
      WHERE ${OPEN_CASE_SQL}
      ORDER BY cs.created_at`,
  ).catch(() => [] as MergeRow[]);
  const mergeMap = new Map<string, MergeRow[]>();
  for (const r of mergeRows) {
    const k = `${r.customer_id}|${String(r.travel_date || "").slice(0, 10)}`;
    if (!mergeMap.has(k)) mergeMap.set(k, []);
    mergeMap.get(k)!.push(r);
  }
  const STAGE_ORDER = ["lead", "consult_quote", "deposit", "documents", "operation", "flight", "complete"];
  // Khác nước đến thật (bỏ qua "Nước khác" / trống) thì không gợi ý gộp.
  const realDest = (r: MergeRow) => (r.destination_template_id && r.destination_template_id !== "dst_other" ? r.destination_template_id : "");
  const mergeGroups = [...mergeMap.values()].filter((g) => g.length > 1 && new Set(g.map(realDest).filter(Boolean)).size <= 1).map((g) => {
    // Ca giữ lại: ca ở bước xa nhất, rồi ca tạo sớm nhất.
    const target = [...g].sort((a, b) => STAGE_ORDER.indexOf(b.current_stage) - STAGE_ORDER.indexOf(a.current_stage) || a.created_at.localeCompare(b.created_at))[0];
    return {
      customer_id: g[0].customer_id, customer_name: g[0].customer_name, travel_date: g[0].travel_date,
      country_name: (g.find((r) => realDest(r)) || g[0]).country_name,
      target_id: target.id,
      cases: g.map((r) => ({ id: r.id, case_number: r.case_number, stage: r.current_stage, stage_label: STAGE_VI[r.current_stage] || r.current_stage, pet_names: r.pet_names, has_money: Number(r.has_money) === 1 })),
    };
  });

  return c.json({
    ok: true,
    data: {
      merge_groups: mergeGroups,
      duplicate_open_cases: dupPets.map((r) => ({
        ...r,
        cases: String(r.cases || "").split(",").filter(Boolean).map((s) => {
          const [id, case_number, stage] = s.split("|");
          return { id, case_number, stage, stage_label: STAGE_VI[stage] || stage };
        }),
      })),
      odd_destinations: oddDest.map((r) => ({ ...r, stage_label: STAGE_VI[r.current_stage] || r.current_stage })),
      export_to_vn: exportToVn.map((r) => ({ ...r, stage_label: STAGE_VI[r.current_stage] || r.current_stage })),
      odd_pet_names: oddPets,
    },
  });
});

/** v1.52: đổi mã ca kiểu cũ (PV-...) sang HSYYMMDD-XXYZZZ. GET = xem trước, POST = áp dụng. Mã cũ lưu lại để vẫn tìm được. */
admin.get("/renumber-cases", requireRole("admin"), async (c) => {
  const list = await renumberLegacyCases(c.env.DB, null, true);
  return c.json({ ok: true, data: { count: list.length, items: list.slice(0, 500) } });
});
admin.post("/renumber-cases", requireRole("admin"), async (c) => {
  const user = c.get("user");
  const list = await renumberLegacyCases(c.env.DB, user.id, false);
  await writeAudit(c.env.DB, {
    user, action: "update", entityType: "case", entityId: "renumber",
    summary: `Đổi ${list.length} mã ca sang định dạng HSYYMMDD-XXYZZZ`, after: { count: list.length }, request: c.req.raw,
  });
  return c.json({ ok: true, data: { count: list.length, items: list.slice(0, 500) } });
});
