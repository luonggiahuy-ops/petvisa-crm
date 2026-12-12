-- Petvisa CRM v1.77 (0042): thêm 3 mục ảnh CDC (toàn thân, răng cửa, răng nanh) vào các ca CHÓ đi MỸ đang làm (chưa hoàn tất,
-- không huỷ, không ẩn, đã có danh sách giấy tờ). Anh Huy đồng ý ngày 12/12/2026. Chỉ THÊM mục "Thiếu", không sửa mục cũ.
-- Bé chính dùng mã mục gốc, bé phụ dùng mã "<mã>__<pet_id>" giống cách app tạo danh sách giấy tờ.
INSERT OR IGNORE INTO case_checklist_items
  (id, case_id, template_item_id, item_key, label, description, customer_provides, is_required, status, sort_order,
   prepared_by, customer_guidance, needs_confirm, pet_id, created_at, updated_at)
SELECT 'cci_cdc_' || t.item_key || '_' || cs.id || '_' || pt.pet_id,
       cs.id, t.id,
       CASE WHEN pt.pet_id = cs.pet_id THEN t.item_key ELSE t.item_key || '__' || pt.pet_id END,
       t.label, t.description, 1, t.is_required, 'missing', t.sort_order,
       'parent', t.customer_guidance, 0, pt.pet_id,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
  FROM cases cs
  JOIN (SELECT case_id, pet_id FROM case_pets WHERE removed_at IS NULL
        UNION SELECT id AS case_id, pet_id FROM cases WHERE pet_id IS NOT NULL) pt ON pt.case_id = cs.id
  JOIN pets p ON p.id = pt.pet_id AND p.species = 'dog'
  JOIN destination_checklist_items t ON t.destination_template_id = 'dst_us'
       AND t.item_key IN ('pet_photo_body', 'pet_teeth_incisor', 'pet_teeth_canine') AND t.is_active = 1
 WHERE cs.destination_template_id = 'dst_us'
   AND IFNULL(cs.case_kind, 'export') = 'export'
   AND cs.current_stage <> 'complete'
   AND IFNULL(cs.is_cancelled, 0) = 0
   AND cs.archived_at IS NULL
   AND EXISTS (SELECT 1 FROM case_checklist_items h WHERE h.case_id = cs.id)
   AND NOT EXISTS (
     SELECT 1 FROM case_checklist_items x
      WHERE x.case_id = cs.id AND COALESCE(x.pet_id, cs.pet_id) = pt.pet_id
        AND (x.template_item_id = t.id OR x.item_key IN (t.item_key, t.item_key || '__' || pt.pet_id))
   );
