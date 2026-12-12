-- Petvisa CRM v1.67 (0037): đánh dấu người được uỷ quyền mang bé hộ (vai trò "companion" + is_proxy = 1).
-- Chỉ THÊM cột, không đụng dữ liệu cũ.
ALTER TABLE customer_passports ADD COLUMN is_proxy INTEGER NOT NULL DEFAULT 0;
