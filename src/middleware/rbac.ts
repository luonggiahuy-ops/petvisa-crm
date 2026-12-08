import type { MiddlewareHandler } from "hono";
import type { AppUser, Role } from "../lib/types";
import { hasPerm } from "../lib/permissions";

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };

export function requireRole(...roles: Role[]): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const user = c.get("user");
    if (!user) {
      return c.json({ ok: false, error: "Chưa đăng nhập" }, 401);
    }
    if (user.role === "admin" || roles.includes(user.role)) {
      await next();
      return;
    }
    return c.json({ ok: false, error: "Không đủ quyền để thực hiện thao tác này" }, 403);
  };
}

/** Cần ít nhất một trong các quyền (đọc từ ma trận role_permissions, nạp một lần mỗi request). */
export function requirePerm(...keys: string[]): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const user = c.get("user");
    if (!user) return c.json({ ok: false, error: "Chưa đăng nhập" }, 401);
    if (keys.some((k) => hasPerm(user, k))) {
      await next();
      return;
    }
    return c.json({ ok: false, error: "Không đủ quyền để thực hiện thao tác này" }, 403);
  };
}

export const requireWrite = requirePerm("records.edit");
export const requireFinance = requirePerm("commissions.manage");

export function canWrite(user: AppUser): boolean {
  return hasPerm(user, "records.edit");
}

export function isAccountant(user: AppUser): boolean {
  return user.role === "accountant" || Number(user.is_accountant) === 1;
}

export function canSeeAllCommissions(user: AppUser): boolean {
  return hasPerm(user, "commissions.view_all");
}

export function canSeeOwnCommissions(user: AppUser): boolean {
  return hasPerm(user, "commissions.view_own") || hasPerm(user, "commissions.view_all");
}

export function canSeeClinicCk(user: AppUser): boolean {
  return hasPerm(user, "commissions.clinic_ck");
}

export function assertRole(user: AppUser, ...roles: Role[]): void {
  if (user.role === "admin") return;
  if (!roles.includes(user.role)) {
    const err = new Error("Không đủ quyền để thực hiện thao tác này");
    (err as Error & { status: number }).status = 403;
    throw err;
  }
}
