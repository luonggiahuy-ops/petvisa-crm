# Nhật ký thay đổi Petvisa CRM

Mới nhất ở trên. Mỗi PR thêm tính năng ghi một mục ở đầu tệp này.

## v2.04 — Sửa bảng Ca trên máy tính bị vỡ cột Việc tiếp theo
- Lỗi ở v2.02: cột **Việc tiếp theo** không có độ rộng riêng, chỉ nhận phần còn lại sau 74% cho 3 cột đầu và 196px cho cột nút. Ở màn 1280–1536px phần còn lại chỉ vài chục px nên chữ bị bẻ từng 1–2 ký tự; cụm nút Gọi / Zalo / "→ bước tiếp theo" / ⋯ (không xuống dòng, canh phải) còn tràn sang trái đè lên cột này.
- Giờ: Tuyến bay 18%, Giai đoạn 16%, Việc tiếp theo 24%, cột Khách co giãn theo phần còn lại; cột nút chỉ giữ chỗ 52px cho nút ⋯. Gọi / Zalo / bước tiếp theo hiện nổi ở cuối dòng khi rê chuột, không chiếm chỗ của chữ. Màn cảm ứng chỉ hiện nút ⋯.
- Chữ chỉ xuống dòng giữa các từ. Nút trên đầu trang (Bảng, ?, Sắp xếp, Lọc, Chọn nhiều) xuống dòng khi thiếu chỗ thay vì tràn ra ngoài.
- Kiểm thử thêm trong `scripts/desk-lists-unit.mjs` (tính độ rộng cột ở 1024 / 1280 / 1366 / 1440 / 1920px). Điện thoại không đổi. Không đổi API, không đổi schema D1.

## v2.03 — Danh sách Bé trên máy tính: thẻ gọn
- Máy tính (từ 1024px): 4 thẻ một hàng, tên bé hiện đủ (xuống dòng khi dài, không còn "Ci…"). Thẻ còn: ảnh, tên + giới tính, loài · giống, **Ba mẹ**, giai đoạn ca + nước đến.
- Số chip / mã BE, số điện thoại ba mẹ, mã ca và nút Gọi / Chat lặp trên mọi thẻ được ẩn trên máy tính; vẫn có trong hồ sơ bé (bấm thẻ). Điện thoại giữ nguyên, vẫn có nút Gọi / Zalo.
- Thêm lọc **Đang có ca** / **Chưa có ca** (bấm lại để bỏ lọc), lọc ngay trên danh sách đã tải; số bé trên tiêu đề theo bộ lọc.
- Kiểm thử mới `scripts/desk-pets-unit.mjs`. Không đổi API, không đổi schema D1.

## v2.02 — Danh sách Ca trên máy tính gọn, giữ cờ và icon giấy tờ
- Bảng Ca trên máy tính còn 4 cột: **Khách · bé · giấy tờ**, **Tuyến bay · ngày bay**, **Giai đoạn · phụ trách**, **Việc tiếp theo**. Giữ lá cờ và hàng icon giấy tờ (của khách và của từng bé) để nhìn nhanh, theo ý anh.
- Hàng icon của khách nằm cạnh tên khách; mã ca nhỏ cạnh tên; mã bé (BE-…, số chip) chỉ còn trong hồ sơ bé.
- Tuyến bay nằm ngang (cờ + mã sân bay → cờ + mã sân bay), nhãn Nhập / Nội địa không còn bị bẻ thành cột chữ dọc; có mã sân bay đến thì không lặp tên nước bị cắt. Đếm ngược chỉ còn ở dòng ngày bay.
- Người phụ trách là vòng tròn chữ cái trong ô giai đoạn (rê chuột thấy tên, Admin bấm để giao / đổi), không tốn một cột. Bỏ cột Giấy tờ riêng vì hàng icon đã cho biết. Dấu ⚠ thiếu nguồn hoa hồng ghi rõ chữ "Thiếu nguồn HH".
- CSS mới `web/v54-desk-lists.css`, kiểm thử `scripts/desk-lists-unit.mjs`. Điện thoại (thẻ ca) không đổi. Không đổi API, không đổi schema D1.

## v2.01 — Hôm nay trên máy tính: số liệu trên cùng, 2 cột
- Màn rộng từ 1200px (máy tính): trên cùng là hàng **5 ô số liệu** (Cần làm ngay, Bay 14 ngày tới, Chờ cọc, Còn phải thu hoặc phản ánh / ca đỏ, bấm được) và **thanh giai đoạn** của ca đang mở. Trước đây phần này nằm trong khối gập ở cuối.
- Bên dưới chia **2 cột**: trái là việc phải làm (Chờ giao của Admin, Cần làm ngay với Quá hạn và Đến hạn hôm nay nằm cạnh nhau, hàng chờ / hạn giấy tờ của nhân viên Giấy tờ), mỗi việc một hàng ngang. Phải là **7 ngày tới** (mỗi ngày bao nhiêu việc, ngày nào có chuyến bay), **Sắp tới 14 ngày** mở sẵn, **Ca đứng lâu**; Vận hành có Chuyến bay 14 ngày ở đầu cột phải.
- Kéo cửa sổ qua mốc 1200px thì Hôm nay tự vẽ lại. Điện thoại và máy tính bảng giữ như cũ. Kiểm thử mới `scripts/desk-today-unit.mjs`. Không đổi API, không đổi schema D1.

## v2.00 — Tab Giấy tờ trong ca gọn như hồ sơ bé, xem PDF ngay trong app
- Mỗi giấy tờ còn **một dòng**: biểu tượng + tên + nhãn gọn **Bắt buộc** / **Ba mẹ gửi** (hoặc Thú y, Chi cục), rồi 3 nút **Thiếu · Đã nhận · Đã kiểm tra** bấm 1 lần là đổi (không còn ô chọn thả xuống). Cùng kiểu với bảng giấy tờ trong hồ sơ bé.
- Cuối dòng: có tệp thì nút **👁** mở ngay trình xem chung (ảnh, PDF vẽ bằng pdf.js, phóng to, In, Tải về), không tải tệp về máy; chưa có tệp thì nút **⬆** tải lên (mục đang thiếu tự chuyển Đã nhận như trước). Mục có nhiều tệp, hoặc hộ chiếu / CCCD ba mẹ (tệp lưu ở hồ sơ khách), thì 👁 mở bảng chi tiết.
- Bấm **tên giấy tờ** mở bảng chi tiết: mô tả, giờ nhận, người kiểm tra, các tệp (bấm để xem), Tải thêm, Gắn link, Không áp dụng / Áp dụng lại (người có quyền kiểm tra). Mô tả và giờ nhận không còn chiếm chỗ trên danh sách.
- Mục không áp dụng (ẩn theo nước, loài, loại ca, template) gom vào một dòng gập "N mục không áp dụng cho ca này".
- Quyền giữ như cũ: không có quyền kiểm tra thì nút Đã kiểm tra khoá; chỉ xem thì hiện chữ trạng thái và nút 👁. Kiểm thử mới `scripts/case-docs-unit.mjs`. Không đổi API, không đổi schema D1.

## v1.99 — Kho tệp: xem, chọn, xoá tệp ở một chỗ
- Trang mới **Kho tệp** (`#files`, menu Thêm › Công việc trên điện thoại, thanh bên › Dữ liệu khác trên máy tính): mọi tệp và link của ca, bé và ba mẹ, mới nhất trước, không phải mở từng ca.
- Tìm theo tên tệp, nhãn, mã ca, tên ba mẹ, tên bé, mục giấy tờ; lọc **Ảnh / PDF / Khác / Link**; nút **Của tôi** (ca / khách tôi phụ trách hoặc tôi tải lên). 60 tệp mỗi lần, có Xem thêm.
- Bấm tệp để xem (trình xem chung: phóng to, In, Tải về); chạm ô vuông để chọn nhiều, rồi **Tải về** hoặc **Xoá** (hộp xác nhận nêu số tệp và tên; xoá mềm, ghi nhật ký, lý do "Xoá từ Kho tệp"). Mỗi tệp có link về đúng ca / ba mẹ. Nút **Tải lên** mở hộp tải tệp sẵn có.
- API: `GET /api/attachments/all` (chỉ nhân viên, đối tác 403), `POST /api/attachments/bulk-delete` (quyền `documents.delete`, tối đa 100 tệp, kiểm quyền và ghi audit từng tệp). Không đổi schema D1.
- `smoke.sh` thêm 14 kiểm tra KT: (lọc, tìm, chia trang, đối tác bị chặn, Sales không xoá, xoá nhiều, tệp đã xoá biến mất).

## v1.98 — Danh sách Ca: nhân viên mở "Của tôi", bớt trùng với Hôm nay
- Nhân viên (Sales, Giấy tờ, Vận hành) mở trang Ca ở tab xem **Của tôi**; tab xem còn Của tôi · Bay 7 ngày · Tất cả. Bỏ "Hôm nay" và "Quá hạn" cho nhân viên vì việc trễ / hôm nay đã ở màn Hôm nay.
- Admin mở ở **Tất cả**, giữ đủ tab (Hôm nay, Quá hạn, Bay 7 ngày, Chưa giao) để lọc cả nhóm. Đối tác không đổi.
- Máy đã lưu tab xem cũ được đổi sang mặc định mới một lần (khoá `pv-cases-view-v198`); sau đó tab anh / nhân viên chọn được nhớ như cũ. Link có `?view=` vẫn mở đúng tab nếu tab đó có cho vai trò.
- Thẻ ca không đổi (đợt UX 2 đã gọn). Kiểm thử `scripts/mobile-ia-unit.mjs` chạy `viewDefs` / `defaultView` cho nhân viên và Admin. Không đổi API, không đổi schema D1.

## v1.97 — Admin có khối "Chờ giao" ở đầu Hôm nay
- Admin: khối đầu tiên của Hôm nay là **Chờ giao**: ca và khách chưa có người phụ trách chính, chờ lâu nhất trước (có số giờ / ngày đã chờ), 5 dòng + Xem thêm, nút **Giao** mở danh sách nhân viên như cũ. Khối Cần làm ngay của Admin không lặp lại các dòng này.
- Trang ca: Admin mở ca chưa có phụ trách chính (chưa huỷ, chưa hoàn tất) thì có nút **Giao ca** đầu hàng nút (dùng `pvGiveCase` sẵn có, giao xong mở lại ca).
- Sales, Giấy tờ, Vận hành không đổi. `PvStaffUx2.todayOrder("admin")` thêm "assign"; kiểm thử cập nhật theo. Không đổi API, không đổi schema D1.

## v1.96 — Nút + còn 4 mục chính theo thói quen
- Bảng **Tạo nhanh** (nút + điện thoại) và nút **Thêm** trên thanh bên dùng chung một danh sách (`quickAddItems()` trong `web/v17-ui.js`): **Ghi Zalo / cuộc gọi · Thêm việc · Thêm khách · Tải giấy tờ / ảnh**. Ít dùng hơn nằm trong **Khác**: Thêm phản ánh, Thêm lịch hẹn, Tải tệp cho khách / bé.
- Trước đây 5 lớp mã (v17, v18-files, v30, v41, v51) tự chèn mục nên có khoảng 7 mục lộn thứ tự, hai mục tải lên gần giống nhau, và chữ "hồ sơ" lệch quy ước. Gỡ phần chèn ở v18-files, v30, v41, v51; các hộp thoại giữ nguyên, `runQuickAdd` gọi `openTodoForm`, `pvSharePick`, `pvOpenQuickLog`.
- Kiểm thử: `scripts/mobile-ia-unit.mjs` kiểm thứ tự 4 mục, mục trong Khác, và không lớp nào còn tự chèn mục. Không đổi API, không đổi schema D1.

## v1.95 — Trang ca mở đúng tab theo giai đoạn; Ẩn / Xoá ca vào nút ⋯
- Mở một ca thì tab mặc định theo giai đoạn (`PvStaffUx2.caseDefaultTab`): Tiếp nhận / Tư vấn → **Tiền**; Đã cọc / Giấy tờ → **Giấy tờ**; Vận hành / Chờ bay → **Bay**; Hoàn tất → **Mốc**. Ca có phản ánh đang mở thì mở **Phản ánh**, có mốc trễ thì mở **Mốc**. Trước đây luôn mở Giấy tờ hoặc tab dùng lần trước trên máy.
- Vẽ lại cùng một ca (sau khi sửa) vẫn giữ tab đang xem. Bỏ việc nhớ tab theo máy (`pv-case-tab`).
- Hàng nút đầu trang ca còn Ghi chú · Gọi · Việc · Chat và nút **⋯**; **Ẩn ca** và **Xoá ca** nằm trong ⋯ (Xoá tô đỏ, vẫn có hộp xác nhận như cũ). Nút cũ được chuyển chỗ, giữ id và thao tác.
- Không đổi API, không đổi schema D1.

## v1.94 — Thanh menu dưới: Hôm nay · Ca · Khách · Chat · Thêm
- Điện thoại: mục **Việc** trên thanh dưới (chỉ mở lại Hôm nay ở chế độ Của tôi) thay bằng **Chat**, có số tin chưa đọc và rung nhẹ khi có tin mới như nút chat nổi trước đây. Đường dẫn `#mywork` cũ vẫn vào được Hôm nay · Của tôi.
- Bỏ **nút chat nổi** (chồng lên nút + ở góc phải). Chỉ còn một nút nổi là +.
- Máy tính: thanh bên bỏ "Việc của tôi" (trùng Hôm nay · Của tôi), thêm **Chat**. Nhóm Dữ liệu còn Khách, Ca; Bé, Đối tác, Thu chi chuyển sang nhóm **Dữ liệu khác**.
- `web/v40-chat.js`: mọi nút có `data-chat-nav` mở / đóng chat qua một lắng nghe chung (thanh bên vẽ lại vẫn chạy); số chưa đọc và trạng thái mở vẽ lên các nút này.
- Sửa 2 kiểm thử cũ vì hành vi đổi có chủ đích: `scripts/mobile-ia-unit.mjs` (thanh dưới: Chat thay Việc) và một dòng `smoke.sh` (trang chủ có `btnChatNav` thay vì `data-view="mywork"`). Không đổi API, không đổi schema D1.

## v1.93 — Hôm nay xếp theo mức gấp và theo vai trò
- Khối **Cần làm ngay** ở đầu Hôm nay gộp ba phần: **Khách mới chờ nhận** (chờ lâu nhất trước, 5 dòng + Xem thêm), **Quá hạn**, **Đến hạn hôm nay**. Trước đây khách mới chờ nhận nằm gần cuối, sau lịch trình 14 ngày.
- Thứ tự khối theo vai trò (`PvStaffUx2.todayOrder` trong `web/v52-staff-ux-core.js`): Sales / Admin: Cần làm ngay → Ca chưa có bước tiếp theo; Giấy tờ: Ca chờ giấy tờ → Hạn giấy tờ → Cần làm ngay → Ca đứng; Vận hành: Chuyến bay 14 ngày tới → Cần làm ngay → Ca đứng.
- **Sắp tới 14 ngày** thành khối gập có số đếm; với Vận hành bỏ chuyến bay trong khối này (đã có "Chuyến bay 14 ngày tới"), hết cảnh một chuyến hiện 2 lần.
- Hàng chip giai đoạn và Chỉ số nhanh gộp vào một khối gập **Ca theo giai đoạn · Chỉ số** ở cuối. Thanh tiến độ thành một dòng chữ dưới ngày ("đã xong 2/7 việc"). Hai khối gập nhớ trạng thái mở trên máy.
- `v52-staff-ux.js` không còn chèn khối theo vị trí các khối khác; `v35-today.js` để sẵn chỗ trống `data-slot` theo thứ tự vai trò, v52 điền vào đúng chỗ.
- Giữ nguyên: Của tôi / Cả nhóm, gom việc theo ca, Xem thêm, Dời hạn, nút Nhận / Giao, bảng bước tiếp theo sau khi bấm Xong, màn Lịch trình 30 ngày. Không đổi API, không đổi schema D1.

## Mẫu giấy tờ cho các nước còn lại của công cụ "Bé đi được chưa?"
- Migration `0048`: dữ liệu chép từ bảng quy định dùng chung trên petvisa.vn (WPCode snippet 10418, cập nhật 22/12/2026), chỉ đọc, không sửa web.
- **38 nước có mẫu riêng**: Đài Loan, Hồng Kông, Macau, Mông Cổ, Trung Quốc, Campuchia, Lào, Philippines, Thái Lan, Malaysia, Mexico, Guam, Anh, Belarus, Moldova, Albania, Bắc Macedonia, Bosnia và Herzegovina, Montenegro, Georgia, Serbia, Nga, Thổ Nhĩ Kỳ, Ấn Độ, Kyrgyzstan, Kazakhstan, Uzbekistan, Nepal, Oman, Qatar, UAE, New Zealand, Brazil, Argentina, Chile, Panama, Colombia, Nam Phi. Mỗi mẫu có giấy tờ ba mẹ, chip (nếu nước đó yêu cầu), tiêm dại, titer kèm số ngày chờ, giấy phép nhập khẩu kèm mốc ngày, đặt chỗ cách ly (nếu có), giấy sức khỏe theo mô tả của công cụ, giấy kiểm dịch xuất cảnh, và một mục không bắt buộc "Đọc lưu ý riêng của tuyến này" (cách ly, cảnh báo, giới hạn số bé). New Zealand, Guam để "cần xác nhận".
- **28 nước theo quy định EU**: 23 nước dùng chung mẫu Ca xuất · EU; Phần Lan, Ireland, Malta, Na Uy có thêm mục trị sán dây cho chó; Thụy Sĩ và Síp có thêm mục lưu ý riêng (giấy phép FSVO, báo trước 48 giờ, giống chó bị cấm).
- Chưa làm: Hawaii (CRM chưa có điểm đến riêng, sân bay HNL vào Hoa Kỳ), bay nội địa và chiều về Việt Nam (đã có mẫu Ca nhập / nội địa riêng).

## Mẫu giấy tờ theo công cụ "Bé đi được chưa?" (7 nước đầu)
- Migration `0047`: thêm mẫu **Ca xuất** cho **Nhật Bản** (9 mục: 2 mũi dại, titer chờ 180 ngày, thông báo AQS trước 40 ngày, Form AC), **Hàn Quốc** (8 mục), **Singapore** (10 mục: PALS và giấy phép nhập khẩu trước 30 ngày, đặt chỗ cách ly AQC, giấy Schedule III), **Úc** (8 mục, ghi rõ bé phải sống 180 ngày ở nước được Úc duyệt; các mục để "cần xác nhận"). Nguồn: dữ liệu công cụ trên petvisa.vn, bản chép 21/12/2026.
- **Đức** (`dst_de`) dùng chung mẫu Ca xuất · EU, giống ca có sân bay Frankfurt.
- Mỹ, EU, Canada đã có mẫu khớp với công cụ nên giữ nguyên, không ghi đè chỉnh sửa của admin.
- Nước nào admin đã tự tạo mẫu thì migration bỏ qua. Chỉ thêm dữ liệu, không đổi schema. Áp dụng cho ca tạo mới và ca đổi điểm đến; ca đang có không đổi.
- 32 nước còn lại của công cụ làm sau.

## Sửa 3 lỗi: Chưa giao, điểm đến theo sân bay, ghi chú checklist trống từ Tally
- **Chưa giao**: khi người tạo chọn rõ "Chưa giao" (gửi `owner_sales_id` rỗng), ca không tự giao cho Sales, kể cả khi đang bật "Cho Sales duy nhất". Ca vào "Khách mới chờ nhận". Ca từ Tally và nhập file (không gửi trường này) vẫn theo cài đặt Tự giao ca mới.
- **Điểm đến theo sân bay**: ca xuất đã có điểm đến riêng mà đổi sân bay đến sang nước khác thì điểm đến và mã nước đổi theo sân bay (giấy tờ cũ bị ẩn, giấy tờ nước mới hiện ra như khi chọn lại nước). Ca "Nước khác" vẫn chỉ đổi mã nước. Ca nhập và bay nội địa không đổi.
- **Tally**: ca đi nước chưa có mẫu giấy tờ (checklist trống) có lại ghi chú "Chưa có bộ yêu cầu nhập cảnh riêng...", như ca "Nước khác". Đếm mục thật trên ca nên ca nhập về Việt Nam (có giấy tờ) không bị gắn nhầm ghi chú này.
- `smoke.sh` có kiểm tra cho cả 3 chỗ. Không đổi schema D1.

## Đợt 1 nâng cấp — Kiểm thử tự chạy, hướng dẫn cho người sửa code
- **GitHub Actions** (`.github/workflows/test.yml`): mỗi PR và mỗi lần gộp vào `main` chạy `typecheck`, mọi `scripts/*-unit.*`, `test:claim`, và `smoke.sh` trên database local tạm. Không đụng Cloudflare, không cần secret.
- **`npm test`** chạy typecheck + toàn bộ kiểm thử đơn vị; `scripts/run-unit-tests.mjs` tự tìm bài mới theo tên `*-unit.ts` / `*-unit.mjs`.
- Sửa 7 bài kiểm thử đã cũ: 5 bài so số phiên bản cache cố định `v25-32` (nay kiểm dạng `v25-N`); `doc-templates` theo 3 mục ảnh CDC chó đi Mỹ từ v1.77 (9 → 12 mục, có kiểm tên 3 mục); `dot3` tạo cặp khoá VAPID tạm khi máy không có `.dev.vars`.
- **CLAUDE.md**: cấu trúc, quy tắc nghiệp vụ anh đã chốt, cách kiểm thử, quy tắc migration, điều không được làm. Nhật ký phiên bản chuyển từ README sang tệp này; mục Deploy trong README viết lại cho đúng hiện tại.
- `smoke.sh`: phần phát lại form Tally tiếng Việt (MeZzyE) chỉ chạy khi máy có tệp riêng `scripts/fixtures/tally-mezzey-test.json`; thiếu tệp thì ghi BỎ QUA và chạy tiếp. Dòng kết quả có thêm số bài bỏ qua.
- Không đổi schema D1, không đổi giao diện hay API.

## v1.92 — Hôm nay gọn hơn, ghi Zalo / cuộc gọi nhanh, thông báo bớt ồn
- **Tạo nhanh** (nút + trên điện thoại và Thêm trên máy tính) có **Ghi Zalo / cuộc gọi**: gợi ý ba mẹ / ca vừa mở, tìm theo tên / SĐT / bé / mã ca, chọn Zalo hoặc Gọi điện, dán ghi chú, hẹn Mai / 3 ngày / 1 tuần. Lưu vào nhật ký cuộc gọi sẵn có; nếu có hẹn thì tạo việc nội bộ gắn đúng ba mẹ / ca.
- **Hôm nay** có nút **Của tôi** / **Cả nhóm**. Mục **Việc** (điện thoại) và **Việc của tôi** (máy tính) mở Hôm nay ở chế độ Của tôi; link cũ `#mywork` vẫn vào được. Quá hạn gom theo ca, mặc định 5 nhóm, có **Xem thêm**.
- Bỏ hộp nổi **Bật thông báo** che danh sách. Trang **Thông báo** có dải nhắc gọn (tắt được, nhớ trên máy), gom thông báo theo ca, nút **Đã đọc tất cả**. Gợi ý cài app chỉ hiện lần đầu rồi nhớ đã xem / đã ẩn.

## Đợt 2 UX nhân viên — Ca đứng, bàn giao Đã cọc, thẻ Ca gọn
- **Hôm nay** có mục **Ca chưa có bước tiếp theo**: ca đang mở không có việc / mốc sắp tới, hoặc im lặng hơn 7 ngày. Tôn trọng **Của tôi / Cả nhóm**, thu gọn 5 dòng + **Xem thêm**. Mỗi dòng: **Ghi Zalo** (mở ghi nhanh đã chọn sẵn ca), **Hẹn lại** (Mai / 3 ngày / 1 tuần / Ngày khác), **Mất khách**.
- Chuyển ca sang **Đã cọc** mở một hộp: giao Giấy tờ / Vận hành nếu chưa giao (chọn sẵn khi chỉ có một người đúng vai trò) và điền mục còn trống (ngày bay, sân bay, cách bay, số chip, cân nặng). Vẫn chuyển được khi chưa biết. Người được giao nhận thông báo kèm chỗ còn thiếu.
- Hôm nay theo vai trò: Giấy tờ thấy ca chờ giấy tờ và hạn checklist theo ngày bay; Vận hành thấy chuyến 14 ngày tới kèm mục còn thiếu; Sales / Admin giữ việc hôm nay, quá hạn, ca đứng, khách chờ nhận.
- Thẻ Ca trên điện thoại bỏ hàng icon nhỏ; **Nhận ca** chỉ hiện khi ca chưa có người phụ trách. Nút đầu trang chi tiết ca có chữ ngắn (Ghi chú, Gọi, Ẩn, Xoá, Việc, Chat).
- Không đổi schema D1.

## v1.91 — Việc có link quay lại ca / ba mẹ
- Mỗi việc hiện link bấm được **📁 Ca …** và **👤 Ba mẹ …** (`pvTodoLinks` trong `pet-line.js`) ở: Việc của tôi, việc của phản ánh, tab Việc ở trang khách (chỉ link ca, vì đang ở trang khách), lịch ngày. Link thật `#cases?open=` / `#customers?open=`: bấm mở ngay, nhấn giữ để copy gửi Zalo, Ctrl/⌘ mở tab mới.
- Thông báo "Việc được giao" ghi rõ "Hạn … · Ca … · Ba mẹ …"; link thông báo ưu tiên **ca** trước khách (việc tạo từ ca mở đúng ca). Thông báo chỉ gắn ba mẹ mở được trang khách trong danh sách thông báo.

## v1.90 — Nhắc bước tiếp theo, ghi cuộc gọi ngoài app, bảng giai đoạn
- Bấm **Xong** một việc / mốc của ca đang mở (Hôm nay, việc ở trang khách, hộp sửa việc) → bảng nhỏ trượt lên: bước tiếp theo của ca (dùng lại `nextSteps`) + tạo nhanh việc tiếp theo (Mai / 3 ngày / 1 tuần). "Tắt nhắc" lưu theo máy (`pv-nextstep-off`). File `web/v50-nextstep.js/.css`.
- Tab **Gọi** ở trang khách có nút **+** để ghi cuộc gọi đã gọi ngoài app (danh bạ, Zalo): chọn ca, thêm kết quả "Đã nhắn Zalo". Ghi tay không xoá cuộc gọi thật đang chờ ghi chú. Gọi được / đã tư vấn / đã nhắn Zalo và có ca → nối sang bảng bước tiếp theo.
- Trang **Ca** có nút **Bảng / Danh sách**: cột theo giai đoạn (Tiếp nhận → Hoàn tất). Máy tính kéo thả sang cột bên cạnh; điện thoại bấm nút "→ bước sau". Dùng lại `quickTransition` nên giữ nguyên: chỉ 1 bước mỗi lần, điều kiện của server (nước đến, giấy tờ khi sang Đã bay...), nút Hoàn tác. Ca đã huỷ không lên bảng; cột Hoàn tất hiện tối đa 15 ca.

## v1.89 — Giao diện kiểu app điện thoại
- Đếm ngược ngày bay (`pvCountdown`): ≤7 ngày đỏ, ≤14 ngày vàng; ở danh sách ca, trang ca, cây ca và đầu trang khách.
- Thẻ vé máy bay ở Hôm nay → "Lịch trình 14 ngày tới": mã sân bay đi/đến, ngày bay, bé, đếm ngược, thanh giấy tờ x/y (`/api/today` thêm `route_from_iata`, `route_to_iata`, `docs_total`, `docs_done`).
- Hàng ảnh tròn các bé ở đầu trang khách: viền xanh = đủ giấy tờ trong ca đang mở, vàng = còn thiếu, xám = chưa có; bấm mở trang bé (`GET /api/customers/:id` thêm `photo_id`, `docs_total`, `docs_done` cho mỗi bé).
- Bớt khung lồng nhau: việc cần làm, cây ca, hộ chiếu/chuyến thành dòng phẳng có đường kẻ.
- Bớt màu cam: tên khách/bé/tiêu đề ca chữ đậm (link gạch chấm), nút phụ trung tính; cam dành cho hành động chính.
- Thanh menu dưới: mục đang chọn là viên nhạt sau icon thay vì khối cam đặc.

## v1.87 — Rà soát nhất quán: tab trên máy tính, phím mũi tên, bỏ chữ "Lead"

- Trang khách (chế độ tab): tiêu đề mục trùng tên tab ẩn chữ, giữ nút +/thao tác ở hàng mảnh bên phải; tab Chuyến (2 mục) giữ tiêu đề.
- Hàng tab trên **máy tính**: icon + chữ nằm ngang, chữ 13px, tab rộng vừa phải như Chrome; số đếm không đè chữ. Trang ca: bớt khoảng trống trên hàng tab.
- Hàng tab dùng được bằng **bàn phím**: ← → chuyển tab, Home / End về tab đầu / cuối.
- Bỏ các chữ "Lead" còn sót: "Khách mới chờ nhận", bộ lọc "Khách mới", "giai đoạn Tiếp nhận".

## v1.86 — Tab kiểu Chrome; hộp xác nhận trong app; đầu trang ca gọn

- **Hàng tab kiểu Google Chrome** (trang khách + trang ca): thanh nền đậm hơn, tab bo 2 góc trên; tab đang chọn cùng màu nền trang, loe 2 góc dưới và nối liền với nội dung; tab khác chìm xuống, có vạch ngăn mảnh. Màu trạng thái nằm ở icon + chữ + số đếm (xanh / vàng / đỏ / xám). Có bản cho chế độ tối.
- **Hộp xác nhận trong app** (`pvConfirm`) thay 24 hộp `confirm()` của trình duyệt: cùng phong cách app, nút nguy hiểm (xoá / huỷ / gỡ / thu hồi / rời nhóm) tô đỏ, Esc = huỷ, Enter = đồng ý; trên điện thoại hiện từ dưới lên. Giữ hộp của trình duyệt cho cảnh báo rời trang khi chưa lưu (cần trả lời ngay).
- **Đầu trang ca gọn**: "Chat về ca này" và "+ Việc" thành nút icon trong cùng hàng nút (ghi chú · gọi · Zalo · thêm việc · chat). Tab chỉ có 1 mục bỏ tiêu đề mục trùng tên tab; tab nhiều mục (Tiền, Khác) giữ tiêu đề nhỏ làm đề mục phụ.
- **Sửa lỗi**: bảng giấy tờ của ca trên điện thoại bị tràn ngang (~610px trong khung 390px).
- Icon giấy tờ dưới tên bé: nới vùng chạm (giữ ngón tay xem giải thích dễ trúng hơn).

## v1.85 — Màu trạng thái của hàng tab icon dễ phân biệt

- 4 tông tách hẳn nhau (khớp icon giấy tờ của bé): **xanh lá** = đã đủ · **vàng** = còn thiếu một phần / còn việc chưa xong · **đỏ + chấm** = cần xử lý (trễ, hết hạn, phản ánh mở) · **xám** = chưa có. Mỗi tab có nền nhạt cùng tông. Tab đang chọn: viền nâu đậm (không trùng màu trạng thái). Có bản riêng cho chế độ tối.
- Tab **Việc** của khách: còn việc đang mở = vàng (trước là màu "đã đủ"), có việc trễ = đỏ, hết việc = xám.

## v1.84 — Thống nhất từ ngữ; giữ icon để xem giải thích

- **Từ ngữ thống nhất** trong giao diện nội bộ và câu báo lỗi: **Ca** (thay "hồ sơ" khi nói về ca), **Ba mẹ** (thay "chủ"), **Bé** (thay "Pet"), **Phản ánh** (thay "Ticket"), giai đoạn **Tiếp nhận / Vận hành** (thay "Lead / Operation"), vai trò **Giấy tờ** (thay "Hồ sơ"), nhãn vé ba mẹ **Có vé** (thay "TICKET"). Giữ nguyên nghĩa giấy tờ: "hồ sơ gốc", "giữ hồ sơ", "Xếp vào hồ sơ", "Hồ sơ từ Tally"… Chữ **khách hàng nhìn thấy** (trang tra cứu, PDF báo giá, khảo sát, tin nhắn xin giấy tờ) vẫn dùng "hồ sơ".
- **Giữ ngón tay trên icon (điện thoại) → bong bóng giải thích** (`web/v48-polish.js`): áp cho hàng tab icon, icon giấy tờ, nút chỉ có hình; thả tay không bấm nhầm. Lần đầu thấy hàng tab có dòng mẹo kèm chú thích màu (đậm / cam nhạt / nhạt / đỏ), tự ẩn sau khi dùng thử.
- Trang khách: "Vé ba mẹ" hiện chung tab **Chuyến** (hàng icon còn 7, vừa một hàng điện thoại).

## v1.83 — Dữ liệu thông nhau giữa các mục (rà soát đồng bộ)

- **Giấy tờ của ba mẹ = 1 mục cho cả ca** (`src/lib/owner-items.ts`): hộ chiếu / giấy tờ tuỳ thân, vé máy bay, tờ khai phi thương mại của ba mẹ không còn nhân theo từng bé. Nhận diện theo mã mục cố định (owner_passport, imp_parent_id, owner_ticket, imp_ticket, owner_declaration…). Migration **0044** gộp mục trùng đang có: giữ mục có trạng thái tốt nhất, gắn bé chính, tệp đính kèm chuyển sang; mục trùng sao lưu ở `checklist_owner_dups_v183`.
- **Hộ chiếu ở trang khách → giấy tờ của ca**: thêm / sửa / tải ảnh hộ chiếu ba mẹ (có ảnh hoặc số) thì mục hộ chiếu ở các ca đang mở đang "Thiếu" tự "Đã nhận"; ca mới mở cho khách đã có hộ chiếu cũng vậy.
- **Đã thu cọc thì dữ liệu đi theo**: ghi nhận thanh toán / đổi trạng thái cọc → ca ở Tiếp nhận / Tư vấn tự chuyển từng bước tới "Đã cọc" (cần có nước đến thật; ghi lịch sử "Tự chuyển khi ghi nhận cọc"); ba mẹ "Khách mới" thành khách đang làm. Migration **0045** đồng bộ dữ liệu cũ (sao lưu ở `deposit_sync_v183`).
- **Ngày bay theo chặng bay** (`src/lib/flight-sync.ts`): thêm / sửa / xoá chặng → ngày bay của ca = ngày khởi hành chặng đầu tiên, mốc "Ngày bay" đi theo; gộp ca cũng đồng bộ mốc. Migration **0046** điền ngày bay còn trống từ chặng bay (bảng `travel_date_fill_v183`).
- **Mã vé ba mẹ / chỗ cho bé thông 2 chiều** giữa form nhanh "Việc của khách" và chặng bay đầu tiên (owner_ticket_ref ↔ owner_pnr, pet_space_ref ↔ space_ref / đã xác nhận). Thêm chặng mới thì lấy mã đã nhập ở form nhanh.
- **Báo giá nhanh**: nếu ca đã có báo giá PDF phát hành mà số nhập khác, form báo rõ để lập báo giá mới (PDF đã gửi khách không tự sửa).

## v1.82 — Tên nhóm chat của ca

- Nhóm chat mở từ ca tự đặt tên: **tên bé + đi / về + nước đến + ngày bay**, ví dụ "Mochi & Bông đi Hoa Kỳ 20/01/2027" (ca nhập về Việt Nam dùng "về"). Tên tự cập nhật khi đổi bé, nước đến hoặc ngày bay. Dòng phụ đầu khung chat có mã ca. Thông báo đẩy dùng cùng tên.

## v1.81 — Trang khách và trang ca dạng hàng tab icon; nút + vuông đồng nhất

- **Trang khách** (`v43-custdetail.js/.css`): dưới thẻ đầu là hàng icon Việc · Chuyến · Hộ chiếu · Vé ba mẹ · Ghi chú · Tệp · Gọi · Khác. Icon **đậm** = đã có / đủ, **cam nhạt** = có một phần (ví dụ hộ chiếu mới có ảnh, chưa có số + hạn), **nhạt** = chưa có, **đỏ + chấm** = cần chú ý (việc trễ, hộ chiếu sắp / đã hết hạn). Số nhỏ trên icon = số mục. Bấm icon hiện nội dung mục đó. Có việc trễ hạn thì tự mở tab Việc; còn lại nhớ tab chọn gần nhất. Nút ⚙ để ẩn / xếp thứ tự icon. Mục "Phụ trách" bỏ khỏi hàng icon (đã có trên thẻ đầu).
- **Thẻ hộ chiếu gọn**: tên + vai trò, số hộ chiếu · hết hạn trên 1 dòng; bấm thẻ để sửa; Sửa / Xoá trong ⋯.
- **Trang ca** (`v49-casetabs.js/.css`): đầu ca, tiến độ, "Bước tiếp theo" giữ nguyên; bên dưới là hàng icon Mốc · Bé · Giấy tờ · Bay · Tiền · Phản ánh · Khác cùng quy tắc đậm / nhạt / đỏ (mốc trễ, giấy tờ thiếu, phản ánh mở…). Mặc định mở tab Giấy tờ, nhớ tab chọn gần nhất.
- **Mốc thời gian** (điện thoại): mỗi mốc 1 dòng: tên · ngày dự kiến; bấm tên mốc để hiện ngày thực tế và thao tác.
- **Thanh toán** (điện thoại): mỗi khoản 1 dòng: ngày · loại · số tiền VND (ngoại tệ ghi nhỏ bên dưới), ghi chú dòng phụ.
- Mọi nút **+** cạnh tiêu đề mục đổi sang **vuông bo góc** cho đồng nhất.

## v1.80 — Chỉnh nhẹ giao diện sau rà soát toàn bộ tab (`web/v48-polish.js/.css`)

- Nút nổi 💬 và + tự ẩn khi cuộn xuống, hiện lại khi cuộn lên hoặc dừng cuộn → không che nội dung thẻ.
- Nút + thêm ở đầu mục (Hộ chiếu, Chặng bay, việc…) thống nhất: tròn, viền cam, cạnh tiêu đề.
- Danh sách tệp gọn: bấm dòng để xem; Tải về / Xoá gom vào nút ⋯.
- Tên bé đã bắt đầu bằng "Bé" (ví dụ "Bé Na") không còn bị lặp thành "Bé Bé Na" (hàm `pvBe` / `pvbe`).
- Hôm nay: "Ca đang mở của tôi" bằng 0 thu thành 1 dòng.
- Việc: ẩn các ô số 0; menu nhảy mục nằm cùng hàng tiêu đề; khung "ca chưa có người nhận" gọn hơn.
- Phản ánh (điện thoại): chip lọc nhanh Đang mở · Khẩn · Giao cho tôi · Quá hạn, bộ lọc đầy đủ trong "Lọc thêm"; thẻ phản ánh gọn.
- Lịch (điện thoại): thêm dạng **Danh sách** theo ngày (mặc định, từ hôm nay đến cuối tháng; ngày đã qua gom lại), vẫn chuyển về dạng Tháng được.

## v1.79 — Việc cần làm hiện trong trang khách; ngày bay dưới máy bay

- Trang khách có mục **Việc cần làm** (đầu trang, gập / mở, tuỳ chỉnh được): việc đang mở xếp theo hạn, tô đỏ khi trễ; vòng tròn bên trái để đánh dấu xong; bấm vào việc để sửa (nội dung, ghi chú, hạn, người làm), mở lại hoặc huỷ việc. Việc đã xong gom trong "Đã xong (n)".
- Nút "+ Việc" ở thẻ đầu chuyển thành nút **+** tròn cạnh tiêu đề "Việc cần làm"; thêm xong danh sách tự cập nhật. Form thêm việc luôn chọn sẵn đúng khách đang mở (trước đây khách cũ ngoài 120 khách gần nhất bị báo "Chọn ba mẹ").
- Chi tiết việc (Hôm nay, Lịch, phản ánh) có thêm nút **Sửa**.
- Ngày bay chuyển từ hàng nhãn xuống ngay dưới cờ + máy bay ở cột trái thẻ đầu.

## v1.78 — Ảnh hộ chiếu ở tab Ca thông sang mục Hộ chiếu của khách

- Tải ảnh hộ chiếu ba mẹ ở tab Ca: ngoài "Tệp của khách", ảnh được gắn luôn vào mục "Hộ chiếu" của khách (hộ chiếu ba mẹ chưa có ảnh thì gắn; chưa có hộ chiếu thì tạo mới với tên khách không dấu, ghi chú "bổ sung số hộ chiếu, ngày hết hạn"). Dùng chung tệp trên R2, không chép.
- Xoá / thay ảnh hộ chiếu chỉ xoá tệp trên R2 khi không còn nơi nào khác dùng (deleteKeyIfUnused).
- Migration 0043: gắn ảnh hộ chiếu đã có trong "Tệp của khách" vào mục "Hộ chiếu" cho các khách chưa có ảnh hộ chiếu.
- Trang khách: bỏ hết nút "+ Pet" (thẻ đầu + tiêu đề Chuyến & bé) và "+ Ca"; mỗi ca đang mở trong cây Chuyến & bé có nút + tròn cạnh mã ca / nước đến để thêm bé vào đúng ca đó (xong quay lại trang khách). Tạo ca mới dùng nút chính "Tạo ca" trên thẻ đầu.
- Cây bút sửa thông tin khách đặt ngay cạnh tên khách.

## v1.77 — Chó đi Mỹ: thêm ảnh toàn thân, răng cửa, răng nanh (CDC)

- Migration 0041: mẫu giấy tờ nước Mỹ (destination_checklist_items dst_us + mẫu "Ca xuất · Hoa Kỳ" trong ck_template_items) thêm 3 mục cho CHÓ, ba mẹ cung cấp, bắt buộc: "Ảnh toàn thân của bé (CDC)", "Ảnh răng cửa của bé (CDC)", "Ảnh răng nanh của bé (CDC)" — kèm hướng dẫn chụp; dùng để xin biên nhận CDC Dog Import Form. Áp dụng cho ca tạo mới; migration 0042 (anh Huy đồng ý 12/12/2026) thêm 3 mục "Thiếu" vào các ca chó đi Mỹ đang làm (chưa hoàn tất, không huỷ / ẩn, đã có danh sách giấy tờ), mỗi bé chó 1 bộ.
- Sửa / tắt các mục này ở Quản trị → Quy tắc nước đến / Mẫu giấy tờ.
- Biểu tượng: ảnh toàn thân dùng icon máy ảnh; ảnh răng cửa / răng nanh có icon răng riêng (nhóm "tooth" trong pet-line.js). Ảnh đại diện của bé không còn tự làm mục ảnh CDC chuyển "đang có".

## v1.76 — Trình xem tệp: phóng to và In

- Mọi chỗ xem ảnh / PDF trong app (👁 ở Việc của khách, tệp của ca / khách / bé, ảnh hộ chiếu, vé máy bay…) dùng chung trình xem mới (web/v47-viewer.js): nút − / % / +, chụm 2 ngón, chạm 2 lần (100% ↔ 250%), Ctrl + lăn chuột, kéo để di chuyển; PDF vẽ lại nét khi phóng to.
- Nút In: dựng trang in riêng từ ảnh hoặc các trang PDF (chạy cả trên iPhone / Android / máy tính). Nút Tải về giữ nguyên.
- Máy tính: chữ "Petvisa CRM / Khách hàng, hồ sơ thú cưng…" cạnh ô tìm kiếm chỉ hiện khi thu gọn thanh bên.
- Thanh bên hiện ngay khi mở trang (khung có sẵn trong index.html, body có sẵn class crm-ui và trạng thái thu gọn), không còn chờ tải dữ liệu rồi mới bật ra / đẩy nội dung sang phải.

## v1.75 — Giấy tờ tuỳ thân lưu trong dữ liệu khách

- Tải tệp vào mục giấy tờ tuỳ thân của ba mẹ trong ca (hộ chiếu, CCCD / căn cước, CMND, giấy tờ tuỳ thân — theo mã mục owner_passport, imp_parent_id… hoặc tên mục) thì máy chủ lưu vào **Tệp của khách** (customer_attachments, nhãn "<tên mục> · <mã ca>"), không lưu vào tệp của ca; mục checklist của ca vẫn tự chuyển "Đã nhận". Áp dụng cho mọi đường tải: viên thuốc ⬆, chia sẻ từ app khác, xếp từ chat, trang ca.
- Xem tệp (👁) của mục hộ chiếu / CCCD lấy thêm tệp của khách và ảnh hộ chiếu đã lưu trong hồ sơ hộ chiếu, nên ca sau của cùng khách cũng thấy.
- Migration 0040 (anh Huy đồng ý 12/12/2026): chuyển tệp hộ chiếu / CCCD / giấy tờ tuỳ thân cũ từ tệp của ca sang tệp của khách (giữ nguyên tệp trên R2); bản gốc các dòng đã chuyển lưu ở bảng attachments_moved_v175 để khôi phục nếu cần. Mục có hậu tố __pet_… (ca nhiều bé) cũng được nhận diện.

## v1.74 — Logo Petvisa cho chế độ tối

- Chế độ tối: góc trên bên trái (thanh đầu điện thoại + thanh bên máy tính) hiện logo Petvisa màu trắng kèm nhãn "CRM" thay cho chữ "Petvisa CRM". Ảnh ở web/brand/petvisa-logo-white.png (anh Huy cung cấp, đã cắt viền, cao 96 px). Chế độ sáng giữ nguyên.

## v1.73 — Xếp tệp chat vào mọi mục của ca

- Tấm "Xếp vào hồ sơ" (tab Ca) chia nhóm như bảng "Việc của khách": 💸 Ảnh chuyển khoản (cọc / phần còn lại, nhập số tiền thì ghi nhận thanh toán luôn), 🧾 Báo giá, 🛂 Hộ chiếu ba mẹ (lưu vào hồ sơ hộ chiếu của khách, tự tạo nếu chưa có), 🎫 Vé máy bay ba mẹ, 💺 Xác nhận chỗ cho bé, các giấy tờ ba mẹ / của bé theo checklist, 📷 Ảnh đại diện bé, 📁 Tệp chung.
- Tự đoán mục theo tên tệp (ck / chuyen khoan → CK, bao gia, ho chieu / passport, ve / ticket, cho be / petc…).

## v1.72 — Xếp tệp chat vào hồ sơ, thông báo bật mặc định

- Chat: mỗi ảnh / tệp có nút "📁 Xếp vào hồ sơ" → chọn Ca / Bé / Khách, tìm, chọn mục (giấy tờ checklist của ca, tệp chung, ảnh đại diện bé, tệp của bé, tệp của khách), mô tả → lưu. Mục giấy tờ đang thiếu tự chuyển "Đã nhận"; phòng chat nhận tin "📁 Đã xếp … vào …". Phòng chat của ca tự chọn sẵn ca đó.
- Thông báo đẩy: máy đã cho phép thì mỗi lần mở app tự đăng ký lại (im lặng); máy chưa hỏi thì hiện thanh "Bật thông báo" 1 chạm; iPhone chưa thêm vào Màn hình chính thì hướng dẫn thêm; máy đã chặn thì hướng dẫn mở cài đặt. Trang Thông báo có nút "Gửi thử" (POST /api/push/test).
- Phòng chat "Cả công ty" giờ cũng đẩy thông báo tin thường (giới hạn 1 lần / 2 phút / người như các phòng khác).
- Tiếng BUZZ: phát tệp web/sounds/buzz.mp3 (tệp anh Huy cung cấp, 0,65 giây, 11 KB, có trong bộ nhớ đệm offline); nếu tệp lỗi thì dùng lại tiếng "bíp bíp bíp" ban đầu (v1.60) (không dùng tệp âm thanh của bên khác); app mở khoá âm thanh ở lần chạm đầu tiên để Buzz kêu được.

## v1.71 — Danh bạ đối tác & người giới thiệu

- Trang mới "Đối tác" (menu Thêm → Công việc; máy tính: thanh bên, nhóm Dữ liệu): thêm / sửa / gỡ / khôi phục người giới thiệu nguồn khách, phòng khám thú y, đại lý / CTV, hãng bay / đại lý vé, vận chuyển / cargo… kèm SĐT, Zalo, công ty, email, địa chỉ, ghi chú. Lọc theo loại, tìm theo tên / SĐT; mỗi thẻ có Gọi / Zalo, số khách đã giới thiệu và số ca.
- "Gỡ" là ẩn khỏi danh sách (giữ liên kết khách cũ), xem lại ở mục "Đã gỡ" để khôi phục. Nút gỡ bấm 2 lần để xác nhận.
- Form sửa khách và form nhận khách mới có ô "Người giới thiệu (danh bạ)" + nút "＋ Mới" để thêm người mới ngay tại chỗ. Trang chi tiết khách hiện "🤝 GT: tên · SĐT".
- Dữ liệu: bảng partners + cột customers.referrer_partner_id (migration 0039, chỉ thêm). API /api/partners (đối tác có tài khoản đăng nhập không xem được).
- Admin xoá được phản ánh (nút "Xoá phản ánh này" cuối trang phản ánh, bấm 2 lần): xoá kèm trao đổi + nhắc việc liên quan, việc cần làm gắn với phản ánh được giữ lại; ghi nhật ký audit. API DELETE /api/tickets/:id (chỉ admin).
- Bảng Ca trên máy tính: mã sân bay viết ngang, nằm dưới lá cờ; mã quá cảnh nằm dưới máy bay.

## v1.70 — Chế độ tối (night mode)

- Chọn giao diện Sáng / Tối / Theo máy: điện thoại ở menu Thêm (mục "Giao diện" trên cùng), máy tính ở cuối thanh bên trái. Lưu trên từng máy; "Theo máy" tự đổi theo cài đặt sáng / tối của điện thoại / máy tính.
- web/v44-dark.css TỰ SINH từ toàn bộ CSS sáng bằng `npm run gen:dark` (scripts/gen-dark.py, cần `pip install tinycss2`): đổi mọi màu sang bản tối giữ nguyên thứ tự ưu tiên. Sau khi sửa CSS nhớ chạy lại lệnh này.
- Chỉnh tay cho chế độ tối đặt trong web/v44-dark-fix.css. Đoạn script nhỏ trong <head> đặt giao diện trước khi vẽ trang để không bị nháy trắng.

## v1.69 — Trang chi tiết khách gọn, tuỳ chỉnh được

- Thẻ đầu giống thẻ ngoài tab Khách: cờ + chiều bay, tên (MR/MS), phụ trách + nút ↻ đổi người, người đi cùng / uỷ quyền, SĐT · nguồn, nhãn trạng thái · số ca mở · số bé · ngày bay gần nhất; hàng nút Sửa / +Pet / +Việc / Gọi / Zalo / ⋯ một hàng; nút chính 📂 mã ca đang mở (hoặc Tạo ca).
- Các mục (Chuyến & bé, Hộ chiếu, Ghi chú, Phụ trách, Tệp, Cuộc gọi, Thông tin khác) là thẻ gập / mở, có số tóm tắt trên tiêu đề; trạng thái gập / mở nhớ trên máy.
- Nút "Tuỳ chỉnh": bật / tắt mục và sắp xếp thứ tự (lưu trên máy, áp dụng mọi khách).
- Hộ chiếu dạng thẻ gọn: tên + vai trò, số / hạn, nút nhỏ bên phải.
- File mới: web/v43-custdetail.js, web/v43-custdetail.css.

## v1.68 — Sân bay quá cảnh, bảng Việc của khách bấm được tên / phụ trách, báo giá nhanh

- Tuyến bay của ca (bấm cột cờ trên thẻ ca): thêm ô "Sân bay quá cảnh"; mã quá cảnh hiện cạnh máy bay trên thẻ. Lưu ở bảng riêng case_transit (migration 0038) vì bảng cases đã gần giới hạn 100 cột kết quả của D1. Tab Khách giữ nguyên.
- Bảng Việc của khách: bấm tên khách trên đầu → mở hồ sơ khách; bấm tên phụ trách → nhắn tin riêng cho người đó; nút ↻ cạnh tên → đổi người phụ trách (admin giao, người khác nhận ca).
- Báo giá chưa có: viên thuốc [Chưa báo giá | +] → form nhập nhanh số tiền, tiền tệ, ngày; lưu xong mã ca đổi HS → BG.

## v1.67 — Thẻ khách có cờ + chiều bay, người đi cùng / uỷ quyền, Xem ca

- Nút chat to bằng nút + (56 px), nằm ngay trên nút +.
- Thẻ khách: bỏ chữ viết tắt 2 chữ cái; bên trái là cờ nước ngoài + máy bay (đi: máy bay bay vào cờ; về Việt Nam: bay ra khỏi cờ). Tên có danh xưng MR / MS.
- Khách đang có ca chưa xong: nút chính là biểu tượng thư mục mở + mã ca; ca đã hoàn tất / huỷ mới hiện "Tạo ca".
- Dưới tên khách: biểu tượng người+ kèm tên người đi cùng, biểu tượng bàn tay (tím) kèm tên người uỷ quyền mang hộ lấy từ hộ chiếu người đi cùng. Hộ chiếu có thêm vai trò "Người được uỷ quyền mang hộ" (migration 0037: cột is_proxy).
- Trang chi tiết khách / bé: cuộn xuống thì tên hiện trên thanh đầu.
- Chấm nhân viên (thẻ ca, thẻ khách, chat): viết tắt bằng phụ âm đầu của chữ cuối trong tên (Huy → H, Thảo → Th, Nghĩa → Ng).

## v1.66 — Trang Bé, trang bé, trang khách gọn trên điện thoại

- Thẻ bé: ảnh nhỏ, tên ♂/♀ + giống + mã/chip bên phải; dòng chủ + nút Gọi/Zalo nhỏ; một dòng giai đoạn · mã ca · nước đến · ngày bay. Không còn tràn ngang.
- Trang bé: tên + nhãn lên đầu; khung ảnh nhỏ có nút máy ảnh, mã bé, Gọi/Zalo, nút "Mở ca" rộng; hồ sơ của bé gọn 2 dòng.
- Trang khách: ghi chú 1 dòng (bấm mới mở rộng + nút Lưu); khung tải tệp dạng "Chụp / chọn tệp", phần thêm link thu gọn.
- File CSS mới web/v42-mobile2.css.

## v1.65 — Trang Khách gọn trên điện thoại + nhập nhanh cọc / vé / hộ chiếu

- Trang Khách theo kiểu trang Ca: đầu trang "Khách N" + Sắp xếp / Lọc / Chọn nhiều; tab xem nhanh Khách mới · Đang làm · Của tôi · Chưa giao · Tất cả; bộ lọc gom vào tấm Lọc.
- Thẻ khách gọn: chấm màu người phụ trách cạnh tên, cây bé, một dòng trạng thái (trạng thái · số ca · nước đến · SĐT), nút Gọi / Zalo / Tạo ca.
- Bảng "Việc của khách" (bấm tên khách trên thẻ ca): bấm Thanh toán → ghi cọc / phần còn lại + ảnh chụp chuyển khoản; bấm Vé máy bay → mã vé, đã xuất vé + ảnh vé; bấm Hộ chiếu → họ tên, số, ngày sinh, ngày hết hạn + ảnh trang hộ chiếu. Có tệp thì mục giấy tờ tự chuyển "Đã nhận".
- Trạng thái giấy tờ là viên thuốc 2 nửa [Thiếu | ⬆ tải lên]; bấm nửa phải để chụp / chọn ảnh, tải xong tự "Đã nhận". Thanh toán: [Chưa cọc | ＋].
- Nửa phải đổi theo trạng thái: Thiếu → ⬆ tải lên · Đã nhận → 👁 xem tệp (có nút "Đánh dấu đã kiểm tra") · Đã kiểm tra → ✓.
- Chỗ cho bé trên chuyến bay: nhập mã xác nhận + tải ảnh / PDF xác nhận của hãng.
- Xem trước ảnh và PDF ngay trong app (pdf.js tự host ở web/vendor/pdfjs, chạy trên iPhone và Android).

## v1.64: nút chat nổi

- Nút 💬 chuyển từ thanh đầu xuống góc dưới bên phải (điện thoại: ngay trên nút +, cỡ 44px; máy tính: 52px), số tin chưa đọc màu đỏ.
- Có tin mới / BUZZ: nút lắc vài giây. Ẩn khi đang mở chat, bảng hoặc trang chi tiết.
- Không migration. Sw cache v25-50.

## v1.63: người phụ trách dạng hình tròn, sửa lỗi trang Khách

- Thẻ ca: người chăm sóc ca (phụ trách chính, Sales, Hồ sơ, Vận hành) là các hình tròn nhỏ chồng nhau ngay cạnh tên khách, mỗi nhân viên 1 màu cố định; rê chuột / giữ để xem tên và vai trò; Admin bấm để giao / đổi.
- Bảng máy tính: cột Phụ trách cũng dùng các hình tròn + tên phụ trách chính.
- **Sửa lỗi**: CSS chat (v1.60) trùng tên lớp `.pvc`, `.pvc-head`, `.pvc-case` với trang Khách làm trang Khách bị phủ cố định, che thanh điều hướng; nay chỉ áp cho #pvChat.
- Sửa hàng bé ở thẻ khách bị xuống dòng mã bé.
- Không migration. Sw cache v25-49.

## v1.62: xếp ảnh chia sẻ vào hồ sơ, tên phụ trách trên thẻ ca

- App đã cài trên Android: trong Thư viện ảnh / Zalo bấm Chia sẻ (Mở bằng) → chọn Petvisa → màn "Xếp tệp vào hồ sơ" (manifest share_target, service worker cất tạm tệp).
- iPhone / máy tính: menu + → "Tải giấy tờ / ảnh vào hồ sơ" (cùng màn xếp tệp).
- Chọn ca (gợi ý ca của tôi, tìm theo mã ca / bé / khách / SĐT); mỗi tệp tự gợi ý mục giấy tờ (theo tên tệp; lời nhắn kèm nếu chia sẻ 1 tệp; còn lại mục còn thiếu, ưu tiên giấy của bé, không trùng nhau), có thể đổi mục, ảnh đại diện bé hoặc tệp chung của ca; tự đánh dấu "Đã nhận".
- Thẻ ca hiện tên người phụ trách (Admin bấm để giao / đổi).
- Không migration. Sw cache v25-48.

## v1.61: Admin giao ca, mã HS/BG, biểu tượng đúng mục, tải tệp từ bảng xem nhanh

- Admin: nút "Nhận ca" thành **Giao ca** (chọn nhân viên làm phụ trách chính); lead ở Hôm nay: nút **Giao** (ca → phụ trách chính, khách → nhân viên phụ trách khách).
- Mã hồ sơ: **HSYYMMDD-XX** (chưa có báo giá) → **BGYYMMDD-XX** khi đã phát hành báo giá hoặc đã có số tiền / ngày báo giá; bỏ hậu tố 1CHO / 2MIX… Ca cũ tự đổi lần đầu mở danh sách, lịch sử mã cũ vẫn tìm được.
- Biểu tượng giấy tờ nhận theo mã và theo tên giấy tờ (cả mục ca nhập imp_* và mục tự thêm): thêm biểu tượng giấy phép, CDC, dịch thuật, hãng bay, chứng minh tuổi; hộ chiếu / vé / tờ khai luôn thuộc phần khách.
- Bảng xem nhanh: mục đã nhận / đã kiểm tra có nút **Tải lên** (gắn tệp vào đúng mục checklist), hiện 📎 số tệp.
- Không migration. Sw cache v25-47.

## v1.60: chat nội bộ + BUZZ

- Nút 💬 cạnh chuông (máy tính và điện thoại), số tin chưa đọc trên nút. Chỉ nhân viên Petvisa (đối tác không thấy).
- Kiểu trò chuyện: Cả công ty · nhắn riêng 1-1 · tự tạo nhóm (thêm người, đổi tên, rời nhóm) · chat theo ca (nút "💬 Chat về ca này" trong trang ca).
- Gửi ảnh / tệp (PDF, JPG, PNG, HEIC, DOC, DOCX, tối đa 25 MB, lưu R2 thư mục chat/). Gõ mã ca HS… / PV-… thành liên kết mở ca.
- ⚡ BUZZ: máy người nhận rung màn hình + kêu, điện thoại Android rung, thông báo đẩy (rung mạnh, giữ tới khi bấm); tối đa 1 Buzz / 10 giây / người / cuộc trò chuyện.
- Thông báo đẩy cho tin nhắn riêng, nhóm, ca (không đẩy tin thường của phòng Cả công ty); mỗi cuộc trò chuyện tắt thông báo được.
- Trình duyệt hỏi tin mới 3 giây/lần khi đang mở cuộc trò chuyện, 8 giây/lần khi chạy nền (không cần Durable Object).
- **Migration 0036_chat.sql** (chat_rooms, chat_members, chat_messages). Sw cache v25-46.

## v1.59: bảng xem nhanh, biểu tượng bé ngang hàng tên bé

- Bấm bé trên thẻ / dòng ca → bảng xem nhanh của bé: ảnh, giới tính, chip, ngày sinh… và giấy tờ của bé trong ca (đổi Thiếu / Đã nhận / Đã kiểm tra ngay).
- Bấm cờ / máy bay → tuyến bay: sửa sân bay đi / đến, xem các chặng bay.
- Bấm tên chủ hoặc dải biểu tượng khách → liên hệ (Gọi, Zalo) + việc của khách (báo giá, thanh toán, hộ chiếu, vé, tờ khai, chỗ bay).
- Mỗi bảng có nút Mở ca / Mở hồ sơ đầy đủ; bấm chỗ khác trên thẻ vẫn mở ca.
- Biểu tượng giấy tờ của bé nằm cùng hàng tên bé; trang chi tiết bé có dải biểu tượng của ca đang làm.
- API: req_items có id mục checklist; GET /api/pets/:id trả req_items theo từng ca (gồm ca nhiều bé). Không migration. Sw cache v25-45.

## v1.58: giới tính bé, mã sân bay, máy bay

- Cạnh tên bé: ♂ (xanh) đực, ♀ (hồng) cái.
- Cột cờ: dưới mỗi cờ là mã sân bay 3 chữ (SGN, CDG…); mũi tên đổi thành máy bay bay từ trên xuống, khứ hồi có thêm chiều về.
- API: pets kèm sex; cases list thêm route_from_iata / route_to_iata. Không migration. Sw cache v25-44.

## v1.57: biểu tượng trạng thái trên ca

- Dưới tên chủ: Báo giá · Thanh toán · Hộ chiếu ba mẹ · Vé ba mẹ · Tờ khai · Chỗ cho bé trên chuyến bay.
- Dưới từng bé: Microchip · Tiêm dại · Xét nghiệm titer · Giấy sức khỏe · Xác nhận cơ quan thú y · Ảnh · Giấy khác.
- Xám = chưa có, cam viền = đã nhận chờ kiểm tra, màu = xong, đỏ = quá hạn (theo hạn nộp trước ngày bay). Chỉ hiện giấy tờ nước đến yêu cầu.
- Nút "?" ở đầu danh sách mở bảng chú thích; chạm biểu tượng trên điện thoại để xem chi tiết.
- API danh sách ca trả thêm req_items (trạng thái từng mục checklist, gọn). Không có migration. Sw cache v25-43.

## v1.56: Đợt A — danh sách ca kiểu ClickUp / monday

- Tab xem có sẵn ở đầu danh sách: Tất cả · Của tôi · Hôm nay · Quá hạn · Bay 7 ngày · Chưa giao (thay ô thống kê lớn và tab giai đoạn).
- Bộ lọc gom vào 1 nút "Lọc (n)": máy tính là bảng nổi bên phải, điện thoại là tấm trượt từ dưới.
- Danh sách chia nhóm theo giai đoạn (Tư vấn, Đã cọc, Làm giấy tờ, Chờ bay, Đã bay), gập/mở được, nhớ trạng thái; nhóm Đã bay gập sẵn.
- Máy tính: dòng gọn, nút Gọi / Zalo / bước tiếp theo / ⋯ chỉ hiện khi rê chuột.
- Bấm giai đoạn trên dòng hoặc thẻ để chuyển bước ngay; Admin bấm phụ trách để đổi ngay.
- Chuyển giai đoạn / đổi phụ trách xong có thông báo kèm nút "Hoàn tác" (7 giây), không hỏi lại.
- Bé có ảnh đại diện thì ảnh hiện trong cây bé (thẻ ca, thẻ khách, bảng).
- Không có migration. Sw cache v25-42.

## v1.55: thẻ ca kiểu mới (cờ nước, MR/MS, từng bé bấm riêng)

- Thẻ ca: cột trái là cờ nước xuất → mũi tên ↓ (⇅ nếu khứ hồi) → cờ nước nhập; cột phải "MR./MS. Tên chủ" rồi từng bé "– tên · *4 số cuối chip" (hoặc mã tạm BE-xxxx).
- Bấm tên chủ → mở trang khách; bấm tên bé → mở trang bé; bấm chỗ khác trên thẻ → mở ca.
- Nhắc nhở gọn 1 hàng, icon đứng đầu dòng (quá hạn đỏ, hôm nay cam).
- Thẻ khách cũng dùng cùng kiểu: MR/MS + danh sách bé bấm được.
- Khách có trường Danh xưng (MR/MS); để trống thì tự đoán theo "anh/chị/cô/chú..." trong tên.
- Cờ lấy từ flag-icons (MIT), để trong web/flags/.
- **Migration 0035_customer_salutation.sql** (thêm cột customers.salutation). Sw cache v25-41.

## v1.54: sơ đồ cây Khách → Ca → Bé, mã bé

- **Cần chạy migration** `0034_pet_code.sql` (thêm cột `pets.pet_code`, điền BE-0001... cho bé hiện có). Code vẫn chạy nếu chưa chạy migration, chỉ chưa có mã tạm.
- **Mã bé**: số chip nếu có (nền xanh), chưa có chip thì mã tạm BE-xxxx (nền xám). Tìm được theo mã tạm ở tab Bé và ô tìm chung. Bé mới được cấp mã tự động.
- **Trang khách**: mục "Chuyến & bé" dạng cây: mỗi ca (✈ mã ca · nước · ngày bay · giai đoạn) có các bé là cành con kèm mã bé và giấy tờ đã có / tổng; bé chưa có ca đang mở nằm nhóm riêng. Nút + Pet, + Ca ở đầu mục.
- **Tab Ca**: thẻ và bảng hiện các bé của ca dạng cây (mã bé, giấy tờ theo bé). Bảng Ca: cột Thao tác gọn 2 hàng, không còn che cột khác.
- Trang bé và tab bé trong ca hiện "Mã bé".

## v1.53: Hôm nay có tổng quan ca, lịch trình; việc tự tạo

- **Tổng quan ca** ở đầu Hôm nay: số ca đang mở theo Tư vấn / Đã cọc / Giấy tờ / Chờ bay (của tôi hoặc cả nhóm); bấm vào mở tab Ca đúng mục.
- **Lịch trình 14 ngày tới** thay khối "Sắp bay": việc, mốc và chuyến bay gom theo ngày, bấm ✓ để xong ngay. `GET /api/today` trả thêm `upcoming`, `pipeline`, nhận `horizon` (1–60 ngày).
- **Điện thoại**: mục "Sơ đồ Gantt" thành "Lịch trình" 30 ngày dạng danh sách; Gantt đầy đủ vẫn ở máy tính.
- **Việc tự tạo khi ca sang bước mới** (giao người phụ trách phù hợp, hạn ngày mai, không tạo trùng): Đã cọc → lên lịch tiêm / xét nghiệm; Giấy tờ → kiểm tra đủ giấy tờ; Vận hành → đặt chỗ hãng bay; Bay → nhắn ba mẹ lịch trình.
- **Nhắc việc mới** "Lead chờ nhận quá 24 giờ" (chạy cùng nhắc việc 07:30) cho Sales, Hồ sơ, Admin.

## v1.52: 1 ca nhiều bé, mã ca HSYYMMDD-XXYZZZ

- **Cần chạy migration** `0033_multi_pet_case_number.sql` trước khi deploy: `npx wrangler d1 export petvisa-crm --remote --output backup-truoc-0033.sql` rồi `npx wrangler d1 migrations apply petvisa-crm --remote`. Migration chỉ đổi chỉ mục `case_pets` (bỏ giới hạn 2 bé) và thêm bảng `case_number_history`.
- **1 ca nhiều bé** (tối đa 9): cả chuyến 1 báo giá; tab theo từng bé, nút + thêm bé. Tally gắn mọi bé của bài nộp vào 1 ca.
- **Mã ca HSYYMMDD-XXYZZZ**: YYMMDD = ngày tạo (giờ VN), XX = thứ tự trong tháng, Y = số bé, ZZZ = CHO / MEO / MIX (lẫn loài hoặc loài khác). Thêm / bớt bé, đổi loài, gộp ca thì Y và ZZZ tự đổi; mọi lần đổi lưu ở `case_number_history`, ô tìm vẫn ra ca theo mã cũ.
- **Đổi mã ca cũ**: Quản trị > Kiểm tra dữ liệu > "Đổi mã N ca" (xem trước ví dụ, hỏi lại trước khi đổi). API `GET/POST /api/admin/renumber-cases`.
- **Gộp ca**: `POST /api/cases/:id/merge { source_ids }`. Bé, giấy tờ của bé, tệp, tài liệu, phản ánh, việc, bài nộp Tally, ghi chú / cuộc gọi chuyển sang ca giữ lại; ca nguồn được ẩn ("Đã gộp vào ..."). Không gộp ca đã có thanh toán / hoa hồng / chi phí phụ. Báo giá riêng của ca nguồn không chuyển (báo lại để lập báo giá cho cả chuyến). Danh sách "Ca nên gộp" ở Kiểm tra dữ liệu; nút "Gộp thành 1 ca" trên thẻ chuyến (tab Ca, điện thoại).

## v1.51: điện thoại gọn hơn, bớt thông tin lặp

- Hôm nay: nhiều việc của cùng một ca gom vào 1 nhóm (tên bé, ba mẹ, mã ca, Gọi / Zalo chỉ hiện 1 lần); việc trong nhóm có nút Xong / Dời gọn bên phải.
- Trang ca: bỏ dòng "Chủ của bé" lặp tên ba mẹ, chỉ ghi "Chủ khác" nếu có; trên điện thoại hàng nút xuống dưới tiêu đề.
- Trang khách: bỏ dòng "Zalo: Mở Zalo" (đã có nút), bỏ "Ghi chú" trong Thông tin khách (đã ở mục Ghi chú); điện thoại ẩn mã ca ở đầu trang (đã có mục Ca).
- Trang bé: phần ảnh chỉ còn ảnh + Gọi / Zalo / Mở ca (loài, chip, chủ đã có bên dưới). Sửa lỗi nút Gọi / "+ Việc" của ca cũ hiện nhầm trên trang bé / phản ánh.
- Thẻ khách (điện thoại): Gọi / Zalo icon, bỏ nút "Chi tiết", ẩn nhãn trạng thái trùng tên tab, số ca đang mở nằm chung hàng nhãn. Lead chờ nhận trên tab Khách chỉ còn 1 dòng dẫn sang Hôm nay.
- Thẻ chuyến: bỏ dòng liệt kê tên bé (đã có từng dòng bé); cùng giai đoạn thì chỉ còn nút chuyển bước cả chuyến.
- Điện thoại: gợi ý cài app chỉ hiện ở Hôm nay.

## v1.50: icon thay chữ cho gọn

- Hôm nay / Lead chờ nhận: nút Gọi, Zalo, Dời chỉ còn icon (có tooltip); nhãn loại thành icon + chữ ngắn ("Ca mới", "Khách mới", "Mốc"); bỏ nhãn "trên 24/48 giờ" (màu đã báo).
- Ca: loài bé là 🐶 / 🐱; "Còn 9" giấy tờ thành 📄 9; phụ trách thành 👤 tên; "Chưa có ngày bay" rút gọn. Thẻ chuyến: Gọi / Zalo icon.
- Việc của tôi: nhãn ca cần theo dõi thành icon + số (✈ 9 ngày, 📄 4, 🕒 9 ngày).
- Khách: "1 ca đang mở" thành 📁 1 ca; bỏ dòng "Zalo theo SĐT".
- Nút Thông báo trên đầu trang chỉ còn chuông + số.
- Mọi icon đều có tooltip (title) và nhãn cho trình đọc màn hình.

## v1.49: Bé là mục riêng, có ảnh

- **Tab Bé** (máy tính: thanh bên, mục Dữ liệu; điện thoại: menu Thêm): tìm theo tên bé, số chip, tên / SĐT ba mẹ, lọc Chó / Mèo / Khác. Thẻ có ảnh, chủ, ca gần nhất, nút Gọi / Zalo chủ. `GET /api/pets?view=list` trả thêm SĐT chủ và ca gần nhất.
- **Ảnh bé:** trang bé có nút Thêm / Đổi ảnh. Ảnh được thu nhỏ (cạnh dài 1024px, JPEG) trên máy trước khi tải lên, lưu như tệp của bé với nhãn "Ảnh đại diện bé" (dùng bảng `attachments` có sẵn, không migration). `GET /api/pets/:id/photo` trả ảnh mới nhất (cache theo `?v=`).
- Trang bé có thêm hàng nhanh: Gọi chủ, Zalo, Mở ca hiện tại.

## v1.48: có gì mới (đợt 2)

- **Việc của tôi:** lọc việc nội bộ theo Quá hạn / Hôm nay / 7 ngày tới / Chưa có hạn. Nút **+ Việc** trên trang khách và trang ca (hạn mặc định ngày mai, giao cho người tạo).
- **Ghi nhận nhanh sau Gọi / Zalo:** thêm kết quả "Đã tư vấn, gửi báo giá"; "Không nghe máy" tự tạo việc gọi lại ngày mai; bấm Zalo (danh sách Ca, Khách, Hôm nay, trang khách) rồi quay lại app sẽ hiện hộp "Ghi chú Zalo".
- **Gom ca theo chuyến (điện thoại):** các ca cùng ba mẹ + cùng ngày bay hiện thành 1 thẻ, có nút chuyển bước cho cả chuyến.
- **Chống tạo ca trùng:** `POST /api/cases` trả 409 `open_case_exists` nếu bé đã có ca đang mở; gửi `confirm_duplicate: true` để vẫn tạo. Giao diện hỏi lại trước khi tạo.
- **Nước đến:** sửa khớp nhầm từ Tally ("Georgia" từng bị gán "Nam Georgia và Quần đảo Nam Sandwich", "Nigeria" khớp "Niger"); thêm alias tên tiếng Anh. Từ bước Tư vấn, báo giá trở đi bắt buộc có nước đến (không để trống / "Nước khác").
- **Ghi chú khách dạng dòng thời gian:** `GET/POST /api/notes` (lưu trong `activity_logs`, action `note`), ghi chú cũ hiện thành "Ghi chú ban đầu".
- **Quản trị > Kiểm tra dữ liệu** (Admin, chỉ đọc): bé có nhiều ca đang mở, nước đến lạ / "Nước khác", ca xuất đi Việt Nam, bé chưa có tên.
- Không có migration mới.

## v1.7: có gì mới

- **Cài ứng dụng (PWA).** Có thể thêm CRM lên màn hình chính (Android/Chrome: nút Cài ứng dụng; iPhone/iPad: Chia sẻ rồi Thêm vào Màn hình chính). Manifest gửi kèm thông tin đăng nhập (`crossorigin=use-credentials`) để cài được khi đang qua Cloudflare Access. Service worker chỉ lưu vỏ tĩnh (HTML/CSS/JS/icon); không lưu `/api`, trang tra cứu / khảo sát, hay trang đăng nhập Access.
- **Thanh điều hướng.** Điện thoại / máy nhỏ hơn 1024px: thanh icon cố định **ở dưới** trang, thứ tự **Ca, Khách, Việc/Lịch, Giấy tờ, Thêm** (nhãn nhỏ khi đủ chỗ, `aria-label`, `safe-area-inset-bottom`). Máy tính từ 1024px: thanh bên trái nhóm Dữ liệu (Khách, Ca, Thu chi) và Việc (Lịch, Việc, Giấy tờ), nút tạo nhanh, bảng nhiều cột.
- **Ca là màn làm việc chính trên điện thoại.** Sau khi đăng nhập, điện thoại mở tab Ca (các mục Tư vấn, Đã cọc, Làm giấy tờ, Chờ bay, Đã bay). Trên đầu Ca có số việc hôm nay / quá hạn. Tổng quan nằm trong Thêm (điện thoại) và là trang mặc định trên máy tính.
- **Khách.** Các mục Khách mới / Đang làm / Đã mất, ô tìm, chọn nhiều, sắp xếp, lọc. Thẻ có tên ba mẹ, bé + nước đến, nhãn nguồn Tally. Menu ba chấm: Gọi, mở Zalo, tạo ca, chuyển trạng thái, đánh dấu mất (kèm lý do).
- **Giấy tờ.** Danh sách giấy tờ còn thiếu hoặc đã nhận chưa kiểm tra của mọi ca đang chạy, gom theo hạn, kèm người đang giữ hồ sơ / bé. Nhân viên hồ sơ đánh dấu đã nhận / đã kiểm tra ngay trên danh sách.
- **Điểm đến Canada.** Mẫu `dst_ca` (Canada, CA) hiện trong mọi danh sách nước đến và form tạo nhanh. Quy tắc + checklist theo CFIA cho thú cưng cá nhân từ Việt Nam (đã đối chiếu inspection.canada.ca ngày 2026-11-30). Tally nhận alias: Canada, Ca-na-đa, Gia Nã Đại, CA.
- **Yêu cầu theo nước.** Quản trị có bảng master giấy tờ / yêu cầu theo từng điểm đến (sửa được nếu có quyền `rules.manage`, người khác chỉ xem). Hồ sơ mới lấy checklist từ bảng này. Trên hồ sơ đã có, «Cập nhật theo yêu cầu mới» chỉ thêm mục còn thiếu, không xóa mục đã nhận. «Xin hồ sơ» soạn sẵn tin tiếng Việt để sao chép hoặc mở Zalo, không tự gửi. Hai mục Canada mang nhãn Cần xác nhận: microchip (nếu có) và Chi cục xác nhận.

## v1.5: có gì mới

Cách dùng, quyền, Access Bypass và cách khôi phục từ bản sao lưu: xem mục 17 trong [docs/HUONG-DAN-SETUP.md](docs/HUONG-DAN-SETUP.md).

- **Thu chi theo hồ sơ.**
  - Ghi từng khoản chi: phòng khám, titer, Chi cục, vé của ba mẹ, phí hãng cho bé / AVIH, lồng, vận chuyển, khác. Mỗi khoản có nhà cung cấp, tiền tệ quy ra VND, người trả (công ty / nhân viên tạm ứng / ba mẹ tự trả), trạng thái (Đề nghị, Đã duyệt, Đã chi, Đã hoàn ứng) và chứng từ lưu trên R2.
  - Mỗi hồ sơ có lãi gộp = đã thu − chi phí đã duyệt − HH/CK, kèm biên lãi.
  - Phiếu **DNTT / DNHU**: nhân viên lập, Kế toán / Admin duyệt và đánh dấu đã chi. Người lập không tự duyệt. Phiếu in được ra PDF có số tiền bằng chữ và 3 ô ký.
  - Báo cáo theo tháng / điểm đến / nguồn khách, lãi gộp từng hồ sơ, xuất CSV. Thêm thẻ thu chi trên Tổng quan và nhắc Kế toán khi có phiếu chờ duyệt.
- **Khảo sát sau chuyến đi.**
  - Tự tạo khi hồ sơ Hoàn tất và / hoặc N ngày sau ngày bay; link `/khao-sat/<mã>` chỉ hiện một lần. Ba mẹ chấm 1–5, NPS (tắt được) và góp ý.
  - Từ 4 điểm trở lên, trang cảm ơn hiện nút đánh giá Google.
  - Sales báo "ba mẹ đã đánh giá Google" kèm ảnh chụp; Admin xác minh thì thưởng 5 sao vào HH/CK.
  - Có nhắc việc "hoàn tất mà chưa gửi khảo sát". **Cần Access Bypass cho `/khao-sat/`** (mục 17.3).
- **Tìm nhanh** trên thanh trên cùng (phím `/`): SĐT (mọi kiểu gõ), email, microchip, tên bé, tên ba mẹ, mã hồ sơ, số báo giá / hợp đồng, mã ticket. Không cần gõ dấu. Kết quả chia nhóm và theo đúng phân quyền: đối tác chỉ thấy khách của mình.
- **Sao lưu tự động.**
  - Chạy Chủ nhật 02:00 (giờ Việt Nam): xuất toàn bộ bảng D1 thành các tệp SQL trên R2 ở `backups/YYYY-MM-DD/`. Xuất theo từng phần qua nhiều lượt cron để không vượt giới hạn CPU. Giữ 12 tuần (chỉnh được).
  - Trang Quản trị > Sao lưu (chỉ Admin) có nút Sao lưu ngay, tải `restore.sql`, xem manifest, xóa. Tệp trên R2 không nằm trong bản sao lưu.
- Quyền mới: `costs.view`, `costs.edit`, `costs.approve`, `finance.reports`, `surveys.view`, `surveys.manage`, `surveys.verify_review`, `backups.manage`.

**API mới:**
- Chi phí: `GET|POST /api/cases/:id/costs`, `PATCH|DELETE /api/cases/:id/costs/:cid`, `POST /api/cases/:id/costs/:cid/status`, `GET|POST /api/cases/:id/costs/:cid/receipt`.
- Đề nghị thanh toán: `GET|POST /api/payment-requests`, `GET /api/payment-requests/candidates`, `GET /api/payment-requests/:rid`, `POST /api/payment-requests/:rid/{approve,reject,pay,cancel}`, `GET /api/payment-requests/:rid/pdf`.
- Báo cáo: `GET /api/finance/{report,cases}` (thêm `?format=csv` để xuất CSV).
- Khảo sát: `GET|POST /api/cases/:id/survey`, `POST /api/cases/:id/survey/{link,sent,cancel,review,review/verify}`, `GET /api/cases/:id/survey/review/screenshot`, `GET /api/surveys`, `GET|PUT /api/surveys/settings`.
- Tìm nhanh: `GET /api/search?q=`.
- Sao lưu: `GET|POST /api/backups`, `GET|PUT /api/backups/settings`, `GET|DELETE /api/backups/:id`, `POST /api/backups/:id/continue`, `GET /api/backups/:id/{manifest,download}`.
- Trang công khai: `GET|POST /khao-sat/:token`, `GET /khao-sat/:token/google`.

**Test cron sao lưu ở local:** `curl "http://127.0.0.1:8787/__scheduled?cron=*/5+19-20+*+*+6"`.

## v1.4: có gì mới

Chi tiết cài đặt và việc anh cần làm trên Cloudflare: mục 16 trong [docs/HUONG-DAN-SETUP.md](docs/HUONG-DAN-SETUP.md).

- **Nhắc việc hằng ngày** (cron `30 0 * * *` = 07:30 giờ Việt Nam): kết quả titer đang chờ, vaccine dại hết hạn trước ngày bay, ticket quá hạn, báo giá quá 3 ngày chưa cọc, bay trong 7 ngày mà còn thiếu giấy tờ / chưa đạt điều kiện, mốc đến hạn hoặc trễ, hạn xin chỗ / xuất vé của chặng bay. Lưu bảng `notifications`, nút **Thông báo** có số chưa đọc; mỗi người nhận việc của hồ sơ mình phụ trách (chưa giao thì Admin nhận). Việc đã xử lý tự đóng ở lần chạy sau. Email tóm tắt có sẵn nhưng **đang tắt** (cần binding Email Sending). Zalo: làm sau.
- **Quy tắc điểm đến** (dữ liệu sửa được ở Quản trị > Quy tắc điểm đến): EU (chip trước / cùng ngày tiêm dại, tiêm dại từ 12 tuần tuổi, lấy máu titer sau dại 30 ngày, bay sau ngày lấy máu 3 tháng, dại còn hiệu lực ngày bay, giấy sức khỏe trong 10 ngày) và Mỹ / CDC cho chó (đủ 6 tháng tuổi, chip, biên nhận CDC Dog Import Form, dại còn hiệu lực; mèo có lưu ý riêng). Hiện Đạt / Cần chú ý / Chưa đạt và **ngày bay sớm nhất hợp lệ** ở chi tiết hồ sơ, danh sách hồ sơ và Tổng quan. Luôn kèm lời nhắc nhân viên phải kiểm tra quy định hiện hành.
- **Checklist giấy tờ theo điểm đến** (EU 10 mục, Mỹ 9 mục): tự sinh khi mở hồ sơ / đổi điểm đến; trạng thái Thiếu / Đã nhận / Đã kiểm tra / Không áp dụng; gắn tệp hoặc link theo từng mục; lưu người kiểm tra. **Không chuyển sang Bay** khi còn giấy tờ bắt buộc chưa kiểm tra; Admin cho qua phải ghi lý do (lưu `stage_gate_overrides` + audit).
- **Báo giá và hợp đồng PDF** (tạo trong Worker bằng pdf-lib, font Be Vietnam Pro): hạng mục sửa được, giảm trừ, VND / USD / EUR quy đổi theo tỷ giá ngày phát hành, số `BG-YYYY-NNNN`, phiên bản (bản cũ tự chuyển Đã thay thế), hạn hiệu lực; hợp đồng `HD-YYYY-NNNN` từ mẫu có biến `{{...}}` do Admin sửa. Báo giá chỉ in thương hiệu **Petvisa**; tên pháp lý **Pet Visa** chỉ ở đầu hợp đồng. Chặn các từ "an toàn", "đảm bảo", "bảo đảm", "100%" và từ Admin thêm (ví dụ tên đối tác cấp trên). PDF lưu R2 thành tệp của hồ sơ; phát hành cập nhật số báo giá của hồ sơ (có lịch sử).
- **Chặng bay của bé**: chặng, hãng, số hiệu, ngày giờ, PETC / AVIH / cargo, kích thước lồng, cân bé + lồng, cân quy đổi, ngày xin chỗ, trạng thái / mã xác nhận chỗ, hạn xuất vé, PNR vé ba mẹ. Cảnh báo đưa vào nhắc việc, Tổng quan, Lịch và Gantt.
- **Link tra cứu cho ba mẹ** `/tra-cuu/<mã>`: Admin / Sales tạo, tạo mới (tự thu hồi link cũ), thu hồi, bật / tắt hiện tiền. Chỉ lưu hash của mã; link hiện một lần. Trang công khai: tên bé, giai đoạn bằng lời dễ hiểu, các bước sắp tới, giấy tờ ba mẹ cần gửi; không tên nhân viên, không ghi chú nội bộ, không tiền (trừ khi bật). Giới hạn tốc độ theo IP, `noindex`, `no-store`, CSP. **Cần Access Bypass cho `/tra-cuu/*`** (mục 16.6).
- Quyền mới (Quản trị > Phân quyền): `rules.view`, `rules.manage`, `checklist.edit`, `checklist.verify`, `checklist.override`, `quotes.manage`, `templates.manage`, `flights.view`, `flights.edit`, `portal.manage`, `notifications.manage`. Đối tác không thấy các phần này.

API mới: `GET /api/cases/:id/rules`, `GET|POST /api/cases/:id/checklist`, `POST /api/cases/:id/checklist/init`, `PATCH /api/cases/:id/checklist/:itemId`, `GET|POST /api/cases/:id/quotes`, `PATCH /api/cases/:id/quotes/:qid`, `POST /api/cases/:id/quotes/:qid/{issue,accept,cancel,contract}`, `GET|POST|PATCH|DELETE /api/cases/:id/flights[/:sid]`, `GET|POST|PATCH|DELETE /api/cases/:id/portal[/:tid]`, `GET|POST|PATCH /api/destination-rules`, `PUT /api/destination-rules/disclaimer`, `GET|POST|PATCH /api/checklist-templates`, `GET /api/templates`, `PUT /api/templates/{doc/:key,company,forbidden}`, `GET /api/notifications`, `GET /api/notifications/count`, `POST /api/notifications/{:id/read,read-all,run}`, `GET /api/notifications/runs`, `GET|PUT /api/notifications/settings`. Trang công khai: `GET /tra-cuu/:token`. Chuyển giai đoạn nhận thêm `override_reason`.

Test cron local: `npx wrangler dev --local --port 8787 --test-scheduled` rồi `curl "http://127.0.0.1:8787/__scheduled?cron=30+0+*+*+*"`.

## v1.3: có gì mới

- **Quản trị** (chỉ Admin): ma trận quyền vai trò × quyền lưu trong D1 (`role_permissions`), kiểm tra ở máy chủ, mọi thay đổi ghi audit; thêm / sửa người dùng; tỷ giá; cài đặt Tally; nút tạo mốc mặc định.
- **Tiền**: mặc định chỉ Admin, Sales, Kế toán thấy / sửa. Hồ sơ và Operation không thấy tiền. Đối tác không thấy ticket.
- **VND**: bảng `fx_rates`; báo giá và khoản thu ngoại tệ lưu tỷ giá cố định; tổng, còn lại, Tổng quan tính VND, hiện cả số gốc.
- **Tệp và link**: tải lên R2 (25 MB; pdf, jpg, png, heic, doc, docx) gắn vào hồ sơ / bé / mục checklist; link Tally / Drive; tải về qua Worker; xóa mềm.
- **Tally**: webhook `POST /api/integrations/tally/webhook` (xác thực `tally-signature`), tự tạo / dò trùng khách, bé, hồ sơ Lead, tải tệp về R2; tab **Hồ sơ từ Tally** để duyệt / giao / xử lý lại. Cách kết nối: mục 15.4 trong [docs/HUONG-DAN-SETUP.md](docs/HUONG-DAN-SETUP.md).
- Hồ sơ cũ chưa có mốc: `scripts/backfill-milestones.sql` (chạy lại an toàn).

API mới: `GET|PUT /api/admin/permissions`, `POST /api/admin/milestones/backfill`, `GET|POST|PATCH /api/users`, `GET|POST /api/fx-rates`, `GET|POST /api/attachments`, `GET /api/attachments/:id/download`, `DELETE /api/attachments/:id`, `GET|PUT /api/tally/settings`, `POST /api/tally/preview`, `GET|PATCH /api/tally/submissions[/:id]`, `POST /api/tally/submissions/:id/reprocess`, `POST /api/tally/submissions/:id/link-case`. `GET /api/me` trả thêm `permissions`.

## v1.2: có gì mới

- **Thêm khách mới** (nút trên thanh đầu): khách + nguồn / người giới thiệu, thêm bé mới hoặc gắn bé có sẵn (vai trò: chủ chính, đồng sở hữu, người nhận hộ, khác), mở hồ sơ luôn. Tự cảnh báo trùng SĐT (chuẩn hóa +84/0) hoặc email; trùng số chip bị chặn.
- **Bé nhiều chủ**: bảng `pet_owners`. `pets.customer_id` vẫn giữ là chủ chính để tương thích; trigger tự tạo dòng chủ chính cho mọi bé mới.
- **Ticket**: theo hồ sơ / bé / tài liệu; loại, ưu tiên, trạng thái, người phụ trách, hạn xử lý, trao đổi; mọi thay đổi ghi nhật ký và audit. Số ticket `TK-YYYY-0001`.
- **Theo dõi hồ sơ**: báo giá (số tiền, tiền tệ, ngày), tình trạng cọc (chưa cọc / đã cọc / đã thanh toán đủ), số đã thu, còn lại; người đang giữ hồ sơ gốc kèm lịch sử bàn giao; lịch sử thay đổi.
- **Tổng quan**: hồ sơ theo giai đoạn, ticket theo ưu tiên và quá hạn, chuyến bay 14/30 ngày, chờ cọc, báo giá tháng này, ai giữ hồ sơ, HH/CK (theo quyền cũ).
- **Lịch** tháng và **Gantt** (SVG thuần) từ giai đoạn + mốc (chip, dại, titer, CDC, giấy sức khỏe, chi cục, ngày bay…). Mốc mặc định tự tạo theo mẫu điểm đến; hồ sơ cũ bấm "Tạo mốc mặc định".
- Quyền: đối tác chỉ thấy khách mình giới thiệu, không thấy tiền, cọc, trao đổi ticket, mô tả; Kế toán chỉ tạo / sửa ticket loại Thanh toán.

API mới: `POST /api/customers/intake`, `GET /api/customers/duplicates`, `GET|POST|PATCH|DELETE /api/pets/:id/owners[/:customerId]`, `/api/tickets` (+ `/:id/comments`), `PATCH /api/cases/:id/tracking`, `GET|POST /api/cases/:id/custody`, `/api/cases/:id/milestones` (+ `/defaults`, `/:mid`), `GET /api/dashboard`, `GET /api/schedule/calendar?month=YYYY-MM`, `GET /api/schedule/gantt?from=&to=`.
