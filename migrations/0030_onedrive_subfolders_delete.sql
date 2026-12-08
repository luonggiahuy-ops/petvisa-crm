-- PVCB-42: thư mục con trong thư mục OneDrive của ca + ẩn (xóa mềm) tệp đã tải lên.
-- Chỉ THÊM bảng / cột mới. Không sửa, không xóa dữ liệu cũ.

-- Thư mục con (và thư mục "_Đã xoá" của ca). Thư mục gốc của ca vẫn ở case_onedrive_folders.
CREATE TABLE IF NOT EXISTS case_onedrive_subfolders (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES cases(id),
  item_id TEXT NOT NULL,                  -- driveItem id của thư mục con
  parent_item_id TEXT NOT NULL,           -- driveItem id của thư mục cha (gốc ca hoặc thư mục con khác)
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'user',      -- 'user' | 'trash'
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  hidden_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_od_subfolders_item ON case_onedrive_subfolders (item_id);
CREATE INDEX IF NOT EXISTS idx_od_subfolders_case ON case_onedrive_subfolders (case_id, parent_item_id);

-- Tệp: thư mục chứa (NULL = thư mục gốc của ca) và thông tin ẩn/xóa mềm.
ALTER TABLE case_onedrive_files ADD COLUMN parent_item_id TEXT;
ALTER TABLE case_onedrive_files ADD COLUMN deleted_by TEXT REFERENCES users(id);
ALTER TABLE case_onedrive_files ADD COLUMN deleted_at TEXT;
ALTER TABLE case_onedrive_files ADD COLUMN trash_item_id TEXT;   -- driveItem id trong "_Đã xoá" sau khi chuyển
