/* Petvisa CRM v1.76 · Trình xem tệp chung (ảnh + PDF): phóng to / thu nhỏ, kéo, chụm 2 ngón, chạm 2 lần, In, Tải về.
   Thay cho openFilePreview (v17-upload) và pvPreviewFile (v39-quick) — mọi nút 👁 / xem tệp trong app đều mở ở đây.
   In: dựng trang in riêng từ ảnh / các trang PDF đã vẽ (chạy được cả trên iPhone, không phụ thuộc trình xem PDF của máy). */
(function () {
  "use strict";
  const e = (s) => (typeof esc === "function" ? esc(s) : String(s == null ? "" : s));
  const icon = (n, s) => (typeof ico === "function" ? ico(n, s || 18) : "");
  const MIN = 0.5, MAX = 5;
  let pdfLib = null;

  function kindOf(name, type) {
    const t = String(type || "").toLowerCase(), n = String(name || "").toLowerCase();
    if (t.includes("pdf") || /\.pdf$/.test(n)) return "pdf";
    if (t.startsWith("image/") || /\.(jpe?g|png|webp|gif|heic|heif|bmp)$/.test(n)) return "img";
    return "";
  }
  async function fetchBlob(url) {
    const headers = new Headers();
    if (typeof state !== "undefined" && state && state.email) headers.set("X-Dev-Email", state.email);
    const r = await fetch(url, { headers, credentials: "include" });
    if (!r.ok) { let m = `Lỗi ${r.status}`; try { m = (await r.json()).error || m; } catch { /* */ } throw new Error(m); }
    return { blob: await r.blob(), type: r.headers.get("content-type") || "" };
  }

  async function open(url, name, type) {
    const old = document.getElementById("pvViewer"); if (old) old.remove();
    const el = document.createElement("div");
    el.id = "pvViewer"; el.className = "pvv"; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "Xem tệp");
    el.innerHTML = `<div class="pvv-bar">
        <span class="pvv-name">${e(name || "Tệp")}</span>
        <div class="pvv-zoom" role="group" aria-label="Phóng to / thu nhỏ">
          <button type="button" class="pvv-btn" data-z="out" aria-label="Thu nhỏ">−</button>
          <button type="button" class="pvv-pct" data-z="fit" aria-label="Vừa màn hình" title="Vừa màn hình">100%</button>
          <button type="button" class="pvv-btn" data-z="in" aria-label="Phóng to">+</button>
        </div>
        <button type="button" class="pvv-btn" data-act="print" aria-label="In" title="In"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 9V3.5h10V9"/><rect x="3.5" y="9" width="17" height="8" rx="2"/><path d="M7 14h10v6.5H7z"/></svg><span class="pvv-lbl">In</span></button>
        <a class="pvv-btn" data-act="dl" aria-label="Tải về" title="Tải về" download>${icon("download", 18)}</a>
        <button type="button" class="pvv-btn pvv-x" data-act="close" aria-label="Đóng">×</button>
      </div>
      <div class="pvv-stage" id="pvvStage"><div class="pvv-content" id="pvvContent"><p class="pvv-msg">Đang mở…</p></div></div>`;
    document.body.appendChild(el);
    document.body.classList.add("pvv-open");
    const stage = el.querySelector("#pvvStage");
    const content = el.querySelector("#pvvContent");
    const pct = el.querySelector(".pvv-pct");
    let zoom = 1, kind = "", blobUrl = "", pdfDoc = null, renderedAt = 0, baseW = 0;
    const cleanup = [];
    const close = () => { el.remove(); document.body.classList.remove("pvv-open"); cleanup.forEach((f) => f()); if (blobUrl) URL.revokeObjectURL(blobUrl); };
    el.querySelector('[data-act="close"]').onclick = close;
    const onKey = (ev) => { if (ev.key === "Escape") close(); else if (ev.key === "+" || ev.key === "=") setZoom(zoom * 1.25); else if (ev.key === "-") setZoom(zoom / 1.25); };
    document.addEventListener("keydown", onKey); cleanup.push(() => document.removeEventListener("keydown", onKey));

    try {
      const got = await fetchBlob(url);
      kind = kindOf(name, type || got.type) || kindOf(name, got.type);
      blobUrl = URL.createObjectURL(got.blob);
      const dl = el.querySelector('[data-act="dl"]'); dl.href = blobUrl; dl.setAttribute("download", name || "tep");
      if (!kind) { content.innerHTML = `<p class="pvv-msg">Không xem trước được loại tệp này. Bấm ⬇ để tải về.</p>`; el.querySelector(".pvv-zoom").hidden = true; el.querySelector('[data-act="print"]').hidden = true; return; }
    } catch (err) { content.innerHTML = `<p class="pvv-msg">${e(err.message || "Không mở được tệp")}</p>`; return; }

    baseW = Math.min(stage.clientWidth - 16, kind === "pdf" ? 1000 : 2400);
    if (kind === "img") {
      content.innerHTML = `<img class="pvv-img" src="${blobUrl}" alt="${e(name || "")}" draggable="false" />`;
      const img = content.querySelector("img");
      await new Promise((r) => { img.onload = r; img.onerror = r; });
      /* ảnh vừa khít khung (theo chiều rộng hoặc cao) ở 100% */
      const fitW = Math.min(stage.clientWidth - 16, (stage.clientHeight - 16) * (img.naturalWidth / Math.max(1, img.naturalHeight)));
      baseW = Math.max(80, Math.min(fitW, img.naturalWidth * 2 || fitW));
    } else {
      try {
        if (!pdfLib) { pdfLib = await import("/vendor/pdfjs/pdf.min.mjs"); pdfLib.GlobalWorkerOptions.workerSrc = "/vendor/pdfjs/pdf.worker.min.mjs"; }
        pdfDoc = await pdfLib.getDocument({ url: blobUrl }).promise;
        content.innerHTML = "";
        await renderPdf(1);
      } catch { content.innerHTML = `<iframe class="pvv-frame" src="${blobUrl}" title="PDF"></iframe>`; pdfDoc = null; el.querySelector(".pvv-zoom").hidden = true; }
    }
    apply();

    async function renderPdf(z) {
      if (!pdfDoc) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const q = Math.min(4, Math.max(1, z)) * dpr;
      renderedAt = z;
      const n = Math.min(pdfDoc.numPages, 40);
      for (let i = 1; i <= n; i++) {
        if (!el.isConnected) return;
        const page = await pdfDoc.getPage(i);
        const v1 = page.getViewport({ scale: 1 });
        const vp = page.getViewport({ scale: (baseW / v1.width) * q });
        let cv = content.querySelector(`canvas[data-p="${i}"]`);
        if (!cv) { cv = document.createElement("canvas"); cv.dataset.p = String(i); cv.className = "pvv-page"; content.appendChild(cv); }
        const tmp = document.createElement("canvas"); tmp.width = vp.width; tmp.height = vp.height;
        await page.render({ canvasContext: tmp.getContext("2d"), viewport: vp }).promise;
        cv.width = tmp.width; cv.height = tmp.height; cv.getContext("2d").drawImage(tmp, 0, 0);
        cv.dataset.ratio = String(v1.height / v1.width);
      }
      if (pdfDoc.numPages > n && !content.querySelector(".pvv-more")) content.insertAdjacentHTML("beforeend", `<p class="pvv-msg pvv-more">Còn ${pdfDoc.numPages - n} trang — bấm ⬇ để tải bản đầy đủ</p>`);
      apply();
    }
    let reRender = null;
    function apply() {
      const w = Math.round(baseW * zoom);
      content.style.width = `${w}px`;
      content.querySelectorAll(".pvv-img, .pvv-page").forEach((n) => { n.style.width = `${w}px`; n.style.height = "auto"; });
      pct.textContent = `${Math.round(zoom * 100)}%`;
      if (pdfDoc && zoom > renderedAt * 1.15) { clearTimeout(reRender); reRender = setTimeout(() => renderPdf(zoom), 250); }
    }
    /* đổi mức phóng, giữ nguyên điểm đang nhìn (cx, cy: toạ độ trong khung) */
    function setZoom(z, cx, cy) {
      z = Math.max(MIN, Math.min(MAX, z));
      if (Math.abs(z - zoom) < 0.001) return;
      const r = stage.getBoundingClientRect();
      const px = cx == null ? stage.clientWidth / 2 : cx - r.left;
      const py = cy == null ? stage.clientHeight / 2 : cy - r.top;
      const fx = (stage.scrollLeft + px) / Math.max(1, content.offsetWidth);
      const fy = (stage.scrollTop + py) / Math.max(1, content.offsetHeight);
      zoom = z; apply();
      stage.scrollLeft = fx * content.offsetWidth - px;
      stage.scrollTop = fy * content.offsetHeight - py;
    }
    el.querySelector('[data-z="in"]').onclick = () => setZoom(zoom * 1.25);
    el.querySelector('[data-z="out"]').onclick = () => setZoom(zoom / 1.25);
    pct.onclick = () => { zoom = 1; apply(); stage.scrollTo(0, 0); };
    /* chạm / bấm 2 lần: 100% ↔ 250% */
    let lastTap = 0;
    stage.addEventListener("dblclick", (ev) => { ev.preventDefault(); setZoom(zoom > 1.2 ? 1 : 2.5, ev.clientX, ev.clientY); });
    /* Ctrl + lăn chuột (máy tính / bàn di chuột chụm) */
    stage.addEventListener("wheel", (ev) => { if (!ev.ctrlKey && !ev.metaKey) return; ev.preventDefault(); setZoom(zoom * Math.exp(-ev.deltaY * 0.0025), ev.clientX, ev.clientY); }, { passive: false });
    /* chụm 2 ngón trên điện thoại */
    const pts = new Map(); let pinch = null;
    stage.addEventListener("pointerdown", (ev) => {
      pts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (ev.pointerType === "touch" && pts.size === 1) { const now = Date.now(); if (now - lastTap < 300) setZoom(zoom > 1.2 ? 1 : 2.5, ev.clientX, ev.clientY); lastTap = now; }
      if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: zoom }; }
    });
    stage.addEventListener("pointermove", (ev) => {
      if (!pts.has(ev.pointerId)) return;
      pts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (pinch && pts.size === 2) { const [a, b] = [...pts.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); setZoom(pinch.z * (d / Math.max(1, pinch.d)), (a.x + b.x) / 2, (a.y + b.y) / 2); }
    });
    const up = (ev) => { pts.delete(ev.pointerId); if (pts.size < 2) pinch = null; };
    stage.addEventListener("pointerup", up); stage.addEventListener("pointercancel", up);
    /* kéo bằng chuột khi đã phóng to */
    let drag = null;
    stage.addEventListener("mousedown", (ev) => { if (ev.button !== 0) return; drag = { x: ev.clientX, y: ev.clientY, l: stage.scrollLeft, t: stage.scrollTop }; stage.classList.add("is-drag"); });
    const mm = (ev) => { if (!drag) return; stage.scrollLeft = drag.l - (ev.clientX - drag.x); stage.scrollTop = drag.t - (ev.clientY - drag.y); };
    const mu = () => { drag = null; stage.classList.remove("is-drag"); };
    window.addEventListener("mousemove", mm); window.addEventListener("mouseup", mu);
    cleanup.push(() => { window.removeEventListener("mousemove", mm); window.removeEventListener("mouseup", mu); });

    /* In */
    el.querySelector('[data-act="print"]').onclick = async () => {
      const btn = el.querySelector('[data-act="print"]');
      btn.disabled = true;
      try {
        let pages = [];
        if (kind === "img") pages = [blobUrl];
        else if (pdfDoc) {
          if (renderedAt < 1.5) await renderPdf(1.5);
          pages = [...content.querySelectorAll(".pvv-page")].map((c) => c.toDataURL("image/jpeg", 0.92));
        } else { window.open(blobUrl, "_blank"); return; }
        printPages(pages, name);
      } finally { btn.disabled = false; }
    };
  }

  function printPages(srcs, title) {
    const old = document.getElementById("pvPrintFrame"); if (old) old.remove();
    const f = document.createElement("iframe");
    f.id = "pvPrintFrame"; f.setAttribute("aria-hidden", "true");
    f.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
    document.body.appendChild(f);
    const doc = f.contentDocument;
    doc.open();
    doc.write(`<!doctype html><html><head><meta charset="utf-8"><title>${e(title || "In tệp")}</title>
      <style>@page{margin:8mm}html,body{margin:0;padding:0;background:#fff}
      .pg{page-break-after:always;break-after:page;display:flex;align-items:center;justify-content:center;height:100vh}
      .pg:last-child{page-break-after:auto;break-after:auto}
      img{max-width:100%;max-height:100%;object-fit:contain}</style></head><body>
      ${srcs.map((s) => `<div class="pg"><img src="${s}"></div>`).join("")}</body></html>`);
    doc.close();
    const imgs = [...doc.images];
    Promise.all(imgs.map((i) => (i.complete ? 1 : new Promise((r) => { i.onload = r; i.onerror = r; })))).then(() => {
      setTimeout(() => {
        try { f.contentWindow.focus(); f.contentWindow.print(); }
        catch { const w = window.open("", "_blank"); if (w) { w.document.write(doc.documentElement.outerHTML); w.document.close(); w.focus(); w.print(); } }
        setTimeout(() => f.remove(), 60000);
      }, 150);
    });
  }

  /* thay cho các trình xem cũ */
  window.pvViewerOpen = open;
  window.openFilePreview = function (path, name, type) { return open(path, name, type); };
  window.pvPreviewFile = function (a, kind) {
    const id = String(a.id || "");
    const url = id.startsWith("psp:") ? (() => { const [, cid, pid] = id.split(":"); return `/api/customers/${encodeURIComponent(cid)}/passports/${encodeURIComponent(pid)}/photo?inline=1`; })()
      : `/api/attachments/${encodeURIComponent(id)}/download?inline=1`;
    return open(url, a.file_name, kind === "pdf" ? "application/pdf" : kind === "img" ? "image/*" : "");
  };
})();
