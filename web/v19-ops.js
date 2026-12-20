/* Petvisa CRM v1.20 Đợt 3: loại ca xuất/nhập, nguồn HH mềm, lịch sử thông báo, thông báo đẩy. */
(function () {
  L.caseKind = { export: "Ca xuất", import: "Ca nhập", domestic: "Bay nội địa" };
  L.hhSource = {
    fanpage_hotline: "Fanpage / hotline",
    clinic: "Phòng khám giới thiệu",
    returning_customer: "Khách cũ",
    agent_director: "Đại lý / Giám đốc",
  };
  VIEWS.notifications = () => renderNotifications();
  if (typeof MORE_ITEMS !== "undefined" && !MORE_ITEMS.some((x) => x[0] === "notifications")) {
    const i = MORE_ITEMS.findIndex((x) => x[0] === "calendar");
    MORE_ITEMS.splice(i >= 0 ? i : 0, 0, ["notifications", "Thông báo", () => true]);
  }

  const origInbox = window.openInbox;
  window.openInbox = function () {
    location.hash = "#notifications";
  };
  if (origInbox) window.openInbox._legacy = origInbox;

  const origCase = window.openCase;
  if (typeof origCase === "function" && !origCase._pvOps) {
    const w = async function (id) {
      const r = await origCase.apply(this, arguments);
      try { if (state.currentCase && state.currentCase.id === id) pvRenderCaseOps(state.currentCase); } catch { /* */ }
      return r;
    };
    Object.keys(origCase).forEach((k) => { w[k] = origCase[k]; });
    w._pvOps = true;
    window.openCase = w;
  }
})();

function pvHhMissing(c) {
  if (!c || Number(c.is_cancelled) === 1) return false;
  if ((c.stage || c.current_stage) === "complete") return false;
  return !c.primary_source;
}


/* PVCB-41: đổi điểm đến ngay trong chi tiết ca; Bay nội địa -> Việt Nam. */
function pvBindCaseDest(c, box, can) {
  const wrap = box.querySelector('[data-dest-picker="pv_destination"]');
  if (!wrap || typeof pvBindDestPicker !== "function") return;
  const kindEl = box.querySelector("#pvCaseKind");
  const vn = typeof pvVnDest === "function" ? pvVnDest() : null;
  const note = wrap.querySelector(".pv-dest-note");
  const q = wrap.querySelector(".pv-dest-q");
  const lockDomestic = () => {
    const domestic = kindEl && kindEl.value === "domestic";
    if (domestic) {
      q.disabled = true;
      if (note) { note.hidden = false; note.textContent = "Bay nội địa: điểm đến là Việt Nam. Sân bay đến (SGN, HAN, DAD...) ghi tỉnh/thành."; }
    } else {
      q.disabled = !can;
      if (note) note.hidden = true;
    }
  };
  pvBindDestPicker(wrap, async (name, v) => {
    if (!v || v === c.destination_template_id) return;
    try {
      await patch(`/api/cases/${c.id}`, { destination_template_id: v });
      const d = pvDestById(v);
      toast(`Đã đổi điểm đến sang ${d ? pvDestName(d) : v}. Checklist cập nhật theo template của nước này.`);
      openCase(c.id).catch(showError);
    } catch (err) { toast(err.message); pvSetDestPicker(wrap, c.destination_template_id); }
  });
  if (kindEl) kindEl.addEventListener("change", lockDomestic);
  lockDomestic();
  // Ca cũ "Nước khác" nhưng mã nước là Việt Nam và loại nội địa: hiện Việt Nam.
  if (c.destination_template_id === "dst_other" && c.case_kind === "domestic" && String(c.destination_country_code || "") === "VN" && vn) {
    pvSetDestPicker(wrap, vn.id);
  }
}

function pvRenderCaseOps(c) {
  const body = $("drawerBody");
  if (!body || !c || isPartner()) return;
  body.querySelectorAll(".pv-ops-box").forEach((n) => n.remove());
  const box = document.createElement("div");
  box.className = "pv-ops-box";
  const kind = c.case_kind === "import" ? "import" : c.case_kind === "domestic" ? "domestic" : "export";
  const src = c.primary_source || "";
  const locked = Number(c.compensation_locked) === 1;
  const can = canWrite() && !locked;
  const miss = pvHhMissing(c);
  const missOwn = !c.owner_sales_id || !c.owner_operation_id;
  const kindOpts = [["export", "Ca xuất"], ["import", "Ca nhập"], ["domestic", "Bay nội địa"]].map(([k, l]) => `<option value="${k}" ${k === kind ? "selected" : ""}>${l}</option>`).join("");
  const srcOpts = `<option value="">Chưa chọn</option>` + Object.keys(L.hhSource).map((k) => `<option value="${esc(k)}" ${k === src ? "selected" : ""}>${esc(L.hhSource[k])}</option>`).join("");
  box.innerHTML = `
    <div class="pv-ops-row">
      <label>Loại ca
        <select id="pvCaseKind" ${can ? "" : "disabled"}>${kindOpts}</select>
      </label>
      <label>Nguồn chia HH
        <select id="pvCaseSource" ${can ? "" : "disabled"}>${srcOpts}</select>
      </label>
      ${typeof pvDestPickerField === "function" ? pvDestPickerField("pv_destination", c.destination_template_id || "", { label: "Điểm đến", disabled: !can }) : ""}
    </div>
    <div class="pv-ops-flags">
      ${kind === "import" ? `<span class="pv-kind-pill import">Ca nhập</span>` : kind === "domestic" ? `<span class="pv-kind-pill domestic">Bay nội địa</span>` : `<span class="pv-kind-pill">Ca xuất</span>`}
      ${miss ? `<span class="pv-hh-miss">Thiếu nguồn HH</span>` : ""}
      ${missOwn ? `<span class="pv-hh-miss soft">Chưa giao đủ Sales / Vận hành — giao sau được, ca hiện trong Việc của tôi</span>` : ""}
      ${locked ? `<span class="small muted">Đã khóa lúc hoàn tất.</span>` : `<span class="small muted">Nguồn chỉ bắt buộc khi hoàn tất. Chuyển giai đoạn trước, bổ sung sau được.</span>`}
    </div>`;
  const after = body.querySelector(".pva-box");
  if (after) after.after(box);
  else {
    const arch = body.querySelector(".arch-banner");
    if (arch) arch.after(box);
    else body.insertBefore(box, body.firstChild);
  }
  pvBindCaseDest(c, box, can);
  if (!can) return;
  $("pvCaseKind").addEventListener("change", async (e) => {
    const v = e.target.value;
    try {
      await patch(`/api/cases/${c.id}`, { case_kind: v });
      toast(v === "import" ? "Đã chuyển sang Ca nhập. Checklist không thuộc Ca nhập được ẩn, không xóa." : v === "domestic" ? "Đã chuyển sang Bay nội địa. Nếu chưa có template riêng, ca dùng checklist Ca xuất." : "Đã chuyển sang Ca xuất. Checklist Ca nhập được ẩn, không xóa.");
      openCase(c.id).catch(showError);
    } catch (err) { toast(err.message); e.target.value = kind; }
  });
  $("pvCaseSource").addEventListener("change", async (e) => {
    const v = e.target.value || null;
    try {
      await patch(`/api/cases/${c.id}`, { primary_source: v });
      toast(v ? "Đã ghi nguồn chia HH" : "Đã xóa nguồn chia HH");
      openCase(c.id).catch(showError);
    } catch (err) { toast(err.message); e.target.value = src; }
  });
}

function ntfWhen(iso) {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return d(iso);
  return new Date(t).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric" });
}

function ntfKindLabel(k) {
  const map = (typeof REMINDER_KINDS === "object" && REMINDER_KINDS) || {};
  if (k === "ticket_urgent") return "Phản ánh khẩn";
  if (k === "case_claim") return "Nhận ca";
  if (k === "case_claimed") return "Ca đã có người nhận";
  if (k === "case_assigned") return "Ca được giao";
  if (k === "tally_new_customer") return "Khách mới từ Tally";
  return map[k] || k || "Thông báo";
}

async function renderNotifications(filter) {
  const el = $("view-notifications");
  if (!el) return;
  const f = filter || state.ntfFilter || "all";
  state.ntfFilter = f;
  el.innerHTML = `<div class="pvn-wrap"><p class="muted">Đang tải...</p></div>`;
  const res = await api("/api/notifications?status=all");
  const rows = res.data || [];
  const unreadN = rows.filter((r) => !r.read_at && !r.resolved_at).length;
  const shown = rows.filter((r) => {
    if (f === "unread") return !r.read_at && !r.resolved_at;
    if (f === "open") return !r.resolved_at;
    if (f === "read") return Boolean(r.read_at);
    return true;
  });
  const chips = [
    ["all", "Tất cả"],
    ["open", "Còn mở"],
    ["unread", "Chưa đọc"],
    ["read", "Đã đọc"],
  ].map(([k, lab]) => `<button type="button" class="pv18-chip ${f === k ? "active" : ""}" data-ntf="${k}">${lab}</button>`).join("");
  const itemHtml = (r) => {
    const unread = !r.read_at && !r.resolved_at;
    const sev = r.severity === "danger" ? "danger" : r.severity === "warn" ? "warn" : "";
    const claim = r.kind === "case_claim" && r.case_id && !r.resolved_at;
    return `<li class="pvn-item ${unread ? "unread" : ""} ${r.resolved_at ? "done" : ""} ${sev}" data-id="${esc(r.id)}" data-case="${esc(r.case_id || "")}" data-ticket="${esc(r.ticket_id || "")}" data-customer="${esc(r.customer_id || "")}" data-dedupe="${esc(r.dedupe_key || "")}" tabindex="0" role="button">
      <span class="pvn-main"><span class="pvn-kind">${esc(ntfKindLabel(r.kind))}</span>
        <strong>${esc(r.title || "")}</strong>
        ${r.body ? `<span class="pvn-body">${esc(r.body)}</span>` : ""}
      </span>
      <span class="pvn-side">
        ${claim ? `<button type="button" class="primary small pvn-claim" data-claim="${esc(r.case_id)}" data-nid="${esc(r.id)}">${typeof pvClaimLabel === "function" ? pvClaimLabel() : "Nhận ca"}</button>` : (r.customer_id ? `<button type="button" class="secondary small pvn-open-cust" data-customer="${esc(r.customer_id)}" data-nid="${esc(r.id)}">Mở khách</button>` : "")}
        <span class="pvn-meta">${esc(ntfWhen(r.last_seen_at || r.created_at))}${r.resolved_at ? " · đã xong" : unread ? " · chưa đọc" : ""}</span>
      </span>
    </li>`;
  };
  const groups = (window.PvStaffUx && PvStaffUx.groupByCase) ? PvStaffUx.groupByCase(shown) : shown.map((r) => ({ key: r.id, items: [r] }));
  const items = groups.map((g) => {
    if (g.items.length < 2) return itemHtml(g.items[0]);
    const h = g.items[0];
    const unreadG = g.items.some((r) => !r.read_at && !r.resolved_at);
    const title = [h.case_number, h.pet_name, h.customer_name].filter(Boolean).join(" · ") || "Cùng một việc";
    const collapsed = !unreadG;
    return `<li class="pvn-group ${unreadG ? "unread" : ""} ${collapsed ? "is-collapsed" : ""}">
      <button type="button" class="pvn-ghead" data-ntf-group aria-expanded="${collapsed ? "false" : "true"}">
        <span><strong>${esc(title)}</strong><span class="pvn-gsub">${g.items.length} thông báo${unreadG ? " · còn chưa đọc" : ""}</span></span>
        <span class="pvn-gcount">${g.items.length}</span>
      </button>
      <ul class="pvn-glist">${g.items.map(itemHtml).join("")}</ul>
    </li>`;
  }).join("");
  el.innerHTML = `
    <div class="pvn-wrap">
      <div class="crm-page-head pvn-head"><div><h2>${ico("bell", 20)} Thông báo</h2>
        <p>Các thông báo đã gửi đến bạn. Bấm một dòng để mở ca, khách hoặc phản ánh liên quan.</p></div>
        <button type="button" class="primary pvn-readall" id="pvnReadAll" ${unreadN ? "" : "disabled"}>Đã đọc tất cả</button>
      </div>
      ${renderPushOptIn()}
      ${renderPushCard()}
      <div class="pvn-filters" role="tablist">${chips}</div>
      ${shown.length ? `<ul class="pvn-list">${items}</ul>` : `<p class="empty">Không có thông báo trong mục này.</p>`}
    </div>`;
  el.querySelectorAll("[data-ntf]").forEach((b) => b.addEventListener("click", () => renderNotifications(b.dataset.ntf).catch(showError)));
  el.querySelectorAll("[data-ntf-group]").forEach((b) => b.addEventListener("click", () => {
    const box = b.closest(".pvn-group");
    if (!box) return;
    const open = box.classList.toggle("is-collapsed") === false;
    b.setAttribute("aria-expanded", open ? "true" : "false");
  }));
  const ra = $("pvnReadAll");
  if (ra) ra.addEventListener("click", async () => {
    if (ra.disabled) return;
    ra.disabled = true;
    try {
      await post("/api/notifications/read-all");
      if (typeof updateBell === "function") updateBell();
      toast("Đã đánh dấu đã đọc tất cả");
      renderNotifications(f).catch(showError);
    } catch (err) { ra.disabled = false; toast(err.message); }
  });
  bindPushOptIn();
  el.querySelectorAll(".pvn-item").forEach((li) => li.addEventListener("click", (e) => {
    if (e.target.closest(".pvn-claim, .pvn-open-cust")) return;
    openNotification(li.dataset).catch(showError);
  }));
  el.querySelectorAll(".pvn-claim").forEach((b) => b.addEventListener("click", async (e) => {
    e.stopPropagation();
    try {
      if (typeof pvClaimCase === "function") await pvClaimCase(b.dataset.claim);
      else { await post(`/api/cases/${b.dataset.claim}/claim`); toast("Đã nhận ca"); }
      if (b.dataset.nid) { try { await post(`/api/notifications/${b.dataset.nid}/read`); } catch { /* */ } }
      if (typeof updateBell === "function") updateBell();
      renderNotifications(f).catch(showError);
      if (typeof openCase === "function") openCase(b.dataset.claim).catch(showError);
    } catch (err) { toast(err.message || err); renderNotifications(f).catch(showError); }
  }));
  el.querySelectorAll(".pvn-open-cust").forEach((b) => b.addEventListener("click", (e) => {
    e.stopPropagation();
    openNotification({ id: b.dataset.nid, customer: b.dataset.customer }).catch(showError);
  }));
  bindPushCard();
}

async function openNotification(ds) {
  const id = ds.id;
  if (id) { try { await post(`/api/notifications/${id}/read`); if (typeof updateBell === "function") updateBell(); } catch { /* */ } }
  if (ds.ticket) {
    location.hash = "#tickets";
    if (typeof openTicket === "function") await openTicket(ds.ticket);
    return;
  }
  if (ds.customer) {
    location.hash = "#customers?open=" + encodeURIComponent(ds.customer);
    if (typeof openCustomer === "function") await openCustomer(ds.customer);
    return;
  }
  if (ds.case) {
    if (typeof openCase === "function") await openCase(ds.case);
  }
}

function pvPushSupported() {
  return typeof window !== "undefined"
    && "serviceWorker" in navigator
    && "PushManager" in window
    && "Notification" in window
    && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1");
}

function pvIsIos() {
  return typeof isIosDevice === "function" ? isIosDevice() : (/iPad|iPhone|iPod/.test(navigator.userAgent || ""));
}

function pvIsStandalone() {
  return typeof isStandaloneApp === "function" ? isStandaloneApp()
    : (window.matchMedia("(display-mode: standalone)").matches || Boolean(navigator.standalone));
}

function pvB64urlToU8(s) {
  const pad = "=".repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

const PUSH_OPTIN_KEY = "pv-push-optin-dismissed";
function pushOptInDismissed() {
  try { return localStorage.getItem(PUSH_OPTIN_KEY) === "1"; } catch { return false; }
}
function renderPushOptIn() {
  if (pushOptInDismissed()) return "";
  if (typeof isPartner === "function" && isPartner()) return "";
  const iosNeed = pvIsIos() && !pvIsStandalone();
  const supported = pvPushSupported();
  if (supported && typeof Notification !== "undefined" && Notification.permission === "granted") return "";
  const txt = iosNeed
    ? "Để nhận tin nhắn và việc gấp trên iPhone: thêm Petvisa vào Màn hình chính, rồi mở từ icon đó."
    : supported && Notification.permission === "denied"
      ? "Thông báo đang bị chặn trên máy này. Mở cài đặt trình duyệt để cho phép Petvisa."
      : "Bật thông báo để nhận tin nhắn và việc gấp trên máy này.";
  return `<div class="pvn-optin" id="pvnOptIn" role="status">
    <p>${txt}</p>
    <div class="row-actions">
      ${supported && !iosNeed && Notification.permission !== "denied" ? `<button type="button" class="secondary small" id="pvnOptInYes">Bật thông báo</button>` : ""}
      <button type="button" class="ghost small" id="pvnOptInNo">Để sau</button>
    </div>
  </div>`;
}
function bindPushOptIn() {
  const box = $("pvnOptIn");
  if (!box) return;
  const hide = () => { try { localStorage.setItem(PUSH_OPTIN_KEY, "1"); } catch { /* */ } box.remove(); };
  const no = $("pvnOptInNo");
  if (no) no.addEventListener("click", hide);
  const yes = $("pvnOptInYes");
  if (yes) yes.addEventListener("click", async () => {
    yes.disabled = true;
    try {
      const on = $("pvnPushOn");
      if (on) on.click();
      else {
        const perm = await Notification.requestPermission();
        if (perm !== "granted") { toast("Chưa được cho phép thông báo"); yes.disabled = false; return; }
      }
      hide();
    } catch (err) { toast(err.message || "Không bật được thông báo"); yes.disabled = false; }
  });
}

function renderPushCard() {
  const granted = typeof Notification !== "undefined" && Notification.permission === "granted";
  if (!granted) return "";
  return `<section class="card pvn-push pvn-push-compact" id="pvnPush">
    <div class="row-actions">
      <button type="button" class="secondary small" id="pvnPushOn" disabled>Đã bật trên máy này</button>
      <button type="button" class="secondary small" id="pvnPushOff">Tắt trên máy này</button>
    </div>
    <p class="small muted" id="pvnPushMsg"></p>
  </section>`;
}

function bindPushCard() {
  const on = $("pvnPushOn");
  const off = $("pvnPushOff");
  const msg = $("pvnPushMsg");
  if (!on) return;
  (async () => {
    if (!pvPushSupported()) return;
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        on.textContent = "Đã bật trên máy này";
        on.disabled = true;
        if (off) off.hidden = false;
      }
    } catch { /* */ }
  })();
  on.addEventListener("click", async () => {
    msg.textContent = "";
    try {
      if (pvIsIos() && !pvIsStandalone()) {
        msg.textContent = "Cần thêm CRM vào Màn hình chính rồi mở từ icon đó trước khi bật thông báo.";
        return;
      }
      const cfg = await api("/api/push/config");
      const key = cfg.data && cfg.data.public_key;
      if (!key || !cfg.data.configured) {
        msg.textContent = "Máy chủ chưa cấu hình thông báo đẩy. Báo Admin khi đưa bản này lên.";
        return;
      }
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        msg.textContent = "Trình duyệt đang tắt quyền thông báo. Mở cài đặt trình duyệt hoặc Cài đặt máy, bật thông báo cho Petvisa CRM, rồi thử lại.";
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: pvB64urlToU8(key) });
      await post("/api/push/subscribe", { ...sub.toJSON(), user_agent: navigator.userAgent });
      on.textContent = "Đã bật trên máy này";
      on.disabled = true;
      if (off) off.hidden = false;
      toast("Đã bật thông báo trên điện thoại này");
    } catch (err) {
      msg.textContent = err.message || "Không bật được thông báo trên máy này.";
    }
  });
  if (off) off.addEventListener("click", async () => {
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await post("/api/push/unsubscribe", { endpoint: sub.endpoint });
        await sub.unsubscribe();
      }
      off.hidden = true;
      on.disabled = false;
      on.textContent = "Bật thông báo trên điện thoại";
      toast("Đã tắt thông báo trên máy này");
    } catch (err) { toast(err.message); }
  });
}
