/** Truy vấn D1 cho đợt UX nhân viên 2. Không đổi schema. */
import { all, first, run } from "./db";
import { nowIso } from "./ids";
import { CASE_NOT_HIDDEN_SQL } from "./case-hidden";
import { notifyUser } from "./notify";
import { todayVN } from "./settings";
import { addDays } from "./dates";
import { getAirport } from "./airports";
import { checkAssignee } from "./assign";
import type { AppUser } from "./types";
import {
  collapseList,
  handoverNeeded,
  handoverNotifyCopy,
  isBlank,
  isForwardStage,
  lastTouchDay,
  missingFieldsForStage,
  pickDefaultStaff,
  stuckReasons,
  STUCK_LIMIT,
  type MissingField,
  type PetSnap,
} from "./staff-ux-batch2";

const DEST_NAME = `(CASE WHEN dt.id = 'dst_other' THEN COALESCE((SELECT ap.country FROM airports ap WHERE ap.iata = cs.destination_airport), dt.country_name) ELSE dt.country_name END)`;
const NOT_LOST_SQL = `NOT EXISTS (SELECT 1 FROM customers cu2 WHERE cu2.id = cs.customer_id AND IFNULL(cu2.is_lost, 0) = 1)`;
const LIVE = `cs.archived_at IS NULL AND IFNULL(cs.is_cancelled, 0) = 0 AND cs.current_stage <> 'complete' AND ${CASE_NOT_HIDDEN_SQL} AND ${NOT_LOST_SQL}`;
const OWNS = "(cs.owner_sales_id = ? OR cs.owner_document_id = ? OR cs.owner_operation_id = ? OR cs.primary_owner_id = ?)";
const CASE_COLS = `cs.id AS case_id, cs.case_number, cs.current_stage AS stage, p.name AS pet_name, c.id AS customer_id, c.full_name AS customer_name, c.phone, c.zalo_id, ${DEST_NAME} AS destination_name, cs.travel_date`;
const CASE_JOINS = `JOIN pets p ON p.id = cs.pet_id JOIN customers c ON c.id = cs.customer_id LEFT JOIN destination_templates dt ON dt.id = cs.destination_template_id`;

export async function listStuckCases(db: D1Database, user: AppUser, team: boolean, today: string) {
  const me = user.id;
  const scope = team ? "" : `AND ${OWNS}`;
  const rows = await all<Record<string, unknown>>(
    db,
    `SELECT ${CASE_COLS}, cs.updated_at, cs.customer_id,
        (SELECT MAX(a.created_at) FROM activity_logs a WHERE a.case_id = cs.id) AS last_activity_at,
        (SELECT MAX(h.created_at) FROM case_stage_history h WHERE h.case_id = cs.id) AS last_stage_at,
        (SELECT MAX(td.updated_at) FROM todos td WHERE td.case_id = cs.id) AS last_todo_at,
        CASE WHEN EXISTS (SELECT 1 FROM todos td WHERE td.case_id = cs.id AND td.status = 'open')
               OR EXISTS (SELECT 1 FROM tasks tk WHERE tk.case_id = cs.id AND tk.status IN ('open', 'in_progress'))
             THEN 1 ELSE 0 END AS has_open_todo,
        CASE WHEN EXISTS (SELECT 1 FROM case_milestones m
             WHERE m.case_id = cs.id AND IFNULL(m.actual_date, '') = '' AND IFNULL(m.planned_date, '') <> ''
               AND substr(m.planned_date, 1, 10) >= ?)
             THEN 1 ELSE 0 END AS has_upcoming_milestone
     FROM cases cs ${CASE_JOINS}
     WHERE ${LIVE} ${scope}
     ORDER BY cs.updated_at ASC
     LIMIT 200`,
    today, ...(team ? [] : [me, me, me, me]),
  );
  const stuck: Array<Record<string, unknown> & { last_touch_day: string | null; reasons: ReturnType<typeof stuckReasons>; reason_label: string; silent_days: number }> = [];
  for (const r of rows) {
    const last = lastTouchDay([
      r.updated_at as string,
      r.last_activity_at as string,
      r.last_stage_at as string,
      r.last_todo_at as string,
    ]);
    const reasons = stuckReasons({
      has_open_todo: Number(r.has_open_todo) === 1,
      has_upcoming_milestone: Number(r.has_upcoming_milestone) === 1,
      last_touch_day: last,
      today,
    });
    if (!reasons.length) continue;
    stuck.push({
      ...r,
      last_touch_day: last,
      reasons,
      reason_label: reasons.map((x) => x.label).join(" · "),
      silent_days: reasons.find((x) => x.code === "silent")?.silent_days || 0,
    });
  }
  stuck.sort((a, b) => Number(b.silent_days || 0) - Number(a.silent_days || 0) || String(a.case_number).localeCompare(String(b.case_number)));
  return { rows: stuck, limit: STUCK_LIMIT, collapsed: collapseList(stuck, STUCK_LIMIT, false) };
}

export async function listDocsQueue(db: D1Database, user: AppUser, team: boolean) {
  const me = user.id;
  const scope = team ? "" : `AND (cs.owner_document_id = ? OR cs.primary_owner_id = ? OR ${OWNS})`;
  return all<Record<string, unknown>>(
    db,
    `SELECT ${CASE_COLS}, cs.owner_document_id, cs.origin_airport, cs.destination_airport, cs.pet_travel_mode,
            CAST(julianday(substr(cs.travel_date, 1, 10)) - julianday(?) AS INTEGER) AS days_left,
            (SELECT COUNT(*) FROM case_checklist_items k WHERE k.case_id = cs.id AND k.is_required = 1
               AND k.status NOT IN ('verified', 'not_applicable')
               AND IFNULL(k.pet_hidden,0)=0 AND IFNULL(k.kind_hidden,0)=0 AND IFNULL(k.tpl_hidden,0)=0) AS missing_docs
     FROM cases cs ${CASE_JOINS}
     WHERE ${LIVE} AND cs.current_stage IN ('deposit', 'documents') ${scope}
     ORDER BY CASE WHEN IFNULL(cs.travel_date, '') = '' THEN 1 ELSE 0 END, cs.travel_date, cs.case_number
     LIMIT 40`,
    todayVN(), ...(team ? [] : [me, me, me, me, me, me]),
  );
}

export async function listDocsDeadlines(db: D1Database, user: AppUser, team: boolean, today: string) {
  const me = user.id;
  const scope = team ? "" : `AND ${OWNS}`;
  return all<Record<string, unknown>>(
    db,
    `SELECT ci.id, ci.label AS title, ci.case_id, cs.case_number, cs.current_stage AS stage, cs.travel_date,
            p.name AS pet_name, c.id AS customer_id, c.full_name AS customer_name, ${DEST_NAME} AS destination_name,
            date(cs.travel_date, '-' || ci.due_days_before_flight || ' days') AS due
     FROM case_checklist_items ci
     JOIN cases cs ON cs.id = ci.case_id
     ${CASE_JOINS}
     WHERE ${LIVE} AND ci.is_required = 1 AND ci.status NOT IN ('verified', 'not_applicable')
       AND IFNULL(ci.pet_hidden,0)=0 AND IFNULL(ci.kind_hidden,0)=0 AND IFNULL(ci.tpl_hidden,0)=0
       AND ci.due_days_before_flight IS NOT NULL AND IFNULL(cs.travel_date, '') <> ''
       AND date(cs.travel_date, '-' || ci.due_days_before_flight || ' days') <= ?
       ${scope}
     ORDER BY cs.travel_date, due, cs.case_number
     LIMIT 40`,
    addDays(today, 21), ...(team ? [] : [me, me, me, me]),
  );
}

export async function listOpsFlights(db: D1Database, user: AppUser, team: boolean, today: string) {
  const me = user.id;
  const scope = team ? "" : `AND (cs.owner_operation_id = ? OR cs.primary_owner_id = ? OR ${OWNS})`;
  const rows = await all<Record<string, unknown>>(
    db,
    `SELECT ${CASE_COLS}, cs.origin_airport, cs.destination_airport, cs.pet_travel_mode,
            CAST(julianday(substr(cs.travel_date, 1, 10)) - julianday(?) AS INTEGER) AS days_left,
            COALESCE(NULLIF(cs.origin_airport, ''), (SELECT f.origin FROM flight_segments f WHERE f.case_id = cs.id ORDER BY f.seq, f.depart_date LIMIT 1)) AS route_from_iata,
            COALESCE(NULLIF(cs.destination_airport, ''), (SELECT f.destination FROM flight_segments f WHERE f.case_id = cs.id ORDER BY f.seq DESC, f.depart_date DESC LIMIT 1)) AS route_to_iata,
            p.microchip_number, p.weight_kg,
            (SELECT COUNT(*) FROM case_checklist_items k WHERE k.case_id = cs.id AND IFNULL(k.pet_hidden, 0) = 0 AND IFNULL(k.kind_hidden, 0) = 0 AND IFNULL(k.tpl_hidden, 0) = 0) AS docs_total,
            (SELECT COUNT(*) FROM case_checklist_items k WHERE k.case_id = cs.id AND IFNULL(k.pet_hidden, 0) = 0 AND IFNULL(k.kind_hidden, 0) = 0 AND IFNULL(k.tpl_hidden, 0) = 0
               AND k.status IN ('received', 'verified', 'not_applicable')) AS docs_done
     FROM cases cs ${CASE_JOINS}
     WHERE ${LIVE} AND cs.current_stage IN ('deposit', 'documents', 'operation', 'flight')
       AND IFNULL(cs.travel_date, '') <> ''
       AND substr(cs.travel_date, 1, 10) BETWEEN ? AND ? ${scope}
     ORDER BY cs.travel_date, cs.case_number LIMIT 40`,
    today, today, addDays(today, 14), ...(team ? [] : [me, me, me, me, me, me]),
  );
  return rows.map((r) => {
    const missing = missingFieldsForStage("operation", r, [{
      id: "pet",
      name: r.pet_name as string,
      microchip_number: r.microchip_number as string,
      weight_kg: r.weight_kg as number,
    }]);
    return { ...r, missing: missing.map((m) => m.label), ready: missing.length === 0 };
  });
}

async function staffByRole(db: D1Database, role: string) {
  return all<{ id: string; name: string; role: string; base_role: string }>(
    db,
    `SELECT id, full_name AS name, role, role AS base_role FROM users
     WHERE is_active = 1 AND IFNULL(user_kind, 'internal') = 'internal'
       AND IFNULL(signup_status, 'approved') = 'approved' AND role = ?
     ORDER BY full_name`,
    role,
  );
}

export async function loadCasePetsSnap(db: D1Database, caseId: string): Promise<PetSnap[]> {
  const rows = await all<PetSnap>(
    db,
    `SELECT p.id, p.name, p.microchip_number, p.weight_kg
     FROM pets p
     WHERE p.id IN (
       SELECT pet_id FROM case_pets WHERE case_id = ? AND removed_at IS NULL
       UNION
       SELECT pet_id FROM cases WHERE id = ?
     )`,
    caseId, caseId,
  ).catch(async () => all<PetSnap>(db, `SELECT p.id, p.name, p.microchip_number, p.weight_kg FROM cases cs JOIN pets p ON p.id = cs.pet_id WHERE cs.id = ?`, caseId));
  return rows;
}

export async function advancePreview(db: D1Database, caseId: string, toStage: string) {
  const cs = await first<Record<string, unknown>>(db, "SELECT * FROM cases WHERE id = ?", caseId);
  if (!cs) return null;
  const pets = await loadCasePetsSnap(db, caseId);
  const from = String(cs.current_stage || "");
  const missing = isForwardStage(from, toStage) ? missingFieldsForStage(toStage, cs, pets) : [];
  const docs = await staffByRole(db, "document_staff");
  const ops = await staffByRole(db, "operation");
  const needHandover = handoverNeeded(toStage, cs);
  return {
    case_id: caseId,
    case_number: cs.case_number,
    from_stage: from,
    to_stage: toStage,
    customer_id: cs.customer_id,
    pet_name: (pets[0] && pets[0].name) || null,
    missing,
    needs_handover: needHandover,
    needs_prompt: missing.length > 0 || needHandover,
    owner_document_id: cs.owner_document_id || null,
    owner_operation_id: cs.owner_operation_id || null,
    default_document_id: cs.owner_document_id || pickDefaultStaff(docs, "document_staff"),
    default_operation_id: cs.owner_operation_id || pickDefaultStaff(ops, "operation"),
    docs_staff: docs,
    ops_staff: ops,
    travel_date: cs.travel_date || "",
    origin_airport: cs.origin_airport || "",
    destination_airport: cs.destination_airport || "",
    pet_travel_mode: cs.pet_travel_mode || "tbd",
    pets,
  };
}

export type AdvanceFill = {
  travel_date?: string | null;
  origin_airport?: string | null;
  destination_airport?: string | null;
  pet_travel_mode?: string | null;
  pets?: { id: string; microchip_number?: string | null; weight_kg?: number | string | null }[];
  owner_document_id?: string | null;
  owner_operation_id?: string | null;
};

export async function applyAdvanceFill(db: D1Database, caseId: string, fill: AdvanceFill | null | undefined): Promise<void> {
  if (!fill) return;
  const cs = await first<Record<string, unknown>>(db, "SELECT * FROM cases WHERE id = ?", caseId);
  if (!cs) return;
  const now = nowIso();
  const sets: string[] = [];
  const vals: unknown[] = [];
  if ("travel_date" in fill && !isBlank(fill.travel_date)) {
    sets.push("travel_date = ?");
    vals.push(String(fill.travel_date).slice(0, 10));
  }
  if ("origin_airport" in fill && !isBlank(fill.origin_airport)) {
    const ap = await getAirport(db, fill.origin_airport);
    sets.push("origin_airport = ?");
    vals.push(ap ? ap.iata : String(fill.origin_airport).trim().toUpperCase());
  }
  if ("destination_airport" in fill && !isBlank(fill.destination_airport)) {
    const ap = await getAirport(db, fill.destination_airport);
    sets.push("destination_airport = ?");
    vals.push(ap ? ap.iata : String(fill.destination_airport).trim().toUpperCase());
  }
  if ("pet_travel_mode" in fill && !isBlank(fill.pet_travel_mode) && String(fill.pet_travel_mode) !== "tbd") {
    const mode = String(fill.pet_travel_mode).trim().toLowerCase();
    if (["petc", "avih", "cargo"].includes(mode)) {
      sets.push("pet_travel_mode = ?");
      vals.push(mode);
    }
  }
  if ("owner_document_id" in fill && isBlank(cs.owner_document_id) && !isBlank(fill.owner_document_id)) {
    const id = await checkAssignee(db, fill.owner_document_id);
    if (id) { sets.push("owner_document_id = ?"); vals.push(id); }
  }
  if ("owner_operation_id" in fill && isBlank(cs.owner_operation_id) && !isBlank(fill.owner_operation_id)) {
    const id = await checkAssignee(db, fill.owner_operation_id);
    if (id) { sets.push("owner_operation_id = ?"); vals.push(id); }
  }
  if (sets.length) {
    sets.push("updated_at = ?");
    vals.push(now, caseId);
    await run(db, `UPDATE cases SET ${sets.join(", ")} WHERE id = ?`, ...vals);
  }
  for (const p of fill.pets || []) {
    if (!p || !p.id) continue;
    const petSets: string[] = [];
    const petVals: unknown[] = [];
    if ("microchip_number" in p && !isBlank(p.microchip_number)) {
      petSets.push("microchip_number = ?");
      petVals.push(String(p.microchip_number).trim());
    }
    if ("weight_kg" in p && !isBlank(p.weight_kg)) {
      const n = Number(p.weight_kg);
      if (Number.isFinite(n) && n > 0) {
        petSets.push("weight_kg = ?");
        petVals.push(n);
      }
    }
    if (!petSets.length) continue;
    petSets.push("updated_at = ?");
    petVals.push(now, p.id);
    await run(db, `UPDATE pets SET ${petSets.join(", ")} WHERE id = ?`, ...petVals);
  }
}

export async function notifyDepositHandover(env: Env, caseId: string): Promise<void> {
  const cs = await first<Record<string, unknown>>(
    env.DB,
    `SELECT cs.*, p.name AS pet_name, c.full_name AS customer_name
     FROM cases cs JOIN pets p ON p.id = cs.pet_id JOIN customers c ON c.id = cs.customer_id
     WHERE cs.id = ?`,
    caseId,
  );
  if (!cs) return;
  const pets = await loadCasePetsSnap(env.DB, caseId);
  const missing = missingFieldsForStage("deposit", cs, pets).map((m: MissingField) => m.label);
  const extra = missingFieldsForStage("documents", cs, pets).map((m: MissingField) => m.label);
  const labels = [...new Set([...missing, ...extra])];
  const caseNumber = String(cs.case_number || "");
  const payload = { petName: cs.pet_name as string, customerName: cs.customer_name as string, missing: labels, caseNumber };
  const docId = String(cs.owner_document_id || "");
  const opsId = String(cs.owner_operation_id || "");
  if (docId) {
    const copy = handoverNotifyCopy({ ...payload, role: "document" });
    await notifyUser(env, {
      userId: docId,
      kind: "case_handover",
      title: copy.title,
      body: copy.body,
      caseId,
      customerId: String(cs.customer_id || ""),
      dedupeKey: `case_handover:docs:${caseId}`,
    });
  }
  if (opsId && opsId !== docId) {
    const copy = handoverNotifyCopy({ ...payload, role: "operation" });
    await notifyUser(env, {
      userId: opsId,
      kind: "case_handover",
      title: copy.title,
      body: copy.body,
      caseId,
      customerId: String(cs.customer_id || ""),
      dedupeKey: `case_handover:ops:${caseId}`,
    });
  }
  if (!docId || !opsId) {
    const salesId = String(cs.owner_sales_id || cs.primary_owner_id || "");
    if (salesId) {
      const gaps = [!docId ? "Giấy tờ" : "", !opsId ? "Vận hành" : ""].filter(Boolean).join(" và ");
      await notifyUser(env, {
        userId: salesId,
        kind: "case_handover",
        severity: "warn",
        title: `Ca ${caseNumber} đã Đã cọc · chưa giao ${gaps}`,
        body: labels.length ? `Còn thiếu: ${labels.join(", ")}.` : "Giao người phụ trách để Giấy tờ và Vận hành nhận việc.",
        caseId,
        customerId: String(cs.customer_id || ""),
        dedupeKey: `case_handover:unassigned:${caseId}`,
      });
    }
  }
}
