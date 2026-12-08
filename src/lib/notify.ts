/** Tạo thông báo trong hộp thư và gửi Web Push (nếu nhân viên đã bật trên máy). */

import { all, first, run } from "./db";
import { newId, nowIso } from "./ids";
import { sendWebPush, vapidConfigured, type PushPayload, type PushSubscriptionRow } from "./web-push";
import { TALLY_NEW_CUSTOMER_KIND, tallyNewCustomerCopy, tallyNewCustomerDedupe, notificationUrl } from "./notify-core";
export { TALLY_NEW_CUSTOMER_KIND, tallyNewCustomerCopy, tallyNewCustomerDedupe, notificationUrl } from "./notify-core";

export const TEAM_ROLES = ["admin", "sales", "document_staff", "operation", "accountant"] as const;

export type NotifyInput = {
  userId: string;
  kind: string;
  severity?: "info" | "warn" | "danger";
  title: string;
  body?: string | null;
  caseId?: string | null;
  ticketId?: string | null;
  customerId?: string | null;
  dedupeKey: string;
  dueDate?: string | null;
};

/** Admin và Sales đang hoạt động (không gồm đối tác). */
export async function listSalesAndAdminIds(db: D1Database): Promise<string[]> {
  const rows = await all<{ id: string }>(
    db,
    `SELECT id FROM users
     WHERE is_active = 1
       AND IFNULL(signup_status, 'approved') = 'approved'
       AND role IN ('admin', 'sales')
       AND IFNULL(user_kind, 'internal') <> 'partner'`,
  );
  return rows.map((r) => r.id);
}

export async function listTeamStaffIds(db: D1Database): Promise<string[]> {
  const rows = await all<{ id: string }>(
    db,
    `SELECT id FROM users
     WHERE is_active = 1
       AND IFNULL(signup_status, 'approved') = 'approved'
       AND (role IN ('admin','sales','document_staff','operation','accountant') OR IFNULL(is_accountant, 0) = 1)
       AND IFNULL(user_kind, 'internal') <> 'partner'`,
  );
  return rows.map((r) => r.id);
}

export async function sendPushToUser(env: Env, userId: string, payload: PushPayload): Promise<{ sent: number; removed: number }> {
  const result = { sent: 0, removed: 0 };
  if (!vapidConfigured(env)) return result;
  const subs = await all<PushSubscriptionRow & { id: string }>(
    env.DB,
    "SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?",
    userId,
  );
  const now = nowIso();
  for (const sub of subs) {
    try {
      const r = await sendWebPush(env, sub, payload);
      if (r.gone) {
        await run(env.DB, "DELETE FROM push_subscriptions WHERE id = ?", sub.id);
        result.removed++;
        continue;
      }
      if (r.ok) {
        await run(env.DB, "UPDATE push_subscriptions SET last_success_at = ?, last_error = NULL, updated_at = ? WHERE id = ?", now, now, sub.id);
        result.sent++;
      } else {
        await run(env.DB, "UPDATE push_subscriptions SET last_error = ?, updated_at = ? WHERE id = ?", (r.error || `HTTP ${r.status}`).slice(0, 300), now, sub.id);
      }
    } catch (err) {
      await run(env.DB, "UPDATE push_subscriptions SET last_error = ?, updated_at = ? WHERE id = ?", String((err as Error).message || err).slice(0, 300), now, sub.id);
    }
  }
  return result;
}

export async function notifyUser(env: Env, input: NotifyInput, opts?: { push?: boolean; once?: boolean }): Promise<{ id: string; created: boolean; reopened: boolean }> {
  const db = env.DB;
  const now = nowIso();
  const severity = input.severity || "info";
  const ex = await first<{ id: string; resolved_at: string | null }>(
    db,
    "SELECT id, resolved_at FROM notifications WHERE user_id = ? AND dedupe_key = ?",
    input.userId,
    input.dedupeKey,
  );
  if (!ex) {
    const id = newId("ntf");
    await run(
      db,
      `INSERT INTO notifications (id, user_id, kind, severity, case_id, ticket_id, customer_id, dedupe_key, title, body, due_date,
         first_seen_at, last_seen_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, input.userId, input.kind, severity, input.caseId || null, input.ticketId || null, input.customerId || null, input.dedupeKey,
      input.title, input.body ?? null, input.dueDate ?? null, now, now, now, now,
    );
    if (opts?.push !== false) {
      await sendPushToUser(env, input.userId, {
        title: input.title,
        body: input.body || "",
        url: notificationUrl(input),
        tag: input.dedupeKey,
      });
    }
    return { id, created: true, reopened: false };
  }
  if (opts?.once) return { id: ex.id, created: false, reopened: false };
  const reopened = Boolean(ex.resolved_at);
  await run(
    db,
    `UPDATE notifications SET kind = ?, severity = ?, case_id = ?, ticket_id = ?, customer_id = ?, title = ?, body = ?, due_date = ?,
       last_seen_at = ?, read_at = CASE WHEN ? THEN NULL ELSE read_at END, resolved_at = NULL, updated_at = ?
     WHERE id = ?`,
    input.kind, severity, input.caseId || null, input.ticketId || null, input.customerId || null, input.title, input.body ?? null, input.dueDate ?? null,
    now, reopened ? 1 : 0, now, ex.id,
  );
  if (reopened && opts?.push !== false) {
    await sendPushToUser(env, input.userId, {
      title: input.title,
      body: input.body || "",
      url: notificationUrl(input),
      tag: input.dedupeKey,
    });
  }
  return { id: ex.id, created: false, reopened };
}

export async function notifyUsers(env: Env, userIds: string[], input: Omit<NotifyInput, "userId">, opts?: { push?: boolean; once?: boolean }): Promise<number> {
  const unique = [...new Set(userIds.filter(Boolean))];
  let n = 0;
  for (const userId of unique) {
    const r = await notifyUser(env, { ...input, userId }, opts);
    if (r.created || r.reopened) n++;
  }
  return n;
}

export async function resolveByDedupePrefix(db: D1Database, prefix: string): Promise<number> {
  const now = nowIso();
  const res = await run(
    db,
    "UPDATE notifications SET resolved_at = ?, updated_at = ? WHERE resolved_at IS NULL AND dedupe_key LIKE ?",
    now, now, `${prefix}%`,
  );
  return res.meta?.changes ?? 0;
}

/** Gửi push cho thông báo nhắc việc vừa tạo / mở lại (cùng nội dung đã ghi). */
export async function pushForNotification(env: Env, userId: string, title: string, body: string | null, caseId: string | null, ticketId: string | null, tag: string): Promise<void> {
  await sendPushToUser(env, userId, {
    title,
    body: body || "",
    url: notificationUrl({ caseId, ticketId }),
    tag,
  });
}

/** Thông báo (và push nếu đã bật) cho Admin/Sales khi Tally tạo khách mới. Lỗi không được lan ra webhook. */
export async function notifyNewTallyCustomer(
  env: Env,
  info: { submissionId: string; customerId: string; name: string; phone?: string | null },
): Promise<{ recipients: number; created: number }> {
  const empty = { recipients: 0, created: 0 };
  try {
    if (!info.customerId || !info.submissionId) return empty;
    const ids = await listSalesAndAdminIds(env.DB);
    const copy = tallyNewCustomerCopy(info.name, info.phone);
    const created = await notifyUsers(
      env,
      ids,
      {
        kind: TALLY_NEW_CUSTOMER_KIND,
        severity: "info",
        title: copy.title,
        body: copy.body,
        customerId: info.customerId,
        dedupeKey: tallyNewCustomerDedupe(info.submissionId),
      },
      { once: true, push: true },
    );
    return { recipients: ids.length, created };
  } catch (err) {
    console.error("notifyNewTallyCustomer", (err as Error).message || err);
    return empty;
  }
}
