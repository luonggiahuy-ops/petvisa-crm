-- Petvisa CRM v1 follow-up (không sửa 0001_init.sql).
-- 1) Luật chuyển giai đoạn theo chốt của anh Huy.
-- 2) Cột HH/CK có thể chỉnh bởi admin; ghi nhận khi complete, chi trả sau khi thanh toán đủ.
-- 3) Đối tác/bác sĩ (viewer) gắn khách giới thiệu.
-- 4) Mẫu yêu cầu nhập cảnh EU và Mỹ, kèm URL nguồn và ghi chú chưa chắc.
-- 5) Hủy case (admin) bằng cờ, không đổi CHECK current_stage của 0001.

-- ---------------------------------------------------------------------------
-- Người dùng đối tác / bác sĩ giới thiệu
-- ---------------------------------------------------------------------------
ALTER TABLE users ADD COLUMN user_kind TEXT NOT NULL DEFAULT 'internal';
ALTER TABLE users ADD COLUMN partner_org TEXT;

ALTER TABLE customers ADD COLUMN referred_by_user_id TEXT REFERENCES users(id);
CREATE INDEX IF NOT EXISTS idx_customers_referred_by ON customers (referred_by_user_id);

-- ---------------------------------------------------------------------------
-- Case: hủy (admin), tách phí để tính HH theo dòng dịch vụ
-- ---------------------------------------------------------------------------
ALTER TABLE cases ADD COLUMN is_cancelled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE cases ADD COLUMN cancelled_at TEXT;
ALTER TABLE cases ADD COLUMN cancelled_by TEXT REFERENCES users(id);
ALTER TABLE cases ADD COLUMN cancel_reason TEXT;
ALTER TABLE cases ADD COLUMN fee_service_vnd INTEGER;
ALTER TABLE cases ADD COLUMN fee_owner_ticket_vnd INTEGER;
ALTER TABLE cases ADD COLUMN fee_pet_space_vnd INTEGER;

CREATE INDEX IF NOT EXISTS idx_cases_cancelled ON cases (is_cancelled);

-- ---------------------------------------------------------------------------
-- Template điểm đến: nguồn chính thức + cảnh báo
-- ---------------------------------------------------------------------------
ALTER TABLE destination_templates ADD COLUMN source_urls TEXT;
ALTER TABLE destination_templates ADD COLUMN uncertainty_notes TEXT;
ALTER TABLE destination_templates ADD COLUMN last_verified_on TEXT;

-- ---------------------------------------------------------------------------
-- HH/CK: cấu trúc chỉnh được, cộng dồn lúc complete, được chi khi thanh toán đủ
-- ---------------------------------------------------------------------------
ALTER TABLE commission_rules ADD COLUMN beneficiary_type TEXT;
ALTER TABLE commission_rules ADD COLUMN beneficiary_role TEXT;
ALTER TABLE commission_rules ADD COLUMN beneficiary_user_id TEXT REFERENCES users(id);
ALTER TABLE commission_rules ADD COLUMN basis_type TEXT;
ALTER TABLE commission_rules ADD COLUMN service_line TEXT;
ALTER TABLE commission_rules ADD COLUMN percent_bps INTEGER;
ALTER TABLE commission_rules ADD COLUMN fixed_amount_vnd INTEGER;
ALTER TABLE commission_rules ADD COLUMN accrue_event TEXT NOT NULL DEFAULT 'complete';
ALTER TABLE commission_rules ADD COLUMN payable_when TEXT NOT NULL DEFAULT 'full_payment';
ALTER TABLE commission_rules ADD COLUMN is_sample INTEGER NOT NULL DEFAULT 0;

ALTER TABLE commissions ADD COLUMN service_line TEXT;
ALTER TABLE commissions ADD COLUMN accrued_at TEXT;
ALTER TABLE commissions ADD COLUMN is_payable INTEGER NOT NULL DEFAULT 0;
ALTER TABLE commissions ADD COLUMN approved_by TEXT REFERENCES users(id);
ALTER TABLE commissions ADD COLUMN approved_at TEXT;
ALTER TABLE commissions ADD COLUMN paid_at TEXT;
ALTER TABLE commissions ADD COLUMN paid_reference TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_commissions_unique_rule_user
  ON commissions (case_id, rule_id, user_id);

-- Placeholder 0001 chưa có cách tính. Tắt và thay bằng bộ MẪU (admin sửa được).
UPDATE commission_rules
SET is_active = 0,
    notes = 'Đã thay bằng bộ quy tắc MẪU (is_sample=1) trong migration 0002. Giữ lại để đối chiếu. Admin có thể xóa hoặc chỉnh.',
    updated_at = '2026-11-26T00:00:00Z'
WHERE code = 'HH_CK_V1';

INSERT INTO commission_rules (
  id, code, name, effective_from, effective_to, rule_json, is_active, notes,
  created_at, updated_at,
  beneficiary_type, beneficiary_role, beneficiary_user_id,
  basis_type, service_line, percent_bps, fixed_amount_vnd,
  accrue_event, payable_when, is_sample
) VALUES
  (
    'rule_sample_sales_service',
    'SAMPLE_HH_SALES_DICH_VU',
    'MẪU — Hoa hồng Sales trên phí dịch vụ (5%)',
    '2026-11-01',
    NULL,
    NULL,
    1,
    'MẪU, chưa phải bảng HH/CK chính thức. Tính 5% trên fee_service_vnd (nếu trống thì dùng quote_amount). Người hưởng: owner_sales_id. Ghi nhận khi case complete; chỉ được chi sau khi khách thanh toán đủ. Admin được phép sửa.',
    '2026-11-01T00:00:00Z',
    '2026-11-01T00:00:00Z',
    'role',
    'sales',
    NULL,
    'percent_service_fee',
    'service_fee',
    500,
    NULL,
    'complete',
    'full_payment',
    1
  ),
  (
    'rule_sample_sales_ticket',
    'SAMPLE_HH_SALES_VE_CHU',
    'MẪU — Hoa hồng cố định dòng vé chủ (200.000 đ/case)',
    '2026-11-01',
    NULL,
    NULL,
    1,
    'MẪU. Chỉ tính khi fee_owner_ticket_vnd > 0. Admin được phép sửa mức cố định.',
    '2026-11-01T00:00:00Z',
    '2026-11-01T00:00:00Z',
    'role',
    'sales',
    NULL,
    'fixed_per_service_line',
    'owner_ticket',
    NULL,
    200000,
    'complete',
    'full_payment',
    1
  ),
  (
    'rule_sample_sales_petc',
    'SAMPLE_HH_SALES_PETC',
    'MẪU — Hoa hồng cố định chỗ thú cabin PETC (300.000 đ/case)',
    '2026-11-01',
    NULL,
    NULL,
    1,
    'MẪU. Chỉ tính khi pet_travel_mode = petc và fee_pet_space_vnd > 0.',
    '2026-11-01T00:00:00Z',
    '2026-11-01T00:00:00Z',
    'role',
    'sales',
    NULL,
    'fixed_per_service_line',
    'petc',
    NULL,
    300000,
    'complete',
    'full_payment',
    1
  ),
  (
    'rule_sample_sales_avih',
    'SAMPLE_HH_SALES_AVIH',
    'MẪU — Hoa hồng cố định chỗ thú AVIH (500.000 đ/case)',
    '2026-11-01',
    NULL,
    NULL,
    1,
    'MẪU. Chỉ tính khi pet_travel_mode = avih và fee_pet_space_vnd > 0.',
    '2026-11-01T00:00:00Z',
    '2026-11-01T00:00:00Z',
    'role',
    'sales',
    NULL,
    'fixed_per_service_line',
    'avih',
    NULL,
    500000,
    'complete',
    'full_payment',
    1
  ),
  (
    'rule_sample_sales_package',
    'SAMPLE_HH_SALES_TRON_GOI',
    'MẪU — Hoa hồng cố định gói trọn gói relocation (0 đ — tắt sẵn)',
    '2026-11-01',
    NULL,
    NULL,
    0,
    'MẪU, đang tắt (is_active=0). Ví dụ dòng trọn gói. Admin bật và điền số tiền khi chốt bảng thật.',
    '2026-11-01T00:00:00Z',
    '2026-11-01T00:00:00Z',
    'role',
    'sales',
    NULL,
    'fixed_per_service_line',
    'package',
    NULL,
    0,
    'complete',
    'full_payment',
    1
  ),
  (
    'rule_sample_partner_referral',
    'SAMPLE_CK_DOI_TAC_GIOI_THIEU',
    'MẪU — Chiết khấu đối tác/bác sĩ giới thiệu (1.000.000 đ/case)',
    '2026-11-01',
    NULL,
    NULL,
    1,
    'MẪU. Người hưởng là customers.referred_by_user_id (viewer/đối tác). Ghi nhận lúc complete; chi sau khi thanh toán đủ.',
    '2026-11-01T00:00:00Z',
    '2026-11-01T00:00:00Z',
    'partner',
    'viewer',
    NULL,
    'fixed_per_case',
    NULL,
    NULL,
    1000000,
    'complete',
    'full_payment',
    1
  );

-- ---------------------------------------------------------------------------
-- Workflow: Sales tới deposit; Hồ sơ lo documents; Operation lo operation/flight;
-- chỉ Admin đóng (complete) hoặc hủy (API cancel, không phải stage trong CHECK 0001).
-- Admin nằm trong mọi luật. Xóa luật cũ rồi ghi lại.
-- ---------------------------------------------------------------------------
DELETE FROM workflow_transitions;

INSERT INTO workflow_transitions (id, from_stage, to_stage, allowed_roles) VALUES
  ('tr_lead_quote', 'lead', 'consult_quote', '["admin","sales"]'),
  ('tr_quote_deposit', 'consult_quote', 'deposit', '["admin","sales"]'),
  ('tr_quote_lead', 'consult_quote', 'lead', '["admin","sales"]'),
  ('tr_deposit_quote', 'deposit', 'consult_quote', '["admin","sales"]'),
  ('tr_deposit_docs', 'deposit', 'documents', '["admin","document_staff"]'),
  ('tr_docs_ops', 'documents', 'operation', '["admin","document_staff"]'),
  ('tr_docs_deposit', 'documents', 'deposit', '["admin","document_staff"]'),
  ('tr_ops_flight', 'operation', 'flight', '["admin","operation"]'),
  ('tr_ops_docs', 'operation', 'documents', '["admin","operation","document_staff"]'),
  ('tr_flight_ops', 'flight', 'operation', '["admin","operation"]'),
  ('tr_flight_done', 'flight', 'complete', '["admin"]');

-- ---------------------------------------------------------------------------
-- User đối tác mẫu + gắn giới thiệu (phù hợp cả DB đã seed lẫn cài mới)
-- ---------------------------------------------------------------------------
INSERT OR IGNORE INTO users (id, email, full_name, role, is_active, user_kind, partner_org, created_at, updated_at)
VALUES (
  'usr_partner',
  'partner@petvisa.local',
  'Bác sĩ đối tác (mẫu)',
  'viewer',
  1,
  'partner',
  'Phòng khám thú y mẫu',
  '2026-10-01T00:00:00Z',
  '2026-10-01T00:00:00Z'
);

UPDATE users SET user_kind = 'internal' WHERE id IN ('usr_admin', 'usr_sales', 'usr_docs', 'usr_ops', 'usr_viewer');
UPDATE users SET user_kind = 'partner', partner_org = 'Phòng khám thú y mẫu' WHERE id = 'usr_partner';
UPDATE customers SET referred_by_user_id = 'usr_partner' WHERE id = 'cus_chi';

-- ---------------------------------------------------------------------------
-- Mẫu yêu cầu nhập cảnh EU (từ VN) và Mỹ — nguồn chính thức, ghi chú chỗ chưa chắc
-- last_verified_on: 2026-11-26
-- ---------------------------------------------------------------------------
INSERT INTO destination_templates (
  id, country_code, country_name, entry_type,
  requires_microchip, requires_rabies_vaccine, rabies_min_age_days, rabies_wait_days,
  requires_titer, titer_lab_notes, titer_wait_days,
  requires_health_cert, health_cert_validity_days,
  requires_import_permit, requires_quarantine, quarantine_notes,
  endorsing_authority_notes, other_notes, is_active,
  source_urls, uncertainty_notes, last_verified_on,
  created_at, updated_at
) VALUES (
  'dst_eu',
  'EU',
  'Liên minh châu Âu (nhập từ nước thứ ba, diện phi thương mại)',
  'non_commercial_third_country',
  1, 1, 84, 21,
  1,
  'Bắt buộc vì Việt Nam không nằm trong Phụ lục I hoặc II của Quy định thực thi (EU) 2026/636 (cập nhật bởi (EU) 2026/1228: Montenegro, Serbia được thêm; Việt Nam không có trong danh sách đã kiểm tra). Mẫu máu lấy ít nhất 30 ngày sau tiêm dại đầu hoặc trong chuỗi tiêm còn hiệu lực; kết quả >= 0,5 IU/ml tại phòng lab được EU chỉ định; bản sao báo cáo đính kèm giấy chứng nhận. Không cần làm lại nếu sau đó tiêm nhắc đúng hạn. Công thức thời gian: mẫu phải được lấy không ít hơn 90 ngày TRƯỚC ngày cấp giấy chứng nhận sức khỏe (không phải 90 ngày trước ngày bay — giấy chỉ còn hiệu lực 10 ngày khi nhập cảnh).',
  90,
  1, 10,
  0, 0, NULL,
  'EU yêu cầu giấy do bác sĩ thú y chính thức hoặc bác sĩ được ủy quyền lập, sau đó được cơ quan thú y có thẩm quyền của nước xuất khẩu xác nhận (competent authority). Tên cơ quan cụ thể tại Việt Nam: CHƯA CHỐT TRÊN NGUỒN EU — xem uncertainty_notes.',
  'Áp dụng chó, mèo, chồn sương. Chủ đi cùng (hoặc người được ủy quyền, chủ đi trong vòng 5 ngày trước/sau). Tối đa 5 con/xe trừ trường hợp triển lãm/thi đấu. Microchip theo thông số kỹ thuật Điều 70a, điểm (a), Quy định ủy quyền (EU) 2019/2035 (đã sửa đổi) — thường là chip chuẩn ISO 11784/11785 nhưng văn bản EU 2026 dẫn Điều 70a chứ không ghi ISO ngay trên trang hướng dẫn. Tiêm dại: ít nhất 12 tuần tuổi; không tiêm trước ngày cấy/đọc chip; hiệu lực bắt đầu không sớm hơn 21 ngày sau mũi đầu. Giấy chứng nhận: mẫu Phụ lục III Quy định thực thi (EU) 2026/705; hiệu lực 10 ngày đến kiểm tra tại cửa khẩu du khách (cộng thêm thời gian đi biển nếu có). Mẫu cũ 577/2013 còn dùng nếu cấp trước 01/10/2026. Chó (không phải mèo/chồn) vào Phần Lan, Ireland, Malta, Bắc Ireland và Na Uy phải tẩy Echinococcus 24–120 giờ trước khi nhập. Phải qua travellers point of entry. Quy định nền: (EU) 2026/131.',
  1,
  '[{"title":"EC Food Safety: Bringing a pet into the EU from a non-EU country","url":"https://food.ec.europa.eu/animals/live-animal-movements/dogs-cats-and-ferrets/bringing-pet-eu-non-eu-country_en"},{"title":"EC Food Safety: Listing of territories and non-EU countries (titer derogation)","url":"https://food.ec.europa.eu/animals/live-animal-movements/dogs-cats-and-ferrets/listing-territories-and-non-eu-countries_en"},{"title":"EC Food Safety: Designated laboratories for rabies antibody titration tests","url":"https://food.ec.europa.eu/animals/live-animal-movements/dogs-cats-and-ferrets/designated-laboratories-performing-rabies-antibody-titration-tests_en"}]',
  'CHƯA CHẮC / cần xác nhận khi làm hồ sơ thật: (1) Tên cơ quan xác nhận giấy tại Việt Nam. EU chỉ nói “competent authority”. Thực tế đội từng làm việc với Chi cục Chăn nuôi và Thú y vùng miền Nam/Bắc hoặc Chi cục Thú y vùng (Cục Thú y); tên đơn vị có thể đã đổi sau sắp xếp bộ máy — phải xác nhận với cơ quan thú y hiện hành, không in sẵn lên giấy khách. (2) Điều 70a Quy định 2019/2035: trang EU không chép đầy đủ thông số ISO 11784/11785; nên đối chiếu văn bản gốc trước khi khẳng định chuẩn chip. (3) Thời gian 90 ngày được tính đến ngày CẤP giấy, không phải ngày hạ cánh; quy trình cũ hay nói “chờ 3 tháng rồi mới bay” — giải thích đúng cho khách. (4) Nước thành viên có thể có yêu cầu thêm (tẩy giun, hãng bay, tranship). (5) Diện thương mại / quá 5 con đi theo điều kiện nhập động vật, không phải quy tắc pet phi thương mại này. Danh sách nước được miễn titer có thể được EU sửa (đã có (EU) 2026/1228); kiểm tra lại listing trước từng case.',
  '2026-11-26',
  '2026-11-26T00:00:00Z',
  '2026-11-26T00:00:00Z'
)
ON CONFLICT(id) DO UPDATE SET
  country_name = excluded.country_name,
  entry_type = excluded.entry_type,
  requires_microchip = excluded.requires_microchip,
  requires_rabies_vaccine = excluded.requires_rabies_vaccine,
  rabies_min_age_days = excluded.rabies_min_age_days,
  rabies_wait_days = excluded.rabies_wait_days,
  requires_titer = excluded.requires_titer,
  titer_lab_notes = excluded.titer_lab_notes,
  titer_wait_days = excluded.titer_wait_days,
  requires_health_cert = excluded.requires_health_cert,
  health_cert_validity_days = excluded.health_cert_validity_days,
  endorsing_authority_notes = excluded.endorsing_authority_notes,
  other_notes = excluded.other_notes,
  source_urls = excluded.source_urls,
  uncertainty_notes = excluded.uncertainty_notes,
  last_verified_on = excluded.last_verified_on,
  updated_at = excluded.updated_at,
  is_active = 1;

INSERT INTO destination_templates (
  id, country_code, country_name, entry_type,
  requires_microchip, requires_rabies_vaccine, rabies_min_age_days, rabies_wait_days,
  requires_titer, titer_lab_notes, titer_wait_days,
  requires_health_cert, health_cert_validity_days,
  requires_import_permit, requires_quarantine, quarantine_notes,
  endorsing_authority_notes, other_notes, is_active,
  source_urls, uncertainty_notes, last_verified_on,
  created_at, updated_at
) VALUES (
  'dst_us',
  'US',
  'Hoa Kỳ',
  'cdc_dog_high_risk',
  1, 1, 84, 28,
  1,
  'CHÓ từ quốc gia nguy cơ dại cao (Việt Nam có trong danh sách CDC, trang cập nhật 15/04/2026; Đại sứ quán Mỹ tại Việt Nam cũng nêu Việt Nam là high-risk): nếu tiêm dại ở nước ngoài, cần báo cáo huyết thanh dại từ phòng lab CDC-approved HOẶC cách ly 28 ngày tại cơ sở chăm sóc động vật đăng ký CDC. Máu lấy ít nhất 30 ngày sau mũi dại hợp lệ đầu và ít nhất 28 ngày trước khi nhập Mỹ (có ngoại lệ mũi nhắc nếu không gián đoạn lịch tiêm).',
  30,
  0, NULL,
  0, 0,
  'Chó tiêm ở nước ngoài từ nước high-risk: phải có lịch hẹn tại CDC-registered animal care facility. Nếu không có titer hợp lệ, lịch hẹn phải gồm cách ly 28 ngày. Nhập cảnh bằng đường hàng không tại sân bay có cơ sở đó.',
  'Chó: mẫu Certification of Foreign Rabies Vaccination and Microchip do bác sĩ thú y điền, được bác sĩ thú y chính thức của chính phủ xác nhận. CDC Dog Import Form nộp trực tuyến, biên nhận mang theo; form hoàn tất không quá 30 ngày trước ngày bay. Tài liệu tiếng Anh hoặc bản dịch công chứng.',
  'Áp dụng chính cho CHÓ (kể cả chó con, động vật hỗ trợ, chó từng ở Mỹ rồi quay lại). Mọi chó vào Mỹ từ 01/08/2024: khỏe mạnh khi đến; ít nhất 6 tháng tuổi; có microchip (cấy TRƯỚC mũi dại đang dùng, nếu không mũi dại không được chấp nhận); có biên nhận CDC Dog Import Form. Chó từng ở nước high-risk trong 6 tháng và chưa tiêm dại: bị từ chối nhập cảnh. Mũi dại đầu: từ 12 tuần tuổi; nếu là mũi đầu, phải tiêm ít nhất 28 ngày trước khi vào Mỹ. MÈO: CDC chỉ yêu cầu mèo trông khỏe khi đến, có thể bị kiểm tra; không bắt buộc giấy tiêm dại ở cấp liên bang, nhưng CDC khuyến nghị tiêm; tiểu bang/vùng đích có thể yêu cầu thêm; Hawaii và Guam có quy định cách ly riêng (kể cả từ lục địa Mỹ). USDA APHIS Veterinary Services: không có yêu cầu sức khỏe riêng khi nhập mèo cảnh. USDA/tiểu bang/hãng bay vẫn phải được kiểm tra từng case.',
  1,
  '[{"title":"CDC: Bringing a Dog into the U.S.","url":"https://www.cdc.gov/importation/dogs/"},{"title":"CDC: High-Risk Countries for Dog Rabies (updated 2026-04-15; includes Vietnam)","url":"https://www.cdc.gov/importation/dogs/high-risk-countries.html"},{"title":"CDC: Entry Requirements for Foreign-Vaccinated Dogs from High-Risk Countries","url":"https://www.cdc.gov/importation/dogs/foreign-vaccinated-high-risk-countries.html"},{"title":"CDC: Bringing an Animal into the U.S. (cats section)","url":"https://www.cdc.gov/importation/bringing-an-animal-into-the-us"},{"title":"USDA APHIS: Bring a Pet Cat (Domestic) into the United States","url":"https://www.aphis.usda.gov/pet-travel/another-country-to-us-import/cats"},{"title":"USDA APHIS: U.S. State and Territory Animal Entry Requirements","url":"https://www.aphis.usda.gov/live-animal-import/state-regulations"},{"title":"U.S. Embassy Vietnam: Health Alert – New Dog Importation Rules","url":"https://vn.usembassy.gov/health-alert-new-dog-importation-rules/"}]',
  'CHƯA CHẮC / cần xác nhận khi làm hồ sơ thật: (1) Yêu cầu CDC với chó high-risk có thể được CDC sửa; luôn mở lại trang CDC trước từng case (danh sách nước, lab được duyệt, danh sách animal care facility, sân bay). (2) Mèo: không có quy tắc liên bang thống nhất về tiêm dại — phải kiểm tra thú y tiểu bang đích và hãng bay; không suy ra từ quy tắc chó. (3) Chó nhập vì mục đích thương mại/bán lại có yêu cầu USDA thêm, khác diện thú cưng. (4) Tên cơ quan thú y Việt Nam xác nhận form CDC/USDA: chưa gắn một đơn vị cụ thể trên nguồn CDC/APHIS. (5) “ISO-compatible microchip” được Đại sứ quán Mỹ tại VN nêu; trang CDC yêu cầu chip đọc được bằng máy quét phổ thông — xác nhận loại chip với hướng dẫn CDC hiện hành.',
  '2026-11-26',
  '2026-11-26T00:00:00Z',
  '2026-11-26T00:00:00Z'
)
ON CONFLICT(id) DO UPDATE SET
  country_name = excluded.country_name,
  entry_type = excluded.entry_type,
  requires_microchip = excluded.requires_microchip,
  requires_rabies_vaccine = excluded.requires_rabies_vaccine,
  rabies_min_age_days = excluded.rabies_min_age_days,
  rabies_wait_days = excluded.rabies_wait_days,
  requires_titer = excluded.requires_titer,
  titer_lab_notes = excluded.titer_lab_notes,
  titer_wait_days = excluded.titer_wait_days,
  requires_health_cert = excluded.requires_health_cert,
  health_cert_validity_days = excluded.health_cert_validity_days,
  requires_import_permit = excluded.requires_import_permit,
  requires_quarantine = excluded.requires_quarantine,
  quarantine_notes = excluded.quarantine_notes,
  endorsing_authority_notes = excluded.endorsing_authority_notes,
  other_notes = excluded.other_notes,
  source_urls = excluded.source_urls,
  uncertainty_notes = excluded.uncertainty_notes,
  last_verified_on = excluded.last_verified_on,
  updated_at = excluded.updated_at,
  is_active = 1;

-- Đức / thành viên EU: trỏ về cùng khung EU, không nhân bản quy tắc dễ lệch.
UPDATE destination_templates
SET other_notes = COALESCE(other_notes, '') || ' Xem thêm mẫu dst_eu (EU nhập từ nước thứ ba) cho quy tắc cập nhật 2026. Đức là thành viên EU; yêu cầu nền giống khung EU, cộng tẩy giun chỉ khi đi tiếp sang FI/IE/MT/NO/Bắc Ireland.',
    source_urls = '[{"title":"EC Food Safety: Bringing a pet into the EU from a non-EU country","url":"https://food.ec.europa.eu/animals/live-animal-movements/dogs-cats-and-ferrets/bringing-pet-eu-non-eu-country_en"}]',
    last_verified_on = '2026-11-26',
    requires_titer = 1,
    titer_wait_days = 90,
    rabies_wait_days = 21,
    health_cert_validity_days = 10,
    updated_at = '2026-11-26T00:00:00Z'
WHERE id = 'dst_de';
