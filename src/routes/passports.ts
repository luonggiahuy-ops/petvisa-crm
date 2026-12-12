import { Hono } from "hono";
import { all, first, run } from "../lib/db";
import { newId, nowIso } from "../lib/ids";
import { writeAudit } from "../lib/audit";
import { hasPerm } from "../lib/permissions";
import type { AppUser } from "../lib/types";
import { assertViewerCanAccess, referredCustomerIds } from "../lib/scope";
import { requireWrite } from "../middleware/rbac";
import { MAX_ATTACHMENT_BYTES, allowedFileType, contentDisposition, safeName } from "../lib/files";
import { syncIdentityFromPassports } from "../lib/owner-items";
import {
  PASSPORT_FIELDS,
  TRAVELER_ROLES,
  maskPassportNumber,
  normalizePassportNumber,
  passportExpiryWarn,
  passportWarnLabel,
} from "../lib/passports";

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };

export const customerPassports = new Hono<AppEnv>();

const SEXES = new Set(["male", "female", "unknown"]);

export async function nextFlightDate(db: D1Database, customerId: string): Promise<string | null> {
  const row = await first<{ d: string }>(
    db,
    `SELECT MIN(dt) AS d FROM (
       SELECT substr(cs.travel_date, 1, 10) AS dt FROM cases cs
         WHERE cs.customer_id = ? AND IFNULL(cs.is_cancelled, 0) = 0 AND cs.travel_date IS NOT NULL AND length(cs.travel_date) >= 10
       UNION ALL
       SELECT substr(fs.depart_date, 1, 10) AS dt
         FROM flight_segments fs JOIN cases cs ON cs.id = fs.case_id
         WHERE cs.customer_id = ? AND IFNULL(cs.is_cancelled, 0) = 0 AND fs.depart_date IS NOT NULL AND length(fs.depart_date) >= 10
     ) x WHERE dt >= substr(datetime('now', '+7 hours'), 1, 10)`,
    customerId,
    customerId,
  );
  return row?.d || null;
}

export function presentPassport(
  row: Record<string, unknown>,
  user: AppUser,
  flightDate: string | null,
): Record<string, unknown> {
  const canFull = hasPerm(user, "passports.view");
  const expiry = row.expiry_date;
  const warn = passportExpiryWarn(expiry, flightDate || undefined);
  const number = String(row.passport_number || "");
  const out: Record<string, unknown> = {
    ...row,
    passport_number: canFull ? number : maskPassportNumber(number),
    passport_number_masked: maskPassportNumber(number),
    passport_number_full: canFull ? number : undefined,
    has_photo: Boolean(row.photo_r2_key),
    expiry_warn: warn,
    expiry_warn_label: passportWarnLabel(warn, Boolean(flightDate)),
  };
  if (!canFull) {
    delete out.photo_r2_key;
    delete out.passport_number_full;
  }
  return out;
}

async function loadCustomer(db: D1Database, user: AppUser, id: string) {
  const allowed = await referredCustomerIds(db, user);
  try {
    assertViewerCanAccess(id, allowed);
  } catch (err) {
    const e = err as Error & { status?: number };
    const ex = new Error(e.message);
    (ex as Error & { status: number }).status = e.status || 404;
    throw ex;
  }
  const row = await first(db, "SELECT id, full_name FROM customers WHERE id = ?", id);
  if (!row) {
    const ex = new Error("Không tìm thấy khách hàng");
    (ex as Error & { status: number }).status = 404;
    throw ex;
  }
  return row as { id: string; full_name: string };
}

function cleanPassport(body: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of PASSPORT_FIELDS) {
    if (!(k in body)) continue;
    let v = body[k];
    if (v === "" || v === undefined) v = null;
    if (k === "full_name") {
      const name = String(v || "").trim();
      if (!name) throw Object.assign(new Error("Thiếu họ tên trên hộ chiếu"), { status: 400 });
      v = name;
    }
    if (k === "traveler_role") {
      let role = String(v || "primary");
      /* v1.67: "proxy" = người được uỷ quyền mang bé hộ → lưu là companion + is_proxy */
      out.is_proxy = role === "proxy" ? 1 : 0;
      if (role === "proxy") role = "companion";
      if (!(TRAVELER_ROLES as readonly string[]).includes(role)) throw Object.assign(new Error("Vai trò người đi không hợp lệ"), { status: 400 });
      v = role;
    }
    if (k === "passport_number" && v != null) {
      const n = normalizePassportNumber(v);
      v = n || null;
    }
    if (k === "sex" && v != null && !SEXES.has(String(v))) throw Object.assign(new Error("Giới tính không hợp lệ"), { status: 400 });
    if (["date_of_birth", "issue_date", "expiry_date"].includes(k) && v != null) {
      const s = String(v);
      if (!/^\d{4}-\d{2}-\d{2}/.test(s)) throw Object.assign(new Error("Ngày phải dạng YYYY-MM-DD"), { status: 400 });
      v = s.slice(0, 10);
    }
    if (typeof v === "string" && !["full_name", "relation_note", "place_of_issue", "nationality"].includes(k)) {
      /* already handled */
    }
    if (k === "relation_note" && v != null) v = String(v).slice(0, 120);
    if (k === "nationality" && v != null) v = String(v).trim().slice(0, 80);
    if (k === "place_of_issue" && v != null) v = String(v).trim().slice(0, 160);
    out[k] = v;
  }
  return out;
}

customerPassports.get("/:id/passports", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  try { await loadCustomer(c.env.DB, user, id); } catch (err) {
    const status = (err as Error & { status?: number }).status || 500;
    return c.json({ ok: false, error: (err as Error).message }, status as 404);
  }
  const flight = await nextFlightDate(c.env.DB, id);
  const rows = await all<Record<string, unknown>>(
    c.env.DB,
    `SELECT * FROM customer_passports WHERE customer_id = ? ORDER BY CASE traveler_role WHEN 'primary' THEN 0 ELSE 1 END, created_at`,
    id,
  );
  return c.json({ ok: true, data: rows.map((r) => presentPassport(r, user, flight)), flight_date: flight });
});

customerPassports.post("/:id/passports", requireWrite, async (c) => {
  const user = c.get("user");
  if (!hasPerm(user, "passports.edit")) return c.json({ ok: false, error: "Tài khoản này không có quyền sửa hộ chiếu" }, 403);
  const id = c.req.param("id");
  try { await loadCustomer(c.env.DB, user, id); } catch (err) {
    const status = (err as Error & { status?: number }).status || 500;
    return c.json({ ok: false, error: (err as Error).message }, status as 404);
  }
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  let v: Record<string, unknown>;
  try { v = cleanPassport({ traveler_role: "primary", ...body }); }
  catch (err) { return c.json({ ok: false, error: (err as Error).message }, ((err as Error & { status?: number }).status || 400) as 400); }
  if (!v.full_name) return c.json({ ok: false, error: "Thiếu họ tên trên hộ chiếu" }, 400);
  if (!v.traveler_role) v.traveler_role = "primary";
  const pid = newId("psp");
  const now = nowIso();
  const keys = Object.keys(v);
  await run(
    c.env.DB,
    `INSERT INTO customer_passports (id, customer_id, ${keys.join(", ")}, created_by, updated_by, created_at, updated_at)
     VALUES (?, ?, ${keys.map(() => "?").join(", ")}, ?, ?, ?, ?)`,
    pid, id, ...keys.map((k) => v[k]), user.id, user.id, now, now,
  );
  await writeAudit(c.env.DB, { user, action: "create", entityType: "customer_passport", entityId: pid, summary: `Thêm hộ chiếu cho khách`, after: v, request: c.req.raw });
  await syncIdentityFromPassports(c.env.DB, user.id, id).catch(() => 0); /* v1.83 */
  const row = await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM customer_passports WHERE id = ?", pid);
  const flight = await nextFlightDate(c.env.DB, id);
  return c.json({ ok: true, data: presentPassport(row as Record<string, unknown>, user, flight) }, 201);
});

customerPassports.patch("/:id/passports/:pid", requireWrite, async (c) => {
  const user = c.get("user");
  if (!hasPerm(user, "passports.edit")) return c.json({ ok: false, error: "Tài khoản này không có quyền sửa hộ chiếu" }, 403);
  const id = c.req.param("id");
  const pid = c.req.param("pid");
  try { await loadCustomer(c.env.DB, user, id); } catch (err) {
    const status = (err as Error & { status?: number }).status || 500;
    return c.json({ ok: false, error: (err as Error).message }, status as 404);
  }
  const existing = await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM customer_passports WHERE id = ? AND customer_id = ?", pid, id);
  if (!existing) return c.json({ ok: false, error: "Không tìm thấy hộ chiếu" }, 404);
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  let v: Record<string, unknown>;
  try { v = cleanPassport(body); }
  catch (err) { return c.json({ ok: false, error: (err as Error).message }, ((err as Error & { status?: number }).status || 400) as 400); }
  const keys = Object.keys(v);
  if (!keys.length) return c.json({ ok: false, error: "Không có gì để cập nhật" }, 400);
  await run(
    c.env.DB,
    `UPDATE customer_passports SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_by = ?, updated_at = ? WHERE id = ?`,
    ...keys.map((k) => v[k]), user.id, nowIso(), pid,
  );
  await writeAudit(c.env.DB, { user, action: "update", entityType: "customer_passport", entityId: pid, summary: "Cập nhật hộ chiếu", before: existing, after: v, request: c.req.raw });
  await syncIdentityFromPassports(c.env.DB, user.id, id).catch(() => 0); /* v1.83 */
  const row = await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM customer_passports WHERE id = ?", pid);
  const flight = await nextFlightDate(c.env.DB, id);
  return c.json({ ok: true, data: presentPassport(row as Record<string, unknown>, user, flight) });
});

/** v1.78: ảnh hộ chiếu có thể dùng chung khoá R2 với "Tệp của khách" → chỉ xoá trên R2 khi không còn nơi nào dùng. */
async function deleteKeyIfUnused(env: Env, key: string, exceptPassportId: string) {
  const used = await first<{ x: number }>(env.DB,
    `SELECT 1 AS x FROM customer_attachments WHERE r2_key = ?
     UNION ALL SELECT 1 FROM attachments WHERE r2_key = ?
     UNION ALL SELECT 1 FROM customer_passports WHERE photo_r2_key = ? AND id <> ? LIMIT 1`, key, key, key, exceptPassportId);
  if (used) return;
  try { await env.FILES.delete(key); } catch { /* */ }
}

customerPassports.delete("/:id/passports/:pid", requireWrite, async (c) => {
  const user = c.get("user");
  if (!hasPerm(user, "passports.edit")) return c.json({ ok: false, error: "Tài khoản này không có quyền sửa hộ chiếu" }, 403);
  const id = c.req.param("id");
  const pid = c.req.param("pid");
  try { await loadCustomer(c.env.DB, user, id); } catch (err) {
    const status = (err as Error & { status?: number }).status || 500;
    return c.json({ ok: false, error: (err as Error).message }, status as 404);
  }
  const existing = await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM customer_passports WHERE id = ? AND customer_id = ?", pid, id);
  if (!existing) return c.json({ ok: false, error: "Không tìm thấy hộ chiếu" }, 404);
  if (existing.photo_r2_key) await deleteKeyIfUnused(c.env, String(existing.photo_r2_key), pid);
  await run(c.env.DB, "DELETE FROM customer_passports WHERE id = ?", pid);
  await writeAudit(c.env.DB, { user, action: "delete", entityType: "customer_passport", entityId: pid, summary: "Xóa hộ chiếu", before: existing, request: c.req.raw });
  return c.json({ ok: true });
});

customerPassports.post("/:id/passports/:pid/photo", requireWrite, async (c) => {
  const user = c.get("user");
  if (!hasPerm(user, "passports.edit")) return c.json({ ok: false, error: "Tài khoản này không có quyền sửa hộ chiếu" }, 403);
  const id = c.req.param("id");
  const pid = c.req.param("pid");
  try { await loadCustomer(c.env.DB, user, id); } catch (err) {
    const status = (err as Error & { status?: number }).status || 500;
    return c.json({ ok: false, error: (err as Error).message }, status as 404);
  }
  const existing = await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM customer_passports WHERE id = ? AND customer_id = ?", pid, id);
  if (!existing) return c.json({ ok: false, error: "Không tìm thấy hộ chiếu" }, 404);
  const form = await c.req.parseBody();
  const file = form.file;
  if (!(file instanceof File) || !file.size) return c.json({ ok: false, error: "Thiếu ảnh trang hộ chiếu" }, 400);
  if (file.size > MAX_ATTACHMENT_BYTES) return c.json({ ok: false, error: "Tệp vượt quá 25 MB" }, 413);
  const name = safeName(file.name || "ho-chieu.jpg");
  const type = file.type || "application/octet-stream";
  if (!allowedFileType(name, type)) {
    return c.json({ ok: false, error: "Ảnh hộ chiếu cần là JPG, PNG, HEIC hoặc PDF" }, 400);
  }
  const key = `passports/${id}/${pid}/${Date.now()}-${name}`;
  if (existing.photo_r2_key) await deleteKeyIfUnused(c.env, String(existing.photo_r2_key), pid);
  await c.env.FILES.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: type } });
  await run(
    c.env.DB,
    `UPDATE customer_passports SET photo_r2_key = ?, photo_file_name = ?, photo_content_type = ?, photo_size_bytes = ?, updated_by = ?, updated_at = ? WHERE id = ?`,
    key, name, type, file.size, user.id, nowIso(), pid,
  );
  await writeAudit(c.env.DB, { user, action: "update", entityType: "customer_passport", entityId: pid, summary: "Tải ảnh trang hộ chiếu", request: c.req.raw });
  await syncIdentityFromPassports(c.env.DB, user.id, id).catch(() => 0); /* v1.83 */
  const row = await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM customer_passports WHERE id = ?", pid);
  const flight = await nextFlightDate(c.env.DB, id);
  return c.json({ ok: true, data: presentPassport(row as Record<string, unknown>, user, flight) });
});

customerPassports.get("/:id/passports/:pid/photo", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const pid = c.req.param("pid");
  try { await loadCustomer(c.env.DB, user, id); } catch (err) {
    const status = (err as Error & { status?: number }).status || 500;
    return c.json({ ok: false, error: (err as Error).message }, status as 404);
  }
  if (!hasPerm(user, "passports.view")) return c.json({ ok: false, error: "Không có quyền xem ảnh hộ chiếu" }, 403);
  const row = await first<{ photo_r2_key: string | null; photo_file_name: string | null; photo_content_type: string | null }>(
    c.env.DB, "SELECT photo_r2_key, photo_file_name, photo_content_type FROM customer_passports WHERE id = ? AND customer_id = ?", pid, id,
  );
  if (!row || !row.photo_r2_key) return c.json({ ok: false, error: "Chưa có ảnh hộ chiếu" }, 404);
  const obj = await c.env.FILES.get(row.photo_r2_key);
  if (!obj) return c.json({ ok: false, error: "Không tìm thấy tệp trên bộ nhớ" }, 404);
  const inline = c.req.query("inline") === "1";
  return new Response(obj.body, {
    headers: {
      "Content-Type": row.photo_content_type || obj.httpMetadata?.contentType || "application/octet-stream",
      "Content-Disposition": contentDisposition(row.photo_file_name || "ho-chieu", inline),
    },
  });
});
