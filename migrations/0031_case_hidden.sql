-- PVCB-44: ẩn mềm ca quá hạn (không xóa hàng ca, không đụng OneDrive).
-- Bảng riêng để không thêm cột vào cases / CASE_LIST_SQL (đã gần hạn 100 cột).

CREATE TABLE IF NOT EXISTS case_hidden (
  case_id TEXT PRIMARY KEY REFERENCES cases(id),
  hidden_at TEXT NOT NULL,
  hidden_by TEXT REFERENCES users(id),
  reason TEXT
);

CREATE INDEX IF NOT EXISTS idx_case_hidden_at ON case_hidden (hidden_at);
