/* Petvisa CRM v1.7: đóng overlay khi đổi tab + phản hồi đang tải. */
(function () {
  const CONFIRM_UNSAVED = "Có nội dung chưa lưu. Đóng và hủy các thay đổi?";
  const SKEL = `<div class="pv-skel" aria-busy="true">
    <div class="pv-skel-line w40"></div>
    <div class="pv-skel-line w80"></div>
    <div class="pv-skel-line w70"></div>
    <div class="pv-skel-line w55"></div>
    <div class="pv-skel-line w90"></div>
    <div class="pv-skel-line w60"></div>
  </div>`;

  let depth = 0;
  let ignorePop = false;
  let ignoreHash = false;
  let blockGo = false;
  let lastHash = location.hash;
  let progCount = 0;
  let progTimer = 0;
  let openingKey = "";
  let dirtyModal = false;
  let dirtyDrawer = false;

  function $(id) { return document.getElementById(id); }
  function isDrawerOpen() {
    const el = $("drawer");
    return !!(el && el.classList.contains("open"));
  }
  function isModalOpen() {
    const el = $("modal");
    return !!(el && el.classList.contains("open"));
  }
  function isMenuOpen() {
    const keb = $("crmKebab");
    const addOpen = document.querySelector(".crm-add-wrap.open, .crm-add-menu:not([hidden]), #crmAddMenu:not([hidden])");
    const pop = document.querySelector(".crm-pop:not([hidden]), .crm-pop.open");
    return !!(keb && !keb.hidden) || !!addOpen || !!pop;
  }
  function anyOverlay() { return isModalOpen() || isDrawerOpen() || isMenuOpen(); }

  function lockScroll() { document.body.classList.add("pv-no-scroll"); }
  function unlockScroll() {
    if (!isModalOpen() && !isDrawerOpen()) document.body.classList.remove("pv-no-scroll");
  }

  function ensureProgress() {
    if ($("pvProgress")) return $("pvProgress");
    const el = document.createElement("div");
    el.id = "pvProgress";
    el.hidden = true;
    el.setAttribute("role", "progressbar");
    el.setAttribute("aria-hidden", "true");
    el.innerHTML = '<div class="pv-progress-bar"></div>';
    document.body.appendChild(el);
    return el;
  }
  function startProgress() {
    progCount++;
    ensureProgress();
    if (!progTimer) {
      progTimer = setTimeout(() => {
        const el = $("pvProgress");
        if (el && progCount > 0) {
          el.hidden = false;
          el.setAttribute("aria-hidden", "false");
        }
      }, 80);
    }
  }
  function endProgress() {
    progCount = Math.max(0, progCount - 1);
    if (progCount === 0) {
      clearTimeout(progTimer);
      progTimer = 0;
      const el = $("pvProgress");
      if (el) { el.hidden = true; el.setAttribute("aria-hidden", "true"); }
    }
  }

  function closeMenus() {
    if (typeof closeKebab === "function") closeKebab();
    if (typeof closePop === "function") closePop();
    if (typeof closeAddMenu === "function") closeAddMenu();
    document.querySelectorAll(".crm-pop, .crm-filter-pop").forEach((el) => {
      el.hidden = true;
      el.classList.remove("open");
    });
    document.querySelectorAll(".crm-add-wrap.open").forEach((el) => el.classList.remove("open"));
    const keb = $("crmKebab");
    if (keb) keb.hidden = true;
  }

  function askUnsaved() {
    try { return confirm(CONFIRM_UNSAVED); } catch { return true; }
  }

  function markClean(which) {
    if (which === "modal") dirtyModal = false;
    if (which === "drawer") dirtyDrawer = false;
    const el = which === "modal" ? $("modal") : $("drawer");
    if (el) el.querySelectorAll("[data-pv-dirty]").forEach((n) => n.removeAttribute("data-pv-dirty"));
  }
  function onDirtyEvent(e) {
    const t = e.target;
    if (!t || t.closest && t.closest(".pv-skel")) return;
    if ($("modal") && $("modal").contains(t) && isModalOpen()) dirtyModal = true;
    if ($("drawer") && $("drawer").contains(t) && isDrawerOpen()) dirtyDrawer = true;
  }

  function pushLayer() {
    try {
      history.pushState({ pvOverlay: depth + 1 }, "", location.href);
      depth++;
    } catch { /* */ }
  }
  function dropLayerFromUser() {
    if (depth <= 0) return;
    ignorePop = true;
    depth--;
    try { history.back(); } catch { ignorePop = false; }
    setTimeout(() => { ignorePop = false; }, 80);
  }

  function closeModalSoft() {
    if (typeof closeModal === "function") closeModal();
    const m = $("modal");
    if (m) { m.classList.remove("open"); m.setAttribute("aria-hidden", "true"); }
    markClean("modal");
    unlockScroll();
  }
  function closeDrawerSoft() {
    if (typeof closeDrawer === "function") closeDrawer();
    const d = $("drawer");
    if (d) { d.classList.remove("open"); d.setAttribute("aria-hidden", "true"); }
    const b = $("backdrop");
    if (b) b.classList.remove("open");
    markClean("drawer");
    unlockScroll();
  }

  /** Đóng overlay trên cùng (nút Đóng / backdrop / Android back). Trả về false nếu người dùng hủy. */
  function closeTopOverlay(opts) {
    const fromPop = !!(opts && opts.fromPop);
    const force = !!(opts && opts.force);
    if (isMenuOpen()) {
      closeMenus();
      if (!fromPop) dropLayerFromUser();
      else if (depth > 0) depth--;
      return true;
    }
    if (isModalOpen()) {
      if (!force && dirtyModal && !askUnsaved()) return false;
      closeModalSoft();
      if (!fromPop) dropLayerFromUser();
      else if (depth > 0) depth--;
      return true;
    }
    if (isDrawerOpen()) {
      if (!force && dirtyDrawer && !askUnsaved()) return false;
      closeDrawerSoft();
      if (!fromPop) dropLayerFromUser();
      else if (depth > 0) depth--;
      return true;
    }
    return true;
  }

  /** Đóng mọi popup khi đổi tab / đổi hash. Trả về false nếu người dùng hủy vì form chưa lưu. */
  function closeAllOverlays(opts) {
    const force = !!(opts && opts.force);
    const reason = opts && opts.reason;
    if (!force && reason === "route" && ((isModalOpen() && dirtyModal) || (isDrawerOpen() && dirtyDrawer))) {
      if (!askUnsaved()) return false;
    }
    closeMenus();
    closeModalSoft();
    closeDrawerSoft();
    document.body.classList.remove("pv-no-scroll");
    // Không history.go(-depth) khi đổi hash (trình duyệt vừa đẩy entry tab mới).
    // Chỉ reset bộ đếm để lần mở overlay sau không back nhầm tab.
    depth = 0;
    return true;
  }

  function userClose(e) {
    if (e) { e.preventDefault(); e.stopImmediatePropagation(); }
    closeTopOverlay({ fromPop: false });
  }

  function showDrawerError(err, retry) {
    const title = $("drawerTitle");
    if (title) title.textContent = "Không tải được";
    const body = $("drawerBody");
    if (!body) { if (typeof toast === "function") toast(err && err.message ? err.message : "Không tải được"); return; }
    const msg = esc((err && err.message) || "Không tải được dữ liệu.");
    body.innerHTML = `<div class="pv-error"><p>${msg}</p><button type="button" class="secondary" id="pvRetry">Thử lại</button></div>`;
    const btn = $("pvRetry");
    if (btn && retry) btn.addEventListener("click", () => retry());
  }

  function wrapOpenClose() {
    const origOpenDrawer = window.openDrawer;
    if (typeof origOpenDrawer === "function" && !origOpenDrawer._pvChrome) {
      const wrapped = function (title, html) {
        const was = isDrawerOpen();
        origOpenDrawer(title, html);
        const d = $("drawer");
        if (d) d.setAttribute("aria-hidden", "false");
        lockScroll();
        markClean("drawer");
        if (!was) pushLayer();
      };
      wrapped._pvChrome = true;
      window.openDrawer = wrapped;
      if (typeof openDrawer !== "undefined") openDrawer = wrapped;
    }
    const origOpenModal = window.openModal;
    if (typeof origOpenModal === "function" && !origOpenModal._pvChrome) {
      const wrapped = function (title, html) {
        const was = isModalOpen();
        origOpenModal(title, html);
        const m = $("modal");
        if (m) m.setAttribute("aria-hidden", "false");
        lockScroll();
        markClean("modal");
        if (!was) pushLayer();
      };
      wrapped._pvChrome = true;
      window.openModal = wrapped;
      if (typeof openModal !== "undefined") openModal = wrapped;
    }
    const origCloseDrawer = window.closeDrawer;
    if (typeof origCloseDrawer === "function" && !origCloseDrawer._pvChrome) {
      const wrapped = function () {
        origCloseDrawer();
        markClean("drawer");
        unlockScroll();
      };
      wrapped._pvChrome = true;
      window.closeDrawer = wrapped;
      if (typeof closeDrawer !== "undefined") closeDrawer = wrapped;
    }
    const origCloseModal = window.closeModal;
    if (typeof origCloseModal === "function" && !origCloseModal._pvChrome) {
      const wrapped = function () {
        origCloseModal();
        const m = $("modal");
        if (m) m.setAttribute("aria-hidden", "true");
        markClean("modal");
        unlockScroll();
      };
      wrapped._pvChrome = true;
      window.closeModal = wrapped;
      if (typeof closeModal !== "undefined") closeModal = wrapped;
    }
  }

  const passThrough = {};
  function wrapOpener(name, loadingTitle) {
    const orig = window[name];
    if (typeof orig !== "function" || orig._pvChrome) return;
    const wrapped = async function (id) {
      // v1.17: lớp bọc này có thể bị bọc lần nữa (sau khi lớp khác bọc mà không giữ dấu _pvChrome).
      // Lớp trong được gọi ngay trong lúc lớp ngoài đang mở thì chỉ chuyển tiếp, không chặn trùng (tránh kẹt "Đang tải").
      if (passThrough[name]) return orig.apply(this, arguments);
      const key = name + ":" + String(id || "");
      if (openingKey === key) return;
      openingKey = key;
      startProgress();
      try {
        if (typeof openDrawer === "function") openDrawer(loadingTitle, SKEL);
        let p;
        passThrough[name] = true;
        try { p = orig.apply(this, arguments); } finally { passThrough[name] = false; }
        await p;
      } catch (err) {
        showDrawerError(err, () => {
          openingKey = "";
          wrapped(id);
        });
      } finally {
        if (openingKey === key) openingKey = "";
        endProgress();
      }
    };
    wrapped._pvChrome = true;
    window[name] = wrapped;
    try { if (typeof eval(name) !== "undefined") eval(name + " = wrapped"); } catch { /* */ }
  }

  function wrapOpeners() {
    wrapOpener("openCustomer", "Đang tải khách…");
    wrapOpener("openCase", "Đang tải hồ sơ…");
    wrapOpener("openPet", "Đang tải bé…");
    wrapOpener("openTicket", "Đang tải việc…");
  }

  function showViewSkeleton(el) {
    if (!el) return;
    el.classList.add("pv-view-loading");
    if (!el.querySelector(".pv-route-bar")) {
      el.insertAdjacentHTML("afterbegin", '<div class="pv-route-bar" aria-hidden="true"></div>');
    }
    const hasContent = el.childElementCount > 1 || (el.textContent || "").trim().length > 0;
    if (!hasContent) {
      el.insertAdjacentHTML("beforeend", SKEL);
    }
  }
  function clearViewSkeleton(el) {
    if (!el) return;
    el.classList.remove("pv-view-loading");
    el.querySelectorAll(":scope > .pv-route-bar").forEach((n) => n.remove());
  }

  function wrapViews() {
    if (typeof VIEWS !== "object" || !VIEWS) return;
    Object.keys(VIEWS).forEach((k) => {
      const orig = VIEWS[k];
      if (typeof orig !== "function" || orig._pvChrome) return;
      const wrapped = async function () {
        const el = $("view-" + k);
        startProgress();
        showViewSkeleton(el);
        try {
          await orig.apply(this, arguments);
        } catch (err) {
          if (el) {
            const msg = esc((err && err.message) || "Không tải được dữ liệu.");
            el.innerHTML = `<div class="pv-error"><p>${msg}</p><button type="button" class="secondary" id="pvViewRetry-${k}">Thử lại</button></div>`;
            const btn = $("pvViewRetry-" + k);
            if (btn) btn.addEventListener("click", () => wrapped());
          }
          if (typeof showError === "function") showError(err);
          throw err;
        } finally {
          clearViewSkeleton(el);
          endProgress();
        }
      };
      wrapped._pvChrome = true;
      VIEWS[k] = wrapped;
    });
  }

  function wrapApi() {
    const orig = window.api;
    if (typeof orig !== "function" || orig._pvChrome) return;
    const wrapped = async function () {
      startProgress();
      try { return await orig.apply(this, arguments); }
      finally { endProgress(); }
    };
    wrapped._pvChrome = true;
    window.api = wrapped;
    try { api = wrapped; } catch { /* */ }
  }

  function busyButtons(form, on) {
    form.querySelectorAll('button[type="submit"], button.primary[type="submit"]').forEach((btn) => {
      if (on) {
        if (!btn.dataset.pvLabel) btn.dataset.pvLabel = btn.innerHTML;
        btn.disabled = true;
        btn.classList.add("pv-busy");
        if (!btn.querySelector(".pv-spin")) {
          btn.insertAdjacentHTML("afterbegin", '<span class="pv-spin" aria-hidden="true"></span>');
        }
      } else {
        btn.disabled = false;
        btn.classList.remove("pv-busy");
        btn.querySelectorAll(".pv-spin").forEach((s) => s.remove());
        if (btn.dataset.pvLabel) btn.innerHTML = btn.dataset.pvLabel;
      }
    });
  }

  function hookForms() {
    document.addEventListener("submit", (e) => {
      const form = e.target;
      if (!(form instanceof HTMLFormElement)) return;
      if (form.dataset.pvBusy === "1") {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      form.dataset.pvBusy = "1";
      busyButtons(form, true);
      const release = () => {
        form.dataset.pvBusy = "";
        busyButtons(form, false);
      };
      // Gỡ trạng thái bận khi API xong hoặc form bị thay (đóng modal / vẽ lại).
      setTimeout(release, 20000);
      const obs = new MutationObserver(() => {
        if (!document.body.contains(form)) { release(); obs.disconnect(); }
      });
      obs.observe(document.body, { childList: true, subtree: true });
      const origApi = window.api;
      // Khi các handler async gọi api xong, gỡ bận sau một nhịp.
      const wait = () => setTimeout(() => { if (progCount === 0) { release(); obs.disconnect(); } else wait(); }, 120);
      setTimeout(wait, 0);
    }, true);
    document.addEventListener("input", onDirtyEvent, true);
    document.addEventListener("change", onDirtyEvent, true);
  }

  function wrapGo() {
    if (typeof go !== "function") return;
    const orig = go;
    if (orig._pvChromeGo) return;
    const wrapped = function () {
      if (blockGo) { blockGo = false; return; }
      lastHash = location.hash;
      return orig.apply(this, arguments);
    };
    wrapped._pvChromeGo = true;
    wrapped._v17 = orig._v17;
    wrapped._v17ui = orig._v17ui;
    go = wrapped;
    window.go = wrapped;
  }

  function hookNavAndHistory() {
    window.addEventListener("hashchange", () => {
      if (ignoreHash) return;
      if (!closeAllOverlays({ reason: "route" })) {
        blockGo = true;
        ignoreHash = true;
        location.hash = lastHash;
        setTimeout(() => { ignoreHash = false; }, 0);
        return;
      }
      lastHash = location.hash;
    }, true);

    window.addEventListener("popstate", () => {
      if (ignorePop) return;
      if (anyOverlay()) {
        const ok = closeTopOverlay({ fromPop: true });
        if (!ok) {
          ignorePop = true;
          try { history.pushState({ pvOverlay: depth + 1 }, "", location.href); depth++; } catch { /* */ }
          ignorePop = false;
        }
      }
    });

    document.addEventListener("click", (e) => {
      const a = e.target && e.target.closest && e.target.closest("#bottomNav a, #tabs a, #sidebar a, #deskSidebar a, #moreLinks a, .crm-side a, nav a[href^='#']");
      if (!a) return;
      const href = a.getAttribute("href") || "";
      if (!href.startsWith("#") || href === "#") return;
      // v1.16: đang mở chi tiết ca / khách mà bấm tab khác (hoặc chính tab đang đứng):
      // đóng chi tiết, gỡ các mốc lịch sử của lớp phủ rồi mới chuyển tab, để nút Quay lại về đúng danh sách trước.
      if (!isModalOpen() && !isDrawerOpen()) return;
      e.preventDefault();
      const n = depth;
      if (!closeAllOverlays({ reason: "route" })) return;
      const target = href;
      const finish = () => {
        if (location.hash !== target) location.hash = target;
        else if (typeof refresh === "function") { try { refresh(); } catch { /* */ } }
        if (typeof syncV17Nav === "function") syncV17Nav();
      };
      if (n > 0) {
        ignorePop = true;
        let done = false;
        const after = () => {
          if (done) return;
          done = true;
          window.removeEventListener("popstate", after);
          setTimeout(() => { ignorePop = false; finish(); }, 0);
        };
        window.addEventListener("popstate", after);
        setTimeout(after, 400);
        try { history.go(-n); } catch { after(); }
      } else finish();
    }, true);

    const dc = $("drawerClose");
    if (dc) dc.addEventListener("click", userClose, true);
    const mc = $("modalClose");
    if (mc) mc.addEventListener("click", userClose, true);
    const bd = $("backdrop");
    if (bd) bd.addEventListener("click", userClose, true);
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && anyOverlay()) userClose(e);
    });
  }

  function hookMenusPush() {
    const wrap = (name) => {
      const orig = window[name];
      if (typeof orig !== "function" || orig._pvChromePush) return;
      const wrapped = function () {
        const was = isMenuOpen();
        const r = orig.apply(this, arguments);
        if (!was && isMenuOpen()) pushLayer();
        return r;
      };
      wrapped._pvChromePush = true;
      window[name] = wrapped;
      try { eval(name + " = wrapped"); } catch { /* */ }
    };
    wrap("openKebab");
    wrap("openPop");
    // openAddMenu may not exist as a function; observe the more button
    const more = $("btnMoreBottom") || document.querySelector("[data-more]");
    if (more && !more._pvChrome) {
      more.addEventListener("click", () => {
        setTimeout(() => { if (isMenuOpen()) pushLayer(); }, 0);
      });
      more._pvChrome = true;
    }
  }

  function hookReq() {
    const origReq = (typeof renderReqMasterV17 === "function" && renderReqMasterV17)
      || (typeof adminChecklist === "function" && adminChecklist);
    if (origReq && !origReq._pvChrome) {
      const orig = origReq;
      const wrapped = async function (box) {
        startProgress();
        if (box && !box.querySelector(".pv-skel")) box.insertAdjacentHTML("afterbegin", SKEL);
        try { return await orig.apply(this, arguments); }
        catch (err) {
          if (box) {
            const msg = esc((err && err.message) || "Không tải được dữ liệu.");
            box.innerHTML = `<div class="pv-error"><p>${msg}</p><button type="button" class="secondary" id="pvReqRetry">Thử lại</button></div>`;
            const b = $("pvReqRetry");
            if (b) b.addEventListener("click", () => wrapped(box));
          }
          throw err;
        } finally { endProgress(); }
      };
      wrapped._pvChrome = true;
      window.renderReqMasterV17 = wrapped;
      try { renderReqMasterV17 = wrapped; } catch { /* */ }
      if (typeof adminChecklist === "function") {
        try { adminChecklist = wrapped; } catch { /* */ }
      }
    }
  }

  function boot() {
    ensureProgress();
    wrapOpenClose();
    wrapOpeners();
    wrapViews();
    wrapApi();
    wrapGo();
    hookForms();
    hookNavAndHistory();
    hookMenusPush();
    hookReq();
    lastHash = location.hash;
  }

  window.closeAllOverlays = closeAllOverlays;
  window.closeTopOverlay = closeTopOverlay;
  window.__pvStartProgress = startProgress;
  window.__pvEndProgress = endProgress;

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
  window.addEventListener("load", () => {
    wrapOpenClose();
    wrapOpeners();
    wrapViews();
    wrapGo();
    hookMenusPush();
    hookReq();
  });
})();
