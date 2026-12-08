-- v1.30: theo dõi thời gian online và số lần vào CRM của nhân viên (chỉ Admin xem).
-- Chỉ cộng thêm một bảng tổng hợp theo ngày (giờ Việt Nam), mỗi người mỗi ngày một dòng.
-- Không ghi từng thao tác, không có dữ liệu mẫu, không sửa hay xóa dữ liệu cũ.

CREATE TABLE IF NOT EXISTS staff_activity_daily (
  user_id TEXT NOT NULL REFERENCES users(id),
  day TEXT NOT NULL,                       -- YYYY-MM-DD theo giờ Việt Nam (UTC+7)
  first_seen TEXT NOT NULL,                -- lần đầu thấy trong ngày (ước tính giờ đăng nhập), ISO UTC
  last_seen TEXT NOT NULL,                 -- lần cuối hoạt động (ước tính giờ kết thúc), ISO UTC
  online_seconds INTEGER NOT NULL DEFAULT 0,
  visits INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS idx_staff_activity_day ON staff_activity_daily (day);
