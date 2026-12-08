import { all, run } from "./db";
import { nowIso } from "./ids";
import { todayVN } from "./settings";
import type { AppUser } from "./types";
import { BEAT_MAX_GAP_S, VISIT_GAP_S, ONLINE_WITHIN_S, PING_SQL, weekStart, addDay, type PingKind } from "./staff-activity-core";

/** Chỉ Admin (kể cả Admin có thêm cờ kế toán) được xem màn Hoạt động nhân viên. */
export function isStaffAdmin(user: AppUser): boolean {
  return user.role === "admin" || user.base_role === "admin";
}

export async function recordActivity(db: D1Database, userId: string, kind: PingKind, nowMs = Date.now()): Promise<void> {
  const ts = new Date(nowMs).toISOString().replace(/\.\d{3}Z$/, "Z");
  await run(db, PING_SQL, userId, todayVN(nowMs), ts, kind === "visit" ? 1 : 0, BEAT_MAX_GAP_S, VISIT_GAP_S);
}

export type ActivityRow = { user_id: string; day: string; first_seen: string; last_seen: string; online_seconds: number; visits: number };

export async function activitySummary(db: D1Database, mode: "day" | "week", date: string) {
  const from = mode === "week" ? weekStart(date) : date;
  const to = mode === "week" ? addDay(from, 6) : date;
  const days: string[] = [];
  for (let d = from; d <= to; d = addDay(d, 1)) days.push(d);

  const users = await all<{ id: string; full_name: string; email: string; role: string }>(
    db,
    `SELECT id, full_name, email, CASE WHEN IFNULL(is_accountant, 0) = 1 THEN 'accountant' ELSE role END AS role
     FROM users
     WHERE is_active = 1 AND IFNULL(user_kind, 'internal') = 'internal' AND lower(email) NOT LIKE '%@petvisa.internal'
     ORDER BY full_name`,
  );
  const rows = await all<ActivityRow>(
    db,
    "SELECT user_id, day, first_seen, last_seen, online_seconds, visits FROM staff_activity_daily WHERE day >= ? AND day <= ? ORDER BY day",
    from,
    to,
  );
  const lastAny = await all<{ user_id: string; last_seen: string }>(
    db,
    "SELECT user_id, MAX(last_seen) AS last_seen FROM staff_activity_daily GROUP BY user_id",
  );
  const lastMap = new Map(lastAny.map((r) => [r.user_id, r.last_seen]));
  const nowS = Math.floor(Date.now() / 1000);

  const out = users.map((u) => {
    const mine = rows.filter((r) => r.user_id === u.id);
    const perDay = days.map((day) => {
      const r = mine.find((x) => x.day === day);
      return { day, online_seconds: r ? Number(r.online_seconds) : 0, visits: r ? Number(r.visits) : 0, first_seen: r?.first_seen ?? null, last_seen: r?.last_seen ?? null };
    });
    const active = mine.filter((r) => Boolean(r.first_seen));
    const lastSeenAny = lastMap.get(u.id) ?? null;
    const lastTs = lastSeenAny ? Math.floor(Date.parse(lastSeenAny) / 1000) : 0;
    return {
      user_id: u.id,
      name: u.full_name,
      email: u.email,
      role: u.role,
      first_seen: mine.length ? mine.map((r) => r.first_seen).sort()[0] : null,
      last_seen: mine.length ? mine.map((r) => r.last_seen).sort().slice(-1)[0] : null,
      online_seconds: mine.reduce((a, r) => a + Number(r.online_seconds), 0),
      visits: mine.reduce((a, r) => a + Number(r.visits), 0),
      active_days: active.length,
      last_active_any: lastSeenAny,
      online_now: lastTs > 0 && nowS - lastTs <= ONLINE_WITHIN_S,
      days: perDay,
    };
  });
  return { mode, date, from, to, days, now: nowIso(), users: out };
}
