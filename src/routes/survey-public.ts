import { Hono } from "hono";
import { first, run } from "../lib/db";
import { newId, nowIso } from "../lib/ids";
import { DEFAULT_COMPANY, DEFAULT_SURVEYS, getSetting, type CompanyProfile, type SurveySettings } from "../lib/settings";
import { sha256Hex } from "./ops";
import { esc, hit, ipKey } from "./portal";

/**
 * Khảo sát công khai cho ba mẹ: /khao-sat/:token
 * - Cần Access Bypass riêng cho đường dẫn /khao-sat/* (giống /tra-cuu/*).
 * - Chỉ lưu hash của token; một lần trả lời; giới hạn tốc độ theo IP.
 */
export const publicSurvey = new Hono<{ Bindings: Env }>();

const WIN = 600;
const MAX_VIEW = 40;
const MAX_MISS = 15;
const MAX_POST = 10;

function headers(h: Headers) {
  h.set("Content-Type", "text/html; charset=utf-8");
  h.set("X-Robots-Tag", "noindex, nofollow, noarchive, nosnippet");
  h.set("Cache-Control", "no-store, private");
  h.set("Referrer-Policy", "no-referrer");
  h.set("X-Content-Type-Options", "nosniff");
  h.set("X-Frame-Options", "DENY");
  h.set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
}

function page(title: string, inner: string, status = 200): Response {
  const html = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${esc(title)} · Petvisa</title>
<style>
*{box-sizing:border-box}body{margin:0;font-family:"Be Vietnam Pro","Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;color:#2b1d12;background:linear-gradient(160deg,#fdf6ee,#f6e7d6);min-height:100vh}
.wrap{max-width:640px;margin:0 auto;padding:24px 16px 48px}
.brand{font-weight:700;font-size:26px;color:#c2410c}.sub{color:#7a6252;font-size:13px;margin-top:2px}
.card{background:rgba(255,255,255,.9);border-radius:18px;padding:22px;margin-top:16px;box-shadow:0 6px 24px rgba(120,60,20,.08)}
h1{font-size:21px;margin:0 0 8px}h2{font-size:15px;margin:18px 0 10px;color:#7c2d12}
.muted{color:#7a6252;font-size:13px;line-height:1.55}
.rate{display:grid;grid-template-columns:repeat(5,1fr);gap:8px}
.rate input,.nps input{position:absolute;opacity:0;width:1px;height:1px}
.rate label{display:flex;flex-direction:column;align-items:center;gap:4px;border:2px solid #eadccd;border-radius:14px;padding:12px 4px;cursor:pointer;background:#fff;font-size:12px;color:#7a6252;text-align:center}
.rate label b{font-size:22px;color:#9a3412}
.rate input:checked+label{border-color:#c2410c;background:#fde7d6}
.rate input:focus-visible+label,.nps input:focus-visible+label{outline:3px solid #f0a46b}
.nps{display:grid;grid-template-columns:repeat(11,1fr);gap:4px}
.nps label{border:2px solid #eadccd;border-radius:10px;padding:8px 0;text-align:center;cursor:pointer;background:#fff;font-weight:700;font-size:14px}
.nps input:checked+label{border-color:#c2410c;background:#fde7d6}
.npsl{display:flex;justify-content:space-between;font-size:11px;color:#7a6252;margin-top:4px}
textarea{width:100%;min-height:110px;border:2px solid #eadccd;border-radius:14px;padding:12px;font:inherit;resize:vertical}
button,.btn{display:inline-block;margin-top:18px;background:#c2410c;color:#fff;border:0;border-radius:999px;padding:13px 24px;font:inherit;font-weight:700;font-size:15px;text-decoration:none;cursor:pointer}
.btn.alt{background:#fff;color:#c2410c;border:2px solid #c2410c}
.err{color:#b91c1c;font-weight:700}
.foot{margin-top:20px;font-size:12px;color:#7a6252;line-height:1.6}
</style></head><body><div class="wrap"><div class="brand">Petvisa</div><div class="sub">Cảm nhận của ba mẹ sau chuyến đi của bé</div>${inner}</div></body></html>`;
  const res = new Response(html, { status });
  headers(res.headers);
  return res;
}

const gone = () =>
  page("Link không còn hiệu lực", `<div class="card"><h1>Link không còn hiệu lực</h1><p class="muted">Link khảo sát này không đúng, đã hết hạn hoặc đã được thay bằng link mới. Ba mẹ vui lòng liên hệ Petvisa nếu muốn gửi góp ý nhé.</p></div>`, 404);

const slow = () => {
  const r = page("Thử lại sau", `<div class="card"><h1>Ba mẹ thử lại sau ít phút nhé</h1><p class="muted">Có quá nhiều lượt truy cập trong thời gian ngắn.</p></div>`, 429);
  r.headers.set("Retry-After", String(WIN));
  return r;
};

type SurveyRow = { id: string; case_id: string; status: string; expires_at: string | null; rating: number | null; pet_name: string };

async function resolve(c: { env: Env; req: { raw: Request; param: (k: string) => string } }, viewMax: number): Promise<SurveyRow | Response> {
  const db = c.env.DB;
  const ip = await ipKey(c.req.raw);
  if (!(await hit(db, `survey:${ip}`, viewMax))) return slow();
  const missKey = `survey-miss:${ip}:${Math.floor(Date.now() / 1000 / WIN)}`;
  const misses = await first<{ count: number }>(db, "SELECT count FROM rate_limits WHERE bucket = ?", missKey);
  if (Number(misses?.count || 0) >= MAX_MISS) return slow();
  const token = c.req.param("token");
  const miss = async () => { await hit(db, `survey-miss:${ip}`, MAX_MISS); return gone(); };
  if (!/^[A-Za-z0-9_-]{40,64}$/.test(token)) return miss();
  const row = await first<SurveyRow>(
    db,
    `SELECT s.id, s.case_id, s.status, s.expires_at, s.rating, p.name AS pet_name
     FROM case_surveys s JOIN cases cs ON cs.id = s.case_id JOIN pets p ON p.id = cs.pet_id WHERE s.token_hash = ?`,
    await sha256Hex(token),
  );
  if (!row || row.status === "cancelled" || (row.expires_at && row.expires_at < nowIso())) return miss();
  return row;
}

function thanks(s: SurveyRow, cfg: SurveySettings, company: CompanyProfile, token: string): Response {
  const rating = Number(s.rating || 0);
  const review = cfg.google_review_url && rating >= cfg.min_rating_for_review;
  const inner = `<div class="card"><h1>Petvisa cảm ơn ba mẹ</h1>
<p class="muted">Góp ý của ba mẹ giúp Petvisa chăm sóc các bé tốt hơn ở những chuyến đi sau. Chúc bé ${esc(s.pet_name)} và gia đình mọi điều tốt đẹp ở nơi ở mới.</p>
${review ? `<p class="muted" style="margin-top:14px">Nếu ba mẹ thấy hài lòng, ba mẹ có thể dành một phút để lại đánh giá cho Petvisa trên Google. Việc này giúp nhiều gia đình khác tìm được Petvisa hơn.</p>
<a class="btn" href="/khao-sat/${esc(token)}/google" rel="noopener noreferrer">Để lại đánh giá trên Google</a>` : ""}
</div>
<div class="foot">Cần hỗ trợ thêm, ba mẹ liên hệ Petvisa${company.phone ? ` · ${esc(company.phone)}` : ""}${company.email ? ` · ${esc(company.email)}` : ""}${company.website ? ` · ${esc(company.website)}` : ""}.</div>`;
  return page("Cảm ơn ba mẹ", inner);
}

const RATE_LABELS = ["Chưa hài lòng", "Cần cải thiện", "Bình thường", "Hài lòng", "Rất hài lòng"];

function form(s: SurveyRow, cfg: SurveySettings, error = ""): Response {
  const inner = `<div class="card"><h1>Chuyến đi của bé ${esc(s.pet_name)} thế nào ạ?</h1>
<p class="muted">Petvisa mong nhận được cảm nhận thật của ba mẹ về quá trình làm hồ sơ và chuyến bay của bé. Khảo sát chỉ mất khoảng một phút.</p>
${error ? `<p class="err">${esc(error)}</p>` : ""}
<form method="post" autocomplete="off">
<h2>Ba mẹ hài lòng với Petvisa ở mức nào?</h2>
<div class="rate">${[1, 2, 3, 4, 5].map((n) => `<input type="radio" id="r${n}" name="rating" value="${n}" required><label for="r${n}"><b>${n}</b>${RATE_LABELS[n - 1]}</label>`).join("")}</div>
${cfg.nps_enabled ? `<h2>Ba mẹ có muốn giới thiệu Petvisa cho bạn bè có thú cưng không? (không bắt buộc)</h2>
<div class="nps">${Array.from({ length: 11 }, (_, n) => `<input type="radio" id="n${n}" name="nps" value="${n}"><label for="n${n}">${n}</label>`).join("")}</div>
<div class="npsl"><span>0: chắc chắn không</span><span>10: chắc chắn có</span></div>` : ""}
<h2>Ba mẹ muốn nhắn gì thêm cho Petvisa? (không bắt buộc)</h2>
<textarea name="comment" maxlength="2000" placeholder="Điều ba mẹ thích, hoặc điều Petvisa nên làm tốt hơn"></textarea>
<button type="submit">Gửi cảm nhận</button>
</form></div>
<div class="foot">Câu trả lời chỉ dùng nội bộ để Petvisa cải thiện dịch vụ.</div>`;
  return page(`Khảo sát chuyến đi của bé ${s.pet_name}`, inner, error ? 400 : 200);
}

publicSurvey.get("/", () => gone());

publicSurvey.get("/:token", async (c) => {
  const s = await resolve(c, MAX_VIEW);
  if (s instanceof Response) return s;
  const cfg = await getSetting<SurveySettings>(c.env.DB, "surveys", DEFAULT_SURVEYS);
  await run(c.env.DB, "UPDATE case_surveys SET view_count = view_count + 1, last_viewed_at = ? WHERE id = ?", nowIso(), s.id);
  if (s.status === "responded") {
    const company = await getSetting<CompanyProfile>(c.env.DB, "company_profile", DEFAULT_COMPANY);
    return thanks(s, cfg, company, c.req.param("token"));
  }
  return form(s, cfg);
});

publicSurvey.post("/:token", async (c) => {
  const s = await resolve(c, MAX_POST);
  if (s instanceof Response) return s;
  const cfg = await getSetting<SurveySettings>(c.env.DB, "surveys", DEFAULT_SURVEYS);
  const company = await getSetting<CompanyProfile>(c.env.DB, "company_profile", DEFAULT_COMPANY);
  if (s.status === "responded") return thanks(s, cfg, company, c.req.param("token"));
  const len = Number(c.req.header("content-length") || 0);
  if (len > 20000) return form(s, cfg, "Nội dung quá dài");
  const fd = await c.req.parseBody();
  const rating = Math.round(Number(fd.rating));
  if (!(rating >= 1 && rating <= 5)) return form(s, cfg, "Ba mẹ chọn mức hài lòng từ 1 đến 5 giúp Petvisa nhé");
  let nps: number | null = null;
  if (cfg.nps_enabled && fd.nps !== undefined && fd.nps !== "") {
    const n = Math.round(Number(fd.nps));
    if (n >= 0 && n <= 10) nps = n;
  }
  const comment = typeof fd.comment === "string" && fd.comment.trim() ? fd.comment.trim().slice(0, 2000) : null;
  const now = nowIso();
  const res = await run(
    c.env.DB,
    "UPDATE case_surveys SET status = 'responded', rating = ?, nps = ?, comment = ?, responded_at = ?, updated_at = ? WHERE id = ? AND status <> 'responded'",
    rating, nps, comment, now, now, s.id,
  );
  if ((res.meta?.changes ?? 0) > 0) {
    await run(
      c.env.DB,
      `INSERT INTO activity_logs (id, actor_user_id, action, entity_type, entity_id, case_id, summary, after_json, created_at)
       VALUES (?, NULL, 'respond', 'case_survey', ?, ?, ?, ?, ?)`,
      newId("aud"), s.id, s.case_id, `Ba mẹ trả lời khảo sát: ${rating}/5${nps != null ? `, giới thiệu ${nps}/10` : ""}`, JSON.stringify({ rating, nps, has_comment: Boolean(comment) }), now,
    );
  }
  return thanks({ ...s, status: "responded", rating }, cfg, company, c.req.param("token"));
});

/** Ghi nhận ba mẹ bấm nút đánh giá rồi chuyển sang trang Google (chỉ khi đã trả lời và đủ điểm). */
publicSurvey.get("/:token/google", async (c) => {
  const s = await resolve(c, MAX_VIEW);
  if (s instanceof Response) return s;
  const cfg = await getSetting<SurveySettings>(c.env.DB, "surveys", DEFAULT_SURVEYS);
  if (s.status !== "responded" || !cfg.google_review_url || Number(s.rating || 0) < cfg.min_rating_for_review) return gone();
  await run(c.env.DB, "UPDATE case_surveys SET review_link_clicked_at = COALESCE(review_link_clicked_at, ?) WHERE id = ?", nowIso(), s.id);
  const res = new Response(null, { status: 302, headers: { Location: cfg.google_review_url } });
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("Referrer-Policy", "no-referrer");
  res.headers.set("X-Robots-Tag", "noindex, nofollow");
  return res;
});
