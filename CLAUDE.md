# Hướng dẫn cho người sửa Petvisa CRM (và Claude)

CRM nội bộ của Pet Visa: khách (ba mẹ), ca (một chuyến đi), bé (thú cưng), giấy tờ, báo giá, chuyến bay, việc, chat.
Nhân viên dùng chủ yếu trên trình duyệt điện thoại. Chủ sản phẩm: anh Huy (Giám đốc). Mọi thay đổi đi qua PR, anh duyệt rồi mới gộp vào `main`.

## Cấu trúc

| Thư mục / tệp | Nội dung |
| --- | --- |
| `src/index.ts` | Điểm vào Worker (Hono): gắn middleware, khai báo mọi route `/api/*`, cron nhắc việc và sao lưu |
| `src/routes/` | Mỗi tệp một nhóm API (`cases.ts`, `customers.ts`, `chat.ts`, `today.ts`, ...) |
| `src/lib/` | Logic dùng chung. Tệp `*-core.ts` là phần thuần, không đụng D1, để kiểm thử trên Node |
| `src/middleware/auth.ts` | Xác thực: Worker tự kiểm JWT của Cloudflare Access; chỉ `/api/integrations/tally/` đi qua bằng chữ ký riêng |
| `src/middleware/rbac.ts`, `src/lib/permissions.ts` | Phân quyền theo vai trò (`requirePerm`, `hasPerm`) |
| `migrations/` | Schema D1, đánh số `NNNN_ten.sql`, chỉ thêm |
| `web/` | Giao diện tĩnh (không build). `index.html` nạp các tệp theo thứ tự |
| `web/sw.js` | Service worker cache vỏ tĩnh |
| `scripts/*-unit.ts`, `scripts/*-unit.mjs` | Kiểm thử đơn vị |
| `scripts/smoke.sh` | Chạy thử toàn app qua HTTP trên database local |
| `docs/` | Hướng dẫn setup Cloudflare, nhập dữ liệu |
| `CHANGELOG.md` | Nhật ký các phiên bản |

### Giao diện `web/` là các lớp vá chồng

`index.html` nạp `app.js`, rồi `v14.js` ... `v52-*.js` theo thứ tự. Tệp nạp sau thường ghi đè hàm hoặc CSS của tệp trước.
Trước khi sửa một hành vi, tìm mọi nơi định nghĩa hàm đó (`grep -n "function tenHam\|tenHam =" web/*.js`) và sửa ở tệp **nạp sau cùng**.
Kế hoạch gom các lớp này theo từng màn hình nằm ở đợt 4 của kế hoạch nâng cấp; đến lúc đó, giữ nguyên thứ tự nạp.

Khi thêm hoặc đổi tệp trong `web/`: thêm tệp mới vào `index.html` và vào danh sách `SHELL` trong `web/sw.js`, rồi tăng số trong `CACHE` (`petvisa-crm-shell-v25-N`), nếu không điện thoại nhân viên vẫn chạy bản cũ.

## Quy tắc nghiệp vụ (anh Huy đã chốt)

- Một chuyến = một ca = một báo giá, một ca có thể nhiều bé. Hiển thị dạng cây **Khách → Ca → Bé**.
- Mã bé = số microchip nếu có, không thì mã tạm. Không cần mã khách.
- Mã ca `HSYYMMDD-XX`; khi đã có báo giá thì thành `BGYYMMDD-XX` (`src/lib/case-number.ts`).
- Admin **giao ca** / giao khách cho nhân viên.
- Giấy tờ tuỳ thân của ba mẹ (hộ chiếu, CCCD, ...) thuộc **dữ liệu khách**, không thuộc dữ liệu ca; giấy tờ ba mẹ là một mục cho cả ca, không nhân theo bé (`src/lib/owner-items.ts`).
- Việc tạo từ trang khách hoặc trang ca phải hiện link quay lại đúng khách / ca.
- Từ ngữ trong giao diện nội bộ: **Ca**, **Ba mẹ**, **Bé**, **Phản ánh**, giai đoạn **Tiếp nhận / Vận hành**, vai trò **Giấy tờ**. Trang khách nhìn thấy (tra cứu, PDF báo giá, khảo sát) vẫn dùng "hồ sơ".
- Báo cáo nên tự sinh từ việc nhân viên đã làm; không bắt nhân viên viết báo cáo.
- Giao diện cần dễ dùng trên điện thoại trước, gọn như HubSpot / monday.com / ClickUp.

## Chạy và kiểm thử

```bash
npm ci
cp .dev.vars.example .dev.vars      # DEV_BYPASS_AUTH=true chỉ cho máy local
npm run db:migrate:local
npm run db:seed:local                # dữ liệu mẫu, CHỈ local
npm run dev                          # http://127.0.0.1:8787

npm test                             # typecheck + mọi scripts/*-unit.* + test:claim
npm run smoke                        # cần app local đang chạy
```

GitHub Actions (`.github/workflows/test.yml`) chạy `typecheck`, kiểm thử đơn vị và `smoke.sh` trên mỗi PR. PR chỉ nên gộp khi cả hai việc đều xanh.
Bài kiểm thử mới: đặt tên `scripts/<ten>-unit.ts` (hoặc `.mjs`), thoát mã khác 0 khi hỏng; `scripts/run-unit-tests.mjs` tự tìm và chạy.
Đừng tắt, bỏ qua hay nới bài kiểm thử cho xanh. Nếu một bài cũ hết đúng vì hành vi đã đổi có chủ đích, sửa bài đó và ghi lý do trong PR.

## Migration D1

- Chỉ **thêm**: tệp mới số tiếp theo. Không sửa tệp đã áp lên bản thật.
- D1 không tắt được khoá ngoại, nên không dựng lại bảng để đổi `CHECK`; thêm cột mới thay vì đổi cột cũ.
- Migration đổi dữ liệu có sẵn thì sao lưu dòng cũ vào bảng `*_vNNN` trước (xem `0044`, `0045`, `0046`).
- Thêm hoặc đổi bảng nhớ kiểm tra `src/lib/backup.ts` vẫn sao lưu đủ.

## Những điều không được làm

- Không chạy `seed.sql` lên database thật (`--remote`). Production chỉ dùng `seed-reference.sql`.
- Không commit `.dev.vars`, khoá, token, tệp sao lưu hay dữ liệu khách thật (xem `.gitignore`).
- Không in secret ra log.
- Không deploy, không áp migration lên bản thật, không đổi cài đặt Cloudflare khi anh Huy chưa duyệt.
- Trang công khai `/tra-cuu` không được hiện hộ chiếu, vé máy bay hay ghi chú nội bộ.
- Không tắt kiểm JWT Access hay mở thêm đường dẫn công khai trong `src/middleware/auth.ts`.

## Deploy

Production: Worker `petvisa-crm-api` trên Cloudflare (D1 `petvisa-crm`, R2 `petvisa-crm-files`), đứng sau Cloudflare Access.
`npm run deploy` áp migration D1 lên bản thật rồi deploy Worker và `web/`.
Anh Huy đang chuyển sang Cloudflare Workers Builds để mỗi lần gộp vào `main` tự deploy. Kiểm tra trên Cloudflare dashboard xem đã bật chưa trước khi gộp; nếu đã bật thì **gộp vào main là deploy**.
Trước một migration có đổi dữ liệu, xuất bản sao lưu: `npx wrangler d1 export petvisa-crm --remote --output <tệp>` (không commit tệp này).
Sao lưu tự động và cách khôi phục: `docs/HUONG-DAN-SETUP.md` mục 17.5.
