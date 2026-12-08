import { Hono } from "hono";
import { writeAudit } from "../lib/audit";
import { all, first, run } from "../lib/db";
import { newId, nowIso } from "../lib/ids";
import { DOC_TYPES, type AppUser } from "../lib/types";
import { assertViewerCanAccess, redactForViewer, referredCustomerIds } from "../lib/scope";
import { requirePerm } from "../middleware/rbac";

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };

const documents = new Hono<AppEnv>();
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

documents.get("/", async (c) => {
  const caseId = c.req.query("case_id");
  if (!caseId) return c.json({ ok: false, error: "Thiếu case_id" }, 400);
  const user = c.get("user");
  const cse = await first<{ customer_id: string }>(c.env.DB, "SELECT customer_id FROM cases WHERE id = ?", caseId);
  if (!cse) return c.json({ ok: false, error: "Không tìm thấy hồ sơ" }, 404);
  const allowed = await referredCustomerIds(c.env.DB, user);
  try { assertViewerCanAccess(cse.customer_id, allowed); } catch (err) {
    return c.json({ ok: false, error: (err as Error).message }, 404);
  }
  const rows = await all(
    c.env.DB,
    `SELECT doc.*, doc.review_status AS status, u.full_name AS uploaded_by_name
     FROM documents doc
     LEFT JOIN users u ON u.id = doc.uploaded_by
     WHERE doc.case_id = ?
     ORDER BY doc.created_at DESC`,
    caseId,
  );
  return c.json({ ok: true, data: redactForViewer(rows, user) });
});

documents.get("/:id", async (c) => {
  const user = c.get("user");
  const row = await first<{ case_id: string }>(
    c.env.DB,
    "SELECT doc.*, doc.review_status AS status FROM documents doc WHERE id = ?",
    c.req.param("id"),
  );
  if (!row) return c.json({ ok: false, error: "Không tìm thấy tài liệu" }, 404);
  const cse = await first<{ customer_id: string }>(c.env.DB, "SELECT customer_id FROM cases WHERE id = ?", row.case_id);
  const allowed = await referredCustomerIds(c.env.DB, user);
  try { assertViewerCanAccess(cse?.customer_id, allowed); } catch (err) {
    return c.json({ ok: false, error: (err as Error).message }, 404);
  }
  return c.json({ ok: true, data: redactForViewer(row, user) });
});

documents.post("/", requirePerm("documents.upload"), async (c) => {
  const user = c.get("user");
  const contentType = c.req.header("content-type") || "";
  let caseId = "";
  let title = "";
  let docType = "other";
  let petId: string | null = null;
  let file: File | null = null;

  if (contentType.includes("multipart/form-data")) {
    const form = await c.req.formData();
    caseId = String(form.get("case_id") || "");
    title = String(form.get("title") || "").trim();
    docType = String(form.get("doc_type") || form.get("document_type_id") || "other");
    petId = form.get("pet_id") ? String(form.get("pet_id")) : null;
    const entry = form.get("file");
    if (entry instanceof File && entry.size > 0) file = entry;
  } else {
    const body = await c.req.json<Record<string, unknown>>();
    caseId = String(body.case_id || "");
    title = String(body.title || "").trim();
    docType = String(body.doc_type || body.document_type_id || "other");
    petId = body.pet_id ? String(body.pet_id) : null;
  }

  // allow leftover seed type codes by mapping
  const typeAliases: Record<string, string> = {
    dt_microchip: "microchip_cert",
    dt_rabies_vax: "rabies_vaccine",
    dt_titer: "titer",
    dt_health: "health_cert",
    dt_import: "import_permit",
    dt_owner_id: "owner_id",
  };
  docType = typeAliases[docType] || docType;
  if (!(DOC_TYPES as readonly string[]).includes(docType)) {
    return c.json({ ok: false, error: "doc_type không hợp lệ" }, 400);
  }
  if (!caseId || !title) return c.json({ ok: false, error: "Thiếu case_id hoặc title" }, 400);
  const caseRow = await first<{ id: string; pet_id: string }>(
    c.env.DB,
    "SELECT id, pet_id FROM cases WHERE id = ?",
    caseId,
  );
  if (!caseRow) return c.json({ ok: false, error: "Không tìm thấy hồ sơ" }, 404);
  if (!petId) petId = caseRow.pet_id;

  const id = newId("doc");
  const now = nowIso();
  let r2Key: string | null = null;
  let fileName: string | null = null;
  let mimeType: string | null = null;
  let sizeBytes: number | null = null;
  const reviewStatus = file ? "in_review" : "uploaded";

  if (file) {
    if (file.size > MAX_UPLOAD_BYTES) {
      return c.json({ ok: false, error: "Tệp vượt quá 25 MB" }, 413);
    }
    fileName = file.name;
    mimeType = file.type || "application/octet-stream";
    sizeBytes = file.size;
    r2Key = `cases/${caseId}/${id}/${safeName(fileName)}`;
    await c.env.FILES.put(r2Key, await file.arrayBuffer(), {
      httpMetadata: { contentType: mimeType },
      customMetadata: { documentId: id, originalName: fileName },
    });
  }

  const record = {
    id,
    case_id: caseId,
    pet_id: petId,
    doc_type: docType,
    title,
    review_status: reviewStatus,
    status: reviewStatus,
    r2_key: r2Key,
    file_name: fileName,
    content_type: mimeType,
    file_size_bytes: sizeBytes,
    uploaded_by: user.id,
    created_at: now,
    updated_at: now,
  };
  await run(
    c.env.DB,
    `INSERT INTO documents (
      id, case_id, pet_id, doc_type, title, review_status, r2_key, file_name,
      content_type, file_size_bytes, uploaded_by, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    record.id,
    record.case_id,
    record.pet_id,
    record.doc_type,
    record.title,
    record.review_status,
    record.r2_key,
    record.file_name,
    record.content_type,
    record.file_size_bytes,
    record.uploaded_by,
    record.created_at,
    record.updated_at,
  );
  await writeAudit(c.env.DB, {
    user,
    action: file ? "upload" : "create",
    entityType: "document",
    entityId: id,
    caseId,
    summary: `Tải tài liệu: ${title}`,
    after: record,
    request: c.req.raw,
  });
  return c.json({ ok: true, data: record }, 201);
});

documents.put("/:id/content", requirePerm("documents.upload"), async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const existing = await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM documents WHERE id = ?", id);
  if (!existing) return c.json({ ok: false, error: "Không tìm thấy tài liệu" }, 404);

  const headerType = c.req.header("content-type") || "";
  let file: File | ArrayBuffer | null = null;
  let fileName = c.req.header("x-file-name") || String(existing.file_name || "upload.bin");
  let mimeType = "application/octet-stream";
  let sizeBytes = 0;

  if (headerType.includes("multipart/form-data")) {
    const form = await c.req.formData();
    const entry = form.get("file");
    if (!(entry instanceof File) || entry.size === 0) {
      return c.json({ ok: false, error: "Thiếu tệp" }, 400);
    }
    file = entry;
    fileName = entry.name;
    mimeType = entry.type || mimeType;
    sizeBytes = entry.size;
  } else {
    const buf = await c.req.arrayBuffer();
    if (!buf.byteLength) return c.json({ ok: false, error: "Thiếu nội dung tệp" }, 400);
    file = buf;
    mimeType = headerType || mimeType;
    sizeBytes = buf.byteLength;
  }

  if (sizeBytes > MAX_UPLOAD_BYTES) {
    return c.json({ ok: false, error: "Tệp vượt quá 25 MB" }, 413);
  }

  const r2Key = `cases/${existing.case_id}/${id}/${safeName(fileName)}`;
  const body = file instanceof File ? await file.arrayBuffer() : file;
  await c.env.FILES.put(r2Key, body, {
    httpMetadata: { contentType: mimeType },
    customMetadata: { documentId: id, originalName: fileName },
  });
  const now = nowIso();
  await run(
    c.env.DB,
    `UPDATE documents
     SET r2_key = ?, file_name = ?, content_type = ?, file_size_bytes = ?,
         review_status = 'in_review', reviewed_by = NULL, reviewed_at = NULL, updated_at = ?
     WHERE id = ?`,
    r2Key,
    fileName,
    mimeType,
    sizeBytes,
    now,
    id,
  );
  const after = {
    ...existing,
    r2_key: r2Key,
    file_name: fileName,
    content_type: mimeType,
    file_size_bytes: sizeBytes,
    review_status: "in_review",
    status: "in_review",
    updated_at: now,
  };
  await writeAudit(c.env.DB, {
    user,
    action: "upload",
    entityType: "document",
    entityId: id,
    caseId: String(existing.case_id),
    summary: `Cập nhật tệp tài liệu ${id}`,
    before: existing,
    after,
    request: c.req.raw,
  });
  return c.json({ ok: true, data: after });
});

documents.get("/:id/content", async (c) => {
  const user = c.get("user");
  const meta = await first<{ case_id: string }>(c.env.DB, "SELECT case_id FROM documents WHERE id = ?", c.req.param("id"));
  if (!meta) return c.json({ ok: false, error: "Không tìm thấy tài liệu" }, 404);
  const cse = await first<{ customer_id: string }>(c.env.DB, "SELECT customer_id FROM cases WHERE id = ?", meta.case_id);
  const allowed = await referredCustomerIds(c.env.DB, user);
  try { assertViewerCanAccess(cse?.customer_id, allowed); } catch (err) {
    return c.json({ ok: false, error: (err as Error).message }, 404);
  }
  const existing = await first<{
    r2_key: string | null;
    file_name: string | null;
    content_type: string | null;
    title: string | null;
  }>(
    c.env.DB,
    "SELECT r2_key, file_name, content_type, title FROM documents WHERE id = ?",
    c.req.param("id"),
  );
  if (!existing) return c.json({ ok: false, error: "Không tìm thấy tài liệu" }, 404);
  if (!existing.r2_key) return c.json({ ok: false, error: "Tài liệu chưa có tệp trên R2" }, 404);
  const object = await c.env.FILES.get(existing.r2_key);
  if (!object) return c.json({ ok: false, error: "Không tìm thấy tệp trên R2" }, 404);
  const headers = new Headers();
  headers.set("Content-Type", existing.content_type || object.httpMetadata?.contentType || "application/octet-stream");
  headers.set(
    "Content-Disposition",
    `attachment; filename="${(existing.file_name || existing.title || "file").replace(/"/g, "")}"`,
  );
  return new Response(object.body, { headers });
});

documents.post("/:id/review", requirePerm("documents.review"), async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const body = await c.req.json<{ decision?: string; notes?: string }>();
  const decision = String(body.decision || "").toLowerCase();
  if (decision !== "approve" && decision !== "reject") {
    return c.json({ ok: false, error: "decision phải là approve hoặc reject" }, 400);
  }
  const existing = await first<Record<string, unknown>>(c.env.DB, "SELECT * FROM documents WHERE id = ?", id);
  if (!existing) return c.json({ ok: false, error: "Không tìm thấy tài liệu" }, 404);
  const reviewStatus = decision === "approve" ? "approved" : "rejected";
  const now = nowIso();
  await run(
    c.env.DB,
    `UPDATE documents
     SET review_status = ?, reviewed_by = ?, reviewed_at = ?, review_notes = ?, updated_at = ?
     WHERE id = ?`,
    reviewStatus,
    user.id,
    now,
    body.notes ? String(body.notes) : null,
    now,
    id,
  );
  const after = {
    ...existing,
    review_status: reviewStatus,
    status: reviewStatus,
    reviewed_by: user.id,
    reviewed_at: now,
    review_notes: body.notes ?? null,
    updated_at: now,
  };
  await writeAudit(c.env.DB, {
    user,
    action: "review",
    entityType: "document",
    entityId: id,
    caseId: String(existing.case_id),
    summary: `${decision} tài liệu ${String(existing.title || id)}`,
    before: { review_status: existing.review_status },
    after: { review_status: reviewStatus, notes: body.notes ?? null },
    request: c.req.raw,
  });
  return c.json({ ok: true, data: after });
});

function safeName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 120) || "file";
}

export { documents };
