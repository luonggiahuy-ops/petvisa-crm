interface Env {
  DB: D1Database;
  FILES: R2Bucket;
  ASSETS?: Fetcher;
  TEAM_DOMAIN: string;
  POLICY_AUD: string;
  DEV_BYPASS_AUTH: string;
  /** Secret ký webhook Tally (wrangler secret put TALLY_SIGNING_SECRET). */
  TALLY_SIGNING_SECRET?: string;
  /** Secret ký webhook Tally thứ hai (nếu mỗi form Tally dùng secret riêng). */
  TALLY_SIGNING_SECRET_2?: string;
  /** Nhiều secret, phân tách bằng dấu phẩy (không log giá trị). */
  TALLY_SIGNING_SECRETS?: string;
  /** Cloudflare Email Sending (send_email binding). Chưa bật: domain gửi phải nằm trong cùng tài khoản Cloudflare. */
  EMAIL?: SendEmail;
  /** Khóa công khai VAPID (Web Push). */
  VAPID_PUBLIC_KEY?: string;
  /** Khóa bí mật VAPID — wrangler secret / .dev.vars, không đưa vào mã nguồn. */
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
  /** Microsoft Graph (OneDrive tài liệu ca): tenant, client, OneDrive của ai, thư mục gốc. */
  MS_TENANT_ID?: string;
  MS_CLIENT_ID?: string;
  /** Secret ứng dụng Azure — wrangler secret put MS_CLIENT_SECRET / .dev.vars, không log giá trị. */
  MS_CLIENT_SECRET?: string;
  MS_DRIVE_USER?: string;
  /** Thư mục gốc chứa thư mục ca, mặc định "Petvisa CRM/Ca". */
  MS_ROOT_PATH?: string;
}
