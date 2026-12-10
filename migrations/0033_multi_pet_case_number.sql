-- v1.52: 1 ca nhiều bé (1 báo giá cho cả ca) + mã ca HSYYMMDD-XXYZZZ.
-- Chỉ THÊM / đổi chỉ mục; không xóa cột, không xóa dữ liệu.

-- Bỏ giới hạn 2 bé: trước đây (case_id, role) là duy nhất nên chỉ có 1 bé chính + 1 bé phụ.
-- Giờ mỗi ca vẫn chỉ 1 bé chính, còn bé phụ (role = 'secondary') được nhiều.
DROP INDEX IF EXISTS idx_case_pets_role;
CREATE UNIQUE INDEX IF NOT EXISTS idx_case_pets_primary ON case_pets (case_id) WHERE removed_at IS NULL AND role = 'primary';

-- Lịch sử đổi mã ca: mã cũ vẫn tìm được sau khi đổi sang HS... hoặc khi số bé thay đổi.
CREATE TABLE IF NOT EXISTS case_number_history (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES cases(id),
  old_number TEXT NOT NULL,
  new_number TEXT NOT NULL,
  reason TEXT,
  changed_by TEXT REFERENCES users(id),
  changed_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_case_number_history_case ON case_number_history (case_id);
CREATE INDEX IF NOT EXISTS idx_case_number_history_old ON case_number_history (old_number);
