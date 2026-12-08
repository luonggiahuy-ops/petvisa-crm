import { first, run } from "./db";
import { nowIso } from "./ids";

/** Đọc một khóa trong app_settings, trộn với mặc định (object) hoặc trả mặc định khi lỗi. */
export async function getSetting<T>(db: D1Database, key: string, fallback: T): Promise<T> {
  const row = await first<{ value_json: string }>(db, "SELECT value_json FROM app_settings WHERE key = ?", key);
  if (!row) return fallback;
  try {
    const v = JSON.parse(row.value_json) as T;
    if (fallback && typeof fallback === "object" && !Array.isArray(fallback) && v && typeof v === "object" && !Array.isArray(v)) {
      return { ...fallback, ...v };
    }
    return v ?? fallback;
  } catch {
    return fallback;
  }
}

export async function putSetting(db: D1Database, key: string, value: unknown, userId: string | null): Promise<void> {
  await run(
    db,
    `INSERT INTO app_settings (key, value_json, updated_by, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    key,
    JSON.stringify(value),
    userId,
    nowIso(),
  );
}

export type ReminderSettings = {
  enabled: boolean;
  email_enabled: boolean;
  email_from: string;
  email_from_name: string;
  quote_followup_days: number;
  flight_window_days: number;
  titer_result_expected_days: number;
  rabies_validity_days: number;
  ticketing_deadline_days: number;
  space_confirm_days: number;
  app_url: string;
};

export const DEFAULT_REMINDERS: ReminderSettings = {
  enabled: true,
  email_enabled: false,
  email_from: "crm@petvisa.vn",
  email_from_name: "Petvisa CRM",
  quote_followup_days: 3,
  flight_window_days: 7,
  titer_result_expected_days: 21,
  rabies_validity_days: 365,
  ticketing_deadline_days: 3,
  space_confirm_days: 14,
  app_url: "https://petvisa-crm-api.petvisa.workers.dev",
};

export type CompanyProfile = {
  brand: string;
  legal_name: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  tax_code: string;
  bank_info: string;
  quote_validity_days: number;
};

export const DEFAULT_COMPANY: CompanyProfile = {
  brand: "Petvisa",
  legal_name: "Pet Visa",
  address: "",
  phone: "",
  email: "",
  website: "petvisa.vn",
  tax_code: "",
  bank_info: "",
  quote_validity_days: 14,
};

export const DEFAULT_FORBIDDEN = ["an toàn", "đảm bảo", "bảo đảm", "100%"];

export const DEFAULT_DISCLAIMER =
  "Quy tắc chỉ để nhắc việc nội bộ, dựa trên dữ liệu đã nhập. Nhân viên phải kiểm tra lại quy định hiện hành của nước đến, hãng bay và cơ quan thú y trước khi tư vấn hoặc nộp hồ sơ.";

/** Ngày hôm nay theo giờ Việt Nam (UTC+7), dạng YYYY-MM-DD. */
export function todayVN(now = Date.now()): string {
  return new Date(now + 7 * 3600e3).toISOString().slice(0, 10);
}

export type SurveySettings = {
  enabled: boolean;
  /** complete: khi hồ sơ Hoàn tất; after_flight: N ngày sau ngày bay; both: cái nào tới trước. */
  trigger: "complete" | "after_flight" | "both";
  days_after_flight: number;
  google_review_url: string;
  min_rating_for_review: number;
  expires_days: number;
  nps_enabled: boolean;
  remind_after_days: number;
};

export const DEFAULT_SURVEYS: SurveySettings = {
  enabled: true,
  trigger: "complete",
  days_after_flight: 3,
  google_review_url: "",
  min_rating_for_review: 4,
  expires_days: 60,
  nps_enabled: true,
  remind_after_days: 1,
};

export type BackupSettings = {
  enabled: boolean;
  retention_weeks: number;
  rows_per_chunk: number;
  chunks_per_invocation: number;
};

export const DEFAULT_BACKUPS: BackupSettings = {
  enabled: true,
  retention_weeks: 12,
  rows_per_chunk: 500,
  chunks_per_invocation: 6,
};
