/* Petvisa CRM v1.12 · Màn Khách (PVCB-18): bảng trên máy tính, thẻ trên điện thoại, bộ lọc nhanh,
   sắp xếp, thao tác nhanh Gọi / Zalo / Chi tiết / Tạo ca; giữ bộ lọc "Đã ẩn". */
(function () {
  "use strict";
  const CTX_KEY = "petvisa-cust-ctx-v1";
  const FIELDS = ["tab", "q", "sort", "owner", "open", "source", "dest", "archived"];
  const DEF = { tab: "lead", q: "", sort: "updated_at", owner: "", open: "", source: "", dest: "", archived: "" };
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
      const mk = canCase() && !r.archived_at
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
  function cardHtml(r) {
    /* v1.55: cùng lưới với thẻ ca — cột trái avatar, cột phải tên + cây bé + thông tin, mã canh phải */
    const sn = typeof pvSalName === "function" ? pvSalName(r.full_name, r.salutation) : { prefix: "", name: r.full_name };
    const pets = Array.isArray(r.pets) && r.pets.length && typeof pvPetsListHtml === "function" ? pvPetsListHtml({ pets: r.pets }) : `<div class="pvx-wide">${typeof petLineHtml === "function" ? petLineHtml(r) : ""}</div>`;
    return `<article class="pv18-card pvx-card" data-cust-row="${esc(r.id)}">
      <div class="pvx-grid">
        <div class="pvx-rail"><input type="checkbox" class="crm-bulk" data-id="${esc(r.id)}" aria-label="Chọn ${esc(r.full_name)}" />${avatarHtml(r.full_name)}</div>
        <strong class="pvx-owner">${sn.prefix ? `<span class="pvx-sal">${esc(sn.prefix)}</span>` : ""}<span class="pvx-owner-name">${esc(sn.name)}</span></strong>
        <button type="button" class="pv18-more crm-kebab-btn pvx-kebab" data-cact="more" data-id="${esc(r.id)}" aria-label="Thao tác khác" aria-haspopup="menu">...</button>
        ${pets}
        <div class="pvx-row pvx-meta">${ico("phone", 13)}<span>${esc(r.phone || "Chưa có SĐT")}</span><span class="pvx-meta-r">${r.owner_name ? `PT: ${esc(r.owner_name)}` : isPartner() ? "" : `<span class="pva-none-sub">PT: Chưa giao</span>`}</span></div>
        <div class="pvx-row pvx-pills">${archPill(r)}${ctx.archived || r.status !== ctx.tab ? statusPill(r.status) : ""}${openBadge(r)}${destPill(r.destination_names)}${sourcePill(r)}</div>
        <div class="pvx-acts">${actions(r, true)}</div>
      </div>
    </article>`;
  }
  function emptyText() {
    if (ctx.archived) return "Không có khách đã ẩn.";
    return nFilters() ? "Không có khách khớp bộ lọc." : "Không có khách trong mục này.";
  }
  function filterBar() {
    const chips = [
      ...(isPartner() ? [] : [["owner", "Phụ trách"]]),
      ["open", "Ca đang mở"], ["source", "Nguồn"], ["dest", "Nước đến"],
    ].map(([k, name]) => {
      const on = Boolean(ctx[k]);
      const val = on ? optLabel(optsFor(k), ctx[k]) : "Tất cả";
      return `<button type="button" class="pv18-chip ${on ? "active" : ""}" data-ck="${k}" aria-haspopup="listbox" aria-expanded="false" aria-label="Lọc theo ${name}, đang chọn ${esc(val)}">${ico("filter", 14)} <span>${esc(name)}:</span> <b>${esc(val)}</b></button>`;
    }).join("");
    const n = nFilters();
    return `<div class="pv18-filters" id="pvcFilters" role="toolbar" aria-label="Lọc danh sách khách">
      <div class="pv18-chiprow">${chips}
        ${isPartner() ? "" : `<button type="button" class="pv18-chip pva-unchip ${ctx.owner === "none" ? "active" : ""}" data-ck="unassigned" aria-pressed="${ctx.owner === "none" ? "true" : "false"}">${ico("alert", 14)} <span>Chưa giao</span></button>`}
        <button type="button" class="pv18-chip pv18-archchip ${ctx.archived ? "active" : ""}" data-ck="archived" aria-pressed="${ctx.archived ? "true" : "false"}">${ico("inbox", 14)} <span>Đã ẩn</span>${archivedCount ? ` <b>${archivedCount}</b>` : ""}</button>
        <button type="button" class="pv18-chip pv18-sortchip" data-ck="sort" aria-haspopup="listbox">${ico("sort", 14)} <span>Sắp xếp:</span> <b>${esc(optLabel(SORTS, ctx.sort))}</b></button>
        ${canWrite() ? `<button type="button" class="pv18-chip ${state.custBulk ? "active" : ""}" id="pvcBulk" aria-pressed="${state.custBulk ? "true" : "false"}">${ico("check", 14)} <span>Chọn nhiều</span></button>` : ""}
        ${n ? `<button type="button" class="pv18-clear" id="pvcClear">Xóa lọc (${n})</button>` : ""}
      </div>
    </div>`;
  }

  async function renderCustomersV18() {
    const el = $("view-customers");
    if (!ctx) ctx = readCtx();
    ctx.q = ""; // chỉ còn ô tìm chung ở đầu trang
    saveCtx();
    const sortDir = ctx.sort === "full_name" ? "asc" : "desc";
    const p = new URLSearchParams(ctx.archived ? { archived: "1", sort: ctx.sort, dir: sortDir } : { status: ctx.tab, sort: ctx.sort, dir: sortDir });
    if (ctx.q) p.set("q", ctx.q);
    if (ctx.source) p.set("source", ctx.source);
    if (ctx.dest) p.set("destination_id", ctx.dest);
    if (ctx.open) p.set("has_open", ctx.open);
    if (ctx.owner) p.set("owner", ctx.owner === "me" ? (state.me && state.me.id) || "" : ctx.owner);
    const res = await api(`/api/customers?${p.toString()}`);
    rows = res.data || [];
    archivedCount = Number(res.archived_count || 0);
    const counts = res.counts || {};
    const segs = CUST_TABS.map(([k, lab, ic]) =>
      `<button type="button" data-ctab="${k}" class="${k === ctx.tab && !ctx.archived ? "active" : ""}" aria-pressed="${k === ctx.tab && !ctx.archived}">${ico(ic, 15)} ${esc(lab)}<span class="seg-n">${counts[k] || 0}</span></button>`).join("");
    el.innerHTML = `
      <div class="pv18-cases pvc">
        <div class="crm-page-head pv18-head"><h2>Khách</h2><span class="pv18-count">${rows.length}${rows.length >= 200 ? "+" : ""} khách</span>
          ${canWrite() ? `<button type="button" class="primary pvc-new" id="pvcNew">${ico("plus", 16)} Thêm khách</button>` : ""}</div>
        <div class="crm-seg pv18-seg" role="group" aria-label="Nhóm khách">${segs}</div>
        ${filterBar()}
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
    mountHeadTools(`<button type="button" class="crm-icon-btn" id="crmSort" title="Sắp xếp" aria-label="Sắp xếp">${icoSort()}</button>
      <button type="button" class="crm-icon-btn ${nFilters() ? "active" : ""}" id="crmFilter" title="Lọc" aria-label="Lọc">${icoFilter()}</button>`, (slot) => {
      const sb = slot.querySelector("#crmSort");
      const fb = slot.querySelector("#crmFilter");
      if (sb) sb.addEventListener("click", (e) => { e.stopPropagation(); openPop(sb, SORTS.map(([value, label]) => ({ value, label })), ctx.sort, (v) => { ctx.sort = v; rerender(); }); });
      if (fb) fb.addEventListener("click", () => { const bar = $("pvcFilters"); if (bar) { bar.scrollIntoView({ block: "center", behavior: "smooth" }); bar.classList.add("pulse"); setTimeout(() => bar.classList.remove("pulse"), 900); } });
    });
    document.body.classList.toggle("crm-bulk-on", Boolean(state.custBulk));
  }
  function rerender() { saveCtx(); Promise.resolve((VIEWS.customers || renderCustomersV18)()).catch(showError); }
  function bind(el) {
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
