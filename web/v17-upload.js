/* Petvisa CRM v1.7: nén ảnh mặc định khi nhân viên tải lên + xem / in ảnh. */
(function () {
  const MAX_EDGE = 2000;
  const QUALITY = 0.8;
  const SKIP_BYTES = 300 * 1024;
  const IMAGE_RE = /\.(jpe?g|png|webp|heic|heif|gif|bmp|avif)$/i;
  const PREVIEW_RE = /\.(jpe?g|png|webp|heic|heif|gif|bmp|avif|pdf)$/i;

  function looksLikeImage(file) {
    if (!file) return false;
    const t = String(file.type || "").toLowerCase();
    if (t.startsWith("image/")) return true;
    if (t && t !== "application/octet-stream") return false;
    return IMAGE_RE.test(file.name || "");
  }
  function looksLikePdf(fileOrName, type) {
    const t = String(type || (fileOrName && fileOrName.type) || "").toLowerCase();
    const n = typeof fileOrName === "string" ? fileOrName : (fileOrName && fileOrName.name) || "";
    return t === "application/pdf" || /\.pdf$/i.test(n);
  }
  function formatBytes(n) {
    if (n == null || !Number.isFinite(Number(n))) return "";
    const v = Number(n);
    if (v < 1024) return `${v} B`;
    if (v < 1024 * 1024) return `${Math.round(v / 1024)} KB`;
    return `${(v / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
  }
  function baseName(name) {
    return String(name || "anh").replace(/\.[a-z0-9]+$/i, "");
  }

  async function decodeImage(file) {
    if (typeof createImageBitmap === "function") {
      try {
        return await createImageBitmap(file, { imageOrientation: "from-image" });
      } catch {
        try { return await createImageBitmap(file); } catch { /* HEIC hoặc kiểu không đọc được */ }
      }
    }
    return await new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("decode")); };
      img.src = url;
    });
  }

  async function blobFromCanvas(canvas, type, quality) {
    return new Promise((resolve) => canvas.toBlob((b) => resolve(b), type, quality));
  }

  /**
   * Nén ảnh nhân viên tải lên. PDF / DOC / tệp khác giữ nguyên.
   * Ảnh dưới 300 KB hoặc bản nén không nhỏ hơn: giữ nguyên.
   */
  async function compressStaffImage(file) {
    if (!file || !looksLikeImage(file)) return { file, note: "" };
    if (file.size < SKIP_BYTES) return { file, note: "" };
    let bmp;
    try { bmp = await decodeImage(file); }
    catch {
      return { file, note: "Không nén được ảnh này trên trình duyệt, đã giữ bản gốc." };
    }
    try {
      const srcW = bmp.width || bmp.naturalWidth || 0;
      const srcH = bmp.height || bmp.naturalHeight || 0;
      if (!srcW || !srcH) return { file, note: "" };
      const scale = Math.min(1, MAX_EDGE / Math.max(srcW, srcH));
      const w = Math.max(1, Math.round(srcW * scale));
      const h = Math.max(1, Math.round(srcH * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d", { alpha: false });
      if (!ctx) return { file, note: "" };
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(bmp, 0, 0, w, h);
      if (bmp.close) try { bmp.close(); } catch { /* */ }
      let out = await blobFromCanvas(canvas, "image/jpeg", QUALITY);
      if (typeof canvas.toBlob === "function") {
        const webp = await blobFromCanvas(canvas, "image/webp", QUALITY);
        // Chỉ dùng WebP nếu trình duyệt tạo được và nhỏ hơn JPEG — nhưng server hiện chỉ nhận jpg/png/heic.
        // Giữ JPEG để khớp giới hạn kiểu tệp phía máy chủ.
        if (webp && !out) out = webp;
      }
      if (!out) return { file, note: "" };
      if (out.size >= file.size) {
        return { file, note: `Giữ nguyên ảnh (bản nén không nhỏ hơn, ${formatBytes(file.size)}).` };
      }
      const name = `${baseName(file.name)}.jpg`;
      const compressed = new File([out], name, { type: "image/jpeg", lastModified: Date.now() });
      return {
        file: compressed,
        note: `Đã nén ảnh: ${formatBytes(file.size)} → ${formatBytes(compressed.size)}`,
      };
    } catch {
      return { file, note: "Không nén được ảnh này, đã giữ bản gốc." };
    }
  }

  async function prepareFormDataImages(fd) {
    if (!fd) return fd;
    const keys = [];
    const seen = new Set();
    for (const [k, v] of fd.entries()) {
      if (v instanceof File && !seen.has(k)) { keys.push(k); seen.add(k); }
    }
    const notes = [];
    for (const k of keys) {
      const files = fd.getAll(k).filter((v) => v instanceof File);
      if (!files.length) continue;
      const next = [];
      for (const f of files) {
        const r = await compressStaffImage(f);
        next.push(r.file);
        if (r.note) notes.push(r.note);
      }
      fd.delete(k);
      for (const f of next) fd.append(k, f, f.name);
    }
    fd._petvisaCompressNotes = notes;
    if (notes.length && typeof toast === "function") toast(notes.join(" · "));
    return fd;
  }

  function toastWithCompress(msg, fd) {
    const notes = (fd && fd._petvisaCompressNotes) || [];
    const text = [msg, ...notes].filter(Boolean).join(" · ");
    if (typeof toast === "function") toast(text);
    else if (text) console.log(text);
  }

  function previewKind(name, type) {
    if (looksLikePdf(name, type)) return "pdf";
    const t = String(type || "").toLowerCase();
    if (t.startsWith("image/")) return "image";
    if (PREVIEW_RE.test(name || "") && !/\.pdf$/i.test(name || "")) return "image";
    return "";
  }

  async function fetchAuthBlob(path) {
    const headers = new Headers();
    if (typeof state !== "undefined" && state.email) headers.set("X-Dev-Email", state.email);
    const res = await fetch(typeof apiUrl === "function" ? apiUrl(path) : path, { headers, credentials: "include" });
    if (!res.ok) {
      let msg = `Lỗi ${res.status}`;
      try { msg = (await res.json()).error || msg; } catch { /* */ }
      throw new Error(msg);
    }
    const blob = await res.blob();
    const type = blob.type || res.headers.get("content-type") || "";
    return { blob, type };
  }

  function printHtml(kind, url, title) {
    const safeTitle = String(title || "Tệp").replace(/[<>&"]/g, "");
    if (kind === "pdf") {
      return `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><title>${safeTitle}</title>
        <style>
          html,body{margin:0;height:100%;background:#fff}
          embed,iframe{border:0;width:100%;height:100%}
          .bar{position:fixed;top:8px;right:8px;z-index:2}
          .bar button{min-height:44px;min-width:44px;padding:8px 16px;font:700 15px Nunito,system-ui,sans-serif;background:#C2410C;color:#fff;border:0;border-radius:10px;cursor:pointer}
          @media print{.bar{display:none!important} html,body{height:auto}}
        </style></head><body>
        <div class="bar no-print"><button type="button" onclick="window.print()">In</button></div>
        <embed src="${url}" type="application/pdf" />
      </body></html>`;
    }
    return `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><title>${safeTitle}</title>
      <style>
        @page{size:A4;margin:10mm}
        html,body{margin:0;padding:0;background:#fff}
        .bar{padding:8px;text-align:right}
        .bar button{min-height:44px;min-width:44px;padding:8px 16px;font:700 15px Nunito,system-ui,sans-serif;background:#C2410C;color:#fff;border:0;border-radius:10px;cursor:pointer}
        .sheet{display:flex;align-items:center;justify-content:center;min-height:80vh;padding:0 10mm}
        img{max-width:100%;max-height:277mm;width:auto;height:auto;object-fit:contain}
        @media print{.bar{display:none!important} .sheet{min-height:0;padding:0} img{max-height:277mm}}
      </style></head><body>
      <div class="bar"><button type="button" onclick="window.print()">In</button></div>
      <div class="sheet"><img src="${url}" alt="${safeTitle}"></div>
    </body></html>`;
  }

  function openPrintWindow(kind, url, title) {
    // Không dùng feature "noopener": một số trình duyệt trả về null và không in được.
    const w = window.open("", "_blank");
    if (!w) {
      toast("Trình duyệt đang chặn cửa sổ in. Hãy cho phép cửa sổ mới, rồi bấm In lại.");
      return;
    }
    try { w.opener = null; } catch { /* */ }
    w.document.open();
    w.document.write(printHtml(kind, url, title));
    w.document.close();
    const img = w.document.querySelector("img");
    const go = () => { try { w.focus(); w.print(); } catch { /* */ } };
    if (kind === "image" && img && !img.complete) img.addEventListener("load", () => setTimeout(go, 50), { once: true });
    else setTimeout(go, kind === "pdf" ? 400 : 80);
  }

  async function openFilePreview(path, name, type) {
    try {
      const { blob, type: fetchedType } = await fetchAuthBlob(path);
      const mime = fetchedType || type || "";
      const kind = previewKind(name || "", mime);
      if (!kind) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url; a.download = name || "tep"; a.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        return;
      }
      const url = URL.createObjectURL(blob);
      const title = name || (kind === "pdf" ? "PDF" : "Ảnh");
      const body = kind === "pdf"
        ? `<iframe class="file-preview-frame" title="${esc(title)}" src="${url}"></iframe>`
        : `<img class="file-preview-img" alt="${esc(title)}" src="${url}" />`;
      openModal("Xem tệp", `
        <div class="file-preview">
          ${body}
          <div class="file-preview-actions">
            <button type="button" class="primary" id="btnFilePrint">In</button>
            <a class="secondary" id="btnFileDl" href="${url}" download="${esc(title)}">Tải về</a>
          </div>
        </div>`);
      const modal = $("modal");
      const cleanup = () => { URL.revokeObjectURL(url); };
      if (modal) {
        const obs = new MutationObserver(() => {
          if (!modal.classList.contains("open")) { cleanup(); obs.disconnect(); }
        });
        obs.observe(modal, { attributes: true, attributeFilter: ["class"] });
      }
      const printBtn = $("btnFilePrint");
      if (printBtn) {
        printBtn.addEventListener("click", () => openPrintWindow(kind, url, title));
      }
    } catch (err) {
      toast(err.message);
    }
  }

  function canPreviewName(name, type) {
    return Boolean(previewKind(name, type));
  }

  if (typeof openBlob15 === "function") {
    openBlob15 = function (path) { return openFilePreview(path); };
  }

  window.compressStaffImage = compressStaffImage;
  window.prepareFormDataImages = prepareFormDataImages;
  window.toastWithCompress = toastWithCompress;
  window.openFilePreview = openFilePreview;
  window.canPreviewName = canPreviewName;
  window.petvisaLooksLikeImage = looksLikeImage;
  window.petvisaFormatBytes = formatBytes;
})();
