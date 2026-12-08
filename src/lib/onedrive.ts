/** Microsoft Graph (client credentials) cho tài liệu ca trên OneDrive. Không log secret hay token. */
import {
  OD_CHUNK,
  OD_SIMPLE_MAX,
  odCaseFolderPath,
  odEncodePath,
  odRootPath,
  odSafeName,
} from "./onedrive-core";

const GRAPH = "https://graph.microsoft.com/v1.0";
let tokenCache: { key: string; token: string; exp: number } | null = null;

export class GraphError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function odConfigured(env: Env): boolean {
  return Boolean(env.MS_TENANT_ID && env.MS_CLIENT_ID && env.MS_CLIENT_SECRET && env.MS_DRIVE_USER);
}

async function token(env: Env): Promise<string> {
  const key = `${env.MS_TENANT_ID}:${env.MS_CLIENT_ID}`;
  if (tokenCache && tokenCache.key === key && tokenCache.exp > Date.now() + 60_000) return tokenCache.token;
  const body = new URLSearchParams({
    client_id: env.MS_CLIENT_ID || "",
    client_secret: env.MS_CLIENT_SECRET || "",
    scope: "https://graph.microsoft.com/.default",
    grant_type: "client_credentials",
  });
  const res = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(env.MS_TENANT_ID || "")}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!res.ok) {
    let code = "token_failed";
    try { code = ((await res.json()) as { error?: string }).error || code; } catch { /* */ }
    throw new GraphError(502, code, "Không lấy được quyền truy cập Microsoft Graph");
  }
  const j = (await res.json()) as { access_token: string; expires_in: number };
  tokenCache = { key, token: j.access_token, exp: Date.now() + (j.expires_in || 3000) * 1000 };
  return j.access_token;
}

function driveBase(env: Env): string {
  return `${GRAPH}/users/${encodeURIComponent(env.MS_DRIVE_USER || "")}/drive`;
}

async function graph(env: Env, path: string, init: RequestInit = {}): Promise<Response> {
  const t = await token(env);
  const headers = new Headers(init.headers || {});
  headers.set("Authorization", `Bearer ${t}`);
  return fetch(path.startsWith("http") ? path : `${driveBase(env)}${path}`, { ...init, headers });
}

async function graphJson<T>(env: Env, path: string, init: RequestInit = {}): Promise<T> {
  const res = await graph(env, path, init);
  if (!res.ok) throw await toError(res);
  return (await res.json()) as T;
}

async function toError(res: Response): Promise<GraphError> {
  let code = `http_${res.status}`;
  let msg = "Lỗi Microsoft Graph";
  try {
    const j = (await res.json()) as { error?: { code?: string; message?: string } };
    code = j.error?.code || code;
    msg = j.error?.message || msg;
  } catch { /* */ }
  const status = res.status === 404 ? 404 : res.status === 403 || res.status === 401 ? 502 : res.status >= 500 ? 502 : 400;
  return new GraphError(status, code, msg.slice(0, 200));
}

export type DriveItem = {
  id: string;
  name: string;
  size?: number;
  webUrl?: string;
  lastModifiedDateTime?: string;
  file?: { mimeType?: string };
  folder?: { childCount?: number };
  parentReference?: { id?: string; driveId?: string };
  image?: { width?: number; height?: number };
};

async function getByPath(env: Env, path: string): Promise<DriveItem | null> {
  const res = await graph(env, `/root:/${odEncodePath(path)}`);
  if (res.status === 404) return null;
  if (!res.ok) throw await toError(res);
  return (await res.json()) as DriveItem;
}

/** Tạo (nếu chưa có) từng cấp thư mục của đường dẫn, trả về thư mục cuối. */
export async function ensureFolderPath(env: Env, path: string): Promise<DriveItem> {
  const existing = await getByPath(env, path);
  if (existing) return existing;
  const parts = path.split("/");
  let parent: DriveItem | null = null;
  let cur = "";
  for (const name of parts) {
    cur = cur ? `${cur}/${name}` : name;
    const found = await getByPath(env, cur);
    if (found) { parent = found; continue; }
    const url = parent ? `/items/${parent.id}/children` : `/root/children`;
    const res = await graph(env, url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, folder: {}, "@microsoft.graph.conflictBehavior": "fail" }),
    });
    if (res.status === 409) {
      parent = await getByPath(env, cur);
      if (!parent) throw new GraphError(502, "conflict", "Không tạo được thư mục trên OneDrive");
      continue;
    }
    if (!res.ok) throw await toError(res);
    parent = (await res.json()) as DriveItem;
  }
  if (!parent) throw new GraphError(502, "no_folder", "Không tạo được thư mục trên OneDrive");
  return parent;
}

export function caseFolderPath(env: Env, caseNumber: string): string {
  return odCaseFolderPath(env.MS_ROOT_PATH, caseNumber);
}

export function rootPath(env: Env): string {
  return odRootPath(env.MS_ROOT_PATH);
}

export async function listChildren(env: Env, folderId: string): Promise<DriveItem[]> {
  const sel = "id,name,size,webUrl,lastModifiedDateTime,file,folder,parentReference";
  const out: DriveItem[] = [];
  let next: string | null = `/items/${encodeURIComponent(folderId)}/children?$select=${sel}&$top=200&$orderby=lastModifiedDateTime desc`;
  let guard = 0;
  while (next && guard++ < 5) {
    const j: { value: DriveItem[]; "@odata.nextLink"?: string } = await graphJson(env, next);
    out.push(...(j.value || []));
    next = j["@odata.nextLink"] || null;
  }
  return out;
}

export async function getItem(env: Env, itemId: string): Promise<DriveItem | null> {
  const res = await graph(env, `/items/${encodeURIComponent(itemId)}?$select=id,name,size,webUrl,file,folder,parentReference,lastModifiedDateTime,image`);
  if (res.status === 404) return null;
  if (!res.ok) throw await toError(res);
  return (await res.json()) as DriveItem;
}

/** Tải lên thư mục: ≤ 4 MB dùng PUT, lớn hơn dùng upload session theo khúc 5 MiB. Trùng tên thì OneDrive tự đổi tên. */
export async function uploadToFolder(env: Env, folderId: string, fileName: string, data: ArrayBuffer, contentType: string): Promise<DriveItem> {
  const name = odSafeName(fileName);
  const target = `/items/${encodeURIComponent(folderId)}:/${encodeURIComponent(name)}:`;
  if (data.byteLength <= OD_SIMPLE_MAX) {
    return graphJson<DriveItem>(env, `${target}/content?@microsoft.graph.conflictBehavior=rename`, {
      method: "PUT",
      headers: { "Content-Type": contentType || "application/octet-stream" },
      body: data,
    });
  }
  const session = await graphJson<{ uploadUrl: string }>(env, `${target}/createUploadSession`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ item: { "@microsoft.graph.conflictBehavior": "rename", name } }),
  });
  const total = data.byteLength;
  let last: DriveItem | null = null;
  for (let start = 0; start < total; start += OD_CHUNK) {
    const end = Math.min(start + OD_CHUNK, total) - 1;
    // uploadUrl đã ký sẵn, không gửi header Authorization.
    const res = await fetch(session.uploadUrl, {
      method: "PUT",
      headers: { "Content-Range": `bytes ${start}-${end}/${total}`, "Content-Length": String(end - start + 1) },
      body: data.slice(start, end + 1),
    });
    if (!res.ok && res.status !== 202) {
      await fetch(session.uploadUrl, { method: "DELETE" }).catch(() => undefined);
      throw await toError(res);
    }
    if (res.status === 200 || res.status === 201) last = (await res.json()) as DriveItem;
  }
  if (!last) throw new GraphError(502, "upload_incomplete", "Tải lên OneDrive chưa hoàn tất");
  return last;
}

/** Luồng nội dung tệp qua CRM: Graph trả 302 tới URL tải đã ký sẵn; tải URL đó không kèm token. */
export async function fetchContent(env: Env, itemId: string): Promise<Response> {
  const res = await graph(env, `/items/${encodeURIComponent(itemId)}/content`, { redirect: "manual" });
  if (res.status >= 300 && res.status < 400) {
    const loc = res.headers.get("location");
    if (!loc) throw new GraphError(502, "no_location", "OneDrive không trả đường tải tệp");
    const r2 = await fetch(loc);
    if (!r2.ok) throw await toError(r2);
    return r2;
  }
  if (!res.ok) throw await toError(res);
  return res;
}

export async function getDrive(env: Env): Promise<{ id: string; driveType: string }> {
  return graphJson(env, "");
}

/** PVCB-42: tạo thư mục con trong một thư mục. Trùng tên thì báo lỗi (409) để người dùng chọn tên khác. */
export async function createSubfolder(env: Env, parentId: string, name: string): Promise<DriveItem> {
  const res = await graph(env, `/items/${encodeURIComponent(parentId)}/children`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, folder: {}, "@microsoft.graph.conflictBehavior": "fail" }),
  });
  if (!res.ok) throw await toError(res);
  return (await res.json()) as DriveItem;
}

/** Tìm thư mục con theo tên (không phân biệt hoa thường). */
export async function findChildFolder(env: Env, parentId: string, name: string): Promise<DriveItem | null> {
  const kids = await listChildren(env, parentId);
  const n = name.toLocaleLowerCase("vi");
  return kids.find((k) => k.folder && k.name.toLocaleLowerCase("vi") === n) || null;
}

/** Chuyển một mục sang thư mục khác (không xóa). Trùng tên thì OneDrive tự đổi tên. */
export async function moveItem(env: Env, itemId: string, newParentId: string, newName?: string): Promise<DriveItem> {
  const body: Record<string, unknown> = { parentReference: { id: newParentId } };
  if (newName) body.name = newName;
  return graphJson<DriveItem>(env, `/items/${encodeURIComponent(itemId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

type ThumbSet = { small?: { url?: string }; medium?: { url?: string }; large?: { url?: string } };

/** URL ảnh thu nhỏ (đã ký sẵn, ngắn hạn) của Graph; null nếu Graph không tạo được. */
export async function getThumbnailUrl(env: Env, itemId: string, size: "small" | "medium" | "large" = "medium"): Promise<string | null> {
  const res = await graph(env, `/items/${encodeURIComponent(itemId)}/thumbnails`);
  if (res.status === 404) return null;
  if (!res.ok) throw await toError(res);
  const j = (await res.json()) as { value?: ThumbSet[] };
  const set = (j.value || [])[0];
  if (!set) return null;
  const order: Array<"small" | "medium" | "large"> = size === "large" ? ["large", "medium", "small"] : size === "small" ? ["small", "medium", "large"] : ["medium", "large", "small"];
  for (const k of order) if (set[k]?.url) return set[k]!.url!;
  return null;
}

/** Tải nội dung dạng PDF (Graph chuyển đổi Word/Excel/PowerPoint...). */
export async function fetchPdfContent(env: Env, itemId: string): Promise<Response> {
  const res = await graph(env, `/items/${encodeURIComponent(itemId)}/content?format=pdf`, { redirect: "manual" });
  if (res.status >= 300 && res.status < 400) {
    const loc = res.headers.get("location");
    if (!loc) throw new GraphError(502, "no_location", "OneDrive không trả đường tải tệp");
    const r2 = await fetch(loc);
    if (!r2.ok) throw await toError(r2);
    return r2;
  }
  if (!res.ok) throw await toError(res);
  return res;
}
