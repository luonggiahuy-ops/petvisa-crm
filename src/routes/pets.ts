import { Hono } from "hono";
import { refreshCaseNumber } from "../lib/case-number";
import { ensurePetCodes } from "../lib/pet-code";
import { writeAudit } from "../lib/audit";
import { all, first, run } from "../lib/db";
import { newId, nowIso } from "../lib/ids";
import { findPetDuplicate, petDuplicateBody } from "../lib/pet-dup";
import type { AppUser } from "../lib/types";
import {
  assertViewerCanAccessAny,
  petInCustomersSql,
  petOwnerIds,
  redactForViewer,
  referredCustomerIds,
} from "../lib/scope";
import { requireWrite } from "../middleware/rbac";
import { CASE_NOT_HIDDEN_SQL } from "../lib/case-hidden";

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };

const pets = new Hono<AppEnv>();
const RELATIONS = new Set(["primary", "co_owner", "receiver", "other"]);
const SPECIES = new Set(["dog", "cat", "other"]);
const SEXES = new Set(["male", "female", "unknown"]);

/** v1.49: ảnh đại diện của bé = tệp ảnh mới nhất gắn với bé có nhãn này (không cần migration). */
export const PET_PHOTO_LABEL = "Ảnh đại diện bé";
const PET_PHOTO_SQL = `(SELECT a.id FROM attachments a WHERE a.pet_id = p.id AND a.deleted_at IS NULL AND a.kind = 'file'
    AND a.label = '${PET_PHOTO_LABEL}' AND IFNULL(a.content_type, '') LIKE 'image/%' ORDER BY a.created_at DESC LIMIT 1)`;
/** v1.56: gắn photo_id (ảnh đại diện bé) cho danh sách bé, dùng ở thẻ ca / thẻ khách. Lỗi thì bỏ qua. */
export async function attachPetPhotos(db: D1Database, pets: Record<string, unknown>[]): Promise<void> {
  const ids = [...new Set(pets.map((p) => String(p.id || "")).filter(Boolean))];
  const map = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 80) {
    const chunk = ids.slice(i, i + 80);
    const rows = await all<{ pet_id: string; id: string }>(
      db,
      `SELECT a.pet_id, a.id FROM attachments a
       WHERE a.pet_id IN (${chunk.map(() => "?").join(",")}) AND a.deleted_at IS NULL AND a.kind = 'file'
         AND a.label = ? AND IFNULL(a.content_type, '') LIKE 'image/%'
       ORDER BY a.created_at DESC`,
      ...chunk, PET_PHOTO_LABEL,
    ).catch(() => [] as { pet_id: string; id: string }[]);
    for (const r of rows) if (!map.has(r.pet_id)) map.set(r.pet_id, r.id);
  }
  for (const p of pets) p.photo_id = map.get(String(p.id || "")) || null;
}

const PET_SELECT = `
  SELECT p.*, c.full_name AS customer_name, ${PET_PHOTO_SQL} AS photo_id,
    (SELECT COUNT(*) FROM pet_owners po WHERE po.pet_id = p.id) AS owner_count,
    (SELECT GROUP_CONCAT(cu.full_name, ', ') FROM pet_owners po JOIN customers cu ON cu.id = po.customer_id WHERE po.pet_id = p.id) AS owner_names
  FROM pets p
  JOIN customers c ON c.id = p.customer_id
`;

pets.get("/", async (c) => {
  const user = c.get("user");
  await ensurePetCodes(c.env.DB); // v1.54
  const allowed = await referredCustomerIds(c.env.DB, user);
  const customerId = c.req.query("customer_id");
  const q = c.req.query("q")?.trim();
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (allowed) {
    if (!allowed.length) return c.json({ ok: true, data: [] });
    clauses.push(petInCustomersSql("p", allowed));
    params.push(...allowed);
  }
  if (customerId) {
    clauses.push("EXISTS (SELECT 1 FROM pet_owners po WHERE po.pet_id = p.id AND po.customer_id = ?)");
    params.push(customerId);
  }
  if (q) {
    clauses.push("(p.name LIKE ? OR IFNULL(p.microchip_number,'') LIKE ? OR c.full_name LIKE ? OR IFNULL(c.phone,'') LIKE ? OR IFNULL(p.pet_code,'') LIKE ?)");
    const like = `%${q}%`;
    params.push(like, like, like, like, like);
  }
  // v1.49: danh sách Bé (tab riêng) cần thêm SĐT chủ chính và ca gần nhất của bé.
  const species = c.req.query("species");
  if (species === "dog" || species === "cat" || species === "other") { clauses.push("p.species = ?"); params.push(species); }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const rich = c.req.query("view") === "list";
  const extra = rich
    ? `, c.phone AS customer_phone, c.zalo_id AS customer_zalo_id,
       (SELECT cs.id FROM cases cs WHERE (cs.pet_id = p.id OR EXISTS (SELECT 1 FROM case_pets cp WHERE cp.case_id = cs.id AND cp.pet_id = p.id AND cp.removed_at IS NULL)) AND ${CASE_NOT_HIDDEN_SQL} ORDER BY (cs.current_stage = 'complete'), cs.created_at DESC LIMIT 1) AS last_case_id`
    : "";
  const sel = PET_SELECT.replace("FROM pets p", `${extra}\n  FROM pets p`);
  const rows = await all<Record<string, unknown>>(c.env.DB, `${sel} ${where} ORDER BY p.updated_at DESC LIMIT ${rich ? 300 : 200}`, ...params)
    .catch(() => all<Record<string, unknown>>(c.env.DB, // bản chưa có cột pet_code (migration 0034)
      `${sel} ${where.replace(" OR IFNULL(p.pet_code,'') LIKE ?", "")} ORDER BY p.updated_at DESC LIMIT ${rich ? 300 : 200}`,
      ...(q ? params.filter((_, i) => i !== params.lastIndexOf(`%${q}%`)) : params)));
  if (rich) {
    const ids = [...new Set(rows.map((r) => r.last_case_id).filter(Boolean))] as string[];
    const caseMap: Record<string, Record<string, unknown>> = {};
    for (let i = 0; i < ids.length; i += 80) {
      const chunk = ids.slice(i, i + 80);
      const cs = await all<Record<string, unknown>>(
        c.env.DB,
        `SELECT cs.id, cs.case_number, cs.current_stage AS stage, cs.travel_date, IFNULL(cs.is_cancelled, 0) AS is_cancelled, cs.archived_at,
                (CASE WHEN dt.id = 'dst_other' THEN COALESCE((SELECT ap.country FROM airports ap WHERE ap.iata = cs.destination_airport), dt.country_name) ELSE dt.country_name END) AS destination_name
           FROM cases cs LEFT JOIN destination_templates dt ON dt.id = cs.destination_template_id
          WHERE cs.id IN (${chunk.map(() => "?").join(",")})`,
        ...chunk,
      );
      cs.forEach((x) => { caseMap[String(x.id)] = x; });
    }
    rows.forEach((r) => { r.last_case = r.last_case_id ? caseMap[String(r.last_case_id)] || null : null; });
  }
  return c.json({ ok: true, data: redactForViewer(rows, user) });
});

/** v1.49: ảnh đại diện của bé. Cache theo ?v=<photo_id> nên đổi ảnh là trình duyệt tải ảnh mới. */
pets.get("/:id/photo", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const [allowed, ownerIds] = await Promise.all([referredCustomerIds(c.env.DB, user), petOwnerIds(c.env.DB, id)]);
  try { assertViewerCanAccessAny(ownerIds, allowed); } catch { return c.json({ ok: false, error: "Không tìm thấy ảnh" }, 404); }
  const row = await first<{ r2_key: string | null; content_type: string | null }>(
    c.env.DB,
    `SELECT a.r2_key, a.content_type FROM attachments a WHERE a.id = ${PET_PHOTO_SQL.replace(/\bp\.id\b/g, "?")}`,
    id,
  );
  if (!row?.r2_key) return c.json({ ok: false, error: "Bé chưa có ảnh" }, 404);
  const obj = await c.env.FILES.get(row.r2_key);
  if (!obj) return c.json({ ok: false, error: "Không tìm thấy ảnh trên R2" }, 404);
  const headers = new Headers();
  headers.set("Content-Type", row.content_type || obj.httpMetadata?.contentType || "image/jpeg");
  headers.set("Cache-Control", "private, max-age=604800");
  headers.set("X-Content-Type-Options", "nosniff");
  return new Response(obj.body, { headers });
});

pets.get("/:id", async (c) => {
  const user = c.get("user");
  await ensurePetCodes(c.env.DB); // v1.54
  const id = c.req.param("id");
  const [row, allowed, ownerIds] = await Promise.all([
    first<Record<string, unknown>>(c.env.DB, `${PET_SELECT} WHERE p.id = ?`, id),
    referredCustomerIds(c.env.DB, user),
    petOwnerIds(c.env.DB, id),
  ]);
  if (!row) return c.json({ ok: false, error: "Không tìm thấy thú cưng" }, 404);
  try {
    assertViewerCanAccessAny(ownerIds, allowed);
  } catch (err) {
    return c.json({ ok: false, error: (err as Error).message }, 404);
  }
  const [ownersRaw, cases, tickets, attachments] = await Promise.all([
    all<Record<string, unknown>>(
      c.env.DB,
      `SELECT po.customer_id, po.relation, po.is_primary, po.notes, cu.full_name, cu.phone, cu.email
       FROM pet_owners po JOIN customers cu ON cu.id = po.customer_id
       WHERE po.pet_id = ? ORDER BY po.is_primary DESC, cu.full_name`,
      id,
    ),
    all(
      c.env.DB,
      `SELECT cs.id, cs.case_number, cs.current_stage AS stage, cs.travel_date, cs.customer_id, (CASE WHEN dt.id = 'dst_other' THEN COALESCE((SELECT ap.country FROM airports ap WHERE ap.iata = cs.destination_airport), dt.country_name) ELSE dt.country_name END) AS destination_name
       FROM cases cs LEFT JOIN destination_templates dt ON dt.id = cs.destination_template_id
       WHERE (cs.pet_id = ? OR cs.id IN (SELECT cp.case_id FROM case_pets cp WHERE cp.pet_id = ? AND cp.removed_at IS NULL)) AND ${CASE_NOT_HIDDEN_SQL} ORDER BY cs.created_at DESC`,
      id, id,
    ).catch(() => all(
      c.env.DB,
      `SELECT cs.id, cs.case_number, cs.current_stage AS stage, cs.travel_date, cs.customer_id, dt.country_name AS destination_name
       FROM cases cs LEFT JOIN destination_templates dt ON dt.id = cs.destination_template_id
       WHERE cs.pet_id = ? AND ${CASE_NOT_HIDDEN_SQL} ORDER BY cs.created_at DESC`,
      id,
    )),
    all(
      c.env.DB,
      `SELECT id, ticket_number, ticket_type, priority, status, title, due_date FROM tickets WHERE pet_id = ? ORDER BY created_at DESC`,
      id,
    ),
    all(
      c.env.DB,
      `SELECT a.id, a.kind, a.case_id, a.pet_id, a.label, a.url, a.file_name, a.content_type, a.size_bytes, a.source, a.created_at,
              u.full_name AS uploaded_by_name
       FROM attachments a LEFT JOIN users u ON u.id = a.uploaded_by
       WHERE a.deleted_at IS NULL AND a.pet_id = ? ORDER BY a.created_at DESC`,
      id,
    ),
  ]);
  let owners = ownersRaw;
  // v1.59: giấy tờ của bé theo từng ca (để vẽ biểu tượng chip / tiêm / xét nghiệm… ở trang bé)
  const caseList = cases as Record<string, unknown>[];
  if (caseList.length) {
    const cids = caseList.map((x) => String(x.id)).slice(0, 40);
    const items = await all<{ id: string; case_id: string; pet_id: string | null; item_key: string; status: string; label: string; due_days_before_flight: number | null; primary_pet: string | null }>(
      c.env.DB,
      `SELECT ci.id, ci.case_id, ci.pet_id, ci.item_key, ci.status, ci.label, ci.due_days_before_flight, cs.pet_id AS primary_pet,
              (SELECT COUNT(*) FROM attachments a WHERE a.checklist_item_id = ci.id AND a.deleted_at IS NULL) AS f
       FROM case_checklist_items ci JOIN cases cs ON cs.id = ci.case_id
       WHERE ci.case_id IN (${cids.map(() => "?").join(",")}) AND (ci.pet_id = ? OR (ci.pet_id IS NULL AND cs.pet_id = ?))
         AND IFNULL(ci.pet_hidden, 0) = 0 AND IFNULL(ci.kind_hidden, 0) = 0 AND IFNULL(ci.tpl_hidden, 0) = 0
         AND IFNULL(ci.species_hidden, 0) = 0 AND IFNULL(ci.rule_hidden, 0) = 0
       ORDER BY ci.sort_order`,
      ...cids, id, id,
    ).catch(() => []);
    for (const cs of caseList) {
      cs.req_items = items.filter((x) => x.case_id === cs.id).map((x) => ({ i: x.id, k: String(x.item_key || "").split("__")[0], p: x.pet_id || id, s: x.status, l: x.label, d: x.due_days_before_flight ?? null, f: Number((x as { f?: number }).f || 0) }));
    }
  }
  return c.json({ ok: true, data: redactForViewer({ ...row, owners, cases, tickets, attachments }, user) });
});

pets.post("/", requireWrite, async (c) => {
  const user = c.get("user");
  const body = await c.req.json<Record<string, unknown>>();
  const customerId = String(body.customer_id || "");
  const name = String(body.name || "").trim();
  const species = String(body.species || "");
  if (!customerId || !name) return c.json({ ok: false, error: "Thiếu khách hàng hoặc tên thú cưng" }, 400);
  if (!SPECIES.has(species)) {
    return c.json({ ok: false, error: "species phải là dog, cat hoặc other" }, 400);
  }
  if (body.sex && !SEXES.has(String(body.sex))) return c.json({ ok: false, error: "sex không hợp lệ" }, 400);
  const customer = await first(c.env.DB, "SELECT id FROM customers WHERE id = ?", customerId);
  if (!customer) return c.json({ ok: false, error: "Không tìm thấy khách hàng" }, 404);
  // Chống tạo trùng: cùng microchip (chặn) hoặc cùng tên trong các bé của khách (hỏi xác nhận).
  const dupPet = await findPetDuplicate(c.env.DB, { customerId, name, microchip: body.microchip_number });
  if (dupPet && !(dupPet.reason === "name_owner" && body.confirm_duplicate === true)) {
    return c.json(petDuplicateBody(dupPet), 409);
  }
  const now = nowIso();
  const record = {
    id: newId("pet"),
    customer_id: customerId,
    name,
    species,
    breed: body.breed ? String(body.breed) : null,
    sex: body.sex ? String(body.sex) : "unknown",
    date_of_birth: body.date_of_birth ? String(body.date_of_birth) : null,
    microchip_number: body.microchip_number ? String(body.microchip_number) : null,
    microchip_date: body.microchip_date ? String(body.microchip_date) : null,
    color: body.color ? String(body.color) : null,
    weight_kg: body.weight_kg != null && body.weight_kg !== "" ? Number(body.weight_kg) : null,
    notes: body.notes ? String(body.notes) : null,
    created_at: now,
    updated_at: now,
  };
  await run(
    c.env.DB,
    `INSERT INTO pets (
      id, customer_id, name, species, breed, sex, date_of_birth, microchip_number, microchip_date, color, weight_kg, notes, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    record.id,
    record.customer_id,
    record.name,
    record.species,
    record.breed,
    record.sex,
    record.date_of_birth,
    record.microchip_number,
    record.microchip_date,
    record.color,
    record.weight_kg,
    record.notes,
    record.created_at,
    record.updated_at,
  );
  // Trigger trg_pets_primary_owner đã tạo dòng chủ chính; đảm bảo nếu trigger chưa có.
  await run(
    c.env.DB,
    `INSERT OR IGNORE INTO pet_owners (id, pet_id, customer_id, relation, is_primary, created_by, created_at, updated_at)
     VALUES (?, ?, ?, 'primary', 1, ?, ?, ?)`,
    `po_${record.id}`,
    record.id,
    customerId,
    user.id,
    now,
    now,
  );
  await writeAudit(c.env.DB, {
    user,
    action: "create",
    entityType: "pet",
    entityId: record.id,
    summary: `Thêm bé ${name}`,
    after: record,
    request: c.req.raw,
  });
  return c.json({ ok: true, data: record }, 201);
});

pets.patch("/:id", requireWrite, async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const existing = await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM pets WHERE id = ?", id);
  if (!existing) return c.json({ ok: false, error: "Không tìm thấy thú cưng" }, 404);
  const body = await c.req.json<Record<string, unknown>>();
  if (body.species && !SPECIES.has(String(body.species))) return c.json({ ok: false, error: "species không hợp lệ" }, 400);
  if (body.sex && !SEXES.has(String(body.sex))) return c.json({ ok: false, error: "sex không hợp lệ" }, 400);
  if (body.microchip_number) {
    const dupChip = await findPetDuplicate(c.env.DB, { microchip: body.microchip_number, excludeId: id });
    if (dupChip) return c.json(petDuplicateBody(dupChip), 409);
  }
  if ("customer_id" in body && body.customer_id && body.customer_id !== existing.customer_id) {
    // Đổi chủ chính: dùng API chủ để giữ lịch sử nhiều chủ.
    const res = await setPrimaryOwner(c.env.DB, id, String(body.customer_id), user);
    if (res) return c.json({ ok: false, error: res }, 400);
  }
  const fields = [
    "name", "species", "breed", "sex", "date_of_birth", "microchip_number", "microchip_date",
    "microchip_implant_site", "color", "weight_kg", "notes",
  ] as const;
  const updates: string[] = [];
  const params: unknown[] = [];
  const after: Record<string, unknown> = { ...existing };
  if ("customer_id" in body && body.customer_id) after.customer_id = body.customer_id;
  for (const field of fields) {
    if (field in body) {
      updates.push(`${field} = ?`);
      const value = body[field] === "" || body[field] === undefined ? null : body[field];
      params.push(value);
      after[field] = value;
    }
  }
  if (!updates.length && !("customer_id" in body)) return c.json({ ok: false, error: "Không có trường nào để cập nhật" }, 400);
  const now = nowIso();
  if (updates.length) {
    updates.push("updated_at = ?");
    params.push(now, id);
    try {
      await run(c.env.DB, `UPDATE pets SET ${updates.join(", ")} WHERE id = ?`, ...params);
    } catch {
      return c.json({ ok: false, error: "Số microchip đã gắn với bé khác" }, 409);
    }
  }
  after.updated_at = now;
  await writeAudit(c.env.DB, {
    user,
    action: "update",
    entityType: "pet",
    entityId: id,
    summary: `Cập nhật bé ${String(existing.name)}`,
    before: existing,
    after,
    request: c.req.raw,
  });
  // v1.52: đổi loài thì mã ca (phần CHO/MEO/MIX) của các ca có bé này đổi theo
  if ("species" in body && String(body.species) !== String(existing.species)) {
    const cs = await all<{ id: string }>(c.env.DB,
      `SELECT DISTINCT cs.id FROM cases cs WHERE cs.pet_id = ? OR EXISTS (SELECT 1 FROM case_pets cp WHERE cp.case_id = cs.id AND cp.pet_id = ? AND cp.removed_at IS NULL)`, id, id);
    for (const r of cs) await refreshCaseNumber(c.env.DB, r.id, user.id).catch(() => null);
  }
  return c.json({ ok: true, data: after });
});

async function setPrimaryOwner(db: D1Database, petId: string, customerId: string, user: AppUser): Promise<string | null> {
  const cust = await first(db, "SELECT id FROM customers WHERE id = ?", customerId);
  if (!cust) return "Không tìm thấy khách hàng";
  const now = nowIso();
  await db.batch([
    db.prepare("UPDATE pet_owners SET is_primary = 0, relation = CASE WHEN relation = 'primary' THEN 'co_owner' ELSE relation END, updated_at = ? WHERE pet_id = ?").bind(now, petId),
    db.prepare(
      `INSERT INTO pet_owners (id, pet_id, customer_id, relation, is_primary, created_by, created_at, updated_at)
       VALUES (?, ?, ?, 'primary', 1, ?, ?, ?)
       ON CONFLICT (pet_id, customer_id) DO UPDATE SET relation = 'primary', is_primary = 1, updated_at = excluded.updated_at`,
    ).bind(newId("po"), petId, customerId, user.id, now, now),
    db.prepare("UPDATE pets SET customer_id = ?, updated_at = ? WHERE id = ?").bind(customerId, now, petId),
  ]);
  return null;
}

/** Danh sách chủ của bé. */
pets.get("/:id/owners", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const allowed = await referredCustomerIds(c.env.DB, user);
  try {
    assertViewerCanAccessAny(await petOwnerIds(c.env.DB, id), allowed);
  } catch (err) {
    return c.json({ ok: false, error: (err as Error).message }, 404);
  }
  let rows = await all<Record<string, unknown>>(
    c.env.DB,
    `SELECT po.*, cu.full_name, cu.phone, cu.email FROM pet_owners po JOIN customers cu ON cu.id = po.customer_id
     WHERE po.pet_id = ? ORDER BY po.is_primary DESC, cu.full_name`,
    id,
  );
  if (allowed) rows = rows.filter((o) => allowed.includes(String(o.customer_id)));
  return c.json({ ok: true, data: redactForViewer(rows, user) });
});

/** Gắn thêm một khách làm chủ / đồng sở hữu / người nhận hộ. */
pets.post("/:id/owners", requireWrite, async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const pet = await first<{ name: string }>(c.env.DB, "SELECT name FROM pets WHERE id = ?", id);
  if (!pet) return c.json({ ok: false, error: "Không tìm thấy thú cưng" }, 404);
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const customerId = String(body.customer_id || "");
  const relation = String(body.relation || "co_owner");
  if (!RELATIONS.has(relation)) return c.json({ ok: false, error: "relation phải là primary, co_owner, receiver hoặc other" }, 400);
  const cust = await first<{ full_name: string }>(c.env.DB, "SELECT full_name FROM customers WHERE id = ?", customerId);
  if (!cust) return c.json({ ok: false, error: "Không tìm thấy khách hàng" }, 404);
  const exists = await first(c.env.DB, "SELECT 1 AS x FROM pet_owners WHERE pet_id = ? AND customer_id = ?", id, customerId);
  if (exists) return c.json({ ok: false, error: "Khách này đã là chủ của bé" }, 409);
  const now = nowIso();
  if (relation === "primary" || body.is_primary) {
    await setPrimaryOwner(c.env.DB, id, customerId, user);
  } else {
    await run(
      c.env.DB,
      `INSERT INTO pet_owners (id, pet_id, customer_id, relation, is_primary, notes, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?)`,
      newId("po"),
      id,
      customerId,
      relation,
      body.notes ? String(body.notes) : null,
      user.id,
      now,
      now,
    );
  }
  await writeAudit(c.env.DB, {
    user,
    action: "link_owner",
    entityType: "pet",
    entityId: id,
    summary: `Gắn ${cust.full_name} (${relation}) cho bé ${pet.name}`,
    after: { pet_id: id, customer_id: customerId, relation },
    request: c.req.raw,
  });
  return c.json({ ok: true, data: { pet_id: id, customer_id: customerId, relation, is_primary: relation === "primary" ? 1 : 0 } }, 201);
});

pets.patch("/:id/owners/:customerId", requireWrite, async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const customerId = c.req.param("customerId");
  const existing = await first<Record<string, unknown>>(
    c.env.DB,
    "SELECT * FROM pet_owners WHERE pet_id = ? AND customer_id = ?",
    id,
    customerId,
  );
  if (!existing) return c.json({ ok: false, error: "Khách này chưa là chủ của bé" }, 404);
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const relation = body.relation ? String(body.relation) : String(existing.relation);
  if (!RELATIONS.has(relation)) return c.json({ ok: false, error: "relation không hợp lệ" }, 400);
  if (relation === "primary" || body.is_primary) {
    await setPrimaryOwner(c.env.DB, id, customerId, user);
  } else {
    if (Number(existing.is_primary) === 1) {
      return c.json({ ok: false, error: "Đây là chủ chính. Chọn chủ chính khác trước khi đổi vai trò." }, 400);
    }
    await run(
      c.env.DB,
      "UPDATE pet_owners SET relation = ?, notes = COALESCE(?, notes), updated_at = ? WHERE pet_id = ? AND customer_id = ?",
      relation,
      body.notes ? String(body.notes) : null,
      nowIso(),
      id,
      customerId,
    );
  }
  await writeAudit(c.env.DB, {
    user,
    action: "update_owner",
    entityType: "pet",
    entityId: id,
    summary: `Đổi vai trò chủ của bé`,
    before: existing,
    after: { relation, is_primary: relation === "primary" ? 1 : existing.is_primary },
    request: c.req.raw,
  });
  return c.json({ ok: true, data: { pet_id: id, customer_id: customerId, relation } });
});

pets.delete("/:id/owners/:customerId", requireWrite, async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const customerId = c.req.param("customerId");
  const existing = await first<Record<string, unknown>>(
    c.env.DB,
    "SELECT * FROM pet_owners WHERE pet_id = ? AND customer_id = ?",
    id,
    customerId,
  );
  if (!existing) return c.json({ ok: false, error: "Khách này chưa là chủ của bé" }, 404);
  if (Number(existing.is_primary) === 1) {
    return c.json({ ok: false, error: "Không gỡ chủ chính. Chọn chủ chính khác trước." }, 400);
  }
  const usedInCase = await first(c.env.DB, "SELECT 1 AS x FROM cases WHERE pet_id = ? AND customer_id = ?", id, customerId);
  if (usedInCase) return c.json({ ok: false, error: "Khách này đang đứng tên một hồ sơ của bé, không gỡ được" }, 400);
  await run(c.env.DB, "DELETE FROM pet_owners WHERE pet_id = ? AND customer_id = ?", id, customerId);
  await writeAudit(c.env.DB, {
    user,
    action: "unlink_owner",
    entityType: "pet",
    entityId: id,
    summary: "Gỡ chủ khỏi bé",
    before: existing,
    request: c.req.raw,
  });
  return c.json({ ok: true, data: { pet_id: id, customer_id: customerId, deleted: true } });
});

export { pets };
