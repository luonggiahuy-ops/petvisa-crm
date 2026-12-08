/** Tài liệu ca trên OneDrive (Microsoft Graph). Chỉ Admin hoặc nhân viên được giao trên ca. */
import { Hono } from "hono";
import { writeAudit } from "../lib/audit";
import { all, first, run } from "../lib/db";
import { newId, nowIso } from "../lib/ids";
import type { AppUser } from "../lib/types";
import { contentDisposition } from "../lib/files";
import { OD_MAX_BYTES, odAllowedName, odCanAccess, odExt, odSafeName, odUploadMode } from "../lib/onedrive-core";
import {
  GraphError,
  caseFolderPath,
  createSubfolder,
  ensureFolderPath,
  fetchContent,
  fetchPdfContent,
  findChildFolder,
  getItem,
  getThumbnailUrl,
  listChildren,
  moveItem,
  odConfigured,
  uploadToFolder,
  type DriveItem,
} from "../lib/onedrive";

const OD_TRASH_NAME = "_Đã xoá";
const OFFICE_EXT = new Set(["doc", "docx", "xls", "xlsx"]);
const IMAGE_EXT = new Set(["jpg", "jpeg", "png", "gif", "webp", "heic", "heif", "bmp"]);

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };
export const caseOneDrive = new Hono<AppEnv>();

type CaseRow = {
  id: string;
  case_number: string;
  owner_sales_id: string | null;
  owner_document_id: string | null;
  owner_operation_id: string | null;
  primary_owner_id: string | null;
};
type FolderRow = { case_id: string; drive_id: string; item_id: string; web_url: string | null; path: string; created_at: string };

async function loadCase(db: D1Database, id: string): Promise<CaseRow | null> {
  return first<CaseRow>(
    db,
    "SELECT id, case_number, owner_sales_id, owner_document_id, owner_operation_id, primary_owner_id FROM cases WHERE id = ?",
    id,
  );
}

function deny(c: { json: (b: unknown, s: 403) => Response }) {
  return c.json({ ok: false, error: "Chỉ Admin hoặc nhân viên phụ trách ca được xem tài liệu OneDrive" }, 403);
}

function graphFail(err: unknown) {
  if (err instanceof GraphError) return { status: err.status, error: `OneDrive: ${err.message}`, code: err.code };
  return { status: 502, error: "Không kết nối được OneDrive", code: "network" };
}

async function ensureCaseFolder(env: Env, user: AppUser, kase: CaseRow, req: Request): Promise<FolderRow> {
  const existing = await first<FolderRow>(env.DB, "SELECT * FROM case_onedrive_folders WHERE case_id = ?", kase.id);
  if (existing) return existing;
  const path = caseFolderPath(env, kase.case_number || kase.id);
  const item = await ensureFolderPath(env, path);
  const row: FolderRow = {
    case_id: kase.id,
    drive_id: item.parentReference?.driveId || "",
    item_id: item.id,
    web_url: item.webUrl || null,
    path,
    created_at: nowIso(),
  };
  await run(
    env.DB,
    `INSERT OR IGNORE INTO case_onedrive_folders (case_id, drive_id, item_id, web_url, path, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    row.case_id, row.drive_id, row.item_id, row.web_url, row.path, user.id, row.created_at,
  );
  await writeAudit(env.DB, {
    user, action: "onedrive_folder_create", entityType: "case", entityId: kase.id, caseId: kase.id,
    summary: `Tạo thư mục OneDrive ${path}`, after: { path, item_id: item.id }, request: req,
  });
  return (await first<FolderRow>(env.DB, "SELECT * FROM case_onedrive_folders WHERE case_id = ?", kase.id)) || row;
}

/** Danh sách tệp: lấy trực tiếp từ OneDrive, ghép người tải lên từ bảng liên kết của CRM. */
caseOneDrive.get("/:id/onedrive", async (c) => {
  const user = c.get("user");
  const kase = await loadCase(c.env.DB, c.req.param("id"));
  if (!kase) return c.json({ ok: false, error: "Không tìm thấy ca" }, 404);
  if (!odCanAccess(user, kase)) return deny(c);
  const configured = odConfigured(c.env);
  const folder = await first<FolderRow>(c.env.DB, "SELECT * FROM case_onedrive_folders WHERE case_id = ?", kase.id);
  const links = await all<{ item_id: string; uploaded_by: string | null; uploaded_by_name: string | null; uploaded_at: string; name: string; size: number | null; web_url: string | null }>(
    c.env.DB,
    `SELECT f.item_id, f.uploaded_by, u.full_name AS uploaded_by_name, f.uploaded_at, f.name, f.size, f.web_url
       FROM case_onedrive_files f LEFT JOIN users u ON u.id = f.uploaded_by
      WHERE f.case_id = ? AND f.hidden_at IS NULL ORDER BY f.uploaded_at DESC`,
    kase.id,
  );
  const byItem = new Map(links.map((l) => [l.item_id, l]));
  let files: Array<Record<string, unknown>> = [];
  let warning: string | null = null;
  if (folder && configured) {
    try {
      const items = await listChildren(c.env, folder.item_id);
      files = items
        .filter((it) => it.file)
        .map((it) => ({
          item_id: it.id,
          name: it.name,
          size: it.size ?? null,
          modified_at: it.lastModifiedDateTime ?? null,
          web_url: it.webUrl ?? null,
          uploaded_by_name: byItem.get(it.id)?.uploaded_by_name ?? null,
          via_crm: byItem.has(it.id),
        }));
    } catch (err) {
      warning = graphFail(err).error;
      files = links.map((l) => ({ item_id: l.item_id, name: l.name, size: l.size, modified_at: l.uploaded_at, web_url: l.web_url, uploaded_by_name: l.uploaded_by_name, via_crm: true }));
    }
  }
  return c.json({
    ok: true,
    data: {
      configured,
      folder: folder ? { path: folder.path, web_url: folder.web_url, created_at: folder.created_at } : null,
      files,
      warning,
      max_bytes: OD_MAX_BYTES,
    },
  });
});

caseOneDrive.post("/:id/onedrive/folder", async (c) => {
  const user = c.get("user");
  const kase = await loadCase(c.env.DB, c.req.param("id"));
  if (!kase) return c.json({ ok: false, error: "Không tìm thấy ca" }, 404);
  if (!odCanAccess(user, kase)) return deny(c);
  if (!odConfigured(c.env)) return c.json({ ok: false, error: "Chưa cấu hình kết nối OneDrive" }, 503);
  try {
    const folder = await ensureCaseFolder(c.env, user, kase, c.req.raw);
    return c.json({ ok: true, data: { path: folder.path, web_url: folder.web_url } });
  } catch (err) {
    const f = graphFail(err);
    return c.json({ ok: false, error: f.error, code: f.code }, f.status as 400);
  }
});

/** Tải lên: thân yêu cầu là nội dung tệp, tên ở ?name=. Đi qua CRM để kiểm tra quyền và ghi nhật ký. */
caseOneDrive.post("/:id/onedrive/upload", async (c) => {
  const user = c.get("user");
  const kase = await loadCase(c.env.DB, c.req.param("id"));
  if (!kase) return c.json({ ok: false, error: "Không tìm thấy ca" }, 404);
  if (!odCanAccess(user, kase)) return deny(c);
  const rawName = String(c.req.query("name") || "").trim();
  if (!rawName) return c.json({ ok: false, error: "Thiếu tên tệp" }, 400);
  if (!odAllowedName(rawName)) return c.json({ ok: false, error: "Chỉ nhận PDF, ảnh, Word, Excel, CSV hoặc TXT" }, 400);
  const declared = Number(c.req.header("content-length") || 0);
  if (declared > OD_MAX_BYTES) return c.json({ ok: false, error: "Tệp lớn hơn 50 MB" }, 413);
  const data = await c.req.arrayBuffer();
  const mode = odUploadMode(data.byteLength);
  if (mode === "empty") return c.json({ ok: false, error: "Tệp rỗng" }, 400);
  if (mode === "too_large") return c.json({ ok: false, error: "Tệp lớn hơn 50 MB" }, 413);
  const ct = (c.req.header("content-type") || "application/octet-stream").split(";")[0];
  if (!odConfigured(c.env)) return c.json({ ok: false, error: "Chưa cấu hình kết nối OneDrive" }, 503);
  let item: DriveItem;
  let targetFolderId = "";
  let rootId = "";
  try {
    const folder = await ensureCaseFolder(c.env, user, kase, c.req.raw);
    rootId = folder.item_id;
    const r = await resolveCurrentFolder(c.env, folder, c.req.query("folder"));
    if (r.error) return c.json({ ok: false, error: r.error }, 404);
    targetFolderId = r.chain[r.chain.length - 1].id;
    item = await uploadToFolder(c.env, targetFolderId, odSafeName(rawName), data, ct);
  } catch (err) {
    const f = graphFail(err);
    return c.json({ ok: false, error: f.error, code: f.code }, f.status as 400);
  }
  const id = newId("odf");
  const at = nowIso();
  await run(
    c.env.DB,
    `INSERT INTO case_onedrive_files (id, case_id, item_id, name, web_url, size, content_type, uploaded_by, uploaded_at, parent_item_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(item_id) DO UPDATE SET name = excluded.name, web_url = excluded.web_url, size = excluded.size,
       uploaded_by = excluded.uploaded_by, uploaded_at = excluded.uploaded_at, hidden_at = NULL, parent_item_id = excluded.parent_item_id`,
    id, kase.id, item.id, item.name, item.webUrl ?? null, item.size ?? data.byteLength, ct, user.id, at,
    targetFolderId && targetFolderId !== rootId ? targetFolderId : null,
  );
  await writeAudit(c.env.DB, {
    user, action: "onedrive_upload", entityType: "case", entityId: kase.id, caseId: kase.id,
    summary: `Tải lên OneDrive: ${item.name}`,
    after: { item_id: item.id, name: item.name, size: item.size ?? data.byteLength, mode },
    request: c.req.raw,
  });
  return c.json({
    ok: true,
    data: { item_id: item.id, name: item.name, size: item.size ?? data.byteLength, web_url: item.webUrl ?? null, mode },
  }, 201);
});

/** Tải tệp qua CRM sau khi kiểm tra quyền: nhân viên không cần quyền OneDrive. */
caseOneDrive.get("/:id/onedrive/files/:itemId/content", async (c) => {
  const user = c.get("user");
  const kase = await loadCase(c.env.DB, c.req.param("id"));
  if (!kase) return c.json({ ok: false, error: "Không tìm thấy ca" }, 404);
  if (!odCanAccess(user, kase)) return deny(c);
  if (!odConfigured(c.env)) return c.json({ ok: false, error: "Chưa cấu hình kết nối OneDrive" }, 503);
  const folder = await first<FolderRow>(c.env.DB, "SELECT * FROM case_onedrive_folders WHERE case_id = ?", kase.id);
  if (!folder) return c.json({ ok: false, error: "Ca chưa có thư mục OneDrive" }, 404);
  try {
    const item = await getItem(c.env, c.req.param("itemId"));
    // PVCB-42: cho tải tệp trong thư mục con của ca; chặn tệp trong "_Đã xoá".
    const chain = item && item.file ? await chainToRoot(c.env, folder.item_id, item.id) : null;
    if (!item || !item.file || !chain || inTrash(chain, folder.item_id)) {
      return c.json({ ok: false, error: "Tệp không thuộc thư mục của ca" }, 404);
    }
    const res = await fetchContent(c.env, item.id);
    await writeAudit(c.env.DB, {
      user, action: "onedrive_download", entityType: "case", entityId: kase.id, caseId: kase.id,
      summary: `Tải xuống OneDrive: ${item.name}`, after: { item_id: item.id }, request: c.req.raw,
    });
    const inline = c.req.query("inline") === "1";
    const headers = new Headers();
    headers.set("Content-Type", item.file.mimeType || res.headers.get("content-type") || "application/octet-stream");
    if (item.size != null) headers.set("Content-Length", String(item.size));
    headers.set("Content-Disposition", contentDisposition(item.name, inline));
    headers.set("Cache-Control", "private, no-store");
    headers.set("X-Content-Type-Options", "nosniff");
    return new Response(res.body, { status: 200, headers });
  } catch (err) {
    const f = graphFail(err);
    return c.json({ ok: false, error: f.error, code: f.code }, f.status as 400);
  }
});

/* ======================= PVCB-42: thư mục con, ảnh thu nhỏ, xem trước, xóa mềm ======================= */

type SubfolderRow = { id: string; case_id: string; item_id: string; parent_item_id: string; name: string; kind: string };

/** Đi lên từ một mục tới thư mục gốc của ca. Trả về chuỗi [gốc ca, ..., mục] hoặc null nếu mục không thuộc ca. */
async function chainToRoot(env: Env, rootId: string, itemId: string): Promise<DriveItem[] | null> {
  const chain: DriveItem[] = [];
  let cur = await getItem(env, itemId);
  let guard = 0;
  while (cur && guard++ < 20) {
    chain.unshift(cur);
    if (cur.id === rootId) return chain;
    const pid = cur.parentReference?.id;
    if (!pid) return null;
    cur = await getItem(env, pid);
  }
  return null;
}

function inTrash(chain: DriveItem[], rootId: string): boolean {
  return chain.some((it) => it.id !== rootId && it.folder && it.name === OD_TRASH_NAME);
}

/** Thư mục hiện tại: ?folder= (mặc định gốc ca). Trả lỗi nếu không thuộc ca hoặc nằm trong _Đã xoá. */
async function resolveCurrentFolder(env: Env, root: FolderRow, folderParam: string | undefined): Promise<{ chain: DriveItem[]; error?: string }> {
  const id = String(folderParam || "").trim();
  if (!id || id === root.item_id) {
    const me = await getItem(env, root.item_id);
    return { chain: me ? [me] : [{ id: root.item_id, name: root.path.split("/").pop() || root.path }] };
  }
  const chain = await chainToRoot(env, root.item_id, id);
  if (!chain) return { chain: [], error: "Thư mục không thuộc ca này" };
  const cur = chain[chain.length - 1];
  if (!cur.folder) return { chain: [], error: "Đây không phải thư mục" };
  if (inTrash(chain, root.item_id)) return { chain: [], error: "Thư mục này đã được ẩn" };
  return { chain };
}

function fileKind(name: string, mime?: string): "image" | "pdf" | "office" | "other" {
  const ext = odExt(name);
  if (IMAGE_EXT.has(ext) || (mime || "").startsWith("image/")) return "image";
  if (ext === "pdf") return "pdf";
  if (OFFICE_EXT.has(ext)) return "office";
  return "other";
}

async function ensureTrashFolder(env: Env, root: FolderRow, caseId: string, user: AppUser): Promise<DriveItem> {
  const row = await first<SubfolderRow>(env.DB, "SELECT * FROM case_onedrive_subfolders WHERE case_id = ? AND kind = 'trash' LIMIT 1", caseId);
  if (row) {
    const it = await getItem(env, row.item_id);
    if (it && it.folder) return it;
  }
  let folder = await findChildFolder(env, root.item_id, OD_TRASH_NAME);
  if (!folder) folder = await createSubfolder(env, root.item_id, OD_TRASH_NAME);
  await run(
    env.DB,
    `INSERT OR IGNORE INTO case_onedrive_subfolders (id, case_id, item_id, parent_item_id, name, kind, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, 'trash', ?, ?)`,
    newId("ods"), caseId, folder.id, root.item_id, OD_TRASH_NAME, user.id, nowIso(),
  );
  return folder;
}

/** Danh sách trong một thư mục (gốc ca hoặc thư mục con): thư mục con + tệp, bỏ _Đã xoá và tệp đã ẩn. */
caseOneDrive.get("/:id/onedrive/browse", async (c) => {
  const user = c.get("user");
  const kase = await loadCase(c.env.DB, c.req.param("id"));
  if (!kase) return c.json({ ok: false, error: "Không tìm thấy ca" }, 404);
  if (!odCanAccess(user, kase)) return deny(c);
  if (!odConfigured(c.env)) return c.json({ ok: false, error: "Chưa cấu hình kết nối OneDrive" }, 503);
  const root = await first<FolderRow>(c.env.DB, "SELECT * FROM case_onedrive_folders WHERE case_id = ?", kase.id);
  if (!root) return c.json({ ok: true, data: { folder: null, breadcrumb: [], folders: [], files: [] } });
  try {
    const r = await resolveCurrentFolder(c.env, root, c.req.query("folder"));
    if (r.error) return c.json({ ok: false, error: r.error }, 404);
    const cur = r.chain[r.chain.length - 1];
    const items = await listChildren(c.env, cur.id);
    const links = await all<{ item_id: string; uploaded_by_name: string | null; hidden_at: string | null }>(
      c.env.DB,
      `SELECT f.item_id, u.full_name AS uploaded_by_name, f.hidden_at
         FROM case_onedrive_files f LEFT JOIN users u ON u.id = f.uploaded_by WHERE f.case_id = ?`,
      kase.id,
    );
    const byItem = new Map(links.map((l) => [l.item_id, l]));
    const folders = items
      .filter((it) => it.folder && it.name !== OD_TRASH_NAME)
      .map((it) => ({ item_id: it.id, name: it.name, child_count: it.folder?.childCount ?? null, modified_at: it.lastModifiedDateTime ?? null }))
      .sort((a, b) => a.name.localeCompare(b.name, "vi"));
    const files = items
      .filter((it) => it.file && !byItem.get(it.id)?.hidden_at)
      .map((it) => ({
        item_id: it.id,
        name: it.name,
        size: it.size ?? null,
        modified_at: it.lastModifiedDateTime ?? null,
        web_url: it.webUrl ?? null,
        mime: it.file?.mimeType ?? null,
        kind: fileKind(it.name, it.file?.mimeType),
        uploaded_by_name: byItem.get(it.id)?.uploaded_by_name ?? null,
        via_crm: byItem.has(it.id),
      }));
    const breadcrumb = r.chain.map((it, i) => ({ item_id: it.id, name: i === 0 ? kase.case_number || it.name : it.name }));
    return c.json({ ok: true, data: { folder: { item_id: cur.id, name: cur.name }, root_item_id: root.item_id, breadcrumb, folders, files } });
  } catch (err) {
    const f = graphFail(err);
    return c.json({ ok: false, error: f.error, code: f.code }, f.status as 400);
  }
});

/** Tạo thư mục con trong thư mục hiện tại. */
caseOneDrive.post("/:id/onedrive/subfolder", async (c) => {
  const user = c.get("user");
  const kase = await loadCase(c.env.DB, c.req.param("id"));
  if (!kase) return c.json({ ok: false, error: "Không tìm thấy ca" }, 404);
  if (!odCanAccess(user, kase)) return deny(c);
  if (!odConfigured(c.env)) return c.json({ ok: false, error: "Chưa cấu hình kết nối OneDrive" }, 503);
  const body = await c.req.json<{ name?: string; parent_item_id?: string }>().catch(() => ({} as { name?: string; parent_item_id?: string }));
  const raw = String(body.name || "").trim();
  if (!raw) return c.json({ ok: false, error: "Nhập tên thư mục" }, 400);
  const name = odSafeName(raw);
  if (name.startsWith("_") || name.toLocaleLowerCase("vi") === OD_TRASH_NAME.toLocaleLowerCase("vi")) {
    return c.json({ ok: false, error: "Tên thư mục không được bắt đầu bằng dấu _" }, 400);
  }
  try {
    const root = await ensureCaseFolder(c.env, user, kase, c.req.raw);
    const r = await resolveCurrentFolder(c.env, root, body.parent_item_id);
    if (r.error) return c.json({ ok: false, error: r.error }, 404);
    const parent = r.chain[r.chain.length - 1];
    if (await findChildFolder(c.env, parent.id, name)) return c.json({ ok: false, error: `Đã có thư mục "${name}" ở đây` }, 409);
    const item = await createSubfolder(c.env, parent.id, name);
    await run(
      c.env.DB,
      `INSERT OR IGNORE INTO case_onedrive_subfolders (id, case_id, item_id, parent_item_id, name, kind, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, 'user', ?, ?)`,
      newId("ods"), kase.id, item.id, parent.id, item.name, user.id, nowIso(),
    );
    await writeAudit(c.env.DB, {
      user, action: "onedrive_subfolder_create", entityType: "case", entityId: kase.id, caseId: kase.id,
      summary: `Tạo thư mục con OneDrive: ${item.name}`, after: { item_id: item.id, parent_item_id: parent.id }, request: c.req.raw,
    });
    return c.json({ ok: true, data: { item_id: item.id, name: item.name, parent_item_id: parent.id } }, 201);
  } catch (err) {
    const f = graphFail(err);
    return c.json({ ok: false, error: f.error, code: f.code }, f.status as 400);
  }
});

/** Ảnh thu nhỏ qua CRM (không lộ URL Graph). 404 nếu Graph không có ảnh thu nhỏ. */
caseOneDrive.get("/:id/onedrive/files/:itemId/thumb", async (c) => {
  const user = c.get("user");
  const kase = await loadCase(c.env.DB, c.req.param("id"));
  if (!kase) return c.json({ ok: false, error: "Không tìm thấy ca" }, 404);
  if (!odCanAccess(user, kase)) return deny(c);
  if (!odConfigured(c.env)) return c.json({ ok: false, error: "Chưa cấu hình kết nối OneDrive" }, 503);
  const root = await first<FolderRow>(c.env.DB, "SELECT * FROM case_onedrive_folders WHERE case_id = ?", kase.id);
  if (!root) return c.json({ ok: false, error: "Ca chưa có thư mục OneDrive" }, 404);
  try {
    const chain = await chainToRoot(c.env, root.item_id, c.req.param("itemId"));
    if (!chain || !chain[chain.length - 1].file || inTrash(chain, root.item_id)) return c.json({ ok: false, error: "Tệp không thuộc ca" }, 404);
    const url = await getThumbnailUrl(c.env, chain[chain.length - 1].id, "large");
    if (!url) return c.json({ ok: false, error: "Không có ảnh thu nhỏ" }, 404);
    const res = await fetch(url);
    if (!res.ok) return c.json({ ok: false, error: "Không tải được ảnh thu nhỏ" }, 502);
    const headers = new Headers();
    headers.set("Content-Type", res.headers.get("content-type") || "image/jpeg");
    headers.set("Cache-Control", "private, max-age=600");
    headers.set("X-Content-Type-Options", "nosniff");
    return new Response(res.body, { status: 200, headers });
  } catch (err) {
    const f = graphFail(err);
    return c.json({ ok: false, error: f.error, code: f.code }, f.status as 400);
  }
});

/** Xem trước: PDF/ảnh trả thẳng nội dung; Word/Excel được Graph chuyển sang PDF. Luôn qua kiểm tra quyền. */
caseOneDrive.get("/:id/onedrive/files/:itemId/preview", async (c) => {
  const user = c.get("user");
  const kase = await loadCase(c.env.DB, c.req.param("id"));
  if (!kase) return c.json({ ok: false, error: "Không tìm thấy ca" }, 404);
  if (!odCanAccess(user, kase)) return deny(c);
  if (!odConfigured(c.env)) return c.json({ ok: false, error: "Chưa cấu hình kết nối OneDrive" }, 503);
  const root = await first<FolderRow>(c.env.DB, "SELECT * FROM case_onedrive_folders WHERE case_id = ?", kase.id);
  if (!root) return c.json({ ok: false, error: "Ca chưa có thư mục OneDrive" }, 404);
  try {
    const chain = await chainToRoot(c.env, root.item_id, c.req.param("itemId"));
    const item = chain ? chain[chain.length - 1] : null;
    if (!chain || !item || !item.file || inTrash(chain, root.item_id)) return c.json({ ok: false, error: "Tệp không thuộc ca" }, 404);
    const kind = fileKind(item.name, item.file.mimeType);
    if (kind === "other") return c.json({ ok: false, error: "Loại tệp này chưa xem trước được" }, 415);
    const res = kind === "office" ? await fetchPdfContent(c.env, item.id) : await fetchContent(c.env, item.id);
    const headers = new Headers();
    headers.set("Content-Type", kind === "office" || kind === "pdf" ? "application/pdf" : item.file.mimeType || "application/octet-stream");
    const base = item.name.replace(/\.[^.]+$/, "");
    headers.set("Content-Disposition", contentDisposition(kind === "office" ? `${base}.pdf` : item.name, true));
    headers.set("Cache-Control", "private, no-store");
    headers.set("X-Content-Type-Options", "nosniff");
    return new Response(res.body, { status: 200, headers });
  } catch (err) {
    const f = graphFail(err);
    return c.json({ ok: false, error: f.error, code: f.code }, f.status as 400);
  }
});

/** Xóa = ẩn trong CRM + chuyển tệp vào thư mục "_Đã xoá" của ca trên OneDrive. Không xóa vĩnh viễn. */
caseOneDrive.post("/:id/onedrive/files/:itemId/delete", async (c) => {
  const user = c.get("user");
  const kase = await loadCase(c.env.DB, c.req.param("id"));
  if (!kase) return c.json({ ok: false, error: "Không tìm thấy ca" }, 404);
  if (!odCanAccess(user, kase)) return deny(c);
  if (!odConfigured(c.env)) return c.json({ ok: false, error: "Chưa cấu hình kết nối OneDrive" }, 503);
  const root = await first<FolderRow>(c.env.DB, "SELECT * FROM case_onedrive_folders WHERE case_id = ?", kase.id);
  if (!root) return c.json({ ok: false, error: "Ca chưa có thư mục OneDrive" }, 404);
  try {
    const chain = await chainToRoot(c.env, root.item_id, c.req.param("itemId"));
    const item = chain ? chain[chain.length - 1] : null;
    if (!chain || !item || !item.file) return c.json({ ok: false, error: "Tệp không thuộc thư mục của ca" }, 404);
    if (inTrash(chain, root.item_id)) return c.json({ ok: false, error: "Tệp này đã được xóa" }, 409);
    const trash = await ensureTrashFolder(c.env, root, kase.id, user);
    // Trùng tên trong "_Đã xoá" (tệp đã xóa trước đó cùng tên) -> thêm hậu tố ngày giờ, không ghi đè.
    let moved: DriveItem;
    try {
      moved = await moveItem(c.env, item.id, trash.id);
    } catch (err) {
      if (!(err instanceof GraphError) || !/exist|conflict|nameAlreadyExists/i.test(`${err.code} ${err.message}`)) throw err;
      const dot = item.name.lastIndexOf(".");
      const stem = dot > 0 ? item.name.slice(0, dot) : item.name;
      const ext = dot > 0 ? item.name.slice(dot) : "";
      const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
      moved = await moveItem(c.env, item.id, trash.id, odSafeName(`${stem} (${stamp})${ext}`));
    }
    const at = nowIso();
    const fromParent = chain.length >= 2 ? chain[chain.length - 2].id : root.item_id;
    await run(
      c.env.DB,
      `INSERT INTO case_onedrive_files (id, case_id, item_id, name, web_url, size, content_type, uploaded_by, uploaded_at, hidden_at, deleted_by, deleted_at, trash_item_id, parent_item_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(item_id) DO UPDATE SET hidden_at = excluded.hidden_at, deleted_by = excluded.deleted_by,
         deleted_at = excluded.deleted_at, trash_item_id = excluded.trash_item_id`,
      newId("odf"), kase.id, item.id, item.name, item.webUrl ?? null, item.size ?? null, item.file.mimeType ?? null,
      at, at, user.id, at, trash.id, fromParent === root.item_id ? null : fromParent,
    );
    await writeAudit(c.env.DB, {
      user, action: "onedrive_delete", entityType: "case", entityId: kase.id, caseId: kase.id,
      summary: `Xóa tệp OneDrive (chuyển vào ${OD_TRASH_NAME}): ${item.name}`,
      after: { item_id: item.id, trash_folder_id: trash.id, moved_name: moved.name }, request: c.req.raw,
    });
    return c.json({ ok: true, data: { item_id: item.id, name: item.name, trash_folder: OD_TRASH_NAME } });
  } catch (err) {
    const f = graphFail(err);
    return c.json({ ok: false, error: f.error, code: f.code }, f.status as 400);
  }
});
