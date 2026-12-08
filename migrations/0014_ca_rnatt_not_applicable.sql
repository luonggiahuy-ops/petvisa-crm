-- Petvisa CRM v1.9 (0014): Canada không áp dụng RNATT (anh Huy xác nhận).
-- Chỉ THÊM cột và cập nhật cờ; không xóa dòng nào, đổi lại được.

-- 1) Mục checklist ẩn theo bảng yêu cầu (mục master tắt), lưu trạng thái cũ để khôi phục.
ALTER TABLE case_checklist_items ADD COLUMN rule_hidden INTEGER NOT NULL DEFAULT 0
  CHECK (rule_hidden IN (0, 1));
ALTER TABLE case_checklist_items ADD COLUMN rule_prev_status TEXT;

-- 2) Mục master RNATT của Canada: tắt (is_active = 0), ca mới không sinh mục này. Giữ nguyên dòng.
UPDATE destination_checklist_items
   SET is_active = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
 WHERE id = 'dci_ca_rnatt';

-- 3) Mục RNATT đã có trong các ca Canada: đánh dấu Không áp dụng, lưu trạng thái cũ (đổi lại được).
UPDATE case_checklist_items
   SET rule_hidden = 1,
       rule_prev_status = status,
       status = 'not_applicable',
       updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
 WHERE template_item_id = 'dci_ca_rnatt' AND rule_hidden = 0;

-- 4) Mốc titer: Canada có requires_titer = 0 nên không sinh mốc titer_* (đã kiểm tra, không có mốc RNATT/titer
--    nào trong ca Canada). Giữ cờ này bằng 0, không cần đổi.
UPDATE destination_templates SET requires_titer = 0 WHERE id = 'dst_ca' AND requires_titer <> 0;
