import { casePetsReady } from "./case-pets";
import { all, first, run } from "./db";
import { newId, nowIso } from "./ids";
import { formatRequestMessage, type RequestItem } from "./checklist-format";
import { applyCaseKindChecklist, caseKindReady, parseCaseKind } from "./case-kind";
import { docTemplatesReady, instantiateFromDocTemplates } from "./doc-templates";
import { isOwnerLevelItem, syncIdentityFromPassports } from "./owner-items";
export { formatRequestMessage, formatDateVN, parseTravelModes, TRAVEL_MODES, TRAVEL_MODE_LABELS, type RequestItem } from "./checklist-format";

export const CHECKLIST_STATUSES = ["missing", "received", "verified", "not_applicable"] as const;
export const CHECKLIST_LABELS: Record<string, string> = {
  missing: "Thiếu",
  received: "Đã nhận",
  verified: "Đã kiểm tra",
  not_applicable: "Không áp dụng",
};
export const PREPARED_BY = ["parent", "petvisa", "vet", "authority"] as const;
export const PREPARED_BY_LABELS: Record<(typeof PREPARED_BY)[number], string> = {
  parent: "Ba mẹ",
  petvisa: "Petvisa",
  vet: "Thú y",
  authority: "Chi cục",
};
/** Giai đoạn bị chặn khi checklist bắt buộc chưa đủ. */
export const GATED_STAGES = ["flight", "complete"];

function modeMatches(travelModes: unknown, caseMode: string | null | undefined): boolean {
  const raw = String(travelModes || "").trim();
  if (!raw) return true;
  const mode = String(caseMode || "").trim().toLowerCase();
  if (!mode || mode === "tbd") return true;
  return raw.split(",").map((s) => s.trim()).includes(mode);
}

export type InstantiateResult = { created: number; labels: string[] };

/**
 * Sinh / bổ sung checklist cho hồ sơ từ mẫu điểm đến.
 * Chỉ THÊM mục chưa có (cùng item_key); không xóa, không ghi đè mục đã nhận / đã kiểm tra.
 */

/** Đường cũ (trước 0020): một bộ giấy tờ cho cả ca, không cột pet_id. */
async function instantiateChecklistLegacy(db: D1Database, caseId: string): Promise<InstantiateResult> {
  const cs = await first<{
    destination_template_id: string | null;
    species: string;
    pet_travel_mode: string | null;
  }>(
    db,
    "SELECT cs.destination_template_id, cs.pet_travel_mode, p.species FROM cases cs JOIN pets p ON p.id = cs.pet_id WHERE cs.id = ?",
    caseId,
  );
  if (!cs || !cs.destination_template_id) return { created: 0, labels: [] };
  const items = await all<Record<string, unknown>>(
    db,
    `SELECT * FROM destination_checklist_items
     WHERE destination_template_id = ? AND is_active = 1 AND (species = 'all' OR species = ?)
     ORDER BY sort_order, id`,
    cs.destination_template_id,
    cs.species,
  );
  const now = nowIso();
  const labels: string[] = [];
  for (const t of items) {
    if (!modeMatches(t.travel_modes, cs.pet_travel_mode)) continue;
    const prepared = PREPARED_BY.includes(t.prepared_by as (typeof PREPARED_BY)[number])
      ? t.prepared_by
      : Number(t.customer_provides) === 1
        ? "parent"
        : "petvisa";
    const customerProvides = prepared === "parent" || Number(t.customer_provides) === 1 ? 1 : 0;
    const res = await run(
      db,
      `INSERT OR IGNORE INTO case_checklist_items
        (id, case_id, template_item_id, item_key, label, description, customer_provides, is_required, status, sort_order,
         prepared_by, due_days_before_flight, customer_guidance, needs_confirm, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'missing', ?, ?, ?, ?, ?, ?, ?)`,
      newId("cci"),
      caseId,
      t.id,
      t.item_key,
      t.label,
      t.description ?? null,
      customerProvides,
      t.is_required,
      t.sort_order,
      prepared,
      t.due_days_before_flight ?? null,
      t.customer_guidance ?? null,
      Number(t.needs_confirm) ? 1 : 0,
      now,
      now,
    );
    if ((res.meta?.changes ?? 0) > 0) labels.push(String(t.label));
  }
  return { created: labels.length, labels };
}

/** v1.83: sau khi tạo giấy tờ, giấy tờ tuỳ thân của ba mẹ tự "Đã nhận" nếu khách đã có hộ chiếu. */
export async function instantiateChecklist(db: D1Database, caseId: string): Promise<InstantiateResult> {
  const r = await instantiateChecklistInner(db, caseId);
  const cs = await first<{ customer_id: string }>(db, "SELECT customer_id FROM cases WHERE id = ?", caseId).catch(() => null);
  if (cs?.customer_id) await syncIdentityFromPassports(db, null, cs.customer_id).catch(() => 0);
  return r;
}
async function instantiateChecklistInner(db: D1Database, caseId: string): Promise<InstantiateResult> {
  if (await docTemplatesReady(db)) {
    const r = await instantiateFromDocTemplates(db, caseId);
    return { created: r.created, labels: r.labels };
  }
  if (await caseKindReady(db)) {
    const row = await first<{ case_kind: string | null }>(db, "SELECT case_kind FROM cases WHERE id = ?", caseId);
    if (parseCaseKind(row?.case_kind) === "import") {
      const r = await applyCaseKindChecklist(db, caseId, "import");
      return { created: r.created, labels: [] };
    }
  }
  if (!(await casePetsReady(db))) {
    const legacy = await instantiateChecklistLegacy(db, caseId);
    if (await caseKindReady(db)) await applyCaseKindChecklist(db, caseId, "export");
    return legacy;
  }
  const cs = await first<{ destination_template_id: string | null; pet_id: string | null; pet_travel_mode: string | null }>(
    db, "SELECT destination_template_id, pet_id, pet_travel_mode FROM cases WHERE id = ?", caseId,
  );
  if (!cs || !cs.destination_template_id || !cs.pet_id) return { created: 0, labels: [] };
  // v1.18: mỗi bé trong ca có bộ giấy tờ riêng (bé chính theo cases.pet_id; bé phụ từ case_pets).
  const pets = await all<{ pet_id: string; species: string; mode: string | null; role: string }>(
    db,
    `SELECT cp.pet_id, p.species, CASE WHEN cp.role = 'primary' THEN ? ELSE cp.travel_mode END AS mode, cp.role
     FROM case_pets cp JOIN pets p ON p.id = cp.pet_id
     WHERE cp.case_id = ? AND cp.removed_at IS NULL
     ORDER BY CASE cp.role WHEN 'primary' THEN 0 ELSE 1 END`,
    cs.pet_travel_mode, caseId,
  ).catch(() => [] as { pet_id: string; species: string; mode: string | null; role: string }[]);
  if (!pets.some((p) => p.pet_id === cs.pet_id)) {
    const prim = await first<{ species: string }>(db, "SELECT species FROM pets WHERE id = ?", cs.pet_id);
    if (prim) pets.unshift({ pet_id: cs.pet_id, species: prim.species, mode: cs.pet_travel_mode, role: "primary" });
  }
  const now = nowIso();
  const labels: string[] = [];
  for (const pet of pets) {
    const items = await all<Record<string, unknown>>(
      db,
      `SELECT * FROM destination_checklist_items
       WHERE destination_template_id = ? AND is_active = 1 AND (species = 'all' OR species = ?)
       ORDER BY sort_order, id`,
      cs.destination_template_id,
      pet.species,
    );
    const isPrimary = pet.pet_id === cs.pet_id;
    for (const t of items) {
      if (!modeMatches(t.travel_modes, pet.mode)) continue;
      // v1.83: giấy tờ của ba mẹ chỉ 1 mục cho cả ca (gắn bé chính)
      if (!isPrimary && isOwnerLevelItem({ item_key: t.item_key, label: t.label })) continue;
      // Đã có mục này cho bé (cùng mẫu hoặc cùng mã) thì bỏ qua.
      const exists = await first(
        db,
        `SELECT 1 AS x FROM case_checklist_items
         WHERE case_id = ? AND COALESCE(pet_id, ?) = ? AND (template_item_id = ? OR item_key = ? OR item_key = ?)`,
        caseId, cs.pet_id, pet.pet_id, t.id, t.item_key, `${String(t.item_key)}__${pet.pet_id}`,
      );
      if (exists) continue;
      const plainTaken = await first(db, "SELECT 1 AS x FROM case_checklist_items WHERE case_id = ? AND item_key = ?", caseId, t.item_key);
      const key = plainTaken || !isPrimary ? `${String(t.item_key)}__${pet.pet_id}` : String(t.item_key);
      const prepared = PREPARED_BY.includes(t.prepared_by as (typeof PREPARED_BY)[number])
        ? t.prepared_by
        : Number(t.customer_provides) === 1
          ? "parent"
          : "petvisa";
      const customerProvides = prepared === "parent" || Number(t.customer_provides) === 1 ? 1 : 0;
      const res = await run(
        db,
        `INSERT OR IGNORE INTO case_checklist_items
          (id, case_id, template_item_id, item_key, label, description, customer_provides, is_required, status, sort_order,
           prepared_by, due_days_before_flight, customer_guidance, needs_confirm, pet_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'missing', ?, ?, ?, ?, ?, ?, ?, ?)`,
        newId("cci"),
        caseId,
        t.id,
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
        pet.pet_id,
        now,
        now,
      );
      if ((res.meta?.changes ?? 0) > 0) labels.push(String(t.label));
    }
  }
  if (await caseKindReady(db)) await applyCaseKindChecklist(db, caseId, "export");
  return { created: labels.length, labels };
}

export type ChecklistGap = { id: string; label: string; status: string };

/** Mục bắt buộc chưa "đã kiểm tra" / "không áp dụng". */
export async function checklistGaps(db: D1Database, caseId: string): Promise<ChecklistGap[]> {
  return all<ChecklistGap>(
    db,
    `SELECT id, label, status FROM case_checklist_items
     WHERE case_id = ? AND is_required = 1 AND status NOT IN ('verified', 'not_applicable')
       AND IFNULL(species_hidden,0)=0 AND IFNULL(rule_hidden,0)=0 AND IFNULL(pet_hidden,0)=0 AND IFNULL(kind_hidden,0)=0 AND IFNULL(tpl_hidden,0)=0
     ORDER BY sort_order, label`,
    caseId,
  );
}

/** Tóm tắt checklist cho danh sách hồ sơ. */
export async function checklistSummaries(db: D1Database, caseIds: string[]): Promise<Record<string, { total: number; required_open: number; customer_missing: number }>> {
  const out: Record<string, { total: number; required_open: number; customer_missing: number }> = {};
  if (!caseIds.length) return out;
  for (let i = 0; i < caseIds.length; i += 80) {
    const chunk = caseIds.slice(i, i + 80);
    const rows = await all<{ case_id: string; total: number; required_open: number; customer_missing: number }>(
      db,
      `SELECT case_id, COUNT(*) AS total,
              SUM(CASE WHEN is_required = 1 AND status NOT IN ('verified', 'not_applicable') THEN 1 ELSE 0 END) AS required_open,
              SUM(CASE WHEN (customer_provides = 1 OR prepared_by = 'parent') AND status = 'missing' THEN 1 ELSE 0 END) AS customer_missing
       FROM case_checklist_items
       WHERE case_id IN (${chunk.map(() => "?").join(",")})
         AND IFNULL(species_hidden,0)=0 AND IFNULL(rule_hidden,0)=0 AND IFNULL(pet_hidden,0)=0 AND IFNULL(kind_hidden,0)=0 AND IFNULL(tpl_hidden,0)=0
       GROUP BY case_id`,
      ...chunk,
    );
    for (const r of rows) out[r.case_id] = { total: Number(r.total), required_open: Number(r.required_open), customer_missing: Number(r.customer_missing) };
  }
  return out;
}

function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.slice(0, 10).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export type RequestMessageData = {
  text: string;
  items: Array<RequestItem & { id: string }>;
  customer_name: string;
  pet_name: string;
  destination_name: string;
  phone: string | null;
  zalo_id: string | null;
};

export async function buildRequestMessage(db: D1Database, caseId: string): Promise<RequestMessageData | null> {
  const cs = await first<{
    id: string;
    travel_date: string | null;
    customer_name: string;
    phone: string | null;
    zalo_id: string | null;
    pet_name: string;
    destination_name: string | null;
  }>(
    db,
    `SELECT cs.id, cs.travel_date, c.full_name AS customer_name, c.phone, c.zalo_id,
            p.name AS pet_name, dt.country_name AS destination_name
     FROM cases cs
     JOIN customers c ON c.id = cs.customer_id
     JOIN pets p ON p.id = cs.pet_id
     LEFT JOIN destination_templates dt ON dt.id = cs.destination_template_id
     WHERE cs.id = ?`,
    caseId,
  );
  if (!cs) return null;
  const ready = await casePetsReady(db);
  const rows = await all<{
    id: string;
    label: string;
    status: string;
    customer_provides: number;
    prepared_by: string | null;
    tpl_prepared_by: string | null;
    customer_guidance: string | null;
    tpl_guidance: string | null;
    due_days_before_flight: number | null;
    tpl_due: number | null;
    other_pet: string | null;
  }>(
    db,
    ready
      ? `SELECT ci.id, ci.label, ci.status, ci.customer_provides, ci.prepared_by, t.prepared_by AS tpl_prepared_by,
            CASE WHEN ci.pet_id IS NOT NULL AND ci.pet_id <> (SELECT pet_id FROM cases WHERE id = ci.case_id) THEN ip.name END AS other_pet,
            ci.customer_guidance, t.customer_guidance AS tpl_guidance,
            ci.due_days_before_flight, t.due_days_before_flight AS tpl_due
         FROM case_checklist_items ci
         LEFT JOIN destination_checklist_items t ON t.id = ci.template_item_id
         LEFT JOIN pets ip ON ip.id = ci.pet_id
         WHERE ci.case_id = ?
         ORDER BY ci.sort_order, ci.label`
      : `SELECT ci.id, ci.label, ci.status, ci.customer_provides, ci.prepared_by, t.prepared_by AS tpl_prepared_by,
            NULL AS other_pet,
            ci.customer_guidance, t.customer_guidance AS tpl_guidance,
            ci.due_days_before_flight, t.due_days_before_flight AS tpl_due
         FROM case_checklist_items ci
         LEFT JOIN destination_checklist_items t ON t.id = ci.template_item_id
         WHERE ci.case_id = ?
         ORDER BY ci.sort_order, ci.label`,
    caseId,
  );
  const items: Array<RequestItem & { id: string }> = [];
  for (const r of rows) {
    if (r.status !== "missing") continue;
    const prepared = r.prepared_by || r.tpl_prepared_by || (Number(r.customer_provides) === 1 ? "parent" : "petvisa");
    if (prepared !== "parent" && Number(r.customer_provides) !== 1) continue;
    const days = r.due_days_before_flight ?? r.tpl_due ?? null;
    const due = cs.travel_date && days != null ? addDaysIso(cs.travel_date, -Number(days)) : null;
    items.push({
      id: r.id,
      label: r.other_pet ? `${r.label} (bé ${r.other_pet})` : r.label,
      guidance: r.tpl_guidance || r.customer_guidance || null,
      due_date: due,
      due_days_before_flight: days,
    });
  }
  const dest = cs.destination_name || "nước đến";
  return {
    text: formatRequestMessage({
      customer_name: cs.customer_name,
      pet_name: cs.pet_name,
      destination_name: dest,
      items,
    }),
    items,
    customer_name: cs.customer_name,
    pet_name: cs.pet_name,
    destination_name: dest,
    phone: cs.phone,
    zalo_id: cs.zalo_id,
  };
}

export type SpeciesSyncResult = { species: string; added: number; hidden: number; restored: number; labels_added: string[]; labels_hidden: string[]; labels_restored: string[] };

/** Mục checklist (từ bảng yêu cầu theo nước) không khớp loài hiện tại của bé và chưa bị ẩn. */
export async function speciesMismatch(db: D1Database, caseId: string): Promise<{ species: string; to_hide: number; to_restore: number; hidden: number }> {
  if (!(await casePetsReady(db))) {
    const row = await first<{ species: string; to_hide: number; to_restore: number; hidden: number }>(
      db,
      `SELECT p.species AS species,
         (SELECT COUNT(*) FROM case_checklist_items ci JOIN destination_checklist_items t ON t.id = ci.template_item_id
           WHERE ci.case_id = cs.id AND IFNULL(ci.species_hidden, 0) = 0 AND t.species NOT IN ('all', p.species)) AS to_hide,
         (SELECT COUNT(*) FROM case_checklist_items ci JOIN destination_checklist_items t ON t.id = ci.template_item_id
           WHERE ci.case_id = cs.id AND IFNULL(ci.species_hidden, 0) = 1 AND t.species IN ('all', p.species)) AS to_restore,
         (SELECT COUNT(*) FROM case_checklist_items ci WHERE ci.case_id = cs.id AND IFNULL(ci.species_hidden, 0) = 1) AS hidden
       FROM cases cs JOIN pets p ON p.id = cs.pet_id WHERE cs.id = ?`,
      caseId,
    );
    return row ? { species: row.species, to_hide: Number(row.to_hide), to_restore: Number(row.to_restore), hidden: Number(row.hidden) } : { species: "", to_hide: 0, to_restore: 0, hidden: 0 };
  }
  const row = await first<{ species: string; to_hide: number; to_restore: number; hidden: number }>(
    db,
    `SELECT p.species AS species,
       (SELECT COUNT(*) FROM case_checklist_items ci JOIN destination_checklist_items t ON t.id = ci.template_item_id
         JOIN pets ip ON ip.id = COALESCE(ci.pet_id, cs.pet_id)
         WHERE ci.case_id = cs.id AND IFNULL(ci.pet_hidden, 0) = 0 AND IFNULL(ci.species_hidden, 0) = 0 AND t.species NOT IN ('all', ip.species)) AS to_hide,
       (SELECT COUNT(*) FROM case_checklist_items ci JOIN destination_checklist_items t ON t.id = ci.template_item_id
         JOIN pets ip ON ip.id = COALESCE(ci.pet_id, cs.pet_id)
         WHERE ci.case_id = cs.id AND IFNULL(ci.pet_hidden, 0) = 0 AND IFNULL(ci.species_hidden, 0) = 1 AND t.species IN ('all', ip.species)) AS to_restore,
       (SELECT COUNT(*) FROM case_checklist_items ci WHERE ci.case_id = cs.id AND IFNULL(ci.species_hidden, 0) = 1) AS hidden
     FROM cases cs JOIN pets p ON p.id = cs.pet_id WHERE cs.id = ?`,
    caseId,
  );
  return row ? { species: row.species, to_hide: Number(row.to_hide), to_restore: Number(row.to_restore), hidden: Number(row.hidden) } : { species: "", to_hide: 0, to_restore: 0, hidden: 0 };
}

/**
 * Cập nhật checklist theo loài của bé:
 * - mục không còn áp dụng: ẩn (status = not_applicable, lưu trạng thái cũ), KHÔNG xóa;
 * - mục đã ẩn nay áp dụng lại: khôi phục trạng thái cũ;
 * - thêm mục còn thiếu theo bảng yêu cầu.
 */
export async function syncChecklistSpecies(db: D1Database, caseId: string, userId: string | null): Promise<SpeciesSyncResult> {
  const ready = await casePetsReady(db);
  const pet = await first<{ species: string }>(db, "SELECT p.species FROM cases cs JOIN pets p ON p.id = cs.pet_id WHERE cs.id = ?", caseId);
  const species = pet?.species || "";
  const now = nowIso();
  const toHide = await all<{ id: string; label: string; status: string }>(
    db,
    ready
      ? `SELECT ci.id, ci.label, ci.status FROM case_checklist_items ci JOIN destination_checklist_items t ON t.id = ci.template_item_id
     JOIN cases cs ON cs.id = ci.case_id JOIN pets ip ON ip.id = COALESCE(ci.pet_id, cs.pet_id)
     WHERE ci.case_id = ? AND IFNULL(ci.pet_hidden, 0) = 0 AND IFNULL(ci.species_hidden, 0) = 0 AND t.species NOT IN ('all', ip.species)`
      : `SELECT ci.id, ci.label, ci.status FROM case_checklist_items ci JOIN destination_checklist_items t ON t.id = ci.template_item_id
     WHERE ci.case_id = ? AND IFNULL(ci.species_hidden, 0) = 0 AND t.species NOT IN ('all', ?)`,
    ...(ready ? [caseId] : [caseId, species]),
  );
  for (const it of toHide) {
    await run(
      db,
      `UPDATE case_checklist_items SET species_hidden = 1, species_prev_status = status, status = 'not_applicable', updated_by = ?, updated_at = ? WHERE id = ?`,
      userId, now, it.id,
    );
  }
  const toRestore = await all<{ id: string; label: string }>(
    db,
    ready
      ? `SELECT ci.id, ci.label FROM case_checklist_items ci JOIN destination_checklist_items t ON t.id = ci.template_item_id
     JOIN cases cs ON cs.id = ci.case_id JOIN pets ip ON ip.id = COALESCE(ci.pet_id, cs.pet_id)
     WHERE ci.case_id = ? AND IFNULL(ci.pet_hidden, 0) = 0 AND IFNULL(ci.species_hidden, 0) = 1 AND t.species IN ('all', ip.species)`
      : `SELECT ci.id, ci.label FROM case_checklist_items ci JOIN destination_checklist_items t ON t.id = ci.template_item_id
     WHERE ci.case_id = ? AND IFNULL(ci.species_hidden, 0) = 1 AND t.species IN ('all', ?)`,
    ...(ready ? [caseId] : [caseId, species]),
  );
  for (const it of toRestore) {
    await run(
      db,
      `UPDATE case_checklist_items SET species_hidden = 0, status = COALESCE(species_prev_status, 'missing'), species_prev_status = NULL, updated_by = ?, updated_at = ? WHERE id = ?`,
      userId, now, it.id,
    );
  }
  // 0014: mục master đã tắt (is_active = 0, ví dụ RNATT Canada): ẩn, lưu trạng thái cũ; bật lại thì khôi phục.
  await run(
    db,
    `UPDATE case_checklist_items SET rule_hidden = 1, rule_prev_status = status, status = 'not_applicable', updated_by = ?, updated_at = ?
     WHERE case_id = ? AND IFNULL(rule_hidden, 0) = 0
       AND template_item_id IN (SELECT id FROM destination_checklist_items WHERE is_active = 0)`,
    userId, now, caseId,
  );
  await run(
    db,
    `UPDATE case_checklist_items SET rule_hidden = 0, status = COALESCE(rule_prev_status, 'missing'), rule_prev_status = NULL, updated_by = ?, updated_at = ?
     WHERE case_id = ? AND IFNULL(rule_hidden, 0) = 1
       AND template_item_id IN (SELECT id FROM destination_checklist_items WHERE is_active = 1)`,
    userId, now, caseId,
  );
  const inst = await instantiateChecklist(db, caseId);
  return {
    species,
    added: inst.created,
    hidden: toHide.length,
    restored: toRestore.length,
    labels_added: inst.labels,
    labels_hidden: toHide.map((x) => x.label),
    labels_restored: toRestore.map((x) => x.label),
  };
}
