import type { MiddlewareHandler } from "hono";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { first } from "../lib/db";
import type { AppUser } from "../lib/types";
import { loadPermissions } from "../lib/permissions";

/** Đường dẫn công khai (không qua Access JWT): tự xác thực bằng chữ ký riêng. */
export const PUBLIC_API_PREFIXES = ["/api/integrations/tally/"];

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };

export const accessAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.req.path === "/health") {
    return next();
  }
  if (!c.req.path.startsWith("/api/")) {
    return next();
  }
  if (PUBLIC_API_PREFIXES.some((p) => c.req.path.startsWith(p))) {
    return next();
  }

  let email: string | null = null;
  try {
    email = await resolveEmail(c.env, c.req.raw);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Token không hợp lệ";
    return c.json({ ok: false, error: `Xác thực Access thất bại: ${message}` }, 401);
  }

  if (!email) {
    return c.json({ ok: false, error: "Chưa đăng nhập" }, 401);
  }

  // v1.9: tìm theo email chính hoặc email phụ (alt_email). Ưu tiên khớp email chính.
  const user = await first<AppUser & { signup_status: string }>(
    c.env.DB,
    `SELECT id, email, full_name AS name,
            CASE WHEN IFNULL(is_accountant, 0) = 1 THEN 'accountant' ELSE role END AS role,
            CASE is_active WHEN 1 THEN 'active' ELSE 'disabled' END AS status,
            IFNULL(user_kind, 'internal') AS user_kind,
            partner_org,
            IFNULL(is_accountant, 0) AS is_accountant,
            role AS base_role,
            IFNULL(signup_status, 'approved') AS signup_status
     FROM users WHERE lower(email) = lower(?) OR lower(IFNULL(alt_email, '')) = lower(?)
     ORDER BY CASE WHEN lower(email) = lower(?) THEN 0 ELSE 1 END LIMIT 1`,
    email, email, email,
  );
  // Cổng thật nằm ở Worker (Access sẽ mở cho mọi email qua OTP): chưa có user / chờ duyệt / bị từ chối / bị khóa
  // thì không đọc được bất kỳ API dữ liệu nào. Chỉ /api/signup (đăng ký, xem trạng thái) đi qua.
  if (c.req.path === "/api/signup" || c.req.path.startsWith("/api/signup/")) {
    return next();
  }
  if (!user) {
    return c.json({ ok: false, code: "signup_required", email, error: "Email này chưa có tài khoản CRM. Gửi đăng ký để Admin duyệt." }, 403);
  }
  if (user.signup_status === "pending") {
    return c.json({ ok: false, code: "signup_pending", email, error: "Tài khoản đang chờ Admin duyệt" }, 403);
  }
  if (user.signup_status === "rejected") {
    return c.json({ ok: false, code: "signup_rejected", email, error: "Yêu cầu đăng ký chưa được duyệt. Liên hệ quản trị." }, 403);
  }
  if (user.status !== "active") {
    return c.json({ ok: false, code: "account_disabled", email, error: "Tài khoản đã bị vô hiệu hóa" }, 403);
  }
  delete (user as { signup_status?: string }).signup_status;

  user.permissions = await loadPermissions(c.env.DB, user);
  c.set("user", user);
  await next();
};

export async function resolveEmail(env: Env, request: Request): Promise<string | null> {
  const bypass = (env.DEV_BYPASS_AUTH || "").toLowerCase() === "true";
  if (bypass) {
    return (request.headers.get("X-Dev-Email") || "admin@petvisa.local").trim();
  }

  if (!env.POLICY_AUD || env.POLICY_AUD === "REPLACE_WITH_ACCESS_AUD") {
    return null;
  }
  if (!env.TEAM_DOMAIN) {
    return null;
  }

  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!token) {
    return null;
  }

  const teamDomain = env.TEAM_DOMAIN.replace(/\/$/, "");
  const JWKS = createRemoteJWKSet(new URL(`${teamDomain}/cdn-cgi/access/certs`));
  const { payload } = await jwtVerify(token, JWKS, {
    issuer: teamDomain,
    audience: env.POLICY_AUD,
  });
  return typeof payload.email === "string" ? payload.email : null;
}
