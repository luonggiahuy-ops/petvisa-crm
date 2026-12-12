import { refreshCaseNumber } from "../lib/case-number";
import { Hono } from "hono";
import { writeAudit } from "../lib/audit";
import { all, first, run } from "../lib/db";
import { newId, nowIso } from "../lib/ids";
import type { AppUser } from "../lib/types";
import { hasPerm } from "../lib/permissions";
import { refreshQuoteVnd, requireRate, toVnd } from "../lib/fx";
import { logTracking } from "../lib/tracking";
import { addDays, isDate, vnDate } from "../lib/dates";
import { fmtMoney, renderContractPdf, renderQuotePdf, type QuoteItem } from "../lib/pdf";
import { DEFAULT_COMPANY, DEFAULT_FORBIDDEN, getSetting, putSetting, todayVN, type CompanyProfile } from "../lib/settings";
import { assertNoForbidden, findForbidden, loadForbidden } from "../lib/terms";
import { requirePerm } from "../middleware/rbac";

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };
const bad = (m: string) => Object.assign(new Error(m), { status: 400 });
const CURRENCIES = ["VND", "USD", "EUR"];
const SPECIES_VI: Record<string, string> = { dog: "Chó", cat: "Mèo", other: "Thú cưng" };

export const CONTRACT_PLACEHOLDERS: Record<string, string> = {
  contract_number: "Số hợp đồng",
  today: "Ngày lập (dd/mm/yyyy)",
  customer_name: "Tên ba mẹ (khách hàng)",
  customer_phone: "Điện thoại khách",
  customer_email: "Email khách",
  company_legal_name: "Tên pháp lý (Pet Visa)",
  company_address: "Địa chỉ công ty",
  company_phone: "Điện thoại công ty",
  company_tax_code: "Mã số thuế",
  pet_name: "Tên bé",
  pet_species: "Loài",
  pet_breed: "Giống",
  pet_microchip: "Số microchip",
  destination: "Điểm đến",
  travel_date: "Ngày bay dự kiến",
  quote_number: "Số báo giá",
  quote_total: "Tổng báo giá (theo tiền tệ báo giá)",
  quote_total_vnd: "Tổng quy đổi VND",
  quote_valid_until: "Báo giá hiệu lực đến",
};

function placeholdersIn(body: string): string[] {
  return [...new Set([...body.matchAll(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g)].map((m) => m[1]))];
}

function assertKnownPlaceholders(body: string): void {
  const unknown = placeholdersIn(body).filter((k) => !(k in CONTRACT_PLACEHOLDERS));
  if (unknown.length) throw bad(`Mẫu có biến không hỗ trợ: ${unknown.map((k) => `{{${k}}}`).join(", ")}`);
}

function cleanItems(raw: unknown): QuoteItem[] {
  if (!Array.isArray(raw)) throw bad("Danh sách hạng mục không hợp lệ");
  if (raw.length > 50) throw bad("Tối đa 50 hạng mục");
  return raw.map((r, i) => {
    const o = (r || {}) as Record<string, unknown>;
    const label = String(o.label || "").trim();
    if (!label) throw bad(`Hạng mục ${i + 1} chưa có tên`);
    const qty = Number(o.qty ?? 1);
    const price = Number(o.unit_price ?? 0);
    if (!Number.isFinite(qty) || qty <= 0 || qty > 1000) throw bad(`Số lượng hạng mục ${i + 1} không hợp lệ`);
    if (!Number.isFinite(price) || price < 0 || price > 1e11) throw bad(`Đơn giá hạng mục ${i + 1} không hợp lệ`);
    return { label: label.slice(0, 300), qty, unit_price: Math.round(price * 100) / 100, note: o.note ? String(o.note).slice(0, 300) : null };
  });
}

function totals(items: QuoteItem[], discount: number) {
  const subtotal = Math.round(items.reduce((s, it) => s + it.qty * it.unit_price, 0) * 100) / 100;
  const disc = Math.min(Math.max(0, Number(discount) || 0), subtotal);
  return { subtotal, discount: disc, total: Math.round((subtotal - disc) * 100) / 100 };
}

async function loadCase(db: D1Database, user: AppUser, id: string) {
  if (user.role === "viewer" && user.user_kind === "partner") throw Object.assign(new Error("Không có quyền"), { status: 403 });
  const row = await first<Record<string, unknown>>(
    db,
    `SELECT cs.*, cu.full_name AS customer_name, cu.phone AS customer_phone, cu.email AS customer_email,
            p.name AS pet_name, p.species AS pet_species, p.breed AS pet_breed, p.microchip_number AS pet_microchip,
            d.country_name AS destination_name
     FROM cases cs JOIN customers cu ON cu.id = cs.customer_id JOIN pets p ON p.id = cs.pet_id
     LEFT JOIN destination_templates d ON d.id = cs.destination_template_id WHERE cs.id = ?`,
    id,
  );
  if (!row) throw Object.assign(new Error("Không tìm thấy hồ sơ"), { status: 404 });
  return row;
}

async function nextNumber(db: D1Database, prefix: "BG" | "HD", col: "quote_number" | "contract_number", day: string): Promise<string> {
  const y = day.slice(0, 4);
  const row = await first<{ n: string | null }>(db, `SELECT MAX(${col}) AS n FROM case_quotes WHERE ${col} LIKE ?`, `${prefix}-${y}-%`);
  const last = row?.n ? Number(String(row.n).split("-")[2]) || 0 : 0;
  return `${prefix}-${y}-${String(last + 1).padStart(4, "0")}`;
}

async function saveGenerated(env: Env, user: AppUser, caseId: string, kind: "quote_pdf" | "contract_pdf", label: string, fileName: string, bytes: Uint8Array): Promise<string> {
  const id = newId("att");
  const key = `attachments/cases/${caseId}/${id}/${fileName}`;
  await env.FILES.put(key, bytes, {
    httpMetadata: { contentType: "application/pdf" },
    customMetadata: { attachmentId: id, originalName: fileName, uploadedBy: user.id, generated: kind },
  });
  await run(
    env.DB,
    `INSERT INTO attachments (id, kind, case_id, label, r2_key, file_name, content_type, size_bytes, source, generated_kind, uploaded_by, created_at)
     VALUES (?, 'file', ?, ?, ?, ?, 'application/pdf', ?, 'upload', ?, ?, ?)`,
    id, caseId, label, key, fileName, bytes.byteLength, kind, user.id, nowIso(),
  );
  return id;
}

const parseQuote = (q: Record<string, unknown>) => ({ ...q, items: JSON.parse(String(q.items_json || "[]")) });

/* ------------------------------------------------------------- Báo giá của hồ sơ */
export const caseQuotes = new Hono<AppEnv>();

caseQuotes.get("/:id/quotes", requirePerm("money.view"), async (c) => {
  const id = c.req.param("id");
  await loadCase(c.env.DB, c.get("user"), id);
  const rows = await all<Record<string, unknown>>(
    c.env.DB,
    `SELECT q.*, u.full_name AS created_by_name FROM case_quotes q LEFT JOIN users u ON u.id = q.created_by
     WHERE q.case_id = ? ORDER BY q.version DESC`,
    id,
  );
  return c.json({ ok: true, data: rows.map(parseQuote), can_manage: hasPerm(c.get("user"), "quotes.manage") });
});

caseQuotes.post("/:id/quotes", requirePerm("quotes.manage", "money.view"), async (c) => {
  const user = c.get("user");
  if (!hasPerm(user, "quotes.manage") || !hasPerm(user, "money.view")) return c.json({ ok: false, error: "Không đủ quyền lập báo giá" }, 403);
  const id = c.req.param("id");
  const cs = await loadCase(c.env.DB, user, id);
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const prev = await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM case_quotes WHERE case_id = ? ORDER BY version DESC LIMIT 1", id);
  const termsTpl = await first<{ body: string }>(c.env.DB, "SELECT body FROM doc_templates WHERE key = 'quote_terms'");
  let items: QuoteItem[];
  if (body.items !== undefined) items = cleanItems(body.items);
  else if (prev) items = JSON.parse(String(prev.items_json || "[]"));
  else items = [{ label: "Phí dịch vụ hồ sơ và vận chuyển", qty: 1, unit_price: Number(cs.quote_amount || 0), note: null }];
  const currency = String(body.currency || prev?.currency || cs.currency || "VND").toUpperCase();
  if (!CURRENCIES.includes(currency)) return c.json({ ok: false, error: "Tiền tệ không hợp lệ" }, 400);
  const notes = body.notes !== undefined ? (body.notes ? String(body.notes).slice(0, 2000) : null) : (prev?.notes as string | null) ?? null;
  const terms = body.terms !== undefined ? (body.terms ? String(body.terms).slice(0, 3000) : null) : (prev?.terms as string | null) ?? termsTpl?.body ?? null;
  await assertNoForbidden(c.env.DB, [...items.map((i) => i.label), ...items.map((i) => i.note), notes, terms], "Báo giá");
  const t = totals(items, Number(body.discount ?? prev?.discount ?? 0));
  const quoteNumber = prev ? String(prev.quote_number) : await nextNumber(c.env.DB, "BG", "quote_number", todayVN());
  const version = prev ? Number(prev.version) + 1 : 1;
  const qid = newId("quo");
  const now = nowIso();
  const validUntil = body.valid_until && isDate(String(body.valid_until)) ? String(body.valid_until) : null;
  await run(
    c.env.DB,
    `INSERT INTO case_quotes (id, case_id, quote_number, version, status, currency, valid_until, items_json, subtotal, discount, total, notes, terms, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    qid, id, quoteNumber, version, currency, validUntil, JSON.stringify(items), t.subtotal, t.discount, t.total, notes, terms, user.id, now, now,
  );
  await writeAudit(c.env.DB, { user, action: "create", entityType: "case_quote", entityId: qid, caseId: id, summary: `Tạo nháp báo giá ${quoteNumber} v${version}`, after: { currency, ...t }, request: c.req.raw });
  return c.json({ ok: true, data: parseQuote((await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM case_quotes WHERE id = ?", qid))!) }, 201);
});

async function loadQuote(db: D1Database, caseId: string, qid: string) {
  const q = await first<Record<string, unknown>>(db, "SELECT * FROM case_quotes WHERE id = ? AND case_id = ?", qid, caseId);
  if (!q) throw Object.assign(new Error("Không tìm thấy báo giá"), { status: 404 });
  return q;
}

function needManage(user: AppUser) {
  if (!hasPerm(user, "quotes.manage") || !hasPerm(user, "money.view")) throw Object.assign(new Error("Không đủ quyền với báo giá"), { status: 403 });
}

caseQuotes.patch("/:id/quotes/:qid", async (c) => {
  const user = c.get("user");
  needManage(user);
  const id = c.req.param("id");
  await loadCase(c.env.DB, user, id);
  const q = await loadQuote(c.env.DB, id, c.req.param("qid"));
  if (q.status !== "draft") return c.json({ ok: false, error: "Chỉ sửa được báo giá nháp. Hãy tạo phiên bản mới." }, 409);
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const items = body.items !== undefined ? cleanItems(body.items) : (JSON.parse(String(q.items_json)) as QuoteItem[]);
  const currency = String(body.currency ?? q.currency).toUpperCase();
  if (!CURRENCIES.includes(currency)) return c.json({ ok: false, error: "Tiền tệ không hợp lệ" }, 400);
  const notes = body.notes !== undefined ? (body.notes ? String(body.notes).slice(0, 2000) : null) : (q.notes as string | null);
  const terms = body.terms !== undefined ? (body.terms ? String(body.terms).slice(0, 3000) : null) : (q.terms as string | null);
  let validUntil = q.valid_until as string | null;
  if (body.valid_until !== undefined) {
    if (body.valid_until && !isDate(String(body.valid_until))) return c.json({ ok: false, error: "Ngày hiệu lực dạng YYYY-MM-DD" }, 400);
    validUntil = body.valid_until ? String(body.valid_until) : null;
  }
  await assertNoForbidden(c.env.DB, [...items.map((i) => i.label), ...items.map((i) => i.note), notes, terms], "Báo giá");
  const t = totals(items, Number(body.discount ?? q.discount ?? 0));
  await run(
    c.env.DB,
    `UPDATE case_quotes SET currency = ?, valid_until = ?, items_json = ?, subtotal = ?, discount = ?, total = ?, notes = ?, terms = ?, updated_at = ? WHERE id = ?`,
    currency, validUntil, JSON.stringify(items), t.subtotal, t.discount, t.total, notes, terms, nowIso(), q.id,
  );
  await writeAudit(c.env.DB, { user, action: "update", entityType: "case_quote", entityId: String(q.id), caseId: id, summary: `Sửa nháp báo giá ${q.quote_number} v${q.version}`, before: { total: q.total, currency: q.currency }, after: { currency, ...t }, request: c.req.raw });
  return c.json({ ok: true, data: parseQuote((await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM case_quotes WHERE id = ?", q.id))!) });
});

caseQuotes.post("/:id/quotes/:qid/issue", async (c) => {
  const user = c.get("user");
  needManage(user);
  const id = c.req.param("id");
  const cs = await loadCase(c.env.DB, user, id);
  const q = await loadQuote(c.env.DB, id, c.req.param("qid"));
  if (q.status !== "draft") return c.json({ ok: false, error: "Báo giá này đã phát hành hoặc đã hủy" }, 409);
  const body = await c.req.json<{ issue_date?: string }>().catch(() => ({} as { issue_date?: string }));
  const issueDate = body.issue_date && isDate(body.issue_date) ? body.issue_date : todayVN();
  const items = JSON.parse(String(q.items_json)) as QuoteItem[];
  if (!items.length) return c.json({ ok: false, error: "Báo giá chưa có hạng mục" }, 400);
  await assertNoForbidden(c.env.DB, [...items.map((i) => i.label), ...items.map((i) => i.note), q.notes as string, q.terms as string], "Báo giá");
  const company = await getSetting<CompanyProfile>(c.env.DB, "company_profile", DEFAULT_COMPANY);
  const currency = String(q.currency);
  const rate = await requireRate(c.env.DB, currency, issueDate);
  const totalVnd = toVnd(Number(q.total), rate);
  const validUntil = (q.valid_until as string | null) || addDays(issueDate, Number(company.quote_validity_days) || 14);
  const petLine = [cs.pet_name, SPECIES_VI[String(cs.pet_species)] || "", cs.pet_breed].filter(Boolean).join(" · ");
  const pdf = await renderQuotePdf(c.env, {
    company, quote_number: String(q.quote_number), version: Number(q.version), issue_date: issueDate, valid_until: validUntil,
    currency, fx_rate: rate, items, subtotal: Number(q.subtotal), discount: Number(q.discount), total: Number(q.total), total_vnd: totalVnd,
    notes: q.notes as string | null, terms: q.terms as string | null, customer_name: String(cs.customer_name),
    customer_phone: cs.customer_phone as string | null, customer_email: cs.customer_email as string | null, pet_line: petLine,
    destination: String(cs.destination_name || cs.destination_country_code), travel_date: cs.travel_date as string | null, case_number: String(cs.case_number),
  });
  const fileName = `${q.quote_number}-v${q.version}.pdf`;
  const attId = await saveGenerated(c.env, user, id, "quote_pdf", `Báo giá ${q.quote_number} v${q.version}`, fileName, pdf);
  const now = nowIso();
  await run(
    c.env.DB,
    "UPDATE case_quotes SET status = 'superseded', updated_at = ? WHERE case_id = ? AND id <> ? AND status IN ('issued', 'accepted')",
    now, id, q.id,
  );
  await run(
    c.env.DB,
    `UPDATE case_quotes SET status = 'issued', issue_date = ?, valid_until = ?, fx_rate = ?, total_vnd = ?, pdf_attachment_id = ?, issued_at = ?, issued_by = ?, updated_at = ? WHERE id = ?`,
    issueDate, validUntil, rate, totalVnd, attId, now, user.id, now, q.id,
  );
  // Đồng bộ số báo giá sang hồ sơ (có lịch sử theo dõi)
  const before = { quote_amount: cs.quote_amount, currency: cs.currency, quote_date: cs.quote_date };
  const after = { quote_amount: Number(q.total), currency, quote_date: issueDate };
  await run(c.env.DB, "UPDATE cases SET quote_amount = ?, currency = ?, quote_date = ?, updated_at = ? WHERE id = ?", after.quote_amount, currency, issueDate, now, id);
  await refreshCaseNumber(c.env.DB, id, c.get("user").id).catch(() => null); // v1.61: phát hành báo giá → mã HS đổi thành BG
  await logTracking(c.env.DB, id, before, after, user, `Phát hành báo giá ${q.quote_number} v${q.version}`);
  await refreshQuoteVnd(c.env.DB, id, true);
  await writeAudit(c.env.DB, {
    user, action: "issue", entityType: "case_quote", entityId: String(q.id), caseId: id,
    summary: `Phát hành báo giá ${q.quote_number} v${q.version}: ${fmtMoney(Number(q.total), currency)}`,
    after: { issue_date: issueDate, valid_until: validUntil, fx_rate: rate, total_vnd: totalVnd, pdf_attachment_id: attId }, request: c.req.raw,
  });
  return c.json({ ok: true, data: { ...parseQuote((await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM case_quotes WHERE id = ?", q.id))!), pdf_url: `/api/attachments/${attId}/download` } });
});

async function setStatus(c: any, to: "accepted" | "cancelled", from: string[], label: string) {
  const user = c.get("user") as AppUser;
  needManage(user);
  const id = c.req.param("id");
  await loadCase(c.env.DB, user, id);
  const q = await loadQuote(c.env.DB, id, c.req.param("qid"));
  if (!from.includes(String(q.status))) return c.json({ ok: false, error: `Không thể ${label} báo giá ở trạng thái hiện tại` }, 409);
  await run(c.env.DB, "UPDATE case_quotes SET status = ?, updated_at = ? WHERE id = ?", to, nowIso(), q.id);
  await writeAudit(c.env.DB, { user, action: to === "accepted" ? "accept" : "cancel", entityType: "case_quote", entityId: String(q.id), caseId: id, summary: `${label[0].toUpperCase()}${label.slice(1)} báo giá ${q.quote_number} v${q.version}`, before: { status: q.status }, after: { status: to }, request: c.req.raw });
  return c.json({ ok: true, data: { id: q.id, status: to } });
}

caseQuotes.post("/:id/quotes/:qid/accept", (c) => setStatus(c, "accepted", ["issued"], "ghi nhận khách đồng ý"));
caseQuotes.post("/:id/quotes/:qid/cancel", (c) => setStatus(c, "cancelled", ["draft", "issued"], "hủy"));

export function fillContract(body: string, vals: Record<string, string>): string {
  const filled = body.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_m, k: string) => vals[k] ?? "");
  // Dọn dấu phẩy thừa khi một giá trị trống, vd "(Chó, , microchip ...)".
  return filled.replace(/,(\s*,)+/g, ",").replace(/\(\s*,\s*/g, "(").replace(/\s*,\s*\)/g, ")");
}

caseQuotes.post("/:id/quotes/:qid/contract", async (c) => {
  const user = c.get("user");
  needManage(user);
  const id = c.req.param("id");
  const cs = await loadCase(c.env.DB, user, id);
  const q = await loadQuote(c.env.DB, id, c.req.param("qid"));
  if (!["issued", "accepted"].includes(String(q.status))) return c.json({ ok: false, error: "Cần phát hành báo giá trước khi lập hợp đồng" }, 409);
  const tpl = await first<{ body: string }>(c.env.DB, "SELECT body FROM doc_templates WHERE key = 'contract'");
  if (!tpl) return c.json({ ok: false, error: "Chưa có mẫu hợp đồng" }, 400);
  assertKnownPlaceholders(tpl.body);
  const company = await getSetting<CompanyProfile>(c.env.DB, "company_profile", DEFAULT_COMPANY);
  const contractNumber = (q.contract_number as string | null) || (await nextNumber(c.env.DB, "HD", "contract_number", todayVN()));
  const vals: Record<string, string> = {
    contract_number: contractNumber,
    today: vnDate(todayVN()),
    customer_name: String(cs.customer_name || ""),
    customer_phone: String(cs.customer_phone || ""),
    customer_email: String(cs.customer_email || ""),
    company_legal_name: company.legal_name || "Pet Visa",
    company_address: company.address || "",
    company_phone: company.phone || "",
    company_tax_code: company.tax_code || "",
    pet_name: String(cs.pet_name || ""),
    pet_species: SPECIES_VI[String(cs.pet_species)] || "",
    pet_breed: String(cs.pet_breed || ""),
    pet_microchip: String(cs.pet_microchip || "Chưa cấy"),
    destination: String(cs.destination_name || cs.destination_country_code || ""),
    travel_date: cs.travel_date ? vnDate(String(cs.travel_date)) : "Sẽ thống nhất",
    quote_number: `${q.quote_number} (phiên bản ${q.version})`,
    quote_total: fmtMoney(Number(q.total), String(q.currency)),
    quote_total_vnd: q.total_vnd != null ? fmtMoney(Number(q.total_vnd), "VND") : "",
    quote_valid_until: q.valid_until ? vnDate(String(q.valid_until)) : "",
  };
  const filled = fillContract(tpl.body, vals);
  await assertNoForbidden(c.env.DB, [filled], "Hợp đồng");
  const pdf = await renderContractPdf(c.env, company, contractNumber, filled);
  const attId = await saveGenerated(c.env, user, id, "contract_pdf", `Hợp đồng ${contractNumber}`, `${contractNumber}.pdf`, pdf);
  const now = nowIso();
  await run(c.env.DB, "UPDATE case_quotes SET contract_number = ?, contract_attachment_id = ?, contract_generated_at = ?, updated_at = ? WHERE id = ?", contractNumber, attId, now, now, q.id);
  await writeAudit(c.env.DB, { user, action: "generate", entityType: "contract", entityId: String(q.id), caseId: id, summary: `Lập hợp đồng ${contractNumber} theo báo giá ${q.quote_number} v${q.version}`, after: { contract_number: contractNumber, attachment_id: attId }, request: c.req.raw });
  return c.json({ ok: true, data: { contract_number: contractNumber, attachment_id: attId, pdf_url: `/api/attachments/${attId}/download` } });
});

/* ------------------------------------------------------------- Mẫu văn bản, hồ sơ công ty, từ cấm (admin) */
export const templatesAdmin = new Hono<AppEnv>();

templatesAdmin.get("/", requirePerm("templates.manage", "quotes.manage"), async (c) => {
  const docs = await all(c.env.DB, "SELECT t.*, u.full_name AS updated_by_name FROM doc_templates t LEFT JOIN users u ON u.id = t.updated_by ORDER BY t.key");
  const stored = await getSetting<string[]>(c.env.DB, "forbidden_terms", DEFAULT_FORBIDDEN);
  return c.json({
    ok: true,
    data: {
      docs,
      placeholders: CONTRACT_PLACEHOLDERS,
      company: await getSetting<CompanyProfile>(c.env.DB, "company_profile", DEFAULT_COMPANY),
      forbidden_terms: stored,
      forbidden_defaults: DEFAULT_FORBIDDEN,
      forbidden_effective: await loadForbidden(c.env.DB),
    },
  });
});

templatesAdmin.put("/doc/:key", requirePerm("templates.manage"), async (c) => {
  const user = c.get("user");
  const key = c.req.param("key");
  const existing = await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM doc_templates WHERE key = ?", key);
  if (!existing) return c.json({ ok: false, error: "Không tìm thấy mẫu" }, 404);
  const body = await c.req.json<{ body?: string }>().catch(() => ({} as { body?: string }));
  const text = String(body.body || "").replace(/\r/g, "");
  if (text.trim().length < 20) return c.json({ ok: false, error: "Nội dung mẫu quá ngắn" }, 400);
  if (text.length > 30000) return c.json({ ok: false, error: "Nội dung mẫu quá dài" }, 400);
  if (key === "contract") assertKnownPlaceholders(text);
  else if (placeholdersIn(text).length) return c.json({ ok: false, error: "Mẫu này không dùng biến {{...}}" }, 400);
  await assertNoForbidden(c.env.DB, [text], "Mẫu");
  await run(c.env.DB, "UPDATE doc_templates SET body = ?, updated_by = ?, updated_at = ? WHERE key = ?", text, user.id, nowIso(), key);
  await writeAudit(c.env.DB, { user, action: "update", entityType: "doc_template", entityId: key, summary: `Sửa mẫu ${String(existing.name)}`, before: { length: String(existing.body).length }, after: { length: text.length }, request: c.req.raw });
  return c.json({ ok: true, data: await first(c.env.DB, "SELECT * FROM doc_templates WHERE key = ?", key) });
});

templatesAdmin.put("/company", requirePerm("templates.manage"), async (c) => {
  const user = c.get("user");
  const body = await c.req.json<Partial<CompanyProfile>>().catch(() => ({} as Partial<CompanyProfile>));
  const cur = await getSetting<CompanyProfile>(c.env.DB, "company_profile", DEFAULT_COMPANY);
  const next: CompanyProfile = { ...cur };
  for (const k of ["brand", "legal_name", "address", "phone", "email", "website", "tax_code", "bank_info"] as const) {
    if (k in body) next[k] = String(body[k] ?? "").trim().slice(0, k === "bank_info" || k === "address" ? 500 : 120);
  }
  if ("quote_validity_days" in body) {
    const n = Math.round(Number(body.quote_validity_days));
    if (!Number.isFinite(n) || n < 1 || n > 180) return c.json({ ok: false, error: "Số ngày hiệu lực báo giá từ 1 đến 180" }, 400);
    next.quote_validity_days = n;
  }
  if (!next.brand) next.brand = "Petvisa";
  if (!next.legal_name) next.legal_name = "Pet Visa";
  const hits = findForbidden([next.address, next.bank_info], await loadForbidden(c.env.DB));
  if (hits.length) return c.json({ ok: false, error: `Có từ không được dùng: ${hits.join(", ")}` }, 400);
  await putSetting(c.env.DB, "company_profile", next, user.id);
  await writeAudit(c.env.DB, { user, action: "update", entityType: "app_setting", entityId: "company_profile", summary: "Sửa thông tin công ty in trên báo giá / hợp đồng", before: cur, after: next, request: c.req.raw });
  return c.json({ ok: true, data: next });
});

templatesAdmin.put("/forbidden", requirePerm("templates.manage"), async (c) => {
  const user = c.get("user");
  const body = await c.req.json<{ terms?: unknown }>().catch(() => ({} as { terms?: unknown }));
  if (!Array.isArray(body.terms)) return c.json({ ok: false, error: "terms phải là danh sách" }, 400);
  const list = [...new Set([...DEFAULT_FORBIDDEN, ...body.terms.map((t) => String(t || "").trim().slice(0, 80)).filter(Boolean)])].slice(0, 100);
  const cur = await getSetting<string[]>(c.env.DB, "forbidden_terms", DEFAULT_FORBIDDEN);
  await putSetting(c.env.DB, "forbidden_terms", list, user.id);
  // Không ghi nguyên danh sách vào nhật ký (có thể chứa tên đối tác cần giữ kín), chỉ ghi số lượng.
  await writeAudit(c.env.DB, { user, action: "update", entityType: "app_setting", entityId: "forbidden_terms", summary: `Cập nhật danh sách từ cấm (${list.length} mục)`, before: { count: cur.length }, after: { count: list.length }, request: c.req.raw });
  return c.json({ ok: true, data: list });
});
