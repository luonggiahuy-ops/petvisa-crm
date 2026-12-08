-- Petvisa CRM v1.9 (0016): nhân viên tự đăng ký tài khoản (email bất kỳ qua Access OTP), Admin duyệt.
-- Chỉ THÊM cột / chỉ mục. User cũ mặc định signup_status = 'approved' nên vẫn dùng bình thường.
ALTER TABLE users ADD COLUMN signup_status TEXT NOT NULL DEFAULT 'approved'
  CHECK (signup_status IN ('approved', 'pending', 'rejected'));
ALTER TABLE users ADD COLUMN phone TEXT;
ALTER TABLE users ADD COLUMN requested_role TEXT;
ALTER TABLE users ADD COLUMN signup_note TEXT;
ALTER TABLE users ADD COLUMN signup_at TEXT;
ALTER TABLE users ADD COLUMN signup_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN reviewed_by TEXT REFERENCES users(id);
ALTER TABLE users ADD COLUMN reviewed_at TEXT;
ALTER TABLE users ADD COLUMN review_reason TEXT;
-- Email phụ: một nhân viên đăng nhập được bằng email công ty hoặc email cá nhân.
ALTER TABLE users ADD COLUMN alt_email TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_alt_email_lower ON users (lower(alt_email)) WHERE alt_email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_users_signup_status ON users (signup_status);
