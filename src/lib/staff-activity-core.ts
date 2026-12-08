// Phần thuần (không import) để chạy được trong bài kiểm tra Node.
/** Khoảng cách tối đa giữa hai nhịp liền nhau còn được tính là đang online (nhịp gửi mỗi 60 giây). */
export const BEAT_MAX_GAP_S = 150;
/** Quay lại sau ít nhất chừng này giây không hoạt động thì tính một lần vào CRM mới. */
export const VISIT_GAP_S = 1800;
/** Nhịp gần nhất trong chừng này giây thì coi là đang online. */
export const ONLINE_WITHIN_S = 180;

export type PingKind = "visit" | "beat";

/**
 * Một câu UPSERT cho mỗi nhịp.
 * - Cộng thời gian online = khoảng cách tới nhịp trước, chỉ khi 1..BEAT_MAX_GAP_S giây (nghỉ lâu không tính).
 * - visit chỉ tăng khi client báo "visit" và đã nghỉ >= VISIT_GAP_S giây (hoặc là lần đầu trong ngày).
 */
export const PING_SQL = `
INSERT INTO staff_activity_daily (user_id, day, first_seen, last_seen, online_seconds, visits)
VALUES (?1, ?2, ?3, ?3, 0, ?4)
ON CONFLICT(user_id, day) DO UPDATE SET
  online_seconds = staff_activity_daily.online_seconds + CASE
    WHEN (CAST(strftime('%s', excluded.last_seen) AS INTEGER) - CAST(strftime('%s', staff_activity_daily.last_seen) AS INTEGER)) BETWEEN 1 AND ?5
    THEN (CAST(strftime('%s', excluded.last_seen) AS INTEGER) - CAST(strftime('%s', staff_activity_daily.last_seen) AS INTEGER))
    ELSE 0 END,
  visits = staff_activity_daily.visits + CASE
    WHEN ?4 = 1 AND (CAST(strftime('%s', excluded.last_seen) AS INTEGER) - CAST(strftime('%s', staff_activity_daily.last_seen) AS INTEGER)) >= ?6
    THEN 1 ELSE 0 END,
  last_seen = CASE WHEN excluded.last_seen > staff_activity_daily.last_seen THEN excluded.last_seen ELSE staff_activity_daily.last_seen END`;

/** Thứ Hai của tuần chứa ngày `day` (YYYY-MM-DD). */
export function weekStart(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const t = Date.UTC(y, m - 1, d);
  const dow = (new Date(t).getUTCDay() + 6) % 7; // Thứ Hai = 0
  return new Date(t - dow * 86400e3).toISOString().slice(0, 10);
}

export function addDay(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d) + n * 86400e3).toISOString().slice(0, 10);
}

