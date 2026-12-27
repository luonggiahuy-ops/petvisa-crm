/* v2.00 · Tab Giấy tờ trong ca: mỗi giấy tờ một dòng như hồ sơ bé.
   Chạy checklistBlock (web/v14.js) trong vm với quyền khác nhau, không cần trình duyệt. */
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const web = (f) => readFileSync(join(root, "web", f), "utf8");
let fail = 0;
function check(n, ok, d = "") { if (ok) console.log("PASS", n); else { fail++; console.log("FAIL", n, d); } }

function render(perms, c) {
  const noop = () => {};
  const ctx = { console, state: {}, document: { addEventListener: noop, querySelector: () => null, querySelectorAll: () => [] }, __perms: new Set(perms) };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(`
    const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
    const can = (p) => __perms.has(p); const canWrite = () => can("records.edit"); const canUpload = () => can("documents.upload");
    const isPartner = () => false; const ico = (n) => "<i:" + n + ">"; const dt = (x) => x; const d = (x) => x;
    const ACCEPT_FILES = ".pdf,.jpg"; const chip = (t) => t;`, ctx);
  vm.runInContext(web("pet-line.js"), ctx);
  vm.runInContext(web("v14.js"), ctx);
  return vm.runInContext("checklistBlock", ctx)(c);
}
const c = {
  id: "c1", travel_date: "2099-01-10", customer_id: "cu1",
  checklist: [
    { id: "i1", item_key: "owner_passport", label: "Hộ chiếu / giấy tờ tùy thân của ba mẹ", is_required: 1, customer_provides: 1, status: "received", description: "Bản scan còn hạn" },
    { id: "i2", item_key: "owner_ticket", label: "Vé máy bay của ba mẹ", is_required: 1, customer_provides: 1, status: "received" },
    { id: "i3", item_key: "rabies_cert", label: "Giấy chứng nhận tiêm dại", is_required: 1, prepared_by: "vet", status: "missing" },
    { id: "i4", item_key: "health", label: "Giấy chứng nhận sức khỏe", status: "verified" },
    { id: "i5", item_key: "x", label: "Mục ẩn theo loài", status: "missing", species_hidden: 1 },
  ],
  attachments: [{ id: "a1", checklist_item_id: "i2", file_name: "Ve may bay.pdf", content_type: "application/pdf" }],
};
const ALL = ["checklist.edit", "checklist.verify", "documents.upload", "records.edit"];
const h = render(ALL, c);
const row = (id) => (h.match(new RegExp(`<li class="pvq-ck pvd-ck[^"]*" data-ck="${id}">[\\s\\S]*?</li>`)) || [""])[0];
check("Không còn bảng, ô chọn trạng thái và nút Gắn tệp", !h.includes("ck-table") && !h.includes("<select") && !h.includes("Gắn tệp"));
check("Mỗi giấy tờ một dòng, dùng lớp của hồ sơ bé", (h.match(/<li class="pvq-ck pvd-ck"/g) || []).length === 4 && h.includes('class="pvq-cks pvd-cks"'));
check("3 nút trạng thái bấm 1 lần, đúng nút đang chọn", /data-ckset="missing"[\s\S]*data-ckset="received"[\s\S]*data-ckset="verified"/.test(row("i3")) && /class="on missing" data-ckset="missing"/.test(row("i3")) && /class="on received" data-ckset="received"/.test(row("i2")));
check("Có tệp → nút 👁 xem trong app", /data-ckview="i2"/.test(row("i2")) && row("i2").includes("<i:eye>") && row("i2").includes("📎 1"));
check("Hộ chiếu ba mẹ đã nhận → 👁 (tệp nằm ở hồ sơ khách)", /data-ckview="i1"/.test(row("i1")));
check("Chưa có tệp, còn thiếu → nút ⬆ tải lên nổi bật", /class="pvq-upi is-need"[\s\S]*data-ckup="i3"/.test(row("i3")));
check("Nhãn Bắt buộc / Ba mẹ gửi / Thú y gọn", row("i2").includes('pvd-tag is-req">Bắt buộc') && row("i2").includes('pvd-tag is-parent">Ba mẹ gửi') && row("i3").includes('pvd-tag">Thú y'));
check("Mô tả không chiếm chỗ (nằm ở bảng chi tiết)", !h.includes(">Bản scan còn hạn<") && /data-ckinfo="i1" title="Bản scan còn hạn"/.test(row("i1")));
check("Mục không áp dụng gom vào 1 dòng gập", /<details class="pvd-hid"><summary>1 mục không áp dụng cho ca này<\/summary>[\s\S]*Mục ẩn theo loài/.test(h) && !row("i5"));
check("Đếm trên tiêu đề giữ nguyên", h.includes("1/4 đã kiểm tra · 1 mục không áp dụng"));
const noV = render(["checklist.edit", "documents.upload", "records.edit"], c);
check("Không có quyền kiểm tra: nút Đã kiểm tra khoá", /data-ckset="verified" disabled/.test(noV) && /class="on verified" data-ckset="verified"/.test(noV) && /data-ckset="missing" disabled/.test(noV));
const ro = render(["records.edit"], c);
check("Chỉ xem: hiện chữ trạng thái, vẫn có 👁, không có nút đổi / tải lên", !ro.includes("data-ckset") && !ro.includes("data-ckup") && ro.includes("pvq-pill2") && ro.includes('data-ckview="i2"'));
const v14 = web("v14.js");
check("👁 1 tệp mở thẳng trình xem ảnh / PDF trong app", /fs\.length === 1[\s\S]*ckPreview14\(fs\[0\]\)/.test(v14) && /window\.pvPreviewFile\(a, k\)/.test(v14));
check("Bảng chi tiết: tải thêm, gắn link, không áp dụng", v14.includes("function openCkSheet14") && v14.includes('id="pvdUp"') && v14.includes('id="pvdLink"') && v14.includes('id="pvdNa"'));
const viewer = web("v47-viewer.js");
check("Trình xem chung vẽ PDF bằng pdf.js tự host", viewer.includes('import("/vendor/pdfjs/pdf.min.mjs")') && viewer.includes("window.pvPreviewFile = function"));
if (fail) { console.log(`${fail} kiểm tra hỏng`); process.exit(1); }
console.log("OK");
