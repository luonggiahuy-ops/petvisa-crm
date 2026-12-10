/* Petvisa CRM v1.47 · "Hôm nay của tôi" (màn hình mặc định), Lead chờ nhận, nhãn nguồn ngắn,
   nút giai đoạn ghi tên bước tiếp theo, pháo giấy khi bé đã bay. */
(function () {
  "use strict";
  const TEAM_KEY = "petvisa-today-scope";
  /* Tên nút theo bước sẽ chuyển tới (giai đoạn đích). */
  const STAGE_TO_LABEL = {
    consult_quote: "Gửi báo giá",
    deposit: "Nhận cọc",
    documents: "Làm giấy tờ",
    operation: "Đặt vé",
    flight: "Đã bay",
    complete: "Hoàn tất",
  };
  const FORWARD = { lead: "consult_quote", consult_quote: "deposit", deposit: "documents", documents: "operation", operation: "flight", flight: "complete" };
  let leadCount = 0;
  let lastData = null;
  let kpiOpen = false;

  const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* */ } };
  const staff = () => !(typeof isPartner === "function" && isPartner());
  const teamAllowed = () => typeof isAdmin === "function" && isAdmin();
  const wantTeam = () => teamAllowed() && lsGet(TEAM_KEY) === "team";

  /* ---------- tiện ích ---------- */
  function dm(day) {
    const s = String(day || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return "";
    return `${s.slice(8, 10)}/${s.slice(5, 7)}`;
  }
  function addDaysIso(day, n) {
    const t = Date.parse(day + "T00:00:00Z") + n * 86400e3;
    return new Date(t).toISOString().slice(0, 10);
  }
  function zaloLink(phone, zaloId) {
    const z = String(zaloId || "").trim();
    if (/^https?:\/\//i.test(z)) return z;
    let d = String(phone || "").replace(/\D/g, "");
    if (d.startsWith("84")) d = "0" + d.slice(2);
    if (d && !d.startsWith("0")) d = "0" + d;
    return d.length >= 9 ? `https://zalo.me/${d}` : "";
  }
  function telLink(phone) {
    return typeof telHref === "function" ? telHref(phone) : (phone ? `tel:${String(phone).replace(/[^\d+]/g, "")}` : "");
  }
  function waitText(h) {
    if (h == null) return { text: "", cls: "" };
    const cls = h >= 48 ? "late" : h >= 24 ? "warn" : "";
    if (h < 1) return { text: "chờ dưới 1 giờ", cls };
    if (h < 24) return { text: `chờ ${h} giờ`, cls };
    return { text: `chờ ${Math.floor(h / 24)} ngày`, cls };
  }
  function petCaseLine(r) {
    return [r.case_number, r.pet_name ? `Bé ${r.pet_name}` : "", r.customer_name, r.destination_name ? shortDest(r.destination_name) : ""]
      .filter(Boolean).map(esc).join(" · ");
  }
  const KIND_LABEL = { todo: "Việc", milestone: "Mốc", task: "Việc ca", ticket: "Phản ánh" };
  /* v1.50: nhãn loại = icon + chữ ngắn */
  const KIND_ICON = { todo: "check-square", milestone: "calendar", task: "checklist", ticket: "chat" };
  const kindTag = (k, label) => `<span class="pvt-kind">${ico(KIND_ICON[k] || "file", 12)} ${esc(label || KIND_LABEL[k] || "")}</span>`;

  function callBtn(r) {
    const tel = telLink(r.phone);
    if (!tel) return "";
    const lab = `Gọi ${r.customer_name || ""}`.trim();
    return `<a class="pvt-btn call is-icon" href="${esc(tel)}" data-pvcall="1" data-customer-id="${esc(r.customer_id || "")}" data-customer-name="${esc(r.customer_name || "")}" data-case-id="${esc(r.case_id || "")}" data-case-number="${esc(r.case_number || "")}" data-phone="${esc(r.phone || "")}" title="${esc(lab)}" aria-label="${esc(lab)}">${ico("phone", 17)}<span class="sr-only">Gọi</span></a>`;
  }
  function zaloBtn(r) {
    const z = zaloLink(r.phone, r.zalo_id);
    if (!z) return "";
    const lab = `Nhắn Zalo ${r.customer_name || ""}`.trim();
    const za = typeof pvZaloAttrs === "function" ? pvZaloAttrs({ customer_id: r.customer_id, customer_name: r.customer_name, case_id: r.case_id, case_number: r.case_number, phone: r.phone }) : "";
    return `<a class="pvt-btn zalo is-icon" href="${esc(z)}" target="_blank" rel="noopener" ${za} title="${esc(lab)}" aria-label="${esc(lab)}">${ico("message", 17)}<span class="sr-only">Zalo</span></a>`;
  }

  /* ---------- hàng ---------- */
  function itemRow(it, t, opts) {
    const grouped = Boolean(opts && opts.grouped);
    const over = Number(it.days_overdue || 0);
    const when = over > 0 ? `quá hạn ${over} ngày · ${dm(it.due)}` : "hạn hôm nay";
    const acts = [
      grouped ? "" : callBtn(it),
      grouped ? "" : zaloBtn(it),
      it.can_done ? `<button type="button" class="pvt-btn done" data-done="${esc(it.kind)}:${esc(it.id)}" title="Đánh dấu xong" aria-label="Xong: ${esc(it.title)}">${ico("check", 15)}<span>Xong</span></button>` : "",
      it.can_snooze ? `<button type="button" class="pvt-btn snooze is-icon" data-snooze="${esc(it.kind)}:${esc(it.id)}" title="Dời hạn" aria-label="Dời hạn: ${esc(it.title)}">${ico("calendar", 17)}<span class="sr-only">Dời</span></button>` : "",
    ].join("");
    const line = grouped ? "" : petCaseLine(it);
    return `<li class="pvt-row ${over > 0 ? "is-over" : "is-today"}${grouped ? " is-sub" : ""}" data-open="${esc(it.kind)}:${esc(it.id)}:${esc(it.case_id || "")}:${esc(it.customer_id || "")}">
      <button type="button" class="pvt-main" aria-label="Mở ${esc(it.title)}">
        ${kindTag(it.kind)}
        <strong class="pvt-title">${esc(it.title)}</strong>
        ${line ? `<span class="pvt-sub">${line}</span>` : ""}
        <span class="pvt-when ${over > 0 ? "over" : "today"}">${ico(over > 0 ? "alert" : "clock", 12)} ${esc(when)}${it.assignee_name && wantTeam() ? ` · ${esc(it.assignee_name)}` : ""}</span>
      </button>
      ${acts ? `<div class="pvt-acts">${acts}</div>` : ""}
    </li>`;
  }
  /* v1.51: nhiều việc của cùng một ca thì gom lại: dòng ca + nút Gọi / Zalo chỉ hiện 1 lần */
  function itemsHtml(items, t) {
    const groups = [];
    const byKey = new Map();
    items.forEach((it) => {
      const key = it.case_id ? `c:${it.case_id}` : it.customer_id ? `u:${it.customer_id}` : `x:${it.kind}:${it.id}`;
      if (!byKey.has(key)) { const g = { key, items: [] }; byKey.set(key, g); groups.push(g); }
      byKey.get(key).items.push(it);
    });
    return `<ul class="pvt-list">${groups.map((g) => {
      if (g.items.length < 2) return itemRow(g.items[0], t);
      const h = g.items[0];
      const acts = [callBtn(h), zaloBtn(h)].join("");
      return `<li class="pvt-group">
        <div class="pvt-ghead">
          <button type="button" class="pvt-gmain" data-gcase="${esc(h.case_id || "")}" data-gcust="${esc(h.customer_id || "")}" aria-label="Mở ${esc(h.case_number || h.customer_name || "")}">
            <strong class="pvt-gtitle">${esc([h.pet_name ? `Bé ${h.pet_name}` : "", h.customer_name].filter(Boolean).join(" · ") || h.case_number || "")}</strong>
            <span class="pvt-sub">${esc([h.case_number, h.destination_name ? shortDest(h.destination_name) : ""].filter(Boolean).join(" · "))} · <b>${g.items.length} việc</b></span>
          </button>
          ${acts ? `<div class="pvt-acts">${acts}</div>` : ""}
        </div>
        <ul class="pvt-sublist">${g.items.map((x) => itemRow(x, t, { grouped: true })).join("")}</ul>
      </li>`;
    }).join("")}</ul>`;
  }
  function flightRow(r) {
    const n = Number(r.days_left || 0);
    const when = n === 0 ? "bay hôm nay" : `bay ${dm(r.travel_date)} · còn ${n} ngày`;
    const acts = [callBtn(r), zaloBtn(r)].join("");
    return `<li class="pvt-row is-flight" data-open="case:${esc(r.case_id)}:${esc(r.case_id)}:${esc(r.customer_id || "")}">
      <button type="button" class="pvt-main" aria-label="Mở ca ${esc(r.case_number || "")}">
        <span class="pvt-kind">${esc((L.stage && L.stage[r.stage]) || r.stage || "")}</span>
        <strong class="pvt-title">${r.pet_name ? `Bé ${esc(r.pet_name)}` : esc(r.case_number || "")}${r.destination_name ? ` → ${esc(shortDest(r.destination_name))}` : ""}</strong>
        <span class="pvt-sub">${[r.case_number, r.customer_name].filter(Boolean).map(esc).join(" · ")}</span>
        <span class="pvt-when ${n <= 3 ? "soon" : ""}">${ico("plane", 12)} ${esc(when)}</span>
      </button>
      ${acts ? `<div class="pvt-acts">${acts}</div>` : ""}
    </li>`;
  }
  function leadRow(r, canClaim) {
    const w = waitText(r.wait_hours);
    const title = r.kind === "case"
      ? `${r.pet_name ? `Bé ${esc(r.pet_name)}` : esc(r.case_number || "")}${r.destination_name ? ` → ${esc(shortDest(r.destination_name))}` : ""}`
      : esc(r.customer_name || "");
    const sub = r.kind === "case" ? [r.case_number, r.customer_name].filter(Boolean).map(esc).join(" · ") : esc(pvSourceShort(r) || "Khách mới");
    const acts = [
      canClaim ? `<button type="button" class="pvt-btn claim" data-claim="${esc(r.kind)}:${esc(r.id)}" title="Nhận lead này" aria-label="Nhận lead ${esc(r.customer_name || r.case_number || "")}">${ico("hand", 15)}<span>Nhận</span></button>` : "",
      callBtn(r),
      zaloBtn(r),
    ].join("");
    return `<li class="pvt-row is-lead" data-open="${r.kind === "case" ? "case" : "customer"}:${esc(r.id)}:${esc(r.case_id || "")}:${esc(r.customer_id || "")}">
      <button type="button" class="pvt-main" aria-label="Mở ${esc(r.customer_name || r.case_number || "")}">
        <span class="pvt-kind" title="${r.kind === "case" ? "Ca chưa có người nhận" : "Khách chưa có phụ trách"}">${ico(r.kind === "case" ? "folder" : "user-plus", 12)} ${r.kind === "case" ? "Ca mới" : "Khách mới"}</span>
        <strong class="pvt-title">${title}</strong>
        ${sub ? `<span class="pvt-sub">${sub}</span>` : ""}
        <span class="pvt-wait ${w.cls}">${ico("clock", 12)} ${esc(w.text)}</span>
      </button>
      ${acts ? `<div class="pvt-acts">${acts}</div>` : ""}
    </li>`;
  }
  function block(key, title, count, inner, cls) {
    return `<section class="pvt-block ${cls || ""}" data-block="${key}" aria-labelledby="pvtH_${key}">
      <h3 id="pvtH_${key}">${title} <span class="pvt-count">${count}</span></h3>
      ${inner}
    </section>`;
  }
  function leadsBlockHtml(rows, canClaim, compact) {
    if (!rows.length) return "";
    /* v1.48: ghi rõ gồm bao nhiêu khách mới, bao nhiêu ca, để khớp với số trên menu. */
    const nCase = rows.filter((r) => r.kind === "case").length;
    const nCust = rows.length - nCase;
    const split = [nCust ? `${nCust} khách mới` : "", nCase ? `${nCase} ca` : ""].filter(Boolean).join(", ");
    const title = `Lead chờ nhận${split && nCust && nCase ? ` <span class="pvt-split">(${split})</span>` : ""}`;
    return block("leads", title, rows.length, `<ul class="pvt-list">${rows.map((r) => leadRow(r, canClaim)).join("")}</ul>`, `pvt-leads${compact ? " is-compact" : ""}`);
  }

  /* ---------- màn hình ---------- */
  function progressHtml(p) {
    const done = Number(p.done || 0);
    const total = Number(p.total || 0);
    const pct = total ? Math.round((done / total) * 100) : 100;
    return `<div class="pvt-progress" role="group" aria-label="Tiến độ hôm nay">
      <div class="pvt-progress-top"><span>Hôm nay: đã xong <strong>${done}/${total}</strong> việc</span><span class="pvt-pct">${pct}%</span></div>
      <div class="pvt-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}" aria-label="Đã xong ${done} trên ${total} việc"><span style="width:${pct}%"></span></div>
    </div>`;
  }
  function headHtml(data) {
    const dayName = ["Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"][new Date(data.today + "T00:00:00Z").getUTCDay()];
    const team = data.scope === "team";
    return `<div class="pvt-head">
      <div><h2>${ico("sun", 20)} Hôm nay${team ? " · cả nhóm" : ""}</h2><p class="pvt-date">${dayName}, ${dm(data.today)}/${data.today.slice(0, 4)}</p></div>
      ${data.can_team ? `<label class="pvt-team"><input type="checkbox" id="pvtTeam" ${team ? "checked" : ""} /> <span>Xem cả nhóm</span></label>` : ""}
    </div>`;
  }
  function kpiHtml() {
    return `<details class="pvt-kpi" id="pvtKpi" ${kpiOpen ? "open" : ""}>
      <summary>${ico("layout", 15)} Chỉ số nhanh <span class="pvt-kpi-hint">(gộp từ Tổng quan)</span></summary>
      <div class="pvt-kpi-body" id="pvtKpiBody"><p class="muted small">Đang tải...</p></div>
    </details>`;
  }
  async function fillKpi() {
    const body = $("pvtKpiBody");
    if (!body || body.dataset.ready) return;
    try {
      const r = await api("/api/dashboard");
      const x = r.data || {};
      const open = (x.stage_counts || []).reduce((s, a) => s + Number(a.n || 0), 0);
      const owe = ((x.money && x.money.outstanding_balance) || []).find((m) => m.currency === "VND");
      const cards = [
        ["Ca đang mở", open, "#cases"],
        ["Bay 14 ngày tới", (x.flights && x.flights.next_14_days) || 0, "#cases"],
        ["Chờ cọc", (x.deposits_pending && x.deposits_pending.count) || 0, "#cases"],
        typeof canSeeTickets === "function" && canSeeTickets() ? ["Phản ánh quá hạn", (x.tickets && x.tickets.overdue) || 0, "#tickets"] : null,
        ["Hồ sơ điều kiện đỏ", (x.compliance && x.compliance.counts && x.compliance.counts.red) || 0, "#cases"],
        owe && can("costs.view") ? ["Còn phải thu", typeof money === "function" ? money(owe.total, "VND") : owe.total, "#finance"] : null,
      ].filter(Boolean);
      body.innerHTML = `<div class="pvt-kpi-grid">${cards.map(([k, v, h]) => `<a class="pvt-kpi-card" href="${h}"><span class="k">${esc(k)}</span><span class="v">${esc(String(v))}</span></a>`).join("")}</div>
        <a class="pvt-kpi-more" href="#dashboard">Mở Tổng quan đầy đủ ${ico("chevron-right", 14)}</a>`;
      body.dataset.ready = "1";
    } catch (err) {
      body.innerHTML = `<p class="muted small">Chưa tải được chỉ số: ${esc(err.message)}</p>`;
    }
  }

  async function renderToday() {
    if (typeof clearHeadTools === "function") clearHeadTools();
    const el = $("view-today");
    if (!el) return;
    if (!staff()) { location.hash = "#customers"; return; }
    if (!el.querySelector(".pvt-wrap")) el.innerHTML = `<div class="pvt-wrap"><p class="muted">Đang tải...</p></div>`;
    const res = await api(`/api/today${wantTeam() ? "?scope=team" : ""}`);
    const data = res.data;
    lastData = data;
    setLeadCount(data.counts.leads);
    const t = data.today;
    const nothing = !data.overdue.length && !data.due_today.length;
    el.innerHTML = `<div class="pvt-wrap">
      ${headHtml(data)}
      ${progressHtml(data.progress)}
      ${nothing ? `<div class="pvt-empty" role="status"><span class="pvt-empty-big">🎉 Hết việc hôm nay rồi!</span><span class="muted small">Không còn việc quá hạn hay đến hạn hôm nay.</span></div>` : ""}
      ${data.overdue.length ? block("overdue", "Quá hạn", data.overdue.length, itemsHtml(data.overdue, t), "pvt-over") : ""}
      ${data.due_today.length ? block("today", "Đến hạn hôm nay", data.due_today.length, itemsHtml(data.due_today, t), "pvt-due") : ""}
      ${block("flights", "Sắp bay trong 14 ngày", data.flights.length, data.flights.length ? `<ul class="pvt-list">${data.flights.map(flightRow).join("")}</ul>` : `<p class="pvt-none">Không có ca nào bay trong 14 ngày tới.</p>`, "pvt-fly")}
      ${leadsBlockHtml(data.leads, data.can_claim)}
      ${kpiHtml()}
    </div>`;
    bindRows(el, () => renderToday().catch(showError));
    const team = $("pvtTeam");
    if (team) team.addEventListener("change", () => { lsSet(TEAM_KEY, team.checked ? "team" : "me"); renderToday().catch(showError); });
    const kpi = $("pvtKpi");
    if (kpi) {
      kpi.addEventListener("toggle", () => { kpiOpen = kpi.open; if (kpi.open) fillKpi(); });
      if (kpi.open) fillKpi();
    }
  }

  function bindRows(root, rerender) {
    root.querySelectorAll("[data-gcase], [data-gcust]").forEach((b) => b.addEventListener("click", () => {
      if (b.dataset.gcase) openCase(b.dataset.gcase).catch(showError);
      else if (b.dataset.gcust) openCustomer(b.dataset.gcust).catch(showError);
    }));
    root.querySelectorAll(".pvt-row .pvt-main").forEach((b) => b.addEventListener("click", () => {
      const [kind, id, caseId, customerId] = b.closest(".pvt-row").dataset.open.split(":");
      if (kind === "todo" && typeof window.pvOpenTodoDetail === "function") { window.pvOpenTodoDetail(id).catch(showError); return; }
      if (kind === "ticket" && typeof openTicket === "function") { openTicket(id).catch(showError); return; }
      if (kind === "customer") { openCustomer(customerId || id).catch(showError); return; }
      if (kind === "milestone" && caseId && typeof openCaseAt === "function") { openCaseAt(caseId, "milestones").catch(showError); return; }
      if (caseId) { openCase(caseId).catch(showError); return; }
      if (customerId) openCustomer(customerId).catch(showError);
    }));
    root.querySelectorAll("[data-done]").forEach((b) => b.addEventListener("click", async () => {
      const [kind, id] = b.dataset.done.split(":");
      b.disabled = true;
      try {
        await post("/api/today/done", { kind, id });
        toast("Đã đánh dấu xong");
        rerender();
      } catch (err) { b.disabled = false; toast(err.message); if (err.status === 409) rerender(); }
    }));
    root.querySelectorAll("[data-snooze]").forEach((b) => b.addEventListener("click", () => {
      const [kind, id] = b.dataset.snooze.split(":");
      const title = b.closest(".pvt-row").querySelector(".pvt-title").textContent;
      openSnooze(kind, id, title, rerender);
    }));
    root.querySelectorAll("[data-claim]").forEach((b) => b.addEventListener("click", async () => {
      const [kind, id] = b.dataset.claim.split(":");
      b.disabled = true;
      try {
        await post("/api/today/claim", kind === "case" ? { case_id: id } : { customer_id: id });
        toast("Đã nhận lead");
      } catch (err) {
        toast(err.message);
      }
      rerender();
      refreshLeadBadge();
    }));
  }

  function openSnooze(kind, id, title, rerender) {
    const t = typeof todayVNClient === "function" ? todayVNClient() : new Date().toISOString().slice(0, 10);
    const opts = [["Mai", addDaysIso(t, 1)], ["3 ngày", addDaysIso(t, 3)], ["1 tuần", addDaysIso(t, 7)]];
    openModal("Dời hạn", `
      <div class="pvt-snooze">
        <p class="pvt-snooze-what">${esc(title)}</p>
        <div class="pvt-snooze-opts" role="group" aria-label="Dời sang">
          ${opts.map(([l, v]) => `<button type="button" class="secondary" data-to="${v}">${esc(l)} <span class="muted small">${dm(v)}</span></button>`).join("")}
        </div>
        <form id="pvtSnoozeForm" class="pvt-snooze-pick">
          <label>Chọn ngày<input type="date" id="pvtSnoozeDate" min="${t}" value="${addDaysIso(t, 1)}" required /></label>
          <button type="submit" class="primary">Dời</button>
        </form>
        <p class="small muted">Ngày cũ và ngày mới được ghi vào lịch sử.</p>
      </div>`);
    const send = async (day) => {
      try {
        await post("/api/today/snooze", { kind, id, due_date: day });
        closeModal();
        toast(`Đã dời sang ${dm(day)}`);
        rerender();
      } catch (err) { modalError(err); }
    };
    document.querySelectorAll(".pvt-snooze-opts [data-to]").forEach((b) => b.addEventListener("click", () => send(b.dataset.to)));
    $("pvtSnoozeForm").addEventListener("submit", (e) => { e.preventDefault(); const v = $("pvtSnoozeDate").value; if (v) send(v); });
  }

  /* ---------- badge lead ---------- */
  function setLeadCount(n) {
    leadCount = Number(n || 0);
    paintBadge();
  }
  function paintBadge() {
    document.querySelectorAll('#bottomNav a[data-view="today"], #tabs a[data-view="today"], #deskSidebar a[data-view="today"]').forEach((a) => {
      let b = a.querySelector(".pv-lead-badge");
      if (!b) { b = document.createElement("span"); b.className = "tab-badge pv-lead-badge"; b.setAttribute("aria-hidden", "true"); a.appendChild(b); }
      b.textContent = leadCount ? String(leadCount > 99 ? "99+" : leadCount) : "";
      a.setAttribute("aria-label", leadCount ? `Hôm nay, ${leadCount} lead chờ nhận` : "Hôm nay");
    });
  }
  async function refreshLeadBadge() {
    if (!state.me || !staff()) { setLeadCount(0); return; }
    try { const r = await api("/api/today/badge"); setLeadCount(r.data.leads); } catch { /* */ }
  }

  /* ---------- Lead chờ nhận trên tab Khách ---------- */
  async function paintCustomerLeads() {
    const view = $("view-customers");
    if (!view || !staff()) return;
    let host = $("pvtCustLeads");
    try {
      const r = await api("/api/today");
      const d = r.data;
      setLeadCount(d.counts.leads);
      if (!d.leads.length) { if (host) host.remove(); return; }
      if (!host || !view.contains(host)) {
        host = document.createElement("div");
        host.id = "pvtCustLeads";
        host.className = "pvt-cust-leads";
        const head = view.querySelector(".crm-page-head, .pv18-mob-chrome");
        if (head && head.parentNode === view) head.insertAdjacentElement("afterend", host);
        else view.insertBefore(host, view.firstChild);
      }
      /* v1.51: điện thoại: chỉ 1 dòng dẫn sang Hôm nay (danh sách lead đầy đủ đã ở đó, không lặp lại) */
      if (window.matchMedia && window.matchMedia("(max-width: 767px)").matches) {
        host.innerHTML = `<a class="pvt-lead-link" href="#today">${ico("hand", 16)} <b>${d.leads.length}</b> lead chờ nhận <span class="pvt-lead-go">Xem ở Hôm nay ${ico("chevron-right", 14)}</span></a>`;
        return;
      }
      host.innerHTML = leadsBlockHtml(d.leads, d.can_claim, true);
      bindRows(host, () => { paintCustomerLeads(); if (typeof refresh === "function") refresh(); });
    } catch { /* không chặn tab Khách */ }
  }
  function wrapCustomersView() {
    const orig = VIEWS.customers;
    if (typeof orig !== "function" || orig._pvToday) return;
    const w = async function () {
      const r = await orig.apply(this, arguments);
      paintCustomerLeads();
      return r;
    };
    w._pvToday = true;
    VIEWS.customers = w;
  }

  /* ---------- nhãn nguồn ngắn ---------- */
  /* Tally (form trên website) có kênh website / khác / trống -> "Website (Tally)"; còn lại theo kênh. */
  function pvSourceShort(r) {
    const src = String((r && r.source) || "").trim();
    const det = String((r && r.source_detail) || "").trim();
    const intake = String((r && r.intake_source) || "").trim();
    const tally = /tally/i.test(det) || /^tally/i.test(intake) || Number((r && r.from_tally) || 0) === 1;
    if (tally && (!src || src === "website" || src === "other")) return "Website (Tally)";
    const map = { zalo_oa: "Zalo", facebook: "Facebook", website: "Website", referral: "Giới thiệu", other: "Khác" };
    if (src) return map[src] || "Khác";
    return det ? "Khác" : "";
  }
  window.pvSourceShort = pvSourceShort;
  function detailToggleHtml(short, raw) {
    const id = "pvtSrc" + Math.random().toString(36).slice(2, 8);
    return `<span class="pvt-src">${esc(short)}</span>${raw ? ` <button type="button" class="pvt-src-more" aria-expanded="false" aria-controls="${id}" title="Xem chi tiết nguồn">Xem chi tiết nguồn</button><span class="pvt-src-raw" id="${id}" hidden>${esc(raw)}</span>` : ""}`;
  }
  function bindDetailToggles(root) {
    root.querySelectorAll(".pvt-src-more").forEach((b) => {
      if (b._pv) return;
      b._pv = true;
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        const raw = document.getElementById(b.getAttribute("aria-controls"));
        if (!raw) return;
        raw.hidden = !raw.hidden;
        b.setAttribute("aria-expanded", raw.hidden ? "false" : "true");
        b.textContent = raw.hidden ? "Xem chi tiết nguồn" : "Ẩn chi tiết nguồn";
      });
    });
  }
  function dlRow(body, label) {
    return [...body.querySelectorAll(".pvc-row")].find((r) => {
      const dt = r.querySelector("dt");
      return dt && dt.textContent.trim() === label;
    });
  }
  function afterCustomer() {
    const body = $("drawerBody");
    const c = state.currentCustomer;
    if (!body || !c) return;
    const row = dlRow(body, "Nguồn");
    if (!row || row.dataset.pvt) return;
    const short = pvSourceShort(c);
    const raw = [String(c.source || "").trim() ? `Kênh: ${(L.source && L.source[c.source]) || c.source}` : "", String(c.source_detail || "").trim()].filter(Boolean).join(" · ");
    row.querySelector("dd").innerHTML = detailToggleHtml(short || "Khác", raw);
    row.dataset.pvt = "1";
    bindDetailToggles(row);
  }
  function afterCase() {
    const body = $("drawerBody");
    if (!body) return;
    const row = dlRow(body, "Nguồn form");
    if (row && !row.dataset.pvt) {
      const raw = row.querySelector("dd").textContent.trim();
      row.querySelector("dt").textContent = "Nguồn";
      row.querySelector("dd").innerHTML = detailToggleHtml("Website (Tally)", raw);
      row.dataset.pvt = "1";
      bindDetailToggles(row);
    }
    paintCaseStageCta(body);
  }

  /* ---------- nút giai đoạn trong chi tiết ca ---------- */
  function paintCaseStageCta(body) {
    const bar = body.querySelector(".pv-stagebar, #pvStageBar");
    if (!bar) return;
    const old = body.querySelector(".pvt-stage-cta");
    const next = bar.querySelector(".pv-stg-btn.is-next");
    if (!next) { if (old) old.remove(); return; }
    const cc = state.currentCase || {};
    const key = next.dataset.stg || FORWARD[cc.stage || cc.current_stage] || "";
    const lab = STAGE_TO_LABEL[key] || (next.querySelector(".pv-stg-lab") || next).textContent.trim();
    const enabled = next.tagName === "BUTTON";
    const reason = enabled ? "" : (next.getAttribute("title") || "");
    const html = `<div class="pvt-stage-cta">
      <button type="button" class="primary pvt-stage-next" ${enabled ? "" : "disabled"} title="${esc(reason || "Chuyển sang " + lab)}" aria-label="Chuyển sang bước ${esc(lab)}">→ ${esc(lab)}</button>
      <button type="button" class="secondary pvt-stage-pick" title="Chọn giai đoạn khác" aria-label="Chọn giai đoạn khác">${ico("chevron-down", 16)}</button>
      ${!enabled && reason ? `<p class="small muted pvt-stage-why">${esc(reason)}</p>` : ""}
    </div>`;
    const sig = [key, enabled ? 1 : 0, reason].join("|");
    if (old && old.dataset.sig === sig && old.previousElementSibling === bar) return;
    if (old) old.remove();
    bar.insertAdjacentHTML("afterend", html);
    const box = body.querySelector(".pvt-stage-cta");
    box.dataset.sig = sig;
    box.querySelector(".pvt-stage-next").addEventListener("click", () => {
      const b = bar.querySelector(`.pv-stg-btn.is-next[data-stg="${key}"]`);
      if (b) b.click();
    });
    box.querySelector(".pvt-stage-pick").addEventListener("click", () => {
      const row = bar.querySelector(".pv-stg-row");
      bar.scrollIntoView({ behavior: "smooth", block: "center" });
      bar.classList.add("pvt-flash");
      setTimeout(() => bar.classList.remove("pvt-flash"), 1200);
      const first = row && row.querySelector("button.pv-stg-btn");
      if (first) first.focus();
    });
  }

  /* ---------- pháo giấy khi bé đã bay ---------- */
  function confetti() {
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const c = document.createElement("canvas");
    c.className = "pvt-confetti";
    c.setAttribute("aria-hidden", "true");
    const W = (c.width = window.innerWidth);
    const H = (c.height = window.innerHeight);
    document.body.appendChild(c);
    const ctx = c.getContext("2d");
    const colors = ["#e8823f", "#2f7d5b", "#3b6fd8", "#f2c14e", "#d94f70"];
    const parts = Array.from({ length: 90 }, () => ({
      x: W / 2 + (Math.random() - 0.5) * W * 0.4, y: H * 0.35,
      vx: (Math.random() - 0.5) * 9, vy: -Math.random() * 9 - 4,
      s: 4 + Math.random() * 5, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3,
      col: colors[Math.floor(Math.random() * colors.length)],
    }));
    const t0 = performance.now();
    (function frame(now) {
      const el = now - t0;
      ctx.clearRect(0, 0, W, H);
      parts.forEach((p) => {
        p.vy += 0.25; p.x += p.vx; p.y += p.vy; p.r += p.vr;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r);
        ctx.globalAlpha = Math.max(0, 1 - el / 2200);
        ctx.fillStyle = p.col; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
        ctx.restore();
      });
      if (el < 2200) requestAnimationFrame(frame); else c.remove();
    })(t0);
  }
  function longToast(msg) {
    toast(msg);
    const t = $("toast");
    if (!t) return;
    clearTimeout(longToast._t);
    t.classList.add("show");
    longToast._t = setTimeout(() => t.classList.remove("show"), 4500);
  }
  async function celebrateFlight(caseId) {
    let pet = "";
    let dest = "";
    try {
      const r = await api(`/api/cases/${caseId}`);
      const c = r.data || {};
      const names = (c.pets || []).map((p) => p.name).filter(Boolean);
      pet = names.length > 1 ? names.slice(0, -1).join(", ") + " và " + names[names.length - 1] : (names[0] || c.pet_name || "");
      dest = shortDest(c.destination_name || "") || c.destination_country_code || "";
    } catch { /* vẫn chúc mừng */ }
    confetti();
    longToast(`🎉 Bé ${pet || "cưng"} đã bay ${dest || "rồi"}!`);
  }
  window.pvCelebrateFlight = celebrateFlight;
  function wrapApi() {
    if (typeof api !== "function" || api._pvToday) return;
    const orig = api;
    const w = async function (path, options) {
      const r = await orig.apply(this, arguments);
      try {
        const m = String(path || "").match(/^\/api\/cases\/([^/?]+)\/transition$/);
        if (m && options && String(options.method || "").toUpperCase() === "POST") {
          const b = JSON.parse(options.body || "{}");
          if (b.to_stage === "flight") setTimeout(() => celebrateFlight(decodeURIComponent(m[1])), 350);
        }
      } catch { /* */ }
      return r;
    };
    w._pvToday = true;
    api = w; // eslint-disable-line no-global-assign
  }

  /* ---------- gắn vào app ---------- */
  function hideDashboardTab() {
    document.querySelectorAll('#tabs a[data-view="dashboard"]').forEach((a) => { if (staff()) a.style.display = "none"; });
    document.querySelectorAll('#bottomNav a[data-view="today"], #tabs a[data-view="today"]').forEach((a) => { a.style.display = staff() ? "" : "none"; });
  }
  function wrapGlobal(name, after) {
    const orig = window[name];
    if (typeof orig !== "function" || orig._pvToday) return;
    const w = function () {
      const r = orig.apply(this, arguments);
      try { after(); } catch { /* */ }
      return r;
    };
    Object.keys(orig).forEach((k) => { w[k] = orig[k]; });
    w._pvToday = true;
    window[name] = w;
  }
  function wrapAsync(name, after) {
    const orig = window[name];
    if (typeof orig !== "function" || orig._pvToday) return;
    const w = async function () {
      const r = await orig.apply(this, arguments);
      try { after(); } catch { /* */ }
      return r;
    };
    Object.keys(orig).forEach((k) => { w[k] = orig[k]; });
    w._pvToday = true;
    window[name] = w;
  }

  if (L && L.source) L.source.zalo_oa = "Zalo";
  try {
    sourcePill = function (r) { // eslint-disable-line no-global-assign
      const lab = pvSourceShort(r);
      return lab ? `<span class="crm-pill${lab === "Website (Tally)" ? " tally" : ""}">${esc(lab)}</span>` : "";
    };
  } catch { /* */ }
  VIEWS.today = () => renderToday();
  wrapCustomersView();
  wrapApi();
  wrapAsync("openCustomer", afterCustomer);
  wrapAsync("openCase", afterCase);
  wrapGlobal("syncV17Nav", () => { paintBadge(); hideDashboardTab(); });
  wrapGlobal("applyTabs", hideDashboardTab);
  const db = $("drawerBody");
  if (db) {
    let pending = false;
    new MutationObserver(() => {
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => {
        pending = false;
        const drawer = $("drawer");
        if (drawer && drawer.classList.contains("is-case")) { try { afterCase(); } catch { /* */ } }
      });
    }).observe(db, { childList: true, subtree: true });
  }
  window.addEventListener("load", () => {
    VIEWS.today = () => renderToday();
    wrapCustomersView();
    hideDashboardTab();
  });
  /* Đối tác không có Hôm nay: đổi #today thành #customers để thanh điều hướng khớp màn hình. */
  function partnerAwayFromToday() {
    if (!state.me || staff()) return;
    const v = (location.hash || "").slice(1).split("?")[0];
    if (v === "today" || v === "") {
      try { history.replaceState(null, "", "#customers"); } catch { /* */ }
      if (typeof go === "function") go();
    }
  }
  document.addEventListener("pv-meta-ready", () => { hideDashboardTab(); refreshLeadBadge(); partnerAwayFromToday(); });
  setInterval(() => { if (document.visibilityState === "visible") refreshLeadBadge(); }, 120000);
  setTimeout(refreshLeadBadge, 1500);
  /* ---------- Quản trị: Tự giao ca mới (chỉ Admin) ---------- */
  window.adminAutoAssign = async function (box) {
    box.innerHTML = `<div class="card"><p class="muted">Đang tải...</p></div>`;
    const r = await api("/api/admin/auto-assign");
    let mode = r.data.mode;
    const opts = [
      ["single", "Cho Sales duy nhất", "Khi chỉ có một Sales đang hoạt động, ca mới tự giao cho người đó. Đây là cách làm hiện tại (mặc định)."],
      ["off", "Tắt", "Ca mới không tự giao cho ai. Ca nằm trong Lead chờ nhận, ai nhận trước thì làm. Ca có chọn người phụ trách lúc tạo vẫn giao cho người đó."],
    ];
    const paint = () => {
      box.innerHTML = `<div class="card pvt-assign">
        <h2 style="margin-top:0">Tự giao ca mới</h2>
        <p class="small muted">Áp dụng cho ca tạo tay và ca từ form Tally (tiếng Việt, tiếng Anh). Chỉ Admin đổi được.</p>
        <div class="pvt-assign-opts" role="radiogroup" aria-label="Tự giao ca mới">
          ${opts.map(([k, l, d]) => `<label class="pvt-assign-opt ${mode === k ? "on" : ""}"><input type="radio" name="pvtAssign" value="${k}" ${mode === k ? "checked" : ""} /><span><strong>${esc(l)}</strong>${k === "single" ? ` <span class="crm-pill">Mặc định</span>` : ""}<span class="small muted pvt-assign-d">${esc(d)}</span></span></label>`).join("")}
        </div>
        <div class="row-actions"><button type="button" class="primary" id="pvtAssignSave" title="Lưu" aria-label="Lưu">Lưu</button><span class="small muted" id="pvtAssignMsg"></span></div>
      </div>`;
      box.querySelectorAll('input[name="pvtAssign"]').forEach((i) => i.addEventListener("change", () => { mode = i.value; paint(); }));
      $("pvtAssignSave").addEventListener("click", async () => {
        try {
          const x = await api("/api/admin/auto-assign", { method: "PUT", body: JSON.stringify({ mode }) });
          toast(x.data.changed ? "Đã lưu: Tự giao ca mới " + (mode === "off" ? "Tắt" : "Cho Sales duy nhất") : "Không có thay đổi");
          $("pvtAssignMsg").textContent = "Đã lưu";
        } catch (err) { toast(err.message); }
      });
    };
    paint();
  };
  window.pvTodayRender = renderToday;
  window.pvNextStageLabel = (cur) => STAGE_TO_LABEL[FORWARD[cur]] || "";
})();
