import { checklistGaps } from "./checklist";
import { hasPerm } from "./permissions";
import type { AppUser } from "./types";
import { findTransition } from "./workflow";
import { buildStageFlow, neighbors, type StageFlow, type StageFlowInput } from "./stage-flow-core";

export { STAGE_ORDER, STAGE_BAR_LABELS, isAdjacent, neighbors, stageIndex, gateForTarget, buildStageFlow, completeMissing } from "./stage-flow-core";
export type { StageFlow, StageButton, StageKey } from "./stage-flow-core";

export async function stageFlowForCase(
  db: D1Database,
  user: AppUser,
  row: Record<string, unknown>,
): Promise<StageFlow> {
  const current = String(row.current_stage || row.stage || "");
  const { prev, next } = neighbors(current);
  const gaps = next === "flight" ? await checklistGaps(db, String(row.id)) : [];
  const canTransition = (user.role === "admin" || (user.permissions || []).some((p) => p.startsWith("workflow."))) && user.user_kind !== "partner";
  const ruleCache = new Map<string, boolean>();
  const permCache = new Map<string, boolean>();
  for (const to of [prev, next]) {
    if (!to) continue;
    const rule = await findTransition(db, current, to);
    const k = current + ">" + to;
    ruleCache.set(k, Boolean(rule));
    permCache.set(k, Boolean(rule && hasPerm(user, "workflow." + rule.id)));
  }
  const input: StageFlowInput = {
    current,
    is_cancelled: Number(row.is_cancelled) === 1,
    archived: Boolean(row.archived_at),
    primary_source: row.primary_source ? String(row.primary_source) : null,
    owner_sales_id: row.owner_sales_id ? String(row.owner_sales_id) : null,
    owner_operation_id: row.owner_operation_id ? String(row.owner_operation_id) : null,
    can_transition: canTransition,
    has_rule: (from, to) => ruleCache.get(from + ">" + to) ?? false,
    has_workflow_perm: (from, to) => permCache.get(from + ">" + to) ?? false,
    checklist_gaps: gaps,
    can_override_checklist: hasPerm(user, "checklist.override"),
  };
  return buildStageFlow(input);
}
