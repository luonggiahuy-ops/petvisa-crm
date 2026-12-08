-- Petvisa CRM v1.9 (0015): bỏ nhắc RNATT trong ghi chú Canada (anh Huy xác nhận Canada không dùng RNATT).
-- Chỉ sửa chữ (UPDATE), không xóa dòng. Chỉ đổi đúng đoạn có RNATT, giữ nguyên phần còn lại.

UPDATE destination_rules
   SET description = replace(description, '; hoặc RNATT đạt 0,5 IU/ml theo hướng dẫn CFIA', ''),
       updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
 WHERE id = 'rule_ca_rabies_required' AND description LIKE '%RNATT%';

UPDATE destination_templates
   SET other_notes = replace(replace(other_notes,
         ' HOẶC báo cáo RNATT đạt như trên', ''),
         '; hoặc RNATT)', ')'),
       updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
 WHERE id = 'dst_ca' AND other_notes LIKE '%RNATT%';

UPDATE destination_templates
   SET titer_lab_notes = 'Hồ sơ Canada của Petvisa không cần xét nghiệm kháng thể dại: chuẩn bị giấy tiêm dại còn hiệu lực (bé từ 3 tháng tuổi).',
       updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
 WHERE id = 'dst_ca' AND titer_lab_notes LIKE '%RNATT%';
