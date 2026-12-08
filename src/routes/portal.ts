import { Hono } from "hono";
import { all, first, run } from "../lib/db";
import { nowIso } from "../lib/ids";
import { MILESTONE_LABELS } from "../lib/tracking";
import { vnDate } from "../lib/dates";
import { fmtMoney } from "../lib/pdf";
import { DEFAULT_COMPANY, getSetting, todayVN, type CompanyProfile } from "../lib/settings";
import { sha256Hex } from "./ops";
import { getHidden } from "../lib/case-hidden";

/* Trang tra cứu công khai (/tra-cuu) không được hiện hộ chiếu hay vé máy bay (PNR, số vé, giá vé, tệp vé).
 **
 * Trang tra cứu công khai cho ba mẹ: /tra-cuu/:token
 * - Không qua Cloudflare Access (cần policy Bypass riêng cho đường dẫn /tra-cuu/*, xem tài liệu).
 * - Chỉ lưu hash của token; link bị thu hồi / hết hạn trả 404.
 * - Không hiển thị tên nhân viên, ghi chú nội bộ; tiền chỉ hiện khi link bật show_money.
 */
export const publicPortal = new Hono<{ Bindings: Env }>();

const RATE_WINDOW_SEC = 600;
const RATE_MAX = 60; // lượt xem / 10 phút / IP
const RATE_MAX_MISS = 15; // lượt đoán sai / 10 phút / IP

const STAGES = ["lead", "consult_quote", "deposit", "documents", "operation", "flight", "complete"];
const STAGE_FRIENDLY: Record<string, { title: string; text: string }> = {
  lead: { title: "Tiếp nhận thông tin", text: "Petvisa đã nhận thông tin của ba mẹ và bé, nhân viên sẽ liên hệ tư vấn sớm." },
  consult_quote: { title: "Tư vấn và báo giá", text: "Petvisa đang tư vấn lộ trình và gửi báo giá cho ba mẹ." },
  deposit: { title: "Xác nhận đặt cọc", text: "Petvisa đang chờ ba mẹ xác nhận đặt cọc để bắt đầu làm hồ sơ cho bé." },
  documents: { title: "Làm hồ sơ cho bé", text: "Petvisa đang chuẩn bị giấy tờ, tiêm phòng và xét nghiệm theo yêu cầu của nước đến." },
  operation: { title: "Chuẩn bị chuyến bay", text: "Hồ sơ của bé đang được hoàn thiện, Petvisa đang sắp xếp chỗ bay và lịch trình." },
  flight: { title: "Bé sắp bay", text: "Bé đã sẵn sàng cho chuyến bay. Petvisa sẽ cập nhật cho ba mẹ trong ngày bay." },
  complete: { title: "Hoàn tất", text: "Bé đã đến nơi. Cảm ơn ba mẹ đã tin chọn Petvisa." },
};
const STAGE_SHORT: Record<string, string> = {
  lead: "Tiếp nhận", consult_quote: "Báo giá", deposit: "Đặt cọc", documents: "Hồ sơ", operation: "Chuẩn bị bay", flight: "Bay", complete: "Hoàn tất",
};
const DEPOSIT_VI: Record<string, string> = { none: "Chưa đặt cọc", deposited: "Đã đặt cọc", paid_full: "Đã thanh toán đủ" };

export function esc(s: unknown): string {
  return String(s ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch] as string);
}

function secureHeaders(h: Headers) {
  h.set("Content-Type", "text/html; charset=utf-8");
  h.set("X-Robots-Tag", "noindex, nofollow, noarchive, nosnippet");
  h.set("Cache-Control", "no-store, private");
  h.set("Referrer-Policy", "no-referrer");
  h.set("X-Content-Type-Options", "nosniff");
  h.set("X-Frame-Options", "DENY");
  h.set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
}

function page(title: string, inner: string, status = 200): Response {
  const html = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${esc(title)} · Petvisa</title>
<style>
*{box-sizing:border-box}body{margin:0;font-family:"Be Vietnam Pro","Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;color:#2b1d12;background:linear-gradient(160deg,#fdf6ee,#f6e7d6);min-height:100vh}
.wrap{max-width:720px;margin:0 auto;padding:24px 16px 48px}
.brand{font-weight:700;font-size:26px;color:#c2410c;letter-spacing:.3px}.sub{color:#7a6252;font-size:13px;margin-top:2px}
.card{background:rgba(255,255,255,.88);border-radius:18px;padding:20px;margin-top:16px;box-shadow:0 6px 24px rgba(120,60,20,.08)}
h1{font-size:22px;margin:0 0 6px}h2{font-size:16px;margin:0 0 12px;color:#7c2d12}
.muted{color:#7a6252;font-size:13px}.pill{display:inline-block;background:#fde7d6;color:#9a3412;border-radius:999px;padding:4px 12px;font-weight:700;font-size:13px}
.steps{display:flex;gap:4px;margin:16px 0 6px}.steps div{flex:1;height:8px;border-radius:4px;background:#eadccd}.steps div.on{background:#e8823f}.steps div.cur{background:#c2410c}
.stepl{display:flex;justify-content:space-between;font-size:11px;color:#7a6252}
ul{list-style:none;margin:0;padding:0}li{padding:10px 0;border-top:1px solid #f0e2d3;display:flex;justify-content:space-between;gap:12px}li:first-child{border-top:0}
.done{color:#15803d;font-weight:700}.due{color:#9a3412;font-weight:700;white-space:nowrap}.need b{display:block}.need span{font-size:13px;color:#7a6252}
.kv{display:grid;grid-template-columns:auto 1fr;gap:6px 16px;font-size:14px}.kv b{font-weight:700}
.foot{margin-top:20px;font-size:12px;color:#7a6252;line-height:1.6}
</style></head><body><div class="wrap"><div class="brand">Petvisa</div><div class="sub">Tra cứu tiến độ hồ sơ của bé</div>${inner}</div></body></html>`;
  const res = new Response(html, { status });
  secureHeaders(res.headers);
  return res;
}

export async function hit(db: D1Database, key: string, max: number): Promise<boolean> {
  const win = Math.floor(Date.now() / 1000 / RATE_WINDOW_SEC);
  const bucket = `${key}:${win}`;
  const row = await first<{ count: number }>(
    db,
    `INSERT INTO rate_limits (bucket, count, window_start) VALUES (?, 1, ?)
     ON CONFLICT(bucket) DO UPDATE SET count = count + 1 RETURNING count`,
    bucket, new Date(win * RATE_WINDOW_SEC * 1000).toISOString(),
  );
  if (Math.random() < 0.02) {
    await run(db, "DELETE FROM rate_limits WHERE window_start < ?", new Date(Date.now() - 86400e3).toISOString());
  }
  return Number(row?.count || 0) <= max;
}

export async function ipKey(req: Request): Promise<string> {
  const ip = req.headers.get("CF-Connecting-IP") || req.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() || "local";
  return (await sha256Hex(`pv-portal:${ip}`)).slice(0, 24);
}

const notFound = () =>
  page("Link không còn hiệu lực", `<div class="card"><h1>Link không còn hiệu lực</h1><p class="muted">Link tra cứu này không đúng, đã hết hạn hoặc đã được thay bằng link mới. Ba mẹ vui lòng liên hệ Petvisa để nhận link mới nhé.</p></div>`, 404);

publicPortal.get("/", () => notFound());

publicPortal.get("/:token", async (c) => {
  const db = c.env.DB;
  const ip = await ipKey(c.req.raw);
  if (!(await hit(db, `portal:${ip}`, RATE_MAX))) {
    const r = page("Thử lại sau", `<div class="card"><h1>Ba mẹ thử lại sau ít phút nhé</h1><p class="muted">Có quá nhiều lượt truy cập trong thời gian ngắn.</p></div>`, 429);
    r.headers.set("Retry-After", String(RATE_WINDOW_SEC));
    return r;
  }
  const missKey = `portal-miss:${ip}:${Math.floor(Date.now() / 1000 / RATE_WINDOW_SEC)}`;
  const misses = await first<{ count: number }>(db, "SELECT count FROM rate_limits WHERE bucket = ?", missKey);
  if (Number(misses?.count || 0) >= RATE_MAX_MISS) {
    const r = page("Thử lại sau", `<div class="card"><h1>Ba mẹ thử lại sau ít phút nhé</h1><p class="muted">Có quá nhiều lượt truy cập không hợp lệ.</p></div>`, 429);
    r.headers.set("Retry-After", String(RATE_WINDOW_SEC));
    return r;
  }
  const token = c.req.param("token");
  if (!/^[A-Za-z0-9_-]{40,64}$/.test(token)) {
    await hit(db, `portal-miss:${ip}`, RATE_MAX_MISS);
    return notFound();
  }
  const tok = await first<{ id: string; case_id: string; show_money: number; expires_at: string | null; revoked_at: string | null }>(
    db, "SELECT id, case_id, show_money, expires_at, revoked_at FROM case_portal_tokens WHERE token_hash = ?", await sha256Hex(token),
  );
  if (!tok || tok.revoked_at || (tok.expires_at && tok.expires_at < nowIso())) {
    await hit(db, `portal-miss:${ip}`, RATE_MAX_MISS);
    return notFound();
  }
  const cs = await first<Record<string, unknown>>(
    db,
    `SELECT cs.case_number, cs.current_stage, cs.travel_date, cs.destination_country_code, cs.quote_amount, cs.currency, cs.quote_amount_vnd,
            cs.deposit_amount, cs.deposit_status, p.name AS pet_name, p.species, d.country_name
     FROM cases cs JOIN pets p ON p.id = cs.pet_id LEFT JOIN destination_templates d ON d.id = cs.destination_template_id
     WHERE cs.id = ?`,
    tok.case_id,
  );
  if (!cs) return notFound();
  if (await getHidden(db, tok.case_id)) return notFound();
  await run(db, "UPDATE case_portal_tokens SET view_count = view_count + 1, last_viewed_at = ? WHERE id = ?", nowIso(), tok.id);

  const company = await getSetting<CompanyProfile>(db, "company_profile", DEFAULT_COMPANY);
  const milestones = await all<{ milestone_key: string; label: string; planned_date: string | null; actual_date: string | null }>(
    db,
    `SELECT milestone_key, label, planned_date, actual_date FROM case_milestones WHERE case_id = ?
     ORDER BY CASE WHEN actual_date IS NULL THEN 1 ELSE 0 END, IFNULL(actual_date, IFNULL(planned_date, '9999')), sort_order`,
    tok.case_id,
  );
  const needs = await all<{ label: string; description: string | null }>(
    db,
    `SELECT label, description FROM case_checklist_items WHERE case_id = ? AND customer_provides = 1 AND status = 'missing' ORDER BY sort_order, label`,
    tok.case_id,
  );
  const stage = String(cs.current_stage);
  const idx = STAGES.indexOf(stage);
  const friendly = STAGE_FRIENDLY[stage] || { title: "Đang xử lý", text: "" };
  const today = todayVN();
  const pet = esc(cs.pet_name);
  const mlLabel = (m: { milestone_key: string; label: string }) => (m.milestone_key === "custom" || m.milestone_key === "authority_endorsement" ? m.label : MILESTONE_LABELS[m.milestone_key] || m.label);
  const done = milestones.filter((m) => m.actual_date);
  const upcoming = milestones.filter((m) => !m.actual_date);

  let money = "";
  if (tok.show_money) {
    const cur = String(cs.currency || "VND");
    const rows: string[] = [];
    if (cs.quote_amount != null) {
      rows.push(`<b>Báo giá</b><span>${esc(fmtMoney(Number(cs.quote_amount), cur))}${cur !== "VND" && cs.quote_amount_vnd != null ? ` (khoảng ${esc(fmtMoney(Number(cs.quote_amount_vnd), "VND"))})` : ""}</span>`);
    }
    rows.push(`<b>Thanh toán</b><span>${esc(DEPOSIT_VI[String(cs.deposit_status || "none")] || "")}${cs.deposit_amount ? `: ${esc(fmtMoney(Number(cs.deposit_amount), cur))}` : ""}</span>`);
    money = `<div class="card"><h2>Chi phí</h2><div class="kv">${rows.join("")}</div></div>`;
  }

  const inner = `
<div class="card">
  <span class="pill">${esc(friendly.title)}</span>
  <h1 style="margin-top:12px">Hồ sơ của bé ${pet}</h1>
  <p class="muted" style="margin:0">${esc(friendly.text)}</p>
  <div class="steps">${STAGES.map((_s, i) => `<div class="${i < idx ? "on" : i === idx ? "cur" : ""}"></div>`).join("")}</div>
  <div class="stepl">${STAGES.map((s) => `<span>${esc(STAGE_SHORT[s])}</span>`).join("")}</div>
  <div class="kv" style="margin-top:16px">
    <b>Mã hồ sơ</b><span>${esc(cs.case_number)}</span>
    <b>Điểm đến</b><span>${esc(cs.country_name || cs.destination_country_code)}</span>
    <b>Ngày bay dự kiến</b><span>${cs.travel_date ? esc(vnDate(String(cs.travel_date))) : "Petvisa sẽ thống nhất với ba mẹ"}</span>
  </div>
</div>
${needs.length ? `<div class="card"><h2>Ba mẹ cần gửi cho Petvisa</h2><ul>${needs.map((n) => `<li class="need"><div><b>${esc(n.label)}</b>${n.description ? `<span>${esc(n.description)}</span>` : ""}</div></li>`).join("")}</ul>
<p class="muted" style="margin:10px 0 0">Ba mẹ gửi qua Zalo hoặc email cho Petvisa, nhân viên sẽ cập nhật khi nhận được.</p></div>` : ""}
${upcoming.length ? `<div class="card"><h2>Các bước sắp tới của bé</h2><ul>${upcoming.map((m) => `<li><span>${esc(mlLabel(m))}</span><span class="due">${m.planned_date ? (m.planned_date < today ? "Đang cập nhật" : esc(vnDate(m.planned_date))) : "Sẽ hẹn lịch"}</span></li>`).join("")}</ul></div>` : ""}
${done.length ? `<div class="card"><h2>Bé đã hoàn thành</h2><ul>${done.map((m) => `<li><span>${esc(mlLabel(m))}</span><span class="done">${esc(vnDate(String(m.actual_date)))}</span></li>`).join("")}</ul></div>` : ""}
${money}
<div class="foot">Cập nhật lúc ${esc(new Date(Date.now() + 7 * 3600e3).toISOString().slice(11, 16))} ngày ${esc(vnDate(today))} (giờ Việt Nam). Lịch trình có thể thay đổi theo kết quả xét nghiệm, quy định của nước đến và chỗ trống của hãng bay.<br>
Cần hỗ trợ, ba mẹ liên hệ Petvisa${company.phone ? ` · ${esc(company.phone)}` : ""}${company.email ? ` · ${esc(company.email)}` : ""}${company.website ? ` · ${esc(company.website)}` : ""}.<br>
Vui lòng không chia sẻ link này cho người khác.</div>`;
  return page(`Hồ sơ của bé ${String(cs.pet_name)}`, inner);
});
