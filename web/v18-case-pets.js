/* Petvisa CRM v1.18 · Ca 1 hoặc 2 bé: tab theo bé (thông tin, PETC/AVIH, giấy tờ, chi phí phụ),
   báo giá / cọc / phụ trách / trạng thái / ngày bay nằm ngoài tab. Cảnh báo nếu cả 2 bé chọn PETC. */
const PVCP_MODE = { tbd: "Chưa chốt", petc: "Cabin (PETC)", avih: "Ký gửi (AVIH)", cargo: "Cargo" };
const PVCP_PAY = { unpaid: "Chưa trả", partial: "Đã cọc / trả một phần", paid: "Đã trả đủ" };
const PVCP_PAY_CLS = { unpaid: "danger", partial: "warn", paid: "ok" };

function pvcpPets(c) { return (c && Array.isArray(c.case_pets)) ? c.case_pets : []; }
function pvcpCanEdit(c) { return Boolean(c && c.can_edit_pets); }
function pvcpReopen(id, petId) {
  if (petId) state.casePetTab = petId;
  return openCase(id);
}
function pvcpRole(p) { return p.role === "secondary" ? "Bé" : "Bé chính"; }
function pvcpAge(dob) {
  if (!dob || typeof d !== "function") return "";
  const s = String(dob).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return d(dob);
  const [y, m, day] = s.split("-").map(Number);
  const now = new Date();
  let months = (now.getFullYear() - y) * 12 + (now.getMonth() + 1 - m);
  if (now.getDate() < day) months--;
  if (months < 0) return d(s);
  if (months < 12) return `${d(s)} · ${months} tháng`;
  const years = Math.floor(months / 12);
  const rem = months % 12;
  return `${d(s)} · ${years} tuổi${rem ? ` ${rem} tháng` : ""}`;
}

function pvcpInfoHtml(c, p) {
  const w = p.weight_kg != null && Number(p.weight_kg) > 0 ? `${p.weight_kg} kg` : "Chưa có cân nặng";
  return `<div class="kv pvcp-info">
    <span class="k">Tên bé</span><span><a href="#" data-pet="${esc(p.pet_id)}"><strong>${esc(p.name)}</strong></a> · ${esc(pvcpRole(p))}</span>
    <span class="k">Loài / giống</span><span>${esc((L.species && L.species[p.species]) || p.species || "—")}${p.breed ? " · " + esc(p.breed) : ""}</span>
    <span class="k">Giới tính</span><span>${esc((L.sex && L.sex[p.sex]) || "—")}</span>
    <span class="k">Ngày sinh</span><span>${p.date_of_birth ? esc(pvcpAge(p.date_of_birth)) : "—"}</span>
    <span class="k">Màu</span><span>${esc(p.color || "—")}</span>
    <span class="k">Mã bé</span><span>${p.microchip_number ? `${esc(p.microchip_number)} <span class="small muted">(chip)</span>` : p.pet_code ? `${esc(p.pet_code)} <span class="small muted">(mã tạm, chưa có chip)</span>` : "—"}</span>
    <span class="k">Cân nặng</span><span>${esc(w)}</span>
  </div>`;
}

function pvcpModeHtml(c, p) {
  const can = pvcpCanEdit(c) && !c.archived_at && !c.is_cancelled && c.stage !== "complete";
  const opts = Object.entries(PVCP_MODE).map(([k, v]) => `<option value="${k}" ${p.travel_mode === k ? "selected" : ""}>${esc(v)}</option>`).join("");
  return `<div class="pvcp-mode">
    <label>Loại vận chuyển${can
      ? `<select data-pvcp-mode="${esc(p.id)}">${opts}</select>`
      : `<div class="value" style="margin-top:4px">${chip(PVCP_MODE[p.travel_mode] || p.travel_mode, p.travel_mode === "petc" ? "info" : "")}</div>`}</label>
    ${can && p.role === "secondary" ? `<button type="button" class="ghost small" data-pvcp-remove="${esc(p.id)}">Bỏ bé khỏi ca</button>` : ""}
  </div>`;
}

function pvcpCostStatus(k) { return PVCP_PAY[k.pay_status] || k.pay_status; }

function pvcpCostCard(c, p, k) {
  const canEdit = typeof canMoneyEdit === "function" ? canMoneyEdit() : can("money.edit");
  const pays = (k.payments || []).map((pay) => `<li>
      <span>${d(pay.paid_date)} · ${money(pay.amount_vnd, "VND")}${pay.note ? ` · ${esc(pay.note)}` : ""}${pay.created_by_name ? ` <span class="muted">· ${esc(pay.created_by_name)}</span>` : ""}</span>
      ${canEdit ? `<button type="button" class="ghost small" data-pxp-del="${esc(pay.id)}" data-cost="${esc(k.id)}">Bỏ lần trả</button>` : ""}
    </li>`).join("");
  const remain = Number(k.remaining_vnd || 0);
  const payForm = canEdit && remain > 0 ? `<form class="form-grid pvcp-payform" data-pxp-form="${esc(k.id)}">
      <label>Trả thêm (VND)<input name="amount_vnd" type="number" min="1" max="${remain}" required placeholder="Số còn lại ${money(remain, "VND")}" /></label>
      <label>Ngày trả<input name="paid_date" type="date" /></label>
      <label class="full">Ghi chú<input name="note" maxlength="300" placeholder="Cọc một phần, trả sau..." /></label>
      <div class="full row-actions"><button class="primary small" type="submit">Ghi nhận thanh toán</button></div>
    </form>` : "";
  return `<div class="pvcp-cost" data-pxc="${esc(k.id)}">
    <div class="pvcp-cost-head">
      <div><strong>${esc(k.label)}</strong> ${chip(pvcpCostStatus(k), PVCP_PAY_CLS[k.pay_status] || "")}
        ${k.due_date ? `<div class="small muted">Hạn ${d(k.due_date)}</div>` : ""}
        ${k.note ? `<div class="small muted">${esc(k.note)}</div>` : ""}</div>
      <div class="pvcp-cost-amt">
        <div>${money(k.amount_vnd, "VND")}</div>
        <div class="small muted">Đã trả ${money(k.paid_vnd, "VND")} · còn ${money(remain, "VND")}</div>
        ${canEdit ? `<div class="row-actions"><button type="button" class="ghost small" data-pxc-edit="${esc(k.id)}">Sửa</button><button type="button" class="ghost small" data-pxc-del="${esc(k.id)}">Xóa</button></div>` : ""}
      </div>
    </div>
    ${pays ? `<ul class="pvcp-pays">${pays}</ul>` : ""}
    ${payForm}
  </div>`;
}

function pvcpCostsHtml(c, p, pack) {
  if (typeof canMoney === "function" ? !canMoney() : !can("money.view")) return "";
  const canEdit = typeof canMoneyEdit === "function" ? canMoneyEdit() : can("money.edit");
  const costs = ((pack && pack.costs) || []).filter((k) => k.pet_id === p.pet_id);
  const tot = (pack && pack.totals && pack.totals[p.pet_id]) || { total: 0, paid: 0, remaining: 0, count: 0 };
  const add = canEdit ? `<form class="form-grid pvcp-addform" data-pxc-add="${esc(p.pet_id)}">
      <label class="full">Tên chi phí phụ<input name="label" required maxlength="160" placeholder="Ví dụ: vệ sinh lồng, cắt móng" /></label>
      <label>Số tiền (VND)<input name="amount_vnd" type="number" min="0" required /></label>
      <label>Hạn<input name="due_date" type="date" /></label>
      <label>Đã trả trước (VND)<input name="first_payment_vnd" type="number" min="0" placeholder="Để trống nếu trả sau" /></label>
      <label>Ngày đã trả<input name="first_payment_date" type="date" /></label>
      <label class="full">Ghi chú<input name="note" maxlength="500" /></label>
      <div class="full row-actions"><button class="primary small" type="submit">Thêm chi phí phụ</button></div>
    </form>` : "";
  return `<div class="pvcp-costs" data-pvcp-costs="${esc(p.pet_id)}">
    <h3>Chi phí phụ của bé <span class="small muted">${tot.count ? `${tot.count} khoản · tổng ${money(tot.total, "VND")} · còn ${money(tot.remaining, "VND")}` : "chưa có khoản"}</span></h3>
    <p class="small muted pvcp-sum">Chi phí phụ của từng bé, khác với thu chi chung của ca. Có thể cọc một phần hoặc trả sau.</p>
    ${costs.length ? costs.map((k) => pvcpCostCard(c, p, k)).join("") : `<p class="empty">Chưa có chi phí phụ cho bé này.</p>`}
    ${add}
  </div>`;
}

function pvcpWarnHtml(w) {
  if (!w) return "";
  return `<div class="pvcp-warn" role="status"><strong>Cảnh báo.</strong> ${esc(w.text)}
    <div class="pvcp-suggest">${esc(w.suggestion)}</div></div>`;
}

function pvcpTabsHtml(c, pack) {
  const pets = pvcpPets(c);
  const cur = state.casePetTab && pets.some((p) => p.pet_id === state.casePetTab) ? state.casePetTab : (pets[0] && pets[0].pet_id);
  /* v1.52: 1 ca nhiều bé (tối đa theo máy chủ, mặc định 9) */
  const canAdd = pvcpCanEdit(c) && pets.length < Number(c.case_pets_max || 9) && !c.archived_at && !c.is_cancelled && c.stage !== "complete";
  const tabs = pets.map((p) => `<button type="button" role="tab" data-pvcp-tab="${esc(p.pet_id)}" aria-selected="${p.pet_id === cur ? "true" : "false"}">${esc(pvcpRole(p))} · ${esc(p.name)}</button>`).join("") + (canAdd ? `<button type="button" class="pv-case-plus pvcp-add-btn" title="Thêm bé vào ca" aria-label="Thêm bé vào ca">+</button>` : "");
  const panes = pets.map((p) => `<div class="pvcp-pane${p.pet_id === cur ? " active" : ""}" data-pet="${esc(p.pet_id)}" role="tabpanel">
      ${pvcpInfoHtml(c, p)}
      ${pvcpModeHtml(c, p)}
      ${typeof checklistBlock === "function" ? checklistBlock(c, { petId: p.pet_id }) : ""}
      ${pvcpCostsHtml(c, p, pack)}
    </div>`).join("");
  return `<div class="pvcp-wrap" id="caseChecklist">
    ${pvcpWarnHtml(c.pet_warning)}
    <div class="pvcp-tabs" role="tablist">${tabs}</div>
    ${panes}
  </div>`;
}

function pvcpPlaceWrap(body, html) {
  body.querySelectorAll(".pvcp-wrap").forEach((n) => n.remove());
  const box = document.createElement("div");
  box.innerHTML = html;
  const wrap = box.firstElementChild;
  const moneyH = [...body.querySelectorAll("h3")].find((n) => /Báo giá và thanh toán/.test(n.textContent || ""));
  let anchor = moneyH || body.querySelector(".kv");
  if (moneyH) {
    let n = moneyH.nextElementSibling, last = moneyH;
    while (n && n.tagName !== "H3") { last = n; n = n.nextElementSibling; }
    anchor = last;
  }
  if (anchor && anchor.parentNode) anchor.after(wrap);
  else body.insertBefore(wrap, body.firstChild);
  return wrap;
}

function pvcpTuneHeader(c, body) {
  const pets = pvcpPets(c);
  const names = pets.map((p) => p.name).filter(Boolean);
  const title = $("drawerTitle");
  if (title && names.length) title.textContent = `${c.case_number} · ${names.join(" và ")}`;
  const who = body.querySelector("#pvCaseSum .pv-case-who") || body.querySelector("p a[data-pet]") && body.querySelector("p a[data-pet]").closest("p");
  if (who && names.length > 1) {
    const have = [...who.querySelectorAll("a[data-pet]")];
    if (have.length !== pets.length) {
      const links = pets.map((x) => `<a href="#" data-pet="${esc(x.pet_id)}">${esc(pvbe(x.name))}</a>`).join('<span class="pv-case-dot"> và </span>');
      const first = who.querySelector("a[data-pet]");
      if (first) {
        have.forEach((a) => a.remove());
        const dot = who.querySelector(".pv-case-dot");
        if (dot) dot.insertAdjacentHTML("afterend", links);
        else first.insertAdjacentHTML("beforebegin", links);
      }
    }
  }
  [...body.querySelectorAll(".kv .k")].forEach((k) => {
    if (k.textContent.trim() !== "Ngày bay") return;
    if (k.closest(".pvcp-pane")) return;
    const v = k.nextElementSibling;
    if (v) v.innerHTML = c.travel_date && typeof d === "function" ? d(c.travel_date) : "—";
  });
}

function pvcpShowTab(wrap, petId) {
  state.casePetTab = petId;
  wrap.querySelectorAll("[role=tab]").forEach((b) => b.setAttribute("aria-selected", b.dataset.pvcpTab === petId ? "true" : "false"));
  wrap.querySelectorAll(".pvcp-pane").forEach((n) => n.classList.toggle("active", n.dataset.pet === petId));
}

function pvcpFormData(form) {
  const o = {};
  new FormData(form).forEach((v, k) => { o[k] = typeof v === "string" ? v.trim() : v; });
  return o;
}

function pvcpBind(c, wrap, pack) {
  const reopen = () => pvcpReopen(c.id, state.casePetTab);
  wrap.querySelectorAll("[role=tab]").forEach((b) => b.addEventListener("click", () => pvcpShowTab(wrap, b.dataset.pvcpTab)));
  const body = $("drawerBody");
  const addBtns = [...wrap.querySelectorAll(".pvcp-add-btn, #pvcpAdd")];
  if (body) body.querySelectorAll(".pvcp-add-btn, #pvcpAdd").forEach((b) => { if (!addBtns.includes(b)) addBtns.push(b); });
  addBtns.forEach((add) => {
    if (add._pvcpAdd) return;
    add._pvcpAdd = true;
    add.addEventListener("click", () => pvcpOpenAdd(c));
  });
  wrap.querySelectorAll("[data-pvcp-mode]").forEach((sel) => sel.addEventListener("change", async () => {
    const prev = sel.dataset.prev || sel.value;
    sel.disabled = true;
    try {
      const r = await patch(`/api/cases/${c.id}/pets/${sel.dataset.pvcpMode}`, { travel_mode: sel.value });
      if (r.data) {
        c.pet_warning = r.data.warning;
        if (r.data.pets) c.case_pets = r.data.pets;
      }
      toast("Đã đổi loại vận chuyển");
      reopen();
    } catch (err) { sel.value = (c.case_pets.find((p) => p.id === sel.dataset.pvcpMode) || {}).travel_mode || prev; toast(err.message); }
    finally { sel.disabled = false; }
  }));
  wrap.querySelectorAll("[data-pvcp-remove]").forEach((b) => b.addEventListener("click", () => {
    const p = pvcpPets(c).find((x) => x.id === b.dataset.pvcpRemove);
    openModal(`Bỏ ${esc(pvbe(p ? p.name : ""))}`, `<form id="fPvcpRm" class="form-grid">
      <p class="full">${esc(pvBe(p ? p.name : ""))} sẽ được bỏ khỏi ca (không xóa hồ sơ bé). Giấy tờ của bé được ẩn và giữ trạng thái cũ. Cần xóa hết chi phí phụ của bé trước.</p>
      <label class="full">Lý do (không bắt buộc)<input name="reason" maxlength="300" /></label>
      <div class="full row-actions"><button class="primary" type="submit">Lưu</button></div></form>`);
    $("fPvcpRm").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await post(`/api/cases/${c.id}/pets/${b.dataset.pvcpRemove}/remove`, { reason: e.target.reason.value || null });
        closeModal(); toast("Đã bỏ bé phụ khỏi ca");
        state.casePetTab = c.pet_id;
        openCase(c.id).catch(showError);
      } catch (err) { modalError(err); }
    });
  }));
  wrap.querySelectorAll("[data-pxc-add]").forEach((f) => f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const body = pvcpFormData(f);
    body.pet_id = f.dataset.pxcAdd;
    if (!body.first_payment_vnd) delete body.first_payment_vnd;
    try { await post(`/api/cases/${c.id}/extra-costs`, body); toast("Đã thêm chi phí phụ"); reopen(); }
    catch (err) { toast(err.message); }
  }));
  wrap.querySelectorAll("[data-pxc-edit]").forEach((b) => b.addEventListener("click", () => {
    const k = ((pack && pack.costs) || []).find((x) => x.id === b.dataset.pxcEdit);
    if (!k) return;
    openModal(`Sửa chi phí phụ`, `<form id="fPxEd" class="form-grid">
      <label class="full">Tên chi phí<input name="label" required maxlength="160" value="${esc(k.label)}" /></label>
      <label>Số tiền (VND)<input name="amount_vnd" type="number" min="${Number(k.paid_vnd || 0)}" required value="${esc(k.amount_vnd)}" /></label>
      <label>Hạn<input name="due_date" type="date" value="${esc(k.due_date || "")}" /></label>
      <label class="full">Ghi chú<input name="note" maxlength="500" value="${esc(k.note || "")}" /></label>
      <div class="full row-actions"><button class="primary" type="submit">Lưu</button></div></form>`);
    $("fPxEd").addEventListener("submit", async (e) => {
      e.preventDefault();
      try { await patch(`/api/cases/${c.id}/extra-costs/${k.id}`, pvcpFormData(e.target)); closeModal(); toast("Đã sửa chi phí phụ"); reopen(); }
      catch (err) { modalError(err); }
    });
  }));
  wrap.querySelectorAll("[data-pxc-del]").forEach((b) => b.addEventListener("click", () => {
    const k = ((pack && pack.costs) || []).find((x) => x.id === b.dataset.pxcDel);
    openModal(`Xóa chi phí phụ`, `<form id="fPxDel" class="form-grid">
      <p class="full">Ẩn khoản "${esc(k ? k.label : "")}" (giữ dữ liệu để đối chiếu, không xóa hẳn).</p>
      <label class="full">Lý do (không bắt buộc)<input name="reason" maxlength="300" /></label>
      <div class="full row-actions"><button class="primary" type="submit">Lưu</button></div></form>`);
    $("fPxDel").addEventListener("submit", async (e) => {
      e.preventDefault();
      try { await post(`/api/cases/${c.id}/extra-costs/${b.dataset.pxcDel}/delete`, { reason: e.target.reason.value || null }); closeModal(); toast("Đã xóa chi phí phụ"); reopen(); }
      catch (err) { modalError(err); }
    });
  }));
  wrap.querySelectorAll("[data-pxp-form]").forEach((f) => f.addEventListener("submit", async (e) => {
    e.preventDefault();
    try { await post(`/api/cases/${c.id}/extra-costs/${f.dataset.pxpForm}/payments`, pvcpFormData(f)); toast("Đã ghi nhận thanh toán"); reopen(); }
    catch (err) { toast(err.message); }
  }));
  wrap.querySelectorAll("[data-pxp-del]").forEach((b) => b.addEventListener("click", async () => {
    if (!(await pvConfirm("Bỏ lần trả này? Số còn lại sẽ được cộng lại."))) return;
    try { await post(`/api/cases/${c.id}/extra-costs/${b.dataset.cost}/payments/${b.dataset.pxpDel}/delete`, {}); toast("Đã bỏ lần trả"); reopen(); }
    catch (err) { toast(err.message); }
  }));
  if (typeof bindChecklistBlock === "function") bindChecklistBlock(c, wrap, reopen);
  wrap.querySelectorAll("a[data-pet]").forEach((a) => a.addEventListener("click", (e) => {
    e.preventDefault();
    if (typeof openPet === "function") openPet(a.dataset.pet).catch(showError);
  }));
}

async function pvcpOpenAdd(c, after) {
  let pets = [];
  try {
    const r = await api(`/api/customers/${c.customer_id}`);
    const have = new Set(pvcpPets(c).map((p) => p.pet_id));
    pets = ((r.data && r.data.pets) || []).filter((p) => !have.has(p.id));
  } catch (err) { toast(err.message); return; }
  const exist = pets.length
    ? `<label class="full">Bé có sẵn của ba mẹ<select name="pet_id"><option value="">— Tạo bé mới —</option>${pets.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}${L.species && L.species[p.species] ? " · " + esc(L.species[p.species]) : ""}${p.microchip_number ? " · chip " + esc(p.microchip_number) : ""}</option>`).join("")}</select></label>`
    : `<p class="full small muted">Ba mẹ chưa có bé khác. Tạo bé mới bên dưới.</p>`;
  openModal("Thêm bé vào ca", `<form id="fPvcpAdd" class="form-grid">
      ${exist}
      <div id="pvcpNew" class="full form-grid" style="display:contents">
        <label>Tên bé<input name="name" maxlength="80" placeholder="Tên bé" /></label>
        <label>Loài<select name="species">${opt(L.species, "dog")}</select></label>
        <label>Giống<input name="breed" maxlength="80" /></label>
        <label>Cân nặng (kg)<input name="weight_kg" type="number" min="0" max="150" step="0.1" /></label>
      </div>
      <label>Loại vận chuyển<select name="travel_mode">${opt(PVCP_MODE, "tbd")}</select></label>
      <p class="small muted full">Một ca có thể có nhiều bé, cả chuyến dùng 1 báo giá. Giấy tờ của bé được tạo theo điểm đến và loại vận chuyển. Mã ca tự đổi số bé và loài.</p>
      <div class="full row-actions"><button class="primary" type="submit">Lưu</button></div></form>`);
  const form = $("fPvcpAdd");
  const toggle = () => {
    const useExist = form.pet_id && form.pet_id.value;
    form.querySelectorAll("#pvcpNew input, #pvcpNew select").forEach((el) => { el.disabled = Boolean(useExist); });
    if (form.name) form.name.required = !useExist;
  };
  if (form.pet_id) form.pet_id.addEventListener("change", toggle);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const body = pvcpFormData(form);
    if (body.pet_id) {
      delete body.name; delete body.species; delete body.breed; delete body.weight_kg;
    } else {
      delete body.pet_id;
      if (!body.name) { modalError(new Error("Nhập tên bé")); return; }
    }
    if (!body.weight_kg) delete body.weight_kg;
    try {
      const r = await post(`/api/cases/${c.id}/pets`, body);
      closeModal();
      toast(r.data && r.data.case_number ? `Đã thêm bé vào ca · mã mới ${r.data.case_number}` : "Đã thêm bé vào ca");
      const sec = r.data && r.data.pets ? r.data.pets.filter((p) => p.role === "secondary") : [];
      const added = sec.length ? sec[sec.length - 1] : null;
      state.casePetTab = added ? added.pet_id : state.casePetTab;
      if (typeof after === "function") after(r); else openCase(c.id).catch(showError);
    } catch (err) { modalError(err); }
  });
}

async function pvcpEnhance(c) {
  const body = $("drawerBody");
  if (!body || !c || isPartner() || !pvcpPets(c).length) return;
  pvcpTuneHeader(c, body);
  let pack = c.pet_extra_costs || null;
  if (!pack && (typeof canMoney === "function" ? canMoney() : can("money.view"))) {
    try {
      const r = await api(`/api/cases/${c.id}/extra-costs`);
      pack = r.data;
      c.pet_extra_costs = pack;
    } catch { pack = { costs: [], totals: {}, total: { total: 0, paid: 0, remaining: 0, count: 0 } }; }
  }
  const wrap = pvcpPlaceWrap(body, pvcpTabsHtml(c, pack));
  pvcpBind(c, wrap, pack);
}

(function hookCasePets() {
  const orig = window.openCase;
  if (typeof orig !== "function" || orig._pvcp) return;
  const w = async function (id) {
    const r = await orig.apply(this, arguments);
    try { if (state.currentCase && state.currentCase.id === id) await pvcpEnhance(state.currentCase); }
    catch (err) { console.warn("pvcp", err); }
    return r;
  };
  Object.keys(orig).forEach((k) => { w[k] = orig[k]; });
  w._pvcp = true;
  window.openCase = w;
})();
