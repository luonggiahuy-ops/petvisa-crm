-- Petvisa CRM v1.11 (0017): Lưu trữ (ẩn, không xóa) ca và khách. Chỉ THÊM cột / chỉ mục.
-- archived_at IS NULL = đang dùng. Khác với "mất khách" (is_lost): hai cờ độc lập.
ALTER TABLE cases ADD COLUMN archived_at TEXT;
ALTER TABLE cases ADD COLUMN archived_by TEXT REFERENCES users(id);
ALTER TABLE cases ADD COLUMN archive_reason TEXT;
CREATE INDEX IF NOT EXISTS idx_cases_archived ON cases (archived_at);

ALTER TABLE customers ADD COLUMN archived_at TEXT;
ALTER TABLE customers ADD COLUMN archived_by TEXT REFERENCES users(id);
ALTER TABLE customers ADD COLUMN archive_reason TEXT;
CREATE INDEX IF NOT EXISTS idx_customers_archived ON customers (archived_at);
