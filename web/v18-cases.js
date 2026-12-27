/* Petvisa CRM v1.9 · Màn Ca: bảng trên máy tính, thẻ trên điện thoại, bộ lọc nhanh, sắp xếp,
   thao tác nhanh (Gọi, Zalo, Mở chi tiết, Chuyển giai đoạn), giữ ngữ cảnh qua URL + localStorage. */
(function () {
  "use strict";
  const CTX_KEY = "petvisa-cases-ctx-v2"; /* v1.56: v2 để mặc định mới (Tất cả + nhóm theo giai đoạn) */
  const COLLAPSE_KEY = "petvisa-cases-collapsed-v1";
  const LIST_CACHE_KEY = "petvisa-cases-list-v1";
  const LIST_CACHE_MS = 6 * 60 * 60 * 1000;
  const ANCHOR_KEY = "petvisa-cases-anchor-v1";
  const CTX_FIELDS = ["view", "tab", "q", "sort", "dest", "sales", "docs", "flight", "due", "archived", "hidden", "kind", "unclaimed"];
  const DEFAULT_CTX = { view: "all", tab: "all", q: "", sort: "updated_at", dest: "", sales: "", docs: "", flight: "", due: "", archived: "", hidden: "", kind: "", unclaimed: "" };
  const KIND_OPTS = [["", "Tất cả"], ["export", "Ca xuất"], ["import", "Ca nhập"], ["domestic", "Bay nội địa"]];
  let archivedCount = 0;
  let hiddenCount = 0;
  const SORTS = [
    ["updated_at", "Mới cập nhật"],
    ["travel_date", "Ngày bay gần nhất"],
    ["priority", "Ưu tiên cao trước"],
  ];
  const DOCS_OPTS = [
    ["", "Tất cả"],
    ["thieu", "Còn thiếu"],
    ["qua_han", "Quá hạn nộp"],
    ["du", "Đủ giấy tờ"],
    ["chua_co", "Chưa có checklist"],
  ];
  const FLIGHT_OPTS = [
    ["", "Tất cả"],
    ["7d", "7 ngày tới"],
    ["30d", "30 ngày tới"],
    ["none", "Chưa có ngày"],
    ["past", "Đã qua"],
  ];
  const SPECIES = { dog: "Chó", cat: "Mèo", other: "Khác" };

  let lastRows = [];
  let lastDesk = null;
  let ctx = null;

  /* ---------- ngữ cảnh ---------- */
  function readCtx() {
    const out = { ...DEFAULT_CTX };
    let stored = {};
    try { stored = JSON.parse(localStorage.getItem(CTX_KEY) || "{}") || {}; } catch { stored = {}; }
    const sp = new URLSearchParams(location.search);
    const fromUrl = CTX_FIELDS.some((k) => sp.has(k));
    for (const k of CTX_FIELDS) {
      const v = fromUrl ? sp.get(k) : stored[k];
      if (v != null && v !== "") out[k] = String(v);
    }
    if (out.tab !== "all" && !WORK_TABS.some((t) => t[0] === out.tab)) out.tab = DEFAULT_CTX.tab;
    if (!fromUrl && stored.tab == null && typeof isDesk === "function" && !isDesk()) out.tab = "all";
    if (!SORTS.some((s) => s[0] === out.sort)) out.sort = DEFAULT_CTX.sort;
    /* v1.56: "Việc hôm nay / Quá hạn" nay là tab xem */
    if (out.due) { out.view = out.due === "today" ? "today" : "overdue"; out.due = ""; }
    /* v1.98: chưa chọn tab xem thì nhân viên mở "Của tôi", Admin mở "Tất cả" */
    /* Máy đã lưu tab xem cũ (thường là "Tất cả" mặc định trước đây) thì đổi sang mặc định mới một lần. */
    const MIGR = "pv-cases-view-v198";
    let migrated = true;
    const meReady = typeof state === "object" && state && state.me;
    try { migrated = !meReady || localStorage.getItem(MIGR) === "1"; if (!migrated) localStorage.setItem(MIGR, "1"); } catch { migrated = true; }
    const hadView = fromUrl ? sp.has("view") : migrated && stored.view != null && stored.view !== "";
    if (!hadView) out.view = defaultView();
    if (!viewDefs().some((v) => v[0] === out.view)) out.view = defaultView();
    return out;
  }
  function saveCtx() {
    try { localStorage.setItem(CTX_KEY, JSON.stringify(ctx)); } catch { /* bỏ qua */ }
    const sp = new URLSearchParams();
    for (const k of CTX_FIELDS) if (ctx[k] && ctx[k] !== DEFAULT_CTX[k]) sp.set(k, ctx[k]);
    if (ctx.tab !== DEFAULT_CTX.tab) sp.set("tab", ctx.tab);
    if (ctx.view !== DEFAULT_CTX.view) sp.set("view", ctx.view);
    const qs = sp.toString();
    const url = `${location.pathname}${qs ? "?" + qs : ""}#cases`;
    if (location.hash === "#cases" && url !== location.pathname + location.search + location.hash) {
      history.replaceState(history.state, "", url);
    }
    // giữ tương thích biến cũ
    state.caseWorkTab = ctx.tab;
    state.caseQ = ctx.q;
    state.caseSort = ctx.sort === "priority" ? "priority" : ctx.sort;
    state.caseDir = ctx.sort === "updated_at" ? "desc" : "asc";
  }
  function activeFilterCount() {
    return ["dest", "sales", "docs", "flight", "archived", "hidden", "kind", "unclaimed"].filter((k) => ctx[k]).length + (ctx.tab && ctx.tab !== "all" ? 1 : 0);
  }

  /* v1.48: dòng "Đang lọc: …" ở đầu danh sách để người dùng không quên bộ lọc đang bật (ví dụ ?sales=none). */
  function activeFilterLabels() {
    const out = [];
    const lab = (opts, v) => { const o = opts.find((x) => String(x[0]) === String(v)); return o ? o[1] : v; };
    if (ctx.tab && ctx.tab !== "all") out.push("Giai đoạn: " + lab(WORK_TABS.map((t) => [t[0], t[1]]), ctx.tab));
    if (ctx.kind) out.push(lab(KIND_OPTS, ctx.kind));
    if (ctx.dest) {
      const d = typeof pvDestById === "function" ? pvDestById(ctx.dest) : null;
      const name = d && typeof pvDestName === "function" ? pvDestName(d) : lab(destOptions(), ctx.dest);
      out.push("Nước đến: " + name);
    }
    if (ctx.sales) out.push("Phụ trách: " + lab(salesOptions(), ctx.sales));
    if (ctx.docs) out.push("Giấy tờ: " + lab(DOCS_OPTS, ctx.docs));
    if (ctx.flight) out.push("Ngày bay: " + lab(FLIGHT_OPTS, ctx.flight));
    if (ctx.due === "today") out.push("Việc hôm nay");
    if (ctx.due === "overdue") out.push("Quá hạn");
    if (ctx.unclaimed) out.push("Chưa nhận");
    return out;
  }
  function filterNoteHtml() {
    const labs = activeFilterLabels();
    if (!labs.length) return "";
    return `<div class="pv18-filternote" role="status">${ico("filter", 15)} <span><b>Đang lọc:</b> ${labs.map(esc).join(" · ")}</span><button type="button" class="small secondary" id="pv18NoteClear">Xoá lọc</button></div>`;
  }

  /* ---------- v1.56 (Đợt A): tab xem có sẵn + nhóm theo giai đoạn, kiểu ClickUp / monday ---------- */
  /* v1.98: việc trễ / việc hôm nay đã ở màn Hôm nay, nên nhân viên không còn tab xem "Hôm nay" / "Quá hạn" ở đây.
     Admin giữ đủ tab (lọc cả nhóm theo hạn, ca chưa giao). */
  function caseAdmin() {
    if (typeof pvIsAdmin === "function") return pvIsAdmin();
    return typeof isAdmin === "function" && isAdmin();
  }
  function defaultView() {
    if (typeof isPartner === "function" && isPartner()) return "all";
    return caseAdmin() ? "all" : "mine";
  }
  function viewDefs() {
    const partner = typeof isPartner === "function" && isPartner();
    if (!partner && !caseAdmin()) return [["mine", "Của tôi", "user"], ["flight7", "Bay 7 ngày", "plane"], ["all", "Tất cả", "layout"]];
    const out = [["all", "Tất cả", "layout"], ["mine", "Của tôi", "user"], ["today", "Hôm nay", "calendar"], ["overdue", "Quá hạn", "alert"], ["flight7", "Bay 7 ngày", "plane"]];
    if (!partner) out.push(["unassigned", "Chưa giao", "user-plus"]);
    return out;
  }
  function viewParams(v) {
    return ({ mine: { sales: "me" }, today: { due: "today" }, overdue: { due: "overdue" }, flight7: { flight: "7d" }, unassigned: { sales: "none" } })[v] || {};
  }
  const TAB_STAGES = { tu_van: ["lead", "consult_quote"], da_coc: ["deposit"], giay_to: ["documents"], cho_bay: ["operation", "flight"], da_bay: ["complete"] };
  function groupKey(r) {
    const st = r.stage || r.current_stage;
    for (const k of Object.keys(TAB_STAGES)) if (TAB_STAGES[k].includes(st)) return k;
    return "tu_van";
  }
  function readCollapsed() {
    try { const o = JSON.parse(localStorage.getItem(COLLAPSE_KEY) || "null"); if (o && typeof o === "object") return o; } catch { /* */ }
    return { da_bay: true };
  }
  function saveCollapsed(o) { try { localStorage.setItem(COLLAPSE_KEY, JSON.stringify(o)); } catch { /* */ } }
  function groupsOf(rows) {
    const m = new Map(WORK_TABS.map((t) => [t[0], []]));
    rows.forEach((r) => m.get(groupKey(r)).push(r));
    const col = readCollapsed();
    return WORK_TABS.map(([k, lab, ic]) => ({ k, lab, ic, rows: m.get(k), collapsed: Boolean(col[k]) })).filter((g) => g.rows.length);
  }
  function groupHeadHtml(g) {
    const st = TAB_STAGES[g.k][TAB_STAGES[g.k].length - 1];
    const color = (L.stageColor && L.stageColor[st]) || "#e8823f";
    return `<button type="button" class="pvl-gtoggle" data-gk="${g.k}" aria-expanded="${g.collapsed ? "false" : "true"}">
      <span class="pvl-gchev">${ico("chevron-down", 14)}</span><span class="pvl-gdot" style="--st:${color}"></span>
      <span class="pvl-glab">${esc(g.lab)}</span><span class="pvl-gn">${g.rows.length}</span></button>`;
  }
  /* bấm vào giai đoạn trên dòng / thẻ → chọn bước luôn, không cần mở ca */
  function stagePickHtml(r) {
    const st = r.stage || r.current_stage;
    const ok = canStage() && !r.archived_at && !Number(r.is_cancelled || 0) && st !== "complete" && suggestStages(st).length;
    return ok
      ? `<button type="button" class="pvl-stage" data-stagepick="${esc(r.id)}" aria-haspopup="listbox" aria-label="Đổi giai đoạn ${esc(r.case_number || "")}" title="Bấm để đổi giai đoạn">${stagePill(r)}<span class="pvl-stage-chev">${ico("chevron-down", 12)}</span></button>`
      : stagePill(r);
  }
  function openStagePick(btn, r) {
    const nexts = suggestStages(r.stage || r.current_stage);
    if (!nexts.length) { openStageQuick(r); return; }
    const items = nexts.map((s, i) => ({ value: s, label: `${i === 0 ? "→" : "←"} ${L.stage[s] || s}` }));
    items.push({ value: "__note", label: "Chuyển kèm ghi chú…" });
    openPop(btn, items, "", (val) => { if (val === "__note") openStageQuick(r); else quickTransition(r, val); });
  }
  /* Chuyển giai đoạn ngay + thông báo có nút Hoàn tác (thay cho hộp hỏi lại) */
  async function quickTransition(r, to, isUndo) {
    if (!canStage()) { toast("Tài khoản này không được chuyển giai đoạn ca"); return; }
    const from = r.stage || r.current_stage;
    try {
      const tr = await post(`/api/cases/${r.id}/transition`, { to_stage: to });
      const warns = (((tr && tr.warnings) || [])[0] || {}).text || ""; // chỉ lưu ý đầu tiên cho gọn
      const msg = `${r.case_number || r.pet_name || "Ca"}: ${L.stage[from] || from} → ${L.stage[to] || to}${warns ? ` · ${warns}` : ""}`;
      if (isUndo) toast("Đã hoàn tác");
      else if (to === "complete") toast(msg);
      else pvUndoToast(msg, () => quickTransition({ ...r, stage: to, current_stage: to }, from, true));
      rerender(false);
    } catch (err) {
      const dta = (err && err.data) || {};
      if (dta.code === "checklist_incomplete") { transitionWithGate(r.id, to, undefined, () => rerender(false)); return; }
      toast(err.message || "Không chuyển được giai đoạn");
    }
  }

  /* ---------- v1.90: bảng giai đoạn (web: kéo thả chuột trên máy tính, nút "→ bước sau" trên điện thoại) ---------- */
  const LAYOUT_KEY = "pv-cases-layout";
  const BOARD_STAGES = ["lead", "consult_quote", "deposit", "documents", "operation", "flight", "complete"];
  const BOARD_LABEL = { lead: "Tiếp nhận", consult_quote: "Tư vấn, báo giá", deposit: "Đã cọc", documents: "Làm giấy tờ", operation: "Chờ bay", flight: "Đã bay", complete: "Hoàn tất" };
  const BOARD_DONE_MAX = 15;
  function boardOn() { try { return localStorage.getItem(LAYOUT_KEY) === "board"; } catch { return false; } }
  function setBoard(on) { try { localStorage.setItem(LAYOUT_KEY, on ? "board" : "list"); } catch { /* */ } }
  function boardStageOf(r) { return r.stage || r.current_stage; }
  /* tuyến bay một dòng cho thẻ bảng: cờ đi → cờ đến, mã sân bay đến, đếm ngược */
  function boardRouteHtml(r) {
    const fl = (x, n) => (typeof pvFlag === "function" ? pvFlag(x, n) : "");
    const to = r.route_to_iata || "";
    const cd = typeof pvCountdown === "function" ? pvCountdown(r.travel_date, { done: boardStageOf(r) === "complete", cls: "pvb-cd" }) : "";
    return `<span class="pvb-fl">${fl(r.route_from)}</span><span class="pvb-arr" aria-hidden="true">→</span><span class="pvb-fl">${fl(r.route_to, r.destination_name)}</span>${to ? `<span class="pvb-iata">${esc(to)}</span>` : r.destination_name ? `<span class="pvb-dest">${esc(r.destination_name)}</span>` : ""}${cd}`;
  }
  function boardCardHtml(r, can) {
    const st = boardStageOf(r);
    const i = BOARD_STAGES.indexOf(st);
    const next = i >= 0 && i < BOARD_STAGES.length - 1 ? BOARD_STAGES[i + 1] : null;
    const pets = (Array.isArray(r.pets) && r.pets.length ? r.pets.map((x) => x && x.name).filter(Boolean).join(", ") : r.pet_name) || "Bé";
    return `<article class="pvb-card" data-bid="${esc(r.id)}" ${can ? 'draggable="true"' : ""} tabindex="0" aria-label="Ca ${esc(r.case_number || "")}">
      <div class="pvb-top"><b class="mono">${esc(r.case_number || "")}</b>${Number(r.checklist_total || 0) ? docsBadge(r) : ""}</div>
      <div class="pvb-pets">${esc(pets)}</div>
      <div class="pvb-route">${boardRouteHtml(r)}</div>
      <div class="pvb-foot">${staffStackHtml(r)}${can && next ? `<button type="button" class="pvb-next" data-bnext="${esc(next)}" title="Chuyển sang ${esc(BOARD_LABEL[next])}">→ ${esc(BOARD_LABEL[next])}</button>` : ""}</div>
    </article>`;
  }
  function boardHtml(rows) {
    const can = canStage();
    const live = rows.filter((r) => !Number(r.is_cancelled || 0));
    const cancelled = rows.length - live.length;
    const cols = BOARD_STAGES.map((st) => {
      let list = live.filter((r) => boardStageOf(r) === st);
      const total = list.length;
      if (st === "complete") list = list.slice(0, BOARD_DONE_MAX);
      return `<section class="pvb-col" data-col="${st}" aria-label="${esc(BOARD_LABEL[st])}">
        <header class="pvb-col-head"><span>${esc(BOARD_LABEL[st])}</span><b>${total}</b></header>
        <div class="pvb-list">${list.map((r) => boardCardHtml(r, can)).join("") || `<p class="pvb-empty">Trống</p>`}${total > list.length ? `<p class="pvb-more small muted">và ${total - list.length} ca khác (xem ở dạng danh sách)</p>` : ""}</div>
      </section>`;
    }).join("");
    return `<div class="pvb-wrap">
      ${can ? `<p class="pvb-hint small muted">Kéo thẻ sang cột bên cạnh (hoặc bấm nút → trên thẻ) để chuyển giai đoạn. Mỗi lần chuyển 1 bước; thiếu giấy tờ sẽ hỏi lý do như trong trang ca.</p>` : ""}
      <div class="pvb-board">${cols}</div>
      ${cancelled ? `<p class="small muted pvb-cancel">${cancelled} ca đã huỷ không hiện trên bảng.</p>` : ""}
    </div>`;
  }
  function bindBoard(el) {
    const board = el.querySelector(".pvb-board");
    if (!board) return;
    let dragId = null;
    const clear = () => { board.classList.remove("is-dragging"); board.querySelectorAll(".pvb-col").forEach((c) => c.classList.remove("is-ok", "is-no", "is-over")); };
    board.addEventListener("click", (ev) => {
      const nb = ev.target.closest("[data-bnext]");
      const card = ev.target.closest(".pvb-card");
      if (!card) return;
      const r = findRow(card.dataset.bid);
      if (!r) return;
      if (nb) { ev.stopPropagation(); nb.disabled = true; Promise.resolve(quickTransition(r, nb.dataset.bnext)).finally(() => { if (nb.isConnected) nb.disabled = false; }); return; }
      if (ev.target.closest("button, a, [data-pvx-route]")) return;
      openCase(r.id).catch(showError);
    });
    board.addEventListener("keydown", (ev) => {
      const card = ev.target.closest && ev.target.closest(".pvb-card");
      if (card && ev.key === "Enter") openCase(card.dataset.bid).catch(showError);
    });
    board.addEventListener("dragstart", (ev) => {
      const card = ev.target.closest(".pvb-card");
      if (!card) return;
      const r = findRow(card.dataset.bid);
      if (!r) return;
      dragId = r.id;
      ev.dataTransfer.effectAllowed = "move";
      try { ev.dataTransfer.setData("text/plain", r.id); } catch { /* */ }
      const i = BOARD_STAGES.indexOf(boardStageOf(r));
      board.classList.add("is-dragging");
      board.querySelectorAll(".pvb-col").forEach((c) => {
        const j = BOARD_STAGES.indexOf(c.dataset.col);
        if (j === i) return;
        c.classList.add(Math.abs(j - i) === 1 ? "is-ok" : "is-no");
      });
      card.classList.add("is-lifted");
    });
    board.addEventListener("dragend", (ev) => { const c = ev.target.closest(".pvb-card"); if (c) c.classList.remove("is-lifted"); clear(); dragId = null; });
    board.addEventListener("dragover", (ev) => {
      const col = ev.target.closest(".pvb-col");
      if (!col || !dragId) return;
      /* cột xa vẫn nhận thả để còn giải thích lý do bị chặn (không có preventDefault thì trình duyệt bỏ qua sự kiện drop) */
      if (col.classList.contains("is-ok") || col.classList.contains("is-no")) { ev.preventDefault(); ev.dataTransfer.dropEffect = "move"; }
      board.querySelectorAll(".pvb-col.is-over").forEach((c) => { if (c !== col) c.classList.remove("is-over"); });
      col.classList.add("is-over");
    });
    board.addEventListener("drop", (ev) => {
      const col = ev.target.closest(".pvb-col");
      const r = dragId && findRow(dragId);
      const ok = col && col.classList.contains("is-ok");
      const no = col && col.classList.contains("is-no");
      clear();
      if (!col || !r) return;
      ev.preventDefault();
      if (ok) quickTransition(r, col.dataset.col);
      else if (no) toast(`Mỗi lần chỉ chuyển 1 bước: ${BOARD_LABEL[boardStageOf(r)]} → cột ngay bên cạnh`);
    });
  }
  function pvUndoToast(msg, onUndo) {
    let el = $("pvlUndo");
    if (!el) {
      el = document.createElement("div");
      el.id = "pvlUndo";
      el.className = "pvl-undo";
      el.setAttribute("role", "status");
      document.body.appendChild(el);
    }
    clearTimeout(el._t);
    el.innerHTML = `<span class="pvl-undo-msg">${esc(msg)}</span><button type="button" class="pvl-undo-btn">Hoàn tác</button><button type="button" class="pvl-undo-x" aria-label="Đóng">×</button>`;
    const hide = () => el.classList.remove("show");
    el.querySelector(".pvl-undo-btn").onclick = () => { hide(); onUndo(); };
    el.querySelector(".pvl-undo-x").onclick = hide;
    requestAnimationFrame(() => el.classList.add("show"));
    el._t = setTimeout(hide, 7000);
  }
  window.pvUndoToast = pvUndoToast;
  /* phụ trách: Admin đổi ngay trên dòng; người khác thấy nút Nhận ca nếu ca chưa ai nhận */
  function ownerAv(name) {
    if (!name) return `<span class="pvl-av none" aria-hidden="true">?</span>`;
    let h = 0; for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const color = AVATAR_COLORS[h % AVATAR_COLORS.length];
    return `<span class="pvl-av" style="--av:${color}" aria-hidden="true">${esc(initials(name))}</span>`;
  }
  function ownerCellHtml(r) {
    if (isPartner()) return "";
    const name = r.primary_owner_name || "";
    if (typeof pvIsAdmin === "function" && pvIsAdmin() && canWrite() && !r.archived_at) {
      return `<button type="button" class="pvl-ownerbtn" data-ownerpick="${esc(r.id)}" aria-haspopup="listbox" title="Bấm để đổi người phụ trách">${ownerAv(name)}<span class="pvl-owner-name ${name ? "" : "none"}">${esc(name || "Chưa giao")}</span><span class="pvl-stage-chev">${ico("chevron-down", 12)}</span></button>`;
    }
    if (typeof pvCanClaimCase === "function" && pvCanClaimCase(r)) {
      return `<button type="button" class="pvl-claim" data-act="claim" data-id="${esc(r.id)}">${ico("user", 13)} ${typeof pvClaimLabel === "function" ? pvClaimLabel() : "Nhận ca"}</button>`;
    }
    return `<span class="pvl-ownertxt">${ownerAv(name)}<span class="pvl-owner-name ${name ? "" : "none"}">${esc(name || "Chưa nhận")}</span></span>`;
  }
  /* v1.63: người chăm sóc ca = các hình tròn nhỏ chồng nhau cạnh tên khách, mỗi người 1 màu cố định.
     Thứ tự: phụ trách chính, Sales, Giấy tờ, Vận hành (bỏ trùng). Admin bấm để giao / đổi phụ trách chính. */
  function staffOf(r) {
    const out = [];
    const add = (id, name, role) => {
      if (!id || !name) return;
      const hit = out.find((x) => x.id === id);
      if (hit) { if (!hit.roles.includes(role)) hit.roles.push(role); return; }
      out.push({ id, name, roles: [role] });
    };
    add(r.primary_owner_id, r.primary_owner_name, "phụ trách chính");
    add(r.owner_sales_id, r.owner_sales_name, "Sales");
    add(r.owner_document_id, r.owner_document_name, "Giấy tờ");
    add(r.owner_operation_id, r.owner_operation_name, "Vận hành");
    return out;
  }
  function staffStackHtml(r) {
    if (isPartner()) return "";
    const list = staffOf(r);
    const tip = list.length ? list.map((x) => `${x.name} (${x.roles.join(", ")})`).join(" · ") : "Chưa có người phụ trách";
    const dots = list.length
      ? list.slice(0, 4).map((x, i) => `<span class="pvx-sdot${i === 0 && r.primary_owner_id === x.id ? " is-main" : ""}" style="--av:${staffColor(x.id)}" aria-hidden="true">${esc(pvStaffInitials(x.name))}</span>`).join("") + (list.length > 4 ? `<span class="pvx-sdot is-more" aria-hidden="true">+${list.length - 4}</span>` : "")
      : `<span class="pvx-sdot is-none" aria-hidden="true">?</span>`;
    const admin = typeof pvIsAdmin === "function" && pvIsAdmin() && canWrite() && !r.archived_at;
    return admin
      ? `<button type="button" class="pvx-staff" data-ownerpick="${esc(r.id)}" title="${esc(tip)} · bấm để giao / đổi" aria-label="${esc(tip)}">${dots}</button>`
      : `<span class="pvx-staff" title="${esc(tip)}" aria-label="${esc(tip)}" role="img">${dots}</span>`;
  }
  /* màu cố định theo nhân viên (cùng người luôn cùng màu ở mọi chỗ) */
  const STAFF_COLORS = ["#c2410c", "#2d5f8a", "#2f7a4f", "#7c3aed", "#b45309", "#0f766e", "#be185d", "#4d7c0f", "#1d4ed8", "#9a3412"];
  function staffColor(id) {
    let h = 0; for (const ch of String(id || "")) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return STAFF_COLORS[h % STAFF_COLORS.length];
  }
  window.pvStaffColor = staffColor;

  /* v1.62: tên người phụ trách trên thẻ ca (Admin bấm để giao / đổi); chưa ai nhận thì ghi rõ */
  function ownerChipHtml(r) {
    if (isPartner()) return "";
    const name = r.primary_owner_name || "";
    if (typeof pvIsAdmin === "function" && pvIsAdmin() && canWrite() && !r.archived_at) {
      return `<button type="button" class="pvl-ownerbtn pvx-ownerchip" data-ownerpick="${esc(r.id)}" aria-haspopup="listbox" title="${name ? "Đổi người phụ trách" : "Giao ca cho nhân viên"}">${ownerAv(name)}<span class="pvl-owner-name ${name ? "" : "none"}">${esc(name || "Chưa giao")}</span><span class="pvl-stage-chev">${ico("chevron-down", 12)}</span></button>`;
    }
    return `<span class="pvl-ownertxt pvx-ownerchip">${ownerAv(name)}<span class="pvl-owner-name ${name ? "" : "none"}">${esc(name || "Chưa nhận")}</span></span>`;
  }
  function ownerChoices() {
    return (state.staff || []).filter((u) => u.is_active !== 0 && (u.user_kind || "internal") === "internal" && u.role !== "viewer" && (u.signup_status || "approved") === "approved");
  }
  function openOwnerPick(btn, r) {
    const items = [{ value: "", label: "Chưa giao" }].concat(ownerChoices().map((u) => ({ value: u.id, label: u.name || u.full_name || u.email })));
    openPop(btn, items, r.primary_owner_id || "", (val) => { if ((r.primary_owner_id || "") !== val) setOwner(r, val, false); });
  }
  async function setOwner(r, val, isUndo) {
    const prev = r.primary_owner_id || "";
    const prevName = r.primary_owner_name || "Chưa giao";
    try {
      const res = await patch(`/api/cases/${r.id}/primary-owner`, { user_id: val || null });
      const nm = (res && res.data && res.data.primary_owner_name) || "Chưa giao";
      if (isUndo) toast("Đã hoàn tác");
      else pvUndoToast(`${r.case_number || "Ca"}: phụ trách ${prevName} → ${nm}`, () => setOwner({ ...r, primary_owner_id: val, primary_owner_name: nm }, prev, true));
      rerender(false);
    } catch (err) { toast(err.message || "Không đổi được người phụ trách"); }
  }

  /* ---------- quyền ---------- */
  function canStage() {
    if (!state.me || !canWrite()) return false;
    if (state.me.role === "admin") return true;
    return (state.me.permissions || []).some((p) => String(p).startsWith("workflow."));
  }

  /* ---------- định dạng ---------- */
  function relTime(iso) {
    if (!iso) return { text: "—", title: "" };
    const t = Date.parse(iso);
    if (Number.isNaN(t)) return { text: d(iso), title: "" };
    const diff = Math.max(0, Date.now() - t);
    const m = Math.floor(diff / 60000);
    const title = new Date(t).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
    if (m < 1) return { text: "Vừa xong", title };
    if (m < 60) return { text: `${m} phút trước`, title };
    const h = Math.floor(m / 60);
    if (h < 24) return { text: `${h} giờ trước`, title };
    const dd = Math.floor(h / 24);
    if (dd < 7) return { text: `${dd} ngày trước`, title };
    return { text: d(iso), title };
  }
  function daysBetween(a, b) {
    const pa = Date.parse(a + "T00:00:00Z");
    const pb = Date.parse(b + "T00:00:00Z");
    return Math.round((pa - pb) / 86400000);
  }
  function routeHtml(r) {
    if (typeof apRouteShort !== "function") return "";
    const t = apRouteShort(r);
    return t ? `<span class="pv-route" title="${esc(apRoute(r))}">${ico("plane", 12)} ${t}</span>` : "";
  }
    function flightInfo(r, today) {
    const t = String(r.travel_date || "").slice(0, 10);
    if (!t) return { html: `<span class="pv18-flight none" title="Chưa có ngày bay">${ico("plane", 13)} Chưa có ngày</span>`, cls: "none" };
    const n = daysBetween(t, today);
    let tail = "";
    let cls = "";
    if (n < 0) { tail = r.stage === "complete" ? "" : " · đã qua"; cls = "past"; }
    else if (n === 0) { tail = " · hôm nay"; cls = "soon"; }
    else if (n <= 7) { tail = ` · còn ${n} ngày`; cls = "soon"; }
    else if (n <= 30) { tail = ` · còn ${n} ngày`; cls = "near"; }
    return { html: `<span class="pv18-flight ${cls}">${ico("plane", 13)} ${d(t)}${tail}</span>`, cls };
  }
  function nextAction(r, today) {
    const cands = [];
    if (r.next_task_title) cands.push({ label: r.next_task_title, due: String(r.next_task_due || "").slice(0, 10), kind: "Việc" });
    if (r.next_milestone_label) cands.push({ label: r.next_milestone_label, due: String(r.next_milestone_due || "").slice(0, 10), kind: "Mốc" });
    if (!cands.length) return null;
    cands.sort((a, b) => (a.due || "9999") < (b.due || "9999") ? -1 : 1);
    const c = cands[0];
    const cls = c.due ? (c.due < today ? "over" : c.due === today ? "today" : "") : "";
    const when = c.due ? (cls === "over" ? `Quá hạn · ${d(c.due)}` : cls === "today" ? "Hôm nay" : d(c.due)) : "Chưa có hạn";
    return { ...c, cls, when };
  }
  function docsBadge(r) {
    const open = Number(r.missing_docs != null ? r.missing_docs : r.checklist_open || 0);
    const over = Number(r.overdue_docs || 0);
    if (!Number(r.checklist_total || 0)) return `<span class="pv18-docs none">Chưa có checklist</span>`;
    if (!open) return `<span class="pv18-docs ok">${ico("check-circle", 13)} Đủ</span>`;
    return `<span class="pv18-docs ${over ? "over" : "warn"}" title="Còn thiếu ${open} giấy tờ${over ? `, ${over} quá hạn` : ""}">${ico("file", 13)} ${open}${over ? ` · ${ico("alert", 12)} ${over}` : ""}</span>`;
  }
  function priorityTag(r) {
    const p = Number(r.priority_score || 0);
    if (p >= 45) return `<span class="pv18-prio high" title="Mức ưu tiên ${p}/100">Gấp</span>`;
    if (p >= 25) return `<span class="pv18-prio mid" title="Mức ưu tiên ${p}/100">Cần chú ý</span>`;
    return "";
  }
  function archPill(r) {
    if (r.hidden_at) return `<span class="pv18-pill pv18-hid">${ico("trash", 12)} Đã xoá</span>`;
    return r.archived_at ? `<span class="pv18-pill pv18-arch">${ico("inbox", 12)} Đã ẩn</span>` : "";
  }
  function stagePill(r) {
    const st = r.stage || r.current_stage;
    const color = (L.stageColor && L.stageColor[st]) || "#e8823f";
    return `<span class="pv18-stage" style="--st:${color}">${esc(L.stage[st] || st)}</span>`;
  }
  function opsPills(r) {
    const bits = [];
    if (r.case_kind === "import") bits.push(`<span class="pv-kind-pill import">Ca nhập</span>`);
    else if (r.case_kind === "domestic") bits.push(`<span class="pv-kind-pill domestic">Bay nội địa</span>`);
    if (!isPartner() && !r.primary_owner_id && !r.archived_at) {
      bits.push(`<span class="pv-claim-pill">Chưa nhận</span>`);
    }
    if (!isPartner() && !r.primary_source && (r.stage || r.current_stage) !== "complete" && !Number(r.is_cancelled || 0)) {
      bits.push(`<span class="pv-hh-miss">Thiếu nguồn HH</span>`);
    }
    return bits.length ? `<div class="pv18-mt pv-ops-pills">${bits.join("")}</div>` : "";
  }
  function petLine(r) {
    const sp = SPECIES[r.pet_species] || "";
    /* v1.50: loài hiện bằng icon (🐶 / 🐱), chữ nằm trong tooltip */
    return `${esc(r.pet_name || "Bé")}${sp ? ` ${typeof pvSpeciesIcon === "function" ? pvSpeciesIcon(r.pet_species) : `<span class="pv18-species">${esc(sp)}</span>`}` : ""}`;
  }

  /* v1.47: tên bước tiếp theo, ví dụ "Gửi báo giá", "Nhận cọc", "Đặt vé", "Đã bay". */
  function nextStageText(r) {
    const cur = r.stage || r.current_stage;
    const fwd = suggestStages(cur)[0];
    return (typeof window.pvNextStageLabel === "function" && window.pvNextStageLabel(cur)) || (L.stage[fwd] || fwd || "Giai đoạn");
  }
  function goNextStage(r) {
    const fwd = suggestStages(r.stage || r.current_stage)[0];
    if (!fwd) { openStageQuick(r); return; }
    if (!canStage()) { toast("Tài khoản này không được chuyển giai đoạn ca"); return; }
    quickTransition(r, fwd);
  }

  /* v1.48: gắn dữ liệu để bấm Gọi / Zalo xong quay lại app thì mời ghi chú nhanh (v34-call). */
  function contactAttrs(r, kind) {
    const info = { customer_id: r.customer_id, customer_name: r.customer_name, case_id: r.id, case_number: r.case_number, phone: r.customer_phone };
    const fn = kind === "zalo" ? window.pvZaloAttrs : window.pvCallAttrs;
    return typeof fn === "function" ? fn(info) : "";
  }
  /* ---------- thao tác nhanh ---------- */
  function quickActions(r, mode) {
    const tel = telHref(r.customer_phone);
    const z = zaloHref(r.customer_phone, r.customer_zalo_id);
    const who = esc(r.pet_name || r.customer_name || "");
    const lab = mode === "card";
    const stageOk = canStage() && r.stage !== "complete" && !Number(r.is_cancelled || 0) && suggestStages(r.stage).length;
    const btn = (inner, label, attrs, off) => off
      ? `<span class="pv18-act is-off" aria-hidden="true">${inner}${lab ? `<span>${label}</span>` : ""}</span>`
      : `${attrs.replace("%L", `aria-label="${label} ${who}" title="${label}"`)}${inner}${lab ? `<span>${label}</span>` : ""}`;
    const parts = [
      btn(ico("phone", 17), "Gọi", `<a class="pv18-act" href="${esc(tel)}" data-direct ${contactAttrs(r, "call")} %L>`, !tel) + (tel ? "</a>" : ""),
      btn(ico("message", 17), "Zalo", `<a class="pv18-act" href="${esc(z)}" target="_blank" rel="noopener" data-direct ${contactAttrs(r, "zalo")} %L>`, !z) + (z ? "</a>" : ""),
      btn(ico("folder", 17), "Chi tiết", `<button type="button" class="pv18-act" data-act="open" data-id="${esc(r.id)}" %L>`, false) + "</button>",
    ];
    if (typeof pvCanClaimCase === "function" && pvCanClaimCase(r)) {
      parts.push(btn(ico("user", 17), typeof pvClaimLabel === "function" ? pvClaimLabel() : "Nhận ca", `<button type="button" class="pv18-act claim" data-act="claim" data-id="${esc(r.id)}" %L>`, false) + "</button>");
    }
    if (canStage()) {
      /* v1.47: nút ghi tên bước tiếp theo; danh sách đủ các bước vẫn ở menu "..." (Chuyển giai đoạn). */
      const nx = stageOk ? nextStageText(r) : "Giai đoạn";
      parts.push(btn(ico("arrow", 17), nx, `<button type="button" class="pv18-act stage" data-act="stagenext" data-id="${esc(r.id)}" %L>`, !stageOk) + (stageOk ? "</button>" : ""));
    }
    if (r.can_hide) {
      parts.push(btn(ico("trash", 17), "Xoá", `<button type="button" class="pv18-act danger" data-act="hide" data-id="${esc(r.id)}" %L>`, false) + "</button>");
    } else if (r.can_restore) {
      parts.push(btn(ico("inbox", 17), "Khôi phục", `<button type="button" class="pv18-act" data-act="unhide" data-id="${esc(r.id)}" %L>`, false) + "</button>");
    }
    if (!lab) parts.push(`<button type="button" class="pv18-act pv18-act-more crm-kebab-btn" data-act="more" data-id="${esc(r.id)}" aria-label="Thao tác khác ${who}" title="Ghi chú, checklist" aria-haspopup="menu">...</button>`);
    return `<div class="pv18-acts ${lab ? "labeled" : ""}">${parts.join("")}</div>`;
  }

  /* v1.17: dòng phụ trách; chưa giao thì hiện rõ. */
  function ptLine(r, mode) {
    if (isPartner()) return "";
    if (r.primary_owner_name) {
      const t = `<span class="pv18-owner-pt" title="Phụ trách chính">${ico("user", 12)} ${esc(r.primary_owner_name)}</span>`;
      return mode === "row" ? `<span class="pv18-sub">${t}</span>` : ` · ${t}`;
    }
    return mode === "row" ? `<span class="pv18-sub pva-none-sub">Chưa nhận</span>` : ` · <span class="pva-none-sub">Chưa nhận</span>`;
  }
  const canBulkAssign = () => typeof pvCanAssignAny === "function" && pvCanAssignAny();

  function ownerGroupClass(rows, i) {
    const cid = rows[i] && rows[i].customer_id;
    if (!cid) return "";
    const prev = i > 0 && rows[i - 1].customer_id === cid;
    const next = i < rows.length - 1 && rows[i + 1].customer_id === cid;
    if (!prev && !next) return "";
    if (!prev) return " is-owner-start";
    if (!next) return " is-owner-end";
    return " is-owner-mid";
  }

  /* ---------- bảng / thẻ ---------- */
  function tableHtml(rows, today) {
    if (!rows.length) return emptyState(ctx.hidden ? "Không có ca đã xoá trong mục này." : ctx.archived ? "Không có ca đã ẩn trong mục này." : activeFilterCount() || ctx.view !== "all" ? "Không có ca khớp bộ lọc." : "Không có ca trong mục này.");
    /* v1.56: bảng gọn kiểu ClickUp — nhóm theo giai đoạn, dòng thấp, nút phụ chỉ hiện khi rê chuột */
    const groups = groupsOf(rows);
    return `<table class="pv18-table pvl-table"><thead><tr>
      <th class="pvc-th-bulk"><span class="sr-only">Chọn</span></th><th class="pvl-c-pet">Khách · bé</th><th class="pvl-c-route">Tuyến bay</th><th class="pvl-c-stage">Giai đoạn</th>${isPartner() ? "" : `<th class="pvl-c-owner">Phụ trách</th>`}<th class="pvl-c-next">Việc tiếp theo</th><th class="pvl-c-docs" title="Giấy tờ còn thiếu">Giấy tờ</th>
      <th class="pv18-th-acts pvl-c-acts"><span class="sr-only">Thao tác</span></th>
    </tr></thead>${groups.map((g) => `<tbody class="pvl-group ${g.collapsed ? "is-collapsed" : ""}" data-group="${g.k}">
      <tr class="pvl-ghead"><td colspan="${isPartner() ? 7 : 8}">${groupHeadHtml(g)}</td></tr>
      ${g.rows.map((r, i) => rowHtml(r, i, g.rows, today)).join("")}
    </tbody>`).join("")}</table>`;
  }
  function rowHtml(r, i, rows, today) {
    const na = nextAction(r, today);
    const up = relTime(r.updated_at);
    const fl = flightInfo(r, today);
    const sn = typeof pvSalName === "function" ? pvSalName(r.customer_name, r.customer_salutation) : { prefix: "", name: r.customer_name || "" };
    const kind = r.case_kind === "import" ? `<span class="pv-kind-pill import">Nhập</span>` : r.case_kind === "domestic" ? `<span class="pv-kind-pill domestic">Nội địa</span>` : "";
    const hhMiss = !isPartner() && !r.primary_source && (r.stage || r.current_stage) !== "complete" && !Number(r.is_cancelled || 0);
    return `<tr class="pv18-row pvl-row${ownerGroupClass(rows, i)}" data-case-row="${esc(r.id)}" data-owner="${esc(r.customer_id || "")}" tabindex="0" aria-label="Mở ca ${esc(r.case_number || "")}" title="Cập nhật ${esc(up.text)}">
        <td class="pvc-td-bulk"><input type="checkbox" class="crm-bulk" data-id="${esc(r.id)}" aria-label="Chọn ${esc(r.case_number || "")}" /></td>
        <td class="pvx-td-pet"><div class="pvx-td-head"><button type="button" class="pvx-owner" data-pvx-cust="${esc(r.customer_id || "")}">${sn.prefix ? `<span class="pvx-sal">${esc(sn.prefix)}</span>` : ""}<span class="pvx-owner-name">${esc(sn.name)}</span></button><span class="pvx-cnum">${esc(r.case_number || "")}</span></div>${typeof pvReqOwnerHtml === "function" ? `<div class="pvr-ownerline" data-pvx-ownreq="${esc(r.id)}" role="button" tabindex="0" title="Xem việc của khách">${pvReqOwnerHtml(r)}</div>` : ""}${petsListHtml(r)}</td>
        <td><div class="pvx-route-inline">${flagRouteHtml(r)}<span class="pvl-dest">${esc(shortDest(r.destination_name || "") || "—")}</span>${kind}</div><div class="pvl-sub">${fl.html}</div></td>
        <td><div class="pvl-stagecell">${archPill(r)}${stagePickHtml(r)}${priorityTag(r)}${hhMiss ? `<span class="pvl-warn" title="Thiếu nguồn chia HH (cần trước khi Hoàn tất)">${ico("alert", 13)}</span>` : ""}</div></td>
        ${isPartner() ? "" : `<td><div class="pvx-staffcell">${staffStackHtml(r)}<span class="pvx-staffname ${r.primary_owner_name ? "" : "none"}">${esc(r.primary_owner_name || (typeof pvCanClaimCase === "function" && pvCanClaimCase(r) ? "" : "Chưa nhận"))}</span>${!(typeof pvIsAdmin === "function" && pvIsAdmin()) && typeof pvCanClaimCase === "function" && pvCanClaimCase(r) ? `<button type="button" class="pvl-claim" data-act="claim" data-id="${esc(r.id)}">${ico("user", 13)} Nhận ca</button>` : ""}</div></td>`}
        <td>${na ? `<div class="pvx-remind ${na.cls}">${ico(na.cls === "over" ? "alert" : na.cls === "today" ? "clock" : "bell", 14)}<span class="pvx-remind-text"><b>${esc(na.label)}</b> · ${esc(na.when)}</span></div>` : `<span class="pvl-sub">—</span>`}</td>
        <td>${Number(r.checklist_total || 0) ? docsBadge(r) : `<span class="pvl-sub" title="Chưa có checklist giấy tờ">—</span>`}</td>
        <td class="pv18-td-acts pvl-td-acts">${hoverActions(r)}</td>
      </tr>`;
  }
  function hoverActions(r) {
    const tel = telHref(r.customer_phone);
    const z = zaloHref(r.customer_phone, r.customer_zalo_id);
    const who = esc(r.pet_name || r.customer_name || "");
    const st = r.stage || r.current_stage;
    const stageOk = canStage() && st !== "complete" && !Number(r.is_cancelled || 0) && suggestStages(st).length && !r.archived_at;
    const nx = stageOk ? nextStageText(r) : "";
    return `<div class="pvl-acts">
      ${tel ? `<a class="pvl-ab" href="${esc(tel)}" data-direct ${contactAttrs(r, "call")} aria-label="Gọi ${who}" title="Gọi">${ico("phone", 15)}</a>` : ""}
      ${z ? `<a class="pvl-ab" href="${esc(z)}" target="_blank" rel="noopener" data-direct ${contactAttrs(r, "zalo")} aria-label="Zalo ${who}" title="Zalo">${ico("message", 15)}</a>` : ""}
      ${stageOk ? `<button type="button" class="pvl-ab pvl-next" data-act="stagenext" data-id="${esc(r.id)}" title="Chuyển sang bước ${esc(nx)}" aria-label="Chuyển ${who} sang ${esc(nx)}">→ ${esc(nx)}</button>` : ""}
      ${r.can_hide ? `<button type="button" class="pvl-ab danger" data-act="hide" data-id="${esc(r.id)}" title="Xoá ca quá hạn" aria-label="Xoá ${who}">${ico("trash", 15)}</button>` : ""}
      ${r.can_restore ? `<button type="button" class="pvl-ab" data-act="unhide" data-id="${esc(r.id)}" title="Khôi phục" aria-label="Khôi phục ${who}">${ico("inbox", 15)}</button>` : ""}
      <button type="button" class="pvl-ab crm-kebab-btn" data-act="more" data-id="${esc(r.id)}" aria-label="Thao tác khác ${who}" title="Thêm" aria-haspopup="menu">${ico("more", 15)}</button>
    </div>`;
  }
  function cardPrimary(r) {
    const who = esc(r.pet_name || r.customer_name || "");
    const canClaim = typeof pvCanClaimCase === "function" && pvCanClaimCase(r);
    const stageOk = canStage() && r.stage !== "complete" && !Number(r.is_cancelled || 0) && suggestStages(r.stage).length;
    if (canClaim) {
      return `<button type="button" class="pv18-act claim primary-act" data-act="claim" data-id="${esc(r.id)}" aria-label="${typeof pvClaimLabel === "function" ? pvClaimLabel() : "Nhận ca"} ${who}" title="${typeof pvClaimLabel === "function" ? pvClaimLabel() : "Nhận ca"}">${ico("user", 17)}<span>${typeof pvClaimLabel === "function" ? pvClaimLabel() : "Nhận ca"}</span></button>`;
    }
    if (stageOk) {
      const nx = nextStageText(r);
      return `<span class="pv18-stage-split"><button type="button" class="pv18-act stage primary-act" data-act="stagenext" data-id="${esc(r.id)}" aria-label="Chuyển ${who} sang bước ${esc(nx)}" title="Chuyển sang bước ${esc(nx)}"><span>→ ${esc(nx)}</span></button><button type="button" class="pv18-act stage pv18-stage-pick" data-act="stage" data-id="${esc(r.id)}" aria-label="Chọn giai đoạn khác cho ${who}" title="Chọn giai đoạn khác">${ico("chevron-down", 16)}</button></span>`;
    }
    return `<button type="button" class="pv18-act primary-act" data-act="open" data-id="${esc(r.id)}" aria-label="Chi tiết ${who}" title="Chi tiết">${ico("folder", 17)}<span>Chi tiết</span></button>`;
  }
  /* v1.55: thẻ ca kiểu mới
       [cờ nước đi]   MS. Tên chủ           (bấm tên → trang khách)
       [↓ hoặc ⇅ ]    – Bé 1 · BE-0012      (bấm bé → trang bé)
       [cờ nước đến]  – Bé 2 · *2345
     Nhắc việc 1 hàng, icon đầu dòng. Bấm chỗ khác của thẻ → mở ca. */
  function reminderHtml(r, today) {
    const na = nextAction(r, today);
    if (na) {
      const icon = na.cls === "over" ? "alert" : na.cls === "today" ? "clock" : "bell";
      return `<div class="pvx-remind ${na.cls}">${ico(icon, 14)}<span class="pvx-remind-text"><b>${esc(na.label)}</b> · ${esc(na.when)}</span></div>`;
    }
    const fl = flightInfo(r, today);
    return `<div class="pvx-remind ${fl.cls || ""}">${fl.html}</div>`;
  }
  function flagRouteHtml(r) {
    /* v1.58: cờ + mã sân bay (3 chữ) ở trên và dưới, giữa là máy bay bay từ trên xuống; khứ hồi thêm chiều về */
    const from = typeof pvFlag === "function" ? pvFlag(r.route_from) : "";
    const to = typeof pvFlag === "function" ? pvFlag(r.route_to, r.destination_name) : "";
    const rt = Number(r.round_trip || 0) === 1;
    const plane = (cls) => `<svg class="pvx-plane ${cls}" viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="currentColor" d="M12 2c.8 0 1.5.7 1.5 1.5V9l7 4v2l-7-2v4.5l2 1.5v1.5L12 19.5 8.5 20.5V19l2-1.5V13l-7 2v-2l7-4V3.5C10.5 2.7 11.2 2 12 2z"/></svg>`;
    const code = (c) => (c ? `<span class="pvx-iata">${esc(c)}</span>` : "");
    return `<div class="pvx-route${rt ? " is-rt" : ""}" data-pvx-route="${esc(r.id)}" role="button" tabindex="0" title="Xem / sửa sân bay và chặng bay" aria-label="${rt ? "Khứ hồi" : "Một chiều"}: ${esc(r.route_from_iata || r.route_from || "?")} đến ${esc(r.route_to_iata || r.destination_name || r.route_to || "?")}">
      <span class="pvx-stop">${from}${code(r.route_from_iata)}</span>
      <span class="pvx-arrow" title="${rt ? "Khứ hồi" : "Một chiều"}${r.transit_airport ? ` · quá cảnh ${esc(r.transit_airport)}` : ""}">${plane("down")}${rt ? plane("up") : ""}${r.transit_airport ? `<span class="pvx-via" aria-label="Quá cảnh ${esc(r.transit_airport)}">${esc(r.transit_airport)}</span>` : ""}</span>
      <span class="pvx-stop">${to}${code(r.route_to_iata)}</span>
      ${typeof pvCountdown === "function" ? pvCountdown(r.travel_date, { done: r.current_stage === "complete" || Number(r.is_cancelled || 0) === 1, cls: "pvx-cd" }) : ""}
    </div>`;
  }
  function petsListHtml(r) {
    const pets = Array.isArray(r.pets) && r.pets.length ? r.pets : [{ id: r.pet_id, name: r.pet_name, species: r.pet_species }];
    return `<ul class="pvx-pets">${pets.filter((p) => p && p.name).map((p) => {
      const sid = typeof pvPetShortId === "function" ? pvPetShortId(p) : { text: "" };
      const sp = p.photo_id
        ? `<img class="pvl-petpic" src="/api/pets/${encodeURIComponent(p.id)}/photo?v=${encodeURIComponent(p.photo_id)}" alt="" loading="lazy" width="20" height="20" />`
        : (typeof pvSpeciesIcon === "function" ? pvSpeciesIcon(p.species) : "");
      const req = Array.isArray(r.req_items) && typeof pvReqPetHtml === "function" ? pvReqPetHtml(r, p) : "";
      return `<li><button type="button" class="pvx-pet${req ? " has-req" : ""}" ${p.id ? `data-pvx-pet="${esc(p.id)}"` : "disabled"} aria-label="Xem ${esc(pvbe(p.name))}">
        ${sp}<span class="pvx-pet-name">${esc(p.name)}${p.sex === "male" ? `<span class="pv-sex m" title="Đực" aria-label="Đực">♂</span>` : p.sex === "female" ? `<span class="pv-sex f" title="Cái" aria-label="Cái">♀</span>` : ""}</span>${req ? `<span class="pvx-pet-req">${req}</span>` : ""}${sid.text ? `<span class="pvx-pid pv-pid${sid.chip ? " is-chip" : ""}" title="${sid.chip ? `Chip ${esc(sid.full)}` : "Mã tạm (chưa có chip)"}">${esc(sid.text)}</span>` : ""}
      </button></li>`;
    }).join("")}</ul>`;
  }
  window.pvPetsListHtml = petsListHtml;
  function cardHtml(r, today, groupCls) {
    const tel = telHref(r.customer_phone);
    const z = zaloHref(r.customer_phone, r.customer_zalo_id);
    const swipe = `${tel ? `<a class="pv18-swipe-act call" href="${esc(tel)}" data-direct ${contactAttrs(r, "call")} aria-label="Gọi">${ico("phone", 18)}<span>Gọi</span></a>` : ""}` +
      `${z ? `<a class="pv18-swipe-act zalo" href="${esc(z)}" target="_blank" rel="noopener" data-direct ${contactAttrs(r, "zalo")} aria-label="Zalo">${ico("message", 18)}<span>Zalo</span></a>` : ""}`;
    const sn = typeof pvSalName === "function" ? pvSalName(r.customer_name, r.customer_salutation) : { prefix: "", name: r.customer_name || "" };
    return `<article class="pv18-card pv18-swipe pvx-card${groupCls || ""}" data-case-row="${esc(r.id)}" data-owner="${esc(r.customer_id || "")}">
      <div class="pv18-swipe-actions">${swipe || `<span class="pv18-swipe-empty">Không có số gọi</span>`}</div>
      <div class="pv18-swipe-front">
        <div class="pvx-grid">
          <div class="pvx-rail"><input type="checkbox" class="crm-bulk" data-id="${esc(r.id)}" aria-label="Chọn ${esc(r.case_number || "")}" />${flagRouteHtml(r)}</div>
          <span class="pvx-ownerwrap"><button type="button" class="pvx-owner" data-pvx-cust="${esc(r.customer_id || "")}" aria-label="Mở khách ${esc(r.customer_name || "")}">${sn.prefix ? `<span class="pvx-sal">${esc(sn.prefix)}</span>` : ""}<span class="pvx-owner-name">${esc(sn.name)}</span></button>${staffStackHtml(r)}</span>
          <button type="button" class="pv18-more crm-kebab-btn pvx-kebab" data-act="more" data-id="${esc(r.id)}" aria-label="Thao tác khác" aria-haspopup="menu">...</button>
          ${typeof pvReqOwnerHtml === "function" ? `<div class="pvr-ownerline" data-pvx-ownreq="${esc(r.id)}" role="button" tabindex="0" title="Xem việc của khách">${pvReqOwnerHtml(r)}</div>` : ""}
          ${petsListHtml(r)}
          <div class="pvx-row pvx-status">${archPill(r)}${stagePickHtml(r)}<span class="pvx-cnum">${esc(r.case_number || "")}</span></div>
          ${reminderHtml(r, today)}
          <div class="pv18-acts labeled pvx-acts">${cardPrimary(r)}</div>
        </div>
      </div>
    </article>`;
  }

  /* ---------- v1.48: gom ca theo chuyến (cùng ba mẹ + cùng ngày bay) trên điện thoại ---------- */
  function tripGroups(rows) {
    const map = new Map();
    const order = [];
    rows.forEach((r) => {
      const key = r.customer_id ? `${r.customer_id}|${String(r.travel_date || "").slice(0, 10) || "none"}` : `solo|${r.id}`;
      if (!map.has(key)) { map.set(key, []); order.push(key); }
      map.get(key).push(r);
    });
    return order.map((k) => map.get(k));
  }
  function tripCardHtml(list, today, groupCls) {
    const r0 = list[0];
    const fl = flightInfo(r0, today);
    const stages = new Set(list.map((r) => r.stage || r.current_stage));
    const sameStage = stages.size === 1;
    const tel = telHref(r0.customer_phone);
    const z = zaloHref(r0.customer_phone, r0.customer_zalo_id);
    const allOk = sameStage && list.every((r) => canStage() && r.stage !== "complete" && !Number(r.is_cancelled || 0) && suggestStages(r.stage).length && !(typeof pvCanClaimCase === "function" && pvCanClaimCase(r)));
    const nx = allOk ? nextStageText(r0) : "";
    const sn0 = typeof pvSalName === "function" ? pvSalName(r0.customer_name, r0.customer_salutation) : { prefix: "", name: r0.customer_name || "" };
    const pets = list.map((r) => {
      const na = nextAction(r, today);
      return `<div class="pv18-trip-pet pvx-sub" data-case-row="${esc(r.id)}" tabindex="0" aria-label="Mở ca ${esc(r.case_number || "")}">
        <input type="checkbox" class="crm-bulk" data-id="${esc(r.id)}" aria-label="Chọn ${esc(r.case_number || "")}" />
        <div class="pvx-row pvx-subrow">${sameStage ? "" : stagePill(r)}${staffStackHtml(r)}<span class="pvx-cnum">${esc(r.case_number || "")}</span></div>
        ${typeof pvReqOwnerHtml === "function" ? `<div class="pvr-ownerline" data-pvx-ownreq="${esc(r.id)}" role="button" tabindex="0" title="Xem việc của khách">${pvReqOwnerHtml(r)}</div>` : ""}
        ${petsListHtml(r)}
        ${allOk ? "" : `<div class="pvx-subact">${cardPrimary(r)}</div>`}
        ${na && na.cls === "over" ? reminderHtml(r, today) : ""}
      </div>`;
    }).join("");
    return `<article class="pv18-card pv18-trip pvx-card${groupCls || ""}" data-trip="${esc(list.map((r) => r.id).join(","))}">
      <div class="pvx-grid">
        <div class="pvx-rail">${flagRouteHtml(r0)}</div>
        <button type="button" class="pvx-owner" data-pvx-cust="${esc(r0.customer_id || "")}" aria-label="Mở khách ${esc(r0.customer_name || "")}">${sn0.prefix ? `<span class="pvx-sal">${esc(sn0.prefix)}</span>` : ""}<span class="pvx-owner-name">${esc(sn0.name)}</span></button>
        <span class="pvx-meta">${list.length} ca chưa gộp</span>
        <div class="pvx-row pvx-status">${sameStage ? stagePill(r0) : `<span class="pv18-stage" style="--st:#9a8b7d">Nhiều giai đoạn</span>`}</div>
        <div class="pvx-remind ${fl.cls || ""}">${fl.html}</div>
        <div class="pv18-trip-pets pvx-subs">${pets}</div>
      ${canWrite() && !isPartner() && new Set(list.map((r) => (r.destination_template_id && r.destination_template_id !== "dst_other" ? r.destination_template_id : r.destination_name || "")).filter((x) => x && !/Nước khác/i.test(x))).size <= 1 ? `<button type="button" class="pv18-trip-merge pvx-wide" data-trip-merge="${esc(list.map((r) => r.id).join(","))}" title="Gộp các ca này thành 1 ca (1 báo giá cho cả chuyến)">${ico("swap", 14)} Gộp thành 1 ca</button>` : ""}
      <div class="pv18-acts labeled pv18-trip-acts pvx-acts">
        ${tel ? `<a class="pv18-act" href="${esc(tel)}" data-direct ${contactAttrs(r0, "call")} aria-label="Gọi ${esc(r0.customer_name || "")}" title="Gọi">${ico("phone", 18)}<span class="sr-only">Gọi</span></a>` : ""}
        ${z ? `<a class="pv18-act" href="${esc(z)}" target="_blank" rel="noopener" data-direct ${contactAttrs(r0, "zalo")} aria-label="Zalo ${esc(r0.customer_name || "")}" title="Zalo">${ico("message", 18)}<span class="sr-only">Zalo</span></a>` : ""}
        ${allOk ? `<button type="button" class="pv18-act stage primary-act" data-trip-next="${esc(list.map((r) => r.id).join(","))}" aria-label="Chuyển cả ${list.length} bé sang bước ${esc(nx)}"><span>→ ${esc(nx)} (cả ${list.length} bé)</span></button>` : ""}
      </div>
      </div>
    </article>`;
  }
  function cardsHtml(rows, today) {
    /* v1.56: thẻ chia nhóm theo giai đoạn, gập/mở được (nhóm Đã bay gập sẵn) */
    return groupsOf(rows).map((g) => `<section class="pvl-cgroup ${g.collapsed ? "is-collapsed" : ""}" data-group="${g.k}">
      <div class="pvl-cghead">${groupHeadHtml(g)}</div>
      <div class="pvl-cgbody">${tripGroups(g.rows).map((list) => (list.length > 1 ? tripCardHtml(list, today, "") : cardHtml(list[0], today, ""))).join("")}</div>
    </section>`).join("");
  }
  /* v1.52: gộp các ca của cùng chuyến thành 1 ca (giữ ca ở bước xa nhất, rồi ca tạo sớm nhất) */
  const STAGE_ORDER = ["lead", "consult_quote", "deposit", "documents", "operation", "flight", "complete"];
  async function tripMerge(ids) {
    const list = ids.map((id) => findRow(id)).filter(Boolean);
    if (list.length < 2) return;
    const target = [...list].sort((a, b) => STAGE_ORDER.indexOf(b.stage || b.current_stage) - STAGE_ORDER.indexOf(a.stage || a.current_stage) || String(a.created_at || "").localeCompare(String(b.created_at || "")))[0];
    const others = list.filter((r) => r.id !== target.id);
    if (!(await pvConfirm(`Gộp ${others.map((r) => `${r.case_number} (${r.pet_name || ""})`).join(", ")} vào ca ${target.case_number}?\nCả chuyến sẽ còn 1 ca, 1 báo giá; các ca kia được ẩn (không xoá).`))) return;
    try {
      const r = await post(`/api/cases/${target.id}/merge`, { source_ids: others.map((x) => x.id) });
      toast(`Đã gộp thành ca ${r.data.case_number}`);
      (r.data.notes || []).forEach((n) => toast(n));
      rerender(false);
    } catch (err) { toast(err.message); }
  }
  async function tripNext(ids) {
    const list = ids.map((id) => findRow(id)).filter(Boolean);
    if (!list.length) return;
    const fwd = suggestStages(list[0].stage || list[0].current_stage)[0];
    if (!fwd) return;
    const label = (L.stage && L.stage[fwd]) || fwd;
    if (!(await pvConfirm(`Chuyển cả ${list.length} bé (${list.map((r) => r.pet_name || r.case_number).join(", ")}) sang bước "${label}"?`))) return;
    let ok = 0;
    const fails = [];
    for (const r of list) {
      try { await post(`/api/cases/${r.id}/transition`, { to_stage: fwd }); ok++; }
      catch (err) { fails.push(`${r.pet_name || r.case_number}: ${err.message || "lỗi"}`); }
    }
    toast(fails.length ? `Đã chuyển ${ok}/${list.length} bé. Chưa chuyển được: ${fails.join("; ")}. Mở từng ca để xử lý.` : `Đã chuyển cả ${ok} bé sang "${label}"`);
    rerender(false);
    if (typeof refresh === "function") try { refresh(); } catch { /* */ }
  }

  /* ---------- bộ lọc ---------- */
  function destOptions() {
    const list = (state.destinations || []).filter((x) => x.is_active !== 0);
    return [["", "Tất cả"]].concat(list.map((x) => [x.id, shortDest(x.country_name || x.country_code)]));
  }
  function salesOptions() {
    const staff = (state.staff || []).filter((u) => ["sales", "admin"].includes(u.role));
    return [["", "Tất cả"], ["me", "Ca của tôi"], ["none", "Chưa giao"]].concat(staff.map((u) => [u.id, u.name]));
  }
  function optLabel(opts, v) { const o = opts.find((x) => x[0] === v); return o ? o[1] : "Tất cả"; }
  function filterBar() {
    const chips = [
      ["kind", "Loại ca", KIND_OPTS],
      ...(isPartner() ? [] : [["sales", "Phụ trách", salesOptions()]]),
      ["docs", "Giấy tờ", DOCS_OPTS],
      ["flight", "Ngày bay", FLIGHT_OPTS],
    ];
    const chipHtml = chips.map(([k, name, opts]) => {
      const on = Boolean(ctx[k]);
      const val = on ? optLabel(opts, ctx[k]) : "Tất cả";
      return `<button type="button" class="pv18-chip ${on ? "active" : ""}" data-fk="${k}" aria-haspopup="listbox" aria-expanded="false" aria-label="Lọc theo ${name}, đang chọn ${esc(val)}">${ico("filter", 14)} <span>${esc(name)}:</span> <b>${esc(val)}</b></button>`;
    }).join("");
    const n = activeFilterCount();
    return `<div class="pv18-filters" id="pv18Filters" role="toolbar" aria-label="Lọc danh sách ca">
      <div class="pv18-chiprow">${chipHtml}
        <button type="button" class="pv18-chip ${ctx.due === "today" ? "active" : ""}" data-fk="due-today" aria-pressed="${ctx.due === "today" ? "true" : "false"}">${ico("calendar", 14)} <span>Việc hôm nay</span></button>
        <button type="button" class="pv18-chip ${ctx.due === "overdue" ? "active" : ""}" data-fk="due-overdue" aria-pressed="${ctx.due === "overdue" ? "true" : "false"}">${ico("alert", 14)} <span>Quá hạn</span></button>
        ${isPartner() ? "" : `<button type="button" class="pv18-chip pva-unchip ${ctx.sales === "none" ? "active" : ""}" data-fk="unassigned" aria-pressed="${ctx.sales === "none" ? "true" : "false"}">${ico("alert", 14)} <span>Chưa giao</span></button>`}
        ${isPartner() ? "" : `<button type="button" class="pv18-chip pva-claimchip ${ctx.unclaimed ? "active" : ""}" data-fk="unclaimed" aria-pressed="${ctx.unclaimed ? "true" : "false"}">${ico("user", 14)} <span>Chưa nhận</span></button>`}
        <button type="button" class="pv18-chip pv18-archchip ${ctx.archived ? "active" : ""}" data-fk="archived" aria-pressed="${ctx.archived ? "true" : "false"}" aria-label="Xem ca đã ẩn">${ico("inbox", 14)} <span>Đã ẩn</span>${archivedCount ? ` <b>${archivedCount}</b>` : ""}</button>
        ${typeof pvIsAdminHiddenView === "function" && pvIsAdminHiddenView() ? `<button type="button" class="pv18-chip pv18-hidchip ${ctx.hidden ? "active" : ""}" data-fk="hidden" aria-pressed="${ctx.hidden ? "true" : "false"}" aria-label="Xem ca đã xoá">${ico("trash", 14)} <span>Ca đã xoá</span>${hiddenCount ? ` <b>${hiddenCount}</b>` : ""}</button>` : ""}
        <button type="button" class="pv18-chip pv18-sortchip" data-fk="sort" aria-haspopup="listbox" aria-label="Sắp xếp, đang chọn ${esc(optLabel(SORTS, ctx.sort))}">${ico("sort", 14)} <span>Sắp xếp:</span> <b>${esc(optLabel(SORTS, ctx.sort))}</b></button>
        ${canBulkAssign() && !ctx.archived && !ctx.hidden ? `<button type="button" class="pv18-chip ${state.caseBulk ? "active" : ""}" id="pv18Bulk" aria-pressed="${state.caseBulk ? "true" : "false"}">${ico("check", 14)} <span>Chọn nhiều</span></button>` : ""}
        ${n ? `<button type="button" class="pv18-clear" id="pv18Clear">Xóa lọc (${n})</button>` : ""}
      </div>
    </div>
    <div class="crm-bulkbar" id="caseBulkBar">
      <span class="small muted" id="caseBulkN">Đã chọn 0</span>
      <button type="button" class="secondary small" id="caseBulkAll">Chọn tất cả</button>
      <button type="button" class="primary small" id="caseBulkAssign">${ico("user", 14)} Gán phụ trách</button>
    </div>`;
  }

  function filterSheetHtml() {
    const n = activeFilterCount();
    const tabOpts = [["all", "Tất cả giai đoạn"]].concat(WORK_TABS.map(([k, lab]) => [k, lab]));
    const sel = (opts, cur) => opts.map(([v, l]) => `<option value="${esc(v)}" ${String(cur || "") === String(v) ? "selected" : ""}>${esc(l)}</option>`).join("");
    return `<div class="pv18-fsheet" id="pv18FilterSheet" hidden>
        <div class="pv18-fsheet-card" role="dialog" aria-label="Lọc danh sách ca">
          <div class="pv18-fsheet-head"><h3>Lọc</h3><button type="button" class="ghost pv-x" id="pv18FilterClose" aria-label="Đóng">×</button></div>
          <label>Giai đoạn<select id="pv18f-tab">${sel(tabOpts, ctx.tab)}</select></label>
          <label>Loại ca<select id="pv18f-kind">${sel(KIND_OPTS, ctx.kind)}</select></label>
          ${typeof pvCountrySheetField === "function" ? pvCountrySheetField("pv18f-dest", ctx.dest) : `<label>Nước đến<select id="pv18f-dest">${sel(destOptions(), ctx.dest)}</select></label>`}
          ${isPartner() ? "" : `<label>Phụ trách<select id="pv18f-sales">${sel(salesOptions(), ctx.sales)}</select></label>`}
          <label>Giấy tờ<select id="pv18f-docs">${sel(DOCS_OPTS, ctx.docs)}</select></label>
          <label>Ngày bay<select id="pv18f-flight">${sel(FLIGHT_OPTS, ctx.flight)}</select></label>
          ${isPartner() ? "" : `<label class="check"><input type="checkbox" id="pv18f-unclaimed" ${ctx.unclaimed ? "checked" : ""}/> Chưa nhận</label>`}
          <label class="check"><input type="checkbox" id="pv18f-archived" ${ctx.archived ? "checked" : ""}/> Đã ẩn</label>
          ${typeof pvIsAdminHiddenView === "function" && pvIsAdminHiddenView() ? `<label class="check"><input type="checkbox" id="pv18f-hidden" ${ctx.hidden ? "checked" : ""}/> Ca đã xoá</label>` : ""}
          <label>Sắp xếp<select id="pv18f-sort">${sel(SORTS, ctx.sort)}</select></label>
          <div class="row-actions">
            <button type="button" class="secondary" id="pv18FilterClear">Xóa lọc</button>
            <button type="button" class="primary" id="pv18FilterApply">Xem kết quả</button>
          </div>
        </div>
      </div>`;
  }
  function openFilterSheet(on) {
    const sheet = $("pv18FilterSheet");
    const btn = $("pv18FilterBtn");
    if (!sheet) return;
    sheet.hidden = !on;
    if (btn) btn.setAttribute("aria-expanded", on ? "true" : "false");
    document.body.classList.toggle("pv18-fsheet-open", !!on);
  }
  function applyFilterSheet() {
    const val = (id) => { const el = $(id); return el ? el.value : ""; };
    ctx.tab = val("pv18f-tab") || "all";
    ctx.due = "";
    ctx.kind = val("pv18f-kind");
    ctx.dest = val("pv18f-dest");
    if ($("pv18f-sales")) ctx.sales = val("pv18f-sales");
    ctx.docs = val("pv18f-docs");
    ctx.flight = val("pv18f-flight");
    ctx.sort = val("pv18f-sort") || "updated_at";
    const u = $("pv18f-unclaimed");
    ctx.unclaimed = u && u.checked ? "1" : "";
    const a = $("pv18f-archived");
    ctx.archived = a && a.checked ? "1" : "";
    const hid = $("pv18f-hidden");
    ctx.hidden = hid && hid.checked ? "1" : "";
    if (ctx.hidden) ctx.archived = "";
    if (ctx.archived) ctx.hidden = "";
    openFilterSheet(false);
    rerender(true);
  }

  function chipOptions(k) {
    if (k === "kind") return KIND_OPTS;
    if (k === "dest") return destOptions();
    if (k === "sales") return salesOptions();
    if (k === "docs") return DOCS_OPTS;
    if (k === "flight") return FLIGHT_OPTS;
    if (k === "sort") return SORTS;
    return [];
  }

  /* ---------- vị trí cuộn ---------- */
  function visibleList() {
    return document.querySelector(isDesk() ? "#view-cases .pv18-table" : "#view-cases .pv18-cards");
  }
  function topVisibleId() {
    const root = visibleList();
    if (!root) return null;
    const items = root.querySelectorAll("[data-case-row]");
    for (const it of items) {
      const b = it.getBoundingClientRect();
      if (b.bottom > 90) return it.dataset.caseRow;
    }
    return null;
  }
  let suppressAnchorUntil = 0;
  function rememberAnchor() {
    if (state.view !== "cases" || Date.now() < suppressAnchorUntil) return;
    const id = topVisibleId();
    try { sessionStorage.setItem(ANCHOR_KEY, JSON.stringify({ id, ctx: JSON.stringify(ctx), y: window.scrollY })); } catch { /* */ }
  }
  function restoreAnchor() {
    let a = null;
    try { a = JSON.parse(sessionStorage.getItem(ANCHOR_KEY) || "null"); } catch { a = null; }
    if (!a || a.ctx !== JSON.stringify(ctx)) return;
    if (!a.id) { if (a.y) window.scrollTo(0, a.y); return; }
    const root = visibleList();
    const el = root && root.querySelector(`[data-case-row="${CSS.escape(a.id)}"]`);
    if (el) {
      const top = el.getBoundingClientRect().top + window.scrollY - (isDesk() ? 96 : 120);
      window.scrollTo(0, Math.max(0, top));
    }
  }

  /* ---------- render ---------- */
  async function renderCasesV18(opts) {
    const el = $("view-cases");
    if (!ctx) ctx = readCtx();
    ctx.q = ""; // v1.12: chỉ còn ô tìm chung ở đầu trang; danh sách lọc bằng chip.
    if (typeof pvPublishDestFilter === "function") pvPublishDestFilter(ctx.dest);
    saveCtx();
    const params = new URLSearchParams({ sort: ctx.sort, dir: ctx.sort === "updated_at" || ctx.sort === "priority" ? "desc" : "asc" });
    if (ctx.tab && ctx.tab !== "all") params.set("work_tab", ctx.tab);
    for (const k of ["q", "dest", "sales", "docs", "flight", "due", "kind"]) if (ctx[k]) params.set(k === "kind" ? "case_kind" : k, ctx[k]);
    const vp = viewParams(ctx.view);
    for (const k of Object.keys(vp)) params.set(k, vp[k]); // v1.56: tab xem ghi đè bộ lọc cùng loại
    if (ctx.archived) params.set("archived", "1");
    if (ctx.hidden) params.set("hidden", "1");
    if (ctx.unclaimed) params.set("unclaimed", "1");
    const reqPath = `/api/cases?${params.toString()}`;
    const paint = (res) => {
    const rows = res.data || [];
    lastRows = rows;
    archivedCount = Number(res.archived_count || 0);
    hiddenCount = Number(res.hidden_count || 0);
    const counts = res.work_counts || {};
    if (ctx.archived && !rows.length && !(opts && opts.noJump)) {
      // Vừa bật "Đã ẩn" mà mục hiện tại trống: nhảy sang mục đầu tiên có ca lưu trữ.
      const hit = WORK_TABS.map((t) => t[0]).find((k) => Number(counts[k] || 0) > 0);
      if (hit && hit !== ctx.tab) { ctx.tab = hit; return renderCasesV18({ ...(opts || {}), noJump: true }); }
    }
    const today = todayVNClient();
    const todayN = Number((res.due_counts && res.due_counts.today) || 0);
    const overdue = Number((res.due_counts && res.due_counts.overdue) || 0);
    const fn = activeFilterCount();
    const nRows = `${rows.length}${rows.length >= 200 ? "+" : ""}`;
    /* v1.56: một thanh chung cho máy tính và điện thoại: tiêu đề + tab xem + nút Lọc / Sắp xếp */
    const views = viewDefs().map(([k, lab, ic]) => {
      const n = k === "today" ? todayN : k === "overdue" ? overdue : 0;
      return `<button type="button" class="pvl-view ${ctx.view === k ? "active" : ""}" data-viewk="${k}" aria-pressed="${ctx.view === k ? "true" : "false"}">${ico(ic, 14)}<span>${esc(lab)}</span>${n ? `<b class="pvl-vn ${k === "overdue" ? "over" : ""}">${n}</b>` : ""}</button>`;
    }).join("");
    const bulkOk = canBulkAssign() && !ctx.archived && !ctx.hidden;
    el.innerHTML = `
      <div class="pv18-cases pvl">
        <div class="pvl-head">
          <h2>Ca</h2><span class="pvl-count">${nRows}</span>
          <div class="pvl-tools">
            <button type="button" class="pvl-tool ${boardOn() ? "active" : ""}" id="pvlBoard" aria-pressed="${boardOn() ? "true" : "false"}" title="${boardOn() ? "Xem dạng danh sách" : "Xem dạng bảng theo giai đoạn"}">${ico(boardOn() ? "checklist" : "layout", 15)}<span class="pvb-tog-t">${boardOn() ? "Danh sách" : "Bảng"}</span></button>
            <button type="button" class="pvl-tool" id="pvlLegend" aria-label="Chú thích biểu tượng" title="Chú thích biểu tượng">?</button>
            <button type="button" class="pvl-tool" id="pvlSort" aria-haspopup="listbox" aria-label="Sắp xếp: ${esc(optLabel(SORTS, ctx.sort))}">${ico("sort", 15)}<span class="pvl-tool-t">${esc(optLabel(SORTS, ctx.sort))}</span></button>
            <button type="button" class="pvl-tool ${fn ? "active" : ""}" id="pv18FilterBtn" aria-haspopup="dialog" aria-expanded="false" aria-controls="pv18FilterSheet">${ico("filter", 15)}<span>Lọc</span>${fn ? `<b class="pv18-filter-n">${fn}</b>` : ""}</button>
            ${bulkOk ? `<button type="button" class="pvl-tool pvl-bulkbtn ${state.caseBulk ? "active" : ""}" id="pv18Bulk" aria-pressed="${state.caseBulk ? "true" : "false"}">${ico("check", 15)}<span class="pvl-tool-t">Chọn nhiều</span></button>` : ""}
          </div>
        </div>
        <div class="pvl-views" role="toolbar" aria-label="Xem nhanh">${views}</div>
        ${typeof pvCountryFilterBar === "function" ? pvCountryFilterBar(ctx.dest) : ""}
        ${filterSheetHtml()}
        <div class="crm-bulkbar" id="caseBulkBar">
          <span class="small muted" id="caseBulkN">Đã chọn 0</span>
          <button type="button" class="secondary small" id="caseBulkAll">Chọn tất cả</button>
          <button type="button" class="primary small" id="caseBulkAssign">${ico("user", 14)} Gán phụ trách</button>
        </div>
        ${filterNoteHtml()}
        ${ctx.archived ? `<div class="pv18-archnote">${ico("inbox", 15)} <span>Đang xem ca đã ẩn. Ca đã ẩn không hiện trong danh sách, lịch, nhắc việc; tiền vẫn tính ở Thu chi.</span><button type="button" class="small secondary" id="pv18ArchOff">Về danh sách đang dùng</button></div>` : ""}
        ${ctx.hidden ? `<div class="pv18-hidnote">${ico("trash", 15)} <span>Đang xem ca đã xoá. Ca ẩn không hiện trong danh sách, việc của tôi, nhắc việc và thông báo. Tệp trên OneDrive giữ nguyên.</span><button type="button" class="small secondary" id="pv18HidOff">Về danh sách đang dùng</button></div>` : ""}
        ${boardOn() && !ctx.archived && !ctx.hidden ? boardHtml(rows) : `<div class="pv18-cards">${rows.length ? cardsHtml(rows, today) : emptyState(ctx.hidden ? "Không có ca đã xoá trong mục này." : ctx.archived ? "Không có ca đã ẩn trong mục này." : activeFilterCount() || ctx.view !== "all" ? "Không có ca khớp bộ lọc." : "Không có ca trong mục này.")}</div>
        <div class="pv18-table-wrap">${tableHtml(rows, today)}</div>`}
      </div>`;
    bindAll(el);
    bindBoard(el);
    el.querySelector(".pvl").classList.toggle("is-board", boardOn() && !ctx.archived && !ctx.hidden);
    const bt = el.querySelector("#pvlBoard");
    if (bt) bt.addEventListener("click", () => { setBoard(!boardOn()); rerender(true); });
    document.body.classList.toggle("crm-bulk-on", Boolean(state.caseBulk && canBulkAssign() && !ctx.archived && !ctx.hidden && !ctx.hidden));
    mountCaseHeadTools();
    lastDesk = isDesk();
    if (!opts || opts.restore !== false) requestAnimationFrame(restoreAnchor);
    };
    const cached = readListCache(reqPath);
    if (cached) paint(cached);
    const res = await api(reqPath);
    writeListCache(reqPath, res);
    paint(res);
  }
  function readListCache(reqPath) {
    try {
      const o = JSON.parse(localStorage.getItem(LIST_CACHE_KEY) || "null");
      if (!o || o.path !== reqPath || !Array.isArray(o.data)) return null;
      if (Date.now() - Number(o.at || 0) > LIST_CACHE_MS) return null;
      return { data: o.data, work_counts: o.work_counts || {}, due_counts: o.due_counts || {}, archived_count: o.archived_count || 0, hidden_count: o.hidden_count || 0 };
    } catch { return null; }
  }
  function writeListCache(reqPath, res) {
    try {
      localStorage.setItem(LIST_CACHE_KEY, JSON.stringify({
        path: reqPath,
        at: Date.now(),
        data: res.data || [],
        work_counts: res.work_counts || {},
        due_counts: res.due_counts || {},
        archived_count: res.archived_count || 0,
        hidden_count: res.hidden_count || 0,
      }));
    } catch { /* quota */ }
  }
  function mountCaseHeadTools() {
    clearHeadTools(); return; /* v1.56: Lọc / Sắp xếp đã nằm ngay trên đầu danh sách */
    // eslint-disable-next-line no-unreachable
    mountHeadTools(`<button type="button" class="crm-icon-btn" id="crmSort" title="Sắp xếp" aria-label="Sắp xếp">${icoSort()}</button>
      <button type="button" class="crm-icon-btn ${activeFilterCount() ? "active" : ""}" id="crmFilter" title="Lọc" aria-label="Lọc">${icoFilter()}</button>`, (slot) => {
      const s = slot.querySelector("#crmSort");
      const f = slot.querySelector("#crmFilter");
      if (s) s.addEventListener("click", (e) => { e.stopPropagation(); openChip(s, "sort"); });
      if (f) f.addEventListener("click", () => {
        const bar = $("pv18Filters");
        if (bar) { bar.scrollIntoView({ block: "center", behavior: "smooth" }); bar.classList.add("pulse"); setTimeout(() => bar.classList.remove("pulse"), 900); }
      });
    });
  }
  function rerender(resetScroll) {
    if (resetScroll) { try { sessionStorage.removeItem(ANCHOR_KEY); } catch { /* */ } }
    saveCtx();
    const run = VIEWS.cases || (() => renderCasesV18());
    Promise.resolve(run()).catch(showError);
  }
  function openChip(btn, k) {
    if (!k) return; // nút không phải bộ lọc (vd Chọn nhiều)
    if (k === "archived") { ctx.archived = ctx.archived ? "" : "1"; if (ctx.archived) ctx.hidden = ""; rerender(true); return; }
    if (k === "hidden") { ctx.hidden = ctx.hidden ? "" : "1"; if (ctx.hidden) ctx.archived = ""; rerender(true); return; }
    if (k === "unassigned") { ctx.sales = ctx.sales === "none" ? "" : "none"; rerender(true); return; }
    if (k === "unclaimed") { ctx.unclaimed = ctx.unclaimed ? "" : "1"; rerender(true); return; }
    if (k === "due-today") { ctx.due = ctx.due === "today" ? "" : "today"; if (ctx.due) ctx.tab = "all"; rerender(true); return; }
    if (k === "due-overdue") { ctx.due = ctx.due === "overdue" ? "" : "overdue"; if (ctx.due) ctx.tab = "all"; rerender(true); return; }
    btn.setAttribute("aria-expanded", "true");
    openPop(btn, chipOptions(k).map(([value, label]) => ({ value, label })), ctx[k] || "", (val) => {
      ctx[k] = val;
      rerender(true);
    });
  }
  function findRow(id) { return lastRows.find((r) => r.id === id); }
  window.pvCaseRow = findRow; // v1.59: bảng xem nhanh (v39-quick.js)
  window.pvCasesRerender = () => rerender(false);
  function bindSwipe(el) {
    el.querySelectorAll(".pv18-card.pv18-swipe").forEach((card) => {
      const front = card.querySelector(".pv18-swipe-front");
      if (!front) return;
      let x0 = 0, y0 = 0, dx = 0, locked = "";
      const max = 156;
      const close = () => { card.classList.remove("is-swipe"); front.style.transform = ""; };
      card.addEventListener("touchstart", (e) => {
        if (e.touches.length !== 1) return;
        x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; locked = "";
      }, { passive: true });
      card.addEventListener("touchmove", (e) => {
        if (e.touches.length !== 1) return;
        const x = e.touches[0].clientX - x0;
        const y = e.touches[0].clientY - y0;
        if (!locked) {
          if (Math.abs(x) < 8 && Math.abs(y) < 8) return;
          locked = Math.abs(x) > Math.abs(y) ? "x" : "y";
        }
        if (locked !== "x") return;
        dx = Math.min(0, Math.max(-max, x));
        card.classList.add("is-swiping");
        front.style.transform = `translateX(${dx}px)`;
        front.style.transition = "none";
      }, { passive: true });
      card.addEventListener("touchend", () => {
        front.style.transition = "";
        card.classList.remove("is-swiping");
        if (locked === "x" && dx < -72) { card.classList.add("is-swipe"); front.style.transform = `translateX(-${max}px)`; }
        else close();
      });
      let pressT;
      card.addEventListener("touchstart", () => {
        pressT = setTimeout(() => {
          const btn = card.querySelector("[data-act=more]");
          const r = findRow(card.dataset.caseRow);
          if (btn && r) moreMenu(btn, r);
        }, 520);
      }, { passive: true });
      card.addEventListener("touchend", () => clearTimeout(pressT));
      card.addEventListener("touchmove", () => clearTimeout(pressT), { passive: true });
    });
    document.addEventListener("click", (e) => {
      if (e.target.closest(".pv18-card.is-swipe")) return;
      el.querySelectorAll(".pv18-card.is-swipe").forEach((c) => {
        c.classList.remove("is-swipe");
        const f = c.querySelector(".pv18-swipe-front");
        if (f) f.style.transform = "";
      });
    });
  }
  function bindFilterSheet(el) {
    const btn = el.querySelector("#pv18FilterBtn");
    if (btn && !btn._pvl) { btn._pvl = true; btn.addEventListener("click", () => openFilterSheet(true)); }
    const cl = el.querySelector("#pv18FilterClose");
    if (cl) cl.addEventListener("click", () => openFilterSheet(false));
    const sheet = el.querySelector("#pv18FilterSheet");
    if (sheet) sheet.addEventListener("click", (e) => { if (e.target === sheet) openFilterSheet(false); });
    const ap = el.querySelector("#pv18FilterApply");
    if (ap) ap.addEventListener("click", applyFilterSheet);
    if (typeof pvBindCountryFilters === "function") pvBindCountryFilters(el, ctx.dest, (id) => { ctx.dest = id; rerender(true); });
    const clr = el.querySelector("#pv18FilterClear");
    if (clr) clr.addEventListener("click", () => { ctx = { ...DEFAULT_CTX, view: ctx.view, sort: ctx.sort }; openFilterSheet(false); rerender(true); });
  }
  function bindAll(el) {
    bindFilterSheet(el);
    bindSwipe(el);
    const row = el.querySelector(".pv18-chiprow");
    const act = row && row.querySelector(".pv18-chip.active");
    if (row && act) row.scrollLeft = Math.max(0, act.offsetLeft - row.offsetLeft - 12);
    el.querySelectorAll("[data-viewk]").forEach((b) => b.addEventListener("click", () => { ctx.view = b.dataset.viewk; ctx.due = ""; rerender(true); }));
    const lg = $("pvlLegend");
    if (lg) lg.addEventListener("click", () => openModal("Ý nghĩa biểu tượng", typeof pvReqLegendHtml === "function" ? pvReqLegendHtml() : ""));
    const so = $("pvlSort");
    if (so) so.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); openChip(so, "sort"); });
    el.querySelectorAll(".pvl-gtoggle").forEach((b) => b.addEventListener("click", (e) => {
      e.preventDefault(); e.stopPropagation();
      const k = b.dataset.gk;
      const col = readCollapsed();
      col[k] = !col[k];
      saveCollapsed(col);
      el.querySelectorAll(`[data-group="${k}"]`).forEach((g) => g.classList.toggle("is-collapsed", col[k]));
      el.querySelectorAll(`.pvl-gtoggle[data-gk="${k}"]`).forEach((t) => t.setAttribute("aria-expanded", col[k] ? "false" : "true"));
    }));
    el.querySelectorAll("[data-stagepick]").forEach((b) => b.addEventListener("click", (e) => {
      e.preventDefault(); e.stopPropagation();
      const r = findRow(b.dataset.stagepick);
      if (r) openStagePick(b, r);
    }));
    el.querySelectorAll("[data-ownerpick]").forEach((b) => b.addEventListener("click", (e) => {
      e.preventDefault(); e.stopPropagation();
      const r = findRow(b.dataset.ownerpick);
      if (r) openOwnerPick(b, r);
    }));
    el.querySelectorAll("[data-wtab]").forEach((b) => b.addEventListener("click", () => { ctx.tab = b.dataset.wtab; rerender(true); }));
    el.querySelectorAll("[data-due]").forEach((b) => b.addEventListener("click", (e) => {
      e.preventDefault();
      const v = b.dataset.due;
      ctx.due = ctx.due === v ? "" : v;
      if (ctx.due) ctx.tab = "all";
      rerender(true);
    }));
    el.querySelectorAll(".pv18-chip").forEach((b) => b.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); openChip(b, b.dataset.fk); }));
    const bulkN = () => { const nEl = $("caseBulkN"); if (nEl) nEl.textContent = `Đã chọn ${el.querySelectorAll(visibleSel() + " .crm-bulk:checked").length}`; };
    const visibleSel = () => (isDesk() ? ".pv18-table" : ".pv18-cards");
    const bb = $("pv18Bulk");
    if (bb) bb.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); state.caseBulk = !state.caseBulk; rerender(false); });
    el.querySelectorAll(".crm-bulk").forEach((b) => b.addEventListener("click", (e) => {
      e.stopPropagation();
      el.querySelectorAll(`.crm-bulk[data-id="${CSS.escape(b.dataset.id)}"]`).forEach((x) => { x.checked = b.checked; });
      bulkN();
    }));
    const ball = $("caseBulkAll");
    if (ball) ball.addEventListener("click", () => {
      const boxes = [...el.querySelectorAll(".crm-bulk")];
      const all = boxes.every((x) => x.checked);
      boxes.forEach((x) => { x.checked = !all; });
      bulkN();
    });
    const bas = $("caseBulkAssign");
    if (bas) bas.addEventListener("click", () => {
      const ids = [...new Set([...el.querySelectorAll(".crm-bulk:checked")].map((x) => x.dataset.id))];
      if (!ids.length) { toast("Chưa chọn ca nào"); return; }
      pvBulkAssign("case", ids, () => rerender(false));
    });
    const ao = $("pv18ArchOff");
    if (ao) ao.addEventListener("click", () => { ctx.archived = ""; rerender(true); });
    const ho = $("pv18HidOff");
    if (ho) ho.addEventListener("click", () => { ctx.hidden = ""; rerender(true); });
    const nc = $("pv18NoteClear");
    if (nc) nc.addEventListener("click", () => { ctx = { ...DEFAULT_CTX, view: ctx.view, sort: ctx.sort, archived: ctx.archived, hidden: ctx.hidden }; rerender(true); });
    const clr = $("pv18Clear");
    if (clr) clr.addEventListener("click", () => { ctx = { ...DEFAULT_CTX, tab: ctx.tab, sort: ctx.sort }; rerender(true); });
    const qi = $("pv18Q");
    if (qi) bindSearch(qi, (v) => { if (v === ctx.q) return; ctx.q = v; rerender(true); });
    el.querySelectorAll("[data-direct]").forEach((a) => a.addEventListener("click", (e) => e.stopPropagation()));
    el.querySelectorAll("[data-act]").forEach((b) => b.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const r = findRow(b.dataset.id);
      if (!r) return;
      if (b.dataset.act === "open") openCase(r.id).catch(showError);
      if (b.dataset.act === "claim" && typeof pvClaimCase === "function") pvClaimCase(r.id).then(() => renderCasesV18()).catch(showError);
      if (b.dataset.act === "stage") openStageQuick(r);
      if (b.dataset.act === "stagenext") goNextStage(r);
      if (b.dataset.act === "hide") openHideOverdueDialog(r, () => rerender(false));
      if (b.dataset.act === "unhide") openRestoreHiddenDialog(r, () => rerender(false));
      if (b.dataset.act === "more") moreMenu(b, r);
    }));
    el.querySelectorAll("[data-trip-merge]").forEach((b) => b.addEventListener("click", (e) => {
      e.preventDefault(); e.stopPropagation();
      tripMerge(b.dataset.tripMerge.split(",")).catch(showError);
    }));
    el.querySelectorAll("[data-trip-next]").forEach((b) => b.addEventListener("click", (e) => {
      e.preventDefault(); e.stopPropagation();
      tripNext(b.dataset.tripNext.split(",")).catch(showError);
    }));
    el.querySelectorAll("[data-case-row]").forEach((n) => {
      n.addEventListener("click", (e) => {
        if (e.target.closest(".pv18-acts, .pv18-more, a, button, input")) return;
        if (document.body.classList.contains("crm-bulk-on")) {
          const box = n.querySelector(".crm-bulk");
          if (box) box.click();
          return;
        }
        rememberAnchor();
        openCase(n.dataset.caseRow).catch(showError);
      });
      n.addEventListener("keydown", (e) => {
        if ((e.key === "Enter" || e.key === " ") && e.target === n) { e.preventDefault(); openCase(n.dataset.caseRow).catch(showError); }
      });
    });
  }
  function moreMenu(btn, r) {
    const arch = typeof canArchiveItem === "function" && canArchiveItem("case", r);
    openKebab._handler = (act) => {
      if (act === "call" && tel) location.href = tel;
      if (act === "zalo" && z) window.open(z, "_blank", "noopener");
      if (act === "claim" && typeof pvClaimCase === "function") pvClaimCase(r.id).then(() => renderCasesV18()).catch(showError);
      if (act === "stage") openStageQuick(r);
      if (act === "note") openAddCaseNote(r);
      if (act === "check") { state.scrollToChecklist = true; openCase(r.id).catch(showError); }
      if (act === "archive") openArchiveDialog("case", r, () => rerender(false));
      if (act === "restore") openRestoreDialog("case", r, () => rerender(false));
      if (act === "hide") openHideOverdueDialog(r, () => rerender(false));
      if (act === "unhide") openRestoreHiddenDialog(r, () => rerender(false));
    };
    const tel = telHref(r.customer_phone);
    const z = zaloHref(r.customer_phone, r.customer_zalo_id);
    const canClaim = typeof pvCanClaimCase === "function" && pvCanClaimCase(r);
    const stageOk = canStage() && r.stage !== "complete" && !Number(r.is_cancelled || 0) && suggestStages(r.stage).length;
    const items = [
      { label: "Gọi", act: "call", href: tel || "", disabled: !tel, icon: "phone" },
      { label: "Zalo", act: "zalo", href: z || "", disabled: !z, icon: "message" },
      { label: typeof pvClaimLabel === "function" ? pvClaimLabel() : "Nhận ca", act: "claim", disabled: !canClaim, icon: "user" },
      { label: "Chuyển giai đoạn", act: "stage", disabled: !stageOk, icon: "arrow" },
      { label: "Thêm ghi chú", act: "note", disabled: !canWrite() || Boolean(r.archived_at), icon: "note" },
      { label: "Mở checklist", act: "check", icon: "checklist" },
    ];
    if (arch) items.push(r.archived_at ? { label: "Khôi phục", act: "restore", icon: "inbox" } : { label: "Ẩn", act: "archive", icon: "inbox" });
    if (r.can_hide) items.push({ label: "Xoá ca quá hạn", act: "hide", icon: "trash", danger: true });
    if (r.can_restore) items.push({ label: "Khôi phục ca đã xoá", act: "unhide", icon: "inbox" });
    openKebab(btn, items);
  }

  /* ---------- chuyển giai đoạn nhanh ---------- */
  function openStageQuick(r) {
    if (!canStage()) { toast("Tài khoản này không được chuyển giai đoạn ca"); return; }
    const cur = r.stage || r.current_stage;
    const nexts = suggestStages(cur);
    if (!nexts.length) { toast("Ca này không chuyển tiếp được từ màn danh sách"); return; }
    const fwd = nexts[0];
    const open = Number(r.missing_docs || 0);
    const btns = nexts.map((s, i) =>
      `<button type="button" class="${i === 0 ? "primary" : "secondary"}" data-to="${esc(s)}">${i === 0 ? ico("arrow", 15) + " Chuyển sang " : "Lùi về "}${esc(L.stage[s] || s)}</button>`).join("");
    openModal(`Chuyển giai đoạn · ${esc(r.case_number || r.pet_name || "")}`, `
      <div class="pv18-stage-modal">
        <p class="pv18-stage-who">${ico("paw", 14)} <strong>${esc(r.pet_name || "Bé")}</strong> · ${esc(r.customer_name || "")}</p>
        <div class="pv18-stage-flow">${stagePill(r)} <span class="pv18-arrow">${ico("arrow", 16)}</span> <span class="pv18-stage next" style="--st:${(L.stageColor && L.stageColor[fwd]) || "#e8823f"}">${esc(L.stage[fwd] || fwd)}</span></div>
        ${open ? `<p class="pv18-stage-warn">${ico("alert", 14)} Ca còn ${open} giấy tờ bắt buộc chưa xong. Một số bước (ví dụ sang Bay) sẽ yêu cầu đủ giấy tờ hoặc Admin cho qua kèm lý do.</p>` : ""}
        <div class="pv18-note"><span id="pv18NoteLab">Ghi chú (tuỳ chọn)</span><textarea id="pv18StageNote" rows="2" aria-labelledby="pv18NoteLab" placeholder="Ví dụ: ba mẹ đã chuyển cọc"></textarea></div>
        <div class="row-actions pv18-stage-btns" id="pv18StageBtns">${btns}</div>
        <p class="small muted">Chỉ hiện các bước hợp lệ theo quy trình. Muốn sửa khác, mở chi tiết ca.</p>
      </div>`);
    $("pv18StageBtns").querySelectorAll("[data-to]").forEach((b) => b.addEventListener("click", async () => {
      const note = ($("pv18StageNote").value || "").trim();
      b.disabled = true;
      closeModal();
      await transitionWithGate(r.id, b.dataset.to, note || undefined, () => {});
    }));
  }

  /* ---------- gắn vào ứng dụng ---------- */

  document.addEventListener("pv-meta-ready", () => {
    /* danh sách nước đến / nhân viên vừa tải xong: dựng lại ô Lọc để có đủ lựa chọn */
    if (state.view !== "cases" || !ctx) return;
    const sheet = $("pv18FilterSheet");
    if (!sheet || !sheet.hidden) return;
    sheet.outerHTML = filterSheetHtml();
    bindFilterSheet($("view-cases"));
  });
  function install() {
    window.renderCasesV18 = renderCasesV18;
    window.pvCasesFilter = (k, v) => { if (!ctx) ctx = readCtx(); ctx.view = "all"; if (k === "due") { ctx.view = v === "today" ? "today" : v === "overdue" ? "overdue" : "all"; ctx.due = ""; } else ctx[k] = v; saveCtx(); };
    try { renderCasesV17 = renderCasesV18; } catch { /* */ }
    window.renderCasesV17 = renderCasesV18;
    document.body.classList.add("pv18");
  }
  install();
  window.addEventListener("load", install);

  let scrollT;
  window.addEventListener("scroll", () => {
    if (state.view !== "cases") return;
    clearTimeout(scrollT);
    scrollT = setTimeout(rememberAnchor, 150);
  }, { passive: true });

  window.addEventListener("resize", () => {
    if (state.view !== "cases" || lastDesk === null) return;
    const desk = isDesk();
    if (desk === lastDesk) return;
    lastDesk = desk;
    // Cả bảng và thẻ đã có sẵn trong DOM: chỉ gắn lại công cụ đầu trang rồi cuộn tới đúng ca đang xem.
    suppressAnchorUntil = Date.now() + 800;
    mountCaseHeadTools();
    requestAnimationFrame(() => requestAnimationFrame(restoreAnchor));
  });

  window.addEventListener("hashchange", () => {
    if (location.hash !== "#cases" && location.search) {
      const sp = new URLSearchParams(location.search);
      if (CTX_FIELDS.some((k) => sp.has(k))) history.replaceState(history.state, "", location.pathname + location.hash);
    }
  });
})();
