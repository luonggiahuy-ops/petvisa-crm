-- Đợt 3: đăng ký Web Push theo từng nhân viên / từng thiết bị.
-- Không có dữ liệu mẫu.

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  endpoint TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  expiration_time TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_success_at TEXT,
  last_error TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_push_sub_endpoint ON push_subscriptions (endpoint);
CREATE INDEX IF NOT EXISTS idx_push_sub_user ON push_subscriptions (user_id);
