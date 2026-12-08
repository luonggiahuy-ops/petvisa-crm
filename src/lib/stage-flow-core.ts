/** Thanh giai đoạn: thứ tự và nhãn hiển thị. Không tạo trạng thái mới — khớp CASE_STAGES hiện có. */
export const STAGE_ORDER = [
  "lead",
  "consult_quote",
  "deposit",
  "documents",
  "operation",
  "flight",
  "complete",
] as const;

export type StageKey = (typeof STAGE_ORDER)[number];

/** Nhãn trên thanh tiến trình (theo yêu cầu hiển thị). Danh sách lọc ca giữ nguyên nhãn cũ. */
export const STAGE_BAR_LABELS: Record<StageKey, string> = {
  lead: "Lead / Tiếp nhận",
  consult_quote: "Tư vấn, báo giá",
  deposit: "Đã cọc",
  documents: "Làm giấy tờ",
  operation: "Chờ bay",
  flight: "Đã bay",
  complete: "Hoàn tất",
};

export function isStageKey(s: string): s is StageKey {
  return (STAGE_ORDER as readonly string[]).includes(s);
}

export function stageIndex(s: string): number {
  return (STAGE_ORDER as readonly string[]).indexOf(s);
}

export function neighbors(cur: string): { prev: StageKey | null; next: StageKey | null } {
  const i = stageIndex(cur);
  if (i < 0) return { prev: null, next: null };
  return {
    prev: (STAGE_ORDER[i - 1] ?? null) as StageKey | null,
    next: (STAGE_ORDER[i + 1] ?? null) as StageKey | null,
  };
}

/** Chỉ được tiến đúng 1 bước hoặc lùi đúng 1 bước. */
export function isAdjacent(from: string, to: string): boolean {
  const a = stageIndex(from);
  const b = stageIndex(to);
  return a >= 0 && b >= 0 && Math.abs(a - b) === 1;
}

export type ChecklistGap = { id: string; label: string; status: string };

export type StageFlowInput = {
  current: string;
  is_cancelled: boolean;
  archived: boolean;
  primary_source: string | null;
  owner_sales_id: string | null;
  owner_operation_id: string | null;
  can_transition: boolean;
  has_rule: (from: string, to: string) => boolean;
  has_workflow_perm: (from: string, to: string) => boolean;
  checklist_gaps: ChecklistGap[];
  can_override_checklist: boolean;
};

export type StageButton = {
  key: StageKey;
  label: string;
  state: "done" | "current" | "future";
  action: "none" | "next" | "prev";
  enabled: boolean;
  reason: string | null;
  can_override: boolean;
  missing: ChecklistGap[] | string[] | null;
  missing_code: string | null;
};

export type StageFlow = {
  current: string;
  locked: boolean;
  lock_reason: string | null;
  stages: StageButton[];
};

export function completeMissing(input: Pick<StageFlowInput, "primary_source" | "owner_sales_id" | "owner_operation_id">): string[] {
  const missing: string[] = [];
  if (!input.primary_source) missing.push("nguồn chia HH");
  if (!input.owner_sales_id) missing.push("người phụ trách Sales");
  if (!input.owner_operation_id) missing.push("người phụ trách Vận hành");
  return missing;
}

export function gateForTarget(input: StageFlowInput, from: string, to: string): { enabled: boolean; reason: string | null; can_override: boolean; missing: ChecklistGap[] | string[] | null; missing_code: string | null } {
  if (input.is_cancelled) {
    return { enabled: false, reason: "Hồ sơ đã hủy, không chuyển giai đoạn được", can_override: false, missing: null, missing_code: "cancelled" };
  }
  if (input.archived) {
    return { enabled: false, reason: "Hồ sơ đã ẩn, khôi phục trước khi chuyển giai đoạn", can_override: false, missing: null, missing_code: "archived" };
  }
  if (from === "complete") {
    return { enabled: false, reason: "Không thể chuyển giai đoạn từ trạng thái hoàn tất", can_override: false, missing: null, missing_code: "complete" };
  }
  if (!isAdjacent(from, to)) {
    return { enabled: false, reason: "Chỉ được chuyển sang giai đoạn kế tiếp hoặc quay lại giai đoạn trước", can_override: false, missing: null, missing_code: "skip" };
  }
  if (!input.can_transition) {
    return { enabled: false, reason: "Tài khoản này không được chuyển giai đoạn hồ sơ", can_override: false, missing: null, missing_code: "forbidden" };
  }
  if (!input.has_rule(from, to)) {
    return { enabled: false, reason: `Không có quy trình từ ${STAGE_BAR_LABELS[from as StageKey] || from} sang ${STAGE_BAR_LABELS[to as StageKey] || to}`, can_override: false, missing: null, missing_code: "no_rule" };
  }
  if (!input.has_workflow_perm(from, to)) {
    return { enabled: false, reason: `Tài khoản này không được chuyển từ ${STAGE_BAR_LABELS[from as StageKey] || from} sang ${STAGE_BAR_LABELS[to as StageKey] || to}`, can_override: false, missing: null, missing_code: "forbidden" };
  }
  if (to === "flight") {
    const gaps = input.checklist_gaps || [];
    if (gaps.length) {
      const list = gaps.map((g) => g.label).join(", ");
      return {
        enabled: true,
        reason: `Còn ${gaps.length} giấy tờ bắt buộc chưa kiểm tra (${list}). Cần ghi lý do để chuyển sang Đã bay.`,
        can_override: true,
        missing: gaps,
        missing_code: "checklist_incomplete",
      };
    }
  }
  if (to === "complete") {
    const missing = completeMissing(input);
    if (missing.length) {
      return {
        enabled: false,
        reason: `Trước khi hoàn tất phải bổ sung ${missing.join(", ")} để tính HH/CK`,
        can_override: false,
        missing,
        missing_code: "hh_source_required",
      };
    }
  }
  return { enabled: true, reason: null, can_override: false, missing: null, missing_code: null };
}

export function buildStageFlow(input: StageFlowInput): StageFlow {
  const cur = input.current;
  const curIdx = stageIndex(cur);
  const { prev, next } = neighbors(cur);
  let lock_reason: string | null = null;
  if (input.is_cancelled) lock_reason = "Hồ sơ đã hủy, không chuyển giai đoạn được";
  else if (input.archived) lock_reason = "Hồ sơ đã ẩn, khôi phục trước khi chuyển giai đoạn";
  else if (cur === "complete") lock_reason = "Hồ sơ đã hoàn tất";
  const locked = Boolean(lock_reason && (input.is_cancelled || input.archived));

  const stages: StageButton[] = STAGE_ORDER.map((key) => {
    const idx = stageIndex(key);
    const state: StageButton["state"] = curIdx < 0 ? "future" : idx < curIdx ? "done" : idx === curIdx ? "current" : "future";
    const action: StageButton["action"] = key === next ? "next" : key === prev ? "prev" : "none";
    const base: StageButton = {
      key,
      label: STAGE_BAR_LABELS[key],
      state,
      action,
      enabled: false,
      reason: locked ? lock_reason : (cur === "complete" && action !== "none" ? "Không thể chuyển giai đoạn từ trạng thái hoàn tất" : null),
      can_override: false,
      missing: null,
      missing_code: null,
    };
    if (action === "none" || locked || cur === "complete") return base;
    const gate = gateForTarget(input, cur, key);
    return { ...base, ...gate };
  });

  return { current: cur, locked, lock_reason, stages };
}
