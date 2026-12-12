-- Petvisa CRM v1.78 (0043): ảnh hộ chiếu ba mẹ đang nằm trong "Tệp của khách" (tải ở tab Ca) được gắn vào mục "Hộ chiếu" của khách
-- để 2 nơi thông nhau. Dùng chung tệp trên R2 (không chép, không xoá). Chỉ làm với khách chưa có ảnh hộ chiếu.
-- 1) Khách đã có hộ chiếu ba mẹ nhưng chưa có ảnh → gắn ảnh mới nhất.
UPDATE customer_passports
   SET photo_r2_key = (SELECT a.r2_key FROM customer_attachments a WHERE a.customer_id = customer_passports.customer_id AND a.kind = 'file' AND a.deleted_at IS NULL AND a.r2_key IS NOT NULL AND (a.label LIKE '%ộ chiếu%' OR a.label LIKE '%assport%') ORDER BY a.created_at DESC LIMIT 1),
       photo_file_name = (SELECT a.file_name FROM customer_attachments a WHERE a.customer_id = customer_passports.customer_id AND a.kind = 'file' AND a.deleted_at IS NULL AND a.r2_key IS NOT NULL AND (a.label LIKE '%ộ chiếu%' OR a.label LIKE '%assport%') ORDER BY a.created_at DESC LIMIT 1),
       photo_content_type = (SELECT a.content_type FROM customer_attachments a WHERE a.customer_id = customer_passports.customer_id AND a.kind = 'file' AND a.deleted_at IS NULL AND a.r2_key IS NOT NULL AND (a.label LIKE '%ộ chiếu%' OR a.label LIKE '%assport%') ORDER BY a.created_at DESC LIMIT 1),
       photo_size_bytes = (SELECT a.size_bytes FROM customer_attachments a WHERE a.customer_id = customer_passports.customer_id AND a.kind = 'file' AND a.deleted_at IS NULL AND a.r2_key IS NOT NULL AND (a.label LIKE '%ộ chiếu%' OR a.label LIKE '%assport%') ORDER BY a.created_at DESC LIMIT 1),
       updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
 WHERE traveler_role = 'primary' AND photo_r2_key IS NULL
   AND EXISTS (SELECT 1 FROM customer_attachments a WHERE a.customer_id = customer_passports.customer_id AND a.kind = 'file' AND a.deleted_at IS NULL AND a.r2_key IS NOT NULL AND (a.label LIKE '%ộ chiếu%' OR a.label LIKE '%assport%'));

-- 2) Khách chưa có hộ chiếu nào → tạo hộ chiếu ba mẹ (tên theo tên khách, cần bổ sung số hộ chiếu / ngày hết hạn) gắn ảnh mới nhất.
INSERT INTO customer_passports (id, customer_id, traveler_role, relation_note, full_name, photo_r2_key, photo_file_name, photo_content_type, photo_size_bytes, created_at, updated_at)
SELECT 'psp_auto_' || a.id, a.customer_id, 'primary',
       'Tạo tự động từ ảnh hộ chiếu tải ở tab Ca — bổ sung số hộ chiếu, ngày hết hạn',
       cu.full_name, a.r2_key, a.file_name, a.content_type, a.size_bytes,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
  FROM customer_attachments a
  JOIN customers cu ON cu.id = a.customer_id
 WHERE a.kind = 'file' AND a.deleted_at IS NULL AND a.r2_key IS NOT NULL AND (a.label LIKE '%ộ chiếu%' OR a.label LIKE '%assport%')
   AND a.created_at = (SELECT MAX(b.created_at) FROM customer_attachments b WHERE b.customer_id = a.customer_id AND b.kind = 'file' AND b.deleted_at IS NULL AND b.r2_key IS NOT NULL AND (b.label LIKE '%ộ chiếu%' OR b.label LIKE '%assport%'))
   AND NOT EXISTS (SELECT 1 FROM customer_passports p WHERE p.customer_id = a.customer_id)
 GROUP BY a.customer_id;
