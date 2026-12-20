/* v1.47: tab mặc định là Hôm nay, đặt ngay khi mở app, trước khi vẽ màn hình.
   Hash trần "", #cases / #dashboard / #customers (trang chủ cũ hoặc start_url cũ của app đã cài) chuyển về #today.
   Đối tác không có Hôm nay: app tự chuyển sang Khách sau khi biết quyền.
   Link sâu (#cases?open=, #customers?open=, #notifications, #tickets, …) giữ nguyên. */
(function (root) {
  const OLD_HOME = { "": true, cases: true, dashboard: true, customers: true };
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
  function pvRedirectMywork(loc) {
    const target = loc || (typeof location !== "undefined" ? location : null);
    if (!target) return false;
    const p = pvHashParts(target.hash);
    if (p.view !== "mywork") return false;
    const next = "#today?scope=me&from=work";
    try { if (typeof history !== "undefined" && history.replaceState) history.replaceState(null, "", next); }
    catch { target.hash = "today?scope=me&from=work"; }
    try { localStorage.setItem("petvisa-today-scope", "me"); } catch { /* */ }
    return true;
  }
  function pvApplyDefaultHome(loc) {
    const target = loc || (typeof location !== "undefined" ? location : null);
    if (!target) return false;
    if (pvRedirectMywork(target)) return true;
    if (pvIsDeepLink(target.hash)) return false;
    const next = "#today";
    if ((target.hash || "") === next) return false;
    try { if (typeof history !== "undefined" && history.replaceState) history.replaceState(null, "", next); }
    catch { target.hash = "today"; }
    return true;
  }
  root.pvHashParts = pvHashParts;
  root.pvIsDeepLink = pvIsDeepLink;
  root.pvRedirectMywork = pvRedirectMywork;
  root.pvApplyDefaultHome = pvApplyDefaultHome;
  try { pvApplyDefaultHome(); } catch (e) { /* không chặn app */ }
})(typeof window !== "undefined" ? window : typeof globalThis !== "undefined" ? globalThis : this);
