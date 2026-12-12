/* Petvisa CRM v1.71 · Danh bạ đối tác / người giới thiệu nguồn khách.
   Trang #partners (menu Thêm + thanh bên): thêm / sửa / gỡ / khôi phục, lọc theo loại, tìm theo tên / SĐT.
   Form khách (sửa khách + nhận khách mới) có ô "Người giới thiệu (danh bạ)" chọn từ danh sách, thêm nhanh người mới ngay tại chỗ. */
(function () {
  "use strict";
  const e = (s) => (typeof esc === "function" ? esc(s) : String(s == null ? "" : s));
  const icon = (n, s) => (typeof ico === "function" ? ico(n, s || 16) : "");
  const KINDS = { referrer: "Người giới thiệu", clinic: "Phòng khám thú y", agent: "Đại lý / CTV", airline: "Hãng bay / đại lý vé", cargo: "Vận chuyển / cargo", other: "Khác" };
  const KIND_ICON = { referrer: "🤝", clinic: "🩺", agent: "🧑‍💼", airline: "✈️", cargo: "📦", other: "📇" };
  const ctx = { kind: "", q: "", inactive: false };
  let book = [];          // danh bạ đang dùng (cho ô chọn ở form khách)
  let bookAt = 0;
  const partnerUser = () => typeof isPartner === "function" && isPartner();
  const canEdit = () => typeof canWrite === "function" && canWrite();

  async function loadBook(force) {
    if (!force && book.length && Date.now() - bookAt < 60000) return book;
    try { book = (await api("/api/partners")).data || []; bookAt = Date.now(); } catch { book = book || []; }
    return book;
  }
  window.pvPartnerBook = loadBook;

  function ensureView() {
    let el = document.getElementById("view-partners");
    if (!el) {
      const ref = document.getElementById("view-customers");
      el = document.createElement("section");
      el.className = "view"; el.id = "view-partners";
      if (ref && ref.parentNode) ref.parentNode.insertBefore(el, ref.nextSibling); else document.body.appendChild(el);
    }
    return el;
  }

  const tel = (p) => (typeof telHref === "function" ? telHref(p) : p ? `tel:${p}` : "");
  const zl = (p, z) => (typeof zaloHref === "function" ? zaloHref(p, z) : "");

  function cardHtml(p) {
    const t = tel(p.phone), z = zl(p.phone, p.zalo);
    const nc = Number(p.customer_count || 0), ns = Number(p.case_count || 0);
    return `<article class="pvb-card ${p.is_active ? "" : "is-off"}" data-pid="${e(p.id)}" tabindex="0" role="button" aria-label="Mở ${e(p.name)}">
      <span class="pvb-ava" aria-hidden="true">${KIND_ICON[p.kind] || "📇"}</span>
      <div class="pvb-main">
        <div class="pvb-l1"><strong class="pvb-name">${e(p.name)}</strong><span class="pvb-kind k-${e(p.kind)}">${e(KINDS[p.kind] || p.kind)}</span></div>
        ${p.company ? `<div class="pvb-co">${e(p.company)}</div>` : ""}
        <div class="pvb-l3"><span class="pvb-phone">${p.phone ? `${icon("phone", 13)} <b class="mono">${e(p.phone)}</b>` : `<span class="muted">Chưa có SĐT</span>`}</span>
          <span class="pvb-acts">${t ? `<a class="pvp-mini" href="${e(t)}" data-direct aria-label="Gọi ${e(p.name)}">${icon("phone", 15)}</a>` : ""}${z ? `<a class="pvp-mini" href="${e(z)}" target="_blank" rel="noopener" data-direct aria-label="Zalo ${e(p.name)}">${icon("message", 15)}</a>` : ""}${canEdit() ? `<button type="button" class="pvp-mini" data-pedit="${e(p.id)}" aria-label="Sửa ${e(p.name)}">${icon("pencil", 15)}</button>` : ""}</span></div>
        <div class="pvb-stats">${nc ? `<span>${icon("user", 12)} ${nc} khách</span>` : `<span class="muted">Chưa giới thiệu khách nào</span>`}${ns ? `<span>${icon("folder", 12)} ${ns} ca</span>` : ""}</div>
      </div>
    </article>`;
  }

  async function renderPartners() {
    const el = ensureView();
    if (partnerUser()) { el.innerHTML = `<p class="empty">Mục này chỉ dành cho nhân viên Petvisa.</p>`; return; }
    if (typeof clearHeadTools === "function") clearHeadTools();
    const p = new URLSearchParams();
    if (ctx.kind) p.set("kind", ctx.kind);
    if (ctx.q) p.set("q", ctx.q);
    if (ctx.inactive) p.set("inactive", "1");
    const res = await api(`/api/partners?${p}`);
    const rows = res.data || [];
    const counts = res.counts || {};
    const total = Object.values(counts).reduce((a, b) => a + Number(b || 0), 0);
    const chips = [["", "Tất cả", total], ...Object.entries(KINDS).map(([k, l]) => [k, l, counts[k] || 0])]
      .filter(([k, , n]) => !k || n || ctx.kind === k)
      .map(([k, l, n]) => `<button type="button" class="pvl-view ${ctx.kind === k ? "active" : ""}" data-pkind="${k}">${k ? `<span aria-hidden="true">${KIND_ICON[k]}</span>` : ""}<span>${e(l)}</span>${n ? `<b class="pvl-vn">${n}</b>` : ""}</button>`).join("");
    el.innerHTML = `<div class="pvb">
      <div class="pvl-head"><h2>Đối tác</h2><span class="pvl-count">${rows.length}</span>
        <div class="pvl-tools">${canEdit() ? `<button type="button" class="primary pvb-add" id="pvbAdd">${icon("plus", 16)} Thêm</button>` : ""}</div></div>
      <p class="small muted pvb-sub">Người giới thiệu nguồn khách, phòng khám, đại lý, hãng bay… kèm số liên hệ.</p>
      <div class="pvb-search"><input id="pvbQ" type="search" placeholder="Tìm tên, công ty, SĐT, Zalo…" value="${e(ctx.q)}" /></div>
      <div class="pvl-views" role="toolbar" aria-label="Lọc loại đối tác">${chips}<button type="button" class="pvl-view ${ctx.inactive ? "active" : ""}" id="pvbOff">${icon("inbox", 14)}<span>Đã gỡ</span></button></div>
      ${ctx.inactive ? `<div class="pv18-archnote">${icon("inbox", 15)} <span>Đang xem đối tác đã gỡ. Bấm vào để khôi phục.</span></div>` : ""}
      <div class="pvb-grid">${rows.length ? rows.map(cardHtml).join("") : `<p class="empty">${ctx.q || ctx.kind ? "Không tìm thấy đối tác phù hợp." : "Chưa có đối tác nào. Bấm “Thêm” để tạo."}</p>`}</div>
    </div>`;
    const q = document.getElementById("pvbQ");
    let t = null;
    if (q) q.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => { ctx.q = q.value.trim(); renderPartners().then(() => { const n = document.getElementById("pvbQ"); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }).catch(showError); }, 300); });
    el.querySelectorAll("[data-pkind]").forEach((b) => b.addEventListener("click", () => { ctx.kind = b.dataset.pkind; renderPartners().catch(showError); }));
    const off = document.getElementById("pvbOff");
    if (off) off.addEventListener("click", () => { ctx.inactive = !ctx.inactive; renderPartners().catch(showError); });
    const add = document.getElementById("pvbAdd");
    if (add) add.addEventListener("click", () => openForm(null));
    el.querySelectorAll("[data-pedit]").forEach((b) => b.addEventListener("click", (ev) => { ev.stopPropagation(); openForm(rows.find((x) => x.id === b.dataset.pedit)); }));
    el.querySelectorAll("[data-pid]").forEach((c) => {
      const go = (ev) => { if (ev.target.closest("a, button")) return; openDetail(c.dataset.pid).catch(showError); };
      c.addEventListener("click", go);
      c.addEventListener("keydown", (ev) => { if (ev.key === "Enter") go(ev); });
    });
  }

  /* ---------- form thêm / sửa ---------- */
  function openForm(p, onSaved) {
    const v = p || { kind: "referrer" };
    openModal(p ? "Sửa đối tác" : "Thêm đối tác / người giới thiệu", `
      <form id="fPartner" class="form-grid pvo-form">
        <label>Tên *<input name="name" value="${e(v.name || "")}" required placeholder="vd Chị Lan (bạn khách cũ)" /></label>
        <label>Loại<select name="kind">${Object.entries(KINDS).map(([k, l]) => `<option value="${k}" ${v.kind === k ? "selected" : ""}>${KIND_ICON[k]} ${e(l)}</option>`).join("")}</select></label>
        <label>Số điện thoại<input name="phone" inputmode="tel" value="${e(v.phone || "")}" placeholder="09xx xxx xxx" /></label>
        <label>Zalo (nếu khác SĐT)<input name="zalo" value="${e(v.zalo || "")}" /></label>
        <label>Công ty / phòng khám<input name="company" value="${e(v.company || "")}" /></label>
        <label>Email<input name="email" type="email" value="${e(v.email || "")}" /></label>
        <label class="full">Địa chỉ<input name="address" value="${e(v.address || "")}" /></label>
        <label class="full">Ghi chú<textarea name="notes" placeholder="vd hoa hồng 5% / giới thiệu khách đi Mỹ…">${e(v.notes || "")}</textarea></label>
        <div class="full row-actions">
          ${p && canEdit() ? (p.is_active ? `<button type="button" class="secondary danger" id="pvbDel">${icon("trash", 15)} Gỡ khỏi danh sách</button>` : `<button type="button" class="secondary" id="pvbRestore">Khôi phục</button>`) : ""}
          <button class="primary" type="submit">${p ? "Lưu đối tác" : "Thêm đối tác"}</button>
        </div>
      </form>`);
    const f = document.getElementById("fPartner");
    f.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const body = Object.fromEntries(new FormData(f));
      try {
        const r = p ? await patch(`/api/partners/${p.id}`, body) : await post("/api/partners", body);
        closeModal();
        toast(p ? "Đã lưu đối tác" : "Đã thêm đối tác");
        bookAt = 0;
        if (onSaved) onSaved(r.data); else if (state.view === "partners") renderPartners().catch(showError);
      } catch (err) { if (typeof modalError === "function") modalError(err); else toast(err.message); }
    });
    const del = document.getElementById("pvbDel");
    if (del) del.addEventListener("click", async () => {
      if (!confirmInline(del, "Bấm lần nữa để gỡ")) return;
      try { await api(`/api/partners/${p.id}`, { method: "DELETE" }); closeModal(); toast("Đã gỡ khỏi danh sách"); bookAt = 0; renderPartners().catch(showError); } catch (err) { toast(err.message); }
    });
    const rs = document.getElementById("pvbRestore");
    if (rs) rs.addEventListener("click", async () => {
      try { await patch(`/api/partners/${p.id}`, { is_active: 1 }); closeModal(); toast("Đã khôi phục"); bookAt = 0; renderPartners().catch(showError); } catch (err) { toast(err.message); }
    });
  }
  /* bấm 2 lần để xác nhận (không dùng hộp thoại confirm của trình duyệt) */
  function confirmInline(btn, msg) {
    if (btn.dataset.armed === "1") return true;
    btn.dataset.armed = "1"; const old = btn.innerHTML; btn.textContent = msg; btn.classList.add("is-armed");
    setTimeout(() => { if (btn.isConnected) { btn.dataset.armed = ""; btn.innerHTML = old; btn.classList.remove("is-armed"); } }, 3500);
    return false;
  }

  async function openDetail(id) {
    const p = (await api(`/api/partners/${encodeURIComponent(id)}`)).data;
    const t = tel(p.phone), z = zl(p.phone, p.zalo);
    const kv = (k, v) => v ? `<div class="pvq-kv"><span>${e(k)}</span><b>${v}</b></div>` : "";
    openModal(`${KIND_ICON[p.kind] || ""} ${p.name}`, `<div class="pvb-detail">
      <div class="pvq-kvs">${kv("Loại", e(KINDS[p.kind] || p.kind))}${kv("Công ty", e(p.company || ""))}${kv("SĐT", p.phone ? `<span class="mono">${e(p.phone)}</span>` : "")}${kv("Zalo", e(p.zalo || ""))}${kv("Email", e(p.email || ""))}${kv("Địa chỉ", e(p.address || ""))}</div>
      ${p.notes ? `<p class="pvb-notes">${e(p.notes)}</p>` : ""}
      <div class="row-actions">${t ? `<a class="secondary small" href="${e(t)}" data-direct>${icon("phone", 14)} Gọi</a>` : ""}${z ? `<a class="secondary small" href="${e(z)}" target="_blank" rel="noopener" data-direct>${icon("message", 14)} Zalo</a>` : ""}${canEdit() ? `<button type="button" class="secondary small" id="pvbEdit">${icon("pencil", 14)} Sửa</button>` : ""}</div>
      <h4 class="pvq-h">Khách đã giới thiệu (${(p.customers || []).length})</h4>
      ${(p.customers || []).length ? `<ul class="pvb-custs">${p.customers.map((c) => `<li><button type="button" data-pcust="${e(c.id)}"><b>${e(c.full_name)}</b><span class="mono">${e(c.phone || "")}</span><span class="muted">${e(typeof d === "function" ? d(c.created_at) : "")}</span></button></li>`).join("")}</ul>` : `<p class="small muted">Chưa có khách nào gắn với người này. Khi thêm / sửa khách, chọn ở ô "Người giới thiệu (danh bạ)".</p>`}
    </div>`);
    const ed = document.getElementById("pvbEdit");
    if (ed) ed.addEventListener("click", () => openForm(p));
    document.querySelectorAll("[data-pcust]").forEach((b) => b.addEventListener("click", () => { closeModal(); openCustomer(b.dataset.pcust).catch(showError); }));
  }

  /* ---------- ô chọn người giới thiệu trong form khách ---------- */
  function refSelectHtml(cur) {
    return `<label class="pvb-ref">Người giới thiệu (danh bạ)<span class="pvb-ref-row"><select name="referrer_partner_id" id="pvbRefSel"><option value="">Không có</option>${book.map((p) => `<option value="${e(p.id)}" ${p.id === cur ? "selected" : ""}>${KIND_ICON[p.kind] || ""} ${e(p.name)}${p.phone ? " · " + e(p.phone) : ""}</option>`).join("")}</select>${canEdit() ? `<button type="button" class="secondary small" id="pvbRefNew" title="Thêm người mới vào danh bạ">${icon("plus", 14)} Mới</button>` : ""}</span></label>`;
  }
  function injectRef(form, cur) {
    if (!form || form.querySelector("#pvbRefSel")) return;
    const anchor = form.querySelector('select[name="referred_by_user_id"]')?.closest("label") || form.querySelector('input[name="source_detail"]')?.closest("label");
    if (!anchor) return;
    anchor.insertAdjacentHTML("afterend", refSelectHtml(cur));
    const nb = form.querySelector("#pvbRefNew");
    if (nb) nb.addEventListener("click", () => quickAdd(form));
  }
  /* thêm nhanh: form nhỏ ngay dưới ô chọn, không đóng form khách */
  function quickAdd(form) {
    const lab = form.querySelector(".pvb-ref");
    if (!lab || form.querySelector(".pvb-quick")) return;
    lab.insertAdjacentHTML("afterend", `<div class="pvb-quick full">
      <input id="pvbQName" placeholder="Tên người giới thiệu *" />
      <input id="pvbQPhone" inputmode="tel" placeholder="SĐT" />
      <select id="pvbQKind">${Object.entries(KINDS).map(([k, l]) => `<option value="${k}">${KIND_ICON[k]} ${e(l)}</option>`).join("")}</select>
      <button type="button" class="primary small" id="pvbQSave">Thêm</button>
    </div>`);
    const nm = document.getElementById("pvbQName"); nm.focus();
    document.getElementById("pvbQSave").addEventListener("click", async () => {
      const name = nm.value.trim();
      if (!name) { toast("Nhập tên"); nm.focus(); return; }
      try {
        const r = (await post("/api/partners", { name, phone: document.getElementById("pvbQPhone").value.trim(), kind: document.getElementById("pvbQKind").value })).data;
        book.push(r); book.sort((a, b) => a.name.localeCompare(b.name, "vi"));
        const sel = form.querySelector("#pvbRefSel");
        sel.insertAdjacentHTML("beforeend", `<option value="${e(r.id)}">${KIND_ICON[r.kind] || ""} ${e(r.name)}${r.phone ? " · " + e(r.phone) : ""}</option>`);
        sel.value = r.id;
        form.querySelector(".pvb-quick").remove();
        toast(`Đã thêm ${r.name} vào danh bạ`);
      } catch (err) { toast(err.message || "Không thêm được"); }
    });
  }
  function hookForms() {
    if (window.__pvbForms) return;
    window.__pvbForms = true;
    new MutationObserver(() => {
      const fc = document.getElementById("fCust");
      if (fc && !fc.querySelector("#pvbRefSel")) {
        const cur = state.currentCustomer && state.currentCustomer.referrer_partner_id;
        loadBook().then(() => injectRef(fc, cur || ""));
      }
      const fi = document.getElementById("newCustomerFields");
      if (fi && !fi.querySelector("#pvbRefSel")) loadBook().then(() => injectRef(fi, ""));
    }).observe(document.body, { childList: true, subtree: true });
  }

  /* ---------- gắn vào app ---------- */
  function install() {
    if (typeof VIEWS === "object" && VIEWS && !VIEWS.partners) VIEWS.partners = () => renderPartners();
    ensureView();
    try {
      if (typeof MORE_ITEMS !== "undefined" && !MORE_ITEMS.some((x) => x[0] === "partners")) MORE_ITEMS.push(["partners", "Đối tác & người giới thiệu", () => !partnerUser()]);
      if (typeof MORE_GROUPS !== "undefined") {
        const g = MORE_GROUPS.find((x) => x[0] === "Công việc");
        if (g && !g[1].includes("partners")) g[1].splice(1, 0, "partners");
      }
    } catch { /* */ }
    hookForms();
  }
  install();
  window.renderPartners = renderPartners;
})();
