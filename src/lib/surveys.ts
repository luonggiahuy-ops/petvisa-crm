import { all, first, run } from "./db";
import { addDays } from "./dates";
import { newId, nowIso } from "./ids";
import { DEFAULT_SURVEYS, getSetting, todayVN, type SurveySettings } from "./settings";
import { CASE_NOT_HIDDEN_SQL } from "./case-hidden";

export const SURVEY_STATUS: Record<string, string> = {
  pending: "Chưa gửi",
  sent: "Đã gửi, chờ phản hồi",
  responded: "Ba mẹ đã phản hồi",
  cancelled: "Đã hủy",
};

export const REVIEW_STATUS: Record<string, string> = {
  none: "Chưa có",
  claimed: "Nhân viên báo đã đánh giá, chờ xác minh",
  verified: "Đã xác minh",
  rejected: "Không xác minh được",
};

export function newSurveyToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function insertSurvey(db: D1Database, caseId: string, trigger: "complete" | "after_flight" | "manual", by: string | null): Promise<boolean> {
  const now = nowIso();
  const res = await run(
    db,
    `INSERT OR IGNORE INTO case_surveys (id, case_id, status, trigger, created_by, created_at, updated_at) VALUES (?, ?, 'pending', ?, ?, ?, ?)`,
    newId("srv"), caseId, trigger, by, now, now,
  );
  return (res.meta?.changes ?? 0) > 0;
}

/** Gọi khi hồ sơ chuyển sang Hoàn tất (nếu cài đặt bật theo "complete" hoặc "both"). */
export async function ensureSurveyOnComplete(db: D1Database, caseId: string, by: string | null): Promise<boolean> {
  const cfg = await getSetting<SurveySettings>(db, "surveys", DEFAULT_SURVEYS);
  if (!cfg.enabled || cfg.trigger === "after_flight") return false;
  return insertSurvey(db, caseId, "complete", by);
}

/**
 * Chạy cùng nhắc việc hằng ngày: tạo khảo sát cho hồ sơ đã bay đủ N ngày (after_flight / both)
 * và hồ sơ Hoàn tất chưa có khảo sát (complete / both). Chỉ xét hồ sơ 90 ngày gần đây để không tạo cho dữ liệu cũ.
 */
export async function ensureSurveys(db: D1Database, today = todayVN()): Promise<number> {
  const cfg = await getSetting<SurveySettings>(db, "surveys", DEFAULT_SURVEYS);
  if (!cfg.enabled) return 0;
  let created = 0;
  const since = addDays(today, -90);
  if (cfg.trigger === "complete" || cfg.trigger === "both") {
    const rows = await all<{ id: string }>(
      db,
      `SELECT cs.id FROM cases cs WHERE cs.current_stage = 'complete' AND IFNULL(cs.is_cancelled, 0) = 0 AND cs.archived_at IS NULL AND ${CASE_NOT_HIDDEN_SQL}
         AND substr(IFNULL(cs.closed_at, cs.updated_at), 1, 10) >= ?
         AND NOT EXISTS (SELECT 1 FROM case_surveys s WHERE s.case_id = cs.id)`,
      since,
    );
    for (const r of rows) if (await insertSurvey(db, r.id, "complete", null)) created++;
  }
  if (cfg.trigger === "after_flight" || cfg.trigger === "both") {
    const cutoff = addDays(today, -Math.max(0, Math.round(cfg.days_after_flight || 0)));
    const rows = await all<{ id: string }>(
      db,
      `SELECT cs.id FROM cases cs WHERE cs.current_stage IN ('flight', 'complete') AND IFNULL(cs.is_cancelled, 0) = 0 AND cs.archived_at IS NULL AND ${CASE_NOT_HIDDEN_SQL}
         AND cs.travel_date IS NOT NULL AND substr(cs.travel_date, 1, 10) <= ? AND substr(cs.travel_date, 1, 10) >= ?
         AND NOT EXISTS (SELECT 1 FROM case_surveys s WHERE s.case_id = cs.id)`,
      cutoff, since,
    );
    for (const r of rows) if (await insertSurvey(db, r.id, "after_flight", null)) created++;
  }
  return created;
}

/** Thống kê nhanh cho trang Quản trị > Khảo sát. */
export async function surveyStats(db: D1Database) {
  const row = await first<Record<string, number | null>>(
    db,
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending,
            SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END) AS sent,
            SUM(CASE WHEN status = 'responded' THEN 1 ELSE 0 END) AS responded,
            AVG(rating) AS avg_rating,
            SUM(CASE WHEN nps >= 9 THEN 1 ELSE 0 END) AS promoters,
            SUM(CASE WHEN nps <= 6 THEN 1 ELSE 0 END) AS detractors,
            SUM(CASE WHEN nps IS NOT NULL THEN 1 ELSE 0 END) AS nps_n,
            SUM(CASE WHEN review_status = 'claimed' THEN 1 ELSE 0 END) AS review_claimed,
            SUM(CASE WHEN review_status = 'verified' THEN 1 ELSE 0 END) AS review_verified,
            SUM(CASE WHEN review_link_clicked_at IS NOT NULL THEN 1 ELSE 0 END) AS review_clicks
     FROM case_surveys WHERE status <> 'cancelled'`,
  );
  const npsN = Number(row?.nps_n || 0);
  const asked = Number(row?.sent || 0) + Number(row?.responded || 0);
  return {
    ...row,
    avg_rating: row?.avg_rating != null ? Math.round(Number(row.avg_rating) * 10) / 10 : null,
    nps: npsN ? Math.round(((Number(row?.promoters || 0) - Number(row?.detractors || 0)) / npsN) * 100) : null,
    response_rate: asked ? Math.round((Number(row?.responded || 0) / asked) * 100) : null,
  };
}
