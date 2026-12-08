-- Petvisa CRM v1.2 — nhiều chủ cho một bé, ticket sự cố, theo dõi báo giá / cọc,
-- người giữ hồ sơ gốc, mốc thời gian (lịch + Gantt).
-- Chỉ THÊM bảng / cột / index / trigger. Không xóa, không đổi dữ liệu cũ.
-- An toàn khi chạy trên production đã có dữ liệu: dữ liệu chủ cũ (pets.customer_id)
-- được chép sang pet_owners với vai trò chủ chính.

-- ---------------------------------------------------------------------------
-- 1) Nhiều chủ cho một bé
-- pets.customer_id vẫn giữ = chủ chính (tương thích code / import cũ).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS pet_owners (
  id TEXT PRIMARY KEY,
  pet_id TEXT NOT NULL REFERENCES pets(id) ON DELETE CASCADE,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  relation TEXT NOT NULL DEFAULT 'primary' CHECK (relation IN ('primary', 'co_owner', 'receiver', 'other')),
  is_primary INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0, 1)),
  notes TEXT,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (pet_id, customer_id)
);

CREATE INDEX IF NOT EXISTS idx_pet_owners_customer ON pet_owners (customer_id);
CREATE INDEX IF NOT EXISTS idx_pet_owners_pet ON pet_owners (pet_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_pet_owners_one_primary ON pet_owners (pet_id) WHERE is_primary = 1;

INSERT OR IGNORE INTO pet_owners (id, pet_id, customer_id, relation, is_primary, notes, created_by, created_at, updated_at)
SELECT 'po_' || p.id, p.id, p.customer_id, 'primary', 1, 'Chuyển từ pets.customer_id (migration 0004)', NULL,
       p.created_at, p.created_at
FROM pets p
WHERE p.customer_id IS NOT NULL;

-- Mọi đường thêm bé cũ (import CSV, seed) tự có dòng chủ chính.
CREATE TRIGGER IF NOT EXISTS trg_pets_primary_owner
AFTER INSERT ON pets
WHEN NEW.customer_id IS NOT NULL
BEGIN
  INSERT OR IGNORE INTO pet_owners (id, pet_id, customer_id, relation, is_primary, created_at, updated_at)
  VALUES ('po_' || NEW.id, NEW.id, NEW.customer_id, 'primary', 1, NEW.created_at, NEW.created_at);
END;

-- ---------------------------------------------------------------------------
-- 2) Ticket sự cố (hồ sơ thiếu/sai, sức khỏe bé, titer, chuyến bay, thanh toán...)
-- customer_id lưu để lọc quyền đối tác (khách do họ giới thiệu).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tickets (
  id TEXT PRIMARY KEY,
  ticket_number TEXT NOT NULL UNIQUE,
  case_id TEXT REFERENCES cases(id),
  pet_id TEXT REFERENCES pets(id),
  document_id TEXT REFERENCES documents(id),
  customer_id TEXT REFERENCES customers(id),
  ticket_type TEXT NOT NULL CHECK (ticket_type IN (
    'doc_issue', 'pet_health', 'titer_lab', 'flight_airline', 'payment', 'other'
  )),
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN (
    'open', 'in_progress', 'waiting_customer', 'resolved', 'closed'
  )),
  title TEXT NOT NULL,
  description TEXT,
  resolution TEXT,
  assignee_id TEXT REFERENCES users(id),
  reporter_id TEXT REFERENCES users(id),
  due_date TEXT,
  resolved_at TEXT,
  closed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tickets_case ON tickets (case_id);
CREATE INDEX IF NOT EXISTS idx_tickets_pet ON tickets (pet_id);
CREATE INDEX IF NOT EXISTS idx_tickets_customer ON tickets (customer_id);
CREATE INDEX IF NOT EXISTS idx_tickets_status ON tickets (status, priority);
CREATE INDEX IF NOT EXISTS idx_tickets_assignee ON tickets (assignee_id, status);
CREATE INDEX IF NOT EXISTS idx_tickets_due ON tickets (due_date);

CREATE TABLE IF NOT EXISTS ticket_comments (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  author_id TEXT REFERENCES users(id),
  kind TEXT NOT NULL DEFAULT 'comment' CHECK (kind IN ('comment', 'system')),
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ticket_comments_ticket ON ticket_comments (ticket_id, created_at);

-- ---------------------------------------------------------------------------
-- 3) Theo dõi báo giá / cọc trên case
-- Đã có từ 0001: quote_amount, deposit_amount, currency. 0003: deposit_paid_at (mốc khóa nguồn).
-- ---------------------------------------------------------------------------
ALTER TABLE cases ADD COLUMN quote_date TEXT;
ALTER TABLE cases ADD COLUMN deposit_status TEXT NOT NULL DEFAULT 'none';
ALTER TABLE cases ADD COLUMN deposit_date TEXT;
ALTER TABLE cases ADD COLUMN paid_full_date TEXT;

-- Case cũ: đánh dấu đã cọc nếu đã có khoản cọc được ghi nhận, hoặc đã qua giai đoạn cọc.
-- (Case đang ở giai đoạn "Đặt cọc" mà chưa có khoản cọc vẫn giữ "chưa cọc".)
UPDATE cases
SET deposit_status = 'deposited',
    deposit_date = COALESCE(
      deposit_date,
      (SELECT substr(MIN(pm.paid_at), 1, 10) FROM payments pm
        WHERE pm.case_id = cases.id AND pm.kind = 'deposit' AND pm.paid_at IS NOT NULL),
      substr(deposit_paid_at, 1, 10)
    )
WHERE deposit_status = 'none'
  AND (
    current_stage IN ('documents', 'operation', 'flight', 'complete')
    OR EXISTS (SELECT 1 FROM payments pm WHERE pm.case_id = cases.id AND pm.kind = 'deposit' AND pm.paid_at IS NOT NULL)
  );

UPDATE cases
SET deposit_status = 'paid_full',
    paid_full_date = COALESCE(paid_full_date, substr(fully_paid_at, 1, 10))
WHERE fully_paid_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_cases_deposit_status ON cases (deposit_status);
CREATE INDEX IF NOT EXISTS idx_cases_quote_date ON cases (quote_date);

CREATE TABLE IF NOT EXISTS case_tracking_log (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  field TEXT NOT NULL,
  old_value TEXT,
  new_value TEXT,
  note TEXT,
  changed_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_case_tracking_log_case ON case_tracking_log (case_id, created_at);

-- ---------------------------------------------------------------------------
-- 4) Người đang giữ hồ sơ gốc + nhật ký bàn giao
-- holder_type: staff (nhân viên Petvisa), customer, vet_clinic, authority
-- (Chi cục Chăn nuôi và Thú y), airline_agent, courier, other
-- ---------------------------------------------------------------------------
ALTER TABLE cases ADD COLUMN custody_holder_type TEXT;
ALTER TABLE cases ADD COLUMN custody_holder_user_id TEXT REFERENCES users(id);
ALTER TABLE cases ADD COLUMN custody_holder_name TEXT;
ALTER TABLE cases ADD COLUMN custody_since TEXT;

CREATE INDEX IF NOT EXISTS idx_cases_custody ON cases (custody_holder_type, custody_holder_user_id);

CREATE TABLE IF NOT EXISTS document_custody_log (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  from_type TEXT,
  from_user_id TEXT REFERENCES users(id),
  from_name TEXT,
  to_type TEXT NOT NULL CHECK (to_type IN (
    'staff', 'customer', 'vet_clinic', 'authority', 'airline_agent', 'courier', 'other'
  )),
  to_user_id TEXT REFERENCES users(id),
  to_name TEXT,
  moved_at TEXT NOT NULL,
  note TEXT,
  recorded_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_custody_log_case ON document_custody_log (case_id, moved_at);

-- ---------------------------------------------------------------------------
-- 5) Mốc thời gian của case (lịch + Gantt)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS case_milestones (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  milestone_key TEXT NOT NULL CHECK (milestone_key IN (
    'microchip', 'rabies_vaccine', 'rabies_booster', 'titer_sample', 'titer_result',
    'cdc_form', 'import_permit', 'health_cert', 'authority_endorsement',
    'flight_booking', 'flight', 'custom'
  )),
  label TEXT NOT NULL,
  planned_date TEXT,
  actual_date TEXT,
  assignee_id TEXT REFERENCES users(id),
  notes TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_case_milestones_case ON case_milestones (case_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_case_milestones_planned ON case_milestones (planned_date);
CREATE INDEX IF NOT EXISTS idx_case_milestones_actual ON case_milestones (actual_date);
CREATE UNIQUE INDEX IF NOT EXISTS idx_case_milestones_unique_key
  ON case_milestones (case_id, milestone_key) WHERE milestone_key <> 'custom';
