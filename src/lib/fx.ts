import { first, run } from "./db";
import { badRequest } from "./tracking";

export const FX_CURRENCIES = ["USD", "EUR"] as const;

/** Tỷ giá hiệu lực tại ngày (YYYY-MM-DD): bản ghi mới nhất có effective_date <= ngày. VND = 1. */
export async function getRate(db: D1Database, currency: string | null | undefined, onDate?: string | null): Promise<number | null> {
  const cur = String(currency || "VND").toUpperCase();
  if (cur === "VND") return 1;
  const day = (onDate || new Date(Date.now() + 7 * 3600e3).toISOString()).slice(0, 10);
  const row = await first<{ rate_to_vnd: number }>(
    db,
    `SELECT rate_to_vnd FROM fx_rates WHERE currency = ? AND effective_date <= ?
     ORDER BY effective_date DESC, created_at DESC LIMIT 1`,
    cur,
    day,
  );
  return row ? Number(row.rate_to_vnd) : null;
}

export async function requireRate(db: D1Database, currency: string, onDate?: string | null): Promise<number> {
  const rate = await getRate(db, currency, onDate);
  if (rate == null) {
    throw badRequest(`Chưa có tỷ giá ${currency} hiệu lực tại ngày ${(onDate || "hôm nay").slice(0, 10)}. Admin nhập tỷ giá ở mục Quản trị > Tỷ giá.`);
  }
  return rate;
}

export function toVnd(amount: number | null | undefined, rate: number | null | undefined): number | null {
  if (amount == null || rate == null) return null;
  return Math.round(Number(amount) * Number(rate));
}

/**
 * Cập nhật snapshot quy đổi của báo giá / cọc.
 * Tỷ giá chỉ chụp lại khi báo giá, tiền tệ hoặc ngày báo giá đổi (hoặc chưa có snapshot).
 */
export async function refreshQuoteVnd(db: D1Database, caseId: string, quoteChanged: boolean): Promise<void> {
  const cs = await first<{
    quote_amount: number | null;
    deposit_amount: number | null;
    currency: string | null;
    quote_date: string | null;
    quote_fx_rate: number | null;
  }>(db, "SELECT quote_amount, deposit_amount, currency, quote_date, quote_fx_rate FROM cases WHERE id = ?", caseId);
  if (!cs) return;
  const cur = String(cs.currency || "VND").toUpperCase();
  let rate = cs.quote_fx_rate;
  if (cur === "VND") rate = 1;
  else if (quoteChanged || rate == null) {
    if (cs.quote_amount == null && cs.deposit_amount == null) rate = null;
    else rate = await requireRate(db, cur, cs.quote_date);
  }
  await run(
    db,
    "UPDATE cases SET quote_fx_rate = ?, quote_amount_vnd = ?, deposit_amount_vnd = ? WHERE id = ?",
    rate,
    toVnd(cs.quote_amount, rate),
    toVnd(cs.deposit_amount, rate),
    caseId,
  );
}

/** Sau khi admin nhập tỷ giá mới: quy đổi các báo giá / thanh toán còn thiếu snapshot của tiền tệ đó. */
export async function backfillMissingSnapshots(db: D1Database, currency: string): Promise<{ cases: number; payments: number }> {
  const c = await run(
    db,
    `UPDATE cases SET
       quote_fx_rate = (SELECT r.rate_to_vnd FROM fx_rates r WHERE r.currency = cases.currency
                          AND r.effective_date <= IFNULL(substr(cases.quote_date, 1, 10), '9999-12-31')
                        ORDER BY r.effective_date DESC, r.created_at DESC LIMIT 1)
     WHERE currency = ? AND quote_fx_rate IS NULL AND (quote_amount IS NOT NULL OR deposit_amount IS NOT NULL)`,
    currency,
  );
  await run(
    db,
    `UPDATE cases SET quote_amount_vnd = CAST(ROUND(quote_amount * quote_fx_rate) AS INTEGER),
                      deposit_amount_vnd = CAST(ROUND(deposit_amount * quote_fx_rate) AS INTEGER)
     WHERE currency = ? AND quote_fx_rate IS NOT NULL AND quote_amount_vnd IS NULL`,
    currency,
  );
  const p = await run(
    db,
    `UPDATE payments SET
       fx_rate_to_vnd = (SELECT r.rate_to_vnd FROM fx_rates r WHERE r.currency = payments.currency
                           AND r.effective_date <= IFNULL(substr(payments.paid_at, 1, 10), substr(payments.created_at, 1, 10))
                         ORDER BY r.effective_date DESC, r.created_at DESC LIMIT 1)
     WHERE currency = ? AND amount_vnd IS NULL`,
    currency,
  );
  await run(
    db,
    `UPDATE payments SET amount_vnd = CAST(ROUND(amount * fx_rate_to_vnd) AS INTEGER)
     WHERE currency = ? AND amount_vnd IS NULL AND fx_rate_to_vnd IS NOT NULL`,
    currency,
  );
  return { cases: c.meta?.changes ?? 0, payments: p.meta?.changes ?? 0 };
}
