import { Hono } from "hono";
import { writeAudit } from "../lib/audit";
import { all, first, run } from "../lib/db";
import { newId, nowIso } from "../lib/ids";
import type { AppUser } from "../lib/types";
import { hasPerm } from "../lib/permissions";
import { RULE_TYPES, evaluateCases } from "../lib/rules";
import { CHECKLIST_LABELS, CHECKLIST_STATUSES, PREPARED_BY, PREPARED_BY_LABELS, TRAVEL_MODE_LABELS, buildRequestMessage, checklistGaps, parseTravelModes, speciesMismatch, syncChecklistSpecies } from "../lib/checklist";
import { casePetsReady } from "../lib/case-pets";
import { DEFAULT_DISCLAIMER, getSetting, putSetting } from "../lib/settings";
import { requirePerm, requireRole } from "../middleware/rbac";
import { caseTemplateTarget, saveCaseChecklistAsTemplate } from "../lib/case-template-save";

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };

const SPECIES = ["all", "dog", "cat", "other"];

function isPartner(u: AppUser): boolean {
  return u.role === "viewer" && u.user_kind === "partner";
}

/* ------------------------------------------------------------- Quy tắc điểm đến (admin) */
export const rulesAdmin = new Hono<AppEnv>();

rulesAdmin.get("/", requirePerm("rules.view"), async (c) => {
  const dst = c.req.query("destination_id");
  const rows = await all(
    c.env.DB,
    `SELECT r.*, d.country_name, u.full_name AS updated_by_name FROM destination_rules r
     JOIN destination_templates d ON d.id = r.destination_template_id
     LEFT JOIN users u ON u.id = r.updated_by
     ${dst ? "WHERE r.destination_template_id = ?" : ""}
     ORDER BY d.country_name, r.sort_order, r.id`,
    ...(dst ? [dst] : []),
  );
  return c.json({
    ok: true,
    data: { rules: rows, types: RULE_TYPES, disclaimer: await getSetting(c.env.DB, "rules_disclaimer", DEFAULT_DISCLAIMER) },
  });
});

function validateRule(body: Record<string, unknown>, partial: boolean): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const err = (m: string) => Object.assign(new Error(m), { status: 400 });
  if (!partial || "rule_type" in body) {
    if (!RULE_TYPES[String(body.rule_type)]) throw err("Loại quy tắc không hợp lệ");
    out.rule_type = String(body.rule_type);
  }
  if (!partial || "label" in body) {
    const label = String(body.label || "").trim();
    if (!label) throw err("Thiếu tên quy tắc");
    out.label = label.slice(0, 200);
  }
  if ("description" in body) out.description = body.description ? String(body.description).slice(0, 1000) : null;
  if ("source_note" in body) out.source_note = body.source_note ? String(body.source_note).slice(0, 500) : null;
  if ("params" in body || "params_json" in body) {
    let p = body.params ?? body.params_json;
    if (typeof p === "string") {
      try { p = JSON.parse(p || "{}"); } catch { throw err("Tham số phải là JSON hợp lệ"); }
    }
    if (!p || typeof p !== "object" || Array.isArray(p)) throw err("Tham số phải là object JSON");
    for (const [k, v] of Object.entries(p as Record<string, unknown>)) {
      if (k === "milestone") continue;
      if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 5000) throw err(`Tham số ${k} phải là số từ 0 đến 5000`);
    }
    out.params_json = JSON.stringify(p);
  }
  if ("species" in body) {
    if (!SPECIES.includes(String(body.species))) throw err("Loài không hợp lệ");
    out.species = String(body.species);
  }
  if ("severity" in body) {
    if (!["red", "yellow"].includes(String(body.severity))) throw err("Mức cảnh báo phải là red hoặc yellow");
    out.severity = String(body.severity);
  }
  if ("is_active" in body) out.is_active = body.is_active ? 1 : 0;
  if ("sort_order" in body) out.sort_order = Math.round(Number(body.sort_order) || 0);
  return out;
}

rulesAdmin.post("/", requirePerm("rules.manage"), async (c) => {
  const user = c.get("user");
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const dst = await first<{ id: string }>(c.env.DB, "SELECT id FROM destination_templates WHERE id = ?", String(body.destination_template_id || ""));
  if (!dst) return c.json({ ok: false, error: "Không tìm thấy điểm đến" }, 400);
  const v = validateRule(body, false);
  const id = newId("rule");
  const now = nowIso();
  await run(
    c.env.DB,
    `INSERT INTO destination_rules (id, destination_template_id, rule_type, label, description, params_json, species, severity, is_active, sort_order, source_note, updated_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, dst.id, v.rule_type, v.label, v.description ?? null, v.params_json ?? "{}", v.species ?? "all", v.severity ?? "red",
    v.is_active ?? 1, v.sort_order ?? 100, v.source_note ?? null, user.id, now, now,
  );
  await writeAudit(c.env.DB, { user, action: "create", entityType: "destination_rule", entityId: id, summary: `Thêm quy tắc ${String(v.label)}`, after: v, request: c.req.raw });
  return c.json({ ok: true, data: await first(c.env.DB, "SELECT * FROM destination_rules WHERE id = ?", id) }, 201);
});

rulesAdmin.patch("/:id", requirePerm("rules.manage"), async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const existing = await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM destination_rules WHERE id = ?", id);
  if (!existing) return c.json({ ok: false, error: "Không tìm thấy quy tắc" }, 404);
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const v = validateRule(body, true);
  if (!Object.keys(v).length) return c.json({ ok: false, error: "Không có gì để cập nhật" }, 400);
  const keys = Object.keys(v);
  await run(
    c.env.DB,
    `UPDATE destination_rules SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_by = ?, updated_at = ? WHERE id = ?`,
    ...keys.map((k) => v[k]), user.id, nowIso(), id,
  );
  await writeAudit(c.env.DB, { user, action: "update", entityType: "destination_rule", entityId: id, summary: `Sửa quy tắc ${String(existing.label)}`, before: existing, after: v, request: c.req.raw });
  return c.json({ ok: true, data: await first(c.env.DB, "SELECT * FROM destination_rules WHERE id = ?", id) });
});

rulesAdmin.put("/disclaimer", requirePerm("rules.manage"), async (c) => {
  const user = c.get("user");
  const body = await c.req.json<{ text?: string }>().catch(() => ({} as { text?: string }));
  const text = String(body.text || "").trim();
  if (text.length < 20) return c.json({ ok: false, error: "Lời nhắc quá ngắn" }, 400);
  await putSetting(c.env.DB, "rules_disclaimer", text, user.id);
  await writeAudit(c.env.DB, { user, action: "update", entityType: "app_setting", entityId: "rules_disclaimer", summary: "Sửa lời nhắc quy tắc", after: { text }, request: c.req.raw });
  return c.json({ ok: true, data: { text } });
});

/* ------------------------------------------------------------- Checklist mẫu (admin) */
export const checklistAdmin = new Hono<AppEnv>();

checklistAdmin.get("/", requirePerm("rules.view"), async (c) => {
  const dst = c.req.query("destination_id");
  const includeHidden = c.req.query("include_hidden") === "1";
  const where = [
    dst ? "t.destination_template_id = ?" : "",
    includeHidden ? "" : "t.is_active = 1",
  ].filter(Boolean).join(" AND ");
  const rows = await all(
    c.env.DB,
    `SELECT t.*, d.country_name, d.country_code, u.full_name AS updated_by_name
     FROM destination_checklist_items t
     JOIN destination_templates d ON d.id = t.destination_template_id
     LEFT JOIN users u ON u.id = t.updated_by
     ${where ? "WHERE " + where : ""}
     ORDER BY d.country_name, t.sort_order, t.id`,
    ...(dst ? [dst] : []),
  );
  const dests = await all(
    c.env.DB,
    `SELECT d.id, d.country_code, d.country_name, d.is_active,
            SUM(CASE WHEN t.id IS NOT NULL THEN 1 ELSE 0 END) AS item_count,
            SUM(CASE WHEN t.is_active = 1 THEN 1 ELSE 0 END) AS active_count,
            SUM(CASE WHEN t.needs_confirm = 1 AND t.is_active = 1 THEN 1 ELSE 0 END) AS confirm_count
     FROM destination_templates d
     LEFT JOIN destination_checklist_items t ON t.destination_template_id = d.id
     WHERE d.is_active = 1
     GROUP BY d.id
     ORDER BY d.country_name`,
  );
  return c.json({
    ok: true,
    data: rows,
    meta: {
      destinations: dests,
      prepared_by: PREPARED_BY_LABELS,
      travel_modes: TRAVEL_MODE_LABELS,
    },
  });
});

function validateItem(body: Record<string, unknown>, partial: boolean): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const err = (m: string) => Object.assign(new Error(m), { status: 400 });
  if (!partial || "label" in body) {
    const label = String(body.label || "").trim();
    if (!label) throw err("Thiếu tên giấy tờ");
    out.label = label.slice(0, 200);
  }
  if (!partial || "item_key" in body) {
    const key = String(body.item_key || "").trim().toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "");
    if (!partial && !key) throw err("Thiếu mã giấy tờ (item_key)");
    if (key) out.item_key = key.slice(0, 60);
  }
  if ("description" in body) out.description = body.description ? String(body.description).slice(0, 2000) : null;
  if ("customer_guidance" in body) out.customer_guidance = body.customer_guidance ? String(body.customer_guidance).slice(0, 2000) : null;
  if ("internal_note" in body) out.internal_note = body.internal_note ? String(body.internal_note).slice(0, 2000) : null;
  if ("source_url" in body) {
    const u = body.source_url ? String(body.source_url).trim().slice(0, 500) : "";
    out.source_url = u || null;
  }
  if ("species" in body) {
    if (!SPECIES.includes(String(body.species))) throw err("Loài không hợp lệ");
    out.species = String(body.species);
  }
  if ("prepared_by" in body) {
    const pb = String(body.prepared_by || "").trim();
    if (pb && !(PREPARED_BY as readonly string[]).includes(pb)) throw err("Nguồn chuẩn bị không hợp lệ");
    out.prepared_by = pb || null;
    if (pb) out.customer_provides = pb === "parent" ? 1 : 0;
  }
  if ("travel_modes" in body) out.travel_modes = parseTravelModes(body.travel_modes);
  if ("due_days_before_flight" in body) {
    if (body.due_days_before_flight === "" || body.due_days_before_flight == null) out.due_days_before_flight = null;
    else {
      const n = Math.round(Number(body.due_days_before_flight));
      if (!Number.isFinite(n) || n < 0 || n > 730) throw err("Mốc ngày trước bay không hợp lệ");
      out.due_days_before_flight = n;
    }
  }
  for (const k of ["customer_provides", "is_required", "is_active", "needs_confirm"]) if (k in body) out[k] = body[k] ? 1 : 0;
  if ("sort_order" in body) out.sort_order = Math.round(Number(body.sort_order) || 0);
  if (out.prepared_by === "parent") out.customer_provides = 1;
  return out;
}

checklistAdmin.post("/", requirePerm("rules.manage"), async (c) => {
  const user = c.get("user");
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const dst = await first<{ id: string }>(c.env.DB, "SELECT id FROM destination_templates WHERE id = ?", String(body.destination_template_id || ""));
  if (!dst) return c.json({ ok: false, error: "Không tìm thấy điểm đến" }, 400);
  const v = validateItem(body, false);
  const dup = await first(c.env.DB, "SELECT id FROM destination_checklist_items WHERE destination_template_id = ? AND item_key = ?", dst.id, v.item_key);
  if (dup) return c.json({ ok: false, error: "Mã giấy tờ đã có trong điểm đến này" }, 409);
  const id = newId("dci");
  const now = nowIso();
  await run(
    c.env.DB,
    `INSERT INTO destination_checklist_items (id, destination_template_id, item_key, label, description, species, customer_provides, is_required, sort_order, is_active,
       travel_modes, prepared_by, due_days_before_flight, customer_guidance, internal_note, source_url, needs_confirm, updated_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, dst.id, v.item_key, v.label, v.description ?? null, v.species ?? "all", v.customer_provides ?? 0, v.is_required ?? 1,
    v.sort_order ?? 100, v.is_active ?? 1, v.travel_modes ?? null, v.prepared_by ?? (v.customer_provides ? "parent" : "petvisa"),
    v.due_days_before_flight ?? null, v.customer_guidance ?? null, v.internal_note ?? null, v.source_url ?? null,
    v.needs_confirm ?? 0, user.id, now, now,
  );
  await writeAudit(c.env.DB, { user, action: "create", entityType: "checklist_template", entityId: id, summary: `Thêm giấy tờ mẫu ${String(v.label)}`, after: v, request: c.req.raw });
  return c.json({ ok: true, data: await first(c.env.DB, "SELECT * FROM destination_checklist_items WHERE id = ?", id) }, 201);
});

checklistAdmin.patch("/:id", requirePerm("rules.manage"), async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const existing = await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM destination_checklist_items WHERE id = ?", id);
  if (!existing) return c.json({ ok: false, error: "Không tìm thấy giấy tờ mẫu" }, 404);
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const v = validateItem(body, true);
  delete v.item_key;
  if (!Object.keys(v).length) return c.json({ ok: false, error: "Không có gì để cập nhật" }, 400);
  const keys = Object.keys(v);
  await run(
    c.env.DB,
    `UPDATE destination_checklist_items SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_by = ?, updated_at = ? WHERE id = ?`,
    ...keys.map((k) => v[k]), user.id, nowIso(), id,
  );
  await writeAudit(c.env.DB, { user, action: "update", entityType: "checklist_template", entityId: id, summary: `Sửa giấy tờ mẫu ${String(existing.label)}`, before: existing, after: v, request: c.req.raw });
  return c.json({ ok: true, data: await first(c.env.DB, "SELECT * FROM destination_checklist_items WHERE id = ?", id) });
});

checklistAdmin.post("/reorder", requirePerm("rules.manage"), async (c) => {
  const user = c.get("user");
  const body = await c.req.json<{ destination_template_id?: string; ids?: string[] }>().catch(() => ({} as { ids?: string[] }));
  const ids = Array.isArray(body.ids) ? body.ids.map(String).filter(Boolean) : [];
  if (!ids.length) return c.json({ ok: false, error: "Thiếu danh sách thứ tự" }, 400);
  const now = nowIso();
  for (let i = 0; i < ids.length; i++) {
    await run(
      c.env.DB,
      "UPDATE destination_checklist_items SET sort_order = ?, updated_by = ?, updated_at = ? WHERE id = ?",
      (i + 1) * 10,
      user.id,
      now,
      ids[i],
    );
  }
  await writeAudit(c.env.DB, { user, action: "update", entityType: "checklist_template", entityId: ids[0], summary: "Đổi thứ tự yêu cầu theo nước", after: { ids }, request: c.req.raw });
  return c.json({ ok: true, data: { ids } });
});

/* ------------------------------------------------------------- Checklist + quy tắc của hồ sơ */
export const caseChecklist = new Hono<AppEnv>();

async function caseForUser(c: { env: Env; get: (k: "user") => AppUser }, id: string): Promise<Record<string, unknown>> {
  const user = c.get("user");
  if (isPartner(user)) throw Object.assign(new Error("Không có quyền"), { status: 403 });
  const row = await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM cases WHERE id = ?", id);
  if (!row) throw Object.assign(new Error("Không tìm thấy hồ sơ"), { status: 404 });
  return row;
}

caseChecklist.get("/:id/rules", requirePerm("rules.view"), async (c) => {
  const id = c.req.param("id");
  await caseForUser(c, id);
  const ev = (await evaluateCases(c.env.DB, [id]))[id] ?? null;
  return c.json({ ok: true, data: { ...ev, disclaimer: await getSetting(c.env.DB, "rules_disclaimer", DEFAULT_DISCLAIMER) } });
});

caseChecklist.get("/:id/checklist", async (c) => {
  const id = c.req.param("id");
  await caseForUser(c, id);
  const items = await all(
    c.env.DB,
    `SELECT ci.*, u.full_name AS reviewer_name FROM case_checklist_items ci LEFT JOIN users u ON u.id = ci.reviewer_id
     WHERE ci.case_id = ? ORDER BY ci.sort_order, ci.label`,
    id,
  );
  const files = await all(
    c.env.DB,
    `SELECT id, kind, label, file_name, url, checklist_item_id, created_at FROM attachments
     WHERE case_id = ? AND checklist_item_id IS NOT NULL AND deleted_at IS NULL`,
    id,
  );
  const gaps = await checklistGaps(c.env.DB, id);
  return c.json({ ok: true, data: { items, files, gaps, labels: CHECKLIST_LABELS } });
});

caseChecklist.post("/:id/checklist/init", requirePerm("checklist.edit"), async (c) => {
  const id = c.req.param("id");
  await caseForUser(c, id);
  // v1.9: theo loài của bé: thêm mục thiếu, ẩn mục không còn áp dụng (không xóa), khôi phục mục áp dụng lại.
  const sync = await syncChecklistSpecies(c.env.DB, id, c.get("user").id);
  const inst = { created: sync.added, labels: sync.labels_added, hidden: sync.hidden, restored: sync.restored, labels_hidden: sync.labels_hidden, labels_restored: sync.labels_restored, species: sync.species };
  const parts = [sync.added ? `thêm ${sync.added} mục` : "", sync.hidden ? `ẩn ${sync.hidden} mục không áp dụng cho loài này` : "", sync.restored ? `khôi phục ${sync.restored} mục` : ""].filter(Boolean);
  await writeAudit(c.env.DB, { user: c.get("user"), action: "update", entityType: "case", entityId: id, caseId: id, summary: parts.length ? `Cập nhật checklist theo yêu cầu mới: ${parts.join(", ")}` : "Cập nhật checklist theo yêu cầu mới, không đổi mục", after: inst, request: c.req.raw });
  return c.json({ ok: true, data: inst });
});

caseChecklist.get("/:id/checklist/species-check", async (c) => {
  const id = c.req.param("id");
  await caseForUser(c, id);
  return c.json({ ok: true, data: await speciesMismatch(c.env.DB, id) });
});

caseChecklist.get("/:id/checklist/request-message", requirePerm("checklist.edit"), async (c) => {
  const id = c.req.param("id");
  await caseForUser(c, id);
  const data = await buildRequestMessage(c.env.DB, id);
  if (!data) return c.json({ ok: false, error: "Không tìm thấy hồ sơ" }, 404);
  return c.json({ ok: true, data });
});

/* PVCB-41: Admin lưu checklist của ca thành template cho điểm đến + loại ca. */
caseChecklist.get("/:id/checklist/template-target", async (c) => {
  const id = c.req.param("id");
  await caseForUser(c, id);
  const target = await caseTemplateTarget(c.env.DB, id);
  if (!target) return c.json({ ok: false, error: "Không thấy hồ sơ" }, 404);
  return c.json({ ok: true, data: target });
});

caseChecklist.post("/:id/checklist/save-template", requireRole("admin"), async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const overwrite = body.overwrite === true || body.overwrite === 1 || body.overwrite === "1";
  const res = await saveCaseChecklistAsTemplate(c.env.DB, id, user.id, { overwrite });
  if (!res.ok) return c.json({ ok: false, error: res.error, existing: res.existing || [] }, res.status as 400);
  await writeAudit(c.env.DB, {
    user, action: res.overwrote ? "update" : "create", entityType: "doc_template", entityId: res.template_id, caseId: id,
    summary: `${res.overwrote ? "Ghi đè" : "Lưu"} template checklist ${res.template_name} từ ca (${res.items} giấy tờ)`, request: c.req.raw,
  });
  return c.json({ ok: true, data: res }, res.overwrote ? 200 : 201);
});

caseChecklist.post("/:id/checklist", requirePerm("checklist.edit"), async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  await caseForUser(c, id);
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const label = String(body.label || "").trim();
  if (!label) return c.json({ ok: false, error: "Thiếu tên giấy tờ" }, 400);
  // v1.18: giấy tờ thêm tay thuộc bé được chọn (mặc định bé chính). Bỏ qua nếu chưa có bảng.
  const ready = await casePetsReady(c.env.DB);
  let petForItem: string | null = null;
  if (ready) {
    const csRow = await first<{ pet_id: string | null }>(c.env.DB, "SELECT pet_id FROM cases WHERE id = ?", id);
    petForItem = (csRow?.pet_id as string | null) ?? null;
    if (body.pet_id) {
      const ok = await first(c.env.DB, "SELECT 1 AS x FROM case_pets WHERE case_id = ? AND pet_id = ? AND removed_at IS NULL", id, String(body.pet_id));
      if (!ok) return c.json({ ok: false, error: "Bé này không có trong ca" }, 400);
      petForItem = String(body.pet_id);
    }
  }
  const itemId = newId("cci");
  const now = nowIso();
  await run(
    c.env.DB,
    ready
      ? `INSERT INTO case_checklist_items (id, case_id, item_key, label, description, customer_provides, is_required, status, sort_order, updated_by, pet_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'missing', 900, ?, ?, ?, ?)`
      : `INSERT INTO case_checklist_items (id, case_id, item_key, label, description, customer_provides, is_required, status, sort_order, updated_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'missing', 900, ?, ?, ?)`,
    ...(ready
      ? [itemId, id, `custom_${itemId.slice(-8)}`, label.slice(0, 200), body.description ? String(body.description) : null,
          body.customer_provides ? 1 : 0, body.is_required === false || body.is_required === 0 ? 0 : 1, user.id, petForItem, now, now]
      : [itemId, id, `custom_${itemId.slice(-8)}`, label.slice(0, 200), body.description ? String(body.description) : null,
          body.customer_provides ? 1 : 0, body.is_required === false || body.is_required === 0 ? 0 : 1, user.id, now, now]),
  );
  await writeAudit(c.env.DB, { user, action: "create", entityType: "case_checklist_item", entityId: itemId, caseId: id, summary: `Thêm giấy tờ ${label}`, request: c.req.raw });
  return c.json({ ok: true, data: await first(c.env.DB, "SELECT * FROM case_checklist_items WHERE id = ?", itemId) }, 201);
});

caseChecklist.patch("/:id/checklist/:itemId", requirePerm("checklist.edit"), async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  await caseForUser(c, id);
  const itemId = c.req.param("itemId");
  const item = await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM case_checklist_items WHERE id = ? AND case_id = ?", itemId, id);
  if (!item) return c.json({ ok: false, error: "Không tìm thấy mục checklist" }, 404);
  type CkBody = { status?: string; note?: string | null };
  const body = await c.req.json<CkBody>().catch(() => ({} as CkBody));
  const sets: string[] = [];
  const params: unknown[] = [];
  const now = nowIso();
  if (body.status !== undefined) {
    const st = String(body.status);
    if (!(CHECKLIST_STATUSES as readonly string[]).includes(st)) return c.json({ ok: false, error: "Trạng thái không hợp lệ" }, 400);
    const needsVerify = ["verified", "not_applicable"].includes(st) || ["verified", "not_applicable"].includes(String(item.status));
    if (needsVerify && !hasPerm(user, "checklist.verify")) {
      return c.json({ ok: false, error: "Cần quyền kiểm tra giấy tờ để đánh dấu Đã kiểm tra / Không áp dụng" }, 403);
    }
    sets.push("status = ?");
    params.push(st);
    if (st === "received" && !item.received_at) { sets.push("received_at = ?"); params.push(now); }
    if (st === "verified" || st === "not_applicable") { sets.push("reviewer_id = ?", "reviewed_at = ?"); params.push(user.id, now); }
    if (st === "missing") { sets.push("reviewer_id = NULL", "reviewed_at = NULL"); }
  }
  if (body.note !== undefined) { sets.push("note = ?"); params.push(body.note ? String(body.note).slice(0, 500) : null); }
  if (!sets.length) return c.json({ ok: false, error: "Không có gì để cập nhật" }, 400);
  sets.push("updated_by = ?", "updated_at = ?");
  params.push(user.id, now, itemId);
  await run(c.env.DB, `UPDATE case_checklist_items SET ${sets.join(", ")} WHERE id = ?`, ...params);
  await writeAudit(c.env.DB, {
    user, action: "update", entityType: "case_checklist_item", entityId: itemId, caseId: id,
    summary: `${String(item.label)}: ${CHECKLIST_LABELS[String(item.status)]} → ${CHECKLIST_LABELS[String(body.status ?? item.status)]}`,
    before: { status: item.status, note: item.note }, after: body, request: c.req.raw,
  });
  return c.json({ ok: true, data: await first(c.env.DB, "SELECT ci.*, u.full_name AS reviewer_name FROM case_checklist_items ci LEFT JOIN users u ON u.id = ci.reviewer_id WHERE ci.id = ?", itemId) });
});
