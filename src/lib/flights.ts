import { d10, diffDays, vnDate } from "./dates";
import type { ReminderSettings } from "./settings";

export const SPACE_STATUSES = ["not_requested", "requested", "waitlisted", "confirmed", "rejected"] as const;
export const SPACE_LABELS: Record<string, string> = {
  not_requested: "Chưa yêu cầu",
  requested: "Đã yêu cầu",
  waitlisted: "Chờ danh sách",
  confirmed: "Đã xác nhận",
  rejected: "Bị từ chối",
};
export const TRAVEL_MODES = ["petc", "avih", "cargo", "tbd"] as const;
export const TICKET_STATUSES = ["held", "issued", "changed", "cancelled"] as const;
export const TICKET_STATUS_LABELS: Record<string, string> = {
  held: "Giữ chỗ",
  issued: "Đã xuất vé",
  changed: "Đã đổi",
  cancelled: "Đã hủy",
};
export const CABIN_CLASSES = ["economy", "premium_economy", "business", "first", "other"] as const;
export const CABIN_LABELS: Record<string, string> = {
  economy: "Phổ thông",
  premium_economy: "Phổ thông đặc biệt",
  business: "Thương gia",
  first: "Hạng nhất",
  other: "Khác",
};

export const SEGMENT_FIELDS = [
  "seq", "origin", "destination", "airline_code", "flight_number", "depart_date", "depart_time", "arrive_date",
  "travel_mode", "crate_length_cm", "crate_width_cm", "crate_height_cm", "crate_weight_kg", "pet_weight_kg",
  "space_request_date", "space_status", "space_ref", "ticketing_deadline", "owner_pnr", "notes",
  "owner_eticket", "owner_cabin_class", "owner_baggage", "owner_ticket_status", "owner_ticket_price", "owner_ticket_currency",
] as const;

export type Segment = Record<string, unknown> & { id: string; case_id: string };
export type SegmentWarning = { severity: "warn" | "danger"; code: string; message: string; due_date: string | null };

export function segmentMetrics(s: Segment) {
  const crate = Number(s.crate_weight_kg) || 0;
  const pet = Number(s.pet_weight_kg) || 0;
  const l = Number(s.crate_length_cm) || 0;
  const w = Number(s.crate_width_cm) || 0;
  const h = Number(s.crate_height_cm) || 0;
  return {
    total_weight_kg: crate || pet ? Math.round((crate + pet) * 10) / 10 : null,
    volumetric_kg: l && w && h ? Math.round(((l * w * h) / 6000) * 10) / 10 : null,
  };
}

export function segmentWarnings(s: Segment, today: string, cfg: Pick<ReminderSettings, "ticketing_deadline_days" | "space_confirm_days">): SegmentWarning[] {
  const out: SegmentWarning[] = [];
  const dep = d10(s.depart_date);
  const days = dep ? diffDays(today, dep) : null;
  if (days != null && days < 0) return out;
  const status = String(s.space_status || "not_requested");
  const label = `${s.airline_code || ""}${s.flight_number || ""} ${s.origin || ""}-${s.destination || ""}`.trim();
  if (status === "rejected") {
    out.push({ severity: "danger", code: "space_rejected", message: `Chặng ${label}: hãng từ chối chỗ cho bé`, due_date: dep });
  } else if (status !== "confirmed" && days != null && days <= cfg.space_confirm_days) {
    out.push({ severity: days <= 7 ? "danger" : "warn", code: "space_unconfirmed", message: `Chặng ${label} bay ${vnDate(dep)}: chưa xác nhận chỗ cho bé`, due_date: dep });
  } else if (status === "not_requested" && days != null && days <= 30) {
    out.push({ severity: "warn", code: "space_not_requested", message: `Chặng ${label} bay ${vnDate(dep)}: chưa gửi yêu cầu chỗ`, due_date: dep });
  }
  const req = d10(s.space_request_date);
  if ((status === "requested" || status === "waitlisted") && req && diffDays(req, today) >= 7) {
    out.push({ severity: "warn", code: "space_waiting", message: `Chặng ${label}: đã yêu cầu chỗ ${diffDays(req, today)} ngày, chưa xác nhận`, due_date: null });
  }
  const dl = d10(s.ticketing_deadline);
  if (dl && !s.owner_pnr) {
    const left = diffDays(today, dl);
    if (left <= cfg.ticketing_deadline_days) {
      out.push({
        severity: left <= 1 ? "danger" : "warn",
        code: "ticketing_deadline",
        message: left < 0 ? `Chặng ${label}: quá hạn xuất vé ${vnDate(dl)}, chưa có PNR vé của ba mẹ` : `Chặng ${label}: hạn xuất vé ${vnDate(dl)}, chưa có PNR vé của ba mẹ`,
        due_date: dl,
      });
    }
  }
  const m = segmentMetrics(s);
  if (s.travel_mode === "petc" && m.total_weight_kg != null && m.total_weight_kg > 8) {
    out.push({ severity: "warn", code: "petc_weight", message: `Chặng ${label}: PETC tổng ${m.total_weight_kg} kg, vượt mức thường gặp 7 đến 8 kg (kiểm tra hãng)`, due_date: null });
  }
  return out;
}

/** Ẩn PNR, số vé, giá vé với tài khoản viewer (kể cả đối tác). */
export function hideOwnerTicketSecrets<T extends Record<string, unknown>>(s: T, user: { role: string }): T & { has_ticket_file: boolean } {
  const hasFile = Boolean(s.ticket_r2_key);
  if (user.role !== "viewer") return { ...s, has_ticket_file: hasFile };
  return {
    ...s,
    has_ticket_file: hasFile,
    owner_eticket: null,
    owner_pnr: null,
    owner_ticket_price: null,
    ticket_r2_key: null,
    ticket_file_name: hasFile ? "vé" : null,
  };
}
