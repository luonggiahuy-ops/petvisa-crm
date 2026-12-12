-- Petvisa CRM v1.71 (0039): danh bạ đối tác / người giới thiệu (không cần tài khoản đăng nhập).
-- Chỉ THÊM bảng + 1 cột liên kết ở khách, không đụng dữ liệu cũ.
CREATE TABLE IF NOT EXISTS partners (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL DEFAULT 'referrer',
  name TEXT NOT NULL,
  company TEXT,
  phone TEXT,
  zalo TEXT,
  email TEXT,
  address TEXT,
  notes TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_partners_kind ON partners(kind, is_active);
ALTER TABLE customers ADD COLUMN referrer_partner_id TEXT;
CREATE INDEX IF NOT EXISTS idx_customers_referrer ON customers(referrer_partner_id);
