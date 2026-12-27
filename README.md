# Petvisa CRM

CRM nội bộ cho đội Petvisa: lead/khách hàng, hồ sơ thú cưng, theo dõi case, workflow theo role, tải tài liệu (R2), báo cáo cơ bản, nhật ký audit.

Stack: Cloudflare Workers (Hono) + D1 + R2 + Pages (thư mục `web/`) + Zero Trust Access.

## Local

```bash
npm install
npm run db:migrate:local
npm run db:seed:local   # dữ liệu mẫu, chỉ local — không chạy --remote
npm run dev
```

Mở http://127.0.0.1:8787. Khi `DEV_BYPASS_AUTH=true` (file `.dev.vars`), chọn user dev trên giao diện.

```bash
npm test        # typecheck + mọi kiểm thử đơn vị
npm run smoke   # cần dev server đang chạy
```

## Tài liệu

- **Người sửa code (kể cả Claude) đọc trước:** [CLAUDE.md](CLAUDE.md): cấu trúc, quy tắc nghiệp vụ, cách kiểm thử, điều không được làm.
- Nhật ký các phiên bản: [CHANGELOG.md](CHANGELOG.md).

Hướng dẫn tạo / cấu hình tài khoản Cloudflare mới (Zero Trust, D1, R2, Pages, domain): xem [docs/HUONG-DAN-SETUP.md](docs/HUONG-DAN-SETUP.md).

Schema D1: `migrations/0001_init.sql` lấy từ bản thiết kế `/workspace/petvisa-crm-design/schema.sql`, cộng thêm bảng `case_stage_history` và `workflow_transitions`. Không sửa `0001` sau khi đã apply. `0002_v1_followup.sql` thêm workflow, đối tác, mẫu EU/US và bộ quy tắc MẪU. `0003_hhck_v1_1.sql` tắt SAMPLE, seed HH/CK v1.1 (hiệu lực 01/11/2026) và vai trò Kế toán. `0004_owners_tickets_tracking.sql` (v1.2, chỉ thêm, không xóa): nhiều chủ cho một bé, ticket sự cố, báo giá / cọc / còn lại, người giữ hồ sơ gốc, mốc thời gian (lịch, Gantt). `0005_permissions_fx_files_tally.sql` (v1.3, chỉ thêm): phân quyền, tỷ giá, tệp đính kèm, Tally. `0006_reminders_rules_checklist_quotes_flights_portal.sql` (v1.4, chỉ thêm): nhắc việc, quy tắc điểm đến, checklist theo điểm đến, báo giá / hợp đồng, chặng bay, link tra cứu cho ba mẹ, 11 quyền mới. `0007_costs_surveys_search_backups.sql` (v1.5, chỉ thêm): chi phí theo hồ sơ, đề nghị thanh toán / hoàn ứng, khảo sát sau chuyến đi, nhật ký sao lưu, 8 quyền mới. `0008_tally_mapping_mezzey.sql` (v1.6): mapping Tally theo key form MeZzyE. `0009_canada.sql` (v1.7, chỉ thêm, INSERT OR IGNORE): điểm đến Canada (dst_ca) kèm quy tắc và checklist CFIA. `0010_lost_status.sql` (v1.7, chỉ thêm cột): lý do mất (`lost_reason`, `lost_at`, `lost_by`) và cờ `is_lost`. D1 không tắt được FOREIGN KEY nên không rebuild CHECK `status`; API vẫn nhận và trả `status=lost` khi `is_lost=1`. `0011_destination_requirements.sql` (v1.7, chỉ thêm cột): mở rộng `destination_checklist_items` thành bảng master «Yêu cầu theo nước» (ai chuẩn bị, mốc trước bay, hướng dẫn ba mẹ, ghi chú nội bộ, nguồn, cờ Cần xác nhận, hình thức PETC/AVIH/cargo). Sao các trường này vào checklist hồ sơ khi tạo hoặc bấm «Cập nhật theo yêu cầu mới» (chỉ thêm mục thiếu).

Nhập dữ liệu: [docs/HUONG-DAN-NHAP-DU-LIEU.md](docs/HUONG-DAN-NHAP-DU-LIEU.md). Chính sách thù lao: mục 12 trong [docs/HUONG-DAN-SETUP.md](docs/HUONG-DAN-SETUP.md).

Dev local thêm user `ketoan@petvisa.local` (Kế toán). Mỗi người chỉ thấy HH/CK của mình; Giám đốc và Kế toán thấy tất cả; CK phòng khám chỉ hai vai trò này.

## Kiểm thử tự động

Mỗi PR và mỗi lần gộp vào `main`, GitHub Actions (`.github/workflows/test.yml`) chạy `typecheck`, toàn bộ `scripts/*-unit.*` và `scripts/smoke.sh` trên database local tạm. Không đụng Cloudflare, không cần secret. Chỉ gộp PR khi kết quả xanh.

## Deploy (chỉ khi anh duyệt)

Production: Worker `petvisa-crm-api` (D1 `petvisa-crm`, R2 `petvisa-crm-files`) sau Cloudflare Access.

- Đang chuyển sang **Cloudflare Workers Builds**: gộp vào `main` thì Cloudflare tự áp migration và deploy. Kiểm tra trên dashboard xem đã bật chưa; nếu đã bật, gộp PR chính là deploy.
- Deploy tay (khi chưa bật hoặc cần chạy lại):

```bash
npx wrangler d1 migrations list petvisa-crm --remote        # xem migration nào đang chờ
npx wrangler d1 export petvisa-crm --remote --output <thư-mục-ngoài-repo>/prod-before-<migration>-<thời-gian>.sql   # sao lưu trước
npm test
npm run deploy                                              # áp migration rồi deploy Worker + web/ + cron
```

Không chạy `seed.sql` lên remote. Production chỉ seed bằng `seed-reference.sql` (tài khoản Giám đốc).

Sau một lần deploy có migration: mở Quản trị > Sao lưu, bấm **Sao lưu ngay** một lần để kiểm tra. Access Bypass cho `/tra-cuu/` và `/khao-sat/`: xem `docs/HUONG-DAN-SETUP.md` mục 16.6 và 17.3.
