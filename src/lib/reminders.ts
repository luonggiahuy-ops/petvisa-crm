import { all, first, run } from "./db";
import { addDays, d10, diffDays, vnDate } from "./dates";
import { newId, nowIso } from "./ids";
import { evaluateCases } from "./rules";
import { checklistSummaries } from "./checklist";
import { segmentWarnings, type Segment } from "./flights";
import { DEFAULT_REMINDERS, DEFAULT_SURVEYS, getSetting, todayVN, type ReminderSettings, type SurveySettings } from "./settings";
import { ensureSurveys } from "./surveys";
import { pushForNotification } from "./notify";
import { CASE_NOT_HIDDEN_SQL, TICKET_CASE_VISIBLE_SQL } from "./case-hidden";

export const REMINDER_KINDS: Record<string, string> = {
  milestone_due: "Mốc đến hạn / quá hạn",
  titer_pending: "Chờ kết quả titer",
  rabies_expiry: "Vaccine dại hết hạn trước ngày bay",
  ticket_overdue: "Phản ánh quá hạn",
  quote_followup: "Đã báo giá, chưa cọc",
  flight_not_ready: "Sắp bay, ca chưa đủ",
  flight_space: "Chỗ bay / hạn xuất vé",
  survey_not_sent: "Hoàn tất, chưa gửi khảo sát",
  review_to_verify: "Đánh giá Google chờ xác minh",
  payment_requests: "Đề nghị thanh toán chờ duyệt / chờ chi",
  tally_new_customer: "Khách mới từ Tally",
  lead_waiting: "Khách mới chờ nhận quá 24 giờ",
};

export type ReminderItem = {
  user_id: string;
  kind: string;
  severity: "info" | "warn" | "danger";
  case_id: string | null;
  ticket_id: string | null;
  dedupe_key: string;
  title: string;
  body: string;
  due_date: string | null;
};

type CaseRow = {
  id: string;
  case_number: string;
  current_stage: string;
  travel_date: string | null;
  deposit_status: string | null;
  quote_date: string | null;
  owner_sales_id: string | null;
  owner_document_id: string | null;
  owner_operation_id: string | null;
  pet_name: string;
  customer_name: string;
};

/** Tính toàn bộ việc cần nhắc tại ngày `today` (giờ Việt Nam). Không ghi DB. */
export async function computeReminders(db: D1Database, cfg: ReminderSettings, today = todayVN()): Promise<ReminderItem[]> {
  const activeUsers = new Set(
    (await all<{ id: string }>(db, "SELECT id FROM users WHERE is_active = 1 AND IFNULL(user_kind, 'internal') = 'internal'")).map((u) => u.id),
  );
  const admins = (await all<{ id: string }>(db, "SELECT id FROM users WHERE is_active = 1 AND role = 'admin'")).map((u) => u.id);
  const pick = (...ids: (string | null | undefined)[]): string[] => {
    const hit = ids.find((x) => x && activeUsers.has(x));
    return hit ? [hit] : admins;
  };
  const cases = await all<CaseRow>(
    db,
    `SELECT cs.id, cs.case_number, cs.current_stage, cs.travel_date, cs.deposit_status, cs.quote_date,
            cs.owner_sales_id, cs.owner_document_id, cs.owner_operation_id, p.name AS pet_name, cu.full_name AS customer_name
     FROM cases cs JOIN pets p ON p.id = cs.pet_id JOIN customers cu ON cu.id = cs.customer_id
     WHERE IFNULL(cs.is_cancelled, 0) = 0 AND cs.current_stage <> 'complete' AND cs.archived_at IS NULL AND ${CASE_NOT_HIDDEN_SQL}`,
  );
  const byId = new Map(cases.map((c) => [c.id, c]));
  const items: ReminderItem[] = [];
  const add = (users: string[], it: Omit<ReminderItem, "user_id">) => { for (const u of users) items.push({ ...it, user_id: u }); };
  const who = (c: CaseRow) => `${c.case_number} · bé ${c.pet_name} (${c.customer_name})`;

  // 1) Mốc đến hạn / quá hạn
  const msRows = await all<{ id: string; case_id: string; label: string; planned_date: string; assignee_id: string | null }>(
    db,
    `SELECT m.id, m.case_id, m.label, m.planned_date, m.assignee_id FROM case_milestones m
     WHERE m.actual_date IS NULL AND m.planned_date IS NOT NULL AND substr(m.planned_date, 1, 10) <= ? AND m.milestone_key <> 'flight'`,
    today,
  );
  for (const m of msRows) {
    const c = byId.get(m.case_id);
    if (!c) continue;
    const late = diffDays(m.planned_date.slice(0, 10), today);
    add(pick(m.assignee_id, c.owner_document_id, c.owner_sales_id), {
      kind: "milestone_due", severity: late > 0 ? "danger" : "warn", case_id: c.id, ticket_id: null,
      dedupe_key: `milestone:${m.id}`,
      title: late > 0 ? `Quá hạn ${late} ngày: ${m.label}` : `Hôm nay: ${m.label}`,
      body: `${who(c)}. Dự kiến ${vnDate(m.planned_date)}.`, due_date: m.planned_date.slice(0, 10),
    });
  }

  // 2) Chờ kết quả titer
  const titer = await all<{ case_id: string; sample: string; result_plan: string | null }>(
    db,
    `SELECT s.case_id, s.actual_date AS sample, r.planned_date AS result_plan
     FROM case_milestones s LEFT JOIN case_milestones r ON r.case_id = s.case_id AND r.milestone_key = 'titer_result'
     WHERE s.milestone_key = 'titer_sample' AND s.actual_date IS NOT NULL AND (r.id IS NULL OR r.actual_date IS NULL)`,
  );
  for (const t of titer) {
    const c = byId.get(t.case_id);
    if (!c) continue;
    const since = diffDays(t.sample.slice(0, 10), today);
    const expected = d10(t.result_plan) || addDays(t.sample.slice(0, 10), cfg.titer_result_expected_days);
    const late = today >= expected;
    add(pick(c.owner_document_id, c.owner_sales_id), {
      kind: "titer_pending", severity: late ? "warn" : "info", case_id: c.id, ticket_id: null,
      dedupe_key: `titer:${c.id}`,
      title: late ? `Chưa có kết quả titer sau ${since} ngày` : `Đang chờ kết quả titer (dự kiến ${vnDate(expected)})`,
      body: `${who(c)}. Lấy mẫu ${vnDate(t.sample)}.${late ? " Liên hệ phòng xét nghiệm." : ""}`, due_date: expected,
    });
  }

  // 3) Quy tắc + checklist: vaccine dại hết hạn trước bay; sắp bay mà chưa đủ
  const evals = await evaluateCases(db, cases.map((c) => c.id), today);
  const checks = await checklistSummaries(db, cases.map((c) => c.id));
  for (const c of cases) {
    const ev = evals[c.id];
    if (!ev) continue;
    const rabies = ev.results.find((r) => r.rule_type === "rabies_valid_at_flight" && r.status === "red");
    if (rabies) {
      add(pick(c.owner_document_id, c.owner_sales_id), {
        kind: "rabies_expiry", severity: "danger", case_id: c.id, ticket_id: null, dedupe_key: `rabies:${c.id}`,
        title: "Vaccine dại hết hạn trước ngày bay", body: `${who(c)}. ${rabies.message}.`, due_date: ev.flight_date,
      });
    }
    const flight = ev.flight_date;
    if (flight) {
      const days = diffDays(today, flight);
      const gaps = checks[c.id]?.required_open ?? 0;
      if (days >= 0 && days <= cfg.flight_window_days && (gaps > 0 || ev.red > 0)) {
        const parts = [];
        if (gaps) parts.push(`${gaps} giấy tờ bắt buộc chưa kiểm tra`);
        if (ev.red) parts.push(`${ev.red} quy tắc đỏ: ${ev.results.filter((r) => r.status === "red").map((r) => r.label).join("; ")}`);
        add(pick(c.owner_document_id, c.owner_operation_id, c.owner_sales_id), {
          kind: "flight_not_ready", severity: "danger", case_id: c.id, ticket_id: null, dedupe_key: `flight_ready:${c.id}`,
          title: `Bay sau ${days} ngày, ca chưa đủ`, body: `${who(c)}. ${parts.join(". ")}.`, due_date: flight,
        });
        if (c.owner_operation_id && c.owner_operation_id !== c.owner_document_id && activeUsers.has(c.owner_operation_id)) {
          add([c.owner_operation_id], {
            kind: "flight_not_ready", severity: "danger", case_id: c.id, ticket_id: null, dedupe_key: `flight_ready:${c.id}`,
            title: `Bay sau ${days} ngày, ca chưa đủ`, body: `${who(c)}. ${parts.join(". ")}.`, due_date: flight,
          });
        }
      }
    }
    // 4) Đã báo giá, chưa cọc
    if ((c.deposit_status || "none") === "none" && d10(c.quote_date) && ["lead", "consult_quote"].includes(c.current_stage)) {
      const age = diffDays(String(d10(c.quote_date)), today);
      if (age > cfg.quote_followup_days) {
        add(pick(c.owner_sales_id), {
          kind: "quote_followup", severity: age > cfg.quote_followup_days * 3 ? "danger" : "warn", case_id: c.id, ticket_id: null,
          dedupe_key: `quote:${c.id}`, title: `Báo giá ${age} ngày chưa cọc`, body: `${who(c)}. Báo giá ngày ${vnDate(c.quote_date)}: gọi lại cho ba mẹ.`, due_date: null,
        });
      }
    }
  }

  // 5) Phản ánh quá hạn
  const tks = await all<{ id: string; ticket_number: string; title: string; due_date: string; assignee_id: string | null; reporter_id: string | null; case_id: string | null }>(
    db,
    // v1.46: alias `t` khớp với TICKET_CASE_VISIBLE_SQL (trước đây .replace chỉ đổi lần xuất hiện đầu tiên nên lỗi "no such column: t.case_id").
    `SELECT t.id, t.ticket_number, t.title, t.due_date, t.assignee_id, t.reporter_id, t.case_id FROM tickets t
     WHERE t.status IN ('open', 'in_progress', 'waiting_customer') AND t.due_date IS NOT NULL AND substr(t.due_date, 1, 10) < ?
       AND ${TICKET_CASE_VISIBLE_SQL}`,
    today,
  );
  for (const t of tks) {
    add(pick(t.assignee_id, t.reporter_id), {
      kind: "ticket_overdue", severity: "danger", case_id: t.case_id, ticket_id: t.id, dedupe_key: `ticket:${t.id}`,
      title: `Ticket quá hạn ${diffDays(t.due_date.slice(0, 10), today)} ngày: ${t.ticket_number}`, body: t.title, due_date: t.due_date.slice(0, 10),
    });
  }

  // 6) Chặng bay: chỗ cho bé, hạn xuất vé
  const segs = await all<Segment>(db, "SELECT * FROM flight_segments WHERE depart_date IS NULL OR substr(depart_date, 1, 10) >= ?", today);
  for (const s of segs) {
    const c = byId.get(s.case_id);
    if (!c) continue;
    for (const w of segmentWarnings(s, today, cfg)) {
      add(pick(c.owner_operation_id, c.owner_sales_id), {
        kind: "flight_space", severity: w.severity, case_id: c.id, ticket_id: null, dedupe_key: `segment:${s.id}:${w.code}`,
        title: w.message, body: who(c), due_date: w.due_date,
      });
    }
  }
  // 7) Khảo sát: ca đã có khảo sát nhưng chưa gửi link cho ba mẹ
  const scfg = await getSetting<SurveySettings>(db, "surveys", DEFAULT_SURVEYS);
  if (scfg.enabled) {
    const due = addDays(today, -Math.max(0, Math.round(scfg.remind_after_days || 0)));
    const sv = await all<{ id: string; case_id: string; case_number: string; owner_sales_id: string | null; owner_operation_id: string | null; pet_name: string; customer_name: string; created_at: string }>(
      db,
      `SELECT s.id, s.case_id, cs.case_number, cs.owner_sales_id, cs.owner_operation_id, p.name AS pet_name, cu.full_name AS customer_name, s.created_at
       FROM case_surveys s JOIN cases cs ON cs.id = s.case_id JOIN pets p ON p.id = cs.pet_id JOIN customers cu ON cu.id = cs.customer_id
       WHERE s.status = 'pending' AND IFNULL(cs.is_cancelled, 0) = 0 AND cs.archived_at IS NULL AND ${CASE_NOT_HIDDEN_SQL} AND substr(s.created_at, 1, 10) <= ?`,
      due,
    );
    for (const r of sv) {
      add(pick(r.owner_sales_id, r.owner_operation_id), {
        kind: "survey_not_sent", severity: "info", case_id: r.case_id, ticket_id: null, dedupe_key: `survey:${r.id}`,
        title: `Chưa gửi khảo sát: ${r.case_number}`, body: `bé ${r.pet_name} (${r.customer_name}) · tạo link và gửi cho ba mẹ qua Zalo / email`, due_date: null,
      });
    }
    const claims = await all<{ id: string; case_id: string; case_number: string; review_stars: number | null }>(
      db,
      "SELECT s.id, s.case_id, cs.case_number, s.review_stars FROM case_surveys s JOIN cases cs ON cs.id = s.case_id WHERE s.review_status = 'claimed'",
    );
    for (const r of claims) {
      add(admins, {
        kind: "review_to_verify", severity: "info", case_id: r.case_id, ticket_id: null, dedupe_key: `review:${r.id}`,
        title: `Xác minh đánh giá Google ${r.review_stars ?? ""} sao: ${r.case_number}`, body: "Xem ảnh chụp và xác minh để tính thưởng HH/CK", due_date: null,
      });
    }
  }

  // 8) Đề nghị thanh toán: chờ duyệt / đã duyệt chờ chi -> Admin và Kế toán
  const approvers = (await all<{ id: string }>(db, "SELECT id FROM users WHERE is_active = 1 AND (role = 'admin' OR IFNULL(is_accountant, 0) = 1)")).map((u) => u.id);
  const reqs = await all<{ status: string; n: number; total: number; oldest: string }>(
    db,
    "SELECT status, COUNT(*) AS n, IFNULL(SUM(total_vnd), 0) AS total, MIN(requested_at) AS oldest FROM payment_requests WHERE status IN ('submitted', 'approved') GROUP BY status",
  );
  for (const r of reqs) {
    const age = diffDays(String(r.oldest).slice(0, 10), today);
    add(approvers, {
      kind: "payment_requests", severity: age >= 3 ? "warn" : "info", case_id: null, ticket_id: null, dedupe_key: `payreq:${r.status}`,
      title: r.status === "submitted" ? `${r.n} đề nghị thanh toán chờ duyệt` : `${r.n} đề nghị đã duyệt, chờ chi`,
      body: `Tổng ${new Intl.NumberFormat("vi-VN").format(Math.round(r.total))} đ · phiếu cũ nhất ${age} ngày`, due_date: null,
    });
  }

  // 9) v1.53: ca chưa có người nhận quá 24 giờ -> Sales, Giấy tờ và Admin (ai rảnh thì nhận)
  const leadPickers = (await all<{ id: string }>(db, "SELECT id FROM users WHERE is_active = 1 AND IFNULL(user_kind, 'internal') = 'internal' AND role IN ('admin', 'sales', 'document_staff')")).map((u) => u.id);
  const waiting = await all<{ id: string; case_number: string; created_at: string; pet_name: string; customer_name: string }>(
    db,
    `SELECT cs.id, cs.case_number, cs.created_at, p.name AS pet_name, cu.full_name AS customer_name
     FROM cases cs JOIN pets p ON p.id = cs.pet_id JOIN customers cu ON cu.id = cs.customer_id
     WHERE IFNULL(cs.is_cancelled, 0) = 0 AND cs.current_stage <> 'complete' AND cs.archived_at IS NULL AND ${CASE_NOT_HIDDEN_SQL}
       AND IFNULL(cs.primary_owner_id, '') = '' AND cs.created_at <= ?`,
    new Date(Date.now() - 24 * 3600e3).toISOString(),
  ).catch(() => [] as { id: string; case_number: string; created_at: string; pet_name: string; customer_name: string }[]);
  for (const w of waiting) {
    const h = Math.floor((Date.now() - Date.parse(w.created_at)) / 3600e3);
    add(leadPickers, {
      kind: "lead_waiting", severity: h >= 48 ? "danger" : "warn", case_id: w.id, ticket_id: null, dedupe_key: `lead:${w.id}`,
      title: `Khách mới chờ nhận ${h >= 48 ? Math.floor(h / 24) + " ngày" : h + " giờ"}: ${w.case_number}`,
      body: `bé ${w.pet_name} (${w.customer_name}) · mở Hôm nay > Khách mới chờ nhận để nhận ca`, due_date: null,
    });
  }

  // gộp trùng (cùng user + key)
  const seen = new Map<string, ReminderItem>();
  for (const it of items) seen.set(`${it.user_id}|${it.dedupe_key}`, it);
  return [...seen.values()];
}

export type RunResult = { run_id: string; run_date: string; items_found: number; created: number; updated: number; resolved: number; emails_sent: number; email_note: string | null };

/** Chạy nhắc việc: ghi notifications (tạo / cập nhật / tự đóng), gửi email nếu bật. */
export async function runReminders(env: Env, trigger: "cron" | "manual", runBy: string | null = null, today = todayVN()): Promise<RunResult> {
  const db = env.DB;
  const cfg = await getSetting(db, "reminders", DEFAULT_REMINDERS);
  const runId = newId("nrun");
  const started = nowIso();
  await run(db, "INSERT INTO notification_runs (id, trigger, run_date, started_at, run_by) VALUES (?, ?, ?, ?, ?)", runId, trigger, today, started, runBy);
  const result: RunResult = { run_id: runId, run_date: today, items_found: 0, created: 0, updated: 0, resolved: 0, emails_sent: 0, email_note: null };
  try {
    await ensureSurveys(db, today);
    if (!cfg.enabled && trigger === "cron") {
      result.email_note = "Nhắc việc đang tắt trong cài đặt";
    } else {
      const items = await computeReminders(db, cfg, today);
      result.items_found = items.length;
      const now = nowIso();
      for (const it of items) {
        const ex = await first<{ id: string; read_at: string | null; resolved_at: string | null; last_seen_at: string; severity: string }>(
          db,
          "SELECT id, read_at, resolved_at, last_seen_at, severity FROM notifications WHERE user_id = ? AND dedupe_key = ?",
          it.user_id,
          it.dedupe_key,
        );
        if (!ex) {
          await run(
            db,
            `INSERT INTO notifications (id, user_id, kind, severity, case_id, ticket_id, dedupe_key, title, body, due_date,
               first_seen_at, last_seen_at, last_run_id, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            newId("ntf"), it.user_id, it.kind, it.severity, it.case_id, it.ticket_id, it.dedupe_key, it.title, it.body, it.due_date,
            now, now, runId, now, now,
          );
          result.created++;
          await pushForNotification(env, it.user_id, it.title, it.body, it.case_id, it.ticket_id, it.dedupe_key);
        } else {
          // Ngày mới hoặc nặng hơn: hiện lại là chưa đọc. Việc đã đóng mà xuất hiện lại: mở lại.
          const newDay = ex.last_seen_at.slice(0, 10) < now.slice(0, 10) || todayVN(Date.parse(ex.last_seen_at)) < today;
          const escalated = rank(it.severity) > rank(ex.severity);
          const unread = ex.resolved_at || newDay || escalated ? null : ex.read_at;
          await run(
            db,
            `UPDATE notifications SET kind = ?, severity = ?, case_id = ?, ticket_id = ?, title = ?, body = ?, due_date = ?,
               last_seen_at = ?, last_run_id = ?, read_at = ?, resolved_at = NULL, emailed_at = CASE WHEN ? IS NULL THEN NULL ELSE emailed_at END, updated_at = ?
             WHERE id = ?`,
            it.kind, it.severity, it.case_id, it.ticket_id, it.title, it.body, it.due_date, now, runId, unread, unread, now, ex.id,
          );
          result.updated++;
          if (ex.resolved_at || newDay || escalated) {
            await pushForNotification(env, it.user_id, it.title, it.body, it.case_id, it.ticket_id, it.dedupe_key);
          }
        }
      }
      const res = await run(
        db,
        "UPDATE notifications SET resolved_at = ?, updated_at = ? WHERE resolved_at IS NULL AND last_run_id IS NOT NULL AND last_run_id <> ?",
        now, now, runId,
      );
      result.resolved = res.meta?.changes ?? 0;
      const mail = await sendDigests(env, cfg, today);
      result.emails_sent = mail.sent;
      result.email_note = mail.note;
    }
    await run(
      db,
      `UPDATE notification_runs SET finished_at = ?, items_found = ?, created = ?, updated = ?, resolved = ?, emails_sent = ?, email_note = ? WHERE id = ?`,
      nowIso(), result.items_found, result.created, result.updated, result.resolved, result.emails_sent, result.email_note, runId,
    );
  } catch (err) {
    await run(db, "UPDATE notification_runs SET finished_at = ?, error = ? WHERE id = ?", nowIso(), String((err as Error).message || err).slice(0, 500), runId);
    throw err;
  }
  return result;
}

function rank(s: string): number {
  return s === "danger" ? 3 : s === "warn" ? 2 : 1;
}

function escHtml(s: string): string {
  return s.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch] as string);
}

/** Email tổng hợp mỗi người (chỉ khi bật email và có binding EMAIL). */
async function sendDigests(env: Env, cfg: ReminderSettings, today: string): Promise<{ sent: number; note: string | null }> {
  if (!cfg.email_enabled) return { sent: 0, note: "Email đang tắt (Quản trị > Nhắc việc)" };
  const mailer = env.EMAIL;
  if (!mailer) return { sent: 0, note: "Chưa cấu hình binding EMAIL (Cloudflare Email Sending)" };
  const rows = await all<{ user_id: string; email: string; full_name: string; title: string; body: string | null; severity: string; id: string }>(
    env.DB,
    `SELECT n.id, n.user_id, u.email, u.full_name, n.title, n.body, n.severity FROM notifications n JOIN users u ON u.id = n.user_id
     WHERE n.resolved_at IS NULL AND n.read_at IS NULL AND n.emailed_at IS NULL AND u.is_active = 1
     ORDER BY n.user_id, CASE n.severity WHEN 'danger' THEN 0 WHEN 'warn' THEN 1 ELSE 2 END`,
  );
  const byUser = new Map<string, typeof rows>();
  for (const r of rows) byUser.set(r.user_id, [...(byUser.get(r.user_id) || []), r]);
  let sent = 0;
  const failed: string[] = [];
  for (const [, list] of byUser) {
    const u = list[0];
    const lines = list.map((n) => `- ${n.title}${n.body ? `: ${n.body}` : ""}`);
    const subject = `Petvisa CRM: ${list.length} việc cần làm (${vnDate(today)})`;
    const text = `Chào ${u.full_name},\n\nViệc cần làm hôm nay:\n${lines.join("\n")}\n\nMở CRM: ${cfg.app_url}\n`;
    const html = `<p>Chào ${escHtml(u.full_name)},</p><p>Việc cần làm hôm nay:</p><ul>${list
      .map((n) => `<li><strong>${escHtml(n.title)}</strong>${n.body ? `<br>${escHtml(n.body)}` : ""}</li>`)
      .join("")}</ul><p><a href="${escHtml(cfg.app_url)}">Mở Petvisa CRM</a></p>`;
    try {
      await mailer.send({ from: { email: cfg.email_from, name: cfg.email_from_name }, to: u.email, subject, text, html });
      sent++;
      const ids = list.map((n) => n.id);
      await run(env.DB, `UPDATE notifications SET emailed_at = ? WHERE id IN (${ids.map(() => "?").join(",")})`, nowIso(), ...ids);
    } catch (err) {
      failed.push(`${u.email}: ${(err as Error).message}`);
    }
  }
  return { sent, note: failed.length ? `Lỗi gửi: ${failed.join("; ").slice(0, 300)}` : null };
}