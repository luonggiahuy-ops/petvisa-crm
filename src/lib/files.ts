/** Giới hạn và kiểu tệp cho phép khi tải hồ sơ lên R2. */
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;

const EXT_MIME: Record<string, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  heic: "image/heic",
  heif: "image/heif",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

export const ALLOWED_EXTENSIONS = Object.keys(EXT_MIME);

export function extOf(name: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(name || "");
  return m ? m[1].toLowerCase() : "";
}

/** Trả về content-type chuẩn nếu tệp hợp lệ (theo phần mở rộng), ngược lại null. */
export function allowedFileType(fileName: string, mime?: string | null): string | null {
  const ext = extOf(fileName);
  if (!EXT_MIME[ext]) return null;
  const m = String(mime || "").toLowerCase();
  // Chặn tệp đổi đuôi rõ ràng là kiểu khác (vd. .pdf nhưng text/html).
  if (m && !["application/octet-stream", "binary/octet-stream"].includes(m)) {
    const okFamily =
      (ext === "pdf" && m === "application/pdf") ||
      (["jpg", "jpeg", "png", "heic", "heif"].includes(ext) && m.startsWith("image/")) ||
      (["doc", "docx"].includes(ext) && (m.includes("word") || m.includes("officedocument") || m === "application/zip"));
    if (!okFamily) return null;
  }
  return EXT_MIME[ext];
}

export function safeName(name: string): string {
  const cleaned = String(name || "file")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return (cleaned || "file").slice(-120);
}

export function contentDisposition(name: string, inline = false): string {
  const ascii = safeName(name);
  return `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name || ascii)}`;
}
