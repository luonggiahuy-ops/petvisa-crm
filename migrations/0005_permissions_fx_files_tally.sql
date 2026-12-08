-- Petvisa CRM v1.3 — chỉ THÊM bảng / cột / dữ liệu cấu hình, không xóa dữ liệu.
-- 1) Ma trận phân quyền role x quyền (admin chỉnh trên giao diện Quản trị)
-- 2) Tỷ giá quy đổi VND + snapshot tỷ giá trên báo giá / thanh toán
-- 3) Tệp đính kèm (R2) và link hồ sơ (Tally, Drive...)
-- 4) Hồ sơ nhận từ Tally (webhook) + cấu hình map trường
-- 5) User hệ thống (không đăng nhập được) để ghi nhận thao tác tự động

-- ---------------------------------------------------------------------------
-- 1) Phân quyền
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS role_permissions (
  role TEXT NOT NULL CHECK (role IN ('admin', 'sales', 'document_staff', 'operation', 'viewer', 'accountant')),
  permission TEXT NOT NULL,
  allowed INTEGER NOT NULL DEFAULT 0 CHECK (allowed IN (0, 1)),
  updated_by TEXT REFERENCES users(id),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (role, permission)
);

INSERT OR IGNORE INTO role_permissions (role, permission, allowed, updated_by, updated_at)
WITH roles(role) AS (
  VALUES ('admin'), ('sales'), ('document_staff'), ('operation'), ('viewer'), ('accountant')
),
defs(permission, roles) AS (
  VALUES
    ('money.view',            ',admin,sales,accountant,'),
    ('money.edit',            ',admin,sales,accountant,'),
    ('records.edit',          ',admin,sales,document_staff,operation,'),
    ('cases.create',          ',admin,sales,operation,'),
    ('cases.cancel',          ',admin,'),
    ('tickets.view',          ',admin,sales,document_staff,operation,accountant,'),
    ('tickets.edit',          ',admin,sales,document_staff,operation,'),
    ('tickets.edit_payment',  ',admin,accountant,'),
    ('documents.upload',      ',admin,sales,document_staff,operation,'),
    ('documents.delete',      ',admin,document_staff,'),
    ('documents.review',      ',admin,document_staff,'),
    ('tally.review',          ',admin,sales,document_staff,operation,'),
    ('commissions.view_own',  ',admin,sales,operation,accountant,'),
    ('commissions.view_all',  ',admin,accountant,'),
    ('commissions.clinic_ck', ',admin,accountant,'),
    ('commissions.manage',    ',admin,accountant,'),
    ('users.manage',          ',admin,'),
    ('audit.view',            ',admin,'),
    ('settings.manage',       ',admin,')
)
SELECT r.role, d.permission,
       CASE WHEN instr(d.roles, ',' || r.role || ',') > 0 THEN 1 ELSE 0 END,
       NULL, strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
FROM roles r CROSS JOIN defs d;

-- Quyền chuyển giai đoạn: lấy đúng theo bảng workflow_transitions hiện tại
INSERT OR IGNORE INTO role_permissions (role, permission, allowed, updated_by, updated_at)
WITH roles(role) AS (
  VALUES ('admin'), ('sales'), ('document_staff'), ('operation'), ('viewer'), ('accountant')
)
SELECT r.role, 'workflow.' || wt.id,
       CASE WHEN r.role = 'admin' OR EXISTS (SELECT 1 FROM json_each(wt.allowed_roles) j WHERE j.value = r.role) THEN 1 ELSE 0 END,
       NULL, strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
FROM roles r CROSS JOIN workflow_transitions wt;

-- ---------------------------------------------------------------------------
-- 2) Tỷ giá và quy đổi VND
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fx_rates (
  id TEXT PRIMARY KEY,
  currency TEXT NOT NULL CHECK (currency IN ('USD', 'EUR')),
  rate_to_vnd REAL NOT NULL CHECK (rate_to_vnd > 0),
  effective_date TEXT NOT NULL,
  note TEXT,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_fx_rates_lookup ON fx_rates (currency, effective_date);

ALTER TABLE payments ADD COLUMN amount_vnd INTEGER;
ALTER TABLE payments ADD COLUMN fx_rate_to_vnd REAL;
UPDATE payments SET amount_vnd = amount, fx_rate_to_vnd = 1 WHERE IFNULL(currency, 'VND') = 'VND' AND amount_vnd IS NULL;

ALTER TABLE cases ADD COLUMN quote_fx_rate REAL;
ALTER TABLE cases ADD COLUMN quote_amount_vnd INTEGER;
ALTER TABLE cases ADD COLUMN deposit_amount_vnd INTEGER;
UPDATE cases
SET quote_fx_rate = 1, quote_amount_vnd = quote_amount, deposit_amount_vnd = deposit_amount
WHERE IFNULL(currency, 'VND') = 'VND' AND quote_amount_vnd IS NULL;

-- ---------------------------------------------------------------------------
-- 3) Tệp đính kèm và link
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS attachments (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('file', 'link')),
  case_id TEXT REFERENCES cases(id),
  pet_id TEXT REFERENCES pets(id),
  document_id TEXT REFERENCES documents(id),
  tally_submission_id TEXT,
  label TEXT,
  url TEXT,
  r2_key TEXT,
  file_name TEXT,
  content_type TEXT,
  size_bytes INTEGER,
  source TEXT NOT NULL DEFAULT 'upload' CHECK (source IN ('upload', 'link', 'tally')),
  uploaded_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  deleted_at TEXT,
  deleted_by TEXT REFERENCES users(id),
  delete_reason TEXT,
  CHECK (case_id IS NOT NULL OR pet_id IS NOT NULL OR tally_submission_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_attachments_case ON attachments (case_id, deleted_at);
CREATE INDEX IF NOT EXISTS idx_attachments_pet ON attachments (pet_id, deleted_at);
CREATE INDEX IF NOT EXISTS idx_attachments_document ON attachments (document_id);
CREATE INDEX IF NOT EXISTS idx_attachments_tally ON attachments (tally_submission_id);

-- ---------------------------------------------------------------------------
-- 4) Tally
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tally_submissions (
  id TEXT PRIMARY KEY,
  event_id TEXT,
  response_id TEXT NOT NULL,
  form_id TEXT,
  form_name TEXT,
  submitted_at TEXT,
  raw_json TEXT NOT NULL,
  mapped_json TEXT,
  result_json TEXT,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'reviewed', 'dismissed', 'error')),
  customer_id TEXT REFERENCES customers(id),
  pet_id TEXT REFERENCES pets(id),
  case_id TEXT REFERENCES cases(id),
  customer_match TEXT CHECK (customer_match IN ('created', 'existing')),
  assigned_to TEXT REFERENCES users(id),
  review_note TEXT,
  reviewed_by TEXT REFERENCES users(id),
  reviewed_at TEXT,
  error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_tally_response ON tally_submissions (response_id);
CREATE INDEX IF NOT EXISTS idx_tally_status ON tally_submissions (status, created_at);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_by TEXT REFERENCES users(id),
  updated_at TEXT NOT NULL
);

INSERT OR IGNORE INTO app_settings (key, value_json, updated_by, updated_at) VALUES (
  'tally_mapping',
  '{"customer":{"full_name":["Họ và tên","Họ tên","Tên chủ nuôi","Tên khách hàng","Full name","Name"],"phone":["Số điện thoại","SĐT","Điện thoại","Zalo","Phone"],"email":["Email","E-mail"],"city":["Tỉnh / thành","Thành phố","City"]},"pet":{"name":["Tên bé","Tên thú cưng","Pet name"],"species":["Loài","Bé là chó hay mèo","Species"],"breed":["Giống","Breed"],"date_of_birth":["Ngày sinh của bé","Ngày sinh","Date of birth"],"microchip_number":["Số microchip","Microchip"]},"destination":["Nước đến","Điểm đến","Quốc gia đến","Destination"],"travel_date":["Ngày bay dự kiến","Ngày bay","Travel date"],"notes":["Ghi chú","Nhu cầu","Notes"],"species_values":{"dog":["chó","dog","cún"],"cat":["mèo","cat"]},"file_fields":"all","create_case":true,"default_assignee_id":null,"customer_source":"website"}',
  NULL,
  strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
);

-- ---------------------------------------------------------------------------
-- 5) User hệ thống cho webhook (is_active = 0 nên không đăng nhập được)
-- ---------------------------------------------------------------------------
INSERT OR IGNORE INTO users (id, email, full_name, role, is_active, user_kind, partner_org, is_accountant, created_at, updated_at)
VALUES ('usr_system', 'system@petvisa.internal', 'Hệ thống (Tally)', 'viewer', 0, 'internal', NULL, 0,
        strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now'));
