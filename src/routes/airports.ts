import { Hono } from "hono";
import { writeAudit } from "../lib/audit";
import { all, first, run } from "../lib/db";
import { nowIso } from "../lib/ids";
import { hasPerm } from "../lib/permissions";
import { normIata } from "../lib/airports";
import type { AppUser } from "../lib/types";

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };

/** Danh sách sân bay đi / đến (dữ liệu tham chiếu). Ẩn thay vì xóa. */
export const airports = new Hono<AppEnv>();

const COLS = "iata, name, city, country, country_code, region, is_vn, is_international, is_eu, sort_order, is_active, updated_at";

airports.get("/", async (c) => {
  // Trả cả sân bay đã ẩn (is_active = 0) để ca cũ vẫn hiện tên; ô chọn chỉ đưa ra sân bay đang hiện.
  const active = c.req.query("active") === "1";
  const rows = await all(
    c.env.DB,
    `SELECT ${COLS} FROM airports ${active ? "WHERE is_active = 1" : ""} ORDER BY is_vn DESC, sort_order, iata`,
  );
  return c.json({ ok: true, data: rows }, 200, { "Cache-Control": "private, max-age=120" });
});

function clean(body: Record<string, unknown>) {
  const s = (k: string) => (body[k] == null ? "" : String(body[k]).trim());
  return {
    name: s("name"), city: s("city"), country: s("country"),
    country_code: s("country_code").toUpperCase(), region: s("region") || null,
  };
}

airports.post("/", async (c) => {
  const user = c.get("user");
  if (!hasPerm(user, "rules.manage")) return c.json({ ok: false, error: "Chỉ Admin được thêm sân bay" }, 403);
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const iata = normIata(body.iata);
  const v = clean(body);
  if (!/^[A-Z]{3}$/.test(iata)) return c.json({ ok: false, error: "Mã IATA gồm 3 chữ cái, ví dụ SGN" }, 400);
  if (!v.city || !v.country || !/^[A-Z]{2}$/.test(v.country_code)) return c.json({ ok: false, error: "Nhập thành phố, nước và mã nước 2 chữ cái (ví dụ VN)" }, 400);
  const ex = await first(c.env.DB, "SELECT iata FROM airports WHERE iata = ?", iata);
  if (ex) return c.json({ ok: false, error: `Mã ${iata} đã có trong danh sách` }, 409);
  const now = nowIso();
  const isVn = v.country_code === "VN" ? 1 : 0;
  await run(
    c.env.DB,
    `INSERT INTO airports (iata, name, city, country, country_code, region, is_vn, is_international, is_eu, sort_order, is_active, created_by, updated_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 9000, 1, ?, ?, ?, ?)`,
    iata, v.name || `Sân bay ${v.city}`, v.city, v.country, v.country_code, v.region || (isVn ? "Việt Nam" : null), isVn,
    body.is_international === false ? 0 : 1, user.id, user.id, now, now,
  );
  await writeAudit(c.env.DB, { user, action: "create", entityType: "airport", entityId: iata, summary: `Thêm sân bay ${v.city} (${iata})`, after: { iata, ...v }, request: c.req.raw });
  return c.json({ ok: true, data: await first(c.env.DB, `SELECT ${COLS} FROM airports WHERE iata = ?`, iata) }, 201);
});

airports.patch("/:iata", async (c) => {
  const user = c.get("user");
  if (!hasPerm(user, "rules.manage")) return c.json({ ok: false, error: "Chỉ Admin được sửa sân bay" }, 403);
  const iata = normIata(c.req.param("iata"));
  const before = await first<Record<string, unknown>>(c.env.DB, `SELECT ${COLS} FROM airports WHERE iata = ?`, iata);
  if (!before) return c.json({ ok: false, error: "Không tìm thấy sân bay" }, 404);
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const sets: string[] = [];
  const params: unknown[] = [];
  for (const k of ["name", "city", "country", "region"] as const) {
    if (k in body) {
      const val = String(body[k] ?? "").trim();
      if (k !== "region" && !val) return c.json({ ok: false, error: "Không để trống tên, thành phố, nước" }, 400);
      sets.push(`${k} = ?`); params.push(val || null);
    }
  }
  if ("is_active" in body) { sets.push("is_active = ?"); params.push(body.is_active ? 1 : 0); }
  if (!sets.length) return c.json({ ok: false, error: "Không có gì để cập nhật" }, 400);
  sets.push("updated_by = ?", "updated_at = ?"); params.push(user.id, nowIso(), iata);
  await run(c.env.DB, `UPDATE airports SET ${sets.join(", ")} WHERE iata = ?`, ...params);
  const after = await first<Record<string, unknown>>(c.env.DB, `SELECT ${COLS} FROM airports WHERE iata = ?`, iata);
  const what = "is_active" in body ? (body.is_active ? "Hiện lại" : "Ẩn") : "Sửa";
  await writeAudit(c.env.DB, { user, action: "update", entityType: "airport", entityId: iata, summary: `${what} sân bay ${iata}`, before, after, request: c.req.raw });
  return c.json({ ok: true, data: after });
});
