-- Tạo mốc mặc định cho hồ sơ CŨ chưa có mốc nào (chạy nhiều lần vẫn an toàn).
-- Bỏ qua hồ sơ đã có ít nhất một mốc và hồ sơ đã hủy. Logic giống ensureDefaultMilestones().
INSERT OR IGNORE INTO case_milestones (id, case_id, milestone_key, label, planned_date, sort_order, created_by, created_at, updated_at)
WITH keys(k, label, ord) AS (
  VALUES
    ('microchip', 'Cấy microchip', 10),
    ('rabies_vaccine', 'Tiêm dại', 20),
    ('titer_sample', 'Lấy mẫu titer', 30),
    ('titer_result', 'Kết quả titer', 40),
    ('cdc_form', 'CDC Dog Import Form', 50),
    ('import_permit', 'Giấy phép nhập cảnh', 60),
    ('health_cert', 'Giấy chứng nhận sức khỏe', 70),
    ('authority_endorsement', 'Chi cục xác nhận', 80),
    ('flight_booking', 'Đặt chỗ bay cho bé', 90),
    ('flight', 'Ngày bay', 100)
),
targets AS (
  SELECT cs.id AS case_id, cs.travel_date, dt.id AS tpl_id, dt.country_code,
         dt.requires_microchip, dt.requires_rabies_vaccine, dt.requires_titer,
         dt.requires_import_permit, dt.requires_health_cert
  FROM cases cs
  LEFT JOIN destination_templates dt ON dt.id = cs.destination_template_id
  WHERE IFNULL(cs.is_cancelled, 0) = 0
    AND NOT EXISTS (SELECT 1 FROM case_milestones m WHERE m.case_id = cs.id)
)
SELECT 'mst_' || lower(hex(randomblob(12))), t.case_id, k.k, k.label,
       CASE WHEN k.k = 'flight' THEN substr(t.travel_date, 1, 10) ELSE NULL END,
       k.ord, NULL, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
FROM targets t CROSS JOIN keys k
WHERE CASE k.k
  WHEN 'microchip' THEN t.tpl_id IS NULL OR IFNULL(t.requires_microchip, 1) = 1
  WHEN 'rabies_vaccine' THEN t.tpl_id IS NULL OR IFNULL(t.requires_rabies_vaccine, 1) = 1
  WHEN 'titer_sample' THEN IFNULL(t.requires_titer, 0) = 1
  WHEN 'titer_result' THEN IFNULL(t.requires_titer, 0) = 1
  WHEN 'cdc_form' THEN upper(IFNULL(t.country_code, '')) = 'US'
  WHEN 'import_permit' THEN IFNULL(t.requires_import_permit, 0) = 1
  WHEN 'health_cert' THEN t.tpl_id IS NULL OR IFNULL(t.requires_health_cert, 1) = 1
  ELSE 1 END;
