/** Máy tính HH/CK v1.1 — số liệu đọc từ bảng chính sách, không hard-code. */

export type SalesCompRule = {
  id?: string;
  source_code: string;
  fixed_vnd: number;
  net_fee_percent_bps: number;
  ticket_share_bps: number;
  ticket_cap_vnd: number;
  agent_share_bps: number;
  agent_cap_vnd: number;
  agent_self_found_share_bps: number;
  agent_self_found_cap_vnd: number;
  kiem_nhiem_ops_bps: number;
};

export type OpsDifficultyRule = {
  id?: string;
  level: string;
  label?: string;
  bonus_vnd: number;
  kiem_nhiem_bonus_vnd: number;
};

export type ClinicCkTier = {
  id?: string;
  min_monthly_net_fee_vnd: number;
  max_monthly_net_fee_vnd: number | null;
  rate_bps: number;
};

export type BonusType = {
  code: string;
  amount_vnd: number | null;
  is_active: number;
};

export type CaseCompInput = {
  primary_source: string | null;
  sales_user_id: string | null;
  ops_user_id: string | null;
  net_service_fee_vnd: number;
  ticket_sell_vnd: number;
  ticket_net_vnd: number;
  ticket_fees_vnd: number;
  difficulty_level: string | null;
  difficulty_approved: boolean;
  agent_margin_vnd: number;
  agent_self_found: boolean;
  agent_self_found_confirmed: boolean;
  google_review_5star: boolean;
  google_review_bonus_user_id?: string | null;
  airport_support_fee_vnd: number;
  airport_support_user_id?: string | null;
  split_sales_bps?: number | null;
  split_ops_bps?: number | null;
};

export type CompLine = {
  component: string;
  layer: "sales" | "ops" | "bonus";
  user_id: string;
  base: number;
  rate_bps: number | null;
  amount: number;
  code: string;
  notes: string;
  payable_when: "full_payment" | "ticket_paid";
  is_kiem_nhiem: boolean;
};

export type CompResult = {
  eligible: boolean;
  ineligible_reason: string | null;
  is_kiem_nhiem: boolean;
  ticket_profit_vnd: number;
  lines: CompLine[];
  sales_total: number;
  ops_total: number;
  bonus_total: number;
  grand_total: number;
};

export function ticketProfit(sell: number, net: number, fees: number): number {
  const p = (sell || 0) - (net || 0) - (fees || 0);
  return p > 0 ? p : 0;
}

export function cappedShare(base: number, bps: number, cap: number): number {
  if (base <= 0 || bps <= 0) return 0;
  const raw = Math.floor((base * bps) / 10_000);
  return cap > 0 ? Math.min(raw, cap) : raw;
}

/** Một bậc cho toàn bộ số — không cộng dồn các bậc dưới. */
export function pickClinicTier(totalNet: number, tiers: ClinicCkTier[]): ClinicCkTier | null {
  const amount = totalNet || 0;
  const matched = tiers.filter((t) => {
    const min = t.min_monthly_net_fee_vnd || 0;
    const max = t.max_monthly_net_fee_vnd;
    return amount >= min && (max == null || amount < max);
  });
  return matched[0] ?? null;
}

export function clinicCkAmount(totalNet: number, tiers: ClinicCkTier[]): {
  tier: ClinicCkTier | null;
  amount: number;
} {
  const tier = pickClinicTier(totalNet, tiers);
  if (!tier || totalNet <= 0) return { tier, amount: 0 };
  return { tier, amount: Math.floor((totalNet * tier.rate_bps) / 10_000) };
}

export function nextPayrollPeriod(iso: string | null | undefined, fallback = new Date()): string {
  const raw = (iso || "").slice(0, 10);
  let y: number;
  let m: number;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    y = Number(raw.slice(0, 4));
    m = Number(raw.slice(5, 7));
  } else {
    y = fallback.getFullYear();
    m = fallback.getMonth() + 1;
  }
  const nm = m === 12 ? 1 : m + 1;
  const ny = m === 12 ? y + 1 : y;
  return `${ny}-${String(nm).padStart(2, "0")}`;
}

export function periodMonth(iso: string | null | undefined, fallback = new Date()): string {
  const raw = (iso || "").slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw.slice(0, 7);
  const y = fallback.getFullYear();
  const m = fallback.getMonth() + 1;
  return `${y}-${String(m).padStart(2, "0")}`;
}

export function computeCaseCompensation(
  input: CaseCompInput,
  salesRules: SalesCompRule[],
  opsRules: OpsDifficultyRule[],
  bonusTypes: BonusType[] = [],
): CompResult {
  const empty = (reason: string): CompResult => ({
    eligible: false,
    ineligible_reason: reason,
    is_kiem_nhiem: false,
    ticket_profit_vnd: ticketProfit(input.ticket_sell_vnd, input.ticket_net_vnd, input.ticket_fees_vnd),
    lines: [],
    sales_total: 0,
    ops_total: 0,
    bonus_total: 0,
    grand_total: 0,
  });

  if (!input.primary_source) return empty("Chưa chọn nguồn chính (primary_source).");
  if (!input.sales_user_id || !input.ops_user_id) {
    return empty("Chưa gán Ai Sales và Ai Ops trước đặt cọc — không đủ điều kiện nhận HH/CK.");
  }

  const rule = salesRules.find((r) => r.source_code === input.primary_source);
  if (!rule) return empty(`Không có quy tắc Sales còn hiệu lực cho nguồn ${input.primary_source}.`);

  const isKiem = input.sales_user_id === input.ops_user_id;
  const profit = ticketProfit(input.ticket_sell_vnd, input.ticket_net_vnd, input.ticket_fees_vnd);
  const lines: CompLine[] = [];

  if (rule.fixed_vnd > 0) {
    lines.push({
      component: "sales_fixed",
      layer: "sales",
      user_id: input.sales_user_id,
      base: rule.fixed_vnd,
      rate_bps: null,
      amount: rule.fixed_vnd,
      code: "HHCK11_SALES_FIXED",
      notes: `Cố định theo nguồn ${input.primary_source}`,
      payable_when: "full_payment",
      is_kiem_nhiem: isKiem,
    });
  }

  if (rule.net_fee_percent_bps > 0 && input.net_service_fee_vnd > 0) {
    const amount = Math.floor((input.net_service_fee_vnd * rule.net_fee_percent_bps) / 10_000);
    if (amount > 0) {
      lines.push({
        component: "sales_net_pct",
        layer: "sales",
        user_id: input.sales_user_id,
        base: input.net_service_fee_vnd,
        rate_bps: rule.net_fee_percent_bps,
        amount,
        code: "HHCK11_SALES_NET_PCT",
        notes: `${rule.net_fee_percent_bps / 100}% phí DV ròng (không gồm vé, lồng, phụ phí thu hộ)`,
        payable_when: "full_payment",
        is_kiem_nhiem: isKiem,
      });
    }
  }

  if (rule.ticket_share_bps > 0 && profit > 0) {
    const amount = cappedShare(profit, rule.ticket_share_bps, rule.ticket_cap_vnd);
    if (amount > 0) {
      lines.push({
        component: "sales_ticket",
        layer: "sales",
        user_id: input.sales_user_id,
        base: profit,
        rate_bps: rule.ticket_share_bps,
        amount,
        code: "HHCK11_SALES_TICKET",
        notes: `${rule.ticket_share_bps / 100}% LN vé, trần ${rule.ticket_cap_vnd.toLocaleString("vi-VN")} đ/ca`,
        payable_when: "ticket_paid",
        is_kiem_nhiem: isKiem,
      });
    }
  }

  if (rule.agent_share_bps > 0 || rule.agent_self_found_share_bps > 0) {
    const selfFound = input.agent_self_found && input.agent_self_found_confirmed;
    const bps = selfFound && rule.agent_self_found_share_bps > 0 ? rule.agent_self_found_share_bps : rule.agent_share_bps;
    const cap = selfFound && rule.agent_self_found_cap_vnd > 0 ? rule.agent_self_found_cap_vnd : rule.agent_cap_vnd;
    const amount = cappedShare(input.agent_margin_vnd, bps, cap);
    if (amount > 0) {
      lines.push({
        component: "sales_agent",
        layer: "sales",
        user_id: input.sales_user_id,
        base: input.agent_margin_vnd,
        rate_bps: bps,
        amount,
        code: "HHCK11_SALES_AGENT",
        notes: selfFound
          ? `Tự tìm đại lý (đã xác nhận): ${bps / 100}% biên, trần ${cap.toLocaleString("vi-VN")} đ`
          : `${bps / 100}% biên đại lý, trần ${cap.toLocaleString("vi-VN")} đ`,
        payable_when: "full_payment",
        is_kiem_nhiem: isKiem,
      });
    }
  }

  if (input.difficulty_level && input.difficulty_approved) {
    const ops = opsRules.find((r) => r.level === input.difficulty_level);
    if (ops) {
      const useFull = isKiem && (rule.kiem_nhiem_ops_bps || 0) >= 10_000;
      const amount = !isKiem
        ? ops.bonus_vnd
        : useFull
          ? ops.bonus_vnd
          : ops.kiem_nhiem_bonus_vnd || Math.floor((ops.bonus_vnd * (rule.kiem_nhiem_ops_bps || 4000)) / 10_000);
      if (amount > 0) {
        lines.push({
          component: "ops_bonus",
          layer: "ops",
          user_id: input.ops_user_id,
          base: ops.bonus_vnd,
          rate_bps: isKiem ? (useFull ? 10_000 : rule.kiem_nhiem_ops_bps) : 10_000,
          amount,
          code: "HHCK11_OPS_BONUS",
          notes: isKiem
            ? useFull
              ? `Kiêm nhiệm nguồn ${input.primary_source}: 100% thưởng Ops cấp ${input.difficulty_level}`
              : `Kiêm nhiệm: ${((rule.kiem_nhiem_ops_bps || 4000) / 100)}% thưởng Ops cấp ${input.difficulty_level}`
            : `100% thưởng Ops cấp ${input.difficulty_level}`,
          payable_when: "full_payment",
          is_kiem_nhiem: isKiem,
        });
      }
    }
  }

  const review = bonusTypes.find((b) => b.code === "google_review_5star" && b.is_active);
  if (input.google_review_5star && review) {
    const amount = review.amount_vnd || 0;
    const beneficiary = input.google_review_bonus_user_id || input.sales_user_id;
    if (amount > 0 && beneficiary) {
      lines.push({
        component: "review_5star",
        layer: "bonus",
        user_id: beneficiary,
        base: amount,
        rate_bps: null,
        amount,
        code: "HHCK11_REVIEW_5STAR",
        notes: "Thưởng Google 5 sao (cấu hình bonus_types; nguồn brief, không có trong văn bản v1.1 đã duyệt)",
        payable_when: "full_payment",
        is_kiem_nhiem: isKiem,
      });
    }
  }

  const airport = bonusTypes.find((b) => b.code === "airport_support" && b.is_active);
  if (airport && input.airport_support_fee_vnd > 0) {
    const fee = input.airport_support_fee_vnd;
    const salesBps = input.split_sales_bps ?? 0;
    const opsBps = input.split_ops_bps ?? 0;
    const canSplit =
      salesBps + opsBps === 10_000 &&
      input.sales_user_id &&
      input.ops_user_id &&
      input.sales_user_id !== input.ops_user_id;
    if (canSplit) {
      const salesAmt = Math.floor((fee * salesBps) / 10_000);
      const opsAmt = fee - salesAmt;
      if (salesAmt > 0) {
        lines.push({
          component: "airport_support",
          layer: "bonus",
          user_id: input.sales_user_id,
          base: fee,
          rate_bps: salesBps,
          amount: salesAmt,
          code: "HHCK11_AIRPORT",
          notes: `Phí hỗ trợ sân bay, chia Sales ${salesBps / 100}% (brief, không có trong v1.1 đã duyệt)`,
          payable_when: "full_payment",
          is_kiem_nhiem: false,
        });
      }
      if (opsAmt > 0) {
        lines.push({
          component: "airport_support",
          layer: "bonus",
          user_id: input.ops_user_id,
          base: fee,
          rate_bps: opsBps,
          amount: opsAmt,
          code: "HHCK11_AIRPORT",
          notes: `Phí hỗ trợ sân bay, chia Ops ${opsBps / 100}% (brief, không có trong v1.1 đã duyệt)`,
          payable_when: "full_payment",
          is_kiem_nhiem: false,
        });
      }
    } else {
      const beneficiary = input.airport_support_user_id || input.ops_user_id;
      if (beneficiary) {
        lines.push({
          component: "airport_support",
          layer: "bonus",
          user_id: beneficiary,
          base: fee,
          rate_bps: null,
          amount: fee,
          code: "HHCK11_AIRPORT",
          notes: "Phí hỗ trợ sân bay trả người được chỉ định (brief, không có trong v1.1 đã duyệt)",
          payable_when: "full_payment",
          is_kiem_nhiem: isKiem,
        });
      }
    }
  }

  const sales_total = lines.filter((l) => l.layer === "sales").reduce((s, l) => s + l.amount, 0);
  const ops_total = lines.filter((l) => l.layer === "ops").reduce((s, l) => s + l.amount, 0);
  const bonus_total = lines.filter((l) => l.layer === "bonus").reduce((s, l) => s + l.amount, 0);

  return {
    eligible: true,
    ineligible_reason: null,
    is_kiem_nhiem: isKiem,
    ticket_profit_vnd: profit,
    lines,
    sales_total,
    ops_total,
    bonus_total,
    grand_total: sales_total + ops_total + bonus_total,
  };
}
