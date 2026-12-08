-- 0018: Canada theo anh Huy chốt (PVCB-8). Chỉ cập nhật nội dung, không xóa dòng / cột nào.
-- 1) Microchip: không bắt buộc, khuyến cáo nên gắn.
UPDATE destination_checklist_items
SET label = 'Microchip (không bắt buộc, khuyến cáo nên gắn)',
    description = 'CFIA không bắt buộc microchip với thú cưng cá nhân. Petvisa khuyến cáo nên gắn chip để nhận diện bé trên giấy tờ và khi thất lạc.',
    is_required = 0, needs_confirm = 0,
    internal_note = 'Anh Huy chốt 01/12/2026: chip tùy chọn, khuyến cáo nên gắn.',
    updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE id = 'dci_ca_microchip';

UPDATE case_checklist_items
SET label = 'Microchip (không bắt buộc, khuyến cáo nên gắn)',
    description = 'CFIA không bắt buộc microchip với thú cưng cá nhân. Petvisa khuyến cáo nên gắn chip để nhận diện bé trên giấy tờ và khi thất lạc.',
    is_required = 0, needs_confirm = 0,
    updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE template_item_id = 'dci_ca_microchip';

-- 2) "Chi cục xác nhận" chính là giấy kiểm dịch xuất cảnh: đổi tên dòng, không còn là yêu cầu riêng cần xác nhận.
UPDATE destination_checklist_items
SET label = 'Giấy kiểm dịch xuất cảnh (Chi cục Thú y cấp)',
    description = 'Giấy kiểm dịch động vật xuất cảnh do Chi cục Thú y cấp; đây cũng là bước "Chi cục xác nhận" của hồ sơ, không làm riêng.',
    is_required = 1, needs_confirm = 0,
    internal_note = 'Anh Huy chốt 01/12/2026: dòng Chi cục xác nhận = giấy kiểm dịch.',
    updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE id = 'dci_ca_authority';

UPDATE case_checklist_items
SET label = 'Giấy kiểm dịch xuất cảnh (Chi cục Thú y cấp)',
    description = 'Giấy kiểm dịch động vật xuất cảnh do Chi cục Thú y cấp; đây cũng là bước "Chi cục xác nhận" của hồ sơ, không làm riêng.',
    is_required = 1, needs_confirm = 0,
    updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE template_item_id = 'dci_ca_authority';

-- 3) Mốc "Chi cục xác nhận" của ca Canada đổi tên thành giấy kiểm dịch (giữ ngày đã nhập).
UPDATE case_milestones
SET label = 'Giấy kiểm dịch (Chi cục Thú y cấp)', updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE milestone_key = 'authority_endorsement'
  AND case_id IN (SELECT id FROM cases WHERE destination_template_id = 'dst_ca');

-- 4) RNATT vẫn không áp dụng cho Canada (giữ như 0014).
UPDATE destination_checklist_items SET is_active = 0 WHERE id = 'dci_ca_rnatt' AND is_active <> 0;

-- 5) Ghi chú quy tắc microchip Canada.
UPDATE destination_rules SET label = 'Microchip: không bắt buộc, khuyến cáo nên gắn', updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = 'rule_ca_microchip_note';
