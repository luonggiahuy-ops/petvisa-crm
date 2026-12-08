-- Petvisa CRM v1.4: chỉ THÊM bảng / cột / dữ liệu cấu hình, không xóa dữ liệu.
-- 1) Nhắc việc hằng ngày (notifications) + lịch sử chạy
-- 2) Bộ quy tắc theo điểm đến (destination_rules), dữ liệu sửa được
-- 3) Checklist giấy tờ theo điểm đến, sinh cho từng hồ sơ; chặn chuyển sang Bay
-- 4) Báo giá có phiên bản + mẫu hợp đồng
-- 5) Chặng bay / chỗ cho bé
-- 6) Link tra cứu cho ba mẹ (token) + giới hạn tần suất
-- 7) Quyền mới trong role_permissions

-- ---------------------------------------------------------------------------
-- 1) Nhắc việc
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warn', 'danger')),
  case_id TEXT REFERENCES cases(id) ON DELETE CASCADE,
  ticket_id TEXT REFERENCES tickets(id) ON DELETE CASCADE,
  dedupe_key TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT,
  due_date TEXT,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  last_run_id TEXT,
  read_at TEXT,
  resolved_at TEXT,
  emailed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_dedupe ON notifications (user_id, dedupe_key);
CREATE INDEX IF NOT EXISTS idx_notifications_user_open ON notifications (user_id, resolved_at, read_at);
CREATE INDEX IF NOT EXISTS idx_notifications_case ON notifications (case_id);

CREATE TABLE IF NOT EXISTS notification_runs (
  id TEXT PRIMARY KEY,
  trigger TEXT NOT NULL CHECK (trigger IN ('cron', 'manual')),
  run_date TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  items_found INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL DEFAULT 0,
  updated INTEGER NOT NULL DEFAULT 0,
  resolved INTEGER NOT NULL DEFAULT 0,
  emails_sent INTEGER NOT NULL DEFAULT 0,
  email_note TEXT,
  error TEXT,
  run_by TEXT REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_notification_runs_started ON notification_runs (started_at);

INSERT OR IGNORE INTO app_settings (key, value_json, updated_by, updated_at) VALUES (
  'reminders',
  '{"enabled":true,"email_enabled":false,"email_from":"crm@petvisa.vn","email_from_name":"Petvisa CRM","quote_followup_days":3,"flight_window_days":7,"titer_result_expected_days":21,"rabies_validity_days":365,"ticketing_deadline_days":3,"space_confirm_days":14,"app_url":"https://petvisa-crm-api.petvisa.workers.dev"}',
  NULL, strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
);

-- ---------------------------------------------------------------------------
-- 2) Quy tắc theo điểm đến
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS destination_rules (
  id TEXT PRIMARY KEY,
  destination_template_id TEXT NOT NULL REFERENCES destination_templates(id),
  rule_type TEXT NOT NULL CHECK (rule_type IN (
    'microchip_required', 'microchip_before_rabies', 'rabies_required', 'rabies_min_age',
    'rabies_wait_before_flight', 'rabies_valid_at_flight', 'titer_after_rabies', 'flight_after_titer',
    'health_cert_window', 'min_age_at_entry', 'milestone_required', 'info'
  )),
  label TEXT NOT NULL,
  description TEXT,
  params_json TEXT NOT NULL DEFAULT '{}',
  species TEXT NOT NULL DEFAULT 'all' CHECK (species IN ('all', 'dog', 'cat', 'other')),
  severity TEXT NOT NULL DEFAULT 'red' CHECK (severity IN ('red', 'yellow')),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  source_note TEXT,
  updated_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_destination_rules_dst ON destination_rules (destination_template_id, is_active, sort_order);

-- (Tách từng dòng: D1 giới hạn số vế UNION trong một câu SELECT)
INSERT OR IGNORE INTO destination_rules (id, destination_template_id, rule_type, label, description, params_json, species, severity, sort_order, source_note, created_at, updated_at)
SELECT 'rule_eu_chip', 'dst_eu', 'microchip_required', 'Có microchip',
         'Bé phải có microchip (chuẩn ISO 11784/11785) và số chip ghi trên hồ sơ.', '{}', 'all', 'red', 10,
         'Quy định EU 576/2013 và 577/2013: kiểm tra lại văn bản hiện hành.',
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_eu');
INSERT OR IGNORE INTO destination_rules (id, destination_template_id, rule_type, label, description, params_json, species, severity, sort_order, source_note, created_at, updated_at)
SELECT 'rule_eu_chip_first', 'dst_eu', 'microchip_before_rabies', 'Cấy chip trước hoặc cùng ngày tiêm dại',
         'Mũi dại tiêm trước ngày cấy chip không được tính; phải tiêm lại sau khi cấy chip.', '{}', 'all', 'red', 20, NULL,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_eu');
INSERT OR IGNORE INTO destination_rules (id, destination_template_id, rule_type, label, description, params_json, species, severity, sort_order, source_note, created_at, updated_at)
SELECT 'rule_eu_rabies_age', 'dst_eu', 'rabies_min_age', 'Tiêm dại khi bé đủ 12 tuần tuổi',
         'Ngày tiêm dại phải cách ngày sinh ít nhất 12 tuần (84 ngày).', '{"min_days":84}', 'all', 'red', 30, NULL,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_eu');
INSERT OR IGNORE INTO destination_rules (id, destination_template_id, rule_type, label, description, params_json, species, severity, sort_order, source_note, created_at, updated_at)
SELECT 'rule_eu_titer_gap', 'dst_eu', 'titer_after_rabies', 'Lấy máu titer sau tiêm dại ít nhất 30 ngày',
         'Mẫu máu xét nghiệm kháng thể dại lấy ít nhất 30 ngày sau mũi dại.', '{"min_days":30}', 'all', 'red', 40, NULL,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_eu');
INSERT OR IGNORE INTO destination_rules (id, destination_template_id, rule_type, label, description, params_json, species, severity, sort_order, source_note, created_at, updated_at)
SELECT 'rule_eu_titer_result', 'dst_eu', 'milestone_required', 'Có kết quả titer đạt (từ 0,5 IU/ml)',
         'Kết quả từ phòng xét nghiệm được EU công nhận.', '{"milestone":"titer_result","warn_days_before_flight":45}', 'all', 'red', 50, NULL,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_eu');
INSERT OR IGNORE INTO destination_rules (id, destination_template_id, rule_type, label, description, params_json, species, severity, sort_order, source_note, created_at, updated_at)
SELECT 'rule_eu_wait_3m', 'dst_eu', 'flight_after_titer', 'Bay sau ngày lấy máu ít nhất 3 tháng',
         'Nhập cảnh EU từ nước chưa được công nhận: chờ 3 tháng lịch kể từ ngày lấy mẫu máu đạt.', '{"months":3}', 'all', 'red', 60, NULL,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_eu');
INSERT OR IGNORE INTO destination_rules (id, destination_template_id, rule_type, label, description, params_json, species, severity, sort_order, source_note, created_at, updated_at)
SELECT 'rule_eu_rabies_valid', 'dst_eu', 'rabies_valid_at_flight', 'Vaccine dại còn hiệu lực vào ngày bay',
         'Hiệu lực theo nhãn vaccine (thường 1 hoặc 3 năm). Sửa số ngày hiệu lực nếu dùng loại khác.', '{"validity_days":365}', 'all', 'red', 70, NULL,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_eu');
INSERT OR IGNORE INTO destination_rules (id, destination_template_id, rule_type, label, description, params_json, species, severity, sort_order, source_note, created_at, updated_at)
SELECT 'rule_eu_health_cert', 'dst_eu', 'health_cert_window', 'Giấy chứng nhận sức khỏe EU cấp trong 10 ngày trước nhập cảnh',
         'Giấy chứng nhận (Annex IV) do thú y chính thức ký, cấp không quá 10 ngày trước ngày đến EU.', '{"max_days_before":10}', 'all', 'red', 80, NULL,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_eu');
INSERT OR IGNORE INTO destination_rules (id, destination_template_id, rule_type, label, description, params_json, species, severity, sort_order, source_note, created_at, updated_at)
SELECT 'rule_us_age', 'dst_us', 'min_age_at_entry', 'Chó đủ 6 tháng tuổi khi nhập cảnh',
         'CDC: mọi chó nhập Mỹ phải từ 6 tháng tuổi trở lên tại ngày đến.', '{"months":6}', 'dog', 'red', 10,
         'Quy định CDC cho chó (cập nhật 08/2024): kiểm tra lại trang CDC hiện hành.',
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_us');
INSERT OR IGNORE INTO destination_rules (id, destination_template_id, rule_type, label, description, params_json, species, severity, sort_order, source_note, created_at, updated_at)
SELECT 'rule_us_chip', 'dst_us', 'microchip_required', 'Có microchip (ISO)',
         'Chó phải có microchip tương thích ISO, cấy trước mũi dại.', '{}', 'dog', 'red', 20, NULL,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_us');
INSERT OR IGNORE INTO destination_rules (id, destination_template_id, rule_type, label, description, params_json, species, severity, sort_order, source_note, created_at, updated_at)
SELECT 'rule_us_chip_first', 'dst_us', 'microchip_before_rabies', 'Cấy chip trước hoặc cùng ngày tiêm dại',
         'Mũi dại phải tiêm sau khi đã cấy chip.', '{}', 'dog', 'red', 30, NULL,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_us');
INSERT OR IGNORE INTO destination_rules (id, destination_template_id, rule_type, label, description, params_json, species, severity, sort_order, source_note, created_at, updated_at)
SELECT 'rule_us_cdc_form', 'dst_us', 'milestone_required', 'Có biên nhận CDC Dog Import Form',
         'Nộp CDC Dog Import Form trực tuyến trước chuyến bay, mang theo biên nhận.', '{"milestone":"cdc_form","warn_days_before_flight":10}', 'dog', 'red', 40, NULL,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_us');
INSERT OR IGNORE INTO destination_rules (id, destination_template_id, rule_type, label, description, params_json, species, severity, sort_order, source_note, created_at, updated_at)
SELECT 'rule_us_rabies_valid', 'dst_us', 'rabies_valid_at_flight', 'Vaccine dại còn hiệu lực vào ngày bay',
         'Vaccine dại phải còn hiệu lực tại ngày nhập cảnh.', '{"validity_days":365}', 'dog', 'red', 50, NULL,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_us');
INSERT OR IGNORE INTO destination_rules (id, destination_template_id, rule_type, label, description, params_json, species, severity, sort_order, source_note, created_at, updated_at)
SELECT 'rule_us_cat_note', 'dst_us', 'info', 'Mèo: không áp dụng CDC Dog Import Form',
         'Mèo nhập Mỹ theo quy định khác chó: kiểm tra yêu cầu tiểu bang nơi đến và hãng bay.', '{}', 'cat', 'yellow', 60, NULL,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_us');

INSERT OR IGNORE INTO app_settings (key, value_json, updated_by, updated_at) VALUES (
  'rules_disclaimer',
  '"Quy tắc chỉ để nhắc việc nội bộ, dựa trên dữ liệu đã nhập. Nhân viên phải kiểm tra lại quy định hiện hành của nước đến, hãng bay và cơ quan thú y trước khi tư vấn hoặc nộp hồ sơ."',
  NULL, strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
);

-- ---------------------------------------------------------------------------
-- 3) Checklist giấy tờ theo điểm đến
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS destination_checklist_items (
  id TEXT PRIMARY KEY,
  destination_template_id TEXT NOT NULL REFERENCES destination_templates(id),
  item_key TEXT NOT NULL,
  label TEXT NOT NULL,
  description TEXT,
  species TEXT NOT NULL DEFAULT 'all' CHECK (species IN ('all', 'dog', 'cat', 'other')),
  customer_provides INTEGER NOT NULL DEFAULT 0 CHECK (customer_provides IN (0, 1)),
  is_required INTEGER NOT NULL DEFAULT 1 CHECK (is_required IN (0, 1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  updated_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_dst_checklist_key ON destination_checklist_items (destination_template_id, item_key);

CREATE TABLE IF NOT EXISTS case_checklist_items (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  template_item_id TEXT REFERENCES destination_checklist_items(id),
  item_key TEXT NOT NULL,
  label TEXT NOT NULL,
  description TEXT,
  customer_provides INTEGER NOT NULL DEFAULT 0 CHECK (customer_provides IN (0, 1)),
  is_required INTEGER NOT NULL DEFAULT 1 CHECK (is_required IN (0, 1)),
  status TEXT NOT NULL DEFAULT 'missing' CHECK (status IN ('missing', 'received', 'verified', 'not_applicable')),
  note TEXT,
  received_at TEXT,
  reviewer_id TEXT REFERENCES users(id),
  reviewed_at TEXT,
  updated_by TEXT REFERENCES users(id),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_case_checklist_key ON case_checklist_items (case_id, item_key);
CREATE INDEX IF NOT EXISTS idx_case_checklist_status ON case_checklist_items (case_id, status);

ALTER TABLE attachments ADD COLUMN checklist_item_id TEXT REFERENCES case_checklist_items(id);
ALTER TABLE attachments ADD COLUMN generated_kind TEXT;
CREATE INDEX IF NOT EXISTS idx_attachments_checklist ON attachments (checklist_item_id);

CREATE TABLE IF NOT EXISTS stage_gate_overrides (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  from_stage TEXT NOT NULL,
  to_stage TEXT NOT NULL,
  reason TEXT NOT NULL,
  missing_json TEXT,
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_stage_gate_overrides_case ON stage_gate_overrides (case_id);

-- (Tách từng dòng: D1 giới hạn số vế UNION trong một câu SELECT)
INSERT OR IGNORE INTO destination_checklist_items (id, destination_template_id, item_key, label, description, species, customer_provides, is_required, sort_order, created_at, updated_at)
SELECT 'dci_eu_passport', 'dst_eu', 'owner_passport', 'Hộ chiếu của ba mẹ (bản chụp)',
         'Trang thông tin hộ chiếu người đi cùng bé.', 'all', 1, 1, 10,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_eu');
INSERT OR IGNORE INTO destination_checklist_items (id, destination_template_id, item_key, label, description, species, customer_provides, is_required, sort_order, created_at, updated_at)
SELECT 'dci_eu_ticket', 'dst_eu', 'owner_ticket', 'Vé máy bay của ba mẹ', 'Ba mẹ đi cùng hoặc người được ủy quyền, bay trong 5 ngày so với bé.', 'all', 1, 1, 20,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_eu');
INSERT OR IGNORE INTO destination_checklist_items (id, destination_template_id, item_key, label, description, species, customer_provides, is_required, sort_order, created_at, updated_at)
SELECT 'dci_eu_vaccine_book', 'dst_eu', 'vaccine_book', 'Sổ tiêm của bé', 'Bản chụp các trang tiêm phòng.', 'all', 1, 1, 30,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_eu');
INSERT OR IGNORE INTO destination_checklist_items (id, destination_template_id, item_key, label, description, species, customer_provides, is_required, sort_order, created_at, updated_at)
SELECT 'dci_eu_photo', 'dst_eu', 'pet_photo', 'Ảnh của bé', 'Ảnh rõ mặt, chụp gần đây.', 'all', 1, 0, 40,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_eu');
INSERT OR IGNORE INTO destination_checklist_items (id, destination_template_id, item_key, label, description, species, customer_provides, is_required, sort_order, created_at, updated_at)
SELECT 'dci_eu_declaration', 'dst_eu', 'owner_declaration', 'Tờ khai phi thương mại (ba mẹ ký)', 'Mẫu khai di chuyển phi thương mại.', 'all', 1, 1, 50,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_eu');
INSERT OR IGNORE INTO destination_checklist_items (id, destination_template_id, item_key, label, description, species, customer_provides, is_required, sort_order, created_at, updated_at)
SELECT 'dci_eu_chip', 'dst_eu', 'microchip_cert', 'Giấy chứng nhận microchip', NULL, 'all', 0, 1, 60,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_eu');
INSERT OR IGNORE INTO destination_checklist_items (id, destination_template_id, item_key, label, description, species, customer_provides, is_required, sort_order, created_at, updated_at)
SELECT 'dci_eu_rabies', 'dst_eu', 'rabies_cert', 'Giấy chứng nhận tiêm dại', NULL, 'all', 0, 1, 70,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_eu');
INSERT OR IGNORE INTO destination_checklist_items (id, destination_template_id, item_key, label, description, species, customer_provides, is_required, sort_order, created_at, updated_at)
SELECT 'dci_eu_titer', 'dst_eu', 'titer_report', 'Kết quả xét nghiệm kháng thể dại (titer)', 'Phòng xét nghiệm được EU công nhận.', 'all', 0, 1, 80,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_eu');
INSERT OR IGNORE INTO destination_checklist_items (id, destination_template_id, item_key, label, description, species, customer_provides, is_required, sort_order, created_at, updated_at)
SELECT 'dci_eu_health', 'dst_eu', 'health_cert', 'Giấy chứng nhận sức khỏe EU', 'Cấp trong 10 ngày trước nhập cảnh.', 'all', 0, 1, 90,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_eu');
INSERT OR IGNORE INTO destination_checklist_items (id, destination_template_id, item_key, label, description, species, customer_provides, is_required, sort_order, created_at, updated_at)
SELECT 'dci_eu_authority', 'dst_eu', 'authority_endorsement', 'Xác nhận của cơ quan thú y', NULL, 'all', 0, 1, 100,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_eu');
INSERT OR IGNORE INTO destination_checklist_items (id, destination_template_id, item_key, label, description, species, customer_provides, is_required, sort_order, created_at, updated_at)
SELECT 'dci_us_passport', 'dst_us', 'owner_passport', 'Hộ chiếu của ba mẹ (bản chụp)', NULL, 'all', 1, 1, 10,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_us');
INSERT OR IGNORE INTO destination_checklist_items (id, destination_template_id, item_key, label, description, species, customer_provides, is_required, sort_order, created_at, updated_at)
SELECT 'dci_us_ticket', 'dst_us', 'owner_ticket', 'Vé máy bay của ba mẹ', NULL, 'all', 1, 1, 20,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_us');
INSERT OR IGNORE INTO destination_checklist_items (id, destination_template_id, item_key, label, description, species, customer_provides, is_required, sort_order, created_at, updated_at)
SELECT 'dci_us_photo', 'dst_us', 'pet_photo', 'Ảnh của bé (cho CDC form)', 'Ảnh rõ mặt và toàn thân.', 'dog', 1, 1, 30,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_us');
INSERT OR IGNORE INTO destination_checklist_items (id, destination_template_id, item_key, label, description, species, customer_provides, is_required, sort_order, created_at, updated_at)
SELECT 'dci_us_vaccine_book', 'dst_us', 'vaccine_book', 'Sổ tiêm của bé', NULL, 'all', 1, 1, 40,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_us');
INSERT OR IGNORE INTO destination_checklist_items (id, destination_template_id, item_key, label, description, species, customer_provides, is_required, sort_order, created_at, updated_at)
SELECT 'dci_us_cdc', 'dst_us', 'cdc_receipt', 'Biên nhận CDC Dog Import Form', NULL, 'dog', 0, 1, 50,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_us');
INSERT OR IGNORE INTO destination_checklist_items (id, destination_template_id, item_key, label, description, species, customer_provides, is_required, sort_order, created_at, updated_at)
SELECT 'dci_us_rabies', 'dst_us', 'rabies_cert', 'Giấy chứng nhận tiêm dại', NULL, 'all', 0, 1, 60,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_us');
INSERT OR IGNORE INTO destination_checklist_items (id, destination_template_id, item_key, label, description, species, customer_provides, is_required, sort_order, created_at, updated_at)
SELECT 'dci_us_foreign_rabies', 'dst_us', 'foreign_rabies_cert', 'Certification of Foreign Rabies Vaccination and Microchip', 'Mẫu CDC cho chó tiêm dại ngoài Mỹ.', 'dog', 0, 1, 70,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_us');
INSERT OR IGNORE INTO destination_checklist_items (id, destination_template_id, item_key, label, description, species, customer_provides, is_required, sort_order, created_at, updated_at)
SELECT 'dci_us_titer', 'dst_us', 'titer_report', 'Kết quả titer (phòng xét nghiệm CDC công nhận)', NULL, 'dog', 0, 1, 80,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_us');
INSERT OR IGNORE INTO destination_checklist_items (id, destination_template_id, item_key, label, description, species, customer_provides, is_required, sort_order, created_at, updated_at)
SELECT 'dci_us_health', 'dst_us', 'health_cert', 'Giấy chứng nhận sức khỏe', NULL, 'all', 0, 1, 90,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_us');

-- Sinh checklist cho hồ sơ đang mở có điểm đến EU / Mỹ (chạy lại an toàn)
INSERT OR IGNORE INTO case_checklist_items (id, case_id, template_item_id, item_key, label, description, customer_provides, is_required, status, sort_order, created_at, updated_at)
SELECT 'cci_' || lower(hex(randomblob(10))), cs.id, t.id, t.item_key, t.label, t.description, t.customer_provides, t.is_required, 'missing', t.sort_order,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
FROM cases cs
JOIN pets p ON p.id = cs.pet_id
JOIN destination_checklist_items t ON t.destination_template_id = cs.destination_template_id AND t.is_active = 1
WHERE IFNULL(cs.is_cancelled, 0) = 0 AND cs.current_stage <> 'complete'
  AND (t.species = 'all' OR t.species = p.species);

-- ---------------------------------------------------------------------------
-- 4) Báo giá có phiên bản, mẫu hợp đồng
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS case_quotes (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  quote_number TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'issued', 'accepted', 'superseded', 'cancelled')),
  currency TEXT NOT NULL DEFAULT 'VND' CHECK (currency IN ('VND', 'USD', 'EUR')),
  fx_rate REAL,
  issue_date TEXT,
  valid_until TEXT,
  items_json TEXT NOT NULL DEFAULT '[]',
  subtotal REAL NOT NULL DEFAULT 0,
  discount REAL NOT NULL DEFAULT 0,
  total REAL NOT NULL DEFAULT 0,
  total_vnd INTEGER,
  notes TEXT,
  terms TEXT,
  pdf_attachment_id TEXT REFERENCES attachments(id),
  contract_number TEXT,
  contract_attachment_id TEXT REFERENCES attachments(id),
  contract_generated_at TEXT,
  issued_at TEXT,
  issued_by TEXT REFERENCES users(id),
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_case_quotes_version ON case_quotes (quote_number, version);
CREATE INDEX IF NOT EXISTS idx_case_quotes_case ON case_quotes (case_id, version);

CREATE TABLE IF NOT EXISTS doc_templates (
  key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  body TEXT NOT NULL,
  updated_by TEXT REFERENCES users(id),
  updated_at TEXT NOT NULL
);

INSERT OR IGNORE INTO doc_templates (key, name, body, updated_by, updated_at) VALUES (
  'contract',
  'Hợp đồng dịch vụ vận chuyển thú cưng',
  'HỢP ĐỒNG DỊCH VỤ VẬN CHUYỂN THÚ CƯNG
Số: {{contract_number}}    Ngày: {{today}}

BÊN A (khách hàng): {{customer_name}}
Điện thoại: {{customer_phone}}    Email: {{customer_email}}

BÊN B (đơn vị cung cấp dịch vụ): {{company_legal_name}}
Địa chỉ: {{company_address}}    Điện thoại: {{company_phone}}    Mã số thuế: {{company_tax_code}}

Điều 1. Nội dung dịch vụ
Bên B hỗ trợ Bên A chuẩn bị hồ sơ và vận chuyển bé {{pet_name}} ({{pet_species}}, {{pet_breed}}, microchip {{pet_microchip}}) đến {{destination}}, ngày bay dự kiến {{travel_date}}, theo báo giá số {{quote_number}}.

Điều 2. Phí dịch vụ
Tổng phí: {{quote_total}} (quy đổi: {{quote_total_vnd}}). Hiệu lực báo giá đến {{quote_valid_until}}.
Chi tiết hạng mục theo báo giá đính kèm.

Điều 3. Thanh toán
Bên A đặt cọc theo thỏa thuận, phần còn lại thanh toán trước ngày bay theo lịch Bên B thông báo.

Điều 4. Trách nhiệm của Bên A
Cung cấp thông tin, giấy tờ của bé và của ba mẹ đúng hạn; đưa bé đi tiêm, xét nghiệm, khám theo lịch đã thống nhất.

Điều 5. Trách nhiệm của Bên B
Tư vấn quy trình theo quy định hiện hành của nước đến và hãng bay tại thời điểm làm hồ sơ; theo dõi tiến độ và thông báo cho Bên A các mốc quan trọng.

Điều 6. Trường hợp thay đổi
Khi quy định của nước đến, hãng bay hoặc cơ quan thú y thay đổi, hai bên trao đổi lại lịch trình và chi phí phát sinh.

Điều 7. Điều khoản chung
Hợp đồng lập thành 02 bản, mỗi bên giữ 01 bản, có hiệu lực từ ngày ký.

ĐẠI DIỆN BÊN A                                   ĐẠI DIỆN BÊN B',
  NULL, strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
);

INSERT OR IGNORE INTO doc_templates (key, name, body, updated_by, updated_at) VALUES (
  'quote_terms',
  'Điều khoản in cuối báo giá',
  'Báo giá có hiệu lực đến ngày ghi trên báo giá. Chi phí có thể thay đổi khi hãng bay, phòng xét nghiệm hoặc cơ quan thú y điều chỉnh phí. Lịch trình phụ thuộc kết quả xét nghiệm và chỗ trống của hãng bay.',
  NULL, strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
);

INSERT OR IGNORE INTO app_settings (key, value_json, updated_by, updated_at) VALUES (
  'company_profile',
  '{"brand":"Petvisa","legal_name":"Pet Visa","address":"","phone":"","email":"","website":"petvisa.vn","tax_code":"","bank_info":"","quote_validity_days":14}',
  NULL, strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
);

INSERT OR IGNORE INTO app_settings (key, value_json, updated_by, updated_at) VALUES (
  'forbidden_terms',
  '["an toàn","đảm bảo","bảo đảm","100%"]',
  NULL, strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
);

-- ---------------------------------------------------------------------------
-- 5) Chặng bay và chỗ cho bé
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS flight_segments (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL DEFAULT 1,
  origin TEXT,
  destination TEXT,
  airline_code TEXT,
  flight_number TEXT,
  depart_date TEXT,
  depart_time TEXT,
  arrive_date TEXT,
  travel_mode TEXT CHECK (travel_mode IN ('petc', 'avih', 'cargo', 'tbd')),
  crate_length_cm REAL,
  crate_width_cm REAL,
  crate_height_cm REAL,
  crate_weight_kg REAL,
  pet_weight_kg REAL,
  space_request_date TEXT,
  space_status TEXT NOT NULL DEFAULT 'not_requested' CHECK (space_status IN ('not_requested', 'requested', 'waitlisted', 'confirmed', 'rejected')),
  space_ref TEXT,
  ticketing_deadline TEXT,
  owner_pnr TEXT,
  notes TEXT,
  created_by TEXT REFERENCES users(id),
  updated_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_flight_segments_case ON flight_segments (case_id, seq);
CREATE INDEX IF NOT EXISTS idx_flight_segments_depart ON flight_segments (depart_date);
CREATE INDEX IF NOT EXISTS idx_flight_segments_deadline ON flight_segments (ticketing_deadline);

-- ---------------------------------------------------------------------------
-- 6) Link tra cứu cho ba mẹ
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS case_portal_tokens (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL,
  token_hint TEXT NOT NULL,
  show_money INTEGER NOT NULL DEFAULT 0 CHECK (show_money IN (0, 1)),
  expires_at TEXT,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  revoked_at TEXT,
  revoked_by TEXT REFERENCES users(id),
  last_viewed_at TEXT,
  view_count INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_portal_token_hash ON case_portal_tokens (token_hash);
CREATE INDEX IF NOT EXISTS idx_portal_token_case ON case_portal_tokens (case_id, revoked_at);

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0,
  window_start TEXT NOT NULL
);

-- ---------------------------------------------------------------------------
-- 7) Quyền mới (mặc định hợp lý; Admin chỉnh trên bảng phân quyền)
-- ---------------------------------------------------------------------------
INSERT OR IGNORE INTO role_permissions (role, permission, allowed, updated_by, updated_at)
WITH roles(role) AS (
  VALUES ('admin'), ('sales'), ('document_staff'), ('operation'), ('viewer'), ('accountant')
),
defs(permission, roles) AS (
  VALUES
    ('rules.view',            ',admin,sales,document_staff,operation,viewer,accountant,'),
    ('rules.manage',          ',admin,'),
    ('checklist.edit',        ',admin,sales,document_staff,operation,'),
    ('checklist.verify',      ',admin,document_staff,'),
    ('checklist.override',    ',admin,'),
    ('quotes.manage',         ',admin,sales,'),
    ('templates.manage',      ',admin,'),
    ('flights.view',          ',admin,sales,document_staff,operation,viewer,accountant,'),
    ('flights.edit',          ',admin,sales,operation,'),
    ('portal.manage',         ',admin,sales,'),
    ('notifications.manage',  ',admin,')
)
SELECT r.role, d.permission,
       CASE WHEN instr(d.roles, ',' || r.role || ',') > 0 THEN 1 ELSE 0 END,
       NULL, strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
FROM roles r CROSS JOIN defs d;
