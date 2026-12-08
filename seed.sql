-- Dữ liệu mẫu local/demo. KHÔNG chạy --remote / production.
-- Production chỉ dùng seed-reference.sql (Giám đốc) + migrations.
-- Email khớp header X-Dev-Email khi DEV_BYPASS_AUTH=true.

INSERT OR IGNORE INTO users (id, email, full_name, role, is_active, user_kind, partner_org, is_accountant, created_at, updated_at) VALUES
  ('usr_admin', 'admin@petvisa.local', 'Quản trị Petvisa', 'admin', 1, 'internal', NULL, 0, '2026-10-01T00:00:00Z', '2026-10-01T00:00:00Z'),
  ('usr_sales', 'sales@petvisa.local', 'Nhân viên Kinh doanh', 'sales', 1, 'internal', NULL, 0, '2026-10-01T00:00:00Z', '2026-10-01T00:00:00Z'),
  ('usr_docs', 'docs@petvisa.local', 'Nhân viên Hồ sơ', 'document_staff', 1, 'internal', NULL, 0, '2026-10-01T00:00:00Z', '2026-10-01T00:00:00Z'),
  ('usr_ops', 'ops@petvisa.local', 'Nhân viên Operation', 'operation', 1, 'internal', NULL, 0, '2026-10-01T00:00:00Z', '2026-10-01T00:00:00Z'),
  ('usr_viewer', 'viewer@petvisa.local', 'Người xem nội bộ', 'viewer', 1, 'internal', NULL, 0, '2026-10-01T00:00:00Z', '2026-10-01T00:00:00Z'),
  ('usr_partner', 'partner@petvisa.local', 'Bác sĩ đối tác (mẫu)', 'viewer', 1, 'partner', 'Phòng khám thú y mẫu', 0, '2026-10-01T00:00:00Z', '2026-10-01T00:00:00Z'),
  ('usr_accountant', 'ketoan@petvisa.local', 'Kế toán Petvisa', 'viewer', 1, 'internal', NULL, 1, '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z');

-- Mẫu JP/AU/KR (demo). Mẫu EU (dst_eu) và Mỹ (dst_us) do migration 0002 quản lý, kèm URL nguồn.
INSERT OR IGNORE INTO destination_templates (
  id, country_code, country_name, entry_type,
  requires_microchip, requires_rabies_vaccine, rabies_min_age_days, rabies_wait_days,
  requires_titer, titer_lab_notes, titer_wait_days,
  requires_health_cert, health_cert_validity_days,
  requires_import_permit, requires_quarantine, quarantine_notes,
  endorsing_authority_notes, other_notes, is_active, created_at, updated_at
) VALUES
  ('dst_jp', 'JP', 'Nhật Bản', 'commercial_pet', 1, 1, 91, 21, 1, 'Phòng lab được chỉ định; FAVN.', 180, 1, 14, 0, 0, NULL, NULL, 'Microchip trước vaccine dại; chờ 180 ngày sau titer đạt. Đây là dữ liệu demo — cần đối chiếu nguồn chính thức Nhật khi làm hồ sơ thật.', 1, '2026-10-01T00:00:00Z', '2026-10-01T00:00:00Z'),
  ('dst_au', 'AU', 'Úc', 'standard', 1, 1, 84, 21, 1, NULL, 180, 1, 5, 1, 1, 'Tùy trường hợp.', NULL, 'Quy trình dài, cần permit. Dữ liệu demo — cần đối chiếu nguồn chính thức Úc khi làm hồ sơ thật.', 1, '2026-10-01T00:00:00Z', '2026-10-01T00:00:00Z'),
  ('dst_kr', 'KR', 'Hàn Quốc', 'standard', 1, 1, 90, 30, 0, NULL, NULL, 1, 10, 0, 0, NULL, NULL, 'Microchip ISO, vaccine dại, giấy sức khỏe. Dữ liệu demo — cần đối chiếu nguồn chính thức Hàn khi làm hồ sơ thật.', 1, '2026-10-01T00:00:00Z', '2026-10-01T00:00:00Z');

INSERT INTO customers (id, full_name, phone, email, source, source_detail, city, notes, status, owner_user_id, created_at, updated_at) VALUES
  ('cus_an', 'Nguyễn Thị An', '0901234567', 'an.nguyen@example.com', 'website', 'Form petvisa.vn', 'Hồ Chí Minh', 'Khách đã chốt hồ sơ đi Nhật.', 'active', 'usr_sales', '2026-10-10T09:00:00Z', '2026-10-16T08:30:00Z'),
  ('cus_binh', 'Trần Văn Bình', '0912345678', 'binh.tran@example.com', 'referral', 'Khách giới thiệu', 'Hà Nội', 'Chuẩn bị hồ sơ đi Mỹ.', 'active', 'usr_sales', '2026-10-28T10:00:00Z', '2026-11-02T11:00:00Z'),
  ('cus_chi', 'Lê Thị Chi', '0987654321', 'chi.le@example.com', 'facebook', 'Inbox fanpage', 'Đà Nẵng', 'Đã gửi báo giá Úc, chờ phản hồi.', 'lead', 'usr_sales', '2026-11-12T04:00:00Z', '2026-11-20T09:00:00Z'),  -- referred_by set below
  ('cus_dung', 'Phạm Quốc Dũng', '0934567890', 'dung.pham@example.com', 'other', 'Phòng khám đối tác', 'Hồ Chí Minh', 'Lead mới từ phòng khám đối tác.', 'lead', 'usr_sales', '2026-11-25T02:00:00Z', '2026-11-25T02:00:00Z');

INSERT INTO pets (id, customer_id, name, species, breed, sex, date_of_birth, color, microchip_number, notes, created_at, updated_at) VALUES
  ('pet_milo', 'cus_an', 'Milo', 'dog', 'Poodle', 'male', '2022-04-12', 'Apricot', '900123456789012', NULL, '2026-10-10T09:10:00Z', '2026-10-10T09:10:00Z'),
  ('pet_luna', 'cus_binh', 'Luna', 'cat', 'British Shorthair', 'female', '2023-01-20', 'Grey', '900987654321098', NULL, '2026-10-28T10:10:00Z', '2026-10-28T10:10:00Z'),
  ('pet_cocoa', 'cus_chi', 'Cocoa', 'dog', 'Corgi', 'female', '2021-08-08', 'Tricolor', NULL, 'Chưa cấy microchip.', '2026-11-12T04:10:00Z', '2026-11-12T04:10:00Z');

INSERT INTO cases (
  id, case_number, customer_id, pet_id, destination_country_code, destination_template_id,
  service_type, current_stage, stage_status, owner_sales_id, owner_document_id, owner_operation_id,
  travel_date, origin_airport, notes, quote_amount, deposit_amount, currency, created_at, updated_at
) VALUES
  ('case_jp_milo', 'PV-2026-0001', 'cus_an', 'pet_milo', 'JP', 'dst_jp', 'relocation', 'documents', 'in_progress',
   'usr_sales', 'usr_docs', 'usr_ops', '2027-03-15', 'SGN', 'Đang kiểm tra giấy sức khỏe.', 25000000, 15000000, 'VND',
   '2026-10-16T08:30:00Z', '2026-11-10T14:00:00Z'),
  ('case_us_luna', 'PV-2026-0002', 'cus_binh', 'pet_luna', 'US', 'dst_us', 'relocation', 'deposit', 'waiting',
   'usr_sales', 'usr_docs', 'usr_ops', '2027-01-20', 'HAN', 'Chờ thanh toán cọc.', 18000000, 8000000, 'VND',
   '2026-11-02T11:00:00Z', '2026-11-05T16:20:00Z');

INSERT INTO case_stages (id, case_id, stage_key, status, entered_at, completed_at, completed_by, notes) VALUES
  ('cs1_lead', 'case_jp_milo', 'lead', 'done', '2026-10-16T08:30:00Z', '2026-10-18T09:00:00Z', 'usr_sales', 'Mở hồ sơ'),
  ('cs1_quote', 'case_jp_milo', 'consult_quote', 'done', '2026-10-18T09:00:00Z', '2026-10-20T09:00:00Z', 'usr_sales', NULL),
  ('cs1_dep', 'case_jp_milo', 'deposit', 'done', '2026-10-20T09:00:00Z', '2026-10-21T03:00:00Z', 'usr_sales', 'Đã nhận cọc'),
  ('cs1_docs', 'case_jp_milo', 'documents', 'in_progress', '2026-10-21T03:00:00Z', NULL, NULL, 'Đang kiểm tra'),
  ('cs1_ops', 'case_jp_milo', 'operation', 'pending', NULL, NULL, NULL, NULL),
  ('cs1_fly', 'case_jp_milo', 'flight', 'pending', NULL, NULL, NULL, NULL),
  ('cs1_done', 'case_jp_milo', 'complete', 'pending', NULL, NULL, NULL, NULL),
  ('cs2_lead', 'case_us_luna', 'lead', 'done', '2026-11-02T11:00:00Z', '2026-11-03T08:00:00Z', 'usr_sales', 'Mở hồ sơ'),
  ('cs2_quote', 'case_us_luna', 'consult_quote', 'done', '2026-11-03T08:00:00Z', '2026-11-05T16:20:00Z', 'usr_sales', NULL),
  ('cs2_dep', 'case_us_luna', 'deposit', 'in_progress', '2026-11-05T16:20:00Z', NULL, NULL, 'Chờ cọc'),
  ('cs2_docs', 'case_us_luna', 'documents', 'pending', NULL, NULL, NULL, NULL),
  ('cs2_ops', 'case_us_luna', 'operation', 'pending', NULL, NULL, NULL, NULL),
  ('cs2_fly', 'case_us_luna', 'flight', 'pending', NULL, NULL, NULL, NULL),
  ('cs2_done', 'case_us_luna', 'complete', 'pending', NULL, NULL, NULL, NULL);

INSERT INTO case_stage_history (id, case_id, from_stage, to_stage, changed_by, note, created_at) VALUES
  ('csh_1', 'case_jp_milo', NULL, 'lead', 'usr_sales', 'Mở hồ sơ', '2026-10-16T08:30:00Z'),
  ('csh_2', 'case_jp_milo', 'lead', 'consult_quote', 'usr_sales', NULL, '2026-10-18T09:00:00Z'),
  ('csh_3', 'case_jp_milo', 'consult_quote', 'deposit', 'usr_sales', NULL, '2026-10-20T09:00:00Z'),
  ('csh_4', 'case_jp_milo', 'deposit', 'documents', 'usr_sales', 'Đã nhận cọc', '2026-10-21T03:00:00Z'),
  ('csh_5', 'case_us_luna', NULL, 'lead', 'usr_sales', 'Mở hồ sơ', '2026-11-02T11:00:00Z'),
  ('csh_6', 'case_us_luna', 'lead', 'consult_quote', 'usr_sales', NULL, '2026-11-03T08:00:00Z'),
  ('csh_7', 'case_us_luna', 'consult_quote', 'deposit', 'usr_sales', NULL, '2026-11-05T16:20:00Z');

INSERT INTO documents (
  id, case_id, pet_id, doc_type, title, review_status, uploaded_by, reviewed_by, reviewed_at, review_notes, created_at, updated_at
) VALUES
  ('doc_milo_chip', 'case_jp_milo', 'pet_milo', 'microchip_cert', 'Giấy microchip Milo', 'approved', 'usr_docs', 'usr_docs', '2026-10-22T09:00:00Z', 'Hợp lệ', '2026-10-21T10:00:00Z', '2026-10-22T09:00:00Z'),
  ('doc_milo_health', 'case_jp_milo', 'pet_milo', 'health_cert', 'Giấy sức khỏe Milo', 'in_review', 'usr_sales', NULL, NULL, NULL, '2026-11-10T13:50:00Z', '2026-11-10T13:50:00Z');

INSERT INTO tasks (id, case_id, title, description, task_type, status, due_at, assignee_id, created_by, created_at, updated_at) VALUES
  ('tsk_1', 'case_jp_milo', 'Duyệt giấy sức khỏe', 'Kiểm tra bản scan giấy sức khỏe mới tải lên.', 'other', 'open', '2026-11-28T00:00:00Z', 'usr_docs', 'usr_sales', '2026-11-10T14:10:00Z', '2026-11-10T14:10:00Z'),
  ('tsk_2', 'case_us_luna', 'Nhắc khách chuyển cọc', NULL, 'reminder', 'open', '2026-11-30T00:00:00Z', 'usr_sales', 'usr_docs', '2026-11-06T01:00:00Z', '2026-11-06T01:00:00Z');

INSERT INTO payments (id, case_id, kind, amount, currency, method, paid_at, reference, notes, recorded_by, created_at, updated_at) VALUES
  ('pay_1', 'case_jp_milo', 'deposit', 15000000, 'VND', 'bank_transfer', '2026-10-18T12:00:00Z', 'CK-AN-001', 'Đợt 1', 'usr_sales', '2026-10-18T12:05:00Z', '2026-10-18T12:05:00Z'),
  ('pay_2', 'case_us_luna', 'deposit', 8000000, 'VND', 'bank_transfer', NULL, NULL, 'Cọc chưa thanh toán', 'usr_sales', '2026-11-05T16:30:00Z', '2026-11-05T16:30:00Z');

INSERT INTO activity_logs (id, actor_user_id, action, entity_type, entity_id, case_id, summary, after_json, created_at) VALUES
  ('aud_1', 'usr_sales', 'create', 'case', 'case_jp_milo', 'case_jp_milo', 'Mở hồ sơ PV-2026-0001', '{"case_number":"PV-2026-0001"}', '2026-10-16T08:30:00Z');

UPDATE customers SET referred_by_user_id = 'usr_partner' WHERE id = 'cus_chi';

-- ---------------------------------------------------------------------------
-- Demo v1.2 (cần migration 0004): nhiều chủ, ticket, báo giá / cọc, người giữ hồ sơ, mốc thời gian.
-- Chỉ local. KHÔNG chạy --remote.
-- ---------------------------------------------------------------------------
INSERT INTO customers (id, full_name, phone, email, source, source_detail, city, notes, status, owner_user_id, created_at, updated_at) VALUES
  ('cus_hoa', 'Đỗ Minh Hòa', '0903111222', 'hoa.do@example.com', 'referral', 'Chồng chị An', 'Hồ Chí Minh', 'Đồng sở hữu Milo, nhận bé ở Tokyo.', 'active', 'usr_sales', '2026-10-16T09:00:00Z', '2026-10-16T09:00:00Z');

INSERT OR IGNORE INTO pet_owners (id, pet_id, customer_id, relation, is_primary, notes, created_by, created_at, updated_at) VALUES
  ('po_demo_milo_hoa', 'pet_milo', 'cus_hoa', 'receiver', 0, 'Nhận bé tại sân bay Narita', 'usr_sales', '2026-10-16T09:00:00Z', '2026-10-16T09:00:00Z');

INSERT INTO cases (
  id, case_number, customer_id, pet_id, destination_country_code, destination_template_id,
  service_type, current_stage, stage_status, owner_sales_id, owner_document_id, owner_operation_id,
  travel_date, origin_airport, notes, quote_amount, currency, quote_date, created_at, updated_at
) VALUES
  ('case_eu_cocoa', 'PV-2026-0003', 'cus_chi', 'pet_cocoa', 'EU', 'dst_eu', 'relocation', 'consult_quote', 'in_progress',
   'usr_sales', 'usr_docs', 'usr_ops', '2026-12-18', 'DAD', 'Khách cân nhắc báo giá Đức.', 32000000, 'VND', '2026-11-20',
   '2026-11-14T04:00:00Z', '2026-11-20T09:00:00Z');

INSERT INTO case_stages (id, case_id, stage_key, status, entered_at, completed_at, completed_by, notes) VALUES
  ('cs3_lead', 'case_eu_cocoa', 'lead', 'done', '2026-11-14T04:00:00Z', '2026-11-18T04:00:00Z', 'usr_sales', 'Mở hồ sơ'),
  ('cs3_quote', 'case_eu_cocoa', 'consult_quote', 'in_progress', '2026-11-18T04:00:00Z', NULL, NULL, NULL),
  ('cs3_dep', 'case_eu_cocoa', 'deposit', 'pending', NULL, NULL, NULL, NULL),
  ('cs3_docs', 'case_eu_cocoa', 'documents', 'pending', NULL, NULL, NULL, NULL),
  ('cs3_ops', 'case_eu_cocoa', 'operation', 'pending', NULL, NULL, NULL, NULL),
  ('cs3_fly', 'case_eu_cocoa', 'flight', 'pending', NULL, NULL, NULL, NULL),
  ('cs3_done', 'case_eu_cocoa', 'complete', 'pending', NULL, NULL, NULL, NULL);

UPDATE cases SET quote_date = '2026-10-18', deposit_status = 'deposited', deposit_date = '2026-10-18',
  custody_holder_type = 'staff', custody_holder_user_id = 'usr_docs', custody_since = '2026-11-10T03:00:00Z'
WHERE id = 'case_jp_milo';
UPDATE cases SET quote_date = '2026-11-03', custody_holder_type = 'customer', custody_holder_name = 'Trần Văn Bình', custody_since = '2026-11-03T08:00:00Z'
WHERE id = 'case_us_luna';
UPDATE cases SET custody_holder_type = 'vet_clinic', custody_holder_name = 'Phòng khám thú y mẫu', custody_since = '2026-11-20T02:00:00Z'
WHERE id = 'case_eu_cocoa';

INSERT INTO document_custody_log (id, case_id, from_type, from_user_id, from_name, to_type, to_user_id, to_name, moved_at, note, recorded_by, created_at) VALUES
  ('cdl_demo_1', 'case_jp_milo', NULL, NULL, NULL, 'customer', NULL, 'Nguyễn Thị An', '2026-10-21T03:00:00Z', 'Khách giữ sổ tiêm gốc', 'usr_sales', '2026-10-21T03:00:00Z'),
  ('cdl_demo_2', 'case_jp_milo', 'customer', NULL, 'Nguyễn Thị An', 'staff', 'usr_docs', NULL, '2026-11-10T03:00:00Z', 'Nhận sổ tiêm + giấy chip gốc tại văn phòng', 'usr_docs', '2026-11-10T03:00:00Z'),
  ('cdl_demo_3', 'case_eu_cocoa', NULL, NULL, NULL, 'vet_clinic', NULL, 'Phòng khám thú y mẫu', '2026-11-20T02:00:00Z', 'Phòng khám giữ để cấy chip', 'usr_sales', '2026-11-20T02:00:00Z');

INSERT INTO case_tracking_log (id, case_id, field, old_value, new_value, note, changed_by, created_at) VALUES
  ('ctl_demo_1', 'case_jp_milo', 'quote_amount', NULL, '25000000', 'Báo giá ban đầu', 'usr_sales', '2026-10-18T09:00:00Z'),
  ('ctl_demo_2', 'case_jp_milo', 'deposit_status', 'none', 'deposited', 'Nhận cọc 15tr', 'usr_sales', '2026-10-18T12:05:00Z'),
  ('ctl_demo_3', 'case_eu_cocoa', 'quote_amount', '35000000', '32000000', 'Giảm sau khi đổi sang AVIH', 'usr_sales', '2026-11-20T09:00:00Z');

INSERT INTO case_milestones (id, case_id, milestone_key, label, planned_date, actual_date, sort_order, created_by, created_at, updated_at) VALUES
  ('mst_d1', 'case_jp_milo', 'microchip', 'Cấy microchip', '2026-10-12', '2026-10-12', 10, 'usr_docs', '2026-10-21T03:00:00Z', '2026-10-21T03:00:00Z'),
  ('mst_d2', 'case_jp_milo', 'rabies_vaccine', 'Tiêm dại', '2026-10-20', '2026-10-20', 20, 'usr_docs', '2026-10-21T03:00:00Z', '2026-10-21T03:00:00Z'),
  ('mst_d3', 'case_jp_milo', 'titer_sample', 'Lấy mẫu titer', '2026-11-05', '2026-11-06', 30, 'usr_docs', '2026-10-21T03:00:00Z', '2026-11-06T03:00:00Z'),
  ('mst_d4', 'case_jp_milo', 'titer_result', 'Kết quả titer', '2026-11-25', NULL, 40, 'usr_docs', '2026-10-21T03:00:00Z', '2026-10-21T03:00:00Z'),
  ('mst_d5', 'case_jp_milo', 'health_cert', 'Giấy chứng nhận sức khỏe', '2027-03-05', NULL, 50, 'usr_docs', '2026-10-21T03:00:00Z', '2026-10-21T03:00:00Z'),
  ('mst_d6', 'case_jp_milo', 'authority_endorsement', 'Chi cục xác nhận', '2027-03-10', NULL, 60, 'usr_docs', '2026-10-21T03:00:00Z', '2026-10-21T03:00:00Z'),
  ('mst_d7', 'case_jp_milo', 'flight', 'Ngày bay', '2027-03-15', NULL, 70, 'usr_docs', '2026-10-21T03:00:00Z', '2026-10-21T03:00:00Z'),
  ('mst_d8', 'case_us_luna', 'microchip', 'Cấy microchip', '2026-11-04', '2026-11-04', 10, 'usr_docs', '2026-11-05T03:00:00Z', '2026-11-05T03:00:00Z'),
  ('mst_d9', 'case_us_luna', 'rabies_vaccine', 'Tiêm dại', '2026-12-02', NULL, 20, 'usr_docs', '2026-11-05T03:00:00Z', '2026-11-05T03:00:00Z'),
  ('mst_d10', 'case_us_luna', 'cdc_form', 'CDC Dog Import Form', '2026-12-28', NULL, 30, 'usr_docs', '2026-11-05T03:00:00Z', '2026-11-05T03:00:00Z'),
  ('mst_d11', 'case_us_luna', 'flight', 'Ngày bay', '2027-01-20', NULL, 40, 'usr_docs', '2026-11-05T03:00:00Z', '2026-11-05T03:00:00Z'),
  ('mst_d12', 'case_eu_cocoa', 'microchip', 'Cấy microchip', '2026-11-28', NULL, 10, 'usr_docs', '2026-11-20T03:00:00Z', '2026-11-20T03:00:00Z'),
  ('mst_d13', 'case_eu_cocoa', 'rabies_vaccine', 'Tiêm dại', '2026-11-30', NULL, 20, 'usr_docs', '2026-11-20T03:00:00Z', '2026-11-20T03:00:00Z'),
  ('mst_d14', 'case_eu_cocoa', 'titer_sample', 'Lấy mẫu titer', '2026-12-04', NULL, 30, 'usr_docs', '2026-11-20T03:00:00Z', '2026-11-20T03:00:00Z'),
  ('mst_d15', 'case_eu_cocoa', 'health_cert', 'Giấy chứng nhận sức khỏe', '2026-12-14', NULL, 40, 'usr_docs', '2026-11-20T03:00:00Z', '2026-11-20T03:00:00Z'),
  ('mst_d16', 'case_eu_cocoa', 'authority_endorsement', 'Chi cục xác nhận', '2026-12-16', NULL, 50, 'usr_docs', '2026-11-20T03:00:00Z', '2026-11-20T03:00:00Z'),
  ('mst_d17', 'case_eu_cocoa', 'flight', 'Ngày bay', '2026-12-18', NULL, 60, 'usr_docs', '2026-11-20T03:00:00Z', '2026-11-20T03:00:00Z');

INSERT INTO tickets (id, ticket_number, case_id, pet_id, document_id, customer_id, ticket_type, priority, status, title, description, assignee_id, reporter_id, due_date, created_at, updated_at) VALUES
  ('tkt_demo_1', 'TK-2026-0001', 'case_jp_milo', 'pet_milo', NULL, 'cus_an', 'titer_lab', 'high', 'in_progress', 'Kết quả titer Milo chưa về', 'Lab báo trễ, cần hỏi lại để kịp mốc 180 ngày đi Nhật.', 'usr_docs', 'usr_docs', '2026-11-27', '2026-11-25T03:00:00Z', '2026-11-25T03:00:00Z'),
  ('tkt_demo_2', 'TK-2026-0002', 'case_us_luna', 'pet_luna', NULL, 'cus_binh', 'payment', 'normal', 'waiting_customer', 'Khách chưa chuyển cọc', NULL, 'usr_sales', 'usr_sales', '2026-11-24', '2026-11-20T03:00:00Z', '2026-11-20T03:00:00Z'),
  ('tkt_demo_3', 'TK-2026-0003', 'case_jp_milo', 'pet_milo', 'doc_milo_health', 'cus_an', 'doc_issue', 'urgent', 'open', 'Giấy sức khỏe ghi sai số chip', 'Số chip trên giấy thiếu 1 chữ số, cần phòng khám cấp lại.', 'usr_docs', 'usr_docs', '2026-11-28', '2026-11-26T02:00:00Z', '2026-11-26T02:00:00Z');

INSERT INTO ticket_comments (id, ticket_id, author_id, kind, body, created_at) VALUES
  ('tcm_demo_1', 'tkt_demo_1', 'usr_docs', 'system', 'Tạo ticket (Mới)', '2026-11-25T03:00:00Z'),
  ('tcm_demo_2', 'tkt_demo_1', 'usr_docs', 'comment', 'Đã gọi lab, hẹn trả kết quả trước 27/11.', '2026-11-25T08:00:00Z'),
  ('tcm_demo_3', 'tkt_demo_2', 'usr_sales', 'comment', 'Đã nhắn Zalo nhắc khách.', '2026-11-21T03:00:00Z');
