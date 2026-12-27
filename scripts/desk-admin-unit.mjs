/** Kiểm tra nút Quản trị gọn trên thanh bên máy tính, menu Thêm điện thoại giữ nguyên. */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let fail = 0;
function check(name, ok, detail = "") {
  if (ok) console.log("PASS ", name);
  else { fail += 1; console.log("FAIL ", name, detail); }
}

const ui = readFileSync(join(root, "web/v17-ui.js"), "utf8");
const css = readFileSync(join(root, "web/v17-ui.css"), "utf8");
const v16 = readFileSync(join(root, "web/v16.js"), "utf8");
const app = readFileSync(join(root, "web/app.js"), "utf8");
const sw = readFileSync(join(root, "web/sw.js"), "utf8");

check("deskAdminItems loc qua ADMIN_TABS", /function deskAdminItems\(/.test(ui) && ui.includes("ADMIN_TABS"));
check("nut Quan tri gon btnSideAdmin", ui.includes('id="btnSideAdmin"') && ui.includes("side-admin-menu"));
check("khong con luoi 2 cot day du 14 muc", !ui.includes("side-admin-links") && !/side-group"><h3>Cài đặt<\/h3>/.test(ui));
check("popover mo len tren nut, 1 cot", /side-admin-menu[\s\S]{0,400}bottom:\s*calc\(100%/.test(css) && !/side-admin-links[\s\S]{0,80}grid-template-columns:\s*1fr 1fr/.test(css));
check("dong khi bam ra ngoai va Escape", ui.includes('e.key === "Escape"') && ui.includes('if (!e.target.closest(".side-admin")) closeDeskAdmin()'));
check("sidebar chinh van cuon", /side-main[\s\S]{0,180}overflow:\s*auto/.test(css));
check("menu Them co mot muc Quan tri, template nam trong do", /\[\"admin\", \"Quản trị\"/.test(v16) && !/\[\"doctpl\", \"Template checklist\"/.test(v16));
check("ADMIN_TABS van co users, backups, doctpl", /\[\"users\", \"Người dùng\"/.test(app) && /\[\"backups\", \"Sao lưu\"/.test(app) && /\[\"doctpl\", \"Template checklist\"/.test(app));
check("SW có tên cache dạng v25-N", /petvisa-crm-shell-v25-\d+"/.test(sw));
check("co toggleDeskAdmin / closeDeskAdmin", /function toggleDeskAdmin/.test(ui) && /function closeDeskAdmin/.test(ui));

function filterTabs(isAdm, canKeys, partner = false) {
  const can = (k) => isAdm || canKeys.includes(k);
  const isAdmin = () => isAdm;
  const isPartner = () => partner;
  const tabs = [
    ["perms", "Phân quyền", () => isAdmin()],
    ["users", "Người dùng", () => can("users.manage")],
    ["doctpl", "Template checklist", () => isAdmin()],
    ["backups", "Sao lưu", () => can("backups.manage")],
    ["rules", "Quy tắc điểm đến", () => can("rules.view") && !isPartner()],
  ];
  return tabs.filter(([, , ok]) => ok()).map((x) => x[0]);
}
check("Admin thay du phan quyen, template, sao luu", JSON.stringify(filterTabs(true, [])) === JSON.stringify(["perms","users","doctpl","backups","rules"]));
check("Sales khong quyen quan tri: khong co muc", filterTabs(false, []).length === 0);
check("Nhan vien chi rules.view: chi thay quy tac", JSON.stringify(filterTabs(false, ["rules.view"])) === JSON.stringify(["rules"]));
check("Doi tac khong thay muc quan tri", filterTabs(false, ["rules.view"], true).length === 0);

if (fail) { console.log(`\n${fail} failed`); process.exit(1); }
console.log("\nAll desk-admin unit tests passed");
