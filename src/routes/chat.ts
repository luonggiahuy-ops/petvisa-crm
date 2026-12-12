/**
 * v1.60: chat nội bộ + Buzz (kiểu Yahoo) cho nhân viên Petvisa (không gồm đối tác).
 * Phòng: dm (1-1), group (tự tạo), company (chung cả công ty), case (chat theo ca).
 * Trình duyệt hỏi tin mới định kỳ (GET /poll, GET /rooms/:id/messages?after=) — không cần Durable Object.
 * Tin nhắn riêng, nhóm, ca và Buzz được đẩy thông báo về điện thoại (Web Push) cho người chưa đọc.
 */
import { Hono } from "hono";
import { all, first, run } from "../lib/db";
import { newId } from "../lib/ids";
/** mốc thời gian tới mili-giây để thứ tự tin nhắn không bị trùng giây */
const nowIso = () => new Date().toISOString();
import { MAX_ATTACHMENT_BYTES, allowedFileType, contentDisposition, safeName } from "../lib/files";
import { sendPushToUser } from "../lib/notify";
import { isExternalViewer } from "../lib/scope";
import type { AppUser } from "../lib/types";

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };
export const chat = new Hono<AppEnv>();

type CaseLabelRow = { id: string; case_number: string; travel_date?: string | null; case_kind?: string | null; destination_name?: string | null; pet_names?: string | null; pet_name?: string | null };

/* v1.82: tên nhóm chat của ca = tên bé + đi / về + nước đến + ngày bay, ví dụ "Mochi & Bông đi Hoa Kỳ 20/01/2027" */
export function caseRoomName(cs: CaseLabelRow | null | undefined): string {
  if (!cs) return "Ca";
  const pets = String(cs.pet_names || cs.pet_name || "").trim();
  const dest = String(cs.destination_name || "").trim();
  const m = String(cs.travel_date || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  const date = m ? `${m[3]}/${m[2]}/${m[1]}` : "";
  const verb = cs.case_kind === "import" ? "về" : "đi";
  const parts = [pets || "Bé", dest ? `${verb} ${dest}` : "", date].filter(Boolean);
  return parts.length > 1 ? parts.join(" ") : `Ca ${cs.case_number || ""}`.trim();
}

type Room = { id: string; kind: "dm" | "group" | "company" | "case"; name: string | null; case_id: string | null; dm_key: string | null; created_by: string | null; created_at: string; last_message_at: string | null };
type Msg = { id: string; room_id: string; user_id: string; kind: string; body: string | null; file_name: string | null; file_content_type: string | null; file_size_bytes: number | null; created_at: string; deleted_at: string | null; user_name?: string | null };

class ChatError extends Error { constructor(public status: number, msg: string) { super(msg); } }
const fail = (status: number, msg: string) => { throw new ChatError(status, msg); };

chat.onError((err, c) => {
  if (err instanceof ChatError) return c.json({ ok: false, error: err.message }, err.status as 400);
  const msg = String((err as Error).message || err);
  if (/no such table: chat_/i.test(msg)) return c.json({ ok: false, error: "Chưa chạy migration 0036 (chat)" }, 503);
  throw err;
});

/* đối tác bên ngoài không dùng chat nội bộ */
chat.use("*", async (c, next) => {
  const u = c.get("user");
  if (!u || isExternalViewer(u) || u.user_kind === "partner") return c.json({ ok: false, error: "Chat nội bộ chỉ dành cho nhân viên Petvisa" }, 403);
  await next();
});

const STAFF_SQL = `SELECT id, full_name, role FROM users
  WHERE is_active = 1 AND IFNULL(signup_status, 'approved') = 'approved' AND IFNULL(user_kind, 'internal') <> 'partner' AND role <> 'viewer'`;

async function staffList(db: D1Database) {
  return all<{ id: string; full_name: string; role: string }>(db, `${STAFF_SQL} ORDER BY full_name`);
}

/** Phòng chung cả công ty: luôn có đúng 1 phòng. */
async function companyRoom(db: D1Database): Promise<Room> {
  let r = await first<Room>(db, "SELECT * FROM chat_rooms WHERE kind = 'company' ORDER BY created_at LIMIT 1");
  if (!r) {
    const id = "chat_company";
    await run(db, "INSERT OR IGNORE INTO chat_rooms (id, kind, name, created_at) VALUES (?, 'company', 'Cả công ty', ?)", id, nowIso());
    r = await first<Room>(db, "SELECT * FROM chat_rooms WHERE id = ?", id);
  }
  return r as Room;
}

async function ensureMember(db: D1Database, roomId: string, userId: string) {
  await run(db, "INSERT OR IGNORE INTO chat_members (room_id, user_id, joined_at) VALUES (?, ?, ?)", roomId, userId, nowIso());
}

/** Quyền vào phòng: company/case → mọi nhân viên; dm/group → phải là thành viên. */
async function roomFor(db: D1Database, user: AppUser, roomId: string): Promise<Room> {
  const r = await first<Room>(db, "SELECT * FROM chat_rooms WHERE id = ?", roomId);
  if (!r) fail(404, "Không tìm thấy cuộc trò chuyện");
  const room = r as Room;
  if (room.kind === "company" || room.kind === "case") { await ensureMember(db, room.id, user.id); return room; }
  const m = await first(db, "SELECT 1 AS ok FROM chat_members WHERE room_id = ? AND user_id = ? AND left_at IS NULL", room.id, user.id);
  if (!m) fail(403, "Bạn không ở trong cuộc trò chuyện này");
  return room;
}

async function presentRooms(db: D1Database, user: AppUser, rooms: Room[]) {
  if (!rooms.length) return [];
  const ids = rooms.map((r) => r.id);
  const ph = ids.map(() => "?").join(",");
  const [mine, members, lasts, unread, cases] = await Promise.all([
    all<{ room_id: string; last_read_at: string | null; muted: number }>(db, `SELECT room_id, last_read_at, muted FROM chat_members WHERE user_id = ? AND room_id IN (${ph})`, user.id, ...ids),
    all<{ room_id: string; user_id: string; full_name: string }>(db, `SELECT m.room_id, m.user_id, u.full_name FROM chat_members m JOIN users u ON u.id = m.user_id WHERE m.left_at IS NULL AND m.room_id IN (${ph})`, ...ids),
    all<Msg>(db, `SELECT m.*, u.full_name AS user_name FROM chat_messages m JOIN users u ON u.id = m.user_id
      WHERE m.id IN (SELECT (SELECT id FROM chat_messages x WHERE x.room_id = r.id AND x.deleted_at IS NULL ORDER BY x.created_at DESC LIMIT 1) FROM chat_rooms r WHERE r.id IN (${ph}))`, ...ids),
    all<{ room_id: string; n: number }>(db, `SELECT m.room_id, COUNT(*) AS n FROM chat_messages m
      LEFT JOIN chat_members cm ON cm.room_id = m.room_id AND cm.user_id = ?
      WHERE m.room_id IN (${ph}) AND m.deleted_at IS NULL AND m.user_id <> ? AND (cm.last_read_at IS NULL OR m.created_at > cm.last_read_at)
      GROUP BY m.room_id`, user.id, user.id, ...ids),
    all<CaseLabelRow>(db, `SELECT cs.id, cs.case_number, cs.travel_date, cs.case_kind,
        (CASE WHEN dt.id = 'dst_other' THEN COALESCE((SELECT ap.country FROM airports ap WHERE ap.iata = cs.destination_airport), dt.country_name) ELSE dt.country_name END) AS destination_name,
        (SELECT GROUP_CONCAT(name, ' & ') FROM (SELECT p.name FROM case_pets cp JOIN pets p ON p.id = cp.pet_id WHERE cp.case_id = cs.id AND cp.removed_at IS NULL ORDER BY CASE cp.role WHEN 'primary' THEN 0 ELSE 1 END, p.name)) AS pet_names,
        (SELECT p.name FROM pets p WHERE p.id = cs.pet_id) AS pet_name
      FROM cases cs LEFT JOIN destination_templates dt ON dt.id = cs.destination_template_id
      WHERE cs.id IN (SELECT case_id FROM chat_rooms WHERE id IN (${ph}) AND case_id IS NOT NULL)`, ...ids).catch(() =>
      all<CaseLabelRow>(db, `SELECT id, case_number FROM cases WHERE id IN (SELECT case_id FROM chat_rooms WHERE id IN (${ph}) AND case_id IS NOT NULL)`, ...ids)),
  ]);
  return rooms.map((r) => {
    const mem = members.filter((m) => m.room_id === r.id);
    const other = r.kind === "dm" ? mem.find((m) => m.user_id !== user.id) : null;
    const cs = r.case_id ? cases.find((x) => x.id === r.case_id) : null;
    const name = r.kind === "dm" ? (other?.full_name || "Trò chuyện riêng")
      : r.kind === "case" ? (r.name || caseRoomName(cs))
      : r.kind === "company" ? "Cả công ty" : (r.name || mem.map((m) => m.full_name).join(", "));
    const last = lasts.find((m) => m.room_id === r.id) || null;
    const me = mine.find((m) => m.room_id === r.id);
    return {
      id: r.id, kind: r.kind, name, case_id: r.case_id, case_number: cs?.case_number || null,
      other_user_id: other?.user_id || null,
      members: mem.map((m) => ({ id: m.user_id, name: m.full_name })),
      last_message: last ? { kind: last.kind, body: last.kind === "file" ? `📎 ${last.file_name || "Tệp"}` : last.kind === "buzz" ? "BUZZ!" : (last.body || "").slice(0, 120), user_name: last.user_name, at: last.created_at } : null,
      last_message_at: r.last_message_at || r.created_at,
      unread: Number(unread.find((u) => u.room_id === r.id)?.n || 0),
      muted: Number(me?.muted || 0) === 1,
    };
  });
}

/* ---------- danh sách nhân viên (để nhắn riêng / tạo nhóm) ---------- */
chat.get("/staff", async (c) => {
  const me = c.get("user");
  const rows = await staffList(c.env.DB);
  return c.json({ ok: true, data: rows.filter((u) => u.id !== me.id).map((u) => ({ id: u.id, name: u.full_name, role: u.role })) });
});

/* ---------- các cuộc trò chuyện của tôi ---------- */
chat.get("/rooms", async (c) => {
  const user = c.get("user");
  const db = c.env.DB;
  const company = await companyRoom(db);
  await ensureMember(db, company.id, user.id);
  const rooms = await all<Room>(db, `SELECT r.* FROM chat_rooms r JOIN chat_members m ON m.room_id = r.id
    WHERE m.user_id = ? AND m.left_at IS NULL ORDER BY COALESCE(r.last_message_at, r.created_at) DESC LIMIT 100`, user.id);
  return c.json({ ok: true, data: await presentRooms(db, user, rooms) });
});

/* ---------- mở / tạo cuộc trò chuyện ---------- */
chat.post("/rooms", async (c) => {
  const user = c.get("user");
  const db = c.env.DB;
  const body = await c.req.json<{ kind?: string; user_id?: string; name?: string; member_ids?: string[]; case_id?: string }>().catch(() => ({} as Record<string, never>));
  const now = nowIso();
  let room: Room | null = null;
  if (body.kind === "company") {
    room = await companyRoom(db);
  } else if (body.kind === "dm") {
    const other = String(body.user_id || "");
    if (!other || other === user.id) fail(400, "Chọn người để nhắn");
    const ok = await first(db, `${STAFF_SQL} AND id = ?`, other);
    if (!ok) fail(400, "Người này không dùng được chat nội bộ");
    const key = [user.id, other].sort().join("|");
    room = await first<Room>(db, "SELECT * FROM chat_rooms WHERE dm_key = ?", key);
    if (!room) {
      const id = newId("chr");
      await run(db, "INSERT OR IGNORE INTO chat_rooms (id, kind, dm_key, created_by, created_at) VALUES (?, 'dm', ?, ?, ?)", id, key, user.id, now);
      room = await first<Room>(db, "SELECT * FROM chat_rooms WHERE dm_key = ?", key);
    }
    await ensureMember(db, room!.id, user.id);
    await ensureMember(db, room!.id, other);
  } else if (body.kind === "group") {
    const name = String(body.name || "").trim().slice(0, 80);
    if (!name) fail(400, "Đặt tên nhóm");
    const staff = new Set((await staffList(db)).map((u) => u.id));
    const ids = [...new Set((body.member_ids || []).map(String).filter((x) => staff.has(x) && x !== user.id))];
    if (!ids.length) fail(400, "Chọn ít nhất 1 người vào nhóm");
    const id = newId("chr");
    await run(db, "INSERT INTO chat_rooms (id, kind, name, created_by, created_at, last_message_at) VALUES (?, 'group', ?, ?, ?, ?)", id, name, user.id, now, now);
    for (const uid of [user.id, ...ids]) await ensureMember(db, id, uid);
    await run(db, "INSERT INTO chat_messages (id, room_id, user_id, kind, body, created_at) VALUES (?, ?, ?, 'system', ?, ?)", newId("chm"), id, user.id, `đã tạo nhóm "${name}"`, now);
    room = await first<Room>(db, "SELECT * FROM chat_rooms WHERE id = ?", id);
  } else if (body.kind === "case") {
    const caseId = String(body.case_id || "");
    const cs = await first<{ id: string }>(db, "SELECT id FROM cases WHERE id = ?", caseId);
    if (!cs) fail(404, "Không tìm thấy ca");
    room = await first<Room>(db, "SELECT * FROM chat_rooms WHERE case_id = ?", caseId);
    if (!room) {
      await run(db, "INSERT OR IGNORE INTO chat_rooms (id, kind, case_id, created_by, created_at) VALUES (?, 'case', ?, ?, ?)", newId("chr"), caseId, user.id, now);
      room = await first<Room>(db, "SELECT * FROM chat_rooms WHERE case_id = ?", caseId);
    }
    await ensureMember(db, room!.id, user.id);
  } else {
    fail(400, "Loại trò chuyện không hợp lệ");
  }
  const [out] = await presentRooms(db, user, [room as Room]);
  return c.json({ ok: true, data: out });
});

/* thêm người vào nhóm / đổi tên nhóm / rời nhóm */
chat.patch("/rooms/:id", async (c) => {
  const user = c.get("user");
  const db = c.env.DB;
  const room = await roomFor(db, user, c.req.param("id"));
  if (room.kind !== "group") fail(400, "Chỉ sửa được nhóm tự tạo");
  const body = await c.req.json<{ name?: string; add_ids?: string[]; leave?: boolean }>().catch(() => ({} as Record<string, never>));
  const now = nowIso();
  if (body.name && String(body.name).trim()) {
    await run(db, "UPDATE chat_rooms SET name = ? WHERE id = ?", String(body.name).trim().slice(0, 80), room.id);
  }
  if (Array.isArray(body.add_ids) && body.add_ids.length) {
    const staff = new Map((await staffList(db)).map((u) => [u.id, u.full_name]));
    const added: string[] = [];
    for (const uid of body.add_ids.map(String)) {
      if (!staff.has(uid)) continue;
      await run(db, "INSERT INTO chat_members (room_id, user_id, joined_at) VALUES (?, ?, ?) ON CONFLICT(room_id, user_id) DO UPDATE SET left_at = NULL", room.id, uid, now);
      added.push(staff.get(uid) as string);
    }
    if (added.length) await run(db, "INSERT INTO chat_messages (id, room_id, user_id, kind, body, created_at) VALUES (?, ?, ?, 'system', ?, ?)", newId("chm"), room.id, user.id, `đã thêm ${added.join(", ")}`, now);
  }
  if (body.leave) {
    await run(db, "UPDATE chat_members SET left_at = ? WHERE room_id = ? AND user_id = ?", now, room.id, user.id);
    await run(db, "INSERT INTO chat_messages (id, room_id, user_id, kind, body, created_at) VALUES (?, ?, ?, 'system', 'đã rời nhóm', ?)", newId("chm"), room.id, user.id, now);
  }
  return c.json({ ok: true });
});

/* tắt / bật thông báo của 1 cuộc trò chuyện */
chat.post("/rooms/:id/mute", async (c) => {
  const user = c.get("user");
  const room = await roomFor(c.env.DB, user, c.req.param("id"));
  const body = await c.req.json<{ muted?: boolean }>().catch(() => ({} as { muted?: boolean }));
  await run(c.env.DB, "UPDATE chat_members SET muted = ? WHERE room_id = ? AND user_id = ?", body.muted ? 1 : 0, room.id, user.id);
  return c.json({ ok: true });
});

/* ---------- tin nhắn ---------- */
function presentMsg(m: Msg) {
  return {
    id: m.id, room_id: m.room_id, user_id: m.user_id, user_name: m.user_name || null, kind: m.kind,
    body: m.deleted_at ? null : m.body, deleted: Boolean(m.deleted_at),
    file: m.kind === "file" && !m.deleted_at ? { name: m.file_name, type: m.file_content_type, size: m.file_size_bytes, url: `/api/chat/files/${m.id}` } : null,
    at: m.created_at,
  };
}

chat.get("/rooms/:id/messages", async (c) => {
  const user = c.get("user");
  const db = c.env.DB;
  const room = await roomFor(db, user, c.req.param("id"));
  const after = c.req.query("after");
  const before = c.req.query("before");
  const limit = Math.min(100, Math.max(1, Number(c.req.query("limit") || 50)));
  let rows: Msg[];
  if (after) {
    rows = await all<Msg>(db, `SELECT m.*, u.full_name AS user_name FROM chat_messages m JOIN users u ON u.id = m.user_id
      WHERE m.room_id = ? AND m.created_at > ? ORDER BY m.created_at LIMIT 200`, room.id, after);
  } else {
    rows = (await all<Msg>(db, `SELECT m.*, u.full_name AS user_name FROM chat_messages m JOIN users u ON u.id = m.user_id
      WHERE m.room_id = ? ${before ? "AND m.created_at < ?" : ""} ORDER BY m.created_at DESC LIMIT ?`, ...(before ? [room.id, before, limit] : [room.id, limit]))).reverse();
  }
  return c.json({ ok: true, data: rows.map(presentMsg), has_more: !after && rows.length === limit });
});

/** Đẩy thông báo cho thành viên (trừ người gửi, người tắt thông báo); tin thường chỉ đẩy 1 lần / 2 phút / phòng. */
async function pushToMembers(env: Env, room: Room, sender: AppUser, title: string, body: string, buzz: boolean) {
  /* v1.72: phòng chung cũng đẩy (vẫn giới hạn 1 lần / 2 phút / người) để tin nhắn mặc định báo về điện thoại */
  const now = nowIso();
  const cutoff = new Date(Date.now() - 2 * 60 * 1000).toISOString();
  const members = await all<{ user_id: string; last_push_at: string | null; muted: number }>(env.DB,
    "SELECT user_id, last_push_at, muted FROM chat_members WHERE room_id = ? AND left_at IS NULL AND user_id <> ?", room.id, sender.id);
  for (const m of members) {
    if (Number(m.muted) === 1 && !buzz) continue;
    if (!buzz && m.last_push_at && m.last_push_at > cutoff) continue;
    try {
      await sendPushToUser(env, m.user_id, { title, body, url: `/#chat=${room.id}`, tag: buzz ? `buzz-${room.id}` : `chat-${room.id}` });
      await run(env.DB, "UPDATE chat_members SET last_push_at = ? WHERE room_id = ? AND user_id = ?", now, room.id, m.user_id);
    } catch { /* thông báo đẩy lỗi không chặn tin nhắn */ }
  }
}
async function roomTitle(db: D1Database, user: AppUser, room: Room) {
  const [p] = await presentRooms(db, user, [room]);
  return room.kind === "dm" ? user.name : `${user.name} · ${p?.name || "Nhóm"}`;
}

chat.post("/rooms/:id/messages", async (c) => {
  const user = c.get("user");
  const db = c.env.DB;
  const room = await roomFor(db, user, c.req.param("id"));
  const body = await c.req.json<{ body?: string; kind?: string }>().catch(() => ({} as { body?: string; kind?: string }));
  const kind = body.kind === "buzz" ? "buzz" : "text";
  const text = String(body.body || "").trim().slice(0, 4000);
  if (kind === "text" && !text) fail(400, "Tin nhắn trống");
  const now = nowIso();
  if (kind === "buzz") {
    // chống bấm liên tục: mỗi người tối đa 1 Buzz / 10 giây / phòng
    const recent = await first(db, "SELECT 1 AS x FROM chat_messages WHERE room_id = ? AND user_id = ? AND kind = 'buzz' AND created_at > ?", room.id, user.id, new Date(Date.now() - 10000).toISOString());
    if (recent) fail(429, "Vừa Buzz rồi, chờ vài giây nhé");
  }
  const id = newId("chm");
  await run(db, "INSERT INTO chat_messages (id, room_id, user_id, kind, body, created_at) VALUES (?, ?, ?, ?, ?, ?)", id, room.id, user.id, kind, kind === "buzz" ? null : text, now);
  await run(db, "UPDATE chat_rooms SET last_message_at = ? WHERE id = ?", now, room.id);
  await run(db, "UPDATE chat_members SET last_read_at = ? WHERE room_id = ? AND user_id = ?", now, room.id, user.id);
  const title = await roomTitle(db, user, room);
  c.executionCtx.waitUntil(pushToMembers(c.env, room, user, kind === "buzz" ? `⚡ ${user.name} BUZZ bạn!` : title, kind === "buzz" ? "Mở chat để trả lời" : text.slice(0, 140), kind === "buzz"));
  const row = await first<Msg>(db, "SELECT m.*, u.full_name AS user_name FROM chat_messages m JOIN users u ON u.id = m.user_id WHERE m.id = ?", id);
  return c.json({ ok: true, data: presentMsg(row as Msg) }, 201);
});

chat.post("/rooms/:id/files", async (c) => {
  const user = c.get("user");
  const db = c.env.DB;
  const room = await roomFor(db, user, c.req.param("id"));
  const declared = Number(c.req.header("content-length") || 0);
  if (declared > MAX_ATTACHMENT_BYTES + 1024 * 1024) fail(413, "Tệp vượt quá 25 MB");
  const form = await c.req.formData();
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) fail(400, "Thiếu tệp");
  const f = file as File;
  if (f.size > MAX_ATTACHMENT_BYTES) fail(413, "Tệp vượt quá 25 MB");
  const mime = allowedFileType(f.name, f.type);
  if (!mime) fail(415, "Chỉ nhận PDF, JPG, PNG, HEIC, DOC, DOCX");
  const id = newId("chm");
  const key = `chat/${room.id}/${id}/${safeName(f.name)}`;
  await c.env.FILES.put(key, await f.arrayBuffer(), { httpMetadata: { contentType: mime as string }, customMetadata: { chatMessageId: id, uploadedBy: user.id } });
  const now = nowIso();
  const caption = String(form.get("body") || "").trim().slice(0, 1000) || null;
  await run(db, `INSERT INTO chat_messages (id, room_id, user_id, kind, body, file_r2_key, file_name, file_content_type, file_size_bytes, created_at)
    VALUES (?, ?, ?, 'file', ?, ?, ?, ?, ?, ?)`, id, room.id, user.id, caption, key, f.name, mime, f.size, now);
  await run(db, "UPDATE chat_rooms SET last_message_at = ? WHERE id = ?", now, room.id);
  await run(db, "UPDATE chat_members SET last_read_at = ? WHERE room_id = ? AND user_id = ?", now, room.id, user.id);
  const title = await roomTitle(db, user, room);
  c.executionCtx.waitUntil(pushToMembers(c.env, room, user, title, `📎 ${f.name}`, false));
  const row = await first<Msg>(db, "SELECT m.*, u.full_name AS user_name FROM chat_messages m JOIN users u ON u.id = m.user_id WHERE m.id = ?", id);
  return c.json({ ok: true, data: presentMsg(row as Msg) }, 201);
});

chat.get("/files/:id", async (c) => {
  const user = c.get("user");
  const db = c.env.DB;
  const m = await first<Msg & { file_r2_key: string | null }>(db, "SELECT * FROM chat_messages WHERE id = ?", c.req.param("id"));
  if (!m || m.kind !== "file" || m.deleted_at || !m.file_r2_key) fail(404, "Không tìm thấy tệp");
  await roomFor(db, user, m!.room_id);
  const obj = await c.env.FILES.get(m!.file_r2_key as string);
  if (!obj) fail(404, "Không tìm thấy tệp");
  const headers = new Headers();
  headers.set("Content-Type", m!.file_content_type || "application/octet-stream");
  headers.set("Content-Disposition", contentDisposition(m!.file_name || "file", c.req.query("inline") === "1"));
  headers.set("Cache-Control", "private, max-age=3600");
  headers.set("X-Content-Type-Options", "nosniff");
  return new Response(obj!.body, { headers });
});

/* xoá tin của chính mình */
chat.delete("/messages/:id", async (c) => {
  const user = c.get("user");
  const m = await first<Msg>(c.env.DB, "SELECT * FROM chat_messages WHERE id = ?", c.req.param("id"));
  if (!m) fail(404, "Không tìm thấy tin nhắn");
  if (m!.user_id !== user.id && user.role !== "admin") fail(403, "Chỉ xoá được tin của mình");
  await run(c.env.DB, "UPDATE chat_messages SET deleted_at = ? WHERE id = ?", nowIso(), m!.id);
  return c.json({ ok: true });
});

chat.post("/rooms/:id/read", async (c) => {
  const user = c.get("user");
  const room = await roomFor(c.env.DB, user, c.req.param("id"));
  await run(c.env.DB, "UPDATE chat_members SET last_read_at = ? WHERE room_id = ? AND user_id = ?", nowIso(), room.id, user.id);
  return c.json({ ok: true });
});

/* ---------- hỏi nhanh định kỳ: tổng chưa đọc + Buzz mới ---------- */
chat.get("/poll", async (c) => {
  const user = c.get("user");
  const db = c.env.DB;
  const since = c.req.query("since") || new Date(Date.now() - 60 * 1000).toISOString();
  const company = await companyRoom(db);
  await ensureMember(db, company.id, user.id);
  const [unread, buzzes, latest] = await Promise.all([
    first<{ n: number }>(db, `SELECT COUNT(*) AS n FROM chat_messages m JOIN chat_members cm ON cm.room_id = m.room_id AND cm.user_id = ? AND cm.left_at IS NULL
      WHERE m.deleted_at IS NULL AND m.user_id <> ? AND m.kind <> 'system' AND (cm.last_read_at IS NULL OR m.created_at > cm.last_read_at) AND cm.muted = 0`, user.id, user.id),
    all<{ id: string; room_id: string; user_name: string; created_at: string }>(db, `SELECT m.id, m.room_id, u.full_name AS user_name, m.created_at FROM chat_messages m
      JOIN chat_members cm ON cm.room_id = m.room_id AND cm.user_id = ? AND cm.left_at IS NULL JOIN users u ON u.id = m.user_id
      WHERE m.kind = 'buzz' AND m.user_id <> ? AND m.created_at > ? ORDER BY m.created_at`, user.id, user.id, since),
    all<{ room_id: string; at: string }>(db, `SELECT m.room_id, MAX(m.created_at) AS at FROM chat_messages m
      JOIN chat_members cm ON cm.room_id = m.room_id AND cm.user_id = ? AND cm.left_at IS NULL
      WHERE m.created_at > ? AND m.user_id <> ? GROUP BY m.room_id`, user.id, since, user.id),
  ]);
  return c.json({ ok: true, data: { now: nowIso(), unread: Number(unread?.n || 0), buzzes, changed: latest } });
});
