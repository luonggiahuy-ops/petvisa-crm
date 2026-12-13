/* Petvisa CRM v1.69 · Trang chi tiết khách gọn như thẻ ngoài tab Khách, nhiều thông tin hơn và tuỳ chỉnh được.
   Bố cục:
     ┌ Thẻ đầu ───────────────────────────────────────────┐
     │ [cờ]  MS. Tên khách                    (D) ↻   ⌄   │
     │ [✈]   👤+ người đi cùng   ✋ người uỷ quyền          │
     │       📞 0900… · Nguồn: Facebook                    │
     │       [Khách mới] [2 ca mở] [2 bé] [✈ 20/01]        │
     │ [✎][+Pet][+Việc][📞][💬][⋯]        [📂 BG…-66]     │
     └────────────────────────────────────────────────────┘
     Các mục bên dưới là thẻ gập / mở, có số tóm tắt trên đầu.
     Nút "Tuỳ chỉnh" để sắp xếp / ẩn mục; trạng thái gập / mở và thứ tự lưu trên máy (localStorage). */
(function () {
  "use strict";
  const KEY = "pv-cust-layout-v1";
  const SECS = [
    ["todos", "#pvdTodos", "Việc cần làm"],
    ["cases", "#pvcCases", "Chuyến & bé"],
    ["passports", "#secPassports", "Hộ chiếu / người đi cùng"],
    ["flights", "#secOwnerFlights", "Vé máy bay ba mẹ"],
    ["notes", "#pvnSec", "Ghi chú"],
    ["staff", "#pvaCust", "Phụ trách"],
    ["files", "#custFiles", "Tệp của khách"],
    ["calls", "#pvcallCustSec", "Cuộc gọi"],
    ["info", "#pvcInfo", "Thông tin khác"],
  ];
  const DEF_CLOSED = ["staff", "calls", "info"];
  const e = (s) => (typeof esc === "function" ? esc(s) : String(s == null ? "" : s));
  const icon = (n, s) => (typeof ico === "function" ? ico(n, s || 16) : "");
  const CHEV = `<svg class="pv-jump-chev" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

  function loadPrefs() {
    let p = null;
    try { p = JSON.parse(localStorage.getItem(KEY) || "null"); } catch { p = null; }
    p = p && typeof p === "object" ? p : {};
    const keys = SECS.map((s) => s[0]);
    const order = (Array.isArray(p.order) ? p.order : []).filter((k) => keys.includes(k));
    keys.forEach((k) => { if (!order.includes(k)) { if (k === "todos") order.unshift(k); else if (k === "flights" && order.includes("passports")) order.splice(order.indexOf("passports") + 1, 0, k); else order.push(k); } });
    return { order, hidden: Array.isArray(p.hidden) ? p.hidden : [], closed: Array.isArray(p.closed) ? p.closed : DEF_CLOSED.slice() };
  }
  function savePrefs(p) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* chế độ riêng tư */ } }

  /* ---------- thẻ đầu ---------- */
  function flagDir(lc) {
    if (!lc) return `<span class="pvk-flag is-none" title="Chưa có ca"></span>`;
    const kind = String(lc.kind || "export");
    const foreign = kind === "import" ? (lc.oap || lc.dcode) : kind === "domestic" ? "VN" : (lc.dap || lc.dcode);
    const flag = typeof pvFlag === "function" ? pvFlag(foreign, kind === "import" ? "" : lc.dest) : "";
    const out = kind === "import";
    const plane = kind === "domestic" ? "" : `<svg class="pvk-plane ${out ? "is-out" : "is-in"}" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M12 2c.8 0 1.5.7 1.5 1.5V9l7 4v2l-7-2v4.5l2 1.5v1.5L12 19.5 8.5 20.5V19l2-1.5V13l-7 2v-2l7-4V3.5C10.5 2.7 11.2 2 12 2z"/></svg>`;
    return `<span class="pvk-flag" title="${out ? "Về Việt Nam" : kind === "domestic" ? "Nội địa" : "Đi nước ngoài"}">${flag}${plane}</span>`;
  }
  const isOpenCase = (cs) => cs && cs.current_stage !== "complete" && !cs.archived_at && !Number(cs.is_cancelled || 0);

  /* trang chi tiết không có last_case như danh sách → tự tính từ các ca (ưu tiên ca đang mở) */
  function lastCaseOf(c) {
    if (c.last_case) return c.last_case;
    const list = (c.cases || []).filter((x) => !x.archived_at && !Number(x.is_cancelled || 0));
    if (!list.length) return null;
    const cs = list.find(isOpenCase) || list[0];
    const ap = (iata) => { if (!iata) return ""; const a = (state.airports || []).find((x) => String(x.iata).toUpperCase() === String(iata).toUpperCase()); return a ? a.country_code : ""; };
    return { id: cs.id, no: cs.case_number, kind: cs.case_kind || "export", dest: cs.destination_name, dcode: cs.destination_country_code, dap: ap(cs.destination_airport), oap: ap(cs.origin_airport) };
  }
  function heroHtml(c) {
    const sn = typeof pvSalName === "function" ? pvSalName(c.full_name, c.salutation) : { prefix: "", name: c.full_name };
    const cases = (c.cases || []).filter((x) => !x.archived_at);
    const open = cases.filter(isOpenCase);
    const pets = c.pets || [];
    const t = Array.isArray(c.travelers) ? c.travelers : [];
    const col = c.owner_user_id && typeof pvStaffColor === "function" ? pvStaffColor(c.owner_user_id) : "#c2410c";
    const canGive = typeof pvCanAssignCustomer === "function" && pvCanAssignCustomer(c);
    const staff = c.owner_name
      ? `<span class="pvd-staff" title="Phụ trách: ${e(c.owner_name)}"><span class="pvx-sdot is-main" style="--av:${col}">${e(typeof pvStaffInitials === "function" ? pvStaffInitials(c.owner_name) : "")}</span><span class="pvd-staff-n">${e(c.owner_name)}</span></span>`
      : `<span class="pvd-staff is-none" title="Chưa giao"><span class="pvx-sdot is-none">?</span><span class="pvd-staff-n">Chưa giao</span></span>`;
    const src = (typeof L === "object" && L.source && L.source[c.source]) || c.source || "";
    const statusChip = typeof pvcStatusChip === "function" ? pvcStatusChip(c) : "";
    /* v1.79: ngày bay nằm dưới hình máy bay (cột trái) */
    const fm = String(c.next_flight_date || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    const cdN = fm && typeof pvCountdownDays === "function" ? pvCountdownDays(c.next_flight_date) : null;
    const cdCls = cdN == null || cdN < 0 ? "" : cdN <= 7 ? " is-red" : cdN <= 14 ? " is-amber" : "";
    const flight = fm ? `<span class="pvd-fdate${cdCls}" title="Ngày bay ${fm[3]}/${fm[2]}/${fm[1]}${cdN != null && cdN >= 0 ? ` · còn ${cdN} ngày` : ""}"><b>${fm[3]}/${fm[2]}</b><small>${cdN != null && cdN >= 0 ? (cdN === 0 ? "hôm nay" : `${cdN} ngày`) : fm[1]}</small></span>` : "";
    const travel = t.length ? `<div class="pvk-travel pvd-travel">${t.filter((x) => x.r !== "proxy").map((x) => `<span title="Người đi cùng">${icon("user-plus", 14)}<b>${e(x.n)}</b></span>`).join("")}${t.filter((x) => x.r === "proxy").map((x) => `<span class="is-proxy" title="Người được uỷ quyền mang hộ">${icon("hand", 14)}<b>${e(x.n)}</b></span>`).join("")}</div>` : "";
    return `<div class="pvd-hero" id="pvdHero">
      <div class="pvd-rail">${flagDir(lastCaseOf(c))}${flight}</div>
      <div class="pvd-main">
        <div class="pvd-l1"><h3 class="pvd-name">${sn.prefix ? `<span class="pvx-sal">${e(sn.prefix)}</span>` : ""}${e(sn.name)}</h3><span class="pvd-jump" id="pvdJumpSlot"></span></div>
        <div class="pvd-l1b">${staff}${canGive ? `<button type="button" class="pvq-swap" id="pvdGive" title="${c.owner_name ? "Đổi người phụ trách" : "Giao khách"}" aria-label="${c.owner_name ? "Đổi người phụ trách" : "Giao khách"}">${icon("refresh", 15)}</button>` : ""}</div>
        ${travel}
        <div class="pvd-meta">${c.phone ? `<span>${icon("phone", 13)} <b class="mono">${e(c.phone)}</b></span>` : ""}${src ? `<span>Nguồn: ${e(src)}</span>` : ""}${c.city ? `<span>${e(c.city)}</span>` : ""}${c.referrer_name ? `<span class="pvd-ref" title="Người giới thiệu">🤝 GT: <b>${e(c.referrer_name)}</b>${c.referrer_phone ? ` · <a class="mono" href="${e(typeof telHref === "function" ? telHref(c.referrer_phone) : "tel:" + c.referrer_phone)}" data-direct>${e(c.referrer_phone)}</a>` : ""}</span>` : ""}</div>
        <div class="pvd-pills">${statusChip}${open.length ? `<span class="pvd-pill">${icon("folder", 13)} ${open.length} ca mở</span>` : cases.length ? `<span class="pvd-pill is-muted">${cases.length} ca đã đóng</span>` : ""}</div>
        ${petStrip(pets)}
      </div>
    </div>`;
  }

  function primaryBtnHtml(c) {
    const open = (c.cases || []).filter(isOpenCase);
    if (open.length) {
      const first = open[0];
      return `<button type="button" class="pvc-mk is-view pvd-main-btn" data-pvd-case="${e(first.id)}" title="Mở ca ${e(first.case_number)}">${icon("folder-open", 18)}<b class="mono">${e(first.case_number)}</b>${open.length > 1 ? `<span class="pvd-more">+${open.length - 1}</span>` : ""}</button>`;
    }
    const can = typeof canOpenCase === "function" ? canOpenCase() : (typeof canWrite === "function" && canWrite());
    if (!can || c.archived_at) return "";
    return `<button type="button" class="primary pvd-main-btn" id="pvdNewCase">${icon("plus", 16)} Tạo ca</button>`;
  }

  /* ---------- các mục ---------- */
  function sumFor(key, el, c) {
    if (key === "cases") { const n = (c.cases || []).filter((x) => !x.archived_at).length; const p = (c.pets || []).length; return [n ? `${n} ca` : "", p ? `${p} bé` : ""].filter(Boolean).join(" · "); }
    if (key === "passports") { const n = el.querySelectorAll(".travel-card").length; return n ? String(n) : "Chưa có"; }
    if (key === "notes") { const n = el.querySelectorAll(".pvn-item").length; return n ? String(n) : ""; }
    if (key === "files") { const n = el.querySelectorAll(".att-list > li:not(.deleted)").length; return n ? `${n} tệp` : ""; }
    if (key === "calls") { const n = el.querySelectorAll(".pvcall-item, .pvcall-row, li").length; return n ? String(n) : ""; }
    if (key === "staff") return c.owner_name || "";
    if (key === "todos") { const n = el.querySelectorAll(".pvd-todo:not(.is-done)").length; return n ? `${n} việc` : ""; }
    return "";
  }
  function headOf(el) { return el.querySelector(":scope > .pv-topic-head, :scope > .pvc-sec-head, :scope > .travel-head, :scope > .pva-head, :scope > h3"); }

  function ensureAcc(el, key, prefs, title) {
    let head = headOf(el);
    if (!head) return;
    head.classList.add("pv-topic-head", "pvd-head");
    if (title && !el.dataset.pvdTitled) {
      el.dataset.pvdTitled = "1";
      const h = head.matches("h3") ? head : head.querySelector("h3");
      if (h && key === "passports") { const tn = [...h.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim()); if (tn) tn.textContent = "Hộ chiếu"; }
      if (h && key === "info") { const tn = [...h.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim()); if (tn) tn.textContent = title + " "; }
    }
    if (!el.classList.contains("pv-topic-acc")) {
      el.classList.add("pv-topic-acc");
      el.dataset.pvTopicAcc = "1";
      const tg = document.createElement("button");
      tg.type = "button"; tg.className = "pv-topic-toggle"; tg.setAttribute("aria-label", "Gập / mở mục"); tg.innerHTML = CHEV;
      head.appendChild(tg);
      tg.addEventListener("click", (ev) => { ev.preventDefault(); ev.stopPropagation(); el.classList.toggle("is-open"); remember(el, key); });
      head.addEventListener("click", (ev) => { if (ev.target.closest("a, button, input, select, textarea, label")) return; el.classList.toggle("is-open"); remember(el, key); });
    } else if (!el.dataset.pvdHooked) {
      /* mục đã có nút gập của bản cũ: chỉ ghi nhớ trạng thái sau khi bấm */
      el.dataset.pvdHooked = "1";
      head.addEventListener("click", () => setTimeout(() => remember(el, key), 0));
    }
    if (!el.dataset.pvdInit) {
      el.dataset.pvdInit = "1";
      const shut = prefs.closed.includes(key);
      el.classList.toggle("is-open", !shut);
      const tg = head.querySelector(".pv-topic-toggle");
      if (tg) tg.setAttribute("aria-expanded", shut ? "false" : "true");
    }
    let sum = head.querySelector(".pvd-sum");
    if (!sum) {
      sum = document.createElement("span"); sum.className = "pvd-sum";
      const tg = head.querySelector(".pv-topic-toggle");
      head.insertBefore(sum, tg || null);
    }
    return sum;
  }
  function remember(el, key) {
    const p = loadPrefs();
    const open = el.classList.contains("is-open");
    p.closed = p.closed.filter((k) => k !== key);
    if (!open) p.closed.push(key);
    savePrefs(p);
  }

  let busy = false;
  function enhance() {
    const dr = document.getElementById("drawer");
    const body = document.getElementById("drawerBody");
    const c = typeof state === "object" ? state.currentCustomer : null;
    if (!dr || !body || !c || !dr.classList.contains("is-customer") || busy) return;
    busy = true;
    try {
      const prefs = loadPrefs();
      body.classList.add("pvd-body");
      const head = body.querySelector(".pvc-head");
      if (head && !head.querySelector("#pvdHero")) {
        head.classList.add("pvd-head-card");
        const main = head.querySelector(".pvc-head-main");
        const jump = head.querySelector("#pvcJump");
        if (main) main.insertAdjacentHTML("beforebegin", heroHtml(c));
        const slot = head.querySelector("#pvdJumpSlot");
        if (jump && slot) slot.appendChild(jump);
        /* v1.78: cây bút sửa thông tin khách đặt ngay cạnh tên */
        const pen = head.querySelector("#btnEditCustomer");
        const nameEl = head.querySelector(".pvd-name");
        if (pen && nameEl) { pen.classList.add("pvd-pen"); nameEl.insertAdjacentElement("afterend", pen); }
        /* v1.79: "+ Việc" chuyển xuống thành nút + cạnh tiêu đề "Việc cần làm" */
        const oldAdd = head.querySelector("#btnAddTodoCust");
        if (oldAdd) oldAdd.classList.add("pvd-hide");
        const acts = head.querySelector(".pvc-acts");
        if (acts) {
          const chips = acts.querySelector(".pvc-case-chips, #btnOpenCase");
          if (chips) chips.classList.add("pvd-hide");
          acts.insertAdjacentHTML("beforeend", primaryBtnHtml(c));
        }
        head.querySelectorAll("[data-pvd-case]").forEach((b) => b.addEventListener("click", () => (window.openCase || openCase)(b.dataset.pvdCase).catch(showError)));
        const nb = head.querySelector("#pvdNewCase");
        if (nb) nb.addEventListener("click", () => { const old = document.getElementById("btnOpenCase"); if (old) old.click(); else if (typeof openCaseForm === "function") openCaseForm(c); });
        const gv = head.querySelector("#pvdGive");
        if (gv) gv.addEventListener("click", async () => { try { const r = await pvGiveCustomer(c.id); if (r) openCustomer(c.id).catch(showError); } catch (err) { toast(err.message || "Không giao được"); } });
        /* v1.81: hàng tab icon (đậm = đủ thông tin, nhạt = còn thiếu) + nút Tuỳ chỉnh */
        if (!body.querySelector("#pvdTools")) {
          head.insertAdjacentHTML("afterend", `<div class="pvd-tools pvd-tabbar" id="pvdTools"><div class="pvd-tabs" id="pvdTabs" role="tablist" aria-label="Mục thông tin khách"></div><button type="button" class="pvd-tune" id="pvdTune" title="Tuỳ chỉnh: ẩn / xếp thứ tự mục" aria-label="Tuỳ chỉnh">${icon("settings", 17)}</button></div>`);
          body.querySelector("#pvdTune").addEventListener("click", openTune);
        }
      }
      /* v1.79: việc cần làm của khách */
      if (!body.querySelector("#pvdTodos") && !(typeof isPartner === "function" && isPartner())) {
        const tools = body.querySelector("#pvdTools");
        const box = document.createElement("section");
        box.id = "pvdTodos"; box.className = "pvd-todos"; box.hidden = true; box.dataset.cust = c.id;
        const canAdd = typeof canWrite !== "function" || canWrite();
        box.innerHTML = `<h3>Việc cần làm${canAdd ? ` <button type="button" class="pvd-todo-add" id="pvdTodoAdd" title="Thêm việc cần làm" aria-label="Thêm việc cần làm">+</button>` : ""}</h3><div class="pvd-todo-body"></div>`;
        const ad = box.querySelector("#pvdTodoAdd");
        if (ad) ad.addEventListener("click", (ev) => { ev.stopPropagation(); if (typeof openTodoForm === "function") openTodoForm({ customer_id: c.id, due_date: new Date(Date.now() + 31 * 3600e3).toISOString().slice(0, 10) }); });
        if (tools) tools.insertAdjacentElement("afterend", box); else body.appendChild(box);
        loadTodos(box);
      }
      /* sắp xếp + gập / mở + ẩn mục */
      SECS.forEach(([key, sel, title]) => {
        const el = body.querySelector(sel);
        if (!el) return;
        el.classList.add("pvd-sec");
        el.style.order = String(10 + prefs.order.indexOf(key));
        const sum = ensureAcc(el, key, prefs, title);
        if (sum) { const t = sumFor(key, el, c); if (sum.textContent !== t) sum.textContent = t; }
      });
      paintTabs(body, c, prefs);
      const pets = body.querySelector("#pvcPets");
      if (pets) pets.hidden = true;
    } finally { busy = false; }
  }

  /* ---------- v1.89: hàng ảnh tròn các bé ----------
     Viền xanh = đủ giấy tờ trong ca đang mở · vàng = còn thiếu · xám = không có ca đang mở. Bấm ảnh → trang bé. */
  function petStrip(pets) {
    if (!pets || !pets.length) return "";
    const items = pets.map((p) => {
      const tot = p.docs_total == null ? null : Number(p.docs_total);
      const done = Number(p.docs_done || 0);
      const st = tot == null || tot === 0 ? "none" : done >= tot ? "full" : "part";
      const tip = st === "none" ? "Chưa có giấy tờ cần theo dõi" : st === "full" ? `Đủ giấy tờ (${done}/${tot})` : `Giấy tờ ${done}/${tot}`;
      const sp = String(p.species || "").toLowerCase();
      const emoji = /cat|mèo/.test(sp) ? "🐱" : /dog|chó/.test(sp) ? "🐶" : "🐾";
      const img = p.photo_id ? `<img src="/api/pets/${encodeURIComponent(p.id)}/photo?v=${encodeURIComponent(p.photo_id)}" alt="" loading="lazy" />` : `<span class="pvd-petav-emo" aria-hidden="true">${emoji}</span>`;
      const name = String(p.name || "").replace(/^bé\s+/i, "");
      return `<button type="button" class="pvd-petav is-${st}" data-pet="${e(p.id)}" title="${e(p.name || "")} · ${e(tip)}" aria-label="${e(p.name || "")}: ${e(tip)}">
        <span class="pvd-petav-ring">${img}</span><span class="pvd-petav-name">${e(name)}</span></button>`;
    }).join("");
    return `<div class="pvd-petstrip" role="list" aria-label="Các bé">${items}</div>`;
  }

  document.addEventListener("click", (ev) => {
    const b = ev.target.closest && ev.target.closest(".pvd-petav[data-pet]");
    if (!b) return;
    ev.preventDefault();
    if (typeof openPet === "function") openPet(b.dataset.pet).catch((err) => (typeof showError === "function" ? showError(err) : console.warn(err)));
  });

  /* ---------- hàng tab icon ---------- */
  const TAB_KEY = "pv-cust-tab";
  const SVG = (d) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const TICO = {
    todos: SVG('<rect x="4.2" y="4.2" width="15.6" height="15.6" rx="3"/><path d="m8 12.2 2.6 2.5 5.6-5.7"/>'),
    cases: SVG('<path d="M3.6 8.2A1.6 1.6 0 0 1 5.2 6.6h3.8l1.5 1.8h8.3a1.6 1.6 0 0 1 1.6 1.6v8.2a1.6 1.6 0 0 1-1.6 1.6H5.2a1.6 1.6 0 0 1-1.6-1.6z"/><path d="M9 14.6h6"/>'),
    passports: SVG('<rect x="5" y="3.2" width="14" height="17.6" rx="2"/><circle cx="12" cy="10.4" r="3.2"/><path d="M7.4 10.4h9.2M12 7.2c-1 .9-1.5 2-1.5 3.2s.5 2.3 1.5 3.2c1-.9 1.5-2 1.5-3.2S13 8.1 12 7.2M9 17h6"/>'),
    flights: SVG('<path d="M2.5 19h19"/><path d="M3.2 13.6 6 12.5l2.6 1.7 4-1.6L7 7.6l2-.8 7.3 3.9 3.3-1.3a1.6 1.6 0 0 1 1.2 3l-14 5.4a1.6 1.6 0 0 1-1.7-.4z"/>'),
    notes: SVG('<path d="M6 3.8h8.4L19 8.4v11a.8.8 0 0 1-.8.8H6a.8.8 0 0 1-.8-.8V4.6a.8.8 0 0 1 .8-.8z"/><path d="M14 3.8v4.8h5M8.6 12.6h6.8M8.6 16h4.4"/>'),
    files: SVG('<path d="m20 11.2-7.8 7.8a4.8 4.8 0 0 1-6.8-6.8l7.8-7.8a3.2 3.2 0 0 1 4.5 4.5l-7.8 7.8a1.6 1.6 0 0 1-2.3-2.3l7.2-7.2"/>'),
    calls: SVG('<path d="M20 16.4v2.6a1.8 1.8 0 0 1-2 1.8A17.6 17.6 0 0 1 3.2 6 1.8 1.8 0 0 1 5 4h2.6a1.8 1.8 0 0 1 1.8 1.5l.4 2.4a1.8 1.8 0 0 1-.5 1.6l-1.1 1.1a14 14 0 0 0 5.2 5.2l1.1-1.1a1.8 1.8 0 0 1 1.6-.5l2.4.4a1.8 1.8 0 0 1 1.5 1.8z"/>'),
    staff: SVG('<circle cx="12" cy="8" r="3.6"/><path d="M4.8 20a7.2 7.2 0 0 1 14.4 0"/>'),
    info: SVG('<circle cx="12" cy="12" r="8.6"/><path d="M12 11v5.4M12 7.8h.01"/>'),
  };
  const SHORT = { todos: "Việc", cases: "Chuyến", passports: "Hộ chiếu", flights: "Vé ba mẹ", notes: "Ghi chú", files: "Tệp", calls: "Gọi", staff: "Phụ trách", info: "Khác" };
  function tabState(key, el, c) {
    const cnt = (q) => el.querySelectorAll(q).length;
    if (key === "todos") {
      const open = cnt(".pvd-todo:not(.is-done)"); const late = cnt(".pvd-todo:not(.is-done) .pvd-due.is-late");
      return { st: late ? "alert" : open ? "part" : "none", n: open, tip: late ? `${late} việc trễ hạn` : open ? `${open} việc đang mở, chưa xong` : "Không còn việc đang mở" };
    }
    if (key === "cases") {
      const all = (c.cases || []).filter((x) => !x.archived_at); const open = all.filter(isOpenCase).length;
      return { st: open ? "full" : all.length ? "part" : "none", n: open || all.length, tip: open ? `${open} ca đang mở` : all.length ? `${all.length} ca đã đóng` : "Chưa có ca" };
    }
    if (key === "passports") {
      const ps = c.passports || [];
      const warn = ps.some((p) => p.expiry_warn);
      const pri = ps.find((p) => p.traveler_role === "primary") || ps[0];
      const ok = pri && pri.passport_number && pri.expiry_date;
      return { st: warn ? "alert" : ok ? "full" : ps.length ? "part" : "none", n: ps.length, tip: warn ? "Có hộ chiếu hết hạn / sắp hết hạn" : ok ? "Đã có số và hạn hộ chiếu" : ps.length ? "Còn thiếu số hoặc ngày hết hạn hộ chiếu" : "Chưa có hộ chiếu" };
    }
    if (key === "flights") { const n = (c.flights || []).length; return { st: n ? "full" : "none", n, tip: n ? `${n} vé` : "Chưa có vé" }; }
    if (key === "notes") { const n = cnt(".pvn-item"); return { st: n ? "full" : "none", n, tip: n ? `${n} ghi chú` : "Chưa có ghi chú" }; }
    if (key === "files") { const n = cnt(".att-list > li:not(.deleted)"); return { st: n ? "full" : "none", n, tip: n ? `${n} tệp` : "Chưa có tệp" }; }
    if (key === "calls") { const n = cnt(".pvcall-item, .pvcall-row"); return { st: n ? "full" : "none", n, tip: n ? `${n} cuộc gọi` : "Chưa ghi cuộc gọi" }; }
    if (key === "staff") return { st: c.owner_name ? "full" : "none", n: 0, tip: c.owner_name ? `Phụ trách: ${c.owner_name}` : "Chưa giao" };
    if (key === "info") { const have = [c.email, c.address || c.city, c.date_of_birth || c.zalo].filter(Boolean).length; return { st: have >= 2 ? "full" : have ? "part" : "none", n: 0, tip: have >= 2 ? "Đủ thông tin liên hệ" : "Còn thiếu email / địa chỉ" }; }
    return { st: "none", n: 0, tip: "" };
  }
  let tabPicked = null; /* khách đang xem: anh / chị đã tự bấm tab chưa */
  function activeTab(body, c, avail) {
    if (body.dataset.pvdCust !== c.id) { body.dataset.pvdCust = c.id; body.dataset.pvdTab = ""; tabPicked = null; }
    let k = body.dataset.pvdTab;
    if (!k || !avail.includes(k)) {
      let saved = ""; try { saved = localStorage.getItem(TAB_KEY) || ""; } catch { /* */ }
      k = avail.includes(saved) ? saved : avail.includes("cases") ? "cases" : avail[0];
      body.dataset.pvdTab = k;
    }
    return k;
  }
  function paintTabs(body, c, prefs) {
    const bar = body.querySelector("#pvdTabs");
    if (!bar) return;
    body.classList.add("pvd-tabbed");
    const secs = prefs.order.map((k) => SECS.find((x) => x[0] === k)).filter(Boolean)
      .map(([key, sel]) => [key, body.querySelector(sel)]).filter(([key, el]) => el && key !== "staff" && key !== "flights" && !prefs.hidden.includes(key));
    const avail = secs.map((x) => x[0]);
    if (!avail.length) return;
    /* có việc trễ hạn mà chưa tự chọn tab → mở thẳng tab Việc */
    const todoEl = body.querySelector("#pvdTodos");
    if (todoEl && tabPicked !== c.id && body.dataset.pvdCust === c.id && avail.includes("todos") && tabState("todos", todoEl, c).st === "alert") body.dataset.pvdTab = "todos";
    const act = activeTab(body, c, avail);
    const html = secs.map(([key, el]) => {
      const t = tabState(key, el, c);
      return `<button type="button" role="tab" class="pvd-tab is-${t.st} ${key === act ? "is-active" : ""}" data-pvd-tab="${key}" aria-selected="${key === act}" title="${e(SHORT[key])} · ${e(t.tip)}" aria-label="${e(SHORT[key])}: ${e(t.tip)}">
        <span class="pvd-tab-ico">${TICO[key] || ""}${t.n ? `<span class="pvd-tab-n">${t.n > 99 ? "99+" : t.n}</span>` : ""}${t.st === "alert" ? `<span class="pvd-tab-dot"></span>` : ""}</span>
        <span class="pvd-tab-l">${e(SHORT[key])}</span></button>`;
    }).join("");
    if (bar._html !== html) {
      bar._html = html; bar.innerHTML = html;
      bar.querySelectorAll("[data-pvd-tab]").forEach((b) => b.addEventListener("click", () => {
        body.dataset.pvdTab = b.dataset.pvdTab; tabPicked = c.id;
        try { localStorage.setItem(TAB_KEY, b.dataset.pvdTab); } catch { /* */ }
        paintTabs(body, c, loadPrefs());
        const tb = body.querySelector("#pvdTools");
        if (tb && tb.getBoundingClientRect().top < 0) tb.scrollIntoView({ block: "start" });
      }));
      const a = bar.querySelector(".is-active");
      if (a && a.scrollIntoView) a.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    SECS.forEach(([key, sel]) => {
      const el = body.querySelector(sel);
      if (!el) return;
      /* v1.84: vé máy bay ba mẹ hiện chung tab Chuyến (vé thuộc chuyến bay) */
      const on = (key === act || (key === "flights" && act === "cases")) && key !== "staff" && !prefs.hidden.includes(key);
      if (el.hidden === on) el.hidden = !on;
      if (on && !el.classList.contains("is-open")) el.classList.add("is-open");
    });
  }
  /* chế độ tab: bấm tiêu đề mục không gập mục */
  document.addEventListener("click", (ev) => {
    const h = ev.target.closest && ev.target.closest(".pvd-tabbed .pvd-sec > .pvd-head");
    if (!h || ev.target.closest("a, button:not(.pv-topic-toggle), input, select, textarea, label")) return;
    ev.stopPropagation(); ev.preventDefault();
  }, true);

  /* ---------- việc cần làm ---------- */
  function dm(iso) { const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}` : ""; }
  function todayVN() { return new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10); }
  function todoRow(t) {
    const done = t.status === "done";
    const who = (t.assignees || []).map((a) => a.name).join(", ") || "Chưa giao";
    const late = !done && t.due_date && String(t.due_date).slice(0, 10) < todayVN();
    const today = !done && t.due_date && String(t.due_date).slice(0, 10) === todayVN();
    return `<li class="pvd-todo ${done ? "is-done" : ""}">
      <button type="button" class="pvd-tick ${done ? "is-on" : ""}" data-tdone="${e(t.id)}" data-st="${e(t.status)}" data-case="${e(t.case_id || "")}" data-title="${e(t.title)}" aria-label="${done ? "Mở lại việc" : "Đánh dấu xong"}" title="${done ? "Mở lại" : "Đánh dấu xong"}">${done ? "✓" : ""}</button>
      <button type="button" class="pvd-todo-main" data-tedit="${e(t.id)}" title="Sửa việc">
        <b>${e(t.title)}</b>
        <span class="small muted">${t.due_date ? `<span class="pvd-due ${late ? "is-late" : today ? "is-today" : ""}">${late ? "Trễ · " : today ? "Hôm nay · " : ""}${e(dm(t.due_date))}</span> · ` : ""}${e(who)}</span>
      </button>
      <span class="pvd-todo-pen" aria-hidden="true">${icon("pencil", 15)}</span>
      ${typeof pvTodoLinks === "function" ? pvTodoLinks(t, { skip: "customer" }) : ""}
    </li>`;
  }
  async function loadTodos(box) {
    const id = box.dataset.cust;
    let rows = [];
    try { rows = (await api(`/api/todos?customer_id=${encodeURIComponent(id)}&status=all`)).data || []; } catch { return; }
    if (!box.isConnected) return;
    rows = rows.filter((t) => t.status !== "cancelled");
    const open = rows.filter((t) => t.status !== "done");
    const done = rows.filter((t) => t.status === "done");
    const b = box.querySelector(".pvd-todo-body");
    b.innerHTML = `${open.length ? `<ul class="pvd-todo-list">${open.map(todoRow).join("")}</ul>` : `<p class="small muted pvd-todo-empty">${done.length ? "Không còn việc nào đang mở." : "Chưa có việc nào. Bấm + để thêm."}</p>`}
      ${done.length ? `<details class="pvd-todo-done"><summary>Đã xong (${done.length})</summary><ul class="pvd-todo-list">${done.slice(0, 20).map(todoRow).join("")}</ul></details>` : ""}`;
    b.querySelectorAll("[data-tdone]").forEach((x) => x.addEventListener("click", async () => {
      const wasDone = x.dataset.st === "done";
      x.disabled = true;
      try {
        await patch(`/api/todos/${x.dataset.tdone}`, { status: wasDone ? "open" : "done" });
        toast(wasDone ? "Đã mở lại việc" : "Đã xong việc");
        document.dispatchEvent(new CustomEvent("pv:todos-changed"));
        if (!wasDone && x.dataset.case && typeof pvAfterDone === "function") pvAfterDone({ caseId: x.dataset.case, title: x.dataset.title }); /* v1.90 */
      } catch (err) { x.disabled = false; toast(err.message || "Không cập nhật được"); }
    }));
    b.querySelectorAll("[data-tedit]").forEach((x) => x.addEventListener("click", () => {
      if (typeof pvEditTodo === "function") pvEditTodo(x.dataset.tedit).catch(showError);
    }));
    box.dataset.has = rows.length ? "1" : "";
    const prefs = loadPrefs();
    const sum = box.querySelector(".pvd-sum");
    if (sum) sum.textContent = sumFor("todos", box, {});
    const body = document.getElementById("drawerBody");
    const cc = typeof state === "object" ? state.currentCustomer : null;
    if (body && cc) paintTabs(body, cc, prefs);
  }
  document.addEventListener("pv:todos-changed", () => {
    const box = document.getElementById("pvdTodos");
    if (box) loadTodos(box);
  });

  /* ---------- tấm Tuỳ chỉnh ---------- */
  function openTune() {
    const p = loadPrefs();
    const name = (k) => (SECS.find((s) => s[0] === k) || [])[2] || k;
    const paint = () => {
      const box = document.getElementById("pvdTuneList");
      if (!box) return;
      box.innerHTML = p.order.map((k, i) => k === "staff" || k === "flights" ? "" : `<li class="pvd-tune-row ${p.hidden.includes(k) ? "is-off" : ""}">
          <label class="check"><input type="checkbox" data-show="${k}" ${p.hidden.includes(k) ? "" : "checked"} /> ${e(name(k))}</label>
          <span class="pvd-tune-mv">
            <button type="button" class="pvq-swap" data-up="${i}" ${i === 0 ? "disabled" : ""} aria-label="Đưa ${e(name(k))} lên">↑</button>
            <button type="button" class="pvq-swap" data-dn="${i}" ${i === p.order.length - 1 ? "disabled" : ""} aria-label="Đưa ${e(name(k))} xuống">↓</button>
          </span></li>`).join("");
      box.querySelectorAll("[data-show]").forEach((x) => x.addEventListener("change", () => {
        p.hidden = p.hidden.filter((k) => k !== x.dataset.show);
        if (!x.checked) p.hidden.push(x.dataset.show);
        savePrefs(p); paint(); enhance();
      }));
      box.querySelectorAll("[data-up],[data-dn]").forEach((b) => b.addEventListener("click", () => {
        const i = Number(b.dataset.up ?? b.dataset.dn);
        const j = b.dataset.up != null ? i - 1 : i + 1;
        [p.order[i], p.order[j]] = [p.order[j], p.order[i]];
        savePrefs(p); paint(); enhance();
      }));
    };
    openModal("Tuỳ chỉnh trang khách", `<p class="small muted">Chọn mục muốn hiện và thứ tự. Lưu trên máy này, áp dụng cho mọi khách.</p>
      <ul class="pvd-tune-list" id="pvdTuneList"></ul>
      <div class="row-actions"><button type="button" class="secondary" id="pvdTuneReset">Đặt lại mặc định</button><button type="button" class="primary" id="pvdTuneDone">Xong</button></div>`);
    paint();
    document.getElementById("pvdTuneDone").onclick = () => { closeModal(); enhance(); };
    document.getElementById("pvdTuneReset").onclick = () => {
      try { localStorage.removeItem(KEY); } catch { /* */ }
      const q = loadPrefs(); p.order = q.order; p.hidden = q.hidden; p.closed = q.closed;
      paint();
      const body = document.getElementById("drawerBody");
      if (body) body.querySelectorAll(".pvd-sec").forEach((el) => { delete el.dataset.pvdInit; });
      enhance();
    };
  }

  /* ---------- gắn vào app ---------- */
  function install() {
    const body = document.getElementById("drawerBody");
    if (!body || body._pvd) return Boolean(body);
    body._pvd = true;
    let t = null;
    new MutationObserver(() => { clearTimeout(t); t = setTimeout(enhance, 60); }).observe(body, { childList: true, subtree: true });
    return true;
  }
  const iv = setInterval(() => { if (install()) clearInterval(iv); }, 400);
})();
