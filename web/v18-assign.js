/* Petvisa CRM v1.17 · Người phụ trách: ô "Phụ trách" ở đầu chi tiết ca / khách, chọn trong form mở ca / thêm khách,
   "Gán phụ trách" khi Chọn nhiều. Quyền kiểm ở máy chủ: Admin mọi mục; Sales mục mình phụ trách hoặc chưa giao. */
const PVA_ROLE_FIRST = { sales: ["sales", "admin"], document_staff: ["document_staff"], operation: ["operation"] };
const PVA_ROLE_ORDER = ["sales", "admin", "document_staff", "operation", "accountant"];

function pvAssignable() {
  return (state.staff || []).filter((u) => (u.base_role || u.role) !== "viewer");
}
function pvMeId() { return state.me && state.me.id; }
function pvIsAdmin() { return role() === "admin"; }
function pvCanAssignAny() { return !isPartner() && ["admin", "sales"].includes(role()); }
function pvCanAssignCase(c) {
  if (!c || c.archived_at || isPartner()) return false;
  if (pvIsAdmin()) return true;
  const me = pvMeId();
  if (role() === "document_staff") return c.primary_owner_id === me;
  if (role() !== "sales") return false;
  return [c.owner_sales_id, c.owner_document_id, c.owner_operation_id, c.primary_owner_id].includes(me) || !c.owner_sales_id;
}
function pvCanClaimCase(c) {
  if (!c || c.archived_at || Number(c.is_cancelled) || isPartner()) return false;
  /* Chỉ hiện Nhận ca khi ca thật sự chưa có người phụ trách. */
  if (c.primary_owner_id || c.owner_sales_id || c.owner_document_id || c.owner_operation_id) return false;
  return ["admin", "sales", "document_staff"].includes(role());
}
/* v1.61: Admin không "nhận ca" cho mình mà "giao ca" cho nhân viên; người khác vẫn tự nhận ca */
function pvClaimLabel() { return pvIsAdmin() ? "Giao ca" : "Nhận ca"; }
/** Giao khách (lead chưa có ca) cho nhân viên: đặt nhân viên phụ trách khách. */
function pvGiveCustomer(id) {
  return pvGivePick("Giao khách cho nhân viên", async (uid) => {
    const r = await post("/api/customers/bulk-assign", { ids: [id], owner_user_id: uid });
    if (r.data && r.data.skipped && r.data.skipped.length) throw new Error(r.data.skipped[0].error || "Không giao được");
    return r;
  });
}
function pvGivePick(title, doAssign) {
  return new Promise((resolve) => {
    const staff = (state.staff || []).filter((u) => u.is_active !== 0 && (u.user_kind || "internal") === "internal" && u.role !== "viewer" && (u.signup_status || "approved") === "approved");
    const order = { sales: 0, document_staff: 1, operation: 2, admin: 3, accountant: 4 };
    staff.sort((a, b) => (order[a.role] ?? 9) - (order[b.role] ?? 9) || String(a.name).localeCompare(String(b.name), "vi"));
    openModal(title, `<p class="small muted">Chọn nhân viên. Người được giao nhận thông báo ngay.</p>
      <div class="pva-give">${staff.map((u) => `<button type="button" class="pva-give-btn" data-uid="${esc(u.id)}"><b>${esc(u.name)}</b><small>${esc(pvRoleName(u.role))}</small></button>`).join("") || `<p class="empty">Chưa có nhân viên.</p>`}</div>`);
    $("modalBody").querySelectorAll("[data-uid]").forEach((b) => b.addEventListener("click", async () => {
      b.disabled = true;
      try { const r = await doAssign(b.dataset.uid); closeModal(); toast(`Đã giao cho ${b.querySelector("b").textContent}`); resolve(r); }
      catch (err) { b.disabled = false; modalError(err); }
    }));
  });
}
function pvGiveCase(id) {
  return pvGivePick("Giao ca cho nhân viên", (uid) => patch(`/api/cases/${id}/primary-owner`, { user_id: uid }));
}
async function pvClaimCase(id) {
  if (pvIsAdmin()) return pvGiveCase(id);
  const r = await post(`/api/cases/${id}/claim`);
  toast(r.data && r.data.already ? "Bạn đã là phụ trách chính của ca này" : "Đã nhận ca");
  return r;
}
function pvCanAssignCustomer(c) {
  if (!c || c.archived_at || isPartner()) return false;
  if (pvIsAdmin()) return true;
  return role() === "sales" && (!c.owner_user_id || c.owner_user_id === pvMeId());
}
function pvUserLabel(u) { return `${u.name}${u.email ? " · " + u.email : ""}`; }
function pvRoleName(r) { return (L.role && L.role[r]) || r; }

/** Ô chọn người phụ trách, nhóm theo vai trò (vai trò hợp nhất lên đầu). kind: sales | document_staff | operation. */
function pvOwnerOptions(kind, sel, opts) {
  const o = opts || {};
  const list = pvAssignable();
  const first = PVA_ROLE_FIRST[kind] || [];
  const order = [...first, ...PVA_ROLE_ORDER.filter((r) => !first.includes(r))];
  const roleOf = (u) => (u.role === "accountant" ? "accountant" : u.base_role || u.role);
  const groups = order.map((r) => {
    const us = list.filter((u) => roleOf(u) === r);
    if (!us.length) return "";
    return `<optgroup label="${esc(pvRoleName(r))}">${us.map((u) => `<option value="${esc(u.id)}" ${u.id === sel ? "selected" : ""}>${esc(pvUserLabel(u))}</option>`).join("")}</optgroup>`;
  }).join("");
  const keep = o.keep ? `<option value="__keep" selected>Giữ nguyên</option>` : "";
  const none = o.noBlank ? "" : `<option value="" ${!sel && !o.keep ? "selected" : ""}>Chưa giao</option>`;
  return keep + none + groups;
}
function pvOwnerField(name, label, kind, opts) {
  const o = opts || {};
  const me = pvMeId();
  const meOk = pvAssignable().some((u) => u.id === me);
  const def = "def" in o ? o.def : meOk ? me : "";
  // Người không phải Admin luôn có người phụ trách (mặc định chính mình) cho ô Sales.
  const noBlank = kind === "sales" && !pvIsAdmin() && meOk;
  return `<label class="pva-field ${o.full ? "full" : ""}">${esc(label)}<select name="${esc(name)}">${pvOwnerOptions(kind, def, { noBlank })}</select></label>`;
}

function pvPerson(id, name) {
  return id ? `<b>${esc(name || "—")}</b>` : `<span class="pva-none">Chưa giao</span>`;
}

/* ---------- chi tiết ca ---------- */
function pvRenderCaseOwners(c) {
  const body = $("drawerBody");
  if (!body || !c || isPartner()) return;
  body.querySelectorAll(".pva-box").forEach((n) => n.remove());
  const box = document.createElement("div");
  box.className = "pva-box";
  box.id = "pvaCase";
  const can = pvCanAssignCase(c);
  const claim = typeof pvCanClaimCase === "function" && pvCanClaimCase(c);
  const prim = c.primary_owner_id
    ? pvPerson(c.primary_owner_id, c.primary_owner_name)
    : `<span class="pva-none">Chưa nhận</span>`;
  box.innerHTML = `<div class="pva-head">${ico("user", 15)} <strong>Phụ trách</strong>
      <span class="pva-head-acts">${claim ? `<button type="button" class="primary small" id="pvaCaseClaim">${pvClaimLabel()}</button>` : ""}${can ? `<button type="button" class="secondary small pva-edit" id="pvaCaseEdit">Đổi phụ trách</button>` : ""}</span></div>
    <div class="pva-people">
      <span class="pva-p pva-primary"><small>Phụ trách chính</small>${prim}</span>
      <span class="pva-p"><small>Sales</small>${pvPerson(c.owner_sales_id, c.owner_sales_name)}</span>
      <span class="pva-p"><small>Giấy tờ</small>${pvPerson(c.owner_document_id, c.owner_document_name)}</span>
      <span class="pva-p"><small>Vận hành</small>${pvPerson(c.owner_operation_id, c.owner_operation_name)}</span>
    </div>`;
  const anchor = body.querySelector(".pvn-box") || null;
  const arch = body.querySelector(".arch-banner");
  if (anchor) body.insertBefore(box, anchor);
  else if (arch) arch.after(box);
  else body.insertBefore(box, body.firstChild);
  const b = $("pvaCaseEdit");
  if (b) b.addEventListener("click", () => pvOpenCaseAssign(c));
  const cl = $("pvaCaseClaim");
  if (cl) cl.addEventListener("click", async () => { try { await pvClaimCase(c.id); openCase(c.id).catch(showError); refresh(); } catch (err) { toast(err.message || err); } });
}
function pvOpenCaseAssign(c) {
  const locked = Number(c.compensation_locked) === 1 && !pvIsAdmin();
  const primField = pvIsAdmin()
    ? `<label class="full">Phụ trách chính<select name="primary_owner_id">${pvOwnerOptions("sales", c.primary_owner_id || "")}</select></label>`
    : "";
  openModal(`Phụ trách · ${esc(c.case_number || "")}`, `<form id="fPvaCase" class="form-grid">
      ${primField}
      <label class="full">Sales phụ trách ca<select name="owner_sales_id" ${locked ? "disabled" : ""}>${pvOwnerOptions("sales", c.owner_sales_id || "")}</select></label>
      <label class="full">Phụ trách giấy tờ<select name="owner_document_id">${pvOwnerOptions("document_staff", c.owner_document_id || "")}</select></label>
      <label class="full">Vận hành<select name="owner_operation_id" ${locked ? "disabled" : ""}>${pvOwnerOptions("operation", c.owner_operation_id || "")}</select></label>
      ${locked ? `<p class="small muted full">Ca đã hoàn tất, Sales / Vận hành và nguồn chia HH đã khóa.</p>` : ""}
      <p class="small muted full">Người phụ trách chính và người được giao Sales, Giấy tờ, Vận hành đều thấy ca trong "Việc của tôi". Chỉ Admin đổi phụ trách chính. Thay đổi được ghi vào nhật ký.</p>
      <div class="full row-actions"><button class="primary" type="submit">Lưu</button></div></form>`);
  $("fPvaCase").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    const body = {};
    for (const k of ["owner_sales_id", "owner_document_id", "owner_operation_id"]) {
      const s = f.querySelector(`[name=${k}]`);
      if (s && !s.disabled) body[k] = s.value || null;
    }
    try {
      const prim = f.querySelector("[name=primary_owner_id]");
      if (prim && pvIsAdmin()) await patch(`/api/cases/${c.id}/primary-owner`, { user_id: prim.value || null });
      const r = Object.keys(body).length ? await patch(`/api/cases/${c.id}/assign`, body) : { changed: Boolean(prim) };
      closeModal();
      toast(r.changed ? "Đã giao phụ trách" : "Không có thay đổi");
      openCase(c.id).catch(showError);
      refresh();
    } catch (err) { modalError(err); }
  });
}

/* ---------- chi tiết khách ---------- */
function pvRenderCustomerOwner(c) {
  const body = $("drawerBody");
  if (!body || !c || isPartner()) return;
  body.querySelectorAll(".pva-box").forEach((n) => n.remove());
  const box = document.createElement("section");
  box.className = "pva-box pvc-sec";
  box.id = "pvaCust";
  const can = pvCanAssignCustomer(c);
  box.innerHTML = `<h3 class="pva-head pvc-sec-head">${ico("user", 15)} <span>Phụ trách</span>
      ${can ? `<button type="button" class="ghost small pva-edit" id="pvaCustEdit">Đổi phụ trách</button>` : ""}</h3>
    <div class="pva-people"><span class="pva-p"><small>Nhân viên</small>${pvPerson(c.owner_user_id, c.owner_name)}</span></div>`;
  const slot = body.querySelector("#pvcStaff");
  if (slot) { slot.innerHTML = ""; slot.appendChild(box); }
  else {
    const files = body.querySelector("#custFiles");
    if (files) body.insertBefore(box, files);
    else body.appendChild(box);
  }
  const b = $("pvaCustEdit");
  if (b) b.addEventListener("click", () => {
    openModal(`Phụ trách · ${esc(c.full_name || "")}`, `<form id="fPvaCust" class="form-grid">
        <label class="full">Nhân viên phụ trách khách<select name="owner_user_id">${pvOwnerOptions("sales", c.owner_user_id || "")}</select></label>
        <p class="small muted full">Ca của khách có người phụ trách riêng, đổi trong từng ca.</p>
        <div class="full row-actions"><button class="primary" type="submit">Lưu</button></div></form>`);
    $("fPvaCust").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const r = await patch(`/api/customers/${c.id}/assign`, { owner_user_id: e.target.owner_user_id.value || null });
        closeModal();
        toast(r.changed ? "Đã giao phụ trách" : "Không có thay đổi");
        openCustomer(c.id).catch(showError);
        refresh();
      } catch (err) { modalError(err); }
    });
  });
}

/* ---------- Chọn nhiều → Gán phụ trách ---------- */
function pvBulkAssign(kind, ids, done) {
  const isCase = kind === "case";
  openModal(`Gán phụ trách cho ${ids.length} ${isCase ? "ca" : "khách"}`, `<form id="fPvaBulk" class="form-grid">
      ${isCase
        ? `<label class="full">Sales phụ trách ca<select name="owner_sales_id">${pvOwnerOptions("sales", "", { keep: true })}</select></label>
           <label class="full">Phụ trách giấy tờ<select name="owner_document_id">${pvOwnerOptions("document_staff", "", { keep: true })}</select></label>`
        : `<label class="full">Nhân viên phụ trách khách<select name="owner_user_id">${pvOwnerOptions("sales", "", { keep: true })}</select></label>`}
      <p class="small muted full">${pvIsAdmin() ? "Áp dụng cho mọi mục đã chọn." : "Chỉ áp dụng cho mục bạn phụ trách hoặc chưa giao; mục khác sẽ được bỏ qua."} Thay đổi được ghi vào nhật ký.</p>
      <div class="full row-actions"><button class="primary" type="submit">Gán</button></div></form>`);
  $("fPvaBulk").addEventListener("submit", async (e) => {
    e.preventDefault();
    const body = { ids };
    e.target.querySelectorAll("select").forEach((s) => { if (s.value !== "__keep") body[s.name] = s.value || null; });
    if (Object.keys(body).length < 2) { modalError(new Error("Chọn người phụ trách (hoặc Chưa giao)")); return; }
    try {
      const r = await post(`/api/${isCase ? "cases" : "customers"}/bulk-assign`, body);
      const d = r.data || {};
      closeModal();
      const sk = (d.skipped || []).length;
      toast(`Đã gán ${d.updated || 0}${d.unchanged ? `, ${d.unchanged} không đổi` : ""}${sk ? `, bỏ qua ${sk} (không đủ quyền hoặc đã khóa)` : ""}`);
      if (done) done();
    } catch (err) { modalError(err); }
  });
}

(function hookAssign() {
  const origCase = window.openCase;
  if (typeof origCase === "function" && !origCase._pvAssign) {
    const w = async function (id) {
      const r = await origCase.apply(this, arguments);
      try { if (state.currentCase && state.currentCase.id === id) pvRenderCaseOwners(state.currentCase); } catch { /* không chặn mở ca */ }
      return r;
    };
    Object.keys(origCase).forEach((k) => { w[k] = origCase[k]; });
    w._pvAssign = true;
    window.openCase = w;
  }
  const origCu = window.openCustomer;
  if (typeof origCu === "function" && !origCu._pvAssign) {
    const w = async function (id) {
      const r = await origCu.apply(this, arguments);
      try { if (state.currentCustomer && state.currentCustomer.id === id) pvRenderCustomerOwner(state.currentCustomer); } catch { /* */ }
      return r;
    };
    Object.keys(origCu).forEach((k) => { w[k] = origCu[k]; });
    w._pvAssign = true;
    window.openCustomer = w;
  }
})();

window.pvCanClaimCase = pvCanClaimCase;
window.pvClaimCase = pvClaimCase;
window.pvClaimLabel = pvClaimLabel;
window.pvGiveCase = pvGiveCase;
window.pvGiveCustomer = pvGiveCustomer;
