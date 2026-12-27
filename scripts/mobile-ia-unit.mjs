import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(join(root, "web/index.html"), "utf8");
const v16 = readFileSync(join(root, "web/v16.js"), "utf8");
const cases = readFileSync(join(root, "web/v18-cases.js"), "utf8");
const sw = readFileSync(join(root, "web/sw.js"), "utf8");
const due = readFileSync(join(root, "src/lib/due-work.ts"), "utf8");
const nav = html.slice(html.indexOf('id="bottomNav"'), html.indexOf("</nav>", html.indexOf('id="bottomNav"')));
let fail = 0;
function check(n, ok, d="") { if (ok) console.log("PASS", n); else { fail++; console.log("FAIL", n, d); } }
/* v1.94: mục Việc (mở lại Hôm nay · Của tôi) thay bằng Chat; link #mywork cũ vẫn vào được (kiểm ở staff-ux-unit). */
check("Thanh dưới có Hôm nay, Ca, Khách, Chat, Thêm", /#today/.test(nav) && nav.indexOf("#today") < nav.indexOf("#cases") && /#cases/.test(nav) && /#customers/.test(nav) && /id="btnChatNav"/.test(nav) && /data-chat-nav/.test(nav) && nav.indexOf("#customers") < nav.indexOf("btnChatNav") && nav.indexOf("btnChatNav") < nav.indexOf("btnMoreBottom") && /btnMoreBottom/.test(nav));
check("Thanh dưới không còn mục Việc trùng Hôm nay", !/#mywork/.test(nav));
check("Thanh dưới không còn Việc/Lịch hay Giấy tờ", !/Việc\/Lịch/.test(nav) && !/#docs/.test(nav) && !/#tickets/.test(nav) && !/#calendar/.test(nav));
check("Đúng 5 mục (3 link + Chat + Thêm)", (nav.match(/<a /g) || []).length === 3 && (nav.match(/<button /g) || []).length === 2 && /btnMoreBottom/.test(nav));
const chat = readFileSync(join(root, "web/v40-chat.js"), "utf8");
const chatCss = readFileSync(join(root, "web/v40-chat.css"), "utf8");
const side = readFileSync(join(root, "web/v17-ui.js"), "utf8");
check("Chat mở từ mọi nút data-chat-nav (lắng nghe chung)", /closest\("\[data-chat-nav\]"\)/.test(chat) && chat.includes("function paintNav"));
check("Số tin chưa đọc hiện trên nút Chat", chat.includes(".pv-chat-badge") && /setBadge[\s\S]*paintNav\(\)/.test(chat));
check("Không còn nút chat nổi", /\.pvc-fab \{ display: none !important; \}/.test(chatCss));
check("Thanh bên máy tính: Chat thay Việc của tôi", side.includes("data-chat-nav") && !side.includes('link("mywork", "mywork"'));
check("Thêm có nhóm và Lịch, không có Thông báo", /MORE_GROUPS/.test(v16) && v16.includes('["calendar", "Lịch"') && !v16.includes('["notifications"'));
check("Sales thấy Danh mục / Quy tắc", v16.includes("Danh mục / Quy tắc"));
check("Thẻ Ca gọn: không mã hồ sơ trên card", cases.includes("function cardPrimary") && !/pv18-sub.*case_number/.test(cases.slice(cases.indexOf("function cardHtml"), cases.indexOf("function filterSheetHtml") || cases.length)));
check("Có swipe và nút Lọc sheet", /pv18-swipe/.test(cases) && /pv18FilterSheet/.test(cases));
check("due-work dùng số việc, hạn < hôm nay", due.includes("Số đếm là số việc") && due.includes("UNION ALL") && due.includes("d < ?"));
check("SW có tên cache dạng v25-N và v23.css", /petvisa-crm-shell-v25-\d+"/.test(sw) && sw.includes("/v23.css") && sw.includes("/v23.js"));
check("FAB là Thêm mới", html.includes('aria-label="Thêm mới"') && html.includes("M5 12h14"));
/* v1.96: nút + dựng danh sách ở một chỗ, 4 mục chính theo thói quen, còn lại trong "Khác" */
const files = Object.fromEntries(["v18-files.js", "v30-work.js", "v41-share.js", "v51-staff-ux.js"].map((f) => [f, readFileSync(join(root, "web/" + f), "utf8")]));
const qa = side.slice(side.indexOf("function quickAddItems"), side.indexOf("function quickAddItems") + 1400);
const order = ['"log"', '"todo"', '"khach"', '"pvs"'].map((k) => qa.indexOf(k));
check("Nút +: 4 mục chính theo thứ tự Ghi Zalo, Thêm việc, Thêm khách, Tải giấy tờ", order.every((i, n) => i > 0 && (n === 0 || i > order[n - 1])) && qa.indexOf("more.push") > order[3]);
check("Nút +: phản ánh, lịch hẹn, tải tệp nằm trong Khác", /more\.push\(\["viec"/.test(qa) && /more\.push\(\["lich"/.test(qa) && /more\.push\(\["file"/.test(qa));
check("Nút +: các lớp sau không tự chèn mục nữa", Object.values(files).every((t) => !/sheet\.(insertBefore|appendChild|insertAdjacentHTML)\([^)]*(sheet-item|btn|itemHtml)/.test(t)) && !files["v30-work.js"].includes("addTodoQuickButtons") && !files["v51-staff-ux.js"].includes("injectQuickItems") && !files["v41-share.js"].includes("hookQuickSheet"));
check("runQuickAdd gọi đúng hàm cho todo / pvs / log", side.includes('kind === "todo"') && side.includes('kind === "pvs"') && side.includes('kind === "log"'));
/* v1.98: danh sách Ca: nhân viên mở "Của tôi", không còn tab Hôm nay / Quá hạn (đã ở màn Hôm nay); Admin giữ đủ */
{
  const a = cases.indexOf("  function caseAdmin()"), b = cases.indexOf("  function viewParams");
  const run = (adm, par) => new Function("pvIsAdmin", "isPartner", cases.slice(a, b) + ";return [defaultView(), viewDefs().map((v) => v[0])];")(() => adm, () => par);
  const [dStaff, vStaff] = run(false, false);
  const [dAdmin, vAdmin] = run(true, false);
  check("Ca: nhân viên mặc định Của tôi, không có Hôm nay / Quá hạn", dStaff === "mine" && vStaff[0] === "mine" && !vStaff.includes("today") && !vStaff.includes("overdue") && vStaff.includes("all"));
  check("Ca: Admin mặc định Tất cả, giữ Hôm nay / Quá hạn / Chưa giao", dAdmin === "all" && ["today", "overdue", "unassigned"].every((k) => vAdmin.includes(k)));
}
/* v1.99: Kho tệp có trong menu Thêm, thanh bên, trang và bộ nhớ đệm */
{
  const filesJs = readFileSync(join(root, "web/v53-files.js"), "utf8");
  check("Kho tệp: có mục trong Thêm và thanh bên", v16.includes('["files", "Kho tệp"') && side.includes('link("files", "files"'));
  check("Kho tệp: có trang, tệp JS / CSS và nằm trong cache", html.includes('id="view-files"') && html.includes("/v53-files.js") && html.includes("/v53-files.css") && sw.includes('"/v53-files.js"') && sw.includes('"/v53-files.css"'));
  check("Kho tệp: xoá nhiều có hộp xác nhận và dùng API xoá mềm", filesJs.includes("pvConfirm") && filesJs.includes("/api/attachments/bulk-delete") && filesJs.includes('can("documents.delete")'));
}
if (fail) process.exit(1);
console.log("All mobile-ia unit tests passed");
