import { Hono } from "hono";
import { all, first, run } from "../lib/db";
import { newId, nowIso } from "../lib/ids";
import { writeAudit } from "../lib/audit";
import { resolveEmail } from "../middleware/auth";
import { requirePerm } from "../middleware/rbac";
import type { AppUser } from "../lib/types";

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };

/** Vai trò nhân viên được tự chọn khi đăng ký (Admin chọn role thật khi duyệt). */
export const SIGNUP_ROLES = ["sales", "document_staff", "operation"] as const;
const RESUBMIT_SECONDS = 60;
const MAX_ATTEMPTS = 10;
const MAX_PENDING = 50;

type Row = {
  id: string; email: string; full_name: string; is_active: number; signup_status: string;
  phone: string | null; requested_role: string | null; signup_note: string | null; signup_at: string | null; signup_attempts: number;
};

async function findByEmail(db: D1Database, email: string): Promise<Row | null> {
  return first<Row>(
    db,
    `SELECT id, email, full_name, is_active, IFNULL(signup_status, 'approved') AS signup_status, phone, requested_role, signup_note, signup_at,
            IFNULL(signup_attempts, 0) AS signup_attempts
     FROM users WHERE lower(email) = lower(?) OR lower(IFNULL(alt_email, '')) = lower(?)
     ORDER BY CASE WHEN lower(email) = lower(?) THEN 0 ELSE 1 END LIMIT 1`,
    email, email, email,
  );
}

function stateOf(r: Row | null): "none" | "pending" | "rejected" | "disabled" | "active" {
  if (!r) return "none";
  if (r.signup_status === "pending") return "pending";
  if (r.signup_status === "rejected") return "rejected";
  return Number(r.is_active) === 1 ? "active" : "disabled";
}

/* Đi qua accessAuth nhưng KHÔNG cần user đã duyệt: email lấy lại từ Access JWT (hoặc X-Dev-Email khi dev). */
export const signup = new Hono<AppEnv>();

signup.get("/", async (c) => {
  const email = await resolveEmail(c.env, c.req.raw).catch(() => null);
  if (!email) return c.json({ ok: false, error: "Chưa đăng nhập" }, 401);
  const r = await findByEmail(c.env.DB, email);
  const state = stateOf(r);
  return c.json({
    ok: true,
    data: {
      email,
      state,
      request: r && state === "pending" ? { full_name: r.full_name, phone: r.phone, requested_role: r.requested_role, note: r.signup_note, signup_at: r.signup_at } : null,
    },
  });
});

signup.post("/", async (c) => {
  const email = await resolveEmail(c.env, c.req.raw).catch(() => null);
  if (!email) return c.json({ ok: false, error: "Chưa đăng nhập" }, 401);
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const fullName = String(body.full_name || "").trim().slice(0, 120);
  const phone = String(body.phone || "").trim().slice(0, 30);
  const requestedRole = String(body.requested_role || "");
  const note = String(body.note || "").trim().slice(0, 500) || null;
  if (fullName.length < 2) return c.json({ ok: false, error: "Nhập họ tên" }, 400);
  if (!/^[0-9+().\s-]{8,20}$/.test(phone) || phone.replace(/\D/g, "").length < 8) return c.json({ ok: false, error: "Số điện thoại chưa đúng" }, 400);
  if (!(SIGNUP_ROLES as readonly string[]).includes(requestedRole)) return c.json({ ok: false, error: "Chọn vai trò: Sales, Giấy tờ hoặc Operation" }, 400);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return c.json({ ok: false, error: "Email đăng nhập không hợp lệ" }, 400);

  const now = nowIso();
  const existing = await findByEmail(c.env.DB, email);
  const state = stateOf(existing);
  if (state === "active") return c.json({ ok: false, code: "already_active", error: "Email này đã có tài khoản. Tải lại trang." }, 409);
  if (state === "disabled") return c.json({ ok: false, code: "account_disabled", error: "Tài khoản đã bị vô hiệu hóa. Liên hệ quản trị." }, 403);
  if (state === "rejected") return c.json({ ok: false, code: "signup_rejected", error: "Yêu cầu đăng ký chưa được duyệt. Liên hệ quản trị." }, 403);
  if (existing && state === "pending") {
    // Chống gửi lặp: một email chỉ có một yêu cầu; sửa lại tối đa MAX_ATTEMPTS lần, cách nhau ít nhất 60 giây.
    const last = existing.signup_at ? Date.parse(existing.signup_at) : 0;
    if (Date.now() - last < RESUBMIT_SECONDS * 1000) return c.json({ ok: false, code: "rate_limited", error: "Vừa gửi xong. Đợi một phút rồi thử lại." }, 429);
    if (Number(existing.signup_attempts) >= MAX_ATTEMPTS) return c.json({ ok: false, code: "rate_limited", error: "Đã gửi quá nhiều lần. Liên hệ quản trị." }, 429);
    await run(
      c.env.DB,
      `UPDATE users SET full_name = ?, phone = ?, requested_role = ?, signup_note = ?, signup_at = ?, signup_attempts = IFNULL(signup_attempts, 0) + 1, updated_at = ? WHERE id = ?`,
      fullName, phone, requestedRole, note, now, now, existing.id,
    );
    await writeAudit(c.env.DB, { user: null, action: "update", entityType: "user", entityId: existing.id, summary: `Cập nhật yêu cầu đăng ký ${email}`, after: { full_name: fullName, phone, requested_role: requestedRole }, request: c.req.raw });
    return c.json({ ok: true, data: { state: "pending", updated: true } });
  }
  const pending = await first<{ n: number }>(c.env.DB, "SELECT COUNT(*) AS n FROM users WHERE signup_status = 'pending'");
  if ((pending?.n ?? 0) >= MAX_PENDING) return c.json({ ok: false, code: "rate_limited", error: "Đang có quá nhiều yêu cầu chờ duyệt. Liên hệ quản trị." }, 429);
  const id = newId("usr");
  // Role tạm là viewer + is_active = 0; Admin chọn role thật khi duyệt.
  await run(
    c.env.DB,
    `INSERT INTO users (id, email, full_name, role, is_active, is_accountant, user_kind, signup_status, phone, requested_role, signup_note, signup_at, signup_attempts, created_at, updated_at)
     VALUES (?, ?, ?, 'viewer', 0, 0, 'internal', 'pending', ?, ?, ?, ?, 1, ?, ?)`,
    id, email.toLowerCase(), fullName, phone, requestedRole, note, now, now, now,
  );
  await writeAudit(c.env.DB, { user: null, action: "create", entityType: "user", entityId: id, summary: `Đăng ký tài khoản mới ${email} (chờ duyệt)`, after: { email, full_name: fullName, phone, requested_role: requestedRole }, request: c.req.raw });
  return c.json({ ok: true, data: { state: "pending" } }, 201);
});

/* ------------------------------------------------------------------ Admin duyệt */
export const signupAdmin = new Hono<AppEnv>();
signupAdmin.use("*", requirePerm("users.manage"));

const REQ_SELECT = `SELECT u.id, u.email, u.full_name AS name, u.phone, u.requested_role, u.signup_note, u.signup_at, IFNULL(u.signup_attempts, 0) AS signup_attempts,
       IFNULL(u.signup_status, 'approved') AS signup_status, u.role AS base_role, IFNULL(u.is_accountant, 0) AS is_accountant,
       u.reviewed_at, u.review_reason, r.full_name AS reviewed_by_name
  FROM users u LEFT JOIN users r ON r.id = u.reviewed_by`;

signupAdmin.get("/", async (c) => {
  const status = c.req.query("status") || "pending";
  const where = status === "all" ? "u.signup_status IN ('pending', 'rejected')" : status === "rejected" ? "u.signup_status = 'rejected'" : "u.signup_status = 'pending'";
  const rows = await all(c.env.DB, `${REQ_SELECT} WHERE ${where} ORDER BY u.signup_at DESC LIMIT 200`);
  return c.json({ ok: true, data: rows });
});

signupAdmin.get("/count", async (c) => {
  const r = await first<{ n: number }>(c.env.DB, "SELECT COUNT(*) AS n FROM users WHERE signup_status = 'pending'");
  return c.json({ ok: true, data: { pending: r?.n ?? 0 } });
});

const APPROVE_ROLES = ["admin", "sales", "document_staff", "operation", "viewer"];

signupAdmin.post("/:id/approve", async (c) => {
  const actor = c.get("user");
  const id = c.req.param("id");
  const body = await c.req.json<{ role?: string; is_accountant?: boolean }>().catch(() => ({} as { role?: string; is_accountant?: boolean }));
  const role = String(body.role || "");
  if (!APPROVE_ROLES.includes(role)) return c.json({ ok: false, error: "Chọn vai trò khi duyệt" }, 400);
  if (role === "admin" && actor.role !== "admin") return c.json({ ok: false, error: "Chỉ Admin cấp được quyền Admin" }, 403);
  const before = await first<Record<string, unknown>>(c.env.DB, `${REQ_SELECT} WHERE u.id = ?`, id);
  if (!before) return c.json({ ok: false, error: "Không tìm thấy yêu cầu" }, 404);
  if (!["pending", "rejected"].includes(String(before.signup_status))) return c.json({ ok: false, error: "Tài khoản này không ở trạng thái chờ duyệt" }, 400);
  const now = nowIso();
  await run(
    c.env.DB,
    `UPDATE users SET role = ?, is_accountant = ?, is_active = 1, signup_status = 'approved', reviewed_by = ?, reviewed_at = ?, review_reason = NULL, updated_at = ? WHERE id = ?`,
    role, body.is_accountant ? 1 : 0, actor.id, now, now, id,
  );
  const after = await first(c.env.DB, `${REQ_SELECT} WHERE u.id = ?`, id);
  await writeAudit(c.env.DB, {
    user: actor, action: "approve", entityType: "user", entityId: id,
    summary: `Duyệt tài khoản ${before.email}: ${role}${body.is_accountant ? " + Kế toán" : ""}${before.requested_role && before.requested_role !== role ? ` (xin ${before.requested_role})` : ""}`,
    before, after, request: c.req.raw,
  });
  return c.json({ ok: true, data: after });
});

signupAdmin.post("/:id/reject", async (c) => {
  const actor = c.get("user");
  const id = c.req.param("id");
  const body = await c.req.json<{ reason?: string }>().catch(() => ({} as { reason?: string }));
  const reason = String(body.reason || "").trim().slice(0, 500);
  if (reason.length < 3) return c.json({ ok: false, error: "Nhập lý do từ chối" }, 400);
  const before = await first<Record<string, unknown>>(c.env.DB, `${REQ_SELECT} WHERE u.id = ?`, id);
  if (!before) return c.json({ ok: false, error: "Không tìm thấy yêu cầu" }, 404);
  if (before.signup_status !== "pending") return c.json({ ok: false, error: "Chỉ từ chối được yêu cầu đang chờ duyệt" }, 400);
  if (id === actor.id) return c.json({ ok: false, error: "Không tự từ chối chính mình" }, 400);
  const now = nowIso();
  await run(
    c.env.DB,
    `UPDATE users SET signup_status = 'rejected', is_active = 0, reviewed_by = ?, reviewed_at = ?, review_reason = ?, updated_at = ? WHERE id = ?`,
    actor.id, now, reason, now, id,
  );
  const after = await first(c.env.DB, `${REQ_SELECT} WHERE u.id = ?`, id);
  await writeAudit(c.env.DB, { user: actor, action: "reject", entityType: "user", entityId: id, summary: `Từ chối đăng ký ${before.email}: ${reason}`, before, after, request: c.req.raw });
  return c.json({ ok: true, data: after });
});
