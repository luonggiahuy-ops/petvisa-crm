/* Petvisa CRM v1.43: trang chi tiết Bé, Phản ánh và Việc theo kiểu trang khách / trang ca.
   Chỉ sắp xếp lại DOM sau khi hàm mở cũ dựng xong (di chuyển node, không tạo lại), nên mọi nút và handler cũ vẫn chạy. */
(function () {
  const U = window.PvkUI;
  if (!U) return;
  const { iconize, collapseForms, renderGroup, CHEV, norm, e, icon } = U;
  const $id = (x) => document.getElementById(x);
  const STORE = "petvisa-detail-acc-v1";
  const EMPTYV = /^(—|-|Chưa có[^·]*|Chưa chọn)$/i;

  function uid() { return (state.me && (state.me.id || state.me.email)) || "anon"; }
  function loadOpen(kind, defs) {
    const o = { ...defs };
    try {
      const raw = JSON.parse(localStorage.getItem(`${STORE}:${kind}:${uid()}`) || "null");
      if (raw && typeof raw === "object") Object.keys(o).forEach((k) => { if (typeof raw[k] === "boolean") o[k] = raw[k]; });
    } catch { /* */ }
    return o;
  }
  function saveOpen(kind, body) {
    const o = {};
    body.querySelectorAll(":scope > .pvk-sec[data-acc]").forEach((s) => { o[s.dataset.acc] = s.classList.contains("is-open"); });
    try { localStorage.setItem(`${STORE}:${kind}:${uid()}`, JSON.stringify({ ...JSON.parse(localStorage.getItem(`${STORE}:${kind}:${uid()}`) || "{}"), ...o })); } catch { /* */ }
  }

  function makeHead(titleHtml, tagsHtml, actNodes) {
    const head = document.createElement("header");
    head.id = "pvkHead";
    head.className = "pvc-head pvk-head";
    head.innerHTML = `<div class="pvc-head-main"><div class="pvc-name-row"><div id="pvcJump" class="pvc-jump-slot"></div><h3 class="pvc-name">${titleHtml}</h3></div>${tagsHtml ? `<div class="pvc-badges">${tagsHtml}</div>` : ""}</div>`;
    const real = (actNodes || []).filter(Boolean);
    if (real.length) {
      const acts = document.createElement("div");
      acts.className = "pvc-acts pvk-acts";
      const btns = document.createElement("div");
      btns.className = "pvc-act-btns";
      real.forEach((b) => btns.appendChild(b));
      acts.appendChild(btns);
      head.querySelector(".pvc-name-row").appendChild(acts);
    }
    return head;
  }

  function mainFromKv(kv, skipKeys, extraRows) {
    const wrap = document.createElement("div");
    wrap.className = "pv-case-sum pvk-main";
    const dl = document.createElement("dl");
    dl.className = "pvc-dl";
    const add = (k, nodes) => {
      const r = document.createElement("div");
      r.className = "pvc-row";
      r.innerHTML = `<dt>${e(k)}</dt><dd></dd>`;
      const dd = r.querySelector("dd");
      nodes.forEach((n) => dd.appendChild(n));
      dl.appendChild(r);
    };
    if (kv) {
      [...kv.children].forEach((k) => {
        if (!k.classList.contains("k")) return;
        const v = k.nextElementSibling;
        if (!v) return;
        const key = norm(k.textContent);
        if ((skipKeys || []).includes(key)) return;
        const text = norm(v.textContent).replace(/\s*\(cấy[^)]*\)\s*$/, "");
        if (!text || EMPTYV.test(text)) return;
        add(key, [...v.childNodes]);
      });
    }
    (extraRows || []).forEach(([k, nodes]) => add(k, nodes));
    wrap.appendChild(dl);
    return dl.children.length ? wrap : null;
  }

  function section(kind, key, title, sum, frags, open, body) {
    const sec = document.createElement("section");
    sec.className = "pvc-sec pv-acc-sec pvk-sec" + (open ? " is-open" : "");
    sec.dataset.acc = key;
    sec.id = `pvk-${kind}-${key}`;
    const hd = document.createElement("button");
    hd.type = "button";
    hd.className = "pv-acc-head pvc-sec-head";
    hd.setAttribute("aria-expanded", open ? "true" : "false");
    hd.innerHTML = `<span class="pv-acc-title">${e(title)}</span><span class="pv-acc-sum">${e(sum || "")}</span>${CHEV}`;
    const pane = document.createElement("div");
    pane.className = "pv-acc-body";
    frags.forEach((f) => pane.appendChild(f));
    sec.append(hd, pane);
    hd.addEventListener("click", () => {
      const on = !sec.classList.contains("is-open");
      sec.classList.toggle("is-open", on);
      hd.setAttribute("aria-expanded", on ? "true" : "false");
      saveOpen(kind, $id("drawerBody"));
    });
    return sec;
  }

  /* chia các node thô thành nhóm theo h3 */
  function groupByH3(nodes, rules) {
    const groups = [];
    let cur = null;
    nodes.forEach((n) => {
      if (n.matches("h3")) {
        const title = norm((() => { const c = n.cloneNode(true); c.querySelectorAll("button,svg,.small,.chip,.muted").forEach((x) => x.remove()); return c.textContent; })());
        const r = rules.find((x) => x[0].test(title));
        cur = { key: r ? r[1] : "other", title, nodes: [n], h3: n };
        groups.push(cur);
      } else if (cur) cur.nodes.push(n);
      else groups.push({ key: "head", title: "", nodes: [n] });
    });
    return groups;
  }

  /* ---------------- Bé ---------------- */
  function restructurePet(p) {
    const body = $id("drawerBody");
    const drawer = $id("drawer");
    if (!body || !drawer || !p || body.querySelector(":scope > #pvkHead")) return;
    if (!body.querySelector(":scope > .row-actions #btnEditPet, :scope > .row-actions #btnAddOwner, :scope > .card .kv")) return;
    const y = body.scrollTop;
    const nodes = [...body.children].filter((n) => !n.matches(".pv-jump"));
    const bar = nodes.find((n) => n.matches(".row-actions") && n.querySelector("#btnEditPet, #btnAddOwner, #btnPetTicket"));
    const card = nodes.find((n) => n.matches(".card") && n.querySelector(".kv"));
    const rest = nodes.filter((n) => n !== bar && n !== card);

    const edit = body.querySelector("#btnEditPet");
    const owner = body.querySelector("#btnAddOwner");
    const tick = body.querySelector("#btnPetTicket");
    iconize(edit, "pencil", "Sửa thông tin bé");
    iconize(owner, "user-plus", "Thêm ba mẹ");
    iconize(tick, "chat", "Tạo phản ánh cho bé");

    const sp = norm((L.species || {})[p.species] || p.species);
    const tags = [];
    if (sp || p.breed) tags.push(chip([sp, norm(p.breed)].filter(Boolean).join(" · "), "info"));
    if (p.sex && (L.sex || {})[p.sex]) tags.push(chip(L.sex[p.sex], ""));
    const live = (p.cases || []).find((c) => c.stage && c.stage !== "complete");
    if (live) {
      const dest = norm(live.destination_name).split(" (")[0];
      if (dest) tags.push(chip(dest, "info"));
      tags.push(stageChip(live.stage));
    }
    const head = makeHead(`${e(pvBe(p.name))}`, tags.join(""), [edit, owner, tick]);
    const main = mainFromKv(card && card.querySelector(".kv"), ["Loài / giống", "Giới tính"]);

    const groups = groupByH3(rest, [[/^Ba mẹ của bé/, "owners"], [/^Các ca của bé/, "cases"], [/^Phản ánh/, "tickets"], [/^Tệp và link/, "files"]]);
    const by = { owners: [], cases: [], tickets: [], files: [], other: [] };
    groups.forEach((g) => (by[g.key] || by.other).push(g));

    /* chủ của bé: bảng -> danh sách gọn */
    by.owners.forEach((g) => {
      const tbl = g.nodes.find((n) => n.matches("table"));
      if (!tbl) return;
      const list = document.createElement("div");
      list.className = "pvc-list pvk-owners";
      tbl.querySelectorAll("tbody tr").forEach((tr) => {
        const tds = tr.children;
        const item = document.createElement("div");
        item.className = "pvk-owner";
        const main1 = document.createElement("div");
        main1.className = "pvk-owner-main";
        const line = document.createElement("div");
        line.className = "pvk-owner-name";
        [...tds[0].childNodes].forEach((n) => line.appendChild(n));
        line.append(" ");
        [...tds[1].childNodes].forEach((n) => line.appendChild(n));
        main1.appendChild(line);
        const contact = norm(tds[2].textContent);
        if (contact) { const c = document.createElement("div"); c.className = "small muted"; c.textContent = contact; main1.appendChild(c); }
        const acts = document.createElement("div");
        acts.className = "pvk-owner-acts";
        [...tds[3].children].forEach((b) => acts.appendChild(b));
        acts.querySelectorAll("[data-unlink]").forEach((b) => iconize(b, "x", "Gỡ khỏi danh sách ba mẹ của bé"));
        item.append(main1, acts);
        list.appendChild(item);
      });
      g.nodes = [g.h3, list];
    });

    const open = loadOpen("pet", { owners: true, cases: true, tickets: true, files: false });
    const sum = {
      owners: (p.owners || []).length > 1 ? `${p.owners.length} chủ` : "",
      cases: (p.cases || []).length ? `${p.cases.length} ca` : "",
      tickets: (p.tickets || []).length ? `${p.tickets.length}` : "",
      files: (p.attachments || []).length ? `${p.attachments.length} tệp` : "",
    };
    const titles = { owners: "Ba mẹ của bé", cases: "Các ca của bé", tickets: "Phản ánh", files: "Tệp và link của bé" };
    const kids = [head];
    if (main) kids.push(main);
    ["owners", "cases", "tickets", "files"].forEach((k) => {
      const list = by[k];
      if (!list.length) return;
      const rendered = list.map((g) => renderGroup(g, k, titles[k], true)).filter((r) => !r.nothing);
      if (!rendered.length) return;
      if (rendered.every((r) => r.blank)) {
        const w = document.createElement("div");
        w.className = "pvk-slimsec";
        w.dataset.acc = k;
        rendered.forEach((r) => w.appendChild(r.frag));
        kids.push(w);
        return;
      }
      kids.push(section("pet", k, titles[k], sum[k], rendered.map((r) => r.frag), open[k]));
    });
    by.other.forEach((g) => g.nodes.forEach((n) => kids.push(n)));
    const marker = document.createElement("div");
    marker.hidden = true;
    marker.className = "pvk-marker";
    kids.push(marker);
    body.replaceChildren(...kids);
    drawer.classList.add("is-case", "is-detail");
    body.scrollTop = y;
  }

  /* Nút Tạo việc trên hàng tiêu đề: cùng quyền và cùng hộp thoại với "Thêm việc". */
  function canAddTicketTodo() {
    if (typeof isPartner === "function" && isPartner()) return false;
    return true;
  }
  function ticketTodoBtn(ticketId) {
    const b = document.createElement("button");
    b.type = "button";
    b.id = "btnTicketAddTodo";
    b.className = "secondary small";
    iconize(b, "checklist", "Tạo việc");
    b.addEventListener("click", () => {
      const ex = document.querySelector("[data-add-ticket-todo]");
      if (ex) ex.click();
      else if (typeof window.openTodoForm === "function") window.openTodoForm({ ticket_id: ticketId });
    });
    return b;
  }

  /* ---------------- Phản ánh ---------------- */
  function restructureTicket(t) {
    const body = $id("drawerBody");
    const drawer = $id("drawer");
    if (!body || !drawer || !t || body.querySelector(":scope > #pvkHead")) return;
    const nodes = [...body.children].filter((n) => !n.matches(".pv-jump"));
    const chipBar = nodes.find((n) => n.matches(".row-actions") && n.querySelector(".chip"));
    const kvs = nodes.filter((n) => n.matches(".kv"));
    if (!chipBar || !kvs.length) return;
    const y = body.scrollTop;
    const form = nodes.find((n) => n.id === "fTicketEdit");
    const todoBox = nodes.find((n) => n.matches("[data-ticket-todos], section.pv-todo-box"));
    const cform = nodes.find((n) => n.id === "fComment");
    const rest = nodes.filter((n) => ![chipBar, form, todoBox, cform, ...kvs].includes(n));

    const tags = [...chipBar.querySelectorAll(".chip")].map((c) => c.outerHTML).join("");
    const acts = [];
    if (canAddTicketTodo()) acts.push(ticketTodoBtn(t.id));
    const head = makeHead(`${e(t.ticket_number)} <span class="pvk-pets">· ${e(t.title)}</span>`, tags, acts);
    const extra = [];
    kvs.slice(1).forEach((kv) => {
      [...kv.children].forEach((k) => {
        if (!k.classList.contains("k")) return;
        const v = k.nextElementSibling;
        if (v && norm(v.textContent) && !EMPTYV.test(norm(v.textContent))) extra.push([norm(k.textContent), [...v.childNodes]]);
      });
    });
    const main = mainFromKv(kvs[0], [], extra);

    const open = loadOpen("ticket", { edit: true, comments: true });
    const kids = [head];
    if (main) kids.push(main);
    if (form) {
      const frag = document.createDocumentFragment();
      frag.appendChild(form);
      kids.push(section("ticket", "edit", "Xử lý", "", [frag], open.edit));
    }
    if (todoBox) kids.push(todoBox);
    const talk = rest.filter((n) => n.matches("h3, ul.comments"));
    const others = rest.filter((n) => !talk.includes(n));
    if (talk.length || cform) {
      const frag = document.createDocumentFragment();
      talk.forEach((n) => { if (n.matches("h3")) n.classList.add("pvk-dup"); frag.appendChild(n); });
      if (cform) frag.appendChild(cform);
      const cnt = (t.comments || []).length;
      kids.push(section("ticket", "comments", "Trao đổi", cnt ? String(cnt) : "", [frag], open.comments));
    }
    others.forEach((n) => kids.push(n));
    const marker = document.createElement("div");
    marker.hidden = true;
    marker.className = "pvk-marker";
    kids.push(marker);
    body.replaceChildren(...kids);
    drawer.classList.add("is-case", "is-detail");
    body.scrollTop = y;
  }

  /* ---------------- Việc (hộp thoại) ---------------- */
  function restyleTodo(root) {
    if (!root || root.dataset.pvk) return;
    root.dataset.pvk = "1";
    root.classList.add("pvk-todo");
    const kv = root.querySelector(":scope > .kv");
    const para = root.querySelector(":scope > p");
    const bar = root.querySelector(":scope > .row-actions");
    const vals = {};
    const rows = [];
    if (kv) [...kv.children].forEach((k) => {
      if (!k.classList.contains("k")) return;
      const v = k.nextElementSibling;
      if (v) rows.push([norm(k.textContent), v]);
    });
    const get = (k) => (rows.find((r) => r[0] === k) || [])[1];
    const status = norm((get("Trạng thái") || {}).textContent);
    const due = norm((get("Hạn") || {}).textContent);
    const who = norm((get("Người làm") || {}).textContent);
    const tags = [];
    tags.push(chip(status || "Đang làm", /xong/i.test(status) ? "ok" : "info"));
    if (due && due !== "—") {
      const m = due.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
      const iso = m ? `${m[3]}-${m[2]}-${m[1]}` : "";
      const late = iso && typeof todayVN === "function" && iso < todayVN() && !/xong/i.test(status);
      tags.push(chip(late ? `Quá hạn ${due}` : `Hạn ${due}`, late ? "danger" : ""));
    }
    if (!who || /^Chưa giao$/i.test(who)) tags.push(chip("Chưa giao", "warn"));
    const badges = document.createElement("div");
    badges.className = "pvc-badges pvk-todo-tags";
    badges.innerHTML = tags.join("");

    const kids = [badges];
    const main = document.createElement("div");
    main.className = "pv-case-sum pvk-main";
    const dl = document.createElement("dl");
    dl.className = "pvc-dl";
    const add = (target, k, node) => {
      const r = document.createElement("div");
      r.className = "pvc-row";
      r.innerHTML = `<dt>${e(k)}</dt><dd></dd>`;
      [...node.childNodes].forEach((n) => r.querySelector("dd").appendChild(n));
      target.appendChild(r);
    };
    if (who && !/^Chưa giao$/i.test(who) && get("Người làm")) add(dl, "Người làm", get("Người làm"));
    if (due && due !== "—" && get("Hạn")) add(dl, "Hạn", get("Hạn"));
    if (dl.children.length) { main.appendChild(dl); kids.push(main); }

    const note = para && norm(para.textContent) && !/^Không có ghi chú\.?$/i.test(norm(para.textContent)) ? para : null;
    if (note) {
      const s = document.createElement("div");
      s.className = "pvk-todo-sec";
      s.innerHTML = '<div class="pvc-sec-head pvk-lab"><span>Ghi chú</span></div>';
      note.classList.add("pvc-notes");
      s.appendChild(note);
      kids.push(s);
    }
    const links = rows.filter((r) => ["Ba mẹ", "Ca", "Phản ánh"].includes(r[0]));
    if (links.length) {
      const s = document.createElement("div");
      s.className = "pvk-todo-sec";
      s.innerHTML = '<div class="pvc-sec-head pvk-lab"><span>Liên quan</span></div>';
      const ldl = document.createElement("dl");
      ldl.className = "pvc-dl";
      links.forEach(([k, v]) => add(ldl, k, v));
      const lw = document.createElement("div");
      lw.className = "pv-case-sum pvk-main";
      lw.appendChild(ldl);
      s.appendChild(lw);
      kids.push(s);
    }
    if (bar) kids.push(bar);
    root.replaceChildren(...kids);
  }

  /* ---------------- gắn vào hàm mở ---------------- */
  function wrapOpener(name, stateKey, fn) {
    const orig = window[name];
    if (typeof orig !== "function" || orig._pvk33) return;
    const w = async function (id) {
      const body = $id("drawerBody");
      const drawer = $id("drawer");
      const keep = !!(body && drawer && drawer.classList.contains("open") && state[stateKey] && state[stateKey].id === id);
      const y = keep ? body.scrollTop : null;
      const r = await orig.apply(this, arguments);
      try { if (state[stateKey] && state[stateKey].id === id) fn(state[stateKey]); } catch (err) { console.warn("pvk33", err); }
      const b2 = $id("drawerBody");
      if (keep && y != null && b2) b2.scrollTop = y;
      return r;
    };
    Object.keys(orig).forEach((k) => { w[k] = orig[k]; });
    w._pvk33 = true;
    window[name] = w;
  }

  function watchModal() {
    const mb = $id("modalBody");
    if (!mb || mb._pvkMo) return;
    mb._pvkMo = true;
    new MutationObserver(() => {
      const d = mb.querySelector(".pv-todo-detail");
      if (d && !d.dataset.pvk) { try { restyleTodo(d); } catch (err) { console.warn("pvk33", err); } }
    }).observe(mb, { childList: true });
  }

  wrapOpener("openPet", "currentPet", restructurePet);
  wrapOpener("openTicket", "currentTicket", restructureTicket);
  watchModal();
})();
