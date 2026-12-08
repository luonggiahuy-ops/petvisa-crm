-- Dữ liệu tham chiếu cho production. KHÔNG chứa khách/hồ sơ mẫu.
-- Quy tắc HH/CK v1.1, workflow và mẫu điểm đến EU/US nằm trong migrations 0002/0003.
-- Chỉ thêm Giám đốc (Admin).

INSERT OR IGNORE INTO users (
  id, email, full_name, role, is_active, user_kind, partner_org, is_accountant, created_at, updated_at
) VALUES (
  'usr_giamdoc',
  'huy.luong@petvisa.vn',
  'Lương Gia Huy',
  'admin',
  1,
  'internal',
  NULL,
  0,
  '2026-11-26T00:00:00Z',
  '2026-11-26T00:00:00Z'
);
