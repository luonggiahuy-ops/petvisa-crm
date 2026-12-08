/** PVCB-41: Admin lưu checklist hiện tại của một ca thành template checklist cho điểm đến + loại ca đó.
 *  Ghi đè template cũ = ẩn mục cũ (is_active = 0), không xóa. Không đụng checklist trên ca. */

import { all, first, run } from "./db";
import { newId, nowIso } from "./ids";
import { loadTemplates, type DocTemplate } from "./doc-templates";
import { DOC_KIND_LABELS, parseCaseKindExtended } from "./doc-template-match";

export type CaseTemplateTarget = {
  case_id: string;
  case_number: string;
  destination_template_id: string | null;
  destination_name: string;
  destination_code: string;
  case_kind: "export" | "import" | "domestic";
  existing: { id: string; name: string; item_count: number }[];
  source_items: number;
};

type CaseRow = {
  id: string;
  case_number: string;
  destination_template_id: string | null;
  destination_country_code: string | null;
  case_kind: string | null;
  tpl_code: string | null;
  tpl_name: string | null;
};

async function caseRow(db: D1Database, caseId: string): Promise<CaseRow | null> {
  return first<CaseRow>(
    db,
    `SELECT cs.id, cs.case_number, cs.destination_template_id, cs.destination_country_code, cs.case_kind,
            dt.country_code AS tpl_code, dt.country_name AS tpl_name
     FROM cases cs LEFT JOIN destination_templates dt ON dt.id = cs.destination_template_id
     WHERE cs.id = ?`,
    caseId,
  );
}

/** Điểm đến thật của ca: ca "Nước khác" nhưng mã nước là một nước cụ thể (vd TH) -> dùng dòng nước đó nếu có. */
async function resolveDestination(db: D1Database, cs: CaseRow): Promise<{ id: string | null; code: string; name: string }> {
  const tplId = cs.destination_template_id;
  const cc = String(cs.destination_country_code || "").toUpperCase();
  if (tplId === "dst_other" && cc && cc !== "XX") {
    const d = await first<{ id: string; country_code: string; country_name: string }>(
      db,
      "SELECT id, country_code, country_name FROM destination_templates WHERE country_code = ? AND is_active = 1 ORDER BY CASE WHEN entry_type = 'country_list' THEN 1 ELSE 0 END, id LIMIT 1",
      cc,
    );
    if (d) return { id: d.id, code: d.country_code, name: d.country_name };
  }
  return { id: tplId, code: String(cs.tpl_code || cc || ""), name: String(cs.tpl_name || "") };
}

function kindMatches(tplKind: string, kind: string): boolean {
  return tplKind === kind;
}

/** Template đang áp dụng đúng điểm đến + đúng loại ca (không tính template "mọi điểm đến"). */
export async function exactTemplates(db: D1Database, destId: string | null, kind: string): Promise<DocTemplate[]> {
  if (!destId) return [];
  const list = await loadTemplates(db, { includeHidden: false });
  return list.filter((t) => Number(t.dest_any) !== 1 && kindMatches(t.case_kind, kind) && (t.destinations || []).some((d) => d.id === destId));
}

const VISIBLE = `IFNULL(ci.species_hidden, 0) = 0 AND IFNULL(ci.rule_hidden, 0) = 0 AND IFNULL(ci.kind_hidden, 0) = 0
  AND IFNULL(ci.tpl_hidden, 0) = 0 AND IFNULL(ci.pet_hidden, 0) = 0`;

type SrcItem = {
  item_key: string;
  label: string;
  description: string | null;
  customer_provides: number;
  is_required: number;
  sort_order: number;
  prepared_by: string | null;
  due_days_before_flight: number | null;
  customer_guidance: string | null;
  needs_confirm: number;
};

export async function caseTemplateSourceItems(db: D1Database, caseId: string): Promise<SrcItem[]> {
  const rows = await all<SrcItem & { pet_id: string | null; primary_pet: string | null }>(
    db,
    `SELECT ci.item_key, ci.label, ci.description, ci.customer_provides, ci.is_required, ci.sort_order,
            ci.prepared_by, ci.due_days_before_flight, ci.customer_guidance, ci.needs_confirm,
            ci.pet_id, cs.pet_id AS primary_pet
     FROM case_checklist_items ci JOIN cases cs ON cs.id = ci.case_id
     WHERE ci.case_id = ? AND ${VISIBLE}
     ORDER BY CASE WHEN ci.pet_id IS NULL OR ci.pet_id = cs.pet_id THEN 0 ELSE 1 END, ci.sort_order, ci.created_at, ci.id`,
    caseId,
  );
  const seen = new Set<string>();
  const out: SrcItem[] = [];
  for (const r of rows) {
    const k = String(r.label || "").trim().toLowerCase();
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(r);
  }
  return out;
}

export async function caseTemplateTarget(db: D1Database, caseId: string): Promise<CaseTemplateTarget | null> {
  const cs = await caseRow(db, caseId);
  if (!cs) return null;
  const dest = await resolveDestination(db, cs);
  const kind = parseCaseKindExtended(cs.case_kind);
  const exact = await exactTemplates(db, dest.id, kind);
  const items = await caseTemplateSourceItems(db, caseId);
  return {
    case_id: cs.id,
    case_number: cs.case_number,
    destination_template_id: dest.id,
    destination_name: dest.name,
    destination_code: dest.code,
    case_kind: kind,
    existing: exact.map((t) => ({ id: t.id, name: t.name, item_count: Number(t.item_count || 0) })),
    source_items: items.length,
  };
}

function slug(label: string, i: number): string {
  const s = String(label || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 60);
  return s || `muc_${i + 1}`;
}

export async function saveCaseChecklistAsTemplate(
  db: D1Database,
  caseId: string,
  userId: string,
  opts: { overwrite?: boolean } = {},
): Promise<
  | { ok: true; template_id: string; template_name: string; items: number; overwrote: boolean; hidden_old_items: number }
  | { ok: false; status: number; error: string; existing?: { id: string; name: string; item_count: number }[] }
> {
  const target = await caseTemplateTarget(db, caseId);
  if (!target) return { ok: false, status: 404, error: "Không thấy hồ sơ" };
  if (!target.destination_template_id || target.destination_template_id === "dst_other") {
    return { ok: false, status: 400, error: "Ca chưa có nước đến cụ thể. Chọn nước đến trước khi lưu template." };
  }
  const items = await caseTemplateSourceItems(db, caseId);
  if (!items.length) return { ok: false, status: 400, error: "Checklist của ca đang trống. Thêm giấy tờ trước khi lưu template." };
  if (target.existing.length && !opts.overwrite) {
    return {
      ok: false,
      status: 409,
      error: `Đã có template cho ${target.destination_name} · ${DOC_KIND_LABELS[target.case_kind]}. Xác nhận để ghi đè.`,
      existing: target.existing,
    };
  }
  const now = nowIso();
  let templateId: string;
  let templateName: string;
  let hidden = 0;
  const overwrote = target.existing.length > 0;
  if (overwrote) {
    templateId = target.existing[0].id;
    templateName = target.existing[0].name;
    const res = await run(db, "UPDATE ck_template_items SET is_active = 0, updated_at = ? WHERE template_id = ? AND is_active = 1", now, templateId);
    hidden = res.meta?.changes ?? 0;
    await run(db, "UPDATE ck_templates SET updated_by = ?, updated_at = ? WHERE id = ?", userId, now, templateId);
  } else {
    templateId = newId("dtpl");
    templateName = `${DOC_KIND_LABELS[target.case_kind]} · ${target.destination_name}`;
    await run(
      db,
      `INSERT INTO ck_templates (id, name, description, case_kind, species, dest_any, is_active, sort_order, source_kind, source_destination_id, created_by, updated_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'all', 0, 1, 100, 'case', ?, ?, ?, ?, ?)`,
      templateId,
      templateName.slice(0, 200),
      `Lưu từ checklist của ca ${target.case_number}.`,
      target.case_kind,
      target.destination_template_id,
      userId,
      userId,
      now,
      now,
    );
    await run(db, "INSERT OR IGNORE INTO ck_template_destinations (template_id, destination_template_id) VALUES (?, ?)", templateId, target.destination_template_id);
  }
  const usedKeys = new Set<string>();
  let n = 0;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    let key = slug(it.label, i);
    while (usedKeys.has(key)) key = `${key}_${i + 1}`;
    usedKeys.add(key);
    // Ghi đè: nếu mục cũ cùng mã đang ẩn thì dùng lại dòng đó (không tạo trùng khóa).
    const old = await first<{ id: string }>(db, "SELECT id FROM ck_template_items WHERE template_id = ? AND item_key = ? LIMIT 1", templateId, key);
    if (old) {
      await run(
        db,
        `UPDATE ck_template_items SET label = ?, description = ?, customer_provides = ?, is_required = ?, sort_order = ?, prepared_by = ?,
           due_days_before_flight = ?, customer_guidance = ?, needs_confirm = ?, is_active = 1, updated_at = ?
         WHERE id = ?`,
        it.label, it.description, it.customer_provides ? 1 : 0, it.is_required ? 1 : 0, (i + 1) * 10, it.prepared_by,
        it.due_days_before_flight, it.customer_guidance, it.needs_confirm ? 1 : 0, now, old.id,
      );
    } else {
      await run(
        db,
        `INSERT INTO ck_template_items (id, template_id, item_key, label, description, species, customer_provides, is_required, sort_order, is_active,
           prepared_by, due_days_before_flight, customer_guidance, needs_confirm, applies_to, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'all', ?, ?, ?, 1, ?, ?, ?, ?, 'pet', ?, ?)`,
        newId("dti"), templateId, key, it.label, it.description, it.customer_provides ? 1 : 0, it.is_required ? 1 : 0, (i + 1) * 10,
        it.prepared_by, it.due_days_before_flight, it.customer_guidance, it.needs_confirm ? 1 : 0, now, now,
      );
    }
    n++;
  }
  return { ok: true, template_id: templateId, template_name: templateName, items: n, overwrote, hidden_old_items: hidden };
}
