/* Petvisa CRM v1.9: tự đăng ký tài khoản (email bất kỳ qua Access OTP), Admin duyệt.
   Trang chắn chỉ là giao diện; máy chủ chặn mọi API dữ liệu với tài khoản chưa duyệt. */
(function () {
  const ROLE_OPTS = [
    ["sales", "Sales", "Tư vấn, chốt khách, báo giá"],
    ["document_staff", "Giấy tờ", "Làm hồ sơ, checklist, giấy tờ của bé"],
    ["operation", "Operation", "Lịch bay, vận chuyển, ngày đi"],
  ];
  const ROLE_VI = { sales: "Sales", document_staff: "Giấy tờ", operation: "Operation", viewer: "Viewer", admin: "Admin" };
  const GATE_CODES = ["signup_required", "signup_pending", "signup_rejected", "account_disabled"];

  function gateEl() {
    let el = $("authGate");
    if (!el) {
      el = document.createElement("div");
      el.id = "authGate";
      el.className = "auth-gate";
      el.setAttribute("role", "main");
      document.body.appendChild(el);
    }
    document.body.classList.add("auth-gated");
    el.hidden = false;
    return el;
  }
  window.hideAuthGate = function () {
    const el = $("authGate");
    if (el) el.hidden = true;
    document.body.classList.remove("auth-gated");
  };
  const shell = (inner) => `<div class="ag-wrap">
      <div class="ag-brand"><span class="ag-mark" aria-hidden="true">P</span><span><strong>Petvisa CRM</strong><span class="ag-tag">Ca, khách, giấy tờ</span></span></div>
      <div class="ag-card">${inner}</div>
      <p class="ag-foot">Cần hỗ trợ? Nhắn quản trị Petvisa. <a href="/cdn-cgi/access/logout">Đăng xuất</a></p>
    </div>`;

  function renderForm(email, prev) {
    const el = gateEl();
    const p = prev || {};
    el.innerHTML = shell(`
      <h1>Đăng ký tài khoản</h1>
      <p class="ag-lead">Email này chưa có tài khoản CRM. Gửi thông tin để Admin duyệt và cấp quyền.</p>
      <form id="fSignup" class="ag-form" novalidate>
        <label>Email đăng nhập<input value="${esc(email)}" readonly aria-readonly="true" class="ag-ro" /></label>
        <label>Họ tên *<input name="full_name" required autocomplete="name" value="${esc(p.full_name || "")}" placeholder="Ví dụ: Nguyễn Thị Lan" /></label>
        <label>Số điện thoại *<input name="phone" required inputmode="tel" autocomplete="tel" value="${esc(p.phone || "")}" placeholder="09xx xxx xxx" /></label>
        <fieldset class="ag-roles"><legend>Vai trò mong muốn *</legend>
          ${ROLE_OPTS.map(([k, l, d]) => `<label class="ag-role"><input type="radio" name="requested_role" value="${k}" ${p.requested_role === k ? "checked" : ""} /><span><strong>${esc(l)}</strong><span>${esc(d)}</span></span></label>`).join("")}
        </fieldset>
        <label>Ghi chú<textarea name="note" rows="3" placeholder="Ví dụ: chi nhánh, người giới thiệu, ngày bắt đầu">${esc(p.note || "")}</textarea></label>
        <p class="ag-err" id="agErr" role="alert"></p>
        <button class="primary ag-submit" type="submit">${prev ? "Gửi lại thông tin" : "Gửi đăng ký"}</button>
        <p class="ag-note">Admin sẽ chọn quyền phù hợp khi duyệt. Trước khi được duyệt, tài khoản chưa xem được dữ liệu.</p>
      </form>`);
    $("fSignup").addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target;
      const b = { full_name: f.full_name.value.trim(), phone: f.phone.value.trim(), requested_role: (f.querySelector("[name=requested_role]:checked") || {}).value || "", note: f.note.value.trim() };
      const err = (m) => { $("agErr").textContent = m; };
      if (b.full_name.length < 2) return err("Nhập họ tên");
      if (b.phone.replace(/\D/g, "").length < 8) return err("Nhập số điện thoại");
      if (!b.requested_role) return err("Chọn vai trò mong muốn");
      const btn = f.querySelector(".ag-submit");
      btn.disabled = true; btn.textContent = "Đang gửi...";
      try { await post("/api/signup", b); await showGate(); } catch (ex) { err(ex.message); btn.disabled = false; btn.textContent = prev ? "Gửi lại thông tin" : "Gửi đăng ký"; }
    });
  }

  function renderPending(email, req) {
    const el = gateEl();
    const r = req || {};
    el.innerHTML = shell(`
      <div class="ag-icon wait" aria-hidden="true">${ico("clock", 28)}</div>
      <h1>Đang chờ duyệt</h1>
      <p class="ag-lead">Đã gửi đăng ký. Admin sẽ xem và cấp quyền; khi được duyệt, tải lại trang là vào được CRM.</p>
      <div class="ag-kv">
        <span>Email</span><strong>${esc(email)}</strong>
        <span>Họ tên</span><strong>${esc(r.full_name || "—")}</strong>
        <span>Điện thoại</span><strong>${esc(r.phone || "—")}</strong>
        <span>Vai trò mong muốn</span><strong>${esc(ROLE_VI[r.requested_role] || r.requested_role || "—")}</strong>
        <span>Gửi lúc</span><strong>${r.signup_at ? esc(dt(r.signup_at)) : "—"}</strong>
      </div>
      <div class="ag-actions"><button class="primary" type="button" id="agReload">Kiểm tra lại</button><button class="secondary" type="button" id="agEdit">Sửa thông tin</button></div>`);
    $("agReload").addEventListener("click", () => location.reload());
    $("agEdit").addEventListener("click", () => renderForm(email, r));
  }

  function renderBlocked(email, kind) {
    const el = gateEl();
    const rej = kind === "rejected";
    el.innerHTML = shell(`
      <div class="ag-icon stop" aria-hidden="true">${ico(rej ? "x" : "alert", 28)}</div>
      <h1>${rej ? "Yêu cầu chưa được duyệt" : "Tài khoản đã bị khóa"}</h1>
      <p class="ag-lead">${rej ? "Admin chưa duyệt yêu cầu đăng ký của email này." : "Tài khoản này đang bị vô hiệu hóa."} Liên hệ quản trị Petvisa nếu cần mở lại.</p>
      <div class="ag-kv"><span>Email</span><strong>${esc(email)}</strong></div>
      <div class="ag-actions"><button class="secondary" type="button" id="agReload">Kiểm tra lại</button></div>`);
    $("agReload").addEventListener("click", () => location.reload());
  }

  async function showGate() {
    const r = await api("/api/signup");
    const d = r.data;
    if (d.state === "active") { location.reload(); return; }
    if (d.state === "pending") return renderPending(d.email, d.request);
    if (d.state === "rejected") return renderBlocked(d.email, "rejected");
    if (d.state === "disabled") return renderBlocked(d.email, "disabled");
    return renderForm(d.email, null);
  }

  /** Gọi từ init(): lỗi 403 có mã đăng ký thì hiện trang chắn thay cho app. */
  window.handleAuthGate = function (err) {
    const code = err && err.data && err.data.code;
    if (!GATE_CODES.includes(code)) return false;
    showGate().catch((e) => { gateEl().innerHTML = shell(`<h1>Chưa tải được</h1><p class="ag-lead">${esc(e.message)}</p>`); });
    return true;
  };

  /* ---------- Admin: số chờ duyệt ---------- */
  async function refreshPendingCount() {
    if (!can("users.manage")) { state.signupPending = 0; return; }
    try { state.signupPending = (await api("/api/signup-requests/count")).data.pending || 0; } catch { state.signupPending = 0; }
    paintSideNote();
  }
  function paintSideNote() {
    const tab = document.querySelector('[data-atab="signup"]');
    if (tab) {
      let b = tab.querySelector(".subtab-badge");
      if (state.signupPending && !b) { b = document.createElement("span"); b.className = "subtab-badge"; tab.appendChild(b); }
      if (b) { if (state.signupPending) b.textContent = String(state.signupPending); else b.remove(); }
    }
    const side = $("deskSidebar");
    if (!side) return;
    let n = side.querySelector("#sideSignup");
    if (!state.signupPending || !can("users.manage")) { if (n) n.remove(); return; }
    if (!n) {
      n = document.createElement("a");
      n.id = "sideSignup";
      n.className = "side-signup";
      n.href = "#admin";
      n.addEventListener("click", () => { state.adminTab = "signup"; if ((location.hash || "") === "#admin") renderAdmin().catch(showError); });
      const anchor = side.querySelector(".crm-add-wrap") || side.querySelector(".side-brand");
      anchor.insertAdjacentElement("afterend", n);
    }
    n.innerHTML = `${ico("user-plus", 15)} <span class="side-label">${state.signupPending} tài khoản chờ duyệt</span>`;
    n.title = `${state.signupPending} tài khoản chờ duyệt`;
  }
  const origMeta = loadMeta;
  loadMeta = async function () {
    await origMeta.apply(this, arguments);
    hideAuthGate();
    await refreshPendingCount();
  };
  // init() gọi loadMeta trước khi tệp này tải: đợi state.me rồi lấy số chờ duyệt.
  let tries = 0;
  const waitMe = setInterval(() => {
    tries += 1;
    if (state.me) { clearInterval(waitMe); refreshPendingCount(); }
    else if (tries > 60) clearInterval(waitMe);
  }, 250);
  const origSide = buildSidebar;
  buildSidebar = function () {
    origSide.apply(this, arguments);
    paintSideNote();
  };

  /* ---------- Admin: mục Chờ duyệt ---------- */
  window.adminSignups = async function (box, filter) {
    const f = filter || state.signupFilter || "pending";
    state.signupFilter = f;
    const rows = (await api(`/api/signup-requests?status=${f}`)).data || [];
    if (f === "pending") { state.signupPending = rows.length; paintSideNote(); } else refreshPendingCount();
    box.innerHTML = `
      <div class="card">
        <div class="card-head"><h2>Tài khoản chờ duyệt</h2>
          <div class="seg-mini" role="tablist">${[["pending", "Chờ duyệt"], ["rejected", "Đã từ chối"]].map(([k, l]) => `<button type="button" class="subtab ${k === f ? "active" : ""}" data-sgf="${k}">${l}</button>`).join("")}</div></div>
        <p class="small muted" style="margin-top:0">Nhân viên tự đăng ký bằng email bất kỳ (đăng nhập bằng mã OTP). Chọn vai trò thật khi duyệt; từ chối cần lý do và vẫn giữ lại để duyệt sau nếu cần. Mọi thao tác ghi vào nhật ký.</p>
        ${rows.length ? `<div class="sg-list">${rows.map((u) => `
          <div class="sg-item" data-sg="${esc(u.id)}">
            <div class="sg-main"><strong>${esc(u.name)}</strong> ${f === "rejected" ? chip("Đã từ chối", "danger") : chip("Chờ duyệt", "warn")}
              <div class="small">${esc(u.email)} · ${esc(u.phone || "—")}</div>
              <div class="small muted">Xin vai trò: <strong>${esc(ROLE_VI[u.requested_role] || u.requested_role || "—")}</strong> · gửi ${u.signup_at ? esc(dt(u.signup_at)) : "—"}${Number(u.signup_attempts) > 1 ? ` · sửa ${u.signup_attempts - 1} lần` : ""}</div>
              ${u.signup_note ? `<div class="small sg-note">“${esc(u.signup_note)}”</div>` : ""}
              ${f === "rejected" ? `<div class="small muted">Lý do: ${esc(u.review_reason || "—")} · ${esc(u.reviewed_by_name || "")} ${u.reviewed_at ? esc(dt(u.reviewed_at)) : ""}</div>` : ""}
            </div>
            <div class="sg-actions"><button class="primary small" type="button" data-sgok="${esc(u.id)}">${f === "rejected" ? "Duyệt lại" : "Duyệt"}</button>${f === "pending" ? `<button class="secondary small" type="button" data-sgno="${esc(u.id)}">Từ chối</button>` : ""}</div>
          </div>`).join("")}</div>` : `<p class="empty">${f === "pending" ? "Không có tài khoản nào đang chờ duyệt." : "Chưa từ chối yêu cầu nào."}</p>`}
      </div>`;
    box.querySelectorAll("[data-sgf]").forEach((b) => b.addEventListener("click", () => adminSignups(box, b.dataset.sgf).catch(showError)));
    box.querySelectorAll("[data-sgok]").forEach((b) => b.addEventListener("click", () => openApprove(rows.find((u) => u.id === b.dataset.sgok), box)));
    box.querySelectorAll("[data-sgno]").forEach((b) => b.addEventListener("click", () => openReject(rows.find((u) => u.id === b.dataset.sgno), box)));
  };

  function openApprove(u, box) {
    const req = u.requested_role || "sales";
    const roles = [["sales", "Sales"], ["document_staff", "Giấy tờ (Hồ sơ)"], ["operation", "Operation"], ["viewer", "Viewer (chỉ xem)"]].concat(isAdmin() ? [["admin", "Admin"]] : []);
    openModal(`Duyệt tài khoản · ${u.name}`, `
      <form id="fSgOk" class="form-grid">
        <div class="full sg-who"><strong>${esc(u.name)}</strong><br><span class="small">${esc(u.email)} · ${esc(u.phone || "")}</span><br><span class="small muted">Xin vai trò: ${esc(ROLE_VI[req] || req)}</span></div>
        <fieldset class="full ag-roles sg-roles"><legend>Vai trò cấp *</legend>
          ${roles.map(([k, l]) => `<label class="ag-role"><input type="radio" name="role" value="${k}" ${k === req ? "checked" : ""} /><span><strong>${esc(l)}</strong>${k === req ? '<span>Đúng vai trò nhân viên xin</span>' : ""}</span></label>`).join("")}
        </fieldset>
        <label class="full check"><input type="checkbox" name="is_accountant" /> Kiêm kế toán (xem toàn bộ HH/CK, CK phòng khám)</label>
        <p class="full small muted" style="margin:0">Có thể đổi vai trò sau ở mục Người dùng. Quyền chi tiết theo Ma trận phân quyền.</p>
        <div class="full row-actions"><button class="primary" type="submit">Duyệt và cấp quyền</button></div>
      </form>`);
    $("fSgOk").addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target;
      const role = (f.querySelector("[name=role]:checked") || {}).value;
      if (!role) { modalError(new Error("Chọn vai trò")); return; }
      if (role === "admin" && !confirm(`Cấp quyền Admin cho ${u.email}?`)) return;
      try {
        await post(`/api/signup-requests/${u.id}/approve`, { role, is_accountant: f.is_accountant.checked });
        closeModal(); toast(`Đã duyệt ${u.name}: ${ROLE_VI[role] || role}`);
        adminSignups(box).catch(showError);
      } catch (err) { modalError(err); }
    });
  }

  function openReject(u, box) {
    openModal(`Từ chối đăng ký · ${u.name}`, `
      <form id="fSgNo" class="form-grid">
        <div class="full sg-who"><strong>${esc(u.name)}</strong><br><span class="small">${esc(u.email)}</span></div>
        <label class="full">Lý do *<textarea name="reason" rows="3" required placeholder="Ví dụ: không phải nhân viên Petvisa"></textarea></label>
        <p class="full small muted" style="margin:0">Tài khoản không bị xóa: chuyển sang Đã từ chối, có thể duyệt lại sau.</p>
        <div class="full row-actions"><button class="primary" type="submit">Từ chối</button></div>
      </form>`);
    $("fSgNo").addEventListener("submit", async (e) => {
      e.preventDefault();
      const reason = e.target.reason.value.trim();
      if (reason.length < 3) { modalError(new Error("Nhập lý do từ chối")); return; }
      try {
        await post(`/api/signup-requests/${u.id}/reject`, { reason });
        closeModal(); toast(`Đã từ chối ${u.name}`);
        adminSignups(box).catch(showError);
      } catch (err) { modalError(err); }
    });
  }
})();
