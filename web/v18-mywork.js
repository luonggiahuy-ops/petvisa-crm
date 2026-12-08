/* v1.16 Giai đoạn 1: "Việc của tôi" + khối "Bước tiếp theo" trong chi tiết ca. */
(function () {
  VIEWS.mywork = () => renderMyWork();
  if (typeof MORE_ITEMS !== "undefined" && !MORE_ITEMS.some((x) => x[0] === "mywork")) {
    MORE_ITEMS.unshift(["mywork", "Việc của tôi", () => !isPartner()]);
  }
})();

const MW_KEY = "petvisa-mywork-scope";
function mwDays(due, today) {
  if (!due) return null;
  return Math.round((Date.parse(String(due).slice(0, 10) + "T00:00:00Z") - Date.parse(today + "T00:00:00Z")) / 86400e3);
}
function mwWhen(due, today) {
  const n = mwDays(due, today);
  if (n == null) return { text: "", cls: "" };
  if (n < 0) return { text: `Quá hạn ${-n} ngày · ${d(due)}`, cls: "over" };
  if (n === 0) return { text: "Hôm nay", cls: "today" };
  return { text: `Còn ${n} ngày · ${d(due)}`, cls: n <= 3 ? "soon" : "" };
}
function mwCaseLine(r) {
  return `${esc(r.case_number || "")} · ${esc(r.pet_name || "")} · ${esc(r.customer_name || "")}${r.destination_name ? ` · ${esc(r.destination_name)}` : ""}`;
}
const MW_DOC_STATUS = { missing: "Chưa có", requested: "Đã xin", received: "Đã nhận", in_review: "Đang kiểm", rejected: "Cần làm lại" };

async function renderMyWork() {
  const el = $("view-mywork");
  const admin = isAdmin();
  const scope = admin && localStorage.getItem(MW_KEY) === "all" ? "all" : "me";
  if (!el.querySelector(".pvw-wrap")) el.innerHTML = `<div class="pvw-wrap"><p class="muted">Đang tải...</p></div>`;
  const res = await api(`/api/my-work?scope=${scope}`);
  const x = res.data;
  const t = x.today;
  const head = `<div class="crm-page-head pvw-head"><div><h2>${ico("check-square", 20)} Việc của tôi</h2>
      <p>${scope === "all" ? "Toàn bộ ca đang mở của Petvisa." : "Theo các ca và việc giao cho bạn."} Bấm vào một dòng để mở ca.</p></div>
      ${admin ? `<div class="pvw-scope" role="group" aria-label="Phạm vi"><button type="button" class="pv18-chip ${scope === "me" ? "active" : ""}" data-scope="me">Của tôi</button><button type="button" class="pv18-chip ${scope === "all" ? "active" : ""}" data-scope="all">Tất cả</button></div>` : ""}
    </div>`;
  const stat = (k, n, label, cls) => `<a class="pvw-stat ${cls} ${n ? "" : "zero"}" href="#mywork" data-jump="${k}"><b>${n}</b><span>${label}</span></a>`;
  const stats = `<div class="pvw-stats">
      ${stat("over", x.counts.overdue, "Việc, mốc quá hạn", "danger")}
      ${stat("docs", x.counts.docs_overdue, "Giấy tờ quá hạn", "danger")}
      ${stat("docs", x.counts.docs_soon, "Giấy tờ 14 ngày tới", "warn")}
      ${stat("follow", x.counts.follow, "Ca cần theo dõi", "")}
    </div>`;
  const who = (r) => (scope === "all" && r.assignee_name ? ` · ${esc(r.assignee_name)}` : "");
  const overRows = x.overdue.map((r) => {
    const w = mwWhen(r.due, t);
    const kind = r.kind === "task" ? "Việc" : "Mốc";
    const done = r.kind === "task" && canWrite() ? `<button type="button" class="secondary small pvw-done" data-task="${esc(r.id)}" data-tcase="${esc(r.case_id)}">Xong</button>` : "";
    return `<li class="pvw-row" data-case="${esc(r.case_id)}" data-goto="${r.kind === "task" ? "" : "milestones"}" tabindex="0" role="button">
      <span class="pvw-main"><span class="pvw-kind">${kind}</span><strong>${esc(r.title || "")}</strong><span class="pvw-sub">${mwCaseLine(r)}${who(r)}</span></span>
      <span class="pvw-when ${w.cls}">${esc(w.text)}</span>${done}</li>`;
  }).join("");
  const docRows = x.docs.map((r) => {
    const w = mwWhen(r.due, t);
    return `<li class="pvw-row" data-case="${esc(r.case_id)}" data-goto="checklist" tabindex="0" role="button">
      <span class="pvw-main"><span class="pvw-kind doc">${esc(MW_DOC_STATUS[r.status] || r.status || "")}</span><strong>${esc(r.title || "")}</strong><span class="pvw-sub">${mwCaseLine(r)}${r.travel_date ? ` · bay ${d(r.travel_date)}` : ""}</span></span>
      <span class="pvw-when ${w.cls}">${esc(w.text)}</span></li>`;
  }).join("");
  const followRows = x.follow.map((r) => {
    const tags = [];
    const p = Number(r.priority_score || 0);
    if (p >= 45) tags.push(`<span class="pv18-prio high">Gấp</span>`);
    else if (p >= 25) tags.push(`<span class="pv18-prio mid">Cần chú ý</span>`);
    const fd = mwDays(r.travel_date, t);
    if (fd != null && fd >= 0 && fd <= 14) tags.push(`<span class="pvw-tag soon">${ico("plane", 12)} ${fd === 0 ? "Bay hôm nay" : `Bay còn ${fd} ngày`}</span>`);
    if (!r.travel_date) tags.push(`<span class="pvw-tag">Chưa có ngày bay</span>`);
    if (Number(r.overdue_docs)) tags.push(`<span class="pvw-tag over">${r.overdue_docs} giấy tờ quá hạn</span>`);
    else if (Number(r.missing_docs)) tags.push(`<span class="pvw-tag">Thiếu ${r.missing_docs} giấy tờ</span>`);
    if (Number(r.overdue_tasks) || Number(r.overdue_milestones)) tags.push(`<span class="pvw-tag over">Có việc quá hạn</span>`);
    if (Number(r.days_idle) >= x.stale_days) tags.push(`<span class="pvw-tag idle">${ico("clock", 12)} ${r.days_idle} ngày chưa cập nhật</span>`);
    return `<li class="pvw-row" data-case="${esc(r.case_id)}" tabindex="0" role="button">
      <span class="pvw-main"><strong>${esc(r.case_number)} · ${esc(r.pet_name || "")}</strong><span class="pvw-sub">${esc(r.customer_name || "")}${r.destination_name ? ` · ${esc(r.destination_name)}` : ""} · ${esc(L.stage[r.stage] || r.stage || "")}</span>
      <span class="pvw-tags">${tags.join("")}</span></span>
      <span class="pvw-go" aria-hidden="true">${ico("chevron-right", 16)}</span></li>`;
  }).join("");
  const sec = (id, title, rows, empty) => `<section class="card pvw-sec" id="pvw-${id}"><h3>${title}</h3>${rows ? `<ul class="pvw-list">${rows}</ul>` : `<p class="empty">${empty}</p>`}</section>`;
  const claimRows = (x.unclaimed_cases || []).map((r) => `<li class="pvw-row" data-case="${esc(r.case_id)}" tabindex="0" role="button">
      <span class="pvw-main"><strong>${esc(r.case_number)} · ${esc(r.pet_name || "")}</strong><span class="pvw-sub">${esc(r.customer_name || "")}${r.destination_name ? ` · ${esc(r.destination_name)}` : ""} · ${esc((L.stage && L.stage[r.stage]) || r.stage || "")}</span></span>
      <button type="button" class="primary small pvw-claim" data-claim="${esc(r.case_id)}">Nhận ca</button></li>`).join("");
  const unBar = Number(x.unclaimed || 0)
    ? `<div class="pvw-unassigned">${ico("alert", 15)} <span><b>${x.unclaimed}</b> ca chưa nhận (chưa có phụ trách chính)</span><button type="button" class="secondary small" id="pvwUnclaimed">Xem danh sách ca</button></div>`
    : (Number(x.unassigned || 0)
      ? `<div class="pvw-unassigned">${ico("alert", 15)} <span><b>${x.unassigned}</b> ca chưa giao Sales phụ trách</span><button type="button" class="secondary small" id="pvwUnassigned">Xem và giao</button></div>`
      : "");
  el.innerHTML = `<div class="pvw-wrap">${head}${unBar}${stats}
    ${Number(x.unclaimed || 0) ? sec("claim", "Ca chưa nhận", claimRows, "Không có ca chưa nhận.") : ""}
    ${sec("over", "Việc và mốc quá hạn", overRows, "Không có việc quá hạn.")}
    ${sec("docs", "Giấy tờ quá hạn và sắp đến hạn (14 ngày)", docRows, "Không có giấy tờ đến hạn.")}
    ${sec("follow", "Ca cần theo dõi", followRows, `Không có ca cần chú ý. Ca được đưa vào đây khi bay trong 14 ngày, thiếu giấy tờ, có việc quá hạn hoặc ${x.stale_days} ngày chưa cập nhật.`)}
  </div>`;
  const uc = $("pvwUnclaimed");
  if (uc) uc.addEventListener("click", () => { if (typeof pvCasesFilter === "function") pvCasesFilter("unclaimed", "1"); location.hash = "#cases"; });
  const ub = $("pvwUnassigned");
  if (ub) ub.addEventListener("click", () => { if (typeof pvCasesFilter === "function") pvCasesFilter("sales", "none"); location.hash = "#cases"; });
  el.querySelectorAll(".pvw-claim").forEach((b) => b.addEventListener("click", async (e) => {
    e.stopPropagation();
    try { if (typeof pvClaimCase === "function") await pvClaimCase(b.dataset.claim); toast("Đã nhận ca"); renderMyWork().catch(showError); openCase(b.dataset.claim).catch(showError); }
    catch (err) { toast(err.message || err); }
  }));
  el.querySelectorAll("[data-scope]").forEach((b) => b.addEventListener("click", () => { localStorage.setItem(MW_KEY, b.dataset.scope); renderMyWork().catch(showError); }));
  el.querySelectorAll("[data-jump]").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); const s = $(`pvw-${a.dataset.jump}`); if (s) s.scrollIntoView({ behavior: "smooth", block: "start" }); }));
  const open = (row) => openCaseAt(row.dataset.case, row.dataset.goto);
  el.querySelectorAll(".pvw-row").forEach((row) => {
    row.addEventListener("click", (e) => { if (e.target.closest(".pvw-done")) return; open(row); });
    row.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(row); } });
  });
  el.querySelectorAll(".pvw-done").forEach((b) => b.addEventListener("click", async (e) => {
    e.stopPropagation();
    try { await patch(`/api/cases/${b.dataset.tcase}/tasks/${b.dataset.task}`, { status: "done" }); toast("Đã xong việc"); renderMyWork().catch(showError); } catch (err) { toast(err.message); }
  }));
}

/** Mở ca rồi cuộn tới phần cần làm (checklist / mốc thời gian). */
async function openCaseAt(id, where) {
  if (where === "checklist") state.scrollToChecklist = true;
  await openCase(id);
  if (where === "milestones") mwScrollTo(/Mốc thời gian/);
}
function mwScrollTo(re) {
  const body = $("drawerBody");
  if (!body) return;
  const h = [...body.querySelectorAll("h3")].find((n) => re.test(n.textContent || ""));
  if (h) h.scrollIntoView({ behavior: "smooth", block: "start" });
}

/* ---------- Bước tiếp theo ---------- */
function nextSteps(c) {
  if (!c || c.archived_at || Number(c.is_cancelled) || c.stage === "complete") return [];
  const today = todayVN();
  const items = [];
  const ck = (c.checklist || []).filter((i) => Number(i.is_required) && !["verified", "not_applicable"].includes(i.status));
  const due = (i) => (c.travel_date && i.due_days_before_flight != null ? new Date(Date.parse(c.travel_date.slice(0, 10) + "T00:00:00Z") - Number(i.due_days_before_flight) * 86400e3).toISOString().slice(0, 10) : null);
  const overDocs = ck.filter((i) => { const x = due(i); return x && x < today; });
  const tasks = (c.tasks || []).filter((x) => ["open", "in_progress"].includes(x.status) && x.due_at && String(x.due_at).slice(0, 10) <= today);
  const ms = (c.milestones || []).filter((m) => !m.actual_date && m.planned_date && m.planned_date < today);
  if (!c.pet_id) items.push({ w: 100, cls: "danger", text: "Ca chưa gắn bé", btn: "Đổi", act: "pet" });
  if (overDocs.length) items.push({ w: 90, cls: "danger", text: `Còn thiếu ${ck.length} giấy tờ, ${overDocs.length} quá hạn: ${overDocs.slice(0, 2).map((i) => i.label).join(", ")}${overDocs.length > 2 ? "..." : ""}`, btn: "Cập nhật giấy tờ", act: "checklist" });
  if (tasks.length) items.push({ w: 85, cls: "danger", text: `Việc ${String(tasks[0].due_at).slice(0, 10) < today ? "quá hạn" : "hôm nay"}: ${tasks[0].title}${tasks.length > 1 ? ` (và ${tasks.length - 1} việc khác)` : ""}`, btn: "Đánh dấu xong", act: "task", task: tasks[0].id });
  if (ms.length) items.push({ w: 80, cls: "danger", text: `Mốc quá hạn: ${ms[0].label}${ms.length > 1 ? ` (và ${ms.length - 1} mốc khác)` : ""}`, btn: "Cập nhật mốc", act: "milestones" });
  if (c.destination_template_id === "dst_other" && (!c.destination_country_code || c.destination_country_code === "XX")) items.push({ w: 75, cls: "warn", text: "Chưa rõ nước đến", btn: "Chọn sân bay đến", act: "route" });
  if (!c.travel_date) items.push({ w: 70, cls: "warn", text: "Chưa có ngày bay", btn: "Nhập ngày bay", act: "flight" });
  if (ck.length && !overDocs.length) items.push({ w: 60, cls: "warn", text: `Còn thiếu ${ck.length} giấy tờ bắt buộc`, btn: "Cập nhật giấy tờ", act: "checklist" });
  const nexts = typeof suggestStages === "function" ? suggestStages(c.stage) : [];
  if ((c.checklist || []).length && !ck.length && !tasks.length && !ms.length && nexts.length) items.push({ w: 50, cls: "ok", text: "Đủ giấy tờ bắt buộc: có thể chuyển giai đoạn", btn: "Chuyển giai đoạn", act: "stage" });
  if (!(c.checklist || []).length && c.destination_template_id === "dst_other") items.push({ w: 40, cls: "warn", text: "Checklist đang trống (nước chưa có bộ yêu cầu)", btn: "Thêm giấy tờ", act: "checklist" });
  return items.sort((a, b) => b.w - a.w).slice(0, 3);
}

function renderNextSteps(c) {
  const body = $("drawerBody");
  if (!body) return;
  const old = body.querySelector(".pvn-box");
  if (old) old.remove();
  const items = nextSteps(c);
  if (!items.length) return;
  const w = canWrite();
  const box = document.createElement("section");
  box.className = "pvn-box";
  box.setAttribute("aria-label", "Bước tiếp theo");
  box.innerHTML = `<h3>Bước tiếp theo</h3><ol class="pvn-list">${items.map((it, i) => `<li class="pvn-item ${it.cls}"><span class="pvn-n">${i + 1}</span><span class="pvn-text" title="${esc(it.text)}">${esc(it.text)}</span>${w ? `<button type="button" class="pvn-act ${it.cls === "ok" ? "primary" : "secondary"} small" data-pvn="${i}">${esc(it.btn)}</button>` : ""}</li>`).join("")}</ol>`;
  const banner = body.querySelector(".arch-banner");
  if (banner && banner.parentNode === body) banner.after(box); else body.insertBefore(box, body.firstChild);
  box.querySelectorAll("[data-pvn]").forEach((b) => b.addEventListener("click", async () => {
    const it = items[Number(b.dataset.pvn)];
    if (it.act === "checklist") { const h = $("caseChecklist") || [...body.querySelectorAll("h3")].find((n) => /Checklist/.test(n.textContent || "")); if (h) h.scrollIntoView({ behavior: "smooth", block: "start" }); }
    else if (it.act === "milestones") mwScrollTo(/Mốc thời gian/);
    else if (it.act === "route" && typeof openRouteForm === "function") openRouteForm(c);
    else if (it.act === "flight") openFlightDateForm(c);
    else if (it.act === "pet" && $("btnCasePet")) $("btnCasePet").click();
    else if (it.act === "stage") { const s = document.querySelector(".pv-stagebar") || $("nextStage"); if (s) { s.scrollIntoView({ behavior: "smooth", block: "center" }); if (s.focus) s.focus(); s.classList.add("pvn-flash"); setTimeout(() => s.classList.remove("pvn-flash"), 1600); } }
    else if (it.act === "task") {
      try { await patch(`/api/cases/${c.id}/tasks/${it.task}`, { status: "done" }); toast("Đã xong việc"); openCase(c.id).catch(showError); } catch (err) { toast(err.message); }
    }
  }));
}

function openFlightDateForm(c) {
  openModal("Ngày bay dự kiến", `<form id="fFlightDate" class="form-grid">
      <label class="full">Ngày bay<input type="date" name="travel_date" required value="${esc(c.travel_date || "")}" /></label>
      <p class="small muted full">Hạn của từng giấy tờ được tính lùi từ ngày bay.</p>
      <div class="full row-actions"><button class="primary" type="submit">Lưu</button></div></form>`);
  $("fFlightDate").addEventListener("submit", async (e) => {
    e.preventDefault();
    try { await patch(`/api/cases/${c.id}`, { travel_date: new FormData(e.target).get("travel_date") }); closeModal(); toast("Đã lưu ngày bay"); openCase(c.id).catch(showError); refresh(); }
    catch (err) { modalError(err); }
  });
}

(function hookNextSteps() {
  const orig = window.openCase;
  if (typeof orig !== "function" || orig._pvNext) return;
  const wrapped = async function (id) {
    const r = await orig.apply(this, arguments);
    try { if (state.currentCase && state.currentCase.id === id) renderNextSteps(state.currentCase); } catch { /* không chặn mở ca */ }
    return r;
  };
  wrapped._pvNext = true;
  Object.keys(orig).forEach((k) => { wrapped[k] = orig[k]; });
  window.openCase = wrapped;
})();
