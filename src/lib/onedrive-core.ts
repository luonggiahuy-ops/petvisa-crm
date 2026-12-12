/** Hàm thuần cho tài liệu OneDrive của ca (không gọi mạng), để kiểm thử bằng Node. */

export const OD_SIMPLE_MAX = 4 * 1024 * 1024;          // PUT thẳng tới Graph
export const OD_MAX_BYTES = 50 * 1024 * 1024;          // giới hạn mỗi tệp qua CRM
export const OD_CHUNK = 320 * 1024 * 16;               // 5 MiB, bội số 320 KiB theo yêu cầu Graph
export const OD_DEFAULT_ROOT = "Petvisa CRM/Ca";

const OD_EXT = new Set([
  "pdf", "jpg", "jpeg", "png", "heic", "heif", "webp",
  "doc", "docx", "xls", "xlsx", "csv", "txt",
]);

export function odExt(name: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(name || "");
  return m ? m[1].toLowerCase() : "";
}

export function odAllowedName(name: string): boolean {
  return OD_EXT.has(odExt(name));
}

/** Tên tệp / thư mục hợp lệ trên OneDrive: bỏ ký tự cấm, khoảng trắng đầu cuối, dấu chấm cuối. */
export function odSafeName(name: string): string {
  const cleaned = String(name || "")
    .replace(/[\u0000-\u001f"*:<>?/\\|#%]+/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/g, "");
  return (cleaned || "tep").slice(0, 180);
}

export function odRootPath(raw?: string | null): string {
  const parts = String(raw || OD_DEFAULT_ROOT)
    .split("/")
    .map((s) => odSafeName(s))
    .filter((s) => s && s !== "tep");
  return parts.length ? parts.join("/") : OD_DEFAULT_ROOT;
}

export function odCaseFolderPath(root: string | null | undefined, caseNumber: string): string {
  return `${odRootPath(root)}/${odSafeName(caseNumber)}`;
}

/** Mã hóa đường dẫn cho cú pháp root:/a/b: của Graph (giữ dấu /). */
export function odEncodePath(path: string): string {
  return path.split("/").map((s) => encodeURIComponent(s)).join("/");
}

export type CaseOwnerFields = {
  owner_sales_id?: string | null;
  owner_document_id?: string | null;
  owner_operation_id?: string | null;
  primary_owner_id?: string | null;
};

/** Admin hoặc nhân viên được giao trên ca (Sales, Giấy tờ, Vận hành, phụ trách chính). Đối tác luôn bị chặn. */
export function odCanAccess(
  user: { id: string; role: string; user_kind?: string | null } | null | undefined,
  c: CaseOwnerFields | null | undefined,
): boolean {
  if (!user || !c) return false;
  if (user.user_kind === "partner") return false;
  if (user.role === "admin") return true;
  const ids = [c.owner_sales_id, c.owner_document_id, c.owner_operation_id, c.primary_owner_id].filter(Boolean);
  return ids.includes(user.id);
}

/** Chia tệp lớn thành các khúc cho upload session: [start, endInclusive]. */
export function odChunks(total: number, chunk = OD_CHUNK): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let s = 0; s < total; s += chunk) out.push([s, Math.min(s + chunk, total) - 1]);
  return out;
}

export function odUploadMode(size: number): "simple" | "session" | "too_large" | "empty" {
  if (!size || size <= 0) return "empty";
  if (size > OD_MAX_BYTES) return "too_large";
  return size <= OD_SIMPLE_MAX ? "simple" : "session";
}
