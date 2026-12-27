/* Petvisa CRM — giao diện nội bộ (vanilla JS, không cần build). */
const DEV_USERS = [
  { email: "admin@petvisa.local", label: "Admin" },
  { email: "sales@petvisa.local", label: "Sales" },
  { email: "docs@petvisa.local", label: "Giấy tờ" },
  { email: "ops@petvisa.local", label: "Vận hành" },
  { email: "viewer@petvisa.local", label: "Viewer nội bộ" },
  { email: "partner@petvisa.local", label: "Đối tác / phòng khám" },
  { email: "ketoan@petvisa.local", label: "Kế toán" },
];

const L = {
  stage: {
    lead: "Tiếp nhận", consult_quote: "Tư vấn, báo giá", deposit: "Đặt cọc", documents: "Giấy tờ",
    operation: "Vận hành", flight: "Bay", complete: "Hoàn tất",
  },
  stageColor: {
    lead: "#f3c8a5", consult_quote: "#f0a868", deposit: "#e8823f", documents: "#c2410c",
    operation: "#7a3e12", flight: "#2d5f8a", complete: "#2f7a4f",
  },
  role: { admin: "Admin", sales: "Sales", document_staff: "Giấy tờ", operation: "Vận hành", viewer: "Viewer", accountant: "Kế toán" },
  source: { zalo_oa: "Zalo OA", facebook: "Facebook", website: "Website", referral: "Giới thiệu", other: "Khác" },
  custStatus: { lead: "Khách mới", active: "Đang làm", inactive: "Tạm ngưng", lost: "Đã mất" },
  species: { dog: "Chó", cat: "Mèo", other: "Khác" },
  sex: { male: "Đực", female: "Cái", unknown: "Chưa rõ" },
  relation: { primary: "Ba mẹ chính", co_owner: "Đồng sở hữu", receiver: "Người nhận hộ", other: "Khác" },
  deposit: { none: "Chưa cọc", deposited: "Đã cọc", paid_full: "Đã thanh toán đủ" },
  custody: {
    staff: "Nhân viên Petvisa", customer: "Khách hàng", vet_clinic: "Phòng khám thú y",
    authority: "Chi cục Chăn nuôi và Thú y", airline_agent: "Hãng bay / đại lý", courier: "Chuyển phát",
    other: "Khác", unknown: "Chưa ghi nhận",
  },
  ticketType: {
    doc_issue: "Hồ sơ thiếu / sai", pet_health: "Sức khỏe bé", titer_lab: "Titer / xét nghiệm",
    flight_airline: "Chuyến bay / hãng", payment: "Thanh toán", other: "Khác",
  },
  priority: { low: "Thấp", normal: "Bình thường", high: "Cao", urgent: "Khẩn" },
  ticketStatus: { open: "Mới", in_progress: "Đang xử lý", waiting_customer: "Chờ khách", resolved: "Đã giải quyết", closed: "Đã đóng" },
  docStatus: { uploaded: "Đã tải", in_review: "Đang kiểm tra", approved: "Đạt", rejected: "Không đạt", expired: "Hết hạn" },
  service: { relocation: "Trọn gói", passport: "Hộ chiếu / giấy tờ", ticket_only: "Chỉ vé", pet_space: "Chỗ cho bé", other: "Khác" },
  travelMode: { tbd: "Chưa chốt", petc: "Cabin (PETC)", avih: "Hành lý ký gửi (AVIH)", cargo: "Cargo" },
  payKind: { deposit: "Cọc", balance: "Thanh toán còn lại", extra: "Phát sinh", ticket: "Vé", refund: "Hoàn tiền", other: "Khác" },
  field: {
    quote_amount: "Báo giá", currency: "Tiền tệ", quote_date: "Ngày báo giá", deposit_status: "Trạng thái cọc",
    deposit_amount: "Số tiền cọc", deposit_date: "Ngày cọc", paid_full_date: "Ngày thanh toán đủ",
  },
};

// Chỉ để thử local: ?dev_email=... đổi email giả lập. Máy chủ chỉ đọc X-Dev-Email khi DEV_BYPASS_AUTH=true (prod là false).
(function devEmailFromQuery() {
  try {
    const q = new URLSearchParams(location.search).get("dev_email");
    if (q) localStorage.setItem("petvisa-dev-email", q);
  } catch { /* bỏ qua */ }
})();
const state = {
  email: localStorage.getItem("petvisa-dev-email") || "admin@petvisa.local",
  me: null,
  devBypass: false,
  staff: [],
  destinations: [],
  partners: [],
  view: "dashboard",
  calMonth: null,
};

const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const opt = (map, sel, blank) =>
  (blank !== undefined ? `<option value="">${esc(blank)}</option>` : "") +
  Object.entries(map).map(([k, v]) => `<option value="${esc(k)}" ${k === sel ? "selected" : ""}>${esc(v)}</option>`).join("");

function apiUrl(path) {
  return `${(window.PETVISA_API_BASE || "").replace(/\/$/, "")}${path}`;
}

async function api(path, options = {}) {
  const headers = new Headers(options.headers || {});
  if (!headers.has("X-Dev-Email")) headers.set("X-Dev-Email", state.email);
  if (options.body && !(options.body instanceof FormData) && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const res = await fetch(apiUrl(path), { ...options, headers, credentials: "include" });
  const isJson = (res.headers.get("content-type") || "").includes("application/json");
  const data = isJson ? await res.json() : null;
  if (!res.ok) {
    const err = new Error((data && data.error) || `Lỗi ${res.status}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}
const post = (p, body) => api(p, { method: "POST", body: JSON.stringify(body || {}) });
const patch = (p, body) => api(p, { method: "PATCH", body: JSON.stringify(body || {}) });
/* v1.48: tạo ca; nếu bé đã có ca đang mở thì hỏi lại trước khi tạo thêm. */
async function pvPostCase(body) {
  try {
    return await post("/api/cases", body);
  } catch (err) {
    if (!(err.status === 409 && err.data && err.data.code === "open_case_exists")) throw err;
    const list = (err.data.cases || []).map((c) => `• ${c.case_number} (${(L.stage && L.stage[c.current_stage]) || c.current_stage})`).join("\n");
    if ((await pvConfirm(`${err.message}\n${list}\n\nCó thể đây là ca trùng. Vẫn tạo ca mới?`))) {
      return post("/api/cases", { ...body, confirm_duplicate: true });
    }
    const e = new Error("Chưa tạo ca mới vì bé đã có ca đang mở.");
    e.cancelled = true;
    throw e;
  }
}

function showError(err) { $("error").textContent = err ? err.message || String(err) : ""; }
function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.add("show");
  setTimeout(() => t.classList.remove("show"), 2200);
}

function money(n, cur) {
  if (n === null || n === undefined || n === "") return "—";
  const c = cur || "VND";
  const s = new Intl.NumberFormat("vi-VN").format(Number(n));
  return c === "VND" ? `${s} đ` : `${s} ${c}`;
}
function tallyFormLabel(code, formId, formName) {
  const c = String(code || "");
  const id = String(formId || "");
  if (c === "tally_en" || id === "pexZzZ") return "Form Tally tiếng Anh" + (id ? " (" + id + ")" : "");
  if (c === "tally_vi" || id === "MeZzyE") return "Form Tally tiếng Việt" + (id ? " (" + id + ")" : "");
  if (c === "tally_checklist" || id === "X55EpV") return "Tally checklist" + (id ? " (" + id + ")" : "");
  return formName || (c ? "Form Tally (" + c + ")" : "Form Tally");
}

function d(v) {
  if (!v) return "—";
  let s = String(v);
  if (s.length > 10 && s.includes("T")) {
    const t = Date.parse(s);
    if (!isNaN(t)) s = new Date(t + 7 * 3600e3).toISOString();
  }
  s = s.slice(0, 10);
  const [y, m, dd] = s.split("-");
  return dd ? `${dd}/${m}/${y}` : s;
}
function dt(v) {
  if (!v) return "—";
  const t = new Date(v);
  if (isNaN(t)) return d(v);
  return t.toLocaleString("vi-VN", { timeZone: "Asia/Bangkok", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
function todayVN() { return new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10); }

function chip(text, cls = "") { return `<span class="chip ${cls}">${esc(text)}</span>`; }
const stageChip = (s) => chip(L.stage[s] || s, s === "complete" ? "ok" : s === "flight" ? "info" : "");
const depositChip = (s) => chip(L.deposit[s] || "Chưa cọc", s === "paid_full" ? "ok" : s === "deposited" ? "info" : "warn");
const priorityChip = (p) => chip(L.priority[p] || p, p === "urgent" ? "danger" : p === "high" ? "warn" : p === "low" ? "grey" : "info");
const ticketStatusChip = (s) => chip(L.ticketStatus[s] || s, s === "resolved" || s === "closed" ? "ok" : s === "waiting_customer" ? "warn" : s === "open" ? "danger" : "info");

const role = () => (state.me ? state.me.role : "viewer");
const isPartner = () => state.me && state.me.role === "viewer" && state.me.user_kind === "partner";
/** Quyền hiệu lực từ /api/me (ma trận phân quyền do Admin chỉnh). */
const can = (p) => Boolean(state.me) && (state.me.role === "admin" || (state.me.permissions || []).includes(p));
const canWrite = () => can("records.edit");
const canMoney = () => can("money.view");
const canMoneyEdit = () => can("money.edit");
const canOpenCase = () => can("cases.create");
const canSeeTickets = () => can("tickets.view");
const canTicket = () => canSeeTickets() && (can("tickets.edit") || can("tickets.edit_payment"));
const canUpload = () => can("documents.upload");
const canDeleteFile = () => can("documents.delete");
const isAdmin = () => role() === "admin";

/** Tải tệp qua fetch (gửi kèm header xác thực), rồi mở hộp lưu của trình duyệt. */
async function downloadFile(path, fallbackName) {
  const headers = new Headers();
  headers.set("X-Dev-Email", state.email);
  const res = await fetch(apiUrl(path), { headers, credentials: "include" });
  if (!res.ok) {
    let msg = `Lỗi ${res.status}`;
    try { msg = (await res.json()).error || msg; } catch { /* không phải JSON */ }
    throw new Error(msg);
  }
  const ct = res.headers.get("content-type") || "";
  if (ct.includes("application/json")) {
    const j = await res.json();
    if (j.data && j.data.url) window.open(j.data.url, "_blank", "noopener");
    return;
  }
  const blob = await res.blob();
  const cd = res.headers.get("content-disposition") || "";
  const m = /filename\*=UTF-8''([^;]+)/.exec(cd) || /filename="([^"]+)"/.exec(cd);
  const name = m ? decodeURIComponent(m[1]) : fallbackName || "tep";
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

function fileSize(n) {
  if (n == null) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** Hiển thị số tiền gốc + quy đổi VND khi là ngoại tệ. */
function moneyFx(amount, cur, vnd, rate) {
  if (amount == null || amount === "") return "—";
  if (!cur || cur === "VND") return money(amount, "VND");
  const conv = vnd != null ? `≈ ${money(vnd, "VND")}` : "chưa quy đổi (thiếu tỷ giá)";
  return `${money(amount, cur)} <span class="small muted">${conv}${rate ? ` · 1 ${cur} = ${new Intl.NumberFormat("vi-VN").format(rate)} đ` : ""}</span>`;
}

function custodyText(r) {
  if (!r.custody_holder_type) return L.custody.unknown;
  if (r.custody_holder_type === "staff") return r.custody_holder_user_name || L.custody.staff;
  return `${L.custody[r.custody_holder_type] || r.custody_holder_type}${r.custody_holder_name ? ": " + r.custody_holder_name : ""}`;
}

function bindRowLinks(root) {
  root.querySelectorAll("[data-case]").forEach((n) => n.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); openCase(n.dataset.case).catch(showError); }));
  root.querySelectorAll("[data-ticket]").forEach((n) => n.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); openTicket(n.dataset.ticket).catch(showError); }));
  root.querySelectorAll("[data-customer]").forEach((n) => n.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); openCustomer(n.dataset.customer).catch(showError); }));
  root.querySelectorAll("[data-pet]").forEach((n) => n.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); openPet(n.dataset.pet).catch(showError); }));
}

/* ---------------------------------------------------------------- Router */
const VIEWS = {
  dashboard: () => renderDashboard(),
  customers: () => renderCustomers(),
  cases: () => renderCases(),
  tickets: () => renderTickets(),
  calendar: () => renderCalendar(),
  gantt: () => renderGantt(),
  tally: () => renderTally(),
  admin: () => renderAdmin(),
  commissions: () => renderCommissions(),
  finance: () => renderFinance(),
};

/* v1.80: "Bé" + tên, không lặp khi tên bé đã bắt đầu bằng "Bé" (ví dụ "Bé Na") */
function pvBe(name) {
  const n = String(name == null ? "" : name).trim();
  return /^bé\s/i.test(n) ? n : `Bé ${n}`;
}
function pvbe(name) { const t = pvBe(name); return "b" + t.slice(1); }
function hashView() {
  const raw = (location.hash || "").slice(1);
  const qi = raw.indexOf("?");
  return qi >= 0 ? raw.slice(0, qi) : raw;
}
function go() {
  let v = hashView() || (typeof defaultView === "function" ? defaultView() : "customers");
  if (v === "mywork") {
    try { localStorage.setItem("petvisa-today-scope", "me"); } catch (_) {}
    try { history.replaceState(null, "", "#today?scope=me&from=work"); } catch (_) { location.hash = "#today?scope=me&from=work"; }
    v = "today";
  }
  if (v === "doctpl") {
    state.adminTab = "doctpl";
    try { history.replaceState(null, "", "#admin"); } catch (_) {}
    v = "admin";
  }
  state.view = VIEWS[v] && tabAllowed(v) ? v : (typeof defaultView === "function" ? defaultView() : "customers");
  document.querySelectorAll(".view").forEach((el) => el.classList.toggle("active", el.id === `view-${state.view}`));
  document.querySelectorAll("#tabs a").forEach((a) => a.classList.toggle("active", a.dataset.view === state.view));
  showError(null);
  VIEWS[state.view]().catch(showError);
}
function refresh() { VIEWS[state.view]().catch(showError); }

/* ---------------------------------------------------------------- Dashboard */
async function renderDashboard() {
  const el = $("view-dashboard");
  const res = await api("/api/dashboard");
  const x = res.data;
  const stageMap = Object.fromEntries((x.stage_counts || []).map((r) => [r.stage, r.n]));
  const totalOpen = Object.entries(stageMap).filter(([k]) => k !== "complete").reduce((a, [, n]) => a + n, 0);
  const maxStage = Math.max(1, ...Object.values(stageMap));
  const tk = x.tickets;
  const pr = Object.fromEntries(((tk && tk.by_priority) || []).map((r) => [r.priority, r.n]));
  const openTickets = Object.values(pr).reduce((a, b) => a + b, 0);
  const quotes = x.money ? x.money.quotes_this_month || [] : [];
  const outstanding = x.money ? x.money.outstanding_balance || [] : [];
  const kpis = [
    ["Ca đang chạy", totalOpen, `${stageMap.complete || 0} đã hoàn tất`],
    ["Bay trong 14 ngày", x.flights.next_14_days, `${x.flights.next_30_days} ca trong 30 ngày`],
  ];
  if (tk) {
    kpis.push(["Phản ánh đang mở", openTickets, tk.mine != null ? `${tk.mine} phản ánh giao cho tôi` : ""]);
    kpis.push(["Phản ánh quá hạn", tk.overdue, "Cần xử lý ngay", tk.overdue > 0]);
  }
  if (x.compliance) kpis.push(["Chưa đạt điều kiện nhập cảnh", x.compliance.counts.red, `${x.compliance.counts.yellow} ca cần chú ý`, x.compliance.counts.red > 0]);
  if (x.flights_not_ready) kpis.push(["Bay 7 ngày chưa sẵn sàng", x.flights_not_ready.length, "Thiếu giấy tờ hoặc chưa đạt điều kiện", x.flights_not_ready.length > 0]);
  if (x.deposits_pending) kpis.push(["Chờ cọc", x.deposits_pending.count, "Đã báo giá, chưa cọc"]);
  if (x.money) {
    kpis.push([
      "Báo giá tháng này",
      quotes.length ? quotes.map((q) => money(q.total, q.currency)).join(" + ") : "0 đ",
      `${quotes.reduce((a, q) => a + q.n, 0)} báo giá từ ${d(x.money.month_start)}${quotes.some((q) => q.foreign_n) ? ` · ${quotes.reduce((a, q) => a + (q.foreign_n || 0), 0)} ca ngoại tệ đã quy đổi` : ""}${quotes.some((q) => q.unconverted) ? ` · ${quotes.reduce((a, q) => a + (q.unconverted || 0), 0)} ca thiếu tỷ giá` : ""}`,
    ]);
    kpis.push(["Còn phải thu", outstanding.length ? outstanding.map((q) => money(q.total, q.currency)).join(" + ") : "0 đ", "Ca đã cọc, chưa thanh toán đủ"]);
  }
  kpis.push(...kpisV15(x));
  const kpiHtml = kpis.map(([l, v, s, alert]) =>
    `<div class="card kpi ${alert ? "alert" : ""}"><div class="label">${esc(l)}</div><div class="value">${esc(v)}</div><div class="sub">${esc(s || "")}</div></div>`).join("");
  const stageHtml = Object.keys(L.stage).map((s) =>
    `<div class="bar-row"><span>${esc(L.stage[s])}</span><div class="bar-track"><div class="bar-fill" style="width:${((stageMap[s] || 0) / maxStage) * 100}%;background:${L.stageColor[s]}"></div></div><strong>${stageMap[s] || 0}</strong></div>`).join("");
  const ticketHtml = !tk ? "" : tk.top.length
    ? `<ul class="list">${tk.top.map((t) => {
        const late = t.due_date && t.due_date < x.today;
        return `<li class="clickable" data-ticket="${esc(t.id)}"><span><strong>${esc(t.ticket_number)}</strong> ${esc(t.title)}<br><span class="small muted">${esc(t.case_number || "")} ${esc(t.pet_name || "")} · ${esc(L.ticketType[t.ticket_type] || "")} · ${esc(t.assignee_name || "chưa giao")}</span></span><span>${priorityChip(t.priority)}<br><span class="small ${late ? "" : "muted"}" style="${late ? "color:var(--danger);font-weight:700" : ""}">Hạn ${d(t.due_date)}</span></span></li>`;
      }).join("")}</ul>`
    : `<p class="empty">Không có phản ánh đang mở.</p>`;
  const flightHtml = x.flights.list.length
    ? `<table><thead><tr><th>Ngày bay</th><th>Ca</th><th>Bé / khách</th><th>Điểm đến</th><th>Giai đoạn</th></tr></thead><tbody>${x.flights.list.map((f) =>
        `<tr class="clickable" data-case="${esc(f.id)}"><td><strong>${d(f.travel_date)}</strong><br><span class="small muted">còn ${f.days_left} ngày</span></td><td>${esc(f.case_number)}</td><td>${esc(f.pet_name)}<br><span class="small muted">${esc(f.customer_name)}</span></td><td>${esc(f.destination_name || "")}</td><td>${stageChip(f.stage)}</td></tr>`).join("")}</tbody></table>`
    : `<p class="empty">Chưa có ca nào bay trong 30 ngày tới.</p>`;
  const custodyHtml = x.custody.length
    ? `<ul class="list">${x.custody.map((cu) => `<li><span>${esc(L.custody[cu.holder_type] || cu.holder_type)}${cu.holder_name ? `: <strong>${esc(cu.holder_name)}</strong>` : ""}</span><strong>${cu.n}</strong></li>`).join("")}</ul>`
    : `<p class="empty">Chưa có dữ liệu.</p>`;
  const depHtml = !x.deposits_pending ? "" : x.deposits_pending.list.length
    ? `<table><thead><tr><th>Ca</th><th>Bé / khách</th><th>Giai đoạn</th>${x.money ? '<th class="num">Báo giá</th>' : ""}<th>Ngày báo giá</th></tr></thead><tbody>${x.deposits_pending.list.map((r) =>
        `<tr class="clickable" data-case="${esc(r.id)}"><td>${esc(r.case_number)}</td><td>${esc(r.pet_name)}<br><span class="small muted">${esc(r.customer_name)}</span></td><td>${stageChip(r.stage)}</td>${x.money ? `<td class="num">${moneyFx(r.quote_amount, r.currency, r.quote_amount_vnd)}</td>` : ""}<td>${d(r.quote_date)}</td></tr>`).join("")}</tbody></table>`
    : `<p class="empty">Không có ca chờ cọc.</p>`;
  const cards = [
    `<div class="card"><div class="card-head"><h2>Ca theo giai đoạn</h2><a href="#cases">Xem ca</a></div><div class="bars">${stageHtml}</div></div>`,
    tk ? `<div class="card"><div class="card-head"><h2>Phản ánh cần chú ý</h2><span class="small muted">Khẩn ${pr.urgent || 0} · Cao ${pr.high || 0} · Thường ${pr.normal || 0} · Thấp ${pr.low || 0}</span></div>${ticketHtml}</div>` : "",
    `<div class="card"><div class="card-head"><h2>Sắp bay (30 ngày)</h2><a href="#calendar">Mở lịch</a></div>${flightHtml}</div>`,
    `<div class="card"><div class="card-head"><h2>Hồ sơ gốc đang ở đâu</h2></div>${custodyHtml}</div>`,
    x.deposits_pending ? `<div class="card"><div class="card-head"><h2>Đã báo giá, chưa cọc</h2></div>${depHtml}</div>` : "",
    ...dashboardV14Cards(x),
    ...dashboardV15Cards(x),
    x.commissions ? `<div class="card"><div class="card-head"><h2>HH/CK</h2><a href="#commissions">Chi tiết</a></div>${renderCommissionSummary(x.commissions)}</div>` : "",
  ].filter(Boolean);
  el.innerHTML = `
    <div class="grid k">${kpiHtml}</div>
    <div class="grid two" style="margin-top:16px">${cards.join("")}</div>`;
  bindRowLinks(el);
  bindDashboardV15(el);
}

function renderCommissionSummary(cm) {
  if (!cm) return `<p class="empty">Không hiển thị với tài khoản này.</p>`;
  const st = { pending: "Chờ duyệt", approved: "Đã duyệt", paid: "Đã chi", cancelled: "Đã hủy" };
  const line = (r) => `<li><span>${esc(st[r.status] || r.status)} (${r.n})</span><strong>${money(r.total)}</strong></li>`;
  const rows = (cm.by_status || []).map(line).join("");
  const clinic = cm.clinic_ck ? `<h4 style="margin-top:10px">CK phòng khám</h4><ul class="list">${cm.clinic_ck.map(line).join("") || "<li class='muted'>Chưa có</li>"}</ul>` : "";
  return `<p class="small muted">${cm.scope === "all" ? "Giám đốc / Kế toán: xem toàn bộ." : "Chỉ khoản HH/CK của bạn."}</p>${rows ? `<ul class="list">${rows}</ul>` : `<p class="empty">Chưa có khoản HH/CK.</p>`}${clinic}`;
}

/* ---------------------------------------------------------------- Customers */
async function renderCustomers() {
  const el = $("view-customers");
  if (!el.dataset.ready) {
    el.innerHTML = `
      <div class="card">
        <div class="card-head"><h2>Khách hàng và lead</h2>${canWrite() ? '<button class="primary" id="btnNewCustomer2" type="button">Thêm khách mới</button>' : ""}</div>
        <div class="toolbar">
          <input class="grow" id="customerQuery" placeholder="Tìm tên, SĐT, email" />
          <select id="customerKind"><option value="">Tất cả</option><option value="lead">Khách mới</option><option value="customer">Khách hàng</option></select>
        </div>
        <div class="table-wrap" id="customerTable"></div>
      </div>`;
    el.dataset.ready = "1";
    $("customerQuery").addEventListener("change", refresh);
    $("customerKind").addEventListener("change", refresh);
    const b2 = $("btnNewCustomer2");
    if (b2) b2.addEventListener("click", () => openIntake());
  }
  const q = $("customerQuery").value.trim();
  const kind = $("customerKind").value;
  const res = await api(`/api/customers?q=${encodeURIComponent(q)}${kind ? `&kind=${kind}` : ""}`);
  const rows = res.data;
  $("customerTable").innerHTML = rows.length
    ? `<table><thead><tr><th>Họ tên</th><th>Loại</th><th>Liên hệ</th><th>Nguồn</th><th class="num">Số bé</th><th class="num">Ca đang mở</th><th>Phụ trách</th></tr></thead><tbody>
      ${rows.map((r) => `<tr class="clickable" data-customer="${esc(r.id)}"><td><strong>${esc(r.full_name)}</strong><br><span class="small muted">${esc(r.city || "")}</span></td><td>${chip(L.custStatus[r.status] || r.status, r.status === "lead" ? "warn" : "ok")}</td><td>${esc(r.phone || "")}<br><span class="small muted">${esc(r.email || "")}</span></td><td>${esc(L.source[r.source] || "")}${r.referred_by_name ? `<br><span class="small muted">GT: ${esc(r.referred_by_name)}</span>` : ""}</td><td class="num">${r.pet_count ?? ""}</td><td class="num">${r.open_case_count ?? ""}</td><td>${esc(r.owner_name || "")}</td></tr>`).join("")}
      </tbody></table>`
    : `<p class="empty">Không có dữ liệu.</p>`;
  bindRowLinks($("customerTable"));
}

function pvcPlain(v) {
  const s = String(v == null ? "" : v).trim();
  return s && s !== "—" ? s : "";
}
function pvcDate(v) {
  if (!v) return "";
  const s = d(v);
  return s === "—" ? "" : s;
}
function pvcRow(label, inner) {
  if (!inner) return "";
  return `<div class="pvc-row"><dt>${esc(label)}</dt><dd>${inner}</dd></div>`;
}
function pvcStatusChip(c) {
  const st = c.status || "";
  const cls = st === "lost" ? "danger" : st === "lead" ? "warn" : st === "active" ? "ok" : "grey";
  return chip(L.custStatus[st] || st, cls);
}
function pvcVisibleCases(c) {
  const list = (c.cases || []).filter((cs) => !cs.archived_at && !cs.hidden_at);
  const isOpen = (cs) => {
    const st = cs.stage || cs.current_stage;
    return st !== "complete" && !Number(cs.is_cancelled);
  };
  return list.slice().sort((a, b) => {
    const ao = isOpen(a) ? 0 : 1;
    const bo = isOpen(b) ? 0 : 1;
    if (ao !== bo) return ao - bo;
    const ad = a.travel_date || a.updated_at || a.created_at || "";
    const bd = b.travel_date || b.updated_at || b.created_at || "";
    return String(bd).localeCompare(String(ad));
  });
}
function pvcCaseChip(cs) {
  const st = cs.stage || cs.current_stage || "";
  const lab = (L.stage[st] || st || "").split(" / ")[0];
  const color = (L.stageColor && L.stageColor[st]) || "#e8823f";
  const title = [cs.case_number, lab, cs.pet_name].filter(Boolean).join(" · ");
  return `<button type="button" class="pvc-case-chip" data-case="${esc(cs.id)}" title="${esc(title)}" aria-label="Mở ${esc(cs.case_number)}${lab ? " · " + lab : ""}">
    <i class="pvc-case-dot" style="background:${esc(color)}" aria-hidden="true"></i>
    <span class="pvc-case-no">${esc(cs.case_number)}</span>
  </button>`;
}
function pvcIcoBtn(id, icon, label, extra) {
  const popup = extra && String(extra).includes("crm-kebab-btn") ? ' aria-haspopup="menu"' : "";
  return `<button type="button" class="crm-icon-btn pvc-ico-btn ${extra || ""}" ${id ? `id="${esc(id)}"` : ""} title="${esc(label)}" aria-label="${esc(label)}"${popup}>${typeof ico === "function" ? ico(icon, 18) : esc(label)}</button>`;
}
function pvcIcoLink(href, icon, label, extra) {
  return `<a class="crm-icon-btn pvc-ico-btn ${extra || ""}" href="${esc(href)}" title="${esc(label)}" aria-label="${esc(label)}" data-direct ${extra && extra.includes("zalo") ? 'target="_blank" rel="noopener"' : ""}>${typeof ico === "function" ? ico(icon, 18) : esc(label)}</a>`;
}
function pvcDestLabel(cs) {
  let lab = pvcPlain(cs.destination_name);
  if (lab) {
    const cut = lab.split(" (")[0].trim();
    return cut || lab;
  }
  return pvcPlain(cs.destination_country_code);
}
function pvcTravelModes(cs) {
  const raw = String(cs.pet_travel_modes || "").split(/[,|\s]+/).concat([cs.pet_travel_mode, cs.travel_mode]);
  const out = [];
  raw.forEach((m) => {
    const k = String(m || "").trim().toLowerCase();
    if (k === "petc" || k === "avih" || k === "cargo") out.push(k);
  });
  return out;
}
function pvcHasOwnerTicket(c, vis) {
  const ids = new Set((vis || []).map((cs) => cs.id));
  const booked = new Set(["issued", "changed"]);
  for (const cs of vis || []) {
    if (pvcPlain(cs.owner_ticket_ref)) return true;
    if (cs.ticket_issued_at) return true;
  }
  for (const s of (c.flights || [])) {
    if (s.case_id && ids.size && !ids.has(s.case_id)) continue;
    if (pvcPlain(s.owner_eticket) || pvcPlain(s.owner_ticket_ref)) return true;
    if (booked.has(String(s.owner_ticket_status || "").toLowerCase())) return true;
  }
  return false;
}
function pvcTripTags(c, vis) {
  const dests = [];
  const seen = new Set();
  (vis || []).forEach((cs) => {
    const lab = pvcDestLabel(cs);
    if (!lab) return;
    const key = lab.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    dests.push(lab);
  });
  const modeSet = new Set();
  (vis || []).forEach((cs) => pvcTravelModes(cs).forEach((m) => modeSet.add(m)));
  const tags = [
    ...dests.map((d) => chip(d, "info")),
    ...["petc", "avih", "cargo"].filter((m) => modeSet.has(m)).map((m) => chip(m.toUpperCase(), "")),
    pvcHasOwnerTicket(c, vis) ? chip("Có vé", "ok") : "",
  ].filter(Boolean);
  return tags.join("");
}

async function openCustomer(id) {
  const res = await api(`/api/customers/${id}`);
  const c = res.data;
  state.currentCustomer = c;
  const archivedCu = Boolean(c.archived_at);
  const tel = typeof telHref === "function" ? telHref(c.phone) : (c.phone ? `tel:${c.phone}` : "");
  const zalo = typeof zaloHref === "function" ? zaloHref(c.phone, c.zalo_id) : "";
  const isChecklistSrc = /^tally checklist$/i.test(pvcPlain(c.source_detail));
  const srcLab = isChecklistSrc ? "Tally checklist" : (typeof isTally === "function" && isTally(c)) ? "Tally" : (L.source[c.source] || pvcPlain(c.source));
  const srcDetail = isChecklistSrc ? "" : pvcPlain(c.source_detail);
  const srcText = [srcLab, srcDetail].filter(Boolean).join(" · ");

  const infoStatus = [
    pvcStatusChip(c),
    archivedCu ? chip("Đã ẩn", "") : "",
    (c.is_lost || c.status === "lost") && (c.status !== "lost") ? chip("Đã mất", "danger") : "",
  ].filter(Boolean).join("");

  const infoRows = [
    pvcRow("Trạng thái", infoStatus),
    pvcRow("Điện thoại", tel ? `<a class="pvc-link" href="${esc(tel)}" data-direct>${esc(c.phone)}</a>` : ""),
    /* v1.51: chỉ hiện dòng Zalo khi có Zalo ID riêng; Zalo theo SĐT đã có nút ở đầu trang */
    pvcRow("Zalo", zalo && pvcPlain(c.zalo_id) ? `<a class="pvc-link" href="${esc(zalo)}" target="_blank" rel="noopener" data-direct>${esc(pvcPlain(c.zalo_id))}</a>` : ""),
    pvcRow("Email", pvcPlain(c.email) ? `<a class="pvc-link" href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : ""),
    pvcRow("Thành phố", pvcPlain(c.city) ? esc(c.city) : ""),
    pvcRow("Nguồn", srcText ? esc(srcText) : ""),
    pvcRow("Người giới thiệu", pvcPlain(c.referred_by_name) ? esc(c.referred_by_name) : ""),
    pvcRow("Facebook", pvcPlain(c.facebook_psid) ? esc(c.facebook_psid) : ""),
    /* v1.51: nhân viên xem ghi chú ở mục "Ghi chú" (dòng thời gian, có "Ghi chú ban đầu"); đối tác vẫn thấy ở đây */
    pvcRow("Ghi chú", isPartner() && pvcPlain(c.notes) ? `<span class="pvc-notes">${esc(c.notes)}</span>` : ""),
    pvcRow("Lý do mất", (c.status === "lost" || c.is_lost) && pvcPlain(c.lost_reason) ? esc(c.lost_reason) : ""),
  ].join("");

  const petsHtml = (c.pets || []).map((p) => {
    const species = [L.species[p.species] || pvcPlain(p.species), pvcPlain(p.breed)].filter(Boolean).join(" ");
    const meta = [species, pvcPlain(p.microchip_number) ? `chip ${p.microchip_number}` : ""].filter(Boolean).join(" · ");
    const role = L.relation[p.relation] || pvcPlain(p.relation);
    const tags = [
      role ? `<span class="pvc-tag${p.is_primary ? " is-primary" : ""}">${esc(role)}</span>` : "",
      pvcPlain(p.other_owners) ? `<span class="pvc-tag">${esc("Ba mẹ khác: " + p.other_owners)}</span>` : "",
    ].join("");
    return `<button type="button" class="pvc-item clickable" data-pet="${esc(p.id)}">
      <span class="pvc-item-title">${esc(p.name)}</span>
      ${meta ? `<span class="pvc-item-meta">${esc(meta)}</span>` : ""}
      ${tags ? `<span class="pvc-item-tags">${tags}</span>` : ""}
    </button>`;
  }).join("");

  const casesHtml = (c.cases || []).map((cs) => {
    const meta = [pvcPlain(cs.pet_name), pvcPlain(cs.destination_name)].filter(Boolean).join(" · ");
    const date = pvcDate(cs.travel_date);
    return `<button type="button" class="pvc-item clickable" data-case="${esc(cs.id)}">
      <span class="pvc-item-title">${esc(cs.case_number)}</span>
      ${meta ? `<span class="pvc-item-meta">${esc(meta)}</span>` : ""}
      <span class="pvc-item-tags">${stageChip(cs.stage || cs.current_stage)}${cs.archived_at ? chip("Đã ẩn", "") : ""}${date ? `<span class="pvc-tag">${esc(date)}</span>` : ""}</span>
    </button>`;
  }).join("");

  /* v1.54: sơ đồ cây Khách → Ca (chuyến) → Bé. Bé chưa có ca nằm nhóm riêng ở cuối.
     Ca đi đúng nước đang lọc được đưa lên đầu và đánh dấu, ca nước khác vẫn hiện. */
  const petById = new Map((c.pets || []).map((p) => [p.id, p]));
  const usedPets = new Set();
  const destHit = (cs) => state.destFilter && typeof pvCaseMatchesDest === "function" && pvCaseMatchesDest(cs, state.destFilter);
  const caseNodes = (c.cases || []).slice().sort((a, b) => {
    const done = (x) => ((x.stage || x.current_stage) === "complete" || x.archived_at || Number(x.is_cancelled || 0) ? 1 : 0);
    return (destHit(a) ? 0 : 1) - (destHit(b) ? 0 : 1) || done(a) - done(b) || String(b.created_at || "").localeCompare(String(a.created_at || ""));
  }).map((cs) => {
    const ids = Array.isArray(cs.pet_ids) && cs.pet_ids.length ? cs.pet_ids : (cs.pet_id ? [cs.pet_id] : []);
    const pets = ids.map((id) => petById.get(id) || { id, name: cs.pet_name || "", species: "" }).filter((p) => p.name);
    const st = cs.stage || cs.current_stage;
    if (st !== "complete" && !cs.archived_at) pets.forEach((p) => usedPets.add(p.id));
    const closed = st === "complete" || cs.archived_at || Number(cs.is_cancelled || 0);
    const matched = destHit(cs);
    const date = pvcDate(cs.travel_date);
    return `<li class="pv-tree-case${closed ? " is-closed" : ""}${matched ? " is-dest-match" : ""}">
      <button type="button" class="pv-tree-head clickable" data-case="${esc(cs.id)}">
        <span class="pv-tree-title">✈ ${esc(cs.case_number)}</span>
        <span class="pv-tree-meta">${[pvcPlain(cs.destination_name), date ? `bay ${date}` : ""].filter(Boolean).map(esc).join(" · ")}${matched ? `<span class="pv-dest-hit">Đúng nước đến</span>` : ""}${typeof pvCountdown === "function" ? " " + pvCountdown(cs.travel_date, { done: cs.current_stage === "complete" || Number(cs.is_cancelled || 0) === 1 }) : ""}</span>
        ${!closed && canWrite() ? `<span class="pv-tree-addpet" role="button" tabindex="0" data-addpet-case="${esc(cs.id)}" title="Thêm bé vào ca ${esc(cs.case_number)}" aria-label="Thêm bé vào ca ${esc(cs.case_number)}">+</span>` : ""}
        <span class="pvc-item-tags">${stageChip(st)}${cs.archived_at ? chip("Đã ẩn", "") : ""}</span>
      </button>
      ${typeof pvPetTreeHtml === "function" ? pvPetTreeHtml(pets, { clickable: true, caseRow: { ...cs, pets: pets.map((p) => ({ ...p, role: p.id === cs.pet_id ? "primary" : "extra" })) } }) : ""}
    </li>`;
  });
  const freePets = (c.pets || []).filter((p) => !usedPets.has(p.id));
  const treeHtml = caseNodes.length || freePets.length ? `<ul class="pv-tree-root">
      ${caseNodes.join("")}
      ${freePets.length ? `<li class="pv-tree-case is-free"><div class="pv-tree-head"><span class="pv-tree-title">${caseNodes.length ? "Bé chưa có ca đang mở" : "Bé của ba mẹ"}</span></div>${typeof pvPetTreeHtml === "function" ? pvPetTreeHtml(freePets, { clickable: true }) : ""}</li>` : ""}
    </ul>` : "";

  const canArch = !archivedCu && typeof canArchiveItem === "function" && canArchiveItem("customer", c);
  const canRest = archivedCu && typeof canArchiveItem === "function" && canArchiveItem("customer", c);
  const showKebab = canWrite() || canArch || canRest;
  const visCases = pvcVisibleCases(c);
  const badges = pvcTripTags(c, visCases);
  const caseChipMax = 3;
  const shownCases = visCases.slice(0, caseChipMax);
  const moreCases = visCases.length - shownCases.length;
  const caseActs = visCases.length
    ? `<div class="pvc-case-chips">
        ${shownCases.map(pvcCaseChip).join("")}
        ${moreCases ? `<button type="button" class="pvc-case-more" id="btnCustCasesMore" title="Xem thêm ${moreCases} ca" aria-label="Xem thêm ${moreCases} ca">+${moreCases}</button>` : ""}
      </div>`
    : (canOpenCase() && !archivedCu ? `<button class="primary small" type="button" id="btnOpenCase">Mở ca</button>` : "");

  const acts = `
    <div class="pvc-acts">
      <div class="pvc-act-btns">
        ${canWrite() ? `${pvcIcoBtn("btnEditCustomer", "pencil", "Sửa")}${isPartner() ? "" : `<button class="secondary small" type="button" id="btnAddTodoCust" title="Thêm việc cần làm cho ba mẹ này">+ Việc</button>`}` : ""}
        ${tel ? pvcIcoLink(tel, "phone", "Gọi", "") : ""}
        ${zalo ? pvcIcoLink(zalo, "message", "Mở Zalo", "is-zalo") : ""}
        ${showKebab ? pvcIcoBtn("btnCustMore", "more", "Thao tác khác", "pvc-more crm-kebab-btn") : ""}
      </div>
      ${caseActs}
    </div>`;

  openDrawer(c.full_name, `
    ${typeof archiveBanner === "function" ? archiveBanner("customer", c) : ""}
    <header class="pvc-head">
      <div class="pvc-head-main">
        <div class="pvc-name-row">
          <h3 class="pvc-name">${esc(c.full_name)}</h3>
          <div id="pvcJump" class="pvc-jump-slot"></div>
        </div>
        ${badges ? `<div class="pvc-badges">${badges}</div>` : ""}
      </div>
      ${acts}
    </header>
    ${infoRows ? `<section class="pvc-sec" id="pvcInfo">
      <h3 class="pvc-sec-head">Thông tin khách</h3>
      <dl class="pvc-dl">${infoRows}</dl>
    </section>` : ""}
    <section class="pvc-sec" id="pvcPets" hidden>${petsHtml ? `<div class="pvc-list">${petsHtml}</div>` : ""}</section>
    <section class="pvc-sec" id="pvcCases">
      <h3 class="pvc-sec-head">Chuyến &amp; bé

      </h3>
      ${treeHtml || (casesHtml ? `<div class="pvc-list">${casesHtml}</div>` : `<p class="small muted">Chưa có bé và ca.</p>`)}
    </section>
    <div id="pvcStaff"></div>
    <div id="pvcRest"></div>`);
  $("drawer").classList.add("is-customer");
  bindRowLinks($("drawerBody"));
  const on = (bid, fn) => { const b = $(bid); if (b) b.addEventListener("click", fn); };
  on("btnEditCustomer", () => openCustomerEdit(c));
  on("btnAddPet", () => openAddPetChoice(c));
  /* v1.48: tạo nhanh việc gắn với ba mẹ, mặc định hạn ngày mai, giao cho tôi */
  on("btnAddTodoCust", () => { if (typeof openTodoForm === "function") openTodoForm({ customer_id: c.id, due_date: new Date(Date.now() + 31 * 3600e3).toISOString().slice(0, 10) }); });
  on("btnAddPetSec", () => openAddPetChoice(c));
  on("btnOpenCase", () => openCaseForm(c));
  on("btnOpenCaseSec", () => openCaseForm(c));
  /* v1.78: nút + cạnh mã ca / nước đến: thêm bé vào đúng ca đó, xong quay lại trang khách */
  $("drawerBody").querySelectorAll("[data-addpet-case]").forEach((b) => {
    const go = async (e) => {
      e.preventDefault(); e.stopPropagation();
      try {
        const cs = (await api(`/api/cases/${encodeURIComponent(b.dataset.addpetCase)}`)).data;
        const caseObj = cs && cs.case ? { ...cs.case, ...cs } : cs;
        if (typeof pvcpOpenAdd === "function") pvcpOpenAdd(caseObj, () => openCustomer(c.id).catch(showError));
      } catch (err) { toast(err.message); }
    };
    b.addEventListener("click", go);
    b.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") go(e); });
  });
  on("btnCustCasesMore", () => {
    const el = $("pvcCases");
    if (el && el.scrollIntoView) el.scrollIntoView({ behavior: "smooth", block: "start" });
  });
  if (typeof bindArchiveButtons === "function") bindArchiveButtons($("drawerBody"), "customer", c, () => { openCustomer(id).catch(showError); refresh(); });
  const more = $("btnCustMore");
  if (more && typeof openKebab === "function") {
    more.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const items = [];
      if (canWrite()) {
        items.push({ label: "Chuyển trạng thái", act: "status", icon: "arrow" });
        if (c.status !== "lost") items.push({ label: "Đánh dấu mất", act: "lost", danger: true, icon: "x" });
      }
      if (canArch) items.push({ label: "Ẩn", act: "archive", icon: "inbox" });
      if (canRest) items.push({ label: "Khôi phục", act: "restore", icon: "inbox" });
      if (!items.length) return;
      openKebab._handler = (act) => {
        if (act === "status" && typeof openChangeCustomerStatus === "function") openChangeCustomerStatus(c);
        if (act === "lost" && typeof openLostReason === "function") openLostReason(c);
        if (act === "archive") openArchiveDialog("customer", c, () => { openCustomer(id).catch(showError); refresh(); });
        if (act === "restore") openRestoreDialog("customer", c, () => { openCustomer(id).catch(showError); refresh(); });
      };
      openKebab(more, items);
    });
  }
}

function partnerSelect(sel) {
  if (!state.partners.length) return "";
  return `<label>Người giới thiệu (đối tác / bác sĩ)<select name="referred_by_user_id"><option value="">Không có</option>${state.partners.map((p) =>
    `<option value="${esc(p.id)}" ${p.id === sel ? "selected" : ""}>${esc(p.name)}${p.partner_org ? " · " + esc(p.partner_org) : ""}</option>`).join("")}</select></label>`;
}

function openCustomerEdit(c) {
  openModal("Sửa thông tin khách", `
    <form id="fCust" class="form-grid">
      <label>Họ tên<input name="full_name" value="${esc(c.full_name)}" required /></label>
      <label>Danh xưng (hiện trên thẻ)<select name="salutation">
        <option value="" ${!c.salutation ? "selected" : ""}>Tự đoán theo tên</option>
        <option value="mr" ${c.salutation === "mr" ? "selected" : ""}>MR (anh / ông)</option>
        <option value="ms" ${c.salutation === "ms" ? "selected" : ""}>MS (chị / cô / bà)</option>
      </select></label>
      <label>Trạng thái<select name="status">${opt(L.custStatus, c.status)}</select></label>
      <label>Điện thoại<input name="phone" value="${esc(c.phone || "")}" /></label>
      <label>Email<input name="email" type="email" value="${esc(c.email || "")}" /></label>
      <label>Zalo<input name="zalo_id" value="${esc(c.zalo_id || "")}" /></label>
      <label>Thành phố<input name="city" value="${esc(c.city || "")}" /></label>
      <label>Nguồn<select name="source">${opt(L.source, c.source, "Chưa rõ")}</select></label>
      <label>Chi tiết nguồn<input name="source_detail" value="${esc(c.source_detail || "")}" /></label>
      ${partnerSelect(c.referred_by_user_id)}
      <label class="full">Ghi chú<textarea name="notes">${esc(c.notes || "")}</textarea></label>
      <div class="full row-actions"><button class="primary" type="submit">Lưu</button></div>
    </form>`);
  $("fCust").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await patch(`/api/customers/${c.id}`, Object.fromEntries(new FormData(e.target)));
      closeModal();
      toast("Đã lưu khách hàng");
      openCustomer(c.id);
      refresh();
    } catch (err) { modalError(err); }
  });
}

function petFields(p = {}) {
  return `
    <label>Tên bé<input name="name" value="${esc(p.name || "")}" /></label>
    <label>Loài<select name="species">${opt(L.species, p.species || "dog")}</select></label>
    <label>Giống<input name="breed" value="${esc(p.breed || "")}" /></label>
    <label>Giới tính<select name="sex">${opt(L.sex, p.sex || "unknown")}</select></label>
    <label>Ngày sinh<input type="date" name="date_of_birth" value="${esc(p.date_of_birth || "")}" /></label>
    <label>Màu lông<input name="color" value="${esc(p.color || "")}" /></label>
    <label>Số microchip<input name="microchip_number" value="${esc(p.microchip_number || "")}" /></label>
    <label>Cân nặng (kg)<input type="number" step="0.1" name="weight_kg" value="${esc(p.weight_kg ?? "")}" /></label>`;
}


function openAddPetChoice(c) {
  openModal("Bạn có muốn tạo hồ sơ thú cưng mới?", `
    <div class="row-actions">
      <button type="button" class="primary" id="btnPetChoiceYes">Có</button>
      <button type="button" class="secondary" id="btnPetChoiceNo">Không</button>
    </div>`);
  $("btnPetChoiceYes").addEventListener("click", () => openPetForm({ customer_id: c.id }));
  $("btnPetChoiceNo").addEventListener("click", () => openLinkPet(c));
}

function openPetForm(p) {
  const editing = Boolean(p.id);
  openModal(editing ? `Sửa thông tin ${pvbe(p.name)}` : "+ Bé", `
    <form id="fPet" class="form-grid">
      ${petFields(p)}
      <label>Ngày cấy chip<input type="date" name="microchip_date" value="${esc(p.microchip_date || "")}" /></label>
      <label class="full">Ghi chú<textarea name="notes">${esc(p.notes || "")}</textarea></label>
      <div class="full row-actions"><button class="primary" type="submit">${editing ? "Lưu" : "+ Bé"}</button></div>
    </form>`);
  $("fPet").addEventListener("submit", async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target));
    if (!body.name) { modalError(new Error("Nhập tên bé")); return; }
    try {
      if (editing) await patch(`/api/pets/${p.id}`, body);
      else await post("/api/pets", { ...body, customer_id: p.customer_id });
      closeModal();
      toast(editing ? "Đã lưu thông tin bé" : "Đã thêm bé");
      if (editing) openPet(p.id); else openCustomer(p.customer_id);
    } catch (err) { modalError(err); }
  });
}

function openLinkPet(c) {
  openModal(`Link Pet cho ${c.full_name}`, `
    <p class="small muted">Dùng khi một bé có nhiều ba mẹ (ví dụ vợ chồng cùng đứng tên, hoặc người nhận hộ ở nước đến).</p>
    <div class="toolbar"><input class="grow" id="petSearch" placeholder="Tìm tên bé, số microchip, tên / SĐT ba mẹ" /><button class="secondary" id="petSearchBtn" type="button">Tìm</button></div>
    <div class="form-grid"><label>Vai trò của khách<select id="linkRelation">${opt({ co_owner: L.relation.co_owner, receiver: L.relation.receiver, other: L.relation.other, primary: "Ba mẹ chính (đổi ba mẹ chính)" }, "co_owner")}</select></label></div>
    <div id="petResults" style="margin-top:8px"></div>`);
  const search = async () => {
    try {
      const res = await api(`/api/pets?q=${encodeURIComponent($("petSearch").value.trim())}`);
      $("petResults").innerHTML = res.data.length
        ? `<table><thead><tr><th>Bé</th><th>Microchip</th><th>Ba mẹ hiện tại</th><th></th></tr></thead><tbody>${res.data.map((p) =>
            `<tr><td><strong>${esc(p.name)}</strong> <span class="small muted">${esc(L.species[p.species] || "")} ${esc(p.breed || "")}</span></td><td>${esc(p.microchip_number || "—")}</td><td class="small">${esc(p.owner_names || p.customer_name)}</td><td><button class="small primary" data-link="${esc(p.id)}" type="button">Gắn</button></td></tr>`).join("")}</tbody></table>`
        : `<p class="empty">Không tìm thấy.</p>`;
      $("petResults").querySelectorAll("[data-link]").forEach((b) => b.addEventListener("click", async () => {
        try {
          await post(`/api/pets/${b.dataset.link}/owners`, { customer_id: c.id, relation: $("linkRelation").value });
          closeModal();
          toast("Đã gắn bé cho khách");
          openCustomer(c.id);
        } catch (err) { modalError(err); }
      }));
    } catch (err) { modalError(err); }
  };
  $("petSearchBtn").addEventListener("click", search);
  $("petSearch").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); search(); } });
  search();
}

async function openPet(id) {
  const res = await api(`/api/pets/${id}`);
  const p = res.data;
  state.currentPet = p;
  const ownersHtml = p.owners.map((o) =>
    `<tr><td><a href="#" data-customer="${esc(o.customer_id)}">${esc(o.full_name)}</a></td><td>${chip(L.relation[o.relation] || o.relation, o.is_primary ? "" : "info")}</td><td class="small">${esc(o.phone || "")} ${esc(o.email || "")}</td><td>${canWrite() && !o.is_primary ? `<button class="small secondary" data-primary="${esc(o.customer_id)}">Đặt làm ba mẹ chính</button> <button class="small danger" data-unlink="${esc(o.customer_id)}">Gỡ</button>` : ""}</td></tr>`).join("");
  openDrawer(pvBe(p.name), `
    <div class="row-actions" style="margin-top:0">
      ${canWrite() ? `<button class="secondary small" id="btnEditPet">Sửa thông tin bé</button><button class="secondary small" id="btnAddOwner">Thêm ba mẹ</button>` : ""}
      ${canTicket() ? `<button class="secondary small" id="btnPetTicket">Tạo phản ánh cho bé</button>` : ""}
    </div>
    <div class="card" style="margin-top:12px"><div class="kv">
      <span class="k">Loài / giống</span><span>${esc(L.species[p.species] || p.species)} ${esc(p.breed || "")}</span>
      <span class="k">Giới tính</span><span>${esc(L.sex[p.sex] || "—")}</span>
      <span class="k">Ngày sinh</span><span>${d(p.date_of_birth)}</span>
      <span class="k">Microchip</span><span>${esc(p.microchip_number || "—")} ${p.microchip_date ? `(cấy ${d(p.microchip_date)})` : ""}</span>
      <span class="k">Cân nặng</span><span>${p.weight_kg != null ? esc(p.weight_kg) + " kg" : "—"}</span>
      <span class="k">Màu lông</span><span>${esc(p.color || "—")}</span>
    </div></div>
    <h3>Ba mẹ của bé</h3>
    <table><thead><tr><th>Khách</th><th>Vai trò</th><th>Liên hệ</th><th></th></tr></thead><tbody>${ownersHtml}</tbody></table>
    <h3>Các ca của bé</h3>
    ${p.cases.length ? `<ul class="list">${p.cases.map((cs) => `<li class="clickable" data-case="${esc(cs.id)}"><span>${esc(cs.case_number)} · ${esc(cs.destination_name || "")}${(cs.req_items || []).length && typeof pvReqPetHtml === "function" ? `<span class="pvq-caseicons">${pvReqPetHtml({ req_items: cs.req_items, travel_date: cs.travel_date, pets: [{ ...p, role: "primary" }] }, { ...p, role: "primary" })}</span>` : ""}</span><span>${stageChip(cs.stage)} ${d(cs.travel_date)}</span></li>`).join("")}</ul>` : `<p class="empty">Chưa có ca.</p>`}
    <h3>Tệp và link của bé</h3>
    ${attachmentsBlock(p.attachments || [], {})}
    ${p.tickets && canSeeTickets() ? `<h3>Phản ánh</h3>
    ${p.tickets.length ? `<ul class="list">${p.tickets.map((t) => `<li class="clickable" data-ticket="${esc(t.id)}"><span>${esc(t.ticket_number)} ${esc(t.title)}</span><span>${priorityChip(t.priority)} ${ticketStatusChip(t.status)}</span></li>`).join("")}</ul>` : `<p class="empty">Không có phản ánh.</p>`}` : ""}`);
  bindRowLinks($("drawerBody"));
  bindAttachments($("drawerBody"), { pet_id: p.id }, () => openPet(p.id).catch(showError));
  const on = (bid, fn) => { const b = $(bid); if (b) b.addEventListener("click", fn); };
  on("btnEditPet", () => openPetForm(p));
  on("btnAddOwner", () => openAddOwner(p));
  on("btnPetTicket", () => openTicketForm({ pet_id: p.id, label: `${pvbe(p.name)}` }));
  $("drawerBody").querySelectorAll("[data-primary]").forEach((b) => b.addEventListener("click", async () => {
    try { await patch(`/api/pets/${p.id}/owners/${b.dataset.primary}`, { relation: "primary" }); toast("Đã đổi ba mẹ chính"); openPet(p.id); } catch (err) { showError(err); }
  }));
  $("drawerBody").querySelectorAll("[data-unlink]").forEach((b) => b.addEventListener("click", async () => {
    if (!(await pvConfirm("Gỡ khách này khỏi danh sách ba mẹ của bé?"))) return;
    try { await api(`/api/pets/${p.id}/owners/${b.dataset.unlink}`, { method: "DELETE" }); toast("Đã gỡ ba mẹ"); openPet(p.id); } catch (err) { showError(err); toast(err.message); }
  }));
}

function openAddOwner(p) {
  openModal(`Thêm ba mẹ cho ${pvbe(p.name)}`, `
    <div class="toolbar"><input class="grow" id="ownSearch" placeholder="Tìm khách theo tên, SĐT, email" /><button class="secondary" id="ownSearchBtn" type="button">Tìm</button></div>
    <div class="form-grid"><label>Vai trò<select id="ownRelation">${opt({ co_owner: L.relation.co_owner, receiver: L.relation.receiver, other: L.relation.other, primary: "Ba mẹ chính" }, "co_owner")}</select></label></div>
    <div id="ownResults" style="margin-top:8px"></div>
    <p class="small muted">Chưa có khách trong hệ thống? Bấm "Thêm khách mới" ở thanh trên, rồi chọn "Bé có sẵn (nhiều ba mẹ)" ở bước thú cưng.</p>`);
  const search = async () => {
    try {
      const res = await api(`/api/customers?q=${encodeURIComponent($("ownSearch").value.trim())}`);
      const have = new Set(p.owners.map((o) => o.customer_id));
      $("ownResults").innerHTML = `<table><tbody>${res.data.filter((c) => !have.has(c.id)).slice(0, 20).map((c) =>
        `<tr><td><strong>${esc(c.full_name)}</strong></td><td class="small">${esc(c.phone || "")} ${esc(c.email || "")}</td><td><button class="small primary" data-own="${esc(c.id)}">Chọn</button></td></tr>`).join("")}</tbody></table>`;
      $("ownResults").querySelectorAll("[data-own]").forEach((b) => b.addEventListener("click", async () => {
        try { await post(`/api/pets/${p.id}/owners`, { customer_id: b.dataset.own, relation: $("ownRelation").value }); closeModal(); toast("Đã thêm ba mẹ"); openPet(p.id); } catch (err) { modalError(err); }
      }));
    } catch (err) { modalError(err); }
  };
  $("ownSearchBtn").addEventListener("click", search);
  $("ownSearch").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); search(); } });
  search();
}

/* ---------------------------------------------------------------- Intake (Thêm khách mới) */
let petBlockSeq = 0;
function openIntake() {
  if (!canWrite()) { showError(new Error("Tài khoản này chỉ được xem, không thêm khách.")); return; }
  petBlockSeq = 0;
  const caseSection = canOpenCase()
    ? `<label class="small"><input type="checkbox" id="openCaseChk" /> Mở ca ngay cho bé đầu tiên</label>
       <div class="form-grid" id="caseFields" style="display:none;margin-top:8px">
         <label>Loại ca<select name="case_kind"><option value="export">Ca xuất</option><option value="import">Ca nhập</option><option value="domestic">Bay nội địa</option></select></label>
         <label>Điểm đến *<select name="case_destination"><option value="">— Chọn nước —</option>${state.destinations.map((x) => `<option value="${esc(x.id)}">${esc(x.country_name)}</option>`).join("")}</select></label>
         <label>Ngày bay dự kiến<input type="date" name="case_travel_date" /></label>
         <label>Dịch vụ<select name="case_service_type">${opt(L.service, "relocation")}</select></label>
         <label>Hình thức bay<select name="case_pet_travel_mode">${opt(L.travelMode, "tbd")}</select></label>
         <label>Báo giá<input type="number" min="0" name="case_quote_amount" placeholder="Để trống nếu chưa báo" /></label>
         <label>Tiền tệ<select name="case_currency"><option>VND</option><option>USD</option><option>EUR</option></select></label>
         ${typeof pvOwnerField === "function" ? pvOwnerField("case_owner_sales_id", "Phụ trách ca (Sales)", "sales") + pvOwnerField("case_owner_document_id", "Phụ trách giấy tờ", "document_staff", { def: "" }) : ""}
         <label class="full">Ghi chú ca<input name="case_notes" /></label>
       </div>`
    : `<p class="small muted">Nhân viên Giấy tờ không mở ca mới; Sales hoặc Admin sẽ mở.</p>`;
  openModal("Thêm khách mới", `
    <form id="fIntake">
      <div class="section">
        <h4>1. Khách hàng</h4>
        <div id="existingCustomerBox"></div>
        <div class="form-grid" id="newCustomerFields">
          <label>Họ tên *<input name="full_name" /></label>
          <label>Điện thoại<input name="phone" id="inPhone" placeholder="09xx xxx xxx" /></label>
          <label>Email<input name="email" id="inEmail" type="email" /></label>
          <label>Zalo<input name="zalo_id" /></label>
          <label>Nguồn<select name="source">${opt(L.source, "facebook", "Chưa rõ")}</select></label>
          <label>Chi tiết nguồn<input name="source_detail" placeholder="Ví dụ: inbox fanpage, form website" /></label>
          ${partnerSelect("")}
          ${typeof pvOwnerField === "function" ? pvOwnerField("owner_user_id", "Phụ trách khách", "sales") : ""}
          <label>Thành phố<input name="city" /></label>
          <label class="full">Ghi chú<textarea name="notes" placeholder="Nhu cầu, thời gian dự kiến bay, kênh liên hệ ưu tiên..."></textarea></label>
        </div>
        <div id="dupBox"></div>
      </div>
      <div class="section">
        <h4>2. Thú cưng</h4>
        <div id="petBlocks"></div>
        <div class="row-actions">
          <button type="button" class="secondary small" id="addPetBlock">Thêm một bé mới</button>
          <button type="button" class="secondary small" id="addExistingPet">Bé có sẵn (nhiều ba mẹ)</button>
        </div>
      </div>
      <div class="section"><h4>3. Mở ca</h4>${caseSection}</div>
      <div class="row-actions"><button class="primary" type="submit" id="intakeSubmit">Lưu khách</button><span class="small muted">Mọi thao tác đều ghi vào nhật ký audit.</span></div>
    </form>`);
  const form = $("fIntake");
  form.dataset.existingCustomer = "";
  form.dataset.confirm = "";
  addPetBlock();
  $("addPetBlock").addEventListener("click", () => addPetBlock());
  $("addExistingPet").addEventListener("click", () => addExistingPetBlock());
  const chk = $("openCaseChk");
  if (chk) chk.addEventListener("change", () => { $("caseFields").style.display = chk.checked ? "grid" : "none"; });
  if (typeof pvUpgradeDestForm === "function") pvUpgradeDestForm(form, "case_destination", 'select[name="case_kind"]');
  const dupCheck = async () => {
    const phone = $("inPhone").value.trim();
    const email = $("inEmail").value.trim();
    if (!phone && !email) { $("dupBox").innerHTML = ""; return; }
    try {
      const res = await api(`/api/customers/duplicates?phone=${encodeURIComponent(phone)}&email=${encodeURIComponent(email)}`);
      renderDupBox(res.data);
    } catch { /* bỏ qua */ }
  };
  $("inPhone").addEventListener("blur", dupCheck);
  $("inEmail").addEventListener("blur", dupCheck);
  form.addEventListener("submit", (e) => { e.preventDefault(); submitIntake(form.dataset.confirm === "1"); });
}

function renderDupBox(rows) {
  if (!rows || !rows.length) { $("dupBox").innerHTML = ""; return; }
  $("dupBox").innerHTML = `<div class="warn-box"><strong>Có thể trùng khách đã có:</strong>
    <ul class="list">${rows.map((r) => `<li><span>${esc(r.full_name)} · ${esc(r.phone || "")} ${esc(r.email || "")} <span class="muted">(${esc(L.custStatus[r.status] || r.status)})</span></span><button type="button" class="small primary" data-use="${esc(r.id)}" data-name="${esc(r.full_name)}">Dùng khách này</button></li>`).join("")}</ul>
    <span class="small">Nếu đúng là người khác (trùng số người nhà...), bấm Lưu khách để xác nhận.</span></div>`;
  $("dupBox").querySelectorAll("[data-use]").forEach((b) => b.addEventListener("click", () => useExistingCustomer(b.dataset.use, b.dataset.name)));
}

function useExistingCustomer(id, name) {
  const form = $("fIntake");
  form.dataset.existingCustomer = id;
  $("newCustomerFields").style.display = "none";
  $("dupBox").innerHTML = "";
  modalError(null);
  $("existingCustomerBox").innerHTML = `<div class="info-box">Thêm bé / ca cho khách có sẵn: <strong>${esc(name)}</strong>. <a href="#" id="undoExisting">Nhập khách mới</a></div>`;
  $("undoExisting").addEventListener("click", (e) => {
    e.preventDefault();
    form.dataset.existingCustomer = "";
    $("newCustomerFields").style.display = "grid";
    $("existingCustomerBox").innerHTML = "";
  });
}

function addPetBlock() {
  const i = ++petBlockSeq;
  const div = document.createElement("div");
  div.className = "card pet-block";
  div.dataset.kind = "new";
  div.style.marginBottom = "8px";
  div.innerHTML = `<div class="card-head"><strong>Bé mới #${i}</strong><button type="button" class="small ghost" data-remove>Bỏ</button></div>
    <div class="form-grid three">${petFields({})}
      <label>Vai trò của khách<select name="relation">${opt(L.relation, "primary")}</select></label></div>`;
  div.querySelector("[data-remove]").addEventListener("click", () => div.remove());
  $("petBlocks").appendChild(div);
}

function addExistingPetBlock() {
  const div = document.createElement("div");
  div.className = "card pet-block";
  div.dataset.kind = "existing";
  div.style.marginBottom = "8px";
  div.innerHTML = `<div class="card-head"><strong>Bé có sẵn</strong><button type="button" class="small ghost" data-remove>Bỏ</button></div>
    <div class="toolbar"><input class="grow" data-q placeholder="Tìm tên bé, microchip, tên / SĐT ba mẹ hiện tại" /><button type="button" class="small secondary" data-find>Tìm</button></div>
    <div data-results></div>
    <div class="form-grid"><label>Vai trò của khách mới<select name="relation">${opt({ co_owner: L.relation.co_owner, receiver: L.relation.receiver, other: L.relation.other }, "co_owner")}</select></label><div class="field">Bé đã chọn<span data-picked class="muted">Chưa chọn</span></div></div>`;
  div.querySelector("[data-remove]").addEventListener("click", () => div.remove());
  const find = async () => {
    const res = await api(`/api/pets?q=${encodeURIComponent(div.querySelector("[data-q]").value.trim())}`);
    div.querySelector("[data-results]").innerHTML = `<ul class="list">${res.data.slice(0, 8).map((p) =>
      `<li><span><strong>${esc(p.name)}</strong> ${esc(p.microchip_number || "")} <span class="small muted">ba mẹ: ${esc(p.owner_names || p.customer_name)}</span></span><button type="button" class="small primary" data-pick="${esc(p.id)}" data-name="${esc(p.name)}">Chọn</button></li>`).join("") || "<li class='muted'>Không tìm thấy</li>"}</ul>`;
    div.querySelectorAll("[data-pick]").forEach((b) => b.addEventListener("click", () => {
      div.dataset.petId = b.dataset.pick;
      div.querySelector("[data-picked]").textContent = b.dataset.name;
      div.querySelector("[data-results]").innerHTML = "";
    }));
  };
  div.querySelector("[data-find]").addEventListener("click", () => find().catch(modalError));
  div.querySelector("[data-q]").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); find().catch(modalError); } });
  $("petBlocks").appendChild(div);
}

async function submitIntake(confirmDuplicate) {
  const form = $("fIntake");
  const fd = new FormData(form);
  const body = { confirm_duplicate: confirmDuplicate, confirm_pet_duplicate: form.dataset.petConfirm === "1" };
  if (form.dataset.existingCustomer) body.customer_id = form.dataset.existingCustomer;
  else {
    body.customer = {};
    for (const k of ["full_name", "phone", "email", "zalo_id", "source", "source_detail", "referred_by_user_id", "city", "notes"]) {
      const v = fd.get(k);
      if (v) body.customer[k] = String(v).trim();
    }
    if (form.querySelector("[name=owner_user_id]")) body.customer.owner_user_id = String(fd.get("owner_user_id") || "");
    if (!body.customer.full_name) { modalError(new Error("Nhập họ tên khách")); return; }
  }
  body.pets = [];
  for (const blk of form.querySelectorAll(".pet-block")) {
    const get = (n) => { const i = blk.querySelector(`[name=${n}]`); return i ? i.value.trim() : ""; };
    if (blk.dataset.kind === "existing") {
      if (blk.dataset.petId) body.pets.push({ existing_pet_id: blk.dataset.petId, relation: get("relation") });
      continue;
    }
    if (!get("name")) continue;
    const p = {};
    for (const k of ["name", "species", "breed", "sex", "date_of_birth", "color", "microchip_number", "weight_kg", "relation"]) if (get(k)) p[k] = get(k);
    body.pets.push(p);
  }
  const chk = $("openCaseChk");
  if (chk && chk.checked) {
    body.case = {
      case_kind: fd.get("case_kind") || "export",
      destination_id: fd.get("case_destination"),
      travel_date: fd.get("case_travel_date") || null,
      service_type: fd.get("case_service_type"),
      pet_travel_mode: fd.get("case_pet_travel_mode"),
      notes: fd.get("case_notes") || null,
    };
    if (form.querySelector("[name=case_owner_sales_id]")) body.case.owner_sales_id = String(fd.get("case_owner_sales_id") || "");
    if (fd.get("case_owner_document_id")) body.case.owner_document_id = String(fd.get("case_owner_document_id"));
    if (fd.get("case_quote_amount")) { body.case.quote_amount = Number(fd.get("case_quote_amount")); body.case.currency = fd.get("case_currency"); }
  }
  try {
    const res = await post("/api/customers/intake", body);
    closeModal();
    const cs = res.data.cases && res.data.cases[0];
    toast(cs ? `Đã thêm khách và mở ca ${cs.case_number}` : "Đã thêm khách");
    refresh();
    if (cs) openCase(cs.id).catch(showError); else openCustomer(res.data.customer_id).catch(showError);
  } catch (err) {
    if (err.status === 409 && err.data && err.data.duplicates) {
      renderDupBox(err.data.duplicates);
      modalError(new Error("SĐT hoặc email đã có trong hệ thống. Chọn khách có sẵn, hoặc bấm Lưu khách lần nữa để xác nhận là khách khác."));
      form.dataset.confirm = "1";
      return;
    }
    if (err.status === 409 && err.data && err.data.code === "pet_duplicate" && typeof showPetDupInForm === "function") {
      showPetDupInForm(form, err.data, { customerId: form.dataset.existingCustomer || "", saveLabel: "Lưu khách" });
      if (err.data.can_force) form.dataset.petConfirm = "1";
      return;
    }
    modalError(err);
  }
}

/* ---------------------------------------------------------------- Cases */
async function renderCases() {
  const el = $("view-cases");
  if (!el.dataset.ready) {
    el.innerHTML = `
      <div class="card">
        <div class="card-head"><h2>Ca</h2></div>
        <div class="toolbar">
          <input class="grow" id="caseQuery" placeholder="Tìm số ca, khách, tên bé" />
          <select id="caseStage">${opt(L.stage, "", "Mọi giai đoạn")}</select>
          ${!canMoney() ? "" : `<select id="caseDeposit">${opt(L.deposit, "", "Mọi trạng thái cọc")}</select>`}
          <select id="caseCustody">${opt(L.custody, "", "Ai giữ hồ sơ: tất cả")}</select>
        </div>
        <div class="table-wrap" id="caseTable"></div>
      </div>`;
    el.dataset.ready = "1";
    ["caseQuery", "caseStage", "caseDeposit", "caseCustody"].forEach((i) => { const n = $(i); if (n) n.addEventListener("change", refresh); });
  }
  const params = new URLSearchParams();
  const q = $("caseQuery").value.trim();
  if (q) params.set("q", q);
  if ($("caseStage").value) params.set("stage", $("caseStage").value);
  if ($("caseDeposit") && $("caseDeposit").value) params.set("deposit_status", $("caseDeposit").value);
  if ($("caseCustody").value) params.set("custody_holder_type", $("caseCustody").value);
  const res = await api(`/api/cases?${params}`);
  const rows = res.data;
  const showMoney = canMoney();
  const showTk = canSeeTickets();
  const showRules = can("rules.view") && !isPartner();
  $("caseTable").innerHTML = rows.length
    ? `<table><thead><tr><th>Số ca</th><th>Bé / khách</th><th>Điểm đến</th><th>Giai đoạn</th>${showRules ? "<th>Điều kiện / giấy tờ</th>" : ""}${showMoney ? '<th class="num">Báo giá</th><th>Cọc</th><th class="num">Còn lại</th>' : ""}<th>Ai giữ hồ sơ gốc</th>${showTk ? '<th class="num">Phản ánh mở</th>' : ""}<th>Ngày bay</th></tr></thead><tbody>
      ${rows.map((r) => `<tr class="clickable" data-case="${esc(r.id)}"><td><strong>${esc(r.case_number)}</strong></td><td>${esc(r.pet_name)}<br><span class="small muted">${esc(r.customer_name)}</span></td><td>${esc(r.destination_name || r.destination_country_code || "")}</td><td>${stageChip(r.stage)}</td>${showRules ? `<td>${r.rule_status ? ruleChip(r.rule_status) : ""}${r.earliest_flight ? `<br><span class="small muted">bay sớm nhất ${d(r.earliest_flight)}</span>` : ""}${r.checklist_total ? `<br><span class="small ${r.checklist_open ? "" : "muted"}">${r.checklist_open ? `còn ${r.checklist_open}/${r.checklist_total} giấy tờ` : "đủ giấy tờ"}</span>` : ""}</td>` : ""}${showMoney ? `<td class="num">${moneyFx(r.quote_amount, r.currency, r.quote_amount_vnd)}</td><td>${depositChip(r.deposit_status)}</td><td class="num">${money(r.remaining_balance, "VND")}</td>` : ""}<td class="small">${esc(custodyText(r))}</td>${showTk ? `<td class="num">${r.open_ticket_count ? chip(r.open_ticket_count, "danger") : "0"}</td>` : ""}<td>${d(r.travel_date)}</td></tr>`).join("")}
      </tbody></table>`
    : `<p class="empty">Không có ca.</p>`;
  bindRowLinks($("caseTable"));
}

/** Mốc mặc định (sinh theo điểm đến) và mốc tùy chỉnh (milestone_key = custom). */
function msSourceBadge(m) {
  return m && m.milestone_key === "custom"
    ? `<span class="ms-src ms-custom" title="Mốc nhân viên tự thêm">Tùy chỉnh</span>`
    : `<span class="ms-src ms-default" title="Mốc tạo theo điểm đến">Mặc định</span>`;
}

/** Gắn một bé có sẵn của khách vào ca (bé là bản ghi riêng, có ID). */
async function openCasePetForm(c) {
  const res = await api(`/api/pets?customer_id=${encodeURIComponent(c.customer_id)}`);
  const pets = res.data || [];
  if (!pets.length) { toast("Khách chưa có bé nào"); return; }
  openModal(`Đổi bé cho ca ${esc(c.case_number)}`, `
    <form id="fCasePet" class="form-grid">
      <label class="full">Bé có sẵn của ${esc(c.customer_name || "khách")}<select name="pet_id">${pets.map((p) => `<option value="${esc(p.id)}" ${p.id === c.pet_id ? "selected" : ""}>${esc(p.name)}${L.species[p.species] ? " · " + esc(L.species[p.species]) : ""}${p.microchip_number ? " · chip " + esc(p.microchip_number) : ""}</option>`).join("")}</select></label>
      <p class="full small muted">Bé của ba mẹ khác? Mở trang khách, bấm + Bé, chọn Không. Đổi bé không xóa giấy tờ đã có trong ca. Nếu bé khác loài, hệ thống sẽ hỏi cập nhật checklist theo loài.</p>
      <div class="full row-actions"><button class="primary" type="submit">Lưu</button></div>
    </form>`);
  $("fCasePet").addEventListener("submit", async (e) => {
    e.preventDefault();
    const petId = new FormData(e.target).get("pet_id");
    if (petId === c.pet_id) { closeModal(); return; }
    const newPet = pets.find((p) => p.id === petId);
    const oldSpecies = c.pet_species || "";
    try {
      await patch(`/api/cases/${c.id}`, { pet_id: petId });
      refresh();
      if (newPet && oldSpecies && newPet.species !== oldSpecies && can("checklist.edit")) {
        openSpeciesSyncPrompt(c, oldSpecies, newPet);
        return;
      }
      closeModal();
      toast("Đã đổi bé cho ca");
      openCase(c.id).catch(showError);
    } catch (err) { modalError(err); }
  });
}

async function openSpeciesSyncPrompt(c, oldSpecies, newPet) {
  const sv = (k) => L.species[k] || k;
  let check = null;
  try { check = (await api(`/api/cases/${c.id}/checklist/species-check`)).data; } catch { /* vẫn hỏi */ }
  const note = typeof checklistSpeciesNote === "function" ? checklistSpeciesNote({ ...c, pet_species: newPet.species }) : "";
  const hide = check ? Number(check.to_hide || 0) : 0;
  const restore = check ? Number(check.to_restore || 0) : 0;
  openModal("Bé khác loài: cập nhật checklist?", `
    <div class="species-prompt">
      <p>Ca ${esc(c.case_number)} vừa đổi từ <strong>${esc(sv(oldSpecies))}</strong> sang <strong>${esc(newPet.name)} (${esc(sv(newPet.species))})</strong>.</p>
      ${note ? `<div class="ck-species-banner info">${ico("paw", 16)} <span>${esc(note)}</span></div>` : ""}
      <ul class="small">
        <li>${hide ? `${hide} mục chỉ dành cho loài cũ sẽ được ẩn (đánh dấu Không áp dụng), không xóa.` : "Không có mục nào cần ẩn."}</li>
        ${restore ? `<li>${restore} mục đã ẩn trước đó sẽ được khôi phục.</li>` : ""}
        <li>Mục còn thiếu theo yêu cầu của ${esc(sv(newPet.species))} sẽ được thêm vào.</li>
      </ul>
      <p class="small muted">Có thể làm sau bằng nút "Cập nhật theo yêu cầu mới" ở checklist.</p>
      <div class="row-actions"><button class="primary" type="button" id="btnSpYes">Cập nhật checklist theo loài</button><button class="secondary" type="button" id="btnSpNo">Để sau</button></div>
    </div>`);
  $("btnSpNo").addEventListener("click", () => { closeModal(); toast("Đã đổi bé cho ca. Checklist chưa cập nhật theo loài."); openCase(c.id).catch(showError); });
  $("btnSpYes").addEventListener("click", async () => {
    try {
      const r = await post(`/api/cases/${c.id}/checklist/init`);
      const d = r.data || {};
      closeModal();
      const parts = [d.created ? `thêm ${d.created} mục` : "", d.hidden ? `ẩn ${d.hidden} mục` : "", d.restored ? `khôi phục ${d.restored} mục` : ""].filter(Boolean);
      toast(`Đã đổi bé và cập nhật checklist${parts.length ? ": " + parts.join(", ") : ""}.`);
      openCase(c.id).catch(showError);
    } catch (err) { modalError(err); }
  });
}

function openCaseForm(customer) {
  const pets = customer.pets || [];
  if (!pets.length) { toast("Khách chưa có bé nào. Bấm + Bé trước khi mở ca."); return; }
  openModal(`Mở ca cho ${customer.full_name}`, `
    <form id="fCase" class="form-grid">
      <label>Bé có sẵn của khách *<select name="pet_id">${pets.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}${L.species[p.species] ? " · " + esc(L.species[p.species]) : ""}${p.microchip_number ? " · chip " + esc(p.microchip_number) : ""}</option>`).join("")}</select></label>
      <label>Loại ca<select name="case_kind"><option value="export">Ca xuất</option><option value="import">Ca nhập</option><option value="domestic">Bay nội địa</option></select></label>
      <label>Điểm đến *<select name="destination_id"><option value="">— Chọn nước —</option>${state.destinations.map((x) => `<option value="${esc(x.id)}">${esc(x.country_name)}</option>`).join("")}</select></label>
      ${airportField("origin_airport", "Sân bay đi", "SGN")}
      ${airportField("destination_airport", "Sân bay đến", "")}
      <label>Ngày bay dự kiến<input type="date" name="travel_date" /></label>
      <label>Dịch vụ<select name="service_type">${opt(L.service, "relocation")}</select></label>
      <label>Hình thức bay<select name="pet_travel_mode">${opt(L.travelMode, "tbd")}</select></label>
      <label>Báo giá<input type="number" min="0" name="quote_amount" /></label>
      <label>Tiền tệ<select name="currency"><option>VND</option><option>USD</option><option>EUR</option></select></label>
      ${typeof pvOwnerField === "function" ? pvOwnerField("owner_sales_id", "Phụ trách ca (Sales)", "sales") + pvOwnerField("owner_document_id", "Phụ trách giấy tờ", "document_staff", { def: "" }) : ""}
      <label class="full">Ghi chú<input name="notes" /></label>
      <div class="full row-actions"><button class="primary" type="submit">Mở ca</button></div>
    </form>`);
  if (typeof pvUpgradeDestForm === "function") pvUpgradeDestForm($("fCase"), "destination_id", 'select[name="case_kind"]');
  loadAirports().then(() => { $("fCase").querySelectorAll(".pv-ap-q").forEach((q) => { q.value = apLabel(q.nextElementSibling.value); }); bindCaseAirportForm($("fCase"), "destination_id"); });
  $("fCase").addEventListener("submit", async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target));
    if (!body.quote_amount) { delete body.quote_amount; delete body.currency; }
    try {
      const res = await pvPostCase({ ...body, customer_id: customer.id });
      closeModal();
      toast(`Đã mở ca ${res.data.case_number}`);
      openCase(res.data.id).catch(showError);
      refresh();
    } catch (err) { modalError(err); }
  });
}

function suggestStages(cur) {
  return ({ lead: ["consult_quote"], consult_quote: ["deposit", "lead"], deposit: ["documents", "consult_quote"], documents: ["operation", "deposit"], operation: ["flight", "documents"], flight: ["complete"] })[cur] || [];
}

function holderLabel(type, userName, name) {
  if (!type) return "Chưa ghi nhận";
  if (type === "staff") return userName || L.custody.staff;
  return `${L.custody[type] || type}${name ? " " + name : ""}`;
}

function fmtTracked(field, v, cur) {
  if (v === null || v === undefined) return "trống";
  if (field === "quote_amount" || field === "deposit_amount") return money(v, cur);
  if (field === "deposit_status") return L.deposit[v] || v;
  if (field.endsWith("_date")) return d(v);
  return v;
}

function milestoneDay(v) { return String(v || "").slice(0, 10); }
/** Thực tế sau dự kiến → Trễ (kể cả đã làm). Không ghi đè dữ liệu, chỉ hiển thị. */
function milestoneStatusCode(m, today) {
  const planned = milestoneDay(m.planned_date);
  const actual = milestoneDay(m.actual_date);
  const t = milestoneDay(today);
  if (actual) return planned && actual > planned ? "late" : "done";
  if (planned && t && planned < t) return "overdue";
  if (planned) return "scheduled";
  return "unscheduled";
}
function milestoneStatus(m, today) {
  const st = (m.display_status || milestoneStatusCode(m, today));
  if (st === "late") return chip("Trễ", "danger");
  if (st === "done") return chip("Xong", "ok");
  if (st === "overdue") return chip("Trễ", "danger");
  if (st === "scheduled") return chip("Đã lên lịch", "info");
  return chip("Chưa lên lịch", "grey");
}

async function openCase(id) {
  const [res] = await Promise.all([api(`/api/cases/${id}`), typeof loadAirports === "function" ? loadAirports() : null]);
  const c = res.data;
  state.currentCase = c;
  const partner = isPartner();
  const ms = c.milestones || [];
  const today = todayVN();
  const nexts = suggestStages(c.stage);
  const w = canWrite();
  const foreign = c.currency && c.currency !== "VND";
  const pays = c.payments || [];
  const payHtml = pays.length
    ? `<table class="pay-table"><thead><tr><th>Ngày</th><th>Loại</th><th class="num">Số tiền gốc</th><th class="num">Quy ra VND</th><th>Ghi chú</th></tr></thead><tbody>${pays.map((p) =>
        `<tr><td>${d(p.paid_at || p.created_at)}</td><td>${esc(L.payKind[p.kind] || p.kind)}</td><td class="num">${money(p.amount, p.currency)}</td><td class="num">${p.currency && p.currency !== "VND" ? `${money(p.amount_vnd)}<br><span class="small muted">tỷ giá ${new Intl.NumberFormat("vi-VN").format(p.fx_rate_to_vnd || 0)}</span>` : money(p.amount_vnd ?? p.amount)}</td><td class="small">${esc(p.reference || p.notes || "")}</td></tr>`).join("")}</tbody></table>`
    : "";
  const moneyHtml = partner || !canMoney() || !("quote_amount" in c) ? "" : `
    <h3>Báo giá và thanh toán <span class="small muted">(tổng tính bằng VND)</span></h3>
    <div class="stat-row">
      <div class="stat"><div class="label">Báo giá</div><div class="value">${money(foreign ? c.quote_amount_vnd : c.quote_amount, "VND")}</div><div class="small muted">${foreign ? `${money(c.quote_amount, c.currency)} · 1 ${c.currency} = ${c.quote_fx_rate ? new Intl.NumberFormat("vi-VN").format(c.quote_fx_rate) + " đ" : "chưa có tỷ giá"} · ` : ""}${c.quote_date ? "ngày " + d(c.quote_date) : "chưa có ngày"}</div></div>
      <div class="stat"><div class="label">Cọc</div><div class="value">${depositChip(c.deposit_status)}</div><div class="small muted">${c.deposit_amount != null ? (foreign ? `${money(c.deposit_amount, c.currency)} ≈ ${money(c.deposit_amount_vnd)}` : money(c.deposit_amount)) : ""} ${c.deposit_date ? "· " + d(c.deposit_date) : ""}</div></div>
      <div class="stat"><div class="label">Đã thu</div><div class="value">${money(c.paid_total, "VND")}</div><div class="small muted">${pays.length} khoản</div></div>
      <div class="stat"><div class="label">Còn lại</div><div class="value">${money(c.remaining_balance, "VND")}</div><div class="small muted">${c.paid_full_date ? "đủ ngày " + d(c.paid_full_date) : ""}</div></div>
    </div>
    ${payHtml}
    ${canMoneyEdit() ? `<div class="row-actions"><button class="secondary small" id="btnTracking">Sửa báo giá / cọc</button><button class="secondary small" id="btnPayment">Ghi nhận thanh toán</button></div>` : ""}`;
  const custodyLog = (c.custody_log || []).length
    ? `<ul class="list">${c.custody_log.map((l) => `<li><span>${dt(l.moved_at)}: ${esc(holderLabel(l.from_type, l.from_user_name, l.from_name))} → <strong>${esc(holderLabel(l.to_type, l.to_user_name, l.to_name))}</strong>${l.note ? `<br><span class="small muted">${esc(l.note)}</span>` : ""}</span><span class="small muted">${esc(l.recorded_by_name || "")}</span></li>`).join("")}</ul>`
    : `<p class="empty">Chưa có lần bàn giao nào.</p>`;
  const msHtml = ms.length
    ? `<table class="ms-table"><thead><tr><th>Mốc</th><th>Dự kiến</th><th>Thực tế</th><th>Trạng thái</th>${w ? "<th></th>" : ""}</tr></thead><tbody>
      ${ms.map((m) => `<tr data-ms="${esc(m.id)}"><td>${esc(m.label)} ${msSourceBadge(m)}</td>
        <td>${w ? `<input type="date" data-f="planned_date" value="${esc(m.planned_date || "")}" />` : d(m.planned_date)}</td>
        <td>${w ? `<input type="date" data-f="actual_date" value="${esc(m.actual_date || "")}" />` : d(m.actual_date)}</td>
        <td>${milestoneStatus(m, today)}</td>
        ${w ? `<td>${m.milestone_key === "custom" ? `<button class="small ghost" data-msdel="${esc(m.id)}">Xóa</button>` : ""}</td>` : ""}</tr>`).join("")}
      </tbody></table>`
    : `<p class="empty">Chưa có mốc.</p>`;
  const ticketsHtml = (c.tickets || []).length
    ? `<ul class="list">${c.tickets.map((t) => `<li class="clickable" data-ticket="${esc(t.id)}"><span><strong>${esc(t.ticket_number)}</strong> ${esc(t.title)}<br><span class="small muted">${esc(L.ticketType[t.ticket_type])} · ${esc(t.assignee_name || "chưa giao")} · hạn ${d(t.due_date)}</span></span><span>${priorityChip(t.priority)} ${ticketStatusChip(t.status)}</span></li>`).join("")}</ul>`
    : `<p class="empty">Không có phản ánh.</p>`;
  const docsHtml = (c.documents || []).length
    ? `<ul class="list">${c.documents.map((doc) => `<li><span>${esc(doc.title || doc.doc_type)} ${chip(L.docStatus[doc.status] || doc.status)}</span><span>${doc.r2_key ? `${(typeof canPreviewName === "function" && canPreviewName(doc.file_name || doc.title, doc.content_type)) ? `<a href="#" data-docview="${esc(doc.id)}" data-name="${esc(doc.file_name || doc.title || "tep")}" data-type="${esc(doc.content_type || "")}">Xem</a> ` : ""}<a href="#" data-docdl="${esc(doc.id)}">Tải tệp</a>` : `<span class="muted">Chưa có tệp</span>`}</span></li>`).join("")}</ul>`
    : `<p class="empty">Chưa có tài liệu.</p>`;
  const attHtml = attachmentsBlock(c.attachments || [], { documents: c.documents || [] });
  const trackHtml = partner || !canMoney() ? "" : `<h3>Lịch sử báo giá / cọc</h3>${(c.tracking_log || []).length
    ? `<ul class="list">${c.tracking_log.map((l) => `<li><span>${esc(L.field[l.field] || l.field)}: ${esc(fmtTracked(l.field, l.old_value, c.currency))} → <strong>${esc(fmtTracked(l.field, l.new_value, c.currency))}</strong>${l.note ? ` <span class="small muted">(${esc(l.note)})</span>` : ""}</span><span class="small muted">${esc(l.changed_by_name || "")} · ${dt(l.created_at)}</span></li>`).join("")}</ul>`
    : `<p class="empty">Chưa có thay đổi.</p>`}`;
  const owners = c.owners || [];
  const archived = Boolean(c.archived_at);
  const petsList = Array.isArray(c.case_pets) && c.case_pets.length
    ? c.case_pets
    : (c.pet_id ? [{ pet_id: c.pet_id, name: c.pet_name, role: "primary" }] : []);
  const canAddPet = w && !partner && !archived && !c.is_cancelled && c.stage !== "complete" && petsList.length < 2;
  const petBits = petsList.map((p) => `<a href="#" data-pet="${esc(p.pet_id)}">${esc(pvbe(p.name))}</a>`).join('<span class="pv-case-dot"> và </span>');
  const plusBtn = canAddPet ? `<button type="button" class="pv-case-plus pvcp-add-btn" id="pvcpAdd" title="Thêm bé phụ" aria-label="Thêm bé phụ">+</button>` : "";
  const swapBtn = w && !partner && c.stage !== "complete" && !c.is_cancelled ? `<button type="button" class="ghost small pv-case-swap" id="btnCasePet" title="Đổi sang bé khác hoặc gắn bé có sẵn vào ca này">Đổi</button>` : "";
  const destLab = esc(c.destination_name || c.destination_country_code || "Chưa có điểm đến");
  const pkgLab = esc(L.service[c.service_type] || c.service_type || "");
  const flightLab = [d(c.travel_date) || "Chưa có ngày bay", esc(L.travelMode[c.pet_travel_mode] || "")].filter((v) => v && String(v).trim()).join(" · ");
  const routeLab = esc(apRoute(c)) || `<span class="muted">Chưa chọn sân bay</span>`;
  const routeEdit = w && !partner && !archived ? ` <button type="button" class="ghost small" id="btnRoute">Sửa</button>` : "";
  const archiveBtn = !archived && !c.hidden_at && typeof canArchiveItem === "function" && canArchiveItem("case", c)
    ? `<button class="ghost small" type="button" id="btnArchive">${ico("inbox", 14)} Ẩn</button>` : "";
  const hideBtn = c.can_hide
    ? `<button class="ghost small pv-hide-btn" type="button" id="btnHideOverdue">${ico("trash", 14)} Xoá</button>` : "";
  const staffBtns = [archiveBtn, hideBtn].filter(Boolean).join("");
  openDrawer(`${c.case_number} · ${c.pet_name}`, `
    ${typeof hiddenCaseBanner === "function" ? hiddenCaseBanner(c) : ""}
    ${typeof archiveBanner === "function" ? archiveBanner("case", c) : ""}
    <div class="pv-case-sum" id="pvCaseSum">
      <div class="pv-case-who">
        <a href="#" data-customer="${esc(c.customer_id)}"><strong>${esc(c.customer_name)}</strong></a>
        <span class="pv-case-dot">·</span>
        ${petBits}${plusBtn}${swapBtn}
      </div>
      <div class="pv-case-chips">
        <span class="pv-case-chip">${destLab}</span>
        ${pkgLab ? `<span class="pv-case-chip">${pkgLab}</span>` : ""}
        <span class="pv-case-chip">${flightLab}</span>
        <span class="pv-case-chip pv-case-route">${routeLab}${routeEdit}</span>
      </div>
    </div>
    ${c.destination_template_id === "dst_other" ? `<p class="pv-ap-note small">${apNoTemplateNote(c.destination_airport)}</p>` : ""}
    ${(() => { /* v1.51: chỉ ghi chủ KHÁC ba mẹ của ca (ba mẹ đã có ở dòng trên, không lặp tên) */
      const others = owners.filter((o) => o.customer_id !== c.customer_id);
      return owners.length > 1 && others.length ? `<p class="small muted pv-case-owners">Ba mẹ khác: ${others.map((o) => `${esc(o.full_name)} (${esc(L.relation[o.relation] || o.relation)})`).join(", ")}</p>` : "";
    })()}
    ${c.is_cancelled ? chip("Đã hủy", "danger") : ""}
    <div id="pvStageBar" class="pv-stagebar" data-case="${esc(c.id)}"></div>
    ${hideBtn ? `<div class="row-actions pv-hide-row">${hideBtn}</div>` : ""}
    ${archiveBtn ? `<div class="row-actions pv-case-staff">${archiveBtn}</div>` : ""}
    ${c.intake_source ? `<div class="kv pv-case-internal"><span class="k">Nguồn form</span><span>${esc(tallyFormLabel(c.intake_source))}</span></div>` : ""}
    ${moneyHtml}
    <h3>Hồ sơ gốc đang ở đâu</h3>
    <div class="card"><div class="card-head"><span><strong>${esc(custodyText(c))}</strong>${c.custody_since ? ` <span class="small muted">từ ${dt(c.custody_since)}</span>` : ""}</span>${w ? `<button class="secondary small" id="btnCustody">Ghi nhận bàn giao</button>` : ""}</div>${custodyLog}</div>
    <h3>Mốc thời gian</h3>${ms.length ? `<p class="small muted ms-legend">${msSourceBadge({ milestone_key: "vaccine" })} tạo theo điểm đến · ${msSourceBadge({ milestone_key: "custom" })} nhân viên tự thêm</p>` : ""}${msHtml}
    ${w ? `<div class="row-actions"><button class="secondary small" id="btnMsDefaults">Tạo mốc mặc định theo điểm đến</button><input id="msLabel" placeholder="Tên mốc khác" /><input type="date" id="msDate" /><button class="secondary small" id="btnMsAdd">Thêm mốc</button></div>` : ""}
    ${caseV14Html(c)}
    ${caseV15Html(c)}
    ${canSeeTickets() ? `<h3>Phản ánh</h3>${ticketsHtml}` : ""}
    ${canTicket() ? `<div class="row-actions"><button class="secondary small" id="btnCaseTicket">Tạo phản ánh</button></div>` : ""}
    <h3>Tệp và link ca</h3>${attHtml}
    <h3>Tài liệu đã tải (mục cũ)</h3>${docsHtml}
    ${canUpload() ? `<form id="uploadForm" class="row-actions"><input name="title" placeholder="Tên mục tài liệu mới" required /><input type="file" name="file" accept=".pdf,.jpg,.jpeg,.png,.webp,.heic,.heif,.doc,.docx" /><button class="secondary small" type="submit">Thêm tài liệu</button></form>` : ""}
    ${trackHtml}
    <h3>Lịch sử giai đoạn</h3>
    <ul class="list">${(c.history || []).map((h) => `<li><span>${esc(L.stage[h.from_stage] || "—")} → <strong>${esc(L.stage[h.to_stage] || h.to_stage)}</strong> ${h.note ? `<span class="small muted">${esc(h.note)}</span>` : ""}</span><span class="small muted">${esc(h.changed_by_name || "")} · ${dt(h.created_at)}</span></li>`).join("")}</ul>`);
  const body = $("drawerBody");
  bindRowLinks(body);
  const on = (bid, fn) => { const b = $(bid); if (b) b.addEventListener("click", fn); };
  const reopen = () => openCase(id).catch(showError);
  on("doTransition", async () => {
    await transitionWithGate(id, $("nextStage").value, $("transitionNote").value, reopen);
  });
  on("btnCasePet", () => openCasePetForm(c).catch(showError));
  on("btnRoute", () => openRouteForm(c));
  if (typeof bindArchiveButtons === "function") bindArchiveButtons(body, "case", c, () => { reopen(); refresh(); });
  if (typeof bindHiddenButtons === "function") bindHiddenButtons(body, c, () => { reopen(); refresh(); });
  on("btnTracking", () => openTrackingForm(c));
  on("btnPayment", () => openPaymentForm(c));
  on("btnCustody", () => openCustodyForm(c));
  on("btnCaseTicket", () => openTicketForm({ case_id: c.id, label: c.case_number, documents: c.documents }));
  on("btnMsDefaults", async () => { try { const r = await post(`/api/cases/${id}/milestones/defaults`); toast(`Đã tạo ${r.data.created} mốc`); reopen(); } catch (err) { toast(err.message); } });
  on("btnMsAdd", async () => {
    const label = $("msLabel").value.trim();
    if (!label) return;
    try { await post(`/api/cases/${id}/milestones`, { milestone_key: "custom", label, planned_date: $("msDate").value || null }); reopen(); } catch (err) { toast(err.message); }
  });
  body.querySelectorAll("tr[data-ms] input[type=date]").forEach((inp) => inp.addEventListener("change", async () => {
    const mid = inp.closest("tr").dataset.ms;
    const y = body.scrollTop;
    try {
      await patch(`/api/cases/${id}/milestones/${mid}`, { [inp.dataset.f]: inp.value || null });
      toast("Đã lưu mốc");
      body.scrollTop = y;
    } catch (err) { toast(err.message); }
  }));
  body.querySelectorAll("[data-msdel]").forEach((b) => b.addEventListener("click", async () => {
    try { await api(`/api/cases/${id}/milestones/${b.dataset.msdel}`, { method: "DELETE" }); reopen(); } catch (err) { toast(err.message); }
  }));
  bindAttachments(body, { case_id: id }, reopen);
  bindCaseV14(c, body, reopen);
  bindCaseV15(c, body, reopen);
  body.querySelectorAll("[data-docdl]").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); downloadFile(`/api/documents/${a.dataset.docdl}/content`).catch((err) => toast(err.message)); }));
  body.querySelectorAll("[data-docview]").forEach((a) => a.addEventListener("click", (e) => {
    e.preventDefault();
    if (typeof openFilePreview === "function") openFilePreview(`/api/documents/${a.dataset.docview}/content`, a.dataset.name, a.dataset.type).catch((err) => toast(err.message));
    else downloadFile(`/api/documents/${a.dataset.docview}/content`).catch((err) => toast(err.message));
  }));
  const up = $("uploadForm");
  if (up) up.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    if (typeof prepareFormDataImages === "function") await prepareFormDataImages(fd);
    fd.set("case_id", id);
    try { await api("/api/documents", { method: "POST", body: fd }); (typeof toastWithCompress === "function" ? toastWithCompress : toast)("Đã tải tài liệu", fd); reopen(); } catch (err) { toast(err.message); }
  });
}

function openTrackingForm(c) {
  openModal(`Báo giá / cọc · ${c.case_number}`, `
    <form id="fTrack" class="form-grid">
      <label>Báo giá<input type="number" min="0" name="quote_amount" value="${esc(c.quote_amount ?? "")}" /></label>
      <label>Tiền tệ<select name="currency">${["VND", "USD", "EUR"].map((x) => `<option ${x === c.currency ? "selected" : ""}>${x}</option>`).join("")}</select></label>
      <label>Ngày báo giá<input type="date" name="quote_date" value="${esc(c.quote_date || "")}" /></label>
      <label>Trạng thái cọc<select name="deposit_status">${opt(L.deposit, c.deposit_status || "none")}</select></label>
      <label>Số tiền cọc<input type="number" min="0" name="deposit_amount" value="${esc(c.deposit_amount ?? "")}" /></label>
      <label>Ngày cọc<input type="date" name="deposit_date" value="${esc(c.deposit_date || "")}" /></label>
      <label>Ngày thanh toán đủ<input type="date" name="paid_full_date" value="${esc(c.paid_full_date || "")}" /></label>
      <label class="full">Ghi chú thay đổi<input name="note" placeholder="Ví dụ: khách đồng ý báo giá mới sau khi đổi hãng bay" /></label>
      <p class="full small muted" style="margin:0">Báo giá USD / EUR được quy ra VND theo tỷ giá hiệu lực tại ngày báo giá (Quản trị &gt; Tỷ giá) và lưu cố định cho ca này.</p>
      <div class="full row-actions"><button class="primary" type="submit">Lưu</button><span class="small muted">Mọi thay đổi được lưu vào lịch sử.</span></div>
    </form>`);
  $("fTrack").addEventListener("submit", async (e) => {
    e.preventDefault();
    const b = Object.fromEntries(new FormData(e.target));
    for (const k of ["quote_amount", "deposit_amount"]) b[k] = b[k] === "" ? null : Number(b[k]);
    try { await patch(`/api/cases/${c.id}/tracking`, b); closeModal(); toast("Đã lưu báo giá / cọc"); openCase(c.id).catch(showError); refresh(); } catch (err) { modalError(err); }
  });
}

function openPaymentForm(c) {
  openModal(`Ghi nhận thanh toán · ${c.case_number}`, `
    <form id="fPay" class="form-grid">
      <label>Loại<select name="kind">${opt(L.payKind, c.deposit_status === "none" ? "deposit" : "balance")}</select></label>
      <label>Số tiền<input type="number" min="0.01" step="any" name="amount" required /></label>
      <label>Tiền tệ<select name="currency">${["VND", "USD", "EUR"].map((x) => `<option ${x === (c.currency || "VND") ? "selected" : ""}>${x}</option>`).join("")}</select></label>
      <label>Hình thức<select name="method"><option value="bank_transfer">Chuyển khoản</option><option value="cash">Tiền mặt</option><option value="other">Khác</option></select></label>
      <label>Ngày nhận<input type="date" name="paid_at" value="${todayVN()}" /></label>
      <label class="full">Mã giao dịch / ghi chú<input name="reference" /></label>
      <div class="full row-actions"><button class="primary" type="submit">Ghi nhận</button><span class="small muted">Ngoại tệ được quy ra VND theo tỷ giá hiệu lực ngày nhận (lưu cố định). Khoản cọc đầu tiên tự chuyển trạng thái sang "Đã cọc".</span></div>
    </form>`);
  $("fPay").addEventListener("submit", async (e) => {
    e.preventDefault();
    const b = Object.fromEntries(new FormData(e.target));
    b.amount = Number(b.amount);
    if (b.paid_at) b.paid_at = `${b.paid_at}T00:00:00Z`;
    try { await post(`/api/cases/${c.id}/payments`, b); closeModal(); toast("Đã ghi nhận thanh toán"); openCase(c.id).catch(showError); refresh(); } catch (err) { modalError(err); }
  });
}

function openCustodyForm(c) {
  const types = Object.fromEntries(Object.entries(L.custody).filter(([k]) => k !== "unknown"));
  openModal(`Bàn giao hồ sơ gốc · ${c.case_number}`, `
    <form id="fCustody" class="form-grid">
      <label>Người / nơi nhận<select name="to_type" id="cuType">${opt(types, "staff")}</select></label>
      <label id="cuStaffWrap">Nhân viên<select name="to_user_id">${state.staff.map((s) => `<option value="${esc(s.id)}">${esc(s.name)} · ${esc(L.role[s.role] || s.role)}</option>`).join("")}</select></label>
      <label id="cuNameWrap" style="display:none">Tên nơi giữ<input name="to_name" placeholder="Ví dụ: Chi cục vùng miền Nam, PK thú y ABC, Viettel Post..." /></label>
      <label>Thời điểm bàn giao<input type="datetime-local" name="moved_at" /></label>
      <label class="full">Ghi chú<input name="note" placeholder="Những giấy tờ gì, mã vận đơn, người ký nhận..." /></label>
      <div class="full row-actions"><button class="primary" type="submit">Lưu bàn giao</button></div>
    </form>`);
  const sync = () => {
    const t = $("cuType").value;
    $("cuStaffWrap").style.display = t === "staff" ? "flex" : "none";
    $("cuNameWrap").style.display = t === "staff" ? "none" : "flex";
  };
  $("cuType").addEventListener("change", sync);
  sync();
  $("fCustody").addEventListener("submit", async (e) => {
    e.preventDefault();
    const b = Object.fromEntries(new FormData(e.target));
    if (b.to_type !== "staff") delete b.to_user_id;
    if (b.to_type === "customer" && !b.to_name) b.to_name = c.customer_name;
    if (b.moved_at) b.moved_at = new Date(b.moved_at).toISOString().replace(/\.\d{3}Z$/, "Z"); else delete b.moved_at;
    try { await post(`/api/cases/${c.id}/custody`, b); closeModal(); toast("Đã ghi nhận bàn giao"); openCase(c.id).catch(showError); refresh(); } catch (err) { modalError(err); }
  });
}

/* ---------------------------------------------------------------- Tickets */
async function renderTickets() {
  const el = $("view-tickets");
  if (!el.dataset.ready) {
    el.innerHTML = `
      <div class="card">
        <div class="card-head"><h2>Phản ánh</h2><span class="small muted">Tạo phản ánh từ trang ca hoặc trang bé.</span></div>
        <div class="toolbar">
          <input class="grow" id="tkQuery" placeholder="Tìm tiêu đề, số phản ánh, số ca, tên bé" />
          <select id="tkStatus"><option value="open_all">Đang mở</option>${opt(L.ticketStatus, "")}<option value="">Tất cả</option></select>
          <select id="tkPriority">${opt(L.priority, "", "Mọi mức ưu tiên")}</select>
          <select id="tkType">${opt(L.ticketType, "", "Mọi loại")}</select>
          ${isPartner() ? "" : `<label class="small"><input type="checkbox" id="tkMine" /> Giao cho tôi</label>`}
          <label class="small"><input type="checkbox" id="tkOverdue" /> Quá hạn</label>
        </div>
        <div class="table-wrap" id="tkTable"></div>
      </div>`;
    el.dataset.ready = "1";
    ["tkQuery", "tkStatus", "tkPriority", "tkType", "tkMine", "tkOverdue"].forEach((i) => { const n = $(i); if (n) n.addEventListener("change", refresh); });
  }
  const p = new URLSearchParams();
  if ($("tkQuery").value.trim()) p.set("q", $("tkQuery").value.trim());
  if ($("tkStatus").value) p.set("status", $("tkStatus").value);
  if ($("tkPriority").value) p.set("priority", $("tkPriority").value);
  if ($("tkType").value) p.set("ticket_type", $("tkType").value);
  if ($("tkMine") && $("tkMine").checked) p.set("assignee", "me");
  if ($("tkOverdue").checked) p.set("overdue", "1");
  const res = await api(`/api/tickets?${p}`);
  $("tkTable").innerHTML = res.data.length
    ? `<table><thead><tr><th>Phản ánh</th><th>Loại</th><th>Ca / bé</th><th>Ưu tiên</th><th>Trạng thái</th><th>Phụ trách</th><th>Hạn</th></tr></thead><tbody>
      ${res.data.map((t) => `<tr class="clickable" data-ticket="${esc(t.id)}"><td><strong>${esc(t.ticket_number)}</strong><br>${esc(t.title)}</td><td>${esc(L.ticketType[t.ticket_type])}</td><td>${esc(t.case_number || "—")}<br><span class="small muted">${esc(t.pet_name || "")} · ${esc(t.customer_name || "")}</span></td><td>${priorityChip(t.priority)}</td><td>${ticketStatusChip(t.status)}</td><td>${esc(t.assignee_name || "—")}</td><td>${t.is_overdue ? `<strong style="color:var(--danger)">${d(t.due_date)}</strong>` : d(t.due_date)}</td></tr>`).join("")}
      </tbody></table>`
    : `<p class="empty">Không có phản ánh phù hợp.</p>`;
  bindRowLinks($("tkTable"));
}

function staffOptions(sel, blank = "Chưa giao") {
  return `<option value="">${esc(blank)}</option>` + state.staff.map((s) => `<option value="${esc(s.id)}" ${s.id === sel ? "selected" : ""}>${esc(s.name)} · ${esc(L.role[s.role] || s.role)}</option>`).join("");
}

function openTicketForm(ctx) {
  const types = role() === "accountant" ? { payment: L.ticketType.payment } : L.ticketType;
  openModal(`Tạo phản ánh cho ${ctx.label}`, `
    <form id="fTicket" class="form-grid">
      <label>Loại vấn đề<select name="ticket_type">${opt(types, Object.keys(types)[0])}</select></label>
      <label>Ưu tiên<select name="priority">${opt(L.priority, "normal")}</select></label>
      <label class="full">Tiêu đề *<input name="title" required placeholder="Ví dụ: Giấy tiêm dại sai số chip, kết quả titer chưa đạt..." /></label>
      <label class="full">Mô tả<textarea name="description"></textarea></label>
      <label>Người phụ trách<select name="assignee_id">${staffOptions("")}</select></label>
      <label>Hạn xử lý<input type="date" name="due_date" /></label>
      ${ctx.documents && ctx.documents.length ? `<label class="full">Tài liệu liên quan<select name="document_id"><option value="">Không</option>${ctx.documents.map((x) => `<option value="${esc(x.id)}">${esc(x.title || x.doc_type)}</option>`).join("")}</select></label>` : ""}
      <div class="full row-actions"><button class="primary" type="submit">Tạo phản ánh</button></div>
    </form>`);
  $("fTicket").addEventListener("submit", async (e) => {
    e.preventDefault();
    const b = Object.fromEntries(new FormData(e.target));
    Object.keys(b).forEach((k) => { if (b[k] === "") delete b[k]; });
    if (ctx.case_id) b.case_id = ctx.case_id;
    if (ctx.pet_id) b.pet_id = ctx.pet_id;
    try { const r = await post("/api/tickets", b); closeModal(); toast(`Đã tạo phản ánh ${r.data.ticket_number}`); openTicket(r.data.id).catch(showError); refresh(); } catch (err) { modalError(err); }
  });
}

async function openTicket(id) {
  const res = await api(`/api/tickets/${id}`);
  const t = res.data;
  state.currentTicket = t;
  const editable = can("tickets.edit") || (can("tickets.edit_payment") && t.ticket_type === "payment");
  const canCmt = can("tickets.edit") || can("tickets.edit_payment");
  openDrawer(`${t.ticket_number} · ${t.title}`, `
    <div class="row-actions" style="margin-top:0">${priorityChip(t.priority)} ${ticketStatusChip(t.status)} ${chip(L.ticketType[t.ticket_type], "grey")}</div>
    <div class="kv" style="margin-top:10px">
      <span class="k">Ca</span><span>${t.case_id ? `<a href="#" data-case="${esc(t.case_id)}">${esc(t.case_number)}</a>` : "—"}</span>
      <span class="k">Bé</span><span>${t.pet_id ? `<a href="#" data-pet="${esc(t.pet_id)}">${esc(t.pet_name)}</a>` : "—"}</span>
      <span class="k">Khách</span><span>${esc(t.customer_name || "—")}</span>
      <span class="k">Tài liệu</span><span>${esc(t.document_title || "—")}</span>
      <span class="k">Người tạo</span><span>${esc(t.reporter_name || "—")} · ${dt(t.created_at)}</span>
      ${"description" in t ? `<span class="k">Mô tả</span><span>${esc(t.description || "—")}</span>` : ""}
      ${t.resolution ? `<span class="k">Cách giải quyết</span><span>${esc(t.resolution)}</span>` : ""}
    </div>
    ${editable ? `
    <form id="fTicketEdit" class="form-grid" style="margin-top:14px">
      <label>Trạng thái<select name="status">${opt(L.ticketStatus, t.status)}</select></label>
      <label>Ưu tiên<select name="priority">${opt(L.priority, t.priority)}</select></label>
      <label>Người phụ trách<select name="assignee_id">${staffOptions(t.assignee_id)}</select></label>
      <label>Hạn xử lý<input type="date" name="due_date" value="${esc(t.due_date || "")}" /></label>
      <label class="full">Cách giải quyết<input name="resolution" value="${esc(t.resolution || "")}" /></label>
      <div class="full row-actions"><button class="primary small" type="submit">Lưu thay đổi</button></div>
    </form>` : `<div class="kv" style="margin-top:10px"><span class="k">Phụ trách</span><span>${esc(t.assignee_name || "—")}</span><span class="k">Hạn</span><span>${d(t.due_date)}</span></div>`}
    ${t.comments ? `<h3>Trao đổi</h3>
      <ul class="comments">${t.comments.map((cm) => `<li class="${cm.kind}"><strong>${esc(cm.author_name || "")}</strong> <span class="small muted">${dt(cm.created_at)}</span><br>${esc(cm.body)}</li>`).join("")}</ul>
      ${canCmt ? `<form id="fComment" class="row-actions"><input name="body" style="flex:1" placeholder="Cập nhật: đã gọi khách, chờ phòng khám gửi lại giấy..." required /><button class="secondary small" type="submit">Gửi</button></form>` : ""}` : ""}`);
  bindRowLinks($("drawerBody"));
  const fe = $("fTicketEdit");
  if (fe) fe.addEventListener("submit", async (e) => {
    e.preventDefault();
    try { await patch(`/api/tickets/${id}`, Object.fromEntries(new FormData(e.target))); toast("Đã cập nhật ticket"); openTicket(id).catch(showError); refresh(); } catch (err) { toast(err.message); }
  });
  const fc = $("fComment");
  if (fc) fc.addEventListener("submit", async (e) => {
    e.preventDefault();
    try { await post(`/api/tickets/${id}/comments`, Object.fromEntries(new FormData(e.target))); openTicket(id).catch(showError); } catch (err) { toast(err.message); }
  });
  /* v1.71: admin xoá phản ánh — bấm 2 lần để xác nhận */
  if (typeof isAdmin === "function" && isAdmin()) {
    $("drawerBody").insertAdjacentHTML("beforeend", `<div class="pvt-del-zone"><button type="button" class="secondary small danger" id="btnTicketDel">${typeof ico === "function" ? ico("trash", 15) : ""} Xoá phản ánh này</button><span class="small muted">Xoá hẳn cả phần trao đổi, không khôi phục được.</span></div>`);
    const db = $("btnTicketDel");
    db.addEventListener("click", async () => {
      if (db.dataset.armed !== "1") {
        db.dataset.armed = "1"; db.classList.add("is-armed"); db.textContent = "Bấm lần nữa để xoá";
        setTimeout(() => { if (db.isConnected && db.dataset.armed === "1") { db.dataset.armed = ""; db.classList.remove("is-armed"); db.textContent = "Xoá phản ánh này"; } }, 4000);
        return;
      }
      try {
        await api(`/api/tickets/${id}`, { method: "DELETE" });
        closeDrawer();
        toast(`Đã xoá phản ánh ${t.ticket_number}`);
        refresh();
      } catch (err) { toast(err.message); }
    });
  }
}

/* ---------------------------------------------------------------- Calendar */
async function renderCalendar() {
  const el = $("view-calendar");
  if (!state.calMonth) state.calMonth = todayVN().slice(0, 7);
  const res = await api(`/api/schedule/calendar?month=${state.calMonth}`);
  const x = res.data;
  const [y, m] = state.calMonth.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const startOffset = (first.getUTCDay() + 6) % 7; // tuần bắt đầu Thứ 2
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;
  const byDay = {};
  x.events.forEach((ev) => { (byDay[ev.date] = byDay[ev.date] || []).push(ev); });
  const cells = [];
  for (let i = 0; i < totalCells; i++) {
    const day = new Date(Date.UTC(y, m - 1, 1 - startOffset + i));
    const iso = day.toISOString().slice(0, 10);
    const evs = byDay[iso] || [];
    const compactCal = typeof isDesk === "function" ? !isDesk() : window.matchMedia("(max-width: 1023.98px)").matches;
    const evHtml = evs.slice(0, compactCal ? 6 : 5).map((ev) => {
      const cls = [ev.kind === "ticket" ? "ticket" : ev.kind === "flight" || ev.kind === "segment" ? "flight" : ev.kind === "deadline" ? "deadline" : "", ev.kind !== "flight" && ev.status === "done" ? "done" : "", ev.status === "overdue" ? "overdue" : ""].join(" ");
      const link = ev.kind === "ticket" ? `data-ticket="${esc(ev.id)}"` : ev.case_id ? `data-case="${esc(ev.case_id)}"` : "";
      const title = `${esc(ev.case_number || "")} · ${esc(ev.title)}`;
      if (compactCal) return `<div class="ev ev-dot ${cls}" title="${title}" ${link}></div>`;
      return `<div class="ev ${cls}" title="${title}" ${link}>${esc(ev.case_number || "")} ${esc(ev.title)}</div>`;
    }).join("");
    cells.push(`<div class="day ${day.getUTCMonth() !== m - 1 ? "out" : ""} ${iso === x.today ? "today" : ""}" data-cal-date="${esc(iso)}"><span class="n">${day.getUTCDate()}</span>${evHtml}${evs.length > 5 ? `<span class="small muted">+${evs.length - 5} mục</span>` : ""}</div>`);
  }
  el.innerHTML = `
    <div class="card">
      <div class="card-head">
        <h2>Lịch mốc và chuyến bay · Tháng ${m}/${y}</h2>
        <div class="row-actions" style="margin:0"><button class="secondary small" id="calPrev">Tháng trước</button><button class="secondary small" id="calToday">Tháng này</button><button class="secondary small" id="calNext">Tháng sau</button></div>
      </div>
      <div class="legend" style="margin-bottom:10px">
        <span><i style="background:var(--orange)"></i>Ngày bay</span>
        <span><i style="background:var(--orange-soft)"></i>Mốc dự kiến</span>
        <span><i style="background:var(--ok-soft)"></i>Mốc đã xong</span>
        <span><i style="background:var(--warn-soft)"></i>Hạn xuất vé</span>
        <span><i style="background:var(--danger-soft)"></i>Trễ hạn</span>
        ${!canSeeTickets() ? "" : `<span><i style="background:var(--info-soft)"></i>Hạn phản ánh</span>`}
      </div>
      <div class="cal">${["Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7", "Chủ nhật"].map((w) => `<div class="dow">${w}</div>`).join("")}${cells.join("")}</div>
      ${x.events.length ? "" : `<p class="empty">Tháng này chưa có mốc nào. Nhập ngày dự kiến ở mục "Mốc thời gian" của từng ca.</p>`}
    </div>`;
  const shift = (n) => { state.calMonth = new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); renderCalendar().catch(showError); };
  $("calPrev").addEventListener("click", () => shift(-1));
  $("calNext").addEventListener("click", () => shift(1));
  $("calToday").addEventListener("click", () => { state.calMonth = todayVN().slice(0, 7); renderCalendar().catch(showError); });
  bindRowLinks(el);
}

/* ---------------------------------------------------------------- Gantt (SVG, không cần thư viện) */
function diamond(x, y, fill, stroke, title) {
  return `<path d="M ${x} ${y + 4} L ${x + 6} ${y + 17} L ${x} ${y + 30} L ${x - 6} ${y + 17} Z" fill="${fill}" stroke="${stroke}" stroke-width="2"><title>${esc(title)}</title></path>`;
}

async function renderGantt() {
  const el = $("view-gantt");
  const res = await api("/api/schedule/gantt");
  const x = res.data;
  const cases = x.cases;
  const DAY = 7, LABEL_W = 230, ROW_H = 34, HEAD_H = 44;
  const t0 = Date.parse(`${x.from}T00:00:00Z`);
  const days = Math.round((Date.parse(`${x.to}T00:00:00Z`) - t0) / 864e5) + 1;
  const W = LABEL_W + days * DAY + 20;
  const H = HEAD_H + Math.max(cases.length, 1) * ROW_H + 10;
  const xOf = (iso) => LABEL_W + Math.round((Date.parse(`${String(iso).slice(0, 10)}T00:00:00Z`) - t0) / 864e5) * DAY;
  const clampX = (v) => Math.max(LABEL_W, Math.min(W - 20, v));
  const inRange = (v) => v >= LABEL_W && v <= W - 20;
  const parts = [];
  const labels = [];
  const short = (v, n) => { const t = String(v || ""); return t.length > n ? t.slice(0, n - 1) + "…" : t; };
  const cur = new Date(t0);
  cur.setUTCDate(1);
  while (cur.getTime() <= t0 + days * 864e5) {
    const px = xOf(cur.toISOString());
    if (px >= LABEL_W) {
      parts.push(`<line x1="${px}" y1="${HEAD_H - 16}" x2="${px}" y2="${H}" stroke="rgba(122,62,18,0.15)" />`);
      parts.push(`<text x="${px + 4}" y="${HEAD_H - 22}" font-size="12" font-weight="800" fill="#7A3E12">Tháng ${cur.getUTCMonth() + 1}/${cur.getUTCFullYear()}</text>`);
    }
    cur.setUTCMonth(cur.getUTCMonth() + 1);
  }
  for (let i = 0; i < days; i += 7) parts.push(`<line x1="${LABEL_W + i * DAY}" y1="${HEAD_H - 6}" x2="${LABEL_W + i * DAY}" y2="${HEAD_H}" stroke="rgba(122,62,18,0.3)" />`);
  cases.forEach((c, i) => {
    const y = HEAD_H + i * ROW_H;
    if (i % 2 === 0) {
      parts.push(`<rect x="0" y="${y}" width="${W}" height="${ROW_H}" fill="rgba(255,255,255,0.45)" />`);
      labels.push(`<rect x="0" y="${y}" width="${LABEL_W}" height="${ROW_H}" fill="rgba(255,255,255,0.45)" />`);
    }
    labels.push(`<g class="g-row" data-gcase="${esc(c.id)}" style="cursor:pointer"><rect x="0" y="${y}" width="${LABEL_W}" height="${ROW_H}" fill="transparent" /><title>${esc(c.case_number)} · ${esc(c.pet_name)} · ${esc(c.destination_name || "")}</title><text x="10" y="${y + 15}" font-size="12" font-weight="800" fill="#7A3E12">${esc(c.case_number)}</text><text x="10" y="${y + 28}" font-size="11" fill="#8a6f5a">${esc(short(`${c.pet_name || ""} · ${c.destination_name || ""}`, 34))}</text></g>`);
    c.stages.forEach((s) => {
      if (!s.start) return;
      const x1 = clampX(xOf(s.start));
      const x2 = clampX(xOf(s.end || x.today) + DAY);
      if (x2 <= LABEL_W || x1 >= W - 20) return;
      parts.push(`<rect x="${x1}" y="${y + 9}" width="${Math.max(3, x2 - x1)}" height="16" rx="6" fill="${L.stageColor[s.stage] || "#e8823f"}" opacity="${s.status === "done" ? 0.8 : 1}"><title>${esc(c.case_number)} · ${esc(L.stage[s.stage])}: ${d(s.start)} → ${s.status === "done" ? d(s.end) : "nay"}</title></rect>`);
    });
    (c.milestones || []).forEach((mm) => {
      const day = mm.actual_date || mm.planned_date;
      const mx = xOf(day) + DAY / 2;
      if (!inRange(mx)) return;
      const st = milestoneStatusCode(mm, x.today);
      const late = st === "late" || st === "overdue";
      const done = st === "done" || st === "late";
      const color = mm.milestone_key === "flight" ? "#2d5f8a" : late ? "#b42318" : "#7A3E12";
      parts.push(diamond(mx, y, done ? color : "#fff", color, `${mm.label}: ${d(day)}${st === "late" || st === "overdue" ? " (trễ)" : done ? " (xong)" : " (dự kiến)"}`));
    });
    (c.segments || []).forEach((sg) => {
      if (sg.depart_date) {
        const sx = xOf(sg.depart_date) + DAY / 2;
        if (inRange(sx)) parts.push(`<rect x="${sx - 5}" y="${y + 12}" width="10" height="10" fill="${sg.space_status === "confirmed" ? "#2d5f8a" : "#fff"}" stroke="#2d5f8a" stroke-width="2"><title>Chặng ${esc(sg.origin || "?")}-${esc(sg.destination || "?")} ${esc((sg.airline_code || "") + (sg.flight_number || ""))}: ${d(sg.depart_date)} · ${esc(L14.space[sg.space_status] || "")}</title></rect>`);
      }
      if (sg.ticketing_deadline && !sg.owner_pnr) {
        const tx2 = xOf(sg.ticketing_deadline) + DAY / 2;
        if (inRange(tx2)) parts.push(`<polygon points="${tx2},${y + 8} ${tx2 + 6},${y + 20} ${tx2 - 6},${y + 20}" fill="${sg.ticketing_deadline < x.today ? "#b42318" : "#9a5b00"}"><title>Hạn xuất vé ${d(sg.ticketing_deadline)}</title></polygon>`);
      }
    });
    if (c.travel_date && !(c.milestones || []).some((mm) => mm.milestone_key === "flight")) {
      const fx = xOf(c.travel_date) + DAY / 2;
      if (inRange(fx)) parts.push(diamond(fx, y, "#fff", "#2d5f8a", `Ngày bay ${d(c.travel_date)}`));
    }
  });
  const tx = xOf(x.today) + DAY / 2;
  parts.push(`<line x1="${tx}" y1="${HEAD_H - 10}" x2="${tx}" y2="${H}" stroke="#C2410C" stroke-width="2" stroke-dasharray="4 3" /><text x="${tx + 4}" y="${HEAD_H - 6}" font-size="11" font-weight="800" fill="#C2410C">Hôm nay</text>`);
  labels.push(`<text x="10" y="${HEAD_H - 22}" font-size="12" font-weight="800" fill="#7A3E12">Ca</text><line x1="${LABEL_W - 1}" y1="0" x2="${LABEL_W - 1}" y2="${H}" stroke="rgba(122,62,18,0.25)" />`);
  const TW = W - LABEL_W;
  el.innerHTML = `
    <div class="card">
      <div class="card-head"><h2>Gantt ca</h2><span class="small muted">${d(x.from)} → ${d(x.to)} · ${cases.length} ca</span></div>
      <div class="legend" style="margin-bottom:10px">
        ${Object.keys(L.stage).map((s) => `<span><i style="background:${L.stageColor[s]}"></i>${esc(L.stage[s])}</span>`).join("")}
        <span><i style="background:#fff;border:2px solid #7A3E12;transform:rotate(45deg)"></i>Mốc dự kiến</span>
        <span><i style="background:#7A3E12;transform:rotate(45deg)"></i>Mốc đã xong</span>
        <span><i style="background:#2d5f8a"></i>Chặng bay (đặc: đã xác nhận chỗ)</span>
        <span><i style="background:#9a5b00;clip-path:polygon(50% 0,100% 100%,0 100%)"></i>Hạn xuất vé</span>
        <span><i style="background:#fff;border:2px solid #2d5f8a;transform:rotate(45deg)"></i>Ngày bay</span>
      </div>
      ${cases.length ? `<div class="gantt-box"><svg class="gantt-labels" xmlns="http://www.w3.org/2000/svg" width="${LABEL_W}" height="${H}" viewBox="0 0 ${LABEL_W} ${H}">${labels.join("")}</svg><div class="gantt-wrap"><svg xmlns="http://www.w3.org/2000/svg" width="${TW}" height="${H}" viewBox="${LABEL_W} 0 ${TW} ${H}">${parts.join("")}</svg></div></div>` : `<p class="empty">Không có ca trong khoảng này.</p>`}
    </div>`;
  el.querySelectorAll(".g-row").forEach((g) => g.addEventListener("click", () => openCase(g.dataset.gcase).catch(showError)));
  const wrap = el.querySelector(".gantt-wrap");
  if (wrap) wrap.scrollLeft = Math.max(0, tx - LABEL_W - 200);
}

/* ---------------------------------------------------------------- HH/CK */
async function renderCommissions() {
  const el = $("view-commissions");
  if (!tabAllowed("commissions")) { el.innerHTML = `<div class="card"><p class="empty">Tài khoản này không có quyền xem HH/CK.</p></div>`; return; }
  const res = await api("/api/commissions");
  const rows = res.data;
  const all = role() === "admin" || role() === "accountant";
  el.innerHTML = `<div class="card"><div class="card-head"><h2>${all ? "HH/CK toàn công ty" : "HH/CK của tôi"}</h2></div>
    <p class="small muted">${all ? "Giám đốc / Kế toán xem tất cả. CK phòng khám chỉ hiện với hai vai trò này." : "Mỗi người chỉ thấy dòng HH/CK của mình."}</p>
    ${rows.length ? `<table><thead><tr><th>Ca</th><th>Người nhận</th><th>Khoản</th><th class="num">Số tiền</th><th>Trạng thái</th><th>Kỳ lương</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(r.case_number || "")}</td><td>${esc(r.beneficiary_name || r.user_id)}</td><td>${esc(r.code || r.component || "")}</td><td class="num">${money(r.amount)}</td><td>${chip(r.status)}</td><td>${esc(r.payroll_period || "")}</td></tr>`).join("")}</tbody></table>` : `<p class="empty">Chưa có khoản HH/CK.</p>`}</div>`;
}

/* ---------------------------------------------------------------- Attachments */
const ATT_SOURCE = { upload: "Nhân viên tải lên", link: "Link", tally: "Từ Tally" };
const ACCEPT_FILES = ".pdf,.jpg,.jpeg,.png,.webp,.heic,.heif,.doc,.docx";

/** Danh sách tệp / link đính kèm + form tải lên (nếu có quyền). */
function attachmentsBlock(list, opts = {}) {
  const docs = opts.documents || [];
  const docName = Object.fromEntries(docs.map((x) => [x.id, x.title || x.doc_type]));
  const rows = list.length
    ? `<ul class="list att-list">${list.map((a) => {
        const isLink = a.kind === "link";
        const name = isLink ? a.label || a.url : a.file_name || a.label;
        const meta = [
          isLink ? a.url : [fileSize(a.size_bytes), a.content_type].filter(Boolean).join(" · "),
          a.document_id && docName[a.document_id] ? `mục: ${docName[a.document_id]}` : "",
          a.uploaded_by_name || "",
          dt(a.created_at),
        ].filter(Boolean).join(" · ");
        return `<li class="${a.deleted_at ? "deleted" : ""}"><span><span class="att-kind ${isLink ? "link" : "file"}">${isLink ? "LINK" : "TỆP"}</span> <strong>${esc(name)}</strong>${!isLink && a.label && a.label !== a.file_name ? ` <span class="small">(${esc(a.label)})</span>` : ""} ${a.source === "tally" ? chip("Tally", "info") : ""}<br><span class="small muted">${esc(meta)}</span></span>
          <span class="att-actions">${isLink ? `<a class="crm-icon-btn pvc-ico-btn" href="${esc(a.url)}" target="_blank" rel="noopener" title="Mở link" aria-label="Mở link">${typeof ico === "function" ? ico("arrow", 16) : "Mở"}</a>` : `${(typeof canPreviewName === "function" ? canPreviewName(a.file_name, a.content_type) : false) ? `<a class="crm-icon-btn pvc-ico-btn" href="#" data-attview="${esc(a.id)}" data-name="${esc(a.file_name || "tep")}" data-type="${esc(a.content_type || "")}" title="Xem" aria-label="Xem">${typeof ico === "function" ? ico("eye", 16) : "Xem"}</a>` : ""}<a class="crm-icon-btn pvc-ico-btn" href="#" data-attdl="${esc(a.id)}" data-name="${esc(a.file_name || "tep")}" title="Tải về" aria-label="Tải về">${typeof ico === "function" ? ico("download", 16) : "Tải"}</a>`}${canDeleteFile() && !a.deleted_at ? `<button type="button" class="crm-icon-btn pvc-ico-btn" data-attdel="${esc(a.id)}" title="Xóa" aria-label="Xóa">${typeof ico === "function" ? ico("trash", 16) : "Xóa"}</button>` : ""}</span></li>`;
      }).join("")}</ul>`
    : `<p class="empty">Chưa có tệp hoặc link.</p>`;
  if (!canUpload() || opts.readOnly) return rows;
  const docSel = docs.length
    ? `<select name="document_id"><option value="">Không gắn mục checklist</option>${docs.map((x) => `<option value="${esc(x.id)}">${esc(x.title || x.doc_type)}</option>`).join("")}</select>`
    : "";
  return `${rows}
    <div class="att-forms">
      <form class="att-upload row-actions" data-att-upload>
        <label class="att-pick">${typeof ico === "function" ? ico("upload", 18) : ""}<span data-att-fname>Chụp / chọn tệp để tải lên</span><input type="file" name="file" accept="${ACCEPT_FILES}" hidden /></label>
        <input name="label" placeholder="Mô tả (không bắt buộc)" />
        ${docSel}
        <button class="crm-icon-btn pvc-ico-btn" type="submit" title="Tải tệp lên" aria-label="Tải tệp lên">${typeof ico === "function" ? ico("upload", 18) : "Tải tệp lên"}</button>
      </form>
      <details class="att-more-link"><summary>＋ Thêm link (Tally / Google Drive)</summary>
      <form class="att-link row-actions" data-att-link>
        <input name="url" type="url" placeholder="Dán link Tally / Google Drive..." required class="grow" />
        <input name="label" placeholder="Tên link" />
        <button class="secondary small" type="submit">Thêm link</button>
      </form></details>
      <p class="small muted att-help">PDF, ảnh, Word · tối đa 25 MB · ảnh tự nén vừa đủ đọc.</p>
    </div>`;
}

function bindAttachments(root, target, reopen) {
  root.querySelectorAll("[data-attdl]").forEach((a) => a.addEventListener("click", (e) => {
    e.preventDefault();
    downloadFile(`/api/attachments/${a.dataset.attdl}/download`, a.dataset.name).catch((err) => toast(err.message));
  }));
  root.querySelectorAll("[data-attview]").forEach((a) => a.addEventListener("click", (e) => {
    e.preventDefault();
    const open = typeof openFilePreview === "function" ? openFilePreview : null;
    if (open) open(`/api/attachments/${a.dataset.attview}/download?inline=1`, a.dataset.name, a.dataset.type).catch((err) => toast(err.message));
    else downloadFile(`/api/attachments/${a.dataset.attview}/download`, a.dataset.name).catch((err) => toast(err.message));
  }));
  root.querySelectorAll("[data-attdel]").forEach((b) => b.addEventListener("click", async () => {
    const reason = prompt("Lý do xóa tệp (tệp được ẩn, vẫn lưu lịch sử):", "");
    if (reason === null) return;
    try { await api(`/api/attachments/${b.dataset.attdel}`, { method: "DELETE", body: JSON.stringify({ reason }) }); toast("Đã xóa tệp"); reopen(); } catch (err) { toast(err.message); }
  }));
  root.querySelectorAll("[data-att-upload] input[type=file]").forEach((inp) => inp.addEventListener("change", () => {
    const f = inp.closest("form");
    const n = f && f.querySelector("[data-att-fname]");
    if (n) n.textContent = inp.files && inp.files[0] ? inp.files[0].name : "Chụp / chọn tệp để tải lên";
    if (f) f.classList.toggle("has-file", !!(inp.files && inp.files[0]));
  }));
  root.querySelectorAll("[data-att-upload]").forEach((f) => f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(f);
    if (typeof prepareFormDataImages === "function") await prepareFormDataImages(fd);
    const file = fd.get("file");
    if (!file || !file.size) { toast("Chọn tệp trước"); return; }
    if (file && file.size > 25 * 1024 * 1024) { toast("Tệp vượt quá 25 MB"); return; }
    for (const [k, v] of Object.entries(target)) if (v) fd.set(k, v);
    if (!fd.get("document_id")) fd.delete("document_id");
    const btn = f.querySelector("button");
    btn.disabled = true;
    const readyLabel = "Tải tệp lên";
    const readyHtml = btn.innerHTML;
    btn.setAttribute("aria-label", "Đang tải");
    btn.setAttribute("title", "Đang tải");
    try { await api("/api/attachments", { method: "POST", body: fd }); (typeof toastWithCompress === "function" ? toastWithCompress : toast)("Đã tải tệp lên", fd); reopen(); } catch (err) { toast(err.message); btn.disabled = false; btn.innerHTML = readyHtml; btn.setAttribute("aria-label", readyLabel); btn.setAttribute("title", readyLabel); }
  }));
  root.querySelectorAll("[data-att-link]").forEach((f) => f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const b = Object.fromEntries(new FormData(f));
    try { await post("/api/attachments", { ...target, kind: "link", url: b.url, label: b.label || null }); toast("Đã thêm link"); reopen(); } catch (err) { toast(err.message); }
  }));
}

/* ---------------------------------------------------------------- Drawer / modal */
function openDrawer(title, html) {
  const body = $("drawerBody");
  const drawer = $("drawer");
  drawer.classList.remove("is-customer", "is-case", "is-detail");
  const wasOpen = drawer.classList.contains("open");
  const sameTitle = $("drawerTitle").textContent === title;
  const keepY = wasOpen && sameTitle ? body.scrollTop : 0;
  const keepWin = wasOpen && sameTitle ? window.scrollY : null;
  $("drawerTitle").textContent = title;
  body.innerHTML = html;
  drawer.classList.add("open");
  drawer.setAttribute("aria-hidden", "false");
  $("backdrop").classList.add("open");
  body.scrollTop = keepY;
  if (keepWin != null) window.scrollTo(0, keepWin);
}
function closeDrawer() { $("drawer").classList.remove("open"); $("drawer").setAttribute("aria-hidden", "true"); $("backdrop").classList.remove("open"); }
function openModal(title, html) {
  $("modalTitle").textContent = title;
  $("modalBody").innerHTML = `<p class="error" id="modalError"></p>${html}`;
  $("modal").classList.add("open");
}
function closeModal() { $("modal").classList.remove("open"); }
function modalError(err) { const e = $("modalError"); if (e) e.textContent = err ? err.message : ""; }

/* ---------------------------------------------------------------- Init */
/* ---------------------------------------------------------------- Quyền hiển thị tab */
function tabAllowed(v) {
  if (v === "mywork" || v === "today") return !isPartner();
  if (v === "notifications") return true;
  if (v === "files") return !isPartner();
  if (v === "tickets") return canSeeTickets();
  if (v === "commissions") return can("commissions.view_own") || can("commissions.view_all");
  if (v === "tally") return can("tally.review");
  if (v === "finance") return !isPartner() && can("costs.view");
  if (v === "admin") return isAdmin() || can("users.manage") || can("settings.manage") || (!isPartner() && (can("rules.view") || can("quotes.manage") || can("notifications.manage") || can("surveys.view") || can("backups.manage")));
  return true;
}
function applyTabs() {
  document.querySelectorAll("#tabs a").forEach((a) => { a.style.display = tabAllowed(a.dataset.view) ? "" : "none"; });
  updateTallyBadge();
}
async function updateTallyBadge() {
  const b = $("tallyBadge");
  if (!b) return;
  if (!can("tally.review")) { b.textContent = ""; return; }
  try {
    const r = await api("/api/tally/submissions?status=new");
    b.textContent = r.data.length ? String(r.data.length) : "";
  } catch { b.textContent = ""; }
}

/* ---------------------------------------------------------------- Hồ sơ từ Tally */
const TALLY_STATUS = { new: ["Mới", "warn"], reviewed: ["Đã xử lý", "ok"], dismissed: ["Bỏ qua", ""], error: ["Lỗi", "danger"] };
const MATCH_VI = { created: "tạo mới", existing: "đã có, dùng lại" };
function tallyChip(s) { const [t, c] = TALLY_STATUS[s] || [s, ""]; return chip(t, c); }

async function renderTally() {
  const el = $("view-tally");
  if (!el.dataset.ready) {
    el.innerHTML = `
      <div class="card">
        <div class="card-head"><h2>Hồ sơ từ Tally</h2><span class="small muted">Khách điền form Tally → tự tạo lead, bé và ca. Nhân viên kiểm tra, giao người phụ trách và đánh dấu đã xử lý.</span></div>
        <div class="toolbar">
          <select id="tlStatus"><option value="open">Cần xử lý (mới + lỗi)</option><option value="reviewed">Đã xử lý</option><option value="dismissed">Bỏ qua</option><option value="all">Tất cả</option></select>
          <label class="small"><input type="checkbox" id="tlMine" /> Giao cho tôi</label>
          <span class="grow"></span>
          ${can("settings.manage") ? `<a href="#admin" data-admintab="tally" class="small">Cài đặt kết nối Tally</a>` : ""}
        </div>
        <div id="tlList"></div>
      </div>`;
    el.dataset.ready = "1";
    $("tlStatus").addEventListener("change", () => renderTally().catch(showError));
    $("tlMine").addEventListener("change", () => renderTally().catch(showError));
    el.querySelectorAll("[data-admintab]").forEach((a) => a.addEventListener("click", () => { state.adminTab = a.dataset.admintab; }));
  }
  const qs = new URLSearchParams({ status: $("tlStatus").value });
  if ($("tlMine").checked) qs.set("assigned", "me");
  const res = await api(`/api/tally/submissions?${qs}`);
  const rows = res.data;
  $("tlList").innerHTML = rows.length
    ? `<table><thead><tr><th>Nhận lúc</th><th>Khách</th><th>Bé</th><th>Điểm đến</th><th>Ca</th><th>Tệp</th><th>Phụ trách</th><th>Trạng thái</th></tr></thead><tbody>${rows.map((r) => {
        const mc = r.mapped_customer || {};
        const mp = r.mapped_pet || {};
        return `<tr class="clickable" data-tally="${esc(r.id)}">
          <td>${dt(r.submitted_at || r.created_at)}<br><span class="small muted">${esc(r.form_source_label || tallyFormLabel(r.form_source, r.form_id, r.form_name))}</span></td>
          <td><strong>${esc(r.customer_name || mc.full_name || "(chưa có tên)")}</strong><br><span class="small muted">${esc(r.customer_phone || mc.phone || mc.email || "")}${r.customer_match ? ` · ${esc(MATCH_VI[r.customer_match] || "")}` : ""}</span></td>
          <td>${esc(r.pet_name || mp.name || "—")}</td>
          <td>${esc(r.destination_text || "—")}</td>
          <td>${r.case_number ? esc(r.case_number) : `<span class="muted">chưa có</span>`}</td>
          <td class="num">${r.file_count || 0}</td>
          <td>${esc(r.assigned_name || "—")}</td>
          <td>${tallyChip(r.status)}${(r.warnings || []).length ? `<br><span class="small" style="color:var(--warn-ink, #8a5a00)">${r.warnings.length} cảnh báo</span>` : ""}</td></tr>`;
      }).join("")}</tbody></table>`
    : `<p class="empty">Không có bài nộp nào ${$("tlStatus").value === "open" ? "cần xử lý" : ""}.</p>`;
  $("tlList").querySelectorAll("[data-tally]").forEach((tr) => tr.addEventListener("click", () => openTallySubmission(tr.dataset.tally).catch(showError)));
  updateTallyBadge();
}

async function openTallySubmission(id) {
  const res = await api(`/api/tally/submissions/${id}`);
  const s = res.data;
  const m = s.mapped || {};
  const r = s.result || {};
  const w = canWrite();
  const kvRows = (obj, labels) => Object.entries(labels).filter(([k]) => obj && obj[k]).map(([k, l]) => `<span class="k">${esc(l)}</span><span>${esc(obj[k])}</span>`).join("");
  const custL = { full_name: "Họ tên", phone: "Điện thoại", email: "Email", city: "Tỉnh / thành" };
  const petL = { name: "Tên bé", species: "Loài", breed: "Giống", date_of_birth: "Ngày sinh", microchip_number: "Microchip", weight_kg: "Cân nặng (kg)", age_text: "Tuổi" };
  const warnings = r.warnings || [];
  if (m.pet && m.pet.species) m.pet = { ...m.pet, species: L.species[m.pet.species] || m.pet.species };
  openDrawer(`Bài nộp Tally · ${s.customer_name || (m.customer || {}).full_name || s.response_id}`, `
    <div class="row-actions" style="margin-top:0">${tallyChip(s.status)} <span class="small muted">Nhận ${dt(s.submitted_at || s.created_at)} · ${esc((s.form_source_label || tallyFormLabel(s.form_source, s.form_id, s.form_name)) + (s.form_name ? " · " + s.form_name : ""))} · mã ${esc(s.response_id)}</span>
      ${s.preview_url ? `<a class="small" href="${esc(s.preview_url)}" target="_blank" rel="noopener">Xem bài nộp trên Tally</a>` : ""}</div>
    ${s.error ? `<p class="error">${esc(s.error)}</p>` : ""}
    ${warnings.length ? `<div class="callout warn"><strong>Cần kiểm tra</strong><ul>${warnings.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>` : ""}
    <h3>Kết quả tự động</h3>
    <div class="kv">
      <span class="k">Khách</span><span>${s.customer_id ? `<a href="#" data-customer="${esc(s.customer_id)}">${esc(s.customer_name || s.customer_id)}</a> ${chip(MATCH_VI[s.customer_match] || "", s.customer_match === "existing" ? "info" : "ok")}` : `<span class="muted">chưa tạo</span>`}</span>
      <span class="k">Bé</span><span>${(r.pets && r.pets.length ? r.pets : s.pet_id ? [{ pet_id: s.pet_id, name: s.pet_name, pet_match: r.pet_match }] : []).map((p) => p.pet_id ? `<a href="#" data-pet="${esc(p.pet_id)}">${esc(p.name || p.pet_id)}</a>${p.pet_match ? " " + chip(MATCH_VI[p.pet_match] || "", "info") : ""}` : "").join("<br>") || `<span class="muted">chưa tạo</span>`}</span>
      <span class="k">Ca</span><span>${s.case_id ? `<a href="#" data-case="${esc(s.case_id)}">${esc(s.case_number || s.case_id)}</a>${r.case_match ? " " + chip(MATCH_VI[r.case_match] || "", "info") : ""}` : `<span class="muted">chưa mở ca</span>`}</span>
      <span class="k">Phụ trách</span><span>${esc(s.assigned_name || "chưa giao")}</span>
      ${s.reviewed_by_name ? `<span class="k">Người xử lý</span><span>${esc(s.reviewed_by_name)} · ${dt(s.reviewed_at)}</span>` : ""}
    </div>
    <h3>Thông tin đã nhận diện</h3>
    <div class="grid two">
      <div class="card"><h4 style="margin-top:0">Khách hàng</h4><div class="kv">${kvRows(m.customer, custL) || '<span class="muted">Không nhận diện được</span>'}</div></div>
      <div class="card"><h4 style="margin-top:0">Bé và chuyến đi</h4><div class="kv">${
        (m.pets && m.pets.length ? m.pets : m.pet ? [m.pet] : []).map((p, i) =>
          kvRows({ ...p, species: L.species[p.species] || p.species, weight_kg: p.weight_kg != null ? String(p.weight_kg) : "" }, { ...petL, name: (m.pets && m.pets.length > 1 ? ("Bé " + (p.index || i + 1)) : "Tên bé") })
        ).join("")
      }${m.destination_text ? `<span class="k">Điểm đến</span><span>${esc(m.destination_text)} ${m.destination_id ? chip("đã khớp", "ok") : chip("chưa khớp", "warn")}</span>` : ""}${m.origin_airport || m.destination_airport ? `<span class="k">Sân bay</span><span>${esc([m.origin_airport, m.destination_airport].filter(Boolean).join(" → "))}</span>` : ""}${m.pet_travel_mode ? `<span class="k">Hình thức bay</span><span>${esc(L.travelMode[m.pet_travel_mode] || m.pet_travel_mode)}</span>` : ""}${m.travel_date ? `<span class="k">Ngày bay</span><span>${d(m.travel_date)}</span>` : ""}${m.notes ? `<span class="k">Ghi chú</span><span style="white-space:pre-wrap">${esc(m.notes)}</span>` : ""}</div></div>
    </div>
    <h3>Tệp khách gửi</h3>
    ${attachmentsBlock(s.attachments || [], { readOnly: true })}
    <h3>Toàn bộ câu trả lời</h3>
    <table class="tally-fields"><tbody>${(s.fields || []).map((f) => `<tr><td class="small muted" style="width:38%">${esc(f.label)}</td><td>${esc(f.text || "")}</td></tr>`).join("")}</tbody></table>
    <h3>Xử lý</h3>
    <div class="form-grid">
      <label>Giao cho<select id="tlAssign">${staffOptions(s.assigned_to || "")}</select></label>
      <label>Ghi chú xử lý<input id="tlNote" value="${esc(s.review_note || "")}" /></label>
      <div class="full row-actions">
        <button class="secondary small" id="tlSave">Lưu giao việc / ghi chú</button>
        ${s.status !== "reviewed" ? `<button class="primary small" data-tlstatus="reviewed">Đánh dấu đã xử lý</button>` : ""}
        ${s.status !== "dismissed" ? `<button class="ghost small" data-tlstatus="dismissed">Bỏ qua (spam / trùng)</button>` : ""}
        ${s.status !== "new" && s.status !== "error" ? `<button class="ghost small" data-tlstatus="new">Mở lại</button>` : ""}
      </div>
    </div>
    ${w ? `
    <h4>Sửa kết quả</h4>
    <div class="form-grid">
      <label>Điểm đến<select id="tlDest"><option value="">Giữ theo bài nộp</option>${state.destinations.map((x) => `<option value="${esc(x.id)}" ${x.id === m.destination_id ? "selected" : ""}>${esc(x.country_name || x.name || x.id)}</option>`).join("")}</select></label>
      <label>Gắn vào khách có sẵn (mã khách)<input id="tlCustomer" placeholder="cus_..." /></label>
      <div class="full row-actions"><button class="secondary small" id="tlReprocess">Xử lý lại</button><span class="small muted">Dùng sau khi sửa mapping hoặc chọn điểm đến. Không tạo trùng khách / bé / ca.</span></div>
      <label class="full">Gắn vào hồ sơ có sẵn<span class="row-actions" style="margin:0"><input id="tlCaseQ" placeholder="Tìm mã ca, tên khách hoặc tên bé" class="grow" /><button class="secondary small" id="tlCaseFind" type="button">Tìm</button></span></label>
      <div class="full" id="tlCaseResults"></div>
    </div>` : ""}`);
  const body = $("drawerBody");
  bindRowLinks(body);
  bindAttachments(body, {}, () => openTallySubmission(id).catch(showError));
  const reopen = () => { openTallySubmission(id).catch(showError); renderTally().catch(showError); };
  const doPatch = async (b) => { try { await patch(`/api/tally/submissions/${id}`, b); toast("Đã lưu"); reopen(); } catch (err) { toast(err.message); } };
  $("tlSave").addEventListener("click", () => doPatch({ assigned_to: $("tlAssign").value || null, review_note: $("tlNote").value }));
  body.querySelectorAll("[data-tlstatus]").forEach((b) => b.addEventListener("click", () => doPatch({ status: b.dataset.tlstatus, review_note: $("tlNote").value || undefined })));
  const rp = $("tlReprocess");
  if (rp) rp.addEventListener("click", async () => {
    const b = {};
    if ($("tlDest").value) b.destination_id = $("tlDest").value;
    if ($("tlCustomer").value.trim()) b.customer_id = $("tlCustomer").value.trim();
    rp.disabled = true;
    try { await post(`/api/tally/submissions/${id}/reprocess`, b); toast("Đã xử lý lại"); reopen(); } catch (err) { toast(err.message); rp.disabled = false; }
  });
  const cf = $("tlCaseFind");
  if (cf) cf.addEventListener("click", async () => {
    const q = $("tlCaseQ").value.trim();
    if (!q) return;
    try {
      const rr = await api(`/api/cases?q=${encodeURIComponent(q)}`);
      const list = (rr.data || []).slice(0, 8);
      $("tlCaseResults").innerHTML = list.length
        ? `<ul class="list">${list.map((cs) => `<li><span><strong>${esc(cs.case_number)}</strong> · ${esc(cs.customer_name || "")} · ${esc(pvbe(cs.pet_name || ""))} · ${esc(cs.destination_name || "")}</span><button class="small secondary" data-linkcase="${esc(cs.id)}">Gắn vào hồ sơ này</button></li>`).join("")}</ul>`
        : `<p class="empty">Không tìm thấy ca.</p>`;
      $("tlCaseResults").querySelectorAll("[data-linkcase]").forEach((b) => b.addEventListener("click", async () => {
        try { await post(`/api/tally/submissions/${id}/link-case`, { case_id: b.dataset.linkcase }); toast("Đã gắn vào hồ sơ"); reopen(); } catch (err) { toast(err.message); }
      }));
    } catch (err) { toast(err.message); }
  });
}

/* ---------------------------------------------------------------- Quản trị */
const PERM_ROLE_VI = { admin: "Admin", sales: "Sales", document_staff: "Giấy tờ", operation: "Vận hành", viewer: "Viewer", accountant: "Kế toán" };
const ADMIN_TABS = [
  ["perms", "Phân quyền", () => isAdmin()],
  ["users", "Người dùng", () => can("users.manage")],
  ["signup", "Chờ duyệt", () => can("users.manage")],
  ["fx", "Tỷ giá", () => can("settings.manage")],
  ["tally", "Kết nối Tally", () => can("settings.manage")],
  ["rules", "Quy tắc điểm đến", () => can("rules.view") && !isPartner()],
  ["checklist", "Yêu cầu theo nước", () => can("rules.view") && !isPartner()],
  ["doctpl", "Template checklist", () => typeof isAdmin === "function" ? isAdmin() : false],
  ["airports", "Sân bay", () => can("rules.view") && !isPartner()],
  ["templates", "Mẫu hợp đồng", () => can("templates.manage") || can("quotes.manage")],
  ["autoassign", "Tự giao ca", () => isAdmin()],
  ["reminders", "Nhắc việc", () => can("notifications.manage")],
  ["surveys", "Khảo sát", () => can("surveys.view") && !isPartner()],
  ["backups", "Sao lưu", () => can("backups.manage")],
  ["activity", "Hoạt động nhân viên", () => !!state.me && (state.me.role === "admin" || state.me.base_role === "admin")],
  ["tools", "Công cụ", () => can("settings.manage")],
  ["datacheck", "Kiểm tra dữ liệu", () => isAdmin()],
];

async function renderAdmin() {
  const el = $("view-admin");
  const tabs = ADMIN_TABS.filter(([, , ok]) => ok());
  if (!tabs.length) { el.innerHTML = `<div class="card"><p class="empty">Tài khoản này không có quyền quản trị.</p></div>`; return; }
  if (!state.adminTab || !tabs.some(([k]) => k === state.adminTab)) state.adminTab = tabs[0][0];
  el.innerHTML = `
    <div class="subtabs">${tabs.map(([k, l]) => `<button type="button" class="subtab ${k === state.adminTab ? "active" : ""}" data-atab="${k}">${esc(l)}${k === "signup" && state.signupPending ? ` <span class="subtab-badge">${state.signupPending}</span>` : ""}</button>`).join("")}</div>
    <div id="adminBody"></div>`;
  el.querySelectorAll("[data-atab]").forEach((b) => b.addEventListener("click", () => { state.adminTab = b.dataset.atab; renderAdmin().catch(showError); }));
  const fn = { perms: adminPerms, users: adminUsers, fx: adminFx, tally: adminTally, tools: adminTools, rules: adminRules, checklist: adminChecklist, doctpl: (b) => adminDocTemplates(b), airports: (b) => adminAirports(b), templates: adminTemplates, autoassign: (b) => window.adminAutoAssign(b), reminders: adminReminders, surveys: adminSurveys, backups: adminBackups, signup: (b) => adminSignups(b), activity: (b) => adminActivity(b), datacheck: (b) => window.adminDataCheck(b) }[state.adminTab];
  await fn($("adminBody"));
}

async function adminPerms(box) {
  const res = await api("/api/admin/permissions");
  const { roles, catalog, matrix, last_change: last } = res.data;
  const draft = JSON.parse(JSON.stringify(matrix));
  const groups = [];
  for (const p of catalog) { let g = groups.find((x) => x.name === p.group); if (!g) { g = { name: p.group, items: [] }; groups.push(g); } g.items.push(p); }
  box.innerHTML = `
    <div class="card">
      <div class="card-head"><h2>Ma trận phân quyền</h2>
        <span class="row-actions" style="margin:0"><span class="small muted" id="pmDirty">Chưa có thay đổi</span><button class="secondary small" id="pmReset" type="button">Hoàn tác</button><button class="primary small" id="pmSave" type="button" disabled>Lưu thay đổi</button></span></div>
      <p class="small muted" style="margin-top:0">Bật / tắt quyền theo vai trò. Có hiệu lực ngay ở lần tải trang kế tiếp của nhân viên, kiểm tra ở máy chủ cho mọi thao tác. Cột Admin luôn đầy đủ quyền (khóa để tránh tự khóa mình). Kế toán là cờ cộng thêm trên vai trò gốc: người có cờ kế toán nhận quyền của cả hai. Đối tác (viewer ngoài) luôn bị chặn tiền, phản ánh, HH/CK dù bật ở cột Viewer.
      ${last ? `<br>Lần sửa gần nhất: ${esc(last.updated_by_name)} · ${dt(last.updated_at)}` : ""}</p>
      <div class="perm-wrap"><table class="perm-table">
        <thead><tr><th>Quyền</th>${roles.map((r) => `<th class="c">${esc(PERM_ROLE_VI[r.key] || r.key)}<br><span class="small muted">${r.active_users} người</span></th>`).join("")}</tr></thead>
        <tbody>${groups.map((g) => `<tr class="grp"><td colspan="${roles.length + 1}">${esc(g.name)}</td></tr>${g.items.map((p) => `<tr><td>${esc(p.label)}<br><span class="small muted mono">${esc(p.key)}</span></td>${roles.map((r) => `<td class="c"><input type="checkbox" data-role="${r.key}" data-perm="${esc(p.key)}" ${matrix[r.key][p.key] ? "checked" : ""} ${r.locked ? "disabled" : ""} aria-label="${esc(PERM_ROLE_VI[r.key])}: ${esc(p.label)}" /></td>`).join("")}</tr>`).join("")}`).join("")}</tbody>
      </table></div>
    </div>`;
  const changes = () => {
    const out = [];
    for (const r of roles) if (!r.locked) for (const p of catalog) if (draft[r.key][p.key] !== matrix[r.key][p.key]) out.push({ role: r.key, permission: p.key, allowed: draft[r.key][p.key] });
    return out;
  };
  const sync = () => {
    const n = changes().length;
    $("pmDirty").textContent = n ? `${n} thay đổi chưa lưu` : "Chưa có thay đổi";
    $("pmSave").disabled = !n;
    box.querySelectorAll("input[data-perm]").forEach((cb) => cb.closest("td").classList.toggle("dirty", draft[cb.dataset.role][cb.dataset.perm] !== matrix[cb.dataset.role][cb.dataset.perm]));
  };
  box.querySelectorAll("input[data-perm]").forEach((cb) => cb.addEventListener("change", () => { draft[cb.dataset.role][cb.dataset.perm] = cb.checked; sync(); }));
  $("pmReset").addEventListener("click", () => adminPerms(box).catch(showError));
  $("pmSave").addEventListener("click", async () => {
    const ch = changes();
    const sensitive = ch.filter((c) => c.allowed && /^(money|users|settings|audit|commissions\.view_all)/.test(c.permission));
    if (sensitive.length && !(await pvConfirm(`Bạn đang mở ${sensitive.length} quyền nhạy cảm (tiền / người dùng / cài đặt). Tiếp tục?`))) return;
    try { const r = await api("/api/admin/permissions", { method: "PUT", body: JSON.stringify({ changes: ch }) }); toast(`Đã lưu ${r.data.changed} thay đổi (ghi vào nhật ký)`); adminPerms(box).catch(showError); } catch (err) { toast(err.message); }
  });
}

async function adminUsers(box) {
  const res = await api("/api/users");
  const rows = res.data;
  box.innerHTML = `
    <div class="card">
      <div class="card-head"><h2>Người dùng</h2><button class="primary small" id="usNew" type="button">Thêm người dùng</button></div>
      <p class="small muted" style="margin-top:0">Đăng nhập bằng Cloudflare Access (mã OTP gửi về email). Thêm email ở đây để cấp vai trò, hoặc để nhân viên tự đăng ký rồi duyệt ở mục Chờ duyệt. Người chưa được duyệt không xem được dữ liệu. Không lưu mật khẩu.</p>
      <table><thead><tr><th>Họ tên</th><th>Email</th><th>Vai trò</th><th>Kế toán</th><th>Loại</th><th>Trạng thái</th><th>Đăng nhập gần nhất</th><th></th></tr></thead><tbody>
      ${rows.map((u) => `<tr class="${u.status === "disabled" ? "muted" : ""}"><td><strong>${esc(u.name)}</strong></td><td>${esc(u.email)}${u.alt_email ? `<br><span class="small muted">phụ: ${esc(u.alt_email)}</span>` : ""}</td><td>${esc(L.role[u.base_role] || u.base_role)}</td><td>${u.is_accountant ? chip("Kế toán", "info") : ""}</td><td>${u.user_kind === "partner" ? `Đối tác${u.partner_org ? ": " + esc(u.partner_org) : ""}` : "Nội bộ"}</td><td>${u.status === "active" ? chip("Đang dùng", "ok") : chip("Đã khóa", "danger")}</td><td class="small">${u.last_login_at ? dt(u.last_login_at) : "—"}</td><td><button class="small secondary" data-usedit="${esc(u.id)}">Sửa</button></td></tr>`).join("")}
      </tbody></table>
    </div>`;
  $("usNew").addEventListener("click", () => openUserForm(null, box));
  box.querySelectorAll("[data-usedit]").forEach((b) => b.addEventListener("click", () => openUserForm(rows.find((u) => u.id === b.dataset.usedit), box)));
}

function openUserForm(u, box) {
  const roleOpts = ["admin", "sales", "document_staff", "operation", "viewer"].map((r) => `<option value="${r}" ${u && u.base_role === r ? "selected" : ""}>${esc(L.role[r] || r)}</option>`).join("");
  openModal(u ? `Sửa người dùng · ${u.name}` : "Thêm người dùng", `
    <form id="fUser" class="form-grid">
      <label>Email đăng nhập<input type="email" name="email" required value="${esc(u ? u.email : "")}" placeholder="ten@petvisa.vn" /></label>
      <label>Email phụ (không bắt buộc)<input type="email" name="alt_email" value="${esc(u ? u.alt_email || "" : "")}" placeholder="email cá nhân, đăng nhập được như email chính" /></label>
      <label>Họ tên<input name="name" required value="${esc(u ? u.name : "")}" /></label>
      <label>Vai trò<select name="role">${roleOpts}</select></label>
      <label>Loại tài khoản<select name="user_kind"><option value="internal" ${!u || u.user_kind !== "partner" ? "selected" : ""}>Nội bộ</option><option value="partner" ${u && u.user_kind === "partner" ? "selected" : ""}>Đối tác (chỉ Viewer)</option></select></label>
      <label>Tên đối tác / phòng khám<input name="partner_org" value="${esc(u ? u.partner_org || "" : "")}" /></label>
      <label class="check"><input type="checkbox" name="is_accountant" ${u && u.is_accountant ? "checked" : ""} /> Kiêm kế toán (xem toàn bộ HH/CK, CK phòng khám)</label>
      <label class="check"><input type="checkbox" name="active" ${!u || u.status === "active" ? "checked" : ""} /> Đang hoạt động</label>
      <div class="full row-actions"><button class="primary" type="submit">${u ? "Lưu" : "Thêm"}</button><span class="small muted">Mọi thay đổi được ghi vào nhật ký.</span></div>
    </form>`);
  $("fUser").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    const b = { email: f.email.value, alt_email: f.alt_email.value.trim() || null, name: f.name.value, role: f.role.value, user_kind: f.user_kind.value, partner_org: f.partner_org.value || null, is_accountant: f.is_accountant.checked, active: f.active.checked };
    try {
      if (u) await patch(`/api/users/${u.id}`, b); else await post("/api/users", b);
      closeModal(); toast(u ? "Đã lưu người dùng" : "Đã thêm người dùng"); adminUsers(box).catch(showError);
    } catch (err) { modalError(err); }
  });
}

async function adminFx(box) {
  const res = await api("/api/fx-rates");
  const x = res.data;
  const fmt = (n) => new Intl.NumberFormat("vi-VN").format(n);
  box.innerHTML = `
    <div class="grid two">
      <div class="card">
        <h2 style="margin-top:0">Tỷ giá đang áp dụng</h2>
        <div class="stat-row">${["USD", "EUR"].map((cur) => { const r = x.current[cur]; return `<div class="stat"><div class="label">1 ${cur}</div><div class="value">${r ? fmt(r.rate_to_vnd) + " đ" : "chưa có"}</div><div class="small muted">${r ? "từ " + d(r.effective_date) : "Báo giá / thanh toán bằng " + cur + " sẽ bị chặn"}</div></div>`; }).join("")}</div>
        ${x.missing_snapshots && (x.missing_snapshots.cases || x.missing_snapshots.payments) ? `<p class="callout warn">${x.missing_snapshots.cases} báo giá và ${x.missing_snapshots.payments} khoản thu ngoại tệ chưa có tỷ giá. Thêm tỷ giá có ngày hiệu lực phù hợp để tự quy đổi.</p>` : ""}
        <p class="small muted">Báo giá dùng tỷ giá hiệu lực tại ngày báo giá; khoản thu dùng tỷ giá tại ngày nhận tiền. Tỷ giá được lưu cố định vào từng báo giá / khoản thu, nên sửa tỷ giá sau này không làm đổi số cũ.</p>
      </div>
      <div class="card">
        <h2 style="margin-top:0">Thêm tỷ giá</h2>
        <form id="fFx" class="form-grid">
          <label>Ngoại tệ<select name="currency"><option>USD</option><option>EUR</option></select></label>
          <label>1 đơn vị = ? VND<input type="number" name="rate_to_vnd" min="1" step="any" required placeholder="25400" /></label>
          <label>Hiệu lực từ ngày<input type="date" name="effective_date" required value="${esc(x.today)}" /></label>
          <label>Ghi chú<input name="note" placeholder="Ví dụ: Vietcombank bán ra" /></label>
          <div class="full row-actions"><button class="primary" type="submit">Lưu tỷ giá</button></div>
        </form>
      </div>
    </div>
    <div class="card" style="margin-top:16px">
      <h2 style="margin-top:0">Lịch sử tỷ giá</h2>
      ${x.rates.length ? `<table><thead><tr><th>Ngoại tệ</th><th class="num">Tỷ giá (VND)</th><th>Hiệu lực từ</th><th>Ghi chú</th><th>Người nhập</th><th>Lúc</th></tr></thead><tbody>${x.rates.map((r) => `<tr><td>${esc(r.currency)}</td><td class="num">${fmt(r.rate_to_vnd)}</td><td>${d(r.effective_date)}</td><td>${esc(r.note || "")}</td><td>${esc(r.created_by_name || "")}</td><td class="small">${dt(r.created_at)}</td></tr>`).join("")}</tbody></table>` : `<p class="empty">Chưa có tỷ giá nào.</p>`}
    </div>`;
  $("fFx").addEventListener("submit", async (e) => {
    e.preventDefault();
    const b = Object.fromEntries(new FormData(e.target));
    b.rate_to_vnd = Number(b.rate_to_vnd);
    try { const r = await post("/api/fx-rates", b); toast(`Đã lưu tỷ giá${r.data.backfilled ? `, quy đổi thêm ${r.data.backfilled.cases + r.data.backfilled.payments} mục` : ""}`); adminFx(box).catch(showError); } catch (err) { toast(err.message); }
  });
}

async function adminTally(box) {
  const res = await api("/api/tally/settings");
  const x = res.data;
  box.innerHTML = `
    <div class="grid two">
      <div class="card">
        <h2 style="margin-top:0">Kết nối webhook</h2>
        <div class="kv">
          <span class="k">Webhook URL</span><span><code id="tlUrl">${esc(x.webhook_url)}</code> <button class="small ghost" id="tlCopy" type="button">Sao chép</button></span>
          <span class="k">Signing secret</span><span>${x.secret_configured ? chip("Đã cấu hình", "ok") : chip("Chưa cấu hình: webhook sẽ trả 503", "danger")}${x.secret_2_configured ? " " + chip("Đã có secret thứ hai", "ok") : ""}</span>
          <span class="k">Mapping cập nhật</span><span>${x.updated_at ? dt(x.updated_at) : "mặc định"}</span>
        </div>
        <p class="small muted">Cả hai form dùng cùng một Webhook URL. Nên dùng cùng một signing secret. Nếu Tally bắt mỗi form một secret riêng, lưu secret thứ hai bằng <code>npx wrangler secret put TALLY_SIGNING_SECRET_2</code> (không dán secret vào đây).</p>
        <ol class="small" style="padding-left:18px">
          <li>Form tiếng Anh <a href="https://tally.so/r/pexZzZ" target="_blank" rel="noreferrer">pexZzZ</a> và form tiếng Việt <a href="https://tally.so/r/MeZzyE" target="_blank" rel="noreferrer">MeZzyE</a>: Integrations → Webhooks → Connect, dán cùng Webhook URL ở trên.</li>
          <li>Đặt Signing secret trong Tally (nên giống nhau cho cả hai form), rồi lưu cùng giá trị vào Worker: <code>npx wrangler secret put TALLY_SIGNING_SECRET</code>.</li>
          <li>Cloudflare Access: thêm chính sách Bypass cho đường dẫn <code>/api/integrations/tally/*</code>, hoặc dùng service token và thêm header <code>CF-Access-Client-Id</code> / <code>CF-Access-Client-Secret</code> trong mục HTTP headers của webhook Tally.</li>
          <li>Gửi thử một bài nộp, kiểm tra ở tab "Hồ sơ từ Tally". Sau khi kiểm tra, ẩn bản ghi thử, không xóa.</li>
        </ol>
      </div>
      <div class="card">
        <h2 style="margin-top:0">Thử mapping</h2>
        <p class="small muted" style="margin-top:0">Dán JSON webhook mẫu (Tally → Webhooks → Events log) để xem hệ thống nhận diện các trường thế nào. Không lưu gì.</p>
        <textarea id="tlSample" rows="8" class="mono" placeholder='{"eventType":"FORM_RESPONSE","data":{"fields":[...]}}'></textarea>
        <div class="row-actions"><button class="secondary small" id="tlPreview" type="button">Xem trước</button></div>
        <pre id="tlPreviewOut" class="pre small"></pre>
      </div>
    </div>
    <div class="card" style="margin-top:16px">
      <div class="card-head"><h2>Mapping trường (JSON)</h2><span class="row-actions" style="margin:0"><button class="ghost small" id="tlDefault" type="button">Nạp mặc định</button><button class="primary small" id="tlSaveMap" type="button">Lưu mapping</button></span></div>
      <p class="small muted" style="margin-top:0">Mỗi trường là danh sách nhãn câu hỏi (hoặc key) trong form Tally, không phân biệt hoa thường / dấu. Ví dụ <code>"phone": ["Số điện thoại", "Zalo"]</code>. <code>file_fields</code>: "all" hoặc danh sách nhãn câu hỏi upload. <code>create_case</code>: tự mở ca ở giai đoạn Tiếp nhận. <code>default_assignee_id</code>: mã nhân viên nhận bài nộp mới. <code>customer_source</code>: zalo_oa, facebook, website, referral, other.</p>
      <textarea id="tlMap" rows="22" class="mono">${esc(JSON.stringify(x.mapping, null, 2))}</textarea>
    </div>`;
  $("tlCopy").addEventListener("click", () => { navigator.clipboard.writeText(x.webhook_url).then(() => toast("Đã sao chép")).catch(() => toast(x.webhook_url)); });
  $("tlDefault").addEventListener("click", () => { $("tlMap").value = JSON.stringify(x.default_mapping, null, 2); });
  $("tlSaveMap").addEventListener("click", async () => {
    let mapping;
    try { mapping = JSON.parse($("tlMap").value); } catch (err) { toast("JSON không hợp lệ: " + err.message); return; }
    try { await api("/api/tally/settings", { method: "PUT", body: JSON.stringify({ mapping }) }); toast("Đã lưu mapping"); adminTally(box).catch(showError); } catch (err) { toast(err.message); }
  });
  $("tlPreview").addEventListener("click", async () => {
    let payload;
    try { payload = JSON.parse($("tlSample").value); } catch (err) { toast("JSON mẫu không hợp lệ: " + err.message); return; }
    try {
      let mapping;
      try { mapping = JSON.parse($("tlMap").value); } catch { mapping = undefined; }
      const r = await post("/api/tally/preview", { payload, mapping });
      $("tlPreviewOut").textContent = JSON.stringify(r.data, null, 2);
    } catch (err) { toast(err.message); }
  });
}

async function adminTools(box) {
  box.innerHTML = `
    <div class="card">
      <h2 style="margin-top:0">Công cụ</h2>
      <div class="row-actions"><button class="secondary" id="toolMs" type="button">Tạo mốc mặc định cho ca chưa có mốc</button><span class="small muted">Có thể bấm nhiều lần: bỏ qua ca đã có mốc và ca đã hủy.</span></div>
      <p id="toolMsOut" class="small"></p>
    </div>`;
  $("toolMs").addEventListener("click", async () => {
    try { const r = await post("/api/admin/milestones/backfill"); $("toolMsOut").textContent = `Đã tạo ${r.data.milestones_created} mốc cho ${r.data.cases} ca.`; } catch (err) { toast(err.message); }
  });
}

async function loadMeta(opts) {
  const me = await api("/api/me");
  state.me = me.data.user;
  state.devBypass = me.data.dev_bypass;
  $("meLabel").textContent = `${state.me.name} · ${L.role[state.me.role] || state.me.role}${isPartner() ? " (đối tác)" : ""}`;
  $("devUser").style.display = state.devBypass ? "inline-block" : "none";
  $("btnNewCustomer").style.display = canWrite() ? "inline-block" : "none";
  applyTabs();
  updateBell();
  const extras = Promise.all([
    api("/api/destinations").catch(() => ({ data: [] })),
    isPartner() ? Promise.resolve({ data: [] }) : api("/api/staff").catch(() => ({ data: [] })),
    ["admin", "sales"].includes(role()) ? api("/api/partners").catch(() => ({ data: [] })) : Promise.resolve({ data: [] }),
  ]).then(([dest, staff, partners]) => {
    state.destinations = dest.data;
    state.staff = staff.data;
    state.partners = partners.data;
    try { document.dispatchEvent(new CustomEvent("pv-meta-ready")); } catch { /* */ }
  });
  if (opts && opts.deferExtras) return extras;
  await extras;
}

async function init() {
  const select = $("devUser");
  DEV_USERS.forEach((u) => {
    const o = document.createElement("option");
    o.value = u.email;
    o.textContent = `${u.label} (${u.email})`;
    if (u.email === state.email) o.selected = true;
    select.appendChild(o);
  });
  select.addEventListener("change", async () => {
    state.email = select.value;
    localStorage.setItem("petvisa-dev-email", state.email);
    closeDrawer();
    document.querySelectorAll(".view").forEach((v) => { delete v.dataset.ready; v.innerHTML = ""; });
    try { const _ex = await loadMeta({ deferExtras: true }); if (_ex && _ex.catch) _ex.catch(() => {}); } catch (err) { if (typeof handleAuthGate === "function" && handleAuthGate(err)) return; showError(err); }
    if (typeof hideAuthGate === "function") hideAuthGate();
    go();
  });
  $("drawerClose").addEventListener("click", closeDrawer);
  $("backdrop").addEventListener("click", closeDrawer);
  $("modalClose").addEventListener("click", closeModal);
  $("btnNewCustomer").addEventListener("click", () => openIntake());
  $("btnBell").addEventListener("click", () => openInbox().catch(showError));
  setInterval(() => { if (document.visibilityState === "visible") updateBell(); }, 120000);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") { if ($("modal").classList.contains("open")) closeModal(); else closeDrawer(); } });
  window.addEventListener("hashchange", go);
  try { const _ex = await loadMeta({ deferExtras: true }); if (_ex && _ex.catch) _ex.catch(() => {}); } catch (err) { if (typeof handleAuthGate === "function" && handleAuthGate(err)) return; showError(err); return; }
  go();
}

init();
