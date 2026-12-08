# Hướng dẫn setup CRM nội bộ Petvisa trên Cloudflare

Tài liệu này dành cho anh Lương Gia Huy. Mục tiêu: đưa CRM v1 lên **tài khoản Cloudflare riêng của Petvisa**, tách khỏi tài khoản đang chạy hệ thống khác (ví dụ `yuwell.luonggiahuy.workers.dev`).

Trong tài liệu, lệnh Wrangler được viết dưới dạng `npx wrangler ...` để dùng đúng phiên bản trong dự án (hiện khai báo Wrangler 4.x). Ngày tương thích Worker trong `wrangler.jsonc` là `2026-11-26`.

**Phạm vi tài liệu:** hướng dẫn dashboard + ghi nhận lần deploy đầu (26/11/2026, tài khoản huy.luong@petvisa.vn).

---

## 0. Việc đã xong và việc anh còn cần làm trên dashboard

Lần deploy đầu (26/11/2026) đã làm trên tài khoản **Huy.luong@petvisa.vn's Account** (`db3b5bbfa5a31f4d933c6fa45a124079`):

- Đăng nhập Wrangler, tạo D1 `petvisa-crm` (`107095b9-bfdc-461b-998f-601bdf843503`, APAC), chạy migrations 0001–0003, seed Giám đốc `huy.luong@petvisa.vn` (không đưa dữ liệu mẫu).
- Đăng ký subdomain `petvisa.workers.dev`, deploy Worker `petvisa-crm-api`. URL: **https://petvisa-crm-api.petvisa.workers.dev**. `DEV_BYPASS_AUTH=false`. Access chưa cấu hình; `POLICY_AUD` và team domain vẫn là placeholder.
- R2 **chưa tạo được** (lỗi 10042 — chưa bật subscription R2). Binding R2 tạm tắt trong `wrangler.jsonc` để Worker + D1 chạy trước. Upload tài liệu sẽ chưa hoạt động cho đến khi anh bật R2.

### Việc còn lại trên dashboard (làm theo thứ tự)

1. **Bật 2FA** (nếu chưa): [My Profile](https://dash.cloudflare.com/profile) > Authentication > Two-factor authentication. Lưu mã dự phòng.

2. **Bật R2** (bắt buộc để lưu tệp hồ sơ), theo [hướng dẫn chính thức](https://developers.cloudflare.com/r2/get-started/):
   - Vào [Cloudflare Dashboard](https://dash.cloudflare.com/).
   - Chọn **Storage & databases > R2 > Overview**.
   - Hoàn tất checkout để thêm subscription R2 (có hạn mức miễn phí hàng tháng; Cloudflare vẫn yêu cầu phương thức thanh toán).
   - Nếu dashboard hỏi phương thức thanh toán: **Billing > Subscriptions > Payment methods**.
   - Báo lại khi đã xong để tạo bucket `petvisa-crm-files`, bật lại binding `FILES` và deploy lại.

3. **Bật Zero Trust / Access** (chưa làm; token Wrangler hiện không có quyền này):
   - Vào [Cloudflare One / Zero Trust](https://one.dash.cloudflare.com/).
   - Tạo tổ chức (team). Ghi lại **team domain**, dạng `https://<tên-team>.cloudflareaccess.com` (placeholder hiện là `https://petvisa.cloudflareaccess.com` — đổi nếu tên team khác).
   - Thêm IdP **One-time PIN** (OTP email).
   - Tạo ứng dụng Access **self-hosted** cho URL Worker: `https://petvisa-crm-api.petvisa.workers.dev` (nên gồm cả `*.petvisa-crm-api.petvisa.workers.dev` nếu muốn chặn preview).
   - Policy allow-list email (ít nhất `huy.luong@petvisa.vn`; thêm nhân viên sau).
   - Mở ứng dụng Access, copy **Application Audience (AUD) Tag**.

4. **Gửi lại AUD tag và team domain** (ví dụ `https://petvisa.cloudflareaccess.com`) để điền `POLICY_AUD` / `TEAM_DOMAIN` rồi deploy lại. Sau bước này nhân viên vào URL sẽ thấy trang Access, nhập email, nhận OTP, rồi vào CRM.

Không cần đụng DNS, zone hay tài khoản cũ cho các bước trên. Gắn domain `crm.petvisa.vn` làm sau, khi Access đã chạy ổn trên workers.dev.

---

## 1. Tài khoản Cloudflare mới

### 1.1. Tạo tài khoản — đã hoàn thành

Anh đã tạo xong tài khoản Cloudflare riêng cho Petvisa. Không cần tạo lại.

Gợi ý (để đối chiếu, không bắt buộc đổi nếu email hiện tại đã ổn):

- Nên dùng email công ty, ví dụ `cloudflare@petvisa.vn` hoặc `ops@petvisa.vn`, không dùng chung email với tài khoản cũ.
- Email này là chủ tài khoản (Super Administrator). Có thể mời thành viên sau, không nên chia sẻ mật khẩu.

Đăng nhập tại [https://dash.cloudflare.com/login](https://dash.cloudflare.com/login).

### 1.2. Bật 2FA (cần kiểm tra)

Theo hướng dẫn chính thức của Cloudflare One, trước khi dùng Zero Trust nên bật xác thực hai bước. Ngay cả khi tài khoản đã tạo xong, mục này vẫn cần xác nhận:

1. Vào [My Profile](https://dash.cloudflare.com/profile) > **Authentication**.
2. Bật **Two-factor authentication** (ứng dụng authenticator, ví dụ 1Password / Google Authenticator / Authy).
3. Lưu **backup codes** ở nơi an toàn (không lưu trong repo CRM).
4. Nếu có thể, bật thêm khóa bảo mật (security key) hoặc passkey.

Không tắt 2FA. Ai mất cả mật khẩu lẫn mã dự phòng sẽ phải đi quy trình khôi phục tài khoản, có thể ảnh hưởng cả zone DNS.

### 1.3. Gói tài khoản (Free)

Với team 4–5 người, giai đoạn v1 nên giữ **gói Free** của Cloudflare (Workers Free + Zero Trust Free). Không cần nâng Pro/Business cho chính CRM.

- Nếu dashboard hỏi plan khi thêm site: chọn **Free**.
- Workers Free đủ dùng API nội bộ: D1 tối đa 10 database, 500 MB/database trên gói Free.
- Có thể nâng sau khi có nhu cầu (D1 lớn hơn, log dài hơn, SLA).

---

## 2. Tạo tổ chức Cloudflare Zero Trust (Access)

Zero Trust Access sẽ đứng trước CRM: nhân viên nhập email, nhận mã OTP, rồi mới vào được giao diện / API. Role trong CRM **không** lấy từ Access, mà lấy từ bảng `users` trong D1, map theo email trong JWT.

### 2.1. Tạo team Zero Trust

Theo [Get started (Cloudflare One)](https://developers.cloudflare.com/cloudflare-one/setup/):

1. Trong dashboard tài khoản **mới**, chọn **Zero Trust**.
2. Ở màn hình onboarding, đặt **team name**. Gợi ý: `petvisa`.
   - Team name là định danh nội bộ, duy nhất.
   - Domain chứng chỉ JWT sẽ là: `https://<team-name>.cloudflareaccess.com`
   - Ví dụ: `https://petvisa.cloudflareaccess.com`
   - Có thể xem lại team name tại **Zero Trust > Settings**.
3. Chọn gói **Zero Trust Free**.
   - Gói Free: **0 USD, tối đa 50 user**, phù hợp team 4–5 người. ([Bảng giá Zero Trust](https://www.cloudflare.com/plans/zero-trust-services/))
   - Seat được tính khi người dùng thực sự đăng nhập ứng dụng Access, không phải theo số email khai báo sẵn.
4. Cloudflare vẫn có thể yêu cầu **nhập thông tin thanh toán** khi hoàn tất onboarding, kể cả khi chọn Free. Tài liệu chính thức ghi: nếu chọn Free thì bước này vẫn cần nhưng **sẽ không bị tính phí** vì đã chọn gói Free.
5. Khi tổ chức được tạo, Cloudflare mặc định thêm **Cloudflare identity provider**. One-time PIN **không còn được thêm tự động**; cần thêm thủ công (bước 2.2).

### 2.2. Thêm đăng nhập One-time PIN (OTP)

Theo [One-time PIN login](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/one-time-pin/):

1. Vào **Zero Trust > Integrations > Identity providers**.
2. **Add new identity provider** > chọn **One-time PIN**.
3. Lưu.

Cách đăng nhập của nhân viên:

- Mở URL CRM đã được bảo vệ bằng Access.
- Nhập email, chọn **Send login code**.
- Cloudflare gửi PIN (hết hạn sau 10 phút, chỉ dùng một lần) từ `noreply@notify.cloudflare.com` (domain `notify.cloudflare.com`).
- Nếu gateway mail chặn OTP, cần allowlist địa chỉ / IP trong tài liệu trên.
- Lưu ý: trang login luôn hiện “A code has been emailed to you”, kể cả khi email **không** nằm trong policy (không gửi mail cho người bị chặn). Điều này là thiết kế, tránh lộ danh sách cho phép.

### 2.3. Tạo ứng dụng Access và allow-list email

Nên tạo Access **sau khi đã có hostname** (workers.dev, pages.dev, hoặc `crm.petvisa.vn`). Có thể tạo sẵn policy, rồi gắn vào application khi có URL.

Tạo policy tái sử dụng, theo [Manage Access policies](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/policy-management/):

1. **Zero Trust > Access controls > Policies > Add a policy**.
2. Tên: `Petvisa CRM staff`.
3. Action: **Allow**.
4. Session duration: ví dụ 24 hours (nội bộ, có thể ngắn hơn nếu muốn).
5. Rules: **Include** > **Emails** — thêm đúng email nhân viên (4–5 người). Không mở cả domain công cộng. Nếu sau này mọi người đều có `@petvisa.vn`, có thể chuyển sang **Emails ending with** `@petvisa.vn`.
6. Lưu policy.

Tạo application (self-hosted), theo [Publish a self-hosted application](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/):

1. **Zero Trust > Access controls > Applications > Create new application**.
2. Chọn **Self-hosted**.
3. Tên: `Petvisa CRM`.
4. **Add public hostname**:
   - Giai đoạn đầu: hostname `petvisa-crm-api.<subdomain>.workers.dev` và/hoặc `petvisa-crm-web.pages.dev` (tạo một app cho từng hostname, hoặc thêm nhiều public hostname nếu giao diện cho phép).
   - Khi có domain riêng: thêm `crm.petvisa.vn`.
5. Gắn policy `Petvisa CRM staff`.
6. Identity providers: bật **One-time PIN** (và có thể giữ Cloudflare IdP). Không bật Instant authentication nếu dùng OTP.
7. Tạo xong, vào **Additional settings** của ứng dụng, sao chép **Application Audience (AUD) Tag**. Giá trị này điền vào biến `POLICY_AUD` trong Worker.
8. `TEAM_DOMAIN` của Worker là `https://<team-name>.cloudflareaccess.com` (không có dấu `/` ở cuối).

Worker đã có middleware kiểm tra header `Cf-Access-Jwt-Assertion` với public key tại `https://<team-name>.cloudflareaccess.com/cdn-cgi/access/certs` (thư viện `jose`, đúng mẫu trong [Validate JWTs](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/)). Email trong JWT được map sang bảng `users`. Nếu email chưa có trong `users` hoặc `status = disabled`, API trả 403 dù Access đã cho qua.

Với **Cloudflare Pages**, có thể bật Access ngay trong **Workers & Pages > project > Settings** (Enable Access policy). Vẫn nên kiểm tra AUD / policy cho đồng bộ.

---

## 3. Chuẩn bị máy local (Node.js + Wrangler)

1. Cài **Node.js 20 hoặc mới hơn** (máy build hiện dùng Node 24 cũng được). Có thể dùng bộ cài từ [https://nodejs.org](https://nodejs.org) hoặc nvm.
2. Kiểm tra:

```bash
node -v
npm -v
```

3. Mở thư mục dự án:

```bash
cd petvisa-crm
npm install
```

4. Đăng nhập Wrangler **bằng tài khoản Petvisa mới**:

```bash
npx wrangler login
npx wrangler whoami
```

`wrangler login` mở trình duyệt OAuth. Sau khi xong, `whoami` phải hiện **tài khoản mới**, không phải tài khoản cũ đang chứa Worker yuwell. Nếu hiện nhầm tài khoản: `npx wrangler logout`, rồi login lại, hoặc dùng `npx wrangler login --profile petvisa` rồi thêm `--profile petvisa` cho các lệnh sau.

---

## 4. Tạo database D1

Lệnh hiện tại (Wrangler 4):

```bash
npx wrangler d1 create petvisa-crm --location=apac
```

`--location=apac` là gợi ý đặt primary gần khu vực châu Á — phù hợp team làm việc tại Việt Nam. Đây chỉ là hint lúc tạo, không phải cam kết cư trú dữ liệu pháp lý.

Lệnh in ra `database_id` (UUID). Mở `wrangler.jsonc`, thay giá trị placeholder:

```jsonc
"database_id": "00000000-0000-0000-0000-000000000000"
```

bằng UUID thật.

Áp migration lên D1 **remote** (production):

```bash
npx wrangler d1 migrations apply petvisa-crm --remote -y
```

Nạp dữ liệu mẫu **chỉ khi đây là môi trường thử**. File `seed.sql` chứa email `*@petvisa.local` — không dùng làm dữ liệu thật:

```bash
npx wrangler d1 execute petvisa-crm --remote --file=./seed.sql
```

Với môi trường thật, không chạy seed. Thay vào đó, thêm user thật:

```bash
npx wrangler d1 execute petvisa-crm --remote --command "INSERT INTO users (id, email, name, role, status) VALUES ('usr_admin', 'EMAIL_ADMIN', 'Quản trị', 'admin', 'active');"
```

Email phải trùng email nhân viên sẽ đăng nhập Access.

Làm việc local (không đụng database remote):

```bash
npm run db:migrate:local
npm run db:seed:local
npm run dev
```

`wrangler d1 migrations apply` và `d1 execute` mặc định là local từ Wrangler 3.33; vẫn nên ghi rõ `--local` hoặc `--remote` để tránh nhầm.

---

## 5. Tạo bucket R2 (cần phương thức thanh toán)

R2 có **mức sử dụng miễn phí hàng tháng** (Standard storage: 10 GB, 1 triệu thao tác Class A, 10 triệu Class B, egress miễn phí — xem [R2 pricing](https://developers.cloudflare.com/r2/pricing/)), nhưng đây là mô hình **trả theo usage kèm hạn mức miễn phí**, không phải gói Free cắt cứng như Workers/D1. Vì vậy:

> **Bắt buộc thêm phương thức thanh toán và hoàn tất checkout đăng ký R2**, kể cả khi team chỉ dùng trong hạn mức miễn phí. Nếu không, dashboard / API có thể báo lỗi (thường gặp mã 10042) và không tạo được bucket.

Theo [R2 Get started](https://developers.cloudflare.com/r2/get-started/):

1. Dashboard tài khoản mới > **Storage & databases > R2 > Overview**.
2. Hoàn tất checkout để thêm **R2 subscription**.
3. Thêm payment method trong **Billing** nếu chưa có. Trong hạn mức miễn phí, hóa đơn R2 sẽ là 0 USD (vẫn có thể thấy các dòng 0 USD trên invoice). Vượt hạn mức sẽ bị tính tiền — với CRM nội bộ 4–5 người, hồ sơ PDF/ảnh, khả năng ở dưới hạn mức là cao nếu không lưu video lớn.

Tạo bucket (gợi ý đặt tại châu Á):

```bash
npx wrangler r2 bucket create petvisa-crm-files --location apac
```

Tên bucket trong `wrangler.jsonc` đã khai báo là `petvisa-crm-files` (binding `FILES`). Không cần public access; Worker đọc/ghi qua binding. v1 tải lên / tải xuống **qua chính Worker** (stream), không cần API token R2. Presigned URL (S3) chỉ cần khi muốn trình duyệt upload thẳng tới R2 — khi đó phải tạo R2 API token và ký bằng `aws4fetch`; chưa bật trong scaffold này.

---

## 6. Biến môi trường Access cho Worker

Trong `wrangler.jsonc`, mục `vars`:

- `TEAM_DOMAIN`: `https://petvisa.cloudflareaccess.com` (đổi đúng team name).
- `POLICY_AUD`: AUD tag của ứng dụng Access.
- `DEV_BYPASS_AUTH`: luôn là `"false"` trên production.

Local dùng file `.dev.vars` (đã gitignore nội dung thật; có `.dev.vars.example`):

```
DEV_BYPASS_AUTH=true
TEAM_DOMAIN=https://petvisa.cloudflareaccess.com
POLICY_AUD=dev-placeholder-aud
```

Khi `DEV_BYPASS_AUTH=true`, Worker không kiểm tra JWT; email lấy từ header `X-Dev-Email` (mặc định `admin@petvisa.local`). **Không bật bypass trên Worker đã deploy.**

Gán secret / cập nhật biến production:

```bash
# vars không nhạy có thể sửa trong wrangler.jsonc rồi deploy lại
# hoặc đặt trên dashboard: Workers & Pages > petvisa-crm-api > Settings > Environment Variables
```

Sau khi điền `database_id`, `TEAM_DOMAIN`, `POLICY_AUD`, triển khai API:

```bash
npx wrangler deploy
```

Hostname mặc định: `https://petvisa-crm-api.<subdomain-workers.dev-cua-tai-khoan>.workers.dev`.

Worker cũng phục vụ thư mục `web/` (static assets) trên cùng origin, tiện giai đoạn đầu. Vẫn có thể tách frontend lên Pages như bước 7.

---

## 7. Deploy frontend lên Cloudflare Pages

Frontend nằm ở `web/` (HTML/CSS/JS tiếng Việt, danh sách lead và hồ sơ).

```bash
npx wrangler pages project create petvisa-crm-web
npx wrangler pages deploy ./web --project-name=petvisa-crm-web
```

Site sẽ có dạng `https://petvisa-crm-web.pages.dev`.

Nếu API và giao diện khác origin:

1. Sửa `web/config.js`: `window.PETVISA_API_BASE = "https://petvisa-crm-api.<subdomain>.workers.dev";`
2. Deploy lại Pages.
3. Bảo vệ **cả hai** hostname bằng Access.
4. Access cần bật CORS nếu trình duyệt gọi API khác origin (trong cấu hình application: Cross-Origin Resource Sharing). Worker đã mở CORS cho `/api/*`.

Cách đơn giản hơn ở v1: dùng đúng một hostname (Worker assets, hoặc sau này `crm.petvisa.vn` trỏ vào một origin duy nhất), để cookie Access và API cùng site.

---

## 8. Tên miền riêng `crm.petvisa.vn`

Zone `petvisa.vn` **hiện đang nằm ở một tài khoản Cloudflare khác**. Không thêm zone đó vào tài khoản mới được nếu vẫn còn active bên tài khoản cũ (lỗi kiểu “Cloudflare is already hosting under a different account”).

Có ba hướng:

### Phương án A — Dùng workers.dev / pages.dev trước (khuyến nghị lúc mới setup)

Không đụng DNS `petvisa.vn`. Team vào CRM qua:

- `https://petvisa-crm-api.<subdomain>.workers.dev` (API, có thể kèm UI), hoặc
- `https://petvisa-crm-web.pages.dev`

Gắn Access lên các hostname này. Phù hợp để anh và team dùng nội bộ ngay, không rủi ro website hiện tại.

### Phương án B — CNAME từ tài khoản đang giữ zone

Trong tài khoản **cũ** (nơi đang quản lý `petvisa.vn`), tạo bản ghi:

| Type | Name | Target | Proxy |
| --- | --- | --- | --- |
| CNAME | `crm` | `petvisa-crm-web.pages.dev` (hoặc `*.workers.dev`) | xem lưu ý dưới |

Lưu ý quan trọng:

- Theo [Custom domains (Pages)](https://developers.cloudflare.com/pages/configuration/custom-domains/), muốn gắn custom domain vào dự án Pages thì phải chạy quy trình **Set up a domain** trong chính project Pages. Chỉ tạo CNAME thủ công, chưa gắn trong Pages, dễ bị lỗi 522 / không cấp chứng chỉ.
- Pages custom domain hoạt động trơn nhất khi **zone và project Pages nằm cùng một tài khoản Cloudflare**. Zone ở tài khoản A, Pages ở tài khoản B thường vướng xác thực hostname và SSL.
- Nếu thử CNAME, nên để **DNS only** (grey cloud) lúc thử nghiệm để tránh vòng lặp proxy giữa hai tài khoản. Vẫn có thể không đủ để Pages cấp cert cho `crm.petvisa.vn`.
- Không trỏ nhầm `@` hoặc `www` — chỉ dùng subdomain `crm` để không ảnh hưởng site hiện tại.

Phương án này chỉ nên xem là tạm, không phải kiến trúc đích.

### Phương án C — Chuyển zone `petvisa.vn` sang tài khoản Petvisa mới (đích dài hạn)

Khi muốn `crm.petvisa.vn` (và các dịch vụ Petvisa khác) nằm cùng tài khoản với Worker/D1/R2/Access, hãy [chuyển domain giữa hai tài khoản Cloudflare](https://developers.cloudflare.com/fundamentals/manage-domains/move-domain/):

1. **Export DNS records** từ tài khoản cũ (rất nên làm; nếu bỏ qua, Cloudflare có thể import thiếu bản ghi DNS-only).
2. Tắt **DNSSEC** và zone hold trước khi chuyển.
3. Giữ add-on/subscription trên zone cũ cho đến khi zone ở tài khoản mới chuyển sang trạng thái **Active**.
4. Thêm `petvisa.vn` vào tài khoản mới như thêm domain lần đầu, nhận nameserver mới.
5. Đổi nameserver tại nhà đăng ký.
6. Chờ zone **Active** ở tài khoản mới. Zone cũ sẽ thành Moved Away, rồi Deleted.
7. Cấp lại chứng chỉ SSL, tạo lại rule / cấu hình không được chuyển tự động.
8. Trên tài khoản mới: Workers & Pages > project > **Custom domains** > `crm.petvisa.vn`. Cloudflare sẽ tạo CNAME giúp.
9. Tạo (hoặc cập nhật) Access application cho `crm.petvisa.vn`.

Nếu domain đang dùng **Cloudflare Registrar**, phải làm quy trình chuyển registration riêng (manual request), không chỉ đổi nameserver.

Nên lên lịch bảo trì và kiểm tra site khách hàng `petvisa.vn` sau khi đổi NS. Việc này độc lập với việc chạy CRM trên workers.dev trước.

---

## 9. Thêm nhân viên vào CRM (role)

Access chỉ quyết định **ai được vào cổng**. Role nghiệp vụ nằm trong D1:

| role | Mô tả |
| --- | --- |
| `admin` | Toàn quyền, quản lý user, mọi chuyển giai đoạn |
| `sales` | Lead/khách hàng, mở case, một số chuyển giai đoạn đầu |
| `document_staff` | Tải và duyệt (approve/reject) tài liệu, chuyển giai đoạn hồ sơ |
| `operation` | Giai đoạn vận hành, đặt dịch vụ, hoàn tất |
| `viewer` | Chỉ xem |

Từ v1.3: Admin thêm / sửa người dùng và bật / tắt quyền từng vai trò ngay trên giao diện, tab **Quản trị** (xem mục 15.1). Email phải khớp email đăng nhập Access.

Chuyển giai đoạn case dùng `POST /api/cases/:id/transition` với `{ "to_stage", "note" }`. Worker đối chiếu bảng `workflow_transitions` và role. Viewer luôn bị chặn ghi.

---

## 10. Phát triển local (không deploy)

```bash
cd petvisa-crm
npm install
npm run db:migrate:local
npm run db:seed:local
npm run dev
```

Mở `http://127.0.0.1:8787`. Giao diện cho chọn user dev (`X-Dev-Email`). Smoke test: `npm run smoke` (cần dev server đang chạy).

`wrangler dev --local` dùng D1/R2 giả lập trên máy, không ghi vào tài khoản Cloudflare.

---

## 11. Kiểm tra nhanh sau khi deploy (khi anh đã sẵn sàng)

Chưa chạy các bước này từ scaffold này. Khi anh deploy xong, nên kiểm tra:

1. `npx wrangler whoami` đúng tài khoản Petvisa.
2. Mở URL CRM: hiện trang Access, nhập email trong allow-list, nhận OTP, vào được giao diện.
3. Email không nằm trong allow-list không nhận được quyền vào (trang login vẫn có thể hiện là đã gửi mã).
4. `GET /api/me` trả đúng user/role từ D1.
5. Sales tạo lead được; Viewer gọi POST bị 403.
6. Upload một PDF nhỏ, tải lại được; document staff duyệt approve/reject.
7. Chuyển giai đoạn sai role bị 403; đúng role thì có dòng trong `case_stage_history` và `audit_log`.

---

## 12. Hoa hồng / chiết khấu (HH/CK v1.1)

Hiệu lực từ **01/11/2026**. Số liệu nằm trong các bảng chính sách (admin sửa được), không hard-code trong Worker. Migration `0003_hhck_v1_1.sql` tắt bộ quy tắc MẪU của `0002` và seed bảng v1.1.

### Quyền xem (đã chốt)

- Mỗi người chỉ thấy dòng HH/CK của mình (`user_id` = mình).
- **Giám đốc (Admin)** và **Kế toán** (`role = accountant` hoặc `is_accountant = 1`) xem tất cả.
- **CK phòng khám** chỉ Giám đốc và Kế toán được xem. Đối tác / phòng khám không thấy bậc hay số CK tháng.
- Kế toán được duyệt / chi HH/CK, xem báo cáo lương, ghi nhận thanh toán; không chuyển giai đoạn hồ sơ và không sửa chính sách.

Tài khoản dev local: `ketoan@petvisa.local`.

### Cách tính (tóm tắt)

- Một nguồn chính mỗi hồ sơ: Fanpage/Hotline, Phòng khám, Khách cũ, Đại lý–QH Giám đốc. Khóa nguồn và Ai Sales / Ai Ops sau đặt cọc. Thiếu gán vai trò trước đặt cọc thì không đủ điều kiện nhận.
- Phí DV ròng: sau chiết khấu/hoàn, không gồm vé, lồng, phụ phí / xét nghiệm thu hộ.
- LN vé = giá bán − net − phí xuất/thẻ/hoàn; chỉ tính khi > 0. Chia 50% có trần **theo ca** (không theo pax).
- Fanpage: 500.000 + 10% phí DV ròng + chia vé (trần 300.000).
- Phòng khám: Sales 200.000 + chia vé; CK phòng khám tính **theo tháng**, một bậc cho toàn bộ phí DV ròng: dưới 30tr 5%, 30–dưới 80tr 7%, 80–dưới 150tr 10%, từ 150tr 12%.
- Khách cũ: Sales chỉ chia vé; kiêm nhiệm = chia vé + 100% thưởng Ops.
- Đại lý: 30% biên trần 200.000; tự tìm + Giám đốc xác nhận: 50% trần 300.000.
- Thưởng Ops: Dễ 300.000, Trung bình 400.000, Khó 500.000 (cấp cao nhất, không cộng dồn). Hai người: Ops nhận 100%. Kiêm nhiệm: 40% (120/160/200), trừ Khách cũ 100%. Ops đề xuất, Giám đốc duyệt.
- Khóa vai trò / nguồn / cấp độ lúc Hoàn tất. Chi kỳ lương kế tiếp khi hoàn tất **và** đã thanh toán đủ. Chia vé khi đã xuất vé và đã thu đủ tiền vé. Hủy / hoàn: thu hồi trên kỳ lương sau, không trừ lương cứng.

API chính: `GET /api/commissions`, `POST /api/commissions/preview`, `GET /api/compensation-policy`, `GET /api/reports/payroll?period=YYYY-MM`, `GET /api/clinic-ck`, `POST /api/clinic-ck/settle`.

Thưởng Google 5 sao 200.000đ/ca và phí hỗ trợ sân bay được lưu trong `bonus_types` (admin bật/tắt) theo brief triển khai — **không có trong văn bản v1.1 đã duyệt** (phụ lục soạn thảo còn ghi tiễn/đón không có mức riêng). Tỷ lệ chia 60/40 cũng chỉ áp cho phí hỗ trợ sân bay khi điền `split_sales_bps` / `split_ops_bps`.

## 13. v1.2 — Khách mới, nhiều chủ, ticket, theo dõi hồ sơ, lịch / Gantt

Migration `0004_owners_tickets_tracking.sql` chỉ **thêm** bảng / cột, không xóa dữ liệu:

| Bảng / cột | Dùng để |
|---|---|
| `pet_owners` | Một bé nhiều chủ (chủ chính, đồng sở hữu, người nhận hộ, khác). Tự backfill từ `pets.customer_id`. |
| `tickets`, `ticket_comments` | Ticket sự cố theo hồ sơ / bé / tài liệu, có trao đổi. |
| `cases.quote_date`, `deposit_status`, `deposit_date`, `paid_full_date`, `custody_*` | Báo giá, tình trạng cọc, người đang giữ hồ sơ gốc. |
| `case_tracking_log`, `document_custody_log` | Lịch sử thay đổi tiền / cọc và lịch sử bàn giao hồ sơ. |
| `case_milestones` | Mốc thời gian cho lịch và Gantt. |

Khi backfill: hồ sơ chỉ được đánh dấu **đã cọc** nếu đã ở giai đoạn Hồ sơ trở đi hoặc có khoản thanh toán cọc; **đã thanh toán đủ** nếu có `fully_paid_at`. Hồ sơ cũ chưa có mốc: mở hồ sơ, bấm **Tạo mốc mặc định**.

Áp lên production (chỉ khi anh duyệt), rồi kiểm tra:

```bash
npx wrangler d1 migrations list petvisa-crm --remote    # phải thấy 0004 chưa áp
npx wrangler d1 migrations apply petvisa-crm --remote
npx wrangler deploy
```

Quyền xem tiền giữ như cũ: đối tác không thấy tiền, cọc, chi tiết ticket; HH/CK theo mục 12.

## 14. Nhập dữ liệu hàng loạt

Xem [HUONG-DAN-NHAP-DU-LIEU.md](HUONG-DAN-NHAP-DU-LIEU.md) và mẫu [mau-nhap-khach-thu-cung-ho-so.csv](mau-nhap-khach-thu-cung-ho-so.csv). API: `POST /api/import/csv`, `POST /api/import/documents-manifest`.

---

## 15. v1.3: Phân quyền, tỷ giá VND, tải hồ sơ, kết nối Tally

Migration `0005_permissions_fx_files_tally.sql` chỉ **thêm** bảng / cột, không xóa dữ liệu:

| Bảng / cột | Dùng để |
|---|---|
| `role_permissions` | Ma trận quyền theo vai trò (Admin chỉnh trên giao diện). |
| `fx_rates` | Tỷ giá USD / EUR sang VND theo ngày hiệu lực. |
| `payments.amount_vnd`, `payments.fx_rate_to_vnd`, `cases.quote_fx_rate`, `cases.quote_amount_vnd`, `cases.deposit_amount_vnd` | Tỷ giá lưu cố định trên từng khoản thu / báo giá. Dữ liệu VND cũ được điền sẵn (tỷ giá 1). |
| `attachments` | Tệp (R2) và link (Tally, Drive...) gắn vào hồ sơ, bé hoặc mục checklist; xóa mềm. |
| `tally_submissions` | Bài nộp Tally: payload gốc, kết quả map, trạng thái xử lý. |
| `app_settings` | Cấu hình mapping Tally (JSON). |
| user `usr_system` | Người thực hiện cho webhook (không đăng nhập được, `is_active = 0`). |

### 15.1 Bảng phân quyền (tab Quản trị)

- **Phân quyền**: bật / tắt từng quyền cho Sales, Hồ sơ, Operation, Viewer, Kế toán. Cột Admin luôn đầy đủ (khóa). Bấm **Lưu thay đổi**; mỗi lần lưu ghi nhật ký `update_permissions`. Máy chủ kiểm tra quyền ở mọi API, giao diện chỉ ẩn nút.
- Nhóm quyền: tiền (xem / sửa), khách và hồ sơ, ticket, tài liệu, Tally, HH/CK (của mình / tất cả / CK phòng khám / quản lý), quản trị (người dùng, nhật ký, cài đặt và tỷ giá), chuyển giai đoạn (từng bước, theo nhóm).
- Mặc định: tiền chỉ Admin, Sales, Kế toán; Hồ sơ và Operation **không thấy tiền** (báo giá, cọc, còn lại, thanh toán, tổng tiền trên Tổng quan). Viewer chỉ xem hồ sơ, không ticket. HH/CK giữ quy tắc cũ.
- Kế toán là **cờ cộng thêm** trên vai trò gốc: người có cờ nhận quyền của cả hai cột.
- Đối tác (viewer ngoài): luôn bị chặn tiền, ticket (cả danh sách, số đếm, ô Tổng quan), HH/CK, quản trị, dù cột Viewer bật.
- **Người dùng**: thêm / sửa email, họ tên, vai trò, cờ kế toán, đối tác, trạng thái. Không cho tự khóa mình hay tự đổi vai trò, luôn giữ ít nhất 1 Admin đang hoạt động. Email phải trùng email đăng nhập Cloudflare Access.

### 15.2 Tỷ giá và tổng tiền VND

- Quản trị > **Tỷ giá**: nhập `1 USD = ? VND` và ngày hiệu lực. Không sửa / xóa dòng cũ; nhập dòng mới với ngày mới.
- Báo giá ngoại tệ dùng tỷ giá hiệu lực tại **ngày báo giá**; khoản thu ngoại tệ dùng tỷ giá tại **ngày nhận tiền**. Tỷ giá được lưu vào từng dòng, nên đổi tỷ giá sau này không làm thay đổi số cũ.
- Nếu chưa có tỷ giá cho ngày đó, hệ thống báo lỗi và không cho lưu báo giá / khoản thu ngoại tệ. Thêm tỷ giá xong, các dòng còn thiếu tự được quy đổi.
- Đã thu, còn lại, Tổng quan (báo giá tháng, còn phải thu) tính bằng VND; hồ sơ hiện thêm số gốc và tỷ giá.

### 15.3 Tải hồ sơ và link

- Trong hồ sơ hoặc trang bé: mục **Tệp và link**. Tải tệp PDF, JPG, PNG, HEIC, DOC, DOCX, tối đa 25 MB; có thể gắn vào một mục checklist. Hoặc dán link Tally / Google Drive.
- Tệp lưu trong R2 `petvisa-crm-files` (`attachments/...`), tải về qua Worker (kiểm tra quyền, đối tác chỉ thấy hồ sơ của mình). Xóa là xóa mềm, có lý do và audit.

### 15.4 Kết nối Tally

Webhook: `POST https://petvisa-crm-api.petvisa.workers.dev/api/integrations/tally/webhook` (nếu dùng `crm.petvisa.vn` thì đổi tên miền tương ứng). Đường dẫn này không qua kiểm tra JWT Access trong Worker; thay vào đó Worker xác thực chữ ký `tally-signature` (HMAC-SHA256 base64 của body với signing secret).

Các bước (Admin / người quản lý Cloudflare làm):

1. **Signing secret**: tạo một chuỗi ngẫu nhiên dài. Trong Tally: form > **Integrations** > **Webhooks** > **Connect**, dán Webhook URL, điền **Signing secret**. Lưu cùng giá trị vào Worker:
   ```bash
   npx wrangler secret put TALLY_SIGNING_SECRET
   ```
   Khi chưa đặt secret, webhook trả 503 và không nhận gì.
2. **Cho Tally đi qua Cloudflare Access** (chọn một):
   - **Cách A, Bypass theo đường dẫn**: Zero Trust > Access > Applications > tạo application *Self-hosted* mới cho `petvisa-crm-api.petvisa.workers.dev` với path `api/integrations/tally/`, thêm policy **Action: Bypass**, Include: **Everyone**. Ứng dụng chính giữ nguyên. Bảo vệ nằm ở chữ ký.
   - **Cách B, Service token** (chặt hơn): Zero Trust > Access > Service Auth > tạo service token. Tạo application cho path trên với policy **Action: Service Auth** chọn token đó. Trong Tally webhook, mục **HTTP headers**, thêm `CF-Access-Client-Id` và `CF-Access-Client-Secret`.
   - Sau khi làm, kiểm tra trang chính vẫn chuyển về đăng nhập Access: `curl -sI https://petvisa-crm-api.petvisa.workers.dev/` phải trả `302`.
3. **Mapping**: Quản trị > **Kết nối Tally**. Sửa JSON để khớp nhãn câu hỏi trong form (không phân biệt hoa thường / dấu). Dán JSON mẫu từ Tally (Webhooks > Events log) vào ô **Thử mapping** để xem trước. Các khóa:
   - `customer`: `full_name`, `phone`, `email`, `city`; `pet`: `name`, `species`, `breed`, `date_of_birth`, `microchip_number`; `destination`, `travel_date`, `notes`: danh sách nhãn.
   - `species_values`: chữ khách chọn ứng với `dog` / `cat`.
   - `file_fields`: `"all"` hoặc danh sách nhãn câu hỏi upload.
   - `create_case`: tự mở hồ sơ giai đoạn Lead; `default_assignee_id`: mã nhân viên nhận bài mới; `customer_source`: `website`, `zalo_oa`, `facebook`, `referral`, `other`.
4. Gửi thử form. Tally > Webhooks > Events log phải thấy `200`. Trong CRM, tab **Hồ sơ từ Tally** hiện bài nộp.

Khi có bài nộp:

- Khách: dò trùng theo SĐT (chuẩn hóa +84/0), rồi email; trùng thì dùng lại, không thì tạo lead mới (`source_detail = Tally: <tên form>`).
- Bé: dò theo số chip, rồi tên bé trong cùng khách. Hồ sơ: dùng lại hồ sơ đang mở cùng bé + điểm đến, không thì tạo hồ sơ Lead (nếu khớp được điểm đến).
- Tệp khách tải lên được tải về R2 và gắn vào hồ sơ (chỉ nhận link từ máy chủ Tally). Tệp lỗi được lưu dạng link kèm lý do.
- Gửi trùng (cùng `responseId`) không tạo bản ghi mới.
- Nhân viên mở bài nộp: xem câu trả lời, cảnh báo (ví dụ chưa khớp điểm đến), giao người phụ trách, chọn điểm đến và **Xử lý lại**, gắn vào hồ sơ có sẵn, đánh dấu **Đã xử lý** hoặc **Bỏ qua**.

### 15.5 Deploy v1.3

```bash
npx wrangler d1 migrations list petvisa-crm --remote
npx wrangler d1 export petvisa-crm --remote --output /workspace/petvisa-crm-backups/prod-<thời-gian>.sql
npx wrangler d1 migrations apply petvisa-crm --remote
npx wrangler d1 execute petvisa-crm --remote --file=./scripts/backfill-milestones.sql   # tạo mốc cho hồ sơ cũ, chạy lại an toàn
npx wrangler deploy
```

Không chạy `seed.sql` lên remote.

## 16. v1.4: Nhắc việc, quy tắc điểm đến, checklist, báo giá / hợp đồng, chặng bay, link tra cứu

v1.4 đã build và test ở máy local (D1 local, chưa đụng D1 production). Migration `0006_reminders_rules_checklist_quotes_flights_portal.sql` chỉ **thêm** bảng / cột / dòng mặc định, không xóa hay sửa dữ liệu cũ. Trên production (đang 0 hồ sơ) migration sẽ thêm quy tắc và checklist mẫu cho EU (`dst_eu`) và Mỹ (`dst_us`), không tạo dữ liệu mẫu.

### 16.1 Nhắc việc hằng ngày

- Cron trong `wrangler.jsonc`: `"triggers": { "crons": ["30 0 * * *"] }` = **07:30 giờ Việt Nam** mỗi ngày (cron Cloudflare chạy theo UTC). Cron có hiệu lực sau `npx wrangler deploy`. Admin bấm **Quản trị > Nhắc việc > Chạy ngay** để chạy tay.
- Việc được tính:
  - Mốc đến hạn hôm nay hoặc đã trễ (chưa có ngày thực tế).
  - Đã lấy máu titer nhưng chưa có kết quả, hoặc chờ quá số ngày cài đặt (mặc định 21 ngày).
  - Vaccine dại hết hiệu lực trước ngày bay (mặc định 365 ngày; sửa được).
  - Ticket quá hạn.
  - Đã báo giá quá 3 ngày nhưng chưa cọc.
  - Bay trong 7 ngày mà checklist còn thiếu hoặc quy tắc điểm đến đang Chưa đạt.
  - Chặng bay: chưa xin chỗ / chưa xác nhận chỗ gần ngày bay, chỗ bị từ chối, hạn xuất vé sắp tới mà chưa có PNR vé ba mẹ.
- Người nhận: người phụ trách của hồ sơ theo loại việc (Hồ sơ / Operation / Sales; ticket thì người được giao). Chưa giao thì gửi cho Admin.
- Mỗi việc chỉ có một thông báo cho mỗi người. Chạy lại cùng ngày không làm thông báo đã đọc hiện lại. Việc nặng hơn hoặc sang ngày mới thì hiện lại là chưa đọc. Việc đã xử lý (ví dụ đã nhập PNR) tự đóng ở lần chạy sau.
- Các ngưỡng (3 ngày, 7 ngày, 21 ngày...) chỉnh ở **Quản trị > Nhắc việc**. Lịch sử từng lần chạy (tự động hay bấm tay, số việc, email) cũng xem ở đó.

### 16.2 Email nhắc việc (đang TẮT, việc anh cần làm khi muốn bật)

Code gửi email tóm tắt qua **Cloudflare Email Sending** (binding `send_email`) đã có, nhưng đang tắt vì:

1. Email Sending yêu cầu tên miền gửi (`petvisa.vn`) được **onboard Email Sending trong CÙNG tài khoản Cloudflare với Worker**, và DNS của tên miền phải do Cloudflare quản lý. Hiện `petvisa.vn` nằm ở tài khoản Cloudflare cũ, còn CRM chạy ở tài khoản mới. Em không động vào tài khoản cũ và DNS.
2. Trên **Workers Free**, dù đã onboard tên miền, chỉ gửi được tới **địa chỉ nhận đã xác minh** trong tài khoản. Workers Paid gửi được tới mọi địa chỉ.

Ba cách để bật (anh chọn):

- **Cách A**: chuyển zone `petvisa.vn` sang tài khoản mới (xem mục "Move a domain between Cloudflare accounts"). Việc này đụng DNS và email hiện tại, nên làm cẩn thận.
- **Cách B**: dùng một tên miền phụ khác đã nằm trong tài khoản mới (ví dụ một tên miền riêng cho thông báo), onboard Email Sending cho tên miền đó.
- **Cách C**: giữ email tắt, chỉ dùng thông báo trong CRM (hiện tại).

Khi đã có tên miền gửi trong tài khoản mới:

1. Cloudflare dashboard > **Email Service > Email Sending** > onboard tên miền, thêm các bản ghi DNS (SPF / DKIM...) theo hướng dẫn.
2. Nếu đang dùng Workers Free: thêm và xác minh địa chỉ nhận của từng nhân viên (Email Routing > Destination addresses).
3. Thêm vào `wrangler.jsonc` (đã có ghi chú sẵn trong file):
   ```jsonc
   "send_email": [{ "name": "EMAIL" }]
   ```
   Có thể giới hạn người gửi: `{ "name": "EMAIL", "allowed_sender_addresses": ["crm@<ten-mien>"] }`.
4. `npx wrangler deploy`.
5. **Quản trị > Nhắc việc**: sửa **Email gửi** cho đúng tên miền đã onboard, bật **Gửi email tóm tắt**, bấm **Chạy ngay** để thử. Mỗi người nhận một email tóm tắt các việc mới / nặng hơn, kèm link vào CRM.

Chưa có binding thì CRM vẫn chạy bình thường; lịch sử chạy ghi rõ lý do không gửi.

**Zalo**: chưa làm. Sau này cần Zalo OA đã xác minh và quyền gửi tin (ZNS / tin tư vấn) của Zalo; sẽ làm ở bản sau, dùng lại bảng `notifications`.

### 16.3 Quy tắc điểm đến (chỉ để nhắc việc)

- Quản trị > **Quy tắc điểm đến**: xem / sửa tham số (số ngày, số tháng), bật / tắt, thêm quy tắc mới theo các loại có sẵn. Mọi thay đổi ghi audit.
- Dữ liệu dùng để tính: ngày sinh của bé, số chip và ngày cấy chip (hoặc mốc Cấy microchip), các mốc (Tiêm dại, Lấy mẫu titer, Kết quả titer, CDC Dog Import Form, Giấy chứng nhận sức khỏe), ngày bay của hồ sơ (hoặc mốc Ngày bay). Có ngày thực tế thì dùng ngày thực tế, chưa có thì dùng ngày dự kiến (ghi "theo ngày dự kiến").
- Kết quả: **Đạt**, **Chưa tới hạn**, **Cần chú ý**, **Chưa đạt**. Ngày bay sớm nhất hợp lệ = ngày muộn nhất trong các điều kiện (ví dụ 3 tháng sau ngày lấy máu).
- Quy tắc mặc định là bản tóm tắt để nhắc việc, **không thay cho văn bản quy định**. Lời nhắc này hiện ở mọi nơi có kết quả: *"Nhân viên phải kiểm tra lại quy định hiện hành của nước đến, hãng bay và cơ quan thú y trước khi tư vấn hoặc nộp hồ sơ."* Admin sửa được lời nhắc.
- Mèo đi Mỹ: không áp dụng CDC Dog Import Form; quy tắc chỉ hiện lưu ý, nhân viên kiểm tra yêu cầu riêng.

### 16.4 Checklist giấy tờ và chặn giai đoạn Bay

- Quản trị > **Checklist mẫu**: giấy tờ mẫu theo điểm đến (EU 10 mục, Mỹ 9 mục): bắt buộc hay không, ba mẹ gửi hay Petvisa làm, áp dụng cho loài nào.
- Checklist được sao vào hồ sơ khi mở hồ sơ hoặc đổi điểm đến. Hồ sơ cũ: nút **Tạo checklist theo điểm đến** trong hồ sơ.
- Ai được làm gì (mặc định, chỉnh ở Phân quyền): Sales / Hồ sơ / Operation đánh dấu **Đã nhận**; chỉ Hồ sơ và Admin đánh dấu **Đã kiểm tra** / **Không áp dụng** (lưu người kiểm tra và thời điểm). Gắn tệp / link vào một mục đang thiếu thì mục đó tự chuyển sang Đã nhận.
- Chuyển hồ sơ sang **Bay** bị chặn khi còn giấy tờ bắt buộc chưa Đã kiểm tra / Không áp dụng. Admin (quyền `checklist.override`) cho qua bằng cách nhập lý do (ít nhất 5 ký tự). Lý do và danh sách giấy tờ còn thiếu lưu ở `stage_gate_overrides` và nhật ký audit.

### 16.5 Báo giá và hợp đồng PDF

- Trong hồ sơ: **Lập báo giá** > sửa hạng mục, giảm trừ, tiền tệ, ghi chú, điều khoản > **Phát hành**. Khi phát hành: khóa sửa, lấy tỷ giá ngày phát hành (cần tỷ giá ở Quản trị > Tỷ giá nếu là USD / EUR), tạo PDF lưu R2 thành tệp của hồ sơ, cập nhật số báo giá / tiền tệ / ngày báo giá của hồ sơ (có lịch sử). Muốn đổi giá: **Tạo phiên bản mới** (giữ số `BG-...`, tăng phiên bản; bản cũ chuyển Đã thay thế).
- **Lập hợp đồng** từ báo giá đã phát hành: số `HD-YYYY-NNNN`, nội dung từ mẫu ở Quản trị > **Mẫu hợp đồng**. Biến hỗ trợ: `{{contract_number}}`, `{{today}}`, `{{customer_name}}`, `{{customer_phone}}`, `{{customer_email}}`, `{{company_legal_name}}`, `{{company_address}}`, `{{company_phone}}`, `{{company_tax_code}}`, `{{pet_name}}`, `{{pet_species}}`, `{{pet_breed}}`, `{{pet_microchip}}`, `{{destination}}`, `{{travel_date}}`, `{{quote_number}}`, `{{quote_total}}`, `{{quote_total_vnd}}`, `{{quote_valid_until}}`. Biến lạ bị chặn khi lưu mẫu.
- Thương hiệu: báo giá chỉ in **Petvisa**; tên pháp lý **Pet Visa** chỉ ở đầu hợp đồng. Thông tin công ty (địa chỉ, MST, điện thoại, chuyển khoản, số ngày hiệu lực báo giá) nhập ở Quản trị > Mẫu hợp đồng. **Anh cần nhập địa chỉ, MST và thông tin chuyển khoản thật trước khi gửi báo giá / hợp đồng cho khách.**
- Từ cấm: "an toàn", "đảm bảo", "bảo đảm", "100%" luôn bị chặn trong báo giá, hợp đồng và mẫu. Admin thêm từ khác (mỗi dòng một từ), ví dụ tên đối tác cấp trên; danh sách này không ghi nguyên văn vào nhật ký.
- Font PDF: Be Vietnam Pro (giấy phép SIL Open Font License, xem `web/fonts/OFL.txt`).

### 16.6 Link tra cứu cho ba mẹ và Access Bypass (việc anh cần làm)

- Trong hồ sơ: **Tạo link tra cứu** (chọn thời hạn, có hiện tiền hay không). Link chỉ hiện **một lần** để sao chép gửi ba mẹ; hệ thống chỉ lưu mã băm. Tạo link mới sẽ thu hồi link cũ. Có nút **Thu hồi**.
- Trang `/tra-cuu/<mã>` hiện: tên bé, giai đoạn bằng lời dễ hiểu, mã hồ sơ, điểm đến, ngày bay dự kiến, các bước sắp tới / đã xong, giấy tờ ba mẹ cần gửi (mục "ba mẹ gửi" đang Thiếu). Không hiện tên nhân viên, ghi chú nội bộ; tiền chỉ hiện khi bật.
- Bảo vệ: mã 256 bit; giới hạn 60 lượt xem và 15 lần đoán sai mỗi 10 phút cho mỗi IP; `X-Robots-Tag: noindex`, `Cache-Control: no-store`, CSP chặt, `robots.txt` chặn toàn bộ.
- **Cần Access Bypass**, vì cả `petvisa-crm-api.petvisa.workers.dev` đang sau Cloudflare Access. Em **chưa tạo**. Khi muốn dùng:
  1. Zero Trust > Access > Applications > **Add an application** > *Self-hosted*.
  2. Domain: `petvisa-crm-api.petvisa.workers.dev`, Path: `tra-cuu/` (đúng đường dẫn này, không rộng hơn).
  3. Policy: **Action: Bypass**, Include: **Everyone**.
  4. Ứng dụng Access chính giữ nguyên. Kiểm tra: mở link tra cứu bằng trình duyệt ẩn danh thấy trang của bé; mở `/` vẫn bị chuyển tới trang đăng nhập Access.
  - Trang tra cứu không tải font / tệp nào khác, nên chỉ cần bypass `/tra-cuu/`.

### 16.7 Chặng bay của bé

- Trong hồ sơ: **Thêm chặng bay**: từ / đến (IATA), hãng, số hiệu, ngày giờ, PETC / AVIH / cargo, kích thước và cân lồng, cân bé (tự tính tổng cân và cân quy đổi D×R×C/6000), ngày xin chỗ, trạng thái chỗ (Chưa xin / Đã xin / Chờ chỗ / Đã xác nhận / Bị từ chối), mã xác nhận chỗ, hạn xuất vé, PNR vé ba mẹ.
- Cảnh báo (PETC quá 8 kg gồm lồng, chỗ chưa xác nhận gần ngày bay, hạn xuất vé...) hiện trong hồ sơ, Tổng quan, nhắc việc; chặng bay và hạn xuất vé hiện trên **Lịch** và **Gantt**.

### 16.8 Quyền mới (mặc định)

| Quyền | Mặc định |
| --- | --- |
| `rules.view` xem quy tắc / checklist mẫu | mọi vai trò nội bộ |
| `rules.manage` sửa quy tắc / checklist mẫu | Admin |
| `checklist.edit` cập nhật checklist hồ sơ | Admin, Sales, Hồ sơ, Operation |
| `checklist.verify` đánh dấu Đã kiểm tra / Không áp dụng | Admin, Hồ sơ |
| `checklist.override` cho qua khi chuyển Bay | Admin |
| `quotes.manage` lập / phát hành báo giá, hợp đồng (cần thêm `money.view`) | Admin, Sales |
| `templates.manage` sửa mẫu hợp đồng, thông tin công ty, từ cấm | Admin |
| `flights.view` / `flights.edit` chặng bay | xem: mọi vai trò nội bộ; sửa: Admin, Sales, Operation |
| `portal.manage` tạo / thu hồi link tra cứu | Admin, Sales |
| `notifications.manage` cài đặt / chạy nhắc việc | Admin |

Đối tác (phòng khám) không có các quyền này dù Admin bật nhầm.

### 16.9 Deploy v1.4 (chỉ khi anh duyệt)

```bash
npx wrangler d1 migrations list petvisa-crm --remote        # phải thấy 0006 đang chờ
npx wrangler d1 export petvisa-crm --remote --output /workspace/petvisa-crm-backups/prod-<thời-gian>.sql
npx wrangler d1 migrations apply petvisa-crm --remote
npx wrangler deploy
curl -sI https://petvisa-crm-api.petvisa.workers.dev/health   # 302 tới Access là đúng
```

Sau deploy: (1) nhập thông tin công ty ở Quản trị > Mẫu hợp đồng; (2) nhập tỷ giá USD / EUR nếu báo giá ngoại tệ; (3) tạo Access Bypass `/tra-cuu/` nếu dùng link tra cứu; (4) email: làm mục 16.2 khi sẵn sàng. Không chạy `seed.sql` lên remote.

Test local: `rm -rf .wrangler/state && npm run db:migrate:local && npm run db:seed:local`, chạy `npx wrangler dev --local --port 8787 --test-scheduled`, rồi `npm run smoke` (gồm cả phần v1.4 và cron qua `/__scheduled?cron=30+0+*+*+*`).

## 17. v1.5: Thu chi theo hồ sơ, khảo sát sau chuyến đi, tìm nhanh, sao lưu tự động

Migration: `migrations/0007_costs_surveys_search_backups.sql`. Chỉ thêm, không sửa hay xóa dữ liệu cũ. Nó gồm 5 bảng mới (`case_costs`, `payment_requests`, `case_surveys`, `backup_runs`, `backup_parts`), 2 cài đặt mới trong `app_settings` (`surveys`, `backups`) và 8 quyền mới trong `role_permissions`.

### 17.1 Thu chi theo hồ sơ (chi phí, lãi gộp, đề nghị thanh toán)

**Nhập chi phí.** Trong hồ sơ, mục **Thu chi của hồ sơ** có nút **Thêm chi phí**. Mỗi khoản gồm:
- Loại: phòng khám, xét nghiệm titer, phí Chi cục, vé của ba mẹ, phí hãng cho bé / AVIH, lồng, vận chuyển, khác.
- Diễn giải, nhà cung cấp, số tiền, tiền tệ (VND / USD / EUR) và ngày chi.
- Người trả: **Công ty chi**, **Nhân viên tạm ứng** (chọn nhân viên) hoặc **Ba mẹ tự trả**.
- Chứng từ (PDF / ảnh) nếu có, lưu trên R2. Chứng từ không hiện trong danh sách tệp chung của hồ sơ.

Ngoại tệ được quy ra VND theo tỷ giá có hiệu lực vào ngày chi (Quản trị > Tỷ giá). Chưa có tỷ giá thì hệ thống không cho lưu.

**Trạng thái của một khoản chi:** Đề nghị, Đã duyệt, Đã chi, Đã hoàn ứng, Từ chối, Đã hủy.
- Chỉ các khoản **Đã duyệt / Đã chi / Đã hoàn ứng** được tính vào chi phí.
- Khoản **Ba mẹ tự trả** chỉ để ghi nhận và không tính vào chi phí công ty.

**Lãi gộp của hồ sơ** = tiền đã thu (trừ hoàn tiền) − chi phí đã duyệt − HH/CK (các dòng chưa hủy). Biên lãi = lãi gộp / tiền đã thu.

**Đề nghị thanh toán / hoàn ứng:**
1. Nhân viên tick chọn các khoản đang ở trạng thái Đề nghị, rồi bấm **Lập đề nghị từ mục đã chọn**.
   - Các khoản công ty chi tạo phiếu `DNTT-YYYY-NNNN`.
   - Các khoản nhân viên tạm ứng tạo phiếu `DNHU-YYYY-NNNN`, mỗi phiếu cho một nhân viên.
   - Một phiếu không trộn hai loại, và không lập phiếu cho khoản ba mẹ tự trả.
2. Kế toán / Admin mở **Thu chi > Đề nghị thanh toán / hoàn ứng** và bấm **Duyệt** hoặc **Từ chối** (phải ghi lý do).
   - Từ chối thì các khoản trở về trạng thái Đề nghị để sửa rồi lập lại. Phiếu cũ vẫn giữ bản chụp các khoản.
   - Người lập phiếu không tự duyệt phiếu của mình (trừ Admin).
3. Sau khi chuyển khoản, bấm **Đánh dấu đã chi / đã hoàn ứng** và ghi số UNC nếu có.
4. **Xem / In PDF**: phiếu có số, nội dung, người nhận, bảng khoản chi, tổng tiền, số tiền bằng chữ và 3 ô ký (Người đề nghị / Kế toán / Giám đốc).

**Báo cáo** (Thu chi > Báo cáo, quyền `finance.reports`):
- Doanh thu, chi phí, HH/CK, CK phòng khám và lãi gộp, xem theo tháng, theo điểm đến hoặc theo nguồn khách. Có nút **Xuất CSV** (mở được bằng Excel, có dấu tiếng Việt).
- Doanh thu tính theo ngày nhận tiền (giờ Việt Nam), chi phí theo ngày chi, HH/CK theo ngày ghi nhận. CK phòng khám tính theo tháng chốt nên không chia theo điểm đến.
- Tab **Lãi gộp từng hồ sơ** có CSV riêng.

**Tổng quan:**
- Kế toán / Admin thấy thẻ thu chi tháng này của toàn công ty và số phiếu chờ duyệt.
- Sales thấy thẻ đề nghị của mình.
- Nhắc việc báo cho Kế toán / Admin khi có phiếu chờ duyệt hoặc đã duyệt mà chưa chi.

### 17.2 Khảo sát sau chuyến đi

- **Khi nào tạo:** theo Quản trị > Khảo sát: khi hồ sơ **Hoàn tất**, hoặc **N ngày sau ngày bay** (mặc định 3), hoặc cả hai. Cũng có thể bấm **Tạo khảo sát ngay** trong hồ sơ. Mỗi hồ sơ có một khảo sát.
- **Gửi bằng tay:**
  1. Trong hồ sơ bấm **Tạo link khảo sát**. Link `/khao-sat/<mã>` chỉ hiện một lần và hệ thống chỉ lưu mã băm, giống link tra cứu.
  2. Sao chép link, gửi ba mẹ qua Zalo / Messenger / email.
  3. Bấm **Đánh dấu đã gửi**.
  - Nhắc việc báo cho Sales (hoặc Operation) khi hồ sơ đã hoàn tất mà chưa gửi khảo sát.
- **Trang cho ba mẹ** (không cần đăng nhập):
  - Chấm điểm 1–5, câu hỏi giới thiệu 0–10 (NPS, tắt được) và góp ý. Mỗi link chỉ nhận một lần trả lời.
  - Từ 4 điểm trở lên (chỉnh được), trang cảm ơn hiện nút **Để lại đánh giá trên Google**. Nút này mở link Google mà Admin nhập ở Quản trị > Khảo sát (phải là link https của Google, ví dụ `https://g.page/r/.../review`). Chưa nhập link thì không hiện nút.
  - Giới hạn theo IP (40 lượt xem, 15 lần đoán sai, 10 lần gửi mỗi 10 phút), `noindex`, `no-store`, CSP chặt.
- **Thưởng đánh giá Google:**
  1. Khi ba mẹ đã đánh giá, Sales bấm **Báo ba mẹ đã để lại đánh giá Google**, chọn số sao và tải ảnh chụp màn hình (bắt buộc).
  2. Admin xem ảnh rồi **Xác minh** hoặc **Không xác minh** (quyền `surveys.verify_review`).
  3. Nếu xác minh 5 sao, hồ sơ được bật "Đánh giá Google 5 sao". Thưởng tính theo `bonus_types.google_review_5star` cho Sales phụ trách (khoản thưởng trong HH/CK). Nếu hồ sơ đã hoàn tất thì HH/CK được tính lại ngay. Mọi bước đều ghi audit.
- **Thống kê** ở Quản trị > Khảo sát và Tổng quan: điểm trung bình, NPS, tỉ lệ phản hồi, số đánh giá chờ xác minh.

### 17.3 Access Bypass cho `/khao-sat/` (việc anh cần làm, em chưa tạo)

Toàn bộ `petvisa-crm-api.petvisa.workers.dev` đang nằm sau Cloudflare Access, nên ba mẹ sẽ không mở được link khảo sát cho tới khi có bypass. Cách làm giống mục 16.6:

1. Zero Trust > Access > Applications > **Add an application** > *Self-hosted*.
2. Domain: `petvisa-crm-api.petvisa.workers.dev`, Path: `khao-sat/`. Đúng đường dẫn này, không mở rộng hơn.
3. Policy: **Action: Bypass**, Include: **Everyone**.
4. Kiểm tra:
   - Mở link khảo sát bằng trình duyệt ẩn danh thì thấy trang chấm điểm.
   - Mở `/` thì vẫn bị chuyển tới trang đăng nhập Access.

Trang khảo sát không tải font hay tệp nào khác, nên chỉ cần bypass `/khao-sat/`. Nếu dùng cả link tra cứu thì vẫn cần bypass `/tra-cuu/` (mục 16.6).

### 17.4 Tìm nhanh

- Ô **Tìm nhanh** ở thanh trên cùng. Bấm phím `/` ở bất kỳ đâu để nhảy vào ô; dùng mũi tên lên / xuống và Enter để mở kết quả, Esc để đóng.
- Tìm được theo: số điện thoại (gõ `0908 765 432`, `+84 908765432` hay `84908765432` đều ra), email, microchip, tên bé, tên ba mẹ, mã hồ sơ, số báo giá / hợp đồng, mã ticket. Không cần gõ dấu: "nguyen minh thu" ra "Nguyễn Minh Thư".
- Kết quả chia nhóm: Hồ sơ, Khách hàng, Bé, Báo giá / hợp đồng, Ticket.
- Tìm nhanh tuân theo phân quyền:
  - Đối tác chỉ thấy khách mình giới thiệu, không thấy ticket hay báo giá.
  - Báo giá chỉ hiện cho người có quyền xem tiền.

### 17.5 Sao lưu tự động và cách khôi phục

**Lịch chạy:**
- Mỗi **Chủ nhật 02:00 giờ Việt Nam**. Cron `*/5 19-20 * * 6` (UTC) gọi mỗi 5 phút từ 02:00 tới 03:55; lượt chạy sau làm tiếp phần còn dở cho tới khi xong. Tuần đó đã có bản thì không chạy lại.
- Mỗi lượt chỉ xuất một phần (mặc định 6 tệp × 500 dòng) để nằm trong giới hạn CPU / thời gian của Worker.

**Nội dung bản sao lưu:**
- Lưu trên R2 ở `backups/YYYY-MM-DD/<mã lượt>/`, gồm:
  - `00000-schema.sql`: tạo bảng theo đúng thứ tự khóa ngoại.
  - Các tệp dữ liệu `INSERT`.
  - `99999-indexes.sql`.
  - `manifest.json`: số dòng từng bảng và sha256 của từng tệp.
- Bảng `d1_migrations` có trong bản sao lưu. Ba bảng `rate_limits`, `backup_runs`, `backup_parts` chỉ lưu cấu trúc, không lưu dữ liệu.
- **Không gồm tệp trên R2** (chứng từ, PDF, tệp hồ sơ). Các tệp này vẫn nằm nguyên trên R2.
- Mỗi bảng được đọc theo từng phần, không chụp cùng một thời điểm. Nếu có người sửa dữ liệu trong lúc đang chạy, một vài dòng có thể lệch. Vì vậy lịch đặt vào 02:00 sáng Chủ nhật.

**Màn hình Quản trị > Sao lưu** (chỉ Admin, quyền `backups.manage`):
- Danh sách các lần sao lưu, nút **Sao lưu ngay** (có tiến độ), **Tải restore.sql** (một tệp gộp đủ để khôi phục), **Manifest** và **Xóa**.
- Cài đặt: bật / tắt, số tuần giữ (mặc định **12 tuần**; bản cũ hơn bị xóa cả trên R2), số dòng mỗi tệp, số tệp mỗi lượt.
- Mọi lần tải và xóa đều ghi audit.

**Khôi phục (làm trên một database mới, không ghi đè database đang chạy):**

```bash
# 1. Tải restore.sql ở Quản trị > Sao lưu (hoặc lấy các tệp trong backups/<ngày>/<mã>/ trên R2)
# 2. Tạo database mới
npx wrangler d1 create petvisa-crm-restore
# 3. Nạp dữ liệu
npx wrangler d1 execute petvisa-crm-restore --remote --file=restore.sql
# 4. Đối chiếu số dòng với manifest.json
npx wrangler d1 execute petvisa-crm-restore --remote --command "SELECT COUNT(*) FROM cases; SELECT COUNT(*) FROM customers; SELECT COUNT(*) FROM users;"
# 5. Khi đã chắc chắn: đổi database_id của binding DB trong wrangler.jsonc sang database mới, rồi deploy
npx wrangler deploy
```

Lỗi nhỏ, cần quay lại vài giờ hoặc vài ngày trước, thì dùng **D1 Time Travel** sẽ nhanh hơn, vì nó khôi phục ngay trên database đang chạy:
- `npx wrangler d1 time-travel info petvisa-crm` để xem mốc thời gian.
- `npx wrangler d1 time-travel restore petvisa-crm --timestamp=<ISO>` để khôi phục.
- Gói Free giữ 7 ngày, gói Paid giữ 30 ngày.

Bản sao lưu R2 hằng tuần dùng cho trường hợp cần giữ lâu hơn hoặc cần một bản tải về máy.

Em đã thử khôi phục `restore.sql` vào SQLite và D1 local: số dòng khớp manifest, không lỗi khóa ngoại, đủ index. Riêng `activity_logs` lệch 1 dòng, là dòng audit "sao lưu" được ghi trong lúc đang chạy.

### 17.6 Quyền mới (mặc định)

| Quyền | Mặc định |
| --- | --- |
| `costs.view` xem chi phí, lãi gộp hồ sơ, đề nghị của mình | Admin, Sales, Kế toán |
| `costs.edit` thêm chi phí, lập đề nghị | Admin, Sales, Kế toán |
| `costs.approve` duyệt / từ chối / đánh dấu đã chi | Admin, Kế toán |
| `finance.reports` báo cáo toàn công ty, CSV | Admin, Kế toán |
| `surveys.view` xem khảo sát | Admin, Sales, Hồ sơ, Operation, Kế toán |
| `surveys.manage` tạo link, đánh dấu đã gửi, báo đã đánh giá Google | Admin, Sales, Operation |
| `surveys.verify_review` xác minh đánh giá Google (tính thưởng) | Admin |
| `backups.manage` sao lưu, tải, xóa bản sao lưu | Admin |

- Các quyền liên quan tới tiền chỉ mở mặc định cho Admin / Sales / Kế toán. Admin có thể bật thêm ở Quản trị > Phân quyền, ví dụ cho Sales xem báo cáo.
- Đối tác (phòng khám) không bao giờ có các quyền `costs.`, `finance.`, `surveys.`, `backups.`, dù Admin bật nhầm.

### 17.7 Deploy v1.5 (chỉ khi anh duyệt)

```bash
npx wrangler d1 migrations list petvisa-crm --remote        # phải thấy 0007 đang chờ
npx wrangler d1 export petvisa-crm --remote --output /workspace/petvisa-crm-backups/prod-before-0007-<thời-gian>.sql
npx wrangler d1 migrations apply petvisa-crm --remote       # áp 0007 (chỉ thêm)
npx tsc --noEmit
npx wrangler deploy                                         # thêm cron thứ hai: */5 19-20 * * 6
curl -sI https://petvisa-crm-api.petvisa.workers.dev/khao-sat/x   # 302 tới Access cho tới khi tạo bypass
```

Sau khi deploy:
1. Nhập link đánh giá Google ở Quản trị > Khảo sát.
2. Nhập tỷ giá USD / EUR (prod hiện chưa có tỷ giá nào). Chưa có thì không nhập được chi phí bằng ngoại tệ.
3. Tạo Access Bypass `/khao-sat/` (mục 17.3) khi muốn gửi khảo sát.
4. Bấm **Sao lưu ngay** một lần để kiểm tra.

Không chạy `seed.sql` lên remote.

Test local:
- `npm run smoke`: gồm phần v1.5 và cron sao lưu qua `/__scheduled?cron=*/5+19-20+*+*+6`.
- Cron nhắc việc vẫn là `/__scheduled?cron=30+0+*+*+*`.

---

## Tài liệu chính thức đã đối chiếu

- [Create a Cloudflare account / Zero Trust onboarding](https://developers.cloudflare.com/cloudflare-one/setup/)
- [Zero Trust plans (Free, 50 users)](https://www.cloudflare.com/plans/zero-trust-services/)
- [One-time PIN](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/one-time-pin/)
- [Self-hosted Access application](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/)
- [Validate Access JWTs (Workers + jose)](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/)
- [D1 Wrangler commands](https://developers.cloudflare.com/d1/wrangler-commands/)
- [R2 get started (subscription / checkout)](https://developers.cloudflare.com/r2/get-started/)
- [R2 pricing / free allowance](https://developers.cloudflare.com/r2/pricing/)
- [Pages Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/)
- [Pages custom domains](https://developers.cloudflare.com/pages/configuration/custom-domains/)
- [Move a domain between Cloudflare accounts](https://developers.cloudflare.com/fundamentals/manage-domains/move-domain/)
- [Email Sending: Workers API](https://developers.cloudflare.com/email-service/api/send-emails/workers-api/)
- [Email Sending: send bindings](https://developers.cloudflare.com/email-service/configuration/send-bindings/)
- [Email Service limits (Free: chỉ gửi tới địa chỉ đã xác minh)](https://developers.cloudflare.com/email-service/platform/limits/)
- [Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/)
- [EU: di chuyển thú cưng phi thương mại](https://food.ec.europa.eu/animals/movement-pets_en)
- [CDC: Bringing a dog into the United States](https://www.cdc.gov/importation/dogs/index.html)
