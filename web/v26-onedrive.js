/* Petvisa CRM v1.34 · Tài liệu OneDrive trong chi tiết ca (Microsoft Graph, qua CRM).
   PVCB-42: kéo thả tải lên (máy tính), tiến độ từng tệp, thư mục con + breadcrumb, lưới ảnh thu nhỏ / danh sách,
   xóa mềm (ẩn trong CRM + chuyển vào "_Đã xoá" trên OneDrive), xem trước PDF / Word / ảnh. */
(function () {
  const MAX = 50 * 1024 * 1024;
  const ACCEPT = ".pdf,.jpg,.jpeg,.png,.heic,.heif,.webp,.doc,.docx,.xls,.xlsx,.csv,.txt";
  const VIEW_KEY = "pv-od-view";

  // Trạng thái theo ca đang mở
  const st = { caseId: null, folder: null, view: null, queue: [], data: null };

  function odCanSee(c) {
    if (!state.me || !c) return false;
    if (state.me.user_kind === "partner") return false;
    if (state.me.role === "admin") return true;
    const me = state.me.id;
    return [c.owner_sales_id, c.owner_document_id, c.owner_operation_id, c.primary_owner_id].some((x) => x && x === me);
  }
  window.pvOdCanSee = odCanSee;

  function size(n) {
    if (n === null || n === undefined) return "—";
    const v = Number(n);
    if (v < 1024) return v + " B";
    if (v < 1024 * 1024) return (v / 1024).toFixed(v < 10240 ? 1 : 0).replace(".", ",") + " KB";
    return (v / 1024 / 1024).toFixed(1).replace(".", ",") + " MB";
  }
  function extOf(name) { const m = /\.([a-z0-9]+)$/i.exec(name || ""); return m ? m[1].toUpperCase().slice(0, 4) : "TỆP"; }
  function kindOf(f) {
    if (f.kind) return f.kind;
    const e = extOf(f.name).toLowerCase();
    if (["jpg", "jpeg", "png", "gif", "webp", "heic", "heif"].includes(e)) return "image";
    if (e === "pdf") return "pdf";
    if (["doc", "docx", "xls", "xlsx"].includes(e)) return "office";
    return "other";
  }
  function viewMode() {
    if (st.view) return st.view;
    try { return localStorage.getItem(VIEW_KEY) === "list" ? "list" : "grid"; } catch { return "grid"; }
  }
  const base = (c) => `/api/cases/${encodeURIComponent(c.id)}/onedrive`;
  const fq = () => (st.folder ? `folder=${encodeURIComponent(st.folder)}` : "");

  async function fetchBlob(path) {
    const headers = new Headers();
    headers.set("X-Dev-Email", state.email);
    const res = await fetch(apiUrl(path), { headers, credentials: "include" });
    if (!res.ok) {
      let msg = `Lỗi ${res.status}`;
      try { msg = (await res.json()).error || msg; } catch { /* */ }
      const e = new Error(msg); e.status = res.status; throw e;
    }
    return res.blob();
  }

  function mount(c) {
    const body = $("drawerBody");
    if (!body) return null;
    let box = $("pvOdBox");
    if (box) return box;
    box = document.createElement("div");
    box.id = "pvOdBox";
    box.className = "pv-od";
    box.dataset.caseId = c.id;
    const h = document.createElement("h3");
    h.textContent = "Tài liệu OneDrive";
    h.className = "pv-od-h";
    const pane = $("pv-acc-body-docs");
    if (pane) {
      pane.insertBefore(box, pane.firstChild);
      pane.insertBefore(h, box);
    } else {
      const att = [...body.querySelectorAll("h3")].find((x) => /^Tệp và link hồ sơ/.test(x.textContent || ""));
      if (att) { att.parentNode.insertBefore(h, att); att.parentNode.insertBefore(box, att); }
      else { body.appendChild(h); body.appendChild(box); }
    }
    return box;
  }

  /* ---------------- icons ---------------- */
  const IC_FOLDER = `<svg viewBox="0 0 48 40" aria-hidden="true"><path d="M2 8a4 4 0 0 1 4-4h12l4 5h20a4 4 0 0 1 4 4v21a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4z" fill="#f2c27b"/><path d="M2 14h44v20a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4z" fill="#f7d59f"/></svg>`;
  function typeIcon(f) {
    const k = kindOf(f);
    const label = extOf(f.name);
    const cls = k === "pdf" ? "is-pdf" : k === "office" ? (label.startsWith("XL") ? "is-xls" : "is-doc") : k === "image" ? "is-img" : "is-other";
    return `<span class="pv-od-type ${cls}">${esc(label)}</span>`;
  }

  /* ---------------- render ---------------- */
  function crumbHtml(data) {
    const bc = data.breadcrumb || [];
    if (bc.length <= 1 && !(data.folders || []).length) return "";
    return `<nav class="pv-od-crumb" aria-label="Đường dẫn thư mục">${bc.map((b, i) => {
      const last = i === bc.length - 1;
      return `${i ? `<span class="pv-od-crumb-sep">/</span>` : ""}<button type="button" class="pv-od-crumb-b${last ? " is-cur" : ""}" data-od-folder="${esc(b.item_id)}"${last ? " disabled" : ""}>${esc(b.name)}</button>`;
    }).join("")}</nav>`;
  }

  const IC_EYE = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2.4 12s3.4-7 9.6-7 9.6 7 9.6 7-3.4 7-9.6 7-9.6-7-9.6-7z"/><circle cx="12" cy="12" r="2.8"/></svg>';
  const IC_DL = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11"/><path d="m7.2 11.2 4.8 4.8 4.8-4.8"/><path d="M5 19.5h14"/></svg>';
  const IC_TRASH = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 7h14"/><path d="M9.5 7V5.2A1.2 1.2 0 0 1 10.7 4h2.6a1.2 1.2 0 0 1 1.2 1.2V7"/><path d="M7 7l.8 12.2A1.5 1.5 0 0 0 9.3 20.5h5.4a1.5 1.5 0 0 0 1.5-1.3L17 7"/><path d="M10 11v6M14 11v6"/></svg>';
  const IC_WEB = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 5H7a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3"/><path d="M13 11l7-7"/><path d="M15 4h5v5"/></svg>';
  const IC_GRID = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="7" height="7" rx="1.2"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.2"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.2"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.2"/></svg>';
  const IC_LIST = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6h.01M4 12h.01M4 18h.01" stroke-width="2.4"/></svg>';

  function actsHtml(c, f) {
    const k = kindOf(f);
    const view = k !== "other" ? `<button type="button" class="pv-od-act" data-od-view="${esc(f.item_id)}" data-od-kind="${k}" data-od-name="${esc(f.name)}" aria-label="Xem" title="Xem">${IC_EYE}</button>` : "";
    const dl = `<button type="button" class="pv-od-act pv-od-dl" data-od-item="${esc(f.item_id)}" data-od-name="${esc(f.name)}" aria-label="Tải về" title="Tải về">${IC_DL}</button>`;
    const del = `<button type="button" class="pv-od-act pv-od-del" data-od-del="${esc(f.item_id)}" data-od-name="${esc(f.name)}" aria-label="Xóa" title="Xóa">${IC_TRASH}</button>`;
    const web = isAdmin() && f.web_url ? `<a class="pv-od-act pv-od-web" href="${esc(f.web_url)}" target="_blank" rel="noopener" aria-label="OneDrive" title="OneDrive">${IC_WEB}</a>` : "";
    return `${view}${dl}${del}${web}`;
  }

  function listHtml(c, data) {
    const folders = data.folders || [];
    const files = data.files || [];
    const fRows = folders.map((d) => `<li class="pv-od-row is-folder" data-od-folder="${esc(d.item_id)}" tabindex="0" role="button">
      <span class="pv-od-ic pv-od-ic-folder">${IC_FOLDER}</span>
      <span class="pv-od-main"><span class="pv-od-name">${esc(d.name)}</span><span class="pv-od-meta">Thư mục${d.child_count != null ? " · " + d.child_count + " mục" : ""}</span></span>
      <span class="pv-od-acts"><span class="pv-od-chev">›</span></span></li>`).join("");
    const rows = files.map((f) => `<li class="pv-od-row"><span class="pv-od-ic pv-od-ic-thumb" data-thumb-for="${esc(f.item_id)}">${typeIcon(f)}</span>
      <span class="pv-od-main"><span class="pv-od-name" title="${esc(f.name)}">${esc(f.name)}</span>
      <span class="pv-od-meta">${esc(size(f.size))} · ${esc(d(f.modified_at))}${f.uploaded_by_name ? " · " + esc(f.uploaded_by_name) : ""}</span></span>
      <span class="pv-od-acts">${actsHtml(c, f)}</span></li>`).join("");
    return `<ul class="pv-od-list">${fRows}${rows}</ul>`;
  }

  function gridHtml(c, data) {
    const folders = data.folders || [];
    const files = data.files || [];
    const fCards = folders.map((d) => `<div class="pv-od-card is-folder" data-od-folder="${esc(d.item_id)}" tabindex="0" role="button">
      <div class="pv-od-thumb pv-od-thumb-folder">${IC_FOLDER}</div>
      <div class="pv-od-card-name" title="${esc(d.name)}">${esc(d.name)}</div>
      <div class="pv-od-card-meta">Thư mục${d.child_count != null ? " · " + d.child_count + " mục" : ""}</div></div>`).join("");
    const cards = files.map((f) => {
      const k = kindOf(f);
      return `<div class="pv-od-card" data-od-card="${esc(f.item_id)}">
      <div class="pv-od-thumb" data-thumb-for="${esc(f.item_id)}" ${k !== "other" ? `data-od-view="${esc(f.item_id)}" data-od-kind="${k}" data-od-name="${esc(f.name)}"` : ""}>${typeIcon(f)}</div>
      <div class="pv-od-card-name" title="${esc(f.name)}">${esc(f.name)}</div>
      <div class="pv-od-card-meta">${esc(size(f.size))}${f.uploaded_by_name ? " · " + esc(f.uploaded_by_name) : ""}</div>
      <div class="pv-od-card-acts">${actsHtml(c, f)}</div></div>`;
    }).join("");
    return `<div class="pv-od-grid">${fCards}${cards}</div>`;
  }

  function queueHtml() {
    if (!st.queue.length) return "";
    return `<ul class="pv-od-queue">${st.queue.map((q, i) => `<li class="pv-od-q is-${q.status}">
      <span class="pv-od-q-name" title="${esc(q.name)}">${esc(q.name)}</span>
      <span class="pv-od-q-pct">${q.status === "error" ? "Lỗi" : q.status === "done" ? "Xong" : q.pct + "%"}</span>
      <span class="pv-od-q-track"><i style="width:${q.status === "done" ? 100 : q.pct}%"></i></span>
      ${q.error ? `<span class="pv-od-q-err">${esc(q.error)}</span>` : ""}</li>`).join("")}</ul>`;
  }

  function render(c, box) {
    const data = st.data || {};
    if (data.configured === false) { box.innerHTML = `<p class="muted small">Chưa cấu hình kết nối OneDrive.</p>`; return; }
    const rootFolder = data._rootFolder;
    const view = viewMode();
    const folders = data.folders || [];
    const files = data.files || [];
    const atRoot = !data.breadcrumb || data.breadcrumb.length <= 1;
    let html = `<div class="pv-od-bar">
      <span class="pv-od-path small muted">${rootFolder ? esc(rootFolder.path) : "Chưa có thư mục cho ca này"}</span>
      <span class="pv-od-btns">
        ${rootFolder ? "" : `<button type="button" class="small secondary" id="pvOdFolder">Tạo thư mục OneDrive</button>`}
        ${rootFolder ? `<button type="button" class="small secondary" id="pvOdNewFolder">+ Thư mục</button>` : ""}
        <label class="small primary pv-od-up" id="pvOdUpLbl">Tải tệp lên<input type="file" id="pvOdFile" multiple accept="${ACCEPT}" hidden></label>
      </span></div>`;
    html += crumbHtml(data);
    html += `<div class="pv-od-drop" id="pvOdDrop">
      <div class="pv-od-tools">
        <span class="small muted">${folders.length ? folders.length + " thư mục · " : ""}${files.length} tệp</span>
        <span class="pv-od-toggle" role="group" aria-label="Kiểu hiển thị">
          <button type="button" class="pv-od-tg${view === "grid" ? " is-on" : ""}" data-od-view-mode="grid" aria-pressed="${view === "grid"}" aria-label="Lưới" title="Lưới">${IC_GRID}</button>
          <button type="button" class="pv-od-tg${view === "list" ? " is-on" : ""}" data-od-view-mode="list" aria-pressed="${view === "list"}" aria-label="Danh sách" title="Danh sách">${IC_LIST}</button>
        </span>
      </div>`;
    html += queueHtml();
    if (data.warning) html += `<p class="small pv-od-warn">${esc(data.warning)}</p>`;
    if (rootFolder && (folders.length || files.length)) html += view === "grid" ? gridHtml(c, data) : listHtml(c, data);
    else if (rootFolder) html += `<p class="muted small pv-od-empty">${atRoot ? "Thư mục còn trống." : "Thư mục này còn trống."}</p>`;
    html += `<div class="pv-od-drophint" aria-hidden="true">Thả tệp vào đây để tải lên${atRoot ? "" : " thư mục này"}</div>`;
    html += `</div>`;
    html += `<p class="muted small pv-od-note">Tệp lưu trên OneDrive Petvisa, mỗi tệp tối đa 50 MB.<span class="pv-od-dnd-note"> Kéo thả tệp vào khung để tải lên.</span></p>`;
    box.innerHTML = html;
    bind(c, box);
    loadThumbs(c, box);
  }

  /* ---------------- thumbnails ---------------- */
  const thumbCache = new Map(); // item_id -> blob url | null
  async function loadThumbs(c, box) {
    const slots = [...box.querySelectorAll("[data-thumb-for]")];
    for (const s of slots) {
      const id = s.dataset.thumbFor;
      const f = ((st.data && st.data.files) || []).find((x) => x.item_id === id);
      if (!f || kindOf(f) === "other") continue;
      if (thumbCache.has(id)) { const u = thumbCache.get(id); if (u) paintThumb(s, u, f); continue; }
      fetchBlob(`${base(c)}/files/${encodeURIComponent(id)}/thumb`).then((b) => {
        const u = URL.createObjectURL(b);
        thumbCache.set(id, u);
        if (s.isConnected) paintThumb(s, u, f);
      }).catch(() => { thumbCache.set(id, null); });
    }
  }
  function paintThumb(slot, url, f) {
    const img = document.createElement("img");
    img.src = url;
    img.alt = f.name;
    img.loading = "lazy";
    slot.innerHTML = "";
    slot.appendChild(img);
    slot.classList.add("has-thumb");
  }

  /* ---------------- upload ---------------- */
  function uploadOne(c, q) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      const folder = st.folder ? `&folder=${encodeURIComponent(st.folder)}` : "";
      xhr.open("POST", apiUrl(`${base(c)}/upload?name=${encodeURIComponent(q.file.name)}${folder}`));
      xhr.withCredentials = true;
      xhr.setRequestHeader("X-Dev-Email", state.email);
      xhr.setRequestHeader("Content-Type", q.file.type || "application/octet-stream");
      xhr.upload.onprogress = (e) => {
        if (!e.lengthComputable) return;
        q.pct = Math.min(90, Math.round((e.loaded / e.total) * 90));
        if (e.loaded >= e.total) q.saving = true;
        paintQueue();
      };
      xhr.onload = () => {
        let j = null;
        try { j = JSON.parse(xhr.responseText); } catch { /* */ }
        if (xhr.status >= 200 && xhr.status < 300) resolve(j && j.data);
        else reject(new Error((j && j.error) || `Lỗi ${xhr.status}`));
      };
      xhr.onerror = () => reject(new Error("Mất kết nối khi tải lên"));
      xhr.send(q.file);
    });
  }
  function paintQueue() {
    const box = $("pvOdBox");
    if (!box) return;
    const old = box.querySelector(".pv-od-queue");
    const html = queueHtml();
    if (old) { if (html) old.outerHTML = html; else old.remove(); }
    else if (html) { const tools = box.querySelector(".pv-od-tools"); if (tools) tools.insertAdjacentHTML("afterend", html); }
  }
  let running = false;
  async function runQueue(c) {
    if (running) return;
    running = true;
    try {
      for (;;) {
        const q = st.queue.find((x) => x.status === "waiting");
        if (!q) break;
        q.status = "uploading";
        paintQueue();
        try {
          await uploadOne(c, q);
          q.status = "done"; q.pct = 100;
        } catch (e) {
          q.status = "error"; q.error = e.message || "Tải lên chưa được";
        }
        paintQueue();
      }
    } finally {
      running = false;
    }
    const ok = st.queue.filter((x) => x.status === "done").length;
    const bad = st.queue.filter((x) => x.status === "error").length;
    if (ok) toast(ok > 1 ? `Đã tải lên ${ok} tệp` : "Đã tải lên OneDrive");
    await load(c);
    // giữ các dòng lỗi để nhân viên thấy; bỏ các dòng đã xong sau vài giây
    setTimeout(() => { st.queue = st.queue.filter((x) => x.status === "error"); paintQueue(); }, bad ? 15000 : 2500);
  }
  function addFiles(c, files) {
    const list = [...files];
    if (!list.length) return;
    for (const f of list) {
      const q = { file: f, name: f.name, pct: 0, status: "waiting", error: null };
      if (f.size > MAX) { q.status = "error"; q.error = "Lớn hơn 50 MB"; }
      if (!f.size) { q.status = "error"; q.error = "Tệp rỗng"; }
      st.queue.push(q);
    }
    paintQueue();
    runQueue(c);
  }

  /* ---------------- preview viewer ---------------- */
  function closeViewer() {
    const v = $("pvOdViewer");
    if (v) v.remove();
    document.body.classList.remove("pv-od-viewer-open");
  }
  async function openViewer(c, itemId, kind, name) {
    closeViewer();
    const v = document.createElement("div");
    v.id = "pvOdViewer";
    v.className = "pv-od-viewer";
    v.innerHTML = `<div class="pv-od-viewer-bar">
        <span class="pv-od-viewer-name" title="${esc(name)}">${esc(name)}</span>
        <span class="pv-od-viewer-acts">
          <button type="button" class="small secondary" data-v-dl>Tải về</button>
          <button type="button" class="pv-od-viewer-x" data-v-close aria-label="Đóng">×</button>
        </span></div>
      <div class="pv-od-viewer-body"><p class="pv-od-viewer-msg">Đang mở…</p></div>`;
    document.body.appendChild(v);
    document.body.classList.add("pv-od-viewer-open");
    v.querySelector("[data-v-close]").addEventListener("click", closeViewer);
    v.querySelector("[data-v-dl]").addEventListener("click", () => downloadFile(`${base(c)}/files/${encodeURIComponent(itemId)}/content`, name).catch(showError));
    const onKey = (e) => { if (e.key === "Escape") { closeViewer(); document.removeEventListener("keydown", onKey); } };
    document.addEventListener("keydown", onKey);
    const bodyEl = v.querySelector(".pv-od-viewer-body");
    try {
      if (kind === "image") {
        const blob = await fetchBlob(`${base(c)}/files/${encodeURIComponent(itemId)}/content?inline=1`);
        if (!v.isConnected) return;
        bodyEl.innerHTML = `<img class="pv-od-viewer-img" src="${URL.createObjectURL(blob)}" alt="${esc(name)}">`;
      } else {
        const blob = await fetchBlob(`${base(c)}/files/${encodeURIComponent(itemId)}/preview`);
        if (!v.isConnected) return;
        const pdf = blob.type === "application/pdf" ? blob : new Blob([blob], { type: "application/pdf" });
        const url = URL.createObjectURL(pdf);
        const note = kind === "office" ? `<p class="pv-od-viewer-note small">Bản xem trước do OneDrive chuyển sang PDF. Bố cục có thể khác bản gốc một chút.</p>` : "";
        bodyEl.innerHTML = `${note}<iframe class="pv-od-viewer-frame" src="${url}#view=FitH" title="${esc(name)}"></iframe>
          <p class="pv-od-viewer-fallback small">Nếu không thấy nội dung, bấm <a href="${url}" target="_blank" rel="noopener">mở trong tab mới</a> hoặc "Tải về".</p>`;
      }
    } catch (e) {
      bodyEl.innerHTML = `<p class="pv-od-viewer-msg">${esc(e.message || "Không mở được tệp")}</p>`;
    }
  }

  /* ---------------- delete (ẩn + chuyển vào _Đã xoá) ---------------- */
  function confirmDelete(c, itemId, name) {
    openModal("Xóa tệp?", `
      <p>Xóa <strong>${esc(name)}</strong> khỏi tài liệu của ca?</p>
      <p class="small muted">Tệp được ẩn khỏi CRM và chuyển vào thư mục "_Đã xoá" của ca trên OneDrive, không bị xóa vĩnh viễn. Admin lấy lại được trên OneDrive.</p>
      <div class="row-actions"><button type="button" class="primary" id="pvOdDelOk">Xóa tệp</button><button type="button" class="secondary" id="pvOdDelCancel">Hủy</button></div>`);
    $("pvOdDelCancel").addEventListener("click", () => closeModal());
    $("pvOdDelOk").addEventListener("click", async () => {
      const b = $("pvOdDelOk");
      b.disabled = true;
      try {
        await post(`${base(c)}/files/${encodeURIComponent(itemId)}/delete`);
        closeModal();
        toast(`Đã xóa ${name} (chuyển vào _Đã xoá)`);
        thumbCache.delete(itemId);
        await load(c);
      } catch (e) { modalError(e); b.disabled = false; }
    });
  }

  function newFolderModal(c) {
    openModal("Tạo thư mục", `
      <label>Tên thư mục<input id="pvOdFolderName" maxlength="120" placeholder="vd: Giấy tờ của bé" autocomplete="off"></label>
      <div class="row-actions"><button type="button" class="primary" id="pvOdFolderOk">Tạo thư mục</button><button type="button" class="secondary" id="pvOdFolderCancel">Hủy</button></div>`);
    const inp = $("pvOdFolderName");
    setTimeout(() => inp && inp.focus(), 50);
    $("pvOdFolderCancel").addEventListener("click", () => closeModal());
    const go = async () => {
      const name = (inp.value || "").trim();
      if (!name) { modalError(new Error("Nhập tên thư mục")); return; }
      try {
        await post(`${base(c)}/subfolder`, { name, parent_item_id: st.folder || undefined });
        closeModal();
        toast(`Đã tạo thư mục ${name}`);
        await load(c);
      } catch (e) { modalError(e); }
    };
    $("pvOdFolderOk").addEventListener("click", go);
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); go(); } });
  }

  /* ---------------- bind ---------------- */
  function bind(c, box) {
    const fb = $("pvOdFolder");
    if (fb) fb.addEventListener("click", async () => {
      fb.disabled = true;
      try { await post(`${base(c)}/folder`); toast("Đã tạo thư mục OneDrive"); await load(c); }
      catch (e) { showError(e); fb.disabled = false; }
    });
    const nf = $("pvOdNewFolder");
    if (nf) nf.addEventListener("click", () => newFolderModal(c));
    const inp = $("pvOdFile");
    if (inp) inp.addEventListener("change", () => {
      const files = [...(inp.files || [])];
      inp.value = "";
      addFiles(c, files);
    });
    box.querySelectorAll("[data-od-item]").forEach((b) => b.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      b.disabled = true;
      try { await downloadFile(`${base(c)}/files/${encodeURIComponent(b.dataset.odItem)}/content`, b.dataset.odName); }
      catch (e) { showError(e); }
      b.disabled = false;
    }));
    box.querySelectorAll("[data-od-view]").forEach((b) => b.addEventListener("click", (ev) => {
      ev.stopPropagation();
      openViewer(c, b.dataset.odView, b.dataset.odKind, b.dataset.odName);
    }));
    box.querySelectorAll("[data-od-del]").forEach((b) => b.addEventListener("click", (ev) => {
      ev.stopPropagation();
      confirmDelete(c, b.dataset.odDel, b.dataset.odName);
    }));
    box.querySelectorAll("[data-od-folder]").forEach((b) => {
      const go = () => { if (b.disabled) return; st.folder = b.dataset.odFolder; st.queue = st.queue.filter((q) => q.status !== "done"); load(c); };
      b.addEventListener("click", go);
      b.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
    });
    box.querySelectorAll("[data-od-view-mode]").forEach((b) => b.addEventListener("click", () => {
      st.view = b.dataset.odViewMode;
      try { localStorage.setItem(VIEW_KEY, st.view); } catch { /* */ }
      render(c, box);
    }));
    // Kéo thả (máy tính)
    const dz = box.querySelector("#pvOdDrop");
    if (dz) {
      let depth = 0;
      const hasFiles = (e) => e.dataTransfer && [...(e.dataTransfer.types || [])].includes("Files");
      dz.addEventListener("dragenter", (e) => { if (!hasFiles(e)) return; e.preventDefault(); depth++; dz.classList.add("is-drag"); });
      dz.addEventListener("dragover", (e) => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = "copy"; });
      dz.addEventListener("dragleave", () => { depth = Math.max(0, depth - 1); if (!depth) dz.classList.remove("is-drag"); });
      dz.addEventListener("drop", (e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        depth = 0;
        dz.classList.remove("is-drag");
        addFiles(c, e.dataTransfer.files || []);
      });
    }
  }

  async function load(c) {
    const box = $("pvOdBox");
    if (!box || box.dataset.caseId !== c.id) return;
    try {
      const top = await api(`${base(c)}`);
      if (!state.currentCase || state.currentCase.id !== c.id) return;
      const rootFolder = top.data.folder;
      let data;
      if (rootFolder && top.data.configured) {
        try {
          const r = await api(`${base(c)}/browse${st.folder ? `?folder=${encodeURIComponent(st.folder)}` : ""}`);
          data = r.data;
        } catch (e) {
          if (st.folder) { st.folder = null; const r = await api(`${base(c)}/browse`); data = r.data; }
          else throw e;
        }
      } else {
        data = { folders: [], files: [], breadcrumb: [] };
      }
      data.configured = top.data.configured;
      data._rootFolder = rootFolder;
      st.data = data;
      render(c, box);
    } catch (e) {
      if (e.status === 403) { const h = box.previousElementSibling; if (h && h.classList.contains("pv-od-h")) h.remove(); box.remove(); return; }
      box.innerHTML = `<p class="small pv-od-warn">${esc(e.message || "Không tải được tài liệu OneDrive")}</p>`;
    }
  }

  function pvRenderOneDrive(c) {
    const old = $("pvOdBox");
    if (old && old.dataset.caseId !== c.id) { const h = old.previousElementSibling; if (h && h.classList.contains("pv-od-h")) h.remove(); old.remove(); }
    if (st.caseId !== c.id) { st.caseId = c.id; st.folder = null; st.queue = []; st.data = null; }
    if (!odCanSee(c)) return;
    const box = mount(c);
    if (!box) return;
    if (!box.innerHTML) box.innerHTML = `<p class="muted small">Đang tải tài liệu OneDrive…</p>`;
    load(c);
  }
  window.pvRenderOneDrive = pvRenderOneDrive;

  const orig = window.openCase;
  if (typeof orig === "function" && !orig._pvOd) {
    const w = async function (id) {
      const r = await orig.apply(this, arguments);
      try { if (state.currentCase && state.currentCase.id === id) pvRenderOneDrive(state.currentCase); } catch (err) { console.warn("pv-od", err); }
      return r;
    };
    Object.keys(orig).forEach((k) => { w[k] = orig[k]; });
    w._pvOd = true;
    window.openCase = w;
  }
})();
