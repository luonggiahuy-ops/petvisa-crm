import { all } from "./db";
import type { AppUser } from "./types";
import { hasPerm } from "./permissions";

const NOTE_KEYS = new Set([
  "notes",
  "review_notes",
  "source_detail",
  "other_notes",
  "endorsing_authority_notes",
  "airline_pet_policy_notes",
  "quarantine_notes",
  "cancel_reason",
  "checklist_json",
  "note",
  "description",
  "resolution",
]);

// Đối tác / bác sĩ không xem các khối này (tiền, nhật ký nội bộ, bình luận ticket).
const PARTNER_DROP_KEYS = new Set([
  "tracking_log",
  "comments",
  "payments",
  "deposit_status",
  "deposit_date",
  "paid_full_date",
  "quote_date",
  "paid_total",
  "remaining_balance",
  "currency_totals",
  "money",
]);

const REVENUE_KEYS = new Set([
  "quote_amount",
  "deposit_amount",
  "fee_service_vnd",
  "fee_owner_ticket_vnd",
  "fee_pet_space_vnd",
  "amount",
  "unpaid_amount_vnd",
  "unpaid_payments",
  "payments",
  "base_amount",
  "rate_bps",
  "net_service_fee_vnd",
  "ticket_sell_vnd",
  "ticket_net_vnd",
  "ticket_fees_vnd",
  "ticket_profit_vnd",
  "agent_margin_vnd",
  "airport_support_fee_vnd",
  "split_sales_bps",
  "split_ops_bps",
  "commissions_created",
  "paid_total",
  "remaining_balance",
  "quote_amount_vnd",
  "deposit_amount_vnd",
  "quote_fx_rate",
  "amount_vnd",
  "fx_rate_to_vnd",
]);

// Nhân viên không có quyền money.view: bỏ mọi số tiền, cọc, lịch sử tiền.
const MONEY_DROP_KEYS = new Set([
  ...REVENUE_KEYS,
  "tracking_log",
  "deposit_status",
  "deposit_date",
  "paid_full_date",
  "quote_date",
  "currency_totals",
  "money",
  "deposits_pending",
  "fully_paid_at",
  "deposit_paid_at",
]);

// Không có quyền tickets.view: bỏ ticket và số đếm ticket.
const TICKET_DROP_KEYS = new Set(["tickets", "open_ticket_count"]);

export function isExternalViewer(user: AppUser): boolean {
  return user.role === "viewer" && user.user_kind === "partner";
}

export async function referredCustomerIds(db: D1Database, user: AppUser): Promise<string[] | null> {
  if (!isExternalViewer(user)) return null;
  const rows = await all<{ id: string }>(
    db,
    "SELECT id FROM customers WHERE referred_by_user_id = ?",
    user.id,
  );
  return rows.map((r) => r.id);
}

export function assertViewerCanAccess(customerId: string | null | undefined, allowed: string[] | null): void {
  if (!allowed) return;
  if (!customerId || !allowed.includes(customerId)) {
    const err = new Error("Không tìm thấy dữ liệu hoặc không thuộc khách do bạn giới thiệu");
    (err as Error & { status: number }).status = 404;
    throw err;
  }
}

/**
 * Lọc dữ liệu theo quyền của người xem:
 * - đối tác: bỏ ghi chú nội bộ, tiền, nhật ký, ticket;
 * - nhân viên không có money.view: bỏ tiền / cọc;
 * - không có tickets.view: bỏ ticket.
 */
export function redactForViewer<T>(value: T, user: AppUser): T {
  if (value == null) return value;
  const partner = isExternalViewer(user);
  const noMoney = !hasPerm(user, "money.view");
  const noTickets = !hasPerm(user, "tickets.view");
  if (!partner && !noMoney && !noTickets) return value;
  return redactInner(value, partner, noMoney, noTickets);
}

function redactInner<T>(value: T, partner: boolean, noMoney: boolean, noTickets: boolean): T {
  if (value == null) return value;
  if (Array.isArray(value)) return value.map((item) => redactInner(item, partner, noMoney, noTickets)) as T;
  if (typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (partner && (NOTE_KEYS.has(key) || REVENUE_KEYS.has(key) || PARTNER_DROP_KEYS.has(key))) continue;
    if (noMoney && MONEY_DROP_KEYS.has(key)) continue;
    if (noTickets && TICKET_DROP_KEYS.has(key)) continue;
    out[key] = val && typeof val === "object" ? redactInner(val, partner, noMoney, noTickets) : val;
  }
  return out as T;
}

/** SQL điều kiện: bé thuộc ít nhất một khách trong danh sách (qua pet_owners). */
export function petInCustomersSql(alias: string, ids: string[]): string {
  return `EXISTS (SELECT 1 FROM pet_owners po_s WHERE po_s.pet_id = ${alias}.id AND po_s.customer_id IN (${ids.map(() => "?").join(",")}))`;
}

export async function petOwnerIds(db: D1Database, petId: string): Promise<string[]> {
  const rows = await all<{ customer_id: string }>(db, "SELECT customer_id FROM pet_owners WHERE pet_id = ?", petId);
  return rows.map((r) => r.customer_id);
}

export function assertViewerCanAccessAny(customerIds: string[], allowed: string[] | null): void {
  if (!allowed) return;
  if (!customerIds.some((id) => allowed.includes(id))) {
    const err = new Error("Không tìm thấy dữ liệu hoặc không thuộc khách do bạn giới thiệu");
    (err as Error & { status: number }).status = 404;
    throw err;
  }
}
