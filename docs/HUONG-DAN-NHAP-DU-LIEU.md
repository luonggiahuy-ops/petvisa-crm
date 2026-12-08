# Hướng dẫn nhập dữ liệu vào Petvisa CRM

Tài liệu này mô tả cách nhập hàng loạt khách hàng, thú cưng, hồ sơ (CSV) và cách đưa tệp từ Google Drive vào R2 rồi gắn vào hồ sơ. Chỉ Admin hoặc Sales được nhập CSV. Không chạy các lệnh remote từ máy này khi chưa được yêu cầu deploy.

## 1. Nhập CSV khách + thú cưng + hồ sơ

Mẫu: [mau-nhap-khach-thu-cung-ho-so.csv](mau-nhap-khach-thu-cung-ho-so.csv).

Cột bắt buộc tối thiểu: `ho_ten_khach`. Nếu muốn mở hồ sơ: thêm `ten_thu_cung`, `loai` (`dog` / `cat` / `other`) và `ma_nuoc_den` (ví dụ `JP`, `US`, `EU`, `KR`, `AU`).

Các cột thường dùng:

| Cột | Ý nghĩa |
| --- | --- |
| ho_ten_khach, dien_thoai, email, thanh_pho, ghi_chu_khach | Thông tin khách. Trùng SĐT hoặc email thì không tạo khách mới. |
| nguon | `zalo_oa`, `facebook`, `website`, `referral`, `other` |
| email_nguoi_phu_trach | Sales phụ trách khách (email đã có trong `users`) |
| email_nguoi_gioi_thieu | Đối tác / viewer giới thiệu (`referred_by_user_id`) |
| ten_thu_cung, loai, giong, gioi_tinh, ngay_sinh, microchip | Thú cưng |
| so_ho_so, ma_nuoc_den, giai_doan, loai_dich_vu | Hồ sơ. `giai_doan`: lead, consult_quote, deposit, documents, operation, flight, complete |
| phi_dich_vu_vnd, phi_ve_chu_vnd, phi_cho_thu_cung_vnd, tong_bao_gia_vnd | Số tiền (VND, không dấu phân cách hoặc chỉ số nguyên) |
| nguon_chinh | `fanpage_hotline`, `clinic`, `returning_customer`, `agent_director` — bắt buộc trước khi chuyển sang đặt cọc |
| phi_dv_rong_vnd | Phí dịch vụ ròng (không gồm vé, lồng, phụ phí thu hộ) |
| gia_ban_ve_vnd, gia_net_ve_vnd, phi_xuat_ve_vnd | Để tính LN vé |
| bien_dai_ly_vnd | Biên đại lý (nguồn Đại lý – QH Giám đốc) |
| cap_do_kho | `easy`, `medium`, `hard` — Ops đề xuất, Giám đốc duyệt trên CRM trước khi tính thưởng Ops |
| email_ai_sales, email_ai_ops | Phải gán trước đặt cọc |
| email_phong_kham | User đối tác phòng khám, dùng khi chốt CK tháng |

Cách nhập local:

```bash
curl -X POST http://127.0.0.1:8787/api/import/csv \
  -H "X-Dev-Email: admin@petvisa.local" \
  -F "file=@docs/mau-nhap-khach-thu-cung-ho-so.csv;type=text/csv"
```

File UTF-8, hàng đầu là tên cột. Số hồ sơ trùng sẽ bị bỏ qua dòng đó. Cấp độ khó nhập vào chưa được Giám đốc duyệt — cần Admin duyệt trên hồ sơ (`approve_difficulty`) rồi mới ghi nhận thưởng Ops lúc hoàn tất.

## 2. Đưa tệp từ Google Drive vào R2

CRM không kết nối Google Drive sẵn. Cách làm an toàn: tải tệp về máy (hoặc thư mục đồng bộ), đẩy vào bucket R2 của Petvisa, rồi gọi API gắn `r2_key` vào hồ sơ.

Gợi ý cấu trúc key: `cases/PV-2026-0001/health_cert-milo.pdf`.

Local (R2 giả lập, dev server đang chạy hoặc dùng wrangler):

```bash
npx wrangler r2 object put petvisa-crm-files/cases/PV-2026-0001/health_cert-milo.pdf \
  --file ./health_cert-milo.pdf \
  --local
```

Trên tài khoản thật (chỉ khi anh đã tạo bucket và đăng nhập đúng tài khoản Petvisa; không chạy từ scaffold này):

```bash
npx wrangler r2 object put petvisa-crm-files/cases/PV-2026-0001/health_cert-milo.pdf \
  --file ./health_cert-milo.pdf \
  --remote
```

Sau đó gắn vào hồ sơ:

```bash
curl -X POST http://127.0.0.1:8787/api/import/documents-manifest \
  -H "X-Dev-Email: admin@petvisa.local" \
  -H "Content-Type: application/json" \
  -d '{
    "items": [
      {
        "case_number": "PV-2026-0001",
        "r2_key": "cases/PV-2026-0001/health_cert-milo.pdf",
        "title": "Giấy sức khỏe Milo",
        "doc_type": "health_cert"
      }
    ]
  }'
```

Có thể tải từng tệp qua `POST /api/documents` (form `case_id`, `title`, `doc_type`, `file`) nếu không cần nhập hàng loạt.

R2 trên tài khoản Cloudflare cần phương thức thanh toán kể cả khi còn hạn mức miễn phí (mã lỗi 10042). Xem ghi chú trong hướng dẫn setup.
