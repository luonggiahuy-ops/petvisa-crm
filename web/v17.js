/* Petvisa CRM v1.7: cài PWA, đăng ký service worker, trạng thái icon nav. */

const INSTALL_DISMISS_KEY = "petvisa-install-dismissed";
const INSTALL_SEEN_KEY = "petvisa-install-seen";

function isStandaloneApp() {
  return window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: minimal-ui)").matches ||
    Boolean(window.navigator.standalone);
}

function isIosDevice() {
  const ua = navigator.userAgent || "";
  const iOS = /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return iOS && !window.MSStream;
}

function registerShellWorker() {
  if (!("serviceWorker" in navigator)) return;
  const secure = location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1";
  if (!secure) return;
  navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch((err) => {
    console.warn("Không đăng ký được service worker:", err);
  });
  // Bản SW mới (skipWaiting + clients.claim) cần tải lại một lần để không giữ vỏ cũ.
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController) return;
    if (sessionStorage.getItem("pv-sw-reloaded") === "v25-32") return;
    const busy = () => {
      const a = document.activeElement;
      const typing = a && (a.matches("input, textarea, select") || a.isContentEditable);
      const overlay = ($("modal") && $("modal").classList.contains("open")) || ($("drawer") && $("drawer").classList.contains("open"));
      return Boolean(typing || overlay);
    };
    const reloadOnce = () => {
      if (sessionStorage.getItem("pv-sw-reloaded") === "v25-32") return;
      if (busy()) { setTimeout(reloadOnce, 1500); return; }
      try { sessionStorage.setItem("pv-sw-reloaded", "v25-32"); } catch { /* */ }
      try { sessionStorage.setItem("pv-scroll-y", String(window.scrollY || 0)); } catch { /* */ }
      location.reload();
    };
    reloadOnce();
  });
  try {
    const y = sessionStorage.getItem("pv-scroll-y");
    if (y != null) {
      sessionStorage.removeItem("pv-scroll-y");
      const n = Number(y);
      if (n > 0) window.addEventListener("load", () => window.scrollTo(0, n));
    }
  } catch { /* */ }
}

function syncAppNav() {
  const v = (window.state && state.view) || "";
  const primary = new Set(["today", "dashboard", "customers", "cases", "tickets", "tasks"]);
  document.querySelectorAll("#tabs a, #bottomNav a").forEach((a) => {
    const on = a.dataset.view === v || (v === "tasks" && a.dataset.view === "tickets");
    a.classList.toggle("active", on);
  });
  const moreActive = v && !primary.has(v);
  document.querySelectorAll("#btnMore, #btnMoreBottom").forEach((b) => {
    if (b) b.classList.toggle("active", moreActive);
  });
}

/* v1.47: thanh cài gọn một dòng. Bấm X là ẩn hẳn (lưu localStorage, có try/catch).
   Ẩn khi đã chạy như app (standalone hoặc navigator.standalone). "Cách cài" mở hướng dẫn sẵn có. */
function installDismissed() {
  try {
    return localStorage.getItem(INSTALL_DISMISS_KEY) === "1" || localStorage.getItem(INSTALL_SEEN_KEY) === "1";
  } catch { return false; }
}
function setInstallDismissed() {
  try {
    localStorage.setItem(INSTALL_DISMISS_KEY, "1");
    localStorage.setItem(INSTALL_SEEN_KEY, "1");
  } catch { /* trình duyệt chặn lưu: chỉ ẩn lần này */ }
}
function setInstallSeen() {
  try { localStorage.setItem(INSTALL_SEEN_KEY, "1"); } catch { /* */ }
}
function installShowBar(mode) {
  const bar = $("installBar");
  if (!bar) return;
  bar.hidden = false;
  bar.dataset.mode = mode;
  setInstallSeen();
  const hint = $("installIosHint");
  const guide = $("installGuideHint");
  const btn = $("btnInstall");
  const how = $("btnInstallHow");
  const help = $("installHelp");
  if (hint) hint.hidden = mode !== "ios";
  if (guide) guide.hidden = mode === "ios";
  if (btn) btn.hidden = mode !== "android";
  if (how) { how.hidden = false; how.setAttribute("aria-expanded", "false"); }
  if (help) help.hidden = true;
}

function initInstallPrompt() {
  const bar = $("installBar");
  const btn = $("btnInstall");
  const dismiss = $("installDismiss");
  const how = $("btnInstallHow");
  const help = $("installHelp");
  if (!bar) return;

  if (isStandaloneApp() || installDismissed()) {
    bar.hidden = true;
    return;
  }

  let deferred = null;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e;
    if (installDismissed() || isStandaloneApp()) return;
    installShowBar("android");
  });

  if (btn) {
    btn.addEventListener("click", async () => {
      if (!deferred) return;
      deferred.prompt();
      try { await deferred.userChoice; } catch { /* bỏ qua */ }
      deferred = null;
      bar.hidden = true;
    });
  }
  if (how && help) {
    how.addEventListener("click", () => {
      const open = help.hidden;
      help.hidden = !open;
      how.setAttribute("aria-expanded", open ? "true" : "false");
    });
  }
  if (dismiss) {
    dismiss.addEventListener("click", () => {
      setInstallDismissed();
      bar.hidden = true;
    });
  }

  if (isIosDevice()) installShowBar("ios");
  else {
    window.setTimeout(() => {
      if (isStandaloneApp() || installDismissed()) return;
      if (!bar.hidden) return;
      installShowBar("guide");
    }, 600);
  }

  window.addEventListener("appinstalled", () => {
    bar.hidden = true;
    deferred = null;
  });
}

function initV17() {
  registerShellWorker();
  initInstallPrompt();
  const _apply = window.applyTabs;
  if (typeof _apply === "function") {
    window.applyTabs = function () {
      _apply();
      syncAppNav();
    };
  }
  const _go = window.go;
  if (typeof _go === "function" && !_go._v17) {
    const wrapped = function () {
      const r = _go.apply(this, arguments);
      syncAppNav();
      return r;
    };
    wrapped._v17 = true;
    window.go = wrapped;
  }
  syncAppNav();
  window.addEventListener("hashchange", syncAppNav);
}

/* Dùng khi chụp ảnh: hiện thanh cài, không ghi dismissed. */
window.__showInstallForShot = function (mode, openHelp) {
  installShowBar(mode || "guide");
  if (openHelp && $("btnInstallHow")) $("btnInstallHow").click();
};

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initV17);
else initV17();
