-- Người phụ trách chính của ca. Không xóa phụ trách Sales / Hồ sơ / Vận hành hiện có.
-- Gán lại: ưu tiên Sales đang phụ trách, không thì Hồ sơ, không thì để trống.

ALTER TABLE cases ADD COLUMN primary_owner_id TEXT REFERENCES users(id);
CREATE INDEX IF NOT EXISTS idx_cases_primary_owner ON cases (primary_owner_id);

UPDATE cases
   SET primary_owner_id = owner_sales_id
 WHERE primary_owner_id IS NULL
   AND IFNULL(owner_sales_id, '') <> '';

UPDATE cases
   SET primary_owner_id = owner_document_id
 WHERE primary_owner_id IS NULL
   AND IFNULL(owner_document_id, '') <> '';
