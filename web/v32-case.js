/* Petvisa CRM v1.42: trang chi tiết ca theo kiểu trang khách (một cột, tiêu đề mục nhẹ, nút icon, ẩn mục trống).
   Chỉ sắp xếp lại DOM sau khi openCase và các lớp bọc cũ đã dựng xong: không đổi dữ liệu, không đổi logic.
   Các nút và id cũ được giữ nguyên (di chuyển node, không tạo lại), nên mọi lớp bọc khác vẫn tìm thấy chúng. */
(function () {
  const STORE = "petvisa-case-acc-v2";
  const CHEV = '<svg class="pv-acc-chev" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  /* Thứ tự mục: tiến độ + mốc ngày quan trọng, bé, giấy tờ, chuyến bay/vé, tiền, phản ánh; cuối trang: link ba mẹ, phụ trách, lịch sử, tệp. */
  const ORDER = [
    ["ms", "Mốc thời gian"],
    ["info", "Bé và thông tin ca"],
    ["docs", "Giấy tờ"],
    ["flight", "Chuyến bay và vé"],
    ["money", "Báo giá và thanh toán"],
    ["tickets", "Phản ánh"],
    ["portal", "Link cho ba mẹ"],
    ["team", "Phụ trách"],
    ["history", "Lịch sử"],
    ["files", "Tệp và link"],
  ];
  const TITLE = Object.fromEntries(ORDER);

  const RULES = [
    [/^Lịch sử (báo giá|giai đoạn)/, "history"],
    [/^(Báo giá và thanh toán|Báo giá và hợp đồng|Thu chi của ca)/, "money"],
    [/^Mốc thời gian/, "ms"],
    [/^(Checklist giấy tờ|Điều kiện nhập cảnh|Hồ sơ gốc đang ở đâu)/, "docs"],
    [/^(Tài liệu OneDrive|Tệp và link|Tài liệu đã tải)/, "files"],
    [/^(Chặng bay|Hộ chiếu ba mẹ)/, "flight"],
    [/^(Link tra cứu|Khảo sát)/, "portal"],
    [/^Phản ánh/, "tickets"],
  ];
  const DEF = { info: "info", money: "money", docs: "docs", ms: "ms", notes: "portal" };

  const $id = (x) => document.getElementById(x);
  const norm = (s) => String(s || "").replace(/\s+/g, " ").trim();
  function plainTitle(h) {
    const c = h.cloneNode(true);
    c.querySelectorAll("button, svg, .small, .chip, .muted").forEach((x) => x.remove());
    return norm(c.textContent);
  }
  function e(s) { return typeof esc === "function" ? esc(s) : String(s == null ? "" : s); }
  function icon(name, size) { return typeof ico === "function" ? ico(name, size || 18) : ""; }

  /* ---------- trạng thái mở/đóng ---------- */
  function uid() { return (state.me && (state.me.id || state.me.email)) || "anon"; }
  function defaults(stage) {
    const docsStage = ["documents", "operation", "flight"].includes(String(stage || ""));
    return { ms: true, info: true, docs: docsStage, flight: docsStage, money: !docsStage, tickets: false, portal: false, team: false, history: false, files: false };
  }
  function loadOpen(stage) {
    const fb = defaults(stage);
    try {
      const raw = JSON.parse(localStorage.getItem(STORE + ":" + uid()) || "null");
      if (raw && typeof raw === "object") Object.keys(fb).forEach((k) => { if (typeof raw[k] === "boolean") fb[k] = raw[k]; });
    } catch { /* */ }
    return fb;
  }
  function saveOpen(body) {
    const o = {};
    body.querySelectorAll(":scope > .pvk-sec[data-acc]").forEach((s) => { o[s.dataset.acc] = s.classList.contains("is-open"); });
    try {
      const raw = JSON.parse(localStorage.getItem(STORE + ":" + uid()) || "null") || {};
      localStorage.setItem(STORE + ":" + uid(), JSON.stringify({ ...raw, ...o }));
    } catch { /* */ }
  }

  /* ---------- tóm tắt ngắn bên phải tiêu đề mục ---------- */
  function ckCount(c) {
    const hid = (i) => Number(i.species_hidden) === 1 || Number(i.rule_hidden) === 1 || Number(i.kind_hidden) === 1;
    const items = (c.checklist || []).filter((i) => Number(i.pet_hidden) !== 1 && !hid(i));
    const done = items.filter((i) => ["verified", "not_applicable"].includes(i.status)).length;
    return items.length ? `${done}/${items.length}` : "";
  }
  function summary(key, c) {
    try {
      if (key === "info") return petsOf(c).map((p) => p.name).filter(Boolean).join(", ");
      if (key === "docs") return ckCount(c);
      if (key === "flight") return (c.flight_segments || []).length ? `${c.flight_segments.length} chặng` : "";
      if (key === "money") return c.quote_amount != null && "quote_amount" in c && typeof money === "function" ? "Còn " + money(c.remaining_balance, "VND") : "";
      if (key === "tickets") return (c.tickets || []).length ? String(c.tickets.length) : "";
      if (key === "files") return (c.attachments || []).length ? `${c.attachments.length} tệp` : "";
      if (key === "history") return (c.history || []).length ? String((c.history || []).length) : "";
      if (key === "ms") {
        const ms = c.milestones || [];
        const today = typeof todayVN === "function" ? todayVN() : "";
        const late = ms.filter((m) => {
          const st = typeof milestoneStatusCode === "function" ? milestoneStatusCode(m, today) : "";
          return st === "late" || st === "overdue";
        }).length;
        const next = ms.filter((m) => !m.actual_date && m.planned_date).sort((a, b) => String(a.planned_date).localeCompare(String(b.planned_date)))[0];
        const nx = next ? `${next.label} · ${typeof d === "function" ? d(next.planned_date) : next.planned_date}` : "";
        return [late ? `${late} mốc trễ` : "", nx].filter(Boolean).join(" · ");
      }
    } catch { /* */ }
    return "";
  }

  function petsOf(c) {
    return Array.isArray(c.case_pets) && c.case_pets.length ? c.case_pets : (c.pet_id ? [{ pet_id: c.pet_id, name: c.pet_name, role: "primary" }] : []);
  }

  /* ---------- thẻ trên header: điểm đến, PETC/AVIH/CARGO, TICKET, giai đoạn ---------- */
  function modesOf(c) {
    const out = [];
    const add = (m) => { const k = String(m || "").trim().toLowerCase(); if (["petc", "avih", "cargo"].includes(k) && !out.includes(k)) out.push(k); };
    (c.case_pets || []).forEach((p) => { if (!p.removed_at) add(p.travel_mode); });
    add(c.pet_travel_mode);
    return out;
  }
  function hasTicket(c) {
    if (norm(c.owner_ticket_ref) || c.ticket_issued_at) return true;
    return (c.flight_segments || []).some((s) => ["issued", "changed"].includes(String(s.owner_ticket_status || "")) || norm(s.owner_eticket));
  }
  function destOf(c) {
    const lab = norm(c.destination_name);
    if (lab) return lab.split(" (")[0].trim() || lab;
    return norm(c.destination_country_code);
  }
  function tagsHtml(c) {
    const t = [];
    const dest = destOf(c);
    if (dest) t.push(chip(dest, "info"));
    modesOf(c).forEach((m) => t.push(chip(m.toUpperCase(), "")));
    if (hasTicket(c)) t.push(chip("Có vé", "ok"));
    if (c.stage) t.push(stageChip(c.stage));
    if (c.is_cancelled) t.push(chip("Đã hủy", "danger"));
    return t.join("");
  }

  /* ---------- icon hóa nút (giữ id, giữ handler, thêm title + aria-label) ---------- */
  function iconize(el, name, label) {
    if (!el || el.dataset.pvkIco) return el;
    el.dataset.pvkIco = "1";
    el.innerHTML = icon(name, 18);
    el.title = label;
    el.setAttribute("aria-label", label);
    el.classList.add("crm-icon-btn", "pvc-ico-btn");
    return el;
  }
  function iconizeAll(root) {
    const by = (sel, name, label) => root.querySelectorAll(sel).forEach((b) => iconize(b, name, label));
    by("#btnAddCaseNote", "note", "Thêm ghi chú");
    by("#btnArchive", "inbox", "Ẩn ca");
    by("#btnHideOverdue", "trash", "Xoá ca");
    by("#btnRoute", "pencil", "Sửa tuyến bay");
    by("#btnCasePet", "swap", "Đổi bé hoặc gắn bé có sẵn vào ca này");
    by("#btnTracking", "pencil", "Sửa báo giá / cọc");
    by("#btnSegAdd", "plus", "Thêm chặng bay");
    by("#btnCaseTicket", "plus", "Tạo phản ánh");
    by("#btnMsAdd", "plus", "Thêm mốc");
    by("[data-msdel]", "trash", "Xóa mốc");
    root.querySelectorAll("#pvcpAdd, .pvcp-add-btn").forEach((b) => iconize(b, "plus", "Thêm bé phụ"));
    root.querySelectorAll("[data-segedit]").forEach((b) => iconize(b, "pencil", "Sửa chặng bay"));
    root.querySelectorAll(".pvk-sec .pva-head svg, .pvk-sec .pva-head strong").forEach((x) => x.classList.add("pvk-dup"));
    root.querySelectorAll("a[data-docview]").forEach((a) => iconize(a, "eye", "Xem tệp"));
    root.querySelectorAll("a[data-docdl]").forEach((a) => iconize(a, "download", "Tải tệp"));
  }

  /* ---------- gom node cũ thành các nhóm ---------- */
  function buildGroups(acc) {
    const groups = [];
    const special = { main: [], staffRow: [], source: null };
    acc.querySelectorAll(":scope > .pv-acc-sec").forEach((sec) => {
      const def = DEF[sec.dataset.acc] || "portal";
      const ob = sec.querySelector(":scope > .pv-acc-body");
      if (!ob) return;
      let cur = null;
      [...ob.childNodes].forEach((n) => {
        if (n.nodeType !== 1) return;
        if (n.matches("#pvCaseSum")) { special.main.push(n); return; }
        if (n.matches(".pv-case-owners, .pv-ap-note")) { special.main.push(n); return; }
        if (n.matches(".pv-case-internal")) { special.source = n; return; }
        if (n.matches(".pv-case-staff")) { special.staffRow.push(n); return; }
        if (n.matches(".pvcp-wrap, .pv-ops-box")) { groups.push({ key: "info", title: "", nodes: [n], kind: n.className }); cur = null; return; }
        if (n.matches(".pva-box")) { groups.push({ key: "team", title: "", nodes: [n], kind: "team" }); cur = null; return; }
        if (n.matches(".pv-acc-petblock")) {
          const h4 = n.querySelector(":scope > h4");
          const t = norm(h4 && h4.textContent);
          groups.push({ key: /^Chi phí phụ/.test(t) ? "money" : "docs", title: t, nodes: [n], pet: true });
          cur = null;
          return;
        }
        if (n.matches("h3")) {
          const title = plainTitle(n);
          const rule = RULES.find((r) => r[0].test(title));
          cur = { key: rule ? rule[1] : def, title, nodes: [n], h3: n };
          groups.push(cur);
          return;
        }
        if (cur) { cur.nodes.push(n); return; }
        groups.push({ key: def, title: "", nodes: [n] });
        cur = groups[groups.length - 1];
      });
    });
    return { groups, special };
  }

  const hasInput = (el) => Boolean(el.matches("input, select, textarea, form") || el.querySelector("input, select, textarea, form"));
  function isBlank(g) {
    if (g.pet || g.kind) return false;
    return g.nodes.every((n) => n.tagName === "H3" || n.matches(".empty, .row-actions, form, .att-forms, p.small.muted, .ms-legend, .disclaimer"));
  }

  /* Nhóm thêm mục (form, ô nhập): ẩn sau một nút + có nhãn, mở ra khi bấm. */
  function addRow(targets, label, before) {
    const list = targets.filter(Boolean);
    if (!list.length) return null;
    const row = document.createElement("div");
    row.className = "pvk-addrow";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "crm-icon-btn pvc-ico-btn pvk-add";
    btn.title = label;
    btn.setAttribute("aria-label", label);
    btn.setAttribute("aria-expanded", "false");
    btn.innerHTML = icon("plus", 18);
    const lab = document.createElement("span");
    lab.className = "pvk-addlab";
    lab.textContent = label;
    row.append(btn, lab);
    list.forEach((t) => { t.hidden = true; t.classList.add("pvk-more"); });
    const flip = () => {
      const on = list[0].hidden;
      list.forEach((t) => { t.hidden = !on; });
      btn.setAttribute("aria-expanded", on ? "true" : "false");
      btn.classList.toggle("is-on", on);
    };
    btn.addEventListener("click", flip);
    lab.addEventListener("click", flip);
    (before || list[0]).parentNode.insertBefore(row, before || list[0]);
    return row;
  }

  const ADD_LABEL = { ms: "Thêm mốc", files: "Thêm tệp hoặc link", money: "Thêm chi phí phụ", docs: "Thêm tài liệu", flight: "Thêm", tickets: "Thêm", info: "Thêm", portal: "Thêm" };

  function collapseForms(nodesHolder, key) {
    /* nodesHolder: phần tử chứa hoặc node trực tiếp */
    const forms = [];
    nodesHolder.forEach((n) => {
      if (n.matches && n.matches("form, .att-forms")) forms.push(n);
      else if (n.matches && n.matches(".row-actions") && hasInput(n)) forms.push(n);
      else if (n.querySelectorAll) n.querySelectorAll(":scope form, :scope .att-forms").forEach((f) => { if (!f.closest(".att-forms") || f.matches(".att-forms")) forms.push(f); });
    });
    if (forms.length) {
      /* Mỗi chi phí phụ / mỗi nhóm có một nút + riêng; tệp gồm hai form dùng chung một nút. */
      const byParent = new Map();
      forms.forEach((f) => { const p = f.parentNode; byParent.set(p, (byParent.get(p) || []).concat(f)); });
      byParent.forEach((list) => addRow(list, key === "money" ? "Thêm chi phí phụ" : (ADD_LABEL[key] || "Thêm")));
    }
  }

  function renderGroup(g, key, sectionTitle, onlyGroup) {
    const frag = document.createDocumentFragment();
    if (isBlank(g)) {
      /* Nhóm trống: một dòng mỏng gồm tên mục và thao tác thêm. */
      const slim = document.createElement("div");
      slim.className = "pvk-slim";
      const t = document.createElement("span");
      t.className = "pvk-slim-t";
      t.textContent = g.title || sectionTitle;
      slim.appendChild(t);
      const holder = document.createElement("div");
      holder.className = "pvk-slim-acts";
      slim.appendChild(holder);
      const inputs = [];
      g.nodes.forEach((n) => {
        if (n.matches(".row-actions") && !hasInput(n)) { [...n.children].forEach((b) => holder.appendChild(b)); }
        else if (n.matches("form, .att-forms") || (n.matches(".row-actions") && hasInput(n))) { inputs.push(n); }
      });
      if (!holder.children.length && !inputs.length) return { frag, blank: true, nothing: true };
      frag.appendChild(slim);
      inputs.forEach((n) => frag.appendChild(n));
      if (inputs.length) {
        const label = key === "ms" ? "Thêm mốc" : key === "files" ? "Thêm tệp hoặc link" : (ADD_LABEL[key] || "Thêm");
        addRow(inputs, label, inputs[0]);
        const row = frag.querySelector(".pvk-addrow");
        if (row) { const b = row.querySelector(".pvk-add"); holder.appendChild(b); row.remove(); /* nút + nằm trên dòng mỏng */
          const lab = row.querySelector(".pvk-addlab"); if (lab) lab.remove(); }
      }
      return { frag, blank: true };
    }
    collapseForms(g.nodes, key);
    g.nodes.forEach((n) => frag.appendChild(n));
    if (g.h3) {
      const dup = onlyGroup || norm(g.title).toLowerCase().startsWith(norm(sectionTitle).toLowerCase()) || norm(sectionTitle).toLowerCase().startsWith(norm(g.title).toLowerCase());
      g.h3.classList.add(dup ? "pvk-dup" : "pvk-sub");
    }
    return { frag, blank: false };
  }

  /* ---------- dựng lại ---------- */
  function mainInfo(c, special) {
    const old = special.main.find((n) => n.id === "pvCaseSum");
    const wrap = document.createElement("div");
    wrap.id = "pvCaseSum";
    wrap.className = "pv-case-sum pvk-main";
    const rows = [];
    const row = (k, vHtml, node) => { const r = document.createElement("div"); r.className = "pvc-row"; r.innerHTML = `<dt>${e(k)}</dt><dd></dd>`; const dd = r.querySelector("dd"); if (vHtml) dd.innerHTML = vHtml; (node || []).forEach((n) => dd.appendChild(n)); rows.push(r); return r; };

    const who = old && old.querySelector(".pv-case-who");
    const custA = who && who.querySelector("a[data-customer]");
    const petAs = who ? [...who.querySelectorAll("a[data-pet]")] : [];
    const dots = who ? [...who.querySelectorAll(".pv-case-dot")].filter((x) => /và/.test(x.textContent)) : [];
    const plus = who && who.querySelector("#pvcpAdd");
    const swap = who && who.querySelector("#btnCasePet");
    if (custA) row("Ba mẹ", "", [custA]);
    if (petAs.length) {
      const nodes = [];
      petAs.forEach((a, i) => { if (i && dots[i - 1]) nodes.push(dots[i - 1]); nodes.push(a); });
      const r = row("Bé", "", nodes);
      const dd = r.querySelector("dd");
      dd.classList.add("pv-case-who");
      [plus, swap].filter(Boolean).forEach((b) => dd.appendChild(b));
    }
    const pkg = norm((L.service || {})[c.service_type] || c.service_type);
    if (pkg) row("Dịch vụ", e(pkg));
    let date = c.travel_date && typeof d === "function" ? norm(d(c.travel_date)) : "";
    if (/^[—-]$/.test(date)) date = "";
    const modeLab = norm((L.travelMode || {})[c.pet_travel_mode]);
    if (date || (modeLab && c.pet_travel_mode && c.pet_travel_mode !== "tbd")) row("Ngày bay", e([date, c.pet_travel_mode && c.pet_travel_mode !== "tbd" ? modeLab : ""].filter(Boolean).join(" · "))
      + (typeof pvCountdown === "function" ? " " + pvCountdown(c.travel_date, { done: c.current_stage === "complete" || Number(c.is_cancelled || 0) === 1 }) : ""));
    const routeNode = old && old.querySelector(".pv-case-route");
    const routeBtn = routeNode && routeNode.querySelector("#btnRoute");
    if (routeNode) {
      const rt = norm([...routeNode.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(" "));
      const emptyRoute = /^Chưa chọn/.test(rt) || !rt;
      if (emptyRoute && routeBtn) {
        iconize(routeBtn, "plus", "Chọn sân bay");
        const r = row("Tuyến bay", "", [routeBtn]);
        r.querySelector("dd").insertAdjacentHTML("beforeend", ' <span class="muted pvk-hint">Chọn sân bay</span>');
      } else if (!emptyRoute) {
        row("Tuyến bay", e(rt) + " ", routeBtn ? [routeBtn] : []);
      }
    }
    const src = special.source && special.source.querySelector("span:not(.k)");
    if (src && norm(src.textContent)) row("Nguồn form", e(norm(src.textContent)));
    const owners = special.main.find((n) => n.matches(".pv-case-owners"));
    if (owners) { const t = norm(owners.textContent).replace(/^(Ba mẹ của bé|Ba mẹ khác):\s*/, ""); if (t) row("Ba mẹ khác", e(t)); }
    const dl = document.createElement("dl");
    dl.className = "pvc-dl";
    rows.forEach((r) => dl.appendChild(r));
    wrap.appendChild(dl);
    const note = special.main.find((n) => n.matches(".pv-ap-note"));
    if (note) wrap.appendChild(note);
    return wrap;
  }

  function restructure(c) {
    const body = $id("drawerBody");
    const drawer = $id("drawer");
    if (!body || !drawer || !c) return;
    if (body.querySelector(":scope > #pvkHead")) return;
    const acc = body.querySelector(":scope > .pv-acc");
    if (!acc) return; /* vai trò đối tác: giữ nguyên bản cũ */
    const y = body.scrollTop;
    const prefix = body.querySelector(":scope > .pv-acc-prefix");
    const { groups, special } = buildGroups(acc);

    /* nút thao tác trên header: ghi chú, ẩn, xoá */
    const note = body.querySelector("#btnAddCaseNote");
    const hide = body.querySelector("#btnHideOverdue");
    const arch = body.querySelector("#btnArchive");
    const oldBars = [...body.querySelectorAll(":scope > .row-actions, .pv-case-staff, .pv-hide-row")];
    const acts = document.createElement("div");
    acts.className = "pvc-acts pvk-acts";
    const btns = document.createElement("div");
    btns.className = "pvc-act-btns";
    [note, arch, hide].filter(Boolean).forEach((b) => btns.appendChild(b));
    if (btns.children.length) acts.appendChild(btns);
    iconizeAll(btns);

    const names = petsOf(c).map((p) => p.name).filter(Boolean);
    const head = document.createElement("header");
    head.id = "pvkHead";
    head.className = "pvc-head pvk-head";
    head.innerHTML = `<div class="pvc-head-main"><div class="pvc-name-row"><div id="pvcJump" class="pvc-jump-slot"></div><h3 class="pvc-name">${e(c.case_number)}${names.length ? ` <span class="pvk-pets">· ${e(names.join(" và "))}</span>` : ""}</h3></div><div class="pvc-badges">${tagsHtml(c)}</div></div>`;
    const nameRow = head.querySelector(".pvc-name-row");
    if (acts.children.length && nameRow) nameRow.appendChild(acts);

    /* banner (đã ẩn, lưu trữ) nằm trên cùng */
    const banners = [...body.querySelectorAll(":scope > .hid-banner, :scope > .arch-banner, .pv-acc-prefix > .arch-banner, .pv-acc-prefix > .hid-banner")];

    const main = mainInfo(c, special);

    /* các mục */
    const buckets = {};
    ORDER.forEach(([k]) => { buckets[k] = []; });
    groups.forEach((g) => { (buckets[g.key] || buckets.portal).push(g); });
    const open = loadOpen(c.stage);
    const sections = [];
    ORDER.forEach(([key, title]) => {
      const list = buckets[key];
      if (!list.length) return;
      const rendered = list.map((g) => renderGroup(g, key, title, list.length === 1)).filter((r) => !r.nothing);
      if (!rendered.length) return;
      const allBlank = rendered.every((r) => r.blank);
      if (allBlank) {
        /* cả mục trống: chỉ còn các dòng mỏng, không dựng khung mục */
        const wrap = document.createElement("div");
        wrap.className = "pvk-slimsec";
        wrap.dataset.acc = key;
        rendered.forEach((r) => wrap.appendChild(r.frag));
        sections.push(wrap);
        return;
      }
      const sec = document.createElement("section");
      sec.className = "pvc-sec pv-acc-sec pvk-sec" + (open[key] ? " is-open" : "");
      sec.dataset.acc = key;
      sec.id = key === "docs" ? "pvkDocs" : "pvk-" + key;
      const hd = document.createElement("button");
      hd.type = "button";
      hd.className = "pv-acc-head pvc-sec-head";
      hd.setAttribute("aria-expanded", open[key] ? "true" : "false");
      hd.setAttribute("aria-controls", "pv-acc-body-" + key);
      const sum = summary(key, c);
      hd.innerHTML = `<span class="pv-acc-title">${e(title)}</span><span class="pv-acc-sum">${e(sum)}</span>${CHEV}`;
      const pane = document.createElement("div");
      pane.className = "pv-acc-body";
      pane.id = "pv-acc-body-" + key;
      rendered.forEach((r) => pane.appendChild(r.frag));
      sec.append(hd, pane);
      hd.addEventListener("click", () => {
        const on = !sec.classList.contains("is-open");
        sec.classList.toggle("is-open", on);
        hd.setAttribute("aria-expanded", on ? "true" : "false");
        saveOpen(body);
      });
      sections.push(sec);
    });

    /* ghép */
    const kids = [];
    banners.forEach((b) => kids.push(b));
    kids.push(head, main);
    if (prefix) {
      const lab = document.createElement("div");
      lab.className = "pvc-sec-head pvk-lab";
      lab.innerHTML = "<span>Tiến độ</span>";
      kids.push(lab, prefix);
    }
    sections.forEach((s) => kids.push(s));
    oldBars.forEach((n) => { if (n.parentNode) n.remove(); });
    /* v20 chỉ dựng accordion khi chưa có .pv-acc: để một khối rỗng làm dấu để nó không dựng lại. */
    const marker = document.createElement("div");
    marker.className = "pv-acc pvk-marker";
    marker.hidden = true;
    kids.push(marker);
    body.replaceChildren(...kids);
    iconizeAll(body);

    /* tab bé khi chỉ có một bé là thừa */
    body.querySelectorAll(".pvcp-tabs").forEach((tabs) => {
      if (tabs.querySelectorAll("[role=tab]").length < 2) tabs.classList.add("pvk-one");
    });
    /* ẩn dòng thông tin bé trống */
    body.querySelectorAll(".pvcp-info > .k").forEach((k) => {
      const v = k.nextElementSibling;
      if (v && /^(—|-|Chưa có[^·]*|Chưa chọn|Chưa rõ)$/i.test(norm(v.textContent))) { k.classList.add("pvk-empty"); v.classList.add("pvk-empty"); }
    });
    drawer.classList.add("is-case");
    body.scrollTop = y;
  }

  /* Nút "Thêm ghi chú" do lớp bọc ngoài cùng (v17-ui) tạo sau khi mình dựng xong, và v29 kéo nút Xoá vào cùng thanh.
     Theo dõi thân drawer và gom các nút đó về header. */
  function adopt() {
    const body = $id("drawerBody");
    if (!body) return;
    const head = body.querySelector(":scope > #pvkHead");
    if (!head) return;
    const bars = [...body.querySelectorAll(":scope > .row-actions")].filter((b) => b.querySelector("#btnAddCaseNote, #btnHideOverdue, #btnArchive"));
    if (!bars.length) return;
    let acts = head.querySelector(".pvk-acts");
    if (!acts) {
      acts = document.createElement("div");
      acts.className = "pvc-acts pvk-acts";
      const nameRow = head.querySelector(".pvc-name-row");
      (nameRow || head).appendChild(acts);
    }
    let btns = acts.querySelector(".pvc-act-btns");
    if (!btns) { btns = document.createElement("div"); btns.className = "pvc-act-btns"; acts.appendChild(btns); }
    bars.forEach((bar) => {
      [...bar.children].forEach((b) => {
        if (b.id && btns.querySelector("#" + b.id)) return;
        if (b.id === "btnAddCaseNote") btns.insertBefore(b, btns.firstChild); else btns.appendChild(b);
      });
      bar.remove();
    });
    iconizeAll(btns);
  }
  function watch() {
    const body = $id("drawerBody");
    if (!body || body._pvkMo) return;
    body._pvkMo = true;
    new MutationObserver(() => { try { adopt(); } catch (err) { console.warn("pvk", err); } }).observe(body, { childList: true });
  }

  function hook() {
    watch();
    const orig = window.openCase;
    if (typeof orig !== "function" || orig._pvk) return;
    const w = async function (id) {
      const body = $id("drawerBody");
      const drawer = $id("drawer");
      const keep = !!(body && drawer && drawer.classList.contains("open") && state.currentCase && state.currentCase.id === id);
      const y = keep ? body.scrollTop : null;
      const wantCk = state.scrollToChecklist;
      const r = await orig.apply(this, arguments);
      try {
        if (state.currentCase && state.currentCase.id === id) restructure(state.currentCase);
      } catch (err) { console.warn("pvk", err); }
      const b2 = $id("drawerBody");
      const sec = b2 && b2.querySelector("#pvkDocs");
      if (wantCk && sec) {
        sec.classList.add("is-open");
        const h = sec.querySelector(".pv-acc-head");
        if (h) h.setAttribute("aria-expanded", "true");
        sec.scrollIntoView({ behavior: "smooth", block: "start" });
      } else if (keep && y != null && b2) b2.scrollTop = y;
      return r;
    };
    Object.keys(orig).forEach((k) => { w[k] = orig[k]; });
    w._pvk = true;
    window.openCase = w;
  }
  /* Dùng chung cho các trang chi tiết khác (v33-detail.js). */
  window.PvkUI = { iconize, iconizeAll, addRow, collapseForms, renderGroup, CHEV, norm, e, icon };
  hook();
})();
