/* Petvisa CRM v1.5: thu chi theo ca + đề nghị thanh toán, khảo sát sau chuyến bay,
   tìm nhanh toàn hệ thống, sao lưu hằng tuần. Dùng chung hàm của app.js và v14.js. */

const L15 = {
  cat: { clinic: "Phòng khám", titer: "Xét nghiệm titer", vet_authority: "Phí Chi cục thú y", owner_ticket: "Vé của ba mẹ", airline_pet: "Phí hãng cho bé", crate: "Lồng", transport: "Vận chuyển", other: "Khác" },
  costSt: { proposed: "Đề nghị", approved: "Đã duyệt", paid: "Đã chi", reimbursed: "Đã hoàn ứng", rejected: "Từ chối", cancelled: "Đã hủy" },
  costCls: { proposed: "warn", approved: "info", paid: "ok", reimbursed: "ok", rejected: "danger", cancelled: "grey" },
  paidBy: { company: "Công ty chi", staff_advance: "Nhân viên tạm ứng", customer_direct: "Ba mẹ tự trả" },
  reqSt: { submitted: "Chờ duyệt", approved: "Đã duyệt, chờ chi", paid: "Đã chi", rejected: "Từ chối", cancelled: "Đã hủy" },
  reqCls: { submitted: "warn", approved: "info", paid: "ok", rejected: "danger", cancelled: "grey" },
  reqKind: { payment: "Đề nghị thanh toán", reimbursement: "Đề nghị hoàn ứng" },
  srvSt: { pending: "Chưa gửi", sent: "Đã gửi, chờ phản hồi", responded: "Ba mẹ đã phản hồi", cancelled: "Đã hủy" },
  srvCls: { pending: "warn", sent: "info", responded: "ok", cancelled: "grey" },
  rvSt: { none: "Chưa có", claimed: "Chờ Admin xác minh", verified: "Đã xác minh", rejected: "Không xác minh được" },
  rvCls: { none: "grey", claimed: "warn", verified: "ok", rejected: "danger" },
  channel: { zalo: "Zalo", email: "Email", sms: "SMS", facebook: "Facebook", other: "Khác" },
  trigger: { complete: "Khi ca Hoàn tất", after_flight: "N ngày sau ngày bay", both: "Cái nào tới trước" },
  bkSt: { running: "Đang chạy", done: "Hoàn tất", failed: "Lỗi", deleted: "Đã xóa" },
  bkCls: { running: "info", done: "ok", failed: "danger", deleted: "grey" },
};
const pct = (v) => (v == null ? "—" : `${String(v).replace(".", ",")}%`);
const vnd = (v) => money(v == null ? 0 : v, "VND");

/** Mở PDF / ảnh trong tab mới để xem và in (tải qua fetch có header xác thực). */
async function openBlob15(path) {
  const w = window.open("", "_blank");
  try {
    const headers = new Headers();
    headers.set("X-Dev-Email", state.email);
    const res = await fetch(apiUrl(path), { headers, credentials: "include" });
    if (!res.ok) { let m = `Lỗi ${res.status}`; try { m = (await res.json()).error || m; } catch { /* */ } throw new Error(m); }
    const url = URL.createObjectURL(await res.blob());
    if (w) w.location.href = url; else window.open(url, "_blank");
  } catch (err) { if (w) w.close(); toast(err.message); }
}

/* ================================================================ Tìm nhanh */
let s15Timer = null;
let s15Seq = 0;
function initSearch15() {
  const inp = $("gSearch");
  const box = $("gResults");
  if (!inp || !box) return;
  const close = () => { box.classList.remove("open"); box.innerHTML = ""; };
  inp.addEventListener("input", () => {
    clearTimeout(s15Timer);
    const q = inp.value.trim();
    if (q.length < 2) { close(); return; }
    s15Timer = setTimeout(() => runSearch15(q), 220);
  });
  inp.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { inp.value = ""; close(); inp.blur(); }
    if (e.key === "ArrowDown") { const f = box.querySelector("[data-sr]"); if (f) { e.preventDefault(); f.focus(); } }
    if (e.key === "Enter") { const f = box.querySelector("[data-sr]"); if (f) { e.preventDefault(); f.click(); } }
  });
  box.addEventListener("keydown", (e) => {
    const items = [...box.querySelectorAll("[data-sr]")];
    const i = items.indexOf(document.activeElement);
    if (e.key === "ArrowDown" && i < items.length - 1) { e.preventDefault(); items[i + 1].focus(); }
    if (e.key === "ArrowUp") { e.preventDefault(); if (i > 0) items[i - 1].focus(); else inp.focus(); }
    if (e.key === "Escape") { close(); inp.focus(); }
  });
  document.addEventListener("click", (e) => { if (!e.target.closest(".gsearch")) close(); });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
    e.preventDefault();
    inp.focus();
    inp.select();
  });
}

async function runSearch15(q) {
  const box = $("gResults");
  const seq = ++s15Seq;
  try {
    const r = await api(`/api/search?q=${encodeURIComponent(q)}`);
    if (seq !== s15Seq) return;
    const g = r.data.groups;
    const sec = [
      ["cases", "Ca"], ["customers", "Khách hàng / ba mẹ"], ["pets", "Bé"], ["documents", "Giấy tờ"], ["quotes", "Báo giá / hợp đồng"], ["tickets", "Phản ánh"],
    ].filter(([k]) => (g[k] || []).length);
    box.innerHTML = sec.length
      ? sec.map(([k, label]) => `<div class="sr-group"><div class="sr-head">${esc(label)}</div>${g[k].map((it) =>
          `<button type="button" class="sr-item" data-sr="${esc(it.kind)}" data-id="${esc(it.id)}" data-cid="${esc(it.case_id || "")}"><strong>${esc(it.title)}</strong><span>${esc(it.subtitle || "")}</span></button>`).join("")}</div>`).join("")
      : `<div class="sr-empty">Không tìm thấy "${esc(q)}". Thử SĐT, email, microchip, tên bé, tên ba mẹ, mã ca, tên giấy tờ, số báo giá, mã phản ánh.</div>`;
    box.classList.add("open");
    box.querySelectorAll("[data-sr]").forEach((b) => b.addEventListener("click", () => {
      box.classList.remove("open");
      const k = b.dataset.sr;
      const open = k === "case" ? openCase(b.dataset.id) : k === "customer" ? openCustomer(b.dataset.id) : k === "pet" ? openPet(b.dataset.id) : k === "ticket" ? openTicket(b.dataset.id) : openCase(b.dataset.cid);
      Promise.resolve(open).catch(showError);
    }));
  } catch (err) {
    if (seq !== s15Seq) return;
    box.innerHTML = `<div class="sr-empty">${esc(err.message)}</div>`;
    box.classList.add("open");
  }
}

/* ================================================================ Ca: thu chi + khảo sát */
function caseV15Html(c) {
  if (isPartner()) return "";
  const parts = [];
  if (can("costs.view")) parts.push(`<h3>Thu chi của ca <span class="small muted">(VND)</span></h3><div id="v15Costs" class="v15-box"><p class="small muted">Đang tải...</p></div>`);
  if (can("surveys.view")) parts.push(`<h3>Khảo sát sau chuyến đi</h3><div id="v15Survey" class="v15-box"><p class="small muted">Đang tải...</p></div>`);
  return parts.join("");
}

function bindCaseV15(c, body, reopen) {
  if (isPartner()) return;
  if ($("v15Costs")) loadCosts15(c).catch((err) => { $("v15Costs").innerHTML = `<p class="error">${esc(err.message)}</p>`; });
  if ($("v15Survey")) loadSurvey15(c).catch((err) => { $("v15Survey").innerHTML = `<p class="error">${esc(err.message)}</p>`; });
}

async function loadCosts15(c) {
  const box = $("v15Costs");
  const r = await api(`/api/cases/${c.id}/costs`);
  const { costs, pnl } = r.data;
  const edit = can("costs.edit");
  const appr = can("costs.approve");
  const selectable = (k) => edit && k.status === "proposed" && !k.payment_request_id && k.paid_by !== "customer_direct";
  const rows = costs.length
    ? `<table class="cost-table"><thead><tr>${edit ? "<th></th>" : ""}<th>Ngày</th><th>Khoản chi</th><th class="num">Số tiền</th><th>Người trả</th><th>Trạng thái</th><th></th></tr></thead><tbody>${costs.map((k) => `
      <tr data-cost="${esc(k.id)}">
        ${edit ? `<td>${selectable(k) ? `<input type="checkbox" data-csel="${esc(k.id)}" data-paidby="${esc(k.paid_by)}" />` : ""}</td>` : ""}
        <td>${d(k.cost_date)}</td>
        <td><strong>${esc(L15.cat[k.category] || k.category)}</strong>${k.description ? `<br><span class="small">${esc(k.description)}</span>` : ""}${k.vendor ? `<br><span class="small muted">NCC: ${esc(k.vendor)}</span>` : ""}</td>
        <td class="num">${k.currency !== "VND" ? `${money(k.amount, k.currency)}<br><span class="small muted">≈ ${vnd(k.amount_vnd)}</span>` : vnd(k.amount_vnd)}</td>
        <td class="small">${esc(L15.paidBy[k.paid_by] || k.paid_by)}${k.advance_user_name ? `<br>${esc(k.advance_user_name)}` : ""}</td>
        <td>${chip(L15.costSt[k.status] || k.status, L15.costCls[k.status])}${k.request_number ? `<br><a href="#" class="small" data-preq="${esc(k.payment_request_id)}">${esc(k.request_number)}</a>` : ""}</td>
        <td class="row-actions-cell">
          ${k.has_receipt ? `<button class="ghost small" data-crcpt="${esc(k.id)}">Chứng từ</button>` : edit ? `<button class="ghost small" data-cup="${esc(k.id)}">Tải chứng từ</button>` : ""}
          ${edit && ["proposed", "rejected"].includes(k.status) && !k.payment_request_id ? `<button class="ghost small" data-cedit="${esc(k.id)}">Sửa</button><button class="ghost small" data-cdel="${esc(k.id)}">Xóa</button>` : ""}
          ${appr && !k.payment_request_id && k.status === "proposed" ? `<button class="secondary small" data-cst="approved" data-cid="${esc(k.id)}">Duyệt</button><button class="ghost small" data-cst="rejected" data-cid="${esc(k.id)}">Từ chối</button>` : ""}
          ${appr && !k.payment_request_id && k.status === "approved" ? `<button class="secondary small" data-cst="${k.paid_by === "staff_advance" ? "reimbursed" : "paid"}" data-cid="${esc(k.id)}">${k.paid_by === "staff_advance" ? "Đã hoàn ứng" : "Đã chi"}</button>` : ""}
        </td></tr>`).join("")}</tbody></table>`
    : `<p class="empty">Chưa có chi phí. Thêm các khoản phòng khám, titer, Chi cục, vé, phí hãng, lồng, vận chuyển để xem lãi gộp.</p>`;
  const profitCls = pnl.gross_profit_vnd < 0 ? "neg" : "";
  box.innerHTML = `
    <div class="stat-row">
      <div class="stat"><div class="label">Đã thu</div><div class="value">${vnd(pnl.revenue_vnd)}</div><div class="small muted">trừ hoàn tiền${pnl.revenue_unconverted ? ` · ${pnl.revenue_unconverted} khoản thiếu tỷ giá` : ""}</div></div>
      <div class="stat"><div class="label">Chi phí</div><div class="value">${vnd(pnl.cost_vnd)}</div><div class="small muted">đã duyệt / đã chi${pnl.cost_pending_vnd ? ` · chờ duyệt ${vnd(pnl.cost_pending_vnd)}` : ""}</div></div>
      <div class="stat"><div class="label">HH/CK</div><div class="value">${vnd(pnl.commission_vnd)}</div><div class="small muted">các khoản chưa hủy</div></div>
      <div class="stat ${profitCls}"><div class="label">Lãi gộp</div><div class="value">${vnd(pnl.gross_profit_vnd)}</div><div class="small muted">biên ${pct(pnl.margin_pct)}</div></div>
    </div>
    ${pnl.cost_customer_direct_vnd ? `<p class="small muted">Ba mẹ tự trả trực tiếp ${vnd(pnl.cost_customer_direct_vnd)} (không tính vào chi phí công ty).</p>` : ""}
    ${rows}
    ${edit ? `<div class="row-actions"><button class="secondary small" id="btnCostAdd">Thêm chi phí</button><button class="primary small" id="btnCostReq" disabled>Lập đề nghị từ mục đã chọn</button><span class="small muted" id="costSelInfo"></span></div>` : ""}`;
  const reload = () => loadCosts15(c).catch(showError);
  const q = (sel) => box.querySelectorAll(sel);
  q("[data-crcpt]").forEach((b) => b.addEventListener("click", () => openBlob15(`/api/cases/${c.id}/costs/${b.dataset.crcpt}/receipt?inline=1`)));
  q("[data-preq]").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); openRequest15(a.dataset.preq, reload); }));
  q("[data-cup]").forEach((b) => b.addEventListener("click", () => {
    const f = document.createElement("input");
    f.type = "file"; f.accept = ACCEPT_FILES;
    f.addEventListener("change", async () => {
      if (!f.files[0]) return;
      const fd = new FormData(); fd.set("receipt", f.files[0]);
      if (typeof prepareFormDataImages === "function") await prepareFormDataImages(fd);
      try { await api(`/api/cases/${c.id}/costs/${b.dataset.cup}/receipt`, { method: "POST", body: fd }); (typeof toastWithCompress === "function" ? toastWithCompress : toast)("Đã tải chứng từ", fd); reload(); } catch (err) { toast(err.message); }
    });
    f.click();
  }));
  q("[data-cedit]").forEach((b) => b.addEventListener("click", () => openCostForm15(c, costs.find((k) => k.id === b.dataset.cedit), reload)));
  q("[data-cdel]").forEach((b) => b.addEventListener("click", async () => {
    if (!(await pvConfirm("Xóa chi phí này?"))) return;
    try { await api(`/api/cases/${c.id}/costs/${b.dataset.cdel}`, { method: "DELETE" }); toast("Đã xóa"); reload(); } catch (err) { toast(err.message); }
  }));
  q("[data-cst]").forEach((b) => b.addEventListener("click", async () => {
    const to = b.dataset.cst;
    let ref;
    if (to === "paid" || to === "reimbursed") { ref = prompt("Số tham chiếu chuyển khoản (không bắt buộc)") || undefined; }
    if (to === "rejected" && !(await pvConfirm("Từ chối chi phí này?"))) return;
    try { await post(`/api/cases/${c.id}/costs/${b.dataset.cid}/status`, { status: to, paid_reference: ref }); toast("Đã cập nhật"); reload(); } catch (err) { toast(err.message); }
  }));
  const btnAdd = $("btnCostAdd");
  if (btnAdd) btnAdd.addEventListener("click", () => openCostForm15(c, null, reload));
  const btnReq = $("btnCostReq");
  const updSel = () => {
    const sel = [...q("[data-csel]:checked")];
    if (!btnReq) return;
    btnReq.disabled = !sel.length;
    const kinds = new Set(sel.map((x) => x.dataset.paidby));
    $("costSelInfo").textContent = sel.length ? `${sel.length} mục${kinds.size > 1 ? " · không gộp công ty chi với nhân viên tạm ứng" : ""}` : "";
  };
  q("[data-csel]").forEach((x) => x.addEventListener("change", updSel));
  if (btnReq) btnReq.addEventListener("click", () => openRequestForm15([...q("[data-csel]:checked")].map((x) => x.dataset.csel), costs, reload));
}

function openCostForm15(c, k, done) {
  const v = k || { category: "clinic", currency: "VND", cost_date: todayVN(), paid_by: "company" };
  const staffOpts = (state.staff || []).map((s) => `<option value="${esc(s.id)}" ${s.id === v.advance_user_id ? "selected" : ""}>${esc(s.name)}</option>`).join("");
  openModal(k ? "Sửa chi phí" : `Thêm chi phí · ${c.case_number}`, `
    <form id="fCost" class="form-grid">
      <label>Loại chi phí<select name="category">${opt(L15.cat, v.category)}</select></label>
      <label>Ngày chi<input type="date" name="cost_date" value="${esc(v.cost_date || todayVN())}" required /></label>
      <label class="full">Diễn giải<input name="description" value="${esc(v.description || "")}" placeholder="Ví dụ: tiêm dại + giấy khám, gửi mẫu titer" /></label>
      <label>Nhà cung cấp / đối tác<input name="vendor" value="${esc(v.vendor || "")}" placeholder="Phòng khám, phòng xét nghiệm, hãng bay" /></label>
      <label>Số tiền<input type="number" name="amount" min="0" step="any" value="${esc(v.amount ?? "")}" required /></label>
      <label>Tiền tệ<select name="currency">${opt({ VND: "VND", USD: "USD", EUR: "EUR" }, v.currency)}</select></label>
      <label>Người trả<select name="paid_by" id="cPaidBy">${opt(L15.paidBy, v.paid_by)}</select></label>
      <label id="cAdvWrap">Nhân viên tạm ứng<select name="advance_user_id"><option value="">Chọn</option>${staffOpts}</select></label>
      <label class="full">Ghi chú<textarea name="notes">${esc(v.notes || "")}</textarea></label>
      ${k ? "" : `<label class="full">Chứng từ (PDF / ảnh, không bắt buộc)<input type="file" name="receipt" accept="${ACCEPT_FILES}" /></label>`}
      <p class="small muted full">Ngoại tệ được quy đổi theo tỷ giá hiệu lực tại ngày chi. Chi phí mới ở trạng thái "Đề nghị", kế toán duyệt rồi mới tính vào lãi gộp.</p>
      <div class="full row-actions"><button class="primary" type="submit">${k ? "Lưu" : "Thêm chi phí"}</button></div>
    </form>`);
  const sync = () => { $("cAdvWrap").style.display = $("cPaidBy").value === "staff_advance" ? "" : "none"; };
  $("cPaidBy").addEventListener("change", sync); sync();
  $("fCost").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      if (k) {
        const body = Object.fromEntries([...fd.entries()].filter(([key]) => key !== "receipt"));
        await patch(`/api/cases/${c.id}/costs/${k.id}`, body);
      } else {
        if (typeof prepareFormDataImages === "function") await prepareFormDataImages(fd);
        const f = fd.get("receipt");
        if (!(f instanceof File) || !f.size) fd.delete("receipt");
        await api(`/api/cases/${c.id}/costs`, { method: "POST", body: fd });
      }
      closeModal(); (typeof toastWithCompress === "function" ? toastWithCompress : toast)("Đã lưu chi phí", fd); done();
    } catch (err) { modalError(err); }
  });
}

function openRequestForm15(ids, costs, done) {
  const sel = costs.filter((k) => ids.includes(k.id));
  const total = sel.reduce((t, k) => t + Number(k.amount_vnd || 0), 0);
  const reimb = sel.every((k) => k.paid_by === "staff_advance");
  openModal(reimb ? "Lập đề nghị hoàn ứng" : "Lập đề nghị thanh toán", `
    <ul class="list">${sel.map((k) => `<li><span>${esc(L15.cat[k.category])}${k.description ? ` · ${esc(k.description)}` : ""}<br><span class="small muted">${d(k.cost_date)}${k.vendor ? ` · ${esc(k.vendor)}` : ""}</span></span><strong>${vnd(k.amount_vnd)}</strong></li>`).join("")}</ul>
    <p><strong>Tổng: ${vnd(total)}</strong></p>
    <form id="fReq" class="form-grid">
      <label class="full">Nội dung<input name="title" placeholder="${reimb ? "Hoàn ứng chi phí ca" : "Thanh toán chi phí ca"}" /></label>
      <label>Người nhận tiền<input name="payee_name" placeholder="${reimb ? "Để trống: tên nhân viên tạm ứng" : "Để trống: tên nhà cung cấp"}" /></label>
      <label>Tài khoản nhận<input name="payee_bank" placeholder="Ngân hàng, số tài khoản, chủ tài khoản" /></label>
      <label class="full">Ghi chú<textarea name="notes"></textarea></label>
      <div class="full row-actions"><button class="primary" type="submit">Gửi đề nghị</button></div>
    </form>`);
  $("fReq").addEventListener("submit", async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target).entries());
    try {
      const r = await post("/api/payment-requests", { ...body, cost_ids: ids });
      closeModal(); toast(`Đã lập ${r.data.request_number}`); done();
    } catch (err) { modalError(err); }
  });
}

async function openRequest15(rid, after) {
  const r = await api(`/api/payment-requests/${rid}`);
  const x = r.data;
  const appr = can("costs.approve");
  const mine = state.me && x.requested_by === state.me.id;
  openModal(`${x.request_number} · ${L15.reqKind[x.kind]}`, `
    <div class="row-actions">${chip(L15.reqSt[x.status] || x.status, L15.reqCls[x.status])}<span class="small muted">Lập bởi ${esc(x.requested_by_name || "")} · ${dt(x.requested_at)}</span></div>
    <div class="kv" style="margin-top:8px">
      <span class="k">Nội dung</span><span>${esc(x.title || "—")}</span>
      <span class="k">Người nhận</span><span>${esc(x.payee_name || "—")}</span>
      <span class="k">Tài khoản</span><span>${esc(x.payee_bank || "—")}</span>
      ${x.approved_at ? `<span class="k">Duyệt</span><span>${esc(x.approved_by_name || "")} · ${dt(x.approved_at)}</span>` : ""}
      ${x.paid_at ? `<span class="k">${x.kind === "reimbursement" ? "Hoàn ứng" : "Đã chi"}</span><span>${esc(x.paid_by_name || "")} · ${d(x.paid_at)}${x.paid_reference ? ` · ${esc(x.paid_reference)}` : ""}</span>` : ""}
      ${x.reject_reason ? `<span class="k">Lý do từ chối</span><span>${esc(x.reject_reason)}</span>` : ""}
      ${x.notes ? `<span class="k">Ghi chú</span><span>${esc(x.notes)}</span>` : ""}
    </div>
    <table style="margin-top:10px"><thead><tr><th>Ca</th><th>Khoản chi</th><th>Ngày</th><th class="num">Số tiền</th></tr></thead><tbody>${x.items.map((it) => `
      <tr class="clickable" data-case="${esc(it.case_id)}"><td>${esc(it.case_number)}</td><td>${esc(L15.cat[it.category] || it.category)}${it.description ? `<br><span class="small">${esc(it.description)}</span>` : ""}${it.vendor ? `<br><span class="small muted">${esc(it.vendor)}</span>` : ""}</td><td>${d(it.cost_date)}</td>
      <td class="num">${it.currency !== "VND" ? `${money(it.amount, it.currency)}<br><span class="small muted">${vnd(it.amount_vnd)}</span>` : vnd(it.amount_vnd)}</td></tr>`).join("")}
      <tr><td></td><td><strong>Tổng cộng</strong></td><td></td><td class="num"><strong>${vnd(x.total_vnd)}</strong></td></tr></tbody></table>
    <div class="row-actions" style="margin-top:12px">
      <button class="secondary small" id="rqPdf">Xem / in PDF</button>
      ${appr && x.status === "submitted" && (!mine || isAdmin()) ? `<button class="primary small" id="rqApprove">Duyệt</button>` : ""}
      ${appr && x.status === "approved" ? `<button class="primary small" id="rqPay">${x.kind === "reimbursement" ? "Đánh dấu đã hoàn ứng" : "Đánh dấu đã chi"}</button>` : ""}
      ${appr && ["submitted", "approved"].includes(x.status) ? `<button class="danger small" id="rqReject">Từ chối</button>` : ""}
      ${x.status === "submitted" && (mine || appr) ? `<button class="ghost small" id="rqCancel">Hủy phiếu</button>` : ""}
    </div>
    ${appr && x.status === "submitted" && mine && !isAdmin() ? `<p class="small muted">Phiếu do bạn lập: cần Admin hoặc kế toán khác duyệt.</p>` : ""}`);
  const body = $("modalBody");
  body.querySelectorAll("[data-case]").forEach((n) => n.addEventListener("click", () => { closeModal(); openCase(n.dataset.case).catch(showError); }));
  const act = async (path, payload, msg) => {
    try { await post(`/api/payment-requests/${rid}/${path}`, payload); toast(msg); closeModal(); if (after) after(); } catch (err) { modalError(err); }
  };
  const on = (id, fn) => { const b = $(id); if (b) b.addEventListener("click", fn); };
  on("rqPdf", () => openBlob15(`/api/payment-requests/${rid}/pdf?inline=1`));
  on("rqApprove", () => act("approve", {}, "Đã duyệt"));
  on("rqPay", () => { const ref = prompt("Số tham chiếu chuyển khoản / phiếu chi (không bắt buộc)"); if (ref === null) return; act("pay", { paid_reference: ref || undefined }, "Đã ghi nhận chi"); });
  on("rqReject", () => { const reason = prompt("Lý do từ chối"); if (!reason) return; act("reject", { reason }, "Đã từ chối, chi phí trả về trạng thái đề nghị"); });
  on("rqCancel", async () => { if ((await pvConfirm("Hủy phiếu này?"))) act("cancel", {}, "Đã hủy phiếu"); });
}

async function loadSurvey15(c) {
  const box = $("v15Survey");
  const r = await api(`/api/cases/${c.id}/survey`);
  const s = r.data;
  const cfg = r.settings;
  const man = can("surveys.manage");
  const reload = () => loadSurvey15(c).catch(showError);
  if (!s || s.status === "cancelled") {
    box.innerHTML = `<p class="small muted">${s ? "Khảo sát đã hủy cho ca này." : `Chưa có khảo sát. Hệ thống tự tạo ${cfg.trigger === "after_flight" ? `${cfg.days_after_flight} ngày sau ngày bay` : "khi ca chuyển sang Hoàn tất"}.`}</p>
      ${man ? `<div class="row-actions"><button class="secondary small" id="svCreate">Tạo khảo sát ngay</button></div>` : ""}`;
    const b = $("svCreate");
    if (b) b.addEventListener("click", async () => { try { await post(`/api/cases/${c.id}/survey`); reload(); } catch (err) { toast(err.message); } });
    return;
  }
  const resp = s.status === "responded"
    ? `<div class="survey-resp"><div class="big">${esc(s.rating)}/5</div><div>${s.nps != null ? `Giới thiệu bạn bè: <strong>${esc(s.nps)}/10</strong><br>` : ""}${s.comment ? `<em>"${esc(s.comment)}"</em><br>` : ""}<span class="small muted">Trả lời ${dt(s.responded_at)}${s.review_link_clicked_at ? ` · đã bấm nút đánh giá Google ${dt(s.review_link_clicked_at)}` : ""}</span></div></div>`
    : "";
  const linkInfo = s.token_hint
    ? `<p class="small">Link đang dùng kết thúc bằng <code>...${esc(s.token_hint)}</code>${s.expires_at ? ` · hết hạn ${d(s.expires_at)}` : ""} · ${s.view_count} lượt mở${s.sent_at ? ` · gửi qua ${esc(L15.channel[s.sent_channel] || s.sent_channel || "")} ${dt(s.sent_at)} bởi ${esc(s.sent_by_name || "")}` : ""}</p>`
    : `<p class="small muted">Chưa tạo link. Sau khi tạo, sao chép và gửi cho ba mẹ qua Zalo / email (gửi tự động sẽ có khi kết nối Zalo / email).</p>`;
  const review = `
    <div class="review-row">${chip(`Đánh giá Google: ${L15.rvSt[s.review_status]}`, L15.rvCls[s.review_status])}
      ${s.review_stars ? `<span class="small">${esc(s.review_stars)} sao · báo bởi ${esc(s.review_claimed_by_name || "")} ${dt(s.review_claimed_at)}</span>` : ""}
      ${s.review_screenshot_name ? `<button class="ghost small" id="svShot">Xem ảnh chụp</button>` : ""}
      ${s.review_verified_at ? `<span class="small muted">${s.review_status === "verified" ? "xác minh" : "từ chối"} bởi ${esc(s.review_verified_by_name || "")} ${dt(s.review_verified_at)}</span>` : ""}
    </div>
    ${s.review_note ? `<p class="small muted">${esc(s.review_note)}</p>` : ""}`;
  box.innerHTML = `
    <div class="row-actions">${chip(L15.srvSt[s.status], L15.srvCls[s.status])}<span class="small muted">tạo ${dt(s.created_at)} · ${esc({ complete: "khi Hoàn tất", after_flight: "sau ngày bay", manual: "tạo tay" }[s.trigger] || "")}</span></div>
    ${resp}
    ${s.status !== "responded" ? linkInfo : ""}
    <div id="svOnce"></div>
    ${man && s.status !== "responded" ? `<div class="row-actions">
      <button class="${s.token_hint ? "secondary" : "primary"} small" id="svLink">${s.token_hint ? "Tạo link mới (link cũ hết hiệu lực)" : "Tạo link khảo sát"}</button>
      ${s.token_hint && s.status === "pending" ? `<select id="svChannel">${opt(L15.channel, "zalo")}</select><button class="primary small" id="svSent">Đánh dấu đã gửi</button>` : ""}
      <button class="ghost small" id="svCancel">Không gửi khảo sát</button></div>` : ""}
    ${!cfg.google_review_configured ? `<p class="small muted">Chưa cài link đánh giá Google (Quản trị > Khảo sát), nên trang cảm ơn chưa hiện nút đánh giá.</p>` : ""}
    ${review}
    <div class="row-actions">
      ${man && ["none", "rejected"].includes(s.review_status) ? `<button class="secondary small" id="svClaim">Báo ba mẹ đã để lại đánh giá Google</button>` : ""}
      ${can("surveys.verify_review") && s.review_status === "claimed" ? `<button class="primary small" id="svVerify">Xác minh đạt</button><button class="danger small" id="svReject">Không xác minh được</button>` : ""}
    </div>`;
  const on = (id, fn) => { const b = $(id); if (b) b.addEventListener("click", fn); };
  on("svLink", async () => {
    if (s.token_hint && !(await pvConfirm("Tạo link mới sẽ làm link cũ hết hiệu lực. Tiếp tục?"))) return;
    try {
      const x = await post(`/api/cases/${c.id}/survey/link`);
      await loadSurvey15(c);
      $("svOnce").innerHTML = `<div class="callout warn"><strong>Link chỉ hiện một lần.</strong> Sao chép và gửi cho ba mẹ, rồi bấm "Đánh dấu đã gửi".<div class="row-actions"><input class="grow mono" id="svUrl" readonly value="${esc(x.data.url)}" /><button class="primary small" id="svCopy">Sao chép</button></div>
        <p class="small muted">Gợi ý tin nhắn: "Petvisa cảm ơn ba mẹ đã tin tưởng gửi bé cho Petvisa. Ba mẹ dành một phút cho Petvisa biết cảm nhận về chuyến đi của bé nhé: ${esc(x.data.url)}"</p></div>`;
      $("svCopy").addEventListener("click", async () => { $("svUrl").select(); try { await navigator.clipboard.writeText(x.data.url); } catch { document.execCommand("copy"); } toast("Đã sao chép link"); });
    } catch (err) { toast(err.message); }
  });
  on("svSent", async () => { try { await post(`/api/cases/${c.id}/survey/sent`, { channel: $("svChannel").value }); toast("Đã ghi nhận đã gửi"); reload(); } catch (err) { toast(err.message); } });
  on("svCancel", async () => { if (!(await pvConfirm("Không gửi khảo sát cho ca này?"))) return; try { await post(`/api/cases/${c.id}/survey/cancel`); reload(); } catch (err) { toast(err.message); } });
  on("svShot", () => openBlob15(`/api/cases/${c.id}/survey/review/screenshot?inline=1`));
  on("svClaim", () => {
    openModal("Ba mẹ đã để lại đánh giá Google", `
      <form id="fClaim" class="form-grid">
        <label>Số sao<select name="stars">${opt({ 5: "5 sao", 4: "4 sao", 3: "3 sao", 2: "2 sao", 1: "1 sao" }, "5")}</select></label>
        <label class="full">Ảnh chụp màn hình đánh giá (bắt buộc)<input type="file" name="screenshot" accept=".jpg,.jpeg,.png,.webp,.heic,.heif,.pdf" required /></label>
        <label class="full">Ghi chú<input name="note" placeholder="Tên tài khoản Google của ba mẹ, ngày đánh giá" /></label>
        <p class="small muted full">Admin xem ảnh và xác minh. Đánh giá 5 sao được xác minh sẽ tính thưởng theo cấu hình HH/CK (bonus_types).</p>
        <div class="full row-actions"><button class="primary" type="submit">Gửi để xác minh</button></div>
      </form>`);
    $("fClaim").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const fd = new FormData(e.target);
        if (typeof prepareFormDataImages === "function") await prepareFormDataImages(fd);
        await api(`/api/cases/${c.id}/survey/review`, { method: "POST", body: fd });
        closeModal(); (typeof toastWithCompress === "function" ? toastWithCompress : toast)("Đã gửi, chờ Admin xác minh", fd); reload();
      } catch (err) { modalError(err); }
    });
  });
  const verify = async (decision) => {
    const note = decision === "rejected" ? prompt("Lý do không xác minh được") : "";
    if (decision === "rejected" && !note) return;
    try {
      const x = await post(`/api/cases/${c.id}/survey/review/verify`, { decision, note: note || undefined });
      toast(x.data.bonus && x.data.bonus.note ? x.data.bonus.note : "Đã cập nhật");
      reload();
    } catch (err) { toast(err.message); }
  };
  on("svVerify", () => verify("verified"));
  on("svReject", () => verify("rejected"));
}

/* ================================================================ Tab Thu chi */
async function renderFinance() {
  const el = $("view-finance");
  const tabs = [["requests", "Đề nghị thanh toán / hoàn ứng"]];
  if (can("finance.reports")) tabs.push(["report", "Báo cáo doanh thu, chi phí, lãi gộp"], ["cases", "Lãi gộp từng ca"]);
  if (!state.finTab || !tabs.some(([k]) => k === state.finTab)) state.finTab = tabs[0][0];
  el.innerHTML = `<div class="subtabs">${tabs.map(([k, l]) => `<button type="button" class="subtab ${k === state.finTab ? "active" : ""}" data-ftab="${k}">${esc(l)}</button>`).join("")}</div><div id="finBody"></div>`;
  el.querySelectorAll("[data-ftab]").forEach((b) => b.addEventListener("click", () => { state.finTab = b.dataset.ftab; renderFinance().catch(showError); }));
  const box = $("finBody");
  if (state.finTab === "requests") await finRequests(box);
  else if (state.finTab === "report") await finReport(box);
  else await finCases(box);
}

async function finRequests(box, status) {
  const st = status !== undefined ? status : state.finReqStatus || "";
  state.finReqStatus = st;
  const r = await api(`/api/payment-requests${st ? `?status=${st}` : ""}`);
  const counts = Object.fromEntries((r.counts || []).map((x) => [x.status, x]));
  box.innerHTML = `<div class="card">
    <div class="card-head"><h2>${can("costs.approve") ? "Đề nghị thanh toán / hoàn ứng" : "Đề nghị của tôi"}</h2><span class="small muted">Lập đề nghị trong từng ca: mục Thu chi của ca, chọn các khoản rồi bấm "Lập đề nghị".</span></div>
    <div class="row-actions">${[["", "Tất cả"], ...Object.entries(L15.reqSt)].map(([k, l]) => `<button class="${k === st ? "primary" : "secondary"} small" data-rqst="${k}">${esc(l)}${k && counts[k] ? ` (${counts[k].n})` : ""}</button>`).join("")}</div>
    ${r.data.length ? `<table><thead><tr><th>Số phiếu</th><th>Loại</th><th>Người lập</th><th>Người nhận</th><th class="num">Tổng</th><th>Trạng thái</th><th>Ngày lập</th></tr></thead><tbody>${r.data.map((x) =>
      `<tr class="clickable" data-rq="${esc(x.id)}"><td><strong>${esc(x.request_number)}</strong></td><td>${esc(L15.reqKind[x.kind])}</td><td>${esc(x.requested_by_name || "")}</td><td>${esc(x.payee_name || "")}</td><td class="num">${vnd(x.total_vnd)}</td><td>${chip(L15.reqSt[x.status], L15.reqCls[x.status])}</td><td>${d(x.requested_at)}</td></tr>`).join("")}</tbody></table>`
      : `<p class="empty">Không có phiếu.</p>`}</div>`;
  box.querySelectorAll("[data-rqst]").forEach((b) => b.addEventListener("click", () => finRequests(box, b.dataset.rqst).catch(showError)));
  box.querySelectorAll("[data-rq]").forEach((t) => t.addEventListener("click", () => openRequest15(t.dataset.rq, () => finRequests(box).catch(showError)).catch(showError)));
}

function monthInputs15() {
  const now = todayVN().slice(0, 7);
  return { from: state.finFrom || `${now.slice(0, 4)}-01`, to: state.finTo || now };
}

async function finReport(box) {
  const { from, to } = monthInputs15();
  const group = state.finGroup || "month";
  const r = await api(`/api/finance/report?from=${from}&to=${to}&group=${group}`);
  const x = r.data;
  const head = { month: "Tháng", destination: "Điểm đến", source: "Nguồn khách" }[group];
  const maxRev = Math.max(1, ...x.rows.map((row) => row.revenue_vnd));
  box.innerHTML = `<div class="card">
    <div class="toolbar">
      <label class="small">Từ tháng <input type="month" id="fFrom" value="${esc(from)}" /></label>
      <label class="small">Đến tháng <input type="month" id="fTo" value="${esc(to)}" /></label>
      <select id="fGroup">${opt({ month: "Theo tháng", destination: "Theo điểm đến", source: "Theo nguồn khách" }, group)}</select>
      <button class="secondary small" id="fApply">Xem</button>
      <button class="ghost small" id="fCsv">Xuất CSV</button>
    </div>
    <div class="stat-row">
      <div class="stat"><div class="label">Doanh thu</div><div class="value">${vnd(x.total.revenue_vnd)}</div><div class="small muted">tiền đã thu, trừ hoàn tiền</div></div>
      <div class="stat"><div class="label">Chi phí</div><div class="value">${vnd(x.total.cost_vnd)}</div><div class="small muted">đã duyệt / đã chi</div></div>
      <div class="stat"><div class="label">HH/CK + CK phòng khám</div><div class="value">${vnd(x.total.commission_vnd + x.total.clinic_ck_vnd)}</div><div class="small muted">CK phòng khám ${vnd(x.total.clinic_ck_vnd)}</div></div>
      <div class="stat ${x.total.gross_profit_vnd < 0 ? "neg" : ""}"><div class="label">Lãi gộp</div><div class="value">${vnd(x.total.gross_profit_vnd)}</div><div class="small muted">biên ${pct(x.total.margin_pct)}</div></div>
    </div>
    ${x.rows.length ? `<table class="fin-table"><thead><tr><th>${esc(head)}</th><th class="num">Ca</th><th class="num">Doanh thu</th><th class="num">Chi phí</th><th class="num">HH/CK</th><th class="num">CK phòng khám</th><th class="num">Lãi gộp</th><th class="num">Biên</th><th></th></tr></thead><tbody>${x.rows.map((row) =>
      `<tr><td><strong>${esc(group === "month" ? row.label.split("-").reverse().join("/") : row.label)}</strong></td><td class="num">${row.cases}</td><td class="num">${vnd(row.revenue_vnd)}</td><td class="num">${vnd(row.cost_vnd)}</td><td class="num">${vnd(row.commission_vnd)}</td><td class="num">${vnd(row.clinic_ck_vnd)}</td><td class="num ${row.gross_profit_vnd < 0 ? "neg" : ""}"><strong>${vnd(row.gross_profit_vnd)}</strong></td><td class="num">${pct(row.margin_pct)}</td>
      <td style="min-width:120px"><div class="bar-track"><div class="bar-fill" style="width:${(Math.max(0, row.revenue_vnd) / maxRev) * 100}%;background:var(--orange)"></div></div></td></tr>`).join("")}</tbody></table>`
      : `<p class="empty">Chưa có thu chi trong khoảng này.</p>`}
    <p class="small muted">Doanh thu theo ngày nhận tiền; chi phí theo ngày chi (chỉ khoản đã duyệt, không gồm khoản ba mẹ tự trả); HH/CK theo ngày ghi nhận; CK phòng khám theo tháng chốt (không chia theo điểm đến).</p>
  </div>`;
  const apply = () => { state.finFrom = $("fFrom").value; state.finTo = $("fTo").value; state.finGroup = $("fGroup").value; finReport(box).catch(showError); };
  $("fApply").addEventListener("click", apply);
  $("fGroup").addEventListener("change", apply);
  $("fCsv").addEventListener("click", () => downloadFile(`/api/finance/report?from=${$("fFrom").value}&to=${$("fTo").value}&group=${$("fGroup").value}&format=csv`, "thu-chi.csv").catch((err) => toast(err.message)));
}

async function finCases(box) {
  const { from, to } = monthInputs15();
  const r = await api(`/api/finance/cases?from=${from}&to=${to}`);
  const rows = r.data.rows;
  box.innerHTML = `<div class="card">
    <div class="toolbar">
      <label class="small">Từ tháng <input type="month" id="fFrom" value="${esc(from)}" /></label>
      <label class="small">Đến tháng <input type="month" id="fTo" value="${esc(to)}" /></label>
      <button class="secondary small" id="fApply">Xem</button><button class="ghost small" id="fCsv">Xuất CSV</button>
    </div>
    ${rows.length ? `<table class="fin-table"><thead><tr><th>Ca</th><th>Bé / ba mẹ</th><th>Điểm đến</th><th class="num">Đã thu</th><th class="num">Chi phí</th><th class="num">HH/CK</th><th class="num">Lãi gộp</th><th class="num">Biên</th></tr></thead><tbody>${rows.map((x) =>
      `<tr class="clickable" data-case="${esc(x.id)}"><td><strong>${esc(x.case_number)}</strong><br>${stageChip(x.current_stage)}</td><td>${esc(x.pet_name)}<br><span class="small muted">${esc(x.customer_name)}</span></td><td>${esc(x.destination || "")}</td><td class="num">${vnd(x.revenue_vnd)}</td><td class="num">${vnd(x.cost_vnd)}${x.cost_pending_vnd ? `<br><span class="small muted">chờ duyệt ${vnd(x.cost_pending_vnd)}</span>` : ""}</td><td class="num">${vnd(x.commission_vnd)}</td><td class="num ${x.gross_profit_vnd < 0 ? "neg" : ""}"><strong>${vnd(x.gross_profit_vnd)}</strong></td><td class="num">${pct(x.margin_pct)}</td></tr>`).join("")}</tbody></table>`
      : `<p class="empty">Chưa có ca phát sinh thu chi trong khoảng này.</p>`}
  </div>`;
  bindRowLinks(box);
  $("fApply").addEventListener("click", () => { state.finFrom = $("fFrom").value; state.finTo = $("fTo").value; finCases(box).catch(showError); });
  $("fCsv").addEventListener("click", () => downloadFile(`/api/finance/cases?from=${$("fFrom").value}&to=${$("fTo").value}&format=csv`, "lai-gop-ho-so.csv").catch((err) => toast(err.message)));
}

/* ================================================================ Tổng quan */
function kpisV15(x) {
  const k = [];
  if (x.finance && x.finance.scope === "all" && x.finance.this_month) {
    const m = x.finance.this_month;
    k.push(["Lãi gộp tháng này", vnd(m.gross_profit_vnd), `Thu ${vnd(m.revenue_vnd)} · biên ${pct(m.margin_pct)}`, m.gross_profit_vnd < 0]);
  }
  if (x.surveys && x.surveys.total) k.push(["Hài lòng trung bình", x.surveys.avg_rating != null ? `${String(x.surveys.avg_rating).replace(".", ",")}/5` : "—", `${x.surveys.responded || 0} phản hồi · ${x.surveys.pending || 0} chưa gửi`]);
  return k;
}

function dashboardV15Cards(x) {
  const cards = [];
  const f = x.finance;
  if (f && f.scope === "all") {
    const li = (label, o, alert) => `<li class="${o && o.n ? "clickable" : ""}" ${o && o.n ? 'data-fin="1"' : ""}><span>${esc(label)}</span><span>${o && o.n ? chip(`${o.n}`, alert ? "warn" : "info") : chip("0", "grey")} <strong>${vnd(o ? o.total : 0)}</strong></span></li>`;
    cards.push(`<div class="card"><div class="card-head"><h2>Thu chi tháng ${esc(f.month.split("-").reverse().join("/"))}</h2><a href="#finance">Mở Thu chi</a></div>
      <div class="stat-row compact">
        <div class="stat"><div class="label">Doanh thu</div><div class="value">${vnd(f.this_month.revenue_vnd)}</div></div>
        <div class="stat"><div class="label">Chi phí</div><div class="value">${vnd(f.this_month.cost_vnd)}</div></div>
        <div class="stat"><div class="label">HH/CK</div><div class="value">${vnd(f.this_month.commission_vnd + f.this_month.clinic_ck_vnd)}</div></div>
        <div class="stat ${f.this_month.gross_profit_vnd < 0 ? "neg" : ""}"><div class="label">Lãi gộp</div><div class="value">${vnd(f.this_month.gross_profit_vnd)}</div><div class="small muted">biên ${pct(f.this_month.margin_pct)}</div></div>
      </div>
      <ul class="list">${li("Đề nghị chờ duyệt", f.requests_waiting, true)}${li("Đã duyệt, chờ chi", f.requests_to_pay, true)}${li("Chi phí đề nghị chưa lập phiếu", f.costs_proposed)}${li("Tạm ứng của nhân viên chưa hoàn", f.advances_open)}</ul></div>`);
  } else if (f && f.scope === "mine") {
    cards.push(`<div class="card"><div class="card-head"><h2>Đề nghị thanh toán của tôi</h2><a href="#finance">Mở Thu chi</a></div>
      ${f.my_requests.length ? `<ul class="list">${f.my_requests.map((r) => `<li class="clickable" data-rq15="${esc(r.id)}"><span><strong>${esc(r.request_number)}</strong> ${esc(L15.reqKind[r.kind])}<br><span class="small muted">${d(r.requested_at)}</span></span><span>${chip(L15.reqSt[r.status], L15.reqCls[r.status])} <strong>${vnd(r.total_vnd)}</strong></span></li>`).join("")}</ul>` : `<p class="empty">Không có phiếu đang chờ.</p>`}
      ${f.my_advances && f.my_advances.n ? `<p class="small">Tạm ứng chưa hoàn: <strong>${vnd(f.my_advances.total)}</strong> (${f.my_advances.n} khoản)</p>` : ""}</div>`);
  }
  const s = x.surveys;
  if (s && s.total) {
    cards.push(`<div class="card"><div class="card-head"><h2>Khảo sát sau chuyến đi</h2>${can("surveys.view") ? `<a href="#admin" data-atab15="surveys">Xem phản hồi</a>` : ""}</div>
      <div class="stat-row compact">
        <div class="stat"><div class="label">Hài lòng</div><div class="value">${s.avg_rating != null ? `${String(s.avg_rating).replace(".", ",")}/5` : "—"}</div></div>
        <div class="stat"><div class="label">NPS</div><div class="value">${s.nps != null ? s.nps : "—"}</div></div>
        <div class="stat"><div class="label">Tỷ lệ phản hồi</div><div class="value">${s.response_rate != null ? `${s.response_rate}%` : "—"}</div></div>
        <div class="stat"><div class="label">Đánh giá Google</div><div class="value">${s.review_verified || 0}</div><div class="small muted">${s.review_claimed || 0} chờ xác minh</div></div>
      </div>
      ${s.pending ? `<p class="small">${chip(`${s.pending} ca chưa gửi khảo sát`, "warn")}</p>` : ""}</div>`);
  }
  return cards;
}

function bindDashboardV15(el) {
  el.querySelectorAll("[data-rq15]").forEach((n) => n.addEventListener("click", () => openRequest15(n.dataset.rq15, refresh).catch(showError)));
  el.querySelectorAll("[data-fin]").forEach((n) => n.addEventListener("click", () => { state.finTab = "requests"; location.hash = "#finance"; }));
  el.querySelectorAll("[data-atab15]").forEach((n) => n.addEventListener("click", () => { state.adminTab = n.dataset.atab15; }));
}

/* ================================================================ Quản trị: Khảo sát, Sao lưu */
async function adminSurveys(box, filter) {
  const f = filter !== undefined ? filter : state.svFilter || "";
  state.svFilter = f;
  const qs = f === "claimed" ? "?review=claimed" : f ? `?status=${f}` : "";
  const [list, st] = await Promise.all([api(`/api/surveys${qs}`), api("/api/surveys/settings")]);
  const cfg = st.data;
  const s = list.stats;
  const canSet = can("settings.manage");
  box.innerHTML = `
    <div class="card"><h2 style="margin-top:0">Khảo sát sau chuyến đi</h2>
      <div class="stat-row compact">
        <div class="stat"><div class="label">Hài lòng trung bình</div><div class="value">${s.avg_rating != null ? `${String(s.avg_rating).replace(".", ",")}/5` : "—"}</div></div>
        <div class="stat"><div class="label">NPS</div><div class="value">${s.nps != null ? s.nps : "—"}</div><div class="small muted">${s.nps_n || 0} người trả lời</div></div>
        <div class="stat"><div class="label">Tỷ lệ phản hồi</div><div class="value">${s.response_rate != null ? `${s.response_rate}%` : "—"}</div></div>
        <div class="stat"><div class="label">Bấm nút Google</div><div class="value">${s.review_clicks || 0}</div><div class="small muted">${s.review_verified || 0} đã xác minh</div></div>
      </div>
      <div class="row-actions">${[["", "Tất cả"], ["pending", "Chưa gửi"], ["sent", "Đã gửi"], ["responded", "Đã phản hồi"], ["claimed", "Đánh giá chờ xác minh"]].map(([k, l]) => `<button class="${k === f ? "primary" : "secondary"} small" data-svf="${k}">${esc(l)}</button>`).join("")}</div>
      ${list.data.length ? `<table><thead><tr><th>Ca</th><th>Bé / ba mẹ</th><th>Trạng thái</th><th>Điểm</th><th>Góp ý</th><th>Đánh giá Google</th></tr></thead><tbody>${list.data.map((r) =>
        `<tr class="clickable" data-case="${esc(r.case_id)}"><td><strong>${esc(r.case_number)}</strong><br><span class="small muted">${esc(r.sales_name || "")}</span></td><td>${esc(r.pet_name)}<br><span class="small muted">${esc(r.customer_name)}</span></td>
        <td>${chip(L15.srvSt[r.status], L15.srvCls[r.status])}<br><span class="small muted">${r.responded_at ? dt(r.responded_at) : r.sent_at ? `gửi ${dt(r.sent_at)}` : `tạo ${dt(r.created_at)}`}</span></td>
        <td>${r.rating ? `<strong>${esc(r.rating)}/5</strong>` : "—"}${r.nps != null ? `<br><span class="small muted">NPS ${esc(r.nps)}</span>` : ""}</td><td class="small">${esc((r.comment || "").slice(0, 160))}</td>
        <td>${chip(L15.rvSt[r.review_status], L15.rvCls[r.review_status])}${r.review_stars ? `<br><span class="small">${esc(r.review_stars)} sao</span>` : ""}</td></tr>`).join("")}</tbody></table>` : `<p class="empty">Chưa có khảo sát.</p>`}
    </div>
    <div class="card" style="margin-top:16px"><h2 style="margin-top:0">Cài đặt khảo sát</h2>
      <form id="fSv" class="form-grid">
        <label class="check"><input type="checkbox" name="enabled" ${cfg.enabled ? "checked" : ""} ${canSet ? "" : "disabled"} /> Tự tạo khảo sát</label>
        <label class="check"><input type="checkbox" name="nps_enabled" ${cfg.nps_enabled ? "checked" : ""} ${canSet ? "" : "disabled"} /> Hỏi thêm câu giới thiệu bạn bè (NPS 0-10)</label>
        <label>Thời điểm tạo<select name="trigger" ${canSet ? "" : "disabled"}>${opt(L15.trigger, cfg.trigger)}</select></label>
        <label>Số ngày sau ngày bay<input type="number" min="0" max="60" name="days_after_flight" value="${esc(cfg.days_after_flight)}" ${canSet ? "" : "disabled"} /></label>
        <label>Hiện nút Google khi điểm từ<input type="number" min="1" max="5" name="min_rating_for_review" value="${esc(cfg.min_rating_for_review)}" ${canSet ? "" : "disabled"} /></label>
        <label>Link hết hạn sau (ngày)<input type="number" min="1" max="365" name="expires_days" value="${esc(cfg.expires_days)}" ${canSet ? "" : "disabled"} /></label>
        <label>Nhắc gửi khảo sát sau (ngày)<input type="number" min="0" max="30" name="remind_after_days" value="${esc(cfg.remind_after_days)}" ${canSet ? "" : "disabled"} /></label>
        <label class="full">Link đánh giá Google của Petvisa<input name="google_review_url" value="${esc(cfg.google_review_url)}" placeholder="https://g.page/r/.../review" ${canSet ? "" : "disabled"} /></label>
        <p class="small muted full">Trang khảo sát công khai ở đường dẫn /khao-sat/... cần Access Bypass giống /tra-cuu/ (xem HUONG-DAN-SETUP mục 17). Hiện gửi link bằng tay (sao chép), Zalo / email sẽ nối sau.</p>
        ${canSet ? `<div class="full row-actions"><button class="primary" type="submit">Lưu cài đặt</button></div>` : ""}
      </form></div>`;
  bindRowLinks(box);
  box.querySelectorAll("[data-svf]").forEach((b) => b.addEventListener("click", () => adminSurveys(box, b.dataset.svf).catch(showError)));
  const form = $("fSv");
  if (canSet) form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const body = {
      enabled: fd.get("enabled") === "on", nps_enabled: fd.get("nps_enabled") === "on", trigger: fd.get("trigger"),
      days_after_flight: Number(fd.get("days_after_flight")), min_rating_for_review: Number(fd.get("min_rating_for_review")),
      expires_days: Number(fd.get("expires_days")), remind_after_days: Number(fd.get("remind_after_days")), google_review_url: fd.get("google_review_url"),
    };
    try { await api("/api/surveys/settings", { method: "PUT", body: JSON.stringify(body) }); toast("Đã lưu cài đặt khảo sát"); } catch (err) { toast(err.message); }
  });
}

async function adminBackups(box) {
  const r = await api("/api/backups");
  const cfg = r.settings;
  const kb = (n) => fileSize(n || 0);
  box.innerHTML = `
    <div class="card"><div class="card-head"><h2 style="margin:0">Sao lưu dữ liệu</h2><button class="primary small" id="bkNow">Sao lưu ngay</button></div>
      <p>Lịch tự động: <strong>${esc(r.schedule)}</strong>. Giữ <strong>${esc(cfg.retention_weeks)} tuần</strong>. Lưu trên R2 ở thư mục <code>backups/YYYY-MM-DD/</code>.</p>
      <p class="small muted">Bản sao lưu gồm mọi bảng dữ liệu (SQL). Tệp và ảnh đã tải lên vẫn nằm trên R2, không nhân đôi. Cách khôi phục: HUONG-DAN-SETUP mục 17.4.</p>
      <div id="bkProgress"></div>
      ${r.data.length ? `<table><thead><tr><th>Ngày</th><th>Kiểu</th><th>Trạng thái</th><th class="num">Dòng</th><th class="num">Dung lượng</th><th>Thời gian</th><th></th></tr></thead><tbody>${r.data.map((b) =>
        `<tr><td><strong>${d(b.backup_date)}</strong></td><td>${b.trigger === "cron" ? "Tự động" : `Bấm tay${b.run_by_name ? ` · ${esc(b.run_by_name)}` : ""}`}</td>
        <td>${chip(L15.bkSt[b.status] || b.status, L15.bkCls[b.status])}${b.status === "running" ? `<br><span class="small muted">${b.cursor_table}/${b.total_tables} bảng</span>` : ""}${b.error ? `<br><span class="small" style="color:var(--danger)">${esc(b.error)}</span>` : ""}</td>
        <td class="num">${new Intl.NumberFormat("vi-VN").format(b.rows_total)}</td><td class="num">${kb(b.bytes_total)}</td>
        <td class="small">${dt(b.started_at)}${b.finished_at ? `<br>xong ${dt(b.finished_at)}` : ""}</td>
        <td class="row-actions-cell">${b.status === "done" ? `<button class="secondary small" data-bkdl="${esc(b.id)}" data-bkdate="${esc(b.backup_date)}">Tải restore.sql</button><button class="ghost small" data-bkman="${esc(b.id)}">Manifest</button>` : ""}
          ${b.status === "running" ? `<button class="secondary small" data-bkcont="${esc(b.id)}">Chạy tiếp</button>` : ""}
          ${b.status !== "deleted" ? `<button class="ghost small" data-bkdel="${esc(b.id)}">Xóa</button>` : ""}</td></tr>`).join("")}</tbody></table>` : `<p class="empty">Chưa có bản sao lưu.</p>`}
    </div>
    <div class="card" style="margin-top:16px"><h2 style="margin-top:0">Cài đặt sao lưu</h2>
      <form id="fBk" class="form-grid">
        <label class="check"><input type="checkbox" name="enabled" ${cfg.enabled ? "checked" : ""} /> Bật sao lưu tự động hằng tuần</label>
        <label>Giữ bản sao lưu (tuần)<input type="number" min="1" max="520" name="retention_weeks" value="${esc(cfg.retention_weeks)}" /></label>
        <label>Số dòng mỗi tệp<input type="number" min="50" max="5000" name="rows_per_chunk" value="${esc(cfg.rows_per_chunk)}" /></label>
        <label>Số tệp mỗi lượt chạy<input type="number" min="1" max="100" name="chunks_per_invocation" value="${esc(cfg.chunks_per_invocation)}" /></label>
        <p class="small muted full">Mỗi lượt chạy chỉ xử lý một phần để không vượt giới hạn CPU của Worker; cron chạy tiếp mỗi 5 phút cho tới khi xong. Gói Workers Free nên giữ số nhỏ.</p>
        <div class="full row-actions"><button class="primary" type="submit">Lưu cài đặt</button></div>
      </form></div>`;
  const reload = () => adminBackups(box).catch(showError);
  const drive = async (id, first) => {
    const prog = $("bkProgress");
    let res = first;
    for (let i = 0; i < 500 && res && res.status === "running"; i++) {
      if (prog) prog.innerHTML = `<div class="callout">Đang sao lưu: ${res.done_tables}/${res.total_tables} bảng, ${new Intl.NumberFormat("vi-VN").format(res.rows)} dòng...</div>`;
      res = (await post(`/api/backups/${id}/continue`)).data;
      if (res.busy) await new Promise((ok) => setTimeout(ok, 1500));
    }
    toast(res && res.status === "done" ? "Sao lưu xong" : `Trạng thái: ${res ? res.status : "?"}`);
    reload();
  };
  $("bkNow").addEventListener("click", async (e) => {
    e.target.disabled = true;
    try { const x = await post("/api/backups"); await drive(x.data.id, x.data); } catch (err) { toast(err.message); e.target.disabled = false; }
  });
  box.querySelectorAll("[data-bkcont]").forEach((b) => b.addEventListener("click", async () => { try { await drive(b.dataset.bkcont, { status: "running", done_tables: 0, total_tables: 0, rows: 0 }); } catch (err) { toast(err.message); } }));
  box.querySelectorAll("[data-bkdl]").forEach((b) => b.addEventListener("click", () => downloadFile(`/api/backups/${b.dataset.bkdl}/download`, `petvisa-crm-restore-${b.dataset.bkdate}.sql`).catch((err) => toast(err.message))));
  box.querySelectorAll("[data-bkman]").forEach((b) => b.addEventListener("click", () => openBlob15(`/api/backups/${b.dataset.bkman}/manifest`)));
  box.querySelectorAll("[data-bkdel]").forEach((b) => b.addEventListener("click", async () => {
    if (!(await pvConfirm("Xóa bản sao lưu này khỏi R2? Không khôi phục lại được."))) return;
    try { await api(`/api/backups/${b.dataset.bkdel}`, { method: "DELETE" }); toast("Đã xóa"); reload(); } catch (err) { toast(err.message); }
  }));
  $("fBk").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const body = { enabled: fd.get("enabled") === "on", retention_weeks: Number(fd.get("retention_weeks")), rows_per_chunk: Number(fd.get("rows_per_chunk")), chunks_per_invocation: Number(fd.get("chunks_per_invocation")) };
    try { await api("/api/backups/settings", { method: "PUT", body: JSON.stringify(body) }); toast("Đã lưu cài đặt sao lưu"); reload(); } catch (err) { toast(err.message); }
  });
}

initSearch15();
