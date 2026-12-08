import { Hono, type Context } from "hono";
import { writeAudit } from "../lib/audit";
import { notifyNewTallyCustomer } from "../lib/notify";
import { all, first, run } from "../lib/db";
import { newId, nowIso } from "../lib/ids";
import type { AppUser } from "../lib/types";
import { SYSTEM_USER_ID, hasPerm } from "../lib/permissions";
import {
  DEFAULT_MAPPING,
  type TallyPayload,
  fieldText,
  ingestSubmissionFiles,
  loadMapping,
  mapSubmission,
  processSubmission,
  tallySigningSecrets,
  validateMapping,
  verifyTallySignatureAny,
} from "../lib/tally";
import { formSource, formSourceTag } from "../lib/tally-map";
import { requirePerm } from "../middleware/rbac";
import { createCaseInternal } from "./cases";

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };

export const WEBHOOK_PATH = "/api/integrations/tally/webhook";
const MAX_WEBHOOK_BYTES = 1024 * 1024;

const SYSTEM_USER: AppUser = {
  id: SYSTEM_USER_ID,
  email: "system@petvisa.internal",
  name: "Hệ thống (Tally)",
  role: "viewer",
  status: "active",
  user_kind: "internal",
  permissions: ["cases.create", "records.edit"],
};

const devMode = (env: Env) => (env.DEV_BYPASS_AUTH || "").toLowerCase() === "true";

/** Webhook công khai (ngoài Access JWT), chỉ nhận request có chữ ký Tally hợp lệ. */
export const tallyWebhook = new Hono<AppEnv>();

tallyWebhook.post("/webhook", async (c) => {
  const secrets = tallySigningSecrets(c.env);
  if (!secrets.length) {
    return c.json({ ok: false, error: "Webhook Tally chưa được bật (thiếu TALLY_SIGNING_SECRET)" }, 503);
  }
  const declared = Number(c.req.header("content-length") || 0);
  if (declared > MAX_WEBHOOK_BYTES) return c.json({ ok: false, error: "Payload quá lớn" }, 413);
  const raw = await c.req.text();
  if (raw.length > MAX_WEBHOOK_BYTES) return c.json({ ok: false, error: "Payload quá lớn" }, 413);
  const valid = await verifyTallySignatureAny(raw, c.req.header("tally-signature"), secrets);
  if (!valid) return c.json({ ok: false, error: "Chữ ký Tally không hợp lệ" }, 401);
  let payload: TallyPayload;
  try {
    payload = JSON.parse(raw) as TallyPayload;
  } catch {
    return c.json({ ok: false, error: "Body không phải JSON" }, 400);
  }
  if (payload.eventType && payload.eventType !== "FORM_RESPONSE") {
    return c.json({ ok: true, ignored: payload.eventType });
  }
  const responseId = String(payload.data?.responseId || payload.data?.submissionId || "");
  if (!responseId) return c.json({ ok: false, error: "Thiếu data.responseId" }, 400);
  const dup = await first<{ id: string }>(c.env.DB, "SELECT id FROM tally_submissions WHERE response_id = ?", responseId);
  if (dup) return c.json({ ok: true, duplicate: true, id: dup.id });
  const id = newId("tly");
  const now = nowIso();
  try {
    await run(
      c.env.DB,
      `INSERT INTO tally_submissions (id, event_id, response_id, form_id, form_name, submitted_at, raw_json, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'new', ?, ?)`,
      id,
      payload.eventId || null,
      responseId,
      payload.data?.formId || null,
      payload.data?.formName || null,
      payload.data?.createdAt || payload.createdAt || now,
      raw,
      now,
      now,
    );
  } catch {
    const again = await first<{ id: string }>(c.env.DB, "SELECT id FROM tally_submissions WHERE response_id = ?", responseId);
    return c.json({ ok: true, duplicate: true, id: again?.id ?? null });
  }
  c.set("user", SYSTEM_USER);
  let result: unknown = null;
  try {
    result = await processSubmission(c.env.DB, id, SYSTEM_USER, (body) => createCaseInternal(c, body), {}, c.req.raw, {
      onNewCustomer: async (info) => { await notifyNewTallyCustomer(c.env, info); },
    });
  } catch (err) {
    await run(c.env.DB, "UPDATE tally_submissions SET status = 'error', error = ?, updated_at = ? WHERE id = ?", (err as Error).message, nowIso(), id);
    result = { error: (err as Error).message };
  }
  await writeAudit(c.env.DB, {
    user: SYSTEM_USER,
    action: "tally_webhook",
    entityType: "tally_submission",
    entityId: id,
    summary: `Nhận bài nộp Tally ${responseId} (${payload.data?.formName || payload.data?.formId || "form"})`,
    after: result,
    request: c.req.raw,
  });
  const job = ingestSubmissionFiles(c.env, id, devMode(c.env)).catch((err) => console.error("tally files", err));
  try {
    c.executionCtx.waitUntil(job);
  } catch {
    await job;
  }
  return c.json({ ok: true, id, result });
});

/** Hộp thư "Hồ sơ từ Tally" cho nhân viên. */
export const tally = new Hono<AppEnv>();

tally.get("/settings", requirePerm("settings.manage"), async (c) => {
  const mapping = await loadMapping(c.env.DB);
  const row = await first<{ updated_at: string; updated_by: string | null }>(c.env.DB, "SELECT updated_at, updated_by FROM app_settings WHERE key = 'tally_mapping'");
  const origin = new URL(c.req.url).origin;
  return c.json({
    ok: true,
    data: {
      mapping,
      default_mapping: DEFAULT_MAPPING,
      webhook_url: `${origin}${WEBHOOK_PATH}`,
      secret_configured: Boolean(tallySigningSecrets(c.env).length),
      secret_2_configured: Boolean(c.env.TALLY_SIGNING_SECRET_2 || (c.env.TALLY_SIGNING_SECRETS && String(c.env.TALLY_SIGNING_SECRETS).includes(","))),
      forms: [
        { id: "pexZzZ", source: "tally_en", label: "Form Tally tiếng Anh", url: "https://tally.so/r/pexZzZ" },
        { id: "MeZzyE", source: "tally_vi", label: "Form Tally tiếng Việt", url: "https://tally.so/r/MeZzyE" },
        { id: "X55EpV", source: "tally_checklist", label: "Tally checklist", url: "https://tally.so/r/X55EpV" },
      ],
      updated_at: row?.updated_at ?? null,
    },
  });
});

tally.put("/settings", requirePerm("settings.manage"), async (c) => {
  const user = c.get("user");
  const body = await c.req.json<{ mapping?: unknown }>().catch(() => ({} as { mapping?: unknown }));
  let mapping;
  try {
    mapping = validateMapping(typeof body.mapping === "string" ? JSON.parse(body.mapping) : body.mapping);
  } catch (err) {
    return c.json({ ok: false, error: `Mapping không hợp lệ: ${(err as Error).message}` }, 400);
  }
  if (mapping.default_assignee_id) {
    const u = await first(c.env.DB, "SELECT id FROM users WHERE id = ? AND is_active = 1", mapping.default_assignee_id);
    if (!u) return c.json({ ok: false, error: "default_assignee_id không phải nhân viên đang hoạt động" }, 400);
  }
  const before = await loadMapping(c.env.DB);
  const now = nowIso();
  await run(
    c.env.DB,
    `INSERT INTO app_settings (key, value_json, updated_by, updated_at) VALUES ('tally_mapping', ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    JSON.stringify(mapping),
    user.id,
    now,
  );
  await writeAudit(c.env.DB, { user, action: "update", entityType: "setting", entityId: "tally_mapping", summary: "Cập nhật mapping Tally", before, after: mapping, request: c.req.raw });
  return c.json({ ok: true, data: { mapping, updated_at: now } });
});

/** Thử mapping với một payload mẫu (không lưu). */
tally.post("/preview", requirePerm("settings.manage", "tally.review"), async (c) => {
  const body = await c.req.json<{ payload?: TallyPayload; mapping?: unknown }>().catch(() => ({} as { payload?: TallyPayload }));
  if (!body.payload) return c.json({ ok: false, error: "Thiếu payload" }, 400);
  let mapping = await loadMapping(c.env.DB);
  if ((body as { mapping?: unknown }).mapping) {
    try {
      mapping = validateMapping((body as { mapping?: unknown }).mapping);
    } catch (err) {
      return c.json({ ok: false, error: (err as Error).message }, 400);
    }
  }
  return c.json({ ok: true, data: await mapSubmission(c.env.DB, body.payload, mapping) });
});

tally.use("/submissions/*", requirePerm("tally.review"));
tally.use("/submissions", requirePerm("tally.review"));

tally.get("/submissions", async (c) => {
  const status = c.req.query("status") || "open";
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (status === "open") clauses.push("s.status IN ('new', 'error')");
  else if (status !== "all") {
    clauses.push("s.status = ?");
    params.push(status);
  }
  if (c.req.query("assigned") === "me") {
    clauses.push("s.assigned_to = ?");
    params.push(c.get("user").id);
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const cols = await all<{ name: string }>(c.env.DB, "PRAGMA table_info(tally_submissions)");
  const srcCol = cols.some((x) => x.name === "form_source") ? "s.form_source" : "NULL AS form_source";
  const rows = await all<Record<string, unknown>>(
    c.env.DB,
    `SELECT s.id, s.response_id, s.form_id, s.form_name, ${srcCol}, s.submitted_at, s.status, s.customer_id, s.pet_id, s.case_id, s.customer_match,
            s.assigned_to, s.review_note, s.error, s.mapped_json, s.result_json, s.created_at,
            cu.full_name AS customer_name, cu.phone AS customer_phone, p.name AS pet_name, cs.case_number,
            au.full_name AS assigned_name,
            (SELECT COUNT(*) FROM attachments a WHERE a.tally_submission_id = s.id AND a.deleted_at IS NULL AND a.kind = 'file') AS file_count
     FROM tally_submissions s
     LEFT JOIN customers cu ON cu.id = s.customer_id
     LEFT JOIN pets p ON p.id = s.pet_id
     LEFT JOIN cases cs ON cs.id = s.case_id
     LEFT JOIN users au ON au.id = s.assigned_to
     ${where}
     ORDER BY s.created_at DESC LIMIT 200`,
    ...params,
  );
  const data = rows.map((r) => {
    const mapped = r.mapped_json ? JSON.parse(String(r.mapped_json)) : null;
    const result = r.result_json ? JSON.parse(String(r.result_json)) : null;
    const { mapped_json: _m, result_json: _r, ...rest } = r;
    const src = formSource(rest.form_id ? String(rest.form_id) : null, rest.form_name ? String(rest.form_name) : null);
    const formSourceCode = rest.form_source ? String(rest.form_source) : src.code;
    return { ...rest, form_source: formSourceCode, form_source_label: src.label, form_source_tag: formSourceTag(src), mapped_customer: mapped?.customer ?? null, mapped_pet: mapped?.pet ?? null, destination_text: mapped?.destination_text ?? null, warnings: result?.warnings ?? [] };
  });
  return c.json({ ok: true, data });
});

async function loadSubmission(c: Context<AppEnv>, id: string) {
  const row = await first<Record<string, unknown>>(
    c.env.DB,
    `SELECT s.*, cu.full_name AS customer_name, p.name AS pet_name, cs.case_number, au.full_name AS assigned_name, rb.full_name AS reviewed_by_name
     FROM tally_submissions s
     LEFT JOIN customers cu ON cu.id = s.customer_id
     LEFT JOIN pets p ON p.id = s.pet_id
     LEFT JOIN cases cs ON cs.id = s.case_id
     LEFT JOIN users au ON au.id = s.assigned_to
     LEFT JOIN users rb ON rb.id = s.reviewed_by
     WHERE s.id = ?`,
    id,
  );
  if (!row) return null;
  const payload = JSON.parse(String(row.raw_json)) as TallyPayload;
  const fields = (payload.data?.fields || []).map((f) => ({ key: f.key, label: f.label || f.key, type: f.type, text: fieldText(f) }));
  const attachments = await all(
    c.env.DB,
    `SELECT id, kind, label, url, file_name, content_type, size_bytes, case_id, pet_id, created_at FROM attachments
     WHERE tally_submission_id = ? AND deleted_at IS NULL ORDER BY kind, created_at`,
    id,
  );
  const { raw_json: _raw, ...rest } = row;
  return {
    ...rest,
    mapped: row.mapped_json ? JSON.parse(String(row.mapped_json)) : null,
    result: row.result_json ? JSON.parse(String(row.result_json)) : null,
    mapped_json: undefined,
    result_json: undefined,
    fields,
    preview_url: payload.data?.submissionPreviewUrl ?? null,
    attachments,
  };
}

tally.get("/submissions/:id", async (c) => {
  const data = await loadSubmission(c, c.req.param("id"));
  if (!data) return c.json({ ok: false, error: "Không tìm thấy bài nộp" }, 404);
  return c.json({ ok: true, data });
});

tally.patch("/submissions/:id", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const existing = await first<Record<string, unknown>>(c.env.DB, "SELECT id, status, assigned_to, review_note FROM tally_submissions WHERE id = ?", id);
  if (!existing) return c.json({ ok: false, error: "Không tìm thấy bài nộp" }, 404);
  const body = await c.req.json<{ status?: string; assigned_to?: string | null; review_note?: string | null }>().catch(() => ({} as Record<string, never>));
  const sets: string[] = [];
  const params: unknown[] = [];
  if (body.status !== undefined) {
    if (!["new", "reviewed", "dismissed"].includes(String(body.status))) return c.json({ ok: false, error: "status phải là new, reviewed hoặc dismissed" }, 400);
    sets.push("status = ?");
    params.push(body.status);
    if (body.status !== "new") {
      sets.push("reviewed_by = ?", "reviewed_at = ?");
      params.push(user.id, nowIso());
    }
  }
  if (body.assigned_to !== undefined) {
    if (body.assigned_to) {
      const u = await first(c.env.DB, "SELECT id FROM users WHERE id = ? AND is_active = 1", body.assigned_to);
      if (!u) return c.json({ ok: false, error: "Không tìm thấy nhân viên" }, 400);
    }
    sets.push("assigned_to = ?");
    params.push(body.assigned_to || null);
  }
  if (body.review_note !== undefined) {
    sets.push("review_note = ?");
    params.push(body.review_note ? String(body.review_note) : null);
  }
  if (!sets.length) return c.json({ ok: false, error: "Không có gì để cập nhật" }, 400);
  sets.push("updated_at = ?");
  params.push(nowIso(), id);
  await run(c.env.DB, `UPDATE tally_submissions SET ${sets.join(", ")} WHERE id = ?`, ...params);
  await writeAudit(c.env.DB, { user, action: "update", entityType: "tally_submission", entityId: id, summary: "Cập nhật bài nộp Tally", before: existing, after: body, request: c.req.raw });
  return c.json({ ok: true, data: await loadSubmission(c, id) });
});

/** Xử lý lại sau khi sửa mapping hoặc chọn khách / điểm đến thủ công. */
tally.post("/submissions/:id/reprocess", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const found = await first(c.env.DB, "SELECT id FROM tally_submissions WHERE id = ?", id);
  if (!found) return c.json({ ok: false, error: "Không tìm thấy bài nộp" }, 404);
  const body = await c.req.json<{ customer_id?: string; destination_id?: string; create_case?: boolean }>().catch(() => ({} as Record<string, never>));
  if (body.customer_id || body.destination_id || body.create_case) {
    if (!hasPerm(user, "records.edit")) return c.json({ ok: false, error: "Cần quyền sửa khách / hồ sơ" }, 403);
  }
  if (body.destination_id) {
    const d = await first(c.env.DB, "SELECT id FROM destination_templates WHERE id = ?", body.destination_id);
    if (!d) return c.json({ ok: false, error: "Không tìm thấy điểm đến" }, 400);
  }
  let result;
  try {
    result = await processSubmission(c.env.DB, id, user, (b) => createCaseInternal(c, b), body, c.req.raw);
  } catch (err) {
    const status = (err as Error & { status?: number }).status;
    if (status) throw err;
    return c.json({ ok: false, error: (err as Error).message }, 400);
  }
  await run(c.env.DB, "UPDATE tally_submissions SET status = CASE WHEN status = 'error' THEN 'new' ELSE status END WHERE id = ?", id);
  await ingestSubmissionFiles(c.env, id, devMode(c.env));
  await writeAudit(c.env.DB, { user, action: "reprocess", entityType: "tally_submission", entityId: id, summary: "Xử lý lại bài nộp Tally", after: result, request: c.req.raw });
  return c.json({ ok: true, data: await loadSubmission(c, id) });
});

/** Gắn bài nộp vào một hồ sơ có sẵn. */
tally.post("/submissions/:id/link-case", async (c) => {
  const user = c.get("user");
  if (!hasPerm(user, "records.edit")) return c.json({ ok: false, error: "Cần quyền sửa hồ sơ" }, 403);
  const id = c.req.param("id");
  const body = await c.req.json<{ case_id?: string }>().catch(() => ({} as { case_id?: string }));
  const cs = await first<{ id: string; customer_id: string; pet_id: string }>(c.env.DB, "SELECT id, customer_id, pet_id FROM cases WHERE id = ?", body.case_id || "");
  if (!cs) return c.json({ ok: false, error: "Không tìm thấy hồ sơ" }, 404);
  const sub = await first(c.env.DB, "SELECT id FROM tally_submissions WHERE id = ?", id);
  if (!sub) return c.json({ ok: false, error: "Không tìm thấy bài nộp" }, 404);
  await run(
    c.env.DB,
    "UPDATE tally_submissions SET case_id = ?, customer_id = COALESCE(customer_id, ?), pet_id = COALESCE(pet_id, ?), updated_at = ? WHERE id = ?",
    cs.id, cs.customer_id, cs.pet_id, nowIso(), id,
  );
  await run(c.env.DB, "UPDATE attachments SET case_id = ?, pet_id = COALESCE(pet_id, ?) WHERE tally_submission_id = ?", cs.id, cs.pet_id, id);
  await writeAudit(c.env.DB, { user, action: "link", entityType: "tally_submission", entityId: id, caseId: cs.id, summary: "Gắn bài nộp Tally vào hồ sơ", request: c.req.raw });
  return c.json({ ok: true, data: await loadSubmission(c, id) });
});
