/* v1.30 Theo dõi hoạt động nhân viên.
   1) Nhịp hoạt động nhẹ: mỗi 60 giây khi tab đang mở và có thao tác trong 5 phút gần nhất, không ghi từng thao tác.
   2) Màn "Hoạt động nhân viên" trong Quản trị: chỉ Admin (máy chủ cũng chặn), lọc theo ngày hoặc tuần. */
(function () {
  const BEAT_MS = 60e3;
  const IDLE_MS = 5 * 60e3;
  const NEW_VISIT_MS = 30 * 60e3;
  let lastPing = 0;
  let lastInput = Date.now();
  let sending = false;

  function ping(kind) {
    if (sending || !state.me || !navigator.onLine) return;
    sending = true;
    lastPing = Date.now();
    api("/api/activity/ping", { method: "POST", body: JSON.stringify({ kind }) }).catch(() => {}).finally(() => { sending = false; });
  }
  const touch = () => { lastInput = Date.now(); };
  ["pointerdown", "keydown", "touchstart", "scroll", "mousemove"].forEach((ev) => window.addEventListener(ev, touch, { passive: true, capture: true }));

  function beat() {
    if (document.visibilityState !== "visible") return;
    if (Date.now() - lastInput > IDLE_MS) return;
    const idleGap = lastPing ? Date.now() - lastPing : Infinity;
    ping(idleGap >= NEW_VISIT_MS ? "visit" : "beat");
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && Date.now() - lastPing >= BEAT_MS) { lastInput = Date.now(); beat(); }
  });
  const boot = setInterval(() => {
    if (!state.me) return;
    clearInterval(boot);
    if (document.visibilityState === "visible") ping("visit");
    setInterval(beat, BEAT_MS);
  }, 400);
})();

/* ---------------------------------------------------------------- Màn Admin */
const ACT_TZ = "Asia/Ho_Chi_Minh";
const actState = { mode: "day", date: null };

function actToday() { return new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10); }
function actShift(date, n) {
  const [y, m, dd] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, dd) + n * 86400e3).toISOString().slice(0, 10);
}
function actDmy(iso) { return iso ? iso.slice(8, 10) + "/" + iso.slice(5, 7) + "/" + iso.slice(0, 4) : ""; }
function actHm(ts) {
  if (!ts) return "—";
  return new Intl.DateTimeFormat("vi-VN", { timeZone: ACT_TZ, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(ts));
}
function actDm(ts) {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: ACT_TZ, day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(ts));
  return p; // dd/mm/yyyy
}
function actDur(sec) {
  sec = Math.max(0, Math.round(Number(sec) || 0));
  if (!sec) return "0 phút";
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec % 3600) / 60);
  if (!h) return `${m || 1} phút`;
  return `${h} giờ ${String(m).padStart(2, "0")} phút`;
}
function actWhen(ts) {
  if (!ts) return "Chưa có";
  const today = actToday();
  const day = new Date(new Date(ts).getTime() + 7 * 3600e3).toISOString().slice(0, 10);
  return (day === today ? "Hôm nay" : actDm(ts)) + " " + actHm(ts);
}
const ACT_DOW = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];

async function adminActivity(box, keepScroll) {
  if (!actState.date) actState.date = actToday();
  const today = actToday();
  if (!keepScroll) box.innerHTML = `<div class="card act-card"><p class="muted">Đang tải...</p></div>`;
  let res;
  try { res = await api(`/api/activity/summary?mode=${actState.mode}&date=${actState.date}`); }
  catch (err) {
    box.innerHTML = `<div class="card act-card"><p class="empty">${esc(err.status === 403 ? "Chỉ Admin được xem hoạt động nhân viên." : err.message)}</p></div>`;
    return;
  }
  const s = res.data;
  const week = s.mode === "week";
  const label = week ? `Tuần ${actDmy(s.from)} – ${actDmy(s.to)}` : (s.date === today ? `Hôm nay, ${actDmy(s.date)}` : actDmy(s.date));
  const users = s.users.slice().sort((a, b) => (b.online_now - a.online_now) || (b.online_seconds - a.online_seconds) || a.name.localeCompare(b.name, "vi"));
  const totalOnline = users.reduce((a, u) => a + u.online_seconds, 0);
  const totalVisits = users.reduce((a, u) => a + u.visits, 0);
  const activeCount = users.filter((u) => u.first_seen).length;
  const onlineNow = users.filter((u) => u.online_now).length;
  const maxDay = Math.max(1, ...users.flatMap((u) => u.days.map((x) => x.online_seconds)));
  const roleVi = (r) => (typeof PERM_ROLE_VI !== "undefined" && PERM_ROLE_VI[r]) || r;

  const status = (u) => u.online_now ? `<span class="act-badge on">Đang online</span>` : (u.first_seen ? `<span class="act-badge off">Đã rời</span>` : `<span class="act-badge none">Chưa vào</span>`);
  const bars = (u) => `<div class="act-bars" aria-label="Online theo ngày">${u.days.map((x, i) => `<span class="act-bar" title="${esc(actDmy(x.day))}: ${esc(actDur(x.online_seconds))}"><i style="height:${x.online_seconds ? Math.max(8, Math.round(x.online_seconds / maxDay * 100)) : 0}%"></i><b>${ACT_DOW[i]}</b></span>`).join("")}</div>`;

  const deskHead = week
    ? `<th>Nhân viên</th><th>Số ngày có vào</th><th>Tổng online</th><th>Trung bình ngày có vào</th><th>Số lần vào</th><th>Hoạt động cuối</th><th>Theo ngày</th>`
    : `<th>Nhân viên</th><th>Đăng nhập (đầu tiên)</th><th>Hoạt động cuối (ước tính đăng xuất)</th><th>Tổng online</th><th>Số lần vào</th><th>Trạng thái</th>`;
  const deskRow = (u) => week
    ? `<tr><td><b>${esc(u.name)}</b><br><span class="small muted">${esc(roleVi(u.role))}</span></td><td>${u.active_days} / 7</td><td>${esc(actDur(u.online_seconds))}</td><td>${u.active_days ? esc(actDur(u.online_seconds / u.active_days)) : "—"}</td><td>${u.visits}</td><td>${esc(actWhen(u.last_active_any))}</td><td>${bars(u)}</td></tr>`
    : `<tr><td><b>${esc(u.name)}</b><br><span class="small muted">${esc(roleVi(u.role))}</span></td><td>${u.first_seen ? esc(actHm(u.first_seen)) : "—"}</td><td>${u.last_seen ? esc(actHm(u.last_seen)) : `<span class="muted">—</span><br><span class="small muted">Lần cuối trước đó: ${esc(actWhen(u.last_active_any))}</span>`}</td><td>${esc(actDur(u.online_seconds))}</td><td>${u.visits}</td><td>${status(u)}</td></tr>`;
  const card = (u) => `<div class="act-user">
      <div class="act-user-top"><div><b>${esc(u.name)}</b><div class="small muted">${esc(roleVi(u.role))}</div></div>${status(u)}</div>
      <div class="act-grid">
        <div><span class="small muted">Tổng online</span><b>${esc(actDur(u.online_seconds))}</b></div>
        <div><span class="small muted">Số lần vào</span><b>${u.visits}</b></div>
        ${week ? `<div><span class="small muted">Số ngày có vào</span><b>${u.active_days} / 7</b></div>` : `<div><span class="small muted">Đăng nhập</span><b>${u.first_seen ? esc(actHm(u.first_seen)) : "—"}</b></div>`}
        <div><span class="small muted">${week ? "Hoạt động cuối" : "Hoạt động cuối (ước tính)"}</span><b>${esc(week ? actWhen(u.last_active_any) : (u.last_seen ? actHm(u.last_seen) : "—"))}</b>${!week && !u.last_seen && u.last_active_any ? `<span class="small muted">Trước đó: ${esc(actWhen(u.last_active_any))}</span>` : ""}</div>
      </div>
      ${week ? bars(u) : (u.first_seen ? "" : "")}
    </div>`;

  box.innerHTML = `
    <div class="card act-card">
      <div class="card-head"><h2>Hoạt động nhân viên</h2></div>
      <div class="act-filter">
        <div class="act-seg" role="group" aria-label="Lọc theo">
          <button type="button" class="${week ? "" : "active"}" data-actmode="day">Ngày</button>
          <button type="button" class="${week ? "active" : ""}" data-actmode="week">Tuần</button>
        </div>
        <div class="act-nav">
          <button type="button" class="secondary small" data-actshift="-1" aria-label="${week ? "Tuần trước" : "Ngày trước"}">‹</button>
          <input type="date" id="actDate" value="${esc(s.date)}" max="${esc(today)}" aria-label="Chọn ngày" />
          <button type="button" class="secondary small" data-actshift="1" aria-label="${week ? "Tuần sau" : "Ngày sau"}" ${s.to >= today ? "disabled" : ""}>›</button>
          <button type="button" class="secondary small" data-actshift="today">Hôm nay</button>
        </div>
      </div>
      <p class="act-range"><b>${esc(label)}</b></p>
      <div class="act-kpis">
        <div><span class="small muted">Có vào CRM</span><b>${activeCount} / ${users.length}</b></div>
        <div><span class="small muted">Đang online</span><b>${onlineNow}</b></div>
        <div><span class="small muted">Tổng online</span><b>${esc(actDur(totalOnline))}</b></div>
        <div><span class="small muted">Tổng số lần vào</span><b>${totalVisits}</b></div>
      </div>
      <div class="act-desk"><div class="perm-wrap"><table class="act-table"><thead><tr>${deskHead}</tr></thead><tbody>${users.map(deskRow).join("") || `<tr><td colspan="7" class="empty">Chưa có nhân viên.</td></tr>`}</tbody></table></div></div>
      <div class="act-mobile">${users.map(card).join("") || `<p class="empty">Chưa có nhân viên.</p>`}</div>
      <p class="small muted act-note">Thời gian online là số ước tính từ nhịp báo mỗi 60 giây khi tab CRM đang mở và có thao tác; nghỉ trên 5 phút hoặc đóng tab thì không tính. Hệ thống đăng nhập không có nút đăng xuất, nên giờ kết thúc lấy theo lần cuối hoạt động. Một lần vào được tính khi mở lại CRM sau ít nhất 30 phút không hoạt động. Múi giờ Việt Nam. Không ghi từng thao tác.</p>
    </div>`;

  if (!keepScroll && window.innerWidth < 1024) setTimeout(() => { const c = box.querySelector(".act-card"); if (c) c.scrollIntoView({ block: "start" }); }, 120);
  box.querySelectorAll("[data-actmode]").forEach((b) => b.addEventListener("click", () => { actState.mode = b.dataset.actmode; adminActivity(box, true).catch(showError); }));
  box.querySelectorAll("[data-actshift]").forEach((b) => b.addEventListener("click", () => {
    const v = b.dataset.actshift;
    if (v === "today") actState.date = today;
    else {
      const next = actShift(s.date, Number(v) * (week ? 7 : 1));
      actState.date = next > today ? today : next;
    }
    adminActivity(box, true).catch(showError);
  }));
  const di = box.querySelector("#actDate");
  if (di) di.addEventListener("change", () => {
    const v = (di.dataset.iso || di.value || "").slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) { actState.date = v > today ? today : v; adminActivity(box, true).catch(showError); }
  });
}
