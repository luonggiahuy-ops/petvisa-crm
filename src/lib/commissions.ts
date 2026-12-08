import { writeAudit } from "./audit";
import { all, first, run } from "./db";
import {
  type BonusType,
  type CaseCompInput,
  type ClinicCkTier,
  type CompResult,
  type OpsDifficultyRule,
  type SalesCompRule,
  clinicCkAmount,
  computeCaseCompensation,
  nextPayrollPeriod,
  periodMonth,
} from "./hhck";
import { newId, nowIso } from "./ids";
import type { AppUser } from "./types";

export {
  cappedShare,
  clinicCkAmount,
  computeCaseCompensation,
  nextPayrollPeriod,
  pickClinicTier,
  ticketProfit,
} from "./hhck";

type CaseCompRow = {
  id: string;
  case_number: string;
  current_stage: string;
  is_cancelled: number;
  closed_at: string | null;
  owner_sales_id: string | null;
  owner_operation_id: string | null;
  primary_source: string | null;
  source_locked_at: string | null;
  difficulty_level: string | null;
  difficulty_approved_by: string | null;
  net_service_fee_vnd: number | null;
  fee_service_vnd: number | null;
  ticket_sell_vnd: number | null;
  ticket_net_vnd: number | null;
  ticket_fees_vnd: number | null;
  ticket_issued_at: string | null;
  ticket_fully_paid_at: string | null;
  agent_margin_vnd: number | null;
  agent_self_found: number | null;
  agent_self_found_confirmed_by: string | null;
  deposit_paid_at: string | null;
  fully_paid_at: string | null;
  compensation_locked: number | null;
  google_review_5star: number | null;
  google_review_bonus_user_id: string | null;
  airport_support_fee_vnd: number | null;
  airport_support_user_id: string | null;
  split_sales_bps: number | null;
  split_ops_bps: number | null;
  clinic_user_id: string | null;
  referred_by_user_id: string | null;
};

export async function loadSalesRules(db: D1Database, asOf = nowIso().slice(0, 10)): Promise<SalesCompRule[]> {
  return all<SalesCompRule>(
    db,
    `SELECT * FROM sales_comp_rules
     WHERE is_active = 1 AND effective_from <= ?
       AND (effective_to IS NULL OR effective_to >= ?)`,
    asOf,
    asOf,
  );
}

export async function loadOpsRules(db: D1Database, asOf = nowIso().slice(0, 10)): Promise<OpsDifficultyRule[]> {
  return all<OpsDifficultyRule>(
    db,
    `SELECT * FROM ops_difficulty_rules
     WHERE is_active = 1 AND effective_from <= ?
       AND (effective_to IS NULL OR effective_to >= ?)
     ORDER BY sort_order`,
    asOf,
    asOf,
  );
}

export async function loadClinicTiers(db: D1Database, asOf = nowIso().slice(0, 10)): Promise<ClinicCkTier[]> {
  return all<ClinicCkTier>(
    db,
    `SELECT * FROM clinic_ck_tiers
     WHERE is_active = 1 AND effective_from <= ?
       AND (effective_to IS NULL OR effective_to >= ?)
     ORDER BY min_monthly_net_fee_vnd`,
    asOf,
    asOf,
  );
}

export async function loadBonusTypes(db: D1Database): Promise<BonusType[]> {
  return all<BonusType>(db, "SELECT code, amount_vnd, is_active FROM bonus_types");
}

export function caseToInput(row: CaseCompRow): CaseCompInput {
  return {
    primary_source: row.primary_source,
    sales_user_id: row.owner_sales_id,
    ops_user_id: row.owner_operation_id,
    net_service_fee_vnd: row.net_service_fee_vnd ?? row.fee_service_vnd ?? 0,
    ticket_sell_vnd: row.ticket_sell_vnd ?? 0,
    ticket_net_vnd: row.ticket_net_vnd ?? 0,
    ticket_fees_vnd: row.ticket_fees_vnd ?? 0,
    difficulty_level: row.difficulty_level,
    difficulty_approved: Boolean(row.difficulty_approved_by),
    agent_margin_vnd: row.agent_margin_vnd ?? 0,
    agent_self_found: Number(row.agent_self_found) === 1,
    agent_self_found_confirmed: Boolean(row.agent_self_found_confirmed_by),
    google_review_5star: Number(row.google_review_5star) === 1,
    google_review_bonus_user_id: row.google_review_bonus_user_id,
    airport_support_fee_vnd: row.airport_support_fee_vnd ?? 0,
    airport_support_user_id: row.airport_support_user_id,
    split_sales_bps: row.split_sales_bps,
    split_ops_bps: row.split_ops_bps,
  };
}

export async function previewFromBody(
  db: D1Database,
  body: Record<string, unknown>,
): Promise<CompResult & { clinic_ck?: { total_net_fee_vnd: number; rate_bps: number; amount: number; tier_id?: string } }> {
  const sales = await loadSalesRules(db);
  const ops = await loadOpsRules(db);
  const bonuses = await loadBonusTypes(db);
  const input: CaseCompInput = {
    primary_source: body.primary_source ? String(body.primary_source) : null,
    sales_user_id: body.sales_user_id ? String(body.sales_user_id) : "usr_sales",
    ops_user_id: body.ops_user_id ? String(body.ops_user_id) : String(body.sales_user_id || "usr_sales"),
    net_service_fee_vnd: Number(body.net_service_fee_vnd || 0),
    ticket_sell_vnd: Number(body.ticket_sell_vnd || 0),
    ticket_net_vnd: Number(body.ticket_net_vnd || 0),
    ticket_fees_vnd: Number(body.ticket_fees_vnd || 0),
    difficulty_level: body.difficulty_level ? String(body.difficulty_level) : null,
    difficulty_approved: body.difficulty_approved === false ? false : true,
    agent_margin_vnd: Number(body.agent_margin_vnd || 0),
    agent_self_found: Boolean(body.agent_self_found),
    agent_self_found_confirmed: Boolean(body.agent_self_found_confirmed),
    google_review_5star: Boolean(body.google_review_5star),
    google_review_bonus_user_id: body.google_review_bonus_user_id ? String(body.google_review_bonus_user_id) : null,
    airport_support_fee_vnd: Number(body.airport_support_fee_vnd || 0),
    airport_support_user_id: body.airport_support_user_id ? String(body.airport_support_user_id) : null,
    split_sales_bps: body.split_sales_bps != null ? Number(body.split_sales_bps) : null,
    split_ops_bps: body.split_ops_bps != null ? Number(body.split_ops_bps) : null,
  };
  const result = computeCaseCompensation(input, sales, ops, bonuses);
  const extra: { clinic_ck?: { total_net_fee_vnd: number; rate_bps: number; amount: number; tier_id?: string } } = {};
  if (body.clinic_monthly_net_fee_vnd != null) {
    const tiers = await loadClinicTiers(db);
    const total = Number(body.clinic_monthly_net_fee_vnd);
    const ck = clinicCkAmount(total, tiers);
    extra.clinic_ck = {
      total_net_fee_vnd: total,
      rate_bps: ck.tier?.rate_bps ?? 0,
      amount: ck.amount,
      tier_id: ck.tier?.id,
    };
  }
  return { ...result, ...extra };
}

async function loadCase(db: D1Database, caseId: string): Promise<CaseCompRow | null> {
  return first<CaseCompRow>(
    db,
    `SELECT cs.id, cs.case_number, cs.current_stage, cs.is_cancelled, cs.closed_at,
            cs.owner_sales_id, cs.owner_operation_id, cs.primary_source, cs.source_locked_at,
            cs.difficulty_level, cs.difficulty_approved_by,
            cs.net_service_fee_vnd, cs.fee_service_vnd,
            cs.ticket_sell_vnd, cs.ticket_net_vnd, cs.ticket_fees_vnd,
            cs.ticket_issued_at, cs.ticket_fully_paid_at,
            cs.agent_margin_vnd, cs.agent_self_found, cs.agent_self_found_confirmed_by,
            cs.deposit_paid_at, cs.fully_paid_at, cs.compensation_locked,
            cs.google_review_5star, cs.google_review_bonus_user_id,
            cs.airport_support_fee_vnd, cs.airport_support_user_id,
            cs.split_sales_bps, cs.split_ops_bps, cs.clinic_user_id,
            c.referred_by_user_id
     FROM cases cs
     JOIN customers c ON c.id = cs.customer_id
     WHERE cs.id = ?`,
    caseId,
  );
}

async function ruleIdByCode(db: D1Database, code: string): Promise<string | null> {
  const row = await first<{ id: string }>(
    db,
    "SELECT id FROM commission_rules WHERE code = ? AND is_active = 1 ORDER BY effective_from DESC LIMIT 1",
    code,
  );
  return row?.id ?? null;
}

export async function accrueCommissionsForCase(
  db: D1Database,
  caseId: string,
  actor: AppUser,
  request?: Request,
): Promise<number> {
  const row = await loadCase(db, caseId);
  if (!row || Number(row.is_cancelled) === 1 || row.current_stage !== "complete") return 0;

  const sales = await loadSalesRules(db);
  const ops = await loadOpsRules(db);
  const bonuses = await loadBonusTypes(db);
  const result = computeCaseCompensation(caseToInput(row), sales, ops, bonuses);

  const now = nowIso();
  const profit = result.ticket_profit_vnd;
  await run(
    db,
    `UPDATE cases
     SET ticket_profit_vnd = ?,
         hhck_ineligible = ?,
         hhck_ineligible_reason = ?,
         updated_at = ?
     WHERE id = ?`,
    profit,
    result.eligible ? 0 : 1,
    result.ineligible_reason,
    now,
    caseId,
  );

  if (!result.eligible) return 0;

  const triggerDate = row.fully_paid_at || row.closed_at || now;
  const payroll = nextPayrollPeriod(triggerDate);
  const ticketPayroll = nextPayrollPeriod(row.ticket_fully_paid_at || triggerDate);

  let created = 0;
  for (const line of result.lines) {
    const ruleId = await ruleIdByCode(db, line.code);
    const existing = await first<{ id: string; status: string }>(
      db,
      `SELECT id, status FROM commissions
       WHERE case_id = ? AND user_id = ? AND IFNULL(component, '') = ? AND IFNULL(code, '') = ?
         AND status IN ('pending', 'approved', 'paid')
         AND clawback_of IS NULL`,
      caseId,
      line.user_id,
      line.component,
      line.code,
    );
    if (existing) {
      if (existing.status === "pending") {
        await run(
          db,
          `UPDATE commissions
           SET rule_id = ?, base_amount = ?, rate_bps = ?, amount = ?, notes = ?,
               layer = ?, payroll_period = ?, is_kiem_nhiem = ?, updated_at = ?
           WHERE id = ?`,
          ruleId,
          line.base,
          line.rate_bps,
          line.amount,
          line.notes,
          line.layer,
          line.payable_when === "ticket_paid" ? ticketPayroll : payroll,
          line.is_kiem_nhiem ? 1 : 0,
          now,
          existing.id,
        );
      }
      continue;
    }
    const id = newId("com");
    await run(
      db,
      `INSERT INTO commissions (
        id, case_id, user_id, rule_id, code, base_amount, rate_bps, amount, status, notes,
        service_line, accrued_at, is_payable, component, layer, payroll_period, is_kiem_nhiem,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`,
      id,
      caseId,
      line.user_id,
      ruleId,
      line.code,
      line.base,
      line.rate_bps,
      line.amount,
      line.notes,
      line.component,
      now,
      line.component,
      line.layer,
      line.payable_when === "ticket_paid" ? ticketPayroll : payroll,
      line.is_kiem_nhiem ? 1 : 0,
      now,
      now,
    );
    await writeAudit(db, {
      user: actor,
      action: "accrue",
      entityType: "commission",
      entityId: id,
      caseId,
      summary: `Ghi nhận ${line.code} ${line.amount} đ cho ${line.user_id}`,
      after: { amount: line.amount, user_id: line.user_id, component: line.component },
      request,
    });
    created += 1;
  }

  await refreshPayable(db, caseId);
  return created;
}

export async function lockCompensation(
  db: D1Database,
  caseId: string,
  actor: AppUser,
  request?: Request,
): Promise<void> {
  const now = nowIso();
  await run(
    db,
    `UPDATE cases
     SET compensation_locked = 1, compensation_locked_at = ?, compensation_locked_by = ?, updated_at = ?
     WHERE id = ?`,
    now,
    actor.id,
    now,
    caseId,
  );
  await writeAudit(db, {
    user: actor,
    action: "lock",
    entityType: "case",
    entityId: caseId,
    caseId,
    summary: "Khóa vai trò, nguồn và cấp độ HH/CK lúc Hoàn tất",
    after: { compensation_locked: 1 },
    request,
  });
}

export type PaymentState = {
  net_paid: number;
  ticket_paid: number;
  due: number;
  ticket_due: number;
  fully_paid: boolean;
  ticket_fully_paid: boolean;
};

export async function paymentState(db: D1Database, caseId: string): Promise<PaymentState> {
  const row = await first<{
    net_service_fee_vnd: number | null;
    fee_service_vnd: number | null;
    quote_amount: number | null;
    fee_owner_ticket_vnd: number | null;
    fee_pet_space_vnd: number | null;
    ticket_sell_vnd: number | null;
  }>(
    db,
    `SELECT net_service_fee_vnd, fee_service_vnd, COALESCE(quote_amount_vnd, quote_amount) AS quote_amount,
            fee_owner_ticket_vnd, fee_pet_space_vnd, ticket_sell_vnd
     FROM cases WHERE id = ?`,
    caseId,
  );
  const paid = await first<{ net: number | null; ticket: number | null }>(
    db,
    `SELECT
       COALESCE(SUM(CASE WHEN kind = 'refund' THEN -COALESCE(amount_vnd, amount) ELSE COALESCE(amount_vnd, amount) END), 0) AS net,
       COALESCE(SUM(CASE WHEN kind = 'ticket' THEN COALESCE(amount_vnd, amount) ELSE 0 END), 0) AS ticket
     FROM payments
     WHERE case_id = ? AND paid_at IS NOT NULL`,
    caseId,
  );
  const net = paid?.net ?? 0;
  const ticketPaid = paid?.ticket ?? 0;
  const service = row?.net_service_fee_vnd ?? row?.fee_service_vnd ?? 0;
  const extras = (row?.fee_owner_ticket_vnd || 0) + (row?.fee_pet_space_vnd || 0);
  const ticketDue = row?.ticket_sell_vnd ?? row?.fee_owner_ticket_vnd ?? 0;
  const due = row?.quote_amount ?? service + extras + (row?.ticket_sell_vnd || 0);
  return {
    net_paid: net,
    ticket_paid: ticketPaid,
    due,
    ticket_due: ticketDue,
    fully_paid: due > 0 && net >= due,
    ticket_fully_paid: ticketDue > 0 && ticketPaid >= ticketDue,
  };
}

export async function refreshPayable(db: D1Database, caseId: string): Promise<void> {
  const row = await loadCase(db, caseId);
  if (!row) return;
  const state = await paymentState(db, caseId);
  const now = nowIso();

  if (state.fully_paid && !row.fully_paid_at) {
    await run(db, "UPDATE cases SET fully_paid_at = ?, updated_at = ? WHERE id = ?", now, now, caseId);
  }
  if (state.ticket_fully_paid && !row.ticket_fully_paid_at) {
    await run(db, "UPDATE cases SET ticket_fully_paid_at = ?, updated_at = ? WHERE id = ?", now, now, caseId);
  }

  const completed = row.current_stage === "complete" && Number(row.is_cancelled) !== 1;
  const servicePayable = completed && (state.fully_paid || Boolean(row.fully_paid_at)) ? 1 : 0;
  const ticketPayable =
    completed && Boolean(row.ticket_issued_at) && (state.ticket_fully_paid || Boolean(row.ticket_fully_paid_at)) ? 1 : 0;

  await run(
    db,
    `UPDATE commissions
     SET is_payable = CASE
           WHEN component = 'sales_ticket' THEN ?
           ELSE ?
         END,
         payroll_period = CASE
           WHEN component = 'sales_ticket' AND ? = 1 AND (payroll_period IS NULL OR payroll_period = '')
             THEN ?
           WHEN component <> 'sales_ticket' AND ? = 1 AND (payroll_period IS NULL OR payroll_period = '')
             THEN ?
           ELSE payroll_period
         END,
         updated_at = ?
     WHERE case_id = ? AND status IN ('pending', 'approved') AND IFNULL(component, '') <> 'clawback'`,
    ticketPayable,
    servicePayable,
    ticketPayable,
    nextPayrollPeriod(now),
    servicePayable,
    nextPayrollPeriod(now),
    now,
    caseId,
  );

  if (completed && !state.fully_paid && row.fully_paid_at) {
    // already marked; leave
  }
}

export async function clawbackForCase(
  db: D1Database,
  caseId: string,
  actor: AppUser,
  reason: string,
  request?: Request,
): Promise<number> {
  const rows = await all<{
    id: string;
    user_id: string;
    amount: number;
    status: string;
    code: string;
    component: string | null;
  }>(
    db,
    "SELECT id, user_id, amount, status, code, component FROM commissions WHERE case_id = ? AND clawback_of IS NULL",
    caseId,
  );
  const now = nowIso();
  const payroll = nextPayrollPeriod(now);
  const clawbackRule = await ruleIdByCode(db, "HHCK11_CLAWBACK");
  let created = 0;
  for (const row of rows) {
    if (row.status === "pending" || row.status === "approved") {
      await run(
        db,
        "UPDATE commissions SET status = 'cancelled', updated_at = ?, notes = COALESCE(notes, '') || ? WHERE id = ?",
        now,
        ` [Hủy vì ${reason}]`,
        row.id,
      );
      continue;
    }
    if (row.status !== "paid") continue;
    const existing = await first<{ id: string }>(
      db,
      "SELECT id FROM commissions WHERE clawback_of = ?",
      row.id,
    );
    if (existing) continue;
    const id = newId("com");
    await run(
      db,
      `INSERT INTO commissions (
        id, case_id, user_id, rule_id, code, base_amount, rate_bps, amount, status, notes,
        accrued_at, is_payable, component, layer, payroll_period, clawback_of, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'HHCK11_CLAWBACK', ?, NULL, ?, 'pending', ?, ?, 1, 'clawback', 'bonus', ?, ?, ?, ?)`,
      id,
      caseId,
      row.user_id,
      clawbackRule,
      row.amount,
      -Math.abs(row.amount),
      `Thu hồi ${row.code} vì ${reason}. Áp vào kỳ lương ${payroll}, không trừ lương cứng.`,
      now,
      payroll,
      row.id,
      now,
      now,
    );
    await writeAudit(db, {
      user: actor,
      action: "clawback",
      entityType: "commission",
      entityId: id,
      caseId,
      summary: `Thu hồi ${row.amount} đ của ${row.user_id} kỳ ${payroll}`,
      after: { clawback_of: row.id, amount: -Math.abs(row.amount) },
      request,
    });
    created += 1;
  }
  return created;
}

export async function settleClinicCk(
  db: D1Database,
  periodMonthValue: string,
  actor: AppUser,
  request?: Request,
): Promise<unknown[]> {
  const tiers = await loadClinicTiers(db, `${periodMonthValue}-28`);
  const rows = await all<{ clinic_user_id: string; total_net: number }>(
    db,
    `SELECT IFNULL(cs.clinic_user_id, c.referred_by_user_id) AS clinic_user_id,
            COALESCE(SUM(IFNULL(cs.net_service_fee_vnd, IFNULL(cs.fee_service_vnd, 0))), 0) AS total_net
     FROM cases cs
     JOIN customers c ON c.id = cs.customer_id
     WHERE cs.primary_source = 'clinic'
       AND cs.current_stage = 'complete'
       AND IFNULL(cs.is_cancelled, 0) = 0
       AND IFNULL(cs.clinic_user_id, c.referred_by_user_id) IS NOT NULL
       AND substr(IFNULL(cs.closed_at, cs.updated_at), 1, 7) = ?
     GROUP BY IFNULL(cs.clinic_user_id, c.referred_by_user_id)`,
    periodMonthValue,
  );
  const now = nowIso();
  const payroll = nextPayrollPeriod(`${periodMonthValue}-28`);
  const out: unknown[] = [];
  for (const row of rows) {
    const ck = clinicCkAmount(row.total_net, tiers);
    const existing = await first<{ id: string; status: string }>(
      db,
      "SELECT id, status FROM clinic_ck_settlements WHERE clinic_user_id = ? AND period_month = ?",
      row.clinic_user_id,
      periodMonthValue,
    );
    if (existing && existing.status !== "pending") {
      out.push(existing);
      continue;
    }
    if (existing) {
      await run(
        db,
        `UPDATE clinic_ck_settlements
         SET total_net_fee_vnd = ?, tier_id = ?, rate_bps = ?, amount_vnd = ?, payroll_period = ?, updated_at = ?
         WHERE id = ?`,
        row.total_net,
        ck.tier?.id ?? null,
        ck.tier?.rate_bps ?? 0,
        ck.amount,
        payroll,
        now,
        existing.id,
      );
      out.push({
        id: existing.id,
        clinic_user_id: row.clinic_user_id,
        period_month: periodMonthValue,
        total_net_fee_vnd: row.total_net,
        rate_bps: ck.tier?.rate_bps ?? 0,
        amount_vnd: ck.amount,
        payroll_period: payroll,
        status: "pending",
      });
      continue;
    }
    const id = newId("ck");
    await run(
      db,
      `INSERT INTO clinic_ck_settlements (
        id, clinic_user_id, period_month, total_net_fee_vnd, tier_id, rate_bps, amount_vnd,
        payroll_period, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
      id,
      row.clinic_user_id,
      periodMonthValue,
      row.total_net,
      ck.tier?.id ?? null,
      ck.tier?.rate_bps ?? 0,
      ck.amount,
      payroll,
      now,
      now,
    );
    await writeAudit(db, {
      user: actor,
      action: "settle",
      entityType: "clinic_ck",
      entityId: id,
      summary: `Chốt CK phòng khám ${row.clinic_user_id} tháng ${periodMonthValue}: ${ck.amount} đ`,
      after: { total_net: row.total_net, amount: ck.amount, rate_bps: ck.tier?.rate_bps },
      request,
    });
    out.push({
      id,
      clinic_user_id: row.clinic_user_id,
      period_month: periodMonthValue,
      total_net_fee_vnd: row.total_net,
      rate_bps: ck.tier?.rate_bps ?? 0,
      amount_vnd: ck.amount,
      payroll_period: payroll,
      status: "pending",
    });
  }
  return out;
}

export { periodMonth };
