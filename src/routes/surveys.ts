import { Hono } from "hono";
import { writeAudit } from "../lib/audit";
import { all, first, run } from "../lib/db";
import { newId, nowIso } from "../lib/ids";
import type { AppUser } from "../lib/types";
import { accrueCommissionsForCase } from "../lib/commissions";
import { MAX_ATTACHMENT_BYTES, allowedFileType, contentDisposition, safeName } from "../lib/files";
import { DEFAULT_SURVEYS, getSetting, putSetting, type SurveySettings } from "../lib/settings";
import { REVIEW_STATUS, SURVEY_STATUS, newSurveyToken, surveyStats } from "../lib/surveys";
import { requirePerm } from "../middleware/rbac";
import { sha256Hex } from "./ops";

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };
const httpErr = (status: number, m: string) => Object.assign(new Error(m), { status });

async function internalCase(db: D1Database, user: AppUser, id: string) {
  if (user.role === "viewer" && user.user_kind === "partner") throw httpErr(403, "Không có quyền");
  const row = await first<Record<string, unknown>>(db, "SELECT id, case_number, current_stage, owner_sales_id, google_review_5star FROM cases WHERE id = ?", id);
  if (!row) throw httpErr(404, "Không tìm thấy hồ sơ");
  return row;
}

const SURVEY_SELECT = `SELECT s.id, s.case_id, s.status, s.trigger, s.token_hint, s.token_created_at, s.expires_at, s.sent_at, s.sent_channel,
       s.view_count, s.last_viewed_at, s.rating, s.nps, s.comment, s.responded_at, s.review_link_clicked_at,
       s.review_status, s.review_stars, s.review_screenshot_name, s.review_claimed_at, s.review_verified_at, s.review_note, s.bonus_type_id,
       s.created_at, s.updated_at,
       su.full_name AS sent_by_name, cu.full_name AS review_claimed_by_name, vu.full_name AS review_verified_by_name
  FROM case_surveys s
  LEFT JOIN users su ON su.id = s.sent_by
  LEFT JOIN users cu ON cu.id = s.review_claimed_by
  LEFT JOIN users vu ON vu.id = s.review_verified_by`;

async function loadSurvey(db: D1Database, caseId: string) {
  return first<Record<string, unknown>>(db, `${SURVEY_SELECT} WHERE s.case_id = ?`, caseId);
}

function cfgPublic(cfg: SurveySettings) {
  return { google_review_configured: Boolean(cfg.google_review_url), min_rating_for_review: cfg.min_rating_for_review, expires_days: cfg.expires_days, trigger: cfg.trigger, days_after_flight: cfg.days_after_flight };
}

export const caseSurvey = new Hono<AppEnv>();

caseSurvey.get("/:id/survey", requirePerm("surveys.view"), async (c) => {
  const id = c.req.param("id");
  await internalCase(c.env.DB, c.get("user"), id);
  const cfg = await getSetting<SurveySettings>(c.env.DB, "surveys", DEFAULT_SURVEYS);
  return c.json({ ok: true, data: await loadSurvey(c.env.DB, id), settings: cfgPublic(cfg), statuses: SURVEY_STATUS, review_statuses: REVIEW_STATUS });
});

caseSurvey.post("/:id/survey", requirePerm("surveys.manage"), async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const cs = await internalCase(c.env.DB, user, id);
  const now = nowIso();
  const ex = await first<{ id: string; status: string }>(c.env.DB, "SELECT id, status FROM case_surveys WHERE case_id = ?", id);
  if (ex && ex.status !== "cancelled") return c.json({ ok: false, error: "Hồ sơ đã có khảo sát" }, 409);
  if (ex) {
    await run(c.env.DB, "UPDATE case_surveys SET status = 'pending', token_hash = NULL, token_hint = NULL, token_created_at = NULL, expires_at = NULL, sent_at = NULL, trigger = 'manual', updated_at = ? WHERE id = ?", now, ex.id);
  } else {
    await run(c.env.DB, "INSERT INTO case_surveys (id, case_id, status, trigger, created_by, created_at, updated_at) VALUES (?, ?, 'pending', 'manual', ?, ?, ?)", newId("srv"), id, user.id, now, now);
  }
  await writeAudit(c.env.DB, { user, action: "create", entityType: "case_survey", entityId: id, caseId: id, summary: `Tạo khảo sát cho ${String(cs.case_number)}`, request: c.req.raw });
  return c.json({ ok: true, data: await loadSurvey(c.env.DB, id) }, 201);
});

/** Tạo (hoặc đổi) link khảo sát. Link chỉ hiện một lần; link cũ hết hiệu lực. */
caseSurvey.post("/:id/survey/link", requirePerm("surveys.manage"), async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const cs = await internalCase(c.env.DB, user, id);
  const s = await first<{ id: string; status: string; token_hash: string | null }>(c.env.DB, "SELECT id, status, token_hash FROM case_surveys WHERE case_id = ?", id);
  if (!s || s.status === "cancelled") return c.json({ ok: false, error: "Chưa có khảo sát cho hồ sơ này" }, 404);
  if (s.status === "responded") return c.json({ ok: false, error: "Ba mẹ đã trả lời khảo sát" }, 409);
  const cfg = await getSetting<SurveySettings>(c.env.DB, "surveys", DEFAULT_SURVEYS);
  const days = Math.min(365, Math.max(1, Math.round(Number(cfg.expires_days) || 60)));
  const token = newSurveyToken();
  const now = nowIso();
  const expires = new Date(Date.now() + days * 86400e3).toISOString().replace(/\.\d{3}Z$/, "Z");
  await run(c.env.DB, "UPDATE case_surveys SET token_hash = ?, token_hint = ?, token_created_at = ?, expires_at = ?, updated_at = ? WHERE id = ?",
    await sha256Hex(token), token.slice(-4), now, expires, now, s.id);
  await writeAudit(c.env.DB, { user, action: "link", entityType: "case_survey", entityId: s.id, caseId: id, summary: `Tạo link khảo sát cho ${String(cs.case_number)}${s.token_hash ? " (thay link cũ)" : ""}`, after: { hint: token.slice(-4), expires_at: expires }, request: c.req.raw });
  const origin = new URL(c.req.url).origin;
  return c.json({ ok: true, data: { url: `${origin}/khao-sat/${token}`, token, expires_at: expires, replaced: Boolean(s.token_hash) } }, 201);
});

caseSurvey.post("/:id/survey/sent", requirePerm("surveys.manage"), async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  await internalCase(c.env.DB, user, id);
  const body = await c.req.json<{ channel?: string }>().catch(() => ({} as { channel?: string }));
  const channel = ["zalo", "email", "sms", "facebook", "other"].includes(String(body.channel)) ? String(body.channel) : "other";
  const s = await first<{ id: string; status: string; token_hash: string | null }>(c.env.DB, "SELECT id, status, token_hash FROM case_surveys WHERE case_id = ?", id);
  if (!s || s.status === "cancelled") return c.json({ ok: false, error: "Chưa có khảo sát" }, 404);
  if (!s.token_hash) return c.json({ ok: false, error: "Tạo link trước khi đánh dấu đã gửi" }, 409);
  if (s.status === "responded") return c.json({ ok: false, error: "Ba mẹ đã trả lời" }, 409);
  const now = nowIso();
  await run(c.env.DB, "UPDATE case_surveys SET status = 'sent', sent_at = ?, sent_by = ?, sent_channel = ?, updated_at = ? WHERE id = ?", now, user.id, channel, now, s.id);
  await writeAudit(c.env.DB, { user, action: "sent", entityType: "case_survey", entityId: s.id, caseId: id, summary: `Đã gửi khảo sát qua ${channel}`, request: c.req.raw });
  return c.json({ ok: true, data: await loadSurvey(c.env.DB, id) });
});

caseSurvey.post("/:id/survey/cancel", requirePerm("surveys.manage"), async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  await internalCase(c.env.DB, user, id);
  const s = await first<{ id: string; status: string }>(c.env.DB, "SELECT id, status FROM case_surveys WHERE case_id = ?", id);
  if (!s || s.status === "cancelled") return c.json({ ok: false, error: "Chưa có khảo sát" }, 404);
  if (s.status === "responded") return c.json({ ok: false, error: "Ba mẹ đã trả lời, không hủy được" }, 409);
  const now = nowIso();
  await run(c.env.DB, "UPDATE case_surveys SET status = 'cancelled', token_hash = NULL, updated_at = ? WHERE id = ?", now, s.id);
  await writeAudit(c.env.DB, { user, action: "cancel", entityType: "case_survey", entityId: s.id, caseId: id, summary: "Hủy khảo sát (không gửi cho hồ sơ này)", request: c.req.raw });
  return c.json({ ok: true, data: { status: "cancelled" } });
});

/** Nhân viên báo ba mẹ đã để lại đánh giá Google (kèm ảnh chụp màn hình). */
caseSurvey.post("/:id/survey/review", requirePerm("surveys.manage"), async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  await internalCase(c.env.DB, user, id);
  const s = await first<{ id: string; status: string; review_status: string }>(c.env.DB, "SELECT id, status, review_status FROM case_surveys WHERE case_id = ?", id);
  if (!s || s.status === "cancelled") return c.json({ ok: false, error: "Chưa có khảo sát" }, 404);
  if (s.review_status === "verified") return c.json({ ok: false, error: "Đánh giá đã được xác minh" }, 409);
  const form = await c.req.formData();
  const stars = Math.round(Number(form.get("stars")));
  if (!(stars >= 1 && stars <= 5)) return c.json({ ok: false, error: "Số sao từ 1 đến 5" }, 400);
  const f = form.get("screenshot");
  if (!(f instanceof File) || f.size === 0) return c.json({ ok: false, error: "Cần ảnh chụp màn hình đánh giá" }, 400);
  if (f.size > MAX_ATTACHMENT_BYTES) return c.json({ ok: false, error: "Tệp vượt quá 25 MB" }, 413);
  const mime = allowedFileType(f.name, f.type);
  if (!mime || !(mime.startsWith("image/") || mime === "application/pdf")) return c.json({ ok: false, error: "Ảnh chụp dạng JPG, PNG, HEIC hoặc PDF" }, 415);
  const key = `surveys/${id}/${newId("rvw")}-${safeName(f.name)}`;
  await c.env.FILES.put(key, await f.arrayBuffer(), { httpMetadata: { contentType: mime }, customMetadata: { caseId: id, uploadedBy: user.id } });
  const note = form.get("note");
  const now = nowIso();
  await run(
    c.env.DB,
    `UPDATE case_surveys SET review_status = 'claimed', review_stars = ?, review_screenshot_r2_key = ?, review_screenshot_name = ?, review_screenshot_type = ?,
       review_claimed_by = ?, review_claimed_at = ?, review_note = ?, review_verified_by = NULL, review_verified_at = NULL, updated_at = ? WHERE id = ?`,
    stars, key, f.name, mime, user.id, now, typeof note === "string" && note.trim() ? note.trim().slice(0, 500) : null, now, s.id,
  );
  await writeAudit(c.env.DB, { user, action: "review_claim", entityType: "case_survey", entityId: s.id, caseId: id, summary: `Báo ba mẹ đã đánh giá Google ${stars} sao (chờ Admin xác minh)`, request: c.req.raw });
  return c.json({ ok: true, data: await loadSurvey(c.env.DB, id) }, 201);
});

caseSurvey.get("/:id/survey/review/screenshot", requirePerm("surveys.view"), async (c) => {
  const id = c.req.param("id");
  await internalCase(c.env.DB, c.get("user"), id);
  const s = await first<Record<string, string | null>>(c.env.DB, "SELECT review_screenshot_r2_key, review_screenshot_name, review_screenshot_type FROM case_surveys WHERE case_id = ?", id);
  if (!s?.review_screenshot_r2_key) return c.json({ ok: false, error: "Chưa có ảnh" }, 404);
  const obj = await c.env.FILES.get(s.review_screenshot_r2_key);
  if (!obj) return c.json({ ok: false, error: "Không tìm thấy tệp trên R2" }, 404);
  return new Response(obj.body, {
    headers: {
      "Content-Type": s.review_screenshot_type || "application/octet-stream",
      "Content-Disposition": contentDisposition(s.review_screenshot_name || "danh-gia", c.req.query("inline") === "1"),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});

/** Admin xác minh: đạt 5 sao thì bật google_review_5star và tính thưởng theo bonus_types (nếu hồ sơ đã Hoàn tất). */
caseSurvey.post("/:id/survey/review/verify", requirePerm("surveys.verify_review"), async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const cs = await internalCase(c.env.DB, user, id);
  const s = await first<{ id: string; review_status: string; review_stars: number | null }>(c.env.DB, "SELECT id, review_status, review_stars FROM case_surveys WHERE case_id = ?", id);
  if (!s || s.review_status !== "claimed") return c.json({ ok: false, error: "Chưa có đánh giá chờ xác minh" }, 409);
  const body = await c.req.json<{ decision?: string; note?: string }>().catch(() => ({} as { decision?: string; note?: string }));
  const decision = body.decision === "verified" ? "verified" : body.decision === "rejected" ? "rejected" : null;
  if (!decision) return c.json({ ok: false, error: "decision là verified hoặc rejected" }, 400);
  const now = nowIso();
  const bonus = await first<{ id: string; is_active: number; amount_vnd: number | null }>(c.env.DB, "SELECT id, is_active, amount_vnd FROM bonus_types WHERE code = 'google_review_5star'");
  await run(c.env.DB, "UPDATE case_surveys SET review_status = ?, review_verified_by = ?, review_verified_at = ?, review_note = COALESCE(?, review_note), bonus_type_id = ?, updated_at = ? WHERE id = ?",
    decision, user.id, now, body.note ? String(body.note).slice(0, 500) : null, decision === "verified" && bonus ? bonus.id : null, now, s.id);
  let bonusResult: Record<string, unknown> = { applied: false };
  if (decision === "verified" && Number(s.review_stars) === 5) {
    await run(c.env.DB, "UPDATE cases SET google_review_5star = 1, google_review_bonus_user_id = COALESCE(google_review_bonus_user_id, owner_sales_id), updated_at = ? WHERE id = ?", now, id);
    let created = 0;
    if (cs.current_stage === "complete") created = await accrueCommissionsForCase(c.env.DB, id, user, c.req.raw);
    bonusResult = {
      applied: true,
      bonus_active: Boolean(bonus && Number(bonus.is_active) === 1),
      bonus_amount_vnd: bonus?.amount_vnd ?? null,
      commissions_created: created,
      note: cs.current_stage === "complete" ? "Đã tính lại HH/CK của hồ sơ" : "Thưởng sẽ được tính khi hồ sơ Hoàn tất",
    };
  } else if (decision === "verified") {
    bonusResult = { applied: false, note: "Đánh giá dưới 5 sao: không tính thưởng 5 sao" };
  }
  await writeAudit(c.env.DB, {
    user, action: "review_verify", entityType: "case_survey", entityId: s.id, caseId: id,
    summary: `${decision === "verified" ? "Xác minh" : "Không xác minh"} đánh giá Google ${s.review_stars ?? "?"} sao của ${String(cs.case_number)}`,
    after: { decision, ...bonusResult }, request: c.req.raw,
  });
  return c.json({ ok: true, data: { survey: await loadSurvey(c.env.DB, id), bonus: bonusResult } });
});

/* ------------------------------------------------------------- Danh sách và cài đặt */
export const surveysAdmin = new Hono<AppEnv>();

surveysAdmin.get("/", requirePerm("surveys.view"), async (c) => {
  const user = c.get("user");
  if (user.role === "viewer" && user.user_kind === "partner") return c.json({ ok: false, error: "Không có quyền" }, 403);
  const q = c.req.query();
  const clauses = ["1 = 1"];
  const params: unknown[] = [];
  if (q.status && SURVEY_STATUS[q.status]) clauses.push("s.status = ?"), params.push(q.status);
  if (q.review && REVIEW_STATUS[q.review]) clauses.push("s.review_status = ?"), params.push(q.review);
  const rows = await all(
    c.env.DB,
    `SELECT s.id, s.case_id, s.status, s.trigger, s.sent_at, s.sent_channel, s.rating, s.nps, s.comment, s.responded_at, s.review_status, s.review_stars,
            s.review_claimed_at, s.review_link_clicked_at, s.created_at, cs.case_number, cs.travel_date, p.name AS pet_name, cu.full_name AS customer_name,
            su.full_name AS sales_name
     FROM case_surveys s JOIN cases cs ON cs.id = s.case_id JOIN pets p ON p.id = cs.pet_id JOIN customers cu ON cu.id = cs.customer_id
     LEFT JOIN users su ON su.id = cs.owner_sales_id
     WHERE ${clauses.join(" AND ")} ORDER BY COALESCE(s.responded_at, s.created_at) DESC LIMIT 300`,
    ...params,
  );
  return c.json({ ok: true, data: rows, stats: await surveyStats(c.env.DB), statuses: SURVEY_STATUS, review_statuses: REVIEW_STATUS });
});

surveysAdmin.get("/settings", requirePerm("surveys.view"), async (c) => {
  return c.json({ ok: true, data: await getSetting<SurveySettings>(c.env.DB, "surveys", DEFAULT_SURVEYS) });
});

surveysAdmin.put("/settings", requirePerm("settings.manage"), async (c) => {
  const user = c.get("user");
  const cur = await getSetting<SurveySettings>(c.env.DB, "surveys", DEFAULT_SURVEYS);
  const body = await c.req.json<Partial<SurveySettings>>().catch(() => ({} as Partial<SurveySettings>));
  const next: SurveySettings = { ...cur };
  if ("enabled" in body) next.enabled = Boolean(body.enabled);
  if ("nps_enabled" in body) next.nps_enabled = Boolean(body.nps_enabled);
  if (body.trigger) {
    if (!["complete", "after_flight", "both"].includes(body.trigger)) return c.json({ ok: false, error: "Thời điểm tạo khảo sát không hợp lệ" }, 400);
    next.trigger = body.trigger;
  }
  const num = (k: "days_after_flight" | "min_rating_for_review" | "expires_days" | "remind_after_days", lo: number, hi: number) => {
    if (!(k in body)) return;
    const n = Math.round(Number(body[k]));
    if (!Number.isFinite(n) || n < lo || n > hi) throw httpErr(400, `${k} phải từ ${lo} đến ${hi}`);
    next[k] = n;
  };
  num("days_after_flight", 0, 60);
  num("min_rating_for_review", 1, 5);
  num("expires_days", 1, 365);
  num("remind_after_days", 0, 30);
  if ("google_review_url" in body) {
    const u = String(body.google_review_url || "").trim();
    if (u) {
      let parsed: URL;
      try { parsed = new URL(u); } catch { return c.json({ ok: false, error: "Link Google không hợp lệ" }, 400); }
      if (parsed.protocol !== "https:") return c.json({ ok: false, error: "Link Google phải bắt đầu bằng https://" }, 400);
      if (!/(^|\.)(google\.[a-z.]+|g\.page|goo\.gl|maps\.app\.goo\.gl)$/i.test(parsed.hostname)) return c.json({ ok: false, error: "Link phải thuộc Google (google.com, g.page, maps.app.goo.gl)" }, 400);
      next.google_review_url = parsed.toString();
    } else next.google_review_url = "";
  }
  await putSetting(c.env.DB, "surveys", next, user.id);
  await writeAudit(c.env.DB, { user, action: "update", entityType: "settings", entityId: "surveys", summary: "Cập nhật cài đặt khảo sát", before: cur, after: next, request: c.req.raw });
  return c.json({ ok: true, data: next });
});
