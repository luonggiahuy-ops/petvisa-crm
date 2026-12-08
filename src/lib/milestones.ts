/** Trạng thái mốc thời gian (chỉ tính để hiển thị, không ghi đè dữ liệu). */
export type MilestoneStatus = "done" | "late" | "overdue" | "scheduled" | "unscheduled";

export const MILESTONE_STATUS_LABELS: Record<MilestoneStatus, string> = {
  done: "Xong",
  late: "Trễ",
  overdue: "Trễ",
  scheduled: "Đã lên lịch",
  unscheduled: "Chưa lên lịch",
};

function day(v: unknown): string {
  return String(v || "").slice(0, 10);
}

/** Thực tế sau dự kiến → Trễ (kể cả đã làm). Chưa làm và đã quá ngày dự kiến → Trễ. */
export function milestoneStatus(m: { planned_date?: string | null; actual_date?: string | null }, today: string): MilestoneStatus {
  const planned = day(m.planned_date);
  const actual = day(m.actual_date);
  const t = day(today);
  if (actual) return planned && actual > planned ? "late" : "done";
  if (planned && t && planned < t) return "overdue";
  if (planned) return "scheduled";
  return "unscheduled";
}

export function withMilestoneStatus<T extends { planned_date?: string | null; actual_date?: string | null }>(m: T, today: string): T & { display_status: MilestoneStatus; display_status_label: string } {
  const display_status = milestoneStatus(m, today);
  return { ...m, display_status, display_status_label: MILESTONE_STATUS_LABELS[display_status] };
}
