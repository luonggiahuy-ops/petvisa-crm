/* Đặt tab mặc định là Khách ngay khi mở app, trước khi vẽ màn hình.
   Hash trần #cases / #dashboard (tab cũ, hoặc PWA mở lại URL lần trước) chuyển về #customers.
   Link sâu (#cases?open=, #customers?open=, #notifications, #tickets, …) giữ nguyên. */
(function (root) {
  const OLD_HOME = { "": true, cases: true, dashboard: true };
  function pvHashParts(hash) {
    const raw = String(hash || "").replace(/^#/, "");
    const qi = raw.indexOf("?");
    return { view: qi >= 0 ? raw.slice(0, qi) : raw, query: qi >= 0 ? raw.slice(qi + 1) : "" };
  }
  function pvIsDeepLink(hash) {
    const p = pvHashParts(hash);
    if (p.query) return true;
    return Boolean(p.view) && !OLD_HOME[p.view];
  }
  function pvApplyDefaultHome(loc) {
    const target = loc || (typeof location !== "undefined" ? location : null);
    if (!target) return false;
    if (pvIsDeepLink(target.hash)) return false;
    const next = "#customers";
    if ((target.hash || "") === next) return false;
    try { if (typeof history !== "undefined" && history.replaceState) history.replaceState(null, "", next); }
    catch { target.hash = "customers"; }
    return true;
  }
  root.pvHashParts = pvHashParts;
  root.pvIsDeepLink = pvIsDeepLink;
  root.pvApplyDefaultHome = pvApplyDefaultHome;
  try { pvApplyDefaultHome(); } catch (e) { /* không chặn app */ }
})(typeof window !== "undefined" ? window : typeof globalThis !== "undefined" ? globalThis : this);
