import { Hono } from "hono";
import { all } from "../lib/db";
import type { AppUser } from "../lib/types";
import { redactForViewer, referredCustomerIds } from "../lib/scope";
import { todayVN } from "../lib/settings";
import { CASE_NOT_HIDDEN_SQL } from "../lib/case-hidden";

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };

const docsInbox = new Hono<AppEnv>();

function weekEnd(today: string): string {
  const t = new Date(`${today}T00:00:00+07:00`);
  const day = (t.getDay() + 6) % 7; // Mon=0
  const end = new Date(t);
  end.setDate(t.getDate() + (6 - day));
  return end.toISOString().slice(0, 10);
}

function dueBucket(due: string | null, today: string, week: string): string {
  if (!due) return "chua_co_han";
  if (due < today) return "qua_han";
  if (due === today) return "hom_nay";
  if (due <= week) return "tuan_nay";
  return "sau";
}

docsInbox.get("/inbox", async (c) => {
  const user = c.get("user");
  const allowed = await referredCustomerIds(c.env.DB, user);
  if (allowed && !allowed.length) {
    return c.json({ ok: true, data: { items: [], custody: [], today: todayVN() } });
  }
  const scope = allowed ? `AND cs.customer_id IN (${allowed.map(() => "?").join(",")})` : "";
  const params = allowed ? [...allowed] : [];

  const items = await all<Record<string, unknown>>(
    c.env.DB,
    `SELECT ci.id, ci.case_id, ci.item_key, ci.label, ci.description, ci.customer_provides, ci.is_required,
            ci.status, ci.note, ci.sort_order,
            cs.case_number, cs.travel_date, cs.current_stage AS stage,
            cs.custody_holder_type, cs.custody_holder_name,
            c.id AS customer_id, c.full_name AS customer_name, c.phone AS customer_phone, c.zalo_id AS customer_zalo_id,
            p.name AS pet_name,
            (CASE WHEN dt.id = 'dst_other' THEN COALESCE((SELECT ap.country FROM airports ap WHERE ap.iata = cs.destination_airport), dt.country_name) ELSE dt.country_name END) AS destination_name,
            cu.full_name AS custody_holder_user_name,
            ci.due_days_before_flight,
            (SELECT m.planned_date FROM case_milestones m
              WHERE m.case_id = cs.id AND (m.actual_date IS NULL OR m.actual_date = '')
                AND (
                  m.milestone_key = ci.item_key
                  OR instr(ci.item_key, m.milestone_key) > 0
                  OR instr(m.milestone_key, ci.item_key) > 0
                )
              ORDER BY CASE WHEN m.planned_date IS NULL OR m.planned_date = '' THEN 1 ELSE 0 END, m.planned_date
              LIMIT 1) AS milestone_due,
            CASE WHEN ci.due_days_before_flight IS NOT NULL AND cs.travel_date IS NOT NULL AND cs.travel_date != ''
                 THEN date(cs.travel_date, '-' || ci.due_days_before_flight || ' days') END AS flight_offset_due
     FROM case_checklist_items ci
     JOIN cases cs ON cs.id = ci.case_id
     JOIN customers c ON c.id = cs.customer_id
     JOIN pets p ON p.id = cs.pet_id
     LEFT JOIN destination_templates dt ON dt.id = cs.destination_template_id
     LEFT JOIN users cu ON cu.id = cs.custody_holder_user_id
     WHERE ci.status IN ('missing', 'received')
       AND IFNULL(cs.is_cancelled, 0) = 0
       AND cs.archived_at IS NULL AND ${CASE_NOT_HIDDEN_SQL}
       AND cs.current_stage <> 'complete'
       ${scope}
     ORDER BY ci.is_required DESC, ci.sort_order, ci.label
     LIMIT 400`,
    ...params,
  );

  const today = todayVN();
  const week = weekEnd(today);
  const presented = items.map((row) => {
    const due = (row.milestone_due as string | null) || (row.flight_offset_due as string | null) || (row.travel_date as string | null) || null;
    return { ...row, due_date: due, due_bucket: dueBucket(due, today, week) };
  });

  const custody = await all<Record<string, unknown>>(
    c.env.DB,
    `SELECT cs.id AS case_id, cs.case_number, cs.travel_date, cs.current_stage AS stage,
            cs.custody_holder_type, cs.custody_holder_name,
            c.id AS customer_id, c.full_name AS customer_name, c.phone AS customer_phone, c.zalo_id AS customer_zalo_id,
            p.name AS pet_name,
            (CASE WHEN dt.id = 'dst_other' THEN COALESCE((SELECT ap.country FROM airports ap WHERE ap.iata = cs.destination_airport), dt.country_name) ELSE dt.country_name END) AS destination_name,
            cu.full_name AS custody_holder_user_name
     FROM cases cs
     JOIN customers c ON c.id = cs.customer_id
     JOIN pets p ON p.id = cs.pet_id
     LEFT JOIN destination_templates dt ON dt.id = cs.destination_template_id
     LEFT JOIN users cu ON cu.id = cs.custody_holder_user_id
     WHERE IFNULL(cs.is_cancelled, 0) = 0
       AND cs.archived_at IS NULL AND ${CASE_NOT_HIDDEN_SQL}
       AND cs.current_stage <> 'complete'
       ${scope}
     ORDER BY CASE WHEN cs.travel_date IS NULL OR cs.travel_date = '' THEN 1 ELSE 0 END, cs.travel_date, p.name
     LIMIT 200`,
    ...params,
  );

  return c.json({
    ok: true,
    data: redactForViewer({ items: presented, custody, today, week }, user),
  });
});

export { docsInbox };
