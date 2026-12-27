import { Hono } from "hono";
import { writeAudit } from "../lib/audit";
import { all, first, run } from "../lib/db";
import { newId, nowIso } from "../lib/ids";
import type { AppUser } from "../lib/types";
import { hasPerm } from "../lib/permissions";
import { assertViewerCanAccessAny, isExternalViewer, petOwnerIds, referredCustomerIds } from "../lib/scope";
import { MAX_ATTACHMENT_BYTES, allowedFileType, contentDisposition, safeName } from "../lib/files";
import { requirePerm } from "../middleware/rbac";
import { isIdentityItem } from "../lib/owner-items";

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };

const attachments = new Hono<AppEnv>();

type Target = { case_id: string | null; pet_id: string | null; document_id: string | null; checklist_item_id: string | null; customer_id: string | null };

function httpError(status: number, message: string): Error {
  const err = new Error(message);
  (err as Error & { status: number }).status = status;
  return err;
}

/** Kiểm tra case / bé / mục checklist tồn tại, khớp nhau, và người xem được phép (đối tác chỉ khách mình giới thiệu). */
async function resolveTarget(db: D1Database, user: AppUser, input: Record<string, unknown>): Promise<Target> {
  let caseId = input.case_id ? String(input.case_id) : null;
  let petId = input.pet_id ? String(input.pet_id) : null;
  const documentId = input.document_id ? String(input.document_id) : null;
  const checklistItemId = input.checklist_item_id ? String(input.checklist_item_id) : null;
  if (checklistItemId) {
    const it = await first<{ case_id: string }>(db, "SELECT case_id FROM case_checklist_items WHERE id = ?", checklistItemId);
    if (!it) throw httpError(404, "Không tìm thấy mục checklist");
    if (caseId && caseId !== it.case_id) throw httpError(400, "Mục checklist không thuộc ca này");
    caseId = it.case_id;
  }
  if (documentId) {
    const doc = await first<{ case_id: string; pet_id: string | null }>(db, "SELECT case_id, pet_id FROM documents WHERE id = ?", documentId);
    if (!doc) throw httpError(404, "Không tìm thấy mục tài liệu");
    if (caseId && caseId !== doc.case_id) throw httpError(400, "Mục tài liệu không thuộc ca này");
    caseId = doc.case_id;
    petId = petId || doc.pet_id;
  }
  const customerId = input.customer_id ? String(input.customer_id) : null;
  if (!caseId && !petId && !customerId) throw httpError(400, "Cần chọn tệp thuộc ca, bé hoặc khách");
  const allowed = await referredCustomerIds(db, user);
  if (customerId && !caseId && !petId) {
    // v1.9: tệp gắn trực tiếp với ba mẹ (khách).
    const cu = await first(db, "SELECT id FROM customers WHERE id = ?", customerId);
    if (!cu) throw httpError(404, "Không tìm thấy khách");
    assertViewerCanAccessAny([customerId], allowed);
    return { case_id: null, pet_id: null, document_id: null, checklist_item_id: null, customer_id: customerId };
  }
  if (caseId) {
    const cs = await first<{ customer_id: string; pet_id: string }>(db, "SELECT customer_id, pet_id FROM cases WHERE id = ?", caseId);
    if (!cs) throw httpError(404, "Không tìm thấy ca");
    if (petId && petId !== cs.pet_id) throw httpError(400, "Bé không thuộc ca này");
    petId = petId || cs.pet_id;
    assertViewerCanAccessAny([cs.customer_id], allowed);
  } else if (petId) {
    const pet = await first(db, "SELECT id FROM pets WHERE id = ?", petId);
    if (!pet) throw httpError(404, "Không tìm thấy bé");
    assertViewerCanAccessAny(await petOwnerIds(db, petId), allowed);
  }
  return { case_id: caseId, pet_id: petId, document_id: documentId, checklist_item_id: checklistItemId, customer_id: null };
}

/** v1.78: gắn ảnh hộ chiếu vào hồ sơ hộ chiếu của khách: hộ chiếu ba mẹ chưa có ảnh thì gắn vào, chưa có hộ chiếu thì tạo mới.
    Đã có ảnh rồi thì thôi (tệp vẫn nằm trong Tệp của khách). */
export async function linkPassportPhoto(db: D1Database, user: AppUser, customerId: string, f: { key: string; name: string; type: string; size: number }) {
  const now = nowIso();
  const ps = await all<{ id: string; traveler_role: string; photo_r2_key: string | null }>(db,
    "SELECT id, traveler_role, photo_r2_key FROM customer_passports WHERE customer_id = ? ORDER BY CASE traveler_role WHEN 'primary' THEN 0 ELSE 1 END, created_at", customerId);
  const prim = ps.find((p) => p.traveler_role === "primary");
  if (prim && prim.photo_r2_key) return;
  if (prim) {
    await run(db, `UPDATE customer_passports SET photo_r2_key = ?, photo_file_name = ?, photo_content_type = ?, photo_size_bytes = ?, updated_by = ?, updated_at = ? WHERE id = ?`,
      f.key, f.name, f.type, f.size, user.id, now, prim.id);
    return;
  }
  const cu = await first<{ full_name: string }>(db, "SELECT full_name FROM customers WHERE id = ?", customerId);
  const nm = String(cu?.full_name || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toUpperCase().trim() || "BA ME";
  await run(db, `INSERT INTO customer_passports (id, customer_id, traveler_role, relation_note, full_name, photo_r2_key, photo_file_name, photo_content_type, photo_size_bytes, created_by, updated_by, created_at, updated_at)
     VALUES (?, ?, 'primary', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    newId("psp"), customerId, "Tạo tự động từ ảnh hộ chiếu tải ở tab Ca — bổ sung số hộ chiếu, ngày hết hạn", nm, f.key, f.name, f.type, f.size, user.id, user.id, now, now);
}

/** v1.75: mục giấy tờ tuỳ thân của ba mẹ (không phải của bé) */
export { isIdentityItem };

/** Gắn tệp vào mục checklist: mục đang "thiếu" tự chuyển "đã nhận". */
async function markChecklistReceived(db: D1Database, user: AppUser, itemId: string | null): Promise<void> {
  if (!itemId) return;
  const now = nowIso();
  await run(
    db,
    "UPDATE case_checklist_items SET status = 'received', received_at = COALESCE(received_at, ?), updated_by = ?, updated_at = ? WHERE id = ? AND status = 'missing'",
    now, user.id, now, itemId,
  );
}

async function assertCanSee(db: D1Database, user: AppUser, row: { case_id: string | null; pet_id: string | null; customer_id?: string | null; tally_submission_id?: string | null }): Promise<void> {
  const allowed = await referredCustomerIds(db, user);
  if (!row.case_id && !row.pet_id && row.customer_id) {
    if (allowed) assertViewerCanAccessAny([row.customer_id], allowed);
    return;
  }
  if (!row.case_id && !row.pet_id) {
    // Chỉ gắn với hồ sơ Tally chưa xử lý: cần quyền tally.review.
    if (!hasPerm(user, "tally.review")) throw httpError(404, "Không tìm thấy tệp");
    return;
  }
  if (!allowed) return;
  const ids: string[] = [];
  if (row.case_id) {
    const cs = await first<{ customer_id: string }>(db, "SELECT customer_id FROM cases WHERE id = ?", row.case_id);
    if (cs) ids.push(cs.customer_id);
  }
  if (row.pet_id) ids.push(...(await petOwnerIds(db, row.pet_id)));
  assertViewerCanAccessAny(ids, allowed);
}

const LIST_SELECT = `SELECT a.id, a.kind, a.case_id, a.pet_id, a.document_id, a.tally_submission_id, a.label, a.url,
       a.file_name, a.content_type, a.size_bytes, a.source, a.created_at, a.deleted_at, a.delete_reason, a.checklist_item_id, a.generated_kind,
       u.full_name AS uploaded_by_name, du.full_name AS deleted_by_name, d.title AS document_title, d.doc_type
  FROM attachments a
  LEFT JOIN users u ON u.id = a.uploaded_by
  LEFT JOIN users du ON du.id = a.deleted_by
  LEFT JOIN documents d ON d.id = a.document_id`;

/** Tệp của khách (bảng customer_attachments, 0013): cùng dạng dữ liệu với attachments. */
const CUSTOMER_SELECT = `SELECT a.id, a.kind, NULL AS case_id, NULL AS pet_id, NULL AS document_id, NULL AS tally_submission_id, a.customer_id, a.label, a.url,
       a.file_name, a.content_type, a.size_bytes, a.source, a.created_at, a.deleted_at, a.delete_reason, NULL AS checklist_item_id, NULL AS generated_kind,
       u.full_name AS uploaded_by_name, du.full_name AS deleted_by_name, NULL AS document_title, NULL AS doc_type
  FROM customer_attachments a
  LEFT JOIN users u ON u.id = a.uploaded_by
  LEFT JOIN users du ON du.id = a.deleted_by`;

/** Tìm tệp theo id ở attachments, nếu không có thì ở customer_attachments. */
async function findAttachment(db: D1Database, id: string): Promise<{ row: Record<string, string | null>; table: "attachments" | "customer_attachments" } | null> {
  const a = await first<Record<string, string | null>>(db, "SELECT * FROM attachments WHERE id = ?", id);
  if (a) return { row: a, table: "attachments" };
  const b = await first<Record<string, string | null>>(db, "SELECT * FROM customer_attachments WHERE id = ?", id);
  return b ? { row: b, table: "customer_attachments" } : null;
}

attachments.get("/", async (c) => {
  const user = c.get("user");
  const q = c.req.query();
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (q.tally_submission_id) {
    if (!hasPerm(user, "tally.review")) return c.json({ ok: false, error: "Không đủ quyền" }, 403);
    clauses.push("a.tally_submission_id = ?");
    params.push(q.tally_submission_id);
  } else {
    const target = await resolveTarget(c.env.DB, user, { case_id: q.case_id, pet_id: q.pet_id, document_id: q.document_id, customer_id: q.customer_id });
    if (target.customer_id) {
      const showDel = q.include_deleted === "1" && hasPerm(user, "documents.delete");
      const rows = await all(
        c.env.DB,
        `${CUSTOMER_SELECT} WHERE a.customer_id = ?${showDel ? "" : " AND a.deleted_at IS NULL"} ORDER BY a.created_at DESC`,
        target.customer_id,
      );
      return c.json({ ok: true, data: rows });
    }
    if (q.document_id) {
      clauses.push("a.document_id = ?");
      params.push(target.document_id);
    } else if (q.case_id) {
      clauses.push("(a.case_id = ? OR (a.case_id IS NULL AND a.pet_id = ?))");
      params.push(target.case_id, target.pet_id);
    } else {
      clauses.push("a.pet_id = ?");
      params.push(target.pet_id);
    }
  }
  const showDeleted = q.include_deleted === "1" && hasPerm(user, "documents.delete");
  if (!showDeleted) clauses.push("a.deleted_at IS NULL");
  const rows = await all(c.env.DB, `${LIST_SELECT} WHERE ${clauses.join(" AND ")} ORDER BY a.created_at DESC`, ...params);
  return c.json({ ok: true, data: rows });
});

/**
 * v1.99 · Kho tệp: mọi tệp / link của ca, bé và ba mẹ ở một chỗ (không phải mở từng ca).
 * Chỉ nhân viên (đối tác không vào được). Lọc: q (tên tệp, nhãn, mã ca, tên ba mẹ, tên bé),
 * type = image | pdf | other | link, mine = 1 (ca / khách tôi phụ trách hoặc tôi tải lên), limit ≤ 100, offset.
 * Không gồm tệp chỉ gắn với hồ sơ Tally chưa xử lý, không gồm tệp đã xoá.
 */
attachments.get("/all", async (c) => {
  const user = c.get("user");
  if (isExternalViewer(user)) return c.json({ ok: false, error: "Mục này dành cho nhân viên Petvisa" }, 403);
  const q = c.req.query();
  const limit = Math.max(1, Math.min(100, Number(q.limit || 60) || 60));
  const offset = Math.max(0, Number(q.offset || 0) || 0);
  const search = String(q.q || "").trim().toLowerCase();
  const type = String(q.type || "");
  const mine = q.mine === "1";
  const caseOwner = `cs.owner_sales_id = ?1 OR cs.owner_document_id = ?1 OR cs.owner_operation_id = ?1 OR cs.primary_owner_id = ?1`;
  const rows = await all(
    c.env.DB,
    `SELECT * FROM (
       SELECT a.id, 'case' AS owner_kind, a.kind, a.label, a.url, a.file_name, a.content_type, a.size_bytes, a.created_at,
              a.case_id, a.pet_id, a.checklist_item_id, cs.case_number, COALESCE(cs.customer_id, p.customer_id) AS customer_id,
              cu.full_name AS customer_name, COALESCE(p.name, pc.name) AS pet_name, cci.label AS item_label,
              u.full_name AS uploaded_by_name, a.uploaded_by,
              CASE WHEN a.uploaded_by = ?1 OR ${caseOwner} OR cu.owner_user_id = ?1 THEN 1 ELSE 0 END AS is_mine
         FROM attachments a
         LEFT JOIN cases cs ON cs.id = a.case_id
         LEFT JOIN pets p ON p.id = a.pet_id
         LEFT JOIN pets pc ON pc.id = cs.pet_id
         LEFT JOIN customers cu ON cu.id = COALESCE(cs.customer_id, p.customer_id)
         LEFT JOIN case_checklist_items cci ON cci.id = a.checklist_item_id
         LEFT JOIN users u ON u.id = a.uploaded_by
        WHERE a.deleted_at IS NULL AND (a.case_id IS NOT NULL OR a.pet_id IS NOT NULL)
       UNION ALL
       SELECT a.id, 'customer' AS owner_kind, a.kind, a.label, a.url, a.file_name, a.content_type, a.size_bytes, a.created_at,
              NULL, NULL, NULL, NULL, a.customer_id, cu.full_name, NULL, NULL,
              u.full_name, a.uploaded_by,
              CASE WHEN a.uploaded_by = ?1 OR cu.owner_user_id = ?1 THEN 1 ELSE 0 END
         FROM customer_attachments a
         LEFT JOIN customers cu ON cu.id = a.customer_id
         LEFT JOIN users u ON u.id = a.uploaded_by
        WHERE a.deleted_at IS NULL
     ) f
     WHERE (?2 = '' OR lower(COALESCE(f.file_name, '') || ' ' || COALESCE(f.label, '') || ' ' || COALESCE(f.case_number, '') || ' ' || COALESCE(f.customer_name, '') || ' ' || COALESCE(f.pet_name, '') || ' ' || COALESCE(f.item_label, '')) LIKE '%' || ?2 || '%')
       AND (?3 = '' OR (?3 = 'link' AND f.kind = 'link')
            OR (?3 = 'image' AND f.kind = 'file' AND lower(COALESCE(f.content_type, '')) LIKE 'image/%')
            OR (?3 = 'pdf' AND f.kind = 'file' AND (lower(COALESCE(f.content_type, '')) LIKE '%pdf%' OR lower(COALESCE(f.file_name, '')) LIKE '%.pdf'))
            OR (?3 = 'other' AND f.kind = 'file' AND lower(COALESCE(f.content_type, '')) NOT LIKE 'image/%' AND lower(COALESCE(f.content_type, '')) NOT LIKE '%pdf%' AND lower(COALESCE(f.file_name, '')) NOT LIKE '%.pdf'))
       AND (?4 = 0 OR f.is_mine = 1)
     ORDER BY f.created_at DESC
     LIMIT ?5 OFFSET ?6`,
    user.id, search, ["image", "pdf", "other", "link"].includes(type) ? type : "", mine ? 1 : 0, limit + 1, offset,
  );
  const more = rows.length > limit;
  return c.json({ ok: true, data: more ? rows.slice(0, limit) : rows, more, offset, limit });
});

/** v1.99 · Xoá mềm nhiều tệp một lần (Kho tệp). Kiểm quyền và ghi audit từng tệp như xoá một tệp. */
attachments.post("/bulk-delete", requirePerm("documents.delete"), async (c) => {
  const user = c.get("user");
  const body = await c.req.json<{ ids?: unknown; reason?: unknown }>().catch(() => ({} as { ids?: unknown; reason?: unknown }));
  const ids = Array.isArray(body.ids) ? [...new Set(body.ids.map((x) => String(x || "")).filter(Boolean))] : [];
  if (!ids.length) return c.json({ ok: false, error: "Chưa chọn tệp nào" }, 400);
  if (ids.length > 100) return c.json({ ok: false, error: "Mỗi lần xoá tối đa 100 tệp" }, 400);
  const reason = body.reason ? String(body.reason).slice(0, 500) : null;
  const done: string[] = [];
  const skipped: { id: string; error: string }[] = [];
  const now = nowIso();
  for (const id of ids) {
    const found = await findAttachment(c.env.DB, id);
    const row = found?.row;
    if (!found || !row || row.deleted_at) { skipped.push({ id, error: "Không tìm thấy tệp" }); continue; }
    try {
      await assertCanSee(c.env.DB, user, { case_id: row.case_id ?? null, pet_id: row.pet_id ?? null, customer_id: row.customer_id ?? null, tally_submission_id: row.tally_submission_id ?? null });
    } catch { skipped.push({ id, error: "Không tìm thấy tệp" }); continue; }
    await run(c.env.DB, `UPDATE ${found.table} SET deleted_at = ?, deleted_by = ?, delete_reason = ? WHERE id = ? AND deleted_at IS NULL`, now, user.id, reason, id);
    await writeAudit(c.env.DB, {
      user, action: "delete", entityType: "attachment", entityId: id, caseId: row.case_id ?? null,
      summary: `Xóa ${row.kind === "link" ? "link" : "tệp"} ${row.label || row.file_name || id} (Kho tệp)`, before: { ...row, r2_key: undefined },
      after: { deleted_at: now, reason }, request: c.req.raw,
    });
    done.push(id);
  }
  return c.json({ ok: true, data: { deleted: done, skipped } });
});

/** Tải tệp (multipart: file, case_id / pet_id / document_id, label) hoặc gắn link (JSON: kind=link, url, label). */
attachments.post("/", requirePerm("documents.upload"), async (c) => {
  const user = c.get("user");
  const ct = c.req.header("content-type") || "";
  const now = nowIso();
  if (ct.includes("multipart/form-data")) {
    const declared = Number(c.req.header("content-length") || 0);
    if (declared > MAX_ATTACHMENT_BYTES + 1024 * 1024) return c.json({ ok: false, error: "Tệp vượt quá 25 MB" }, 413);
    const form = await c.req.formData();
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) return c.json({ ok: false, error: "Thiếu tệp" }, 400);
    if (file.size > MAX_ATTACHMENT_BYTES) return c.json({ ok: false, error: "Tệp vượt quá 25 MB" }, 413);
    const mime = allowedFileType(file.name, file.type);
    if (!mime) return c.json({ ok: false, error: "Chỉ nhận PDF, JPG, PNG, HEIC, DOC, DOCX" }, 415);
    const input: Record<string, unknown> = {};
    for (const k of ["case_id", "pet_id", "document_id", "checklist_item_id", "customer_id", "label"]) {
      const v = form.get(k);
      if (typeof v === "string" && v.trim()) input[k] = v.trim();
    }
    const target = await resolveTarget(c.env.DB, user, input);
    /* v1.75: giấy tờ tuỳ thân của ba mẹ (hộ chiếu, CCCD…) thuộc dữ liệu KHÁCH, không phải dữ liệu ca:
       tải lên từ mục checklist của ca thì lưu vào tệp của khách, vẫn đánh dấu mục checklist "đã nhận". */
    let identityItem: string | null = null;
    if (target.checklist_item_id && target.case_id) {
      const it = await first<{ item_key: string; label: string; pet_id: string | null }>(c.env.DB,
        "SELECT item_key, label, pet_id FROM case_checklist_items WHERE id = ?", target.checklist_item_id);
      const cs = await first<{ customer_id: string; case_number: string }>(c.env.DB, "SELECT customer_id, case_number FROM cases WHERE id = ?", target.case_id);
      if (it && cs && isIdentityItem(it)) {
        identityItem = target.checklist_item_id;
        input.label = `${it.label}${cs.case_number ? ` · ${cs.case_number}` : ""}`;
        target.case_id = null; target.pet_id = null; target.document_id = null; target.checklist_item_id = null;
        target.customer_id = cs.customer_id;
      }
    }
    const id = newId("att");
    const key = `attachments/${target.case_id ? `cases/${target.case_id}` : target.pet_id ? `pets/${target.pet_id}` : `customers/${target.customer_id}`}/${id}/${safeName(file.name)}`;
    await c.env.FILES.put(key, await file.arrayBuffer(), {
      httpMetadata: { contentType: mime },
      customMetadata: { attachmentId: id, originalName: file.name, uploadedBy: user.id },
    });
    const rec = {
      id,
      kind: "file",
      ...target,
      label: input.label ? String(input.label) : file.name,
      r2_key: key,
      file_name: file.name,
      content_type: mime,
      size_bytes: file.size,
      source: "upload",
      uploaded_by: user.id,
      created_at: now,
    };
    if (rec.customer_id) {
      await run(
        c.env.DB,
        `INSERT INTO customer_attachments (id, customer_id, kind, label, r2_key, file_name, content_type, size_bytes, source, uploaded_by, created_at)
         VALUES (?, ?, 'file', ?, ?, ?, ?, ?, 'upload', ?, ?)`,
        id, rec.customer_id, rec.label, key, rec.file_name, mime, rec.size_bytes, user.id, now,
      );
    } else {
      await run(
        c.env.DB,
        `INSERT INTO attachments (id, kind, case_id, pet_id, document_id, checklist_item_id, label, r2_key, file_name, content_type, size_bytes, source, uploaded_by, created_at)
         VALUES (?, 'file', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'upload', ?, ?)`,
        id, rec.case_id, rec.pet_id, rec.document_id, rec.checklist_item_id, rec.label, key, rec.file_name, mime, rec.size_bytes, user.id, now,
      );
    }
    await markChecklistReceived(c.env.DB, user, rec.checklist_item_id || identityItem);
    /* v1.78: ảnh hộ chiếu ba mẹ tải ở tab Ca → gắn luôn vào mục "Hộ chiếu" của khách (dùng chung tệp, không chép lại) */
    if (identityItem && rec.customer_id && /hộ chiếu|passport/i.test(String(rec.label))) {
      await linkPassportPhoto(c.env.DB, user, rec.customer_id, { key, name: rec.file_name, type: mime, size: rec.size_bytes }).catch(() => undefined);
    }
    await writeAudit(c.env.DB, {
      user, action: "upload", entityType: "attachment", entityId: id, caseId: rec.case_id,
      summary: `Tải tệp ${file.name} (${Math.round(file.size / 1024)} KB)`, after: { ...rec, r2_key: undefined }, request: c.req.raw,
    });
    return c.json({ ok: true, data: rec }, 201);
  }
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const url = String(body.url || "").trim();
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return c.json({ ok: false, error: "Link không hợp lệ (cần http:// hoặc https://)" }, 400);
  }
  if (!["http:", "https:"].includes(parsed.protocol)) return c.json({ ok: false, error: "Link phải bắt đầu bằng http:// hoặc https://" }, 400);
  const target = await resolveTarget(c.env.DB, user, body);
  const id = newId("att");
  const isTally = /(^|\.)tally\.so$/i.test(parsed.hostname);
  const label = String(body.label || "").trim() || (isTally ? "Bài nộp Tally" : parsed.hostname);
  const rec = { id, kind: "link", ...target, label, url: parsed.toString(), source: "link", uploaded_by: user.id, created_at: now };
  if (rec.customer_id) {
    await run(
      c.env.DB,
      `INSERT INTO customer_attachments (id, customer_id, kind, label, url, source, uploaded_by, created_at) VALUES (?, ?, 'link', ?, ?, 'link', ?, ?)`,
      id, rec.customer_id, label, rec.url, user.id, now,
    );
  } else {
    await run(
      c.env.DB,
      `INSERT INTO attachments (id, kind, case_id, pet_id, document_id, checklist_item_id, label, url, source, uploaded_by, created_at)
       VALUES (?, 'link', ?, ?, ?, ?, ?, ?, 'link', ?, ?)`,
      id, rec.case_id, rec.pet_id, rec.document_id, rec.checklist_item_id, label, rec.url, user.id, now,
    );
  }
  await markChecklistReceived(c.env.DB, user, rec.checklist_item_id);
  await writeAudit(c.env.DB, {
    user, action: "link", entityType: "attachment", entityId: id, caseId: rec.case_id,
    summary: `Gắn link ca: ${label}`, after: rec, request: c.req.raw,
  });
  return c.json({ ok: true, data: rec }, 201);
});

/** Tải tệp qua Worker (kiểm quyền, không lộ URL R2). */
attachments.get("/:id/download", async (c) => {
  const user = c.get("user");
  const found = await findAttachment(c.env.DB, c.req.param("id"));
  const row = found?.row;
  if (!row || row.deleted_at) return c.json({ ok: false, error: "Không tìm thấy tệp" }, 404);
  await assertCanSee(c.env.DB, user, { case_id: row.case_id ?? null, pet_id: row.pet_id ?? null, customer_id: row.customer_id ?? null, tally_submission_id: row.tally_submission_id ?? null });
  if (row.kind === "link") return c.json({ ok: true, data: { url: row.url, label: row.label } });
  if (!row.r2_key) return c.json({ ok: false, error: "Tệp chưa có nội dung" }, 404);
  const obj = await c.env.FILES.get(row.r2_key);
  if (!obj) return c.json({ ok: false, error: "Không tìm thấy tệp trên R2" }, 404);
  const headers = new Headers();
  headers.set("Content-Type", row.content_type || obj.httpMetadata?.contentType || "application/octet-stream");
  headers.set("Content-Disposition", contentDisposition(row.file_name || "file", c.req.query("inline") === "1"));
  headers.set("Cache-Control", "private, no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  if (obj.size) headers.set("Content-Length", String(obj.size));
  return new Response(obj.body, { headers });
});

/** Xóa mềm: ẩn khỏi danh sách, giữ tệp trên R2 và ghi audit. */
attachments.delete("/:id", requirePerm("documents.delete"), async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const found = await findAttachment(c.env.DB, id);
  const row = found?.row;
  if (!found || !row || row.deleted_at) return c.json({ ok: false, error: "Không tìm thấy tệp" }, 404);
  await assertCanSee(c.env.DB, user, { case_id: row.case_id ?? null, pet_id: row.pet_id ?? null, customer_id: row.customer_id ?? null, tally_submission_id: row.tally_submission_id ?? null });
  const body = await c.req.json<{ reason?: string }>().catch(() => ({} as { reason?: string }));
  const now = nowIso();
  await run(c.env.DB, `UPDATE ${found.table} SET deleted_at = ?, deleted_by = ?, delete_reason = ? WHERE id = ?`, now, user.id, body.reason ? String(body.reason) : null, id);
  await writeAudit(c.env.DB, {
    user, action: "delete", entityType: "attachment", entityId: id, caseId: row.case_id ?? null,
    summary: `Xóa ${row.kind === "link" ? "link" : "tệp"} ${row.label || row.file_name || id}`, before: { ...row, r2_key: undefined },
    after: { deleted_at: now, reason: body.reason ?? null }, request: c.req.raw,
  });
  return c.json({ ok: true, data: { id, deleted_at: now } });
});

export { attachments };
