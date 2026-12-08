import { Hono } from "hono";
import { writeAudit } from "../lib/audit";
import { all, first, run } from "../lib/db";
import { nowIso } from "../lib/ids";
import type { AppUser } from "../lib/types";
import { contentDisposition } from "../lib/files";
import { DEFAULT_BACKUPS, getSetting, putSetting, type BackupSettings } from "../lib/settings";
import { continueBackup, deleteBackupObjects, startBackup, type BackupRun } from "../lib/backup";
import { requirePerm } from "../middleware/rbac";

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };

export const backups = new Hono<AppEnv>();
backups.use("*", requirePerm("backups.manage"));

const PUBLIC_COLS = "id, trigger, backup_date, prefix, status, cursor_table, part_seq, rows_total, bytes_total, invocations, manifest_key, error, started_at, finished_at, deleted_at, run_by";

function progress(r: Record<string, unknown>, plan?: string) {
  let total = 0;
  try { total = (JSON.parse(String(plan || "{}")).tables || []).length; } catch { total = 0; }
  return { ...r, total_tables: total };
}

backups.get("/", async (c) => {
  const rows = await all<Record<string, unknown>>(
    c.env.DB,
    `SELECT ${PUBLIC_COLS.split(", ").map((x) => `b.${x}`).join(", ")}, b.plan_json, u.full_name AS run_by_name
     FROM backup_runs b LEFT JOIN users u ON u.id = b.run_by ORDER BY b.started_at DESC LIMIT 100`,
  );
  return c.json({
    ok: true,
    data: rows.map(({ plan_json, ...r }) => progress(r, plan_json as string)),
    settings: await getSetting<BackupSettings>(c.env.DB, "backups", DEFAULT_BACKUPS),
    schedule: "Chủ nhật 02:00 (giờ Việt Nam), chạy tiếp mỗi 5 phút tới 03:55 nếu chưa xong",
  });
});

backups.post("/", async (c) => {
  const user = c.get("user");
  const r = await startBackup(c.env, "manual", user.id);
  const res = await continueBackup(c.env, r.id);
  await writeAudit(c.env.DB, { user, action: "backup", entityType: "backup_run", entityId: r.id, summary: `Chạy sao lưu ngay (${r.backup_date})`, request: c.req.raw });
  return c.json({ ok: true, data: { id: r.id, ...res } }, 201);
});

backups.post("/:id/continue", async (c) => {
  const res = await continueBackup(c.env, c.req.param("id"));
  return c.json({ ok: true, data: { id: c.req.param("id"), ...res } });
});

backups.get("/settings", async (c) => c.json({ ok: true, data: await getSetting<BackupSettings>(c.env.DB, "backups", DEFAULT_BACKUPS) }));

backups.put("/settings", async (c) => {
  const user = c.get("user");
  const cur = await getSetting<BackupSettings>(c.env.DB, "backups", DEFAULT_BACKUPS);
  const body = await c.req.json<Partial<BackupSettings>>().catch(() => ({} as Partial<BackupSettings>));
  const next: BackupSettings = { ...cur };
  if ("enabled" in body) next.enabled = Boolean(body.enabled);
  const num = (k: "retention_weeks" | "rows_per_chunk" | "chunks_per_invocation", lo: number, hi: number) => {
    if (!(k in body)) return null;
    const n = Math.round(Number(body[k]));
    if (!Number.isFinite(n) || n < lo || n > hi) return `${k} phải từ ${lo} đến ${hi}`;
    next[k] = n;
    return null;
  };
  const err = num("retention_weeks", 1, 520) || num("rows_per_chunk", 50, 5000) || num("chunks_per_invocation", 1, 100);
  if (err) return c.json({ ok: false, error: err }, 400);
  await putSetting(c.env.DB, "backups", next, user.id);
  await writeAudit(c.env.DB, { user, action: "update", entityType: "settings", entityId: "backups", summary: "Cập nhật cài đặt sao lưu", before: cur, after: next, request: c.req.raw });
  return c.json({ ok: true, data: next });
});

backups.get("/:id", async (c) => {
  const r = await first<Record<string, unknown>>(c.env.DB, `SELECT ${PUBLIC_COLS}, plan_json FROM backup_runs WHERE id = ?`, c.req.param("id"));
  if (!r) return c.json({ ok: false, error: "Không tìm thấy bản sao lưu" }, 404);
  const parts = await all(c.env.DB, "SELECT seq, table_name, r2_key, rows, bytes, sha256 FROM backup_parts WHERE run_id = ? ORDER BY seq", r.id);
  const { plan_json, ...rest } = r;
  return c.json({ ok: true, data: { ...progress(rest, plan_json as string), parts } });
});

backups.get("/:id/manifest", async (c) => {
  const r = await first<{ manifest_key: string | null; status: string }>(c.env.DB, "SELECT manifest_key, status FROM backup_runs WHERE id = ?", c.req.param("id"));
  if (!r?.manifest_key || r.status !== "done") return c.json({ ok: false, error: "Bản sao lưu chưa hoàn tất" }, 404);
  const obj = await c.env.FILES.get(r.manifest_key);
  if (!obj) return c.json({ ok: false, error: "Không tìm thấy manifest trên R2" }, 404);
  return new Response(obj.body, { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, no-store" } });
});

/** Ghép mọi phần theo thứ tự thành một tệp restore.sql (stream, không nạp hết vào bộ nhớ). */
backups.get("/:id/download", async (c) => {
  const user = c.get("user");
  const r = await first<BackupRun>(c.env.DB, "SELECT * FROM backup_runs WHERE id = ?", c.req.param("id"));
  if (!r || r.status !== "done") return c.json({ ok: false, error: "Bản sao lưu chưa hoàn tất hoặc đã xóa" }, 404);
  const parts = await all<{ r2_key: string; seq: number }>(c.env.DB, "SELECT r2_key, seq FROM backup_parts WHERE run_id = ? ORDER BY seq", r.id);
  await writeAudit(c.env.DB, { user, action: "download", entityType: "backup_run", entityId: r.id, summary: `Tải bản sao lưu ${r.backup_date}`, request: c.req.raw });
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const enc = new TextEncoder();
  const pump = async () => {
    const w = writable.getWriter();
    try {
      await w.write(enc.encode(`-- Petvisa CRM restore.sql · ${r.backup_date} · ${r.id} · ${r.rows_total} dòng\n`));
      for (const p of parts) {
        const obj = await c.env.FILES.get(p.r2_key);
        if (!obj) throw new Error(`Thiếu tệp ${p.r2_key}`);
        const reader = obj.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          await w.write(value);
        }
      }
      await w.close();
    } catch (err) {
      await w.abort(err);
    }
  };
  c.executionCtx.waitUntil(pump());
  return new Response(readable, {
    headers: {
      "Content-Type": "application/sql; charset=utf-8",
      "Content-Disposition": contentDisposition(`petvisa-crm-restore-${r.backup_date}.sql`),
      "Cache-Control": "private, no-store",
    },
  });
});

backups.delete("/:id", async (c) => {
  const user = c.get("user");
  const r = await first<BackupRun>(c.env.DB, "SELECT * FROM backup_runs WHERE id = ?", c.req.param("id"));
  if (!r || r.status === "deleted") return c.json({ ok: false, error: "Không tìm thấy bản sao lưu" }, 404);
  if (r.status === "running" && r.lease_until && r.lease_until > nowIso()) return c.json({ ok: false, error: "Đang chạy, thử lại sau" }, 409);
  const n = await deleteBackupObjects(c.env, r.prefix);
  await run(c.env.DB, "UPDATE backup_runs SET status = 'deleted', deleted_at = ?, lease_until = NULL, updated_at = ? WHERE id = ?", nowIso(), nowIso(), r.id);
  await writeAudit(c.env.DB, { user, action: "delete", entityType: "backup_run", entityId: r.id, summary: `Xóa bản sao lưu ${r.backup_date} (${n} tệp)`, request: c.req.raw });
  return c.json({ ok: true, data: { id: r.id, deleted_objects: n } });
});
