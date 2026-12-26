/* Petvisa CRM · đợt UX nhân viên
   - Ghi Zalo / cuộc gọi từ Tạo nhanh
   - Việc / Việc của tôi mở Hôm nay ở chế độ Của tôi
   - Ghi nhận khách / ca vừa mở để gợi ý khi ghi nhanh */
(function () {
  "use strict";
  const RECENT_KEY = "pv-recent-touch";
  const Ux = window.PvStaffUx || {};
  const e = (s) => (typeof esc === "function" ? esc(s) : String(s == null ? "" : s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])));
  const icon = (n, s) => (typeof ico === "function" ? ico(n, s || 16) : "");
  const staff = () => !(typeof isPartner === "function" && isPartner());
  const writable = () => typeof canWrite === "function" && canWrite() && staff();

  function todayVN() {
    if (typeof window.todayVN === "function") return window.todayVN();
    return new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  }

  function loadRecent() {
    try {
      const rows = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
      return Array.isArray(rows) ? rows : [];
    } catch { return []; }
  }
  function saveRecent(row) {
    if (!row || !row.customer_id) return;
    const next = [{
      customer_id: row.customer_id,
      customer_name: row.customer_name || "",
      phone: row.phone || "",
      case_id: row.case_id || "",
      case_number: row.case_number || "",
      pet_name: row.pet_name || "",
      at: Date.now(),
    }].concat(loadRecent().filter((x) => !(x.customer_id === row.customer_id && String(x.case_id || "") === String(row.case_id || ""))));
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(next.slice(0, 12))); } catch { /* */ }
  }

  function wrapOpen(name, pick) {
    const orig = window[name];
    if (typeof orig !== "function" || orig._pvRecent) return;
    const w = async function () {
      const r = await orig.apply(this, arguments);
      try { saveRecent(pick()); } catch { /* */ }
      return r;
    };
    Object.keys(orig).forEach((k) => { w[k] = orig[k]; });
    w._pvRecent = true;
    window[name] = w;
  }
  wrapOpen("openCustomer", () => {
    const c = window.state && state.currentCustomer;
    if (!c) return null;
    const open = (c.cases || []).find((x) => !Number(x.is_cancelled) && x.current_stage !== "complete" && x.stage !== "complete" && !x.archived_at);
    return { customer_id: c.id, customer_name: c.full_name, phone: c.phone, case_id: open && open.id, case_number: open && open.case_number, pet_name: open && open.pet_name };
  });
  wrapOpen("openCase", () => {
    const c = window.state && state.currentCase;
    if (!c) return null;
    return { customer_id: c.customer_id, customer_name: c.customer_name, phone: c.customer_phone, case_id: c.id, case_number: c.case_number, pet_name: c.pet_name };
  });

  function redirectMywork() {
    const raw = (location.hash || "").slice(1);
    const view = raw.split("?")[0];
    if (view !== "mywork") return false;
    try { localStorage.setItem("petvisa-today-scope", "me"); } catch { /* */ }
    const next = (Ux.myworkRedirectHash && Ux.myworkRedirectHash()) || "#today?scope=me&from=work";
    try { history.replaceState(null, "", location.pathname + location.search + next); }
    catch { location.hash = next; }
    return true;
  }
  redirectMywork();
  window.addEventListener("hashchange", () => {
    if (redirectMywork() && typeof go === "function") go();
  });

  function fromWork() {
    const q = (Ux.hashQuery ? Ux.hashQuery(location.hash) : { params: new URLSearchParams() }).params;
    return q.get("from") === "work";
  }
  function paintWorkNav() {
    const onWork = fromWork() && ((typeof hashView === "function" ? hashView() : "") === "today" || (location.hash || "").indexOf("#today") === 0);
    const workLinks = document.querySelectorAll('#bottomNav a[data-view="mywork"], #deskSidebar a[data-view="mywork"]');
    workLinks.forEach((a) => {
      a.classList.toggle("active", onWork);
    });
    /* v1.94: không còn mục Việc trên menu thì đường dẫn Việc cũ tô sáng Hôm nay như bình thường */
    if (onWork && workLinks.length) {
      document.querySelectorAll('#bottomNav a[data-view="today"], #deskSidebar a[data-view="today"]').forEach((a) => a.classList.remove("active"));
    }
  }
  window.addEventListener("hashchange", paintWorkNav);
  const origSync = window.syncV17Nav;
  if (typeof origSync === "function" && !origSync._pvWork) {
    const w = function () { const r = origSync.apply(this, arguments); paintWorkNav(); return r; };
    w._pvWork = true;
    window.syncV17Nav = w;
  }
  const origBottom = window.syncBottomNav;
  if (typeof origBottom === "function" && !origBottom._pvWork) {
    const w = function () { const r = origBottom.apply(this, arguments); paintWorkNav(); return r; };
    w._pvWork = true;
    window.syncBottomNav = w;
  }

  function closeLog() {
    const root = document.getElementById("pvLogRoot");
    if (root) root.remove();
    document.body.classList.remove("pvcall-lock");
  }

  function pickHtml(row, selected) {
    const title = [row.customer_name, row.pet_name ? (typeof pvBe === "function" ? pvBe(row.pet_name) : row.pet_name) : ""].filter(Boolean).join(" · ");
    const sub = [row.case_number, row.phone].filter(Boolean).join(" · ");
    const on = selected && selected.customer_id === row.customer_id && String(selected.case_id || "") === String(row.case_id || "");
    return `<button type="button" class="pvlog-pick${on ? " is-on" : ""}" data-pick="${e(row.customer_id)}" data-case="${e(row.case_id || "")}" data-name="${e(row.customer_name || "")}" data-phone="${e(row.phone || "")}" data-cnum="${e(row.case_number || "")}" data-pet="${e(row.pet_name || "")}">
      <strong>${e(title || row.case_number || "Ba mẹ")}</strong>
      ${sub ? `<span>${e(sub)}</span>` : ""}
    </button>`;
  }

  async function resolveSearchHit(hit) {
    if (!hit) return null;
    if (hit.kind === "customer") {
      return { customer_id: hit.id, customer_name: hit.title, phone: String(hit.subtitle || "").split(" · ")[0] || "", case_id: "", case_number: "", pet_name: "" };
    }
    if (hit.kind === "case") {
      try {
        const r = await api(`/api/cases/${encodeURIComponent(hit.id)}`);
        const c = r.data || {};
        return { customer_id: c.customer_id, customer_name: c.customer_name, phone: c.customer_phone || c.phone || "", case_id: c.id, case_number: c.case_number, pet_name: c.pet_name };
      } catch { return null; }
    }
    if (hit.kind === "pet") {
      try {
        const r = await api(`/api/pets/${encodeURIComponent(hit.id)}`);
        const p = r.data || {};
        const owner = (p.owners && p.owners[0]) || {};
        const open = (p.cases || []).find((x) => !Number(x.is_cancelled) && (x.current_stage || x.stage) !== "complete" && !x.archived_at) || (p.cases || [])[0] || {};
        return {
          customer_id: p.customer_id || owner.customer_id || owner.id,
          customer_name: p.customer_name || owner.full_name || owner.name || "",
          phone: p.customer_phone || owner.phone || "",
          case_id: open.id || "",
          case_number: open.case_number || "",
          pet_name: p.name || hit.title,
        };
      } catch { return null; }
    }
    return null;
  }

  async function loadSuggestions() {
    const recent = loadRecent();
    let cases = [];
    try {
      const r = await api("/api/cases?sort=updated_at&dir=desc");
      cases = (r.data || []).slice(0, 8).map((x) => ({
        customer_id: x.customer_id,
        customer_name: x.customer_name,
        phone: x.customer_phone || x.phone || "",
        case_id: x.id,
        case_number: x.case_number,
        pet_name: x.pet_name,
      }));
    } catch { cases = []; }
    const seen = new Set();
    const out = [];
    recent.concat(cases).forEach((row) => {
      if (!row || !row.customer_id) return;
      const k = `${row.customer_id}|${row.case_id || ""}`;
      if (seen.has(k)) return;
      seen.add(k);
      out.push(row);
    });
    return out.slice(0, 8);
  }

  async function openQuickLog(preset) {
    if (!writable()) { toast("Tài khoản này không ghi được Zalo / cuộc gọi"); return; }
    closeLog();
    const root = document.createElement("div");
    root.id = "pvLogRoot";
    root.className = "pvlog-root";
    root.innerHTML = `
      <div class="pvlog-backdrop" data-pvlog-x></div>
      <div class="pvlog-sheet" role="dialog" aria-modal="true" aria-labelledby="pvLogTitle">
        <div class="pvlog-grab" aria-hidden="true"></div>
        <div class="pvlog-head">
          <h2 id="pvLogTitle">${icon("message", 18)} Ghi Zalo / cuộc gọi</h2>
          <button type="button" class="pvlog-x" data-pvlog-x aria-label="Đóng" title="Đóng">&times;</button>
        </div>
        <div class="pvlog-body">
          <input class="pvlog-search" id="pvLogQ" type="search" autocomplete="off" placeholder="Tìm tên, SĐT, bé, mã ca" aria-label="Tìm ba mẹ, bé hoặc mã ca" />
          <p class="pvlog-label">Gợi ý gần đây</p>
          <div class="pvlog-picks" id="pvLogPicks"><p class="pvlog-empty">Đang tải...</p></div>
          <p class="pvlog-label">Kênh</p>
          <div class="pvlog-ch" role="group" aria-label="Kênh liên hệ">
            <button type="button" class="is-on" data-ch="zalo">Zalo</button>
            <button type="button" data-ch="call">Gọi điện</button>
          </div>
          <label class="pvlog-note">Ghi chú<textarea id="pvLogNote" rows="2" placeholder="Dán đoạn Zalo hoặc ghi vài chữ"></textarea></label>
          <p class="pvlog-label">Hẹn theo dõi</p>
          <div class="pvlog-due" role="group" aria-label="Hẹn theo dõi">
            <button type="button" data-due="1">Mai</button>
            <button type="button" data-due="3">3 ngày</button>
            <button type="button" data-due="7">1 tuần</button>
            <button type="button" class="is-on" data-due="none">Không hẹn</button>
            <button type="button" data-due="custom">Ngày khác</button>
          </div>
          <label class="pvlog-custom" id="pvLogCustom" hidden>Ngày hẹn<input type="date" id="pvLogDate" /></label>
          <p class="pvlog-err" id="pvLogErr" role="alert"></p>
        </div>
        <div class="pvlog-actions">
          <button type="button" class="secondary" data-pvlog-x>Huỷ</button>
          <button type="button" class="primary" id="pvLogSave" data-keep-text>Lưu ghi chú</button>
        </div>
      </div>`;
    document.body.appendChild(root);
    document.body.classList.add("pvcall-lock");

    let selected = null;
    let channel = "zalo";
    let dueKind = "none";
    const picks = root.querySelector("#pvLogPicks");
    const err = root.querySelector("#pvLogErr");

    function paintPicks(rows, label) {
      const lab = root.querySelector(".pvlog-label");
      if (lab) lab.textContent = label;
      if (!rows.length) { picks.innerHTML = `<p class="pvlog-empty">Không thấy ba mẹ hoặc ca phù hợp.</p>`; return; }
      picks.innerHTML = rows.map((r) => pickHtml(r, selected)).join("");
      picks.querySelectorAll("[data-pick]").forEach((b) => b.addEventListener("click", () => {
        selected = {
          customer_id: b.dataset.pick,
          case_id: b.dataset.case || "",
          customer_name: b.dataset.name || "",
          phone: b.dataset.phone || "",
          case_number: b.dataset.cnum || "",
          pet_name: b.dataset.pet || "",
        };
        picks.querySelectorAll(".pvlog-pick").forEach((x) => x.classList.toggle("is-on", x === b));
        err.textContent = "";
      }));
    }

    const suggestions = await loadSuggestions();
    if (preset && preset.customer_id) {
      selected = {
        customer_id: preset.customer_id,
        case_id: preset.case_id || "",
        customer_name: preset.customer_name || "",
        phone: preset.phone || "",
        case_number: preset.case_number || "",
        pet_name: preset.pet_name || "",
      };
      const rest = suggestions.filter((r) => !(r.customer_id === selected.customer_id && String(r.case_id || "") === String(selected.case_id || "")));
      paintPicks([selected].concat(rest), "Ca đang chọn");
    } else {
      paintPicks(suggestions, "Gợi ý gần đây");
    }

    let searchTimer = null;
    root.querySelector("#pvLogQ").addEventListener("input", (ev) => {
      const q = String(ev.target.value || "").trim();
      clearTimeout(searchTimer);
      if (q.length < 2) { paintPicks(suggestions, "Gợi ý gần đây"); return; }
      searchTimer = setTimeout(async () => {
        try {
          const r = await api(`/api/search?q=${encodeURIComponent(q)}&picker=1`);
          const g = (r.data && r.data.groups) || {};
          const hits = [].concat(g.cases || [], g.customers || [], g.pets || []);
          const rows = [];
          for (const hit of hits.slice(0, 8)) {
            const row = await resolveSearchHit(hit);
            if (row && row.customer_id) rows.push(row);
          }
          paintPicks(rows, "Kết quả tìm");
        } catch (ex) {
          picks.innerHTML = `<p class="pvlog-empty">${e(ex.message || "Không tìm được")}</p>`;
        }
      }, 220);
    });

    root.querySelectorAll("[data-ch]").forEach((b) => b.addEventListener("click", () => {
      channel = b.dataset.ch;
      root.querySelectorAll("[data-ch]").forEach((x) => x.classList.toggle("is-on", x === b));
    }));
    root.querySelectorAll("[data-due]").forEach((b) => b.addEventListener("click", () => {
      dueKind = b.dataset.due;
      root.querySelectorAll("[data-due]").forEach((x) => x.classList.toggle("is-on", x === b));
      root.querySelector("#pvLogCustom").hidden = dueKind !== "custom";
    }));
    root.querySelectorAll("[data-pvlog-x]").forEach((el) => el.addEventListener("click", closeLog));

    root.querySelector("#pvLogSave").addEventListener("click", async () => {
      err.textContent = "";
      if (!selected || !selected.customer_id) { err.textContent = "Chọn ba mẹ hoặc ca trước khi lưu"; return; }
      const note = root.querySelector("#pvLogNote").value.trim();
      const due = Ux.followUpDue ? Ux.followUpDue(dueKind, root.querySelector("#pvLogDate").value, todayVN()) : null;
      if (dueKind === "custom" && !due) { err.textContent = "Chọn ngày hẹn"; return; }
      const btn = root.querySelector("#pvLogSave");
      btn.disabled = true;
      try {
        await api("/api/calls", {
          method: "POST",
          body: JSON.stringify({
            customer_id: selected.customer_id,
            case_id: selected.case_id || null,
            phone: selected.phone || "",
            outcome: channel === "zalo" ? "zalo" : "answered",
            note,
            started_at: new Date().toISOString(),
          }),
        });
        let todoId = null;
        if (due) {
          const title = Ux.followUpTitle ? Ux.followUpTitle(channel, selected.customer_name) : `Theo dõi · ${selected.customer_name || "ba mẹ"}`;
          const meId = state.me && state.me.id;
          const todo = await post("/api/todos", {
            title,
            description: note || null,
            customer_id: selected.customer_id,
            case_id: selected.case_id || null,
            due_date: due,
            assignee_ids: meId ? [meId] : [],
          });
          todoId = todo && todo.data && todo.data.id;
        }
        saveRecent(selected);
        closeLog();
        toast(todoId ? "Đã lưu ghi chú và tạo việc theo dõi" : "Đã lưu ghi chú");
        if (typeof refresh === "function" && (state.view === "today" || state.view === "mywork")) refresh();
      } catch (ex) {
        btn.disabled = false;
        err.textContent = (ex && ex.message) || "Không lưu được ghi chú";
      }
    });
    setTimeout(() => { const q = root.querySelector("#pvLogQ"); if (q) q.focus({ preventScroll: true }); }, 40);
  }
  window.pvOpenQuickLog = openQuickLog;

  function injectQuickItems() {
    if (!writable()) return;
    const sheet = document.getElementById("crmSheet");
    if (sheet && !sheet.querySelector("[data-qa=log]")) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "sheet-item";
      btn.dataset.qa = "log";
      btn.innerHTML = `${icon("message", 16)} Ghi Zalo / cuộc gọi`;
      btn.addEventListener("click", () => { sheet.remove(); openQuickLog(); });
      const head = sheet.querySelector(".pv-sheet-head");
      if (head && head.nextSibling) sheet.insertBefore(btn, head.nextSibling);
      else sheet.appendChild(btn);
    }
    const menu = document.querySelector("#deskSidebar .crm-add-menu");
    if (menu && !menu.querySelector("[data-qa=log]")) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.setAttribute("role", "menuitem");
      btn.dataset.qa = "log";
      btn.innerHTML = `${icon("message", 15)} Ghi Zalo / cuộc gọi`;
      btn.addEventListener("click", () => {
        if (typeof closeAddMenu === "function") closeAddMenu();
        openQuickLog();
      });
      menu.insertBefore(btn, menu.firstChild);
    }
  }

  const origSheet = window.openQuickSheet;
  if (typeof origSheet === "function" && !origSheet._pvLog) {
    const w = function () {
      const r = origSheet.apply(this, arguments);
      try { injectQuickItems(); } catch { /* */ }
      return r;
    };
    Object.keys(origSheet).forEach((k) => { w[k] = origSheet[k]; });
    w._pvLog = true;
    window.openQuickSheet = w;
    try { openQuickSheet = w; } catch { /* */ }
  }
  const origSide = window.buildSidebar;
  if (typeof origSide === "function" && !origSide._pvLog) {
    const w = function () {
      const r = origSide.apply(this, arguments);
      try { injectQuickItems(); } catch { /* */ }
      return r;
    };
    Object.keys(origSide).forEach((k) => { w[k] = origSide[k]; });
    w._pvLog = true;
    window.buildSidebar = w;
    try { buildSidebar = w; } catch { /* */ }
  }
  document.addEventListener("click", (ev) => {
    const add = ev.target && ev.target.closest && ev.target.closest("#btnSideAdd");
    if (add) setTimeout(injectQuickItems, 0);
  });

  if (typeof VIEWS === "object" && VIEWS) {
    VIEWS.mywork = () => {
      redirectMywork();
      if (typeof renderToday === "function") return renderToday();
      if (typeof window.pvTodayRender === "function") return window.pvTodayRender();
      return Promise.resolve();
    };
  }

  paintWorkNav();
})();
