/* Petvisa CRM v1.47 · "Hôm nay của tôi" (màn hình mặc định), Khách mới chờ nhận, nhãn nguồn ngắn,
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
  /* v1.93: khối gập ở cuối Hôm nay nhớ trạng thái mở trên máy */
  const AGENDA_KEY = "pv-today-agenda-open";
  const KPI_KEY = "pv-today-overview-open";
  let kpiOpen = false;
  let agendaOpen = false;
  let overdueOpen = false;
  let leadsOpen = false;
  const LEADS_LIMIT = 5;
  let lastDesk = null;
  let deskWatched = false;

  const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* */ } };
  const staff = () => !(typeof isPartner === "function" && isPartner());
  const teamAllowed = () => typeof isAdmin === "function" && isAdmin();
  const hashScope = () => {
    const raw = (location.hash || "").slice(1);
    const qi = raw.indexOf("?");
    if (qi < 0) return "";
    return new URLSearchParams(raw.slice(qi + 1)).get("scope") || "";
  };
  const wantTeam = () => {
    if (!teamAllowed()) return false;
    const hs = hashScope();
    if (hs === "me") return false;
    if (hs === "team") return true;
    return lsGet(TEAM_KEY) === "team";
  };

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
    return [r.case_number, r.pet_name ? pvBe(r.pet_name) : "", r.customer_name, r.destination_name ? shortDest(r.destination_name) : ""]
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
  function itemsHtml(items, t, opts) {
    const Ux = window.PvStaffUx;
    const groups = Ux && Ux.groupByCase ? Ux.groupByCase(items) : (() => {
      const out = [];
      const byKey = new Map();
      items.forEach((it) => {
        const key = it.case_id ? `c:${it.case_id}` : it.customer_id ? `u:${it.customer_id}` : `x:${it.kind}:${it.id}`;
        if (!byKey.has(key)) { const g = { key, items: [] }; byKey.set(key, g); out.push(g); }
        byKey.get(key).items.push(it);
      });
      return out;
    })();
    const limit = opts && opts.limit;
    const expanded = Boolean(opts && opts.expanded);
    const cut = Ux && Ux.collapseGroups ? Ux.collapseGroups(groups, limit, expanded) : { shown: groups, hidden: 0, canToggle: false };
    const list = `<ul class="pvt-list">${cut.shown.map((g) => {
      if (g.items.length < 2) return itemRow(g.items[0], t);
      const h = g.items[0];
      const acts = [callBtn(h), zaloBtn(h)].join("");
      return `<li class="pvt-group">
        <div class="pvt-ghead">
          <button type="button" class="pvt-gmain" data-gcase="${esc(h.case_id || "")}" data-gcust="${esc(h.customer_id || "")}" aria-label="Mở ${esc(h.case_number || h.customer_name || "")}">
            <strong class="pvt-gtitle">${esc([h.pet_name ? pvBe(h.pet_name) : "", h.customer_name].filter(Boolean).join(" · ") || h.case_number || "")}</strong>
            <span class="pvt-sub">${esc([h.case_number, h.destination_name ? shortDest(h.destination_name) : ""].filter(Boolean).join(" · "))} · <b>${g.items.length} việc</b></span>
          </button>
          ${acts ? `<div class="pvt-acts">${acts}</div>` : ""}
        </div>
        <ul class="pvt-sublist">${g.items.map((x) => itemRow(x, t, { grouped: true })).join("")}</ul>
      </li>`;
    }).join("")}</ul>`;
    if (!cut.canToggle) return list;
    const more = expanded
      ? `<div class="pvt-more"><button type="button" class="secondary small" data-over-toggle="0">Thu gọn</button></div>`
      : `<div class="pvt-more"><button type="button" class="secondary small" data-over-toggle="1">Xem thêm (${cut.hidden})</button></div>`;
    return list + more;
  }
  function flightRow(r) {
    /* v1.89: thẻ kiểu vé máy bay: mã sân bay chữ to, đường cắt vé, ngày bay + đếm ngược, thanh tiến độ giấy tờ */
    const n = Number(r.days_left || 0);
    const acts = [callBtn(r), zaloBtn(r)].join("");
    const from = String(r.route_from_iata || "").toUpperCase();
    const to = String(r.route_to_iata || "").toUpperCase();
    const dest = r.destination_name ? shortDest(r.destination_name) : "";
    const tot = Number(r.docs_total || 0), done = Number(r.docs_done || 0);
    const pct = tot ? Math.round((done / tot) * 100) : 0;
    const cd = typeof pvCountdown === "function" ? pvCountdown(r.travel_date) : `còn ${n} ngày`;
    const plane = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z"/></svg>`;
    return `<li class="pvt-row is-flight pv-pass" data-open="case:${esc(r.case_id)}:${esc(r.case_id)}:${esc(r.customer_id || "")}">
      <button type="button" class="pvt-main pv-pass-main" aria-label="Mở ca ${esc(r.case_number || "")}, ${esc(r.pet_name || "")} bay ${esc(dm(r.travel_date))}">
        <span class="pv-pass-top"><span class="pv-pass-no">${esc(r.case_number || "")}</span><span class="pv-pass-stage">${esc((L.stage && L.stage[r.stage]) || r.stage || "")}</span></span>
        <span class="pv-pass-route">
          <span class="pv-pass-ap"><b class="${from ? "" : "is-empty"}">${esc(from || "?")}</b><small>${from ? "Đi" : "Chưa chọn sân bay"}</small></span>
          <span class="pv-pass-mid">${plane}</span>
          <span class="pv-pass-ap is-to"><b class="${to ? "" : "is-name"}">${esc(to || dest || "—")}</b><small>${esc(to ? dest : "Đến")}</small></span>
        </span>
        <span class="pv-pass-cut" aria-hidden="true"></span>
        <span class="pv-pass-foot">
          <span><small>Ngày bay</small>${esc(dm(r.travel_date))}</span>
          <span><small>Bé</small>${esc(r.pet_name || "—")}</span>
          <span class="pv-pass-cd">${cd}</span>
        </span>
        ${tot ? `<span class="pv-pass-bar" title="Giấy tờ ${done}/${tot}"><i style="width:${pct}%"></i></span><span class="pv-pass-docs">Giấy tờ ${done}/${tot}</span>` : ""}
      </button>
      ${acts ? `<div class="pvt-acts">${acts}</div>` : ""}
    </li>`;
  }
  function leadRow(r, canClaim) {
    const w = waitText(r.wait_hours);
    const title = r.kind === "case"
      ? `${r.pet_name ? `${esc(pvBe(r.pet_name))}` : esc(r.case_number || "")}${r.destination_name ? ` → ${esc(shortDest(r.destination_name))}` : ""}`
      : esc(r.customer_name || "");
    const sub = r.kind === "case" ? [r.case_number, r.customer_name].filter(Boolean).map(esc).join(" · ") : esc(pvSourceShort(r) || "Khách mới");
    const acts = [
      canClaim ? `<button type="button" class="pvt-btn claim" data-claim="${esc(r.kind)}:${esc(r.id)}" title="${typeof pvIsAdmin === "function" && pvIsAdmin() ? "Giao lead này cho nhân viên" : "Nhận lead này"}" aria-label="${typeof pvIsAdmin === "function" && pvIsAdmin() ? "Giao" : "Nhận"} lead ${esc(r.customer_name || r.case_number || "")}">${ico("hand", 15)}<span>${typeof pvIsAdmin === "function" && pvIsAdmin() ? "Giao" : "Nhận"}</span></button>` : "",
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
  /* v1.93: phần "Khách mới chờ nhận" trong khối Cần làm ngay: chờ lâu nhất lên đầu, 5 dòng + Xem thêm. */
  function leadsPartHtml(rows, canClaim) {
    if (!rows.length) return "";
    const nCase = rows.filter((r) => r.kind === "case").length;
    const nCust = rows.length - nCase;
    const split = nCust && nCase ? ` <span class="pvt-split">(${nCust} khách mới, ${nCase} ca)</span>` : "";
    const shown = leadsOpen || rows.length <= LEADS_LIMIT ? rows : rows.slice(0, LEADS_LIMIT);
    const more = rows.length > LEADS_LIMIT
      ? `<div class="pvt-more"><button type="button" class="secondary small" data-leads-toggle="${leadsOpen ? "0" : "1"}">${leadsOpen ? "Thu gọn" : `Xem thêm (${rows.length - LEADS_LIMIT})`}</button></div>`
      : "";
    return nowPart("leads", "pvt-leads", `Khách mới chờ nhận${split}`, rows.length, `<ul class="pvt-list">${shown.map((r) => leadRow(r, canClaim)).join("")}</ul>${more}`);
  }
  function nowPart(key, cls, title, count, inner) {
    return `<div class="pvt-now-part ${cls}" data-block="${key}">
      <h4 class="pvt-now-h">${title} <span class="pvt-count">${count}</span></h4>
      ${inner}
    </div>`;
  }
  /* v1.97: Admin: khối "Chờ giao" riêng ở đầu (ca / khách chưa có người phụ trách, chờ lâu nhất trước, nút Giao). */
  function assignHtml(data) {
    const rows = data.leads || [];
    if (!rows.length) return "";
    const shown = leadsOpen || rows.length <= LEADS_LIMIT ? rows : rows.slice(0, LEADS_LIMIT);
    const more = rows.length > LEADS_LIMIT
      ? `<div class="pvt-more"><button type="button" class="secondary small" data-leads-toggle="${leadsOpen ? "0" : "1"}">${leadsOpen ? "Thu gọn" : `Xem thêm (${rows.length - LEADS_LIMIT})`}</button></div>`
      : "";
    return `<section class="pvt-block pvt-leads pvt-assign" data-block="assign" aria-labelledby="pvtH_assign">
      <h3 id="pvtH_assign">Chờ giao <span class="pvt-count">${rows.length}</span></h3>
      <ul class="pvt-list">${shown.map((r) => leadRow(r, data.can_claim)).join("")}</ul>${more}
    </section>`;
  }
  /* v1.93: một khối "Cần làm ngay" ở đầu Hôm nay: khách mới chờ nhận → quá hạn → đến hạn hôm nay.
     v1.97: khi trang có khối Chờ giao (Admin) thì khách mới nằm ở đó, không lặp ở đây. */
  function nowHtml(data, opts) {
    const t = data.today;
    const leads = opts && opts.skipLeads ? [] : (data.leads || []);
    const Ux2 = window.PvStaffUx2 || {};
    const total = Ux2.nowCount ? Ux2.nowCount({ leads, overdue: data.overdue, due_today: data.due_today }) : leads.length + data.overdue.length + data.due_today.length;
    if (!total) {
      return `<div class="pvt-empty" role="status" data-block="now"><span class="pvt-empty-big">🎉 Hết việc hôm nay rồi!</span><span class="muted small">${opts && opts.skipLeads ? "Không còn việc quá hạn hay đến hạn hôm nay." : "Không còn khách mới chờ nhận, việc quá hạn hay đến hạn hôm nay."}</span></div>`;
    }
    return `<section class="pvt-block pvt-now" data-block="now" aria-labelledby="pvtH_now">
      <h3 id="pvtH_now">Cần làm ngay <span class="pvt-count">${total}</span></h3>
      ${leadsPartHtml(leads, data.can_claim)}
      ${data.overdue.length ? nowPart("overdue", "pvt-over", "Quá hạn", data.overdue.length, itemsHtml(data.overdue, t, { limit: 5, expanded: overdueOpen })) : ""}
      ${data.due_today.length ? nowPart("today", "pvt-due", "Đến hạn hôm nay", data.due_today.length, itemsHtml(data.due_today, t)) : ""}
    </section>`;
  }


  /* ---------- v1.53: tổng quan ca + lịch trình ---------- */
  const PIPE = [
    ["tu_van", "Tư vấn", ["lead", "consult_quote"], "chat"],
    ["da_coc", "Đã cọc", ["deposit"], "wallet"],
    ["giay_to", "Giấy tờ", ["documents"], "file"],
    ["cho_bay", "Chờ bay", ["operation", "flight"], "plane"],
  ];
  function pipelineHtml(data) {
    const by = {};
    (data.pipeline || []).forEach((r) => { by[r.stage] = Number(r.n || 0); });
    const total = Object.values(by).reduce((a, b) => a + b, 0);
    const chips = PIPE.map(([k, lab, st, ic]) => {
      const n = st.reduce((a, x) => a + (by[x] || 0), 0);
      return `<button type="button" class="pvt-pipe-chip ${n ? "" : "is-zero"}" data-pipe="${k}" aria-label="${esc(lab)}: ${n} ca">${ico(ic, 15)}<span class="pvt-pipe-n">${n}</span><span class="pvt-pipe-l">${esc(lab)}</span></button>`;
    }).join("");
    return `<section class="pvt-pipe" aria-label="Tổng quan ca đang mở">
      <div class="pvt-pipe-head"><span>${data.scope === "team" ? "Ca đang mở của cả nhóm" : "Ca đang mở của tôi"}</span><b>${total}</b></div>
      <div class="pvt-pipe-row">${chips}</div>
    </section>`;
  }
  const DAY_NAMES = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
  function dayLabel(day, t) {
    const diff = Math.round((Date.parse(day + "T00:00:00Z") - Date.parse(t + "T00:00:00Z")) / 864e5);
    const dn = DAY_NAMES[new Date(day + "T00:00:00Z").getUTCDay()];
    return diff === 1 ? `Ngày mai · ${dn} ${dm(day)}` : `${dn} ${dm(day)} · còn ${diff} ngày`;
  }
  function agendaRow(it) {
    const isFlight = it.kind === "flight";
    if (isFlight) return flightRow(it); /* v1.89: chuyến bay = thẻ vé máy bay */
    const line = [it.pet_name ? pvBe(it.pet_name) : "", it.customer_name, it.case_number].filter(Boolean).map(esc).join(" · ");
    const icon = isFlight ? "plane" : (KIND_ICON[it.kind] || "file");
    const done = !isFlight && it.can_done
      ? `<button type="button" class="pvt-btn done is-icon" data-done="${esc(it.kind)}:${esc(it.id)}" title="Đánh dấu xong" aria-label="Xong: ${esc(it.title)}">${ico("check", 17)}<span class="sr-only">Xong</span></button>` : "";
    const openKey = isFlight ? `case:${esc(it.case_id)}:${esc(it.case_id)}:${esc(it.customer_id || "")}` : `${esc(it.kind)}:${esc(it.id)}:${esc(it.case_id || "")}:${esc(it.customer_id || "")}`;
    return `<li class="pvt-row pvt-ag-row ${isFlight ? "is-flight" : ""}" data-open="${openKey}">
      <button type="button" class="pvt-main" aria-label="Mở ${esc(it.title)}">
        <span class="pvt-ag-title">${ico(icon, 14)} <strong>${esc(it.title)}</strong></span>
        ${line ? `<span class="pvt-sub">${line}</span>` : ""}
      </button>
      ${done ? `<div class="pvt-acts">${done}</div>` : ""}
    </li>`;
  }
  /** Gom việc sắp tới + chuyến bay theo ngày. */
  function agendaParts(data, opts) {
    const t = data.today;
    const items = (data.upcoming || []).slice();
    ((opts && opts.skipFlights) ? [] : (data.flights || [])).forEach((f) => {
      const day = String(f.travel_date || "").slice(0, 10);
      if (day > t) items.push({ ...f, kind: "flight", id: f.case_id, due: day, title: `Bay${f.destination_name ? " → " + shortDest(f.destination_name) : ""}` });
    });
    // Mốc "Ngày bay" trùng với dòng chuyến bay của cùng ca thì bỏ.
    const flightKeys = new Set(items.filter((x) => x.kind === "flight").map((x) => `${x.case_id}|${String(x.due).slice(0, 10)}`));
    for (let i = items.length - 1; i >= 0; i--) {
      const x = items[i];
      if (x.kind === "milestone" && x.milestone_key === "flight" && flightKeys.has(`${x.case_id}|${String(x.due).slice(0, 10)}`)) items.splice(i, 1);
    }
    const byDay = new Map();
    items.sort((a, b) => String(a.due).localeCompare(String(b.due)) || (a.kind === "flight" ? -1 : 1));
    items.forEach((it) => { const k = String(it.due).slice(0, 10); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(it); });
    const days = [...byDay.entries()];
    if (!days.length) return { count: 0, inner: `<p class="pvt-none">Chưa có việc hay chuyến bay nào sắp tới.</p>` };
    const html = days.map(([day, list]) => `<li class="pvt-ag-day">
        <div class="pvt-ag-date ${list.some((x) => x.kind === "flight") ? "has-flight" : ""}">${esc(dayLabel(day, t))}${list.some((x) => x.kind === "flight") ? ` ${ico("plane", 13)}` : ""}</div>
        <ul class="pvt-list">${list.map(agendaRow).join("")}</ul>
      </li>`).join("");
    return { count: items.length, inner: `<ol class="pvt-ag">${html}</ol>` };
  }
  function agendaHtml(data, opts) {
    const title = (opts && opts.title) || "Lịch trình 14 ngày tới";
    const p = agendaParts(data, opts);
    return block("agenda", title, p.count, p.inner, "pvt-agenda");
  }
  /* v1.93: lịch sắp tới ở Hôm nay là khối gập, có số đếm trên tiêu đề. */
  function agendaFoldHtml(data, skipFlights) {
    const p = agendaParts(data, { skipFlights });
    return `<details class="pvt-kpi pvt-fold pvt-agenda" data-block="agenda" id="pvtAgenda" ${agendaOpen ? "open" : ""}>
      <summary>${ico("calendar", 15)} Sắp tới 14 ngày <span class="pvt-count">${p.count}</span>${skipFlights ? ` <span class="pvt-kpi-hint">(việc và mốc)</span>` : ""}</summary>
      <div class="pvt-fold-body">${p.inner}</div>
    </details>`;
  }

  /* ---------- màn hình ---------- */

  function headHtml(data) {
    const dayName = ["Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"][new Date(data.today + "T00:00:00Z").getUTCDay()];
    const team = data.scope === "team";
    const p = data.progress || {};
    const total = Number(p.total || 0);
    /* v1.93: tiến độ hôm nay là một dòng chữ nhỏ dưới ngày, không còn thanh riêng */
    const prog = total ? ` · <span class="pvt-prog">đã xong <strong>${Number(p.done || 0)}/${total}</strong> việc</span>` : "";
    return `<div class="pvt-head">
      <div><h2>${ico("sun", 20)} Hôm nay${team ? " · cả nhóm" : ""}</h2><p class="pvt-date">${dayName}, ${dm(data.today)}/${data.today.slice(0, 4)}${prog}</p></div>
      ${data.can_team ? `<div class="pvt-scope" role="group" aria-label="Phạm vi việc">
        <button type="button" class="${team ? "" : "is-on"}" data-scope="me" aria-pressed="${team ? "false" : "true"}">Của tôi</button>
        <button type="button" class="${team ? "is-on" : ""}" data-scope="team" aria-pressed="${team ? "true" : "false"}">Cả nhóm</button>
      </div>` : ""}
    </div>`;
  }
  function kpiHtml(data) {
    /* v1.93: giai đoạn của ca đang mở + chỉ số gộp vào một khối gập ở cuối Hôm nay */
    return `<details class="pvt-kpi" id="pvtKpi" data-block="overview" ${kpiOpen ? "open" : ""}>
      <summary>${ico("layout", 15)} Ca theo giai đoạn · Chỉ số</summary>
      ${data ? `<div class="pvt-fold-body">${pipelineHtml(data)}</div>` : ""}
      <div class="pvt-kpi-body" id="pvtKpiBody"><p class="muted small">Đang tải...</p></div>
    </details>`;
  }
  function kpiCards(x) {
    const open = (x.stage_counts || []).reduce((s, a) => s + Number(a.n || 0), 0);
    const owe = ((x.money && x.money.outstanding_balance) || []).find((m) => m.currency === "VND");
    return [
      ["Ca đang mở", open, "#cases"],
      ["Bay 14 ngày tới", (x.flights && x.flights.next_14_days) || 0, "#cases"],
      ["Chờ cọc", (x.deposits_pending && x.deposits_pending.count) || 0, "#cases"],
      typeof canSeeTickets === "function" && canSeeTickets() ? ["Phản ánh quá hạn", (x.tickets && x.tickets.overdue) || 0, "#tickets"] : null,
      ["Ca điều kiện đỏ", (x.compliance && x.compliance.counts && x.compliance.counts.red) || 0, "#cases"],
      owe && can("costs.view") ? ["Còn phải thu", typeof money === "function" ? money(owe.total, "VND") : owe.total, "#finance"] : null,
    ].filter(Boolean);
  }
  async function fillKpi() {
    const body = $("pvtKpiBody");
    if (!body || body.dataset.ready) return;
    try {
      const r = await api("/api/dashboard");
      const x = r.data || {};
      const cards = kpiCards(x);
      body.innerHTML = `<div class="pvt-kpi-grid">${cards.map(([k, v, h]) => `<a class="pvt-kpi-card" href="${h}"><span class="k">${esc(k)}</span><span class="v">${esc(String(v))}</span></a>`).join("")}</div>
        <a class="pvt-kpi-more" href="#dashboard">Mở Tổng quan đầy đủ ${ico("chevron-right", 14)}</a>`;
      body.dataset.ready = "1";
    } catch (err) {
      body.innerHTML = `<p class="muted small">Chưa tải được chỉ số: ${esc(err.message)}</p>`;
    }
  }


  /* ---------- v2.01: máy tính (màn rộng ≥ 1200px): số liệu trên cùng, 2 cột ---------- */
  const DESK_MQ = "(min-width: 1200px)";
  const isDesk = () => typeof window.matchMedia === "function" && window.matchMedia(DESK_MQ).matches;
  /* khối nằm ở cột phải; còn lại ở cột trái (việc phải làm). Khối gập "Ca theo giai đoạn · Chỉ số" thay bằng hàng số liệu trên cùng. */
  const DESK_SIDE = ["ops_flights", "week", "agenda", "stuck"];
  function deskSplit(order) {
    const side = DESK_SIDE.filter((k) => k === "week" || order.indexOf(k) >= 0);
    const main = order.filter((k) => k !== "overview" && DESK_SIDE.indexOf(k) < 0);
    return { main, side };
  }
  /* ô số liệu: có link thì bấm được (mở trang liên quan); ô "Cần làm ngay" là chính trang này nên không có link */
  function deskTile([k, v, h, cls]) {
    const inner = `<span class="k">${esc(k)}</span><span class="v">${esc(String(v))}</span>`;
    return h ? `<a class="pvt-dk-tile ${cls || ""}" href="${esc(h)}">${inner}</a>` : `<div class="pvt-dk-tile ${cls || ""}">${inner}</div>`;
  }
  function deskTopHtml(data, nowN) {
    return `<div class="pvt-dk-top" data-block="desk-top">
      <div class="pvt-dk-tiles" id="pvtDeskKpi">${deskTile(["Cần làm ngay", nowN, "", nowN ? "is-hot" : ""])}<span class="pvt-dk-load muted small">Đang tải số liệu…</span></div>
      ${pipelineHtml(data)}
    </div>`;
  }
  async function fillDeskKpi(nowN) {
    const box = $("pvtDeskKpi");
    if (!box) return;
    try {
      const x = (await api("/api/dashboard")).data || {};
      if (!box.isConnected) return;
      /* tổng ca đang mở đã ở thanh giai đoạn; ưu tiên chuyến bay, tiền, rồi việc trễ */
      const PREF = ["Bay 14 ngày tới", "Chờ cọc", "Còn phải thu", "Phản ánh quá hạn", "Ca điều kiện đỏ"];
      const tiles = kpiCards(x).filter((c) => PREF.includes(c[0])).sort((p1, p2) => PREF.indexOf(p1[0]) - PREF.indexOf(p2[0])).slice(0, 4);
      box.innerHTML = [["Cần làm ngay", nowN, "", nowN ? "is-hot" : ""]].concat(tiles).map(deskTile).join("");
    } catch {
      const l = box.querySelector(".pvt-dk-load"); if (l) l.remove();
    }
  }
  /* 7 ngày tới: mỗi ngày bao nhiêu việc, ngày nào có chuyến bay */
  function weekHtml(data) {
    const t = data.today;
    const days = [];
    for (let i = 0; i < 7; i++) days.push(addDaysIso(t, i));
    const n = new Map(days.map((d0) => [d0, { work: 0, fly: 0 }]));
    const first = n.get(t);
    if (first) first.work = (data.overdue || []).length + (data.due_today || []).length;
    (data.upcoming || []).forEach((it) => { const k = String(it.due || "").slice(0, 10); if (n.has(k) && k !== t) n.get(k).work += 1; });
    (data.flights || []).forEach((f) => { const k = String(f.travel_date || "").slice(0, 10); if (n.has(k)) n.get(k).fly += 1; });
    const cell = (d0, i) => {
      const v = n.get(d0);
      const dn = DAY_NAMES[new Date(d0 + "T00:00:00Z").getUTCDay()];
      const lab = [v.work ? `${v.work} việc` : "", v.fly ? `${v.fly} bay` : ""].filter(Boolean).join(" · ") || "—";
      return `<li class="pvt-wk-day${i === 0 ? " is-today" : ""}${v.fly ? " has-fly" : ""}" aria-label="${esc(`${dn} ${dm(d0)}: ${lab}`)}"><span class="d">${esc(i === 0 ? "Nay" : dn)}</span><b>${esc(d0.slice(8, 10))}</b><span class="n">${v.work ? `${v.work} việc` : ""}${v.fly ? `<em>${ico("plane", 11)} ${v.fly}</em>` : ""}</span></li>`;
    };
    return `<section class="pvt-block pvt-week" data-block="week" aria-labelledby="pvtH_week"><h3 id="pvtH_week">${ico("calendar", 15)} 7 ngày tới</h3><ol class="pvt-wk">${days.map(cell).join("")}</ol></section>`;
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
    agendaOpen = lsGet(AGENDA_KEY) === "1";
    kpiOpen = lsGet(KPI_KEY) === "1";
    /* v1.93: thứ tự khối theo vai trò (PvStaffUx2.todayOrder). Ca đứng, hàng chờ giấy tờ, chuyến bay
       của Vận hành là chỗ trống data-slot, v52-staff-ux.js điền vào. */
    const Ux2 = window.PvStaffUx2 || {};
    const role = data.role || "";
    const order = Ux2.todayOrder ? Ux2.todayOrder(role) : ["now", "stuck", "agenda", "overview"];
    const skipFlights = Ux2.agendaSkipsFlights ? Ux2.agendaSkipsFlights(role) : false;
    const part = (k) => {
      if (k === "now") return nowHtml(data, { skipLeads: order.indexOf("assign") >= 0 });
      if (k === "assign") return assignHtml(data);
      if (k === "agenda") return agendaFoldHtml(data, skipFlights);
      if (k === "overview") return kpiHtml(data);
      return `<div class="pvt-slot" data-slot="${esc(k)}"></div>`;
    };
    const desk = isDesk();
    const nowN = (data.leads || []).length + (data.overdue || []).length + (data.due_today || []).length;
    if (desk) {
      /* v2.01: máy tính: hàng số liệu trên cùng; trái: việc phải làm; phải: 7 ngày tới, sắp tới, ca đứng */
      const sp = deskSplit(order);
      const dpart = (k) => (k === "agenda" ? agendaHtml(data, { skipFlights, title: "Sắp tới 14 ngày" }) : k === "week" ? weekHtml(data) : part(k));
      el.innerHTML = `<div class="pvt-wrap is-desk">
        ${headHtml(data)}
        ${deskTopHtml(data, nowN)}
        <div class="pvt-desk">
          <div class="pvt-col-main">${sp.main.map(dpart).join("")}</div>
          <div class="pvt-col-side">${sp.side.map(dpart).join("")}</div>
        </div>
      </div>`;
    } else {
      el.innerHTML = `<div class="pvt-wrap">
        ${headHtml(data)}
        ${order.map(part).join("")}
      </div>`;
    }
    lastDesk = desk;
    bindRows(el, () => renderToday().catch(showError));
    bindPipe(el, data);
    el.querySelectorAll("[data-scope]").forEach((b) => b.addEventListener("click", () => {
      const scope = b.dataset.scope === "team" ? "team" : "me";
      lsSet(TEAM_KEY, scope);
      const fromWork = /(?:\?|&)from=work(?:&|$)/.test(location.hash || "");
      const next = `#today?scope=${scope}${fromWork ? "&from=work" : ""}`;
      if ((location.hash || "") !== next) {
        try { history.replaceState(null, "", next); } catch { location.hash = next; }
      }
      renderToday().catch(showError);
    }));
    el.querySelectorAll("[data-over-toggle]").forEach((b) => b.addEventListener("click", () => {
      overdueOpen = b.dataset.overToggle === "1";
      renderToday().catch(showError);
    }));
    el.querySelectorAll("[data-leads-toggle]").forEach((b) => b.addEventListener("click", () => {
      leadsOpen = b.dataset.leadsToggle === "1";
      renderToday().catch(showError);
    }));
    const kpi = $("pvtKpi");
    if (kpi) {
      kpi.addEventListener("toggle", () => { kpiOpen = kpi.open; lsSet(KPI_KEY, kpi.open ? "1" : "0"); if (kpi.open) fillKpi(); });
      if (kpi.open) fillKpi();
    }
    const ag = $("pvtAgenda");
    if (ag) ag.addEventListener("toggle", () => { agendaOpen = ag.open; lsSet(AGENDA_KEY, ag.open ? "1" : "0"); });
    if (desk) fillDeskKpi(nowN);
    watchDesk();
  }
  /* đổi cỡ cửa sổ qua mốc 1200px khi đang ở Hôm nay thì vẽ lại theo bố cục mới */
  function watchDesk() {
    if (deskWatched || typeof window.matchMedia !== "function") return;
    deskWatched = true;
    const mq = window.matchMedia(DESK_MQ);
    const on = () => {
      const el = $("view-today");
      if (!el || !el.querySelector(".pvt-wrap") || el.offsetParent === null || mq.matches === lastDesk) return;
      renderToday().catch(showError);
    };
    if (mq.addEventListener) mq.addEventListener("change", on); else if (mq.addListener) mq.addListener(on);
  }

  function bindPipe(root, data) {
    root.querySelectorAll("[data-pipe]").forEach((b) => b.addEventListener("click", () => {
      if (typeof pvCasesFilter === "function") {
        ["dest", "docs", "flight", "due", "kind", "unclaimed", "archived", "hidden"].forEach((k) => pvCasesFilter(k, ""));
        pvCasesFilter("sales", data.scope === "team" ? "" : "me");
        pvCasesFilter("tab", b.dataset.pipe);
      }
      location.hash = "#cases";
    }));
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
        /* v1.90: gợi ý bước tiếp theo của ca */
        const row = b.closest(".pvt-row");
        const caseId = row && (row.dataset.open || "").split(":")[2];
        if (caseId && typeof pvAfterDone === "function") pvAfterDone({ caseId, title: (row.querySelector(".pvt-title") || {}).textContent || "" });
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
        if (typeof pvIsAdmin === "function" && pvIsAdmin()) { /* v1.61: Admin giao lead cho nhân viên */
          b.disabled = false;
          await (kind === "case" ? pvGiveCase(id) : pvGiveCustomer(id));
        } else {
          await post("/api/today/claim", kind === "case" ? { case_id: id } : { customer_id: id });
          toast("Đã nhận lead");
        }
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

  /* ---------- Khách mới chờ nhận trên tab Khách ---------- */
  async function paintCustomerLeads() {
    const view = $("view-customers");
    if (!view || !staff()) return;
    let host = $("pvtCustLeads");
    try {
      const r = await api("/api/today");
      const d = r.data;
      setLeadCount(d.counts.leads);
      /* v1.65: lead chờ nhận chỉ nằm ở Hôm nay (huy hiệu số trên tab Hôm nay), tab Khách không lặp lại */
      if (host) host.remove();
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
  /* v1.53: điện thoại không xem Gantt (quá hẹp): mục Sơ đồ Gantt mở "Lịch trình 30 ngày" dạng danh sách theo ngày. */
  const isPhone = () => window.matchMedia && window.matchMedia("(max-width: 767px)").matches;
  async function renderAgendaPage() {
    const el = $("view-gantt");
    if (!el) return;
    if (typeof clearHeadTools === "function") clearHeadTools();
    el.innerHTML = `<div class="pvt-wrap"><p class="muted">Đang tải...</p></div>`;
    const res = await api(`/api/today?horizon=30${wantTeam() ? "&scope=team" : ""}`);
    const data = res.data;
    el.innerHTML = `<div class="pvt-wrap">
      <div class="pvt-head"><div><h2>${ico("calendar", 20)} Lịch trình</h2><p class="pvt-date">30 ngày tới${data.scope === "team" ? " · cả nhóm" : ""}. Sơ đồ Gantt đầy đủ xem trên máy tính.</p></div></div>
      ${agendaHtml(data, { title: "Việc và chuyến bay 30 ngày tới" })}
    </div>`;
    bindRows(el, () => renderAgendaPage().catch(showError));
  }
  function wrapGantt() {
    const orig = VIEWS.gantt;
    if (typeof orig !== "function" || orig._pvAgenda) return;
    const w = function () { return isPhone() && staff() ? renderAgendaPage() : orig.apply(this, arguments); };
    w._pvAgenda = true;
    VIEWS.gantt = w;
  }
  try {
    const g = MORE_ITEMS.find((x) => x[0] === "gantt");
    if (g && isPhone()) g[1] = "Lịch trình";
  } catch { /* */ }
  VIEWS.today = () => renderToday();
  wrapCustomersView();
  wrapGantt();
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
    wrapGantt();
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
      ["off", "Tắt", "Ca mới không tự giao cho ai. Ca nằm trong Khách mới chờ nhận, ai nhận trước thì làm. Ca có chọn người phụ trách lúc tạo vẫn giao cho người đó."],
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
