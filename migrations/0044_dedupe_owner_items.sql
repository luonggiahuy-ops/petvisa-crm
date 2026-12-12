-- v1.83: giấy tờ của BA MẸ (hộ chiếu / giấy tờ tuỳ thân, vé máy bay của ba mẹ, tờ khai phi thương mại)
-- chỉ còn 1 mục cho mỗi ca. Trước đây ca nhiều bé có 1 mục cho mỗi bé (khoá mục có hậu tố __pet_…).
-- Giữ mục có trạng thái tốt nhất (đã kiểm tra > đã nhận > khác > thiếu), ưu tiên mục của bé chính;
-- tệp đính kèm của mục trùng chuyển sang mục được giữ; mục trùng sao lưu vào bảng checklist_owner_dups_v183 rồi xoá.
-- Chỉ xét các mục đang hiện (không bị ẩn theo bé / loài / quy tắc / loại ca / mẫu).

CREATE TABLE IF NOT EXISTS checklist_owner_dups_v183 AS
  SELECT *, '' AS kept_id FROM case_checklist_items WHERE 0;

CREATE TABLE owner_items_v183 AS
SELECT id, case_id,
       CASE WHEN instr(item_key, '__') > 0 THEN substr(item_key, 1, instr(item_key, '__') - 1) ELSE item_key END AS base,
       CASE status WHEN 'verified' THEN 5 WHEN 'received' THEN 4 WHEN 'missing' THEN 1 WHEN 'not_applicable' THEN 0 ELSE 3 END AS rank,
       length(item_key) AS klen, created_at
FROM case_checklist_items
WHERE IFNULL(pet_hidden, 0) = 0 AND IFNULL(species_hidden, 0) = 0 AND IFNULL(rule_hidden, 0) = 0
  AND IFNULL(kind_hidden, 0) = 0 AND IFNULL(tpl_hidden, 0) = 0
  AND (CASE WHEN instr(item_key, '__') > 0 THEN substr(item_key, 1, instr(item_key, '__') - 1) ELSE item_key END)
      IN ('owner_passport', 'imp_parent_id', 'owner_id_card', 'owner_cccd', 'owner_identity', 'owner_ticket', 'imp_ticket', 'owner_declaration');

CREATE TABLE owner_ranked_v183 AS
SELECT id, case_id, base,
       ROW_NUMBER() OVER (PARTITION BY case_id, base ORDER BY rank DESC, klen ASC, created_at ASC) AS rn
FROM owner_items_v183;

CREATE TABLE owner_map_v183 AS
SELECT d.id AS dup_id, k.id AS keep_id
FROM owner_ranked_v183 d
JOIN owner_ranked_v183 k ON k.case_id = d.case_id AND k.base = d.base AND k.rn = 1
WHERE d.rn > 1;

INSERT INTO checklist_owner_dups_v183
  SELECT c.*, m.keep_id FROM case_checklist_items c JOIN owner_map_v183 m ON m.dup_id = c.id;

UPDATE attachments
   SET checklist_item_id = (SELECT keep_id FROM owner_map_v183 WHERE dup_id = attachments.checklist_item_id)
 WHERE checklist_item_id IN (SELECT dup_id FROM owner_map_v183);

DELETE FROM case_checklist_items WHERE id IN (SELECT dup_id FROM owner_map_v183);

-- mục được giữ luôn gắn với BÉ CHÍNH và dùng mã gốc (bỏ hậu tố __pet_…), để bỏ bé phụ khỏi ca không làm ẩn mục của ba mẹ
UPDATE case_checklist_items
   SET pet_id = (SELECT cs.pet_id FROM cases cs WHERE cs.id = case_checklist_items.case_id),
       item_key = CASE
         WHEN instr(item_key, '__') > 0 AND NOT EXISTS (
           SELECT 1 FROM case_checklist_items x WHERE x.case_id = case_checklist_items.case_id
             AND x.item_key = substr(case_checklist_items.item_key, 1, instr(case_checklist_items.item_key, '__') - 1))
         THEN substr(item_key, 1, instr(item_key, '__') - 1) ELSE item_key END
 WHERE id IN (SELECT keep_id FROM owner_map_v183)
    OR id IN (SELECT id FROM owner_ranked_v183 WHERE rn = 1);

DROP TABLE owner_map_v183;
DROP TABLE owner_ranked_v183;
DROP TABLE owner_items_v183;
