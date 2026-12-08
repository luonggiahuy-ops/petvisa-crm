-- Template checklist quản trị: bảng mới, sao chép mẫu hiện có. Không xóa bảng / mục cũ, không đụng checklist đã gắn trên ca.
-- Xóa template = ẩn (is_active = 0).

CREATE TABLE IF NOT EXISTS ck_templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  case_kind TEXT NOT NULL DEFAULT 'export' CHECK (case_kind IN ('export', 'import', 'domestic', 'any')),
  species TEXT NOT NULL DEFAULT 'all' CHECK (species IN ('all', 'dog', 'cat', 'other')),
  dest_any INTEGER NOT NULL DEFAULT 0 CHECK (dest_any IN (0, 1)),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  source_kind TEXT,
  source_destination_id TEXT,
  created_by TEXT,
  updated_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ck_templates_kind ON ck_templates (case_kind, is_active);
CREATE INDEX IF NOT EXISTS idx_ck_templates_source ON ck_templates (source_kind, source_destination_id);

CREATE TABLE IF NOT EXISTS ck_template_destinations (
  template_id TEXT NOT NULL REFERENCES ck_templates(id),
  destination_template_id TEXT NOT NULL,
  PRIMARY KEY (template_id, destination_template_id)
);
CREATE INDEX IF NOT EXISTS idx_doc_tpl_dest ON ck_template_destinations (destination_template_id);

CREATE TABLE IF NOT EXISTS ck_template_items (
  id TEXT PRIMARY KEY,
  template_id TEXT NOT NULL REFERENCES ck_templates(id),
  item_key TEXT NOT NULL,
  label TEXT NOT NULL,
  description TEXT,
  species TEXT NOT NULL DEFAULT 'all' CHECK (species IN ('all', 'dog', 'cat', 'other')),
  customer_provides INTEGER NOT NULL DEFAULT 0 CHECK (customer_provides IN (0, 1)),
  is_required INTEGER NOT NULL DEFAULT 1 CHECK (is_required IN (0, 1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  prepared_by TEXT,
  travel_modes TEXT,
  due_days_before_flight INTEGER,
  customer_guidance TEXT,
  internal_note TEXT,
  source_url TEXT,
  needs_confirm INTEGER NOT NULL DEFAULT 0 CHECK (needs_confirm IN (0, 1)),
  applies_to TEXT NOT NULL DEFAULT 'pet' CHECK (applies_to IN ('case', 'pet')),
  source_item_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_doc_tpl_item_key ON ck_template_items (template_id, item_key, species);
CREATE INDEX IF NOT EXISTS idx_doc_tpl_items_tpl ON ck_template_items (template_id, is_active, sort_order);
CREATE INDEX IF NOT EXISTS idx_doc_tpl_items_source ON ck_template_items (source_item_id);

ALTER TABLE case_checklist_items ADD COLUMN applied_template_id TEXT;
ALTER TABLE case_checklist_items ADD COLUMN tpl_hidden INTEGER NOT NULL DEFAULT 0;
ALTER TABLE case_checklist_items ADD COLUMN tpl_prev_status TEXT;
CREATE INDEX IF NOT EXISTS idx_case_checklist_tpl ON case_checklist_items (case_id, tpl_hidden, applied_template_id);

ALTER TABLE cases ADD COLUMN applied_checklist_template_id TEXT;

-- Một template Ca xuất cho mỗi điểm đến đang có mục checklist (kể cả mục đã ẩn).
INSERT OR IGNORE INTO ck_templates (
  id, name, description, case_kind, species, dest_any, is_active, sort_order,
  source_kind, source_destination_id, created_at, updated_at
)
SELECT
  'dtpl_' || d.id,
  'Ca xuất · ' || d.country_name,
  'Chuyển từ mẫu giấy tờ theo điểm đến hiện có. Admin có thể sửa trong mục Template checklist.',
  'export', 'all', 0, 1,
  CASE d.id WHEN 'dst_us' THEN 10 WHEN 'dst_eu' THEN 20 WHEN 'dst_ca' THEN 30 ELSE 100 END,
  'destination', d.id, '2026-12-02T00:00:00.000Z', '2026-12-02T00:00:00.000Z'
FROM destination_templates d
WHERE EXISTS (SELECT 1 FROM destination_checklist_items i WHERE i.destination_template_id = d.id);

INSERT OR IGNORE INTO ck_template_destinations (template_id, destination_template_id)
SELECT 'dtpl_' || d.id, d.id
FROM destination_templates d
WHERE EXISTS (SELECT 1 FROM destination_checklist_items i WHERE i.destination_template_id = d.id);

INSERT OR IGNORE INTO ck_template_items (
  id, template_id, item_key, label, description, species, customer_provides, is_required, sort_order, is_active,
  prepared_by, travel_modes, due_days_before_flight, customer_guidance, internal_note, source_url, needs_confirm,
  applies_to, source_item_id, created_at, updated_at
)
SELECT
  'dti_' || i.id,
  'dtpl_' || i.destination_template_id,
  i.item_key, i.label, i.description, i.species, i.customer_provides, i.is_required, i.sort_order, i.is_active,
  i.prepared_by, i.travel_modes, i.due_days_before_flight, i.customer_guidance, i.internal_note, i.source_url,
  IFNULL(i.needs_confirm, 0),
  'pet',
  i.id,
  i.created_at, i.updated_at
FROM destination_checklist_items i;

-- Template Ca nhập (mọi điểm đến) từ bảng import_checklist_items.
INSERT OR IGNORE INTO ck_templates (
  id, name, description, case_kind, species, dest_any, is_active, sort_order,
  source_kind, source_destination_id, created_at, updated_at
) VALUES (
  'dtpl_import',
  'Ca nhập (mọi điểm đến)',
  'Checklist rút gọn cho Ca nhập, chuyển từ danh mục hiện có. Áp dụng cho mọi điểm đến.',
  'import', 'all', 1, 1, 5, 'import', NULL, '2026-12-02T00:00:00.000Z', '2026-12-02T00:00:00.000Z'
);

INSERT OR IGNORE INTO ck_template_items (
  id, template_id, item_key, label, description, species, customer_provides, is_required, sort_order, is_active,
  prepared_by, travel_modes, due_days_before_flight, customer_guidance, internal_note, source_url, needs_confirm,
  applies_to, source_item_id, created_at, updated_at
)
SELECT
  'dti_' || i.id,
  'dtpl_import',
  i.item_key, i.label, i.description, 'all', i.customer_provides, i.is_required, i.sort_order, i.is_active,
  CASE WHEN i.customer_provides = 1 THEN 'parent' ELSE 'petvisa' END,
  NULL, NULL, NULL, NULL, NULL, 0,
  i.applies_to, i.id, i.created_at, i.updated_at
FROM import_checklist_items i;
