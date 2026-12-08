/** v1.17: giao người phụ trách cho ca / khách (kiểm quyền, kiểm người được giao, ghi nhật ký). */
import { writeAudit } from "./audit";
import { all, first, run } from "./db";
import { nowIso } from "./ids";
import type { AppUser } from "./types";

export const CASE_OWNER_FIELDS = ["owner_sales_id", "owner_document_id", "owner_operation_id"] as const;
export type CaseOwnerField = (typeof CASE_OWNER_FIELDS)[number];
const CASE_LABEL: Record<CaseOwnerField, string> = { owner_sales_id: "Sales", owner_document_id: "Hồ sơ", owner_operation_id: "Vận hành" };
const LOCKED_AFTER_DEPOSIT = new Set<CaseOwnerField>(["owner_sales_id", "owner_operation_id"]);

export function assignError(status: number, message: string): Error {
  const err = new Error(message);
  (err as Error & { status: number }).status = status;
  return err;
}

/** Người được giao phải là nhân viên nội bộ đang hoạt động (không phải đối tác). Rỗng = Chưa giao. */
export async function checkAssignee(db: D1Database, id: unknown): Promise<string | null> {
  const v = id === undefined || id === null ? "" : String(id).trim();
  if (!v) return null;
  const u = await first<{ id: string }>(
    db,
    "SELECT id FROM users WHERE id = ? AND is_active = 1 AND IFNULL(user_kind, 'internal') = 'internal' AND role <> 'viewer' AND IFNULL(signup_status, 'approved') = 'approved'",
    v,
  );
  if (!u) throw assignError(400, "Người phụ trách không hợp lệ hoặc đã ngừng hoạt động");
  return u.id;
}

/** Admin: mọi mục. Sales: mục mình phụ trách (kể cả phụ trách chính) hoặc chưa giao Sales. Hồ sơ: khi mình là phụ trách chính. */
export function canAssignCase(user: AppUser, row: Record<string, unknown>): boolean {
  if (user.role === "admin") return true;
  if (user.role === "document_staff") return row.primary_owner_id === user.id;
  if (user.role !== "sales") return false;
  const own = CASE_OWNER_FIELDS.some((f) => row[f] === user.id) || row.primary_owner_id === user.id;
  return own || !row.owner_sales_id;
}
export function canAssignCustomer(user: AppUser, row: Record<string, unknown>): boolean {
  if (user.role === "admin") return true;
  if (user.role !== "sales") return false;
  return !row.owner_user_id || row.owner_user_id === user.id;
}

async function names(db: D1Database, ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const list = [...new Set(ids.filter(Boolean) as string[])];
  const m = new Map<string, string>();
  if (!list.length) return m;
  const rows = await all<{ id: string; full_name: string }>(db, `SELECT id, full_name FROM users WHERE id IN (${list.map(() => "?").join(",")})`, ...list);
  for (const r of rows) m.set(r.id, r.full_name);
  return m;
}

/** Giao phụ trách một ca. Trả về null nếu không đổi gì. */
export async function assignCase(
  db: D1Database, user: AppUser, id: string, input: Partial<Record<CaseOwnerField, unknown>>, request?: Request,
): Promise<Record<string, unknown> | null> {
  const row = await first<Record<string, unknown>>(db, "SELECT * FROM cases WHERE id = ?", id);
  if (!row) throw assignError(404, "Không tìm thấy hồ sơ");
  if (row.archived_at) throw assignError(409, "Ca đã ẩn, khôi phục trước khi giao phụ trách");
  if (!canAssignCase(user, row)) throw assignError(403, "Chỉ Admin, Sales phụ trách ca này, hoặc Hồ sơ là phụ trách chính được đổi người phụ trách");
  const changes: Partial<Record<CaseOwnerField, string | null>> = {};
  for (const f of CASE_OWNER_FIELDS) {
    if (!(f in input)) continue;
    const v = await checkAssignee(db, input[f]);
    if (v === (row[f] ?? null)) continue;
    if (Number(row.compensation_locked) === 1 && LOCKED_AFTER_DEPOSIT.has(f)) {
      throw assignError(400, "Ca đã khóa HH/CK lúc Hoàn tất, không đổi Sales / Vận hành");
    }
    if (row.source_locked_at && user.role !== "admin" && LOCKED_AFTER_DEPOSIT.has(f)) {
      throw assignError(400, "Sales / Vận hành đã khóa sau đặt cọc, nhờ Admin đổi");
    }
    changes[f] = v;
  }
  const keys = Object.keys(changes) as CaseOwnerField[];
  if (!keys.length) return null;
  const now = nowIso();
  await run(db, `UPDATE cases SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`, ...keys.map((k) => changes[k]), now, id);
  const nm = await names(db, keys.flatMap((k) => [row[k] as string, changes[k]]));
  const label = (v: unknown) => (v ? nm.get(String(v)) || String(v) : "Chưa giao");
  const summary = `Giao phụ trách ca ${String(row.case_number)}: ${keys.map((k) => `${CASE_LABEL[k]} ${label(row[k])} → ${label(changes[k])}`).join("; ")}`;
  const before: Record<string, unknown> = {};
  for (const k of keys) before[k] = row[k] ?? null;
  const cols = await all<{ name: string }>(db, "PRAGMA table_info(cases)");
  if (cols.some((c) => c.name === "primary_owner_id") && !row.primary_owner_id) {
    const nextSales = "owner_sales_id" in changes ? changes.owner_sales_id : (row.owner_sales_id as string | null);
    const nextDoc = "owner_document_id" in changes ? changes.owner_document_id : (row.owner_document_id as string | null);
    const prim = nextSales || nextDoc || null;
    if (prim) {
      await run(db, "UPDATE cases SET primary_owner_id = ? WHERE id = ? AND IFNULL(primary_owner_id, '') = ''", prim, id);
      before.primary_owner_id = null;
      (changes as Record<string, unknown>).primary_owner_id = prim;
    }
  }
  await writeAudit(db, { user, action: "assign", entityType: "case", entityId: id, caseId: id, summary, before, after: changes, request });
  return { id, ...changes, summary };
}

export async function assignCustomer(
  db: D1Database, user: AppUser, id: string, ownerId: unknown, request?: Request,
): Promise<Record<string, unknown> | null> {
  const row = await first<Record<string, unknown>>(db, "SELECT * FROM customers WHERE id = ?", id);
  if (!row) throw assignError(404, "Không tìm thấy khách hàng");
  if (row.archived_at) throw assignError(409, "Khách đã ẩn, khôi phục trước khi giao phụ trách");
  if (!canAssignCustomer(user, row)) throw assignError(403, "Chỉ Admin hoặc Sales phụ trách khách này được đổi người phụ trách");
  const v = await checkAssignee(db, ownerId);
  if (v === (row.owner_user_id ?? null)) return null;
  await run(db, "UPDATE customers SET owner_user_id = ?, updated_at = ? WHERE id = ?", v, nowIso(), id);
  const nm = await names(db, [row.owner_user_id as string, v]);
  const label = (x: unknown) => (x ? nm.get(String(x)) || String(x) : "Chưa giao");
  const summary = `Giao phụ trách khách ${String(row.full_name)}: ${label(row.owner_user_id)} → ${label(v)}`;
  await writeAudit(db, { user, action: "assign", entityType: "customer", entityId: id, summary, before: { owner_user_id: row.owner_user_id ?? null }, after: { owner_user_id: v }, request });
  return { id, owner_user_id: v, summary };
}

/** Giao hàng loạt: từng mục kiểm quyền riêng; mục lỗi được bỏ qua và báo lại. */
export async function bulkAssign(
  ids: unknown, fn: (id: string) => Promise<Record<string, unknown> | null>,
): Promise<{ updated: number; unchanged: number; skipped: { id: string; error: string }[] }> {
  if (!Array.isArray(ids) || !ids.length) throw assignError(400, "Chưa chọn mục nào");
  if (ids.length > 200) throw assignError(400, "Tối đa 200 mục mỗi lần");
  const out = { updated: 0, unchanged: 0, skipped: [] as { id: string; error: string }[] };
  for (const raw of [...new Set(ids.map(String))]) {
    try {
      const r = await fn(raw);
      if (r) out.updated++; else out.unchanged++;
    } catch (err) {
      const st = (err as Error & { status?: number }).status;
      if (st === 400 && /Người phụ trách không hợp lệ/.test((err as Error).message)) throw err;
      out.skipped.push({ id: raw, error: (err as Error).message });
    }
  }
  return out;
}
