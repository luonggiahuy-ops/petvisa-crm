/* Petvisa CRM PVCB-44: ẩn mềm ca quá hạn. Không xóa hàng, không đụng tệp OneDrive. */
(function () {
  function isAdmin() {
    if (!state.me || (typeof isPartner === "function" && isPartner())) return false;
    const r = (state.me.base_role || state.me.role || "");
    return r === "admin";
  }
  window.pvCanHideOverdue = function (r) {
    return Boolean(r && r.can_hide);
  };
  window.pvCanRestoreHidden = function (r) {
    return Boolean(r && r.can_restore);
  };
  window.pvIsAdminHiddenView = isAdmin;

  window.hiddenCaseBanner = function (obj) {
    if (!obj || !obj.hidden_at) return "";
    const who = obj.hidden_by_name || "";
    return `<div class="hid-banner" role="status">
      <span class="arch-ico" aria-hidden="true">${ico("trash", 18)}</span>
      <div class="arch-text"><strong>Ca đã ẩn</strong>
        <span class="small">${esc(dt(obj.hidden_at))}${who ? ` · ${esc(who)}` : ""}${obj.hidden_reason ? ` · ${esc(obj.hidden_reason)}` : ""}</span>
        <span class="small muted">Ca không hiện trong danh sách, việc của tôi, nhắc việc và thông báo. Tệp trên OneDrive giữ nguyên. Chỉ Admin khôi phục được.</span>
      </div>
      ${pvCanRestoreHidden(obj) ? `<button type="button" class="primary small" id="btnRestoreHidden">Khôi phục</button>` : ""}
    </div>`;
  };

  window.openHideOverdueDialog = function (obj, after) {
    const label = `${obj.case_number || ""}${obj.pet_name ? ` · ${pvbe(obj.pet_name)}` : ""}`;
    openModal(`Xoá ca quá hạn · ${label}`, `
      <form id="fHideOverdue" class="form-grid">
        <div class="full arch-explain">${ico("trash", 16)} <span>Ca sẽ ẩn khỏi danh sách, việc của tôi, nhắc việc và thông báo. Không xóa dữ liệu; tệp trên OneDrive giữ nguyên. Admin khôi phục được ở mục "Ca đã xoá".</span></div>
        <label class="full">Lý do (không bắt buộc)<textarea name="reason" rows="2" placeholder="Ví dụ: ca quá hạn, khách không phản hồi"></textarea></label>
        <div class="full row-actions"><button class="danger" type="submit">Xoá ca</button></div>
      </form>`);
    $("fHideOverdue").addEventListener("submit", async (e) => {
      e.preventDefault();
      const reason = e.target.reason.value.trim();
      try {
        await post(`/api/cases/${obj.id}/hide-overdue`, { reason: reason || null });
        closeModal();
        toast("Đã ẩn ca. Admin xem lại ở mục Ca đã xoá.");
        if (after) after();
      } catch (err) { modalError(err); }
    });
  };

  window.openRestoreHiddenDialog = function (obj, after) {
    const label = obj.case_number || "";
    openModal(`Khôi phục ca · ${label}`, `
      <form id="fRestoreHidden" class="form-grid">
        <p class="full" style="margin:0">Ca sẽ hiện lại trong danh sách, việc của tôi và nhắc việc.</p>
        <div class="full row-actions"><button class="primary" type="submit">Khôi phục</button></div>
      </form>`);
    $("fRestoreHidden").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await post(`/api/cases/${obj.id}/restore-hidden`, {});
        closeModal();
        toast("Đã khôi phục ca.");
        if (after) after();
      } catch (err) { modalError(err); }
    });
  };

  window.bindHiddenButtons = function (root, obj, after) {
    function place() {
      const ban = root.querySelector(".hid-banner");
      if (ban && root.firstElementChild !== ban) root.prepend(ban);
      const h = root.querySelector("#btnHideOverdue");
      if (h) {
        const note = root.querySelector("#btnAddCaseNote");
        const bar = note ? note.parentElement : null;
        /* v1.95: nút Xoá ca đã nằm trong menu ⋯ (v49-casetabs) thì để yên */
        if (bar && h.parentElement !== bar && !(h.closest && h.closest(".pvk-more"))) {
          bar.appendChild(h);
          const empty = root.querySelector(".pv-hide-row");
          if (empty && !empty.children.length) empty.remove();
        }
        if (!h._pvBound) {
          h.addEventListener("click", () => openHideOverdueDialog(obj, after));
          h._pvBound = true;
        }
      }
      const r = root.querySelector("#btnRestoreHidden");
      if (r && !r._pvBound) {
        r.addEventListener("click", () => openRestoreHiddenDialog(obj, after));
        r._pvBound = true;
      }
    }
    place();
    setTimeout(place, 0);
  };
})();
