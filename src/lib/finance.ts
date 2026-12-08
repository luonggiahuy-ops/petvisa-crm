import { all, first } from "./db";
import { todayVN } from "./settings";

export const COST_CATEGORIES: Record<string, string> = {
  clinic: "Phòng khám",
  titer: "Xét nghiệm titer",
  vet_authority: "Phí Chi cục thú y",
  owner_ticket: "Vé của ba mẹ",
  airline_pet: "Phí hãng cho bé (AVIH / PETC / cargo)",
  crate: "Lồng",
  transport: "Vận chuyển",
  other: "Khác",
};

export const COST_STATUSES: Record<string, string> = {
  proposed: "Đề nghị",
  approved: "Đã duyệt",
  paid: "Đã chi",
  reimbursed: "Đã hoàn ứng",
  rejected: "Từ chối",
  cancelled: "Đã hủy",
};

export const PAID_BY: Record<string, string> = {
  company: "Công ty chi",
  staff_advance: "Nhân viên tạm ứng",
  customer_direct: "Ba mẹ tự trả",
};

export const SOURCE_LABELS: Record<string, string> = {
  fanpage_hotline: "Fanpage / hotline",
  clinic: "Phòng khám giới thiệu",
  returning_customer: "Khách cũ",
  agent_director: "Đại lý / Giám đốc",
};

/** Chi phí được tính vào lãi gộp: đã duyệt / đã chi / đã hoàn ứng, công ty hoặc nhân viên trả. */
export const COMMITTED_SQL = "status IN ('approved', 'paid', 'reimbursed') AND paid_by <> 'customer_direct' AND deleted_at IS NULL";

export type CasePnl = {
  revenue_vnd: number;
  revenue_unconverted: number;
  cost_vnd: number;
  cost_pending_vnd: number;
  cost_customer_direct_vnd: number;
  cost_unconverted: number;
  commission_vnd: number;
  gross_profit_vnd: number;
  margin_pct: number | null;
};

export async function casePnl(db: D1Database, caseId: string): Promise<CasePnl> {
  const rev = await first<{ v: number | null; miss: number }>(
    db,
    `SELECT SUM(CASE WHEN kind = 'refund' THEN -1 ELSE 1 END * COALESCE(amount_vnd, CASE WHEN currency = 'VND' THEN amount END)) AS v,
            SUM(CASE WHEN amount_vnd IS NULL AND currency <> 'VND' THEN 1 ELSE 0 END) AS miss
     FROM payments WHERE case_id = ? AND paid_at IS NOT NULL`,
    caseId,
  );
  const cost = await first<{ committed: number | null; pending: number | null; direct: number | null; miss: number }>(
    db,
    `SELECT SUM(CASE WHEN ${COMMITTED_SQL} THEN amount_vnd END) AS committed,
            SUM(CASE WHEN status = 'proposed' AND paid_by <> 'customer_direct' AND deleted_at IS NULL THEN amount_vnd END) AS pending,
            SUM(CASE WHEN paid_by = 'customer_direct' AND status NOT IN ('rejected', 'cancelled') AND deleted_at IS NULL THEN amount_vnd END) AS direct,
            SUM(CASE WHEN amount_vnd IS NULL AND deleted_at IS NULL AND status NOT IN ('rejected', 'cancelled') THEN 1 ELSE 0 END) AS miss
     FROM case_costs WHERE case_id = ?`,
    caseId,
  );
  const com = await first<{ v: number | null }>(
    db,
    "SELECT SUM(amount) AS v FROM commissions WHERE case_id = ? AND status <> 'cancelled'",
    caseId,
  );
  const revenue = Math.round(rev?.v || 0);
  const costV = Math.round(cost?.committed || 0);
  const comV = Math.round(com?.v || 0);
  const profit = revenue - costV - comV;
  return {
    revenue_vnd: revenue,
    revenue_unconverted: Number(rev?.miss || 0),
    cost_vnd: costV,
    cost_pending_vnd: Math.round(cost?.pending || 0),
    cost_customer_direct_vnd: Math.round(cost?.direct || 0),
    cost_unconverted: Number(cost?.miss || 0),
    commission_vnd: comV,
    gross_profit_vnd: profit,
    margin_pct: revenue > 0 ? Math.round((profit / revenue) * 1000) / 10 : null,
  };
}

type Line = { month: string; case_id: string | null; destination: string; source: string; kind: "revenue" | "cost" | "commission" | "clinic_ck"; v: number };

/** Dòng tiền theo ngày phát sinh (thu: ngày nhận tiền; chi: ngày chi phí; HH/CK: ngày ghi nhận). Tháng dạng YYYY-MM. */
async function financeLines(db: D1Database, from: string, to: string): Promise<Line[]> {
  const caseInfo = `LEFT JOIN cases cs ON cs.id = x.case_id LEFT JOIN destination_templates dt ON dt.id = cs.destination_template_id`;
  const dest = "COALESCE(dt.country_name, cs.destination_country_code, '')";
  const src = "IFNULL(cs.primary_source, '')";
  const lo = `${from}-01`;
  const hi = `${to}-31`;
  const rev = await all<Line>(
    db,
    `SELECT substr(date(x.paid_at, '+7 hours'), 1, 7) AS month, x.case_id, ${dest} AS destination, ${src} AS source, 'revenue' AS kind,
            CASE WHEN x.kind = 'refund' THEN -1 ELSE 1 END * COALESCE(x.amount_vnd, CASE WHEN x.currency = 'VND' THEN x.amount END, 0) AS v
     FROM payments x ${caseInfo}
     WHERE x.paid_at IS NOT NULL AND date(x.paid_at, '+7 hours') BETWEEN ? AND ?`,
    lo, hi,
  );
  const cost = await all<Line>(
    db,
    `SELECT substr(x.cost_date, 1, 7) AS month, x.case_id, ${dest} AS destination, ${src} AS source, 'cost' AS kind, IFNULL(x.amount_vnd, 0) AS v
     FROM case_costs x ${caseInfo}
     WHERE x.status IN ('approved', 'paid', 'reimbursed') AND x.paid_by <> 'customer_direct' AND x.deleted_at IS NULL AND substr(x.cost_date, 1, 10) BETWEEN ? AND ?`,
    lo, hi,
  );
  const com = await all<Line>(
    db,
    `SELECT substr(date(COALESCE(x.accrued_at, x.created_at), '+7 hours'), 1, 7) AS month, x.case_id, ${dest} AS destination, ${src} AS source, 'commission' AS kind, IFNULL(x.amount, 0) AS v
     FROM commissions x ${caseInfo}
     WHERE x.status <> 'cancelled' AND date(COALESCE(x.accrued_at, x.created_at), '+7 hours') BETWEEN ? AND ?`,
    lo, hi,
  );
  const ck = await all<Line>(
    db,
    `SELECT period_month AS month, NULL AS case_id, '' AS destination, 'clinic' AS source, 'clinic_ck' AS kind, amount_vnd AS v
     FROM clinic_ck_settlements WHERE status <> 'cancelled' AND period_month BETWEEN ? AND ?`,
    from, to,
  );
  return [...rev, ...cost, ...com, ...ck];
}

export type ReportRow = {
  key: string;
  label: string;
  revenue_vnd: number;
  cost_vnd: number;
  commission_vnd: number;
  clinic_ck_vnd: number;
  gross_profit_vnd: number;
  margin_pct: number | null;
  cases: number;
};

export async function financeReport(db: D1Database, from: string, to: string, group: "month" | "destination" | "source") {
  const lines = await financeLines(db, from, to);
  const map = new Map<string, ReportRow & { _cases: Set<string> }>();
  for (const l of lines) {
    // CK phòng khám chốt theo tháng, không gắn hồ sơ: chỉ cộng vào báo cáo theo tháng / theo nguồn "phòng khám".
    if (l.kind === "clinic_ck" && group === "destination") continue;
    const key = group === "month" ? l.month : group === "destination" ? l.destination || "(chưa có điểm đến)" : l.source || "(chưa gán nguồn)";
    const label = group === "source" ? SOURCE_LABELS[key] || key : key;
    let r = map.get(key);
    if (!r) {
      r = { key, label, revenue_vnd: 0, cost_vnd: 0, commission_vnd: 0, clinic_ck_vnd: 0, gross_profit_vnd: 0, margin_pct: null, cases: 0, _cases: new Set() };
      map.set(key, r);
    }
    const v = Math.round(Number(l.v) || 0);
    if (l.kind === "revenue") r.revenue_vnd += v;
    else if (l.kind === "cost") r.cost_vnd += v;
    else if (l.kind === "commission") r.commission_vnd += v;
    else r.clinic_ck_vnd += v;
    if (l.case_id) r._cases.add(l.case_id);
  }
  const rows: ReportRow[] = [...map.values()].map(({ _cases, ...r }) => {
    const profit = r.revenue_vnd - r.cost_vnd - r.commission_vnd - r.clinic_ck_vnd;
    return { ...r, cases: _cases.size, gross_profit_vnd: profit, margin_pct: r.revenue_vnd > 0 ? Math.round((profit / r.revenue_vnd) * 1000) / 10 : null };
  });
  rows.sort((a, b) => (group === "month" ? a.key.localeCompare(b.key) : b.revenue_vnd - a.revenue_vnd));
  const total = rows.reduce(
    (t, r) => ({
      revenue_vnd: t.revenue_vnd + r.revenue_vnd,
      cost_vnd: t.cost_vnd + r.cost_vnd,
      commission_vnd: t.commission_vnd + r.commission_vnd,
      clinic_ck_vnd: t.clinic_ck_vnd + r.clinic_ck_vnd,
    }),
    { revenue_vnd: 0, cost_vnd: 0, commission_vnd: 0, clinic_ck_vnd: 0 },
  );
  const tp = total.revenue_vnd - total.cost_vnd - total.commission_vnd - total.clinic_ck_vnd;
  return {
    rows,
    total: { ...total, gross_profit_vnd: tp, margin_pct: total.revenue_vnd > 0 ? Math.round((tp / total.revenue_vnd) * 1000) / 10 : null },
  };
}

/** Lãi gộp từng hồ sơ có phát sinh thu / chi / HH/CK trong khoảng tháng. */
export async function casesReport(db: D1Database, from: string, to: string) {
  const lines = await financeLines(db, from, to);
  const ids = [...new Set(lines.filter((l) => l.case_id).map((l) => String(l.case_id)))];
  const out: Record<string, unknown>[] = [];
  for (const id of ids) {
    const meta = await first<Record<string, unknown>>(
      db,
      `SELECT cs.id, cs.case_number, cs.current_stage, cs.primary_source, p.name AS pet_name, cu.full_name AS customer_name,
              COALESCE(dt.country_name, cs.destination_country_code) AS destination
       FROM cases cs JOIN pets p ON p.id = cs.pet_id JOIN customers cu ON cu.id = cs.customer_id
       LEFT JOIN destination_templates dt ON dt.id = cs.destination_template_id WHERE cs.id = ?`,
      id,
    );
    if (!meta) continue;
    out.push({ ...meta, ...(await casePnl(db, id)) });
  }
  out.sort((a, b) => String(a.case_number).localeCompare(String(b.case_number)));
  return out;
}

export function csv(rows: (string | number | null | undefined)[][]): string {
  const cell = (v: string | number | null | undefined) => {
    const s = v == null ? "" : String(v);
    return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  // BOM để Excel đọc đúng tiếng Việt.
  return "\uFEFF" + rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

export function monthRange(q: { from?: string; to?: string }): { from: string; to: string } {
  const re = /^\d{4}-(0[1-9]|1[0-2])$/;
  const today = todayVN();
  const to = q.to && re.test(q.to) ? q.to : today.slice(0, 7);
  let from = q.from && re.test(q.from) ? q.from : `${today.slice(0, 4)}-01`;
  if (from > to) from = to;
  return { from, to };
}

/** Thẻ tổng quan cho Kế toán / Admin (toàn công ty) hoặc Sales (của mình). */
export async function financeDashboard(db: D1Database, userId: string, all_: boolean) {
  const month = todayVN().slice(0, 7);
  const out: Record<string, unknown> = { month, scope: all_ ? "all" : "mine" };
  if (all_) {
    const rep = await financeReport(db, month, month, "month");
    out.this_month = rep.total;
    out.requests_waiting = await first(db, "SELECT COUNT(*) AS n, IFNULL(SUM(total_vnd), 0) AS total FROM payment_requests WHERE status = 'submitted'");
    out.requests_to_pay = await first(db, "SELECT COUNT(*) AS n, IFNULL(SUM(total_vnd), 0) AS total FROM payment_requests WHERE status = 'approved'");
    out.costs_proposed = await first(db, "SELECT COUNT(*) AS n, IFNULL(SUM(amount_vnd), 0) AS total FROM case_costs WHERE status = 'proposed' AND deleted_at IS NULL AND paid_by <> 'customer_direct'");
    out.advances_open = await first(
      db,
      "SELECT COUNT(*) AS n, IFNULL(SUM(amount_vnd), 0) AS total FROM case_costs WHERE paid_by = 'staff_advance' AND status IN ('proposed', 'approved') AND deleted_at IS NULL",
    );
  } else {
    out.my_requests = await all(
      db,
      "SELECT id, request_number, kind, status, total_vnd, requested_at FROM payment_requests WHERE requested_by = ? AND status IN ('submitted', 'approved') ORDER BY requested_at DESC LIMIT 10",
      userId,
    );
    out.my_advances = await first(
      db,
      "SELECT COUNT(*) AS n, IFNULL(SUM(amount_vnd), 0) AS total FROM case_costs WHERE advance_user_id = ? AND paid_by = 'staff_advance' AND status IN ('proposed', 'approved') AND deleted_at IS NULL",
      userId,
    );
  }
  return out;
}
