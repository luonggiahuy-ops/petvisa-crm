/* Petvisa CRM v1.99 · Kho tệp: mọi tệp / link của ca, bé và ba mẹ ở một màn, như trình quản lý tệp.
   - Tìm theo tên tệp, nhãn, mã ca, tên ba mẹ, tên bé, mục giấy tờ; lọc Ảnh / PDF / Khác / Link; nút "Của tôi".
   - Bấm tệp để xem (trình xem chung v47), chạm ô vuông để chọn nhiều: Tải về, Xoá (có hộp xác nhận, xoá mềm, ghi nhật ký).
   - Mỗi tệp có link quay lại đúng ca / ba mẹ.
   API: GET /api/attachments/all, POST /api/attachments/bulk-delete (src/routes/attachments.ts). Chỉ nhân viên. */
(function () {
  "use strict";
  const e = (s) => (typeof esc === "function" ? esc(s) : String(s == null ? "" : s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])));
  const icon = (n, s) => (typeof ico === "function" ? ico(n, s || 16) : "");
  if (typeof ICO_PATHS === "object" && ICO_PATHS) {
    if (!ICO_PATHS.image) ICO_PATHS.image = '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="m20.5 16-4.8-4.8L6 19.5"/>';
    if (!ICO_PATHS.link) ICO_PATHS.link = '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>';
    if (!ICO_PATHS.paperclip) ICO_PATHS.paperclip = '<path d="m20 11.5-7.6 7.6a5 5 0 0 1-7.1-7.1l7.6-7.6a3.3 3.3 0 0 1 4.7 4.7l-7.6 7.6a1.7 1.7 0 0 1-2.4-2.4l7-7"/>';
  }
  const PAGE = 60;
  const MINE_KEY = "pv-files-mine";
  const TYPES = [["", "Tất cả"], ["image", "Ảnh"], ["pdf", "PDF"], ["other", "Khác"], ["link", "Link"]];
  const S = { q: "", type: "", mine: false, rows: [], more: false, sel: new Set(), loading: false, seq: 0 };
  try { S.mine = localStorage.getItem(MINE_KEY) === "1"; } catch { /* */ }

  const staff = () => !(typeof isPartner === "function" && isPartner());
  const canDelete = () => typeof can === "function" && can("documents.delete");
  const canUploadHere = () => typeof can === "function" && can("documents.upload");

  function kindOf(r) {
    if (r.kind === "link") return "link";
    const t = String(r.content_type || "").toLowerCase(), n = String(r.file_name || "").toLowerCase();
    if (t.includes("pdf") || /\.pdf$/.test(n)) return "pdf";
    if (t.startsWith("image/") || /\.(jpe?g|png|webp|gif|heic|heif|bmp)$/.test(n)) return "img";
    return "file";
  }
  function sizeText(b) {
    const n = Number(b || 0);
    if (!n) return "";
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
    return `${(n / 1024 / 1024).toFixed(1)} MB`;
  }
  function dayText(iso) {
    const s = String(iso || "");
    if (!s) return "";
    const d = new Date(s);
    if (Number.isNaN(d.getTime())) return s.slice(0, 10);
    return d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Asia/Ho_Chi_Minh" });
  }
  const dlUrl = (r, inline) => `/api/attachments/${encodeURIComponent(r.id)}/download${inline ? "?inline=1" : ""}`;

  function thumb(r) {
    const k = kindOf(r);
    if (k === "img") {
      return `<span class="pvf-thumb is-img"><img src="${e(dlUrl(r, true))}" alt="" loading="lazy" width="44" height="44" onerror="this.remove()" />${icon("image", 20)}</span>`;
    }
    const ic = k === "pdf" ? "file" : k === "link" ? "link" : "paperclip";
    return `<span class="pvf-thumb is-${k}">${icon(ic, 20)}${k === "pdf" ? `<b>PDF</b>` : ""}</span>`;
  }
  function whereHtml(r) {
    const bits = [];
    if (r.case_id) bits.push(`<a href="#cases?open=${encodeURIComponent(r.case_id)}" data-pvf-case="${e(r.case_id)}">${icon("folder", 13)} ${e(r.case_number || "Ca")}</a>`);
    if (r.pet_name) bits.push(`<span>${e(typeof pvBe === "function" ? pvBe(r.pet_name) : r.pet_name)}</span>`);
    if (r.customer_id) bits.push(`<a href="#customers?open=${encodeURIComponent(r.customer_id)}" data-pvf-cust="${e(r.customer_id)}">${icon("user", 13)} ${e(r.customer_name || "Ba mẹ")}</a>`);
    return bits.join(`<span class="pvf-dot" aria-hidden="true">·</span>`);
  }
  function rowHtml(r) {
    const name = r.label || r.file_name || (r.kind === "link" ? "Link" : "Tệp");
    const meta = [r.item_label ? `Mục: ${r.item_label}` : (r.owner_kind === "customer" ? "Tệp của ba mẹ" : ""), dayText(r.created_at), r.uploaded_by_name || "", sizeText(r.size_bytes)].filter(Boolean);
    const on = S.sel.has(r.id);
    return `<li class="pvf-row${on ? " is-on" : ""}" data-id="${e(r.id)}">
      <label class="pvf-check" title="Chọn"><input type="checkbox" data-pvf-sel="${e(r.id)}" ${on ? "checked" : ""} aria-label="Chọn ${e(name)}" /></label>
      <button type="button" class="pvf-main" data-pvf-open="${e(r.id)}" aria-label="Xem ${e(name)}">
        ${thumb(r)}
        <span class="pvf-text">
          <strong class="pvf-name">${e(name)}</strong>
          ${r.label && r.file_name && r.label !== r.file_name ? `<span class="pvf-file">${e(r.file_name)}</span>` : ""}
          <span class="pvf-meta">${meta.map(e).join(" · ")}</span>
        </span>
      </button>
      <div class="pvf-where">${whereHtml(r)}</div>
    </li>`;
  }

  function barHtml() {
    const n = S.sel.size;
    if (!n) return "";
    return `<div class="pvf-bar" role="region" aria-label="Tệp đã chọn">
      <span class="pvf-bar-n">Đã chọn <b>${n}</b></span>
      <button type="button" class="secondary small" data-pvf-act="clear">Bỏ chọn</button>
      <button type="button" class="secondary small" data-pvf-act="download">${icon("download", 15)} Tải về</button>
      ${canDelete() ? `<button type="button" class="danger small" data-pvf-act="delete">${icon("trash", 15)} Xoá</button>` : ""}
    </div>`;
  }

  function paintList() {
    const el = document.getElementById("view-files");
    if (!el) return;
    const list = el.querySelector("#pvfList");
    const foot = el.querySelector("#pvfFoot");
    const bar = el.querySelector("#pvfBarHost");
    const count = el.querySelector("#pvfCount");
    if (!list) return;
    if (!S.rows.length) {
      list.innerHTML = S.loading ? `<li class="pvf-empty muted">Đang tải...</li>`
        : `<li class="pvf-empty">${S.q || S.type || S.mine ? "Không có tệp khớp bộ lọc." : "Chưa có tệp nào."}</li>`;
    } else {
      list.innerHTML = S.rows.map(rowHtml).join("");
    }
    if (foot) foot.innerHTML = S.more ? `<button type="button" class="secondary" data-pvf-act="more">Xem thêm</button>` : "";
    if (bar) bar.innerHTML = barHtml();
    if (count) count.textContent = S.rows.length ? `${S.rows.length}${S.more ? "+" : ""} tệp` : "";
    const all = el.querySelector("#pvfAll");
    if (all) {
      const ids = S.rows.map((r) => r.id);
      all.checked = ids.length > 0 && ids.every((id) => S.sel.has(id));
      all.indeterminate = !all.checked && ids.some((id) => S.sel.has(id));
    }
  }

  async function load(append) {
    const seq = ++S.seq;
    S.loading = true;
    if (!append) { S.rows = []; paintList(); }
    const p = new URLSearchParams({ limit: String(PAGE), offset: String(append ? S.rows.length : 0) });
    if (S.q) p.set("q", S.q);
    if (S.type) p.set("type", S.type);
    if (S.mine) p.set("mine", "1");
    try {
      const r = await api(`/api/attachments/all?${p.toString()}`);
      if (seq !== S.seq) return;
      const rows = r.data || [];
      S.rows = append ? S.rows.concat(rows) : rows;
      S.more = Boolean(r.more);
      const keep = new Set(S.rows.map((x) => x.id));
      [...S.sel].forEach((id) => { if (!keep.has(id)) S.sel.delete(id); });
    } catch (err) {
      if (seq === S.seq && typeof toast === "function") toast(err.message);
    } finally {
      if (seq === S.seq) { S.loading = false; paintList(); }
    }
  }

  function selected() { return S.rows.filter((r) => S.sel.has(r.id)); }

  function downloadSelected() {
    const rows = selected();
    const files = rows.filter((r) => r.kind !== "link");
    const links = rows.length - files.length;
    files.forEach((r, i) => {
      setTimeout(() => {
        const a = document.createElement("a");
        a.href = dlUrl(r, false);
        a.download = r.file_name || "tep";
        a.rel = "noopener";
        document.body.appendChild(a);
        a.click();
        a.remove();
      }, i * 400);
    });
    if (typeof toast === "function") toast(files.length ? `Đang tải ${files.length} tệp${links ? `, bỏ qua ${links} link` : ""}` : "Link không tải về được, bấm vào để mở");
  }

  async function deleteSelected() {
    const rows = selected();
    if (!rows.length) return;
    const names = rows.slice(0, 3).map((r) => r.label || r.file_name || "tệp").join(", ") + (rows.length > 3 ? `, và ${rows.length - 3} tệp khác` : "");
    const ok = typeof window.pvConfirm === "function"
      ? await window.pvConfirm(`Xoá ${rows.length} tệp: ${names}? Tệp sẽ ẩn khỏi ca và khách; Admin vẫn khôi phục được từ nhật ký.`, { danger: true, ok: `Xoá ${rows.length} tệp` })
      : window.confirm(`Xoá ${rows.length} tệp?`);
    if (!ok) return;
    try {
      const r = await post("/api/attachments/bulk-delete", { ids: rows.map((x) => x.id), reason: "Xoá từ Kho tệp" });
      const d = (r && r.data) || {};
      const n = (d.deleted || []).length, sk = (d.skipped || []).length;
      if (typeof toast === "function") toast(`Đã xoá ${n} tệp${sk ? `, ${sk} tệp không xoá được` : ""}`);
      S.sel.clear();
      await load(false);
    } catch (err) {
      if (typeof toast === "function") toast(err.message);
    }
  }

  function bind(el) {
    let t = null;
    const qi = el.querySelector("#pvfQ");
    if (qi) qi.addEventListener("input", () => {
      clearTimeout(t);
      t = setTimeout(() => { S.q = qi.value.trim(); S.sel.clear(); load(false); }, 300);
    });
    el.querySelectorAll("[data-pvf-type]").forEach((b) => b.addEventListener("click", () => {
      S.type = b.dataset.pvfType;
      S.sel.clear();
      el.querySelectorAll("[data-pvf-type]").forEach((x) => { const on = x === b; x.classList.toggle("is-on", on); x.setAttribute("aria-pressed", on ? "true" : "false"); });
      load(false);
    }));
    const mine = el.querySelector("#pvfMine");
    if (mine) mine.addEventListener("change", () => {
      S.mine = mine.checked;
      try { localStorage.setItem(MINE_KEY, S.mine ? "1" : "0"); } catch { /* */ }
      S.sel.clear();
      load(false);
    });
    const all = el.querySelector("#pvfAll");
    if (all) all.addEventListener("change", () => {
      if (all.checked) S.rows.forEach((r) => S.sel.add(r.id)); else S.sel.clear();
      paintList();
    });
    const up = el.querySelector("#pvfUpload");
    if (up) up.addEventListener("click", () => { if (typeof runQuickAdd === "function") runQuickAdd("file"); });
    el.addEventListener("change", (ev) => {
      const cb = ev.target.closest && ev.target.closest("[data-pvf-sel]");
      if (!cb) return;
      if (cb.checked) S.sel.add(cb.dataset.pvfSel); else S.sel.delete(cb.dataset.pvfSel);
      paintList();
    });
    el.addEventListener("click", (ev) => {
      const openB = ev.target.closest && ev.target.closest("[data-pvf-open]");
      if (openB) {
        const r = S.rows.find((x) => x.id === openB.dataset.pvfOpen);
        if (!r) return;
        /* đang chọn nhiều thì chạm vào tệp là chọn / bỏ chọn, như trình quản lý tệp trên điện thoại */
        if (S.sel.size) { if (S.sel.has(r.id)) S.sel.delete(r.id); else S.sel.add(r.id); paintList(); return; }
        const k = kindOf(r);
        if (k === "link") { if (r.url) window.open(r.url, "_blank", "noopener"); return; }
        if ((k === "img" || k === "pdf") && typeof window.pvPreviewFile === "function") { window.pvPreviewFile(r, k); return; }
        window.open(dlUrl(r, false), "_blank", "noopener");
        return;
      }
      const cs = ev.target.closest && ev.target.closest("[data-pvf-case]");
      if (cs && typeof openCase === "function") { ev.preventDefault(); openCase(cs.dataset.pvfCase).catch((err) => toast(err.message)); return; }
      const cu = ev.target.closest && ev.target.closest("[data-pvf-cust]");
      if (cu && typeof openCustomer === "function") { ev.preventDefault(); openCustomer(cu.dataset.pvfCust).catch((err) => toast(err.message)); return; }
      const act = ev.target.closest && ev.target.closest("[data-pvf-act]");
      if (!act) return;
      const a = act.dataset.pvfAct;
      if (a === "clear") { S.sel.clear(); paintList(); }
      else if (a === "download") downloadSelected();
      else if (a === "delete") deleteSelected();
      else if (a === "more") load(true);
    });
  }

  async function renderFiles() {
    if (typeof clearHeadTools === "function") clearHeadTools();
    const el = document.getElementById("view-files");
    if (!el) return;
    if (!staff()) { location.hash = "#customers"; return; }
    el.innerHTML = `<div class="pvf-wrap">
      <div class="pvf-head">
        <div><h2>${icon("folder", 20)} Kho tệp</h2><p class="pvf-sub muted">Tệp của mọi ca, bé và ba mẹ. Bấm để xem, chạm ô vuông để chọn nhiều.</p></div>
        ${canUploadHere() ? `<button type="button" class="primary small" id="pvfUpload">${icon("upload", 15)} Tải lên</button>` : ""}
      </div>
      <div class="pvf-tools">
        <input type="search" id="pvfQ" class="pvf-q" placeholder="Tìm tên tệp, mã ca, ba mẹ, bé…" aria-label="Tìm tệp" value="${e(S.q)}" autocomplete="off" />
        <div class="pvf-chips" role="group" aria-label="Loại tệp">
          ${TYPES.map(([k, l]) => `<button type="button" class="pvf-chip${S.type === k ? " is-on" : ""}" data-pvf-type="${k}" aria-pressed="${S.type === k ? "true" : "false"}">${e(l)}</button>`).join("")}
        </div>
        <div class="pvf-row2">
          <label class="pvf-all"><input type="checkbox" id="pvfAll" /> Chọn tất cả</label>
          <label class="pvf-mine"><input type="checkbox" id="pvfMine" ${S.mine ? "checked" : ""} /> Của tôi</label>
          <span class="pvf-count muted" id="pvfCount"></span>
        </div>
      </div>
      <ul class="pvf-list" id="pvfList"></ul>
      <div class="pvf-foot" id="pvfFoot"></div>
      <div id="pvfBarHost"></div>
    </div>`;
    bind(el);
    await load(false);
  }

  window.pvRenderFiles = renderFiles;
  if (typeof VIEWS === "object" && VIEWS) VIEWS.files = () => renderFiles();
  window.addEventListener("load", () => { if (typeof VIEWS === "object" && VIEWS && !VIEWS.files) VIEWS.files = () => renderFiles(); });
})();
