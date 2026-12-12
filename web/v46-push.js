/* Petvisa CRM v1.72 · Thông báo đẩy bật mặc định (trong giới hạn trình duyệt cho phép).
   - Máy đã cho phép thông báo: tự đăng ký lại mỗi lần mở app (im lặng), để tin nhắn / Buzz luôn tới được máy.
   - Máy chưa hỏi lần nào: hiện thanh nhắc "Bật thông báo" 1 chạm (trình duyệt bắt buộc người dùng tự bấm cho phép).
   - iPhone chưa thêm vào Màn hình chính: hướng dẫn thêm vào Màn hình chính (Apple chỉ cho thông báo khi mở từ icon).
   - Trang Thông báo có thêm nút "Gửi thử" để kiểm tra máy đã nhận được chưa. */
(function () {
  "use strict";
  const SNOOZE = "pv-push-snooze";
  const supported = () => typeof pvPushSupported === "function" ? pvPushSupported()
    : ("serviceWorker" in navigator && "PushManager" in window && "Notification" in window);
  const ios = () => (typeof pvIsIos === "function" ? pvIsIos() : /iPad|iPhone|iPod/.test(navigator.userAgent || ""));
  const standalone = () => (typeof pvIsStandalone === "function" ? pvIsStandalone() : window.matchMedia("(display-mode: standalone)").matches || Boolean(navigator.standalone));
  const u8 = (s) => { if (typeof pvB64urlToU8 === "function") return pvB64urlToU8(s); const pad = "=".repeat((4 - (s.length % 4)) % 4); const raw = atob((s + pad).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(raw, (c) => c.charCodeAt(0)); };
  let cfg = null;

  async function config() {
    if (cfg) return cfg;
    try { cfg = (await api("/api/push/config")).data || {}; } catch { cfg = {}; }
    return cfg;
  }
  async function subscribe(silent) {
    const c = await config();
    if (!c.configured || !c.public_key) { if (!silent) toast("Máy chủ chưa cấu hình thông báo đẩy"); return false; }
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: u8(c.public_key) });
    await post("/api/push/subscribe", { ...sub.toJSON(), user_agent: navigator.userAgent });
    return true;
  }
  function hideBar() { const b = document.getElementById("pvPushBar"); if (b) b.remove(); }
  function snooze(days) { try { localStorage.setItem(SNOOZE, String(Date.now() + days * 86400000)); } catch { /* */ } }
  function snoozed() { try { return Number(localStorage.getItem(SNOOZE) || 0) > Date.now(); } catch { return false; } }

  function showBar(kind) {
    if (document.getElementById("pvPushBar")) return;
    const txt = kind === "ios"
      ? `Để nhận <b>tin nhắn & Buzz</b> trên iPhone: bấm <b>Chia sẻ</b> → <b>Thêm vào Màn hình chính</b>, rồi mở CRM từ icon đó.`
      : kind === "denied"
        ? `Thông báo đang bị <b>chặn</b> trên máy này. Vào cài đặt trình duyệt / điện thoại, cho phép thông báo cho Petvisa CRM.`
        : `Bật thông báo để nhận <b>tin nhắn, Buzz</b> và việc gấp ngay trên máy này.`;
    document.body.insertAdjacentHTML("beforeend", `<div class="pv-pushbar" id="pvPushBar" role="dialog" aria-label="Bật thông báo">
      <span class="pv-pushbar-ic" aria-hidden="true">🔔</span>
      <p>${txt}</p>
      <div class="pv-pushbar-acts">
        ${kind === "ask" ? `<button type="button" class="primary small" id="pvPushYes">Bật ngay</button>` : ""}
        <button type="button" class="ghost small" id="pvPushLater">${kind === "ask" ? "Để sau" : "Đã hiểu"}</button>
      </div></div>`);
    const later = document.getElementById("pvPushLater");
    later.onclick = () => { snooze(kind === "ask" ? 1 : 7); hideBar(); };
    const yes = document.getElementById("pvPushYes");
    if (yes) yes.onclick = async () => {
      yes.disabled = true; yes.textContent = "Đang bật…";
      try {
        const perm = await Notification.requestPermission();
        if (perm !== "granted") { hideBar(); snooze(7); toast("Chưa được cho phép thông báo"); return; }
        await subscribe(false);
        hideBar();
        toast("Đã bật thông báo trên máy này 🔔");
      } catch (err) { toast(err.message || "Không bật được thông báo"); yes.disabled = false; yes.textContent = "Bật ngay"; }
    };
  }

  async function boot() {
    if (typeof state !== "object" || !state || !state.me) return false;
    if (typeof isPartner === "function" && isPartner()) return true;
    if (!supported()) { if (ios() && !standalone() && !snoozed()) showBar("ios"); return true; }
    if (ios() && !standalone()) { if (!snoozed()) showBar("ios"); return true; }
    const p = Notification.permission;
    if (p === "granted") { try { await subscribe(true); } catch { /* im lặng */ } return true; }
    if (snoozed()) return true;
    const c = await config();
    if (!c.configured) return true;
    showBar(p === "denied" ? "denied" : "ask");
    return true;
  }
  let tries = 0;
  const iv = setInterval(async () => { tries++; if ((await boot()) || tries > 30) clearInterval(iv); }, 1500);

  /* nút "Gửi thử" trong thẻ Thông báo trên điện thoại (trang Thông báo) */
  new MutationObserver(() => {
    const card = document.getElementById("pvnPush");
    if (!card || card.querySelector("#pvnPushTest")) return;
    const acts = card.querySelector(".row-actions");
    if (!acts) return;
    acts.insertAdjacentHTML("beforeend", `<button type="button" class="secondary small" id="pvnPushTest">Gửi thử</button>`);
    card.querySelector("#pvnPushTest").addEventListener("click", async () => {
      try {
        const r = (await post("/api/push/test", {})).data || {};
        toast(r.sent ? `Đã gửi tới ${r.sent} máy. Chờ vài giây xem có thông báo không.` : "Tài khoản này chưa bật thông báo trên máy nào.");
      } catch (err) { toast(err.message || "Không gửi được"); }
    });
  }).observe(document.body, { childList: true, subtree: true });
  window.pvPushEnsure = () => subscribe(true).catch(() => false);
})();
