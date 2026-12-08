-- v1.7: thêm điểm đến Canada (dst_ca). Chỉ INSERT OR IGNORE — không xóa, không ghi đè dữ liệu đã sửa.
-- Đối chiếu CFIA ngày 2026-11-30 (giờ Việt Nam), nguồn chính thức inspection.canada.ca (và tool nhập thú cưng của CFIA).
-- Phạm vi mặc định của mẫu này: thú cưng cá nhân (personal pet) từ Việt Nam.
-- Việt Nam KHÔNG nằm trong danh sách nước được CFIA công nhận miễn dại; Việt Nam NẰM trong danh sách nước nguy cơ cao về dại do virus typ chó.

INSERT OR IGNORE INTO destination_templates (
  id, country_code, country_name, entry_type,
  requires_microchip, requires_rabies_vaccine, rabies_min_age_days, rabies_wait_days,
  requires_titer, titer_lab_notes, titer_wait_days,
  requires_health_cert, health_cert_validity_days,
  requires_import_permit, requires_quarantine, quarantine_notes,
  endorsing_authority_notes, other_notes, is_active,
  source_urls, uncertainty_notes, last_verified_on,
  created_at, updated_at
) VALUES (
  'dst_ca',
  'CA',
  'Canada',
  'personal_pet_from_non_rabies_free',
  0, 1, 84, NULL,
  0,
  'Không bắt buộc RNATT nếu bé (từ 3 tháng tuổi) đã có giấy tiêm dại còn hiệu lực. CFIA chấp nhận RNATT đạt ít nhất 0,5 IU/ml, lấy ít nhất 30 ngày sau một mũi dại trước đó, kèm báo cáo lab nhận diện đúng bé, như một cách thay giấy tiêm dại còn hiệu lực (Import Reference Document, sửa gần nhất 2025-10-08). Với miễn trừ y khoa (không tiêm được): CFIA nêu RNATT 0,5 IU/ml lấy trong 6 tháng ngay trước khi nhập cảnh và ít nhất 30 ngày sau mũi dại; phải xin phép National Centre for Permissions. Bé chưa từng tiêm dại sẽ không có titer.',
  30,
  0, 3,
  0, 0,
  'Thú cưng chó nhập theo diện cá nhân từ mọi nước: CFIA nêu không phải cách ly sau nhập cảnh tại Canada. Diện thương mại / không phải thú cưng cá nhân: xem ghi chú cấm chó thương mại từ nước nguy cơ cao.',
  'Giấy tờ CFIA cho thú cưng cá nhân thường do bác sĩ thú y có giấy phép cấp (tiếng Anh hoặc Pháp, hoặc bản dịch kèm chứng thực). Không thấy CFIA bắt buộc cơ quan thú y xuất khẩu xác nhận giấy tiêm dại cho thú cưng cá nhân trong tool nhập cảnh; vẫn kiểm tra AIRS / tình huống từng hồ sơ. Hãng bay và tỉnh / vùng đích có thể đòi thêm.',
  'Áp dụng chính cho THÚ CƯNG CÁ NHÂN (personal pet) từ Việt Nam (nước không được CFIA công nhận miễn dại; đồng thời nằm trong danh sách nguy cơ cao về dại typ chó).
CHÓ từ 3 tháng tuổi: giấy tiêm dại còn hiệu lực (tiếng Anh hoặc Pháp; hoặc hộ chiếu thú cưng EU nếu đủ mục) HOẶC báo cáo RNATT đạt như trên; bé phải trông khỏe và đáp ứng quy định vận chuyển nhân đạo. Giấy tiêm dại cần: nhận diện bé (tuổi, giống, giống đực/cái, màu/dấu, cân, số chip/xăm nếu có), ngày tiêm, tên thương mại và số lô vaccine được cấp phép, thời hạn miễn dịch (nếu không ghi thì CFIA coi 1 năm từ ngày tiêm), tên và chữ ký bác sĩ thú y, chữ đọc được.
CHÓ dưới 3 tháng tuổi, ba mẹ đi cùng: giấy chứng minh tuổi do bác sĩ thú y; bé trông khỏe; CFIA không đòi giấy tiêm dại ở độ tuổi này.
CHÓ dưới 8 tháng tuổi, KHÔNG có ba mẹ đi cùng (gửi trước / cargo): thêm Veterinary Certificate of Health cấp trong 72 giờ trước lúc nhập cảnh (không thay bằng hộ chiếu EU); khám đủ 8 tuần tuổi; đã tiêm distemper, adenovirus 2 (hepatitis), parainfluenza, parvovirus khi ít nhất 6 tuần tuổi, ghi ngày / tên / nhà sản xuất / số lô vaccine. Chó 8 tháng tuổi trở lên: tool CFIA không hỏi ba mẹ có đi cùng hay không và không liệt kê giấy sức khỏe 72 giờ như điều kiện liên bang.
MÈO dưới 3 tháng tuổi: chỉ cần chứng minh tuổi. MÈO từ 3 tháng tuổi: giấy tiêm dại còn hiệu lực (cùng yêu cầu hình thức như chó) HOẶC các cách khác trong Import Reference Document (sống 6 tháng tại nước miễn dại — không áp dụng khi đi từ Việt Nam; hoặc RNATT). Nếu mèo chưa đạt yêu cầu dại khi đến, CFIA có thể yêu cầu tiêm trong thời hạn và nộp giấy cho văn phòng CFIA, phí do ba mẹ chịu.
CẤM: từ 28/09/2022, chó THƯƠNG MẠI từ nước nguy cơ cao về dại typ chó (gồm Việt Nam) không được nhập Canada; CFIA không cấp phép nhập cho diện này. Thương mại gồm: bán, chuyển nhượng, nhận nuôi, nuôi dưỡng hộ, phối giống, triển lãm, nghiên cứu, đưa cho người khác, chó về từ diện thương mại Canada, và tình trạng huấn luyện (ví dụ để thành chó hỗ trợ). Hồ sơ Petvisa mặc định là thú cưng cá nhân của ba mẹ — phải xác nhận không rơi vào diện thương mại.
Chó hỗ trợ (assistance dog) có mục riêng trong tool CFIA; không gồm thú hỗ trợ cảm xúc / therapy / đang huấn luyện.
Không có giấy phép nhập cảnh CFIA cho thú cưng cá nhân thông thường (trừ miễn trừ y khoa hoặc diện khác).',
  1,
  '[{"title":"CFIA: Bringing animals to Canada (tool nhập thú cưng)","url":"https://inspection.canada.ca/en/importing-food-plants-animals/pets"},{"title":"CFIA pet import tool content (nội dung kết quả tool)","url":"https://active.inspection.gc.ca/english/fieldflow/anima/pet-import-tool-content-e.aspx"},{"title":"CFIA: Import Reference Document (Health of Animals Regulations), last amended 2025-10-08","url":"https://inspection.canada.ca/en/animal-health/terrestrial-animals/imports/import-policies/general/reference-document"},{"title":"CFIA: Countries recognized as rabies-free for domestic cats and dogs","url":"https://inspection.canada.ca/en/importing-food-plants-animals/pets/rabies-free"},{"title":"CFIA: Countries at high-risk for dog rabies (includes Vietnam)","url":"https://inspection.canada.ca/en/animal-health/terrestrial-animals/diseases/reportable/rabies/countries-high-risk-dog"},{"title":"CFIA: Notice — commercial dogs from high-risk dog-rabies countries prohibited (2022-06-28; effective 2022-09-28)","url":"https://inspection.canada.ca/en/animal-health/terrestrial-animals/diseases/reportable/rabies/notice-industry-2022-06-28"},{"title":"CFIA: Travelling with your dog","url":"https://inspection.canada.ca/en/travelling-pets-food-plants/travelling-pets/dog-travel"}]',
  'CHƯA CHẮC / cần xác nhận khi làm hồ sơ thật: (1) Danh sách nước miễn dại và nước nguy cơ cao CFIA có thể đổi — luôn mở lại hai trang danh sách trước từng case. (2) Microchip: CFIA ghi "số chip/xăm nếu có" trên giấy, không thấy bắt buộc chip ISO ở cấp liên bang cho thú cưng cá nhân; hãng bay hoặc tỉnh / vùng có thể đòi chip. (3) Giấy sức khỏe 72 giờ: tool CFIA chỉ nêu bắt buộc với chó dưới 8 tháng tuổi không có ba mẹ đi cùng; với chó 8 tháng trở lên hoặc ba mẹ đi cùng, không thấy CFIA liệt kê giấy này như điều kiện liên bang — hãng bay thường vẫn đòi giấy sức khỏe. (4) Thời gian chờ 28 ngày sau tiêm dại: thấy ở quy tắc chó thương mại dưới 8 tháng (diện này từ Việt Nam đang bị cấm), không thấy áp dụng cho thú cưng cá nhân trong tool. (5) AIRS có thể có điều kiện chi tiết hơn tool công khai; nên đối chiếu AIRS và văn phòng CFIA tại cửa khẩu đến. (6) Tỉnh / vùng Canada có thể có quy định dại riêng sau khi nhập cảnh. (7) Chó hỗ trợ và miễn trừ y khoa là diện riêng, không dùng checklist mặc định này. (8) Mốc "cơ quan xác nhận" có thể được CRM tạo mặc định: CFIA với thú cưng cá nhân thường chỉ cần giấy bác sĩ thú y có giấy phép — xác nhận lại nếu AIRS đòi khác. (9) Tool CFIA yêu cầu bật JavaScript; nội dung từng nhánh lấy từ trang pet-import-tool-content và Import Reference Document.',
  '2026-11-30',
  strftime('%Y-%m-%dT%H:%M:%SZ', 'now'),
  strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
);

-- Quy tắc (info / kiểm tra). INSERT OR IGNORE theo id.
INSERT OR IGNORE INTO destination_rules (id, destination_template_id, rule_type, label, description, params_json, species, severity, sort_order, source_note, created_at, updated_at)
SELECT 'rule_ca_commercial_ban', 'dst_ca', 'info', 'Cấm chó thương mại từ Việt Nam',
         'Từ 28/09/2022 CFIA cấm nhập chó diện thương mại (bán, nhận nuôi, nuôi hộ, phối giống, triển lãm, nghiên cứu, chuyển nhượng, huấn luyện để thành chó hỗ trợ, v.v.) từ nước nguy cơ cao về dại typ chó, gồm Việt Nam. Chỉ làm hồ sơ thú cưng cá nhân của ba mẹ; nếu là diện thương mại thì dừng và kiểm tra lại với CFIA.',
         '{}', 'dog', 'red', 5,
         'CFIA notice 2022-06-28, hiệu lực 2022-09-28; danh sách nước nguy cơ cao (có Việt Nam).',
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_ca');

INSERT OR IGNORE INTO destination_rules (id, destination_template_id, rule_type, label, description, params_json, species, severity, sort_order, source_note, created_at, updated_at)
SELECT 'rule_ca_rabies_min_age', 'dst_ca', 'rabies_min_age', 'Tiêm dại khi bé đủ 3 tháng tuổi (84 ngày)',
         'CFIA lấy mốc 3 tháng tuổi cho yêu cầu giấy tiêm dại với chó và mèo. Mèo / chó dưới 3 tháng tuổi khi nhập cảnh: không đòi giấy tiêm dại (cần chứng minh tuổi).',
         '{"min_days":84}', 'all', 'red', 20,
         'CFIA pet import tool; Import Reference Document (sửa 2025-10-08).',
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_ca');

INSERT OR IGNORE INTO destination_rules (id, destination_template_id, rule_type, label, description, params_json, species, severity, sort_order, source_note, created_at, updated_at)
SELECT 'rule_ca_rabies_required', 'dst_ca', 'rabies_required', 'Có giấy tiêm dại còn hiệu lực (bé từ 3 tháng tuổi)',
         'Chó và mèo từ 3 tháng tuổi, đi từ nước không được CFIA công nhận miễn dại (Việt Nam): giấy tiêm dại còn hiệu lực bằng tiếng Anh hoặc Pháp, do bác sĩ thú y có giấy phép cấp, đủ các mục CFIA nêu; hoặc RNATT đạt 0,5 IU/ml theo hướng dẫn CFIA. Nếu thiếu khi đến, CFIA có thể yêu cầu tiêm sau và nộp giấy, phí do ba mẹ chịu.',
         '{}', 'all', 'red', 30,
         'CFIA pet import tool (cat-dom-a3-rabies, dog-per-3-8-acc-rabies, dog-per-a8-rabies); Import Reference Document.',
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_ca');

INSERT OR IGNORE INTO destination_rules (id, destination_template_id, rule_type, label, description, params_json, species, severity, sort_order, source_note, created_at, updated_at)
SELECT 'rule_ca_rabies_valid', 'dst_ca', 'rabies_valid_at_flight', 'Vaccine dại còn hiệu lực vào ngày bay',
         'Nếu giấy không ghi thời hạn miễn dịch, CFIA coi hiệu lực 1 năm từ ngày tiêm. Mang bản gốc / bản in rõ chữ.',
         '{}', 'all', 'red', 40,
         'CFIA pet import tool: duration of immunity, otherwise valid 1 year.',
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_ca');

INSERT OR IGNORE INTO destination_rules (id, destination_template_id, rule_type, label, description, params_json, species, severity, sort_order, source_note, created_at, updated_at)
SELECT 'rule_ca_health_unacc', 'dst_ca', 'info', 'Giấy sức khỏe 72 giờ: chó dưới 8 tháng, không có ba mẹ đi cùng',
         'Với chó dưới 8 tháng tuổi gửi không có ba mẹ đi cùng, CFIA đòi Veterinary Certificate of Health khám trong 72 giờ ngay trước lúc nhập cảnh, bé ít nhất 8 tuần tuổi lúc khám, đã tiêm distemper / adenovirus 2 / parainfluenza / parvovirus từ 6 tuần tuổi. Không dùng hộ chiếu EU thay giấy này. Chó 8 tháng trở lên hoặc ba mẹ đi cùng: tool CFIA không liệt kê giấy này như điều kiện liên bang — vẫn hỏi hãng bay.',
         '{}', 'dog', 'yellow', 50,
         'CFIA pet import tool: dog-per-u3-no-acc, dog-per-3-8-no-acc-rabies.',
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_ca');

INSERT OR IGNORE INTO destination_rules (id, destination_template_id, rule_type, label, description, params_json, species, severity, sort_order, source_note, created_at, updated_at)
SELECT 'rule_ca_cat_young', 'dst_ca', 'info', 'Mèo dưới 3 tháng tuổi: chứng minh tuổi',
         'Mèo nhà dưới 3 tháng tuổi: CFIA chỉ nêu cần chứng minh tuổi; không đòi giấy tiêm dại ở độ tuổi này.',
         '{}', 'cat', 'yellow', 60,
         'CFIA pet import tool: cat-dom-u3.',
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_ca');

INSERT OR IGNORE INTO destination_rules (id, destination_template_id, rule_type, label, description, params_json, species, severity, sort_order, source_note, created_at, updated_at)
SELECT 'rule_ca_no_quarantine', 'dst_ca', 'info', 'Thú cưng cá nhân: không cách ly sau nhập cảnh',
         'CFIA nêu chó thú cưng nhập từ mọi nước không phải cách ly sau nhập cảnh tại Canada. Vẫn có thể bị kiểm tra tại cửa khẩu; nên liên hệ văn phòng CFIA gần cửa khẩu nếu AIRS yêu cầu kiểm tra trước.',
         '{}', 'all', 'yellow', 70,
         'Import Reference Document (note: pet dogs not subject to post-import quarantine); tool: advance notice / inspection.',
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_ca');

INSERT OR IGNORE INTO destination_rules (id, destination_template_id, rule_type, label, description, params_json, species, severity, sort_order, source_note, created_at, updated_at)
SELECT 'rule_ca_language', 'dst_ca', 'info', 'Giấy tờ bằng tiếng Anh hoặc Pháp',
         'Giấy tiêm dại, giấy sức khỏe và giấy thú y phải bằng tiếng Anh hoặc Pháp, chữ đọc được. Nếu bản gốc ngôn ngữ khác: cần bản dịch (dịch thuật viên có chứng chỉ, hoặc bản dịch kèm tuyên thệ); người nhập cảnh hoặc người nhà không tự dịch. Mọi dấu / con dấu không phải Anh hoặc Pháp cũng phải dịch.',
         '{}', 'all', 'yellow', 80,
         'CFIA pet import tool (rabies certificate language; table note on official translation).',
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_ca');

INSERT OR IGNORE INTO destination_rules (id, destination_template_id, rule_type, label, description, params_json, species, severity, sort_order, source_note, created_at, updated_at)
SELECT 'rule_ca_microchip_note', 'dst_ca', 'info', 'Microchip: không thấy bắt buộc liên bang với thú cưng cá nhân',
         'CFIA yêu cầu ghi số chip hoặc xăm trên giấy "nếu có". Không thấy bắt buộc cấy chip ISO cho thú cưng cá nhân ở cấp liên bang. Vẫn nên cấy chip vì hãng bay / tỉnh có thể đòi, và để khớp giấy tờ.',
         '{}', 'all', 'yellow', 90,
         'CFIA pet import tool: identify the animal (... and microchip/tattoo number if applicable).',
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_ca');

-- Checklist mẫu theo điểm đến
INSERT OR IGNORE INTO destination_checklist_items (id, destination_template_id, item_key, label, description, species, customer_provides, is_required, sort_order, created_at, updated_at)
SELECT 'dci_ca_passport', 'dst_ca', 'owner_passport', 'Hộ chiếu của ba mẹ (bản chụp)', 'Dùng để đối chiếu chủ thú cưng trên giấy tờ CFIA.', 'all', 1, 1, 10,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_ca');

INSERT OR IGNORE INTO destination_checklist_items (id, destination_template_id, item_key, label, description, species, customer_provides, is_required, sort_order, created_at, updated_at)
SELECT 'dci_ca_ticket', 'dst_ca', 'owner_ticket', 'Vé máy bay của ba mẹ (nếu đi cùng bé)', 'Nếu ba mẹ không đi cùng chó dưới 8 tháng tuổi thì áp dụng giấy sức khỏe 72 giờ (mục riêng).', 'all', 1, 0, 20,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_ca');

INSERT OR IGNORE INTO destination_checklist_items (id, destination_template_id, item_key, label, description, species, customer_provides, is_required, sort_order, created_at, updated_at)
SELECT 'dci_ca_personal', 'dst_ca', 'personal_pet_confirm', 'Xác nhận đây là thú cưng cá nhân của ba mẹ', 'Không phải diện thương mại (bán, nhận nuôi, nuôi hộ, phối giống, triển lãm, nghiên cứu, chuyển nhượng). Chó thương mại từ Việt Nam đang bị CFIA cấm.', 'dog', 1, 1, 30,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_ca');

INSERT OR IGNORE INTO destination_checklist_items (id, destination_template_id, item_key, label, description, species, customer_provides, is_required, sort_order, created_at, updated_at)
SELECT 'dci_ca_age_proof', 'dst_ca', 'age_proof', 'Giấy chứng minh tuổi của bé (bác sĩ thú y)', 'Bắt buộc với mèo dưới 3 tháng và chó dưới 3 tháng tuổi. Chó gửi không có ba mẹ đi cùng phải đủ 8 tuần tuổi lúc khám.', 'all', 0, 0, 40,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_ca');

INSERT OR IGNORE INTO destination_checklist_items (id, destination_template_id, item_key, label, description, species, customer_provides, is_required, sort_order, created_at, updated_at)
SELECT 'dci_ca_rabies', 'dst_ca', 'rabies_cert', 'Giấy tiêm dại còn hiệu lực (Anh hoặc Pháp)', 'Bắt buộc với chó và mèo từ 3 tháng tuổi khi đi từ Việt Nam. Đủ mục CFIA: nhận diện bé, ngày tiêm, tên và số lô vaccine, thời hạn miễn dịch (không ghi thì coi 1 năm), chữ ký bác sĩ thú y có giấy phép. Hộ chiếu thú cưng EU được CFIA chấp nhận thay giấy tiêm dại nếu đủ mục.', 'all', 0, 1, 50,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_ca');

INSERT OR IGNORE INTO destination_checklist_items (id, destination_template_id, item_key, label, description, species, customer_provides, is_required, sort_order, created_at, updated_at)
SELECT 'dci_ca_rnatt', 'dst_ca', 'rnatt_report', 'Báo cáo RNATT (nếu không dùng giấy tiêm dại còn hiệu lực)', 'Đạt ít nhất 0,5 IU/ml, lấy ít nhất 30 ngày sau một mũi dại trước đó; báo cáo lab nhận diện đúng bé, mang theo khi nhập cảnh. Miễn trừ y khoa: CFIA nêu thêm lấy trong 6 tháng trước khi vào Canada và phải xin phép. Không dùng cho bé chưa từng tiêm dại.', 'all', 0, 0, 60,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_ca');

INSERT OR IGNORE INTO destination_checklist_items (id, destination_template_id, item_key, label, description, species, customer_provides, is_required, sort_order, created_at, updated_at)
SELECT 'dci_ca_health_unacc', 'dst_ca', 'health_cert_unaccompanied', 'Veterinary Certificate of Health (72 giờ) — chó dưới 8 tháng, không có ba mẹ đi cùng', 'Giấy của bác sĩ thú y khám trong 72 giờ trước lúc nhập cảnh, giấy tiêu đề phòng khám, Anh hoặc Pháp. Ghi ngày giờ (kèm múi giờ). Xác nhận bé khỏe, đủ 8 tuần tuổi, đủ sức đi đường, đã tiêm distemper / adenovirus 2 / parainfluenza / parvovirus từ 6 tuần tuổi (ghi ngày, tên, nhà sản xuất, số lô). Không thay bằng hộ chiếu EU.', 'dog', 0, 0, 70,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_ca');

INSERT OR IGNORE INTO destination_checklist_items (id, destination_template_id, item_key, label, description, species, customer_provides, is_required, sort_order, created_at, updated_at)
SELECT 'dci_ca_vaccine_book', 'dst_ca', 'vaccine_book', 'Sổ tiêm của bé', 'Bản chụp để đối chiếu với giấy tiêm dại và (nếu có) vaccine nhóm chó trên giấy sức khỏe.', 'all', 1, 0, 80,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_ca');

INSERT OR IGNORE INTO destination_checklist_items (id, destination_template_id, item_key, label, description, species, customer_provides, is_required, sort_order, created_at, updated_at)
SELECT 'dci_ca_microchip', 'dst_ca', 'microchip_recommended', 'Số microchip (nếu đã cấy; nên có)', 'CFIA không thấy bắt buộc chip cho thú cưng cá nhân ở cấp liên bang, nhưng nếu có thì phải ghi trên giấy. Nên cấy để khớp giấy tờ và đáp ứng hãng bay / tỉnh.', 'all', 0, 0, 90,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_ca');

INSERT OR IGNORE INTO destination_checklist_items (id, destination_template_id, item_key, label, description, species, customer_provides, is_required, sort_order, created_at, updated_at)
SELECT 'dci_ca_translation', 'dst_ca', 'translation', 'Bản dịch Anh hoặc Pháp (nếu giấy gốc ngôn ngữ khác)', 'Dịch thuật viên có chứng chỉ, hoặc bản dịch kèm tuyên thệ. Không để ba mẹ hoặc người nhà tự dịch. Dịch cả dấu / con dấu.', 'all', 0, 0, 100,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_ca');

INSERT OR IGNORE INTO destination_checklist_items (id, destination_template_id, item_key, label, description, species, customer_provides, is_required, sort_order, created_at, updated_at)
SELECT 'dci_ca_airline', 'dst_ca', 'airline_requirements', 'Xác nhận điều kiện hãng bay (lồng, PETC / AVIH / cargo, giấy sức khỏe nếu hãng đòi)', 'CFIA nhắc kiểm tra thêm với hãng bay. Đây không phải điều kiện liên bang CFIA.', 'all', 0, 0, 110,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM destination_templates d WHERE d.id = 'dst_ca');
