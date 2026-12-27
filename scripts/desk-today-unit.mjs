/* v2.01 · Hôm nay trên máy tính: hàng số liệu + 2 cột ở màn ≥ 1200px, điện thoại giữ nguyên.
   Chạy renderToday (web/v35-today.js) trong vm cho từng vai trò, có / không có màn rộng. */
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let fail = 0;
function check(n, ok, d = "") { if (ok) console.log("PASS", n); else { fail++; console.log("FAIL", n, d); } }
async function render(role, desk) {
const els = {};
  const mkEl = (id) => (els[id] ||= { id, innerHTML: "", dataset: {}, classList: { contains: () => false, add() {}, remove() {}, toggle() {} }, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, setAttribute() {}, appendChild() {} });
  const doc = { getElementById: mkEl, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, body: mkEl("body"), createElement: () => mkEl("x" + Math.random()), visibilityState: "visible" };
  const today = "2026-12-27";
  const data = {
    today, scope: "me", can_team: true, can_claim: true, role,
    counts: { leads: 7 }, progress: { done: 2, total: 7 },
    leads: Array.from({ length: 7 }, (_, i) => ({ kind: i % 2 ? "case" : "customer", id: "l" + i, customer_name: "Khách " + i, wait_hours: 30 - i, case_number: "HS1", pet_name: "Mochi" })),
    overdue: [{ kind: "todo", id: "t1", title: "Nhắc CCCD", days_overdue: 2, due: "2026-12-25", case_id: "c1", customer_id: "u1", can_done: 1 }],
    due_today: [{ kind: "todo", id: "t2", title: "Gọi lại", days_overdue: 0, due: today, case_id: "c2", can_done: 1, can_snooze: 1 }],
    upcoming: [{ kind: "todo", id: "t3", title: "Hẹn", due: "2026-12-29", case_id: "c3" }],
    flights: [{ case_id: "c9", travel_date: "2026-12-30", case_number: "HS9", destination_name: "Nhật Bản", days_left: 3 }],
    pipeline: [{ stage: "lead", n: 3 }],
    stuck_cases: [], docs_queue: [], docs_deadlines: [], ops_flights: [],
  };
  const ctx = {
    console, window: null, document: doc, location: { hash: "#today" }, history: { replaceState() {} },
    localStorage: { getItem: () => null, setItem() {} }, setInterval() {}, setTimeout() {}, requestAnimationFrame() {},
    MutationObserver: class { observe() {} disconnect() {} }, matchMedia: () => ({ matches: desk, addEventListener() {} }),
    $: mkEl, isPartner: () => false, isAdmin: () => true, ico: (n) => `<i ${n}>`, esc: (s) => String(s ?? ""), pvBe: (s) => "Bé " + s, shortDest: (s) => s,
    L: { stage: {} }, state: { me: { id: "me" } }, VIEWS: {}, MORE_ITEMS: [], api: async () => ({ data }), showError: (e) => { throw e; }, URLSearchParams,
  };
  ctx.window = ctx; ctx.addEventListener = () => {};
  vm.createContext(ctx);
  vm.runInContext(readFileSync(root + "/web/v52-staff-ux-core.js", "utf8"), ctx);
  vm.runInContext(readFileSync(root + "/web/v35-today.js", "utf8"), ctx);
  await ctx.VIEWS.today();
  return els["view-today"].innerHTML;
}
const cols = (h) => {
  const main = h.split('class="pvt-col-main"')[1]?.split('class="pvt-col-side"')[0] || "";
  const side = h.split('class="pvt-col-side"')[1] || "";
  const bl = (x) => [...x.matchAll(/data-(?:block|slot)="([a-z_-]+)"/g)].map((m) => m[1]).filter((v, i, a) => a.indexOf(v) === i);
  return { main: bl(main), side: bl(side) };
};
const a = await render("admin", true);
const ca = cols(a);
check("Máy tính: có hàng số liệu và 2 cột", a.includes("pvt-wrap is-desk") && a.includes('id="pvtDeskKpi"') && a.includes("pvt-col-main") && a.includes("pvt-col-side"));
check("Admin: cột trái Chờ giao rồi Cần làm ngay", ca.main[0] === "assign" && ca.main.includes("now"), ca.main.join(","));
check("Cột phải: 7 ngày tới, Sắp tới 14 ngày (mở sẵn), Ca đứng", ca.side.join(",") === "week,agenda,stuck" && a.includes("Sắp tới 14 ngày") && !a.includes('id="pvtAgenda"'), ca.side.join(","));
check("7 ngày tới có đủ 7 ô, hôm nay đánh dấu", (a.match(/class="pvt-wk-day/g) || []).length === 7 && a.includes("pvt-wk-day is-today"));
check("Máy tính bỏ khối gập Chỉ số (đã ở trên cùng)", !a.includes('id="pvtKpi"') && a.includes("pvt-pipe"));
check("Ô Cần làm ngay đếm khách mới + quá hạn + hôm nay", /<div class="pvt-dk-tile is-hot"><span class="k">Cần làm ngay<\/span><span class="v">9<\/span>/.test(a));
const o = cols(await render("operation", true));
check("Vận hành: chuyến bay ở đầu cột phải", o.side[0] === "ops_flights", o.side.join(","));
const d0 = cols(await render("document_staff", true));
check("Giấy tờ: hàng chờ và hạn giấy tờ ở cột trái", d0.main[0] === "docs_queue" && d0.main.includes("docs_deadlines"), d0.main.join(","));
const m = await render("admin", false);
check("Điện thoại / màn hẹp: giữ như cũ (1 cột, có khối gập)", !m.includes("is-desk") && !m.includes("pvt-col-main") && m.includes('id="pvtKpi"') && m.includes('id="pvtAgenda"'));
if (fail) { console.log(`${fail} kiểm tra hỏng`); process.exit(1); }
console.log("OK");
