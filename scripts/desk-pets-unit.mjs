/* v2.03 · Danh sách Bé: thẻ gọn trên máy tính, lọc Đang có ca / Chưa có ca. Chạy web/v37-pets.js trong vm. */
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const web = (f) => readFileSync(join(root, "web", f), "utf8");
let fail = 0;
function check(n, ok, d = "") { if (ok) console.log("PASS", n); else { fail++; console.log("FAIL", n, d); } }
const el = { id: "", className: "", querySelector: () => null, querySelectorAll: () => [], appendChild() {} };
const ctx = {
  console, state: {}, L: { stage: { documents: "Giấy tờ" }, stageColor: {}, species: { dog: "Chó", cat: "Mèo" } },
  document: { getElementById: () => el, createElement: () => ({ ...el }), body: el, addEventListener() {} },
  esc: (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])),
  ico: (n) => `<i:${n}>`, d: (x) => x, isPartner: () => false, canWrite: () => true, can: () => true,
  telHref: (p) => (p ? "tel:" + p : ""), zaloHref: (p) => (p ? "https://zalo.me/" + p : ""), shortDest: (s) => s,
  VIEWS: {}, MORE_ITEMS: [], MORE_GROUPS: [],
};
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(web("v37-pets.js"), ctx);
const { petCardHtml, filterHasCase } = ctx.PvPetsList;
const withCase = { id: "p1", name: "Cairn terrier lai Poodle tên rất dài", species: "dog", breed: "Cairn terrier", sex: "female", microchip_number: "900000010071446", customer_name: "Chị Linh", customer_phone: "0913000000", last_case: { case_number: "BG261214-47", stage: "documents", destination_name: "Liên minh châu Âu" } };
const noCase = { id: "p2", name: "Creamy", species: "cat", pet_code: "BE-0068", customer_name: "Anh Chen" };
const h = petCardHtml(withCase);
check("Thẻ có tên bé, loài · giống, ba mẹ, giai đoạn + nước đến", h.includes("Cairn terrier lai Poodle tên rất dài") && h.includes("Cairn terrier") && h.includes('pvp-owner-lab">Ba mẹ: </span>Chị Linh') && h.includes("Giấy tờ") && h.includes("Liên minh châu Âu"));
check("Số điện thoại, mã ca bọc riêng để ẩn trên máy tính", h.includes('<span class="pvp-phone"> · 0913000000</span>') && h.includes('class="mono pvp-cnum">BG261214-47<') && h.includes('<span class="pvp-sep"> · </span>Liên minh'));
check("Điện thoại vẫn có nút Gọi / Zalo", h.includes('class="pvp-acts2"') && h.includes("tel:0913000000"));
check("Lọc Đang có ca / Chưa có ca", filterHasCase([withCase, noCase], "yes").length === 1 && filterHasCase([withCase, noCase], "no")[0] === noCase && filterHasCase([withCase, noCase], "").length === 2);
const css = web("v37-pets.css");
const desk = css.slice(css.indexOf("v2.03"));
check("Máy tính: ẩn chip / mã BE, SĐT, mã ca, nút gọi-chat; tên xuống dòng", /@media \(min-width: 1024px\)/.test(desk) && desk.includes(".pvp-card2 .pvp-l1 .pv-pid") && desk.includes(".pvp-grid .pvp-card2 .pvp-acts2") && desk.includes(".pvp-card2 .pvp-phone") && desk.includes("white-space: normal"));
check("CSS mới chỉ dùng biến màu", !/#[0-9a-fA-F]{3,8}\b/.test(desk.replace(/\/\*[\s\S]*?\*\//g, "")));
check("Có nút lọc ca trên trang Bé", web("v37-pets.js").includes('data-hc="yes"') && web("v37-pets.js").includes('data-hc="no"'));
if (fail) { console.log(`${fail} kiểm tra hỏng`); process.exit(1); }
console.log("OK");
