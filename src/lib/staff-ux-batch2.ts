/** Logic thuần đợt UX nhân viên 2: ca đứng, trường còn thiếu, bàn giao Đã cọc, Hôm nay theo vai trò. */

export const STAGE_ORDER = ["lead", "consult_quote", "deposit", "documents", "operation", "flight", "complete"] as const;

export const SILENT_DAYS = 7;
export const STUCK_LIMIT = 5;

export type MissingField = {
  key: string;
  label: string;
  scope: "case" | "pet";
  pet_id?: string;
  pet_name?: string;
};

export type CaseSnap = {
  travel_date?: string | null;
  origin_airport?: string | null;
  destination_airport?: string | null;
  pet_travel_mode?: string | null;
};

export type PetSnap = {
  id: string;
  name?: string | null;
  microchip_number?: string | null;
  weight_kg?: number | string | null;
};

const MODE_LABEL: Record<string, string> = {
  petc: "PETC",
  avih: "AVIH",
  cargo: "Cargo",
};

export function isBlank(v: unknown): boolean {
  if (v == null) return true;
  if (typeof v === "number") return !Number.isFinite(v);
  return String(v).trim() === "";
}

export function isForwardStage(from: string, to: string): boolean {
  const a = STAGE_ORDER.indexOf(from as (typeof STAGE_ORDER)[number]);
  const b = STAGE_ORDER.indexOf(to as (typeof STAGE_ORDER)[number]);
  return a >= 0 && b >= 0 && b > a;
}

export function travelModeBlank(mode: unknown): boolean {
  const m = String(mode || "").trim().toLowerCase();
  return !m || m === "tbd";
}

/** Trường then chốt còn trống khi chuyển sang giai đoạn đích. */
export function missingFieldsForStage(toStage: string, cs: CaseSnap, pets: PetSnap[]): MissingField[] {
  const to = String(toStage || "");
  const needTravel = ["deposit", "documents", "operation", "flight"].includes(to);
  const needChip = ["documents", "operation", "flight"].includes(to);
  const out: MissingField[] = [];
  if (!needTravel && !needChip) return out;
  if (needTravel) {
    if (isBlank(cs.travel_date)) out.push({ key: "travel_date", label: "Ngày bay", scope: "case" });
    if (isBlank(cs.origin_airport)) out.push({ key: "origin_airport", label: "Sân bay đi", scope: "case" });
    if (isBlank(cs.destination_airport)) out.push({ key: "destination_airport", label: "Sân bay đến", scope: "case" });
    if (travelModeBlank(cs.pet_travel_mode)) out.push({ key: "pet_travel_mode", label: "Cách bay", scope: "case" });
  }
  if (needChip || to === "deposit") {
    for (const p of pets || []) {
      const name = String(p.name || "bé").trim() || "bé";
      if (isBlank(p.microchip_number)) {
        out.push({ key: "microchip_number", label: `Số chip · ${name}`, scope: "pet", pet_id: p.id, pet_name: name });
      }
      if (isBlank(p.weight_kg)) {
        out.push({ key: "weight_kg", label: `Cân nặng · ${name}`, scope: "pet", pet_id: p.id, pet_name: name });
      }
    }
  }
  return out;
}

export function missingFieldLabels(fields: MissingField[]): string[] {
  return (fields || []).map((f) => f.label);
}

export function daysBetweenIso(later: string, earlier: string): number {
  const a = Date.parse(String(later).slice(0, 10) + "T00:00:00Z");
  const b = Date.parse(String(earlier).slice(0, 10) + "T00:00:00Z");
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.round((a - b) / 86400000);
}

export function vnDayFromStamp(stamp: string | null | undefined): string | null {
  const raw = String(stamp || "").trim();
  if (!raw) return null;
  const t = Date.parse(raw);
  if (Number.isNaN(t)) {
    const d = raw.slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null;
  }
  return new Date(t + 7 * 3600000).toISOString().slice(0, 10);
}

export function lastTouchDay(parts: Array<string | null | undefined>): string | null {
  let best: string | null = null;
  for (const p of parts) {
    const day = vnDayFromStamp(p) || (p && /^\d{4}-\d{2}-\d{2}/.test(String(p)) ? String(p).slice(0, 10) : null);
    if (day && (!best || day > best)) best = day;
  }
  return best;
}

export type StuckInput = {
  has_open_todo: boolean;
  has_upcoming_milestone: boolean;
  last_touch_day: string | null;
  today: string;
};

export type StuckReason = { code: "no_next" | "silent"; label: string; silent_days: number };

export function stuckReasons(input: StuckInput): StuckReason[] {
  const out: StuckReason[] = [];
  if (!input.has_open_todo && !input.has_upcoming_milestone) {
    out.push({ code: "no_next", label: "Chưa có bước tiếp theo", silent_days: 0 });
  }
  const silent = input.last_touch_day ? daysBetweenIso(input.today, input.last_touch_day) : SILENT_DAYS + 1;
  if (silent > SILENT_DAYS) {
    out.push({ code: "silent", label: `Im lặng ${silent} ngày`, silent_days: silent });
  }
  return out;
}

export function isStuckCase(input: StuckInput): boolean {
  return stuckReasons(input).length > 0;
}

export function pickDefaultStaff(users: { id: string; role?: string; base_role?: string }[], role: string): string | null {
  const list = (users || []).filter((u) => (u.base_role || u.role) === role);
  return list.length === 1 ? list[0].id : null;
}

export function handoverNeeded(toStage: string, cs: { owner_document_id?: string | null; owner_operation_id?: string | null }): boolean {
  if (String(toStage) !== "deposit") return false;
  return isBlank(cs.owner_document_id) || isBlank(cs.owner_operation_id);
}

export function handoverNotifyCopy(opts: {
  caseNumber: string;
  petName?: string | null;
  customerName?: string | null;
  missing: string[];
  role: "document" | "operation";
}): { title: string; body: string } {
  const who = [opts.petName, opts.customerName].filter(Boolean).join(" · ");
  const title = opts.role === "document"
    ? `Ca ${opts.caseNumber} đã Đã cọc · cần làm giấy tờ`
    : `Ca ${opts.caseNumber} đã Đã cọc · cần vận hành`;
  const miss = opts.missing.length ? `Còn thiếu: ${opts.missing.join(", ")}.` : "Các mục chính đã có đủ.";
  return { title, body: `${who ? who + ". " : ""}${miss}` };
}

export type TodayRole = "admin" | "sales" | "document_staff" | "operation" | string;

export function todayLayout(role: TodayRole): {
  role: string;
  prominent: Array<"docs_queue" | "docs_deadlines" | "ops_flights" | "due" | "overdue" | "stuck" | "leads" | "pipeline">;
} {
  if (role === "document_staff") {
    return { role, prominent: ["docs_queue", "docs_deadlines", "due", "stuck", "overdue"] };
  }
  if (role === "operation") {
    return { role, prominent: ["ops_flights", "due", "stuck", "overdue"] };
  }
  return { role: role || "sales", prominent: ["due", "overdue", "stuck", "leads", "pipeline"] };
}

export function modeLabel(mode: unknown): string {
  const m = String(mode || "").trim().toLowerCase();
  return MODE_LABEL[m] || (m && m !== "tbd" ? m.toUpperCase() : "");
}

export function collapseList<T>(list: T[], limit: number, expanded: boolean): { shown: T[]; hidden: number; canToggle: boolean } {
  const rows = list || [];
  const cap = Number(limit) > 0 ? Number(limit) : 0;
  if (!cap || expanded || rows.length <= cap) {
    return { shown: rows, hidden: 0, canToggle: Boolean(cap && rows.length > cap) };
  }
  return { shown: rows.slice(0, cap), hidden: rows.length - cap, canToggle: true };
}
