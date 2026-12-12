/* Petvisa CRM v1.11: Lưu trữ (ẩn, không xóa) ca và khách. Máy chủ kiểm quyền cho mọi thao tác. */
(function () {
  const KIND_VI = { case: "ca", customer: "khách" };

  function baseRole() { return (state.me && (state.me.base_role || state.me.role)) || ""; }
  /** Admin: mọi mục. Sales: mục mình phụ trách. Viewer / đối tác / vai trò khác: không. */
  window.canArchiveItem = function (kind, obj) {
    if (!state.me || !obj || isPartner()) return false;
    const r = baseRole();
    if (r === "admin") return true;
    if (r !== "sales") return false;
    const owner = kind === "case" ? obj.owner_sales_id : obj.owner_user_id;
    return Boolean(owner) && owner === state.me.id;
  };
  function staffName(id) {
    if (!id) return "";
    if (state.me && state.me.id === id) return state.me.name;
    const u = (state.staff || []).find((x) => x.id === id);
    return u ? u.name : "";
  }
  window.archiveBanner = function (kind, obj) {
    if (!obj || !obj.archived_at) return "";
    const who = staffName(obj.archived_by);
    return `<div class="arch-banner" role="status">
      <span class="arch-ico" aria-hidden="true">${ico("inbox", 18)}</span>
      <div class="arch-text"><strong>Đã ẩn</strong>
        <span class="small">${esc(dt(obj.archived_at))}${who ? ` · ${esc(who)}` : ""}${obj.archive_reason ? ` · ${esc(obj.archive_reason)}` : ""}</span>
        <span class="small muted">${kind === "case" ? "Ca không hiện trong danh sách, lịch, nhắc việc. Vẫn xem và sửa nhẹ được; tiền vẫn tính ở Thu chi." : "Khách không hiện trong danh sách và tìm kiếm. Vẫn xem và sửa nhẹ được; ca của khách giữ nguyên trạng thái riêng."}</span>
      </div>
      ${canArchiveItem(kind, obj) ? `<button type="button" class="primary small" id="btnRestore">Khôi phục</button>` : ""}
    </div>`;
  };
  window.bindArchiveButtons = function (root, kind, obj, after) {
    const ban = root.querySelector(".arch-banner");
    if (ban && root.firstElementChild !== ban) root.prepend(ban);
    // Các phần thêm sau (ví dụ nút ghi chú) có thể chèn lên đầu: giữ banner ở trên cùng.
    if (ban) setTimeout(() => { if (root.firstElementChild !== ban) root.prepend(ban); }, 0);
    const a = root.querySelector("#btnArchive");
    if (a) a.addEventListener("click", () => openArchiveDialog(kind, obj, after));
    const r = root.querySelector("#btnRestore");
    if (r) r.addEventListener("click", () => openRestoreDialog(kind, obj, after));
  };

  window.openArchiveDialog = async function (kind, obj, after) {
    const label = kind === "case" ? `${obj.case_number || ""}${obj.pet_name ? ` · ${pvbe(obj.pet_name)}` : ""}` : (obj.full_name || "");
    let preview = null;
    if (kind === "customer") {
      try { preview = (await api(`/api/customers/${obj.id}/archive-preview`)).data; } catch (err) { toast(err.message); return; }
    }
    const open = preview ? preview.open_cases : [];
    const done = preview ? preview.done_cases : [];
    const caseList = (list) => list.slice(0, 6).map((x) => `${esc(x.case_number)} (${esc(pvbe(x.pet_name))})`).join(", ") + (list.length > 6 ? `, +${list.length - 6}` : "");
    const cascade = kind === "customer" && (open.length || done.length) ? `
      <fieldset class="full arch-cascade"><legend>Ca của khách này *</legend>
        <label class="arch-opt"><input type="radio" name="cases" value="none" /> <span><strong>Chỉ ẩn khách</strong><span class="small muted">Các ca vẫn hiện như bình thường.</span></span></label>
        ${open.length ? `<label class="arch-opt"><input type="radio" name="cases" value="open" /> <span><strong>Ẩn luôn ${open.length} ca đang mở</strong><span class="small muted">${caseList(open)}</span></span></label>` : ""}
        ${done.length ? `<label class="arch-opt"><input type="radio" name="cases" value="all" /> <span><strong>Ẩn luôn tất cả ${open.length + done.length} ca</strong><span class="small muted">Gồm cả ca đã bay: ${caseList(done)}</span></span></label>` : ""}
      </fieldset>` : "";
    openModal(`Ẩn ${KIND_VI[kind]} · ${label}`, `
      <form id="fArchive" class="form-grid">
        <div class="full arch-explain">${ico("inbox", 16)} <span>${kind === "case" ? "Ca sẽ ẩn khỏi danh sách Ca, tìm kiếm, trang chủ, lịch, Gantt và nhắc việc." : "Khách sẽ ẩn khỏi danh sách Khách và tìm kiếm."} Không xóa dữ liệu; tiền vẫn tính ở Thu chi và báo cáo. Khôi phục được bất cứ lúc nào ở bộ lọc "Đã ẩn".</span></div>
        ${cascade}
        <label class="full">Lý do (không bắt buộc)<textarea name="reason" rows="2" placeholder="${kind === "case" ? "Ví dụ: khách hoãn chuyến, chưa hẹn lại" : "Ví dụ: khách không còn nhu cầu"}"></textarea></label>
        <div class="full row-actions"><button class="primary" type="submit">Ẩn</button></div>
      </form>`);
    $("fArchive").addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target;
      const body = { reason: f.reason.value.trim() || null };
      if (kind === "customer" && (open.length || done.length)) {
        const pick = f.querySelector("[name=cases]:checked");
        if (!pick) { modalError(new Error("Chọn có ẩn luôn ca của khách hay không")); return; }
        body.cases = pick.value;
      }
      try {
        const r = await post(`/api/${kind === "case" ? "cases" : "customers"}/${obj.id}/archive`, body);
        closeModal();
        const n = r.data && r.data.archived_cases;
        toast(`Đã ẩn ${KIND_VI[kind]}${n ? ` và ${n} ca` : ""}. Xem lại ở bộ lọc "Đã ẩn".`);
        if (after) after();
      } catch (err) { modalError(err); }
    });
  };

  window.openRestoreDialog = async function (kind, obj, after) {
    const label = kind === "case" ? `${obj.case_number || ""}` : (obj.full_name || "");
    let withCust = [];
    if (kind === "customer") {
      try { withCust = (await api(`/api/customers/${obj.id}/archive-preview`)).data.archived_with_customer || []; } catch { withCust = []; }
    }
    openModal(`Khôi phục ${KIND_VI[kind]} · ${label}`, `
      <form id="fRestore" class="form-grid">
        <p class="full" style="margin:0">${kind === "case" ? "Ca sẽ hiện lại trong danh sách, lịch và nhắc việc." : "Khách sẽ hiện lại trong danh sách và tìm kiếm."}</p>
        ${withCust.length ? `<label class="full check"><input type="checkbox" name="restore_cases" /> Khôi phục luôn ${withCust.length} ca đã ẩn cùng khách (${withCust.slice(0, 5).map((x) => esc(x.case_number)).join(", ")})</label>
          <p class="full small muted" style="margin:0">Không chọn thì các ca vẫn ở mục Đã ẩn.</p>` : ""}
        <div class="full row-actions"><button class="primary" type="submit">Khôi phục</button></div>
      </form>`);
    $("fRestore").addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        const r = await post(`/api/${kind === "case" ? "cases" : "customers"}/${obj.id}/restore`, kind === "customer" ? { restore_cases: Boolean(f.restore_cases && f.restore_cases.checked) } : {});
        closeModal();
        const n = r.data && r.data.restored_cases;
        toast(`Đã khôi phục ${KIND_VI[kind]}${n ? ` và ${n} ca` : ""}${r.data && r.data.customer_archived ? ". Lưu ý: khách của ca này vẫn đang ẩn" : ""}`);
        if (after) after();
      } catch (err) { modalError(err); }
    });
  };
})();
