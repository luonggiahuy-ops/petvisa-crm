import { Hono } from "hono";
import { writeAudit } from "../lib/audit";
import { all, first, run } from "../lib/db";
import { newId, nowIso } from "../lib/ids";
import type { AppUser } from "../lib/types";
import { hasPerm } from "../lib/permissions";
import { CABIN_CLASSES, SEGMENT_FIELDS, SPACE_STATUSES, TICKET_STATUSES, TRAVEL_MODES, segmentMetrics, segmentWarnings, type Segment } from "../lib/flights";
import { MAX_ATTACHMENT_BYTES, allowedFileType, contentDisposition, safeName } from "../lib/files";
import { REMINDER_KINDS, runReminders } from "../lib/reminders";
import { DEFAULT_REMINDERS, getSetting, putSetting, todayVN, type ReminderSettings } from "../lib/settings";
import { requirePerm } from "../middleware/rbac";
import { pullSegmentRefsToCase, pushCaseRefsToSegment, syncTravelDateFromSegments } from "../lib/flight-sync";

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };

const devMode = (env: Env) => (env.DEV_BYPASS_AUTH || "").toLowerCase() === "true";
const bad = (m: string) => Object.assign(new Error(m), { status: 400 });

async function internalCase(db: D1Database, user: AppUser, id: string): Promise<Record<string, unknown>> {
  if (user.role === "viewer" && user.user_kind === "partner") throw Object.assign(new Error("Không có quyền"), { status: 403 });
  const row = await first<Record<string, unknown>>(db, "SELECT * FROM cases WHERE id = ?", id);
  if (!row) throw Object.assign(new Error("Không tìm thấy hồ sơ"), { status: 404 });
  return row;
}

/* ------------------------------------------------------------- Chặng bay */
export const caseFlights = new Hono<AppEnv>();

const DATE_F = ["depart_date", "arrive_date", "space_request_date", "ticketing_deadline"];
const NUM_F = ["crate_length_cm", "crate_width_cm", "crate_height_cm", "crate_weight_kg", "pet_weight_kg"];

function cleanSegment(body: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of SEGMENT_FIELDS) {
    if (!(k in body)) continue;
    let v = body[k];
    if (v === "" || v === undefined) v = null;
    if (v != null && DATE_F.includes(k)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v))) throw bad(`${k} phải có dạng YYYY-MM-DD`);
    }
    if (v != null && NUM_F.includes(k)) {
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0 || n > 1000) throw bad(`${k} phải là số từ 0 đến 1000`);
      v = n;
    }
    if (k === "seq") v = Math.max(1, Math.round(Number(v) || 1));
    if (k === "travel_mode" && v != null && !(TRAVEL_MODES as readonly string[]).includes(String(v))) throw bad("Hình thức bay của bé không hợp lệ");
    if (k === "space_status" && !(SPACE_STATUSES as readonly string[]).includes(String(v ?? ""))) throw bad("Trạng thái chỗ không hợp lệ");
    if (k === "depart_time" && v != null && !/^\d{2}:\d{2}$/.test(String(v))) throw bad("Giờ bay dạng HH:MM");
    if (["origin", "destination", "airline_code"].includes(k) && v != null) v = String(v).trim().toUpperCase().slice(0, 8);
    if (["flight_number", "space_ref", "owner_pnr"].includes(k) && v != null) v = String(v).trim().toUpperCase().slice(0, 30);
    if (k === "notes" && v != null) v = String(v).slice(0, 1000);
    if (k === "owner_eticket" && v != null) {
      const n = String(v).replace(/\s+/g, "");
      if (!/^\d{13}$/.test(n)) throw bad("Số vé điện tử phải đủ 13 chữ số");
      v = n;
    }
    if (k === "owner_cabin_class" && v != null && !(CABIN_CLASSES as readonly string[]).includes(String(v))) throw bad("Hạng vé không hợp lệ");
    if (k === "owner_ticket_status" && v != null && !(TICKET_STATUSES as readonly string[]).includes(String(v))) throw bad("Trạng thái vé máy bay không hợp lệ");
    if (k === "owner_baggage" && v != null) v = String(v).trim().slice(0, 80);
    if (k === "owner_ticket_currency" && v != null) v = String(v).trim().toUpperCase().slice(0, 6);
    if (k === "owner_ticket_price" && v != null) {
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0) throw bad("Giá vé không hợp lệ");
      v = n;
    }
    out[k] = v;
  }
  return out;
}

function redactOwnerTicket(s: Segment, user: AppUser): Segment {
  const hasFile = Boolean(s.ticket_r2_key);
  const base = { ...s, has_ticket_file: hasFile } as Segment;
  if (user.role !== "viewer") return base;
  return {
    ...base,
    owner_eticket: null,
    owner_pnr: null,
    owner_ticket_price: null,
    ticket_r2_key: null,
    ticket_file_name: hasFile ? "vé" : null,
  } as Segment;
}

async function withWarnings(db: D1Database, rows: Segment[], user: AppUser) {
  const cfg = await getSetting(db, "reminders", DEFAULT_REMINDERS);
  const today = todayVN();
  return rows.map((s) => redactOwnerTicket({ ...s, ...segmentMetrics(s), warnings: segmentWarnings(s, today, cfg) } as Segment, user));
}

caseFlights.get("/:id/flights", requirePerm("flights.view"), async (c) => {
  const id = c.req.param("id");
  await internalCase(c.env.DB, c.get("user"), id);
  const rows = await all<Segment>(c.env.DB, "SELECT * FROM flight_segments WHERE case_id = ? ORDER BY seq, depart_date", id);
  return c.json({ ok: true, data: await withWarnings(c.env.DB, rows, c.get("user")) });
});

caseFlights.post("/:id/flights", requirePerm("flights.edit"), async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  await internalCase(c.env.DB, user, id);
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const v = cleanSegment(body);
  if (!v.space_status) v.space_status = "not_requested";
  if (v.space_status !== "not_requested" && !v.space_request_date) v.space_request_date = todayVN();
  if (!v.seq) {
    const mx = await first<{ n: number }>(c.env.DB, "SELECT IFNULL(MAX(seq), 0) AS n FROM flight_segments WHERE case_id = ?", id);
    v.seq = Number(mx?.n || 0) + 1;
  }
  const segId = newId("seg");
  const now = nowIso();
  const keys = Object.keys(v);
  await run(
    c.env.DB,
    `INSERT INTO flight_segments (id, case_id, ${keys.join(", ")}, created_by, updated_by, created_at, updated_at)
     VALUES (?, ?, ${keys.map(() => "?").join(", ")}, ?, ?, ?, ?)`,
    segId, id, ...keys.map((k) => v[k]), user.id, user.id, now, now,
  );
  await writeAudit(c.env.DB, { user, action: "create", entityType: "flight_segment", entityId: segId, caseId: id, summary: `Thêm chặng bay ${v.origin || ""}-${v.destination || ""}`, after: v, request: c.req.raw });
  await syncTravelDateFromSegments(c.env.DB, id).catch(() => null); /* v1.83 */
  { /* v1.83: chặng mới chưa có mã vé / chỗ mà ca đã có (nhập ở form nhanh) → lấy sang; rồi đồng bộ ngược lại ca */
    const cs = await first<{ owner_ticket_ref: string | null; pet_space_ref: string | null }>(c.env.DB, "SELECT owner_ticket_ref, pet_space_ref FROM cases WHERE id = ?", id);
    const refs: Record<string, unknown> = {};
    if (cs?.owner_ticket_ref && !v.owner_pnr) refs.owner_ticket_ref = cs.owner_ticket_ref;
    if (cs?.pet_space_ref && !v.space_ref && (!v.space_status || v.space_status === "not_requested")) refs.pet_space_ref = cs.pet_space_ref;
    if (Object.keys(refs).length) await pushCaseRefsToSegment(c.env.DB, id, refs, user.id).catch(() => {});
    await pullSegmentRefsToCase(c.env.DB, id).catch(() => {});
  }
  const row = await first<Segment>(c.env.DB, "SELECT * FROM flight_segments WHERE id = ?", segId);
  return c.json({ ok: true, data: (await withWarnings(c.env.DB, [row as Segment], user))[0] }, 201);
});

caseFlights.patch("/:id/flights/:sid", requirePerm("flights.edit"), async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  await internalCase(c.env.DB, user, id);
  const sid = c.req.param("sid");
  const existing = await first<Segment>(c.env.DB, "SELECT * FROM flight_segments WHERE id = ? AND case_id = ?", sid, id);
  if (!existing) return c.json({ ok: false, error: "Không tìm thấy chặng bay" }, 404);
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const v = cleanSegment(body);
  if (v.space_status && v.space_status !== "not_requested" && !existing.space_request_date && !v.space_request_date) v.space_request_date = todayVN();
  const keys = Object.keys(v);
  if (!keys.length) return c.json({ ok: false, error: "Không có gì để cập nhật" }, 400);
  await run(
    c.env.DB,
    `UPDATE flight_segments SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_by = ?, updated_at = ? WHERE id = ?`,
    ...keys.map((k) => v[k]), user.id, nowIso(), sid,
  );
  await writeAudit(c.env.DB, { user, action: "update", entityType: "flight_segment", entityId: sid, caseId: id, summary: "Cập nhật chặng bay", before: existing, after: v, request: c.req.raw });
  if ("depart_date" in v) await syncTravelDateFromSegments(c.env.DB, id).catch(() => null); /* v1.83 */
  if ("owner_pnr" in v || "space_ref" in v || "space_status" in v || "seq" in v) await pullSegmentRefsToCase(c.env.DB, id).catch(() => {});
  const row = await first<Segment>(c.env.DB, "SELECT * FROM flight_segments WHERE id = ?", sid);
  return c.json({ ok: true, data: (await withWarnings(c.env.DB, [row as Segment], user))[0] });
});

caseFlights.delete("/:id/flights/:sid", requirePerm("flights.edit"), async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  await internalCase(c.env.DB, user, id);
  const sid = c.req.param("sid");
  const existing = await first<Segment>(c.env.DB, "SELECT * FROM flight_segments WHERE id = ? AND case_id = ?", sid, id);
  if (!existing) return c.json({ ok: false, error: "Không tìm thấy chặng bay" }, 404);
  await run(c.env.DB, "DELETE FROM flight_segments WHERE id = ?", sid);
  await syncTravelDateFromSegments(c.env.DB, id).catch(() => null); /* v1.83 */
  await writeAudit(c.env.DB, { user, action: "delete", entityType: "flight_segment", entityId: sid, caseId: id, summary: "Xóa chặng bay", before: existing, request: c.req.raw });
  return c.json({ ok: true });
});


caseFlights.post("/:id/flights/:sid/ticket-file", requirePerm("flights.edit"), async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const sid = c.req.param("sid");
  await internalCase(c.env.DB, user, id);
  const existing = await first<Segment>(c.env.DB, "SELECT * FROM flight_segments WHERE id = ? AND case_id = ?", sid, id);
  if (!existing) return c.json({ ok: false, error: "Không tìm thấy chặng bay" }, 404);
  const form = await c.req.parseBody();
  const file = form.file;
  if (!(file instanceof File) || !file.size) return c.json({ ok: false, error: "Thiếu tệp vé máy bay" }, 400);
  if (file.size > MAX_ATTACHMENT_BYTES) return c.json({ ok: false, error: "Tệp vượt quá 25 MB" }, 413);
  const name = safeName(file.name || "ve-may-bay.pdf");
  const type = file.type || "application/octet-stream";
  if (!allowedFileType(name, type)) return c.json({ ok: false, error: "Vé máy bay cần là PDF, JPG, PNG hoặc HEIC" }, 400);
  const key = `flight-tickets/${id}/${sid}/${Date.now()}-${name}`;
  if (existing.ticket_r2_key) {
    try { await c.env.FILES.delete(String(existing.ticket_r2_key)); } catch { /* */ }
  }
  await c.env.FILES.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: type } });
  await run(
    c.env.DB,
    `UPDATE flight_segments SET ticket_r2_key = ?, ticket_file_name = ?, ticket_content_type = ?, ticket_size_bytes = ?, updated_by = ?, updated_at = ? WHERE id = ?`,
    key, name, type, file.size, user.id, nowIso(), sid,
  );
  await writeAudit(c.env.DB, { user, action: "update", entityType: "flight_segment", entityId: sid, caseId: id, summary: "Tải vé máy bay", request: c.req.raw });
  const row = await first<Segment>(c.env.DB, "SELECT * FROM flight_segments WHERE id = ?", sid);
  return c.json({ ok: true, data: (await withWarnings(c.env.DB, [row as Segment], user))[0] });
});

caseFlights.get("/:id/flights/:sid/ticket-file", requirePerm("flights.view"), async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const sid = c.req.param("sid");
  await internalCase(c.env.DB, user, id);
  if (user.role === "viewer") return c.json({ ok: false, error: "Không có quyền xem tệp vé máy bay" }, 403);
  const row = await first<Segment>(c.env.DB, "SELECT * FROM flight_segments WHERE id = ? AND case_id = ?", sid, id);
  if (!row || !row.ticket_r2_key) return c.json({ ok: false, error: "Chưa có tệp vé máy bay" }, 404);
  const obj = await c.env.FILES.get(String(row.ticket_r2_key));
  if (!obj) return c.json({ ok: false, error: "Không tìm thấy tệp trên bộ nhớ" }, 404);
  const inline = c.req.query("inline") === "1";
  return new Response(obj.body, {
    headers: {
      "Content-Type": String(row.ticket_content_type || obj.httpMetadata?.contentType || "application/octet-stream"),
      "Content-Disposition": contentDisposition(String(row.ticket_file_name || "ve-may-bay"), inline),
    },
  });
});

/* ------------------------------------------------------------- Link tra cứu cho ba mẹ */
export const casePortal = new Hono<AppEnv>();

export async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function newToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

casePortal.get("/:id/portal", requirePerm("portal.manage"), async (c) => {
  const id = c.req.param("id");
  await internalCase(c.env.DB, c.get("user"), id);
  const rows = await all(
    c.env.DB,
    `SELECT t.id, t.token_hint, t.show_money, t.expires_at, t.created_at, t.revoked_at, t.last_viewed_at, t.view_count, u.full_name AS created_by_name
     FROM case_portal_tokens t LEFT JOIN users u ON u.id = t.created_by WHERE t.case_id = ? ORDER BY t.created_at DESC`,
    id,
  );
  return c.json({ ok: true, data: rows });
});

casePortal.post("/:id/portal", requirePerm("portal.manage"), async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const cs = await internalCase(c.env.DB, user, id);
  const body = await c.req.json<{ show_money?: boolean; expires_days?: number }>().catch(() => ({} as { show_money?: boolean; expires_days?: number }));
  const showMoney = Boolean(body.show_money);
  if (showMoney && !hasPerm(user, "money.view")) return c.json({ ok: false, error: "Cần quyền xem tiền để hiện tiền trên link" }, 403);
  const days = body.expires_days ? Math.round(Number(body.expires_days)) : null;
  if (days != null && (!Number.isFinite(days) || days < 1 || days > 730)) return c.json({ ok: false, error: "Số ngày hiệu lực từ 1 đến 730" }, 400);
  const now = nowIso();
  const revoked = await run(c.env.DB, "UPDATE case_portal_tokens SET revoked_at = ?, revoked_by = ? WHERE case_id = ? AND revoked_at IS NULL", now, user.id, id);
  const token = newToken();
  const tid = newId("ptk");
  const expires = days ? new Date(Date.now() + days * 86400e3).toISOString().replace(/\.\d{3}Z$/, "Z") : null;
  await run(
    c.env.DB,
    `INSERT INTO case_portal_tokens (id, case_id, token_hash, token_hint, show_money, expires_at, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    tid, id, await sha256Hex(token), token.slice(-4), showMoney ? 1 : 0, expires, user.id, now,
  );
  await writeAudit(c.env.DB, {
    user, action: "create", entityType: "portal_token", entityId: tid, caseId: id,
    summary: `Tạo link tra cứu cho ${String(cs.case_number)}${revoked.meta?.changes ? ` (thu hồi ${revoked.meta.changes} link cũ)` : ""}`,
    after: { show_money: showMoney, expires_at: expires, hint: token.slice(-4) }, request: c.req.raw,
  });
  const origin = new URL(c.req.url).origin;
  return c.json({ ok: true, data: { id: tid, url: `${origin}/tra-cuu/${token}`, token, show_money: showMoney, expires_at: expires, revoked_previous: revoked.meta?.changes ?? 0 } }, 201);
});

casePortal.patch("/:id/portal/:tid", requirePerm("portal.manage"), async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  await internalCase(c.env.DB, user, id);
  const tid = c.req.param("tid");
  const tok = await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM case_portal_tokens WHERE id = ? AND case_id = ?", tid, id);
  if (!tok || tok.revoked_at) return c.json({ ok: false, error: "Không tìm thấy link đang dùng" }, 404);
  const body = await c.req.json<{ show_money?: boolean }>().catch(() => ({} as { show_money?: boolean }));
  const showMoney = Boolean(body.show_money);
  if (showMoney && !hasPerm(user, "money.view")) return c.json({ ok: false, error: "Cần quyền xem tiền để hiện tiền trên link" }, 403);
  await run(c.env.DB, "UPDATE case_portal_tokens SET show_money = ? WHERE id = ?", showMoney ? 1 : 0, tid);
  await writeAudit(c.env.DB, { user, action: "update", entityType: "portal_token", entityId: tid, caseId: id, summary: `Link tra cứu: ${showMoney ? "hiện" : "ẩn"} tiền`, before: { show_money: tok.show_money }, after: { show_money: showMoney }, request: c.req.raw });
  return c.json({ ok: true, data: { id: tid, show_money: showMoney } });
});

casePortal.delete("/:id/portal/:tid", requirePerm("portal.manage"), async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  await internalCase(c.env.DB, user, id);
  const tid = c.req.param("tid");
  const res = await run(c.env.DB, "UPDATE case_portal_tokens SET revoked_at = ?, revoked_by = ? WHERE id = ? AND case_id = ? AND revoked_at IS NULL", nowIso(), user.id, tid, id);
  if (!res.meta?.changes) return c.json({ ok: false, error: "Không tìm thấy link đang dùng" }, 404);
  await writeAudit(c.env.DB, { user, action: "revoke", entityType: "portal_token", entityId: tid, caseId: id, summary: "Thu hồi link tra cứu", request: c.req.raw });
  return c.json({ ok: true });
});

/* ------------------------------------------------------------- Thông báo / nhắc việc */
export const notifications = new Hono<AppEnv>();

notifications.get("/", async (c) => {
  const user = c.get("user");
  const status = c.req.query("status") || "open";
  const where = status === "all" ? "" : status === "unread" ? "AND n.resolved_at IS NULL AND n.read_at IS NULL" : "AND n.resolved_at IS NULL";
  const rows = await all(
    c.env.DB,
    `SELECT n.id, n.kind, n.severity, n.case_id, n.ticket_id, n.customer_id, n.title, n.body, n.due_date, n.first_seen_at, n.last_seen_at,
            n.read_at, n.resolved_at, n.emailed_at, n.dedupe_key, cs.case_number, p.name AS pet_name, cu.full_name AS customer_name
     FROM notifications n LEFT JOIN cases cs ON cs.id = n.case_id LEFT JOIN pets p ON p.id = cs.pet_id
     LEFT JOIN customers cu ON cu.id = n.customer_id
     WHERE n.user_id = ? ${where}
       AND (n.case_id IS NULL OR NOT EXISTS (SELECT 1 FROM case_hidden h WHERE h.case_id = n.case_id))
     ORDER BY CASE WHEN n.resolved_at IS NULL THEN 0 ELSE 1 END, CASE WHEN n.read_at IS NULL THEN 0 ELSE 1 END,
              CASE n.severity WHEN 'danger' THEN 0 WHEN 'warn' THEN 1 ELSE 2 END, n.due_date, n.last_seen_at DESC
     LIMIT 200`,
    user.id,
  );
  const cnt = await first<{ unread: number; open: number }>(
    c.env.DB,
    `SELECT SUM(CASE WHEN read_at IS NULL THEN 1 ELSE 0 END) AS unread, COUNT(*) AS open FROM notifications n WHERE n.user_id = ? AND n.resolved_at IS NULL AND (n.case_id IS NULL OR NOT EXISTS (SELECT 1 FROM case_hidden h WHERE h.case_id = n.case_id))`,
    user.id,
  );
  return c.json({ ok: true, data: rows, counts: { unread: Number(cnt?.unread || 0), open: Number(cnt?.open || 0) }, kinds: REMINDER_KINDS });
});

notifications.get("/count", async (c) => {
  const cnt = await first<{ unread: number; open: number }>(
    c.env.DB,
    `SELECT SUM(CASE WHEN read_at IS NULL THEN 1 ELSE 0 END) AS unread, COUNT(*) AS open FROM notifications n WHERE n.user_id = ? AND n.resolved_at IS NULL AND (n.case_id IS NULL OR NOT EXISTS (SELECT 1 FROM case_hidden h WHERE h.case_id = n.case_id))`,
    c.get("user").id,
  );
  return c.json({ ok: true, data: { unread: Number(cnt?.unread || 0), open: Number(cnt?.open || 0) } });
});

notifications.post("/read-all", async (c) => {
  const res = await run(c.env.DB, "UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL AND resolved_at IS NULL", nowIso(), c.get("user").id);
  return c.json({ ok: true, data: { updated: res.meta?.changes ?? 0 } });
});

notifications.post("/:id/read", async (c) => {
  const res = await run(c.env.DB, "UPDATE notifications SET read_at = COALESCE(read_at, ?) WHERE id = ? AND user_id = ?", nowIso(), c.req.param("id"), c.get("user").id);
  if (!res.meta?.changes) return c.json({ ok: false, error: "Không tìm thấy thông báo" }, 404);
  return c.json({ ok: true });
});

notifications.post("/run", requirePerm("notifications.manage"), async (c) => {
  const user = c.get("user");
  const body = await c.req.json<{ date?: string }>().catch(() => ({} as { date?: string }));
  let day = todayVN();
  if (body.date) {
    if (!devMode(c.env)) return c.json({ ok: false, error: "Chỉ chạy thử theo ngày khác ở môi trường dev" }, 400);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(body.date)) return c.json({ ok: false, error: "date dạng YYYY-MM-DD" }, 400);
    day = body.date;
  }
  const res = await runReminders(c.env, "manual", user.id, day);
  await writeAudit(c.env.DB, { user, action: "run", entityType: "notification_run", entityId: res.run_id, summary: `Chạy nhắc việc: ${res.items_found} việc`, after: res, request: c.req.raw });
  return c.json({ ok: true, data: res });
});

notifications.get("/runs", requirePerm("notifications.manage"), async (c) => {
  const rows = await all(
    c.env.DB,
    `SELECT r.*, u.full_name AS run_by_name FROM notification_runs r LEFT JOIN users u ON u.id = r.run_by ORDER BY r.started_at DESC LIMIT 30`,
  );
  return c.json({ ok: true, data: rows });
});

notifications.get("/settings", requirePerm("notifications.manage"), async (c) => {
  return c.json({
    ok: true,
    data: {
      settings: await getSetting(c.env.DB, "reminders", DEFAULT_REMINDERS),
      email_binding: Boolean(c.env.EMAIL),
      cron: "30 0 * * * (07:30 giờ Việt Nam)",
      kinds: REMINDER_KINDS,
    },
  });
});

notifications.put("/settings", requirePerm("notifications.manage"), async (c) => {
  const user = c.get("user");
  const body = await c.req.json<Partial<ReminderSettings>>().catch(() => ({} as Partial<ReminderSettings>));
  const cur = await getSetting(c.env.DB, "reminders", DEFAULT_REMINDERS);
  const next: ReminderSettings = { ...cur };
  for (const k of ["enabled", "email_enabled"] as const) if (k in body) next[k] = Boolean(body[k]);
  for (const k of ["quote_followup_days", "flight_window_days", "titer_result_expected_days", "rabies_validity_days", "ticketing_deadline_days", "space_confirm_days"] as const) {
    if (k in body) {
      const n = Math.round(Number(body[k]));
      if (!Number.isFinite(n) || n < 0 || n > 1000) return c.json({ ok: false, error: `${k} phải từ 0 đến 1000` }, 400);
      next[k] = n;
    }
  }
  if ("email_from" in body) {
    const e = String(body.email_from || "").trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) return c.json({ ok: false, error: "Email gửi không hợp lệ" }, 400);
    next.email_from = e;
  }
  if ("email_from_name" in body) next.email_from_name = String(body.email_from_name || "Petvisa CRM").slice(0, 80);
  if ("app_url" in body) {
    const u = String(body.app_url || "").trim();
    if (!/^https:\/\//.test(u)) return c.json({ ok: false, error: "Đường dẫn CRM phải bắt đầu bằng https://" }, 400);
    next.app_url = u;
  }
  await putSetting(c.env.DB, "reminders", next, user.id);
  await writeAudit(c.env.DB, { user, action: "update", entityType: "app_setting", entityId: "reminders", summary: "Sửa cài đặt nhắc việc", before: cur, after: next, request: c.req.raw });
  return c.json({ ok: true, data: { settings: next, email_binding: Boolean(c.env.EMAIL) } });
});
