/* Petvisa CRM v1.45: nút Gọi (click-to-call) trên trang khách và trang ca, kèm hộp "Ghi chú cuộc gọi" khi quay lại app.
   - Bấm Gọi: lưu cuộc gọi đang chờ vào localStorage (khách, ca, SĐT, giờ bắt đầu) rồi mở trình gọi qua tel:.
   - Khi app bị ẩn (mở trình gọi) rồi hiện lại, hoặc cửa sổ lấy lại focus, hoặc sau ~2,5 giây trên máy tính không có trình gọi:
     mở hộp "Ghi chú cuộc gọi".
   - Lưu vào activity_logs qua POST /api/calls; hiển thị ở mục "Cuộc gọi" trên trang khách và trong mục Lịch sử của trang ca. */
(function () {
  const KEY = "petvisa-pending-call";
  const MAX_AGE_MS = 2 * 3600e3;
  const DESKTOP_FALLBACK_MS = 2500;
  const OUTCOMES = [
    ["answered", "Nghe máy"],
    ["no_answer", "Không nghe máy"],
    ["callback", "Hẹn gọi lại"],
    ["wrong_number", "Sai số"],
    ["quoted", "Đã tư vấn, gửi báo giá"],
  ];
  /* v1.48: kết quả khi quay lại sau khi bấm Zalo */
  const ZALO_OUTCOMES = [
    ["zalo", "Đã nhắn Zalo"],
    ["quoted", "Đã tư vấn, gửi báo giá"],
    ["callback", "Hẹn liên hệ lại"],
  ];
  const escHtml = (s) => (typeof esc === "function" ? esc(s) : String(s == null ? "" : s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])));
  const iconHtml = (n, s) => (typeof ico === "function" ? ico(n, s || 18) : "");
  const partner = () => typeof isPartner === "function" && isPartner();
  const canLog = () => typeof canWrite === "function" && canWrite() && !partner();

  /* tel: bỏ khoảng trắng và ký tự lạ, giữ +84 hoặc 0 ở đầu */
  function callTelHref(phone) {
    const raw = String(phone || "").trim();
    if (!raw) return "";
    const plus = raw.startsWith("+");
    const digits = raw.replace(/\D/g, "");
    if (digits.length < 6) return "";
    return "tel:" + (plus ? "+" : "") + digits;
  }

  /* ---------------- cuộc gọi đang chờ ---------------- */
  function loadPending() {
    try {
      const p = JSON.parse(localStorage.getItem(KEY) || "null");
      if (!p || !p.started_at) return null;
      if (Date.now() - Number(p.started_at) > MAX_AGE_MS) { clearPending(); return null; }
      return p;
    } catch { return null; }
  }
  function savePending(p) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* */ } }
  function clearPending() { try { localStorage.removeItem(KEY); } catch { /* */ } }

  let modalOpen = false;
  let fallbackTimer = null;

  function startCall(info) {
    if (!canLog()) return;
    savePending({
      customer_id: info.customer_id || null,
      customer_name: info.customer_name || "",
      case_id: info.case_id || null,
      case_number: info.case_number || "",
      phone: info.phone || "",
      channel: info.channel === "zalo" ? "zalo" : "call",
      started_at: Date.now(),
      hidden_at: null,
      left: false,
    });
    clearTimeout(fallbackTimer);
    /* Máy tính không có trình gọi: trang không bị ẩn, vẫn mời ghi chú sau vài giây. */
    fallbackTimer = setTimeout(() => {
      const p = loadPending();
      if (p && !p.left && document.visibilityState === "visible" && !modalOpen) openCallNote(p);
    }, DESKTOP_FALLBACK_MS);
  }

  function markLeft() {
    const p = loadPending();
    if (!p || modalOpen) return;
    p.left = true;
    if (!p.hidden_at) p.hidden_at = Date.now();
    savePending(p);
    clearTimeout(fallbackTimer);
  }

  function checkReturn() {
    if (modalOpen) return;
    const p = loadPending();
    if (!p || !p.left) return;
    if (!canLog()) return;
    openCallNote(p);
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") markLeft();
    else setTimeout(checkReturn, 150);
  });
  window.addEventListener("blur", () => {
    /* tel: trên máy tính có thể làm cửa sổ mất focus mà không ẩn tab */
    if (loadPending()) markLeft();
  });
  window.addEventListener("focus", () => setTimeout(checkReturn, 150));
  window.addEventListener("pageshow", () => setTimeout(checkReturn, 300));

  /* ---------------- định dạng ---------------- */
  function fmtVN(ms, withDate) {
    const d = new Date(Number(ms));
    if (Number.isNaN(d.getTime())) return "";
    const opt = { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", hour12: false };
    if (withDate !== false) { opt.day = "2-digit"; opt.month = "2-digit"; opt.year = "numeric"; }
    return d.toLocaleString("vi-VN", opt).replace(",", "");
  }
  function fmtDuration(sec) {
    if (sec == null || !Number.isFinite(Number(sec))) return "";
    sec = Math.max(0, Math.round(Number(sec)));
    if (sec < 60) return `${sec} giây`;
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    if (m < 60) return s ? `${m} phút ${s} giây` : `${m} phút`;
    const h = Math.floor(m / 60);
    return `${h} giờ ${m % 60} phút`;
  }
  function estimateDuration(p, now) {
    const from = p.hidden_at || p.started_at;
    return Math.max(0, Math.round((now - Number(from)) / 1000));
  }
  function localInputValue(ms) {
    const d = new Date(ms + 7 * 3600e3);
    return d.toISOString().slice(0, 16);
  }
  function localInputToIso(v) {
    if (!v) return null;
    const t = Date.parse(v + ":00+07:00");
    return Number.isFinite(t) ? new Date(t).toISOString().replace(/\.\d{3}Z$/, "Z") : null;
  }

  /* ---------------- hộp Ghi chú cuộc gọi ---------------- */
  function closeCallNote() {
    const root = document.getElementById("pvcallRoot");
    if (root) root.remove();
    modalOpen = false;
    document.body.classList.remove("pvcall-lock");
  }

  function openCallNote(p) {
    if (modalOpen) return;
    modalOpen = true;
    clearTimeout(fallbackTimer);
    const now = Date.now();
    const dur = estimateDuration(p, now);
    const root = document.createElement("div");
    root.id = "pvcallRoot";
    root.className = "pvcall-root";
    const meta = [
      p.customer_name ? `<span class="pvcall-meta-i"><span class="k">Khách</span> <strong>${escHtml(p.customer_name)}</strong></span>` : "",
      p.case_number ? `<span class="pvcall-meta-i"><span class="k">Ca</span> <strong>${escHtml(p.case_number)}</strong></span>` : "",
      `<span class="pvcall-meta-i"><span class="k">Giờ gọi</span> <strong>${escHtml(fmtVN(p.started_at))}</strong></span>`,
      p.phone ? `<span class="pvcall-meta-i"><span class="k">SĐT</span> <strong>${escHtml(p.phone)}</strong></span>` : "",
    ].join("");
    const defaultCb = localInputValue(now + 24 * 3600e3);
    const isZalo = p.channel === "zalo";
    const manual = !!p.manual; /* v1.90: ghi tay cuộc gọi đã gọi ngoài app (danh bạ, Zalo) */
    const clearMine = manual ? () => {} : clearPending; /* ghi tay không được xoá cuộc gọi thật đang chờ ghi chú */
    const outs = isZalo ? ZALO_OUTCOMES : manual ? OUTCOMES.concat([["zalo", "Đã nhắn Zalo"]]) : OUTCOMES;
    const openCases = manual ? (p.cases || []) : [];
    const casePick = openCases.length > 1
      ? `<label class="pvcall-casepick">Ca<select id="pvcallCase"><option value="">Không gắn ca</option>${openCases.map((x, i) => `<option value="${escHtml(x.id)}"${i === 0 ? " selected" : ""}>${escHtml(x.case_number || "")}${x.destination_name ? ` · ${escHtml(x.destination_name)}` : ""}</option>`).join("")}</select></label>`
      : "";
    root.innerHTML = `
      <div class="pvcall-backdrop" data-pvcall-dismiss></div>
      <div class="pvcall-sheet" role="dialog" aria-modal="true" aria-labelledby="pvcallTitle">
        <div class="pvcall-grab" aria-hidden="true"></div>
        <div class="pvcall-head">
          <h2 id="pvcallTitle">${isZalo ? `${iconHtml("message", 18)} Ghi chú Zalo` : manual ? `${iconHtml("phone", 18)} Ghi cuộc gọi` : `${iconHtml("phone", 18)} Ghi chú cuộc gọi`}</h2>
          <button type="button" class="pvcall-x" data-pvcall-dismiss aria-label="Đóng" title="Đóng">&times;</button>
        </div>
        <div class="pvcall-meta">${meta}</div>
        ${casePick}
        ${isZalo || manual ? "" : `<p class="pvcall-dur">Thời lượng ước tính: <strong>${escHtml(fmtDuration(dur))}</strong> <span class="muted">(tính gần đúng từ lúc rời app đến lúc quay lại)</span></p>`}
        <div class="pvcall-chips" role="radiogroup" aria-label="Kết quả cuộc gọi">
          ${outs.map(([k, lab]) => `<button type="button" class="pvcall-chip" role="radio" aria-checked="false" data-outcome="${k}">${escHtml(lab)}</button>`).join("")}
        </div>
        <div class="pvcall-callback" hidden>
          <label class="pvcall-cbtime">Thời điểm hẹn gọi lại (không bắt buộc)<input type="datetime-local" id="pvcallCallback" value="${escHtml(defaultCb)}" /></label>
          <label class="pvcall-check"><input type="checkbox" id="pvcallTodo" checked /> <span id="pvcallTodoLab">Tạo việc "Gọi lại" cho tôi vào thời điểm này</span></label>
        </div>
        <label class="pvcall-note">Ghi chú<textarea id="pvcallText" rows="3" placeholder="Nội dung trao đổi với ba mẹ"></textarea></label>
        <p class="pvcall-err" id="pvcallErr" role="alert"></p>
        <div class="pvcall-actions">
          <button type="button" class="secondary" id="pvcallSkip">Bỏ qua</button>
          <button type="button" class="primary" id="pvcallSave" data-keep-text>Lưu</button>
        </div>
      </div>`;
    document.body.appendChild(root);
    document.body.classList.add("pvcall-lock");

    let outcome = "";
    const chips = [...root.querySelectorAll(".pvcall-chip")];
    const cbBox = root.querySelector(".pvcall-callback");
    chips.forEach((b) => b.addEventListener("click", () => {
      outcome = b.dataset.outcome;
      chips.forEach((x) => { const on = x === b; x.classList.toggle("is-on", on); x.setAttribute("aria-checked", on ? "true" : "false"); });
      /* v1.48: Không nghe máy cũng hiện ô "Tạo việc gọi lại" (mặc định ngày mai, không cần chọn giờ). */
      cbBox.hidden = outcome !== "callback" && outcome !== "no_answer";
      const timeLab = root.querySelector(".pvcall-cbtime");
      if (timeLab) timeLab.style.display = outcome === "callback" ? "" : "none";
      const todoLab = root.querySelector("#pvcallTodoLab");
      if (todoLab) todoLab.textContent = outcome === "no_answer" ? 'Tạo việc "Gọi lại" cho tôi vào ngày mai' : 'Tạo việc "Gọi lại" cho tôi vào thời điểm này';
      root.querySelector("#pvcallErr").textContent = "";
    }));
    root.querySelectorAll("[data-pvcall-dismiss]").forEach((el) => el.addEventListener("click", () => { clearMine(); closeCallNote(); }));
    root.querySelector("#pvcallSkip").addEventListener("click", () => { clearMine(); closeCallNote(); });
    root.querySelector("#pvcallSave").addEventListener("click", async () => {
      const err = root.querySelector("#pvcallErr");
      if (!outcome) { err.textContent = "Chọn kết quả cuộc gọi"; return; }
      const cbVal = root.querySelector("#pvcallCallback").value;
      const callbackIso = outcome === "callback" ? localInputToIso(cbVal) : null;
      const pickEl = root.querySelector("#pvcallCase");
      const caseId = pickEl ? (pickEl.value || null) : p.case_id;
      const payload = {
        customer_id: p.customer_id,
        case_id: caseId,
        phone: p.phone,
        outcome,
        note: root.querySelector("#pvcallText").value.trim(),
        started_at: new Date(Number(p.started_at)).toISOString(),
        callback_at: callbackIso,
        duration_sec: isZalo || manual ? null : dur,
        create_todo: (outcome === "callback" || outcome === "no_answer") && root.querySelector("#pvcallTodo").checked,
      };
      const btn = root.querySelector("#pvcallSave");
      btn.disabled = true;
      try {
        const res = await api("/api/calls", { method: "POST", body: JSON.stringify(payload) });
        clearMine();
        closeCallNote();
        if (typeof toast === "function") toast(res && res.data && res.data.todo_id ? "Đã lưu ghi chú và tạo việc gọi lại" : (isZalo ? "Đã lưu ghi chú Zalo" : "Đã lưu ghi chú cuộc gọi"));
        refreshTimelines(p);
        /* v1.90: đã nói chuyện được với ba mẹ và có ca → gợi ý bước tiếp theo của ca */
        if (caseId && ["answered", "quoted", "zalo"].includes(outcome) && typeof pvAfterDone === "function") {
          setTimeout(() => pvAfterDone({ caseId, title: `${outcome === "zalo" ? "Nhắn Zalo" : "Gọi"} ${p.customer_name || "ba mẹ"}` }), 600);
        }
      } catch (e) {
        btn.disabled = false;
        err.textContent = (e && e.message) || "Không lưu được ghi chú cuộc gọi";
      }
    });
    setTimeout(() => { const first = root.querySelector(".pvcall-chip"); if (first) first.focus({ preventScroll: true }); }, 50);
  }

  /* ---------------- nút Gọi ---------------- */
  function callButtonHtml(info) {
    const href = callTelHref(info.phone);
    if (!href || partner()) return "";
    const data = `data-pvcall="1" data-customer-id="${escHtml(info.customer_id || "")}" data-customer-name="${escHtml(info.customer_name || "")}" data-case-id="${escHtml(info.case_id || "")}" data-case-number="${escHtml(info.case_number || "")}" data-phone="${escHtml(info.phone || "")}"`;
    return `<a class="crm-icon-btn pvc-ico-btn pvcall-btn" href="${escHtml(href)}" title="Gọi" aria-label="Gọi" data-direct ${data}>${iconHtml("phone", 18)}</a>`;
  }

  document.addEventListener("click", (e) => {
    const a = e.target && e.target.closest ? e.target.closest("[data-pvcall]") : null;
    if (!a) return;
    startCall({
      customer_id: a.dataset.customerId,
      customer_name: a.dataset.customerName,
      case_id: a.dataset.caseId || null,
      case_number: a.dataset.caseNumber || "",
      phone: a.dataset.phone,
    });
  }, true);

  /* v1.48: bấm Zalo (nút có data-pvzalo) -> khi quay lại app mời ghi chú nhanh. */
  document.addEventListener("click", (e) => {
    const a = e.target && e.target.closest ? e.target.closest("[data-pvzalo]") : null;
    if (!a || !a.dataset.customerId) return;
    startCall({
      customer_id: a.dataset.customerId,
      customer_name: a.dataset.customerName,
      case_id: a.dataset.caseId || null,
      case_number: a.dataset.caseNumber || "",
      phone: a.dataset.phone,
      channel: "zalo",
    });
  }, true);
  window.pvZaloAttrs = (info) => `data-pvzalo="1" data-customer-id="${escHtml(info.customer_id || "")}" data-customer-name="${escHtml(info.customer_name || "")}" data-case-id="${escHtml(info.case_id || "")}" data-case-number="${escHtml(info.case_number || "")}" data-phone="${escHtml(info.phone || "")}"`;
  window.pvCallAttrs = (info) => `data-pvcall="1" data-customer-id="${escHtml(info.customer_id || "")}" data-customer-name="${escHtml(info.customer_name || "")}" data-case-id="${escHtml(info.case_id || "")}" data-case-number="${escHtml(info.case_number || "")}" data-phone="${escHtml(info.phone || "")}"`;

  /* Trang khách: gắn dữ liệu cuộc gọi vào nút điện thoại có sẵn trong nhóm icon */
  function enhanceCustomer() {
    const c = state.currentCustomer;
    const body = document.getElementById("drawerBody");
    if (!c || !body || !document.getElementById("drawer").classList.contains("is-customer")) return;
    const btns = body.querySelector(".pvc-head .pvc-act-btns");
    if (!btns) return;
    const href = callTelHref(c.phone);
    const existing = [...btns.querySelectorAll('a[aria-label="Gọi"]')];
    if (!href || partner()) { existing.forEach((x) => x.remove()); return; }
    existing.forEach((a) => {
      a.setAttribute("href", href);
      a.classList.add("pvcall-btn");
      a.dataset.pvcall = "1";
      a.dataset.customerId = c.id;
      a.dataset.customerName = c.full_name || "";
      a.dataset.caseId = "";
      a.dataset.caseNumber = "";
      a.dataset.phone = c.phone || "";
      a.title = "Gọi";
    });
    /* v1.48: nút Zalo trên trang khách cũng mời ghi chú khi quay lại */
    btns.querySelectorAll('a[aria-label="Mở Zalo"]').forEach((a) => {
      a.dataset.pvzalo = "1";
      a.dataset.customerId = c.id;
      a.dataset.customerName = c.full_name || "";
      a.dataset.caseId = "";
      a.dataset.caseNumber = "";
      a.dataset.phone = c.phone || "";
    });
  }

  /* Trang ca: thêm nút Gọi vào nhóm 3 icon (ghi chú, ẩn, xoá) trên hàng tên ca, gọi SĐT ba mẹ của ca */
  function enhanceCase() {
    const c = state.currentCase;
    const body = document.getElementById("drawerBody");
    if (!c || !body || !document.getElementById("drawer").classList.contains("is-case")) return;
    const head = body.querySelector(":scope > #pvkHead");
    if (!head || head.querySelector(".pvcall-btn")) return;
    /* v1.51: khung bé / phản ánh cũng có class is-case; tránh gắn nút Gọi của ca cũ vào đó */
    if (!c.case_number || !(head.textContent || "").includes(c.case_number)) return;
    const html = callButtonHtml({
      customer_id: c.customer_id,
      customer_name: c.customer_name || "",
      case_id: c.id,
      case_number: c.case_number || "",
      phone: c.customer_phone || "",
    });
    if (!html) return;
    let acts = head.querySelector(".pvk-acts");
    if (!acts) {
      acts = document.createElement("div");
      acts.className = "pvc-acts pvk-acts";
      (head.querySelector(".pvc-name-row") || head).appendChild(acts);
    }
    let btns = acts.querySelector(".pvc-act-btns");
    if (!btns) { btns = document.createElement("div"); btns.className = "pvc-act-btns"; acts.appendChild(btns); }
    /* thứ tự nhóm icon: ghi chú, Gọi, ẩn, xoá */
    const note = btns.querySelector("#btnAddCaseNote");
    if (note) note.insertAdjacentHTML("afterend", html); else btns.insertAdjacentHTML("afterbegin", html);
  }

  /* ---------------- mục Cuộc gọi ---------------- */
  function timelineHtml(rows, showCase) {
    if (!rows.length) return `<p class="small muted pvcall-empty">Chưa có cuộc gọi nào được ghi lại.</p>`;
    return `<ol class="pvcall-list">${rows.map((r) => {
      const when = fmtVN(Date.parse(r.started_at || r.created_at));
      const dur = r.duration_sec != null ? `ước tính ${fmtDuration(r.duration_sec)}` : "";
      const cb = r.callback_at ? `Hẹn gọi lại ${fmtVN(Date.parse(r.callback_at))}` : "";
      const meta = [when, r.actor_name || "", showCase && r.case_number ? r.case_number : "", dur, cb].filter(Boolean).join(" · ");
      return `<li class="pvcall-item outcome-${escHtml(r.outcome || "")}">
        <span class="pvcall-item-ico" aria-hidden="true">${iconHtml(r.outcome === "zalo" ? "message" : "phone", 16)}</span>
        <div class="pvcall-item-main">
          <div class="pvcall-item-top"><span class="pvcall-outcome">${escHtml(r.outcome_label || "Cuộc gọi")}</span></div>
          ${r.note ? `<div class="pvcall-item-note">${escHtml(r.note)}</div>` : ""}
          <div class="pvcall-item-meta">${escHtml(meta)}</div>
        </div>
      </li>`;
    }).join("")}</ol>`;
  }

  async function fetchCalls(params) {
    const qs = new URLSearchParams(params).toString();
    const res = await api(`/api/calls?${qs}`);
    return (res && res.data) || [];
  }

  async function renderCustomerCalls() {
    const c = state.currentCustomer;
    const body = document.getElementById("drawerBody");
    if (!c || !body || partner()) return;
    if (!document.getElementById("drawer").classList.contains("is-customer")) return;
    if (body.querySelector("#pvcallCustSec")) return;
    const sec = document.createElement("section");
    sec.className = "pvc-sec pvcall-sec";
    sec.id = "pvcallCustSec";
    sec.innerHTML = `<h3 class="pvc-sec-head">Cuộc gọi${canLog() ? ` <button type="button" class="pvd-todo-add pvcall-add" title="Ghi cuộc gọi đã gọi ngoài app" aria-label="Ghi cuộc gọi">+</button>` : ""}</h3><div class="pvcall-body"><p class="small muted">Đang tải...</p></div>`;
    const addBtn = sec.querySelector(".pvcall-add");
    if (addBtn) addBtn.addEventListener("click", () => {
      const open = (c.cases || []).filter((x) => !Number(x.is_cancelled) && x.stage !== "complete" && x.current_stage !== "complete" && !x.archived_at);
      openCallNote({ manual: true, customer_id: c.id, customer_name: c.full_name || "", phone: c.phone || "", started_at: Date.now(),
        case_id: open.length === 1 ? open[0].id : null, case_number: open.length === 1 ? open[0].case_number : "", cases: open });
    });
    const rest = body.querySelector("#pvcRest");
    if (rest) rest.appendChild(sec); else body.appendChild(sec);
    try {
      const rows = await fetchCalls({ customer_id: c.id });
      if (state.currentCustomer && state.currentCustomer.id === c.id) sec.querySelector(".pvcall-body").innerHTML = timelineHtml(rows, true);
    } catch { sec.remove(); }
  }

  async function renderCaseCalls() {
    const c = state.currentCase;
    const body = document.getElementById("drawerBody");
    if (!c || !body || partner()) return;
    if (!document.getElementById("drawer").classList.contains("is-case")) return;
    if (body.querySelector("#pvcallCaseSec")) return;
    const headEl = body.querySelector(":scope > #pvkHead");
    if (headEl && c.case_number && !(headEl.textContent || "").includes(c.case_number)) return;
    const sec = document.createElement("section");
    sec.className = "pvc-sec pvcall-sec pvcall-case-sec";
    sec.id = "pvcallCaseSec";
    sec.innerHTML = `<h3 class="pvc-sec-head">Cuộc gọi</h3><div class="pvcall-body"><p class="small muted">Đang tải...</p></div>`;
    /* đặt trong mục Lịch sử nếu có, không thì trước mục Tệp, không thì cuối trang */
    const hist = [...body.querySelectorAll(":scope > .pvk-sec")].find((s) => s.dataset.acc === "history");
    if (hist) {
      const pane = hist.querySelector(".pv-acc-body") || hist;
      pane.appendChild(sec);
      sec.classList.add("pvcall-in-history");
    } else {
      const files = [...body.querySelectorAll(":scope > .pvk-sec")].find((s) => s.dataset.acc === "files");
      if (files) body.insertBefore(sec, files); else body.appendChild(sec);
    }
    try {
      const rows = await fetchCalls({ case_id: c.id });
      if (state.currentCase && state.currentCase.id === c.id) sec.querySelector(".pvcall-body").innerHTML = timelineHtml(rows, false);
    } catch { sec.remove(); }
  }

  function refreshTimelines(p) {
    const drawer = document.getElementById("drawer");
    if (!drawer || !drawer.classList.contains("open")) return;
    if (drawer.classList.contains("is-customer") && state.currentCustomer && state.currentCustomer.id === p.customer_id && typeof openCustomer === "function") {
      openCustomer(p.customer_id).catch(() => {});
    } else if (drawer.classList.contains("is-case") && state.currentCase && p.case_id && state.currentCase.id === p.case_id && typeof openCase === "function") {
      openCase(p.case_id).catch(() => {});
    }
  }

  function afterCustomer() { try { enhanceCustomer(); } catch (e) { console.warn("pvcall", e); } renderCustomerCalls(); }
  function afterCase() { try { enhanceCase(); } catch (e) { console.warn("pvcall", e); } renderCaseCalls(); }

  function wrap(name, after) {
    const orig = window[name];
    if (typeof orig !== "function" || orig._pvcall) return;
    const w = async function () {
      const r = await orig.apply(this, arguments);
      after();
      return r;
    };
    Object.keys(orig).forEach((k) => { w[k] = orig[k]; });
    w._pvcall = true;
    window[name] = w;
  }
  wrap("openCustomer", afterCustomer);
  wrap("openCase", afterCase);

  /* Nút của ca có thể được gom lại sau (adopt trong v32): theo dõi để thêm lại nút Gọi nếu bị thiếu. */
  const db = document.getElementById("drawerBody");
  if (db) {
    new MutationObserver(() => {
      const drawer = document.getElementById("drawer");
      if (drawer && drawer.classList.contains("is-case")) { try { enhanceCase(); } catch { /* */ } }
    }).observe(db, { childList: true, subtree: false });
  }

  window.PvCall = { callTelHref, openCallNote, loadPending };
})();
