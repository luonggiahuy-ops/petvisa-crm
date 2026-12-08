// Khi triển khai frontend lên Pages (khác origin với Worker), điền URL API, ví dụ:
//   window.PETVISA_API_BASE = "https://petvisa-crm-api.<tai-khoan>.workers.dev";
// Local `wrangler dev` để trống để gọi cùng origin.
window.PETVISA_API_BASE = window.PETVISA_API_BASE || "";
