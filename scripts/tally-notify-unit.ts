import {
  tallyNewCustomerCopy,
  tallyNewCustomerDedupe,
  notificationUrl,
  TALLY_NEW_CUSTOMER_KIND,
} from "../src/lib/notify-core.ts";
import { readFileSync } from "node:fs";

let fail = 0;
function check(name: string, got: unknown, want: unknown) {
  if (JSON.stringify(got) === JSON.stringify(want)) console.log("PASS  " + name);
  else { console.log("FAIL  " + name + " got=" + JSON.stringify(got) + " want=" + JSON.stringify(want)); fail++; }
}

check("loại thông báo", TALLY_NEW_CUSTOMER_KIND, "tally_new_customer");
check("dedupe theo bài nộp", tallyNewCustomerDedupe("tly_abc"), "tally_new_customer:tly_abc");
const copy = tallyNewCustomerCopy("Nguyễn Văn A", "0901234567");
check("tiêu đề có tên", copy.title, "Khách mới: Nguyễn Văn A");
check("nội dung có SĐT và Form Tally", copy.body, "SĐT: 0901234567. Nguồn: Form Tally");
check("thiếu SĐT", tallyNewCustomerCopy("Bé Luna", "").body, "SĐT: chưa có. Nguồn: Form Tally");
check("link mở khách", notificationUrl({ customerId: "cus_1" }), "/#customers?open=cus_1");
check("link ticket ưu tiên hơn khách", notificationUrl({ customerId: "cus_1", ticketId: "tk_1" }), "/#tickets?ticket=tk_1");
check("link ca ưu tiên hơn khách (việc tạo từ ca)", notificationUrl({ customerId: "cus_1", caseId: "case_1" }), "/#cases?open=case_1");
check("link ca khi không có khách", notificationUrl({ caseId: "cs_1" }), "/#cases?open=cs_1");

const ui = readFileSync(new URL("../web/v17-ui.js", import.meta.url), "utf8");
const dv = /function defaultView\(\) \{[^}]*\? "customers" : "today";\s*\}/.test(ui);
check("defaultView là Hôm nay (đối tác vào Khách)", dv, true);
const app = readFileSync(new URL("../web/app.js", import.meta.url), "utf8");
check("go() tách hash trước dấu ?", app.includes("function hashView()"), true);
const ops = readFileSync(new URL("../web/v19-ops.js", import.meta.url), "utf8");
check("UI: nút Mở khách", ops.includes("Mở khách") && ops.includes("tally_new_customer"), true);
check("UI: openNotification mở khách", ops.includes("openCustomer(ds.customer)"), true);
const wh = readFileSync(new URL("../src/routes/tally.ts", import.meta.url), "utf8");
check("Webhook gọi thông báo khi tạo khách mới", wh.includes("notifyNewTallyCustomer"), true);
const proc = readFileSync(new URL("../src/lib/tally.ts", import.meta.url), "utf8");
check("Hook nằm ngay sau khi tạo khách", proc.includes("onNewCustomer") && proc.includes("customer_match = \"created\""), true);
const sw = readFileSync(new URL("../web/sw.js", import.meta.url), "utf8");
check("SW có tên cache dạng v25-N", /petvisa-crm-shell-v25-\d+"/.test(sw), true);
check("SW cache có home-boot.js", sw.includes("/home-boot.js"), true);
const mig = readFileSync(new URL("../migrations/0028_tally_new_customer_notify.sql", import.meta.url), "utf8");
check("Migration chỉ thêm (không DROP/DELETE/UPDATE)", /\b(DROP|DELETE|UPDATE\s+\w+\s+SET)\b/i.test(mig), false);
check("Migration thêm customer_id", mig.includes("ADD COLUMN customer_id"), true);

console.log(fail ? `\n${fail} FAIL` : "\nTất cả PASS");
process.exit(fail ? 1 : 0);
