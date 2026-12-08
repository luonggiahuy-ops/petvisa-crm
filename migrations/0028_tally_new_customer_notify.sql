-- v1.35: thông báo khi Tally tạo khách mới. Chỉ thêm cột customer_id vào notifications
-- (để bấm thông báo mở đúng khách). Không sửa hay xóa dữ liệu cũ, không dữ liệu mẫu.

ALTER TABLE notifications ADD COLUMN customer_id TEXT REFERENCES customers(id);
CREATE INDEX IF NOT EXISTS idx_notifications_customer ON notifications (customer_id);
