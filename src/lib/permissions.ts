import { all } from "./db";
import type { AppUser } from "./types";

/** Các role có hàng trong ma trận quyền. "accountant" = cờ Kế toán (is_accountant). */
export const PERM_ROLES = ["admin", "sales", "document_staff", "operation", "viewer", "accountant"] as const;
export type PermRole = (typeof PERM_ROLES)[number];

export type PermDef = { key: string; group: string; label: string; defaults: PermRole[] };

/** Danh mục quyền (không gồm quyền chuyển giai đoạn — sinh từ workflow_transitions). */
export const PERMISSIONS: PermDef[] = [
  { key: "money.view", group: "Tiền", label: "Xem tiền: báo giá, cọc, còn lại, thanh toán", defaults: ["admin", "sales", "accountant"] },
  { key: "money.edit", group: "Tiền", label: "Sửa báo giá / cọc, ghi nhận thanh toán", defaults: ["admin", "sales", "accountant"] },
  { key: "records.edit", group: "Khách và hồ sơ", label: "Thêm / sửa khách, bé, mốc, bàn giao hồ sơ", defaults: ["admin", "sales", "document_staff", "operation"] },
  { key: "cases.create", group: "Khách và hồ sơ", label: "Mở hồ sơ mới", defaults: ["admin", "sales", "operation"] },
  { key: "cases.cancel", group: "Khách và hồ sơ", label: "Hủy hồ sơ", defaults: ["admin"] },
  { key: "tickets.view", group: "Phản ánh", label: "Xem phản ánh", defaults: ["admin", "sales", "document_staff", "operation", "accountant"] },
  { key: "tickets.edit", group: "Phản ánh", label: "Tạo / sửa mọi loại phản ánh", defaults: ["admin", "sales", "document_staff", "operation"] },
  { key: "tickets.edit_payment", group: "Phản ánh", label: "Tạo / sửa phản ánh loại Thanh toán", defaults: ["admin", "accountant"] },
  { key: "documents.upload", group: "Tài liệu", label: "Tải tệp / gắn link hồ sơ", defaults: ["admin", "sales", "document_staff", "operation"] },
  { key: "documents.delete", group: "Tài liệu", label: "Xóa tệp / link (xóa mềm)", defaults: ["admin", "document_staff"] },
  { key: "documents.review", group: "Tài liệu", label: "Duyệt tài liệu (đạt / không đạt)", defaults: ["admin", "document_staff"] },
  { key: "tally.review", group: "Tài liệu", label: "Xem và xử lý hồ sơ từ Tally", defaults: ["admin", "sales", "document_staff", "operation"] },
  { key: "commissions.view_own", group: "HH/CK", label: "Xem HH/CK của mình", defaults: ["admin", "sales", "operation", "accountant"] },
  { key: "commissions.view_all", group: "HH/CK", label: "Xem HH/CK của tất cả", defaults: ["admin", "accountant"] },
  { key: "commissions.clinic_ck", group: "HH/CK", label: "Xem CK phòng khám", defaults: ["admin", "accountant"] },
  { key: "commissions.manage", group: "HH/CK", label: "Duyệt / chi HH/CK, chốt CK phòng khám", defaults: ["admin", "accountant"] },
  { key: "users.manage", group: "Quản trị", label: "Thêm / sửa người dùng", defaults: ["admin"] },
  { key: "audit.view", group: "Quản trị", label: "Xem nhật ký audit", defaults: ["admin"] },
  { key: "settings.manage", group: "Quản trị", label: "Mẫu điểm đến, tỷ giá, cấu hình Tally, chính sách HH/CK", defaults: ["admin"] },
  { key: "rules.view", group: "Quy tắc và checklist", label: "Xem cảnh báo quy tắc điểm đến", defaults: ["admin", "sales", "document_staff", "operation", "viewer", "accountant"] },
  { key: "rules.manage", group: "Quy tắc và checklist", label: "Sửa quy tắc và checklist mẫu theo điểm đến", defaults: ["admin"] },
  { key: "checklist.edit", group: "Quy tắc và checklist", label: "Cập nhật checklist giấy tờ (thiếu / đã nhận)", defaults: ["admin", "sales", "document_staff", "operation"] },
  { key: "checklist.verify", group: "Quy tắc và checklist", label: "Đánh dấu giấy tờ đã kiểm tra / không áp dụng", defaults: ["admin", "document_staff"] },
  { key: "checklist.override", group: "Quy tắc và checklist", label: "Cho chuyển sang Bay khi checklist chưa đủ (ghi lý do)", defaults: ["admin"] },
  { key: "quotes.manage", group: "Báo giá và hợp đồng", label: "Lập / phát hành báo giá, tạo hợp đồng PDF", defaults: ["admin", "sales"] },
  { key: "templates.manage", group: "Báo giá và hợp đồng", label: "Sửa mẫu hợp đồng, thông tin công ty, từ cấm", defaults: ["admin"] },
  { key: "flights.view", group: "Chuyến bay", label: "Xem chặng bay, chỗ cho bé, vé máy bay ba mẹ", defaults: ["admin", "sales", "document_staff", "operation", "viewer", "accountant"] },
  { key: "flights.edit", group: "Chuyến bay", label: "Thêm / sửa chặng bay, chỗ cho bé, vé máy bay ba mẹ", defaults: ["admin", "sales", "operation"] },
  { key: "passports.view", group: "Hộ chiếu", label: "Xem số hộ chiếu đầy đủ và ảnh trang hộ chiếu", defaults: ["admin", "sales", "document_staff", "operation", "accountant"] },
  { key: "passports.edit", group: "Hộ chiếu", label: "Thêm / sửa hộ chiếu ba mẹ và người đi cùng", defaults: ["admin", "sales", "document_staff", "operation"] },
  { key: "portal.manage", group: "Cổng tra cứu", label: "Tạo / thu hồi link tra cứu cho ba mẹ", defaults: ["admin", "sales"] },
  { key: "notifications.manage", group: "Nhắc việc", label: "Cài đặt nhắc việc, chạy nhắc việc thủ công", defaults: ["admin"] },
  { key: "costs.view", group: "Thu chi", label: "Xem chi phí và lãi gộp từng hồ sơ", defaults: ["admin", "sales", "accountant"] },
  { key: "costs.edit", group: "Thu chi", label: "Thêm chi phí, tạo đề nghị thanh toán / hoàn ứng", defaults: ["admin", "sales", "accountant"] },
  { key: "costs.approve", group: "Thu chi", label: "Duyệt đề nghị, đánh dấu đã chi / đã hoàn ứng", defaults: ["admin", "accountant"] },
  { key: "finance.reports", group: "Thu chi", label: "Báo cáo doanh thu, chi phí, lãi gộp toàn công ty; xuất CSV", defaults: ["admin", "accountant"] },
  { key: "surveys.view", group: "Khảo sát", label: "Xem khảo sát và phản hồi của ba mẹ", defaults: ["admin", "sales", "document_staff", "operation", "accountant"] },
  { key: "surveys.manage", group: "Khảo sát", label: "Tạo link khảo sát, ghi nhận đã gửi, báo khách đã đánh giá Google", defaults: ["admin", "sales", "operation"] },
  { key: "surveys.verify_review", group: "Khảo sát", label: "Xác minh đánh giá Google (tính thưởng HH/CK)", defaults: ["admin"] },
  { key: "backups.manage", group: "Quản trị", label: "Sao lưu dữ liệu: xem, tải, chạy ngay, xóa", defaults: ["admin"] },
];

/** Đối tác bên ngoài không bao giờ có các quyền này, dù ma trận viewer bật. */
const PARTNER_FORBIDDEN_PREFIXES = ["money.", "tickets.", "commissions.", "users.", "audit.", "settings.", "tally.", "workflow.", "cases.", "documents.delete", "documents.review", "rules.", "checklist.", "quotes.", "templates.", "flights.", "portal.", "notifications.", "costs.", "finance.", "surveys.", "backups."];

export const SYSTEM_USER_ID = "usr_system";

export function permRolesFor(user: Pick<AppUser, "role" | "base_role">): PermRole[] {
  const roles = new Set<PermRole>([user.role as PermRole]);
  if (user.role === "accountant" && user.base_role && user.base_role !== "viewer") roles.add(user.base_role as PermRole);
  return [...roles];
}

/** Đọc quyền hiệu lực cho user (một lần mỗi request, gắn vào user.permissions). */
export async function loadPermissions(db: D1Database, user: AppUser): Promise<string[]> {
  if (user.role === "admin") {
    const wf = await all<{ id: string }>(db, "SELECT id FROM workflow_transitions");
    return [...PERMISSIONS.map((p) => p.key), ...wf.map((w) => `workflow.${w.id}`), "permissions.manage"];
  }
  const roles = permRolesFor(user);
  let rows: { role: string; permission: string; allowed: number }[] = [];
  try {
    rows = await all(db, `SELECT role, permission, allowed FROM role_permissions WHERE role IN (${roles.map(() => "?").join(",")})`, ...roles);
  } catch {
    rows = [];
  }
  const granted = new Set<string>();
  const seen = new Map<string, boolean>();
  for (const r of rows) {
    const key = `${r.role}|${r.permission}`;
    seen.set(key, Number(r.allowed) === 1);
    if (Number(r.allowed) === 1) granted.add(r.permission);
  }
  // Quyền mới chưa có hàng trong D1: dùng mặc định trong code.
  for (const def of PERMISSIONS) {
    for (const role of roles) {
      if (!seen.has(`${role}|${def.key}`) && def.defaults.includes(role)) granted.add(def.key);
    }
  }
  let list = [...granted];
  if (user.user_kind === "partner") {
    list = list.filter((p) => !PARTNER_FORBIDDEN_PREFIXES.some((x) => p.startsWith(x)));
  }
  return list.sort();
}

export function hasPerm(user: AppUser | null | undefined, key: string): boolean {
  if (!user) return false;
  if (user.role === "admin") return true;
  return Array.isArray(user.permissions) && user.permissions.includes(key);
}

export function permError(message = "Không đủ quyền để thực hiện thao tác này"): Error {
  const err = new Error(message);
  (err as Error & { status: number }).status = 403;
  return err;
}

export function assertPerm(user: AppUser, key: string, message?: string): void {
  if (!hasPerm(user, key)) throw permError(message);
}
