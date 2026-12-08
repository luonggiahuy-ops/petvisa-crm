import { financeDashboard } from "../lib/finance";
import { surveyStats } from "../lib/surveys";
import { Hono } from "hono";
import { all, first } from "../lib/db";
import type { AppUser } from "../lib/types";
import { isExternalViewer, redactForViewer, referredCustomerIds } from "../lib/scope";
import { QUOTE_VND_SQL, REMAINING_VND_SQL } from "../lib/tracking";
import { hasPerm } from "../lib/permissions";
import { evaluateCases } from "../lib/rules";
import { checklistSummaries } from "../lib/checklist";
import { segmentWarnings, type Segment } from "../lib/flights";
import { DEFAULT_REMINDERS, getSetting } from "../lib/settings";
import { canSeeAllCommissions, canSeeClinicCk, canSeeOwnCommissions } from "../middleware/rbac";
import { dueWorkCounts, DUE_LIVE_SQL } from "../lib/due-work";
import { CASE_NOT_HIDDEN_SQL, TICKET_CASE_VISIBLE_SQL } from "../lib/case-hidden";

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };

const dashboard = new Hono<AppEnv>();
const schedule = new Hono<AppEnv>();

/** Ngày hiện tại theo giờ Việt Nam (UTC+7). */
function todayVN(): string {
  return new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

async function caseScope(db: D1Database, user: AppUser, alias = "cs"): Promise<{ sql: string; params: string[]; empty: boolean }> {
  const allowed = await referredCustomerIds(db, user);
  if (!allowed) return { sql: "", params: [], empty: false };
  if (!allowed.length) return { sql: " AND 1 = 0", params: [], empty: true };
  return { sql: ` AND ${alias}.customer_id IN (${allowed.map(() => "?").join(",")})`, params: allowed, empty: false };
}

dashboard.get("/", async (c) => {
  const user = c.get("user");
  const db = c.env.DB;
  const partner = isExternalViewer(user);
  const [scope, tscope, custScope] = await Promise.all([
    caseScope(db, user, "cs"),
    caseScope(db, user, "t"),
    caseScope(db, user, "c"),
  ]);
  const today = todayVN();
  const in14 = addDays(today, 14);
  const in30 = addDays(today, 30);
  const monthStart = `${today.slice(0, 7)}-01`;
  // v1.11: ca đã lưu trữ không hiện trong widget; số tiền (báo giá, công nợ) vẫn tính để không mất lịch sử.
  const live = `IFNULL(cs.is_cancelled, 0) = 0 AND cs.archived_at IS NULL AND ${CASE_NOT_HIDDEN_SQL}`;
  const liveMoney = "IFNULL(cs.is_cancelled, 0) = 0";
  const canTickets = hasPerm(user, "tickets.view");
  const canMoney = hasPerm(user, "money.view");
  const canRules = !partner && hasPerm(user, "rules.view");
  const canFlightsView = !partner && hasPerm(user, "flights.view");
  const canFinance = !partner && (hasPerm(user, "finance.reports") || hasPerm(user, "costs.view"));
  const canSurvey = !partner && hasPerm(user, "surveys.view");
  const canCommissions = !partner && canSeeOwnCommissions(user);
  const canAllCommissions = canCommissions && canSeeAllCommissions(user);
  const canClinicCk = canCommissions && canSeeClinicCk(user);
  const canTally = !partner && hasPerm(user, "tally.review");
  const empty: never[] = [];

  const [
    stageCounts,
    ticketsByPriority,
    ticketsOverdue,
    myTickets,
    urgentTickets,
    flights,
    depositsPending,
    custody,
    quotes,
    outstanding,
    commissionRows,
    clinicCk,
    openForRules,
    reminderCfg,
    segs,
    financeDataRaw,
    surveyDataRaw,
    newCustomers,
    tallyNew,
    openCases,
    dueMilestones,
    dueTickets,
    dueTasks,
    dueCounts,
  ] = await Promise.all([
    all<{ stage: string; n: number }>(
      db,
      `SELECT cs.current_stage AS stage, COUNT(*) AS n FROM cases cs WHERE ${live}${scope.sql} GROUP BY cs.current_stage`,
      ...scope.params,
    ),
    !canTickets ? Promise.resolve(empty) : all<{ priority: string; n: number }>(
      db,
      `SELECT t.priority, COUNT(*) AS n FROM tickets t
       WHERE t.status IN ('open','in_progress','waiting_customer') AND ${TICKET_CASE_VISIBLE_SQL}${tscope.sql} GROUP BY t.priority`,
      ...tscope.params,
    ),
    !canTickets ? Promise.resolve(null) : first<{ n: number }>(
      db,
      `SELECT COUNT(*) AS n FROM tickets t
       WHERE t.status IN ('open','in_progress','waiting_customer') AND ${TICKET_CASE_VISIBLE_SQL} AND t.due_date IS NOT NULL AND t.due_date < ?${tscope.sql}`,
      today,
      ...tscope.params,
    ),
    partner || !canTickets
      ? Promise.resolve(null)
      : first<{ n: number }>(
          db,
          `SELECT COUNT(*) AS n FROM tickets t WHERE t.status IN ('open','in_progress','waiting_customer') AND ${TICKET_CASE_VISIBLE_SQL} AND t.assignee_id = ?`,
          user.id,
        ),
    !canTickets ? Promise.resolve(empty) : all(
      db,
      `SELECT t.id, t.ticket_number, t.title, t.priority, t.status, t.due_date, t.ticket_type, cs.case_number, p.name AS pet_name,
              u.full_name AS assignee_name
       FROM tickets t LEFT JOIN cases cs ON cs.id = t.case_id LEFT JOIN pets p ON p.id = t.pet_id LEFT JOIN users u ON u.id = t.assignee_id
       WHERE t.status IN ('open','in_progress','waiting_customer') AND ${TICKET_CASE_VISIBLE_SQL}${tscope.sql}
       ORDER BY CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END, IFNULL(t.due_date, '9999-12-31')
       LIMIT 8`,
      ...tscope.params,
    ),
    all<Record<string, unknown>>(
      db,
      `SELECT cs.id, cs.case_number, cs.travel_date, cs.current_stage AS stage, cs.origin_airport, cs.destination_airport,
              c.full_name AS customer_name, p.name AS pet_name, (CASE WHEN dt.id = 'dst_other' THEN COALESCE((SELECT ap.country FROM airports ap WHERE ap.iata = cs.destination_airport), dt.country_name) ELSE dt.country_name END) AS destination_name,
              CAST(julianday(cs.travel_date) - julianday(?) AS INTEGER) AS days_left
       FROM cases cs JOIN customers c ON c.id = cs.customer_id JOIN pets p ON p.id = cs.pet_id
       LEFT JOIN destination_templates dt ON dt.id = cs.destination_template_id
       WHERE ${live} AND cs.current_stage <> 'complete' AND cs.travel_date >= ? AND cs.travel_date <= ?${scope.sql}
       ORDER BY cs.travel_date`,
      today,
      today,
      in30,
      ...scope.params,
    ),
    partner || !canMoney ? Promise.resolve(empty) : all(
      db,
      `SELECT cs.id, cs.case_number, cs.current_stage AS stage, cs.quote_amount, cs.currency, cs.quote_date,
              ${QUOTE_VND_SQL} AS quote_amount_vnd,
              c.full_name AS customer_name, p.name AS pet_name
       FROM cases cs JOIN customers c ON c.id = cs.customer_id JOIN pets p ON p.id = cs.pet_id
       WHERE ${live} AND cs.deposit_status = 'none' AND cs.current_stage IN ('consult_quote', 'deposit')${scope.sql}
       ORDER BY IFNULL(cs.quote_date, cs.created_at)`,
      ...scope.params,
    ),
    all(
      db,
      `SELECT IFNULL(cs.custody_holder_type, 'unknown') AS holder_type,
              CASE WHEN cs.custody_holder_type = 'staff' THEN u.full_name ELSE cs.custody_holder_name END AS holder_name,
              cs.custody_holder_user_id AS holder_user_id,
              COUNT(*) AS n
       FROM cases cs LEFT JOIN users u ON u.id = cs.custody_holder_user_id
       WHERE ${live} AND cs.current_stage NOT IN ('complete')${scope.sql}
       GROUP BY holder_type, holder_name, holder_user_id
       ORDER BY n DESC`,
      ...scope.params,
    ),
    partner || !canMoney ? Promise.resolve(empty) : all(
      db,
      `SELECT 'VND' AS currency, COUNT(*) AS n, COALESCE(SUM(${QUOTE_VND_SQL}), 0) AS total,
              SUM(CASE WHEN ${QUOTE_VND_SQL} IS NULL THEN 1 ELSE 0 END) AS unconverted,
              SUM(CASE WHEN IFNULL(cs.currency, 'VND') <> 'VND' THEN 1 ELSE 0 END) AS foreign_n
       FROM cases cs WHERE ${liveMoney} AND cs.quote_amount IS NOT NULL AND cs.quote_date >= ?`,
      monthStart,
    ),
    partner || !canMoney ? Promise.resolve(empty) : all(
      db,
      `SELECT 'VND' AS currency, COUNT(*) AS n, COALESCE(SUM(bal), 0) AS total FROM (
         SELECT ${REMAINING_VND_SQL} AS bal
         FROM cases cs WHERE ${liveMoney} AND cs.quote_amount IS NOT NULL AND cs.current_stage IN ('deposit','documents','operation','flight','complete')
       ) WHERE bal > 0`,
    ),
    !canCommissions ? Promise.resolve(empty) : all(
      db,
      `SELECT com.status, COUNT(*) AS n, COALESCE(SUM(com.amount), 0) AS total FROM commissions com
       WHERE IFNULL(com.layer, '') <> 'clinic'${canAllCommissions ? "" : " AND com.user_id = ?"} GROUP BY com.status`,
      ...(canAllCommissions ? [] : [user.id]),
    ),
    !canClinicCk ? Promise.resolve(empty) : all(
      db,
      "SELECT com.status, COUNT(*) AS n, COALESCE(SUM(com.amount), 0) AS total FROM commissions com WHERE com.layer = 'clinic' GROUP BY com.status",
    ),
    !canRules ? Promise.resolve(empty) : all<Record<string, unknown>>(
      db,
      `SELECT cs.id, cs.case_number, cs.travel_date, cs.current_stage, p.name AS pet_name, dt.country_name
       FROM cases cs JOIN pets p ON p.id = cs.pet_id LEFT JOIN destination_templates dt ON dt.id = cs.destination_template_id
       WHERE ${live} AND cs.current_stage <> 'complete' AND cs.closed_at IS NULL AND cs.destination_template_id IS NOT NULL`,
    ),
    !canFlightsView ? Promise.resolve(DEFAULT_REMINDERS) : getSetting(db, "reminders", DEFAULT_REMINDERS),
    !canFlightsView ? Promise.resolve(empty) : all<Segment>(
      db,
      `SELECT fs.*, cs.case_number, p.name AS pet_name FROM flight_segments fs JOIN cases cs ON cs.id = fs.case_id JOIN pets p ON p.id = cs.pet_id
       WHERE ${live} AND cs.current_stage <> 'complete' AND (fs.depart_date IS NULL OR fs.depart_date >= ?)`,
      today,
    ),
    canFinance ? financeDashboard(db, user.id, hasPerm(user, "finance.reports")) : Promise.resolve(null),
    canSurvey ? surveyStats(db) : Promise.resolve(null),
    custScope.empty
      ? Promise.resolve(empty)
      : all<Record<string, unknown>>(
          db,
          `SELECT c.id, c.full_name, c.phone, c.status, c.source, c.created_at, c.owner_user_id
           FROM customers c
           WHERE c.created_at >= ? AND c.archived_at IS NULL${custScope.sql.replace("c.customer_id", "c.id")}
           ORDER BY c.created_at DESC LIMIT 15`,
          addDays(today, -14) + "T00:00:00Z",
          ...custScope.params,
        ),
    !canTally ? Promise.resolve(empty) : all<Record<string, unknown>>(
      db,
      `SELECT s.id, s.created_at, s.status, s.form_name, s.customer_id, s.case_id,
              cu.full_name AS customer_name, cu.phone AS customer_phone, p.name AS pet_name
       FROM tally_submissions s
       LEFT JOIN customers cu ON cu.id = s.customer_id
       LEFT JOIN pets p ON p.id = s.pet_id
       WHERE s.status IN ('new', 'error')
       ORDER BY s.created_at DESC LIMIT 15`,
    ),
    all<Record<string, unknown>>(
      db,
      `SELECT cs.id, cs.case_number, cs.current_stage AS stage, cs.travel_date, cs.updated_at,
              c.full_name AS customer_name, p.name AS pet_name, (CASE WHEN dt.id = 'dst_other' THEN COALESCE((SELECT ap.country FROM airports ap WHERE ap.iata = cs.destination_airport), dt.country_name) ELSE dt.country_name END) AS destination_name
       FROM cases cs JOIN customers c ON c.id = cs.customer_id JOIN pets p ON p.id = cs.pet_id
       LEFT JOIN destination_templates dt ON dt.id = cs.destination_template_id
       WHERE ${live} AND cs.current_stage <> 'complete'${scope.sql}
       ORDER BY CASE WHEN cs.travel_date IS NULL THEN 1 ELSE 0 END, cs.travel_date, cs.updated_at DESC
       LIMIT 20`,
      ...scope.params,
    ),
    all<Record<string, unknown>>(
      db,
      `SELECT m.id, m.case_id, m.milestone_key, m.label, m.planned_date, cs.case_number, p.name AS pet_name, c.full_name AS customer_name
       FROM case_milestones m JOIN cases cs ON cs.id = m.case_id JOIN pets p ON p.id = cs.pet_id JOIN customers c ON c.id = cs.customer_id
       WHERE ${DUE_LIVE_SQL} AND m.actual_date IS NULL AND m.planned_date IS NOT NULL AND substr(m.planned_date, 1, 10) <= ?${scope.sql}
       ORDER BY m.planned_date LIMIT 20`,
      today,
      ...scope.params,
    ),
    !canTickets ? Promise.resolve(empty) : all<Record<string, unknown>>(
      db,
      `SELECT t.id, t.ticket_number, t.title, t.due_date, t.priority, t.status, t.case_id, cs.case_number, p.name AS pet_name
       FROM tickets t LEFT JOIN cases cs ON cs.id = t.case_id LEFT JOIN pets p ON p.id = t.pet_id
       WHERE t.status IN ('open','in_progress','waiting_customer') AND ${TICKET_CASE_VISIBLE_SQL} AND t.due_date IS NOT NULL AND substr(t.due_date, 1, 10) <= ?${tscope.sql}
       ORDER BY t.due_date LIMIT 20`,
      today,
      ...tscope.params,
    ),
    all<Record<string, unknown>>(
      db,
      `SELECT t.id, t.case_id, t.title, substr(t.due_at, 1, 10) AS due_date, cs.case_number, p.name AS pet_name, c.full_name AS customer_name
       FROM tasks t JOIN cases cs ON cs.id = t.case_id JOIN pets p ON p.id = cs.pet_id JOIN customers c ON c.id = cs.customer_id
       WHERE ${DUE_LIVE_SQL} AND t.status IN ('open', 'in_progress') AND IFNULL(t.due_at, '') <> '' AND substr(t.due_at, 1, 10) <= ?${scope.sql}
       ORDER BY t.due_at LIMIT 20`,
      today,
      ...scope.params,
    ),
    dueWorkCounts(db, {
      today,
      caseSql: scope.sql,
      caseParams: scope.params,
      includeTickets: canTickets,
      ticketSql: tscope.sql,
      ticketParams: tscope.params,
    }),
  ]);
  const flights14 = flights.filter((f) => String(f.travel_date).slice(0, 10) <= in14).length;

  let money: Record<string, unknown> | null = null;
  if (!partner && canMoney) {
    money = {
      month_start: monthStart,
      currency: "VND",
      quotes_this_month: (quotes as { n: number }[]).filter((q) => Number(q.n) > 0),
      outstanding_balance: (outstanding as { n: number }[]).filter((q) => Number(q.n) > 0),
    };
  }

  let commissions: Record<string, unknown> | null = null;
  if (canCommissions) {
    commissions = { scope: canAllCommissions ? "all" : "own", by_status: commissionRows };
    if (canClinicCk) commissions.clinic_ck = clinicCk;
  }

  let compliance: Record<string, unknown> | null = null;
  let flightsNotReady: Record<string, unknown>[] | null = null;
  let segmentAlerts: Record<string, unknown>[] | null = null;
  if (canRules) {
    const open = openForRules as Record<string, unknown>[];
    const [ev, ck] = await Promise.all([
      evaluateCases(db, open.map((r) => String(r.id)), today),
      checklistSummaries(db, open.map((r) => String(r.id))),
    ]);
    const counts = { red: 0, yellow: 0, green: 0, none: 0 };
    const flagged: Record<string, unknown>[] = [];
    const in7 = addDays(today, 7);
    flightsNotReady = [];
    for (const r of open) {
      const e = ev[String(r.id)];
      const st = e?.status || "none";
      counts[st as keyof typeof counts]++;
      const firstIssue = e?.results.find((x) => x.status === "red") || e?.results.find((x) => x.status === "yellow");
      const item = {
        case_id: r.id, case_number: r.case_number, pet_name: r.pet_name, destination: r.country_name, travel_date: r.travel_date,
        stage: r.current_stage, rule_status: st, earliest_flight: e?.earliest_flight ?? null, earliest_projected: e?.earliest_projected ?? false,
        issue: firstIssue ? `${firstIssue.label}: ${firstIssue.message}` : null, checklist_open: ck[String(r.id)]?.required_open ?? 0,
      };
      if (st === "red" || st === "yellow") flagged.push(item);
      const td = r.travel_date ? String(r.travel_date).slice(0, 10) : null;
      if (td && td >= today && td <= in7 && (st === "red" || item.checklist_open > 0)) flightsNotReady.push(item);
    }
    flagged.sort((a, b) => (a.rule_status === b.rule_status ? String(a.travel_date || "9999").localeCompare(String(b.travel_date || "9999")) : a.rule_status === "red" ? -1 : 1));
    compliance = { counts, list: flagged.slice(0, 12) };
  }
  if (canFlightsView) {
    const cfg = reminderCfg;
    segmentAlerts = [];
    for (const sg of segs as Segment[]) {
      for (const w of segmentWarnings(sg, today, cfg)) {
        segmentAlerts.push({ case_id: sg.case_id, case_number: sg.case_number, pet_name: sg.pet_name, flight: `${sg.airline_code || ""}${sg.flight_number || ""}`, route: `${sg.origin || "?"}-${sg.destination || "?"}`, depart_date: sg.depart_date, ...w });
      }
    }
    segmentAlerts.sort((a, b) => (a.severity === b.severity ? String(a.due_date || "9999").localeCompare(String(b.due_date || "9999")) : a.severity === "danger" ? -1 : 1));
    segmentAlerts = segmentAlerts.slice(0, 15);
  }

  const financeData = financeDataRaw;
  const surveyData = surveyDataRaw;

  const tasks: Record<string, unknown>[] = [
    ...dueTickets.map((t) => ({ kind: "ticket", overdue: String(t.due_date).slice(0, 10) < today, ...t })),
    ...dueMilestones.map((m) => ({ kind: "milestone", overdue: String(m.planned_date).slice(0, 10) < today, due_date: m.planned_date, title: m.label, ...m })),
    ...dueTasks.map((x) => ({ kind: "task", overdue: String(x.due_date).slice(0, 10) < today, ...x })),
  ];
  tasks.sort((a, b) => String(a.due_date || a.planned_date || "").localeCompare(String(b.due_date || b.planned_date || "")));

  return c.json({
    ok: true,
    data: redactForViewer(
      {
        today,
        home: {
          new_customers: newCustomers,
          tally_new: tallyNew,
          open_cases: openCases,
          tasks,
          due_counts: dueCounts,
        },
        finance: financeData,
        surveys: surveyData,
        compliance,
        flights_not_ready: flightsNotReady,
        segment_alerts: segmentAlerts,
        scope: partner ? "referred_only" : "all",
        stage_counts: stageCounts,
        tickets: canTickets
          ? {
              by_priority: ticketsByPriority,
              overdue: ticketsOverdue?.n ?? 0,
              mine: myTickets?.n ?? null,
              top: urgentTickets,
            }
          : null,
        flights: { next_14_days: flights14, next_30_days: flights.length, list: flights },
        deposits_pending: partner || !canMoney ? null : { count: depositsPending.length, list: depositsPending.slice(0, 10) },
        custody,
        money,
        commissions,
      },
      user,
    ),
  });
});

/** Lịch tháng: mốc (dự kiến / thực tế), ngày bay, hạn ticket. */
schedule.get("/calendar", async (c) => {
  const user = c.get("user");
  const db = c.env.DB;
  const month = c.req.query("month") || todayVN().slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(month)) return c.json({ ok: false, error: "month phải dạng YYYY-MM" }, 400);
  const from = `${month}-01`;
  const [y, m] = month.split("-").map(Number);
  const to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const scope = await caseScope(db, user, "cs");
  const today = todayVN();
  const milestones = await all<Record<string, unknown>>(
    db,
    `SELECT m.id, m.case_id, m.milestone_key, m.label, m.planned_date, m.actual_date,
            COALESCE(m.actual_date, m.planned_date) AS date,
            cs.case_number, p.name AS pet_name, c.full_name AS customer_name, cs.current_stage AS stage
     FROM case_milestones m JOIN cases cs ON cs.id = m.case_id JOIN pets p ON p.id = cs.pet_id JOIN customers c ON c.id = cs.customer_id
     WHERE IFNULL(cs.is_cancelled, 0) = 0 AND cs.archived_at IS NULL AND ${CASE_NOT_HIDDEN_SQL} AND COALESCE(m.actual_date, m.planned_date) BETWEEN ? AND ?${scope.sql}
     ORDER BY date`,
    from,
    to,
    ...scope.params,
  );
  const events: Record<string, unknown>[] = milestones.map((mm) => ({
    kind: mm.milestone_key === "flight" ? "flight" : "milestone",
    milestone_key: mm.milestone_key,
    id: mm.id,
    case_id: mm.case_id,
    case_number: mm.case_number,
    date: String(mm.date).slice(0, 10),
    title: `${mm.label} · ${mm.pet_name}`,
    label: mm.label,
    pet_name: mm.pet_name,
    customer_name: mm.customer_name,
    status: mm.actual_date ? "done" : String(mm.planned_date) < today ? "overdue" : "planned",
  }));
  // Case có ngày bay nhưng chưa có mốc "flight".
  const flights = await all<Record<string, unknown>>(
    db,
    `SELECT cs.id AS case_id, cs.case_number, cs.travel_date, p.name AS pet_name, c.full_name AS customer_name
     FROM cases cs JOIN pets p ON p.id = cs.pet_id JOIN customers c ON c.id = cs.customer_id
     WHERE IFNULL(cs.is_cancelled, 0) = 0 AND cs.archived_at IS NULL AND ${CASE_NOT_HIDDEN_SQL} AND substr(cs.travel_date, 1, 10) BETWEEN ? AND ?
       AND NOT EXISTS (SELECT 1 FROM case_milestones m WHERE m.case_id = cs.id AND m.milestone_key = 'flight')${scope.sql}`,
    from,
    to,
    ...scope.params,
  );
  for (const f of flights) {
    events.push({
      kind: "flight",
      id: `flight_${f.case_id}`,
      case_id: f.case_id,
      case_number: f.case_number,
      date: String(f.travel_date).slice(0, 10),
      title: `Ngày bay · ${f.pet_name}`,
      label: "Ngày bay",
      pet_name: f.pet_name,
      customer_name: f.customer_name,
      status: String(f.travel_date).slice(0, 10) < today ? "done" : "planned",
    });
  }
  const tscope = await caseScope(db, user, "t");
  const tks = !hasPerm(user, "tickets.view") ? [] : await all<Record<string, unknown>>(
    db,
    `SELECT t.id, t.ticket_number, t.title, t.due_date, t.priority, t.status, t.case_id, cs.case_number
     FROM tickets t LEFT JOIN cases cs ON cs.id = t.case_id
     WHERE t.due_date BETWEEN ? AND ? AND t.status IN ('open','in_progress','waiting_customer') AND ${TICKET_CASE_VISIBLE_SQL}${tscope.sql}`,
    from,
    to,
    ...tscope.params,
  );
  for (const t of tks) {
    events.push({
      kind: "ticket",
      id: t.id,
      case_id: t.case_id,
      case_number: t.case_number,
      date: t.due_date,
      title: `Hạn ${t.ticket_number}: ${t.title}`,
      label: t.ticket_number,
      priority: t.priority,
      status: String(t.due_date) < today ? "overdue" : "planned",
    });
  }
  if (!isExternalViewer(user) && hasPerm(user, "flights.view")) {
    const segs = await all<Record<string, unknown>>(
      db,
      `SELECT fs.id, fs.case_id, fs.origin, fs.destination, fs.airline_code, fs.flight_number, fs.depart_date, fs.ticketing_deadline,
              fs.space_status, fs.owner_pnr, cs.case_number, p.name AS pet_name
       FROM flight_segments fs JOIN cases cs ON cs.id = fs.case_id JOIN pets p ON p.id = cs.pet_id
       WHERE IFNULL(cs.is_cancelled, 0) = 0 AND cs.archived_at IS NULL AND ${CASE_NOT_HIDDEN_SQL} AND (fs.depart_date BETWEEN ? AND ? OR fs.ticketing_deadline BETWEEN ? AND ?)`,
      from, to, from, to,
    );
    for (const sg of segs) {
      const fl = `${sg.airline_code || ""}${sg.flight_number || ""}`;
      if (sg.depart_date && String(sg.depart_date) >= from && String(sg.depart_date) <= to) {
        events.push({
          kind: "segment", id: `seg_${sg.id}`, case_id: sg.case_id, case_number: sg.case_number, date: sg.depart_date,
          title: `Chặng ${sg.origin || "?"}-${sg.destination || "?"} ${fl} · ${sg.pet_name}`, label: `Chặng ${fl}`, pet_name: sg.pet_name,
          status: sg.space_status === "confirmed" ? (String(sg.depart_date) < today ? "done" : "planned") : "overdue",
        });
      }
      if (sg.ticketing_deadline && !sg.owner_pnr && String(sg.ticketing_deadline) >= from && String(sg.ticketing_deadline) <= to) {
        events.push({
          kind: "deadline", id: `tkd_${sg.id}`, case_id: sg.case_id, case_number: sg.case_number, date: sg.ticketing_deadline,
          title: `Hạn xuất vé ${fl} · ${sg.pet_name}`, label: "Hạn xuất vé", pet_name: sg.pet_name,
          status: String(sg.ticketing_deadline) < today ? "overdue" : "planned",
        });
      }
    }
  }
  // PVCB-45: việc nội bộ có hạn trong tháng.
  if (!isExternalViewer(user)) {
    const todoRows = await all<Record<string, unknown>>(
      db,
      `SELECT td.id, td.title, td.due_date, td.status, td.customer_id, td.case_id, td.ticket_id,
              cu.full_name AS customer_name, cs.case_number, tk.ticket_number
       FROM todos td
       LEFT JOIN customers cu ON cu.id = td.customer_id
       LEFT JOIN cases cs ON cs.id = td.case_id
       LEFT JOIN tickets tk ON tk.id = td.ticket_id
       WHERE td.status = 'open' AND IFNULL(td.due_date, '') <> '' AND td.due_date BETWEEN ? AND ?`,
      from, to,
    );
    for (const td of todoRows) {
      events.push({
        kind: "todo",
        id: td.id,
        case_id: td.case_id,
        customer_id: td.customer_id,
        ticket_id: td.ticket_id,
        case_number: td.case_number,
        date: String(td.due_date).slice(0, 10),
        title: `Việc: ${td.title}`,
        label: "Việc",
        customer_name: td.customer_name,
        status: String(td.due_date).slice(0, 10) < today ? "overdue" : "planned",
      });
    }
  }
  events.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  return c.json({ ok: true, data: { month, from, to, today, events: redactForViewer(events, user) } });
});

/** Gantt: thanh giai đoạn của từng case + mốc + ngày bay. */
schedule.get("/gantt", async (c) => {
  const user = c.get("user");
  const db = c.env.DB;
  const today = todayVN();
  const from = c.req.query("from") || addDays(today, -60);
  const to = c.req.query("to") || addDays(today, 120);
  const scope = await caseScope(db, user, "cs");
  const rows = await all<Record<string, unknown>>(
    db,
    `SELECT cs.id, cs.case_number, cs.current_stage AS stage, cs.travel_date, cs.created_at, cs.closed_at,
            p.name AS pet_name, c.full_name AS customer_name, (CASE WHEN dt.id = 'dst_other' THEN COALESCE((SELECT ap.country FROM airports ap WHERE ap.iata = cs.destination_airport), dt.country_name) ELSE dt.country_name END) AS destination_name
     FROM cases cs JOIN pets p ON p.id = cs.pet_id JOIN customers c ON c.id = cs.customer_id
     LEFT JOIN destination_templates dt ON dt.id = cs.destination_template_id
     WHERE IFNULL(cs.is_cancelled, 0) = 0 AND cs.archived_at IS NULL AND ${CASE_NOT_HIDDEN_SQL}
       AND substr(cs.created_at, 1, 10) <= ?
       AND (cs.closed_at IS NULL OR substr(cs.closed_at, 1, 10) >= ?)${scope.sql}
     ORDER BY CASE WHEN cs.travel_date IS NULL THEN 1 ELSE 0 END, cs.travel_date, cs.created_at
     LIMIT 150`,
    to,
    from,
    ...scope.params,
  );
  const ids = rows.map((r) => String(r.id));
  async function inChunks(sql: string, idList: string[]): Promise<Record<string, unknown>[]> {
    const out: Record<string, unknown>[] = [];
    for (let i = 0; i < idList.length; i += 80) {
      const chunk = idList.slice(i, i + 80);
      const part = await all<Record<string, unknown>>(db, sql.replace("__IN__", chunk.map(() => "?").join(",")), ...chunk);
      out.push(...part);
    }
    return out;
  }
  const stages = ids.length
    ? await inChunks(
        `SELECT case_id, stage_key, status, substr(entered_at, 1, 10) AS start, substr(completed_at, 1, 10) AS end
         FROM case_stages WHERE entered_at IS NOT NULL AND case_id IN (__IN__)`,
        ids,
      )
    : [];
  const ms = ids.length
    ? await inChunks(
        `SELECT id, case_id, milestone_key, label, planned_date, actual_date FROM case_milestones
         WHERE case_id IN (__IN__) AND COALESCE(actual_date, planned_date) IS NOT NULL`,
        ids,
      )
    : [];
  const segs = ids.length && !isExternalViewer(user) && hasPerm(user, "flights.view")
    ? await inChunks(
        `SELECT id, case_id, origin, destination, airline_code, flight_number, depart_date, ticketing_deadline, space_status, owner_pnr
         FROM flight_segments WHERE case_id IN (__IN__)`,
        ids,
      )
    : [];
  const data = rows.map((r) => ({
    ...r,
    segments: segs.filter((g) => g.case_id === r.id),
    stages: stages
      .filter((s) => s.case_id === r.id)
      .map((s) => ({ stage: s.stage_key, status: s.status, start: s.start, end: s.end || (s.status === "done" ? s.start : today) })),
    milestones: ms.filter((m) => m.case_id === r.id),
  }));
  return c.json({ ok: true, data: { from, to, today, cases: redactForViewer(data, user) } });
});

export { dashboard, schedule };
