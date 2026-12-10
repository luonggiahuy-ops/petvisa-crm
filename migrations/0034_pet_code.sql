-- v1.54: mã định danh của bé. Có số chip thì hiển thị số chip; chưa có chip thì dùng mã tạm BE-0001, BE-0002...
-- Chỉ THÊM cột + chỉ mục, điền mã cho bé hiện có theo thứ tự tạo.
ALTER TABLE pets ADD COLUMN pet_code TEXT;
UPDATE pets SET pet_code = 'BE-' || printf('%04d', (
  SELECT COUNT(*) FROM pets p2 WHERE p2.created_at < pets.created_at OR (p2.created_at = pets.created_at AND p2.id <= pets.id)
)) WHERE pet_code IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_pets_code ON pets (pet_code) WHERE pet_code IS NOT NULL;
