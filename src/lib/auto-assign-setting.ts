import { getSetting } from "./settings";

/** v1.47: "Tự giao ca mới". single = giao cho Sales duy nhất đang hoạt động (hành vi cũ, mặc định). off = không tự giao. */
export type AutoAssignMode = "single" | "off";
export const AUTO_ASSIGN_KEY = "auto_assign_cases";
export const DEFAULT_AUTO_ASSIGN = { mode: "single" as AutoAssignMode };

export async function getAutoAssignMode(db: D1Database): Promise<AutoAssignMode> {
  try {
    const v = await getSetting<{ mode?: string }>(db, AUTO_ASSIGN_KEY, DEFAULT_AUTO_ASSIGN);
    return v && v.mode === "off" ? "off" : "single";
  } catch {
    return "single";
  }
}
