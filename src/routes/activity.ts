import { Hono } from "hono";
import type { AppUser } from "../lib/types";
import { activitySummary, isStaffAdmin, recordActivity } from "../lib/staff-activity";
import type { PingKind } from "../lib/staff-activity-core";
import { todayVN } from "../lib/settings";

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };
export const activity = new Hono<AppEnv>();

/** Nhịp hoạt động: mọi người dùng đã đăng nhập gửi được, chỉ ghi cho chính mình. */
activity.post("/ping", async (c) => {
  const user = c.get("user");
  const body = await c.req.json<{ kind?: string }>().catch(() => ({} as { kind?: string }));
  const kind: PingKind = body.kind === "visit" ? "visit" : "beat";
  await recordActivity(c.env.DB, user.id, kind);
  return c.json({ ok: true });
});

/** Tổng hợp theo ngày hoặc tuần: chỉ Admin. */
activity.get("/summary", async (c) => {
  const user = c.get("user");
  if (!isStaffAdmin(user)) return c.json({ ok: false, error: "Chỉ Admin được xem hoạt động nhân viên" }, 403);
  const mode = c.req.query("mode") === "week" ? "week" : "day";
  const q = c.req.query("date") || "";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : todayVN();
  return c.json({ ok: true, data: await activitySummary(c.env.DB, mode, date) });
});
