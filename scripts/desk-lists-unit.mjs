/* v2.02 · Danh sách trên máy tính: bảng Ca gọn (giữ cờ + hàng icon giấy tờ, phụ trách là vòng tròn trong ô giai đoạn). */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const web = (f) => readFileSync(join(root, "web", f), "utf8");
let fail = 0;
function check(n, ok, d = "") { if (ok) console.log("PASS", n); else { fail++; console.log("FAIL", n, d); } }
const cases = web("v18-cases.js");
const table = cases.slice(cases.indexOf("function tableHtml"), cases.indexOf("function hoverActions"));
const css = web("v54-desk-lists.css");
const html = web("index.html");
const sw = web("sw.js");
check("Bảng Ca còn 4 cột nội dung (bỏ cột Phụ trách và Giấy tờ riêng)", !table.includes("pvl-c-owner") && !table.includes("pvl-c-docs") && (table.match(/<th class="pvl-c-/g) || []).length === 4 && table.includes('colspan="6"'));
check("Phụ trách là vòng tròn trong ô Giai đoạn", /pvl-stagecell[\s\S]*staffStackHtml\(r\)/.test(table) && !table.includes("pvx-staffcell"));
check("Giữ cờ và hàng icon giấy tờ của khách và từng bé", table.includes("flagRouteHtml(r)") && table.includes("pvReqOwnerHtml(r)") && table.includes("petsListHtml(r)"));
check("Cảnh báo thiếu nguồn HH ghi bằng chữ", table.includes("pvl-warn-txt") && table.includes("Thiếu nguồn HH") && !table.includes('class="pvl-warn"'));
check("Có mã sân bay đến thì không lặp tên nước (hết bị cắt)", /r\.route_to_iata \? "" : `<span class="pvl-dest">/.test(table));
check("CSS: tuyến bay nằm ngang, nhãn Nhập không bẻ chữ, ẩn mã bé", css.includes(".pvl-table .pvx-route-inline .pvx-route { flex-direction: row") && /\.pvl-table \.pv-kind-pill \{[^}]*white-space: nowrap/.test(css) && css.includes(".pvl-table .pvx-pet .pvx-pid { display: none; }"));
check("CSS chỉ dùng biến màu", !/#[0-9a-fA-F]{3,8}\b/.test(css.replace(/\/\*[\s\S]*?\*\//g, "")));
check("index.html và sw.js có v54-desk-lists.css", html.includes('href="/v54-desk-lists.css"') && sw.includes('"/v54-desk-lists.css"'));
if (fail) { console.log(`${fail} kiểm tra hỏng`); process.exit(1); }
console.log("OK");
