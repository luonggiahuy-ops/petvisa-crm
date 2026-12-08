/* Petvisa CRM v1.12: nút Lưu dạng biểu tượng đĩa mềm (giữ aria-label / title "Lưu", giữ kiểu nút chính).
   Áp dụng cho mọi nút có chữ đúng "Lưu" trong hộp thoại, ngăn kéo và trang. Nút Đóng dạng X nằm sẵn trong index.html. */
(function () {
  const SAVE_SVG = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M5 3.5h11.2L20.5 7.8V19a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19V5A1.5 1.5 0 0 1 5 3.5z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path d="M7.5 3.8v4.7h8V3.8" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><rect x="7.5" y="13" width="9" height="7.3" rx="1" fill="none" stroke="currentColor" stroke-width="1.9"/></svg>';
  function convert(root) {
    const list = root.querySelectorAll ? root.querySelectorAll("button") : [];
    for (const b of list) {
      if (b.dataset.keepText !== undefined) continue;
      if (b.textContent.trim() !== "Lưu" || b.children.length) continue;
      b.dataset.pvSave = "1";
      b.classList.add("pv-save");
      if (!b.classList.contains("secondary") && !b.classList.contains("ghost")) b.classList.add("primary");
      b.setAttribute("aria-label", "Lưu");
      b.title = "Lưu";
      b.innerHTML = SAVE_SVG;
    }
  }
  const mo = new MutationObserver((muts) => {
    for (const m of muts) {
      if (m.target && m.target.tagName === "BUTTON" && m.target.parentNode) convert(m.target.parentNode);
      for (const n of m.addedNodes) if (n.nodeType === 1) convert(n.tagName === "BUTTON" ? n.parentNode || n : n);
    }
  });
  function start() { convert(document); mo.observe(document.body, { childList: true, subtree: true }); }
  if (document.body) start(); else document.addEventListener("DOMContentLoaded", start);
})();
