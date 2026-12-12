/* Petvisa CRM v1.80 · Chỉnh nhẹ giao diện sau buổi rà soát toàn bộ tab
   - Nút nổi (💬, +) tự ẩn khi cuộn xuống, hiện lại khi cuộn lên → không che nội dung.
   - Danh sách tệp gọn: bấm cả dòng để xem; Tải về / Xoá gom vào nút ⋯.
   - Hôm nay: "Ca đang mở của tôi" = 0 thì thu thành 1 dòng.
   - Việc: bỏ các ô số 0, menu nhảy mục đưa lên cùng hàng tiêu đề.
   - Phản ánh (điện thoại): hàng chip lọc nhanh, bộ lọc đầy đủ gập trong "Lọc thêm".
   - Lịch (điện thoại): thêm dạng Danh sách theo ngày (mặc định), vẫn chuyển về dạng tháng được. */
(function () {
  "use strict";
  const mobile = () => !(typeof isDesk === "function" ? isDesk() : window.matchMedia("(min-width: 1024px)").matches);
  const icon = (n, s) => (typeof ico === "function" ? ico(n, s || 16) : "");
  const e = (s) => (typeof esc === "function" ? esc(s) : String(s == null ? "" : s));

  /* ---------- v1.86: hộp xác nhận trong app (thay hộp confirm của trình duyệt) ----------
     pvConfirm(câu hỏi) → Promise<boolean>. Nút nguy hiểm (xoá / huỷ / gỡ / thu hồi / rời / từ chối) tô đỏ. */
  window.pvConfirm = function pvConfirm(message, opts) {
    opts = opts || {};
    return new Promise((resolve) => {
      const msg = String(message == null ? "" : message);
      const danger = opts.danger != null ? opts.danger : /x[oó][aá]|h[ủu]y|g[ỡo]\b|thu h[ồo]i|r[ờo]i nh[óo]m|t[ừu] ch[ốo]i|b[ỏo] l[ầa]n/i.test(msg);
      const okLabel = opts.ok || (/x[oó][aá]/i.test(msg) ? "Xoá" : /thu h[ồo]i/i.test(msg) ? "Thu hồi" : /r[ờo]i nh[óo]m/i.test(msg) ? "Rời nhóm" : "Đồng ý");
      const prevFocus = document.activeElement;
      const wrap = document.createElement("div");
      wrap.className = "pv-cf"; wrap.setAttribute("role", "alertdialog"); wrap.setAttribute("aria-modal", "true");
      wrap.innerHTML = `<div class="pv-cf-box"><p class="pv-cf-msg"></p><div class="pv-cf-acts"><button type="button" class="secondary" data-cf="0">Huỷ</button><button type="button" class="${danger ? "pv-cf-danger" : "primary"}" data-cf="1"></button></div></div>`;
      wrap.querySelector(".pv-cf-msg").textContent = msg;
      wrap.querySelector('[data-cf="1"]').textContent = okLabel;
      const done = (v) => {
        document.removeEventListener("keydown", onKey, true);
        wrap.remove();
        try { if (prevFocus && prevFocus.focus) prevFocus.focus(); } catch { /* */ }
        resolve(v);
      };
      const onKey = (ev) => {
        if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); done(false); }
        else if (ev.key === "Enter") { ev.preventDefault(); ev.stopPropagation(); done(true); }
      };
      wrap.addEventListener("click", (ev) => {
        const b = ev.target.closest("[data-cf]");
        if (b) { ev.stopPropagation(); done(b.dataset.cf === "1"); }
        else if (ev.target === wrap) done(false);
      });
      document.addEventListener("keydown", onKey, true);
      document.body.appendChild(wrap);
      setTimeout(() => { const f = wrap.querySelector('[data-cf="1"]'); if (f) f.focus(); }, 30);
    });
  };

  /* ---------- nút nổi ẩn khi cuộn xuống ---------- */
  const lastTop = new WeakMap();
  let hideT = null;
  document.addEventListener("scroll", (ev) => {
    const t = ev.target === document ? document.scrollingElement : ev.target;
    if (!t || !mobile()) return;
    if (t.closest && t.closest("#drawer, .modal, .pv18-fsheet")) return;
    const y = t.scrollTop || 0;
    const prev = lastTop.get(t) || 0;
    lastTop.set(t, y);
    if (Math.abs(y - prev) < 6) return;
    const down = y > prev && y > 80;
    document.body.classList.toggle("pv-fab-hide", down);
    clearTimeout(hideT);
    /* dừng cuộn 2,5 giây thì hiện lại */
    if (down) hideT = setTimeout(() => document.body.classList.remove("pv-fab-hide"), 2500);
  }, { capture: true, passive: true });

  /* ---------- danh sách tệp gọn ---------- */
  let menuEl = null;
  function closeMenu() { if (menuEl) { menuEl.remove(); menuEl = null; } }
  document.addEventListener("click", (ev) => { if (menuEl && !ev.target.closest(".pv-att-menu, .pv-att-more")) closeMenu(); }, true);
  /* gom các nút phụ của một hàng vào nút ⋯; giữ lại nút `keep`; bấm cả hàng = bấm `keep` */
  function compactActions(acts, keep, row) {
    if (!acts || acts.dataset.pvc) return;
    acts.dataset.pvc = "1";
    const rest = [...acts.children].filter((x) => x !== keep && x.matches("a, button"));
    if (!rest.length) return;
    if (row) row.classList.add("pv-att-row");
    rest.forEach((x) => x.classList.add("pv-att-hid"));
    const more = document.createElement("button");
    more.type = "button"; more.className = "crm-icon-btn pvc-ico-btn pv-att-more";
    more.title = "Thao tác khác"; more.setAttribute("aria-label", "Thao tác khác");
    more.innerHTML = icon("more", 16) || "⋯";
    acts.appendChild(more);
    more.addEventListener("click", (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      if (menuEl && menuEl._for === more) { closeMenu(); return; }
      closeMenu();
      const m = document.createElement("div");
      m.className = "pv-att-menu"; m.setAttribute("role", "menu"); m._for = more;
      rest.forEach((x) => {
        const lab = x.getAttribute("title") || x.getAttribute("aria-label") || x.textContent.trim();
        const b = document.createElement("button");
        b.type = "button"; b.setAttribute("role", "menuitem");
        if (/x[oó][aá]/i.test(lab)) b.classList.add("is-danger");
        b.innerHTML = `${x.querySelector("svg") ? x.querySelector("svg").outerHTML : ""}<span>${e(lab)}</span>`;
        b.addEventListener("click", (ev2) => { ev2.stopPropagation(); closeMenu(); x.click(); });
        m.appendChild(b);
      });
      document.body.appendChild(m);
      const r = more.getBoundingClientRect();
      const w = 190;
      m.style.top = `${Math.min(window.innerHeight - m.offsetHeight - 8, r.bottom + 4)}px`;
      m.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w))}px`;
      menuEl = m;
    });
    if (keep && row && !row.dataset.pvTap) {
      row.dataset.pvTap = "1";
      row.addEventListener("click", (ev) => {
        if (ev.target.closest("a, button, input, select, textarea, label, .att-actions, .travel-actions")) return;
        keep.click();
      });
    }
  }
  window.pvCompactActions = compactActions;
  function compactFiles(root) {
    root.querySelectorAll(".att-list > li .att-actions:not([data-pvc])").forEach((acts) => {
      const view = acts.querySelector("[data-attview], [data-cattview], a[title='Xem']");
      compactActions(acts, view, acts.closest("li"));
    });
    /* thẻ hộ chiếu: giữ nút xem ảnh (hoặc sửa), Sửa / Xoá vào ⋯; dòng thông tin ngắn gọn */
    root.querySelectorAll("#secPassports .travel-card").forEach((card) => {
      const acts = card.querySelector(".travel-actions");
      if (acts && !acts.dataset.pvc) {
        const keep = acts.querySelector("[data-pspphoto]") || acts.querySelector("[data-pspedit]");
        const edit = acts.querySelector("[data-pspedit]");
        compactActions(acts, keep, null);
        if (edit && !card.dataset.pvTap) {
          card.dataset.pvTap = "1";
          card.addEventListener("click", (ev) => { if (ev.target.closest("a, button")) return; edit.click(); });
        }
      }
      const kv = card.querySelector(".travel-kv:not([data-pvk])");
      if (kv) {
        kv.dataset.pvk = "1";
        [...kv.querySelectorAll("dt")].forEach((dt) => {
          const dd = dt.nextElementSibling; if (!dd || dd.tagName !== "DD") return;
          const k = dt.textContent.trim();
          if (k === "Số hộ chiếu") dd.classList.add("pvd-k-num");
          else if (k === "Ngày hết hạn") dd.textContent = "hết hạn " + dd.textContent;
          else if (k === "Ngày sinh") dd.textContent = "sinh " + dd.textContent;
          else if (k === "Ghi chú") dd.classList.add("pvd-k-note");
          else if (k === "Ngày cấp" || k === "Nơi cấp" || k === "Giới tính") dd.hidden = true;
        });
      }
    });
  }

  /* ---------- Hôm nay: khối ca đang mở = 0 ---------- */
  function todayPipe(root) {
    root.querySelectorAll(".pvt-pipe").forEach((p) => {
      const n = Number((p.querySelector(".pvt-pipe-head b") || {}).textContent || 0);
      p.classList.toggle("is-empty", !n);
    });
  }

  /* ---------- Việc ---------- */
  function myWork() {
    const v = document.getElementById("view-mywork");
    if (!v) return;
    const stats = v.querySelector(".pvw-stats");
    if (stats) stats.classList.toggle("is-all-zero", !stats.querySelector(".pvw-stat:not(.zero)"));
    /* nút "Thêm việc" → nút + tròn cạnh tiêu đề (cùng kiểu trang khách) */
    const add = v.querySelector("#pvAddTodo:not([data-pvr])");
    if (add) { add.dataset.pvr = "1"; add.className = "pvd-todo-add"; add.textContent = "+"; add.title = "Thêm việc"; add.setAttribute("aria-label", "Thêm việc"); }
  }

  /* ---------- Phản ánh: chip lọc nhanh ---------- */
  const TK_KEY = "pv-tk-more";
  function ticketsChips() {
    const v = document.getElementById("view-tickets");
    if (!v) return;
    const tb = v.querySelector(".toolbar");
    if (!tb || tb.dataset.pvChips) return;
    tb.dataset.pvChips = "1";
    const st = v.querySelector("#tkStatus"), pr = v.querySelector("#tkPriority"), mine = v.querySelector("#tkMine"), od = v.querySelector("#tkOverdue");
    if (!st || !pr) return;
    const chips = [
      ["open", "Đang mở", () => st.value === "open_all", (on) => { st.value = on ? "open_all" : ""; st.dispatchEvent(new Event("change", { bubbles: true })); }],
      ["urgent", "Khẩn", () => pr.value === "urgent", (on) => { pr.value = on ? "urgent" : ""; pr.dispatchEvent(new Event("change", { bubbles: true })); }],
      mine ? ["mine", "Giao cho tôi", () => mine.checked, (on) => { mine.checked = on; mine.dispatchEvent(new Event("change", { bubbles: true })); }] : null,
      od ? ["over", "Quá hạn", () => od.checked, (on) => { od.checked = on; od.dispatchEvent(new Event("change", { bubbles: true })); }] : null,
    ].filter(Boolean);
    const row = document.createElement("div");
    row.className = "pv-tk-chips";
    const paint = () => {
      row.innerHTML = chips.map(([k, l, get]) => `<button type="button" class="pv18-chip ${get() ? "active" : ""}" data-tkc="${k}" aria-pressed="${get() ? "true" : "false"}">${e(l)}</button>`).join("")
        + `<button type="button" class="pv18-chip pv-tk-morebtn ${tb.classList.contains("is-open") ? "active" : ""}" data-tkc="more">${icon("filter", 14)} Lọc thêm</button>`;
      row.querySelectorAll("[data-tkc]").forEach((b) => b.addEventListener("click", () => {
        const k = b.dataset.tkc;
        if (k === "more") {
          tb.classList.toggle("is-open");
          try { localStorage.setItem(TK_KEY, tb.classList.contains("is-open") ? "1" : ""); } catch { /* */ }
          paint(); return;
        }
        const c = chips.find((x) => x[0] === k);
        c[3](!c[2]());
        paint();
      }));
    };
    tb.classList.add("pv-tk-toolbar");
    try { if (localStorage.getItem(TK_KEY) === "1") tb.classList.add("is-open"); } catch { /* */ }
    tb.insertAdjacentElement("afterend", row);
    [st, pr, mine, od].forEach((x) => x && x.addEventListener("change", paint));
    paint();
  }

  /* ---------- Lịch: dạng danh sách trên điện thoại ---------- */
  const CAL_KEY = "pv-cal-mode";
  function calMode() { try { return localStorage.getItem(CAL_KEY) || "list"; } catch { return "list"; } }
  function evKind(ev) {
    if (ev.kind === "todo") return ["Việc", "todo"];
    if (ev.kind === "ticket") return ["Phản ánh", "ticket"];
    if (ev.kind === "flight" || ev.kind === "segment") return ["Chuyến bay", "flight"];
    if (ev.kind === "deadline") return ["Hạn xuất vé", "deadline"];
    if (ev.kind === "task") return ["Việc của ca", "todo"];
    return ["Mốc", "ms"];
  }
  const DOW = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
  async function calendarList() {
    const v = document.getElementById("view-calendar");
    if (!v || !mobile()) return;
    const card = v.querySelector(".card");
    if (!card || card.dataset.pvList) return;
    card.dataset.pvList = "1";
    const head = card.querySelector(".card-head");
    const mode = calMode();
    const sw = document.createElement("div");
    sw.className = "pv-cal-sw";
    sw.innerHTML = `<button type="button" class="pv18-chip ${mode === "list" ? "active" : ""}" data-cm="list">${icon("checklist", 14)} Danh sách</button><button type="button" class="pv18-chip ${mode === "month" ? "active" : ""}" data-cm="month">${icon("calendar", 14)} Tháng</button>`;
    if (head) head.insertAdjacentElement("afterend", sw);
    card.classList.toggle("pv-cal-listmode", mode === "list");
    sw.querySelectorAll("[data-cm]").forEach((b) => b.addEventListener("click", () => {
      try { localStorage.setItem(CAL_KEY, b.dataset.cm); } catch { /* */ }
      card.classList.toggle("pv-cal-listmode", b.dataset.cm === "list");
      sw.querySelectorAll("[data-cm]").forEach((x) => x.classList.toggle("active", x === b));
    }));
    let evs = [];
    try { evs = ((await api(`/api/schedule/calendar?month=${state.calMonth}`)).data || {}).events || []; } catch { evs = []; }
    if (!card.isConnected) return;
    const today = typeof todayVN === "function" ? todayVN() : new Date().toISOString().slice(0, 10);
    const sameMonth = String(state.calMonth) === today.slice(0, 7);
    const by = {};
    evs.forEach((ev) => { const k = String(ev.date).slice(0, 10); (by[k] = by[k] || []).push(ev); });
    let days = Object.keys(by).sort();
    const past = sameMonth ? days.filter((dd) => dd < today) : [];
    if (sameMonth) days = days.filter((dd) => dd >= today);
    const row = (ev) => {
      const [lab, cls] = evKind(ev);
      const over = ev.status === "overdue", done = ev.status === "done" && ev.kind !== "flight";
      const link = ev.kind === "ticket" ? `data-ticket="${e(ev.id)}"` : ev.kind === "todo" ? `data-caltodo="${e(ev.todo_id || ev.id)}"` : ev.case_id ? `data-case="${e(ev.case_id)}"` : "";
      return `<li class="pv-ag-it is-${cls} ${over ? "is-over" : ""} ${done ? "is-done" : ""}" ${link} role="button" tabindex="0">
        <span class="pv-ag-dot"></span>
        <span class="pv-ag-main"><b>${e(String(ev.title || "").replace(/^(Việc|Mốc|Phản ánh)\s*:\s*/i, ""))}</b><span class="small muted">${e(lab)}${ev.case_number ? ` · ${e(ev.case_number)}` : ""}${over ? " · trễ hạn" : done ? " · đã xong" : ""}</span></span>
      </li>`;
    };
    const dayBlock = (dd) => {
      const dt = new Date(dd + "T00:00:00Z");
      const lab = dd === today ? "Hôm nay" : `${DOW[dt.getUTCDay()]}`;
      return `<section class="pv-ag-day ${dd === today ? "is-today" : ""}"><h4><span class="pv-ag-d">${dd.slice(8, 10)}/${dd.slice(5, 7)}</span> ${e(lab)} <span class="small muted">· ${by[dd].length}</span></h4><ul>${by[dd].map(row).join("")}</ul></section>`;
    };
    const box = document.createElement("div");
    box.className = "pv-agenda";
    box.innerHTML = (days.length ? days.map(dayBlock).join("") : `<p class="empty">${sameMonth ? "Từ hôm nay đến cuối tháng chưa có mốc nào." : "Tháng này chưa có mốc nào."}</p>`)
      + (past.length ? `<details class="pv-ag-past"><summary>Đã qua trong tháng (${past.reduce((a, k) => a + by[k].length, 0)})</summary>${past.reverse().map(dayBlock).join("")}</details>` : "");
    const cal = card.querySelector(".cal");
    if (cal) cal.insertAdjacentElement("beforebegin", box); else card.appendChild(box);
    if (typeof bindRowLinks === "function") bindRowLinks(box);
    box.querySelectorAll("[data-caltodo]").forEach((x) => x.addEventListener("click", () => { if (typeof pvOpenTodoDetail === "function") pvOpenTodoDetail(x.dataset.caltodo); }));
  }

  /* ---------- v1.84: bấm giữ icon (điện thoại) → hiện chú thích ----------
     Icon, nút chỉ có hình, ô trạng thái đều có title; trên điện thoại không rê chuột được nên
     giữ ngón tay ~0,45 giây sẽ hiện bong bóng giải thích; thả tay không kích hoạt nút. */
  const TIP_SEEN = "pv-tip-seen";
  let tipEl = null, tipTimer = null, tipStart = null, suppressClick = false;
  function hideTip() { if (tipEl) { tipEl.remove(); tipEl = null; } }
  function showTip(target, text) {
    hideTip();
    const r = target.getBoundingClientRect();
    tipEl = document.createElement("div");
    tipEl.className = "pv-tip"; tipEl.setAttribute("role", "tooltip");
    tipEl.textContent = text;
    document.body.appendChild(tipEl);
    const w = tipEl.offsetWidth, h = tipEl.offsetHeight;
    let top = r.top - h - 8; if (top < 8) top = r.bottom + 8;
    tipEl.style.top = `${top}px`;
    tipEl.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
    try { localStorage.setItem(TIP_SEEN, "1"); } catch { /* */ }
    document.querySelectorAll(".pv-tip-hint").forEach((x) => x.remove());
    if (navigator.vibrate) try { navigator.vibrate(8); } catch { /* */ }
  }
  function tipTarget(el) {
    const t = el && el.closest && el.closest("[title], [aria-label]");
    if (!t || t.closest("input, textarea, select, .pv-tip")) return null;
    const text = (t.getAttribute("title") || t.getAttribute("aria-label") || "").trim();
    if (!text) return null;
    /* chỉ icon / nút ngắn chữ (chữ hiển thị đã nói đủ thì không cần) */
    const visible = (t.innerText || "").trim();
    if (visible.length > 14 && !t.closest(".pvd-tabs, .pvk-tabbar")) return null;
    return [t, text];
  }
  document.addEventListener("touchstart", (ev) => {
    hideTip();
    if (ev.touches.length !== 1) return;
    const hit = tipTarget(ev.target);
    if (!hit) return;
    const p = ev.touches[0];
    tipStart = [p.clientX, p.clientY];
    clearTimeout(tipTimer);
    tipTimer = setTimeout(() => { suppressClick = true; showTip(hit[0], hit[1]); }, 450);
  }, { passive: true, capture: true });
  document.addEventListener("touchmove", (ev) => {
    if (!tipStart) return;
    const p = ev.touches[0];
    if (Math.abs(p.clientX - tipStart[0]) > 8 || Math.abs(p.clientY - tipStart[1]) > 8) { clearTimeout(tipTimer); tipStart = null; }
  }, { passive: true, capture: true });
  document.addEventListener("touchend", () => {
    clearTimeout(tipTimer); tipStart = null;
    if (tipEl) setTimeout(hideTip, 2200);
  }, { passive: true, capture: true });
  document.addEventListener("click", (ev) => {
    if (suppressClick) { suppressClick = false; ev.preventDefault(); ev.stopPropagation(); }
  }, true);
  document.addEventListener("contextmenu", (ev) => { if (tipEl) ev.preventDefault(); }, true);
  document.addEventListener("scroll", hideTip, { capture: true, passive: true });
  /* lần đầu thấy hàng tab icon: một dòng mẹo nhỏ */
  function tipHint() {
    if (!mobile()) return;
    let seen = ""; try { seen = localStorage.getItem(TIP_SEEN) || ""; } catch { /* */ }
    if (seen) return;
    document.querySelectorAll("#pvdTools, #pvkTabs").forEach((bar) => {
      if (bar.querySelector(".pv-tip-hint")) return;
      bar.insertAdjacentHTML("beforeend", `<p class="pv-tip-hint">Mẹo: giữ ngón tay trên một icon để xem giải thích · <b>xanh</b> = đã đủ · <span class="is-part">vàng</span> = còn thiếu một phần · <span class="is-alert">đỏ</span> = cần xử lý · <span class="is-none">xám</span> = chưa có</p>`);
    });
  }

  /* ---------- v1.87: hàng tab dùng được bằng bàn phím (← → Home End), đúng chuẩn tablist ---------- */
  document.addEventListener("keydown", (ev) => {
    const tab = ev.target.closest && ev.target.closest('.pvd-tabs [role="tab"]');
    if (!tab || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(ev.key)) return;
    const all = [...tab.parentElement.querySelectorAll('[role="tab"]')];
    let i = all.indexOf(tab);
    i = ev.key === "Home" ? 0 : ev.key === "End" ? all.length - 1 : (i + (ev.key === "ArrowRight" ? 1 : -1) + all.length) % all.length;
    ev.preventDefault();
    const key = all[i].dataset.pvdTab || all[i].dataset.pvkTab;
    all[i].click();
    setTimeout(() => { const n = document.querySelector(`[data-pvd-tab="${key}"], [data-pvk-tab="${key}"]`); if (n) n.focus(); }, 30);
  });

  /* ---------- chạy ---------- */
  let t = null;
  function run() {
    clearTimeout(t);
    t = setTimeout(() => {
      try { compactFiles(document); } catch (err) { console.warn(err); }
      try { todayPipe(document); } catch (err) { console.warn(err); }
      try { myWork(); } catch (err) { console.warn(err); }
      try { ticketsChips(); } catch (err) { console.warn(err); }
      try { calendarList(); } catch (err) { console.warn(err); }
      try { tipHint(); } catch (err) { console.warn(err); }
    }, 80);
  }
  new MutationObserver(run).observe(document.body, { childList: true, subtree: true });
  window.addEventListener("hashchange", run);
  run();
})();
