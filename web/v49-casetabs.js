/* Petvisa CRM v1.81 · Trang chi tiết ca: hàng tab icon giống trang khách.
   Đầu ca, tóm tắt và "Bước tiếp theo" giữ nguyên ở trên; bên dưới là hàng icon:
     Mốc · Bé · Giấy tờ · Bay · Tiền · Phản ánh · Khác
   Icon đậm = đã đủ, cam nhạt = có một phần, nhạt = chưa có, đỏ = cần chú ý (trễ / thiếu / phản ánh mở).
   Bấm icon thì hiện nội dung mục đó (nội dung như cũ, luôn mở). Tab chọn gần nhất lưu trên máy. */
(function () {
  "use strict";
  const e = (s) => (typeof esc === "function" ? esc(s) : String(s == null ? "" : s));
  const SVG = (d) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const TABS = [
    ["ms", "Mốc", ["ms"], SVG('<circle cx="12" cy="12" r="8.6"/><path d="M12 7.4V12l3.2 2"/>')],
    ["info", "Bé", ["info"], SVG('<circle cx="7.2" cy="10" r="1.8"/><circle cx="10.6" cy="6.6" r="1.8"/><circle cx="15" cy="6.8" r="1.8"/><circle cx="17.8" cy="10.6" r="1.8"/><path d="M12.4 12.4c-2.6 0-5.2 3.4-5.2 5.4 0 1.4 1.2 2 2.4 2 1.2 0 1.8-.6 2.8-.6s1.6.6 2.8.6c1.2 0 2.4-.6 2.4-2 0-2-2.6-5.4-5.2-5.4z"/>')],
    ["docs", "Giấy tờ", ["docs"], SVG('<path d="M6 3.8h8.4L19 8.4v11a.8.8 0 0 1-.8.8H6a.8.8 0 0 1-.8-.8V4.6a.8.8 0 0 1 .8-.8z"/><path d="M14 3.8v4.8h5M8.8 13.2l2 2 4-4"/>')],
    ["flight", "Bay", ["flight"], SVG('<path d="M2.5 19h19"/><path d="M3.2 13.6 6 12.5l2.6 1.7 4-1.6L7 7.6l2-.8 7.3 3.9 3.3-1.3a1.6 1.6 0 0 1 1.2 3l-14 5.4a1.6 1.6 0 0 1-1.7-.4z"/>')],
    ["money", "Tiền", ["money", "history"], SVG('<path d="M3.8 7.2h14.4A1.8 1.8 0 0 1 20 9v10a1.8 1.8 0 0 1-1.8 1.8H5A1.8 1.8 0 0 1 3.2 19V8.4A1.2 1.2 0 0 1 4.4 7.2Z"/><path d="M3.8 7.2V6.2A2 2 0 0 1 5.8 4.2h11"/><circle cx="16.2" cy="14.2" r="1"/>')],
    ["tickets", "Phản ánh", ["tickets"], SVG('<path d="M12 3.6 2.6 19.2a1.3 1.3 0 0 0 1.1 2h16.6a1.3 1.3 0 0 0 1.1-2Z"/><path d="M12 10v4.2M12 17.4h.01"/>')],
    ["more", "Khác", ["team", "portal", "files"], SVG('<circle cx="6" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="18" cy="12" r="1.4"/>')],
  ];
  const today = () => (typeof todayVN === "function" ? todayVN() : new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10));

  function tabState(key, c, body) {
    if (key === "ms") {
      const ms = c.milestones || [];
      if (!ms.length) return { st: "none", n: 0, tip: "Chưa có mốc" };
      const open = ms.filter((m) => !m.actual_date);
      const late = open.filter((m) => m.planned_date && String(m.planned_date).slice(0, 10) < today()).length;
      const planned = ms.filter((m) => m.planned_date || m.actual_date).length;
      return { st: late ? "alert" : !open.length ? "full" : planned ? "part" : "none", n: late || open.length, tip: late ? `${late} mốc trễ hạn` : !open.length ? "Đã xong mọi mốc" : `${open.length} mốc chưa xong · ${ms.length - planned} mốc chưa có ngày` };
    }
    if (key === "info") {
      const n = (c.case_pets || c.pets || []).length || 1;
      const miss = !c.primary_source && !c.closed_at;
      return { st: miss ? "part" : "full", n: n > 1 ? n : 0, tip: miss ? "Chưa chọn nguồn chia hoa hồng" : `${n} bé` };
    }
    if (key === "docs") {
      const sum = body.querySelector("#pvkDocs .pv-acc-sum");
      const m = sum && sum.textContent.match(/(\d+)\s*\/\s*(\d+)/);
      if (!m) return { st: "none", n: 0, tip: "Chưa có giấy tờ" };
      const a = Number(m[1]), b = Number(m[2]);
      return { st: a >= b ? "full" : a ? "part" : "none", n: b - a, tip: a >= b ? "Đủ giấy tờ" : `Còn thiếu ${b - a} / ${b} giấy tờ` };
    }
    if (key === "flight") {
      const segs = c.flight_segments || [];
      if (!segs.length) return { st: "none", n: 0, tip: "Chưa có chặng bay" };
      const danger = segs.some((s) => (s.warnings || []).some((w) => w.severity === "danger"));
      const ready = segs.every((s) => s.pet_space_status === "confirmed" || s.pet_space_ref || s.owner_pnr);
      return { st: danger ? "alert" : ready ? "full" : "part", n: segs.length, tip: danger ? "Chặng bay có cảnh báo" : ready ? "Đã có chỗ / vé" : "Chưa xác nhận chỗ cho bé hoặc vé" };
    }
    if (key === "money") {
      const q = Number(c.quote_amount_vnd || c.quote_amount || 0);
      const rem = Number(c.remaining_balance || 0);
      const paid = Number(c.paid_total || 0);
      if (!q && !paid) return { st: "none", n: 0, tip: "Chưa báo giá" };
      if (q && rem <= 0) return { st: "full", n: 0, tip: "Đã thu đủ" };
      return { st: "part", n: 0, tip: paid ? `Còn ${typeof money === "function" ? money(rem) : rem}` : "Chưa thu cọc" };
    }
    if (key === "tickets") {
      const n = Number(c.open_ticket_count || 0);
      return { st: n ? "alert" : "none", n, tip: n ? `${n} phản ánh đang mở` : "Không có phản ánh mở" };
    }
    if (key === "more") {
      const n = (c.portal_tokens || []).length;
      return { st: n ? "full" : "none", n: 0, tip: n ? "Đã tạo link tra cứu cho ba mẹ" : "Phụ trách, link tra cứu, tài liệu" };
    }
    return { st: "none", n: 0, tip: "" };
  }

  function secsOf(body, keys) {
    return keys.map((k) => body.querySelector(`:scope > [data-acc="${k}"]`)).filter(Boolean);
  }

  let curCase = null, curTab = null, opening = false;
  function paint() {
    const dr = document.getElementById("drawer");
    const body = document.getElementById("drawerBody");
    const c = typeof state === "object" ? state.currentCase : null;
    if (!dr || !body || !c || !dr.classList.contains("is-case")) return;
    const first = body.querySelector(":scope > .pvk-sec[data-acc], :scope > .pvk-slimsec[data-acc]");
    if (!first) return;
    body.classList.add("pvk-tabbed");
    const avail = TABS.filter(([, , keys]) => secsOf(body, keys).length);
    if (!avail.length) return;
    if (curCase !== c.id) {
      /* v1.95: mở một ca khác thì chọn tab theo giai đoạn (PvStaffUx2.caseDefaultTab), không theo tab dùng lần trước;
         vẽ lại cùng ca (sau khi sửa) thì giữ tab đang mở. */
      curCase = c.id;
      const Ux2 = window.PvStaffUx2 || {};
      const late = (c.milestones || []).filter((m) => !m.actual_date && m.planned_date && String(m.planned_date).slice(0, 10) < today()).length;
      curTab = Ux2.caseDefaultTab
        ? Ux2.caseDefaultTab({ stage: c.current_stage || c.stage, open_tickets: c.open_ticket_count, late_milestones: late, avail: avail.map((t) => t[0]) })
        : "docs";
    }
    if (!avail.some((t) => t[0] === curTab)) curTab = avail[0][0];
    let bar = body.querySelector(":scope > #pvkTabs");
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "pvkTabs"; bar.className = "pvd-tabbar pvk-tabbar";
      bar.innerHTML = `<div class="pvd-tabs" role="tablist" aria-label="Mục của ca"></div>`;
      body.insertBefore(bar, first);
    } else if (bar.nextElementSibling !== first && first.previousElementSibling !== bar) {
      body.insertBefore(bar, first);
    }
    const html = avail.map(([key, lab, , svg]) => {
      const t = tabState(key, c, body);
      return `<button type="button" role="tab" class="pvd-tab is-${t.st} ${key === curTab ? "is-active" : ""}" data-pvk-tab="${key}" aria-selected="${key === curTab}" title="${e(lab)} · ${e(t.tip)}" aria-label="${e(lab)}: ${e(t.tip)}">
        <span class="pvd-tab-ico">${svg}${t.n ? `<span class="pvd-tab-n">${t.n > 99 ? "99+" : t.n}</span>` : ""}${t.st === "alert" ? `<span class="pvd-tab-dot"></span>` : ""}</span>
        <span class="pvd-tab-l">${e(lab)}</span></button>`;
    }).join("");
    const tabs = bar.querySelector(".pvd-tabs");
    if (tabs._html !== html) {
      tabs._html = html; tabs.innerHTML = html;
      tabs.querySelectorAll("[data-pvk-tab]").forEach((b) => b.addEventListener("click", () => {
        curTab = b.dataset.pvkTab;
        paint();
        if (bar.getBoundingClientRect().top < 0) bar.scrollIntoView({ block: "start" });
      }));
    }
    payOrig(body);
    tidyHead(body);
    /* hiện mục của tab đang chọn, luôn mở */
    const showKeys = (TABS.find((t) => t[0] === curTab) || TABS[0])[2];
    body.querySelectorAll(":scope > [data-acc]").forEach((sec) => {
      const on = showKeys.includes(sec.dataset.acc);
      if (sec.hidden === on) sec.hidden = !on;
      if (on && sec.classList.contains("pvk-sec") && !sec.classList.contains("is-open")) {
        const h = sec.querySelector(":scope > .pv-acc-head");
        opening = true;
        if (h) h.click(); else sec.classList.add("is-open");
        opening = false;
      }
    });
  }

  /* mốc: bấm tên mốc để hiện ngày thực tế / thao tác */
  document.addEventListener("click", (ev) => {
    const td = ev.target.closest && ev.target.closest("#pvk-ms .ms-table tr > td:first-child");
    if (!td || ev.target.closest("a, button, input")) return;
    td.parentElement.classList.toggle("pv-ms-open");
  });
  /* thanh toán ngoại tệ: giữ số tiền gốc dưới số VND */
  function payOrig(body) {
    body.querySelectorAll("#pvk-money .pay-table tbody tr:not([data-pvo])").forEach((tr) => {
      tr.dataset.pvo = "1";
      const a = tr.children[2], b = tr.children[3];
      if (!a || !b) return;
      const orig = a.textContent.trim();
      if (orig && !/đ\s*$/.test(orig)) b.insertAdjacentHTML("beforeend", `<span class="small muted pv-po">${e(orig)}</span>`);
    });
  }

  /* v1.86: đầu trang ca gọn: "Chat về ca này" và "+ Việc" thành nút icon trong cùng hàng nút */
  const CHAT_SVG = SVG('<path d="M20 12a8 8 0 0 1-11.6 7.1L4 20l1-4.2A8 8 0 1 1 20 12z"/><path d="M8.5 10.5h7M8.5 13.8h4.5"/>').replace('width="22" height="22"', 'width="18" height="18"');
  const TODO_SVG = SVG('<rect x="4" y="4" width="13" height="13" rx="2.6"/><path d="m7.4 10.6 2 2 3.8-3.9"/><path d="M19.5 15.5v6M16.5 18.5h6"/>').replace('width="22" height="22"', 'width="18" height="18"');
  /* v1.95: Ẩn ca và Xoá ca (ít dùng, dễ bấm nhầm) vào nút ⋯ cuối hàng nút đầu trang. Chuyển nút cũ (giữ id, giữ handler). */
  const MORE_SVG = SVG('<circle cx="6" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="18" cy="12" r="1.4"/>').replace('width="22" height="22"', 'width="18" height="18"');
  function closeMore(except) {
    document.querySelectorAll(".pvk-more-menu:not([hidden])").forEach((m) => {
      if (except && m === except) return;
      m.hidden = true;
      const b = m.parentElement && m.parentElement.querySelector(".pvk-more-btn");
      if (b) b.setAttribute("aria-expanded", "false");
    });
  }
  document.addEventListener("click", (ev) => {
    const btn = ev.target.closest && ev.target.closest(".pvk-more-btn");
    if (btn) {
      const menu = btn.parentElement.querySelector(".pvk-more-menu");
      closeMore(menu);
      menu.hidden = !menu.hidden;
      btn.setAttribute("aria-expanded", menu.hidden ? "false" : "true");
      return;
    }
    if (ev.target.closest && ev.target.closest(".pvk-more-menu button")) { setTimeout(() => closeMore(), 0); return; }
    if (!(ev.target.closest && ev.target.closest(".pvk-more"))) closeMore();
  });
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape") closeMore(); });
  function foldDanger(row) {
    const loose = ["#btnArchive", "#btnHideOverdue"].map((s) => row.querySelector(s)).filter((b) => b && !b.closest(".pvk-more"));
    let more = row.querySelector(":scope > .pvk-more");
    if (!loose.length && !more) return;
    if (!more) {
      more = document.createElement("div");
      more.className = "pvk-more";
      more.innerHTML = `<button type="button" class="secondary small crm-icon-btn pvc-ico-btn pvk-more-btn" aria-haspopup="menu" aria-expanded="false" title="Thao tác khác" aria-label="Thao tác khác">${MORE_SVG}</button><div class="pvk-more-menu" role="menu" hidden></div>`;
    }
    const menu = more.querySelector(".pvk-more-menu");
    loose.forEach((b) => { b.setAttribute("role", "menuitem"); menu.appendChild(b); });
    if (row.lastElementChild !== more) row.appendChild(more);
  }
  function tidyHead(body) {
    const row = body.querySelector(".pvc-act-btns");
    if (!row) return;
    const chat = body.querySelector(".pvc-casebtn:not([data-pvk-moved])");
    if (chat) {
      chat.dataset.pvkMoved = "1";
      chat.className = "secondary small crm-icon-btn pvc-ico-btn pvc-casebtn";
      chat.innerHTML = CHAT_SVG;
      chat.title = "Chat về ca này"; chat.setAttribute("aria-label", "Chat về ca này");
      row.appendChild(chat);
    }
    const add = row.querySelector("#pvAddTodoCase:not([data-pvk-moved])");
    if (add) {
      add.dataset.pvkMoved = "1";
      add.className = "secondary small crm-icon-btn pvc-ico-btn pv-addtodo";
      add.innerHTML = TODO_SVG;
      add.title = "Thêm việc cho ca này"; add.setAttribute("aria-label", "Thêm việc cho ca này");
    }
    foldDanger(row);
    giveBtn(row);
  }
  /* v1.97: Admin mở ca chưa có người phụ trách thì có nút "Giao ca" đầu hàng nút (dùng pvGiveCase sẵn có). */
  function giveBtn(row) {
    const c = typeof state === "object" ? state.currentCase : null;
    const need = Boolean(c && !c.archived_at && typeof pvIsAdmin === "function" && pvIsAdmin()
      && typeof window.pvGiveCase === "function" && !c.primary_owner_id && !Number(c.is_cancelled || 0) && c.current_stage !== "complete");
    let b = row.querySelector(":scope > .pvk-give");
    if (!need) { if (b) b.remove(); return; }
    if (b && b.dataset.caseId === c.id) return;
    if (b) b.remove();
    b = document.createElement("button");
    b.type = "button";
    b.className = "primary small pvk-give";
    b.dataset.caseId = c.id;
    b.textContent = "Giao ca";
    b.title = "Giao ca này cho nhân viên";
    b.addEventListener("click", async () => {
      const id = b.dataset.caseId;
      try {
        await window.pvGiveCase(id);
        if (typeof openCase === "function") await openCase(id);
      } catch (err) { if (typeof toast === "function") toast(err.message); }
    });
    row.insertBefore(b, row.firstChild);
  }

  /* chế độ tab: bấm tiêu đề mục không gập mục */
  document.addEventListener("click", (ev) => {
    if (opening) return;
    const h = ev.target.closest && ev.target.closest(".pvk-tabbed > .pvk-sec > .pv-acc-head");
    if (!h) return;
    ev.stopPropagation(); ev.preventDefault();
  }, true);

  let t = null;
  function install() {
    const body = document.getElementById("drawerBody");
    if (!body || body._pvkTabs) return Boolean(body);
    body._pvkTabs = true;
    new MutationObserver(() => {
      /* v1.88: lần đầu các mục của ca vừa xuất hiện mà chưa có hàng tab → dựng ngay (trước phải chờ trang "yên" ~0,3 giây,
         thấy cả trang dài nháy lên rồi mới gom vào tab); các thay đổi sau vẫn gom lại 60ms một lần */
      if (!body.querySelector(":scope > #pvkTabs") && body.querySelector(":scope > .pvk-sec[data-acc], :scope > .pvk-slimsec[data-acc]")) {
        clearTimeout(t); try { paint(); } catch (err) { console.warn("pvk tabs", err); }
        return;
      }
      clearTimeout(t); t = setTimeout(paint, 60);
    }).observe(body, { childList: true, subtree: true });
    const dr = document.getElementById("drawer");
    if (dr) new MutationObserver(() => { if (!dr.classList.contains("is-case")) { body.classList.remove("pvk-tabbed"); } else { clearTimeout(t); t = setTimeout(paint, 60); } }).observe(dr, { attributes: true, attributeFilter: ["class"] });
    return true;
  }
  const iv = setInterval(() => { if (install()) clearInterval(iv); }, 400);
})();
