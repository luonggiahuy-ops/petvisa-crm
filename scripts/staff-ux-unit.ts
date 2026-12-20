import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const ctx: Record<string, unknown> = { console, URLSearchParams };
createContext(ctx);
runInContext(readFileSync(join(root, "web/v51-staff-ux-core.js"), "utf8"), ctx);
const Ux = ctx.PvStaffUx as {
  groupByCase: (items: Record<string, unknown>[]) => { key: string; items: Record<string, unknown>[] }[];
  collapseGroups: (groups: unknown[], limit: number, expanded: boolean) => { shown: unknown[]; hidden: number; canToggle: boolean };
  followUpDue: (kind: string, custom: string, today: string) => string | null;
  followUpTitle: (channel: string, name: string) => string;
  myworkRedirectHash: () => string;
  OVERDUE_LIMIT: number;
};

let fail = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) console.log("PASS  " + name);
  else {
    console.log("FAIL  " + name + (detail ? " " + detail : ""));
    fail++;
  }
}

const items = [
  { id: "1", kind: "todo", case_id: "case_a", customer_id: "cus_a" },
  { id: "2", kind: "todo", case_id: "case_a", customer_id: "cus_a" },
  { id: "3", kind: "milestone", case_id: "case_b", customer_id: "cus_b" },
  { id: "4", kind: "todo", customer_id: "cus_c" },
  { id: "5", kind: "todo" },
];
const groups = Ux.groupByCase(items);
check("gom 2 việc cùng ca thành 1 nhóm", groups.length === 4 && groups[0].items.length === 2);
check("việc không gắn ca gom theo khách", groups[2].key === "u:cus_c");
check("mục lẻ không gắn ca/khách đứng riêng", groups[3].key.startsWith("x:"));

const many = Array.from({ length: 7 }, (_, i) => ({ key: "g" + i, items: [{ id: String(i) }] }));
const cut = Ux.collapseGroups(many, Ux.OVERDUE_LIMIT, false);
check("quá hạn mặc định hiện 5 nhóm", cut.shown.length === 5 && cut.hidden === 2 && cut.canToggle);
const open = Ux.collapseGroups(many, Ux.OVERDUE_LIMIT, true);
check("Xem thêm mở hết nhóm quá hạn", open.shown.length === 7 && open.hidden === 0);
const few = Ux.collapseGroups(many.slice(0, 3), 5, false);
check("ít hơn 5 nhóm thì không hiện Xem thêm", few.shown.length === 3 && !few.canToggle);

check("Mai = hôm nay + 1", Ux.followUpDue("1", "", "2026-12-20") === "2026-12-21");
check("3 ngày", Ux.followUpDue("3", "", "2026-12-20") === "2026-12-23");
check("1 tuần", Ux.followUpDue("7", "", "2026-12-20") === "2026-12-27");
check("Không hẹn", Ux.followUpDue("none", "", "2026-12-20") === null);
check("ngày khác hợp lệ", Ux.followUpDue("custom", "2026-12-25", "2026-12-20") === "2026-12-25");
check("ngày khác thiếu thì bỏ", Ux.followUpDue("custom", "", "2026-12-20") === null);
check("tiêu đề theo dõi Zalo", Ux.followUpTitle("zalo", "Nguyễn Thị An").includes("Zalo") && Ux.followUpTitle("zalo", "Nguyễn Thị An").includes("Nguyễn Thị An"));
check("bookmark Việc chuyển sang Hôm nay Của tôi", Ux.myworkRedirectHash() === "#today?scope=me&from=work");

if (fail) {
  console.log(`\n${fail} failed`);
  process.exit(1);
}
console.log("\nAll staff UX unit checks passed");
