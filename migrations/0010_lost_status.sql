-- Petvisa CRM v1.7 (0010): lý do mất và cờ đánh dấu mất cho khách hàng.
-- Chỉ THÊM cột, không xóa dòng, không đụng dữ liệu hiện có.
-- D1 giữ FOREIGN KEY luôn bật nên không rebuild được bảng customers để mở rộng CHECK status
-- ('lead','active','inactive'). API vẫn nhận và trả status = 'lost' (ảo): is_lost = 1.
-- Khi bỏ đánh dấu mất, is_lost về 0 và status trong bảng (lead/active/inactive) giữ như trước lúc mất.

ALTER TABLE customers ADD COLUMN lost_reason TEXT;
ALTER TABLE customers ADD COLUMN lost_at TEXT;
ALTER TABLE customers ADD COLUMN lost_by TEXT REFERENCES users(id);
ALTER TABLE customers ADD COLUMN is_lost INTEGER NOT NULL DEFAULT 0 CHECK (is_lost IN (0, 1));

CREATE INDEX IF NOT EXISTS idx_customers_is_lost ON customers (is_lost, status);
