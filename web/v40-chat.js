/* Petvisa CRM v1.60: chat nội bộ + BUZZ (kiểu Yahoo).
   - Nút 💬 cạnh chuông: danh sách trò chuyện (Cả công ty, nhóm, nhắn riêng, chat theo ca), có số tin chưa đọc.
   - Nhắn chữ, gửi ảnh / tệp, gõ mã ca (HS…/PV-…) thành liên kết mở ca.
   - BUZZ: máy người nhận rung màn hình + kêu + rung điện thoại (Android) + thông báo đẩy.
   - Hỏi tin mới định kỳ: 3 giây khi đang mở 1 cuộc trò chuyện, 8 giây khi chạy nền. */
(function () {
  "use strict";
  const POLL_OPEN_MS = 3000;
  const POLL_BG_MS = 8000;
  const CASE_RE = /\b((?:HS|BG)\d{6}-\d{2,4}(?:\d(?:CHO|MEO|MIX))?|PV-\d{4}-\d{4})\b/g;
  const KIND_ICON = { company: "🏢", group: "👥", case: "✈️" };

  const back = (iso, ms) => new Date(new Date(iso).getTime() - ms).toISOString();
  const S = { seenBuzz: new Set(), open: false, rooms: [], roomId: null, room: null, msgs: [], lastAt: null, since: null, unread: 0, staff: null, view: "list", openTimer: null, bgTimer: null, sending: false, ready: false, lastRead: 0 };

  const isStaff = () => state.me && !(typeof isPartner === "function" && isPartner());
  const fmtTime = (iso) => {
    if (!iso) return "";
    const t = new Date(iso);
    const now = new Date();
    const hm = t.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Ho_Chi_Minh" });
    const sameDay = t.toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) === now.toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
    return sameDay ? hm : `${t.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", timeZone: "Asia/Ho_Chi_Minh" })} ${hm}`;
  };
  const avatar = (name, kind) => {
    if (KIND_ICON[kind]) return `<span class="pvc-av is-kind">${KIND_ICON[kind]}</span>`;
    let h = 0; for (const ch of String(name || "?")) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const colors = typeof AVATAR_COLORS !== "undefined" ? AVATAR_COLORS : ["#c2410c", "#2d5f8a", "#2f7a4f", "#7c3aed"];
    return `<span class="pvc-av" style="--av:${colors[h % colors.length]}">${esc(typeof pvStaffInitials === "function" ? pvStaffInitials(name) : String(name || "?").slice(0, 2))}</span>`;
  };
  function linkify(text) {
    let out = esc(text || "");
    out = out.replace(/(https?:\/\/[^\s<]+)/g, (u) => `<a href="${u}" target="_blank" rel="noopener">${u}</a>`);
    out = out.replace(CASE_RE, (code) => `<a href="#" class="pvc-case" data-casecode="${code}">${code}</a>`);
    return out.replace(/\n/g, "<br>");
  }

  /* ---------- âm thanh + rung cho BUZZ ---------- */
  let audio = null;
  function buzzEffect(from) {
    wiggle();
    document.documentElement.classList.remove("pvc-shake");
    void document.documentElement.offsetWidth;
    document.documentElement.classList.add("pvc-shake");
    setTimeout(() => document.documentElement.classList.remove("pvc-shake"), 900);
    try { if (navigator.vibrate) navigator.vibrate([300, 120, 300, 120, 600]); } catch { /* */ }
    playBuzzFile().catch(() => { try { buzzSound(); } catch { /* trình duyệt chặn âm thanh khi chưa chạm màn hình */ } });
    if (from && typeof toast === "function") toast(`⚡ ${from} BUZZ bạn!`);
  }
  /* tiếng BUZZ dự phòng (khi không tải được /sounds/buzz.mp3): tiếng "bíp bíp bíp" ban đầu của v1.60 */
  function buzzSound() {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === "suspended") audio.resume().catch(() => {});
    const t0 = audio.currentTime;
    [0, 0.18, 0.36].forEach((dt) => {
      const o = audio.createOscillator();
      const g = audio.createGain();
      o.type = "square";
      o.frequency.setValueAtTime(140, t0 + dt);
      o.frequency.linearRampToValueAtTime(90, t0 + dt + 0.14);
      g.gain.setValueAtTime(0.18, t0 + dt);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + dt + 0.15);
      o.connect(g).connect(audio.destination);
      o.start(t0 + dt);
      o.stop(t0 + dt + 0.16);
    });
  }
  /* v1.72: tiếng BUZZ dùng tệp /sounds/buzz.mp3 do anh Huy cung cấp; tải 1 lần rồi giữ sẵn.
     Nếu tệp không tải được thì dùng tiếng "bíp bíp bíp" ban đầu ở trên. */
  let buzzBuf = null, buzzLoading = null;
  function loadBuzzFile() {
    if (buzzBuf) return Promise.resolve(buzzBuf);
    if (buzzLoading) return buzzLoading;
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    buzzLoading = fetch("/sounds/buzz.mp3").then((r) => { if (!r.ok) throw new Error("no buzz file"); return r.arrayBuffer(); })
      .then((ab) => new Promise((res, rej) => audio.decodeAudioData(ab, res, rej)))
      .then((b) => { buzzBuf = b; return b; })
      .catch((e) => { buzzLoading = null; throw e; });
    return buzzLoading;
  }
  async function playBuzzFile() {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === "suspended") { try { await audio.resume(); } catch { /* */ } }
    const b = await loadBuzzFile();
    const src = audio.createBufferSource();
    const g = audio.createGain(); g.gain.value = 1;
    src.buffer = b;
    src.connect(g).connect(audio.destination);
    src.start();
  }
  /* trình duyệt chỉ cho phát tiếng sau lần chạm đầu tiên: mở khoá âm thanh sẵn */
  ["pointerdown", "keydown", "touchstart"].forEach((ev) => window.addEventListener(ev, function unlock() {
    try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === "suspended") audio.resume(); loadBuzzFile().catch(() => {}); } catch { /* */ }
    window.removeEventListener(ev, unlock);
  }, { once: true, passive: true }));
  window.pvBuzzSound = () => playBuzzFile().catch(() => { try { buzzSound(); } catch { /* */ } });

  function ding() {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      const o = audio.createOscillator();
      const g = audio.createGain();
      o.type = "sine";
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.08, audio.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.25);
      o.connect(g).connect(audio.destination);
      o.start();
      o.stop(audio.currentTime + 0.26);
    } catch { /* */ }
  }

  /* ---------- nút trên thanh đầu ---------- */
  /* v1.94: Chat nằm trên thanh menu dưới (điện thoại) và thanh bên (máy tính): mọi nút có data-chat-nav.
     Bấm qua lắng nghe chung nên thanh bên vẽ lại vẫn chạy. Nút chat nổi không còn hiện (CSS). */
  function navButtons() { return document.querySelectorAll("[data-chat-nav]"); }
  function paintNav() {
    navButtons().forEach((b) => {
      b.classList.toggle("active", S.open);
      b.setAttribute("aria-expanded", S.open ? "true" : "false");
      const badge = b.querySelector(".pv-chat-badge");
      if (badge) badge.textContent = S.unread ? (S.unread > 99 ? "99+" : String(S.unread)) : "";
      b.setAttribute("aria-label", S.unread ? `Chat nội bộ, ${S.unread} tin chưa đọc` : "Chat nội bộ");
    });
  }
  document.addEventListener("click", (ev) => {
    const b = ev.target && ev.target.closest && ev.target.closest("[data-chat-nav]");
    if (!b) return;
    ev.preventDefault();
    if (!isStaff()) return;
    if (S.open) close(); else open();
  });
  function mountButton() {
    /* v1.64: nút chat nổi ở góc dưới bên phải (điện thoại: ngay trên nút +), có tin mới thì lắc + số chưa đọc */
    paintNav();
    if ($("btnChat") || !isStaff()) return;
    const b = document.createElement("button");
    b.id = "btnChat";
    b.type = "button";
    b.className = "pvc-fab";
    b.title = "Chat nội bộ";
    b.setAttribute("aria-label", "Chat nội bộ");
    b.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12Z"/><path d="M8.5 11h.01M12 11h.01M15.5 11h.01"/></svg><span class="pvc-fab-badge" id="chatBadge"></span>`;
    b.addEventListener("click", () => (S.open ? close() : open()));
    document.body.appendChild(b);
  }
  function wiggle() {
    [$("btnChat"), ...navButtons()].forEach((b) => {
      if (!b) return;
      b.classList.remove("is-wiggle");
      void b.offsetWidth;
      b.classList.add("is-wiggle");
      setTimeout(() => b.classList.remove("is-wiggle"), 1300);
    });
  }
  function setBadge(n) {
    if (n > (S.unread || 0) && S.ready) wiggle();
    S.unread = n;
    const b = $("chatBadge");
    if (b) b.textContent = n ? (n > 99 ? "99+" : String(n)) : "";
    paintNav();
  }

  /* ---------- khung chat ---------- */
  function shell() {
    let el = $("pvChat");
    if (el) return el;
    el = document.createElement("aside");
    el.id = "pvChat";
    el.className = "pvc";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", "Chat nội bộ");
    el.hidden = true;
    document.body.appendChild(el);
    el.addEventListener("click", onClick);
    el.addEventListener("keydown", onKey);
    return el;
  }
  async function open(roomId) {
    if (!isStaff()) return;
    const el = shell();
    S.open = true;
    el.hidden = false;
    document.body.classList.add("pvc-on");
    paintNav();
    if (roomId) return openRoom(roomId);
    S.view = "list";
    paintList(true);
    await loadRooms();
    paintList();
  }
  function close() {
    S.open = false;
    S.roomId = null;
    S.room = null;
    clearInterval(S.openTimer);
    const el = $("pvChat");
    if (el) el.hidden = true;
    document.body.classList.remove("pvc-on");
    paintNav();
  }
  async function loadRooms() {
    try { S.rooms = (await api("/api/chat/rooms")).data || []; } catch (err) { toast(err.message); }
    setBadge(S.rooms.filter((r) => !r.muted).reduce((a, r) => a + (r.unread || 0), 0));
  }

  function paintList(loading) {
    const el = shell();
    const rows = S.rooms.map((r) => `<button type="button" class="pvc-room ${r.unread ? "is-unread" : ""}" data-room="${esc(r.id)}">
        ${avatar(r.name, r.kind)}
        <span class="pvc-room-main">
          <span class="pvc-room-top"><b>${esc(r.name)}</b><small>${esc(fmtTime(r.last_message && r.last_message.at))}</small></span>
          <span class="pvc-room-last">${r.last_message ? `${r.kind !== "dm" && r.last_message.user_name ? `${esc(r.last_message.user_name)}: ` : ""}${esc(r.last_message.body || "")}` : `<i>Chưa có tin nhắn</i>`}</span>
        </span>
        ${r.muted ? `<span class="pvc-muted" title="Đã tắt thông báo">🔕</span>` : ""}${r.unread ? `<span class="pvc-unread">${r.unread}</span>` : ""}
      </button>`).join("");
    el.innerHTML = `
      <header class="pvc-head">
        <h3>Chat nội bộ</h3>
        <button type="button" class="pvc-ib" data-act="new-dm" title="Nhắn riêng" aria-label="Nhắn riêng">✉️</button>
        <button type="button" class="pvc-ib" data-act="new-group" title="Tạo nhóm" aria-label="Tạo nhóm">👥＋</button>
        <button type="button" class="pvc-ib" data-act="close" title="Đóng" aria-label="Đóng">✕</button>
      </header>
      <div class="pvc-body pvc-rooms">${loading && !S.rooms.length ? `<p class="pvc-empty">Đang tải…</p>` : rows || `<p class="pvc-empty">Chưa có cuộc trò chuyện.</p>`}</div>`;
  }

  async function ensureStaff() {
    if (!S.staff) S.staff = (await api("/api/chat/staff")).data || [];
    return S.staff;
  }
  async function paintPicker(mode) {
    const el = shell();
    S.view = mode;
    el.innerHTML = `<header class="pvc-head"><button type="button" class="pvc-ib" data-act="back" aria-label="Quay lại">←</button><h3>${mode === "new-dm" ? "Nhắn riêng cho" : "Tạo nhóm"}</h3></header>
      <div class="pvc-body"><p class="pvc-empty">Đang tải…</p></div>`;
    const staff = await ensureStaff();
    const body = el.querySelector(".pvc-body");
    if (!body) return;
    body.innerHTML = mode === "new-dm"
      ? `<div class="pvc-pick">${staff.map((u) => `<button type="button" class="pvc-room" data-dm="${esc(u.id)}">${avatar(u.name)}<span class="pvc-room-main"><b>${esc(u.name)}</b><span class="pvc-room-last">${esc((L.role && L.role[u.role]) || u.role || "")}</span></span></button>`).join("") || `<p class="pvc-empty">Chưa có nhân viên khác.</p>`}</div>`
      : `<div class="pvc-group-form">
          <label>Tên nhóm<input type="text" id="pvcGroupName" maxlength="80" placeholder="Ví dụ: Nhóm Sales, Giấy tờ châu Âu" /></label>
          <div class="pvc-pick">${staff.map((u) => `<label class="pvc-check">${avatar(u.name)}<span>${esc(u.name)}</span><input type="checkbox" value="${esc(u.id)}" /></label>`).join("")}</div>
          <button type="button" class="primary" data-act="create-group">Tạo nhóm</button>
        </div>`;
  }

  async function openRoom(roomId, roomObj) {
    const el = shell();
    S.view = "room";
    S.roomId = roomId;
    S.room = roomObj || S.rooms.find((r) => r.id === roomId) || null;
    S.msgs = [];
    S.lastAt = null;
    el.innerHTML = `<header class="pvc-head"><button type="button" class="pvc-ib" data-act="back" aria-label="Quay lại">←</button>
        <div class="pvc-title" id="pvcTitle"><b>${esc(S.room ? S.room.name : "Đang tải…")}</b></div>
        <button type="button" class="pvc-buzz" data-act="buzz" title="BUZZ!">⚡ BUZZ</button>
        <button type="button" class="pvc-ib" data-act="room-menu" title="Tuỳ chọn" aria-label="Tuỳ chọn">⋯</button>
        <button type="button" class="pvc-ib" data-act="close" title="Đóng" aria-label="Đóng">✕</button>
      </header>
      <div class="pvc-body pvc-msgs" id="pvcMsgs"><p class="pvc-empty">Đang tải…</p></div>
      <form class="pvc-compose" id="pvcForm">
        <label class="pvc-ib pvc-attach" title="Gửi ảnh / tệp" aria-label="Gửi ảnh / tệp">📎<input type="file" id="pvcFile" hidden accept="image/*,.pdf,.doc,.docx,.heic" /></label>
        <textarea id="pvcText" rows="1" placeholder="Nhắn tin… (gõ mã ca HS… / BG… để gắn ca)" aria-label="Nội dung tin nhắn"></textarea>
        <button type="submit" class="primary pvc-send" aria-label="Gửi">➤</button>
      </form>`;
    const form = $("pvcForm");
    form.addEventListener("submit", (e) => { e.preventDefault(); send(); });
    $("pvcMsgs").addEventListener("click", (e) => {
      const b = e.target.closest("[data-sort]");
      if (!b) return;
      e.preventDefault();
      const m = S.msgs.find((x) => x.id === b.dataset.sort);
      if (m && m.file) openSort(m);
    });
    $("pvcFile").addEventListener("change", () => { const f = $("pvcFile").files[0]; if (f) sendFile(f); });
    const ta = $("pvcText");
    ta.addEventListener("input", () => { ta.style.height = "auto"; ta.style.height = Math.min(120, ta.scrollHeight) + "px"; });
    if (!S.room) {
      try { await loadRooms(); S.room = S.rooms.find((r) => r.id === roomId) || null; } catch { /* */ }
      const t = $("pvcTitle");
      if (t && S.room) t.innerHTML = `<b>${esc(S.room.name)}</b>`;
    }
    paintTitle();
    await loadMsgs(true);
    clearInterval(S.openTimer);
    S.openTimer = setInterval(() => { if (S.open && S.view === "room" && !document.hidden) loadMsgs(false); }, POLL_OPEN_MS);
    if (window.matchMedia("(min-width: 1024px)").matches) ta.focus();
  }
  function paintTitle() {
    const t = $("pvcTitle");
    if (!t || !S.room) return;
    const sub = S.room.kind === "group" ? `${S.room.members.length} người` : S.room.kind === "company" ? "Mọi nhân viên" : S.room.kind === "case" ? `${S.room.case_number ? S.room.case_number + " · " : ""}Ai mở ca cũng thấy` : "";
    t.innerHTML = `<b>${esc(S.room.name)}</b>${sub ? `<small>${esc(sub)}</small>` : ""}`;
  }
  async function loadMsgs(first) {
    if (!S.roomId) return;
    const rid = S.roomId;
    let res;
    try { res = await api(`/api/chat/rooms/${encodeURIComponent(rid)}/messages${S.lastAt ? `?after=${encodeURIComponent(back(S.lastAt, 5000))}` : ""}`); }
    catch (err) { if (first) { const b = $("pvcMsgs"); if (b) b.innerHTML = `<p class="pvc-empty">${esc(err.message)}</p>`; } return; }
    if (rid !== S.roomId) return;
    const rows = (res.data || []).filter((m) => !S.msgs.some((x) => x.id === m.id));
    if (!first && !rows.length) return;
    const fresh = !first && rows.some((m) => m.user_id !== (state.me && state.me.id));
    S.msgs = S.msgs.concat(rows);
    if (S.msgs.length) S.lastAt = S.msgs[S.msgs.length - 1].at;
    paintMsgs(first);
    rows.forEach((m) => { if (m.kind === "buzz") S.seenBuzz.add(m.id); });
    if (fresh) { const b = rows.find((m) => m.kind === "buzz" && m.user_id !== state.me.id); if (b) buzzEffect(b.user_name); else ding(); }
    markRead();
  }
  function markRead() {
    if (!S.roomId || document.hidden) return;
    if (Date.now() - S.lastRead < 1500) return;
    S.lastRead = Date.now();
    post(`/api/chat/rooms/${encodeURIComponent(S.roomId)}/read`, {}).then(() => poll()).catch(() => {});
  }
  function msgHtml(m, prev) {
    const mine = state.me && m.user_id === state.me.id;
    if (m.kind === "system") return `<div class="pvc-sys">${esc(m.user_name || "")} ${esc(m.body || "")} · ${esc(fmtTime(m.at))}</div>`;
    if (m.kind === "buzz") return `<div class="pvc-sys pvc-buzzmsg">⚡ <b>${esc(mine ? "Bạn" : m.user_name || "")}</b> đã BUZZ! · ${esc(fmtTime(m.at))}</div>`;
    const sameAuthor = prev && prev.user_id === m.user_id && prev.kind !== "system" && prev.kind !== "buzz" && (new Date(m.at) - new Date(prev.at)) < 5 * 60 * 1000;
    let inner = "";
    if (m.deleted) inner = `<i class="muted">Tin đã xoá</i>`;
    else if (m.file) {
      const img = /^image\//.test(m.file.type || "") && !/heic/i.test(m.file.type || "");
      inner = img ? `<a href="${esc(m.file.url)}?inline=1" target="_blank" rel="noopener"><img class="pvc-img" src="${esc(m.file.url)}?inline=1" alt="${esc(m.file.name || "")}" loading="lazy" /></a>`
        : `<a class="pvc-file" href="${esc(m.file.url)}" target="_blank" rel="noopener">📄 ${esc(m.file.name || "Tệp")}<small>${m.file.size ? ` · ${Math.max(1, Math.round(m.file.size / 1024))} KB` : ""}</small></a>`;
      if (m.body) inner += `<div>${linkify(m.body)}</div>`;
      /* v1.72: xếp tệp trong chat vào hồ sơ ca / bé / khách */
      inner += `<button type="button" class="pvc-sortbtn" data-sort="${esc(m.id)}" title="Xếp tệp này vào hồ sơ ca / bé / khách">📁 Xếp vào hồ sơ</button>`;
    } else inner = linkify(m.body || "");
    return `<div class="pvc-msg ${mine ? "is-mine" : ""} ${sameAuthor ? "is-cont" : ""}" data-mid="${esc(m.id)}">
      ${!mine && !sameAuthor ? `<div class="pvc-who">${esc(m.user_name || "")}</div>` : ""}
      <div class="pvc-bubble">${inner}<span class="pvc-at">${esc(fmtTime(m.at))}</span></div>
    </div>`;
  }
  /* ---------- v1.72: tấm "Xếp vào hồ sơ" (nằm trong khung chat, không đóng chat) ---------- */
  const SORT = { m: null, tab: "case", q: "", rows: [], pick: null };
  const PET_PHOTO_LABEL = "Ảnh đại diện bé";
  const ST_L = { missing: "thiếu", received: "đã nhận", verified: "đã kiểm tra" };
  function sortClose() { const el = $("pvcSort"); if (el) el.remove(); SORT.m = null; }
  function openSort(m) {
    SORT.m = m; SORT.pick = null; SORT.q = "";
    SORT.tab = S.room && S.room.case_id ? "case" : SORT.tab || "case";
    const host = $("pvChat");
    if (!host) return;
    const old = $("pvcSort"); if (old) old.remove();
    host.insertAdjacentHTML("beforeend", `<div class="pvc-sort" id="pvcSort" role="dialog" aria-label="Xếp tệp vào hồ sơ">
      <div class="pvc-sort-card">
        <div class="pvc-sort-head"><b>Xếp vào hồ sơ</b><button type="button" class="pvc-x" id="pvcSortX" aria-label="Đóng">×</button></div>
        <p class="pvc-sort-file">📄 ${esc(m.file.name || "Tệp")}</p>
        <div class="pvc-sort-tabs" role="tablist">${[["case", "Ca"], ["pet", "Bé"], ["customer", "Khách"]].map(([k, l]) => `<button type="button" role="tab" data-stab="${k}" aria-selected="${SORT.tab === k}">${l}</button>`).join("")}</div>
        <div id="pvcSortBody"></div>
      </div></div>`);
    $("pvcSortX").onclick = sortClose;
    $("pvcSort").addEventListener("click", (e) => { if (e.target.id === "pvcSort") sortClose(); });
    $("pvcSort").querySelectorAll("[data-stab]").forEach((b) => b.addEventListener("click", () => { SORT.tab = b.dataset.stab; SORT.pick = null; SORT.q = ""; $("pvcSort").querySelectorAll("[data-stab]").forEach((x) => x.setAttribute("aria-selected", String(x === b))); paintSort(); }));
    paintSort();
    if (S.room && S.room.case_id && SORT.tab === "case") preselectCase(S.room.case_id);
  }
  async function preselectCase(caseId) {
    try {
      const rows = (await api(`/api/cases?work_tab=all`)).data || [];
      const r = rows.find((x) => x.id === caseId);
      if (r && SORT.m && SORT.tab === "case") { SORT.pick = r; paintSort(); }
    } catch { /* */ }
  }
  function paintSort() {
    const box = $("pvcSortBody");
    if (!box) return;
    if (!SORT.pick) {
      box.innerHTML = `<input class="pvc-sort-q" id="pvcSortQ" type="search" placeholder="${SORT.tab === "case" ? "Tìm mã ca, tên khách, tên bé…" : SORT.tab === "pet" ? "Tìm tên bé, số chip…" : "Tìm tên khách, SĐT…"}" value="${esc(SORT.q)}" />
        <div class="pvc-sort-list" id="pvcSortList"><p class="pvc-empty">Đang tải…</p></div>`;
      const q = $("pvcSortQ");
      let t = null;
      q.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => { SORT.q = q.value.trim(); loadSort(); }, 280); });
      setTimeout(() => q.focus(), 50);
      loadSort();
      return;
    }
    const p = SORT.pick;
    const img = /^image\//.test(SORT.m.file.type || "");
    let opts = "";
    let title = "";
    if (SORT.tab === "case") {
      title = `${p.case_number} · ${p.customer_name || ""}`;
      const pets = (Array.isArray(p.pets) && p.pets.length) ? p.pets : [{ id: p.pet_id, name: p.pet_name }];
      const items = (p.req_items || []).filter((x) => x.s !== "not_applicable");
      /* v1.73: xếp được vào mọi mục như bảng "Việc của khách" trên tab Ca */
      const ckIc = (x) => (window.pvReqGroupOf ? window.pvReqGroupOf(x.k, x.l) : { ic: "doc", owner: false });
      const ckFor = (ic) => items.find((x) => ckIc(x).ic === ic && ckIc(x).owner);
      const ckOpt = (x) => {
        const g = ckIc(x);
        const pn = (pets.find((q) => q.id === x.p) || {}).name || "";
        return `<option value="ck:${esc(x.i)}">${esc(x.l)}${g.owner ? " · Ba mẹ" : pn ? ` · ${esc(pn)}` : ""} (${ST_L[x.s] || x.s})</option>`;
      };
      const ownerItems = items.filter((x) => ckIc(x).owner);
      const petItems = items.filter((x) => !ckIc(x).owner);
      const canMoney = typeof can === "function" && can("money.edit");
      const guess = sortGuess(SORT.m.file.name || "");
      opts = `<optgroup label="Việc của khách">
          ${canMoney ? `<option value="pay" ${guess === "pay" ? "selected" : ""}>💸 Ảnh chuyển khoản (cọc / thanh toán)</option>` : ""}
          <option value="lbl:Báo giá" ${guess === "quote" ? "selected" : ""}>🧾 Báo giá (ảnh / PDF)</option>
          <option value="passport" ${guess === "passport" ? "selected" : ""}>🛂 Hộ chiếu ba mẹ (trang thông tin)</option>
          <option value="${ckFor("ticket") ? `ck:${esc(ckFor("ticket").i)}` : "lbl:Vé máy bay ba mẹ"}" ${guess === "ticket" ? "selected" : ""}>🎫 Vé máy bay ba mẹ</option>
          ${ownerItems.filter((x) => !["passport", "ticket"].includes(ckIc(x).ic)).map(ckOpt).join("")}
          <option value="lbl:Chỗ cho bé trên chuyến bay" ${guess === "seat" ? "selected" : ""}>💺 Xác nhận chỗ cho bé (hãng bay)</option>
        </optgroup>
        ${petItems.length ? `<optgroup label="Giấy tờ của bé">${petItems.map(ckOpt).join("")}</optgroup>` : ""}
        <optgroup label="Khác">
          ${img ? pets.filter((q) => q.id).map((q) => `<option value="photo:${esc(q.id)}">📷 Ảnh đại diện ${esc(pvbe(q.name || ""))}</option>`).join("") : ""}
          <option value="case" ${!guess ? "selected" : ""}>📁 Tệp chung của ca</option>
        </optgroup>`;
    } else if (SORT.tab === "pet") {
      title = `${p.name || "Bé"}${p.customer_name ? ` · ${p.customer_name}` : ""}`;
      opts = `<option value="pet">Tệp của bé</option>${img ? `<option value="photo:${esc(p.id)}">Ảnh đại diện của bé</option>` : ""}`;
    } else {
      title = `${p.full_name}${p.phone ? ` · ${p.phone}` : ""}`;
      opts = `<option value="customer">Tệp của khách (ba mẹ)</option>`;
    }
    box.innerHTML = `<div class="pvc-sort-pick"><span>${esc(title)}</span><button type="button" class="pvc-sort-chg" id="pvcSortChg">Đổi</button></div>
      <label class="pvc-sort-lab">Xếp vào mục<select id="pvcSortSel">${opts}</select></label>
      <div class="pvc-sort-pay" id="pvcSortPay" hidden>
        <div class="pvc-sort-seg"><label><input type="radio" name="pvcPayKind" value="deposit" checked /> Cọc</label><label><input type="radio" name="pvcPayKind" value="balance" /> Phần còn lại</label></div>
        <label class="pvc-sort-lab">Số tiền (đ) — bỏ trống nếu chỉ lưu ảnh<input id="pvcSortAmt" inputmode="numeric" placeholder="vd 5.000.000" /></label>
      </div>
      <label class="pvc-sort-lab">Mô tả<input id="pvcSortLabel" value="${esc((SORT.m.file.name || "").replace(/\.[a-z0-9]+$/i, ""))}" /></label>
      <button type="button" class="pvc-sort-go" id="pvcSortGo">Lưu vào hồ sơ</button>`;
    $("pvcSortChg").onclick = () => { SORT.pick = null; paintSort(); };
    $("pvcSortGo").onclick = doSort;
    const sel = $("pvcSortSel");
    const syncPay = () => { const pp = $("pvcSortPay"); if (pp) pp.hidden = sel.value !== "pay"; };
    sel.addEventListener("change", syncPay); syncPay();
    const amt = $("pvcSortAmt");
    if (amt) amt.addEventListener("input", () => { const n = Number(amt.value.replace(/[^\d]/g, "")); amt.value = n ? n.toLocaleString("vi-VN") : ""; });
  }
  async function loadSort() {
    const list = $("pvcSortList");
    if (!list) return;
    const q = SORT.q;
    try {
      let rows = [];
      if (SORT.tab === "case") {
        rows = (await api(`/api/cases?work_tab=all${q ? `&q=${encodeURIComponent(q)}` : "&sales=me"}`)).data || [];
        if (!q && !rows.length) rows = (await api("/api/cases?work_tab=all")).data || [];
        rows = rows.filter((r) => q || r.stage !== "complete").slice(0, 25);
        list.innerHTML = rows.length ? rows.map((r) => `<button type="button" data-sid="${esc(r.id)}"><b class="mono">${esc(r.case_number)}</b><span>${esc(r.customer_name || "")} · ${esc((r.pets || []).map((x) => x.name).join(", ") || r.pet_name || "")}</span></button>`).join("") : `<p class="pvc-empty">Không thấy ca phù hợp.</p>`;
      } else if (SORT.tab === "pet") {
        rows = (await api(`/api/pets${q ? `?q=${encodeURIComponent(q)}` : ""}`)).data || [];
        rows = rows.slice(0, 25);
        list.innerHTML = rows.length ? rows.map((r) => `<button type="button" data-sid="${esc(r.id)}"><b>${esc(r.name || "Bé")}</b><span>${esc(r.customer_name || r.owner_names || "")}${r.pet_code ? ` · ${esc(r.pet_code)}` : ""}</span></button>`).join("") : `<p class="pvc-empty">Không thấy bé phù hợp.</p>`;
      } else {
        rows = (await api(`/api/customers?sort=updated_at&dir=desc${q ? `&q=${encodeURIComponent(q)}` : ""}`)).data || [];
        rows = rows.slice(0, 25);
        list.innerHTML = rows.length ? rows.map((r) => `<button type="button" data-sid="${esc(r.id)}"><b>${esc(r.full_name)}</b><span>${esc(r.phone || "")}</span></button>`).join("") : `<p class="pvc-empty">Không thấy khách phù hợp.</p>`;
      }
      SORT.rows = rows;
      list.querySelectorAll("[data-sid]").forEach((b) => b.addEventListener("click", () => { SORT.pick = SORT.rows.find((r) => r.id === b.dataset.sid); paintSort(); }));
    } catch (err) { list.innerHTML = `<p class="pvc-empty">${esc(err.message || "Không tải được")}</p>`; }
  }
  /* đoán mục theo tên tệp (không dấu): ck / chuyen khoan → CK, bao gia → báo giá, passport / ho chieu, ve / ticket, cho / seat */
  function sortGuess(name) {
    const n = String(name).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase();
    if (/\bck\b|chuyen.?khoan|transfer|bank|unc|bien.?lai/.test(n)) return "pay";
    if (/bao.?gia|quote|quotation/.test(n)) return "quote";
    if (/passport|ho.?chieu|\bhc\b/.test(n)) return "passport";
    if (/\bve\b|ticket|e-?ticket|boarding|itinerary|hanh.?trinh/.test(n)) return "ticket";
    if (/cho.?(cho)?.?be|pet.?(space|booking)|petc|avih|seat/.test(n)) return "seat";
    return "";
  }
  async function doSort() {
    const go = $("pvcSortGo");
    const m = SORT.m, p = SORT.pick;
    if (!m || !p || !go) return;
    const val = $("pvcSortSel").value;
    const label = $("pvcSortLabel").value.trim();
    go.disabled = true; go.textContent = "Đang lưu…";
    try {
      const blob = await fetch(m.file.url, { credentials: "same-origin" }).then((r) => { if (!r.ok) throw new Error("Không tải được tệp từ chat"); return r.blob(); });
      const file = new File([blob], m.file.name || "tep", { type: m.file.type || blob.type });
      const fd = new FormData();
      fd.append("file", file);
      let where = "";
      if (SORT.tab === "case" && val === "passport") {
        /* lưu vào hồ sơ hộ chiếu của khách (tạo hộ chiếu ba mẹ nếu chưa có) */
        const base = `/api/customers/${encodeURIComponent(p.customer_id)}/passports`;
        const list = (await api(base)).data || [];
        let pp = list.find((x) => x.traveler_role === "primary") || list[0];
        if (!pp) {
          const nm = String(p.customer_name || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toUpperCase();
          pp = (await post(base, { traveler_role: "primary", full_name: nm || "BA ME" })).data;
        }
        const fp = new FormData(); fp.append("file", file);
        await api(`${base}/${pp.id}/photo`, { method: "POST", body: fp });
        const it = (p.req_items || []).find((x) => window.pvReqGroupOf && window.pvReqGroupOf(x.k, x.l).ic === "passport" && window.pvReqGroupOf(x.k, x.l).owner);
        if (it && it.s === "missing") { try { await patch(`/api/cases/${p.id}/checklist/${it.i}`, { status: "received" }); } catch { /* */ } }
        where = `hộ chiếu của ${p.customer_name || "khách"}`;
        return finishSort(m, where);
      }
      if (SORT.tab === "case" && val === "pay") {
        const amt = Number(String(($("pvcSortAmt") || {}).value || "").replace(/[^\d]/g, ""));
        const kind = (document.querySelector('input[name="pvcPayKind"]:checked') || {}).value || "deposit";
        const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
        if (amt) await post(`/api/cases/${p.id}/payments`, { kind, amount: amt, currency: "VND", method: "bank_transfer", paid_at: today });
        fd.append("case_id", p.id);
        fd.append("label", `Ảnh CK ${kind === "deposit" ? "cọc" : "thanh toán"}${amt ? ` ${amt.toLocaleString("vi-VN")}đ` : ""} ${today}`);
        await api("/api/attachments", { method: "POST", body: fd });
        where = amt ? `ca ${p.case_number} (ghi nhận ${amt.toLocaleString("vi-VN")}đ)` : `ca ${p.case_number} (ảnh CK)`;
        return finishSort(m, where);
      }
      if (SORT.tab === "case" && val.startsWith("lbl:")) {
        const lab = val.slice(4);
        fd.append("case_id", p.id);
        fd.append("label", label && label !== lab ? `${lab} · ${label}` : lab);
        await api("/api/attachments", { method: "POST", body: fd });
        if (lab === "Chỗ cho bé trên chuyến bay" && !p.pet_space_ref) { try { await patch(`/api/cases/${p.id}`, { pet_space_ref: "Đã có xác nhận" }); } catch { /* */ } }
        where = `ca ${p.case_number} · ${lab.toLowerCase()}`;
        return finishSort(m, where);
      }
      if (val.startsWith("photo:")) { fd.append("pet_id", val.slice(6)); fd.append("label", PET_PHOTO_LABEL); where = "ảnh đại diện bé"; }
      else {
        if (label) fd.append("label", label);
        if (SORT.tab === "case") { fd.append("case_id", p.id); if (val.startsWith("ck:")) fd.append("checklist_item_id", val.slice(3)); where = `ca ${p.case_number}`; }
        else if (SORT.tab === "pet") { fd.append("pet_id", p.id); where = `bé ${p.name || ""}`; }
        else { fd.append("customer_id", p.id); where = `khách ${p.full_name}`; }
      }
      await api("/api/attachments", { method: "POST", body: fd });
      if (val.startsWith("ck:")) {
        const it = (p.req_items || []).find((x) => x.i === val.slice(3));
        if (it && it.s === "missing") { try { await patch(`/api/cases/${p.id}/checklist/${it.i}`, { status: "received" }); } catch { /* không có quyền */ } }
      }
      return finishSort(m, where);
    } catch (err) {
      toast(err.message || "Không lưu được");
      go.disabled = false; go.textContent = "Thử lại";
    }
  }

  async function finishSort(m, where) {
    sortClose();
    toast(`Đã xếp vào ${where}`);
    /* báo cho cả phòng biết tệp đã được xếp */
    try { await post(`/api/chat/rooms/${encodeURIComponent(S.roomId)}/messages`, { body: `📁 Đã xếp "${m.file.name || "tệp"}" vào ${where}` }); poll(); } catch { /* */ }
    if (typeof window.pvCasesRerender === "function" && state.view === "cases") window.pvCasesRerender();
  }

  function paintMsgs(scrollEnd) {
    const box = $("pvcMsgs");
    if (!box) return;
    const nearEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 120;
    box.innerHTML = S.msgs.length ? S.msgs.map((m, i) => msgHtml(m, S.msgs[i - 1])).join("") : `<p class="pvc-empty">Chưa có tin nhắn. Gửi lời chào nhé 👋</p>`;
    if (scrollEnd || nearEnd) box.scrollTop = box.scrollHeight;
  }
  async function send() {
    const ta = $("pvcText");
    const text = (ta.value || "").trim();
    if (!text || S.sending || !S.roomId) return;
    S.sending = true;
    try {
      const r = await post(`/api/chat/rooms/${encodeURIComponent(S.roomId)}/messages`, { body: text });
      ta.value = "";
      ta.style.height = "auto";
      if (r && r.data && !S.msgs.some((x) => x.id === r.data.id)) { S.msgs.push(r.data); S.lastAt = r.data.at; paintMsgs(true); }
    } catch (err) { toast(err.message || "Không gửi được"); }
    finally { S.sending = false; ta.focus(); }
  }
  async function sendFile(f) {
    if (!S.roomId) return;
    const fd = new FormData();
    fd.append("file", f);
    const ta = $("pvcText");
    if (ta && ta.value.trim()) fd.append("body", ta.value.trim());
    toast(`Đang gửi ${f.name}…`);
    try {
      const r = await api(`/api/chat/rooms/${encodeURIComponent(S.roomId)}/files`, { method: "POST", body: fd });
      if (ta) ta.value = "";
      if (r && r.data && !S.msgs.some((x) => x.id === r.data.id)) { S.msgs.push(r.data); S.lastAt = r.data.at; paintMsgs(true); }
    } catch (err) { toast(err.message || "Không gửi được tệp"); }
    finally { const fi = $("pvcFile"); if (fi) fi.value = ""; }
  }
  async function buzz() {
    if (!S.roomId) return;
    try {
      const r = await post(`/api/chat/rooms/${encodeURIComponent(S.roomId)}/messages`, { kind: "buzz" });
      if (r && r.data && !S.msgs.some((x) => x.id === r.data.id)) { S.msgs.push(r.data); S.lastAt = r.data.at; paintMsgs(true); }
      const el = $("pvChat");
      if (el) { el.classList.remove("pvc-shake-self"); void el.offsetWidth; el.classList.add("pvc-shake-self"); }
    } catch (err) { toast(err.message || "Chưa BUZZ được"); }
  }
  function roomMenu(btn) {
    if (!S.room) return;
    const items = [{ label: S.room.muted ? "Bật thông báo" : "Tắt thông báo", act: "mute", icon: "bell" }];
    if (S.room.kind === "group") {
      items.push({ label: "Thêm người vào nhóm", act: "add", icon: "user-plus" });
      items.push({ label: "Đổi tên nhóm", act: "rename", icon: "pencil" });
      items.push({ label: "Rời nhóm", act: "leave", icon: "x", danger: true });
    }
    if (S.room.kind === "case" && S.room.case_id) items.push({ label: "Mở ca", act: "case", icon: "folder" });
    openKebab._handler = async (act) => {
      try {
        if (act === "mute") { await post(`/api/chat/rooms/${S.room.id}/mute`, { muted: !S.room.muted }); S.room.muted = !S.room.muted; toast(S.room.muted ? "Đã tắt thông báo" : "Đã bật thông báo"); }
        if (act === "rename") { const n = prompt("Tên nhóm mới", S.room.name); if (n && n.trim()) { await patch(`/api/chat/rooms/${S.room.id}`, { name: n.trim() }); S.room.name = n.trim(); paintTitle(); } }
        if (act === "leave") { if (!(await pvConfirm(`Rời nhóm "${S.room.name}"?`))) return; await patch(`/api/chat/rooms/${S.room.id}`, { leave: true }); S.view = "list"; await loadRooms(); paintList(); }
        if (act === "case") { closeIfMobile(); openCase(S.room.case_id).catch(showError); }
        if (act === "add") {
          const staff = await ensureStaff();
          const inGroup = new Set(S.room.members.map((m) => m.id));
          const cand = staff.filter((u) => !inGroup.has(u.id));
          if (!cand.length) { toast("Mọi người đã ở trong nhóm"); return; }
          openModal("Thêm người vào nhóm", `<div class="pvc-pick">${cand.map((u) => `<label class="pvc-check">${avatar(u.name)}<span>${esc(u.name)}</span><input type="checkbox" value="${esc(u.id)}" /></label>`).join("")}</div>
            <div class="row-actions"><button type="button" class="primary" id="pvcAddOk">Thêm</button></div>`);
          $("pvcAddOk").onclick = async () => {
            const ids = [...document.querySelectorAll("#modalBody .pvc-check input:checked")].map((x) => x.value);
            if (!ids.length) return;
            try { await patch(`/api/chat/rooms/${S.room.id}`, { add_ids: ids }); closeModal(); await loadRooms(); S.room = S.rooms.find((r) => r.id === S.roomId) || S.room; paintTitle(); loadMsgs(false); }
            catch (err) { modalError(err); }
          };
        }
      } catch (err) { toast(err.message); }
    };
    openKebab(btn, items);
  }
  function closeIfMobile() { if (!window.matchMedia("(min-width: 1024px)").matches) close(); }
  async function openCaseCode(code) {
    try {
      const r = await api(`/api/cases?work_tab=all&q=${encodeURIComponent(code)}`);
      const hit = (r.data || []).find((x) => String(x.case_number).toUpperCase() === code.toUpperCase()) || (r.data || [])[0];
      if (!hit) { toast(`Không tìm thấy ca ${code}`); return; }
      closeIfMobile();
      openCase(hit.id).catch(showError);
    } catch (err) { toast(err.message); }
  }

  async function onClick(e) {
    const a = e.target.closest("[data-act], [data-room], [data-dm], [data-casecode]");
    if (!a) return;
    if (a.dataset.casecode) { e.preventDefault(); openCaseCode(a.dataset.casecode); return; }
    if (a.dataset.room) { openRoom(a.dataset.room); return; }
    if (a.dataset.dm) {
      try { const r = await post("/api/chat/rooms", { kind: "dm", user_id: a.dataset.dm }); openRoom(r.data.id, r.data); } catch (err) { toast(err.message); }
      return;
    }
    const act = a.dataset.act;
    if (act === "close") close();
    else if (act === "back") { S.view = "list"; S.roomId = null; clearInterval(S.openTimer); paintList(true); await loadRooms(); paintList(); }
    else if (act === "new-dm" || act === "new-group") paintPicker(act);
    else if (act === "buzz") buzz();
    else if (act === "room-menu") roomMenu(a);
    else if (act === "create-group") {
      const name = ($("pvcGroupName").value || "").trim();
      const ids = [...$("pvChat").querySelectorAll(".pvc-check input:checked")].map((x) => x.value);
      if (!name) { toast("Đặt tên nhóm"); return; }
      if (!ids.length) { toast("Chọn ít nhất 1 người"); return; }
      try { const r = await post("/api/chat/rooms", { kind: "group", name, member_ids: ids }); openRoom(r.data.id, r.data); } catch (err) { toast(err.message); }
    }
  }
  function onKey(e) {
    if (e.key === "Escape") { close(); return; }
    if (e.target && e.target.id === "pvcText" && e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
  }

  /* ---------- hỏi tin mới chạy nền ---------- */
  async function poll() {
    if (!isStaff()) return;
    try {
      const r = (await api(`/api/chat/poll${S.since ? `?since=${encodeURIComponent(back(S.since, 10000))}` : ""}`)).data;
      const firstRun = !S.since;
      if (firstRun) (r.buzzes || []).forEach((b) => S.seenBuzz.add(b.id));
      S.since = r.now;
      const prevUnread = S.unread;
      setBadge(r.unread || 0);
      if (!firstRun) {
        for (const b of r.buzzes || []) {
          if (S.seenBuzz.has(b.id)) continue;
          S.seenBuzz.add(b.id);
          if (S.open && S.view === "room" && S.roomId === b.room_id) continue; // đang mở phòng đó: loadMsgs tự rung
          buzzEffect(b.user_name);
          if (!S.open) setTimeout(() => open(b.room_id), 600);
        }
        if ((r.unread || 0) > prevUnread && !(r.buzzes || []).length && !(S.open && S.view === "room")) ding();
        if (S.open && S.view === "list" && (r.changed || []).length) { await loadRooms(); paintList(); }
      }
      S.ready = true;
    } catch (err) {
      if (/migration 0036|403/.test(String(err && err.message))) { clearInterval(S.bgTimer); }
    }
  }

  /* ---------- nút "Chat về ca này" trong trang ca ---------- */
  function enhanceCase() {
    const c = state.currentCase;
    const body = $("drawerBody");
    if (!c || !body || !isStaff() || body.querySelector(".pvc-casebtn")) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "secondary small pvc-casebtn";
    btn.innerHTML = `💬 Chat về ca này`;
    btn.addEventListener("click", async () => {
      try { const r = await post("/api/chat/rooms", { kind: "case", case_id: c.id }); await open(); openRoom(r.data.id, r.data); }
      catch (err) { toast(err.message); }
    });
    body.insertBefore(btn, body.firstChild);
  }
  function hookOpenCase() {
    const orig = window.openCase;
    if (typeof orig !== "function" || orig._pvChat) return;
    const w = async function () {
      const res = await orig.apply(this, arguments);
      try { enhanceCase(); } catch (err) { console.warn("pv-chat", err); }
      return res;
    };
    Object.keys(orig).forEach((k) => { w[k] = orig[k]; });
    w._pvChat = true;
    window.openCase = w;
    try { openCase = w; } catch { /* */ }
  }

  /* ---------- khởi động ---------- */
  function boot() {
    if (!state.me) return false;
    if (!isStaff()) return true;
    mountButton();
    hookOpenCase();
    poll();
    clearInterval(S.bgTimer);
    S.bgTimer = setInterval(() => { if (!document.hidden) poll(); }, POLL_BG_MS);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) { poll(); if (S.open && S.view === "room") loadMsgs(false); } });
    const m = /#chat=([\w-]+)/.exec(location.hash || "");
    if (m) { history.replaceState(history.state, "", location.pathname + location.search + "#today"); setTimeout(() => open(m[1]), 400); }
    return true;
  }
  const t = setInterval(() => { if (boot()) clearInterval(t); }, 500);
  window.addEventListener("hashchange", () => {
    const m = /#chat=([\w-]+)/.exec(location.hash || "");
    if (m) { history.replaceState(history.state, "", location.pathname + location.search + "#today"); open(m[1]); }
  });
  window.pvChatOpen = open;
  window.pvChatUnread = () => S.unread || 0;
  window.pvChatPaintNav = paintNav;
})();
