/* Petvisa CRM · đợt UX nhân viên 2
   D: ca chưa có bước tiếp theo trên Hôm nay
   E: bàn giao Đã cọc + Hôm nay theo vai trò
   F: thẻ Ca gọn, nút đầu trang ca có chữ, nhắc trường còn trống khi chuyển bước */
(function () {
  "use strict";
  const Ux = window.PvStaffUx2 || {};
  const e = (s) => (typeof esc === "function" ? esc(s) : String(s == null ? "" : s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])));
  let lastToday = null;
  let stuckOpen = false;
  let painting = false;
  let obs = null;
  const advanceAck = new Map();

  function todayVN() {
    if (typeof window.todayVN === "function") return window.todayVN();
    return new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  }
  function role() {
    try {
      if (typeof state !== "undefined" && state.me) return state.me.base_role || state.me.role || "";
    } catch { /* */ }
    return (lastToday && lastToday.role) || "";
  }
  function writable() {
    return typeof canWrite === "function" && canWrite() && !(typeof isPartner === "function" && isPartner());
  }

  function closeSheet() {
    const root = document.getElementById("pv2Sheet");
    if (root) root.remove();
    document.body.classList.remove("pvcall-lock");
  }
  function openSheet(title, bodyHtml) {
    closeSheet();
    const root = document.createElement("div");
    root.id = "pv2Sheet";
    root.className = "pv2-sheet-root";
    root.innerHTML = `<div class="pv2-sheet-backdrop" data-pv2-x></div>
      <div class="pv2-sheet" role="dialog" aria-modal="true" aria-labelledby="pv2Title">
        <h2 id="pv2Title">${title}</h2>
        ${bodyHtml}
      </div>`;
    document.body.appendChild(root);
    document.body.classList.add("pvcall-lock");
    root.querySelectorAll("[data-pv2-x]").forEach((el) => el.addEventListener("click", () => {
      root.dataset.cancelled = "1";
      closeSheet();
    }));
    return root;
  }

  function dm(day) {
    const s = String(day || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return "";
    return `${s.slice(8, 10)}/${s.slice(5, 7)}`;
  }

  /* ---------- Hôm nay ---------- */
  function stuckRow(r) {
    const badges = (r.reasons || []).map((x) => `<span class="pv2-badge ${x.code === "silent" ? "is-silent" : ""}">${e(x.label)}</span>`).join(" ");
    const line = [r.pet_name ? (typeof pvBe === "function" ? pvBe(r.pet_name) : r.pet_name) : "", r.customer_name, r.destination_name].filter(Boolean).join(" · ");
    return `<li class="pvt-row pv2-stuck-row" data-case="${e(r.case_id)}" data-cust="${e(r.customer_id || "")}">
      <button type="button" class="pvt-main" data-open-case="${e(r.case_id)}">
        <strong class="pvt-title">${e(r.case_number || "Ca")}</strong>
        <span class="pvt-sub">${e(line)}</span>
        ${badges}
      </button>
      <div class="pv2-acts">
        <button type="button" data-zalo="${e(r.case_id)}">Ghi Zalo</button>
        <button type="button" data-follow="${e(r.case_id)}">Hẹn lại</button>
        <button type="button" class="danger" data-lost="${e(r.customer_id || "")}" data-lost-name="${e(r.customer_name || "")}">Mất khách</button>
      </div>
    </li>`;
  }
  function stuckHtml(data) {
    const rows = data.stuck_cases || [];
    if (!rows.length) return "";
    const cut = Ux.collapseList ? Ux.collapseList(rows, data.stuck_limit || 5, stuckOpen) : { shown: rows, hidden: 0, canToggle: false };
    const more = cut.canToggle
      ? `<div class="pvt-more"><button type="button" class="secondary small" data-stuck-toggle="${stuckOpen ? "0" : "1"}">${stuckOpen ? "Thu gọn" : `Xem thêm (${cut.hidden})`}</button></div>`
      : "";
    return `<section class="pvt-block" data-block="stuck" aria-labelledby="pvtH_stuck">
      <h3 id="pvtH_stuck">Ca chưa có bước tiếp theo <span class="pvt-count">${rows.length}</span></h3>
      <ul class="pvt-list">${cut.shown.map(stuckRow).join("")}</ul>
      ${more}
    </section>`;
  }
  function simpleCaseRow(r, extra) {
    const line = [r.pet_name ? (typeof pvBe === "function" ? pvBe(r.pet_name) : r.pet_name) : "", r.customer_name, r.destination_name, r.travel_date ? dm(r.travel_date) : ""]
      .filter(Boolean).join(" · ");
    return `<li class="pvt-row pv2-role-row" data-open-case="${e(r.case_id || r.id)}">
      <button type="button" class="pvt-main" data-open-case="${e(r.case_id || r.id)}">
        <strong class="pvt-title">${e(r.case_number || r.title || "Ca")}</strong>
        <span class="pvt-sub">${e(line)}</span>
        ${extra || ""}
      </button>
    </li>`;
  }
  function docsQueueHtml(data) {
    const rows = data.docs_queue || [];
    if (!rows.length) return "";
    return `<section class="pvt-block" data-block="docs_queue">
      <h3>Ca chờ giấy tờ <span class="pvt-count">${rows.length}</span></h3>
      <ul class="pvt-list">${rows.slice(0, 8).map((r) => simpleCaseRow(r, Number(r.missing_docs) ? `<span class="pv2-miss">Còn ${Number(r.missing_docs)} giấy tờ</span>` : "")).join("")}</ul>
    </section>`;
  }
  function docsDeadlinesHtml(data) {
    const rows = data.docs_deadlines || [];
    if (!rows.length) return "";
    return `<section class="pvt-block" data-block="docs_deadlines">
      <h3>Hạn giấy tờ theo ngày bay <span class="pvt-count">${rows.length}</span></h3>
      <ul class="pvt-list">${rows.slice(0, 8).map((r) => simpleCaseRow(r, `<span class="pvt-when">${e(r.title || "")}${r.due ? " · hạn " + dm(r.due) : ""}</span>`)).join("")}</ul>
    </section>`;
  }
  function opsFlightsHtml(data) {
    const rows = data.ops_flights || [];
    if (!rows.length) return "";
    return `<section class="pvt-block" data-block="ops_flights">
      <h3>Chuyến bay 14 ngày tới <span class="pvt-count">${rows.length}</span></h3>
      <ul class="pvt-list">${rows.map((r) => {
        const route = [r.route_from_iata || r.origin_airport, r.route_to_iata || r.destination_airport].filter(Boolean).join(" → ");
        const miss = (r.missing || []).length ? `<span class="pv2-miss">Còn thiếu: ${e((r.missing || []).join(", "))}</span>` : `<span class="pvt-sub">Đủ mục chính</span>`;
        return simpleCaseRow({ ...r, destination_name: route || r.destination_name }, miss);
      }).join("")}</ul>
    </section>`;
  }

  function paintToday() {
    const wrap = document.querySelector("#view-today .pvt-wrap");
    if (!wrap || !lastToday || painting) return;
    painting = true;
    try {
    if (obs) obs.disconnect();
    wrap.querySelectorAll("[data-block=stuck], [data-block=docs_queue], [data-block=docs_deadlines], [data-block=ops_flights]").forEach((n) => n.remove());
    const layout = ((lastToday.layout && lastToday.layout.prominent) || (Ux.todayLayout ? Ux.todayLayout(role()).prominent : []) || []);
    const html = [];
    if (layout.indexOf("docs_queue") >= 0) html.push(docsQueueHtml(lastToday));
    if (layout.indexOf("docs_deadlines") >= 0) html.push(docsDeadlinesHtml(lastToday));
    if (layout.indexOf("ops_flights") >= 0) html.push(opsFlightsHtml(lastToday));
    html.push(stuckHtml(lastToday));
    const block = html.filter(Boolean).join("");
    if (!block) return;
    const agenda = wrap.querySelector("[data-block=agenda]");
    const leads = wrap.querySelector("[data-block=leads]");
    const due = wrap.querySelector("[data-block=today]");
    const over = wrap.querySelector("[data-block=overdue]");
    const anchor = layout[0] === "docs_queue" || layout[0] === "ops_flights"
      ? (wrap.querySelector(".pvt-progress") || wrap.querySelector(".pvt-pipe"))
      : (due || over || agenda || leads);
    if (layout[0] === "docs_queue" || layout[0] === "ops_flights") {
      if (anchor && anchor.nextSibling) anchor.insertAdjacentHTML("afterend", block);
      else wrap.insertAdjacentHTML("beforeend", block);
    } else if (due) due.insertAdjacentHTML("afterend", stuckHtml(lastToday));
    else if (over) over.insertAdjacentHTML("afterend", stuckHtml(lastToday));
    else if (agenda) agenda.insertAdjacentHTML("beforebegin", stuckHtml(lastToday));
    else wrap.insertAdjacentHTML("beforeend", stuckHtml(lastToday));

    wrap.querySelectorAll("[data-open-case]").forEach((b) => b.addEventListener("click", (ev) => {
      ev.preventDefault();
      if (typeof openCase === "function") openCase(b.dataset.openCase).catch(showError);
    }));
    wrap.querySelectorAll("[data-stuck-toggle]").forEach((b) => b.addEventListener("click", () => {
      stuckOpen = b.dataset.stuckToggle === "1";
      paintToday();
    }));
    wrap.querySelectorAll("[data-zalo]").forEach((b) => b.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const r = (lastToday.stuck_cases || []).find((x) => x.case_id === b.dataset.zalo);
      if (r && typeof window.pvOpenQuickLog === "function") {
        window.pvOpenQuickLog({
          customer_id: r.customer_id, customer_name: r.customer_name, phone: r.phone,
          case_id: r.case_id, case_number: r.case_number, pet_name: r.pet_name,
        });
      }
    }));
    wrap.querySelectorAll("[data-follow]").forEach((b) => b.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const r = (lastToday.stuck_cases || []).find((x) => x.case_id === b.dataset.follow);
      if (r) openFollow(r);
    }));
    wrap.querySelectorAll("[data-lost]").forEach((b) => b.addEventListener("click", (ev) => {
      ev.stopPropagation();
      if (!b.dataset.lost) return;
      if (typeof openLostReason === "function") {
        openLostReason({ id: b.dataset.lost, full_name: b.dataset.lostName }, () => {
          if (typeof refresh === "function") refresh();
        });
      }
    }));
    } finally {
      painting = false;
      if (obs) obs.observe(document.body, { childList: true, subtree: true });
    }
  }

  function openFollow(r) {
    const root = openSheet("Hẹn lại", `
      <p class="muted">${e(r.customer_name || "")}${r.case_number ? " · " + e(r.case_number) : ""}</p>
      <div class="pv2-due" role="group" aria-label="Hẹn lại">
        <button type="button" class="is-on" data-due="1">Mai</button>
        <button type="button" data-due="3">3 ngày</button>
        <button type="button" data-due="7">1 tuần</button>
        <button type="button" data-due="custom">Ngày khác</button>
      </div>
      <label class="pv2-fields" id="pv2FollowCustom" hidden>Ngày hẹn<input type="date" id="pv2FollowDate" /></label>
      <p class="pv2-err" id="pv2FollowErr"></p>
      <div class="pv2-actions">
        <button type="button" class="secondary" data-pv2-x>Huỷ</button>
        <button type="button" class="primary" id="pv2FollowSave">Tạo việc</button>
      </div>`);
    let kind = "1";
    root.querySelectorAll("[data-due]").forEach((b) => b.addEventListener("click", () => {
      kind = b.dataset.due;
      root.querySelectorAll("[data-due]").forEach((x) => x.classList.toggle("is-on", x === b));
      root.querySelector("#pv2FollowCustom").hidden = kind !== "custom";
    }));
    root.querySelector("#pv2FollowSave").addEventListener("click", async () => {
      const err = root.querySelector("#pv2FollowErr");
      const due = Ux.followUpDue ? Ux.followUpDue(kind, root.querySelector("#pv2FollowDate").value, todayVN()) : null;
      if (!due) { err.textContent = "Chọn ngày hẹn"; return; }
      try {
        const meId = state.me && state.me.id;
        await post("/api/todos", {
          title: `Hẹn lại · ${r.customer_name || "ba mẹ"}`,
          customer_id: r.customer_id,
          case_id: r.case_id,
          due_date: due,
          assignee_ids: meId ? [meId] : [],
        });
        closeSheet();
        toast("Đã tạo việc hẹn lại");
        if (typeof refresh === "function") refresh();
      } catch (ex) {
        err.textContent = (ex && ex.message) || "Không tạo được việc";
      }
    });
  }

  /* ---------- chuyển giai đoạn: một hộp bàn giao + trường còn trống ---------- */
  function fieldInput(f, preview) {
    if (f.key === "travel_date") return `<label>Ngày bay<input type="date" name="travel_date" value="${e(preview.travel_date || "")}" /></label>`;
    if (f.key === "origin_airport") return `<label>Sân bay đi<input name="origin_airport" maxlength="3" placeholder="SGN" value="${e(preview.origin_airport || "")}" /></label>`;
    if (f.key === "destination_airport") return `<label>Sân bay đến<input name="destination_airport" maxlength="3" placeholder="NRT" value="${e(preview.destination_airport || "")}" /></label>`;
    if (f.key === "pet_travel_mode") {
      const cur = preview.pet_travel_mode || "tbd";
      return `<label>Cách bay<select name="pet_travel_mode">
        <option value="tbd" ${cur === "tbd" ? "selected" : ""}>Chưa rõ</option>
        <option value="petc" ${cur === "petc" ? "selected" : ""}>PETC</option>
        <option value="avih" ${cur === "avih" ? "selected" : ""}>AVIH</option>
        <option value="cargo" ${cur === "cargo" ? "selected" : ""}>Cargo</option>
      </select></label>`;
    }
    if (f.scope === "pet") {
      const pet = (preview.pets || []).find((p) => p.id === f.pet_id) || {};
      const val = f.key === "weight_kg" ? (pet.weight_kg || "") : (pet.microchip_number || "");
      const type = f.key === "weight_kg" ? "number" : "text";
      return `<label>${e(f.label)}<input data-pet="${e(f.pet_id)}" data-pet-key="${e(f.key)}" type="${type}" ${f.key === "weight_kg" ? 'step="0.1" min="0"' : ""} value="${e(val)}" /></label>`;
    }
    return "";
  }
  function staffOptions(list, selected) {
    return `<option value="">Chưa giao</option>` + (list || []).map((u) => `<option value="${e(u.id)}" ${u.id === selected ? "selected" : ""}>${e(u.name)}</option>`).join("");
  }

  function promptAdvance(preview) {
    return new Promise((resolve) => {
      const miss = preview.missing || [];
      const hand = Boolean(preview.needs_handover);
      const title = hand ? "Bàn giao ca Đã cọc" : "Bổ sung thông tin ca";
      const root = openSheet(title, `
        <p class="muted">${e(preview.case_number || "Ca")} chuyển bước. Điền mục đang trống nếu đã biết; vẫn chuyển được khi chưa có.</p>
        ${hand ? `<div class="pv2-fields">
          <label>Giấy tờ<select name="owner_document_id">${staffOptions(preview.docs_staff, preview.default_document_id || preview.owner_document_id)}</select></label>
          <label>Vận hành<select name="owner_operation_id">${staffOptions(preview.ops_staff, preview.default_operation_id || preview.owner_operation_id)}</select></label>
        </div>` : ""}
        ${miss.length ? `<div class="pv2-fields" style="margin-top:10px">${miss.map((f) => fieldInput(f, preview)).join("")}</div>` : ""}
        <p class="pv2-err" id="pv2AdvErr"></p>
        <div class="pv2-actions">
          <button type="button" class="secondary" data-pv2-x>Huỷ</button>
          <button type="button" class="secondary" id="pv2Skip">Chuyển luôn</button>
          <button type="button" class="primary" id="pv2SaveAdv">Lưu và chuyển</button>
        </div>`);
      const finish = (payload) => { closeSheet(); resolve(payload); };
      root.querySelector("[data-pv2-x]").addEventListener("click", () => resolve(null));
      root.querySelector(".pv2-sheet-backdrop").addEventListener("click", () => resolve(null));
      root.querySelector("#pv2Skip").addEventListener("click", () => finish({}));
      root.querySelector("#pv2SaveAdv").addEventListener("click", () => {
        const fill = { pets: [] };
        const td = root.querySelector("[name=travel_date]");
        const oa = root.querySelector("[name=origin_airport]");
        const da = root.querySelector("[name=destination_airport]");
        const md = root.querySelector("[name=pet_travel_mode]");
        if (td && td.value) fill.travel_date = td.value;
        if (oa && oa.value) fill.origin_airport = oa.value;
        if (da && da.value) fill.destination_airport = da.value;
        if (md && md.value && md.value !== "tbd") fill.pet_travel_mode = md.value;
        const pets = {};
        root.querySelectorAll("[data-pet]").forEach((inp) => {
          const id = inp.dataset.pet;
          if (!pets[id]) pets[id] = { id };
          if (inp.value) pets[id][inp.dataset.petKey] = inp.value;
        });
        fill.pets = Object.values(pets);
        const doc = root.querySelector("[name=owner_document_id]");
        const ops = root.querySelector("[name=owner_operation_id]");
        if (doc && doc.value) fill.owner_document_id = doc.value;
        if (ops && ops.value) fill.owner_operation_id = ops.value;
        finish(fill);
      });
    });
  }

  async function maybeFillTransition(path, options) {
    const m = String(path || "").match(/\/api\/cases\/([^/?]+)\/transition(?:\?|$)/);
    if (!m || !options || String(options.method || "GET").toUpperCase() !== "POST") return options;
    let body = {};
    try { body = options.body ? JSON.parse(options.body) : {}; } catch { return options; }
    if (body.pv_advance_ack) return options;
    const caseId = decodeURIComponent(m[1]);
    const toStage = String(body.to_stage || "");
    const ackKey = caseId + "|" + toStage;
    if (advanceAck.get(ackKey) && Date.now() - advanceAck.get(ackKey) < 15000) {
      body.pv_advance_ack = true;
      return { ...options, body: JSON.stringify(body) };
    }
    let preview;
    try {
      const r = await origApi(`/api/cases/${encodeURIComponent(caseId)}/advance-preview?to_stage=${encodeURIComponent(toStage)}`);
      preview = r.data;
    } catch { return options; }
    if (!preview || !preview.needs_prompt) return options;
    if (!Ux.isForwardStage || !Ux.isForwardStage(preview.from_stage, toStage)) return options;
    const fill = await promptAdvance(preview);
    if (fill == null) {
      const err = new Error("Đã huỷ chuyển giai đoạn");
      err.cancelled = true;
      throw err;
    }
    advanceAck.set(ackKey, Date.now());
    body.fill = fill;
    if (fill.owner_document_id) body.owner_document_id = fill.owner_document_id;
    if (fill.owner_operation_id) body.owner_operation_id = fill.owner_operation_id;
    body.pv_advance_ack = true;
    return { ...options, body: JSON.stringify(body) };
  }

  let origApi = typeof api === "function" ? api : window.api;
  async function wrappedApi(path, options) {
    const next = await maybeFillTransition(path, options || {});
    const data = await origApi(path, next);
    const p = String(path || "");
    if ((p === "/api/today" || p.indexOf("/api/today?") === 0) && data && data.data && data.data.today) {
      lastToday = data.data;
      setTimeout(paintToday, 0);
    }
    return data;
  }
  wrappedApi._pvBatch2 = true;
  try { api = wrappedApi; } catch { /* */ }
  window.api = wrappedApi;

  /* ---------- thẻ Ca + đầu trang ca ---------- */
  function tidyCards() {
    document.querySelectorAll("#view-cases .pv18-cards .pvx-card").forEach((card) => {
      const row = card.querySelector("[data-case-row]") || card;
      const id = row.dataset.caseRow || (card.dataset.trip || "").split(",")[0];
      if (!id || card.querySelector(".pvx-destline")) return;
      const dest = card.querySelector(".pvx-dest, .pvl-dest");
      const route = card.querySelector(".pvx-route");
      const aria = route ? String(route.getAttribute("aria-label") || "") : "";
      const fromAria = aria.includes(" đến ") ? aria.split(" đến ").slice(1).join(" đến ").trim() : "";
      const text = (dest && dest.textContent.trim()) || fromAria;
      if (text) {
        const line = document.createElement("div");
        line.className = "pvx-destline";
        line.textContent = text;
        const status = card.querySelector(".pvx-status");
        if (status) status.before(line);
      }
    });
  }
  function labelHead(body) {
    const root = body || document.getElementById("drawerBody");
    if (!root) return;
    const map = [
      ["#btnAddCaseNote", "Ghi chú"],
      [".pvcall-btn", "Gọi"],
      ["#btnArchive", "Ẩn"],
      ["#btnHideOverdue", "Xoá"],
      ["#pvAddTodoCase", "Việc"],
      [".pvc-casebtn", "Chat"],
    ];
    map.forEach(([sel, lab]) => {
      root.querySelectorAll(sel).forEach((btn) => {
        btn.classList.add("pv2-labeled");
        if (!btn.querySelector(".pv2-lab")) {
          const span = document.createElement("span");
          span.className = "pv2-lab";
          span.textContent = lab;
          btn.appendChild(span);
        }
      });
    });
  }

  const origOpenCase = window.openCase;
  if (typeof origOpenCase === "function" && !origOpenCase._pvBatch2) {
    const w = async function () {
      const r = await origOpenCase.apply(this, arguments);
      setTimeout(() => labelHead(), 40);
      setTimeout(() => labelHead(), 200);
      return r;
    };
    Object.keys(origOpenCase).forEach((k) => { w[k] = origOpenCase[k]; });
    w._pvBatch2 = true;
    window.openCase = w;
    try { openCase = w; } catch { /* */ }
  }

  obs = new MutationObserver(() => {
    if (painting) return;
    let view = "";
    try { view = (typeof state !== "undefined" && state.view) || ""; } catch { view = ""; }
    if (view === "today") paintToday();
    if (view === "cases") tidyCards();
    if (document.querySelector(".drawer.is-case")) labelHead();
  });
  obs.observe(document.body, { childList: true, subtree: true });
})();
