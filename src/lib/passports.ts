export const TRAVELER_ROLES = ["primary", "companion"] as const;
export const TRAVELER_LABELS: Record<string, string> = {
  primary: "Ba mẹ",
  companion: "Người đi cùng",
};

export const PASSPORT_FIELDS = [
  "traveler_role",
  "relation_note",
  "full_name",
  "passport_number",
  "nationality",
  "date_of_birth",
  "sex",
  "issue_date",
  "expiry_date",
  "place_of_issue",
] as const;

function day(v: unknown): string | null {
  const s = String(v || "");
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
}
function daysBetween(a: string, b: string): number {
  const [ay, am, ad] = a.split("-").map(Number);
  const [by, bm, bd] = b.split("-").map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86400e3);
}

/** Ẩn số hộ chiếu: giữ ký tự đầu và 2 ký tự cuối. */
export function maskPassportNumber(raw: unknown): string {
  const s = String(raw || "").replace(/\s+/g, "").toUpperCase();
  if (!s) return "";
  if (s.length <= 3) return "*".repeat(s.length);
  return `${s.slice(0, 1)}${"*".repeat(Math.max(2, s.length - 3))}${s.slice(-2)}`;
}

export function normalizePassportNumber(raw: unknown): string {
  return String(raw || "").replace(/[\s-]+/g, "").toUpperCase();
}

/**
 * Cảnh báo hạn hộ chiếu:
 * - đã hết hạn, hoặc hết hạn trước ngày bay;
 * - còn dưới 6 tháng (182 ngày) tính từ ngày bay (hoặc từ hôm nay nếu chưa có ngày bay).
 */
export function passportExpiryWarn(
  expiry: unknown,
  flightDate?: unknown,
  today?: string,
): "expired" | "soon" | null {
  const exp = day(expiry);
  if (!exp) return null;
  const now = day(today) || new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  if (exp < now) return "expired";
  const flight = day(flightDate);
  if (flight && exp < flight) return "expired";
  const remaining = daysBetween(flight || now, exp);
  if (remaining < 182) return "soon";
  return null;
}

export function passportWarnLabel(kind: "expired" | "soon" | null, hasFlight: boolean): string {
  if (kind === "expired") return hasFlight ? "Hộ chiếu hết hạn trước ngày bay" : "Hộ chiếu đã hết hạn";
  if (kind === "soon") return hasFlight ? "Hộ chiếu còn dưới 6 tháng so với ngày bay" : "Hộ chiếu còn dưới 6 tháng";
  return "";
}
