/** v1.18: bé chính + bé phụ trong ca, loại vận chuyển theo bé, chi phí phụ theo bé có thanh toán từng phần. */
import { Hono, type Context } from "hono";
import type { AppUser } from "../lib/types";

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };
import { writeAudit } from "../lib/audit";
import { all, first, run } from "../lib/db";
import { newId, nowIso } from "../lib/ids";
import { hasPerm } from "../lib/permissions";
import { isExternalViewer } from "../lib/scope";
import { instantiateChecklist } from "../lib/checklist";
import { refreshCaseNumber } from "../lib/case-number";
import {
  canEditCasePets, casePetSettings, httpErr, listCasePets, MAX_CASE_PETS, PET_MODES, petcWarning,
} from "../lib/case-pets";

export const casePets = new Hono<AppEnv>();
const SPECIES = new Set(["dog", "cat", "other"]);
const MODE_LABEL: Record<string, string> = { petc: "PETC", avih: "AVIH", cargo: "Cargo", tbd: "Chưa chốt" };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ctx = Context<AppEnv, any>;

async function loadCase(c: Ctx, id: string, write: boolean, perm?: string): Promise<Record<string, unknown>> {
  const user = c.get("user");
  if (isExternalViewer(user)) throw httpErr(403, "Không có quyền");
  const cs = await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM cases WHERE id = ?", id);
  if (!cs) throw httpErr(404, "Không tìm thấy hồ sơ");
  if (perm && !hasPerm(user, perm)) throw httpErr(403, "Tài khoản này không có quyền với mục này");
  if (write) {
    if (cs.archived_at) throw httpErr(409, "Ca đã ẩn, khôi phục trước khi sửa");
    if (!canEditCasePets(user, cs)) throw httpErr(403, "Chỉ Admin hoặc người phụ trách ca được sửa");
  }
  return cs;
}

async function petsPayload(db: D1Database, caseId: string) {
  const [pets, cfg] = await Promise.all([listCasePets(db, caseId), casePetSettings(db)]);
  return { pets, warning: petcWarning(pets, cfg), settings: cfg, max: MAX_CASE_PETS };
}

casePets.get("/:id/pets", async (c) => {
  const id = c.req.param("id");
  await loadCase(c, id, false);
  return c.json({ ok: true, data: await petsPayload(c.env.DB, id) });
});

/** Thêm bé phụ: bé có sẵn của khách (pet_id) hoặc bé mới (name, species, ...). */
casePets.post("/:id/pets", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const cs = await loadCase(c, id, true);
  if (cs.is_cancelled || cs.current_stage === "complete") throw httpErr(400, "Ca đã hoàn tất hoặc đã hủy");
  const db = c.env.DB;
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const current = await listCasePets(db, id);
  if (current.length >= MAX_CASE_PETS) throw httpErr(400, `Mỗi ca có tối đa ${MAX_CASE_PETS} bé`);
  const mode = String(body.travel_mode || "tbd");
  if (!(PET_MODES as readonly string[]).includes(mode)) throw httpErr(400, "Loại vận chuyển không hợp lệ");
  const now = nowIso();
  let petId = String(body.pet_id || "").trim();
  if (petId) {
    const owned = await first(db, "SELECT 1 AS x FROM pet_owners WHERE pet_id = ? AND customer_id = ?", petId, String(cs.customer_id));
    if (!owned) throw httpErr(400, "Bé này không thuộc khách của ca");
    if (current.some((p) => p.pet_id === petId)) throw httpErr(400, "Bé này đã có trong ca");
  } else {
    const name = String(body.name || "").trim();
    const species = String(body.species || "dog");
    if (!name) throw httpErr(400, "Nhập tên bé phụ");
    if (!SPECIES.has(species)) throw httpErr(400, "Loài phải là chó, mèo hoặc khác");
    const w = body.weight_kg != null && body.weight_kg !== "" ? Number(body.weight_kg) : null;
    if (w != null && (!Number.isFinite(w) || w < 0 || w > 150)) throw httpErr(400, "Cân nặng không hợp lệ");
    petId = newId("pet");
    await run(db, `INSERT INTO pets (id, customer_id, name, species, breed, weight_kg, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      petId, String(cs.customer_id), name.slice(0, 80), species, body.breed ? String(body.breed).slice(0, 80) : null, w, now, now);
    await writeAudit(db, { user, action: "create", entityType: "pet", entityId: petId, caseId: id, summary: `Thêm bé ${name} (bé phụ của ca ${String(cs.case_number)})`, request: c.req.raw });
  }
  const cpId = newId("cpt");
  await run(db, `INSERT INTO case_pets (id, case_id, pet_id, role, travel_mode, created_by, created_at, updated_at) VALUES (?, ?, ?, 'secondary', ?, ?, ?, ?)`,
    cpId, id, petId, mode, user.id, now, now);
  // Bé này từng là bé phụ rồi bị bỏ: khôi phục giấy tờ cũ.
  await run(db, `UPDATE case_checklist_items SET pet_hidden = 0, status = COALESCE(pet_prev_status, 'missing'), pet_prev_status = NULL, updated_at = ?
                 WHERE case_id = ? AND pet_id = ? AND pet_hidden = 1`, now, id, petId);
  const inst = await instantiateChecklist(db, id);
  await run(db, "UPDATE cases SET updated_at = ? WHERE id = ?", now, id);
  const pet = await first<{ name: string }>(db, "SELECT name FROM pets WHERE id = ?", petId);
  await writeAudit(db, { user, action: "add_pet", entityType: "case", entityId: id, caseId: id,
    summary: `Thêm bé phụ ${pet?.name || ""} vào ca ${String(cs.case_number)} (${MODE_LABEL[mode]})`, after: { case_pet_id: cpId, pet_id: petId, travel_mode: mode }, request: c.req.raw });
  const renamed = await refreshCaseNumber(db, id, user.id); // v1.52: đổi Y / ZZZ của mã ca
  return c.json({ ok: true, data: { ...(await petsPayload(db, id)), checklist_created: inst.created, case_number: renamed || undefined } }, 201);
});

/** Đổi loại vận chuyển của một bé. Bé chính: đồng bộ cases.pet_travel_mode. */
casePets.patch("/:id/pets/:cpId", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const cs = await loadCase(c, id, true);
  const db = c.env.DB;
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const pets = await listCasePets(db, id);
  const cp = pets.find((p) => p.id === c.req.param("cpId"));
  if (!cp) throw httpErr(404, "Không tìm thấy bé trong ca");
  const mode = String(body.travel_mode || "");
  if (!(PET_MODES as readonly string[]).includes(mode)) throw httpErr(400, "Loại vận chuyển không hợp lệ");
  if (mode === cp.travel_mode) return c.json({ ok: true, data: await petsPayload(db, id), changed: false });
  const now = nowIso();
  await run(db, "UPDATE case_pets SET travel_mode = ?, updated_at = ? WHERE id = ?", mode, now, cp.id);
  if (cp.role === "primary") await run(db, "UPDATE cases SET pet_travel_mode = ?, updated_at = ? WHERE id = ?", mode, now, id);
  else await run(db, "UPDATE cases SET updated_at = ? WHERE id = ?", now, id);
  await instantiateChecklist(db, id);
  await writeAudit(db, { user, action: "update", entityType: "case", entityId: id, caseId: id,
    summary: `Ca ${String(cs.case_number)}: bé ${cp.name} đổi vận chuyển ${MODE_LABEL[cp.travel_mode] || cp.travel_mode} → ${MODE_LABEL[mode]}`,
    before: { travel_mode: cp.travel_mode }, after: { travel_mode: mode }, request: c.req.raw });
  return c.json({ ok: true, data: await petsPayload(db, id), changed: true });
});

/** Bỏ bé phụ khỏi ca (ẩn, không xóa): giấy tờ của bé được ẩn và giữ trạng thái cũ. */
casePets.post("/:id/pets/:cpId/remove", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const cs = await loadCase(c, id, true);
  const db = c.env.DB;
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const pets = await listCasePets(db, id);
  const cp = pets.find((p) => p.id === c.req.param("cpId"));
  if (!cp) throw httpErr(404, "Không tìm thấy bé trong ca");
  if (cp.role === "primary") throw httpErr(400, "Không bỏ được bé chính. Đổi bé chính trước nếu cần.");
  const open = await first<{ n: number }>(db, "SELECT COUNT(*) AS n FROM pet_extra_costs WHERE case_id = ? AND pet_id = ? AND deleted_at IS NULL", id, cp.pet_id);
  if (Number(open?.n || 0) > 0) throw httpErr(400, "Bé phụ còn chi phí phụ. Xóa chi phí phụ trước khi bỏ bé.");
  const now = nowIso();
  await run(db, "UPDATE case_pets SET removed_at = ?, removed_by = ?, remove_reason = ?, updated_at = ? WHERE id = ?",
    now, user.id, body.reason ? String(body.reason).slice(0, 300) : null, now, cp.id);
  await run(db, `UPDATE case_checklist_items SET pet_hidden = 1, pet_prev_status = status, status = 'not_applicable', updated_at = ?
                 WHERE case_id = ? AND pet_id = ? AND pet_hidden = 0`, now, id, cp.pet_id);
  await run(db, "UPDATE cases SET updated_at = ? WHERE id = ?", now, id);
  await writeAudit(db, { user, action: "remove_pet", entityType: "case", entityId: id, caseId: id,
    summary: `Bỏ bé phụ ${cp.name} khỏi ca ${String(cs.case_number)}`, before: { case_pet_id: cp.id, pet_id: cp.pet_id }, request: c.req.raw });
  const renamed = await refreshCaseNumber(db, id, user.id); // v1.52: đổi Y / ZZZ của mã ca
  return c.json({ ok: true, data: { ...(await petsPayload(db, id)), case_number: renamed || undefined } });
});

/* ---------------- Chi phí phụ theo bé ---------------- */
type CostRow = { id: string; case_id: string; pet_id: string; label: string; amount_vnd: number; due_date: string | null; note: string | null;
  created_at: string; updated_at: string; created_by_name: string | null; paid_vnd: number };

export async function costsPayload(db: D1Database, caseId: string) {
  const costs = await all<CostRow>(
    db,
    `SELECT k.id, k.case_id, k.pet_id, k.label, k.amount_vnd, k.due_date, k.note, k.created_at, k.updated_at, u.full_name AS created_by_name,
            IFNULL((SELECT SUM(p.amount_vnd) FROM pet_extra_cost_payments p WHERE p.cost_id = k.id AND p.deleted_at IS NULL), 0) AS paid_vnd
     FROM pet_extra_costs k LEFT JOIN users u ON u.id = k.created_by
     WHERE k.case_id = ? AND k.deleted_at IS NULL ORDER BY k.created_at`,
    caseId,
  );
  const pays = await all<Record<string, unknown>>(
    db,
    `SELECT p.id, p.cost_id, p.amount_vnd, p.paid_date, p.note, p.created_at, u.full_name AS created_by_name
     FROM pet_extra_cost_payments p LEFT JOIN users u ON u.id = p.created_by
     WHERE p.case_id = ? AND p.deleted_at IS NULL ORDER BY p.paid_date, p.created_at`,
    caseId,
  );
  const byPet: Record<string, { total: number; paid: number; remaining: number; count: number }> = {};
  const out = costs.map((k) => {
    const paid = Number(k.paid_vnd || 0);
    const amount = Number(k.amount_vnd || 0);
    const remaining = Math.max(0, amount - paid);
    const status = paid <= 0 ? (amount > 0 ? "unpaid" : "paid") : remaining > 0 ? "partial" : "paid";
    const t = (byPet[k.pet_id] ||= { total: 0, paid: 0, remaining: 0, count: 0 });
    t.total += amount; t.paid += paid; t.remaining += remaining; t.count++;
    return { ...k, paid_vnd: paid, remaining_vnd: remaining, pay_status: status, payments: pays.filter((p) => p.cost_id === k.id) };
  });
  const all_ = Object.values(byPet).reduce((a, b) => ({ total: a.total + b.total, paid: a.paid + b.paid, remaining: a.remaining + b.remaining, count: a.count + b.count }), { total: 0, paid: 0, remaining: 0, count: 0 });
  return { costs: out, totals: byPet, total: all_ };
}

function money(n: number) { return `${new Intl.NumberFormat("vi-VN").format(n)} đ`; }
function intVnd(v: unknown, field: string, allowZero = true): number {
  const n = Number(String(v ?? "").replace(/[^\d.-]/g, ""));
  if (!Number.isFinite(n) || n < 0 || (!allowZero && n <= 0) || n > 100_000_000_000) throw httpErr(400, `${field} không hợp lệ`);
  return Math.round(n);
}
function isoDate(v: unknown): string | null {
  const s = String(v ?? "").trim();
  if (!s) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw httpErr(400, "Ngày không hợp lệ (yyyy-mm-dd)");
  return s;
}

casePets.get("/:id/extra-costs", async (c) => {
  const id = c.req.param("id");
  await loadCase(c, id, false, "money.view");
  return c.json({ ok: true, data: await costsPayload(c.env.DB, id) });
});

casePets.post("/:id/extra-costs", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const cs = await loadCase(c, id, true, "money.edit");
  const db = c.env.DB;
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const pets = await listCasePets(db, id);
  const pet = pets.find((p) => p.pet_id === String(body.pet_id || ""));
  if (!pet) throw httpErr(400, "Chọn bé của ca");
  const label = String(body.label || "").trim();
  if (!label) throw httpErr(400, "Nhập tên chi phí");
  const amount = intVnd(body.amount_vnd, "Số tiền");
  const firstPay = body.first_payment_vnd != null && body.first_payment_vnd !== "" ? intVnd(body.first_payment_vnd, "Số đã trả", false) : 0;
  if (firstPay > amount) throw httpErr(400, "Số đã trả lớn hơn chi phí");
  const now = nowIso();
  const costId = newId("pxc");
  await run(db, `INSERT INTO pet_extra_costs (id, case_id, pet_id, label, amount_vnd, due_date, note, created_by, updated_by, created_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    costId, id, pet.pet_id, label.slice(0, 160), amount, isoDate(body.due_date), body.note ? String(body.note).slice(0, 500) : null, user.id, user.id, now, now);
  if (firstPay > 0) {
    await run(db, `INSERT INTO pet_extra_cost_payments (id, cost_id, case_id, amount_vnd, paid_date, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      newId("pxp"), costId, id, firstPay, isoDate(body.first_payment_date) || now.slice(0, 10), body.first_payment_note ? String(body.first_payment_note).slice(0, 300) : "Cọc", user.id, now);
  }
  await writeAudit(db, { user, action: "create", entityType: "pet_extra_cost", entityId: costId, caseId: id,
    summary: `Ca ${String(cs.case_number)}: thêm chi phí phụ "${label}" ${money(amount)} cho bé ${pet.name}${firstPay ? `, đã trả ${money(firstPay)}` : ""}`, request: c.req.raw });
  return c.json({ ok: true, data: await costsPayload(db, id) }, 201);
});

async function loadCost(db: D1Database, caseId: string, costId: string) {
  const k = await first<Record<string, unknown>>(db, "SELECT * FROM pet_extra_costs WHERE id = ? AND case_id = ? AND deleted_at IS NULL", costId, caseId);
  if (!k) throw httpErr(404, "Không tìm thấy chi phí phụ");
  const paid = await first<{ s: number }>(db, "SELECT IFNULL(SUM(amount_vnd), 0) AS s FROM pet_extra_cost_payments WHERE cost_id = ? AND deleted_at IS NULL", costId);
  return { k, paid: Number(paid?.s || 0) };
}

casePets.patch("/:id/extra-costs/:costId", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const cs = await loadCase(c, id, true, "money.edit");
  const db = c.env.DB;
  const { k, paid } = await loadCost(db, id, c.req.param("costId"));
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const sets: string[] = [];
  const params: unknown[] = [];
  const after: Record<string, unknown> = {};
  if ("label" in body) {
    const label = String(body.label || "").trim();
    if (!label) throw httpErr(400, "Nhập tên chi phí");
    sets.push("label = ?"); params.push(label.slice(0, 160)); after.label = label;
  }
  if ("amount_vnd" in body) {
    const amount = intVnd(body.amount_vnd, "Số tiền");
    if (amount < paid) throw httpErr(400, `Số tiền nhỏ hơn số đã trả (${money(paid)})`);
    sets.push("amount_vnd = ?"); params.push(amount); after.amount_vnd = amount;
  }
  if ("due_date" in body) { sets.push("due_date = ?"); params.push(isoDate(body.due_date)); after.due_date = body.due_date || null; }
  if ("note" in body) { sets.push("note = ?"); params.push(body.note ? String(body.note).slice(0, 500) : null); after.note = body.note || null; }
  if ("pet_id" in body) {
    const pets = await listCasePets(db, id);
    if (!pets.some((p) => p.pet_id === String(body.pet_id))) throw httpErr(400, "Chọn bé của ca");
    sets.push("pet_id = ?"); params.push(String(body.pet_id)); after.pet_id = body.pet_id;
  }
  if (!sets.length) throw httpErr(400, "Không có gì để cập nhật");
  const now = nowIso();
  await run(db, `UPDATE pet_extra_costs SET ${sets.join(", ")}, updated_by = ?, updated_at = ? WHERE id = ?`, ...params, user.id, now, String(k.id));
  await writeAudit(db, { user, action: "update", entityType: "pet_extra_cost", entityId: String(k.id), caseId: id,
    summary: `Ca ${String(cs.case_number)}: sửa chi phí phụ "${String(after.label || k.label)}"`, before: k, after, request: c.req.raw });
  return c.json({ ok: true, data: await costsPayload(db, id) });
});

/** Xóa chi phí phụ = ẩn (giữ dữ liệu và các lần trả để đối chiếu). */
casePets.post("/:id/extra-costs/:costId/delete", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const cs = await loadCase(c, id, true, "money.edit");
  const db = c.env.DB;
  const { k, paid } = await loadCost(db, id, c.req.param("costId"));
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const now = nowIso();
  await run(db, "UPDATE pet_extra_costs SET deleted_at = ?, deleted_by = ?, delete_reason = ? WHERE id = ?",
    now, user.id, body.reason ? String(body.reason).slice(0, 300) : null, String(k.id));
  await writeAudit(db, { user, action: "delete", entityType: "pet_extra_cost", entityId: String(k.id), caseId: id,
    summary: `Ca ${String(cs.case_number)}: xóa (ẩn) chi phí phụ "${String(k.label)}" ${money(Number(k.amount_vnd))}${paid ? `, đã trả ${money(paid)}` : ""}`, before: k, request: c.req.raw });
  return c.json({ ok: true, data: await costsPayload(db, id) });
});

casePets.post("/:id/extra-costs/:costId/payments", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const cs = await loadCase(c, id, true, "money.edit");
  const db = c.env.DB;
  const { k, paid } = await loadCost(db, id, c.req.param("costId"));
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const amount = intVnd(body.amount_vnd, "Số tiền trả", false);
  const remaining = Number(k.amount_vnd) - paid;
  if (amount > remaining) throw httpErr(400, `Số trả lớn hơn số còn lại (${money(Math.max(0, remaining))})`);
  const now = nowIso();
  const pid = newId("pxp");
  await run(db, `INSERT INTO pet_extra_cost_payments (id, cost_id, case_id, amount_vnd, paid_date, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    pid, String(k.id), id, amount, isoDate(body.paid_date) || now.slice(0, 10), body.note ? String(body.note).slice(0, 300) : null, user.id, now);
  await writeAudit(db, { user, action: "payment", entityType: "pet_extra_cost", entityId: String(k.id), caseId: id,
    summary: `Ca ${String(cs.case_number)}: ghi nhận trả ${money(amount)} cho chi phí phụ "${String(k.label)}" (còn ${money(remaining - amount)})`, request: c.req.raw });
  return c.json({ ok: true, data: await costsPayload(db, id) }, 201);
});

casePets.post("/:id/extra-costs/:costId/payments/:payId/delete", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const cs = await loadCase(c, id, true, "money.edit");
  const db = c.env.DB;
  const { k } = await loadCost(db, id, c.req.param("costId"));
  const p = await first<Record<string, unknown>>(db, "SELECT * FROM pet_extra_cost_payments WHERE id = ? AND cost_id = ? AND deleted_at IS NULL", c.req.param("payId"), String(k.id));
  if (!p) throw httpErr(404, "Không tìm thấy lần trả");
  await run(db, "UPDATE pet_extra_cost_payments SET deleted_at = ?, deleted_by = ? WHERE id = ?", nowIso(), user.id, String(p.id));
  await writeAudit(db, { user, action: "delete", entityType: "pet_extra_cost_payment", entityId: String(p.id), caseId: id,
    summary: `Ca ${String(cs.case_number)}: bỏ lần trả ${money(Number(p.amount_vnd))} của chi phí phụ "${String(k.label)}"`, before: p, request: c.req.raw });
  return c.json({ ok: true, data: await costsPayload(db, id) });
});
