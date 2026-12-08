import { Hono } from "hono";
import { writeAudit } from "../lib/audit";
import { all, first, run } from "../lib/db";
import { newId, nowIso } from "../lib/ids";
import type { AppUser } from "../lib/types";
import { hasPerm } from "../lib/permissions";
import { requireRate } from "../lib/fx";
import { isDate, vnDate, vnDay } from "../lib/dates";
import { MAX_ATTACHMENT_BYTES, allowedFileType, contentDisposition, safeName } from "../lib/files";
import { renderPaymentRequestPdf, fmtMoney } from "../lib/pdf";
import { DEFAULT_COMPANY, getSetting, todayVN, type CompanyProfile } from "../lib/settings";
import { COST_CATEGORIES, COST_STATUSES, PAID_BY, SOURCE_LABELS, casePnl, casesReport, csv, financeReport, monthRange } from "../lib/finance";
import { requirePerm } from "../middleware/rbac";

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };

const httpErr = (status: number, m: string) => Object.assign(new Error(m), { status });

async function internalCase(db: D1Database, user: AppUser, id: string): Promise<Record<string, unknown>> {
  if (user.role === "viewer" && user.user_kind === "partner") throw httpErr(403, "Không có quyền");
  const row = await first<Record<string, unknown>>(db, "SELECT id, case_number, currency FROM cases WHERE id = ?", id);
  if (!row) throw httpErr(404, "Không tìm thấy hồ sơ");
  return row;
}

const COST_SELECT = `SELECT k.*, cu.full_name AS created_by_name, au.full_name AS advance_user_name, ap.full_name AS approved_by_name,
       pr.request_number, pr.status AS request_status
  FROM case_costs k
  LEFT JOIN users cu ON cu.id = k.created_by
  LEFT JOIN users au ON au.id = k.advance_user_id
  LEFT JOIN users ap ON ap.id = k.approved_by
  LEFT JOIN payment_requests pr ON pr.id = k.payment_request_id`;

function publicCost(row: Record<string, unknown>) {
  const { receipt_r2_key, ...rest } = row;
  return { ...rest, has_receipt: Boolean(receipt_r2_key) };
}

type CostInput = {
  category?: string; description?: string; vendor?: string; amount?: number | string; currency?: string; cost_date?: string;
  paid_by?: string; advance_user_id?: string | null; notes?: string;
};

async function cleanCost(db: D1Database, body: CostInput, existing?: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  const pick = <K extends keyof CostInput>(k: K) => (k in body ? body[k] : existing ? existing[k] : undefined);
  const category = String(pick("category") ?? "");
  if (!COST_CATEGORIES[category]) throw httpErr(400, "Loại chi phí không hợp lệ");
  out.category = category;
  const amount = Number(pick("amount"));
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e11) throw httpErr(400, "Số tiền phải lớn hơn 0");
  out.amount = Math.round(amount * 100) / 100;
  const currency = String(pick("currency") || "VND").toUpperCase();
  if (!["VND", "USD", "EUR"].includes(currency)) throw httpErr(400, "Tiền tệ chỉ nhận VND, USD, EUR");
  out.currency = currency;
  if (currency === "VND") out.amount = Math.round(Number(out.amount));
  const costDate = String(pick("cost_date") || todayVN());
  if (!isDate(costDate)) throw httpErr(400, "Ngày chi phí dạng YYYY-MM-DD");
  out.cost_date = costDate;
  const paidBy = String(pick("paid_by") || "company");
  if (!PAID_BY[paidBy]) throw httpErr(400, "Người trả không hợp lệ");
  out.paid_by = paidBy;
  let adv = pick("advance_user_id");
  adv = adv ? String(adv) : null;
  if (paidBy === "staff_advance") {
    if (!adv) throw httpErr(400, "Chọn nhân viên tạm ứng");
    const u = await first(db, "SELECT id FROM users WHERE id = ? AND is_active = 1", adv);
    if (!u) throw httpErr(400, "Nhân viên tạm ứng không hợp lệ");
  } else adv = null;
  out.advance_user_id = adv;
  for (const k of ["description", "vendor", "notes"] as const) {
    const v = pick(k);
    out[k] = v == null || String(v).trim() === "" ? null : String(v).trim().slice(0, k === "notes" ? 1000 : 300);
  }
  const rate = await requireRate(db, currency, costDate);
  out.fx_rate = currency === "VND" ? null : rate;
  out.amount_vnd = Math.round(Number(out.amount) * rate);
  return out;
}

async function putReceipt(env: Env, user: AppUser, caseId: string, costId: string, file: File) {
  if (file.size > MAX_ATTACHMENT_BYTES) throw httpErr(413, "Tệp vượt quá 25 MB");
  const mime = allowedFileType(file.name, file.type);
  if (!mime) throw httpErr(415, "Chỉ nhận PDF, JPG, PNG, HEIC, DOC, DOCX");
  const key = `finance/cases/${caseId}/costs/${costId}/${newId("rcp")}-${safeName(file.name)}`;
  await env.FILES.put(key, await file.arrayBuffer(), {
    httpMetadata: { contentType: mime },
    customMetadata: { costId, originalName: file.name, uploadedBy: user.id },
  });
  return { receipt_r2_key: key, receipt_file_name: file.name, receipt_content_type: mime, receipt_size: file.size };
}

/* ================================================================= Chi phí theo hồ sơ */
export const caseCosts = new Hono<AppEnv>();

caseCosts.get("/:id/costs", requirePerm("costs.view"), async (c) => {
  const id = c.req.param("id");
  await internalCase(c.env.DB, c.get("user"), id);
  const rows = await all<Record<string, unknown>>(c.env.DB, `${COST_SELECT} WHERE k.case_id = ? AND k.deleted_at IS NULL ORDER BY k.cost_date DESC, k.created_at DESC`, id);
  return c.json({
    ok: true,
    data: { costs: rows.map(publicCost), pnl: await casePnl(c.env.DB, id) },
    meta: { categories: COST_CATEGORIES, statuses: COST_STATUSES, paid_by: PAID_BY },
  });
});

caseCosts.post("/:id/costs", requirePerm("costs.edit"), async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const cs = await internalCase(c.env.DB, user, id);
  let body: CostInput = {};
  let file: File | null = null;
  const ct = c.req.header("content-type") || "";
  if (ct.includes("multipart/form-data")) {
    const form = await c.req.formData();
    for (const [k, v] of form.entries()) if (typeof v === "string") (body as Record<string, unknown>)[k] = v;
    const f = form.get("receipt");
    if (f instanceof File && f.size > 0) file = f;
  } else {
    body = await c.req.json<CostInput>().catch(() => ({}));
  }
  const clean = await cleanCost(c.env.DB, body);
  const cid = newId("cst");
  const now = nowIso();
  const receipt = file ? await putReceipt(c.env, user, id, cid, file) : null;
  await run(
    c.env.DB,
    `INSERT INTO case_costs (id, case_id, category, description, vendor, amount, currency, fx_rate, amount_vnd, cost_date, paid_by, advance_user_id,
       status, notes, receipt_r2_key, receipt_file_name, receipt_content_type, receipt_size, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'proposed', ?, ?, ?, ?, ?, ?, ?, ?)`,
    cid, id, clean.category, clean.description, clean.vendor, clean.amount, clean.currency, clean.fx_rate, clean.amount_vnd, clean.cost_date,
    clean.paid_by, clean.advance_user_id, clean.notes, receipt?.receipt_r2_key ?? null, receipt?.receipt_file_name ?? null,
    receipt?.receipt_content_type ?? null, receipt?.receipt_size ?? null, user.id, now, now,
  );
  await writeAudit(c.env.DB, {
    user, action: "create", entityType: "case_cost", entityId: cid, caseId: id,
    summary: `Thêm chi phí ${COST_CATEGORIES[String(clean.category)]} ${fmtMoney(Number(clean.amount), String(clean.currency))} cho ${String(cs.case_number)}`,
    after: { ...clean, receipt: receipt?.receipt_file_name ?? null }, request: c.req.raw,
  });
  const row = await first<Record<string, unknown>>(c.env.DB, `${COST_SELECT} WHERE k.id = ?`, cid);
  return c.json({ ok: true, data: publicCost(row || {}) }, 201);
});

caseCosts.patch("/:id/costs/:cid", requirePerm("costs.edit"), async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  await internalCase(c.env.DB, user, id);
  const cid = c.req.param("cid");
  const ex = await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM case_costs WHERE id = ? AND case_id = ? AND deleted_at IS NULL", cid, id);
  if (!ex) return c.json({ ok: false, error: "Không tìm thấy chi phí" }, 404);
  if (!["proposed", "rejected"].includes(String(ex.status)) || ex.payment_request_id) {
    return c.json({ ok: false, error: "Chỉ sửa được chi phí đang đề nghị, chưa nằm trong phiếu đề nghị" }, 409);
  }
  const body = await c.req.json<CostInput>().catch(() => ({} as CostInput));
  const clean = await cleanCost(c.env.DB, body, ex);
  const now = nowIso();
  await run(
    c.env.DB,
    `UPDATE case_costs SET category = ?, description = ?, vendor = ?, amount = ?, currency = ?, fx_rate = ?, amount_vnd = ?, cost_date = ?,
       paid_by = ?, advance_user_id = ?, notes = ?, status = 'proposed', updated_at = ? WHERE id = ?`,
    clean.category, clean.description, clean.vendor, clean.amount, clean.currency, clean.fx_rate, clean.amount_vnd, clean.cost_date,
    clean.paid_by, clean.advance_user_id, clean.notes, now, cid,
  );
  await writeAudit(c.env.DB, { user, action: "update", entityType: "case_cost", entityId: cid, caseId: id, summary: "Sửa chi phí", before: publicCost(ex), after: clean, request: c.req.raw });
  return c.json({ ok: true, data: publicCost((await first<Record<string, unknown>>(c.env.DB, `${COST_SELECT} WHERE k.id = ?`, cid)) || {}) });
});

/** Kế toán / Admin đổi trạng thái lẻ từng dòng (không qua phiếu). Dòng trong phiếu thì xử lý theo phiếu. */
caseCosts.post("/:id/costs/:cid/status", requirePerm("costs.approve"), async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  await internalCase(c.env.DB, user, id);
  const cid = c.req.param("cid");
  const ex = await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM case_costs WHERE id = ? AND case_id = ? AND deleted_at IS NULL", cid, id);
  if (!ex) return c.json({ ok: false, error: "Không tìm thấy chi phí" }, 404);
  if (ex.payment_request_id) return c.json({ ok: false, error: "Chi phí đang nằm trong phiếu đề nghị, xử lý trên phiếu" }, 409);
  const body = await c.req.json<{ status?: string; paid_reference?: string; note?: string }>().catch(() => ({} as { status?: string; paid_reference?: string; note?: string }));
  const to = String(body.status || "");
  const from = String(ex.status);
  const allowed: Record<string, string[]> = {
    proposed: ["approved", "rejected", "cancelled"],
    approved: [ex.paid_by === "staff_advance" ? "reimbursed" : "paid", "cancelled", ...(ex.paid_by === "customer_direct" ? ["paid"] : [])],
    rejected: ["proposed", "cancelled"],
    paid: [],
    reimbursed: [],
    cancelled: [],
  };
  if (!(allowed[from] || []).includes(to)) return c.json({ ok: false, error: `Không chuyển được từ "${COST_STATUSES[from]}" sang "${COST_STATUSES[to] || to}"` }, 409);
  if (String(ex.created_by) === user.id && user.role !== "admin" && to === "approved") {
    return c.json({ ok: false, error: "Không tự duyệt chi phí do mình tạo (nhờ Admin hoặc kế toán khác)" }, 403);
  }
  const now = nowIso();
  const sets: string[] = ["status = ?", "updated_at = ?"];
  const params: unknown[] = [to, now];
  if (to === "approved") sets.push("approved_by = ?", "approved_at = ?"), params.push(user.id, now);
  if (to === "paid" || to === "reimbursed") sets.push("paid_marked_by = ?", "paid_at = ?", "paid_reference = ?"), params.push(user.id, now, body.paid_reference ? String(body.paid_reference).slice(0, 200) : null);
  await run(c.env.DB, `UPDATE case_costs SET ${sets.join(", ")} WHERE id = ?`, ...params, cid);
  await writeAudit(c.env.DB, { user, action: "status", entityType: "case_cost", entityId: cid, caseId: id, summary: `Chi phí: ${COST_STATUSES[from]} → ${COST_STATUSES[to]}${body.note ? ` (${String(body.note).slice(0, 200)})` : ""}`, before: { status: from }, after: { status: to }, request: c.req.raw });
  return c.json({ ok: true, data: { id: cid, status: to } });
});

caseCosts.delete("/:id/costs/:cid", requirePerm("costs.edit"), async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  await internalCase(c.env.DB, user, id);
  const cid = c.req.param("cid");
  const ex = await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM case_costs WHERE id = ? AND case_id = ? AND deleted_at IS NULL", cid, id);
  if (!ex) return c.json({ ok: false, error: "Không tìm thấy chi phí" }, 404);
  if (!["proposed", "rejected", "cancelled"].includes(String(ex.status)) || ex.payment_request_id) {
    return c.json({ ok: false, error: "Chỉ xóa được chi phí chưa duyệt, chưa nằm trong phiếu đề nghị" }, 409);
  }
  if (String(ex.created_by) !== user.id && !hasPerm(user, "costs.approve")) return c.json({ ok: false, error: "Chỉ người tạo hoặc kế toán được xóa" }, 403);
  const now = nowIso();
  await run(c.env.DB, "UPDATE case_costs SET deleted_at = ?, deleted_by = ?, updated_at = ? WHERE id = ?", now, user.id, now, cid);
  await writeAudit(c.env.DB, { user, action: "delete", entityType: "case_cost", entityId: cid, caseId: id, summary: "Xóa chi phí (xóa mềm)", before: publicCost(ex), request: c.req.raw });
  return c.json({ ok: true, data: { id: cid, deleted_at: now } });
});

caseCosts.post("/:id/costs/:cid/receipt", requirePerm("costs.edit"), async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  await internalCase(c.env.DB, user, id);
  const cid = c.req.param("cid");
  const ex = await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM case_costs WHERE id = ? AND case_id = ? AND deleted_at IS NULL", cid, id);
  if (!ex) return c.json({ ok: false, error: "Không tìm thấy chi phí" }, 404);
  const form = await c.req.formData();
  const f = form.get("receipt");
  if (!(f instanceof File) || f.size === 0) return c.json({ ok: false, error: "Thiếu tệp chứng từ" }, 400);
  const rc = await putReceipt(c.env, user, id, cid, f);
  await run(c.env.DB, "UPDATE case_costs SET receipt_r2_key = ?, receipt_file_name = ?, receipt_content_type = ?, receipt_size = ?, updated_at = ? WHERE id = ?",
    rc.receipt_r2_key, rc.receipt_file_name, rc.receipt_content_type, rc.receipt_size, nowIso(), cid);
  await writeAudit(c.env.DB, { user, action: "upload", entityType: "case_cost", entityId: cid, caseId: id, summary: `Tải chứng từ ${f.name}`, request: c.req.raw });
  return c.json({ ok: true, data: { id: cid, receipt_file_name: f.name } }, 201);
});

caseCosts.get("/:id/costs/:cid/receipt", requirePerm("costs.view"), async (c) => {
  const id = c.req.param("id");
  await internalCase(c.env.DB, c.get("user"), id);
  const ex = await first<Record<string, string | null>>(c.env.DB, "SELECT receipt_r2_key, receipt_file_name, receipt_content_type FROM case_costs WHERE id = ? AND case_id = ?", c.req.param("cid"), id);
  if (!ex?.receipt_r2_key) return c.json({ ok: false, error: "Chưa có chứng từ" }, 404);
  const obj = await c.env.FILES.get(ex.receipt_r2_key);
  if (!obj) return c.json({ ok: false, error: "Không tìm thấy tệp trên R2" }, 404);
  const h = new Headers();
  h.set("Content-Type", ex.receipt_content_type || "application/octet-stream");
  h.set("Content-Disposition", contentDisposition(ex.receipt_file_name || "chung-tu", c.req.query("inline") === "1"));
  h.set("Cache-Control", "private, no-store");
  h.set("X-Content-Type-Options", "nosniff");
  return new Response(obj.body, { headers: h });
});

/* ================================================================= Đề nghị thanh toán / hoàn ứng */
export const paymentRequests = new Hono<AppEnv>();

const REQ_STATUS: Record<string, string> = { submitted: "Chờ duyệt", approved: "Đã duyệt, chờ chi", paid: "Đã chi", rejected: "Từ chối", cancelled: "Đã hủy" };

const REQ_SELECT = `SELECT r.*, rq.full_name AS requested_by_name, ap.full_name AS approved_by_name, pd.full_name AS paid_by_name, pu.full_name AS payee_user_name
  FROM payment_requests r
  LEFT JOIN users rq ON rq.id = r.requested_by
  LEFT JOIN users ap ON ap.id = r.approved_by
  LEFT JOIN users pd ON pd.id = r.paid_by
  LEFT JOIN users pu ON pu.id = r.payee_user_id`;

function partnerGuard(user: AppUser) {
  if (user.role === "viewer" && user.user_kind === "partner") throw httpErr(403, "Không có quyền");
}

async function loadRequest(db: D1Database, user: AppUser, rid: string) {
  partnerGuard(user);
  const r = await first<Record<string, unknown>>(db, `${REQ_SELECT} WHERE r.id = ?`, rid);
  if (!r) throw httpErr(404, "Không tìm thấy phiếu đề nghị");
  if (!hasPerm(user, "costs.approve") && String(r.requested_by) !== user.id) throw httpErr(404, "Không tìm thấy phiếu đề nghị");
  return r;
}

paymentRequests.get("/", requirePerm("costs.view"), async (c) => {
  const user = c.get("user");
  partnerGuard(user);
  const status = c.req.query("status");
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (status && REQ_STATUS[status]) clauses.push("r.status = ?"), params.push(status);
  if (!hasPerm(user, "costs.approve")) clauses.push("r.requested_by = ?"), params.push(user.id);
  const rows = await all(c.env.DB, `${REQ_SELECT} ${clauses.length ? `WHERE ${clauses.join(" AND ")}` : ""} ORDER BY r.requested_at DESC LIMIT 300`, ...params);
  const counts = await all(c.env.DB, `SELECT status, COUNT(*) AS n, IFNULL(SUM(total_vnd), 0) AS total FROM payment_requests ${hasPerm(user, "costs.approve") ? "" : "WHERE requested_by = ?"} GROUP BY status`, ...(hasPerm(user, "costs.approve") ? [] : [user.id]));
  return c.json({ ok: true, data: rows, counts, statuses: REQ_STATUS });
});

/** Chi phí có thể đưa vào phiếu: đang đề nghị, chưa nằm trong phiếu nào, không phải ba mẹ tự trả. */
paymentRequests.get("/candidates", requirePerm("costs.edit"), async (c) => {
  const user = c.get("user");
  partnerGuard(user);
  const caseId = c.req.query("case_id");
  const rows = await all<Record<string, unknown>>(
    c.env.DB,
    `${COST_SELECT.replace("FROM case_costs k", ", cs.case_number FROM case_costs k JOIN cases cs ON cs.id = k.case_id")}
     WHERE k.deleted_at IS NULL AND k.status = 'proposed' AND k.payment_request_id IS NULL AND k.paid_by <> 'customer_direct'
       ${caseId ? "AND k.case_id = ?" : ""} ${hasPerm(user, "costs.approve") ? "" : "AND (k.created_by = ? OR k.advance_user_id = ?)"}
     ORDER BY k.cost_date`,
    ...(caseId ? [caseId] : []), ...(hasPerm(user, "costs.approve") ? [] : [user.id, user.id]),
  );
  return c.json({ ok: true, data: rows.map(publicCost) });
});

async function nextRequestNumber(db: D1Database, prefix: string): Promise<string> {
  const y = todayVN().slice(0, 4);
  const row = await first<{ n: string | null }>(db, "SELECT MAX(request_number) AS n FROM payment_requests WHERE request_number LIKE ?", `${prefix}-${y}-%`);
  const last = row?.n ? Number(String(row.n).split("-")[2]) || 0 : 0;
  return `${prefix}-${y}-${String(last + 1).padStart(4, "0")}`;
}

paymentRequests.post("/", requirePerm("costs.edit"), async (c) => {
  const user = c.get("user");
  partnerGuard(user);
  const body = await c.req.json<{ cost_ids?: string[]; title?: string; payee_name?: string; payee_bank?: string; notes?: string }>().catch(() => ({} as { cost_ids?: string[]; title?: string; payee_name?: string; payee_bank?: string; notes?: string }));
  const ids = [...new Set((body.cost_ids || []).map(String))].slice(0, 100);
  if (!ids.length) return c.json({ ok: false, error: "Chọn ít nhất một chi phí" }, 400);
  const costs = await all<Record<string, unknown>>(
    c.env.DB,
    `SELECT k.*, cs.case_number FROM case_costs k JOIN cases cs ON cs.id = k.case_id WHERE k.id IN (${ids.map(() => "?").join(",")})`,
    ...ids,
  );
  if (costs.length !== ids.length) return c.json({ ok: false, error: "Có chi phí không tồn tại" }, 400);
  for (const k of costs) {
    if (k.deleted_at || k.status !== "proposed" || k.payment_request_id) return c.json({ ok: false, error: `Chi phí ${String(k.description || k.category)} không còn ở trạng thái đề nghị` }, 409);
    if (k.paid_by === "customer_direct") return c.json({ ok: false, error: "Chi phí ba mẹ tự trả không cần đề nghị thanh toán" }, 400);
    if (!hasPerm(user, "costs.approve") && k.created_by !== user.id && k.advance_user_id !== user.id) return c.json({ ok: false, error: "Chỉ đề nghị được chi phí do mình tạo hoặc mình tạm ứng" }, 403);
    if (k.amount_vnd == null) return c.json({ ok: false, error: "Có chi phí chưa quy đổi VND" }, 400);
  }
  const kinds = new Set(costs.map((k) => (k.paid_by === "staff_advance" ? "reimbursement" : "payment")));
  if (kinds.size > 1) return c.json({ ok: false, error: "Không gộp chi phí công ty chi và chi phí nhân viên tạm ứng trong cùng một phiếu" }, 400);
  const kind = [...kinds][0] as "payment" | "reimbursement";
  let payeeUser: string | null = null;
  if (kind === "reimbursement") {
    const advs = new Set(costs.map((k) => String(k.advance_user_id)));
    if (advs.size > 1) return c.json({ ok: false, error: "Phiếu hoàn ứng chỉ cho một nhân viên" }, 400);
    payeeUser = [...advs][0];
  }
  let payeeName = body.payee_name ? String(body.payee_name).trim().slice(0, 200) : "";
  if (!payeeName && payeeUser) payeeName = (await first<{ full_name: string }>(c.env.DB, "SELECT full_name FROM users WHERE id = ?", payeeUser))?.full_name || "";
  if (!payeeName && kind === "payment") {
    const vendors = [...new Set(costs.map((k) => String(k.vendor || "")).filter(Boolean))];
    payeeName = vendors.join(", ").slice(0, 200);
  }
  const total = costs.reduce((t, k) => t + Number(k.amount_vnd || 0), 0);
  const items = costs.map((k) => ({
    cost_id: k.id, case_id: k.case_id, case_number: k.case_number, category: k.category, description: k.description, vendor: k.vendor,
    amount: k.amount, currency: k.currency, fx_rate: k.fx_rate, amount_vnd: k.amount_vnd, cost_date: k.cost_date,
  }));
  const rid = newId("prq");
  const number = await nextRequestNumber(c.env.DB, kind === "reimbursement" ? "DNHU" : "DNTT");
  const now = nowIso();
  await run(
    c.env.DB,
    `INSERT INTO payment_requests (id, request_number, kind, title, payee_name, payee_bank, payee_user_id, total_vnd, items_json, status, requested_by, requested_at, notes, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'submitted', ?, ?, ?, ?, ?)`,
    rid, number, kind, body.title ? String(body.title).slice(0, 200) : null, payeeName || null, body.payee_bank ? String(body.payee_bank).slice(0, 300) : null,
    payeeUser, total, JSON.stringify(items), user.id, now, body.notes ? String(body.notes).slice(0, 1000) : null, now, now,
  );
  await run(c.env.DB, `UPDATE case_costs SET payment_request_id = ?, updated_at = ? WHERE id IN (${ids.map(() => "?").join(",")})`, rid, now, ...ids);
  await writeAudit(c.env.DB, { user, action: "create", entityType: "payment_request", entityId: rid, summary: `Lập ${number} (${costs.length} khoản, ${fmtMoney(total)})`, after: { kind, total, cost_ids: ids }, request: c.req.raw });
  return c.json({ ok: true, data: await first(c.env.DB, `${REQ_SELECT} WHERE r.id = ?`, rid) }, 201);
});

paymentRequests.get("/:rid", requirePerm("costs.view"), async (c) => {
  const r = await loadRequest(c.env.DB, c.get("user"), c.req.param("rid"));
  const costs = await all<Record<string, unknown>>(c.env.DB, `${COST_SELECT.replace("FROM case_costs k", ", cs.case_number FROM case_costs k JOIN cases cs ON cs.id = k.case_id")} WHERE k.payment_request_id = ? ORDER BY k.cost_date`, r.id);
  return c.json({ ok: true, data: { ...r, items: JSON.parse(String(r.items_json || "[]")), costs: costs.map(publicCost) }, statuses: REQ_STATUS });
});

async function setCosts(db: D1Database, rid: string, sql: string, ...params: unknown[]) {
  await run(db, `UPDATE case_costs SET ${sql} WHERE payment_request_id = ? AND deleted_at IS NULL`, ...params, rid);
}

paymentRequests.post("/:rid/approve", requirePerm("costs.approve"), async (c) => {
  const user = c.get("user");
  const r = await loadRequest(c.env.DB, user, c.req.param("rid"));
  if (r.status !== "submitted") return c.json({ ok: false, error: "Phiếu không ở trạng thái chờ duyệt" }, 409);
  if (String(r.requested_by) === user.id && user.role !== "admin") return c.json({ ok: false, error: "Không tự duyệt phiếu do mình lập (nhờ Admin hoặc kế toán khác)" }, 403);
  const now = nowIso();
  await run(c.env.DB, "UPDATE payment_requests SET status = 'approved', approved_by = ?, approved_at = ?, updated_at = ? WHERE id = ?", user.id, now, now, r.id);
  await setCosts(c.env.DB, String(r.id), "status = 'approved', approved_by = ?, approved_at = ?, updated_at = ?", user.id, now, now);
  await writeAudit(c.env.DB, { user, action: "approve", entityType: "payment_request", entityId: String(r.id), summary: `Duyệt ${String(r.request_number)}`, request: c.req.raw });
  return c.json({ ok: true, data: { id: r.id, status: "approved" } });
});

paymentRequests.post("/:rid/reject", requirePerm("costs.approve"), async (c) => {
  const user = c.get("user");
  const r = await loadRequest(c.env.DB, user, c.req.param("rid"));
  if (!["submitted", "approved"].includes(String(r.status))) return c.json({ ok: false, error: "Phiếu đã chi hoặc đã đóng" }, 409);
  const body = await c.req.json<{ reason?: string }>().catch(() => ({} as { reason?: string }));
  const reason = String(body.reason || "").trim();
  if (reason.length < 3) return c.json({ ok: false, error: "Ghi lý do từ chối" }, 400);
  const now = nowIso();
  await run(c.env.DB, "UPDATE payment_requests SET status = 'rejected', reject_reason = ?, updated_at = ? WHERE id = ?", reason.slice(0, 500), now, r.id);
  // Trả chi phí về "đề nghị" để sửa và lập phiếu mới; phiếu giữ ảnh chụp items_json.
  await setCosts(c.env.DB, String(r.id), "status = 'proposed', approved_by = NULL, approved_at = NULL, payment_request_id = NULL, updated_at = ?", now);
  await writeAudit(c.env.DB, { user, action: "reject", entityType: "payment_request", entityId: String(r.id), summary: `Từ chối ${String(r.request_number)}: ${reason.slice(0, 200)}`, request: c.req.raw });
  return c.json({ ok: true, data: { id: r.id, status: "rejected" } });
});

paymentRequests.post("/:rid/pay", requirePerm("costs.approve"), async (c) => {
  const user = c.get("user");
  const r = await loadRequest(c.env.DB, user, c.req.param("rid"));
  if (r.status !== "approved") return c.json({ ok: false, error: "Phiếu cần được duyệt trước khi chi" }, 409);
  const body = await c.req.json<{ paid_reference?: string; paid_at?: string }>().catch(() => ({} as { paid_reference?: string; paid_at?: string }));
  const paidAt = body.paid_at && isDate(body.paid_at) ? `${body.paid_at}T00:00:00Z` : nowIso();
  const ref = body.paid_reference ? String(body.paid_reference).slice(0, 200) : null;
  const now = nowIso();
  await run(c.env.DB, "UPDATE payment_requests SET status = 'paid', paid_by = ?, paid_at = ?, paid_reference = ?, updated_at = ? WHERE id = ?", user.id, paidAt, ref, now, r.id);
  const to = r.kind === "reimbursement" ? "reimbursed" : "paid";
  await setCosts(c.env.DB, String(r.id), "status = ?, paid_marked_by = ?, paid_at = ?, paid_reference = ?, updated_at = ?", to, user.id, paidAt, ref, now);
  await writeAudit(c.env.DB, { user, action: "pay", entityType: "payment_request", entityId: String(r.id), summary: `${r.kind === "reimbursement" ? "Đã hoàn ứng" : "Đã chi"} ${String(r.request_number)} ${fmtMoney(Number(r.total_vnd))}`, after: { paid_reference: ref, paid_at: paidAt }, request: c.req.raw });
  return c.json({ ok: true, data: { id: r.id, status: "paid" } });
});

paymentRequests.post("/:rid/cancel", requirePerm("costs.edit"), async (c) => {
  const user = c.get("user");
  const r = await loadRequest(c.env.DB, user, c.req.param("rid"));
  if (r.status !== "submitted") return c.json({ ok: false, error: "Chỉ hủy được phiếu đang chờ duyệt" }, 409);
  if (String(r.requested_by) !== user.id && !hasPerm(user, "costs.approve")) return c.json({ ok: false, error: "Chỉ người lập được hủy" }, 403);
  const now = nowIso();
  await run(c.env.DB, "UPDATE payment_requests SET status = 'cancelled', updated_at = ? WHERE id = ?", now, r.id);
  await setCosts(c.env.DB, String(r.id), "payment_request_id = NULL, updated_at = ?", now);
  await writeAudit(c.env.DB, { user, action: "cancel", entityType: "payment_request", entityId: String(r.id), summary: `Hủy ${String(r.request_number)}`, request: c.req.raw });
  return c.json({ ok: true, data: { id: r.id, status: "cancelled" } });
});

paymentRequests.get("/:rid/pdf", requirePerm("costs.view"), async (c) => {
  const r = await loadRequest(c.env.DB, c.get("user"), c.req.param("rid"));
  const company = await getSetting<CompanyProfile>(c.env.DB, "company_profile", DEFAULT_COMPANY);
  const items = JSON.parse(String(r.items_json || "[]")) as Record<string, unknown>[];
  const bytes = await renderPaymentRequestPdf(c.env, {
    company,
    request_number: String(r.request_number),
    kind: r.kind as "payment" | "reimbursement",
    status_label: REQ_STATUS[String(r.status)] || String(r.status),
    requested_at: vnDay(String(r.requested_at)) || "",
    requester: String(r.requested_by_name || ""),
    payee_name: (r.payee_name as string) || null,
    payee_bank: (r.payee_bank as string) || null,
    title: (r.title as string) || null,
    notes: (r.notes as string) || null,
    approved: r.approved_at ? `Duyệt: ${String(r.approved_by_name || "")} ngày ${vnDate(vnDay(String(r.approved_at)))}` : null,
    paid: r.paid_at ? `${r.kind === "reimbursement" ? "Hoàn ứng" : "Chi"}: ${String(r.paid_by_name || "")} ngày ${vnDate(vnDay(String(r.paid_at)))}${r.paid_reference ? ` · tham chiếu ${String(r.paid_reference)}` : ""}` : null,
    items: items.map((it) => ({
      case_number: String(it.case_number || ""),
      category: COST_CATEGORIES[String(it.category)] || String(it.category),
      description: String(it.description || ""),
      vendor: String(it.vendor || ""),
      original: it.currency && it.currency !== "VND" ? `${fmtMoney(Number(it.amount), String(it.currency))}\n× ${new Intl.NumberFormat("vi-VN").format(Number(it.fx_rate))}` : fmtMoney(Number(it.amount), "VND"),
      amount_vnd: Number(it.amount_vnd || 0),
      cost_date: String(it.cost_date || ""),
    })),
    total_vnd: Number(r.total_vnd || 0),
  });
  return new Response(bytes, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": contentDisposition(`${String(r.request_number)}.pdf`, c.req.query("inline") === "1"),
      "Cache-Control": "private, no-store",
    },
  });
});

/* ================================================================= Báo cáo */
export const finance = new Hono<AppEnv>();

finance.get("/report", requirePerm("finance.reports"), async (c) => {
  partnerGuard(c.get("user"));
  const q = c.req.query();
  const { from, to } = monthRange(q);
  const group = (["month", "destination", "source"].includes(q.group || "") ? q.group : "month") as "month" | "destination" | "source";
  const rep = await financeReport(c.env.DB, from, to, group);
  if (q.format === "csv") {
    const head = { month: "Tháng", destination: "Điểm đến", source: "Nguồn khách" }[group];
    const body = csv([
      [head, "Số hồ sơ", "Doanh thu (VND)", "Chi phí (VND)", "HH/CK (VND)", "CK phòng khám (VND)", "Lãi gộp (VND)", "Biên lãi (%)"],
      ...rep.rows.map((r) => [r.label, r.cases, r.revenue_vnd, r.cost_vnd, r.commission_vnd, r.clinic_ck_vnd, r.gross_profit_vnd, r.margin_pct]),
      ["Tổng", "", rep.total.revenue_vnd, rep.total.cost_vnd, rep.total.commission_vnd, rep.total.clinic_ck_vnd, rep.total.gross_profit_vnd, rep.total.margin_pct],
    ]);
    return new Response(body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": contentDisposition(`petvisa-thu-chi-${group}-${from}-${to}.csv`), "Cache-Control": "private, no-store" } });
  }
  return c.json({ ok: true, data: { from, to, group, ...rep }, sources: SOURCE_LABELS });
});

finance.get("/cases", requirePerm("finance.reports"), async (c) => {
  partnerGuard(c.get("user"));
  const q = c.req.query();
  const { from, to } = monthRange(q);
  const rows = await casesReport(c.env.DB, from, to);
  if (q.format === "csv") {
    const body = csv([
      ["Mã hồ sơ", "Bé", "Khách", "Điểm đến", "Nguồn", "Giai đoạn", "Doanh thu (VND)", "Chi phí (VND)", "Chi phí chờ duyệt (VND)", "Ba mẹ tự trả (VND)", "HH/CK (VND)", "Lãi gộp (VND)", "Biên lãi (%)"],
      ...rows.map((r) => [r.case_number, r.pet_name, r.customer_name, r.destination, SOURCE_LABELS[String(r.primary_source)] || r.primary_source, r.current_stage,
        r.revenue_vnd, r.cost_vnd, r.cost_pending_vnd, r.cost_customer_direct_vnd, r.commission_vnd, r.gross_profit_vnd, r.margin_pct] as (string | number | null)[]),
    ]);
    return new Response(body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": contentDisposition(`petvisa-lai-gop-ho-so-${from}-${to}.csv`), "Cache-Control": "private, no-store" } });
  }
  return c.json({ ok: true, data: { from, to, rows } });
});
