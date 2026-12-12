-- Petvisa CRM v1.75 (0040): chuyển tệp giấy tờ tuỳ thân của ba mẹ (hộ chiếu, CCCD / căn cước, giấy tờ tuỳ thân)
-- đang nằm trong tệp của CA sang tệp của KHÁCH. Anh Huy đồng ý ngày 12/12/2026.
-- An toàn: chép bản gốc các dòng được chuyển vào bảng attachments_moved_v175 trước khi xoá khỏi attachments
-- (tệp trên R2 giữ nguyên khoá, không xoá / không chép lại tệp).

CREATE TABLE IF NOT EXISTS attachments_moved_v175 AS SELECT * FROM attachments WHERE 0;

INSERT INTO attachments_moved_v175
SELECT a.* FROM attachments a
  JOIN case_checklist_items cci ON cci.id = a.checklist_item_id
  JOIN cases cs ON cs.id = a.case_id
 WHERE a.id NOT IN (SELECT id FROM attachments_moved_v175)
   AND (
     (CASE WHEN instr(cci.item_key, '__') > 0 THEN substr(cci.item_key, 1, instr(cci.item_key, '__') - 1) ELSE cci.item_key END)
       IN ('owner_passport', 'imp_parent_id', 'owner_id_card', 'owner_cccd', 'owner_identity')
     OR ((cci.label LIKE '%ộ chiếu%ba mẹ%' OR cci.label LIKE '%CCCD%' OR cci.label LIKE '%ăn cước%' OR cci.label LIKE '%ờ tùy thân%' OR cci.label LIKE '%ờ tuỳ thân%')
         AND cci.label NOT LIKE '%thú cưng%')
   );

INSERT OR IGNORE INTO customer_attachments
  (id, customer_id, kind, label, url, r2_key, file_name, content_type, size_bytes, source, uploaded_by, created_at, deleted_at, deleted_by, delete_reason)
SELECT m.id, cs.customer_id,
       CASE WHEN m.kind = 'link' THEN 'link' ELSE 'file' END,
       COALESCE(cci.label, m.label) || ' · ' || cs.case_number,
       m.url, m.r2_key, m.file_name, m.content_type, m.size_bytes,
       CASE WHEN m.source = 'link' THEN 'link' ELSE 'upload' END,
       m.uploaded_by, m.created_at, m.deleted_at, m.deleted_by, m.delete_reason
  FROM attachments_moved_v175 m
  JOIN cases cs ON cs.id = m.case_id
  LEFT JOIN case_checklist_items cci ON cci.id = m.checklist_item_id;

DELETE FROM attachments WHERE id IN (SELECT id FROM attachments_moved_v175)
  AND id IN (SELECT id FROM customer_attachments);
