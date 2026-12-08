-- Nguồn: /workspace/petvisa-crm-design/schema.sql (bản thiết kế chốt).
-- Phần bổ sung case_stage_history + workflow_transitions nằm ở cuối file.
-- Nếu schema thiết kế đổi, đối chiếu và viết migration 0002 thay vì sửa file đã apply.

-- Petvisa CRM v1 — schema D1
-- Áp dụng: account Cloudflare riêng của Petvisa (không dùng chung account cá nhân).
-- Tiền tệ mặc định: VND, lưu bằng INTEGER (đồng).
-- ID: TEXT, ứng dụng sinh ULID.
-- Thời gian: TEXT ISO 8601 UTC (ví dụ 2026-11-26T09:00:00Z).
-- Boolean: INTEGER 0/1.
-- Worker nên bật PRAGMA foreign_keys = ON trên mỗi kết nối.

PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------------------
-- Người dùng và vai trò
-- Vai trò đúng v1: admin, sales, document_staff, operation, viewer
-- Định danh đăng nhập: email trên Cloudflare Zero Trust Access
-- ---------------------------------------------------------------------------
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'sales', 'document_staff', 'operation', 'viewer')),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  cf_access_sub TEXT UNIQUE,
  last_login_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX idx_users_email_lower ON users (lower(email));
CREATE INDEX idx_users_role ON users (role);

-- ---------------------------------------------------------------------------
-- Khách hàng và lead (một bảng; lead là customer.status = 'lead')
-- Kênh: Zalo OA 'Pet Visa - Bay cùng Thú cưng', Facebook inbox, website petvisa.vn
-- ---------------------------------------------------------------------------
CREATE TABLE customers (
  id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  zalo_id TEXT,
  facebook_psid TEXT,
  source TEXT CHECK (source IN ('zalo_oa', 'facebook', 'website', 'referral', 'other')),
  source_detail TEXT,
  city TEXT,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'lead' CHECK (status IN ('lead', 'active', 'inactive')),
  owner_user_id TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_customers_status ON customers (status);
CREATE INDEX idx_customers_owner ON customers (owner_user_id);
CREATE INDEX idx_customers_phone ON customers (phone);
CREATE INDEX idx_customers_zalo ON customers (zalo_id);
CREATE INDEX idx_customers_facebook ON customers (facebook_psid);

-- ---------------------------------------------------------------------------
-- Thú cưng
-- ---------------------------------------------------------------------------
CREATE TABLE pets (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  name TEXT NOT NULL,
  species TEXT NOT NULL CHECK (species IN ('dog', 'cat', 'other')),
  breed TEXT,
  sex TEXT CHECK (sex IN ('male', 'female', 'unknown')),
  date_of_birth TEXT,
  color TEXT,
  microchip_number TEXT,
  microchip_date TEXT,
  microchip_implant_site TEXT,
  weight_kg REAL,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_pets_customer ON pets (customer_id);
CREATE UNIQUE INDEX idx_pets_microchip ON pets (microchip_number) WHERE microchip_number IS NOT NULL AND microchip_number <> '';

-- ---------------------------------------------------------------------------
-- Template yêu cầu nhập cảnh theo nước đến
-- ---------------------------------------------------------------------------
CREATE TABLE destination_templates (
  id TEXT PRIMARY KEY,
  country_code TEXT NOT NULL,
  country_name TEXT NOT NULL,
  entry_type TEXT,
  requires_microchip INTEGER NOT NULL DEFAULT 1 CHECK (requires_microchip IN (0, 1)),
  requires_rabies_vaccine INTEGER NOT NULL DEFAULT 1 CHECK (requires_rabies_vaccine IN (0, 1)),
  rabies_min_age_days INTEGER,
  rabies_wait_days INTEGER,
  requires_titer INTEGER NOT NULL DEFAULT 0 CHECK (requires_titer IN (0, 1)),
  titer_lab_notes TEXT,
  titer_wait_days INTEGER,
  requires_health_cert INTEGER NOT NULL DEFAULT 1 CHECK (requires_health_cert IN (0, 1)),
  health_cert_validity_days INTEGER,
  requires_import_permit INTEGER NOT NULL DEFAULT 0 CHECK (requires_import_permit IN (0, 1)),
  requires_quarantine INTEGER NOT NULL DEFAULT 0 CHECK (requires_quarantine IN (0, 1)),
  quarantine_notes TEXT,
  endorsing_authority_notes TEXT,
  airline_pet_policy_notes TEXT,
  other_notes TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX idx_destination_templates_country ON destination_templates (country_code, IFNULL(entry_type, ''));
CREATE INDEX idx_destination_templates_active ON destination_templates (is_active);

-- Checklist mẫu theo stage, có thể gắn một nước đến (NULL = mặc định mọi điểm đến)
CREATE TABLE checklist_templates (
  id TEXT PRIMARY KEY,
  stage_key TEXT NOT NULL CHECK (stage_key IN (
    'lead', 'consult_quote', 'deposit', 'documents', 'operation', 'flight', 'complete'
  )),
  destination_template_id TEXT REFERENCES destination_templates(id),
  item_key TEXT NOT NULL,
  label TEXT NOT NULL,
  is_required INTEGER NOT NULL DEFAULT 1 CHECK (is_required IN (0, 1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_checklist_templates_stage ON checklist_templates (stage_key, destination_template_id, sort_order);

-- ---------------------------------------------------------------------------
-- Case / đơn / hồ sơ vận chuyển
-- Stage hiện tại: lead -> consult_quote -> deposit -> documents -> operation -> flight -> complete
-- pet_travel_mode: PETC (cabin), AVIH (hành lý), cargo
-- service_type gồm cả đặt vé chủ / chỗ thú cưng khi khách không lấy gói đầy đủ
-- ---------------------------------------------------------------------------
CREATE TABLE cases (
  id TEXT PRIMARY KEY,
  case_number TEXT NOT NULL UNIQUE,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  pet_id TEXT NOT NULL REFERENCES pets(id),
  destination_country_code TEXT NOT NULL,
  destination_template_id TEXT REFERENCES destination_templates(id),
  service_type TEXT CHECK (service_type IN (
    'relocation', 'passport', 'ticket_only', 'pet_space', 'other'
  )),
  current_stage TEXT NOT NULL CHECK (current_stage IN (
    'lead', 'consult_quote', 'deposit', 'documents', 'operation', 'flight', 'complete'
  )),
  stage_status TEXT NOT NULL DEFAULT 'in_progress' CHECK (stage_status IN (
    'in_progress', 'waiting', 'blocked', 'done'
  )),
  owner_sales_id TEXT REFERENCES users(id),
  owner_document_id TEXT REFERENCES users(id),
  owner_operation_id TEXT REFERENCES users(id),
  travel_date TEXT,
  origin_airport TEXT,
  destination_airport TEXT,
  pet_travel_mode TEXT CHECK (pet_travel_mode IN ('petc', 'avih', 'cargo', 'tbd')),
  airline_code TEXT,
  owner_ticket_ref TEXT,
  pet_space_ref TEXT,
  quote_amount INTEGER,
  deposit_amount INTEGER,
  currency TEXT NOT NULL DEFAULT 'VND',
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  closed_at TEXT
);

CREATE INDEX idx_cases_customer ON cases (customer_id);
CREATE INDEX idx_cases_pet ON cases (pet_id);
CREATE INDEX idx_cases_stage ON cases (current_stage, stage_status);
CREATE INDEX idx_cases_travel_date ON cases (travel_date);
CREATE INDEX idx_cases_sales ON cases (owner_sales_id);
CREATE INDEX idx_cases_document_owner ON cases (owner_document_id);
CREATE INDEX idx_cases_operation_owner ON cases (owner_operation_id);
CREATE INDEX idx_cases_destination ON cases (destination_country_code);

CREATE TABLE case_stages (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  stage_key TEXT NOT NULL CHECK (stage_key IN (
    'lead', 'consult_quote', 'deposit', 'documents', 'operation', 'flight', 'complete'
  )),
  status TEXT NOT NULL CHECK (status IN ('pending', 'in_progress', 'blocked', 'done', 'skipped')),
  entered_at TEXT,
  completed_at TEXT,
  completed_by TEXT REFERENCES users(id),
  checklist_json TEXT,
  notes TEXT,
  UNIQUE (case_id, stage_key)
);

CREATE INDEX idx_case_stages_case ON case_stages (case_id, stage_key);

-- ---------------------------------------------------------------------------
-- Chứng từ: file lưu R2 (r2_key), metadata và trạng thái kiểm tra hồ sơ trên D1
-- ---------------------------------------------------------------------------
CREATE TABLE documents (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  pet_id TEXT REFERENCES pets(id),
  doc_type TEXT NOT NULL CHECK (doc_type IN (
    'microchip_cert',
    'rabies_vaccine',
    'titer',
    'health_cert',
    'import_permit',
    'quarantine_permit',
    'cdc_endorsement',
    'airline_booking',
    'pet_space_booking',
    'owner_id',
    'other'
  )),
  title TEXT,
  issued_on TEXT,
  expires_on TEXT,
  issuer TEXT,
  r2_key TEXT,
  file_name TEXT,
  content_type TEXT,
  file_size_bytes INTEGER,
  review_status TEXT NOT NULL DEFAULT 'uploaded' CHECK (review_status IN (
    'uploaded', 'in_review', 'approved', 'rejected', 'expired'
  )),
  reviewed_by TEXT REFERENCES users(id),
  reviewed_at TEXT,
  review_notes TEXT,
  uploaded_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_documents_case ON documents (case_id);
CREATE INDEX idx_documents_type ON documents (doc_type);
CREATE INDEX idx_documents_review ON documents (review_status);
CREATE INDEX idx_documents_expires ON documents (expires_on);
CREATE UNIQUE INDEX idx_documents_r2_key ON documents (r2_key) WHERE r2_key IS NOT NULL;

-- ---------------------------------------------------------------------------
-- Việc / workflow: lịch thú y, xác nhận Chi cục, permit, vé, chỗ thú, handling sân bay
-- ---------------------------------------------------------------------------
CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  task_type TEXT CHECK (task_type IN (
    'vet_appointment',
    'endorsement',
    'permit',
    'booking_owner',
    'booking_pet_space',
    'airport_handling',
    'reminder',
    'other'
  )),
  assignee_id TEXT REFERENCES users(id),
  due_at TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'done', 'cancelled')),
  related_document_id TEXT REFERENCES documents(id),
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT
);

CREATE INDEX idx_tasks_case ON tasks (case_id);
CREATE INDEX idx_tasks_assignee ON tasks (assignee_id, status);
CREATE INDEX idx_tasks_due ON tasks (due_at);
CREATE INDEX idx_tasks_status ON tasks (status);

-- ---------------------------------------------------------------------------
-- Thanh toán
-- ---------------------------------------------------------------------------
CREATE TABLE payments (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES cases(id),
  kind TEXT NOT NULL CHECK (kind IN ('deposit', 'balance', 'refund', 'extra', 'ticket', 'other')),
  amount INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'VND',
  method TEXT CHECK (method IN ('bank_transfer', 'cash', 'other')),
  paid_at TEXT,
  reference TEXT,
  notes TEXT,
  recorded_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_payments_case ON payments (case_id);
CREATE INDEX idx_payments_paid_at ON payments (paid_at);

-- ---------------------------------------------------------------------------
-- Hoa hồng HH/CK
-- Bảng HH/CK v1 có hiệu lực từ 2026-11-01; chi tiết rule chưa chốt.
-- Lưu rule_json là chỗ chờ khi anh Huy cung cấp bảng tính.
-- ---------------------------------------------------------------------------
CREATE TABLE commission_rules (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  rule_json TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_commission_rules_dates ON commission_rules (effective_from, effective_to);
CREATE UNIQUE INDEX idx_commission_rules_code_from ON commission_rules (code, effective_from);

CREATE TABLE commissions (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES cases(id),
  user_id TEXT REFERENCES users(id),
  rule_id TEXT REFERENCES commission_rules(id),
  code TEXT,
  base_amount INTEGER,
  rate_bps INTEGER,
  amount INTEGER,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'paid', 'cancelled')),
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_commissions_case ON commissions (case_id);
CREATE INDEX idx_commissions_user ON commissions (user_id, status);

-- Dòng chờ cho bảng HH/CK v1 (chi tiết tính toán bổ sung sau)
INSERT INTO commission_rules (
  id, code, name, effective_from, effective_to, rule_json, is_active, notes, created_at, updated_at
) VALUES (
  '01commissionrulehhckv1',
  'HH_CK_V1',
  'Bảng HH/CK v1',
  '2026-11-01',
  NULL,
  NULL,
  1,
  'Chi tiết cách tính chưa chốt. Bổ sung vào rule_json khi có bảng HH/CK v1.',
  '2026-11-01T00:00:00Z',
  '2026-11-01T00:00:00Z'
);

-- ---------------------------------------------------------------------------
-- Audit log: chỉ ghi thêm, không sửa/xóa ở tầng ứng dụng
-- ---------------------------------------------------------------------------
CREATE TABLE activity_logs (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT REFERENCES users(id),
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  case_id TEXT REFERENCES cases(id),
  summary TEXT,
  before_json TEXT,
  after_json TEXT,
  ip TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_activity_logs_created ON activity_logs (created_at);
CREATE INDEX idx_activity_logs_entity ON activity_logs (entity_type, entity_id);
CREATE INDEX idx_activity_logs_case ON activity_logs (case_id);
CREATE INDEX idx_activity_logs_actor ON activity_logs (actor_user_id);

-- ---------------------------------------------------------------------------
-- Bổ sung scaffold (chưa có trong schema thiết kế):
-- lịch sử chuyển giai đoạn + luật role cho POST /api/cases/:id/transition
-- ---------------------------------------------------------------------------
CREATE TABLE case_stage_history (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  from_stage TEXT,
  to_stage TEXT NOT NULL,
  changed_by TEXT REFERENCES users(id),
  note TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_case_stage_history_case ON case_stage_history (case_id, created_at);

CREATE TABLE workflow_transitions (
  id TEXT PRIMARY KEY,
  from_stage TEXT NOT NULL,
  to_stage TEXT NOT NULL,
  allowed_roles TEXT NOT NULL,
  UNIQUE (from_stage, to_stage)
);

INSERT INTO workflow_transitions (id, from_stage, to_stage, allowed_roles) VALUES
  ('tr_lead_quote', 'lead', 'consult_quote', '["admin","sales"]'),
  ('tr_quote_deposit', 'consult_quote', 'deposit', '["admin","sales"]'),
  ('tr_deposit_docs', 'deposit', 'documents', '["admin","sales","operation"]'),
  ('tr_docs_ops', 'documents', 'operation', '["admin","document_staff"]'),
  ('tr_ops_flight', 'operation', 'flight', '["admin","operation"]'),
  ('tr_flight_done', 'flight', 'complete', '["admin","operation"]'),
  ('tr_quote_lead', 'consult_quote', 'lead', '["admin","sales"]'),
  ('tr_deposit_quote', 'deposit', 'consult_quote', '["admin","sales"]'),
  ('tr_docs_deposit', 'documents', 'deposit', '["admin","document_staff","sales"]'),
  ('tr_ops_docs', 'operation', 'documents', '["admin","operation","document_staff"]');
