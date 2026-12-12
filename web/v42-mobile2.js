/* Petvisa CRM v1.67 · Ngăn kéo khách / bé: kéo xuống thì tên hiện trên thanh đầu (không bị mất tên khi cuộn) */
(function () {
  "use strict";
  function bind() {
    const body = document.getElementById("drawerBody");
    const dr = document.getElementById("drawer");
    if (!body || !dr || body._pvSticky) return;
    body._pvSticky = true;
    const upd = () => dr.classList.toggle("pv-scrolled", body.scrollTop > 70);
    body.addEventListener("scroll", upd, { passive: true });
    new MutationObserver(() => { body.scrollTop = 0; upd(); }).observe(body, { childList: true });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind); else bind();
  setTimeout(bind, 1500);
})();
