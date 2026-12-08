-- Petvisa CRM v1.7 (0012): hộ chiếu ba mẹ + vé máy bay trên chặng bay có sẵn.
-- Chỉ THÊM bảng / cột / quyền. Không xóa, không đụng dữ liệu cũ, không seed demo.

-- Hộ chiếu của ba mẹ (và người đi cùng) gắn vào khách, không gắn vào từng hồ sơ.
CREATE TABLE IF NOT EXISTS customer_passports (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  traveler_role TEXT NOT NULL DEFAULT 'primary'
    CHECK (traveler_role IN ('primary', 'companion')),
  relation_note TEXT,
  full_name TEXT NOT NULL,
  passport_number TEXT,
  nationality TEXT,
  date_of_birth TEXT,
  sex TEXT CHECK (sex IS NULL OR sex IN ('male', 'female', 'unknown')),
  issue_date TEXT,
  expiry_date TEXT,
  place_of_issue TEXT,
  photo_r2_key TEXT,
  photo_file_name TEXT,
  photo_content_type TEXT,
  photo_size_bytes INTEGER,
  created_by TEXT REFERENCES users(id),
  updated_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_customer_passports_customer ON customer_passports (customer_id);
CREATE INDEX IF NOT EXISTS idx_customer_passports_number ON customer_passports (passport_number);

-- Vé máy bay của ba mẹ: thêm vào flight_segments (cùng chặng với chỗ PETC/AVIH của bé).
ALTER TABLE flight_segments ADD COLUMN owner_eticket TEXT;
ALTER TABLE flight_segments ADD COLUMN owner_cabin_class TEXT;
ALTER TABLE flight_segments ADD COLUMN owner_baggage TEXT;
ALTER TABLE flight_segments ADD COLUMN owner_ticket_status TEXT;
ALTER TABLE flight_segments ADD COLUMN owner_ticket_price REAL;
ALTER TABLE flight_segments ADD COLUMN owner_ticket_currency TEXT;
ALTER TABLE flight_segments ADD COLUMN ticket_r2_key TEXT;
ALTER TABLE flight_segments ADD COLUMN ticket_file_name TEXT;
ALTER TABLE flight_segments ADD COLUMN ticket_content_type TEXT;
ALTER TABLE flight_segments ADD COLUMN ticket_size_bytes INTEGER;

-- Quyền xem số hộ chiếu đầy đủ / sửa hộ chiếu. Đối tác và viewer không có mặc định.
INSERT OR IGNORE INTO role_permissions (role, permission, allowed, updated_by, updated_at)
WITH roles(role) AS (
  VALUES ('admin'), ('sales'), ('document_staff'), ('operation'), ('viewer'), ('accountant')
),
defs(permission, roles) AS (
  VALUES
    ('passports.view', ',admin,sales,document_staff,operation,accountant,'),
    ('passports.edit', ',admin,sales,document_staff,operation,')
)
SELECT r.role, d.permission,
       CASE WHEN instr(d.roles, ',' || r.role || ',') > 0 THEN 1 ELSE 0 END,
       NULL, strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
FROM roles r CROSS JOIN defs d;
