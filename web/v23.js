/* Petvisa CRM v1.28: ngày dd/mm/yyyy trên ô nhập, không đụng logic lưu ISO. */
(function () {
  function isoToVn(iso) {
    const m = String(iso || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
  }
  function vnToIso(s) {
    const t = String(s || "").trim();
    let m = t.match(/^(\d{1,2})[/.\\-](\d{1,2})[/.\\-](\d{4})$/);
    if (!m) return "";
    const dd = m[1].padStart(2, "0");
    const mo = m[2].padStart(2, "0");
    if (Number(dd) < 1 || Number(dd) > 31 || Number(mo) < 1 || Number(mo) > 12) return "";
    return `${m[3]}-${mo}-${dd}`;
  }
  function enhance(root) {
    const scope = root || document;
    scope.querySelectorAll("input[type=date]:not([data-pv-vn])").forEach((inp) => {
      if (inp.closest(".pv-date-wrap")) return;
      inp.dataset.pvVn = "1";
      const wrap = document.createElement("span");
      wrap.className = "pv-date-wrap";
      const text = document.createElement("input");
      text.type = "text";
      text.className = "pv-date-text";
      text.inputMode = "numeric";
      text.autocomplete = "off";
      text.placeholder = "dd/mm/yyyy";
      text.value = isoToVn(inp.value);
      if (inp.required) text.required = true;
      if (inp.disabled) text.disabled = true;
      const hint = document.createElement("span");
      hint.className = "pv-date-hint";
      hint.textContent = "Ngày / tháng / năm";
      inp.parentNode.insertBefore(wrap, inp);
      wrap.appendChild(text);
      wrap.appendChild(inp);
      wrap.appendChild(hint);
      // PVCB-45: ô ngày gốc phủ lên ô chữ để bấm là mở lịch. Hiển thị vẫn dd/mm/yyyy.
      inp.classList.add("pv-date-native");
      inp.setAttribute("aria-label", "Chọn ngày trên lịch");
      inp.tabIndex = -1;
      const syncIso = () => {
        const iso = vnToIso(text.value);
        if (iso) {
          inp.value = iso;
          text.value = isoToVn(iso);
          inp.dispatchEvent(new Event("change", { bubbles: true }));
          inp.dispatchEvent(new Event("input", { bubbles: true }));
        } else if (!text.value.trim()) {
          inp.value = "";
          inp.dispatchEvent(new Event("change", { bubbles: true }));
        }
      };
      text.addEventListener("change", syncIso);
      text.addEventListener("blur", syncIso);
      inp.addEventListener("change", () => { text.value = isoToVn(inp.value); });
      text.readOnly = true;
      text.setAttribute("inputmode", "none");
      const openPicker = () => {
        if (typeof inp.showPicker === "function") {
          try { inp.showPicker(); } catch { /* trình duyệt không hỗ trợ */ }
        }
      };
      text.addEventListener("click", openPicker);
      inp.addEventListener("click", openPicker);
    });
  }
  const mo = new MutationObserver(() => enhance(document));
  function start() {
    enhance(document);
    mo.observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
  window.pvEnhanceDates = enhance;
})();
