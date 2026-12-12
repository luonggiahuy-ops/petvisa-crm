-- Petvisa CRM v1.77 (0041): chó đi Mỹ cần thêm ảnh toàn thân, ảnh răng cửa, ảnh răng nanh để xin biên nhận CDC Dog Import Form.
-- Chỉ THÊM mục vào mẫu giấy tờ nước Mỹ (cả 2 nơi lưu mẫu); áp dụng cho ca TẠO MỚI. Không đụng ca đang có.
INSERT OR IGNORE INTO destination_checklist_items (id, destination_template_id, item_key, label, description, species, customer_provides, is_required, sort_order, prepared_by, customer_guidance, created_at, updated_at)
SELECT 'dci_us_pet_photo_body', 'dst_us', 'pet_photo_body', 'Ảnh toàn thân của bé (CDC)', 'Chụp ngang người, thấy rõ toàn thân, đứng trên nền đơn giản, đủ sáng.', 'dog', 1, 1, 31, 'parent', 'Chụp ngang người, thấy rõ toàn thân, đứng trên nền đơn giản, đủ sáng. Ba mẹ gửi qua Zalo, Petvisa dùng để xin biên nhận CDC Dog Import Form.', strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_us');
INSERT INTO ck_template_items (id, template_id, item_key, label, description, species, customer_provides, is_required, sort_order, is_active, prepared_by, customer_guidance, applies_to, source_item_id, created_at, updated_at)
SELECT 'cti_' || t.id || '_pet_photo_body', t.id, 'pet_photo_body', 'Ảnh toàn thân của bé (CDC)', 'Chụp ngang người, thấy rõ toàn thân, đứng trên nền đơn giản, đủ sáng.', 'dog', 1, 1, 31, 1, 'parent', 'Chụp ngang người, thấy rõ toàn thân, đứng trên nền đơn giản, đủ sáng. Ba mẹ gửi qua Zalo, Petvisa dùng để xin biên nhận CDC Dog Import Form.', 'pet', 'dci_us_pet_photo_body', strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
  FROM ck_templates t
 WHERE (t.source_destination_id = 'dst_us' OR t.id IN (SELECT template_id FROM ck_template_destinations WHERE destination_template_id = 'dst_us'))
   AND NOT EXISTS (SELECT 1 FROM ck_template_items i WHERE i.template_id = t.id AND i.item_key = 'pet_photo_body');
INSERT OR IGNORE INTO destination_checklist_items (id, destination_template_id, item_key, label, description, species, customer_provides, is_required, sort_order, prepared_by, customer_guidance, created_at, updated_at)
SELECT 'dci_us_pet_teeth_incisor', 'dst_us', 'pet_teeth_incisor', 'Ảnh răng cửa của bé (CDC)', 'Lật nhẹ môi, chụp thẳng thấy rõ hàng răng cửa trên và dưới.', 'dog', 1, 1, 32, 'parent', 'Lật nhẹ môi, chụp thẳng thấy rõ hàng răng cửa trên và dưới. Ba mẹ gửi qua Zalo, Petvisa dùng để xin biên nhận CDC Dog Import Form.', strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_us');
INSERT INTO ck_template_items (id, template_id, item_key, label, description, species, customer_provides, is_required, sort_order, is_active, prepared_by, customer_guidance, applies_to, source_item_id, created_at, updated_at)
SELECT 'cti_' || t.id || '_pet_teeth_incisor', t.id, 'pet_teeth_incisor', 'Ảnh răng cửa của bé (CDC)', 'Lật nhẹ môi, chụp thẳng thấy rõ hàng răng cửa trên và dưới.', 'dog', 1, 1, 32, 1, 'parent', 'Lật nhẹ môi, chụp thẳng thấy rõ hàng răng cửa trên và dưới. Ba mẹ gửi qua Zalo, Petvisa dùng để xin biên nhận CDC Dog Import Form.', 'pet', 'dci_us_pet_teeth_incisor', strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
  FROM ck_templates t
 WHERE (t.source_destination_id = 'dst_us' OR t.id IN (SELECT template_id FROM ck_template_destinations WHERE destination_template_id = 'dst_us'))
   AND NOT EXISTS (SELECT 1 FROM ck_template_items i WHERE i.template_id = t.id AND i.item_key = 'pet_teeth_incisor');
INSERT OR IGNORE INTO destination_checklist_items (id, destination_template_id, item_key, label, description, species, customer_provides, is_required, sort_order, prepared_by, customer_guidance, created_at, updated_at)
SELECT 'dci_us_pet_teeth_canine', 'dst_us', 'pet_teeth_canine', 'Ảnh răng nanh của bé (CDC)', 'Chụp cận răng nanh, thấy rõ cả răng nanh trên và dưới.', 'dog', 1, 1, 33, 'parent', 'Chụp cận răng nanh, thấy rõ cả răng nanh trên và dưới. Ba mẹ gửi qua Zalo, Petvisa dùng để xin biên nhận CDC Dog Import Form.', strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_us');
INSERT INTO ck_template_items (id, template_id, item_key, label, description, species, customer_provides, is_required, sort_order, is_active, prepared_by, customer_guidance, applies_to, source_item_id, created_at, updated_at)
SELECT 'cti_' || t.id || '_pet_teeth_canine', t.id, 'pet_teeth_canine', 'Ảnh răng nanh của bé (CDC)', 'Chụp cận răng nanh, thấy rõ cả răng nanh trên và dưới.', 'dog', 1, 1, 33, 1, 'parent', 'Chụp cận răng nanh, thấy rõ cả răng nanh trên và dưới. Ba mẹ gửi qua Zalo, Petvisa dùng để xin biên nhận CDC Dog Import Form.', 'pet', 'dci_us_pet_teeth_canine', strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
  FROM ck_templates t
 WHERE (t.source_destination_id = 'dst_us' OR t.id IN (SELECT template_id FROM ck_template_destinations WHERE destination_template_id = 'dst_us'))
   AND NOT EXISTS (SELECT 1 FROM ck_template_items i WHERE i.template_id = t.id AND i.item_key = 'pet_teeth_canine');
