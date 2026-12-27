import {
  collapseList,
  handoverNeeded,
  handoverNotifyCopy,
  isForwardStage,
  missingFieldsForStage,
  pickDefaultStaff,
  stuckReasons,
  todayLayout,
} from "../src/lib/staff-ux-batch2.ts";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const ctx: Record<string, unknown> = { console };
createContext(ctx);
runInContext(readFileSync(join(root, "web/v52-staff-ux-core.js"), "utf8"), ctx);
const Ux = ctx.PvStaffUx2 as {
  missingFieldsForStage: typeof missingFieldsForStage;
  stuckReasons: typeof stuckReasons;
  todayLayout: typeof todayLayout;
  caseIsUnassigned: (c: Record<string, unknown>) => boolean;
  collapseList: typeof collapseList;
  todayOrder: (role: string) => string[];
  agendaSkipsFlights: (role: string) => boolean;
  nowCount: (d: Record<string, unknown[]>) => number;
  caseDefaultTab: (x: Record<string, unknown>) => string;
};

let fail = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) console.log("PASS  " + name);
  else {
    console.log("FAIL  " + name + (detail ? " " + detail : ""));
    fail++;
  }
}

check("tiến Tư vấn -> Đã cọc", isForwardStage("consult_quote", "deposit"));
check("lùi không phải tiến", !isForwardStage("deposit", "consult_quote"));

const missDep = missingFieldsForStage("deposit", { travel_date: "", origin_airport: "SGN", destination_airport: "", pet_travel_mode: "tbd" }, [
  { id: "p1", name: "Milo", microchip_number: "", weight_kg: null },
]);
check("Đã cọc nhắc ngày bay, sân bay đến, cách bay, chip, cân", missDep.map((x) => x.key).join(",") === "travel_date,destination_airport,pet_travel_mode,microchip_number,weight_kg");

const missLead = missingFieldsForStage("consult_quote", {}, []);
check("sang Tư vấn chưa nhắc trường bay", missLead.length === 0);

const filled = missingFieldsForStage("operation", {
  travel_date: "2027-01-20", origin_airport: "SGN", destination_airport: "NRT", pet_travel_mode: "petc",
}, [{ id: "p1", name: "Milo", microchip_number: "9001", weight_kg: 4.2 }]);
check("đủ trường thì không nhắc", filled.length === 0);

const noNext = stuckReasons({ has_open_todo: false, has_upcoming_milestone: false, last_touch_day: "2026-12-19", today: "2026-12-20" });
check("không việc + không mốc = chưa có bước tiếp theo", noNext.length === 1 && noNext[0].code === "no_next");
const silent = stuckReasons({ has_open_todo: true, has_upcoming_milestone: true, last_touch_day: "2026-12-10", today: "2026-12-20" });
check("im lặng hơn 7 ngày", silent.length === 1 && silent[0].label === "Im lặng 10 ngày");
const fresh = stuckReasons({ has_open_todo: true, has_upcoming_milestone: false, last_touch_day: "2026-12-18", today: "2026-12-20" });
check("còn việc và mới đụng thì không đứng", fresh.length === 0);
const both = stuckReasons({ has_open_todo: false, has_upcoming_milestone: false, last_touch_day: "2026-12-01", today: "2026-12-20" });
check("vừa thiếu bước vừa im lặng", both.length === 2);

check("một nhân viên Giấy tờ thì chọn sẵn", pickDefaultStaff([{ id: "usr_docs", role: "document_staff" }], "document_staff") === "usr_docs");
check("hai nhân viên thì không chọn sẵn", pickDefaultStaff([{ id: "a", role: "operation" }, { id: "b", role: "operation" }], "operation") === null);
check("Đã cọc thiếu Vận hành thì cần bàn giao", handoverNeeded("deposit", { owner_document_id: "d", owner_operation_id: "" }));
check("đã giao đủ thì không hỏi bàn giao", !handoverNeeded("deposit", { owner_document_id: "d", owner_operation_id: "o" }));
check("không hỏi bàn giao khi sang Giấy tờ", !handoverNeeded("documents", { owner_document_id: "", owner_operation_id: "" }));

const copy = handoverNotifyCopy({ caseNumber: "PV-1", petName: "Milo", customerName: "An", missing: ["Ngày bay", "Số chip · Milo"], role: "document" });
check("thông báo bàn giao nêu chỗ còn thiếu", copy.body.includes("Ngày bay") && copy.title.includes("Đã cọc"));

check("Giấy tờ thấy hàng chờ giấy tờ trước", todayLayout("document_staff").prominent[0] === "docs_queue");
check("Vận hành thấy chuyến 14 ngày trước", todayLayout("operation").prominent[0] === "ops_flights");
check("Sales thấy việc hôm nay và ca đứng", todayLayout("sales").prominent.includes("stuck") && todayLayout("sales").prominent[0] === "due");

const cut = collapseList([1, 2, 3, 4, 5, 6, 7], 5, false);
check("ca đứng mặc định 5 dòng + Xem thêm", cut.shown.length === 5 && cut.hidden === 2 && cut.canToggle);

check("JS: ca đã có chủ thì không coi là chưa giao", !Ux.caseIsUnassigned({ primary_owner_id: "usr_sales" }));
check("JS: ca trống chủ mới là chưa giao", Ux.caseIsUnassigned({}));
check("JS layout Vận hành", Ux.todayLayout("operation").prominent[0] === "ops_flights");
check("Hôm nay Sales: Cần làm ngay đứng đầu", Ux.todayOrder("sales")[0] === "now");
check("Hôm nay Admin: Chờ giao đứng đầu, rồi Cần làm ngay", Ux.todayOrder("admin")[0] === "assign" && Ux.todayOrder("admin")[1] === "now");
check("Hôm nay: chỉ Admin có khối Chờ giao", ["sales", "document_staff", "operation", ""].every((r) => Ux.todayOrder(r).indexOf("assign") < 0));
check("Hôm nay Giấy tờ: hàng chờ giấy tờ trước Cần làm ngay", Ux.todayOrder("document_staff").indexOf("docs_queue") < Ux.todayOrder("document_staff").indexOf("now"));
check("Hôm nay Vận hành: chuyến bay trước Cần làm ngay", Ux.todayOrder("operation")[0] === "ops_flights");
check("Hôm nay: lịch sắp tới và chỉ số luôn ở cuối", ["sales", "admin", "document_staff", "operation", ""].every((r) => { const o = Ux.todayOrder(r); return o[o.length - 1] === "overview" && o[o.length - 2] === "agenda"; }));
check("Hôm nay: mỗi vai trò thấy ca đứng đúng 1 lần", ["sales", "document_staff", "operation"].every((r) => Ux.todayOrder(r).filter((k) => k === "stuck").length === 1));
check("Vận hành: lịch sắp tới bỏ chuyến bay (đã có khối riêng)", Ux.agendaSkipsFlights("operation") && !Ux.agendaSkipsFlights("sales"));
check("Cần làm ngay đếm khách mới + quá hạn + hôm nay", Ux.nowCount({ leads: [1, 2], overdue: [1], due_today: [1, 2, 3] }) === 6 && Ux.nowCount({}) === 0);
const tab = Ux.caseDefaultTab;
check("Trang ca: đang tư vấn mở tab Tiền", tab({ stage: "consult_quote" }) === "money" && tab({ stage: "lead" }) === "money");
check("Trang ca: Đã cọc / Giấy tờ mở tab Giấy tờ", tab({ stage: "deposit" }) === "docs" && tab({ stage: "documents" }) === "docs");
check("Trang ca: Vận hành / Chờ bay mở tab Bay", tab({ stage: "operation" }) === "flight" && tab({ stage: "flight" }) === "flight");
check("Trang ca: Hoàn tất mở tab Mốc", tab({ stage: "complete" }) === "ms");
check("Trang ca: phản ánh đang mở thắng giai đoạn", tab({ stage: "consult_quote", open_tickets: 1, late_milestones: 2 }) === "tickets");
check("Trang ca: mốc trễ thắng giai đoạn", tab({ stage: "documents", late_milestones: 1 }) === "ms");
check("Trang ca: tab muốn mở không có thì về Giấy tờ", tab({ stage: "operation", avail: ["ms", "info", "docs"] }) === "docs");
check("Trang ca: không có Giấy tờ thì tab đầu", tab({ stage: "x", avail: ["info", "money"] }) === "info");
check("JS thiếu trường Đã cọc", Ux.missingFieldsForStage("deposit", {}, [{ id: "p", name: "Luna" }]).length >= 4);

if (fail) {
  console.log(`\n${fail} failed`);
  process.exit(1);
}
console.log("\nAll staff UX batch 2 unit checks passed");
