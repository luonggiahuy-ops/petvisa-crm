import { all, first, run } from "./db";
import { addDays } from "./dates";
import { newId, nowIso } from "./ids";
import { DEFAULT_BACKUPS, getSetting, todayVN, type BackupSettings } from "./settings";

/**
 * Sao lưu toàn bộ bảng D1 thành các tệp SQL (INSERT) trên R2: backups/YYYY-MM-DD/<run_id>/
 *   00000-schema.sql        CREATE TABLE (không gồm index)
 *   00001-<bảng>.sql ...    dữ liệu, mỗi tệp tối đa rows_per_chunk dòng
 *   99999-indexes.sql       CREATE INDEX / TRIGGER / VIEW
 *   manifest.json           số dòng từng bảng, danh sách tệp, sha256
 * Chạy theo từng lượt (mỗi lượt tối đa chunks_per_invocation phần) để không vượt giới hạn CPU / thời gian của Worker;
 * cron gọi lại mỗi 5 phút trong khung giờ sao lưu, hoặc trang Quản trị gọi "Tiếp tục" cho tới khi xong.
 */

type TablePlan = { name: string; columns: string[]; rowid: boolean; pk: string[]; data: boolean };
type Plan = { tables: TablePlan[]; index_sql: string[] };

const SKIP_PREFIX = ["_cf_", "sqlite_"];
const SCHEMA_ONLY = new Set(["rate_limits", "backup_runs", "backup_parts"]);
const LEASE_SEC = 90;
const WALL_BUDGET_MS = 20_000;

const qi = (s: string) => `"${s.replace(/"/g, '""')}"`;

export function sqlValue(v: unknown): string {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "NULL";
  if (typeof v === "bigint") return v.toString();
  if (typeof v === "boolean") return v ? "1" : "0";
  if (v instanceof ArrayBuffer || ArrayBuffer.isView(v) || Array.isArray(v)) {
    const bytes = v instanceof ArrayBuffer ? new Uint8Array(v) : Array.isArray(v) ? Uint8Array.from(v as number[]) : new Uint8Array((v as ArrayBufferView).buffer);
    return `X'${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}'`;
  }
  return `'${String(v).replace(/'/g, "''")}'`;
}

async function sha256(text: string): Promise<{ hex: string; bytes: Uint8Array }> {
  const bytes = new TextEncoder().encode(text);
  const d = await crypto.subtle.digest("SHA-256", bytes);
  return { hex: [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join(""), bytes };
}

async function buildPlan(db: D1Database): Promise<{ plan: Plan; schema: string }> {
  const objs = await all<{ type: string; name: string; tbl_name: string; sql: string | null }>(
    db,
    "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'index' THEN 1 ELSE 2 END, name",
  );
  const skip = (n: string) => SKIP_PREFIX.some((p) => n.startsWith(p));
  const tables = objs.filter((o) => o.type === "table" && !skip(o.name));
  const deps = new Map<string, Set<string>>();
  const metas = new Map<string, TablePlan>();
  for (const t of tables) {
    const cols = await all<{ name: string; pk: number }>(db, `PRAGMA table_info(${qi(t.name)})`);
    let fks: { table: string }[] = [];
    try { fks = await all<{ table: string }>(db, `PRAGMA foreign_key_list(${qi(t.name)})`); } catch { fks = []; }
    deps.set(t.name, new Set(fks.map((f) => f.table).filter((x) => x !== t.name)));
    metas.set(t.name, {
      name: t.name,
      columns: cols.map((c) => c.name),
      rowid: !/WITHOUT\s+ROWID/i.test(String(t.sql)),
      pk: cols.filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk).map((c) => c.name),
      data: !SCHEMA_ONLY.has(t.name),
    });
  }
  // Thứ tự theo khóa ngoại (bảng được tham chiếu trước); vòng lặp thì giữ thứ tự tên.
  const ordered: string[] = [];
  const left = new Set(metas.keys());
  while (left.size) {
    const ready = [...left].filter((n) => [...(deps.get(n) || [])].every((d) => !left.has(d) || !metas.has(d))).sort();
    const pick = ready.length ? ready : [[...left].sort()[0]];
    for (const n of pick) { ordered.push(n); left.delete(n); }
  }
  const byName = new Map(tables.map((t) => [t.name, t]));
  const schema = [
    "-- Petvisa CRM: sao lưu D1. Khôi phục vào một database D1 MỚI, trống. Xem docs/HUONG-DAN-SETUP.md mục 17.",
    "PRAGMA defer_foreign_keys = TRUE;",
    ...ordered.map((n) => `${String(byName.get(n)?.sql).trim()};`),
    "",
  ].join("\n");
  const index_sql = objs.filter((o) => o.type !== "table" && !skip(o.name) && !skip(o.tbl_name)).map((o) => `${String(o.sql).trim()};`);
  return { plan: { tables: ordered.map((n) => metas.get(n) as TablePlan), index_sql }, schema };
}

async function putPart(env: Env, runId: string, prefix: string, seq: number, table: string | null, name: string, text: string, rows: number) {
  const { hex, bytes } = await sha256(text);
  const key = `${prefix}${String(seq).padStart(5, "0")}-${name}.sql`;
  await env.FILES.put(key, bytes, { httpMetadata: { contentType: "application/sql; charset=utf-8" }, customMetadata: { runId, sha256: hex } });
  await run(
    env.DB,
    "INSERT INTO backup_parts (id, run_id, seq, table_name, r2_key, rows, bytes, sha256, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    newId("bkpp"), runId, seq, table, key, rows, bytes.byteLength, hex, nowIso(),
  );
  return bytes.byteLength;
}

export type BackupRun = {
  id: string; trigger: string; backup_date: string; prefix: string; status: string; plan_json: string;
  cursor_table: number; cursor_rowid: number; part_seq: number; rows_total: number; bytes_total: number; invocations: number;
  lease_until: string | null; manifest_key: string | null; error: string | null; started_at: string; finished_at: string | null;
};

export async function startBackup(env: Env, trigger: "cron" | "manual", runBy: string | null, date = todayVN()): Promise<BackupRun> {
  const running = await first<BackupRun>(env.DB, "SELECT * FROM backup_runs WHERE status = 'running' ORDER BY started_at DESC LIMIT 1");
  if (running) return running;
  const { plan, schema } = await buildPlan(env.DB);
  const id = newId("bkp");
  const prefix = `backups/${date}/${id}/`;
  const now = nowIso();
  await run(
    env.DB,
    `INSERT INTO backup_runs (id, trigger, backup_date, prefix, status, plan_json, part_seq, run_by, started_at, updated_at)
     VALUES (?, ?, ?, ?, 'running', ?, 1, ?, ?, ?)`,
    id, trigger, date, prefix, JSON.stringify(plan), runBy, now, now,
  );
  const bytes = await putPart(env, id, prefix, 0, null, "schema", schema, 0);
  await run(env.DB, "UPDATE backup_runs SET bytes_total = ? WHERE id = ?", bytes, id);
  return (await first<BackupRun>(env.DB, "SELECT * FROM backup_runs WHERE id = ?", id)) as BackupRun;
}

/** Xử lý tiếp một lượt. Trả về trạng thái sau lượt. */
export async function continueBackup(env: Env, runId: string, cfgIn?: BackupSettings): Promise<{ status: string; busy?: boolean; rows: number; parts: number; done_tables: number; total_tables: number }> {
  const cfg = cfgIn || (await getSetting<BackupSettings>(env.DB, "backups", DEFAULT_BACKUPS));
  const now = nowIso();
  const lease = new Date(Date.now() + LEASE_SEC * 1000).toISOString();
  const claim = await run(
    env.DB,
    "UPDATE backup_runs SET lease_until = ?, invocations = invocations + 1, updated_at = ? WHERE id = ? AND status = 'running' AND (lease_until IS NULL OR lease_until < ?)",
    lease, now, runId, now,
  );
  const r = await first<BackupRun>(env.DB, "SELECT * FROM backup_runs WHERE id = ?", runId);
  if (!r) throw Object.assign(new Error("Không tìm thấy lượt sao lưu"), { status: 404 });
  const plan = JSON.parse(r.plan_json) as Plan;
  const base = { rows: r.rows_total, parts: r.part_seq, done_tables: Math.min(r.cursor_table, plan.tables.length), total_tables: plan.tables.length };
  if ((claim.meta?.changes ?? 0) === 0) return { status: r.status, busy: r.status === "running", ...base };
  const chunkRows = Math.min(5000, Math.max(50, Math.round(cfg.rows_per_chunk || 500)));
  const maxChunks = Math.min(100, Math.max(1, Math.round(cfg.chunks_per_invocation || 6)));
  const t0 = Date.now();
  let { cursor_table: ti, cursor_rowid: rid, part_seq: seq, rows_total: rows, bytes_total: bytes } = r;
  let chunks = 0;
  try {
    while (ti < plan.tables.length && chunks < maxChunks && Date.now() - t0 < WALL_BUDGET_MS) {
      const t = plan.tables[ti];
      if (!t.data) { ti++; rid = 0; continue; }
      const cols = t.columns.map(qi).join(", ");
      let batch: Record<string, unknown>[];
      if (t.rowid) {
        batch = await all<Record<string, unknown>>(env.DB, `SELECT rowid AS "__rid", ${cols} FROM ${qi(t.name)} WHERE rowid > ? ORDER BY rowid LIMIT ?`, rid, chunkRows);
      } else {
        const order = (t.pk.length ? t.pk : t.columns).map(qi).join(", ");
        batch = await all<Record<string, unknown>>(env.DB, `SELECT ${cols} FROM ${qi(t.name)} ORDER BY ${order} LIMIT ? OFFSET ?`, chunkRows, rid);
      }
      if (!batch.length) { ti++; rid = 0; continue; }
      const lines = batch.map((row) => `INSERT INTO ${qi(t.name)} (${cols}) VALUES (${t.columns.map((c) => sqlValue(row[c])).join(", ")});`);
      bytes += await putPart(env, r.id, r.prefix, seq, t.name, t.name.replace(/[^a-z0-9_]/gi, "_"), `${lines.join("\n")}\n`, batch.length);
      seq++;
      rows += batch.length;
      chunks++;
      rid = t.rowid ? Number(batch[batch.length - 1].__rid) : rid + batch.length;
      if (batch.length < chunkRows) { ti++; rid = 0; }
      await run(env.DB, "UPDATE backup_runs SET cursor_table = ?, cursor_rowid = ?, part_seq = ?, rows_total = ?, bytes_total = ?, updated_at = ? WHERE id = ?", ti, rid, seq, rows, bytes, nowIso(), r.id);
    }
    if (ti >= plan.tables.length) {
      bytes += await putPart(env, r.id, r.prefix, 99999, null, "indexes", `${plan.index_sql.join("\n")}\n`, 0);
      const parts = await all<{ seq: number; table_name: string | null; r2_key: string; rows: number; bytes: number; sha256: string }>(
        env.DB, "SELECT seq, table_name, r2_key, rows, bytes, sha256 FROM backup_parts WHERE run_id = ? ORDER BY seq", r.id,
      );
      const perTable: Record<string, number> = {};
      for (const t of plan.tables) perTable[t.name] = 0;
      for (const p of parts) if (p.table_name) perTable[p.table_name] = (perTable[p.table_name] || 0) + p.rows;
      const manifest = {
        app: "petvisa-crm", format: "d1-sql-parts", run_id: r.id, trigger: r.trigger, backup_date: r.backup_date,
        started_at: r.started_at, finished_at: nowIso(), total_rows: rows, total_bytes: bytes,
        tables: plan.tables.map((t) => ({ name: t.name, rows: perTable[t.name] || 0, data: t.data })),
        parts,
        restore: "Ghép các tệp .sql theo thứ tự số (hoặc tải restore.sql trong Quản trị > Sao lưu), rồi chạy: npx wrangler d1 execute <database-moi> --remote --file=restore.sql",
      };
      const mkey = `${r.prefix}manifest.json`;
      await env.FILES.put(mkey, JSON.stringify(manifest, null, 2), { httpMetadata: { contentType: "application/json" } });
      await run(env.DB, "UPDATE backup_runs SET status = 'done', cursor_table = ?, part_seq = ?, rows_total = ?, bytes_total = ?, manifest_key = ?, finished_at = ?, lease_until = NULL, updated_at = ? WHERE id = ?",
        ti, seq, rows, bytes, mkey, nowIso(), nowIso(), r.id);
      await applyRetention(env, cfg);
      return { status: "done", rows, parts: seq, done_tables: plan.tables.length, total_tables: plan.tables.length };
    }
    await run(env.DB, "UPDATE backup_runs SET lease_until = NULL, updated_at = ? WHERE id = ?", nowIso(), r.id);
    return { status: "running", rows, parts: seq, done_tables: ti, total_tables: plan.tables.length };
  } catch (err) {
    await run(env.DB, "UPDATE backup_runs SET status = 'failed', error = ?, lease_until = NULL, updated_at = ? WHERE id = ?", String((err as Error).message || err).slice(0, 500), nowIso(), r.id);
    throw err;
  }
}

export async function deleteBackupObjects(env: Env, prefix: string): Promise<number> {
  let cursor: string | undefined;
  let n = 0;
  do {
    const list = await env.FILES.list({ prefix, cursor, limit: 1000 });
    const keys = list.objects.map((o) => o.key);
    if (keys.length) await env.FILES.delete(keys);
    n += keys.length;
    cursor = list.truncated ? list.cursor : undefined;
  } while (cursor);
  return n;
}

/** Xóa bản sao lưu cũ hơn retention_weeks tuần; đánh dấu lượt treo quá 2 ngày là lỗi. */
export async function applyRetention(env: Env, cfgIn?: BackupSettings): Promise<number> {
  const cfg = cfgIn || (await getSetting<BackupSettings>(env.DB, "backups", DEFAULT_BACKUPS));
  const weeks = Math.min(520, Math.max(1, Math.round(cfg.retention_weeks || 12)));
  const cutoff = addDays(todayVN(), -weeks * 7);
  const old = await all<{ id: string; prefix: string }>(env.DB, "SELECT id, prefix FROM backup_runs WHERE status IN ('done', 'failed') AND backup_date < ?", cutoff);
  for (const o of old) {
    await deleteBackupObjects(env, o.prefix);
    await run(env.DB, "UPDATE backup_runs SET status = 'deleted', deleted_at = ?, updated_at = ? WHERE id = ?", nowIso(), nowIso(), o.id);
  }
  await run(env.DB, "UPDATE backup_runs SET status = 'failed', error = COALESCE(error, 'Quá 2 ngày chưa xong'), lease_until = NULL WHERE status = 'running' AND started_at < ?", new Date(Date.now() - 2 * 86400e3).toISOString());
  return old.length;
}

/** Cron mỗi 5 phút trong khung 02:00 - 03:55 Chủ nhật (giờ Việt Nam): bắt đầu nếu tuần này chưa có, rồi chạy tiếp tới khi xong. */
export async function backupTick(env: Env): Promise<Record<string, unknown>> {
  const cfg = await getSetting<BackupSettings>(env.DB, "backups", DEFAULT_BACKUPS);
  if (!cfg.enabled) return { skipped: "Sao lưu đang tắt" };
  const today = todayVN();
  let r = await first<BackupRun>(env.DB, "SELECT * FROM backup_runs WHERE status = 'running' ORDER BY started_at LIMIT 1");
  if (!r) {
    const doneToday = await first(env.DB, "SELECT id FROM backup_runs WHERE trigger = 'cron' AND backup_date = ? AND status IN ('done', 'running', 'failed')", today);
    if (doneToday) return { skipped: "Tuần này đã sao lưu" };
    r = await startBackup(env, "cron", null, today);
  }
  return { run_id: r.id, ...(await continueBackup(env, r.id, cfg)) };
}
