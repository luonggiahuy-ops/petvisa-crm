import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const ui = readFileSync(join(root, "web/v17-ui.js"), "utf8");
const sw = readFileSync(join(root, "web/sw.js"), "utf8");
let fail = 0;
function check(n, ok, d="") { if (ok) console.log("PASS", n); else { fail++; console.log("FAIL", n, d); } }
const fnStart = ui.indexOf("async function renderDashboardV17");
const fnEnd = ui.indexOf("\nfunction ", fnStart + 80);
const dash = ui.slice(fnStart, fnEnd > 0 ? fnEnd : undefined);
check("Tổng quan không còn nhảy sang #tickets", !dash.includes('href="#tickets"'));
check("Có tab / nút Quá hạn", dash.includes('data-dtab="overdue"') && dash.includes("overdueTasks"));
check("Có tab / nút Việc hôm nay không dùng #tickets", dash.includes('data-dtab="today"') && !dash.includes('href="#tickets"'));
check("Bảng việc có loại mốc / phản ánh / việc", ui.includes("function dashTaskKind") && ui.includes('t.kind === "ticket"') && ui.includes('t.kind === "task"'));
check("SW có tên cache dạng v25-N", /petvisa-crm-shell-v25-\d+"/.test(sw));
if (fail) process.exit(1);
console.log("All dash-overdue unit tests passed");
