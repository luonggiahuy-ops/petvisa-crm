-- v1.34: tài liệu ca trên OneDrive (Microsoft Graph). Chỉ thêm bảng mới, không sửa bảng cases
-- (CASE_LIST_SQL đã chạm giới hạn 100 cột của D1). Không dữ liệu mẫu, không xóa dữ liệu cũ.

CREATE TABLE IF NOT EXISTS case_onedrive_folders (
  case_id TEXT PRIMARY KEY REFERENCES cases(id),
  drive_id TEXT NOT NULL,
  item_id TEXT NOT NULL,                  -- driveItem id của thư mục ca
  web_url TEXT,
  path TEXT NOT NULL,                     -- ví dụ "Petvisa CRM/Ca/PV-2026-0001"
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS case_onedrive_files (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES cases(id),
  item_id TEXT NOT NULL,                  -- driveItem id của tệp trên OneDrive
  name TEXT NOT NULL,
  web_url TEXT,
  size INTEGER,
  content_type TEXT,
  uploaded_by TEXT REFERENCES users(id),
  uploaded_at TEXT NOT NULL,
  hidden_at TEXT                          -- ẩn thay vì xóa
);
CREATE INDEX IF NOT EXISTS idx_case_onedrive_files_case ON case_onedrive_files (case_id, uploaded_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_case_onedrive_files_item ON case_onedrive_files (item_id);
