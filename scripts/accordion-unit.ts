import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const ctx: Record<string, unknown> = { console };
createContext(ctx);
runInContext(readFileSync(join(root, "web/v20-logic.js"), "utf8"), ctx);
const L = ctx.PvAccLogic as {
  KEYS: string[];
  TITLES: Record<string, string>;
  headingBucket: (t: string) => string | null;
  defaults: (stage: string) => Record<string, boolean>;
  storageKey: (id: string) => string;
  normalizeState: (raw: unknown, fb: Record<string, boolean>) => Record<string, boolean>;
  isIsoDate: (v: unknown) => boolean;
  isExistingEventClick: (t: { closest: (s: string) => unknown } | null) => boolean;
};

let fail = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) console.log("PASS  " + name);
  else { console.log("FAIL  " + name + (detail ? " " + detail : "")); fail++; }
}

check("đủ 5 mục theo đúng thứ tự", L.KEYS.join(",") === "info,money,docs,ms,notes");
check("tiêu đề thông tin đơn", L.TITLES.info === "Thông tin đơn");
check("tiêu đề báo giá", L.TITLES.money === "Báo giá và thanh toán");
check("tiêu đề giấy tờ", L.TITLES.docs === "Giấy tờ");
check("tiêu đề mốc", L.TITLES.ms === "Mốc thời gian");
check("tiêu đề ghi chú", L.TITLES.notes === "Ghi chú và khác");

check("h3 báo giá → money", L.headingBucket("Báo giá và thanh toán (tổng tính bằng VND)") === "money");
check("h3 thu chi → money", L.headingBucket("Thu chi của hồ sơ (VND)") === "money");
check("h3 lịch sử báo giá → money", L.headingBucket("Lịch sử báo giá / cọc") === "money");
check("h3 checklist → docs", L.headingBucket("Checklist giấy tờ theo điểm đến 3/8 đã kiểm tra") === "docs");
check("h3 điều kiện → docs", L.headingBucket("Điều kiện nhập cảnh") === "docs");
check("h3 hồ sơ gốc → docs", L.headingBucket("Hồ sơ gốc đang ở đâu") === "docs");
check("h3 tệp → docs", L.headingBucket("Tệp và link hồ sơ") === "docs");
check("h3 mốc → ms", L.headingBucket("Mốc thời gian") === "ms");
check("h3 chặng bay → notes", L.headingBucket("Chặng bay, chỗ cho bé và vé máy bay ba mẹ") === "notes");
check("h3 link tra cứu → notes", L.headingBucket("Link tra cứu cho ba mẹ") === "notes");
check("h3 phản ánh → notes", L.headingBucket("Phản ánh") === "notes");
check("h3 lịch sử giai đoạn → notes", L.headingBucket("Lịch sử giai đoạn") === "notes");
check("h3 lạ không xếp nhầm", L.headingBucket("Bước tiếp theo") === null);

const lead = L.defaults("lead");
check("mặc định lead: mở thông tin + báo giá", lead.info === true && lead.money === true && lead.docs === false && lead.ms === false && lead.notes === false);
const docs = L.defaults("documents");
check("mặc định hồ sơ: mở thông tin + giấy tờ", docs.info === true && docs.docs === true && docs.money === false);
check("mặc định operation: mở giấy tờ", L.defaults("operation").docs === true && L.defaults("operation").money === false);
check("mặc định bay: mở giấy tờ", L.defaults("flight").docs === true);
check("mặc định hoàn tất: mở báo giá", L.defaults("complete").money === true && L.defaults("complete").docs === false);

const saved = L.normalizeState({ info: false, ms: true }, L.defaults("lead"));
check("nhớ trạng thái đã lưu, bổ sung mục thiếu", saved.info === false && saved.ms === true && saved.money === true && saved.docs === false && saved.notes === false);
check("dữ liệu lưu hỏng thì dùng mặc định", L.normalizeState(null, lead).info === true && L.normalizeState("x" as unknown as object, lead).money === true);
check("khóa localStorage theo nhân viên", L.storageKey("usr_1") === "petvisa-case-acc-v1:usr_1");

check("ngày ISO hợp lệ", L.isIsoDate("2026-12-15") === true);
check("ngày không hợp lệ", L.isIsoDate("15/12") === false && L.isIsoDate("") === false && L.isIsoDate(undefined) === false);

function closest(sel: string, hit: string[]) {
  return { closest: (s: string) => (s.split(",").some((p) => hit.includes(p.trim())) ? {} : null) };
}
check("bấm vào sự kiện sẵn có thì không mở form", L.isExistingEventClick(closest(".ev", [".ev"])));
check("bấm vào link ca thì không mở form", L.isExistingEventClick(closest("a", ["a"])));
check("bấm nền ô ngày thì mở form", L.isExistingEventClick(closest(".ev", [])) === false);
check("không có target thì không coi là sự kiện", L.isExistingEventClick(null) === false);

if (fail) { console.log("Result: failed " + fail); process.exit(1); }
console.log("Result: passed");
