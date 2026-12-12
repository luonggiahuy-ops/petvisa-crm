import { casePets } from "./routes/case-pets";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { all } from "./lib/db";
import { nowIso } from "./lib/ids";
import type { AppUser } from "./lib/types";
import { accessAuth } from "./middleware/auth";
import { customers } from "./routes/customers";
import { pets } from "./routes/pets";
import { cases } from "./routes/cases";
import { documents } from "./routes/documents";
import { reports } from "./routes/reports";
import { airports } from "./routes/airports";
import { myWork } from "./routes/my-work";
import { todos } from "./routes/todos";
import { calls } from "./routes/calls";
import { chat } from "./routes/chat";
import { partners } from "./routes/partners";
import { notes } from "./routes/notes";
import { today } from "./routes/today";
import { clinicCk, commissionRules, commissions, compensationPolicy } from "./routes/commissions";
import { importer } from "./routes/import";
import { tickets } from "./routes/tickets";
import { dashboard, schedule } from "./routes/dashboard";
import { attachments } from "./routes/attachments";
import { admin, destinationsAdmin, fx, users } from "./routes/admin";
import { tally, tallyWebhook } from "./routes/tally";
import { signup, signupAdmin } from "./routes/signup";
import { archiveCases, archiveCustomers } from "./routes/archive";
import { caseHidden } from "./routes/case-hidden";
import { caseChecklist, checklistAdmin, rulesAdmin } from "./routes/rules";
import { docTemplatesAdmin } from "./routes/doc-templates";
import { caseFlights, casePortal, notifications } from "./routes/ops";
import { push } from "./routes/push";
import { caseQuotes, templatesAdmin } from "./routes/quotes";
import { publicPortal } from "./routes/portal";
import { runReminders } from "./lib/reminders";
import { caseCosts, finance, paymentRequests } from "./routes/finance";
import { caseSurvey, surveysAdmin } from "./routes/surveys";
import { publicSurvey } from "./routes/survey-public";
import { search } from "./routes/search";
import { customerPassports } from "./routes/passports";
import { docsInbox } from "./routes/docs-inbox";
import { backups } from "./routes/backups";
import { activity } from "./routes/activity";
import { backupTick } from "./lib/backup";
import { caseOneDrive } from "./routes/onedrive";

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };

const app = new Hono<AppEnv>();

app.use("*", async (c, next) => {
  try {
    await c.env.DB.prepare("PRAGMA foreign_keys = ON").run();
  } catch {
    // D1 có thể bỏ qua PRAGMA; schema vẫn khai báo khóa ngoại.
  }
  await next();
});

app.use(
  "/api/*",
  cors({
    origin: (origin) => origin || "*",
    allowMethods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
    allowHeaders: [
      "Content-Type",
      "X-Dev-Email",
      "Cf-Access-Jwt-Assertion",
      "Authorization",
    ],
    credentials: true,
  }),
);

app.get("/health", (c) => c.json({ ok: true, service: "petvisa-crm", time: nowIso() }));

// Webhook Tally: ngoài Access JWT, tự xác minh chữ ký Tally-Signature.
app.route("/api/integrations/tally", tallyWebhook);

// Trang tra cứu công khai cho ba mẹ (cần Access Bypass cho /tra-cuu/*; token riêng từng hồ sơ, có giới hạn tốc độ).
app.route("/tra-cuu", publicPortal);
// Khảo sát công khai cho ba mẹ (cần Access Bypass cho /khao-sat/*).
app.route("/khao-sat", publicSurvey);

// v1.62: khi service worker chưa chạy, POST chia sẻ tệp vẫn quay về app (tệp không giữ được, nhân viên chia sẻ lại)
app.post("/share-target", (c) => c.redirect("/#share-again", 303));

app.use("/api/*", accessAuth);

app.get("/api/me", (c) => {
  return c.json({
    ok: true,
    data: {
      user: c.get("user"),
      dev_bypass: (c.env.DEV_BYPASS_AUTH || "").toLowerCase() === "true",
    },
  });
});

app.route("/api/customers", archiveCustomers);
app.route("/api/customers", customers);
app.route("/api/customers", customerPassports);
app.route("/api/pets", pets);
app.route("/api/cases", archiveCases);
app.route("/api/cases", caseHidden);
app.route("/api/cases", casePets);
app.route("/api/cases", cases);
app.route("/api/documents", documents);
app.route("/api/reports", reports);
app.route("/api/commissions", commissions);
app.route("/api/commission-rules", commissionRules);
app.route("/api/compensation-policy", compensationPolicy);
app.route("/api/clinic-ck", clinicCk);
app.route("/api/import", importer);
app.route("/api/tickets", tickets);
app.route("/api/dashboard", dashboard);
app.route("/api/schedule", schedule);
app.route("/api/attachments", attachments);
app.route("/api/admin", admin);
app.route("/api/signup", signup);
app.route("/api/signup-requests", signupAdmin);
app.route("/api/users", users);
app.route("/api/fx-rates", fx);
app.route("/api/destinations", destinationsAdmin);
app.route("/api/tally", tally);
app.route("/api/cases", caseChecklist);
app.route("/api/cases", caseFlights);
app.route("/api/cases", casePortal);
app.route("/api/cases", caseQuotes);
app.route("/api/destination-rules", rulesAdmin);
app.route("/api/checklist-templates", checklistAdmin);
app.route("/api/doc-templates", docTemplatesAdmin);
app.route("/api/airports", airports);
app.route("/api/my-work", myWork);
app.route("/api/todos", todos);
app.route("/api/calls", calls);
app.route("/api/chat", chat);
app.route("/api/partners", partners);
app.route("/api/notes", notes);
app.route("/api/today", today);
app.route("/api/templates", templatesAdmin);
app.route("/api/notifications", notifications);
app.route("/api/push", push);
app.route("/api/cases", caseCosts);
app.route("/api/cases", caseSurvey);
app.route("/api/cases", caseOneDrive);
app.route("/api/payment-requests", paymentRequests);
app.route("/api/finance", finance);
app.route("/api/surveys", surveysAdmin);
app.route("/api/search", search);
app.route("/api/docs", docsInbox);
app.route("/api/backups", backups);
app.route("/api/activity", activity);

/** Danh sách nhân viên nội bộ đang hoạt động (chọn người phụ trách / người giữ hồ sơ). */
app.get("/api/staff", async (c) => {
  const user = c.get("user");
  if (user.role === "viewer" && user.user_kind === "partner") {
    return c.json({ ok: false, error: "Không có quyền" }, 403);
  }
  const rows = await all(
    c.env.DB,
    `SELECT id, full_name AS name, email, role AS base_role,
            CASE WHEN IFNULL(is_accountant, 0) = 1 THEN 'accountant' ELSE role END AS role
     FROM users
     WHERE is_active = 1 AND IFNULL(user_kind, 'internal') = 'internal' AND role <> 'viewer' OR (is_active = 1 AND IFNULL(is_accountant,0) = 1)
     ORDER BY full_name`,
  );
  return c.json({ ok: true, data: rows });
});


app.get("/api/partners", async (c) => {
  const role = c.get("user").role;
  if (role !== "admin" && role !== "sales") {
    return c.json({ ok: false, error: "Không có quyền xem danh sách đối tác" }, 403);
  }
  const rows = await all(
    c.env.DB,
    `SELECT id, email, full_name AS name, role, partner_org, user_kind
     FROM users
     WHERE role = 'viewer' AND is_active = 1 AND IFNULL(is_accountant, 0) = 0 AND IFNULL(user_kind, 'internal') = 'partner'
     ORDER BY full_name`,
  );
  return c.json({ ok: true, data: rows });
});

app.get("/api/destinations", async (c) => {
  const rows = await all(
    c.env.DB,
    "SELECT * FROM destination_templates WHERE is_active = 1 ORDER BY country_name",
  );
  return c.json({ ok: true, data: rows });
});

app.get("/api/document-types", (c) => {
  const rows = [
    { id: "microchip_cert", name_vi: "Giấy microchip" },
    { id: "rabies_vaccine", name_vi: "Giấy tiêm dại" },
    { id: "titer", name_vi: "Xét nghiệm kháng thể dại" },
    { id: "health_cert", name_vi: "Giấy chứng nhận sức khỏe" },
    { id: "import_permit", name_vi: "Giấy phép nhập cảnh" },
    { id: "quarantine_permit", name_vi: "Giấy cách ly" },
    { id: "cdc_endorsement", name_vi: "Công nhận CDC" },
    { id: "airline_booking", name_vi: "Vé / booking hãng bay" },
    { id: "pet_space_booking", name_vi: "Booking chỗ thú cưng" },
    { id: "owner_id", name_vi: "Giấy tờ chủ nuôi" },
    { id: "other", name_vi: "Khác" },
  ];
  return c.json({ ok: true, data: rows });
});

app.notFound((c) => {
  if (c.req.path.startsWith("/api/")) {
    return c.json({ ok: false, error: "Không tìm thấy API" }, 404);
  }
  return c.json({ ok: false, error: "Không tìm thấy" }, 404);
});

app.onError((err, c) => {
  const status = (err as Error & { status?: number }).status;
  if (status === 401 || status === 403 || status === 400 || status === 404 || status === 409 || status === 413 || status === 415) {
    return c.json({ ok: false, error: err.message }, status);
  }
  console.error(err);
  return c.json({ ok: false, error: err.message || "Lỗi máy chủ" }, 500);
});

const CRON_BACKUP = "*/5 19-20 * * 6";

/**
 * Cron:
 * - 00:30 UTC = 07:30 giờ Việt Nam: nhắc việc hằng ngày (và tạo khảo sát đến hạn).
 * - Thứ bảy 19:00-20:55 UTC = Chủ nhật 02:00-03:55 giờ Việt Nam, mỗi 5 phút: sao lưu D1 vào R2 theo từng phần.
 */
async function scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
  if (event.cron === CRON_BACKUP) {
    ctx.waitUntil(
      backupTick(env).then(
        (r) => console.log("backup", JSON.stringify(r)),
        (err) => console.error("backup failed", err),
      ),
    );
    return;
  }
  ctx.waitUntil(
    runReminders(env, "cron").then(
      (r) => console.log("reminders", JSON.stringify(r)),
      (err) => console.error("reminders failed", err),
    ),
  );
}

export default { fetch: app.fetch, scheduled } satisfies ExportedHandler<Env>;
