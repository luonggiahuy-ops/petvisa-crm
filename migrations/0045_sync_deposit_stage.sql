-- v1.83: đồng bộ dữ liệu cũ theo quy tắc mới "đã thu cọc thì dữ liệu khác đi theo".
-- 1) Ca đang mở ở Tiếp nhận / Tư vấn, báo giá mà đã có cọc (và đã chọn nước đến thật) → chuyển "Đã cọc", ghi lịch sử.
-- 2) Ba mẹ còn là "Khách mới" mà có ca đã cọc → khách đang làm.
-- Sao lưu trạng thái cũ vào bảng deposit_sync_v183 để đối chiếu / hoàn tác nếu cần.

CREATE TABLE IF NOT EXISTS deposit_sync_v183 (kind TEXT, id TEXT, old_value TEXT, created_at TEXT);

INSERT INTO deposit_sync_v183 (kind, id, old_value, created_at)
SELECT 'case_stage', id, current_stage, strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
FROM cases
WHERE current_stage IN ('lead', 'consult_quote') AND IFNULL(deposit_status, 'none') <> 'none'
  AND IFNULL(is_cancelled, 0) = 0 AND archived_at IS NULL
  AND IFNULL(destination_template_id, '') NOT IN ('', 'dst_other');

INSERT INTO case_stage_history (id, case_id, from_stage, to_stage, changed_by, note, created_at)
SELECT 'csh_v183_' || s.id, s.id, s.old_value, 'deposit', NULL, 'Tự chuyển khi đã có cọc (đồng bộ dữ liệu v1.83)', s.created_at
FROM deposit_sync_v183 s WHERE s.kind = 'case_stage';

UPDATE case_stages SET status = 'done', completed_at = COALESCE(completed_at, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
WHERE stage_key IN ('lead', 'consult_quote') AND case_id IN (SELECT id FROM deposit_sync_v183 WHERE kind = 'case_stage');
UPDATE case_stages SET status = 'in_progress', entered_at = COALESCE(entered_at, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
WHERE stage_key = 'deposit' AND case_id IN (SELECT id FROM deposit_sync_v183 WHERE kind = 'case_stage');

UPDATE cases SET current_stage = 'deposit', stage_status = 'in_progress',
       deposit_paid_at = COALESCE(deposit_paid_at, deposit_date, strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
       updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE id IN (SELECT id FROM deposit_sync_v183 WHERE kind = 'case_stage');

INSERT INTO deposit_sync_v183 (kind, id, old_value, created_at)
SELECT 'customer_status', c.id, c.status, strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
FROM customers c
WHERE c.status = 'lead' AND EXISTS (
  SELECT 1 FROM cases cs WHERE cs.customer_id = c.id AND IFNULL(cs.deposit_status, 'none') <> 'none' AND IFNULL(cs.is_cancelled, 0) = 0);

UPDATE customers SET status = 'active', updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE id IN (SELECT id FROM deposit_sync_v183 WHERE kind = 'customer_status');
