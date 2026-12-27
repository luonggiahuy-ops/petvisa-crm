/** Giao / nhận ca: phụ trách chính, tự giao Sales, nhận ca (ai bấm trước thì được). */

import { getAutoAssignMode } from "./auto-assign-setting";
import { writeAudit } from "./audit";
import { all, first, run } from "./db";
import { nowIso } from "./ids";
import { notifyUser, notifyUsers, resolveByDedupePrefix } from "./notify";
import type { AppUser } from "./types";
import { assignError } from "./assign";

export const CLAIM_ROLES = ["sales", "document_staff"] as const;
export type ClaimRole = (typeof CLAIM_ROLES)[number];

const CLAIM_DEDUPE = (caseId: string, userId: string) => `case_claim:${caseId}:${userId}`;
const CLAIM_PREFIX = (caseId: string) => `case_claim:${caseId}:`;

let readyCache: boolean | null = null;
export function resetPrimaryOwnerReadyCache(): void { readyCache = null; }
export async function primaryOwnerReady(db: D1Database): Promise<boolean> {
  if (readyCache === true) return true;
  try {
    const cols = await all<{ name: string }>(db, "PRAGMA table_info(cases)");
    readyCache = cols.some((c) => c.name === "primary_owner_id");
    return readyCache;
  } catch {
    readyCache = false;
    return false;
  }
}

export async function listActiveRoleUsers(db: D1Database, role: string): Promise<{ id: string; full_name: string }[]> {
  return all<{ id: string; full_name: string }>(
    db,
    `SELECT id, full_name FROM users
     WHERE is_active = 1
       AND IFNULL(signup_status, 'approved') = 'approved'
       AND IFNULL(user_kind, 'internal') = 'internal'
       AND role = ?
     ORDER BY full_name, id`,
    role,
  );
}

export function canClaimCase(user: AppUser, row: Record<string, unknown>): boolean {
  if (user.role === "admin") return !row.primary_owner_id && !row.archived_at && Number(row.is_cancelled) !== 1;
  if (!(CLAIM_ROLES as readonly string[]).includes(user.role)) return false;
  return !row.primary_owner_id && !row.archived_at && Number(row.is_cancelled) !== 1;
}

export function canSetPrimary(user: AppUser): boolean {
  return user.role === "admin";
}

async function userName(db: D1Database, id: string | null | undefined): Promise<string> {
  if (!id) return "Chưa giao";
  const u = await first<{ full_name: string }>(db, "SELECT full_name FROM users WHERE id = ?", id);
  return u?.full_name || id;
}

/** Nhận ca làm phụ trách chính. Cập nhật một lần: ai ghi thành công trước thì được, người sau nhận thông báo ca đã có người. */
export async function claimCase(
  env: Env,
  user: AppUser,
  caseId: string,
  request?: Request,
): Promise<{ id: string; primary_owner_id: string; primary_owner_name: string; already?: boolean }> {
  const db = env.DB;
  if (!(await primaryOwnerReady(db))) throw assignError(503, "Chưa chạy migration phụ trách chính");
  const row = await first<Record<string, unknown>>(db, "SELECT * FROM cases WHERE id = ?", caseId);
  if (!row) throw assignError(404, "Không tìm thấy ca");
  if (row.archived_at) throw assignError(409, "Ca đã ẩn, khôi phục trước khi nhận");
  if (Number(row.is_cancelled) === 1) throw assignError(409, "Ca đã hủy, không nhận được");
  if (row.primary_owner_id === user.id) {
    return { id: caseId, primary_owner_id: user.id, primary_owner_name: await userName(db, user.id), already: true };
  }
  if (row.primary_owner_id) throw assignError(409, "Ca đã có người nhận");
  if (user.role !== "admin" && !(CLAIM_ROLES as readonly string[]).includes(user.role)) {
    throw assignError(403, "Chỉ Sales hoặc Giấy tờ được nhận ca làm phụ trách chính");
  }
  const now = nowIso();
  const fillSales = user.role === "sales" ? 1 : 0;
  const fillDocs = user.role === "document_staff" ? 1 : 0;
  const res = await run(
    db,
    `UPDATE cases
     SET primary_owner_id = ?,
         owner_sales_id = CASE WHEN ? = 1 AND IFNULL(owner_sales_id, '') = '' THEN ? ELSE owner_sales_id END,
         owner_document_id = CASE WHEN ? = 1 AND IFNULL(owner_document_id, '') = '' THEN ? ELSE owner_document_id END,
         updated_at = ?
     WHERE id = ? AND archived_at IS NULL AND IFNULL(is_cancelled, 0) = 0 AND NOT EXISTS (SELECT 1 FROM case_hidden h WHERE h.case_id = cases.id)
       AND IFNULL(primary_owner_id, '') = ''`,
    user.id, fillSales, user.id, fillDocs, user.id, now, caseId,
  );
  if ((res.meta?.changes ?? 0) === 0) {
    const again = await first<{ primary_owner_id: string | null }>(db, "SELECT primary_owner_id FROM cases WHERE id = ?", caseId);
    if (again?.primary_owner_id && again.primary_owner_id !== user.id) throw assignError(409, "Ca đã có người nhận");
    if (again?.primary_owner_id === user.id) {
      return { id: caseId, primary_owner_id: user.id, primary_owner_name: await userName(db, user.id), already: true };
    }
    throw assignError(409, "Không nhận được ca này");
  }
  const name = await userName(db, user.id);
  const num = String(row.case_number || caseId);
  await writeAudit(db, {
    user,
    action: "assign",
    entityType: "case",
    entityId: caseId,
    caseId,
    summary: `${name} nhận ca ${num} làm phụ trách chính`,
    before: { primary_owner_id: null },
    after: { primary_owner_id: user.id },
    request,
  });
  await resolveByDedupePrefix(db, CLAIM_PREFIX(caseId));
  const others = (await listActiveRoleUsers(db, "sales")).map((u) => u.id).filter((id) => id !== user.id);
  if (others.length) {
    await notifyUsers(env, others, {
      kind: "case_claimed",
      severity: "info",
      title: `Ca ${num} đã có người nhận`,
      body: `${name} đã nhận ca này làm phụ trách chính.`,
      caseId,
      dedupeKey: `case_claimed:${caseId}`,
    });
  }
  return { id: caseId, primary_owner_id: user.id, primary_owner_name: name };
}

export async function setPrimaryOwner(
  db: D1Database,
  user: AppUser,
  caseId: string,
  ownerId: string | null,
  request?: Request,
): Promise<{ id: string; primary_owner_id: string | null; primary_owner_name: string }> {
  if (!canSetPrimary(user)) throw assignError(403, "Chỉ Admin được đổi người phụ trách chính");
  if (!(await primaryOwnerReady(db))) throw assignError(503, "Chưa chạy migration phụ trách chính");
  const row = await first<Record<string, unknown>>(db, "SELECT * FROM cases WHERE id = ?", caseId);
  if (!row) throw assignError(404, "Không tìm thấy ca");
  if (row.archived_at) throw assignError(409, "Ca đã ẩn, khôi phục trước khi đổi phụ trách chính");
  let next: string | null = null;
  if (ownerId) {
    const u = await first<{ id: string }>(
      db,
      "SELECT id FROM users WHERE id = ? AND is_active = 1 AND IFNULL(user_kind, 'internal') = 'internal' AND role <> 'viewer' AND IFNULL(signup_status, 'approved') = 'approved'",
      ownerId,
    );
    if (!u) throw assignError(400, "Người phụ trách chính không hợp lệ hoặc đã ngừng hoạt động");
    next = u.id;
  }
  if ((row.primary_owner_id ?? null) === next) {
    return { id: caseId, primary_owner_id: next, primary_owner_name: await userName(db, next) };
  }
  const now = nowIso();
  await run(db, "UPDATE cases SET primary_owner_id = ?, updated_at = ? WHERE id = ?", next, now, caseId);
  const beforeName = await userName(db, row.primary_owner_id as string);
  const afterName = await userName(db, next);
  await writeAudit(db, {
    user,
    action: "assign",
    entityType: "case",
    entityId: caseId,
    caseId,
    summary: `Đổi phụ trách chính ca ${String(row.case_number)}: ${beforeName} → ${afterName}`,
    before: { primary_owner_id: row.primary_owner_id ?? null },
    after: { primary_owner_id: next },
    request,
  });
  return { id: caseId, primary_owner_id: next, primary_owner_name: afterName };
}

/** Sau khi mở ca: một Sales thì giao luôn; không có thì để trống; nhiều Sales thì báo để ai nhận trước. */
export async function autoAssignNewCase(
  env: Env,
  caseRow: { id: string; case_number: string; owner_sales_id?: string | null; owner_document_id?: string | null; customer_id?: string; pet_id?: string },
  actor: AppUser,
  request?: Request,
  opts?: { explicitUnassigned?: boolean },
): Promise<{ mode: "single" | "none" | "pool" | "explicit"; primary_owner_id: string | null; notified: number }> {
  const db = env.DB;
  if (!(await primaryOwnerReady(db))) return { mode: "none", primary_owner_id: null, notified: 0 };

  // Đã chỉ định Sales / Giấy tờ lúc tạo: người đó là phụ trách chính.
  const explicit = caseRow.owner_sales_id || caseRow.owner_document_id || null;
  if (explicit) {
    await run(db, "UPDATE cases SET primary_owner_id = ?, updated_at = ? WHERE id = ? AND IFNULL(primary_owner_id, '') = ''", explicit, nowIso(), caseRow.id);
    await writeAudit(db, {
      user: actor,
      action: "assign",
      entityType: "case",
      entityId: caseRow.id,
      caseId: caseRow.id,
      summary: `Giao phụ trách chính ca ${caseRow.case_number} lúc mở ca`,
      after: { primary_owner_id: explicit },
      request,
    });
    await notifyUser(env, {
      userId: explicit,
      kind: "case_assigned",
      severity: "info",
      title: `Ca ${caseRow.case_number} đã giao cho bạn`,
      body: "Bạn là người phụ trách chính của ca này.",
      caseId: caseRow.id,
      dedupeKey: `case_assigned:${caseRow.id}:${explicit}`,
    }).catch(() => undefined);
    return { mode: "explicit", primary_owner_id: explicit, notified: 1 };
  }

  // Người tạo chọn rõ "Chưa giao": ca mới không có chủ, nằm trong "Khách mới chờ nhận", dù đang bật tự giao ca.
  if (opts?.explicitUnassigned) {
    await writeAudit(db, {
      user: actor,
      action: "assign",
      entityType: "case",
      entityId: caseRow.id,
      caseId: caseRow.id,
      summary: `Mở ca ${caseRow.case_number} chưa giao (người tạo chọn Chưa giao), chờ nhận trong Khách mới chờ nhận`,
      request,
    }).catch(() => undefined);
    return { mode: "none", primary_owner_id: null, notified: 0 };
  }

  // v1.47: Admin tắt tự giao ca thì ca mới không có chủ, nằm trong "Khách mới chờ nhận".
  if ((await getAutoAssignMode(db)) === "off") {
    await writeAudit(db, {
      user: actor,
      action: "assign",
      entityType: "case",
      entityId: caseRow.id,
      caseId: caseRow.id,
      summary: `Mở ca ${caseRow.case_number} chưa giao (tự giao ca đang tắt), chờ nhận trong Khách mới chờ nhận`,
      request,
    }).catch(() => undefined);
    return { mode: "none", primary_owner_id: null, notified: 0 };
  }

  const sales = await listActiveRoleUsers(db, "sales");
  if (sales.length === 1) {
    const s = sales[0];
    await run(
      db,
      "UPDATE cases SET primary_owner_id = ?, owner_sales_id = ?, updated_at = ? WHERE id = ?",
      s.id, s.id, nowIso(), caseRow.id,
    );
    await writeAudit(db, {
      user: actor,
      action: "assign",
      entityType: "case",
      entityId: caseRow.id,
      caseId: caseRow.id,
      summary: `Tự giao ca ${caseRow.case_number} cho Sales ${s.full_name} (phụ trách chính)`,
      after: { primary_owner_id: s.id, owner_sales_id: s.id },
      request,
    });
    await notifyUser(env, {
      userId: s.id,
      kind: "case_assigned",
      severity: "info",
      title: `Ca ${caseRow.case_number} đã giao cho bạn`,
      body: "Hệ thống giao ca này vì hiện chỉ có một nhân viên Sales đang hoạt động.",
      caseId: caseRow.id,
      dedupeKey: `case_assigned:${caseRow.id}:${s.id}`,
    }).catch(() => undefined);
    return { mode: "single", primary_owner_id: s.id, notified: 1 };
  }

  if (sales.length === 0) {
    await writeAudit(db, {
      user: actor,
      action: "assign",
      entityType: "case",
      entityId: caseRow.id,
      caseId: caseRow.id,
      summary: `Mở ca ${caseRow.case_number} chưa giao, chưa có Sales đang hoạt động`,
      request,
    }).catch(() => undefined);
    return { mode: "none", primary_owner_id: null, notified: 0 };
  }

  const notified = await notifySalesToClaim(env, caseRow, sales.map((s) => s.id));
  await writeAudit(db, {
    user: actor,
    action: "assign",
    entityType: "case",
    entityId: caseRow.id,
    caseId: caseRow.id,
    summary: `Mở ca ${caseRow.case_number}, gửi thông báo nhận ca cho ${sales.length} Sales`,
    request,
  }).catch(() => undefined);
  return { mode: "pool", primary_owner_id: null, notified };
}

async function caseNotifyBits(
  db: D1Database,
  caseRow: { id: string; customer_id?: string; pet_id?: string },
): Promise<string> {
  const bits: string[] = [];
  if (caseRow.customer_id) {
    const c = await first<{ full_name: string }>(db, "SELECT full_name FROM customers WHERE id = ?", caseRow.customer_id);
    if (c?.full_name) bits.push(`Ba mẹ ${c.full_name}`);
  }
  if (caseRow.pet_id) {
    const p = await first<{ name: string }>(db, "SELECT name FROM pets WHERE id = ?", caseRow.pet_id);
    if (p?.name) bits.push(`bé ${p.name}`);
  }
  const dest = await first<{ n: string }>(
    db,
    `SELECT COALESCE(dt.country_name, cs.destination_country_code, '') AS n
     FROM cases cs LEFT JOIN destination_templates dt ON dt.id = cs.destination_template_id WHERE cs.id = ?`,
    caseRow.id,
  );
  if (dest?.n) bits.push(`điểm đến ${dest.n}`);
  return bits.length ? bits.join(", ") + "." : "";
}

/** Báo từng Sales một thông báo riêng (có nút Nhận ca). */
export async function notifySalesToClaim(
  env: Env,
  caseRow: { id: string; case_number: string; customer_id?: string; pet_id?: string },
  salesIds: string[],
): Promise<number> {
  const who = await caseNotifyBits(env.DB, caseRow);
  let n = 0;
  for (const userId of salesIds) {
    const r = await notifyUser(env, {
      userId,
      kind: "case_claim",
      severity: "warn",
      title: `Có ca mới cần nhận: ${caseRow.case_number}`,
      body: `${who} Bấm Nhận ca nếu bạn nhận làm phụ trách chính.`,
      caseId: caseRow.id,
      dedupeKey: CLAIM_DEDUPE(caseRow.id, userId),
    });
    if (r.created || r.reopened) n++;
  }
  return n;
}
