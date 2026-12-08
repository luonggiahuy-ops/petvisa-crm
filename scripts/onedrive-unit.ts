import {
  OD_CHUNK, OD_MAX_BYTES, OD_SIMPLE_MAX, odAllowedName, odCanAccess, odCaseFolderPath,
  odChunks, odEncodePath, odRootPath, odSafeName, odUploadMode,
} from "../src/lib/onedrive-core.ts";
import { readFileSync } from "node:fs";

let fail = 0;
function check(name: string, got: unknown, want: unknown) {
  if (JSON.stringify(got) === JSON.stringify(want)) console.log("PASS  " + name);
  else { console.log("FAIL  " + name + " got=" + JSON.stringify(got) + " want=" + JSON.stringify(want)); fail++; }
}
const kase = { owner_sales_id: "u_s", owner_document_id: "u_d", owner_operation_id: "u_o", primary_owner_id: "u_p" };
check("Admin xem được", odCanAccess({ id: "x", role: "admin" }, kase), true);
check("Sales phụ trách", odCanAccess({ id: "u_s", role: "sales" }, kase), true);
check("Hồ sơ phụ trách", odCanAccess({ id: "u_d", role: "document_staff" }, kase), true);
check("Vận hành phụ trách", odCanAccess({ id: "u_o", role: "operation" }, kase), true);
check("Phụ trách chính", odCanAccess({ id: "u_p", role: "sales" }, kase), true);
check("Sales khác bị chặn", odCanAccess({ id: "u_other", role: "sales" }, kase), false);
check("Kế toán bị chặn", odCanAccess({ id: "u_k", role: "viewer" }, kase), false);
check("Đối tác bị chặn kể cả trùng id", odCanAccess({ id: "u_s", role: "viewer", user_kind: "partner" }, kase), false);
check("Ca không có người phụ trách", odCanAccess({ id: "u_s", role: "sales" }, {}), false);
check("Không có user", odCanAccess(null, kase), false);
check("Thư mục mặc định", odCaseFolderPath(undefined, "PV-2026-0001"), "Petvisa CRM/Ca/PV-2026-0001");
check("Thư mục thử", odCaseFolderPath("Petvisa CRM/_test", "PV-2026-0002"), "Petvisa CRM/_test/PV-2026-0002");
check("Gốc rỗng về mặc định", odRootPath(""), "Petvisa CRM/Ca");
check("Tên bỏ ký tự cấm", odSafeName('a:b*c?"d<e>|f/g\\h.pdf'), "a_b_c_d_e_f_g_h.pdf");
check("Tên bỏ dấu chấm cuối", odSafeName("ho so. "), "ho so");
check("Tên tiếng Việt giữ nguyên", odSafeName("Giấy khám bé Luna.pdf"), "Giấy khám bé Luna.pdf");
check("Mã hóa đường dẫn", odEncodePath("Petvisa CRM/_test/PV 1"), "Petvisa%20CRM/_test/PV%201");
check("Cho PDF", odAllowedName("a.PDF"), true);
check("Cho TXT", odAllowedName("a.txt"), true);
check("Chặn EXE", odAllowedName("a.exe"), false);
check("Chặn HTML", odAllowedName("a.html"), false);
check("Khúc là bội số 320 KiB", OD_CHUNK % (320 * 1024), 0);
check("Giới hạn 50 MB", OD_MAX_BYTES, 52428800);
check("≤4MB dùng PUT", odUploadMode(OD_SIMPLE_MAX), "simple");
check(">4MB dùng session", odUploadMode(OD_SIMPLE_MAX + 1), "session");
check(">50MB bị chặn", odUploadMode(OD_MAX_BYTES + 1), "too_large");
check("rỗng", odUploadMode(0), "empty");
const ch = odChunks(12 * 1024 * 1024);
check("12MB chia 3 khúc", ch.length, 3);
check("khúc cuối đúng", ch[2], [2 * OD_CHUNK, 12 * 1024 * 1024 - 1]);
const ui = readFileSync(new URL("../web/v26-onedrive.js", import.meta.url), "utf8");
check("UI: ẩn mục khi 403", /e\.status === 403/.test(ui), true);
check("UI: tải qua CRM", ui.includes("/files/") && ui.includes("/content") && ui.includes("downloadFile("), true);
check("UI: link OneDrive chỉ cho Admin", ui.includes("isAdmin() && f.web_url"), true);
const logic = readFileSync(new URL("../web/v20-logic.js", import.meta.url), "utf8");
check("Accordion: Tài liệu OneDrive vào nhóm Giấy tờ", logic.includes("Tài liệu OneDrive"), true);
const mig = readFileSync(new URL("../migrations/0027_case_onedrive.sql", import.meta.url), "utf8");
check("Migration chỉ thêm (không ALTER/DROP/DELETE/UPDATE)", /\b(ALTER|DROP|DELETE|UPDATE\s+\w+\s+SET)\b/i.test(mig), false);
console.log(fail ? `\n${fail} FAIL` : "\nTất cả PASS");
process.exit(fail ? 1 : 0);
