/* Petvisa CRM v1.7.1+: hộ chiếu ba mẹ trên khách, vé máy bay trên khách. Dùng chung hàm app.js / v14. */
const LTravel = {
  role: { primary: "Ba mẹ", companion: "Người đi cùng", proxy: "Người được uỷ quyền mang hộ" },
  sex: { male: "Nam", female: "Nữ", unknown: "Chưa ghi" },
  tix: { held: "Giữ chỗ", issued: "Đã xuất vé", changed: "Đã đổi", cancelled: "Đã hủy" },
  tixCls: { held: "warn", issued: "ok", changed: "info", cancelled: "grey" },
  cabin: { economy: "Phổ thông", premium_economy: "Phổ thông đặc biệt", business: "Thương gia", first: "Hạng nhất", other: "Khác" },
};

function pspWarnBadge(p) {
  if (!p || !p.expiry_warn) return "";
  const cls = p.expiry_warn === "expired" ? "danger" : "warn";
  return chip(p.expiry_warn_label || (p.expiry_warn === "expired" ? "Hết hạn" : "Sắp hết hạn"), cls);
}

function mountCustomerTravel(c, reopen) {
  const body = $("drawerBody");
  if (!body || !c) return;
  body.querySelectorAll(".travel-sec").forEach((n) => n.remove());
  const canViewPsp = can("passports.view") || can("passports.edit") || true;
  const canEditPsp = can("passports.edit");
  const canViewFlights = can("flights.view");
  const canEditFlights = can("flights.edit");

  const dd = (label, val) => {
    const s = String(val == null ? "" : val).trim();
    if (!s || s === "—") return "";
    return `<dt>${esc(label)}</dt><dd>${s}</dd>`;
  };
  const passports = c.passports || [];
  const pspCards = passports.length
    ? `<div class="travel-cards">${passports.map((p) => `
        <article class="travel-card" data-psp="${esc(p.id)}">
          <div class="travel-card-top">
            ${p.full_name ? `<strong>${esc(p.full_name)}</strong>` : ""}
            ${chip(Number(p.is_proxy) === 1 ? LTravel.role.proxy : (LTravel.role[p.traveler_role] || p.traveler_role), p.traveler_role === "companion" ? "info" : "")}
            ${pspWarnBadge(p)}
          </div>
          <dl class="travel-kv">
            ${dd("Số hộ chiếu", esc(p.passport_number || ""))}
            ${dd("Quốc tịch", esc(p.nationality || ""))}
            ${dd("Ngày sinh", d(p.date_of_birth))}
            ${dd("Giới tính", esc(LTravel.sex[p.sex] || ""))}
            ${dd("Ngày cấp", d(p.issue_date))}
            ${dd("Ngày hết hạn", d(p.expiry_date))}
            ${dd("Nơi cấp", esc(p.place_of_issue || ""))}
            ${dd("Ghi chú", esc(p.relation_note || ""))}
          </dl>
          <div class="row-actions travel-actions">
            ${p.has_photo && can("passports.view") ? `<button type="button" class="crm-icon-btn pvc-ico-btn" data-pspphoto="${esc(p.id)}" data-name="${esc(p.photo_file_name || "ho-chieu")}" title="Xem ảnh hộ chiếu" aria-label="Xem ảnh hộ chiếu">${typeof ico === "function" ? ico("eye", 16) : "Xem"}</button>` : ""}
            ${canEditPsp ? `<button type="button" class="crm-icon-btn pvc-ico-btn" data-pspedit="${esc(p.id)}" title="Sửa hộ chiếu" aria-label="Sửa hộ chiếu">${typeof ico === "function" ? ico("pencil", 16) : "Sửa"}</button><button type="button" class="crm-icon-btn pvc-ico-btn" data-pspdel="${esc(p.id)}" title="Xóa hộ chiếu" aria-label="Xóa hộ chiếu">${typeof ico === "function" ? ico("trash", 16) : "Xóa"}</button>` : ""}
          </div>
        </article>`).join("")}</div>`
    : "";

  const flights = c.flights || [];
  const flCards = flights.length
    ? `<div class="travel-cards">${flights.map((s) => `
        <article class="travel-card" data-seg="${esc(s.id)}">
          <div class="travel-card-top">
            <strong>${esc(s.origin || "?")} → ${esc(s.destination || "?")}</strong>
            ${s.owner_ticket_status ? chip(LTravel.tix[s.owner_ticket_status] || s.owner_ticket_status, LTravel.tixCls[s.owner_ticket_status] || "") : ""}
          </div>
          <p class="small muted" style="margin:4px 0 8px">${esc(s.airline_code || "")}${esc(s.flight_number || "")} · ${d(s.depart_date)}${s.depart_time ? " " + esc(s.depart_time) : ""} · hồ sơ ${esc(s.case_number || "")}${s.pet_name ? " · bé " + esc(s.pet_name) : ""}</p>
          <dl class="travel-kv">
            ${s.owner_pnr ? `<dt>PNR</dt><dd>${esc(s.owner_pnr)}</dd>` : ""}
            ${s.owner_eticket ? `<dt>Số vé</dt><dd>${esc(s.owner_eticket)}</dd>` : ""}
            ${s.owner_cabin_class ? `<dt>Hạng</dt><dd>${esc(LTravel.cabin[s.owner_cabin_class] || s.owner_cabin_class)}</dd>` : ""}
            ${s.owner_baggage ? `<dt>Hành lý</dt><dd>${esc(s.owner_baggage)}</dd>` : ""}
            ${s.owner_ticket_price != null ? `<dt>Giá vé</dt><dd>${typeof money === "function" ? money(s.owner_ticket_price, s.owner_ticket_currency || "VND") : esc(s.owner_ticket_price)}</dd>` : ""}
            ${s.ticketing_deadline && !s.owner_pnr ? `<dt>Hạn xuất vé</dt><dd>${d(s.ticketing_deadline)}</dd>` : ""}
          </dl>
          <div class="row-actions travel-actions">
            ${s.has_ticket_file || s.ticket_r2_key ? `<a href="#" class="crm-icon-btn pvc-ico-btn" data-custtix="${esc(s.case_id)}" data-sid="${esc(s.id)}" data-name="${esc(s.ticket_file_name || "ve-may-bay")}" title="Xem vé máy bay" aria-label="Xem vé máy bay">${typeof ico === "function" ? ico("eye", 16) : "Xem"}</a>` : `<span class="small muted">Chưa có tệp vé</span>`}
            ${canEditFlights ? `<button type="button" class="crm-icon-btn pvc-ico-btn" data-custsegedit="${esc(s.case_id)}" data-sid="${esc(s.id)}" title="Sửa vé" aria-label="Sửa vé">${typeof ico === "function" ? ico("pencil", 16) : "Sửa"}</button>` : ""}
          </div>
        </article>`).join("")}</div>`
    : `<p class="empty">Chưa có vé máy bay của ba mẹ trên hồ sơ.</p>`;

  const showPsp = canViewPsp && (passports.length || canEditPsp);
  const showFlights = canViewFlights && flights.length;
  const html = `
    ${showPsp ? `<section class="travel-sec pvc-sec" id="secPassports">
      <div class="travel-head pvc-sec-head">
        <h3>Hộ chiếu ba mẹ / người đi cùng</h3>
        ${canEditPsp ? `<button type="button" class="crm-icon-btn pvc-ico-btn" id="btnPspAdd" title="Thêm hộ chiếu" aria-label="Thêm hộ chiếu">${typeof ico === "function" ? ico("plus", 18) : "+"}</button>` : ""}
      </div>
      ${canViewPsp ? pspCards : `<p class="empty">Tài khoản này không xem hộ chiếu.</p>`}
    </section>` : ""}
    ${showFlights ? `<section class="travel-sec pvc-sec" id="secOwnerFlights">
      <div class="travel-head pvc-sec-head"><h3>Vé máy bay ba mẹ</h3></div>
      ${flCards}
      <p class="small muted">Vé máy bay gắn với từng chặng bay của hồ sơ (cùng chỗ PETC/AVIH của bé). Thêm hoặc sửa từ trang hồ sơ.</p>
    </section>` : ""}`;
  const petsSec = body.querySelector("#pvcPets");
  const infoSec = body.querySelector("#pvcInfo");
  if (html.trim()) {
    if (petsSec) petsSec.insertAdjacentHTML("beforebegin", html);
    else if (infoSec) infoSec.insertAdjacentHTML("afterend", html);
    else body.insertAdjacentHTML("beforeend", html);
  }

  const add = $("btnPspAdd");
  if (add) add.addEventListener("click", () => openPassportForm(c, null, reopen));
  body.querySelectorAll("[data-pspedit]").forEach((b) => b.addEventListener("click", () => {
    openPassportForm(c, passports.find((p) => p.id === b.dataset.pspedit), reopen);
  }));
  body.querySelectorAll("[data-pspdel]").forEach((b) => b.addEventListener("click", async () => {
    if (!confirm("Xóa hộ chiếu này khỏi hồ sơ khách?")) return;
    try {
      await api(`/api/customers/${c.id}/passports/${b.dataset.pspdel}`, { method: "DELETE" });
      toast("Đã xóa hộ chiếu");
      reopen();
    } catch (err) { toast(err.message || String(err)); }
  }));
  body.querySelectorAll("[data-pspphoto]").forEach((b) => b.addEventListener("click", () => {
    const path = `/api/customers/${c.id}/passports/${b.dataset.pspphoto}/photo?inline=1`;
    if (typeof openFilePreview === "function") openFilePreview(path, b.dataset.name || "ho-chieu").catch((err) => toast(err.message));
    else downloadFile(path, b.dataset.name).catch((err) => toast(err.message));
  }));
  body.querySelectorAll("[data-custtix]").forEach((a) => a.addEventListener("click", (e) => {
    e.preventDefault();
    const path = `/api/cases/${a.dataset.custtix}/flights/${a.dataset.sid}/ticket-file?inline=1`;
    if (typeof openFilePreview === "function") openFilePreview(path, a.dataset.name || "ve-may-bay").catch((err) => toast(err.message));
    else downloadFile(path, a.dataset.name).catch((err) => toast(err.message));
  }));
  body.querySelectorAll("[data-custsegedit]").forEach((b) => b.addEventListener("click", async () => {
    try {
      const r = await api(`/api/cases/${b.dataset.custsegedit}`);
      const seg = (r.data.flight_segments || []).find((s) => s.id === b.dataset.sid);
      openSegmentForm(r.data, seg || { id: b.dataset.sid }, reopen);
    } catch (err) { toast(err.message || String(err)); }
  }));
}

function openPassportForm(c, p, reopen) {
  p = p || {};
  const v = (k) => esc(p[k] ?? "");
  const isEdit = Boolean(p.id);
  openModal(isEdit ? "Sửa hộ chiếu" : "Thêm hộ chiếu", `
    <form id="fPsp" class="form-grid">
      <label>Vai trò người đi<select name="traveler_role">${opt(LTravel.role, Number(p.is_proxy) === 1 ? "proxy" : (p.traveler_role || "primary"))}</select></label>
      <label>Họ tên như trên hộ chiếu<input name="full_name" required value="${v("full_name") || esc(c.full_name || "")}" /></label>
      <label>Số hộ chiếu<input name="passport_number" required value="${can("passports.view") ? v("passport_number") : ""}" placeholder="${!can("passports.view") && p.passport_number ? esc(p.passport_number) : "C12345678"}" autocomplete="off" /></label>
      <label>Quốc tịch<input name="nationality" value="${v("nationality") || "Việt Nam"}" /></label>
      <label>Ngày sinh<input type="date" name="date_of_birth" value="${v("date_of_birth")}" /></label>
      <label>Giới tính<select name="sex">${opt(LTravel.sex, p.sex || "unknown")}</select></label>
      <label>Ngày cấp<input type="date" name="issue_date" value="${v("issue_date")}" /></label>
      <label>Ngày hết hạn<input type="date" name="expiry_date" value="${v("expiry_date")}" /></label>
      <label class="full">Nơi cấp<input name="place_of_issue" value="${v("place_of_issue")}" /></label>
      <label class="full">Ghi chú (người đi cùng)<input name="relation_note" value="${v("relation_note")}" placeholder="Ví dụ: vợ / chồng đi cùng" /></label>
      <label class="full">Ảnh trang hộ chiếu<input type="file" name="photo" accept=".jpg,.jpeg,.png,.heic,.heif,.pdf" /></label>
      ${p.has_photo ? `<p class="full small muted">Đã có ảnh. Chọn tệp mới để thay.</p>` : ""}
      <div class="full row-actions"><button class="primary" type="submit" style="min-height:44px">Lưu hộ chiếu</button></div>
    </form>`);
  $("fPsp").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const file = fd.get("photo");
    fd.delete("photo");
    const b = Object.fromEntries(fd);
    if (!can("passports.view") && isEdit && !b.passport_number) delete b.passport_number;
    try {
      let pid = p.id;
      if (pid) await patch(`/api/customers/${c.id}/passports/${pid}`, b);
      else {
        const r = await post(`/api/customers/${c.id}/passports`, b);
        pid = r.data && r.data.id;
      }
      if (file instanceof File && file.size && pid) {
        const up = new FormData();
        up.set("file", file);
        if (typeof prepareFormDataImages === "function") await prepareFormDataImages(up);
        await api(`/api/customers/${c.id}/passports/${pid}/photo`, { method: "POST", body: up });
      }
      closeModal();
      toast("Đã lưu hộ chiếu");
      reopen();
    } catch (err) { modalError(err); }
  });
}

(function hookOpenCustomerTravel() {
  const orig = openCustomer;
  openCustomer = async function (id) {
    await orig(id);
    try {
      const res = await api(`/api/customers/${id}`);
      mountCustomerTravel(res.data, () => openCustomer(id));
    } catch { /* drawer already shows customer even if travel fails */ }
  };
})();
