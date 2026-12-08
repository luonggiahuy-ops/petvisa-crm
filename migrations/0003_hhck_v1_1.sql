-- HH/CK v1.1 (hiệu lực 01/11/2026) + vai trò Kế toán.
-- Không sửa 0001/0002. Tắt bộ quy tắc MẪU của 0002.
-- Nguồn: Bang-quan-ly-thu-lao-HH-CK-Pet-Visa-v1.1 + quyết định của Giám đốc
-- (tầng CK phòng khám và quyền xem).

-- ---------------------------------------------------------------------------
-- Vai trò Kế toán: cờ is_accountant. Không rebuild bảng users vì D1 giữ ràng buộc
-- khóa ngoại (CHECK role trong 0001 chưa gồm accountant). Worker map is_accountant=1
-- thành role 'accountant' khi trả API.
-- ---------------------------------------------------------------------------
ALTER TABLE users ADD COLUMN is_accountant INTEGER NOT NULL DEFAULT 0;

INSERT OR IGNORE INTO users (
  id, email, full_name, role, is_active, user_kind, partner_org, is_accountant, created_at, updated_at
) VALUES (
  'usr_accountant', 'ketoan@petvisa.local', 'Kế toán Petvisa', 'viewer', 1, 'internal', NULL, 1,
  '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z'
);

-- ---------------------------------------------------------------------------
-- Trường hồ sơ phục vụ tính HH/CK v1.1
-- ---------------------------------------------------------------------------
ALTER TABLE cases ADD COLUMN primary_source TEXT;
ALTER TABLE cases ADD COLUMN source_locked_at TEXT;
ALTER TABLE cases ADD COLUMN source_locked_by TEXT;
ALTER TABLE cases ADD COLUMN difficulty_level TEXT;
ALTER TABLE cases ADD COLUMN difficulty_proposed_by TEXT;
ALTER TABLE cases ADD COLUMN difficulty_approved_by TEXT;
ALTER TABLE cases ADD COLUMN difficulty_approved_at TEXT;
ALTER TABLE cases ADD COLUMN net_service_fee_vnd INTEGER;
ALTER TABLE cases ADD COLUMN ticket_sell_vnd INTEGER;
ALTER TABLE cases ADD COLUMN ticket_net_vnd INTEGER;
ALTER TABLE cases ADD COLUMN ticket_fees_vnd INTEGER;
ALTER TABLE cases ADD COLUMN ticket_profit_vnd INTEGER;
ALTER TABLE cases ADD COLUMN ticket_issued_at TEXT;
ALTER TABLE cases ADD COLUMN ticket_fully_paid_at TEXT;
ALTER TABLE cases ADD COLUMN agent_margin_vnd INTEGER;
ALTER TABLE cases ADD COLUMN agent_self_found INTEGER NOT NULL DEFAULT 0;
ALTER TABLE cases ADD COLUMN agent_self_found_confirmed_by TEXT;
ALTER TABLE cases ADD COLUMN agent_self_found_confirmed_at TEXT;
ALTER TABLE cases ADD COLUMN deposit_paid_at TEXT;
ALTER TABLE cases ADD COLUMN fully_paid_at TEXT;
ALTER TABLE cases ADD COLUMN compensation_locked INTEGER NOT NULL DEFAULT 0;
ALTER TABLE cases ADD COLUMN compensation_locked_at TEXT;
ALTER TABLE cases ADD COLUMN compensation_locked_by TEXT;
ALTER TABLE cases ADD COLUMN google_review_5star INTEGER NOT NULL DEFAULT 0;
ALTER TABLE cases ADD COLUMN google_review_bonus_user_id TEXT;
ALTER TABLE cases ADD COLUMN airport_support_fee_vnd INTEGER;
ALTER TABLE cases ADD COLUMN airport_support_user_id TEXT;
ALTER TABLE cases ADD COLUMN split_sales_bps INTEGER;
ALTER TABLE cases ADD COLUMN split_ops_bps INTEGER;
ALTER TABLE cases ADD COLUMN clinic_user_id TEXT;
ALTER TABLE cases ADD COLUMN hhck_ineligible INTEGER NOT NULL DEFAULT 0;
ALTER TABLE cases ADD COLUMN hhck_ineligible_reason TEXT;

-- ---------------------------------------------------------------------------
-- Dòng hoa hồng: phân lớp, kỳ lương, clawback
-- ---------------------------------------------------------------------------
ALTER TABLE commissions ADD COLUMN component TEXT;
ALTER TABLE commissions ADD COLUMN layer TEXT;
ALTER TABLE commissions ADD COLUMN payroll_period TEXT;
ALTER TABLE commissions ADD COLUMN clawback_of TEXT;
ALTER TABLE commissions ADD COLUMN is_kiem_nhiem INTEGER;

CREATE INDEX IF NOT EXISTS idx_commissions_payroll ON commissions (payroll_period, status);
CREATE INDEX IF NOT EXISTS idx_commissions_component ON commissions (component, layer);

-- ---------------------------------------------------------------------------
-- Chính sách admin sửa được (không hard-code số trong code)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS compensation_policy (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  source_document TEXT,
  notes TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS compensation_sources (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sales_comp_rules (
  id TEXT PRIMARY KEY,
  source_code TEXT NOT NULL,
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  fixed_vnd INTEGER NOT NULL DEFAULT 0,
  net_fee_percent_bps INTEGER NOT NULL DEFAULT 0,
  ticket_share_bps INTEGER NOT NULL DEFAULT 0,
  ticket_cap_vnd INTEGER NOT NULL DEFAULT 0,
  agent_share_bps INTEGER NOT NULL DEFAULT 0,
  agent_cap_vnd INTEGER NOT NULL DEFAULT 0,
  agent_self_found_share_bps INTEGER NOT NULL DEFAULT 0,
  agent_self_found_cap_vnd INTEGER NOT NULL DEFAULT 0,
  kiem_nhiem_ops_bps INTEGER NOT NULL DEFAULT 4000,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ops_difficulty_rules (
  id TEXT PRIMARY KEY,
  level TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  criteria TEXT,
  bonus_vnd INTEGER NOT NULL,
  kiem_nhiem_bonus_vnd INTEGER NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Bậc CK phòng khám: áp dụng một mức cho TOÀN BỘ phí DV ròng trong tháng (không cộng dồn bậc).
CREATE TABLE IF NOT EXISTS clinic_ck_tiers (
  id TEXT PRIMARY KEY,
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  min_monthly_net_fee_vnd INTEGER NOT NULL,
  max_monthly_net_fee_vnd INTEGER,
  rate_bps INTEGER NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bonus_types (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  amount_vnd INTEGER,
  amount_is_fixed INTEGER NOT NULL DEFAULT 1,
  paid_to TEXT,
  source_note TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS clinic_ck_settlements (
  id TEXT PRIMARY KEY,
  clinic_user_id TEXT NOT NULL,
  period_month TEXT NOT NULL,
  total_net_fee_vnd INTEGER NOT NULL,
  tier_id TEXT,
  rate_bps INTEGER NOT NULL,
  amount_vnd INTEGER NOT NULL,
  payroll_period TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'paid', 'cancelled')),
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (clinic_user_id, period_month)
);

CREATE INDEX IF NOT EXISTS idx_sales_comp_rules_source ON sales_comp_rules (source_code, effective_from);
CREATE INDEX IF NOT EXISTS idx_clinic_ck_tiers_from ON clinic_ck_tiers (effective_from);
CREATE INDEX IF NOT EXISTS idx_clinic_ck_period ON clinic_ck_settlements (period_month, status);

-- Tắt SAMPLE 0002 và placeholder HH_CK_V1
UPDATE commission_rules
SET is_active = 0,
    notes = COALESCE(notes, '') || ' [Đã thay bằng HH/CK v1.1 trong migration 0003 — không dùng để tính.]',
    updated_at = '2026-11-26T00:00:00Z'
WHERE is_active = 1
  AND (IFNULL(is_sample, 0) = 1 OR code LIKE 'SAMPLE_%' OR code = 'HH_CK_V1');

INSERT INTO compensation_policy (
  id, code, name, effective_from, effective_to, source_document, notes, is_active, created_at, updated_at
) VALUES (
  'pol_hhck_v11',
  'HH_CK_V1_1',
  'Bảng quản lý thù lao HH/CK Pet Visa v1.1',
  '2026-11-01',
  NULL,
  'Bang-quan-ly-thu-lao-HH-CK-Pet-Visa-v1.1; Phu_luc_Bonus_Pet_Visa (phụ lục); quyết định Giám đốc về bậc CK PK và quyền xem.',
  'Phí DV ròng = phí dịch vụ sau chiết khấu/hoàn, không gồm vé, lồng, phụ phí thu hộ, xét nghiệm thu hộ. Một nguồn chính/ca, khóa sau đặt cọc. Phải gán Ai Sales và Ai Ops trước đặt cọc. Cùng người = kiêm nhiệm. LN vé = giá bán − net − phí xuất/thẻ/hoàn, chỉ tính khi > 0; trần 50% LN theo ca (không theo pax). Khóa vai trò/nguồn/cấp độ lúc Hoàn tất. Chi kỳ lương kế tiếp khi hoàn tất VÀ thanh toán đủ. Phần chia vé khi đã xuất vé và đã thu đủ tiền vé. Hủy/hoàn: thu hồi trên kỳ lương kế tiếp, không trừ lương cứng.',
  1,
  '2026-11-01T00:00:00Z',
  '2026-11-26T00:00:00Z'
);

INSERT INTO compensation_sources (id, code, name, sort_order, is_active, notes, created_at, updated_at) VALUES
  ('src_fanpage', 'fanpage_hotline', 'Fanpage / Hotline', 1, 1, 'Nguồn chính từ fanpage hoặc hotline.', '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z'),
  ('src_clinic', 'clinic', 'Phòng khám', 2, 1, 'Nguồn phòng khám đối tác. CK phòng khám tính tháng, tách khỏi HH Sales.', '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z'),
  ('src_returning', 'returning_customer', 'Khách cũ', 3, 1, 'Khách cũ giới thiệu / quay lại. Kiêm nhiệm nhận 100% thưởng Ops (không phải 40%).', '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z'),
  ('src_agent', 'agent_director', 'Đại lý – QH Giám đốc', 4, 1, 'Biên đại lý. Tự tìm đại lý: 50% trần 300k sau Giám đốc xác nhận.', '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z');

INSERT INTO sales_comp_rules (
  id, source_code, effective_from, effective_to, is_active,
  fixed_vnd, net_fee_percent_bps, ticket_share_bps, ticket_cap_vnd,
  agent_share_bps, agent_cap_vnd, agent_self_found_share_bps, agent_self_found_cap_vnd,
  kiem_nhiem_ops_bps, notes, created_at, updated_at
) VALUES
  ('scr_fanpage_v11', 'fanpage_hotline', '2026-11-01', NULL, 1,
    500000, 1000, 5000, 300000,
    0, 0, 0, 0,
    4000,
    'v1.1: 500.000 + 10% phí DV ròng + 50% LN vé trần 300.000/ca. Kiêm nhiệm: đủ lớp Sales + 40% thưởng Ops.',
    '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z'),
  ('scr_clinic_v11', 'clinic', '2026-11-01', NULL, 1,
    200000, 0, 5000, 300000,
    0, 0, 0, 0,
    4000,
    'v1.1: 200.000 + 50% LN vé trần 300.000/ca. Không % phí DV. CK phòng khám tính riêng theo tháng.',
    '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z'),
  ('scr_returning_v11', 'returning_customer', '2026-11-01', NULL, 1,
    0, 0, 5000, 300000,
    0, 0, 0, 0,
    10000,
    'v1.1: Sales chỉ nhận chia LN vé. Kiêm nhiệm: chia vé + 100% thưởng Ops.',
    '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z'),
  ('scr_agent_v11', 'agent_director', '2026-11-01', NULL, 1,
    0, 0, 0, 0,
    3000, 200000, 5000, 300000,
    4000,
    'v1.1: 30% biên vé/đại lý trần 200.000. Tự tìm + Giám đốc xác nhận: 50% trần 300.000. Kiêm nhiệm: phần đại lý + 40% Ops.',
    '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z');

INSERT INTO ops_difficulty_rules (
  id, level, label, criteria, bonus_vnd, kiem_nhiem_bonus_vnd, sort_order,
  effective_from, effective_to, is_active, notes, created_at, updated_at
) VALUES
  ('ops_easy_v11', 'easy', 'Dễ',
    'Hồ sơ tiêu chuẩn, ít phát sinh, đúng tiến độ.',
    300000, 120000, 1, '2026-11-01', NULL, 1,
    'Ops đề xuất, Giám đốc duyệt. Chỉ lấy cấp cao nhất, không cộng dồn. Kiêm nhiệm 40% trừ nguồn Khách cũ (100%).',
    '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z'),
  ('ops_medium_v11', 'medium', 'Trung bình',
    'Có phát sinh vừa, cần phối hợp thêm hoặc xử lý giấy tờ phức tạp hơn mức tiêu chuẩn.',
    400000, 160000, 2, '2026-11-01', NULL, 1,
    'Ops đề xuất, Giám đốc duyệt. Chỉ lấy cấp cao nhất, không cộng dồn.',
    '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z'),
  ('ops_hard_v11', 'hard', 'Khó',
    'Phát sinh nhiều, hồ sơ khó, xử lý sự cố hoặc yêu cầu đặc thù.',
    500000, 200000, 3, '2026-11-01', NULL, 1,
    'Ops đề xuất, Giám đốc duyệt. Chỉ lấy cấp cao nhất, không cộng dồn.',
    '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z');

-- Bậc CK phòng khám v1.1 (Giám đốc đã chốt, không còn pending).
-- Một bậc cho toàn bộ phí DV ròng trong tháng: 40tr → 7% trên 40tr, không 5%+7%.
INSERT INTO clinic_ck_tiers (
  id, effective_from, effective_to, min_monthly_net_fee_vnd, max_monthly_net_fee_vnd,
  rate_bps, is_active, notes, created_at, updated_at
) VALUES
  ('ckt_lt30_v11', '2026-11-01', NULL, 0, 30000000, 500,
   1, 'Dưới 30 triệu: 5%.', '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z'),
  ('ckt_30_80_v11', '2026-11-01', NULL, 30000000, 80000000, 700,
   1, 'Từ 30 triệu đến dưới 80 triệu: 7%.', '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z'),
  ('ckt_80_150_v11', '2026-11-01', NULL, 80000000, 150000000, 1000,
   1, 'Từ 80 triệu đến dưới 150 triệu: 10%.', '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z'),
  ('ckt_gte150_v11', '2026-11-01', NULL, 150000000, NULL, 1200,
   1, 'Từ 150 triệu trở lên: 12%.', '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z');

-- Thưởng phụ: 5 sao Google và phí hỗ trợ sân bay KHÔNG có trong văn bản v1.1 đã duyệt.
-- Phụ lục thưởng cũng không ghi 200k/5 sao; ghi chú soạn thảo còn nói tiễn/đón không có mức riêng trong v1.1.
-- Lưu dưới dạng loại thưởng admin sửa được, theo brief triển khai — bật/tắt được.
INSERT INTO bonus_types (
  id, code, name, amount_vnd, amount_is_fixed, paid_to, source_note, is_active, notes, created_at, updated_at
) VALUES
  ('bon_review_5star', 'google_review_5star', 'Thưởng đánh giá Google 5 sao',
    200000, 1, 'designated_or_sales',
    'brief_trien_khai — không thấy trong văn bản v1.1 đã duyệt hay phụ lục thưởng đã trích.',
    1,
    '200.000đ/ca khi khách để lại đánh giá Google 5 sao. Người nhận: google_review_bonus_user_id, mặc định Ai Sales. Admin có thể tắt.',
    '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z'),
  ('bon_airport', 'airport_support', 'Phí hỗ trợ sân bay',
    NULL, 0, 'designated_or_split',
    'brief_trien_khai — không thấy trong văn bản v1.1; ghi chú soạn thảo phụ lục nói tiễn/đón không có mức thưởng riêng.',
    1,
    'Số tiền theo ca (airport_support_fee_vnd), trả cho airport_support_user_id. Nếu có split_sales_bps + split_ops_bps = 10000 và hai người khác nhau thì chia theo tỷ lệ (ví dụ 4000/6000).',
    '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z');

-- Mã quy tắc thành phần (để gắn rule_id trên từng dòng hoa hồng)
INSERT INTO commission_rules (
  id, code, name, effective_from, effective_to, rule_json, is_active, notes,
  beneficiary_type, beneficiary_role, basis_type, percent_bps, fixed_amount_vnd,
  accrue_event, payable_when, is_sample, created_at, updated_at
) VALUES
  ('rule_hhck11_sales_fixed', 'HHCK11_SALES_FIXED', 'HH Sales — cố định theo nguồn', '2026-11-01', NULL, NULL, 1,
   'Số tiền lấy từ sales_comp_rules.fixed_vnd, không hard-code.',
   'role', 'sales', 'fixed_per_case', NULL, NULL, 'complete', 'full_payment', 0, '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z'),
  ('rule_hhck11_sales_net', 'HHCK11_SALES_NET_PCT', 'HH Sales — % phí DV ròng', '2026-11-01', NULL, NULL, 1,
   'Tỷ lệ lấy từ sales_comp_rules.net_fee_percent_bps.',
   'role', 'sales', 'percent_service_fee', NULL, NULL, 'complete', 'full_payment', 0, '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z'),
  ('rule_hhck11_sales_ticket', 'HHCK11_SALES_TICKET', 'HH Sales — chia LN vé', '2026-11-01', NULL, NULL, 1,
   '50% LN vé, trần theo sales_comp_rules.ticket_cap_vnd. Chi khi đã xuất vé và thu đủ tiền vé.',
   'role', 'sales', 'ticket_profit_share', 5000, NULL, 'complete', 'ticket_paid', 0, '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z'),
  ('rule_hhck11_sales_agent', 'HHCK11_SALES_AGENT', 'HH Sales — biên đại lý', '2026-11-01', NULL, NULL, 1,
   '30% trần 200k, hoặc 50% trần 300k khi tự tìm và Giám đốc xác nhận.',
   'role', 'sales', 'agent_margin_share', NULL, NULL, 'complete', 'full_payment', 0, '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z'),
  ('rule_hhck11_ops', 'HHCK11_OPS_BONUS', 'Thưởng Ops theo cấp độ khó', '2026-11-01', NULL, NULL, 1,
   '300/400/500k; kiêm nhiệm 120/160/200k trừ Khách cũ (100%).',
   'role', 'operation', 'ops_difficulty', NULL, NULL, 'complete', 'full_payment', 0, '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z'),
  ('rule_hhck11_review', 'HHCK11_REVIEW_5STAR', 'Thưởng Google 5 sao', '2026-11-01', NULL, NULL, 1,
   'Theo bonus_types.google_review_5star. Nguồn: brief triển khai, không có trong văn bản v1.1 đã duyệt.',
   'user', NULL, 'fixed_per_case', NULL, 200000, 'complete', 'full_payment', 0, '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z'),
  ('rule_hhck11_airport', 'HHCK11_AIRPORT', 'Phí hỗ trợ sân bay', '2026-11-01', NULL, NULL, 1,
   'Theo bonus_types.airport_support. Nguồn: brief triển khai, không có trong văn bản v1.1 đã duyệt.',
   'user', NULL, 'case_amount', NULL, NULL, 'complete', 'full_payment', 0, '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z'),
  ('rule_hhck11_clawback', 'HHCK11_CLAWBACK', 'Thu hồi HH/CK kỳ sau', '2026-11-01', NULL, NULL, 1,
   'Dòng âm khi hủy/hoàn sau khi đã chi. Áp vào kỳ lương kế tiếp, không trừ lương cứng.',
   'user', NULL, 'clawback', NULL, NULL, 'cancel_or_refund', 'next_payroll', 0, '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z');
