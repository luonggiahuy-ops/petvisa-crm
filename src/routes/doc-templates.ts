import { Hono } from "hono";
import { writeAudit } from "../lib/audit";
import { all, first, run } from "../lib/db";
import { newId, nowIso } from "../lib/ids";
import type { AppUser } from "../lib/types";
import { requireRole } from "../middleware/rbac";
import {
  DOC_KIND_LABELS,
  DOC_KINDS,
  DOC_SPECIES,
  applyOpenCases,
  docTemplatesReady,
  listApplicableItems,
  loadTemplate,
  loadTemplates,
  matchTemplate,
  parseDocKind,
} from "../lib/doc-templates";
import { PREPARED_BY, PREPARED_BY_LABELS } from "../lib/checklist";

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };

export const docTemplatesAdmin = new Hono<AppEnv>();

const adminOnly = requireRole("admin");
docTemplatesAdmin.use("*", adminOnly);

function bad(m: string, status = 400): never {
  throw Object.assign(new Error(m), { status });
}

async function destOptions(db: D1Database) {
  return all<{ id: string; country_name: string; country_code: string }>(
    db,
    "SELECT id, country_name, country_code FROM destination_templates ORDER BY country_name",
  );
}

function parseDestIds(body: Record<string, unknown>, destAny: number): string[] {
  const raw = body.destination_ids ?? body.destinations;
  if (destAny) return [];
  if (!Array.isArray(raw) || !raw.length) bad("Chọn ít nhất một điểm đến, hoặc chọn mọi điểm đến");
  return [...new Set(raw.map((x) => String(x)))];
}

async function replaceDests(db: D1Database, templateId: string, destAny: number, destIds: string[]) {
  await run(db, "DELETE FROM ck_template_destinations WHERE template_id = ?", templateId);
  if (destAny) return;
  for (const id of destIds) {
    const ok = await first(db, "SELECT id FROM destination_templates WHERE id = ?", id);
    if (!ok) bad(`Điểm đến không tồn tại: ${id}`);
    await run(db, "INSERT OR IGNORE INTO ck_template_destinations (template_id, destination_template_id) VALUES (?, ?)", templateId, id);
  }
}

docTemplatesAdmin.get("/", async (c) => {
  if (!(await docTemplatesReady(c.env.DB))) return c.json({ ok: false, error: "Chưa chạy migration template checklist" }, 503);
  const includeHidden = c.req.query("include_hidden") === "1";
  const templates = await loadTemplates(c.env.DB, { includeHidden });
  return c.json({
    ok: true,
    data: {
      templates,
      kinds: DOC_KINDS.map((k) => ({ id: k, label: DOC_KIND_LABELS[k] })),
      species: DOC_SPECIES,
      prepared_by: PREPARED_BY.map((k) => ({ id: k, label: PREPARED_BY_LABELS[k] })),
      destinations: await destOptions(c.env.DB),
    },
  });
});

docTemplatesAdmin.get("/match", async (c) => {
  const hit = await matchTemplate(c.env.DB, {
    destination_template_id: c.req.query("destination_id") || null,
    case_kind: c.req.query("case_kind") || "export",
    species: c.req.query("species") || "all",
  });
  const { items } = hit
    ? await listApplicableItems(c.env.DB, {
        destination_template_id: c.req.query("destination_id") || null,
        case_kind: c.req.query("case_kind") || "export",
        species: c.req.query("species") || "all",
        travel_mode: c.req.query("travel_mode") || "tbd",
      })
    : { items: [] };
  return c.json({ ok: true, data: { template: hit?.template ?? null, score: hit?.score ?? null, items } });
});

docTemplatesAdmin.get("/:id", async (c) => {
  const t = await loadTemplate(c.env.DB, c.req.param("id"));
  if (!t) return c.json({ ok: false, error: "Không thấy template" }, 404);
  return c.json({
    ok: true,
    data: {
      template: t,
      kinds: DOC_KINDS.map((k) => ({ id: k, label: DOC_KIND_LABELS[k] })),
      species: DOC_SPECIES,
      prepared_by: PREPARED_BY.map((k) => ({ id: k, label: PREPARED_BY_LABELS[k] })),
      destinations: await destOptions(c.env.DB),
    },
  });
});

docTemplatesAdmin.post("/", async (c) => {
  const user = c.get("user");
  const body = await c.req.json<Record<string, unknown>>();
  const name = String(body.name || "").trim();
  if (!name) bad("Thiếu tên template");
  const kind = parseDocKind(body.case_kind, "export");
  const species = DOC_SPECIES.includes(String(body.species) as (typeof DOC_SPECIES)[number]) ? String(body.species) : "all";
  const destAny = body.dest_any === true || body.dest_any === 1 || body.dest_any === "1" ? 1 : 0;
  const destIds = parseDestIds(body, destAny);
  const now = nowIso();
  const id = newId("dtpl");
  await run(
    c.env.DB,
    `INSERT INTO ck_templates (id, name, description, case_kind, species, dest_any, is_active, sort_order, source_kind, created_by, updated_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?, 'custom', ?, ?, ?, ?)`,
    id, name.slice(0, 200), body.description ? String(body.description).slice(0, 1000) : null,
    kind, species, destAny, Math.round(Number(body.sort_order) || 0), user.id, user.id, now, now,
  );
  await replaceDests(c.env.DB, id, destAny, destIds);
  await writeAudit(c.env.DB, { user, action: "create", entityType: "doc_template", entityId: id, summary: `Tạo template checklist ${name}`, request: c.req.raw });
  return c.json({ ok: true, data: await loadTemplate(c.env.DB, id) }, 201);
});

docTemplatesAdmin.patch("/:id", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const t = await loadTemplate(c.env.DB, id);
  if (!t) return c.json({ ok: false, error: "Không thấy template" }, 404);
  const body = await c.req.json<Record<string, unknown>>();
  const sets: string[] = [];
  const vals: unknown[] = [];
  if ("name" in body) {
    const name = String(body.name || "").trim();
    if (!name) bad("Thiếu tên template");
    sets.push("name = ?"); vals.push(name.slice(0, 200));
  }
  if ("description" in body) { sets.push("description = ?"); vals.push(body.description ? String(body.description).slice(0, 1000) : null); }
  if ("case_kind" in body) { sets.push("case_kind = ?"); vals.push(parseDocKind(body.case_kind, t.case_kind)); }
  if ("species" in body) {
    if (!DOC_SPECIES.includes(String(body.species) as (typeof DOC_SPECIES)[number])) bad("Loài không hợp lệ");
    sets.push("species = ?"); vals.push(String(body.species));
  }
  let destAny = Number(t.dest_any);
  if ("dest_any" in body) {
    destAny = body.dest_any === true || body.dest_any === 1 || body.dest_any === "1" ? 1 : 0;
    sets.push("dest_any = ?"); vals.push(destAny);
  }
  if ("sort_order" in body) { sets.push("sort_order = ?"); vals.push(Math.round(Number(body.sort_order) || 0)); }
  if ("is_active" in body) { sets.push("is_active = ?"); vals.push(body.is_active ? 1 : 0); }
  if (!sets.length && !("destination_ids" in body) && !("destinations" in body)) bad("Không có thay đổi");
  const now = nowIso();
  if (sets.length) {
    sets.push("updated_by = ?", "updated_at = ?");
    vals.push(user.id, now, id);
    await run(c.env.DB, `UPDATE ck_templates SET ${sets.join(", ")} WHERE id = ?`, ...vals);
  }
  if ("destination_ids" in body || "destinations" in body || "dest_any" in body) {
    await replaceDests(c.env.DB, id, destAny, destAny ? [] : parseDestIds({ ...body, dest_any: destAny }, destAny));
    await run(c.env.DB, "UPDATE ck_templates SET updated_by = ?, updated_at = ? WHERE id = ?", user.id, now, id);
  }
  await writeAudit(c.env.DB, { user, action: "update", entityType: "doc_template", entityId: id, summary: `Sửa template checklist ${t.name}`, request: c.req.raw });
  return c.json({ ok: true, data: await loadTemplate(c.env.DB, id) });
});

/** Ẩn template, không xóa. Checklist đã gắn trên ca giữ nguyên. */
docTemplatesAdmin.delete("/:id", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const t = await loadTemplate(c.env.DB, id);
  if (!t) return c.json({ ok: false, error: "Không thấy template" }, 404);
  await run(c.env.DB, "UPDATE ck_templates SET is_active = 0, updated_by = ?, updated_at = ? WHERE id = ?", user.id, nowIso(), id);
  await writeAudit(c.env.DB, { user, action: "update", entityType: "doc_template", entityId: id, summary: `Ẩn template checklist ${t.name}`, request: c.req.raw });
  return c.json({ ok: true, data: { id, is_active: 0 } });
});

docTemplatesAdmin.post("/:id/apply-open-cases", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const t = await loadTemplate(c.env.DB, id);
  if (!t) return c.json({ ok: false, error: "Không thấy template" }, 404);
  if (!t.is_active) return c.json({ ok: false, error: "Template đang ẩn, không áp dụng lên ca mở" }, 400);
  const result = await applyOpenCases(c.env.DB, id);
  await writeAudit(c.env.DB, { user, action: "update", entityType: "doc_template", entityId: id, summary: `Bổ sung checklist còn thiếu trên ${result.cases} ca đang mở (${result.created} mục mới)`, after: result, request: c.req.raw });
  return c.json({ ok: true, data: result });
});

function parseItemBody(body: Record<string, unknown>, partial: boolean): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!partial || "label" in body) {
    const label = String(body.label || "").trim();
    if (!label) bad("Thiếu tên giấy tờ");
    out.label = label.slice(0, 200);
  }
  if (!partial || "item_key" in body) {
    const key = String(body.item_key || body.label || "")
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "")
      .slice(0, 80);
    if (!key) bad("Thiếu mã giấy tờ");
    out.item_key = key;
  }
  if ("description" in body) out.description = body.description ? String(body.description).slice(0, 2000) : null;
  if ("customer_guidance" in body) out.customer_guidance = body.customer_guidance ? String(body.customer_guidance).slice(0, 2000) : null;
  if (!partial || "species" in body) {
    const s = String(body.species || "all");
    if (!DOC_SPECIES.includes(s as (typeof DOC_SPECIES)[number])) bad("Loài không hợp lệ");
    out.species = s;
  }
  if ("customer_provides" in body) out.customer_provides = body.customer_provides ? 1 : 0;
  if ("is_required" in body) out.is_required = body.is_required ? 1 : 0;
  if ("sort_order" in body) out.sort_order = Math.round(Number(body.sort_order) || 0);
  if ("is_active" in body) out.is_active = body.is_active ? 1 : 0;
  if ("prepared_by" in body) {
    const p = body.prepared_by ? String(body.prepared_by) : null;
    if (p && !PREPARED_BY.includes(p as (typeof PREPARED_BY)[number])) bad("Người chuẩn bị không hợp lệ");
    out.prepared_by = p;
    if (p === "parent") out.customer_provides = 1;
    if (p === "petvisa") out.customer_provides = 0;
  }
  if ("travel_modes" in body) out.travel_modes = body.travel_modes ? String(body.travel_modes) : null;
  if ("due_days_before_flight" in body) {
    const n = body.due_days_before_flight;
    out.due_days_before_flight = n === null || n === "" ? null : Math.round(Number(n));
  }
  if ("needs_confirm" in body) out.needs_confirm = body.needs_confirm ? 1 : 0;
  if ("applies_to" in body) {
    if (!["case", "pet"].includes(String(body.applies_to))) bad("Phạm vi giấy tờ không hợp lệ");
    out.applies_to = String(body.applies_to);
  }
  return out;
}

docTemplatesAdmin.post("/:id/items", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const t = await loadTemplate(c.env.DB, id);
  if (!t) return c.json({ ok: false, error: "Không thấy template" }, 404);
  const body = await c.req.json<Record<string, unknown>>();
  const fields = parseItemBody(body, false);
  const now = nowIso();
  const itemId = newId("dti");
  const cols = Object.keys(fields);
  await run(
    c.env.DB,
    `INSERT INTO ck_template_items (id, template_id, ${cols.join(", ")}, created_at, updated_at)
     VALUES (?, ?, ${cols.map(() => "?").join(", ")}, ?, ?)`,
    itemId, id, ...cols.map((k) => fields[k]), now, now,
  );
  await run(c.env.DB, "UPDATE ck_templates SET updated_by = ?, updated_at = ? WHERE id = ?", user.id, now, id);
  await writeAudit(c.env.DB, { user, action: "create", entityType: "doc_template_item", entityId: itemId, summary: `Thêm giấy tờ ${fields.label} vào ${t.name}`, request: c.req.raw });
  return c.json({ ok: true, data: await loadTemplate(c.env.DB, id) }, 201);
});

docTemplatesAdmin.patch("/:id/items/:itemId", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const itemId = c.req.param("itemId");
  const t = await loadTemplate(c.env.DB, id);
  if (!t) return c.json({ ok: false, error: "Không thấy template" }, 404);
  const item = t.items.find((i) => i.id === itemId);
  if (!item) return c.json({ ok: false, error: "Không thấy giấy tờ trong template" }, 404);
  const body = await c.req.json<Record<string, unknown>>();
  const fields = parseItemBody(body, true);
  const keys = Object.keys(fields);
  if (!keys.length) bad("Không có thay đổi");
  const now = nowIso();
  await run(c.env.DB, `UPDATE ck_template_items SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ? AND template_id = ?`, ...keys.map((k) => fields[k]), now, itemId, id);
  await run(c.env.DB, "UPDATE ck_templates SET updated_by = ?, updated_at = ? WHERE id = ?", user.id, now, id);
  await writeAudit(c.env.DB, { user, action: "update", entityType: "doc_template_item", entityId: itemId, summary: `Sửa giấy tờ trong ${t.name}`, request: c.req.raw });
  return c.json({ ok: true, data: await loadTemplate(c.env.DB, id) });
});

/** Ẩn giấy tờ trong template, không xóa. */
docTemplatesAdmin.delete("/:id/items/:itemId", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const itemId = c.req.param("itemId");
  const t = await loadTemplate(c.env.DB, id);
  if (!t) return c.json({ ok: false, error: "Không thấy template" }, 404);
  const item = t.items.find((i) => i.id === itemId);
  if (!item) return c.json({ ok: false, error: "Không thấy giấy tờ trong template" }, 404);
  await run(c.env.DB, "UPDATE ck_template_items SET is_active = 0, updated_at = ? WHERE id = ? AND template_id = ?", nowIso(), itemId, id);
  await run(c.env.DB, "UPDATE ck_templates SET updated_by = ?, updated_at = ? WHERE id = ?", user.id, nowIso(), id);
  await writeAudit(c.env.DB, { user, action: "update", entityType: "doc_template_item", entityId: itemId, summary: `Ẩn giấy tờ ${item.label} trong ${t.name}`, request: c.req.raw });
  return c.json({ ok: true, data: await loadTemplate(c.env.DB, id) });
});

docTemplatesAdmin.post("/:id/items/reorder", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const t = await loadTemplate(c.env.DB, id);
  if (!t) return c.json({ ok: false, error: "Không thấy template" }, 404);
  const body = await c.req.json<{ ids?: string[] }>();
  const ids = Array.isArray(body.ids) ? body.ids.map(String) : [];
  if (!ids.length) bad("Thiếu danh sách thứ tự");
  const now = nowIso();
  let i = 0;
  for (const itemId of ids) {
    await run(c.env.DB, "UPDATE ck_template_items SET sort_order = ?, updated_at = ? WHERE id = ? AND template_id = ?", i++, now, itemId, id);
  }
  await run(c.env.DB, "UPDATE ck_templates SET updated_by = ?, updated_at = ? WHERE id = ?", user.id, now, id);
  return c.json({ ok: true, data: await loadTemplate(c.env.DB, id) });
});
