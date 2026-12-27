/* Petvisa CRM v1.6: trang chủ gọn, tạo nhanh, menu Thêm, giao diện điện thoại. */

const MORE_ITEMS = [
  /* v1.47: Tổng quan đã gộp vào Hôm nay (mở bản đầy đủ từ khối Chỉ số). Đối tác vẫn thấy ở đây. */
  ["dashboard", "Tổng quan", () => typeof isPartner === "function" && isPartner()],
  ["calendar", "Lịch", () => true],
  ["docs", "Giấy tờ", () => true],
  ["files", "Kho tệp", () => !(typeof isPartner === "function" && isPartner())],
  ["tickets", "Phản ánh", () => typeof canSeeTickets === "function" ? canSeeTickets() : tabAllowed("tickets")],
  ["tally", "Hồ sơ từ Tally", () => can("tally.review")],
  ["gantt", "Sơ đồ Gantt", () => true],
  ["commissions", "Hoa hồng / chiết khấu", () => can("commissions.view_own") || can("commissions.view_all")],
  ["finance", "Thu chi / báo cáo", () => !isPartner() && can("costs.view")],
  ["admin", "Quản trị", () => tabAllowed("admin")],
];
const MORE_GROUPS = [
  ["Công việc", ["dashboard", "calendar", "docs", "files", "tickets", "tally"]],
  ["Báo cáo", ["gantt", "commissions", "finance"]],
  ["Hệ thống", ["admin"]],
];
function moreItemLabel(v, fallback) {
  if (v === "admin" && typeof isAdmin === "function" && !isAdmin()) return "Danh mục / Quy tắc";
  return fallback;
}

function moreAllowed() {
  return MORE_ITEMS.filter(([, , ok]) => {
    try { return ok(); } catch { return false; }
  });
}

function openMorePanel() {
  const panel = $("morePanel");
  const links = $("moreLinks");
  if (!panel || !links) return;
  const items = moreAllowed();
  const byKey = Object.fromEntries(items.map((it) => [it[0], it]));
  const parts = [];
  MORE_GROUPS.forEach(([title, keys]) => {
    const rows = keys.map((k) => byKey[k]).filter(Boolean);
    if (!rows.length) return;
    parts.push(`<p class="more-group">${esc(title)}</p>`);
    rows.forEach(([v, l]) => {
      parts.push(`<a href="#${v}" data-view="${v}">${esc(moreItemLabel(v, l))}${v === "tally" ? ` <span class="tab-badge" id="tallyBadgeMore"></span>` : ""}</a>`);
    });
  });
  links.innerHTML = parts.length ? parts.join("") : `<p class="empty">Không có mục nào khác.</p>`;
  links.querySelectorAll("a").forEach((a) => a.addEventListener("click", () => closeMorePanel()));
  panel.hidden = false;
  document.querySelectorAll("#btnMore, #btnMoreBottom").forEach((btn) => { if (btn) btn.setAttribute("aria-expanded", "true"); });
  updateTallyBadge();
  const extra = $("tallyBadgeMore");
  const src = $("tallyBadge");
  if (extra && src) extra.textContent = src.textContent;
}

function closeMorePanel() {
  const panel = $("morePanel");
  if (panel) panel.hidden = true;
  document.querySelectorAll("#btnMore, #btnMoreBottom").forEach((btn) => { if (btn) btn.setAttribute("aria-expanded", "false"); });
}

function enhanceMobileTables(root) {
  (root || document).querySelectorAll("table").forEach((table) => {
    if (table.classList.contains("perm-table")) return;
    const headers = [...table.querySelectorAll("thead th")].map((th) => th.textContent.trim());
    table.querySelectorAll("tbody tr").forEach((tr) => {
      [...tr.children].forEach((td, i) => {
        if (headers[i]) td.setAttribute("data-label", headers[i]);
      });
    });
  });
}

function syncBottomNav() {
  const v = state.view;
  const fromWork = /(?:\?|&)from=work(?:&|$)/.test(location.hash || "") && v === "today";
  document.querySelectorAll("#bottomNav a").forEach((a) => {
    /* v1.94: đường dẫn Việc cũ (from=work) tô sáng Hôm nay khi menu không còn mục Việc */
    const hasWork = Boolean(document.querySelector('#bottomNav a[data-view="mywork"]'));
    a.classList.toggle("active", fromWork && hasWork ? a.dataset.view === "mywork" : a.dataset.view === v);
  });
  /* v1.94: Chat thay mục Việc trên thanh dưới; đối tác không có chat nội bộ */
  const chat = document.getElementById("btnChatNav");
  if (chat) chat.style.display = (typeof isPartner === "function" && isPartner()) ? "none" : "";
}

async function renderDashboardV16() {
  const el = $("view-dashboard");
  const res = await api("/api/dashboard");
  const x = res.data;
  const home = x.home || { new_customers: [], tally_new: [], open_cases: [], tasks: [] };
  const leads = [];
  const seen = new Set();
  for (const t of home.tally_new || []) {
    leads.push({
      kind: "tally",
      id: t.id,
      title: t.customer_name || "Bài nộp Tally",
      meta: [t.pet_name, t.customer_phone, t.form_name, "Từ form Tally"].filter(Boolean).join(" · "),
      at: t.created_at,
    });
    if (t.customer_id) seen.add(t.customer_id);
  }
  for (const c of home.new_customers || []) {
    if (seen.has(c.id)) continue;
    leads.push({
      kind: "customer",
      id: c.id,
      title: c.full_name,
      meta: [c.phone, L.source[c.source] || "", L.custStatus[c.status] || c.status].filter(Boolean).join(" · "),
      at: c.created_at,
    });
  }
  const cases = home.open_cases || [];
  const tasks = home.tasks || [];
  const dueToday = tasks.filter((t) => !t.overdue).length;
  const overdue = tasks.filter((t) => t.overdue).length;
  el.innerHTML = `
    <div class="card-head" style="margin-bottom:12px">
      <h2>Trang chủ</h2>
      ${canWrite() ? '<button class="primary" id="homeQuick" type="button">Khách mới</button>' : ""}
    </div>
    <div class="home-grid">
      <section class="card">
        <div class="card-head"><h3 style="margin:0">Khách mới</h3><span class="chip ${leads.length ? "warn" : "grey"}">${leads.length}</span></div>
        ${leads.length ? `<ul class="home-list">${leads.map((r) =>
          `<li data-kind="${esc(r.kind)}" data-id="${esc(r.id)}"><strong>${esc(r.title)}</strong><span class="meta">${esc(r.meta)}</span><span class="meta">${esc(dt(r.at))}</span></li>`).join("")}</ul>`
          : `<p class="empty">Chưa có khách mới hay bài nộp Tally cần xem.</p>`}
      </section>
      <section class="card">
        <div class="card-head"><h3 style="margin:0">Ca đang chạy</h3><span class="chip">${cases.length}</span></div>
        ${cases.length ? `<ul class="home-list">${cases.map((r) =>
          `<li data-kind="case" data-id="${esc(r.id)}"><strong>${esc(r.case_number)} · ${esc(r.pet_name)}</strong><span class="meta">${esc(r.customer_name)} · ${esc(r.destination_name || "")} · ${esc(L.stage[r.stage] || r.stage)}</span><span class="meta">${r.travel_date ? "Bay " + d(r.travel_date) : "Chưa chốt ngày bay"}</span></li>`).join("")}</ul>`
          : `<p class="empty">Không có ca đang chạy.</p>`}
      </section>
      <section class="card">
        <div class="card-head"><h3 style="margin:0">Việc tới hạn</h3>
          ${overdue ? `<span class="chip danger">${overdue} quá hạn</span>` : `<span class="chip ${dueToday ? "warn" : "grey"}">${dueToday} hôm nay</span>`}
        </div>
        ${tasks.length ? `<ul class="home-list">${tasks.map((r) =>
          `<li class="${r.overdue ? "overdue" : ""}" data-kind="${esc(r.kind)}" data-id="${esc(r.kind === "ticket" ? r.id : r.case_id)}">
            <strong>${esc(r.kind === "ticket" ? (r.ticket_number + " · " + r.title) : r.title || r.label)}</strong>
            <span class="meta">${esc([r.case_number, r.pet_name].filter(Boolean).join(" · "))}</span>
            <span class="meta">${r.overdue ? "Quá hạn " : "Hạn "}${esc(d(r.due_date || r.planned_date))}</span>
          </li>`).join("")}</ul>`
          : `<p class="empty">Không có việc tới hạn hôm nay.</p>`}
      </section>
    </div>`;
  const q = $("homeQuick");
  if (q) q.addEventListener("click", () => openQuickCreate());
  el.querySelectorAll("[data-kind]").forEach((li) => li.addEventListener("click", () => {
    const k = li.dataset.kind, id = li.dataset.id;
    if (k === "tally") openTallySubmission(id).catch(showError);
    else if (k === "customer") openCustomer(id).catch(showError);
    else if (k === "case" || k === "milestone") openCase(id).catch(showError);
    else if (k === "ticket") openTicket(id).catch(showError);
  }));
}

async function renderTasksV16() {
  const el = $("view-tasks");
  if (canSeeTickets()) {
    location.hash = "tickets";
    return renderTickets();
  }
  const res = await api("/api/dashboard");
  const tasks = (res.data.home && res.data.home.tasks) || [];
  el.innerHTML = `<div class="card"><div class="card-head"><h2>Việc tới hạn</h2></div>
    ${tasks.length ? `<ul class="home-list">${tasks.map((r) =>
      `<li class="${r.overdue ? "overdue" : ""}" data-case="${esc(r.case_id || "")}"><strong>${esc(r.title || r.label)}</strong>
        <span class="meta">${esc([r.case_number, r.pet_name].filter(Boolean).join(" · "))}</span>
        <span class="meta">${r.overdue ? "Quá hạn " : "Hạn "}${esc(d(r.due_date || r.planned_date))}</span></li>`).join("")}</ul>`
      : `<p class="empty">Không có việc tới hạn.</p>`}
  </div>`;
  el.querySelectorAll("[data-case]").forEach((li) => li.addEventListener("click", () => { if (li.dataset.case) openCase(li.dataset.case).catch(showError); }));
}

function openQuickCreate() {
  if (!canWrite()) { showError(new Error("Tài khoản này chỉ được xem, không thêm khách.")); return; }
  if (!canOpenCase()) {
    openIntake();
    return;
  }
  openModal("Khách mới", `
    <p class="quick-hint">Chỉ cần vài ô để mở ca. <a href="#" id="quickFull">Nhập đủ thông tin</a></p>
    <form id="fQuick">
      <div class="form-grid">
        <label>Tên ba mẹ *<input name="full_name" required autocomplete="name" /></label>
        <label>Số điện thoại *<input name="phone" id="qPhone" required inputmode="tel" placeholder="09xx xxx xxx" /></label>
        <label>Tên bé *<input name="pet_name" required /></label>
        <label>Loài *<select name="species">${opt(L.species, "dog")}</select></label>
        ${typeof airportField === "function" ? airportField("destination_airport", "Sân bay đến (chọn để điền sẵn nước đến)", "", { full: true }) : ""}
        <label class="full">Nước đến *<select name="destination_id"><option value="">— Chọn nước —</option>${state.destinations.map((x) => `<option value="${esc(x.id)}">${esc(x.country_name)}</option>`).join("")}</select></label>
        ${typeof pvOwnerField === "function" ? pvOwnerField("owner_sales_id", "Phụ trách", "sales", { full: true }) : ""}
      </div>
      <div id="qDup"></div>
      <div class="row-actions sticky-actions">
        <button class="primary" type="submit" id="qSubmit">Tạo khách và mở ca</button>
      </div>
    </form>`);
  const form = $("fQuick");
  form.dataset.customerId = "";
  if (typeof bindCaseAirportForm === "function") loadAirports().then(() => bindCaseAirportForm(form, "destination_id"));
  $("quickFull").addEventListener("click", (e) => { e.preventDefault(); closeModal(); openIntake(); });
  const showDups = (rows) => {
    if (!rows || !rows.length) { $("qDup").innerHTML = ""; return; }
    $("qDup").innerHTML = `<div class="warn-box"><strong>Số điện thoại này đã có trong hệ thống:</strong>
      <ul class="list">${rows.map((r) => `<li><span>${esc(r.full_name)} · ${esc(r.phone || "")}</span>
        <button type="button" class="small primary" data-use="${esc(r.id)}" data-name="${esc(r.full_name)}">Dùng khách này</button></li>`).join("")}</ul>
      <span class="small">Nếu đúng là ba mẹ khác, bấm tạo lần nữa để xác nhận.</span></div>`;
    $("qDup").querySelectorAll("[data-use]").forEach((b) => b.addEventListener("click", () => {
      form.dataset.customerId = b.dataset.use;
      $("qDup").innerHTML = `<div class="info-box">Sẽ gắn bé và ca vào khách <strong>${esc(b.dataset.name)}</strong>.</div>`;
      form.dataset.confirm = "";
    }));
  };
  $("qPhone").addEventListener("blur", async () => {
    const phone = $("qPhone").value.trim();
    if (!phone) return;
    try {
      const res = await api(`/api/customers/duplicates?phone=${encodeURIComponent(phone)}`);
      showDups(res.data);
    } catch { /* bỏ qua */ }
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const body = {
      full_name: String(fd.get("full_name") || "").trim(),
      phone: String(fd.get("phone") || "").trim(),
      pet_name: String(fd.get("pet_name") || "").trim(),
      species: String(fd.get("species") || "dog"),
      destination_id: String(fd.get("destination_id") || ""),
      ...(fd.get("destination_airport") ? { destination_airport: String(fd.get("destination_airport")) } : {}),
      confirm_duplicate: form.dataset.confirm === "1",
      confirm_pet_duplicate: form.dataset.petConfirm === "1",
    };
    if (form.dataset.customerId) body.customer_id = form.dataset.customerId;
    if (form.querySelector("[name=owner_sales_id]")) body.owner_sales_id = String(fd.get("owner_sales_id") || "");
    try {
      const res = await post("/api/customers/quick", body);
      closeModal();
      const cs = res.data.cases && res.data.cases[0];
      toast(cs ? `Đã mở ca ${cs.case_number}` : "Đã thêm khách");
      refresh();
      if (cs) openCase(cs.id).catch(showError); else openCustomer(res.data.customer_id).catch(showError);
    } catch (err) {
      if (err.status === 409 && err.data && err.data.duplicates) {
        showDups(err.data.duplicates);
        form.dataset.confirm = "1";
        modalError(new Error("SĐT đã có. Chọn khách có sẵn, hoặc bấm tạo lần nữa nếu đây là ba mẹ khác."));
        return;
      }
      if (err.status === 409 && err.data && err.data.code === "pet_duplicate" && typeof showPetDupInForm === "function") {
        showPetDupInForm(form, err.data, { customerId: form.dataset.customerId || "", destinationId: body.destination_id, saveLabel: "Tạo" });
        if (err.data.can_force) form.dataset.petConfirm = "1";
        return;
      }
      modalError(err);
    }
  });
}

function patchGoV16() {
  const _go = go;
  go = function () {
    let v = (typeof hashView === "function" ? hashView() : (location.hash || "").slice(1).split("?")[0]) || (typeof defaultView === "function" ? defaultView() : "customers");
    if (v === "tickets" && !canSeeTickets()) v = "tasks";
    if (v === "tasks") {
      state.view = "tasks";
      document.querySelectorAll(".view").forEach((el) => el.classList.toggle("active", el.id === "view-tasks"));
      showError(null);
      renderTasksV16().catch(showError).finally(() => { enhanceMobileTables(); syncBottomNav(); });
      return;
    }
    _go();
    enhanceMobileTables();
    syncBottomNav();
  };
}

function initV16() {
  VIEWS.dashboard = () => renderDashboardV16();
  VIEWS.tasks = () => renderTasksV16();
  const wrap = (name, fn) => {
    const orig = window[name] || fn;
    if (typeof orig !== "function") return;
  };
  const _customers = renderCustomers;
  renderCustomers = async function () {
    await _customers();
    enhanceMobileTables($("view-customers"));
    const b2 = $("btnNewCustomer2");
    if (b2) { b2.onclick = () => openQuickCreate(); }
  };
  VIEWS.customers = () => renderCustomers();
  const _cases = renderCases;
  renderCases = async function () { await _cases(); enhanceMobileTables($("view-cases")); };
  VIEWS.cases = () => renderCases();
  const _tickets = renderTickets;
  renderTickets = async function () { await _tickets(); enhanceMobileTables($("view-tickets")); };
  VIEWS.tickets = () => renderTickets();
  const _tally = renderTally;
  renderTally = async function () { await _tally(); enhanceMobileTables($("view-tally")); };
  VIEWS.tally = () => renderTally();

  const btn = $("btnNewCustomer");
  if (btn) {
    const n = btn.cloneNode(true);
    n.dataset.v16 = "1";
    btn.replaceWith(n);
    $("btnNewCustomer").addEventListener("click", () => openQuickCreate());
  }
  $("btnMore") && $("btnMore").addEventListener("click", () => {
    if ($("morePanel").hidden) openMorePanel(); else closeMorePanel();
  });
  $("btnMoreBottom") && $("btnMoreBottom").addEventListener("click", () => openMorePanel());
  $("moreClose") && $("moreClose").addEventListener("click", closeMorePanel);
  $("morePanel") && $("morePanel").addEventListener("click", (e) => { if (e.target === $("morePanel")) closeMorePanel(); });
  patchGoV16();
  const _apply = applyTabs;
  applyTabs = function () {
    _apply();
    const viec = document.querySelectorAll('[data-view="tickets"]');
    viec.forEach((a) => { a.style.display = isPartner() ? "none" : ""; });
    syncBottomNav();
  };
  applyTabs();
}

window.addEventListener("load", () => {
  VIEWS.dashboard = () => renderDashboardV16();
  const btn = $("btnNewCustomer");
  if (btn && !btn.dataset.v16) {
    btn.dataset.v16 = "1";
    btn.addEventListener("click", (e) => { e.stopImmediatePropagation(); openQuickCreate(); }, true);
  }
});


if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initV16);
else initV16();
