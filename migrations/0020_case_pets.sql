-- v1.18 (t79u): một ca có 1 hoặc 2 bé (bé chính + bé phụ), loại vận chuyển theo từng bé,
-- giấy tờ theo từng bé, chi phí phụ theo từng bé có thanh toán từng phần.
-- Chỉ THÊM bảng / cột / chỉ mục; không xóa cột, không xóa dữ liệu. Không có dữ liệu mẫu.

CREATE TABLE IF NOT EXISTS case_pets (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES cases(id),
  pet_id TEXT NOT NULL REFERENCES pets(id),
  role TEXT NOT NULL CHECK (role IN ('primary', 'secondary')),
  travel_mode TEXT NOT NULL DEFAULT 'tbd' CHECK (travel_mode IN ('petc', 'avih', 'cargo', 'tbd')),
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  removed_at TEXT,
  removed_by TEXT REFERENCES users(id),
  remove_reason TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_case_pets_role ON case_pets (case_id, role) WHERE removed_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_case_pets_pet ON case_pets (case_id, pet_id) WHERE removed_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_case_pets_pet_id ON case_pets (pet_id);

-- Ca hiện có: bé của ca thành bé chính, loại vận chuyển lấy theo ca.
INSERT OR IGNORE INTO case_pets (id, case_id, pet_id, role, travel_mode, created_at, updated_at)
SELECT 'cpt_' || id, id, pet_id, 'primary', COALESCE(pet_travel_mode, 'tbd'), created_at, updated_at
FROM cases WHERE pet_id IS NOT NULL;

-- Giấy tờ theo bé: mục hiện có thuộc bé chính của ca.
ALTER TABLE case_checklist_items ADD COLUMN pet_id TEXT REFERENCES pets(id);
ALTER TABLE case_checklist_items ADD COLUMN pet_hidden INTEGER NOT NULL DEFAULT 0;
ALTER TABLE case_checklist_items ADD COLUMN pet_prev_status TEXT;
UPDATE case_checklist_items
SET pet_id = (SELECT cs.pet_id FROM cases cs WHERE cs.id = case_checklist_items.case_id)
WHERE pet_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_case_checklist_pet ON case_checklist_items (case_id, pet_id);

-- Chi phí phụ theo bé (khác "Thu chi của hồ sơ" hiện có; mục Thu chi giữ nguyên ở cấp ca).
CREATE TABLE IF NOT EXISTS pet_extra_costs (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES cases(id),
  pet_id TEXT NOT NULL REFERENCES pets(id),
  label TEXT NOT NULL,
  amount_vnd INTEGER NOT NULL CHECK (amount_vnd >= 0),
  due_date TEXT,
  note TEXT,
  created_by TEXT REFERENCES users(id),
  updated_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  deleted_by TEXT REFERENCES users(id),
  delete_reason TEXT
);
CREATE INDEX IF NOT EXISTS idx_pet_extra_costs_case ON pet_extra_costs (case_id, pet_id, deleted_at);

CREATE TABLE IF NOT EXISTS pet_extra_cost_payments (
  id TEXT PRIMARY KEY,
  cost_id TEXT NOT NULL REFERENCES pet_extra_costs(id),
  case_id TEXT NOT NULL REFERENCES cases(id),
  amount_vnd INTEGER NOT NULL CHECK (amount_vnd > 0),
  paid_date TEXT NOT NULL,
  note TEXT,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  deleted_at TEXT,
  deleted_by TEXT REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_pet_extra_pay_cost ON pet_extra_cost_payments (cost_id, deleted_at);
