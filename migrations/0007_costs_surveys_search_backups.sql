-- Petvisa CRM v1.5 (chỉ THÊM, không sửa / xóa dữ liệu cũ):
-- 1) Thu chi theo hồ sơ (case_costs) + đề nghị thanh toán / hoàn ứng (payment_requests)
-- 2) Khảo sát sau chuyến bay (case_surveys) + xác minh đánh giá Google cho thưởng HH/CK
-- 3) Sao lưu D1 hằng tuần vào R2 (backup_runs, backup_parts)
-- 4) Cài đặt mặc định + quyền mới trong role_permissions

-- ---------------------------------------------------------------------------
-- 1) Thu chi theo hồ sơ
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS payment_requests (
  id TEXT PRIMARY KEY,
  request_number TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('payment', 'reimbursement')),
  title TEXT,
  payee_name TEXT,
  payee_bank TEXT,
  payee_user_id TEXT REFERENCES users(id),
  total_vnd INTEGER NOT NULL DEFAULT 0,
  items_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'approved', 'paid', 'rejected', 'cancelled')),
  requested_by TEXT REFERENCES users(id),
  requested_at TEXT NOT NULL,
  approved_by TEXT REFERENCES users(id),
  approved_at TEXT,
  paid_by TEXT REFERENCES users(id),
  paid_at TEXT,
  paid_reference TEXT,
  reject_reason TEXT,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_payment_requests_status ON payment_requests (status, requested_at);
CREATE INDEX IF NOT EXISTS idx_payment_requests_requester ON payment_requests (requested_by, status);

CREATE TABLE IF NOT EXISTS case_costs (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES cases(id),
  category TEXT NOT NULL CHECK (category IN ('clinic', 'titer', 'vet_authority', 'owner_ticket', 'airline_pet', 'crate', 'transport', 'other')),
  description TEXT,
  vendor TEXT,
  amount REAL NOT NULL CHECK (amount >= 0),
  currency TEXT NOT NULL DEFAULT 'VND' CHECK (currency IN ('VND', 'USD', 'EUR')),
  fx_rate REAL,
  amount_vnd INTEGER,
  cost_date TEXT NOT NULL,
  paid_by TEXT NOT NULL DEFAULT 'company' CHECK (paid_by IN ('company', 'staff_advance', 'customer_direct')),
  advance_user_id TEXT REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'approved', 'paid', 'reimbursed', 'rejected', 'cancelled')),
  payment_request_id TEXT REFERENCES payment_requests(id),
  receipt_r2_key TEXT,
  receipt_file_name TEXT,
  receipt_content_type TEXT,
  receipt_size INTEGER,
  approved_by TEXT REFERENCES users(id),
  approved_at TEXT,
  paid_marked_by TEXT REFERENCES users(id),
  paid_at TEXT,
  paid_reference TEXT,
  notes TEXT,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  deleted_by TEXT REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_case_costs_case ON case_costs (case_id, deleted_at);
CREATE INDEX IF NOT EXISTS idx_case_costs_status ON case_costs (status, deleted_at);
CREATE INDEX IF NOT EXISTS idx_case_costs_request ON case_costs (payment_request_id);
CREATE INDEX IF NOT EXISTS idx_case_costs_date ON case_costs (cost_date);

-- ---------------------------------------------------------------------------
-- 2) Khảo sát sau chuyến bay (mỗi hồ sơ tối đa một khảo sát)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS case_surveys (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL UNIQUE REFERENCES cases(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'responded', 'cancelled')),
  trigger TEXT NOT NULL DEFAULT 'manual' CHECK (trigger IN ('complete', 'after_flight', 'manual')),
  token_hash TEXT,
  token_hint TEXT,
  token_created_at TEXT,
  expires_at TEXT,
  sent_at TEXT,
  sent_by TEXT REFERENCES users(id),
  sent_channel TEXT,
  view_count INTEGER NOT NULL DEFAULT 0,
  last_viewed_at TEXT,
  rating INTEGER CHECK (rating IS NULL OR rating BETWEEN 1 AND 5),
  nps INTEGER CHECK (nps IS NULL OR nps BETWEEN 0 AND 10),
  comment TEXT,
  responded_at TEXT,
  review_link_clicked_at TEXT,
  review_status TEXT NOT NULL DEFAULT 'none' CHECK (review_status IN ('none', 'claimed', 'verified', 'rejected')),
  review_stars INTEGER CHECK (review_stars IS NULL OR review_stars BETWEEN 1 AND 5),
  review_screenshot_r2_key TEXT,
  review_screenshot_name TEXT,
  review_screenshot_type TEXT,
  review_claimed_by TEXT REFERENCES users(id),
  review_claimed_at TEXT,
  review_verified_by TEXT REFERENCES users(id),
  review_verified_at TEXT,
  review_note TEXT,
  bonus_type_id TEXT REFERENCES bonus_types(id),
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_case_surveys_token ON case_surveys (token_hash) WHERE token_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_case_surveys_status ON case_surveys (status, review_status);

-- ---------------------------------------------------------------------------
-- 3) Sao lưu D1 vào R2 (chạy theo từng phần, tiếp tục qua nhiều lượt cron / nút bấm)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS backup_runs (
  id TEXT PRIMARY KEY,
  trigger TEXT NOT NULL CHECK (trigger IN ('cron', 'manual')),
  backup_date TEXT NOT NULL,
  prefix TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'done', 'failed', 'deleted')),
  plan_json TEXT NOT NULL,
  cursor_table INTEGER NOT NULL DEFAULT 0,
  cursor_rowid INTEGER NOT NULL DEFAULT 0,
  part_seq INTEGER NOT NULL DEFAULT 0,
  rows_total INTEGER NOT NULL DEFAULT 0,
  bytes_total INTEGER NOT NULL DEFAULT 0,
  invocations INTEGER NOT NULL DEFAULT 0,
  lease_until TEXT,
  manifest_key TEXT,
  error TEXT,
  run_by TEXT REFERENCES users(id),
  started_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  finished_at TEXT,
  deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_backup_runs_date ON backup_runs (backup_date, status);

CREATE TABLE IF NOT EXISTS backup_parts (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES backup_runs(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  table_name TEXT,
  r2_key TEXT NOT NULL,
  rows INTEGER NOT NULL DEFAULT 0,
  bytes INTEGER NOT NULL DEFAULT 0,
  sha256 TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (run_id, seq)
);

-- ---------------------------------------------------------------------------
-- 4) Cài đặt mặc định (Admin chỉnh trong Quản trị)
-- ---------------------------------------------------------------------------
INSERT OR IGNORE INTO app_settings (key, value_json, updated_by, updated_at) VALUES
  ('surveys', '{"enabled":true,"trigger":"complete","days_after_flight":3,"google_review_url":"","min_rating_for_review":4,"expires_days":60,"nps_enabled":true,"remind_after_days":1}', NULL, strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  ('backups', '{"enabled":true,"retention_weeks":12,"rows_per_chunk":500,"chunks_per_invocation":6}', NULL, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'));

-- ---------------------------------------------------------------------------
-- 5) Quyền mới (tiền: chỉ admin / sales / kế toán)
-- ---------------------------------------------------------------------------
INSERT OR IGNORE INTO role_permissions (role, permission, allowed, updated_by, updated_at)
WITH roles(role) AS (
  VALUES ('admin'), ('sales'), ('document_staff'), ('operation'), ('viewer'), ('accountant')
),
defs(permission, roles) AS (
  VALUES
    ('costs.view',             ',admin,sales,accountant,'),
    ('costs.edit',             ',admin,sales,accountant,'),
    ('costs.approve',          ',admin,accountant,'),
    ('finance.reports',        ',admin,accountant,'),
    ('surveys.view',           ',admin,sales,document_staff,operation,accountant,'),
    ('surveys.manage',         ',admin,sales,operation,'),
    ('surveys.verify_review',  ',admin,'),
    ('backups.manage',         ',admin,')
)
SELECT r.role, d.permission,
       CASE WHEN instr(d.roles, ',' || r.role || ',') > 0 THEN 1 ELSE 0 END,
       NULL, strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
FROM roles r CROSS JOIN defs d;
