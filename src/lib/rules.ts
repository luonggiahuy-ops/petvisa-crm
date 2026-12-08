import { all } from "./db";
import { addDays, addMonths, d10, diffDays, maxDate, vnDate } from "./dates";
import { todayVN } from "./settings";

/** Bộ máy quy tắc theo điểm đến. Quy tắc là dữ liệu (bảng destination_rules), loại quy tắc là code. */
export const RULE_TYPES: Record<string, { label: string; params: Record<string, string> }> = {
  microchip_required: { label: "Có microchip", params: {} },
  microchip_before_rabies: { label: "Cấy chip trước / cùng ngày tiêm dại", params: {} },
  rabies_required: { label: "Đã tiêm dại", params: {} },
  rabies_min_age: { label: "Tuổi tối thiểu khi tiêm dại", params: { min_days: "Số ngày tuổi tối thiểu (12 tuần = 84)" } },
  rabies_wait_before_flight: { label: "Chờ sau tiêm dại mới được bay", params: { days: "Số ngày chờ" } },
  rabies_valid_at_flight: { label: "Vaccine dại còn hiệu lực ngày bay", params: { validity_days: "Số ngày hiệu lực của mũi dại" } },
  titer_after_rabies: { label: "Lấy máu titer sau tiêm dại", params: { min_days: "Số ngày tối thiểu sau mũi dại" } },
  flight_after_titer: { label: "Bay sau ngày lấy máu titer", params: { months: "Số tháng lịch" } },
  health_cert_window: { label: "Giấy sức khỏe cấp trong N ngày trước nhập cảnh", params: { max_days_before: "Số ngày tối đa trước ngày bay" } },
  min_age_at_entry: { label: "Tuổi tối thiểu khi nhập cảnh", params: { months: "Số tháng tuổi" } },
  milestone_required: { label: "Phải có mốc đã xong", params: { milestone: "Mã mốc (ví dụ cdc_form, titer_result)", warn_days_before_flight: "Bắt đầu cảnh báo trước ngày bay (ngày)" } },
  info: { label: "Ghi chú (không chấm điểm)", params: {} },
};

export type RuleRow = {
  id: string;
  destination_template_id: string;
  rule_type: string;
  label: string;
  description: string | null;
  params_json: string;
  species: string;
  severity: string;
  is_active: number;
  sort_order: number;
  source_note?: string | null;
};

export type RuleStatus = "green" | "pending" | "yellow" | "red" | "info";

export type RuleResult = {
  rule_id: string;
  rule_type: string;
  label: string;
  status: RuleStatus;
  message: string;
  earliest_flight?: string | null;
  projected?: boolean;
};

export type CaseRuleInput = {
  case_id: string;
  destination_template_id: string | null;
  travel_date: string | null;
  species: string | null;
  date_of_birth: string | null;
  microchip_number: string | null;
  microchip_date: string | null;
  milestones: Record<string, { planned_date: string | null; actual_date: string | null }>;
};

export type CaseRuleSummary = {
  status: "green" | "yellow" | "red" | "none";
  flight_date: string | null;
  earliest_flight: string | null;
  earliest_projected: boolean;
  red: number;
  yellow: number;
  results: RuleResult[];
};

type Dated = { date: string | null; projected: boolean };

function ms(input: CaseRuleInput, key: string): Dated {
  const m = input.milestones[key];
  if (!m) return { date: null, projected: false };
  if (d10(m.actual_date)) return { date: d10(m.actual_date), projected: false };
  if (d10(m.planned_date)) return { date: d10(m.planned_date), projected: true };
  return { date: null, projected: false };
}

function done(input: CaseRuleInput, key: string): string | null {
  return d10(input.milestones[key]?.actual_date);
}

/** Thiếu dữ liệu: chưa tới lúc (xám), gần ngày bay (vàng), sát ngày bay (đỏ). */
function missingStatus(daysToFlight: number | null, warnDays = 30): RuleStatus {
  if (daysToFlight == null) return "pending";
  if (daysToFlight <= 7) return "red";
  if (daysToFlight <= warnDays) return "yellow";
  return "pending";
}

function num(p: Record<string, unknown>, k: string, dflt: number): number {
  const v = Number(p[k]);
  return Number.isFinite(v) && v >= 0 ? v : dflt;
}

export function evaluateRules(rules: RuleRow[], input: CaseRuleInput, today = todayVN()): CaseRuleSummary {
  const flightMs = ms(input, "flight");
  const flight = d10(input.travel_date) || flightMs.date;
  const daysToFlight = flight ? diffDays(today, flight) : null;
  const dob = d10(input.date_of_birth);
  const chipDate: Dated = d10(input.microchip_date) ? { date: d10(input.microchip_date), projected: false } : ms(input, "microchip");
  const rabies = ms(input, "rabies_vaccine");
  const booster = ms(input, "rabies_booster");
  const latestRabies: Dated = booster.date && (!rabies.date || booster.date >= rabies.date) ? booster : rabies;
  const sample = ms(input, "titer_sample");
  const hc = ms(input, "health_cert");
  const results: RuleResult[] = [];

  for (const rule of rules) {
    if (!Number(rule.is_active)) continue;
    if (rule.species !== "all" && input.species && rule.species !== input.species) continue;
    let p: Record<string, unknown> = {};
    try { p = JSON.parse(rule.params_json || "{}"); } catch { p = {}; }
    const severe: RuleStatus = rule.severity === "yellow" ? "yellow" : "red";
    const r: RuleResult = { rule_id: rule.id, rule_type: rule.rule_type, label: rule.label, status: "pending", message: "" };
    const tag = (x: Dated) => (x.projected ? " (dự kiến)" : "");
    switch (rule.rule_type) {
      case "microchip_required": {
        if (input.microchip_number || (chipDate.date && !chipDate.projected)) {
          r.status = "green";
          r.message = input.microchip_number ? `Số chip ${input.microchip_number}` : `Đã cấy ngày ${vnDate(chipDate.date)}`;
        } else {
          r.status = missingStatus(daysToFlight);
          r.message = chipDate.date ? `Dự kiến cấy chip ${vnDate(chipDate.date)}` : "Chưa có số chip / ngày cấy chip";
        }
        break;
      }
      case "microchip_before_rabies": {
        if (!chipDate.date || !rabies.date) {
          r.status = rabies.date && !rabies.projected && !chipDate.date ? severe : missingStatus(daysToFlight);
          r.message = !rabies.date ? "Chưa có ngày tiêm dại" : "Chưa có ngày cấy chip để đối chiếu";
        } else if (chipDate.date <= rabies.date) {
          r.status = "green";
          r.message = `Chip ${vnDate(chipDate.date)}${tag(chipDate)}, dại ${vnDate(rabies.date)}${tag(rabies)}`;
          r.projected = chipDate.projected || rabies.projected;
        } else {
          r.status = severe;
          r.message = `Tiêm dại ${vnDate(rabies.date)} trước ngày cấy chip ${vnDate(chipDate.date)}: cần tiêm lại sau khi cấy chip`;
        }
        break;
      }
      case "rabies_required": {
        if (done(input, "rabies_vaccine")) { r.status = "green"; r.message = `Đã tiêm ${vnDate(done(input, "rabies_vaccine"))}`; }
        else { r.status = missingStatus(daysToFlight, 60); r.message = rabies.date ? `Dự kiến tiêm ${vnDate(rabies.date)}` : "Chưa có lịch tiêm dại"; }
        break;
      }
      case "rabies_min_age": {
        const min = num(p, "min_days", 84);
        if (!dob) { r.status = rabies.date ? "yellow" : "pending"; r.message = "Thiếu ngày sinh của bé"; break; }
        const earliest = addDays(dob, min);
        if (!rabies.date) { r.status = "pending"; r.message = `Tiêm dại sớm nhất ngày ${vnDate(earliest)}`; break; }
        if (rabies.date >= earliest) { r.status = "green"; r.message = `Tiêm lúc ${diffDays(dob, rabies.date)} ngày tuổi${tag(rabies)}`; r.projected = rabies.projected; }
        else { r.status = severe; r.message = `Tiêm lúc ${diffDays(dob, rabies.date)} ngày tuổi, chưa đủ ${min} ngày (sớm nhất ${vnDate(earliest)})`; }
        break;
      }
      case "rabies_wait_before_flight": {
        const days = num(p, "days", 21);
        if (!rabies.date) { r.status = missingStatus(daysToFlight, 60); r.message = "Chưa có ngày tiêm dại"; break; }
        const earliest = addDays(rabies.date, days);
        r.earliest_flight = earliest;
        r.projected = rabies.projected;
        if (!flight) { r.status = "pending"; r.message = `Bay sớm nhất ${vnDate(earliest)}${tag(rabies)}`; }
        else if (flight >= earliest) { r.status = "green"; r.message = `Bay sau mũi dại ${diffDays(rabies.date, flight)} ngày`; }
        else { r.status = severe; r.message = `Ngày bay ${vnDate(flight)} sớm hơn ${vnDate(earliest)} (${days} ngày sau mũi dại)`; }
        break;
      }
      case "rabies_valid_at_flight": {
        const validity = num(p, "validity_days", 365);
        if (!latestRabies.date) { r.status = missingStatus(daysToFlight, 60); r.message = "Chưa có ngày tiêm dại"; break; }
        const expires = addDays(latestRabies.date, validity);
        if (!flight) { r.status = "pending"; r.message = `Mũi dại hết hiệu lực ${vnDate(expires)}`; break; }
        if (expires >= flight) { r.status = "green"; r.message = `Hiệu lực đến ${vnDate(expires)}${tag(latestRabies)}`; r.projected = latestRabies.projected; }
        else { r.status = severe; r.message = `Mũi dại hết hiệu lực ${vnDate(expires)}, trước ngày bay ${vnDate(flight)}: cần tiêm nhắc`; }
        break;
      }
      case "titer_after_rabies": {
        const min = num(p, "min_days", 30);
        if (!rabies.date) { r.status = "pending"; r.message = "Chưa có ngày tiêm dại"; break; }
        const earliest = addDays(rabies.date, min);
        if (!sample.date) { r.status = missingStatus(daysToFlight, 120); r.message = `Lấy máu sớm nhất ngày ${vnDate(earliest)}`; break; }
        if (sample.date >= earliest) { r.status = "green"; r.message = `Lấy máu ${diffDays(rabies.date, sample.date)} ngày sau mũi dại${tag(sample)}`; r.projected = sample.projected || rabies.projected; }
        else { r.status = severe; r.message = `Lấy máu ${vnDate(sample.date)} chỉ ${diffDays(rabies.date, sample.date)} ngày sau mũi dại (cần ${min})`; }
        break;
      }
      case "flight_after_titer": {
        const months = num(p, "months", 3);
        let base = sample.date;
        let projected = sample.projected;
        if (!base && rabies.date) { base = addDays(rabies.date, 30); projected = true; }
        if (!base) { r.status = missingStatus(daysToFlight, 120); r.message = "Chưa có ngày lấy máu titer"; break; }
        const earliest = addMonths(base, months);
        r.earliest_flight = earliest;
        r.projected = projected;
        if (!flight) { r.status = "pending"; r.message = `Bay sớm nhất ${vnDate(earliest)}${projected ? " (ước tính)" : ""}`; }
        else if (flight >= earliest) { r.status = "green"; r.message = `Bay sớm nhất ${vnDate(earliest)}${projected ? " (ước tính)" : ""}`; }
        else { r.status = projected && !sample.date ? "yellow" : severe; r.message = `Ngày bay ${vnDate(flight)} sớm hơn ${vnDate(earliest)} (${months} tháng sau ngày lấy máu)`; }
        break;
      }
      case "health_cert_window": {
        const max = num(p, "max_days_before", 10);
        if (!flight) { r.status = "pending"; r.message = `Cấp trong ${max} ngày trước ngày bay`; break; }
        const from = addDays(flight, -max);
        if (!hc.date || hc.projected) {
          if (daysToFlight != null && daysToFlight < 0) { r.status = "pending"; r.message = "Đã qua ngày bay"; break; }
          r.status = daysToFlight != null && daysToFlight <= 3 ? "red" : daysToFlight != null && daysToFlight <= max + 5 ? "yellow" : "pending";
          r.message = `Cấp trong khoảng ${vnDate(from)} đến ${vnDate(flight)}${hc.date ? `, dự kiến ${vnDate(hc.date)}` : ""}`;
          if (hc.date && (hc.date < from || hc.date > flight)) { r.status = "yellow"; r.message += ": ngày dự kiến nằm ngoài khoảng"; }
          break;
        }
        if (hc.date >= from && hc.date <= flight) { r.status = "green"; r.message = `Cấp ${vnDate(hc.date)}, ${diffDays(hc.date, flight)} ngày trước bay`; }
        else if (hc.date < from) { r.status = severe; r.message = `Cấp ${vnDate(hc.date)}, sớm hơn ${max} ngày trước bay: cần cấp lại từ ${vnDate(from)}`; }
        else { r.status = severe; r.message = `Ngày cấp ${vnDate(hc.date)} sau ngày bay`; }
        break;
      }
      case "min_age_at_entry": {
        const months = num(p, "months", 6);
        if (!dob) { r.status = missingStatus(daysToFlight, 90) === "pending" ? "yellow" : missingStatus(daysToFlight, 90); r.message = "Thiếu ngày sinh của bé"; break; }
        const earliest = addMonths(dob, months);
        r.earliest_flight = earliest;
        if (!flight) { r.status = "pending"; r.message = `Đủ ${months} tháng tuổi ngày ${vnDate(earliest)}`; }
        else if (flight >= earliest) { r.status = "green"; r.message = `Đủ ${months} tháng tuổi từ ${vnDate(earliest)}`; }
        else { r.status = severe; r.message = `Ngày bay ${vnDate(flight)}: bé chưa đủ ${months} tháng tuổi (đủ ngày ${vnDate(earliest)})`; }
        break;
      }
      case "milestone_required": {
        const key = String(p.milestone || "");
        const warn = num(p, "warn_days_before_flight", 14);
        const got = done(input, key);
        if (got) { r.status = "green"; r.message = `Xong ngày ${vnDate(got)}`; }
        else {
          const plan = ms(input, key);
          r.status = missingStatus(daysToFlight, warn);
          if (r.status === "red" && severe === "yellow") r.status = "yellow";
          r.message = plan.date ? `Chưa xong, dự kiến ${vnDate(plan.date)}` : "Chưa xong";
        }
        break;
      }
      default: {
        r.status = "info";
        r.message = rule.description || "";
      }
    }
    results.push(r);
  }
  const red = results.filter((x) => x.status === "red").length;
  const yellow = results.filter((x) => x.status === "yellow").length;
  const constraints = results.filter((x) => x.earliest_flight);
  const earliest = maxDate(...constraints.map((x) => x.earliest_flight));
  return {
    status: results.length === 0 ? "none" : red ? "red" : yellow ? "yellow" : "green",
    flight_date: flight,
    earliest_flight: earliest,
    earliest_projected: constraints.some((x) => x.projected && x.earliest_flight === earliest),
    red,
    yellow,
    results,
  };
}

/** Đọc dữ liệu và chấm quy tắc cho nhiều hồ sơ một lần. */
export async function evaluateCases(db: D1Database, caseIds: string[], today = todayVN()): Promise<Record<string, CaseRuleSummary>> {
  const out: Record<string, CaseRuleSummary> = {};
  if (!caseIds.length) return out;
  const ids = [...new Set(caseIds)];
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += 80) chunks.push(ids.slice(i, i + 80));
  const cases: Record<string, unknown>[] = [];
  const msRows: { case_id: string; milestone_key: string; planned_date: string | null; actual_date: string | null }[] = [];
  for (const chunk of chunks) {
    const ph = chunk.map(() => "?").join(",");
    cases.push(...(await all<Record<string, unknown>>(
      db,
      `SELECT cs.id, cs.destination_template_id, cs.travel_date, p.species, p.date_of_birth, p.microchip_number, p.microchip_date
       FROM cases cs JOIN pets p ON p.id = cs.pet_id WHERE cs.id IN (${ph})`,
      ...chunk,
    )));
    msRows.push(...(await all<typeof msRows[number]>(
      db,
      `SELECT case_id, milestone_key, planned_date, actual_date FROM case_milestones WHERE case_id IN (${ph}) AND milestone_key <> 'custom'`,
      ...chunk,
    )));
  }
  const dstIds = [...new Set(cases.map((c) => c.destination_template_id).filter(Boolean) as string[])];
  const rules = dstIds.length
    ? await all<RuleRow>(db, `SELECT * FROM destination_rules WHERE is_active = 1 AND destination_template_id IN (${dstIds.map(() => "?").join(",")}) ORDER BY sort_order, id`, ...dstIds)
    : [];
  for (const c of cases) {
    const input: CaseRuleInput = {
      case_id: String(c.id),
      destination_template_id: (c.destination_template_id as string) || null,
      travel_date: (c.travel_date as string) || null,
      species: (c.species as string) || null,
      date_of_birth: (c.date_of_birth as string) || null,
      microchip_number: (c.microchip_number as string) || null,
      microchip_date: (c.microchip_date as string) || null,
      milestones: {},
    };
    for (const m of msRows) if (m.case_id === input.case_id) input.milestones[m.milestone_key] = { planned_date: m.planned_date, actual_date: m.actual_date };
    out[input.case_id] = evaluateRules(rules.filter((r) => r.destination_template_id === input.destination_template_id), input, today);
  }
  return out;
}
