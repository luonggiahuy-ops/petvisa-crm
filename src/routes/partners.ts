/* Petvisa CRM v1.71 · Danh bạ đối tác / người giới thiệu nguồn khách (không cần tài khoản).
   GET    /api/partners?q=&kind=&inactive=1   danh sách + số khách đã giới thiệu
   POST   /api/partners                       thêm
   PATCH  /api/partners/:id                   sửa / khôi phục (is_active: 1)
   DELETE /api/partners/:id                   gỡ khỏi danh sách (ẩn, giữ lịch sử khách đã liên kết) */
import { Hono } from "hono";
import { all, first, run } from "../lib/db";
import { newId, nowIso } from "../lib/ids";
import { isExternalViewer } from "../lib/scope";
import { requireWrite } from "../middleware/rbac";
import type { AppUser } from "../lib/types";

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };
export const partners = new Hono<AppEnv>();

export const PARTNER_KINDS: Record<string, string> = {
  referrer: "Người giới thiệu",
  clinic: "Phòng khám thú y",
  agent: "Đại lý / CTV",
  airline: "Hãng bay / đại lý vé",
  cargo: "Vận chuyển / cargo",
  other: "Khác",
};
const FIELDS = ["kind", "name", "company", "phone", "zalo", "email", "address", "notes"] as const;

partners.use("*", async (c, next) => {
  const u = c.get("user");
  if (!u || isExternalViewer(u) || u.user_kind === "partner") return c.json({ ok: false, error: "Chỉ nhân viên Petvisa xem được danh bạ đối tác" }, 403);
  await next();
});

function clean(body: Record<string, unknown>, partial: boolean) {
  const out: Record<string, string | null> = {};
  for (const k of FIELDS) {
    if (!(k in body)) continue;
    const v = body[k] == null ? "" : String(body[k]).trim().slice(0, k === "notes" || k === "address" ? 2000 : 200);
    out[k] = v || null;
  }
  if (!partial || "name" in out) { if (!out.name) throw new Error("Thiếu tên"); }
  if ("kind" in out || !partial) { const k = out.kind || "referrer"; if (!PARTNER_KINDS[k]) throw new Error("Loại đối tác không hợp lệ"); out.kind = k; }
  return out;
}

partners.get("/", async (c) => {
  const q = String(c.req.query("q") || "").trim().toLowerCase();
  const kind = String(c.req.query("kind") || "");
  const inactive = c.req.query("inactive") === "1";
  const where: string[] = [inactive ? "p.is_active = 0" : "p.is_active = 1"];
  const args: unknown[] = [];
  if (kind && PARTNER_KINDS[kind]) { where.push("p.kind = ?"); args.push(kind); }
  if (q) {
    where.push("(lower(p.name) LIKE ? OR lower(IFNULL(p.company,'')) LIKE ? OR IFNULL(p.phone,'') LIKE ? OR IFNULL(p.zalo,'') LIKE ?)");
    args.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  }
  const rows = await all(c.env.DB,
    `SELECT p.*, u.full_name AS created_by_name,
            (SELECT COUNT(*) FROM customers cu WHERE cu.referrer_partner_id = p.id) AS customer_count,
            (SELECT COUNT(*) FROM cases cs JOIN customers cu ON cu.id = cs.customer_id
              WHERE cu.referrer_partner_id = p.id AND IFNULL(cs.is_cancelled, 0) = 0) AS case_count
       FROM partners p LEFT JOIN users u ON u.id = p.created_by
      WHERE ${where.join(" AND ")}
      ORDER BY p.name COLLATE NOCASE LIMIT 500`, ...args);
  const counts = await all<{ kind: string; n: number }>(c.env.DB, "SELECT kind, COUNT(*) AS n FROM partners WHERE is_active = 1 GROUP BY kind");
  return c.json({ ok: true, data: rows, kinds: PARTNER_KINDS, counts: Object.fromEntries(counts.map((x) => [x.kind, x.n])) });
});

partners.get("/:id", async (c) => {
  const p = await first(c.env.DB, "SELECT * FROM partners WHERE id = ?", c.req.param("id"));
  if (!p) return c.json({ ok: false, error: "Không tìm thấy" }, 404);
  const customers = await all(c.env.DB,
    `SELECT id, full_name, phone, status, created_at FROM customers WHERE referrer_partner_id = ? ORDER BY created_at DESC LIMIT 200`, c.req.param("id"));
  return c.json({ ok: true, data: { ...p, customers } });
});

partners.post("/", requireWrite, async (c) => {
  let v;
  try { v = clean(await c.req.json<Record<string, unknown>>(), false); } catch (e) { return c.json({ ok: false, error: (e as Error).message }, 400); }
  const id = newId("ptn");
  const now = nowIso();
  await run(c.env.DB,
    `INSERT INTO partners (id, kind, name, company, phone, zalo, email, address, notes, is_active, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
    id, v.kind, v.name, v.company ?? null, v.phone ?? null, v.zalo ?? null, v.email ?? null, v.address ?? null, v.notes ?? null, c.get("user").id, now, now);
  return c.json({ ok: true, data: await first(c.env.DB, "SELECT * FROM partners WHERE id = ?", id) });
});

partners.patch("/:id", requireWrite, async (c) => {
  const id = c.req.param("id");
  const cur = await first(c.env.DB, "SELECT id FROM partners WHERE id = ?", id);
  if (!cur) return c.json({ ok: false, error: "Không tìm thấy" }, 404);
  const body = await c.req.json<Record<string, unknown>>();
  let v;
  try { v = clean(body, true); } catch (e) { return c.json({ ok: false, error: (e as Error).message }, 400); }
  const sets = Object.keys(v).map((k) => `${k} = ?`);
  const args: unknown[] = Object.values(v);
  if ("is_active" in body) { sets.push("is_active = ?"); args.push(Number(body.is_active) ? 1 : 0); }
  if (!sets.length) return c.json({ ok: true, data: await first(c.env.DB, "SELECT * FROM partners WHERE id = ?", id) });
  sets.push("updated_at = ?"); args.push(nowIso());
  await run(c.env.DB, `UPDATE partners SET ${sets.join(", ")} WHERE id = ?`, ...args, id);
  return c.json({ ok: true, data: await first(c.env.DB, "SELECT * FROM partners WHERE id = ?", id) });
});

partners.delete("/:id", requireWrite, async (c) => {
  const id = c.req.param("id");
  const cur = await first(c.env.DB, "SELECT id FROM partners WHERE id = ?", id);
  if (!cur) return c.json({ ok: false, error: "Không tìm thấy" }, 404);
  await run(c.env.DB, "UPDATE partners SET is_active = 0, updated_at = ? WHERE id = ?", nowIso(), id);
  return c.json({ ok: true });
});
