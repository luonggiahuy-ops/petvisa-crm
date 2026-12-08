-- Petvisa CRM v1.9 (0013): chỉ THÊM bảng / cột, không xóa dữ liệu, không sửa bảng master.

-- 1) Tệp gắn trực tiếp với ba mẹ (khách). Bảng riêng vì bảng attachments có ràng buộc
--    CHECK (case_id / pet_id / tally) và SQLite không sửa được CHECK nếu không dựng lại bảng.
CREATE TABLE IF NOT EXISTS customer_attachments (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  kind TEXT NOT NULL CHECK (kind IN ('file', 'link')),
  label TEXT,
  url TEXT,
  r2_key TEXT,
  file_name TEXT,
  content_type TEXT,
  size_bytes INTEGER,
  source TEXT NOT NULL DEFAULT 'upload' CHECK (source IN ('upload', 'link')),
  uploaded_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  deleted_at TEXT,
  deleted_by TEXT REFERENCES users(id),
  delete_reason TEXT
);
CREATE INDEX IF NOT EXISTS idx_customer_attachments_customer ON customer_attachments (customer_id, deleted_at);

-- 2) Checklist theo loài: khi đổi bé khác loài, mục không còn áp dụng được ẩn (đánh dấu Không áp dụng),
--    lưu trạng thái cũ để khôi phục khi đổi lại. Không xóa mục.
ALTER TABLE case_checklist_items ADD COLUMN species_hidden INTEGER NOT NULL DEFAULT 0
  CHECK (species_hidden IN (0, 1));
ALTER TABLE case_checklist_items ADD COLUMN species_prev_status TEXT;
