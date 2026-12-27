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
/* v2.04: cột Việc tiếp theo không còn bị bóp (lỗi v2.02 ở màn 1280–1536px) */
const pct = (cls) => { const m = css.match(new RegExp("\\.pvl-table th\\." + cls + " \\{ width: (\\d+)%")); return m ? Number(m[1]) / 100 : null; };
const actsM = css.match(/\.pvl-table th\.pvl-c-acts, \.pvl-table td\.pvl-td-acts \{ width: (\d+)px !important/);
const acts = actsM ? Number(actsM[1]) : 999;
const pRoute = pct("pvl-c-route"), pStage = pct("pvl-c-stage"), pNext = pct("pvl-c-next");
check("Việc tiếp theo có độ rộng riêng, cột Khách co giãn", pNext >= 0.2 && /\.pvl-table th\.pvl-c-pet \{ width: auto; \}/.test(css), String(pNext));
check("Cột nút chỉ giữ chỗ cho nút ⋯ (≤ 60px), nút khác hiện nổi khi rê chuột", acts <= 60 && /td\.pvl-td-acts \.pvl-acts \{ position: absolute/.test(css));
const rows = [];
for (const vw of [1024, 1280, 1366, 1440, 1536, 1920]) {
  const W = Math.min(vw - 252 - 48, 1400) - 2; // trừ thanh bên 252px, lề main 2×24px, viền bảng; .pv18-cases tối đa 1400px
  const pad = vw < 1600 ? 20 : 24;
  for (const bulk of [0, 36]) {
    const oldNext = Math.max(0, 0.26 * W - 196 - bulk) - pad;
    const next = pNext * W - pad;
    const pet = (1 - pRoute - pStage - pNext) * W - acts - bulk - pad;
    rows.push({ vw, bulk, oldNext: Math.round(oldNext), next: Math.round(next), pet: Math.round(pet) });
    check(`${vw}px${bulk ? " (Chọn nhiều)" : ""}: chữ Việc tiếp theo ≥ 140px, cột Khách ≥ ${bulk ? 180 : 200}px`, next >= 140 && pet >= (bulk ? 180 : 200), JSON.stringify(rows.at(-1)));
  }
}
console.table(rows.filter((r) => !r.bulk));
check("Chữ chỉ xuống dòng giữa các từ (bỏ overflow-wrap: anywhere trong bảng)", /\.pvl-table td \{ overflow-wrap: break-word !important; word-break: normal; \}/.test(css));
check("Nút trên đầu trang xuống dòng khi thiếu chỗ (chỉ máy tính)", /@media \(min-width: 1024px\) \{\s*\.pvl-head \{ flex-wrap: wrap/.test(css));
check("Cache sw.js đã tăng", /petvisa-crm-shell-v25-(\d+)/.test(sw) && Number(sw.match(/petvisa-crm-shell-v25-(\d+)/)[1]) >= 102);
if (fail) { console.log(`${fail} kiểm tra hỏng`); process.exit(1); }
console.log("OK");
