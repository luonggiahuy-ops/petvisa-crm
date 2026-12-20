/* Petvisa CRM v1.12 · Màn Khách (PVCB-18): bảng trên máy tính, thẻ trên điện thoại, bộ lọc nhanh,
   sắp xếp, thao tác nhanh Gọi / Zalo / Chi tiết / Tạo ca; giữ bộ lọc "Đã ẩn". */
(function () {
  "use strict";
  const CTX_KEY = "petvisa-cust-ctx-v2"; /* v1.65: thêm tab xem (view) */
  const FIELDS = ["view", "tab", "q", "sort", "owner", "open", "source", "dest", "archived"];
  const DEF = { view: "lead", tab: "lead", q: "", sort: "updated_at", owner: "", open: "", source: "", dest: "", archived: "" };
  /* v1.65: tab xem nhanh giống trang Ca */
  const VIEWS_C = [["lead", "Khách mới", "user-plus"], ["active", "Đang làm", "user"], ["mine", "Của tôi", "user"], ["unassigned", "Chưa giao", "alert"], ["all", "Tất cả", "layout"]];
  const SORTS = [["updated_at", "Mới cập nhật"], ["created_at", "Mới thêm"], ["full_name", "Tên A-Z"], ["open_cases", "Nhiều ca đang mở"]];
  const OPEN_OPTS = [["", "Tất cả"], ["1", "Có ca đang mở"], ["0", "Chưa có ca mở"]];
  let ctx = null;
  let rows = [];
  let archivedCount = 0;

  function readCtx() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(CTX_KEY) || "{}"); } catch { /* */ }
    const out = { ...DEF };
    for (const k of FIELDS) if (typeof saved[k] === "string") out[k] = saved[k];
    if (!CUST_TABS.some((t) => t[0] === out.tab)) out.tab = DEF.tab;
    if (!VIEWS_C.some((v) => v[0] === out.view)) out.view = DEF.view;
    return out;
  }
  function saveCtx() { try { localStorage.setItem(CTX_KEY, JSON.stringify(ctx)); } catch { /* */ } }
  function nFilters() { return ["owner", "open", "source", "dest", "archived"].filter((k) => ctx[k]).length; }
  function ownerOpts() {
    const staff = (state.staff || []).filter((u) => ["sales", "admin"].includes(u.role));
    return [["", "Tất cả"], ["me", "Khách của tôi"], ["none", "Chưa giao"]].concat(staff.map((u) => [u.id, u.name]));
  }
  function sourceOpts() { return [["", "Tất cả"], ["tally", "Tally"]].concat(Object.entries(L.source || {})); }
  function destOpts() {
    return [["", "Tất cả"]].concat((state.destinations || []).filter((x) => x.is_active !== 0).map((x) => [x.id, shortDest(x.country_name || x.country_code)]));
  }
  function optsFor(k) { return { owner: ownerOpts(), open: OPEN_OPTS, source: sourceOpts(), dest: destOpts(), sort: SORTS }[k] || []; }
  function optLabel(opts, v) { const o = opts.find((x) => x[0] === v); return o ? o[1] : "Tất cả"; }
  function relTime(iso) {
    if (!iso) return { text: "—", title: "" };
    const t = new Date(iso).getTime();
    const mins = Math.round((Date.now() - t) / 60000);
    const title = dt(iso);
    if (mins < 2) return { text: "Vừa xong", title };
    if (mins < 60) return { text: `${mins} phút trước`, title };
    const h = Math.round(mins / 60);
    if (h < 24) return { text: `${h} giờ trước`, title };
    const dd = Math.round(h / 24);
    if (dd < 7) return { text: `${dd} ngày trước`, title };
    return { text: d(iso), title };
  }
  const canCase = () => canWrite() && (typeof canOpenCase !== "function" || canOpenCase());
  const archPill = (r) => (r.archived_at ? `<span class="pv18-pill pv18-arch">${ico("inbox", 12)} Đã ẩn</span>` : "");
  function openBadge(r) {
    const n = Number(r.open_case_count || 0);
    return n ? `<span class="pvc-open" title="${n} ca đang mở">${ico("folder", 13)} ${n} ca</span>` : `<span class="pv18-sub" title="Chưa có ca mở">—</span>`;
  }
  function petsLine(r) {
    const n = Number(r.pet_count || 0);
    if (!n) return `<span class="pv18-sub">Chưa có bé</span>`;
    return `<span class="pvc-pets">${ico("paw", 13)} <b>${n}</b> <span>${esc(r.pet_names || "")}</span></span>`;
  }

  function actions(r, labeled) {
    const tel = telHref(r.phone);
    const z = zaloHref(r.phone, r.zalo_id);
    const who = esc(r.full_name || "");
    const b = (inner, label, open, off, close) => off
      ? `<span class="pv18-act is-off" aria-hidden="true">${inner}${labeled ? `<span>${label}</span>` : ""}</span>`
      : `${open.replace("%L", `aria-label="${label} ${who}" title="${label}"`)}${inner}${labeled ? `<span>${label}</span>` : ""}${close}`;
    /* v1.48: Gọi / Zalo xong quay lại app thì mời ghi chú nhanh */
    const info = { customer_id: r.id, customer_name: r.full_name, phone: r.phone };
    const ca = typeof pvCallAttrs === "function" ? pvCallAttrs(info) : "";
    const za = typeof pvZaloAttrs === "function" ? pvZaloAttrs(info) : "";
    /* v1.51: thẻ trên điện thoại: Gọi / Zalo chỉ icon, bỏ "Chi tiết" (bấm vào thẻ là mở), "Tạo ca" là nút chính */
    if (labeled) {
      const ic = (href, icon, label, extra) => href
        ? `<a class="pv18-act pvc-ic" href="${esc(href)}" ${extra} data-direct aria-label="${label} ${who}" title="${label}">${ico(icon, 18)}</a>`
        : `<span class="pv18-act pvc-ic is-off" aria-hidden="true">${ico(icon, 18)}</span>`;
      /* v1.67: khách đang có ca chưa xong → chỉ "Xem ca"; ca đã đóng mới được tạo ca mới */
      const oc = r.last_case && Number(r.last_case.open) === 1 ? r.last_case : null;
      const mk = oc
        ? `<button type="button" class="pv18-act stage pvc-mk is-view" data-cact="viewcase" data-case="${esc(oc.id)}" aria-label="Xem ca ${esc(oc.no || "")} của ${who}">${ico("folder-open", 18)}<b class="mono">${esc(oc.no || "")}</b></button>`
        : canCase() && !r.archived_at
          ? `<button type="button" class="pv18-act stage pvc-mk" data-cact="case" data-id="${esc(r.id)}" aria-label="Tạo ca cho ${who}">${ico("plus", 16)}<span>Tạo ca</span></button>` : "";
      return `<div class="pv18-acts pvc-card-acts">${ic(tel, "phone", "Gọi", ca)}${ic(z, "message", "Zalo", `target="_blank" rel="noopener" ${za}`)}${mk}</div>`;
    }
    const parts = [
      b(ico("phone", 17), "Gọi", `<a class="pv18-act" href="${esc(tel)}" data-direct ${ca} %L>`, !tel, "</a>"),
      b(ico("message", 17), "Zalo", `<a class="pv18-act" href="${esc(z)}" target="_blank" rel="noopener" data-direct ${za} %L>`, !z, "</a>"),
      b(ico("user", 17), "Chi tiết", `<button type="button" class="pv18-act" data-cact="open" data-id="${esc(r.id)}" %L>`, false, "</button>"),
    ];
    if (canCase()) parts.push(b(ico("plus", 17), "Tạo ca", `<button type="button" class="pv18-act stage" data-cact="case" data-id="${esc(r.id)}" %L>`, Boolean(r.archived_at), "</button>"));
    if (!labeled) parts.push(`<button type="button" class="pv18-act pv18-act-more crm-kebab-btn" data-cact="more" data-id="${esc(r.id)}" aria-label="Thao tác khác ${who}" title="Trạng thái, ẩn" aria-haspopup="menu">...</button>`);
    return `<div class="pv18-acts ${labeled ? "labeled" : ""}">${parts.join("")}</div>`;
  }
  function tableHtml() {
    if (!rows.length) return emptyState(emptyText());
    return `<table class="pv18-table pvc-table"><thead><tr>
      <th class="pvc-th-bulk"><span class="sr-only">Chọn</span></th><th>Ba mẹ</th><th>Liên hệ</th><th>Bé</th><th>Ca đang mở</th><th>Phụ trách</th><th>Nguồn</th><th>Cập nhật</th>
      <th class="pv18-th-acts">Thao tác</th></tr></thead><tbody>${rows.map((r) => {
      const up = relTime(r.updated_at);
      return `<tr class="pv18-row" data-cust-row="${esc(r.id)}" tabindex="0" aria-label="Mở khách ${esc(r.full_name)}">
        <td class="pvc-td-bulk"><input type="checkbox" class="crm-bulk" data-id="${esc(r.id)}" aria-label="Chọn ${esc(r.full_name)}" /></td>
        <td class="pv18-td-pet"><div class="pv18-pet">${avatarHtml(r.full_name)}<div><strong class="pv18-owner">${esc(r.full_name)}</strong><div class="pv18-mt">${archPill(r)}${statusPill(r.status)}</div>${r.status === "lost" && r.lost_reason ? `<span class="pv18-sub">${esc(r.lost_reason)}</span>` : ""}</div></div></td>
        <td>${r.phone ? `<strong class="pvc-phone">${esc(r.phone)}</strong>` : `<span class="pv18-sub">—</span>`}${r.zalo_id ? `<span class="pv18-sub">Zalo: ${esc(r.zalo_id)}</span>` : ""}${r.email ? `<span class="pv18-sub pvc-mail">${esc(r.email)}</span>` : ""}</td>
        <td class="pvc-td-pets">${petsLine(r)}</td>
        <td>${openBadge(r)}${r.destination_names ? `<div class="pv18-mt">${destPill(r.destination_names)}</div>` : ""}</td>
        <td>${r.owner_name ? esc(r.owner_name) : `<span class="pv18-sub pva-none-sub">Chưa giao</span>`}</td>
        <td>${sourcePill(r) || `<span class="pv18-sub">—</span>`}</td>
        <td><span class="pv18-upd" title="${esc(up.title)}">${esc(up.text)}</span></td>
        <td class="pv18-td-acts">${actions(r, false)}</td>
      </tr>`;
    }).join("")}</tbody></table>`;
  }
  /* v1.67: cờ nước ngoài + máy bay: đi (xuất) máy bay bay vào cờ, về (nhập) máy bay bay ra khỏi cờ */
  function flagDirHtml(lc) {
    if (!lc) return `<span class="pvk-flag is-none" title="Chưa có ca" aria-label="Chưa có ca"></span>`;
    const kind = String(lc.kind || "export");
    const foreign = kind === "import" ? (lc.oap || lc.dcode) : kind === "domestic" ? "VN" : (lc.dap || lc.dcode);
    const flag = typeof pvFlag === "function" ? pvFlag(foreign, kind === "import" ? "" : lc.dest) : "";
    const out = kind === "import";
    const plane = `<svg class="pvk-plane ${out ? "is-out" : "is-in"}" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M12 2c.8 0 1.5.7 1.5 1.5V9l7 4v2l-7-2v4.5l2 1.5v1.5L12 19.5 8.5 20.5V19l2-1.5V13l-7 2v-2l7-4V3.5C10.5 2.7 11.2 2 12 2z"/></svg>`;
    return `<span class="pvk-flag" title="${out ? "Về Việt Nam" : kind === "domestic" ? "Nội địa" : "Đi nước ngoài"}" aria-label="${out ? "Chiều về" : "Chiều đi"}">${flag}${kind === "domestic" ? "" : plane}</span>`;
  }
  function travelersHtml(r) {
    const t = Array.isArray(r.travelers) ? r.travelers : [];
    if (!t.length) return "";
    const comp = t.filter((x) => x.r !== "proxy").map((x) => x.n);
    const prox = t.filter((x) => x.r === "proxy").map((x) => x.n);
    return `<div class="pvx-wide pvk-travel">${comp.map((n) => `<span title="Người đi cùng" aria-label="Người đi cùng ${esc(n)}">${ico("user-plus", 14)}<b>${esc(n)}</b></span>`).join("")}${prox.map((n) => `<span class="is-proxy" title="Người được uỷ quyền mang hộ" aria-label="Uỷ quyền mang hộ ${esc(n)}">${ico("hand", 14)}<b>${esc(n)}</b></span>`).join("")}</div>`;
  }
  function cardHtml(r) {
    /* v1.65: thẻ khách gọn kiểu thẻ ca
         [avatar]  MS. Tên  ● (phụ trách)            ⋯
                   ├ 🐱 Bé ♀                  BE-0012
                   ──────────────────────────────────
                   [Khách mới] [📁 2 ca] Nhật Bản      0912 xxx
                   [📞] [💬] [＋ Tạo ca] */
    const sn = typeof pvSalName === "function" ? pvSalName(r.full_name, r.salutation) : { prefix: "", name: r.full_name };
    const pets = Array.isArray(r.pets) && r.pets.length && typeof pvPetsListHtml === "function" ? pvPetsListHtml({ pets: r.pets }) : `<div class="pvx-wide pvk-nopet">${Number(r.pet_count || 0) ? esc(r.pet_names || "") : "Chưa có bé"}</div>`;
    const col = r.owner_user_id && typeof pvStaffColor === "function" ? pvStaffColor(r.owner_user_id) : "#c2410c";
    const dot = isPartner() ? "" : r.owner_name
      ? `<span class="pvx-staff" title="Phụ trách: ${esc(r.owner_name)}" role="img" aria-label="Phụ trách: ${esc(r.owner_name)}"><span class="pvx-sdot is-main" style="--av:${col}">${esc(pvStaffInitials(r.owner_name))}</span></span>`
      : `<span class="pvx-staff" title="Chưa giao người phụ trách" role="img" aria-label="Chưa giao"><span class="pvx-sdot is-none">?</span></span>`;
    const n = Number(r.open_case_count || 0);
    return `<article class="pv18-card pvx-card pvk-card" data-cust-row="${esc(r.id)}">
      <div class="pvx-grid">
        <div class="pvx-rail"><input type="checkbox" class="crm-bulk" data-id="${esc(r.id)}" aria-label="Chọn ${esc(r.full_name)}" />${flagDirHtml(r.last_case)}</div>
        <span class="pvx-ownerwrap"><strong class="pvx-owner">${sn.prefix ? `<span class="pvx-sal">${esc(sn.prefix)}</span>` : ""}<span class="pvx-owner-name">${esc(sn.name)}</span></strong>${dot}</span>
        <button type="button" class="pv18-more crm-kebab-btn pvx-kebab" data-cact="more" data-id="${esc(r.id)}" aria-label="Thao tác khác" aria-haspopup="menu">...</button>
        ${travelersHtml(r)}
        ${pets}
        <div class="pvx-row pvx-status">${archPill(r)}${ctx.view === "lead" && r.status === "lead" ? "" : statusPill(r.status)}${n ? `<span class="pvc-open" title="${n} ca đang mở">${ico("folder", 13)} ${n} ca</span>` : ""}<span class="pvx-cnum pvk-phone">${esc(r.phone || "")}</span></div>
        ${ctx.dest && r.destination_names ? `<div class="pvx-wide pvk-dests">${destPill(r.destination_names)}</div>` : ""}
        <div class="pvx-acts">${actions(r, true)}</div>
      </div>
    </article>`;
  }
  function emptyText() {
    if (ctx.archived) return "Không có khách đã ẩn.";
    return nFilters() ? "Không có khách khớp bộ lọc." : "Không có khách trong mục này.";
  }
  function filterSheetHtml() {
    const sel = (opts, cur) => opts.map(([v, l]) => `<option value="${esc(v)}" ${String(cur || "") === String(v) ? "selected" : ""}>${esc(l)}</option>`).join("");
    return `<div class="pv18-fsheet" id="pvkSheet" hidden>
        <div class="pv18-fsheet-card" role="dialog" aria-label="Lọc danh sách khách">
          <div class="pv18-fsheet-head"><h3>Lọc khách</h3><button type="button" class="ghost pv-x" id="pvkSheetClose" aria-label="Đóng">×</button></div>
          ${isPartner() ? "" : `<label>Phụ trách<select id="pvkf-owner">${sel(ownerOpts(), ctx.owner)}</select></label>`}
          <label>Ca đang mở<select id="pvkf-open">${sel(OPEN_OPTS, ctx.open)}</select></label>
          <label>Nguồn<select id="pvkf-source">${sel(sourceOpts(), ctx.source)}</select></label>
          ${typeof pvCountrySheetField === "function" ? pvCountrySheetField("pvkf-dest", ctx.dest) : `<label>Nước đến<select id="pvkf-dest">${sel(destOpts(), ctx.dest)}</select></label>`}
          <label class="check"><input type="checkbox" id="pvkf-archived" ${ctx.archived ? "checked" : ""}/> Khách đã ẩn${archivedCount ? ` (${archivedCount})` : ""}</label>
          <label>Sắp xếp<select id="pvkf-sort">${sel(SORTS, ctx.sort)}</select></label>
          <div class="row-actions">
            <button type="button" class="secondary" id="pvkSheetClear">Xóa lọc</button>
            <button type="button" class="primary" id="pvkSheetApply">Xem kết quả</button>
          </div>
        </div>
      </div>`;
  }
  function filterNote() {
    const labs = [];
    if (ctx.owner && !["me", "none"].includes(ctx.owner)) labs.push("Phụ trách: " + optLabel(ownerOpts(), ctx.owner));
    if (ctx.open) labs.push(optLabel(OPEN_OPTS, ctx.open));
    if (ctx.source) labs.push("Nguồn: " + optLabel(sourceOpts(), ctx.source));
    if (ctx.dest) {
      const d = typeof pvDestById === "function" ? pvDestById(ctx.dest) : null;
      const name = d && typeof pvDestName === "function" ? pvDestName(d) : optLabel(destOpts(), ctx.dest);
      labs.push("Nước đến: " + name);
    }
    if (!labs.length) return "";
    return `<div class="pv18-filternote" role="status">${ico("filter", 15)} <span><b>Đang lọc:</b> ${labs.map(esc).join(" · ")}</span><button type="button" class="small secondary" id="pvkNoteClear">Xoá lọc</button></div>`;
  }
  async function renderCustomersV18() {
    const el = $("view-customers");
    if (!ctx) ctx = readCtx();
    ctx.q = ""; // chỉ còn ô tìm chung ở đầu trang
    if (typeof pvPublishDestFilter === "function") pvPublishDestFilter(ctx.dest);
    saveCtx();
    const sortDir = ctx.sort === "full_name" ? "asc" : "desc";
    const p = new URLSearchParams({ sort: ctx.sort, dir: sortDir });
    if (ctx.archived) p.set("archived", "1");
    else if (ctx.view === "lead") p.set("status", "lead");
    else if (ctx.view === "active") p.set("kind", "customer");
    if (ctx.q) p.set("q", ctx.q);
    if (ctx.source) p.set("source", ctx.source);
    if (ctx.dest) p.set("destination_id", ctx.dest);
    if (ctx.open) p.set("has_open", ctx.open);
    const ownerQ = ctx.view === "mine" ? "me" : ctx.view === "unassigned" ? "none" : ctx.owner;
    if (ownerQ) p.set("owner", ownerQ === "me" ? (state.me && state.me.id) || "" : ownerQ);
    const res = await api(`/api/customers?${p.toString()}`);
    rows = res.data || [];
    archivedCount = Number(res.archived_count || 0);
    const counts = res.counts || {};
    const fn = nFilters();
    const views = VIEWS_C.filter(([k]) => !(isPartner() && (k === "unassigned" || k === "mine"))).map(([k, lab, ic]) => {
      const nn = k === "lead" ? Number(counts.lead || 0) : k === "active" ? Number(counts.active || 0) + Number(counts.inactive || 0) : 0;
      return `<button type="button" class="pvl-view ${ctx.view === k && !ctx.archived ? "active" : ""}" data-cview="${k}">${ico(ic, 14)}<span>${esc(lab)}</span>${nn ? `<b class="pvl-vn">${nn}</b>` : ""}</button>`;
    }).join("");
    el.innerHTML = `
      <div class="pv18-cases pvc pvk">
        <div class="pvl-head">
          <h2>Khách</h2><span class="pvl-count">${rows.length}${rows.length >= 200 ? "+" : ""}</span>
          <div class="pvl-tools">
            <button type="button" class="pvl-tool" id="pvkSort" aria-haspopup="listbox">${ico("sort", 15)}<span class="pvl-tool-t">${esc(optLabel(SORTS, ctx.sort))}</span></button>
            <button type="button" class="pvl-tool ${fn ? "active" : ""}" id="pvkFilter" aria-haspopup="dialog">${ico("filter", 15)}<span>Lọc</span>${fn ? `<b class="pv18-filter-n">${fn}</b>` : ""}</button>
            ${canWrite() ? `<button type="button" class="pvl-tool ${state.custBulk ? "active" : ""}" id="pvcBulk" aria-pressed="${state.custBulk ? "true" : "false"}">${ico("check", 15)}<span class="pvl-tool-t">Chọn nhiều</span></button>` : ""}
            ${canWrite() ? `<button type="button" class="primary pvc-new pvk-new" id="pvcNew">${ico("plus", 16)} Thêm khách</button>` : ""}
          </div>
        </div>
        <div class="pvl-views" role="toolbar" aria-label="Xem nhanh">${views}</div>
        ${typeof pvCountryFilterBar === "function" ? pvCountryFilterBar(ctx.dest) : ""}
        ${filterSheetHtml()}
        ${filterNote()}
        ${ctx.archived ? `<div class="pv18-archnote">${ico("inbox", 15)} <span>Đang xem khách đã ẩn. Khách đã ẩn không hiện trong danh sách và tìm kiếm.</span><button type="button" class="small secondary" id="pvcArchOff">Về danh sách đang dùng</button></div>` : ""}
        <div class="crm-bulkbar" id="custBulkBar">
          <span class="small muted" id="custBulkN">Đã chọn 0</span>
          ${canWrite() ? `<button type="button" class="secondary small" data-bulk="active">Chuyển sang đang làm</button><button type="button" class="secondary small" data-bulk="lost">Đánh dấu mất</button>` : ""}
          ${typeof pvCanAssignAny === "function" && pvCanAssignAny() ? `<button type="button" class="primary small" id="custBulkAssign">${ico("user", 14)} Gán phụ trách</button>` : ""}
        </div>
        <div class="pv18-cards">${rows.length ? rows.map(cardHtml).join("") : emptyState(emptyText())}</div>
        <div class="pv18-table-wrap">${tableHtml()}</div>
      </div>`;
    bind(el);
    if (typeof pvBindCountryFilters === "function") pvBindCountryFilters(el, ctx.dest, (id) => { ctx.dest = id; rerender(); });
    if (typeof clearHeadTools === "function") clearHeadTools();
    document.body.classList.toggle("crm-bulk-on", Boolean(state.custBulk));
  }
  function rerender() { saveCtx(); Promise.resolve((VIEWS.customers || renderCustomersV18)()).catch(showError); }
  function bind(el) {
    const on2 = (id, fn) => { const n = $(id); if (n) n.addEventListener("click", fn); };
    el.querySelectorAll("[data-cview]").forEach((b) => b.addEventListener("click", () => { ctx.view = b.dataset.cview; ctx.archived = ""; if (ctx.view === "mine" || ctx.view === "unassigned") ctx.owner = ""; rerender(); }));
    const sheet = $("pvkSheet");
    const openSheet = (on) => { if (sheet) sheet.hidden = !on; document.body.classList.toggle("pv18-fsheet-open", !!on); };
    on2("pvkFilter", () => openSheet(true));
    on2("pvkSheetClose", () => openSheet(false));
    if (sheet) sheet.addEventListener("click", (e) => { if (e.target === sheet) openSheet(false); });
    on2("pvkSheetApply", () => {
      const v = (id) => { const x = $(id); return x ? x.value : ""; };
      if ($("pvkf-owner")) ctx.owner = v("pvkf-owner");
      ctx.open = v("pvkf-open"); ctx.source = v("pvkf-source"); ctx.dest = v("pvkf-dest"); ctx.sort = v("pvkf-sort") || "updated_at";
      ctx.archived = $("pvkf-archived") && $("pvkf-archived").checked ? "1" : "";
      openSheet(false); rerender();
    });
    on2("pvkSheetClear", () => { ctx = { ...DEF, view: ctx.view, sort: ctx.sort }; openSheet(false); rerender(); });
    on2("pvkNoteClear", () => { ctx = { ...DEF, view: ctx.view, sort: ctx.sort }; rerender(); });
    const so = $("pvkSort");
    if (so) so.addEventListener("click", (e) => { e.stopPropagation(); openPop(so, SORTS.map(([value, label]) => ({ value, label })), ctx.sort, (val) => { ctx.sort = val; rerender(); }); });
    el.querySelectorAll("[data-ctab]").forEach((b) => b.addEventListener("click", () => { ctx.tab = b.dataset.ctab; ctx.archived = ""; rerender(); }));
    el.querySelectorAll("[data-ck]").forEach((b) => b.addEventListener("click", (e) => {
      e.preventDefault(); e.stopPropagation();
      const k = b.dataset.ck;
      if (k === "archived") { ctx.archived = ctx.archived ? "" : "1"; rerender(); return; }
      if (k === "unassigned") { ctx.owner = ctx.owner === "none" ? "" : "none"; rerender(); return; }
      b.setAttribute("aria-expanded", "true");
      openPop(b, optsFor(k).map(([value, label]) => ({ value, label })), ctx[k] || "", (v) => { ctx[k] = v; rerender(); });
    }));
    const on = (id, fn) => { const n = $(id); if (n) n.addEventListener("click", fn); };
    on("pvcClear", () => { ctx = { ...DEF, tab: ctx.tab, sort: ctx.sort }; rerender(); });
    on("pvcArchOff", () => { ctx.archived = ""; rerender(); });
    on("pvcNew", () => (typeof openQuickCreate === "function" ? openQuickCreate() : openIntake && openIntake()));
    on("pvcBulk", () => { toggleBulk("pvcBulk"); rerender(); });
    on("custBulkAssign", () => {
      const ids = [...new Set([...el.querySelectorAll(".crm-bulk:checked")].map((x) => x.dataset.id))];
      if (!ids.length) { toast("Chưa chọn khách nào"); return; }
      pvBulkAssign("customer", ids, () => rerender());
    });
    el.querySelectorAll("[data-bulk]").forEach((b) => b.addEventListener("click", () => bulkCustomers(b.dataset.bulk, el).catch(showError)));
    el.querySelectorAll(".crm-bulk").forEach((b) => b.addEventListener("click", (e) => { e.stopPropagation(); updateBulkCount("custBulkN"); }));
    el.querySelectorAll("[data-direct]").forEach((a) => a.addEventListener("click", (e) => e.stopPropagation()));
    el.querySelectorAll("[data-cact]").forEach((b) => b.addEventListener("click", (e) => {
      e.preventDefault(); e.stopPropagation();
      if (b.dataset.cact === "viewcase") { (window.openCase || openCase)(b.dataset.case).catch(showError); return; }
      const r = rows.find((x) => x.id === b.dataset.id);
      if (!r) return;
      const act = b.dataset.cact;
      if (act === "open") openCustomer(r.id).catch(showError);
      if (act === "case") { if (typeof openCaseForm === "function") openCaseForm(r); else openCustomer(r.id).catch(showError); }
      if (act === "more") kebabCustomer(b, r);
    }));
    el.querySelectorAll("[data-cust-row]").forEach((n) => {
      n.addEventListener("click", (e) => {
        if (e.target.closest(".pv18-acts, .pv18-more, a, button, input")) return;
        if (document.body.classList.contains("crm-bulk-on")) {
          const box = n.querySelector(".crm-bulk");
          if (box) { box.checked = !box.checked; updateBulkCount("custBulkN"); }
          return;
        }
        openCustomer(n.dataset.custRow).catch(showError);
      });
      n.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && e.target === n) { e.preventDefault(); openCustomer(n.dataset.custRow).catch(showError); } });
    });
  }
  function install() {
    window.renderCustomersV18 = renderCustomersV18;
    try { renderCustomersV17 = renderCustomersV18; } catch { /* */ }
    window.renderCustomersV17 = renderCustomersV18;
  }
  install();
  window.addEventListener("load", install);
})();
