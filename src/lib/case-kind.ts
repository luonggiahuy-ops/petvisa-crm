/** Ca xuất / Ca nhập: checklist theo loại; đổi loại chỉ ẩn mục, không xóa. */

import { all, first, run } from "./db";
import { newId, nowIso } from "./ids";
import { casePetsReady } from "./case-pets";
import { isOwnerLevelItem } from "./owner-items";

export const CASE_KINDS = ["export", "import"] as const;
export type CaseKind = (typeof CASE_KINDS)[number];
export const CASE_KIND_LABELS: Record<CaseKind, string> = {
  export: "Ca xuất",
  import: "Ca nhập",
};
export const IMPORT_KEY_PREFIX = "imp_";

let kindReady: boolean | null = null;
export async function caseKindReady(db: D1Database): Promise<boolean> {
  if (kindReady === true) return true;
  try {
    await first(db, "SELECT case_kind FROM cases LIMIT 1");
    kindReady = true;
    return true;
  } catch {
    kindReady = false;
    return false;
  }
}

export function parseCaseKind(v: unknown, fallback: CaseKind = "export"): CaseKind {
  const s = String(v || "").trim();
  return s === "import" || s === "export" ? s : fallback;
}

export function isImportKey(itemKey: string): boolean {
  return String(itemKey || "").startsWith(IMPORT_KEY_PREFIX);
}

type ImportTpl = {
  id: string;
  item_key: string;
  label: string;
  description: string | null;
  applies_to: "case" | "pet";
  customer_provides: number;
  is_required: number;
  sort_order: number;
};

export async function listImportTemplates(db: D1Database): Promise<ImportTpl[]> {
  return all<ImportTpl>(
    db,
    `SELECT id, item_key, label, description, applies_to, customer_provides, is_required, sort_order
     FROM import_checklist_items WHERE is_active = 1 ORDER BY sort_order, item_key`,
  );
}

async function hideOrRestoreForKind(db: D1Database, caseId: string, kind: CaseKind): Promise<void> {
  const now = nowIso();
  const items = await all<{ id: string; item_key: string; status: string; kind_hidden: number }>(
    db,
    "SELECT id, item_key, status, IFNULL(kind_hidden, 0) AS kind_hidden FROM case_checklist_items WHERE case_id = ?",
    caseId,
  );
  for (const it of items) {
    const show = kind === "import" ? isImportKey(it.item_key) : !isImportKey(it.item_key);
    if (show && Number(it.kind_hidden) === 1) {
      await run(
        db,
        `UPDATE case_checklist_items
         SET status = COALESCE(kind_prev_status, status), kind_hidden = 0, kind_prev_status = NULL, updated_at = ?
         WHERE id = ?`,
        now, it.id,
      );
    } else if (!show && Number(it.kind_hidden) !== 1) {
      await run(
        db,
        `UPDATE case_checklist_items
         SET kind_hidden = 1, kind_prev_status = status, status = 'not_applicable', updated_at = ?
         WHERE id = ?`,
        now, it.id,
      );
    }
  }
}

async function instantiateImportItems(db: D1Database, caseId: string): Promise<number> {
  const cs = await first<{ pet_id: string | null }>(db, "SELECT pet_id FROM cases WHERE id = ?", caseId);
  if (!cs?.pet_id) return 0;
  const templates = await listImportTemplates(db);
  if (!templates.length) return 0;
  const petsReady = await casePetsReady(db);
  const pets = petsReady
    ? await all<{ pet_id: string; role: string }>(
        db,
        "SELECT pet_id, role FROM case_pets WHERE case_id = ? AND removed_at IS NULL ORDER BY CASE role WHEN 'primary' THEN 0 ELSE 1 END",
        caseId,
      )
    : [{ pet_id: cs.pet_id, role: "primary" }];
  if (!pets.some((p) => p.pet_id === cs.pet_id)) pets.unshift({ pet_id: cs.pet_id, role: "primary" });
  const now = nowIso();
  let created = 0;
  for (const t of templates) {
    const targets = t.applies_to === "case" || isOwnerLevelItem(t) /* v1.83 */ ? pets.filter((p) => p.role === "primary" || p.pet_id === cs.pet_id).slice(0, 1) : pets;
    for (const pet of targets) {
      const isPrimary = pet.pet_id === cs.pet_id;
      const exists = await first(
        db,
        `SELECT 1 AS x FROM case_checklist_items
         WHERE case_id = ? AND (item_key = ? OR item_key = ?) AND COALESCE(pet_id, ?) = ?`,
        caseId, t.item_key, `${t.item_key}__${pet.pet_id}`, cs.pet_id, pet.pet_id,
      );
      if (exists) continue;
      const plainTaken = await first(db, "SELECT 1 AS x FROM case_checklist_items WHERE case_id = ? AND item_key = ?", caseId, t.item_key);
      const key = plainTaken || !isPrimary ? `${t.item_key}__${pet.pet_id}` : t.item_key;
      const res = await run(
        db,
        `INSERT OR IGNORE INTO case_checklist_items
          (id, case_id, template_item_id, item_key, label, description, customer_provides, is_required, status, sort_order,
           prepared_by, pet_id, kind_hidden, created_at, updated_at)
         VALUES (?, ?, NULL, ?, ?, ?, ?, ?, 'missing', ?, ?, ?, 0, ?, ?)`,
        newId("cci"), caseId, key, t.label, t.description, t.customer_provides, t.is_required, t.sort_order,
        Number(t.customer_provides) === 1 ? "parent" : "petvisa", pet.pet_id, now, now,
      );
      if ((res.meta?.changes ?? 0) > 0) created++;
    }
  }
  return created;
}

/** Ẩn / hiện mục theo loại ca, rồi tạo mục còn thiếu của loại mới. Không xóa mục cũ. */
export async function applyCaseKindChecklist(db: D1Database, caseId: string, kind: CaseKind): Promise<{ created: number }> {
  await hideOrRestoreForKind(db, caseId, kind);
  let created = 0;
  if (kind === "import") created = await instantiateImportItems(db, caseId);
  return { created };
}

export { instantiateImportItems, hideOrRestoreForKind };
