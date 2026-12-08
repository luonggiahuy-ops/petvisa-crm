-- Petvisa CRM v1.7 (0011): bảng master "Yêu cầu theo nước".
-- Dùng lại destination_checklist_items (đã là mẫu giấy tờ theo điểm đến), chỉ THÊM cột.
-- Không xóa dòng, không đụng checklist của hồ sơ đã có.

ALTER TABLE destination_checklist_items ADD COLUMN travel_modes TEXT;              -- 'petc,avih,cargo'; NULL = mọi hình thức
ALTER TABLE destination_checklist_items ADD COLUMN prepared_by TEXT
  CHECK (prepared_by IS NULL OR prepared_by IN ('parent', 'petvisa', 'vet', 'authority'));
ALTER TABLE destination_checklist_items ADD COLUMN due_days_before_flight INTEGER;  -- mốc: X ngày trước bay
ALTER TABLE destination_checklist_items ADD COLUMN customer_guidance TEXT;          -- hướng dẫn gửi ba mẹ
ALTER TABLE destination_checklist_items ADD COLUMN internal_note TEXT;              -- ghi chú nội bộ
ALTER TABLE destination_checklist_items ADD COLUMN source_url TEXT;                 -- nguồn / link quy định
ALTER TABLE destination_checklist_items ADD COLUMN needs_confirm INTEGER NOT NULL DEFAULT 0
  CHECK (needs_confirm IN (0, 1));                                                  -- "Cần xác nhận"

-- Ai chuẩn bị: mặc định theo cờ cũ "ba mẹ gửi" (chỉ điền khi đang trống).
UPDATE destination_checklist_items SET prepared_by = CASE WHEN customer_provides = 1 THEN 'parent' ELSE 'petvisa' END
WHERE prepared_by IS NULL;

-- Canada: microchip "nếu có" chưa chốt -> Cần xác nhận.
UPDATE destination_checklist_items SET needs_confirm = 1,
  source_url = COALESCE(source_url, 'https://inspection.canada.ca/en/importing-food-plants-or-animals/pets')
WHERE id = 'dci_ca_microchip';

-- Canada: mốc Chi cục xác nhận chưa chốt CFIA có đòi hay không -> thêm mục Cần xác nhận, tùy trường hợp.
INSERT OR IGNORE INTO destination_checklist_items
  (id, destination_template_id, item_key, label, description, species, customer_provides, is_required, sort_order,
   is_active, prepared_by, customer_guidance, internal_note, source_url, needs_confirm, created_at, updated_at)
SELECT 'dci_ca_authority', 'dst_ca', 'authority_endorsement', 'Chi cục xác nhận giấy tờ xuất cảnh (nếu cần)',
       'Chưa thấy CFIA đòi xác nhận của cơ quan thú y nước xuất với thú cưng cá nhân; hãng bay hoặc hải quan Việt Nam có thể đòi giấy kiểm dịch xuất.',
       'all', 0, 0, 120, 1, 'authority', NULL,
       'Cần anh Huy xác nhận: có làm Chi cục cho mọi ca Canada hay chỉ khi hãng bay đòi.',
       'https://inspection.canada.ca/en/importing-food-plants-or-animals/pets', 1,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_ca');

-- Sao các trường mới vào checklist của hồ sơ khi tạo/cập nhật (không đụng mục đã có).
ALTER TABLE case_checklist_items ADD COLUMN prepared_by TEXT
  CHECK (prepared_by IS NULL OR prepared_by IN ('parent', 'petvisa', 'vet', 'authority'));
ALTER TABLE case_checklist_items ADD COLUMN due_days_before_flight INTEGER;
ALTER TABLE case_checklist_items ADD COLUMN customer_guidance TEXT;
ALTER TABLE case_checklist_items ADD COLUMN needs_confirm INTEGER NOT NULL DEFAULT 0
  CHECK (needs_confirm IN (0, 1));
