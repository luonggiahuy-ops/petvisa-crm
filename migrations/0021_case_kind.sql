-- Đợt 3: phân loại Ca xuất / Ca nhập. Ca đang có mặc định là Ca xuất.
-- Checklist Ca nhập là bộ rút gọn (bảng mẫu). Đổi loại ca chỉ ẨN mục không còn áp dụng, không xóa.
-- Không có dữ liệu mẫu (case/customer); chỉ dữ liệu danh mục checklist Ca nhập.

ALTER TABLE cases ADD COLUMN case_kind TEXT NOT NULL DEFAULT 'export';

CREATE TABLE IF NOT EXISTS import_checklist_items (
  id TEXT PRIMARY KEY,
  item_key TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  description TEXT,
  applies_to TEXT NOT NULL DEFAULT 'pet' CHECK (applies_to IN ('case', 'pet')),
  customer_provides INTEGER NOT NULL DEFAULT 0 CHECK (customer_provides IN (0, 1)),
  is_required INTEGER NOT NULL DEFAULT 1 CHECK (is_required IN (0, 1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

INSERT OR IGNORE INTO import_checklist_items
  (id, item_key, label, description, applies_to, customer_provides, is_required, sort_order, is_active, created_at, updated_at)
VALUES
  ('ici_parent_id', 'imp_parent_id', 'Hộ chiếu / giấy tờ tùy thân của ba mẹ', 'Bản scan hoặc ảnh hộ chiếu / CCCD còn hạn của ba mẹ.', 'case', 1, 1, 10, 1, '2026-12-02T00:00:00.000Z', '2026-12-02T00:00:00.000Z'),
  ('ici_ticket', 'imp_ticket', 'Vé máy bay của ba mẹ', 'Vé hoặc xác nhận đặt chỗ của ba mẹ.', 'case', 1, 1, 20, 1, '2026-12-02T00:00:00.000Z', '2026-12-02T00:00:00.000Z'),
  ('ici_vaccine_book', 'imp_vaccine_book', 'Sổ tiêm / giấy chứng nhận tiêm dại', 'Sổ tiêm hoặc giấy chứng nhận tiêm dại của bé, còn hiệu lực. Ba mẹ gửi một trong hai là được.', 'pet', 1, 1, 30, 1, '2026-12-02T00:00:00.000Z', '2026-12-02T00:00:00.000Z'),
  ('ici_health_cert', 'imp_health_cert', 'Giấy chứng nhận sức khỏe', 'Giấy khám sức khỏe trước chuyến bay / nhập cảnh.', 'pet', 0, 1, 40, 1, '2026-12-02T00:00:00.000Z', '2026-12-02T00:00:00.000Z'),
  ('ici_microchip', 'imp_microchip', 'Số microchip (nếu bé đã cấy)', 'Ghi nhận số chip nếu bé đã được cấy. Không bắt buộc với mọi ca nhập.', 'pet', 0, 0, 50, 1, '2026-12-02T00:00:00.000Z', '2026-12-02T00:00:00.000Z'),
  ('ici_kiem_dich', 'imp_kiem_dich', 'Giấy kiểm dịch / khai báo nhập cảnh (Chi cục)', 'Tùy tuyến và thời điểm: giấy kiểm dịch hoặc tờ khai nhập cảnh.', 'pet', 0, 0, 60, 1, '2026-12-02T00:00:00.000Z', '2026-12-02T00:00:00.000Z');

ALTER TABLE case_checklist_items ADD COLUMN kind_hidden INTEGER NOT NULL DEFAULT 0;
ALTER TABLE case_checklist_items ADD COLUMN kind_prev_status TEXT;
CREATE INDEX IF NOT EXISTS idx_case_checklist_kind ON case_checklist_items (case_id, kind_hidden);
