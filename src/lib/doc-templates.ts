/** Template checklist: khớp điều kiện, áp dụng khi mở / đổi ca. Không xóa mục đã có trên ca. */

import { all, first, run } from "./db";
import { newId, nowIso } from "./ids";
import { casePetsReady } from "./case-pets";
import { applyCaseKindChecklist, caseKindReady } from "./case-kind";
import { DOC_KIND_LABELS, DOC_KINDS, DOC_SPECIES, modeMatches, parseCaseKindExtended, parseDocKind, pickBestTemplate, scoreTemplate, type DocKind, type MatchContext } from "./doc-template-match";
import { CASE_NOT_HIDDEN_SQL } from "./case-hidden";
import { isOwnerLevelItem } from "./owner-items";

export { DOC_KIND_LABELS, DOC_KINDS, DOC_SPECIES, parseCaseKindExtended, parseDocKind, scoreTemplate, type DocKind, type MatchContext };

let readyCache: boolean | null = null;
export async function docTemplatesReady(db: D1Database): Promise<boolean> {
  if (readyCache === true) return true;
  try {
    const cols = await all<{ name: string }>(db, "PRAGMA table_info(ck_templates)");
    readyCache = cols.some((c) => c.name === "id");
    return readyCache;
  } catch {
    readyCache = false;
    return false;
  }
}

export type DocTemplate = {
  id: string;
  name: string;
  description: string | null;
  case_kind: DocKind;
  species: string;
  dest_any: number;
  is_active: number;
  sort_order: number;
  source_kind: string | null;
  source_destination_id: string | null;
  created_at: string;
  updated_at: string;
  destinations?: { id: string; country_name: string; country_code: string }[];
  item_count?: number;
  required_count?: number;
};

export type DocTemplateItem = {
  id: string;
  template_id: string;
  item_key: string;
  label: string;
  description: string | null;
  species: string;
  customer_provides: number;
  is_required: number;
  sort_order: number;
  is_active: number;
  prepared_by: string | null;
  travel_modes: string | null;
  due_days_before_flight: number | null;
  customer_guidance: string | null;
  internal_note: string | null;
  source_url: string | null;
  needs_confirm: number;
  applies_to: "case" | "pet";
  source_item_id: string | null;
};

export async function loadTemplates(db: D1Database, opts: { includeHidden?: boolean } = {}): Promise<DocTemplate[]> {
  const rows = await all<DocTemplate>(
    db,
    `SELECT t.*,
       (SELECT COUNT(*) FROM ck_template_items i WHERE i.template_id = t.id AND i.is_active = 1) AS item_count,
       (SELECT COUNT(*) FROM ck_template_items i WHERE i.template_id = t.id AND i.is_active = 1 AND i.is_required = 1) AS required_count
     FROM ck_templates t
     ${opts.includeHidden ? "" : "WHERE t.is_active = 1"}
     ORDER BY t.sort_order, t.name`,
  );
  const dests = await all<{ template_id: string; id: string; country_name: string; country_code: string }>(
    db,
    `SELECT td.template_id, d.id, d.country_name, d.country_code
     FROM ck_template_destinations td
     JOIN destination_templates d ON d.id = td.destination_template_id
     ORDER BY d.country_name`,
  );
  const by: Record<string, DocTemplate["destinations"]> = {};
  for (const d of dests) {
    (by[d.template_id] ||= []).push({ id: d.id, country_name: d.country_name, country_code: d.country_code });
  }
  for (const t of rows) t.destinations = by[t.id] || [];
  return rows;
}

export async function loadTemplate(db: D1Database, id: string): Promise<(DocTemplate & { items: DocTemplateItem[] }) | null> {
  const list = await loadTemplates(db, { includeHidden: true });
  const t = list.find((x) => x.id === id);
  if (!t) return null;
  const items = await all<DocTemplateItem>(
    db,
    "SELECT * FROM ck_template_items WHERE template_id = ? ORDER BY sort_order, item_key",
    id,
  );
  return { ...t, items };
}

export async function matchTemplate(db: D1Database, ctx: MatchContext): Promise<{ template: DocTemplate; score: number } | null> {
  const allT = await loadTemplates(db, { includeHidden: false });
  return pickBestTemplate(allT, ctx);
}

/** Danh sách mục sẽ gắn cho một bé (sau lọc loài / hình thức), dùng để so sánh với engine cũ. */
export async function listApplicableItems(
  db: D1Database,
  ctx: MatchContext & { travel_mode?: string | null },
): Promise<{ template_id: string | null; items: DocTemplateItem[] }> {
  const hit = await matchTemplate(db, ctx);
  if (!hit) return { template_id: null, items: [] };
  const rows = await all<DocTemplateItem>(
    db,
    `SELECT * FROM ck_template_items
     WHERE template_id = ? AND is_active = 1 AND (species = 'all' OR species = ?)
     ORDER BY sort_order, item_key`,
    hit.template.id,
    ctx.species || "all",
  );
  const items = rows.filter((t) => modeMatches(t.travel_modes, ctx.travel_mode));
  return { template_id: hit.template.id, items };
}

/** Engine cũ (bảng destination_checklist_items / import_checklist_items) — để kiểm tra cùng kết quả. */
export async function listLegacyApplicableItems(
  db: D1Database,
  ctx: MatchContext & { travel_mode?: string | null },
): Promise<{ source: string; items: { item_key: string; label: string; is_required: number; species: string; applies_to?: string }[] }> {
  const kind = parseCaseKindExtended(ctx.case_kind);
  if (kind === "import") {
    const rows = await all<Record<string, unknown>>(
      db,
      `SELECT item_key, label, is_required, 'all' AS species, applies_to
       FROM import_checklist_items WHERE is_active = 1 ORDER BY sort_order, item_key`,
    ).catch(() => [] as Record<string, unknown>[]);
    return {
      source: "import",
      items: rows.map((r) => ({
        item_key: String(r.item_key),
        label: String(r.label),
        is_required: Number(r.is_required),
        species: "all",
        applies_to: String(r.applies_to || "pet"),
      })),
    };
  }
  const dest = String(ctx.destination_template_id || "");
  if (!dest) return { source: "none", items: [] };
  const rows = await all<Record<string, unknown>>(
    db,
    `SELECT item_key, label, is_required, species, travel_modes
     FROM destination_checklist_items
     WHERE destination_template_id = ? AND is_active = 1 AND (species = 'all' OR species = ?)
     ORDER BY sort_order, item_key`,
    dest,
    ctx.species || "all",
  );
  const items = rows
    .filter((t) => modeMatches(t.travel_modes, ctx.travel_mode))
    .map((r) => ({
      item_key: String(r.item_key),
      label: String(r.label),
      is_required: Number(r.is_required),
      species: String(r.species || "all"),
      applies_to: "pet",
    }));
  return { source: dest, items };
}

async function hideOrRestoreForTemplate(db: D1Database, caseId: string, templateId: string | null): Promise<void> {
  const now = nowIso();
  const items = await all<{ id: string; template_item_id: string | null; applied_template_id: string | null; source_item?: string | null; status: string; tpl_hidden: number }>(
    db,
    `SELECT c.id, c.template_item_id, c.applied_template_id, c.status, IFNULL(c.tpl_hidden, 0) AS tpl_hidden,
            (SELECT i.template_id FROM ck_template_items i WHERE i.source_item_id = c.template_item_id OR i.id = c.template_item_id LIMIT 1) AS source_item
     FROM case_checklist_items c WHERE c.case_id = ?`,
    caseId,
  ).catch(() => [] as { id: string; template_item_id: string | null; applied_template_id: string | null; source_item?: string | null; status: string; tpl_hidden: number }[]);
  for (const it of items) {
    const origin = it.applied_template_id || it.source_item || null;
    if (!origin) continue; // mục nhân viên thêm tay: giữ nguyên
    const show = Boolean(templateId) && origin === templateId;
    if (show && Number(it.tpl_hidden) === 1) {
      await run(
        db,
        `UPDATE case_checklist_items
         SET status = COALESCE(tpl_prev_status, status), tpl_hidden = 0, tpl_prev_status = NULL, updated_at = ?
         WHERE id = ?`,
        now, it.id,
      );
    } else if (!show && Number(it.tpl_hidden) !== 1) {
      await run(
        db,
        `UPDATE case_checklist_items
         SET tpl_hidden = 1, tpl_prev_status = status, status = 'not_applicable', updated_at = ?
         WHERE id = ?`,
        now, it.id,
      );
    }
  }
}

export async function instantiateFromDocTemplates(db: D1Database, caseId: string): Promise<{ created: number; labels: string[]; template_id: string | null }> {
  const cs = await first<{ destination_template_id: string | null; pet_id: string | null; pet_travel_mode: string | null; case_kind: string | null }>(
    db,
    "SELECT destination_template_id, pet_id, pet_travel_mode, case_kind FROM cases WHERE id = ?",
    caseId,
  );
  if (!cs || !cs.pet_id) return { created: 0, labels: [], template_id: null };

  const petsReady = await casePetsReady(db);
  const pets = petsReady
    ? await all<{ pet_id: string; species: string; mode: string | null; role: string }>(
        db,
        `SELECT cp.pet_id, p.species, CASE WHEN cp.role = 'primary' THEN ? ELSE cp.travel_mode END AS mode, cp.role
         FROM case_pets cp JOIN pets p ON p.id = cp.pet_id
         WHERE cp.case_id = ? AND cp.removed_at IS NULL
         ORDER BY CASE cp.role WHEN 'primary' THEN 0 ELSE 1 END`,
        cs.pet_travel_mode, caseId,
      ).catch(() => [] as { pet_id: string; species: string; mode: string | null; role: string }[])
    : [];
  if (!pets.some((p) => p.pet_id === cs.pet_id)) {
    const prim = await first<{ species: string }>(db, "SELECT species FROM pets WHERE id = ?", cs.pet_id);
    if (prim) pets.unshift({ pet_id: cs.pet_id, species: prim.species, mode: cs.pet_travel_mode, role: "primary" });
  }
  if (!pets.length) return { created: 0, labels: [], template_id: null };

  const primarySpecies = pets.find((p) => p.role === "primary" || p.pet_id === cs.pet_id)?.species || "all";
  const hit = await matchTemplate(db, {
    destination_template_id: cs.destination_template_id,
    case_kind: cs.case_kind,
    species: primarySpecies,
  });
  const templateId = hit?.template.id || null;
  await hideOrRestoreForTemplate(db, caseId, templateId);
  if (await caseKindReady(db)) {
    const kind = parseCaseKindExtended(cs.case_kind);
    await applyCaseKindChecklist(db, caseId, kind === "import" ? "import" : "export");
  }
  if (!hit) {
    if (await first(db, "SELECT applied_checklist_template_id FROM cases WHERE id = ?", caseId).catch(() => null)) {
      await run(db, "UPDATE cases SET applied_checklist_template_id = NULL, updated_at = ? WHERE id = ?", nowIso(), caseId).catch(() => undefined);
    }
    return { created: 0, labels: [], template_id: null };
  }

  const now = nowIso();
  const labels: string[] = [];
  for (const pet of pets) {
    const { items } = await listApplicableItems(db, {
      destination_template_id: cs.destination_template_id,
      case_kind: cs.case_kind,
      species: pet.species,
      travel_mode: pet.mode,
    });
    const isPrimary = pet.pet_id === cs.pet_id;
    for (const t of items) {
      const targets = t.applies_to === "case" || isOwnerLevelItem(t) /* v1.83: giấy tờ ba mẹ = 1 mục / ca */
        ? (isPrimary ? [pet] : [])
        : [pet];
      for (const target of targets) {
        const exists = await first(
          db,
          `SELECT 1 AS x FROM case_checklist_items
           WHERE case_id = ? AND COALESCE(pet_id, ?) = ? AND (template_item_id = ? OR template_item_id = ? OR item_key = ? OR item_key = ?)`,
          caseId, cs.pet_id, target.pet_id, t.id, t.source_item_id, t.item_key, `${t.item_key}__${target.pet_id}`,
        );
        if (exists) continue;
        const plainTaken = await first(db, "SELECT 1 AS x FROM case_checklist_items WHERE case_id = ? AND item_key = ?", caseId, t.item_key);
        const key = plainTaken || !isPrimary ? `${t.item_key}__${target.pet_id}` : t.item_key;
        const ALLOWED_PREP = ["parent", "petvisa", "vet", "authority"];
        const prepared = ALLOWED_PREP.includes(String(t.prepared_by || ""))
          ? t.prepared_by
          : Number(t.customer_provides) === 1
            ? "parent"
            : "petvisa";
        const customerProvides = prepared === "parent" || Number(t.customer_provides) === 1 ? 1 : 0;
        // template_item_id còn FK về destination_checklist_items — chỉ gắn id cũ; id template mới để ở applied_template_id.
        const destSrc = t.source_item_id
          ? await first(db, "SELECT id FROM destination_checklist_items WHERE id = ?", t.source_item_id)
          : null;
        const res = await run(
          db,
          `INSERT OR IGNORE INTO case_checklist_items
            (id, case_id, template_item_id, item_key, label, description, customer_provides, is_required, status, sort_order,
             prepared_by, due_days_before_flight, customer_guidance, needs_confirm, pet_id, applied_template_id, tpl_hidden, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'missing', ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
          newId("cci"),
          caseId,
          destSrc ? t.source_item_id : null,
          key,
          t.label,
          t.description ?? null,
          customerProvides,
          t.is_required,
          t.sort_order,
          prepared,
          t.due_days_before_flight ?? null,
          t.customer_guidance ?? null,
          Number(t.needs_confirm) ? 1 : 0,
          target.pet_id,
          templateId,
          now,
          now,
        );
        if ((res.meta?.changes ?? 0) > 0) labels.push(String(t.label));
      }
    }
  }
  await run(db, "UPDATE cases SET applied_checklist_template_id = ?, updated_at = ? WHERE id = ?", templateId, now, caseId).catch(() => undefined);
  return { created: labels.length, labels, template_id: templateId };
}

export async function applyOpenCases(db: D1Database, templateId: string): Promise<{ cases: number; created: number }> {
  const tpl = await loadTemplate(db, templateId);
  if (!tpl || !tpl.is_active) return { cases: 0, created: 0 };
  const destIds = (tpl.destinations || []).map((d) => d.id);
  const params: unknown[] = [];
  const destClause = Number(tpl.dest_any) === 1
    ? "1=1"
    : destIds.length
      ? `cs.destination_template_id IN (${destIds.map(() => "?").join(",")})`
      : "0";
  if (Number(tpl.dest_any) !== 1) params.push(...destIds);
  let kindClause = "1=1";
  if (tpl.case_kind === "import") kindClause = "cs.case_kind = 'import'";
  else if (tpl.case_kind === "export") kindClause = "IFNULL(cs.case_kind,'export') IN ('export','domestic')";
  else if (tpl.case_kind === "domestic") kindClause = "cs.case_kind = 'domestic'";
  const rows = await all<{ id: string }>(
    db,
    `SELECT cs.id FROM cases cs
     WHERE IFNULL(cs.is_cancelled,0)=0 AND IFNULL(cs.current_stage,'') <> 'complete' AND cs.archived_at IS NULL AND ${CASE_NOT_HIDDEN_SQL}
       AND ${destClause} AND ${kindClause}`,
    ...params,
  );
  let created = 0;
  for (const r of rows) {
    const res = await instantiateFromDocTemplates(db, r.id);
    created += res.created;
  }
  return { cases: rows.length, created };
}
