import { Hono } from "hono";
import { sendPushToUser } from "../lib/notify";
import type { AppUser } from "../lib/types";
import { first, run } from "../lib/db";
import { newId, nowIso } from "../lib/ids";
import { vapidConfigured, vapidPublicKey } from "../lib/web-push";

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };
export const push = new Hono<AppEnv>();

function validEndpoint(s: string): boolean {
  try {
    const u = new URL(s);
    return u.protocol === "https:" && s.length < 2000;
  } catch {
    return false;
  }
}

push.get("/config", (c) => {
  return c.json({
    ok: true,
    data: {
      configured: vapidConfigured(c.env),
      public_key: vapidPublicKey(c.env),
    },
  });
});

push.get("/status", async (c) => {
  const user = c.get("user");
  const n = await first<{ n: number }>(c.env.DB, "SELECT COUNT(*) AS n FROM push_subscriptions WHERE user_id = ?", user.id);
  return c.json({ ok: true, data: { subscriptions: Number(n?.n || 0), configured: vapidConfigured(c.env) } });
});

push.post("/subscribe", async (c) => {
  if (!vapidConfigured(c.env)) {
    return c.json({ ok: false, error: "Thông báo đẩy chưa được cấu hình trên máy chủ" }, 503);
  }
  const user = c.get("user");
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const endpoint = String(body.endpoint || "").trim();
  const keys = (body.keys || {}) as Record<string, unknown>;
  const p256dh = String(keys.p256dh || body.p256dh || "").trim();
  const auth = String(keys.auth || body.auth || "").trim();
  if (!validEndpoint(endpoint) || !p256dh || !auth) {
    return c.json({ ok: false, error: "Thiếu endpoint hoặc khóa đăng ký thông báo" }, 400);
  }
  const now = nowIso();
  const exp = body.expirationTime != null ? String(body.expirationTime) : null;
  const ua = String(body.user_agent || c.req.header("user-agent") || "").slice(0, 400);
  const existing = await first<{ id: string; user_id: string }>(c.env.DB, "SELECT id, user_id FROM push_subscriptions WHERE endpoint = ?", endpoint);
  if (existing) {
    await run(
      c.env.DB,
      `UPDATE push_subscriptions SET user_id = ?, p256dh = ?, auth = ?, user_agent = ?, expiration_time = ?, updated_at = ?, last_error = NULL
       WHERE id = ?`,
      user.id, p256dh, auth, ua, exp, now, existing.id,
    );
    return c.json({ ok: true, data: { id: existing.id, updated: true } });
  }
  const id = newId("psh");
  await run(
    c.env.DB,
    `INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, user_agent, expiration_time, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, user.id, endpoint, p256dh, auth, ua, exp, now, now,
  );
  return c.json({ ok: true, data: { id, updated: false } }, 201);
});

push.post("/unsubscribe", async (c) => {
  const user = c.get("user");
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const endpoint = String(body.endpoint || "").trim();
  if (!endpoint) return c.json({ ok: false, error: "Thiếu endpoint" }, 400);
  const res = await run(c.env.DB, "DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?", user.id, endpoint);
  return c.json({ ok: true, data: { removed: res.meta?.changes ?? 0 } });
});

/* v1.72: gửi thử 1 thông báo về chính máy mình để kiểm tra */
push.post("/test", async (c) => {
  const user = c.get("user");
  if (!vapidConfigured(c.env)) return c.json({ ok: false, error: "Máy chủ chưa cấu hình thông báo đẩy" }, 503);
  const r = await sendPushToUser(c.env, user.id, { title: "Petvisa CRM", body: "🔔 Thông báo thử: điện thoại này đã nhận được tin nhắn & Buzz.", url: "/#today", tag: "push-test" });
  return c.json({ ok: true, data: r });
});
