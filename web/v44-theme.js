/* Petvisa CRM v1.70 · Chế độ sáng / tối / theo máy. Lưu trên máy (localStorage "pv-theme").
   Đoạn đặt data-theme sớm nằm trong <head> của index.html để không bị nháy trắng khi mở app. */
(function () {
  "use strict";
  const KEY = "pv-theme";
  const mq = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  const pref = () => { try { return localStorage.getItem(KEY) || "auto"; } catch { return "auto"; } };
  function apply() {
    const p = pref();
    const dark = p === "dark" || (p === "auto" && mq && mq.matches);
    document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
    const m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute("content", dark ? "#17120e" : "#C2410C");
    document.querySelectorAll(".pv-theme-seg button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.theme === p ? "true" : "false"));
  }
  function set(p) { try { localStorage.setItem(KEY, p); } catch { /* */ } apply(); }
  const SUN = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  const MOON = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>';
  const AUTO = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/></svg>';
  function segHtml() {
    return `<div class="pv-theme-seg" role="group" aria-label="Giao diện">
      <button type="button" data-theme="light" aria-label="Giao diện sáng">${SUN}<span>Sáng</span></button>
      <button type="button" data-theme="dark" aria-label="Giao diện tối">${MOON}<span>Tối</span></button>
      <button type="button" data-theme="auto" aria-label="Theo máy">${AUTO}<span>Theo máy</span></button>
    </div>`;
  }
  function bindSeg(root) { root.querySelectorAll(".pv-theme-seg button").forEach((b) => b.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); set(b.dataset.theme); })); }
  function mountSide() {
    const side = document.querySelector(".side-admin");
    if (!side || document.getElementById("pvThemeSide")) return;
    const w = document.createElement("div");
    w.id = "pvThemeSide"; w.className = "pv-theme-side";
    w.innerHTML = segHtml();
    side.parentElement.insertBefore(w, side);
    bindSeg(w); apply();
  }
  function wrapMore() {
    if (typeof window.openMorePanel !== "function" || window.openMorePanel._pvTheme) return;
    const orig = window.openMorePanel;
    window.openMorePanel = function () {
      const r = orig.apply(this, arguments);
      const links = document.getElementById("moreLinks");
      if (links && !links.querySelector(".pv-theme-more")) {
        links.insertAdjacentHTML("afterbegin", `<p class="more-group">Giao diện</p><div class="pv-theme-more">${segHtml()}</div>`);
        bindSeg(links); apply();
      }
      return r;
    };
    window.openMorePanel._pvTheme = true;
  }
  apply();
  if (mq) (mq.addEventListener ? mq.addEventListener("change", apply) : mq.addListener(apply));
  const boot = () => { mountSide(); wrapMore(); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
  setTimeout(boot, 1200);
  window.pvSetTheme = set;
})();
