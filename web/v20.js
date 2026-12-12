/* Petvisa CRM v1.21 Đợt 4: accordion chi tiết ca (thứ tự cố định, nhớ mở/đóng + vị trí cuộn)
   và bấm ô ngày trên Lịch để mở form tạo lịch hẹn với ngày đã điền. */
(function () {
  const Lgc = typeof PvAccLogic !== "undefined" ? PvAccLogic : null;
  if (!Lgc) return;

  const CHEV = '<svg class="pv-acc-chev" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function userId() {
    return (state.me && (state.me.id || state.me.email)) || "anon";
  }
  function loadState(stage) {
    const fb = Lgc.defaults(stage);
    try {
      const raw = JSON.parse(localStorage.getItem(Lgc.storageKey(userId())) || "null");
      return Lgc.normalizeState(raw, fb);
    } catch { return fb; }
  }
  function saveState(open) {
    try { localStorage.setItem(Lgc.storageKey(userId()), JSON.stringify(Lgc.normalizeState(open, Lgc.defaults("")))); } catch { /* */ }
  }

  function ckCounts(c, petId) {
    const isHid = (i) => Number(i.species_hidden) === 1 || Number(i.rule_hidden) === 1 || Number(i.kind_hidden) === 1;
    let items = (c.checklist || []).filter((i) => Number(i.pet_hidden) !== 1);
    if (petId) items = items.filter((i) => (i.pet_id || c.pet_id) === petId);
    const shown = items.filter((i) => !isHid(i));
    const done = shown.filter((i) => ["verified", "not_applicable"].includes(i.status)).length;
    return { done: done, total: shown.length };
  }

  function summary(key, c) {
    if (key === "info") {
      const pets = (c.case_pets || []).map((p) => p.name).filter(Boolean);
      const names = pets.length ? pets.join(", ") : (c.pet_name || "");
      const stage = (L.stage && L.stage[c.stage]) || c.stage || "";
      const when = c.travel_date && typeof d === "function" ? d(c.travel_date) : (c.travel_date || "");
      const miss = !c.owner_sales_id && !c.owner_document_id && !c.owner_operation_id ? "Chưa giao" : "";
      return [names ? "bé " + names : "", stage, when, miss].filter(Boolean).join(" · ");
    }
    if (key === "money") {
      const hasQ = c.quote_amount != null && "quote_amount" in c;
      let s = hasQ && typeof money === "function"
        ? ("Còn " + money(c.remaining_balance, "VND"))
        : (hasQ ? String(c.remaining_balance ?? "") : "Chưa báo giá");
      if (c.quote_amount == null && hasQ) s = "Chưa báo giá";
      const tot = c.pet_extra_costs && c.pet_extra_costs.total;
      if (tot && tot.count) {
        const rem = typeof money === "function" ? money(tot.remaining, "VND") : tot.remaining;
        s += ` · phụ ${tot.count} khoản, còn ${rem}`;
      }
      return s;
    }
    if (key === "docs") {
      const pets = c.case_pets || [];
      if (pets.length) {
        const parts = pets.map((p) => {
          const x = ckCounts(c, p.pet_id);
          return x.total ? `${p.name} ${x.done}/${x.total}` : "";
        }).filter(Boolean);
        if (parts.length) return parts.join(" · ");
      }
      const x = ckCounts(c, null);
      return x.total ? `${x.done}/${x.total} giấy tờ` : "Giấy tờ, tệp ca";
    }
    if (key === "ms") {
      const ms = c.milestones || [];
      const today = typeof todayVN === "function" ? todayVN() : "";
      const lateN = ms.filter((m) => {
        const st = (typeof milestoneStatusCode === "function") ? milestoneStatusCode(m, today) : "";
        return st === "late" || st === "overdue";
      }).length;
      const next = ms.filter((m) => !m.actual_date && m.planned_date)
        .sort((a, b) => String(a.planned_date).localeCompare(String(b.planned_date)))[0];
      const nextLab = next ? `Tới: ${next.label}${typeof d === "function" ? " · " + d(next.planned_date) : ""}` : "";
      if (lateN) return `${lateN} mốc trễ` + (nextLab ? " · " + nextLab : "");
      if (nextLab) return nextLab;
      return ms.length ? `${ms.length} mốc` : "Chưa có mốc";
    }
    const parts = [];
    if ((c.flight_segments || []).length) parts.push((c.flight_segments.length) + " chặng bay");
    if ((c.tickets || []).length) parts.push((c.tickets.length) + " phản ánh");
    if ((c.portal_tokens || []).some((t) => !t.revoked_at)) parts.push("có link tra cứu");
    return parts.join(" · ") || "Ghi chú, lịch sử, link tra cứu";
  }

  function petLabel(c, pane) {
    const id = pane && pane.dataset.pet;
    const p = (c.case_pets || []).find((x) => x.pet_id === id);
    if (!p) return "Bé";
    return (p.role === "secondary" ? "Bé phụ" : "Bé chính") + " · " + (p.name || "");
  }

  function extractPetBlocks(body, c) {
    const docs = [];
    const money = [];
    body.querySelectorAll(".pvcp-pane").forEach((pane) => {
      const lab = petLabel(c, pane);
      const ckH = [...pane.querySelectorAll("h3")].find((h) => /Checklist giấy tờ/.test(h.textContent || ""));
      if (ckH) {
        const wrap = document.createElement("div");
        wrap.className = "pv-acc-petblock";
        wrap.dataset.pet = pane.dataset.pet || "";
        const h4 = document.createElement("h4");
        h4.textContent = lab;
        wrap.appendChild(h4);
        let n = ckH;
        while (n && !(n.classList && n.classList.contains("pvcp-costs"))) {
          const next = n.nextSibling;
          wrap.appendChild(n);
          n = next;
        }
        docs.push(wrap);
      }
      const costs = pane.querySelector(".pvcp-costs");
      if (costs) {
        const wrap = document.createElement("div");
        wrap.className = "pv-acc-petblock";
        wrap.dataset.pet = pane.dataset.pet || "";
        const h4 = document.createElement("h4");
        h4.textContent = "Chi phí phụ · " + lab;
        wrap.appendChild(h4);
        wrap.appendChild(costs);
        money.push(wrap);
      }
    });
    return { docs: docs, money: money };
  }

  function classNameBucket(el) {
    if (!el || el.nodeType !== 1) return null;
    if (el.classList.contains("arch-banner") || el.classList.contains("pvn-box") || el.classList.contains("pv-stagebar") || el.id === "pvStageBar") return "prefix";
    if (el.classList.contains("pva-box") || el.classList.contains("pv-ops-box") || el.classList.contains("pvcp-wrap") || el.classList.contains("pv-case-sum") || el.classList.contains("pv-case-staff") || el.classList.contains("pv-case-internal")) return "info";
    if (el.classList.contains("pv-ap-note") || el.classList.contains("pv-case-owners")) return "info";
    if (el.id === "uploadForm") return "docs";
    if (el.tagName === "H3") return Lgc.headingBucket(el.textContent);
    if (el.querySelector && el.querySelector("#pvStageBar, #nextStage, #doTransition, #btnCasePet, #btnArchive, #btnAddCaseNote")) return "info";
    if (el.classList.contains("kv")) {
      const keys = [...el.querySelectorAll(".k")].map((k) => (k.textContent || "").trim());
      if (keys.some((k) => k === "Ngày bay" || k === "Tuyến bay" || k === "Phụ trách")) return "info";
    }
    if (el.tagName === "P" && el.querySelector && el.querySelector("a[data-customer], a[data-pet], #btnCasePet")) return "info";
    return null;
  }


  function infoRank(el) {
    if (!el || el.nodeType !== 1) return 50;
    if (el.classList.contains("pv-case-sum") || el.id === "pvCaseSum") return 10;
    if (el.classList.contains("pv-ap-note")) return 12;
    if (el.classList.contains("pv-case-owners") || (el.tagName === "P" && /Ba mẹ của bé|Ba mẹ khác/.test(el.textContent || ""))) return 13;
    if (el.tagName === "P" && el.querySelector && el.querySelector("a[data-customer], a[data-pet]")) return 10;
    if (el.classList && el.classList.contains("chip")) return 14;
    if (el.classList.contains("pvcp-wrap")) return 20;
    if (el.classList.contains("pv-ops-box")) return 70;
    if (el.classList.contains("pva-box")) return 80;
    if (el.classList.contains("pv-case-internal") || el.classList.contains("pv-case-staff") || (el.querySelector && el.querySelector("#btnArchive"))) return 90;
    return 40;
  }

  function collect(body, c) {
    const extracted = extractPetBlocks(body, c);
    const prefix = [];
    const buckets = { info: [], money: [], docs: [], ms: [], notes: [] };
    let cur = "info";
    [...body.childNodes].forEach((node) => {
      if (node.nodeType === 3 && !String(node.textContent || "").trim()) return;
      const b = classNameBucket(node);
      if (b === "prefix") { prefix.push(node); return; }
      if (b) cur = b;
      buckets[cur].push(node);
    });
    buckets.money = buckets.money.concat(extracted.money);
    buckets.docs = extracted.docs.concat(buckets.docs);
    return { prefix: prefix, buckets: buckets };
  }

  function bindScrollJump(el) {
    if (!el || el._pvAccJump) return;
    el._pvAccJump = true;
    const orig = el.scrollIntoView.bind(el);
    el.scrollIntoView = function (opts) {
      const sec = el.closest(".pv-acc-sec");
      if (sec && sec.dataset.acc) setOpen(sec.dataset.acc, true);
      orig(opts);
    };
  }

  function currentOpen(body) {
    const open = {};
    Lgc.KEYS.forEach((k) => {
      const sec = body.querySelector(`.pv-acc-sec[data-acc="${k}"]`);
      open[k] = !!(sec && sec.classList.contains("is-open"));
    });
    return open;
  }

  function setOpen(key, on) {
    const body = $("drawerBody");
    if (!body) return;
    const sec = body.querySelector(`.pv-acc-sec[data-acc="${key}"]`);
    if (!sec) return;
    sec.classList.toggle("is-open", on);
    const btn = sec.querySelector(".pv-acc-head");
    if (btn) btn.setAttribute("aria-expanded", on ? "true" : "false");
    saveState(currentOpen(body));
  }

  function enhance(c) {
    const body = $("drawerBody");
    if (!body || !c || (typeof isPartner === "function" && isPartner())) return;
    if (body.querySelector(".pv-acc")) return;
    const marker = body.querySelector("#pvStageBar, #nextStage, #doTransition, .pvcp-wrap, .pva-box, .pv-ops-box")
      || [...body.querySelectorAll("h3")].find((h) => /Mốc thời gian|Báo giá và thanh toán|Checklist giấy tờ/.test(h.textContent || ""));
    if (!marker) return;

    const { prefix, buckets } = collect(body, c);
    buckets.info.sort((a, b) => infoRank(a) - infoRank(b));
    const open = loadState(c.stage);
    const root = document.createElement("div");
    root.className = "pv-acc";
    const pref = document.createElement("div");
    pref.className = "pv-acc-prefix";
    prefix.forEach((n) => pref.appendChild(n));

    Lgc.KEYS.forEach((key) => {
      const nodes = buckets[key];
      if (!nodes.length) return;
      const sec = document.createElement("section");
      sec.className = "pv-acc-sec" + (open[key] ? " is-open" : "");
      sec.dataset.acc = key;
      if (key === "docs") sec.id = "caseChecklist";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pv-acc-head";
      btn.setAttribute("aria-expanded", open[key] ? "true" : "false");
      btn.setAttribute("aria-controls", "pv-acc-body-" + key);
      btn.innerHTML = `<span class="pv-acc-title">${Lgc.TITLES[key]}</span><span class="pv-acc-sum">${esc(summary(key, c))}</span>${CHEV}`;
      const pane = document.createElement("div");
      pane.className = "pv-acc-body";
      pane.id = "pv-acc-body-" + key;
      nodes.forEach((n) => pane.appendChild(n));
      sec.appendChild(btn);
      sec.appendChild(pane);
      btn.addEventListener("click", () => setOpen(key, !sec.classList.contains("is-open")));
      root.appendChild(sec);
    });

    body.innerHTML = "";
    if (pref.childNodes.length) body.appendChild(pref);
    body.appendChild(root);

    const ck = $("caseChecklist") || [...body.querySelectorAll("h3")].find((h) => /Checklist giấy tờ/.test(h.textContent || ""));
    const ms = [...body.querySelectorAll("h3")].find((h) => /Mốc thời gian/.test(h.textContent || ""));
    bindScrollJump(ck);
    bindScrollJump(ms);
    body.querySelectorAll("h3").forEach(bindScrollJump);
  }

  function hookOpenCase() {
    const orig = window.openCase;
    if (typeof orig !== "function" || orig._pvAcc) return;
    const w = async function (id) {
      const body = $("drawerBody");
      const drawer = $("drawer");
      const keep = !!(body && drawer && drawer.classList.contains("open") && state.currentCase && state.currentCase.id === id);
      const y = keep ? body.scrollTop : null;
      const jumpCk = state.scrollToChecklist;
      const r = await orig.apply(this, arguments);
      try {
        if (state.currentCase && state.currentCase.id === id) enhance(state.currentCase);
      } catch (err) { console.warn("pv-acc", err); }
      const b2 = $("drawerBody");
      if (jumpCk) {
        setOpen("docs", true);
        const h = $("caseChecklist") || (b2 && [...b2.querySelectorAll("h3")].find((n) => /Checklist giấy tờ/.test(n.textContent || "")));
        if (h && h.scrollIntoView) h.scrollIntoView({ behavior: "smooth", block: "start" });
      } else if (keep && y != null && b2) {
        b2.scrollTop = y;
      }
      return r;
    };
    Object.keys(orig).forEach((k) => { w[k] = orig[k]; });
    w._pvAcc = true;
    window.openCase = w;
  }

  function hookMilestonesJump() {
    if (typeof mwScrollTo !== "function" || mwScrollTo._pvAcc) return;
    const orig = mwScrollTo;
    window.mwScrollTo = function (re) {
      const s = String(re);
      if (/Mốc thời gian/.test(s)) setOpen("ms", true);
      if (/Checklist/.test(s)) setOpen("docs", true);
      return orig.apply(this, arguments);
    };
    window.mwScrollTo._pvAcc = true;
  }

  /* ---------- Lịch: bấm ô ngày mở form, điền sẵn ngày ---------- */
  function bindCalDays(root) {
    const el = root || $("view-calendar");
    if (!el) return;
    el.querySelectorAll(".cal .day[data-cal-date]").forEach((day) => {
      if (day.dataset.pvCalBound) return;
      day.dataset.pvCalBound = "1";
      const iso = day.dataset.calDate;
      if (typeof canWrite === "function" && canWrite()) {
        day.title = "Bấm để thêm lịch hẹn ngày " + (typeof d === "function" ? d(iso) : iso);
      }
    });
  }

  function hookCalendar() {
    const orig = window.renderCalendar;
    if (typeof orig !== "function" || orig._pvAcc) return;
    const w = async function () {
      const r = await orig.apply(this, arguments);
      try { bindCalDays($("view-calendar")); } catch (err) { console.warn("pv-cal", err); }
      return r;
    };
    Object.keys(orig).forEach((k) => { w[k] = orig[k]; });
    w._pvAcc = true;
    window.renderCalendar = w;
  }

  const origMeet = window.openQuickMeeting;
  if (typeof origMeet === "function" && !origMeet._pvAccDate) {
    /* openQuickMeeting đã nhận ngày tùy chọn (sửa ở v17-ui.js). Giữ hook phòng bản cũ. */
    origMeet._pvAccDate = true;
  }


  document.addEventListener("click", (e) => {
    const day = e.target.closest && e.target.closest("#view-calendar .cal .day[data-cal-date]");
    if (!day) return;
    if (Lgc.isExistingEventClick(e.target)) return;
    if (typeof canWrite === "function" && !canWrite()) return;
    e.preventDefault();
    if (typeof openQuickMeeting === "function") openQuickMeeting(day.dataset.calDate);
  });

  hookOpenCase();
  hookMilestonesJump();
  hookCalendar();
  if (typeof hookWorkViews === "function") {
    /* hookWorkViews bọc lại renderCalendar sau file này nếu go() chạy lại — gắn thêm khi trang lịch đã vẽ. */
  }
  document.addEventListener("DOMContentLoaded", () => {
    hookOpenCase();
    hookMilestonesJump();
    hookCalendar();
  });
})();
