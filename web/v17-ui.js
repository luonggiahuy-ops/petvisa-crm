/* Petvisa CRM v1.7 UI: màn mặc định khi mở app là Khách (mobile và desktop). */

const WORK_TABS = [
  ["tu_van", "Tư vấn", "chat"],
  ["da_coc", "Đã cọc", "wallet"],
  ["giay_to", "Làm giấy tờ", "file"],
  ["cho_bay", "Chờ bay", "plane"],
  ["da_bay", "Đã bay", "check-circle"],
];
const CUST_TABS = [
  ["lead", "Khách mới", "user-plus"],
  ["active", "Đang làm", "user"],
];
const AVATAR_COLORS = ["#c2410c", "#b45309", "#7a3e12", "#2d5f8a", "#2f7a4f", "#7c3aed", "#9a5b00", "#0f766e"];
const DUE_BUCKETS = [
  ["qua_han", "Quá hạn"],
  ["hom_nay", "Hôm nay"],
  ["tuan_nay", "Trong tuần"],
  ["sau", "Sau tuần này"],
  ["chua_co_han", "Chưa có hạn"],
];

if (L.custStatus) {
  L.custStatus.lead = "Khách mới";
  L.custStatus.active = "Đang làm";
  L.custStatus.inactive = "Tạm ngưng";
  L.custStatus.lost = "Đã mất";
}

function isDesk() {
  return window.matchMedia("(min-width: 1024px)").matches;
}
function defaultView() {
  /* v1.47: màn hình mặc định là Hôm nay (đối tác không có Hôm nay nên vào Khách). */
  return typeof isPartner === "function" && state && state.me && isPartner() ? "customers" : "today";
}
function initials(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
/* v1.67: viết tắt tên nhân viên = phụ âm đầu (1–2 chữ) của chữ cuối trong tên: Huy → H, Thảo → Th, Nghĩa → Ng, Anh → A */
function pvStaffInitials(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  const w = parts[parts.length - 1];
  const base = w.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d");
  const m = base.match(/^[^aeiouyAEIOUY]+/);
  let n = m ? Math.min(2, m[0].length) : 1;
  if (n === 2 && /^[Qq]$/.test(base[0]) === false && !/^(th|nh|ng|ch|tr|ph|kh|gh|gi|qu)/i.test(base)) n = 1;
  const pick = [...w].slice(0, n).join("");
  return pick.charAt(0).toUpperCase() + pick.slice(1).toLowerCase();
}
window.pvStaffInitials = pvStaffInitials;
function avatarColor(name) {
  const s = String(name || "");
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}
function avatarHtml(name) {
  return `<span class="crm-avatar" style="background:${avatarColor(name)}">${esc(initials(name))}</span>`;
}
function phoneDigits(v) {
  return String(v || "").replace(/\D/g, "").replace(/^84/, "0");
}
function telHref(phone) {
  const d = phoneDigits(phone);
  return d ? `tel:${d}` : "";
}
function zaloHref(phone, zaloId) {
  const z = String(zaloId || "").trim();
  if (/^https?:\/\//i.test(z)) return z;
  if (/^\d{8,}$/.test(z)) return `https://zalo.me/${z}`;
  const d = phoneDigits(phone);
  return d ? `https://zalo.me/${d}` : "";
}
function isTally(r) {
  return Number(r.from_tally || 0) === 1 || String(r.source_detail || "").startsWith("Tally:");
}
function sourcePill(r) {
  if (/^tally checklist$/i.test(String(r.source_detail || "").trim())) return `<span class="crm-pill tally">Tally checklist</span>`;
  if (isTally(r)) return `<span class="crm-pill tally">Tally</span>`;
  const lab = L.source[r.source] || r.source;
  return lab ? `<span class="crm-pill">${esc(lab)}</span>` : "";
}
function statusPill(status) {
  return `<span class="crm-pill status-${esc(status)}">${esc(L.custStatus[status] || status)}</span>`;
}
function shortDest(name) {
  const s = String(name || "").trim();
  if (!s) return "";
  return s.split(" (")[0];
}
function splitDestNames(raw) {
  const s = String(raw || "").trim();
  if (!s) return [];
  const parts = [];
  let buf = "", depth = 0;
  for (const ch of s) {
    if (ch === "(") depth += 1;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    if ((ch === "," || ch === ";") && depth === 0) {
      const t = shortDest(buf.trim());
      if (t) parts.push(t);
      buf = "";
    } else buf += ch;
  }
  const t = shortDest(buf.trim());
  if (t) parts.push(t);
  return parts;
}
function destPill(name) {
  const label = splitDestNames(name).join(", ");
  return label ? `<span class="crm-pill dest">${ico("globe", 12)} ${esc(label)}</span>` : "";
}
function dueClass(due, today) {
  if (!due) return "";
  if (due < today) return "over";
  if (due === today) return "today";
  return "";
}
function todayVNClient() {
  return new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
}
const ICO_PATHS = {
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.2 4.2"/>',
  sort: '<path d="M8 5v14M8 5 5 8M8 5l3 3M16 19V5M16 19l-3-3M16 19l3-3"/>',
  filter: '<path d="M4 6h16M7 12h10M10 18h4"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  "check-circle": '<circle cx="12" cy="12" r="9"/><path d="m8 12 2.8 2.8L16.5 9"/>',
  "check-square": '<rect x="4.2" y="4.2" width="15.6" height="15.6" rx="3"/><path d="m8 12.2 2.6 2.5 5.6-5.7"/>',
  chat: '<path d="M7.8 19.2A8.5 8.5 0 1 0 4.6 16L3 21z"/>',
  wallet: '<path d="M3.8 7.2h14.4A1.8 1.8 0 0 1 20 9v10a1.8 1.8 0 0 1-1.8 1.8H5A1.8 1.8 0 0 1 3.2 19V8.4A1.2 1.2 0 0 1 4.4 7.2Z"/><path d="M3.8 7.2V6.2A2 2 0 0 1 5.8 4.2h11"/><circle cx="16.2" cy="14.2" r="1"/>',
  file: '<path d="M14 3.2H7.2A1.6 1.6 0 0 0 5.6 4.8v14.4A1.6 1.6 0 0 0 7.2 20.8h9.6a1.6 1.6 0 0 0 1.6-1.6V8.2Z"/><path d="M13.6 3.2V8h4.8"/><path d="M8.8 12.5h6.4M8.8 16h4.4"/>',
  plane: '<path d="M17.7 18.8 16 11.2l3.4-3.4c1.4-1.4 1.8-3.3 1.3-4.2-.9-.5-2.8 0-4.2 1.4L13 8.2 5.1 6.5c-.6-.1-1 .1-1.2.6l-.3.6c-.2.5 0 1 .4 1.3L9 12.2l-2 3H4.4L3.2 16.4 6 18.2l2 3 1.2-1.2v-2.6l3-2 3.4 5.2c.3.4.8.5 1.3.3l.5-.3c.4-.3.5-.8.3-1.2z"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 3.6 9A14 14 0 0 1 12 21a14 14 0 0 1-3.6-9A14 14 0 0 1 12 3z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 1.8"/>',
  alert: '<path d="M12 3.6 2.6 19.2a1.3 1.3 0 0 0 1.1 2h16.6a1.3 1.3 0 0 0 1.1-2Z"/><path d="M12 10v4.2M12 17.4h.01"/>',
  phone: '<path d="M21 16.6v2.3a1.6 1.6 0 0 1-1.7 1.6 16.4 16.4 0 0 1-7.2-2.5 16 16 0 0 1-5-5A16.4 16.4 0 0 1 4.6 4.7 1.6 1.6 0 0 1 6.2 3h2.2a1.6 1.6 0 0 1 1.6 1.4c.1.8.3 1.5.6 2.3a1.6 1.6 0 0 1-.4 1.7L9.2 9.4a13 13 0 0 0 5 5l1.1-1.1a1.6 1.6 0 0 1 1.7-.4c.8.3 1.5.5 2.3.6A1.6 1.6 0 0 1 21 16.6z"/>',
  message: '<path d="M20.2 16.2a1.6 1.6 0 0 1-1.6 1.6H7.2L3.6 21V5.6A1.6 1.6 0 0 1 5.2 4h13.4a1.6 1.6 0 0 1 1.6 1.6z"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  note: '<path d="M14.8 3.2H6.2A1.6 1.6 0 0 0 4.6 4.8v14.4A1.6 1.6 0 0 0 6.2 20.8h11.6a1.6 1.6 0 0 0 1.6-1.6V8.2Z"/><path d="M14.4 3.2V8h4.8"/><path d="M8.4 12.5h7M8.4 16h4.6"/>',
  checklist: '<path d="M11 6.5h9M11 12h9M11 17.5h9M4 7.2l1.2 1.2L7.4 6M4 12.7l1.2 1.2 2.2-2.4M4 18.2l1.2 1.2 2.2-2.4"/>',
  x: '<path d="m6.5 6.5 11 11M17.5 6.5l-11 11"/>',
  user: '<path d="M19.2 20.2v-1.6a3.4 3.4 0 0 0-3.4-3.4H8.2a3.4 3.4 0 0 0-3.4 3.4v1.6"/><circle cx="12" cy="7.4" r="3.2"/>',
  "user-plus": '<path d="M15.6 20.2v-1.5a3.2 3.2 0 0 0-3.2-3.2H6.6A3.2 3.2 0 0 0 3.4 18.7v1.5"/><circle cx="9.4" cy="7.4" r="3"/><path d="M18 9v6M15 12h6"/>',
  paw: '<circle cx="6.8" cy="7.2" r="1.7"/><circle cx="12" cy="5.4" r="1.7"/><circle cx="17.2" cy="7.2" r="1.7"/><path d="M8.2 12.2c0-2 1.7-3.4 3.8-3.4s3.8 1.4 3.8 3.4c0 3.2-2.1 6.4-3.8 6.4s-3.8-3.2-3.8-6.4z"/>',
  calendar: '<rect x="3.6" y="5.2" width="16.8" height="15.2" rx="2"/><path d="M8 3.6v3.4M16 3.6v3.4M3.6 10.2h16.8"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash: '<path d="M3 6h18"/><path d="M8 6V4.8A1.8 1.8 0 0 1 9.8 3h4.4A1.8 1.8 0 0 1 16 4.8V6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M10 11v6M14 11v6"/>',
  inbox: '<path d="M22 12h-6l-2 3H10l-2-3H2"/><path d="M5.4 5.2h13.2A1.6 1.6 0 0 1 20.2 6.8l1.6 5.2v7.2A1.6 1.6 0 0 1 20.2 20.8H3.8A1.6 1.6 0 0 1 2.2 19.2v-7.2L3.8 6.8A1.6 1.6 0 0 1 5.4 5.2z"/>',
  "folder-open": '<path d="M3.5 18.5V6.5A1.5 1.5 0 0 1 5 5h4l2 2h6.5A1.5 1.5 0 0 1 19 8.5V10"/><path d="M3.5 18.5 6 11.2a1.5 1.5 0 0 1 1.4-1h12.8a1 1 0 0 1 .95 1.3L19 18.5z"/>',
  folder: '<path d="M3.6 6.6A1.6 1.6 0 0 1 5.2 5h4.2l2 2.2h7.4A1.6 1.6 0 0 1 20.4 8.8v9.6a1.6 1.6 0 0 1-1.6 1.6H5.2A1.6 1.6 0 0 1 3.6 18.4z"/>',
  bell: '<path d="M6.4 8.6a5.6 5.6 0 0 1 11.2 0c0 6.4 2.4 8 2.4 8H4s2.4-1.6 2.4-8"/><path d="M10 19.6a2 2 0 0 0 4 0"/>',
  home: '<path d="m4 11 8-7 8 7"/><path d="M6.4 10.8V19a1 1 0 0 0 1 1h3.4v-5h2.4v5H16.6a1 1 0 0 0 1-1v-8.2"/>',
  coins: '<circle cx="8.5" cy="14" r="5.2"/><path d="M12.2 7.2a5.2 5.2 0 1 1 0 9.6"/>',
  hand: '<path d="M12 12.5V4.8a1.4 1.4 0 0 1 2.8 0V12"/><path d="M14.8 11.2V6.4a1.4 1.4 0 0 1 2.8 0V13"/><path d="M9.2 13V7.6a1.4 1.4 0 0 1 2.8 0V12"/><path d="M6.4 14.2V11a1.4 1.4 0 1 1 2.8 0v4.4"/><path d="M17.6 13.2c1.8 1 2.6 2.6 2.6 4.6 0 2.6-3.2 4.2-8.2 4.2h-1.4c-3 0-5.4-1.4-6.6-3.8L3 16.2"/>',
  layout: '<rect x="3.4" y="3.4" width="17.2" height="17.2" rx="2"/><path d="M3.4 9.4h17.2M9.4 9.4v11.2"/>',
  "chevron-left": '<path d="M15 5 8 12l7 7"/>',
  "chevron-right": '<path d="M9 5l7 7-7 7"/>',
  "chevron-down": '<path d="M6 9l6 6 6-6"/>',
  more: '<path d="M6 12h.01M12 12h.01M18 12h.01" stroke-linecap="round" stroke-width="2.6"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 0 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H8a1.7 1.7 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V8c.3.6.9 1 1.5 1H21a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.3-4.9L4 8"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.3 4.9L20 16"/><path d="M20 20v-4h-4"/>',
  swap: '<path d="M7 7h12M16 4l3 3-3 3M17 17H5M8 14l-3 3 3 3"/>',
  pencil: '<path d="M12.6 6.6 17.4 11.4"/><path d="M4.2 19.8 5 15.4 14.9 5.5a2.1 2.1 0 0 1 3 0l.6.6a2.1 2.1 0 0 1 0 3L8.6 19l-4.4.8z"/>',
  eye: '<path d="M2.4 12s3.4-7 9.6-7 9.6 7 9.6 7-3.4 7-9.6 7-9.6-7-9.6-7z"/><circle cx="12" cy="12" r="2.8"/>',
  download: '<path d="M12 4v11"/><path d="m7.2 11.2 4.8 4.8 4.8-4.8"/><path d="M5 19.5h14"/>',
  camera: '<path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2l1.6-2h5.8l1.6 2h2A1.5 1.5 0 0 1 20 8.5v9A1.5 1.5 0 0 1 18.5 19h-13A1.5 1.5 0 0 1 4 17.5z"/><circle cx="12" cy="13" r="3.2"/>',
  upload: '<path d="M12 15V4"/><path d="M7.5 8.5 12 4l4.5 4.5"/><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
};

function ico(name, size) {
  const s = size || 16;
  const d = ICO_PATHS[name] || ICO_PATHS.file;
  return `<svg class="crm-ico" viewBox="0 0 24 24" width="${s}" height="${s}" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
}
function icoSearch() { return ico("search", 18); }
function icoSort() { return ico("sort", 18); }
function icoFilter() { return ico("filter", 18); }
function icoCheck() { return ico("check-square", 18); }
function emptyState(text) {
  return `<p class="empty crm-empty">${ico("inbox", 28)}<span>${esc(text)}</span></p>`;
}

function closeKebab() {
  const el = $("crmKebab");
  if (el) { el.hidden = true; el.style.display = "none"; el.innerHTML = ""; }
}
function openKebab(anchor, buttons) {
  const el = $("crmKebab");
  if (!el) return;
  el.innerHTML = buttons.map((b) => {
    const ic = b.icon ? ico(b.icon, 16) : "";
    const inner = `${ic}<span>${esc(b.label)}</span>`;
    const cls = b.danger ? 'class="danger"' : "";
    if (b.href) return `<button type="button" data-href="${esc(b.href)}" ${b.disabled ? "disabled" : ""} ${cls}>${inner}</button>`;
    return `<button type="button" data-act="${esc(b.act || "")}" ${b.disabled ? "disabled" : ""} ${cls}>${inner}</button>`;
  }).join("");
  el.hidden = false;
  el.style.display = "block";
  const r = anchor.getBoundingClientRect();
  const w = 220;
  let left = Math.min(r.right - w, window.innerWidth - w - 8);
  if (left < 8) left = 8;
  let top = r.bottom + 6;
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;
  requestAnimationFrame(() => {
    const box = el.getBoundingClientRect();
    if (box.bottom > window.innerHeight - 8) {
      el.style.top = `${Math.max(8, r.top - box.height - 6)}px`;
    }
  });
  el.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const href = btn.dataset.href;
      const act = btn.dataset.act;
      closeKebab();
      if (href) window.open(href, href.startsWith("tel:") ? "_self" : "_blank");
      if (act && openKebab._handler) openKebab._handler(act);
    });
  });
}

function toolIconBtns(opts) {
  const { bulk } = opts || {};
  return `${bulk ? `<button type="button" class="crm-icon-btn" id="crmBulk" title="Chọn nhiều" aria-label="Chọn nhiều" aria-pressed="false">${icoCheck()}</button>` : ""}
    <button type="button" class="crm-icon-btn" id="crmSort" title="Sắp xếp" aria-label="Sắp xếp">${icoSort()}</button>
    <button type="button" class="crm-icon-btn" id="crmFilter" title="Lọc" aria-label="Lọc">${icoFilter()}</button>`;
}
function toolsRow(opts) {
  const { q, placeholder, bulk, search } = opts;
  if (search === false) {
    return isDesk() ? `<div class="crm-tools crm-tools-icons">${toolIconBtns(opts)}</div>` : "";
  }
  return `<div class="crm-tools">
    ${bulk ? `<button type="button" class="crm-icon-btn" id="crmBulk" title="Chọn nhiều" aria-label="Chọn nhiều" aria-pressed="false">${icoCheck()}</button>` : ""}
    <label class="crm-search">${ico("search", 16)}
      <input id="crmQ" type="search" value="${esc(q || "")}" placeholder="${esc(placeholder || "Tìm...")}" aria-label="Tìm" />
    </label>
    ${opts.sort === false ? "" : `<button type="button" class="crm-icon-btn" id="crmSort" title="Sắp xếp" aria-label="Sắp xếp">${icoSort()}</button>`}
    ${opts.filter === false ? "" : `<button type="button" class="crm-icon-btn" id="crmFilter" title="Lọc" aria-label="Lọc">${icoFilter()}</button>`}
  </div>`;
}
function clearHeadTools() {
  const slot = $("gSearchTools");
  if (!slot) return;
  slot.hidden = true;
  slot.innerHTML = "";
}
function mountHeadTools(inner, bind) {
  const slot = $("gSearchTools");
  if (!slot) return;
  if (isDesk() || !inner) {
    clearHeadTools();
    return;
  }
  slot.hidden = false;
  slot.innerHTML = inner;
  if (bind) bind(slot);
}

function bindSearch(input, onChange) {
  if (!input) return;
  let t;
  input.addEventListener("input", () => {
    clearTimeout(t);
    t = setTimeout(() => onChange(input.value.trim()), 220);
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); onChange(input.value.trim()); }
  });
}

/* ---------- Khách ---------- */
async function renderCustomersV17() {
  const el = $("view-customers");
  const tab = state.custTab || "lead";
  const q = state.custQ || "";
  const sort = state.custSort || "updated_at";
  const dir = state.custDir || "desc";
  const source = state.custSource || "";
  const dest = state.custDest || "";
  const archived = Boolean(state.custArchived);
  const params = new URLSearchParams(archived ? { archived: "1", sort, dir } : { status: tab, sort, dir });
  if (q) params.set("q", q);
  if (source) params.set("source", source);
  if (dest) params.set("destination_id", dest);
  const res = await api(`/api/customers?${params.toString()}`);
  const rows = res.data || [];
  const counts = res.counts || {};
  const archN = Number(res.archived_count || 0);
  const segs = CUST_TABS.map(([k, lab, ic]) =>
    `<button type="button" data-ctab="${k}" class="${k === tab && !archived ? "active" : ""}">${ico(ic, 14)} ${esc(lab)}<span class="seg-n">${counts[k] || 0}</span></button>`).join("");
  const archChip = `<div class="cust-archrow"><button type="button" class="pv18-chip pv18-archchip ${archived ? "active" : ""}" id="custArchChip" aria-pressed="${archived}">${ico("inbox", 14)} <span>Đã ẩn</span>${archN ? ` <b>${archN}</b>` : ""}</button>${archived ? '<span class="small muted">Đang xem khách đã ẩn. Bấm lại để về danh sách đang dùng.</span>' : ""}</div>`;
  const cards = rows.length ? rows.map(customerCard).join("") : emptyState(archived ? "Không có khách đã ẩn." : "Không có khách trong mục này.");
  const table = customerTable(rows);
  el.innerHTML = `
    <div class="crm-page-head"><h2>Khách</h2></div>
    <div class="crm-seg">${segs}</div>
    ${archChip}
    ${toolsRow({ q, placeholder: "Tìm ba mẹ, bé, SĐT", bulk: canWrite(), sort: true, filter: true })}
    <div class="crm-bulkbar" id="custBulkBar">
      <span class="small muted" id="custBulkN">Đã chọn 0</span>
      ${canWrite() ? `<button type="button" class="secondary small" data-bulk="active">Chuyển sang đang làm</button>
      <button type="button" class="secondary small" data-bulk="lost">Đánh dấu mất</button>` : ""}
    </div>
    <div class="crm-cards">${cards}</div>
    <div class="crm-table-wrap">${table}</div>`;
  el.querySelectorAll("[data-ctab]").forEach((b) => b.addEventListener("click", () => { state.custTab = b.dataset.ctab; state.custArchived = false; renderCustomersV17().catch(showError); }));
  if ($("custArchChip")) $("custArchChip").addEventListener("click", () => { state.custArchived = !state.custArchived; renderCustomersV17().catch(showError); });
  bindSearch($("crmQ"), (v) => { state.custQ = v; renderCustomersV17().catch(showError); });
  if ($("crmSort")) $("crmSort").addEventListener("click", () => cycleCustSort());
  if ($("crmFilter")) $("crmFilter").addEventListener("click", () => openCustFilter());
  if ($("crmBulk")) $("crmBulk").addEventListener("click", () => toggleBulk("crmBulk"));
  el.querySelectorAll(".crm-card").forEach((c) => c.addEventListener("click", (e) => {
    if (e.target.closest(".crm-kebab-btn") || e.target.closest(".crm-bulk") || e.target.closest("[data-direct]") || e.target.closest(".crm-cta") || e.target.closest(".crm-card-cta")) return;
    if (document.body.classList.contains("crm-bulk-on")) {
      const box = c.querySelector(".crm-bulk");
      if (box) { box.checked = !box.checked; updateBulkCount("custBulkN"); }
      return;
    }
    openCustomer(c.dataset.customer).catch(showError);
  }));
  el.querySelectorAll(".crm-kebab-btn").forEach((b) => b.addEventListener("click", (e) => {
    e.preventDefault(); e.stopPropagation();
    const row = rows.find((r) => r.id === b.dataset.id);
    if (row) kebabCustomer(b, row);
  }));
  el.querySelectorAll("[data-bulk]").forEach((b) => b.addEventListener("click", () => bulkCustomers(b.dataset.bulk, el).catch(showError)));
  el.querySelectorAll(".crm-bulk").forEach((b) => b.addEventListener("click", (e) => e.stopPropagation()));
  bindRowLinks(el.querySelector(".crm-table-wrap") || el);
  bindQuickRowActions(el, rows);
  document.body.classList.toggle("crm-bulk-on", Boolean(state.custBulk));
  clearHeadTools();
}

function customerCard(r) {
  const pets = r.pet_names ? esc(r.pet_names) : "Chưa có bé";
  const pills = `${r.archived_at ? `<span class="pv18-pill pv18-arch">${ico("inbox", 12)} Đã ẩn</span>` : ""}${statusPill(r.status)}${destPill(r.destination_names)}`;
  const tel = telHref(r.phone);
  const zalo = zaloHref(r.phone, r.zalo_id);
  return `<article class="crm-card crm-card-khach" data-customer="${esc(r.id)}">
    <input type="checkbox" class="crm-bulk" data-id="${esc(r.id)}" aria-label="Chọn ${esc(r.full_name)}" />
    ${avatarHtml(r.full_name)}
    <div class="crm-card-main">
      <strong class="crm-name">${esc(r.full_name)}</strong>
      <span class="crm-sub crm-pet-name">${ico("paw", 12)} ${pets}</span>
      <div class="crm-pills">${pills}</div>
    </div>
    <button type="button" class="crm-kebab-btn" data-id="${esc(r.id)}" aria-label="Thao tác nhanh, ${esc(r.full_name)}" aria-haspopup="menu">...</button>
    <div class="crm-card-cta">
      ${tel ? `<a class="crm-cta crm-cta-call" href="${esc(tel)}" data-direct aria-label="Gọi ${esc(r.full_name)}">${ico("phone", 16)} Gọi</a>` : ""}
      ${zalo ? `<a class="crm-cta" href="${esc(zalo)}" data-direct target="_blank" rel="noopener" aria-label="Mở Zalo với ${esc(r.full_name)}">${ico("message", 16)} Zalo</a>` : ""}
    </div>
  </article>`;
}
function customerTable(rows) {
  if (!rows.length) return emptyState("Không có khách trong mục này.");
  return `<table class="crm-data"><thead><tr>
    <th>Ba mẹ</th><th>Bé</th><th>Nước đến</th><th>Liên hệ</th><th>Trạng thái</th><th>Nguồn</th><th>Cập nhật</th>
    <th class="crm-th-actions"><span class="sr-only">Thao tác nhanh</span></th>
  </tr></thead><tbody>${rows.map((r) => `<tr class="clickable" data-customer="${esc(r.id)}">
    <td class="crm-td-name">${esc(r.full_name)}</td>
    <td class="crm-td-pet">${esc(r.pet_names || "—")}</td>
    <td>${destPill(r.destination_names) || "—"}</td>
    <td>${esc(r.phone || "—")}</td>
    <td>${r.archived_at ? `<span class="pv18-pill pv18-arch">${ico("inbox", 12)} Đã ẩn</span> ` : ""}${statusPill(r.status)}${r.status === "lost" && r.lost_reason ? `<br><span class="small muted">${esc(r.lost_reason)}</span>` : ""}</td>
    <td>${sourcePill(r) || "—"}</td>
    <td class="small muted">${esc(d(r.updated_at))}</td>
    <td class="crm-row-actions">${rowQuickActions({ kind: "customer", id: r.id, name: r.full_name, phone: r.phone, zalo: r.zalo_id })}</td>
  </tr>`).join("")}</tbody></table>`;
}
function kebabCustomer(btn, r) {
  const tel = telHref(r.phone);
  const zalo = zaloHref(r.phone, r.zalo_id);
  openKebab._handler = (act) => {
    if (act === "case") {
      if (typeof openCaseForm === "function") openCaseForm(r);
      else openCustomer(r.id).catch(showError);
    }
    if (act === "status") openChangeCustomerStatus(r);
    if (act === "lost") openLostReason(r);
    if (act === "archive") openArchiveDialog("customer", r, () => renderCustomersV17().catch(showError));
    if (act === "restore") openRestoreDialog("customer", r, () => renderCustomersV17().catch(showError));
  };
  const items = [
    { label: "Gọi", href: tel || undefined, disabled: !tel, icon: "phone" },
    { label: "Mở Zalo", href: zalo || undefined, disabled: !zalo, icon: "message" },
    { label: "Tạo ca", act: "case", disabled: !canWrite() || Boolean(r.archived_at) || (typeof canOpenCase === "function" && !canOpenCase()), icon: "folder" },
    { label: "Chuyển trạng thái", act: "status", disabled: !canWrite(), icon: "arrow" },
    { label: "Đánh dấu mất", act: "lost", danger: true, disabled: !canWrite() || r.status === "lost", icon: "x" },
  ];
  if (typeof canArchiveItem === "function" && canArchiveItem("customer", r)) {
    items.push(r.archived_at ? { label: "Khôi phục", act: "restore", icon: "inbox" } : { label: "Ẩn", act: "archive", icon: "inbox" });
  }
  openKebab(btn, items);
}
function cycleCustSort() {
  const opts = [
    ["updated_at", "desc", "Mới cập nhật"],
    ["full_name", "asc", "Tên A-Z"],
    ["created_at", "desc", "Mới tạo"],
  ];
  const i = opts.findIndex((o) => o[0] === (state.custSort || "updated_at") && o[1] === (state.custDir || "desc"));
  const next = opts[(i + 1) % opts.length];
  state.custSort = next[0];
  state.custDir = next[1];
  toast(`Sắp xếp: ${next[2]}`);
  renderCustomersV17().catch(showError);
}
function openCustFilter() {
  const dests = (state.destinations || []).map((x) => `<option value="${esc(x.id)}" ${state.custDest === x.id ? "selected" : ""}>${esc(x.country_name)}</option>`).join("");
  const sources = [["", "Tất cả nguồn"], ["tally", "Tally"], ...Object.entries(L.source)].map(([k, v]) => `<option value="${esc(k)}" ${state.custSource === k ? "selected" : ""}>${esc(v)}</option>`).join("");
  openModal("Lọc khách", `
    <form id="fCustFilter" class="form-grid">
      <label>Nguồn<select name="source">${sources}</select></label>
      <label>Nước đến<select name="destination_id"><option value="">Tất cả</option>${dests}</select></label>
      <div class="full row-actions"><button class="primary" type="submit">Áp dụng</button>
        <button type="button" class="ghost" id="fCustClear">Xóa lọc</button></div>
    </form>`);
  $("fCustFilter").addEventListener("submit", (e) => {
    e.preventDefault();
    const b = Object.fromEntries(new FormData(e.target));
    state.custSource = b.source || "";
    state.custDest = b.destination_id || "";
    closeModal();
    renderCustomersV17().catch(showError);
  });
  $("fCustClear").addEventListener("click", () => {
    state.custSource = "";
    state.custDest = "";
    closeModal();
    renderCustomersV17().catch(showError);
  });
}
function openLostReason(r, after) {
  openModal("Đánh dấu mất", `
    <form id="fLost" class="form-grid">
      <p class="small muted">Ba mẹ <strong>${esc(r.full_name)}</strong> sẽ ẩn khỏi danh sách Khách và Ca. Tìm lại bằng ô tìm kiếm. Nhập lý do để đồng nghiệp biết khi xem lại.</p>
      <label class="full">Lý do mất *<textarea name="lost_reason" required rows="3" placeholder="Ví dụ: ba mẹ chọn đơn vị khác, bé chưa đủ điều kiện, không liên lạc được">${esc(r.lost_reason || "")}</textarea></label>
      <div class="full row-actions"><button class="primary" type="submit">Lưu lý do mất</button></div>
    </form>`);
  $("fLost").addEventListener("submit", async (e) => {
    e.preventDefault();
    const reason = new FormData(e.target).get("lost_reason");
    try {
      await patch(`/api/customers/${r.id}`, { status: "lost", lost_reason: reason });
      closeModal();
      toast("Đã đánh dấu mất");
      if (after) await after();
      else if (state.view === "customers") await renderCustomersV17();
      else refresh();
    } catch (err) { modalError(err); }
  });
}
function openChangeCustomerStatus(r) {
  const opts = ["lead", "active", "inactive", "lost"].map((s) =>
    `<label><input type="radio" name="status" value="${s}" ${r.status === s ? "checked" : ""}/> ${esc(L.custStatus[s])}</label>`).join("");
  openModal("Chuyển trạng thái", `
    <form id="fCStat" class="form-grid">
      <div class="full">${opts}</div>
      <label class="full" id="lostBox" ${r.status === "lost" ? "" : "hidden"}>Lý do mất *<textarea name="lost_reason" rows="3">${esc(r.lost_reason || "")}</textarea></label>
      <div class="full row-actions"><button class="primary" type="submit">Cập nhật</button></div>
    </form>`);
  const form = $("fCStat");
  form.querySelectorAll("[name=status]").forEach((inp) => inp.addEventListener("change", () => {
    $("lostBox").hidden = form.status.value !== "lost";
  }));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const b = Object.fromEntries(new FormData(form));
    if (b.status === "lost") return openLostReason({ ...r, lost_reason: b.lost_reason });
    try {
      await patch(`/api/customers/${r.id}`, { status: b.status });
      closeModal();
      toast("Đã cập nhật trạng thái");
      renderCustomersV17().catch(showError);
    } catch (err) { modalError(err); }
  });
}
function toggleBulk(btnId) {
  state.custBulk = !state.custBulk;
  document.body.classList.toggle("crm-bulk-on", state.custBulk);
  const b = $(btnId);
  if (b) b.setAttribute("aria-pressed", state.custBulk ? "true" : "false");
}
function updateBulkCount(id) {
  const n = document.querySelectorAll(".crm-bulk:checked").length;
  const el = $(id);
  if (el) el.textContent = `Đã chọn ${n}`;
}
async function bulkCustomers(action, root) {
  const ids = [...root.querySelectorAll(".crm-bulk:checked")].map((x) => x.dataset.id);
  if (!ids.length) { toast("Chưa chọn khách nào"); return; }
  if (action === "lost") {
    openModal("Đánh dấu mất nhiều khách", `
      <form id="fLostMany" class="form-grid">
        <p class="small muted">Áp dụng cho ${ids.length} khách đã chọn.</p>
        <label class="full">Lý do mất *<textarea name="lost_reason" required rows="3"></textarea></label>
        <div class="full row-actions"><button class="primary" type="submit">Lưu</button></div>
      </form>`);
    $("fLostMany").addEventListener("submit", async (e) => {
      e.preventDefault();
      const reason = new FormData(e.target).get("lost_reason");
      try {
        for (const id of ids) await patch(`/api/customers/${id}`, { status: "lost", lost_reason: reason });
        closeModal();
        toast(`Đã đánh dấu mất ${ids.length} khách`);
        state.custTab = "lost";
        await renderCustomersV17();
      } catch (err) { modalError(err); }
    });
    return;
  }
  try {
    for (const id of ids) await patch(`/api/customers/${id}`, { status: action });
    toast("Đã cập nhật");
    await renderCustomersV17();
  } catch (err) { toast(err.message); }
}

/* ---------- Ca ---------- */
async function renderCasesV17() {
  const el = $("view-cases");
  const tab = state.caseWorkTab || "tu_van";
  const q = state.caseQ || "";
  const sort = state.caseSort || "updated_at";
  const dir = state.caseDir || "desc";
  const params = new URLSearchParams({ work_tab: tab, sort, dir });
  if (q) params.set("q", q);
  const [res, dash] = await Promise.all([
    api(`/api/cases?${params.toString()}`),
    api("/api/dashboard").catch(() => ({ data: {} })),
  ]);
  const rows = res.data || [];
  const counts = res.work_counts || {};
  const tasks = (dash.data && dash.data.home && dash.data.home.tasks) || [];
  const today = todayVNClient();
  const todayN = tasks.filter((t) => String(t.due_date || t.planned_date || "").slice(0, 10) === today).length;
  const overN = tasks.filter((t) => t.overdue).length;
  const tkOver = dash.data && dash.data.tickets ? Number(dash.data.tickets.overdue || 0) : 0;
  const overdue = overN + tkOver;
  const segs = WORK_TABS.map(([k, lab, ic]) =>
    `<button type="button" data-wtab="${k}" class="${k === tab ? "active" : ""}">${ico(ic, 14)} ${esc(lab)}<span class="seg-n">${counts[k] || 0}</span></button>`).join("");
  const workHref = canSeeTickets() ? "#tickets" : "#tasks";
  el.innerHTML = `
    <div class="crm-page-head"><h2>Ca</h2></div>
    <div class="crm-strip">
      <a class="crm-stat" href="${workHref}"><span class="k">${ico("calendar", 14)} Việc hôm nay</span><span class="v">${todayN}</span></a>
      <a class="crm-stat ${overdue ? "overdue" : ""}" href="${workHref}"><span class="k">${ico("alert", 14)} Quá hạn</span><span class="v">${overdue}</span></a>
    </div>
    <div class="crm-seg">${segs}</div>
    ${toolsRow({ q, placeholder: "Tìm mã ca, tên bé, ba mẹ", bulk: false, search: false })}
    <div class="crm-cards">${rows.length ? rows.map((r) => caseCard(r, today)).join("") : emptyState("Không có ca trong mục này.")}</div>
    <div class="crm-table-wrap">${caseTable(rows, today)}</div>`;
  el.querySelectorAll("[data-wtab]").forEach((b) => b.addEventListener("click", () => { state.caseWorkTab = b.dataset.wtab; renderCasesV17().catch(showError); }));
  const bindCaseTools = (root) => {
    const sortBtn = (root || document).querySelector("#crmSort");
    const filterBtn = (root || document).querySelector("#crmFilter");
    if (sortBtn) sortBtn.addEventListener("click", () => cycleCaseSort());
    if (filterBtn) filterBtn.addEventListener("click", () => {
      toast("Dùng các mục Tư vấn, Đã cọc, Làm giấy tờ, Chờ bay, Đã bay để lọc giai đoạn");
    });
  };
  bindCaseTools(el);
  mountHeadTools(toolIconBtns({ bulk: false }), bindCaseTools);
  el.querySelectorAll(".crm-card").forEach((c) => c.addEventListener("click", (e) => {
    if (e.target.closest(".crm-kebab-btn") || e.target.closest("[data-direct]")) return;
    openCase(c.dataset.case).catch(showError);
  }));
  el.querySelectorAll(".crm-kebab-btn").forEach((b) => b.addEventListener("click", (e) => {
    e.preventDefault(); e.stopPropagation();
    const row = rows.find((r) => r.id === b.dataset.id);
    if (row) kebabCase(b, row);
  }));
  bindRowLinks(el.querySelector(".crm-table-wrap") || el);
}
function caseCard(r, today) {
  const dueC = dueClass(r.next_milestone_due, today);
  const dueTxt = r.next_milestone_label
    ? `${r.next_milestone_label}${r.next_milestone_due ? " · " + d(r.next_milestone_due) : ""}`
    : "";
  const ck = r.checklist_open ? `<span class="crm-pill due-over">${ico("file", 12)} Còn ${r.checklist_open} giấy tờ</span>` : "";
  const flight = r.travel_date ? `<span class="crm-meta">${ico("plane", 12)} ${d(r.travel_date)}</span>` : "";
  const tel = telHref(r.customer_phone);
  const zalo = zaloHref(r.customer_phone, r.customer_zalo_id);
  return `<article class="crm-card" data-case="${esc(r.id)}">
    ${avatarHtml(r.pet_name || r.customer_name)}
    <div class="crm-card-main">
      <strong>${ico("paw", 13)} ${esc(r.pet_name || "Bé")} · ${esc(r.customer_name || "")}</strong>
      <span class="crm-sub crm-meta-row">${esc(r.case_number || "")}${flight ? " · " + flight : ""}</span>
      <div class="crm-pills">${destPill(r.destination_name)}${ck}</div>
      ${dueTxt ? `<span class="crm-due ${dueC}">${ico(dueC === "over" ? "alert" : "clock", 12)} ${esc(dueTxt)}</span>` : ""}
    </div>
    <div class="crm-side-actions">
      ${tel ? `<a class="crm-mini" href="${esc(tel)}" data-direct aria-label="Gọi">${ico("phone", 15)}</a>` : ""}
      ${zalo ? `<a class="crm-mini" href="${esc(zalo)}" data-direct target="_blank" rel="noopener" aria-label="Mở Zalo">${ico("message", 15)}</a>` : ""}
      <button type="button" class="crm-kebab-btn" data-id="${esc(r.id)}" aria-label="Thao tác nhanh">...</button>
    </div>
  </article>`;
}
function caseTable(rows, today) {
  if (!rows.length) return emptyState("Không có ca trong mục này.");
  return `<table class="crm-data"><thead><tr>
    <th>Bé</th><th>Ba mẹ</th><th>Nước đến</th><th>Ngày bay</th><th>Trạng thái</th><th>Mốc tiếp</th><th>Giấy tờ</th>
    <th class="crm-th-actions"><span class="sr-only">Thao tác nhanh</span></th>
  </tr></thead><tbody>${rows.map((r) => {
    const dueC = dueClass(r.next_milestone_due, today);
    const stageCls = r.stage === "complete" ? "status-active" : "st-info";
    const ckCls = r.checklist_open ? (dueC === "over" ? "due-over" : "st-warn") : "status-active";
    return `<tr class="clickable" data-case="${esc(r.id)}">
      <td class="crm-td-pet">${esc(r.pet_name)}</td>
      <td class="crm-td-name">${esc(r.customer_name)}<br><span class="small muted" style="font-weight:650">${esc(r.case_number || "")}</span></td>
      <td>${destPill(r.destination_name) || "—"}</td>
      <td>${r.travel_date ? d(r.travel_date) : "—"}</td>
      <td><span class="crm-pill ${stageCls}">${esc(L.stage[r.stage] || r.stage)}</span></td>
      <td class="${dueC === "over" ? "overdue" : ""}">${esc(r.next_milestone_label || "—")}${r.next_milestone_due ? `<br><span class="small muted">${d(r.next_milestone_due)}</span>` : ""}</td>
      <td>${r.checklist_open ? `<span class="crm-pill ${ckCls}">${ico("file", 12)} Còn ${r.checklist_open}</span>` : (r.checklist_total ? `<span class="crm-pill status-active">${ico("check-circle", 12)} Đủ giấy tờ</span>` : "—")}</td>
      <td class="crm-row-actions">${rowQuickActions({ kind: "case", id: r.id, name: r.pet_name, phone: r.customer_phone, zalo: r.customer_zalo_id })}</td>
    </tr>`;
  }).join("")}</tbody></table>`;
}
function kebabCase(btn, r) {
  const tel = telHref(r.customer_phone);
  const zalo = zaloHref(r.customer_phone, r.customer_zalo_id);
  openKebab._handler = (act) => {
    if (act === "stage") openChangeStage(r);
    if (act === "note") openAddCaseNote(r);
    if (act === "check") { state.scrollToChecklist = true; openCase(r.id).catch(showError); }
  };
  openKebab(btn, [
    { label: "Gọi", href: tel || undefined, disabled: !tel, icon: "phone" },
    { label: "Mở Zalo", href: zalo || undefined, disabled: !zalo, icon: "message" },
    { label: "Chuyển giai đoạn", act: "stage", disabled: !canWrite(), icon: "arrow" },
    { label: "Thêm ghi chú", act: "note", disabled: !canWrite(), icon: "note" },
    { label: "Mở checklist", act: "check", icon: "checklist" },
  ]);
}
function cycleCaseSort() {
  const opts = [
    ["updated_at", "desc", "Mới cập nhật"],
    ["travel_date", "asc", "Ngày bay gần nhất"],
    ["pet_name", "asc", "Tên bé A-Z"],
  ];
  const i = opts.findIndex((o) => o[0] === (state.caseSort || "updated_at") && o[1] === (state.caseDir || "desc"));
  const next = opts[(i + 1) % opts.length];
  state.caseSort = next[0];
  state.caseDir = next[1];
  toast(`Sắp xếp: ${next[2]}`);
  renderCasesV17().catch(showError);
}
function openChangeStage(r) {
  const stages = Object.entries(L.stage).map(([k, lab]) =>
    `<button type="button" class="secondary" data-to="${k}" ${k === r.stage || k === r.current_stage ? "disabled" : ""}>${esc(lab)}</button>`).join("");
  openModal(`Chuyển giai đoạn · ${esc(r.case_number || r.pet_name)}`, `
    <p class="small muted">Hiện tại: ${esc(L.stage[r.stage || r.current_stage] || r.stage)}</p>
    <div class="row-actions" id="stageBtns" style="flex-wrap:wrap">${stages}</div>
    <label class="full" style="margin-top:10px">Ghi chú (tuỳ chọn)<textarea id="stageNote" rows="2"></textarea></label>`);
  $("stageBtns").querySelectorAll("[data-to]").forEach((b) => b.addEventListener("click", async () => {
    const note = $("stageNote").value.trim();
    try {
      if (typeof transitionWithGate === "function") {
        closeModal();
        await transitionWithGate(r.id, b.dataset.to, note, () => {
          if (state.view === "cases") renderCasesV17().catch(showError);
        });
        return;
      }
      await post(`/api/cases/${r.id}/transition`, { to_stage: b.dataset.to, note: note || undefined });
      closeModal();
      toast("Đã chuyển giai đoạn");
      if (state.view === "cases") renderCasesV17().catch(showError);
      else refresh();
    } catch (err) {
      if (err.status === 409 && err.data && err.data.code === "checklist_incomplete") {
        modalError(new Error(err.data.error || err.message));
        return;
      }
      modalError(err);
    }
  }));
}
function openAddCaseNote(r) {
  openModal("Thêm ghi chú", `
    <form id="fNote" class="form-grid">
      <p class="small muted">${esc(r.pet_name || "")} · ${esc(r.customer_name || r.full_name || "")}</p>
      <label class="full">Nội dung *<textarea name="note" required rows="4" placeholder="Ghi chú cho đồng nghiệp"></textarea></label>
      <div class="full row-actions"><button class="primary" type="submit">Lưu ghi chú</button></div>
    </form>`);
  $("fNote").addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = String(new FormData(e.target).get("note") || "").trim();
    if (!text) return;
    try {
      let notes = r.notes || "";
      if (!notes && r.id && String(r.id).startsWith("cas")) {
        const cur = await api(`/api/cases/${r.id}`).catch(() => null);
        if (cur && cur.data) notes = cur.data.notes || "";
      }
      const stamp = new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
      const who = state.me && state.me.name ? state.me.name : "Nhân viên";
      const next = [notes, `${stamp} · ${who}: ${text}`].filter(Boolean).join("\n\n");
      const isCase = Boolean(r.case_number || (r.id && String(r.id).startsWith("cas")));
      if (isCase) {
        await patch(`/api/cases/${r.id}`, { notes: next });
      } else {
        await patch(`/api/customers/${r.id}`, { notes: next });
      }
      closeModal();
      toast("Đã thêm ghi chú");
    } catch (err) { modalError(err); }
  });
}

/* ---------- Giấy tờ ---------- */
const SIDEBAR_KEY = "petvisa-sidebar-collapsed";
function isSidebarCollapsed() {
  try { return localStorage.getItem(SIDEBAR_KEY) === "1"; } catch { return false; }
}
function setSidebarCollapsed(on) {
  try { localStorage.setItem(SIDEBAR_KEY, on ? "1" : "0"); } catch { /* ignore */ }
  document.body.classList.toggle("crm-sidebar-collapsed", Boolean(on));
}
function daysAgoVN(n) {
  const t = new Date(Date.now() + 7 * 3600e3);
  t.setUTCDate(t.getUTCDate() - n);
  return t.toISOString().slice(0, 10);
}
function destNamesOf(r) {
  return splitDestNames(r.destination_names || r.destination_name || "");
}
function rowQuickActions(opts) {
  const { kind, id, name, phone, zalo } = opts;
  const tel = telHref(phone);
  const z = zaloHref(phone, zalo);
  const who = name ? ` ${name}` : "";
  return `<div class="crm-row-actions-inner">
    ${tel ? `<a class="crm-row-act" href="${esc(tel)}" data-direct aria-label="Gọi${esc(who)}">${ico("phone", 16)}</a>` : `<span class="crm-row-act is-off" aria-hidden="true"></span>`}
    ${z ? `<a class="crm-row-act" href="${esc(z)}" data-direct target="_blank" rel="noopener" aria-label="Mở Zalo${esc(who)}">${ico("message", 16)}</a>` : `<span class="crm-row-act is-off" aria-hidden="true"></span>`}
    <button type="button" class="crm-row-act" data-open="${esc(kind)}" data-id="${esc(id)}" aria-label="Mở ca${esc(who)}">${ico("folder", 16)}</button>
    <button type="button" class="crm-row-act crm-kebab-btn" data-kind="${esc(kind)}" data-id="${esc(id)}" aria-label="Thao tác khác${esc(who)}" aria-haspopup="menu">...</button>
  </div>`;
}
function bindQuickRowActions(root, rows) {
  if (!root) return;
  const idx = {};
  (rows || []).forEach((r) => { idx[r.id] = r; });
  root.querySelectorAll(".crm-row-actions, .crm-row-act, [data-direct]").forEach((n) => {
    n.addEventListener("click", (e) => e.stopPropagation());
  });
  root.querySelectorAll("[data-open]").forEach((b) => {
    b.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (b.dataset.open === "customer") openCustomer(b.dataset.id).catch(showError);
      else openCase(b.dataset.id).catch(showError);
    });
  });
  root.querySelectorAll(".crm-row-actions .crm-kebab-btn").forEach((b) => {
    b.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const row = idx[b.dataset.id];
      if (!row) return;
      if (b.dataset.kind === "customer") kebabCustomer(b, row);
      else kebabCase(b, row);
    });
  });
}
function defaultDashFilters() {
  return { status: "active", stage: "", dest: "", source: "", updated: "" };
}
function ensureDashFilters() {
  if (!state.dashFilters) state.dashFilters = defaultDashFilters();
  if (state.dashGroup == null) state.dashGroup = "";
}
function dashFilterCount(kind) {
  const f = state.dashFilters || defaultDashFilters();
  let n = 0;
  if (kind === "khach") {
    if (f.status !== "active") n += 1;
  } else if (kind === "ca") {
    if (f.stage) n += 1;
  }
  if (f.dest) n += 1;
  if (kind === "khach" && f.source) n += 1;
  if (f.updated) n += 1;
  return n;
}
function matchesUpdated(iso, updated) {
  if (!updated) return true;
  const u = String(iso || "").slice(0, 10);
  if (!u) return false;
  const today = todayVNClient();
  if (updated === "today") return u === today;
  if (updated === "7d") return u >= daysAgoVN(7);
  if (updated === "30d") return u >= daysAgoVN(30);
  return true;
}
function applyDashFilters(rows, kind) {
  const f = state.dashFilters || defaultDashFilters();
  return (rows || []).filter((r) => {
    if (kind === "khach") {
      if (f.status && r.status !== f.status) return false;
      if (f.source === "tally") { if (!isTally(r)) return false; }
      else if (f.source && r.source !== f.source) return false;
    }
    if (kind === "ca" && f.stage && r.stage !== f.stage) return false;
    if (f.dest) {
      const names = destNamesOf(r);
      if (!names.includes(f.dest)) return false;
    }
    if (f.updated && !matchesUpdated(r.updated_at || r.travel_date || r.due_date || r.planned_date, f.updated)) return false;
    return true;
  });
}
function uniqueDests(rows) {
  const set = new Set();
  (rows || []).forEach((r) => destNamesOf(r).forEach((n) => set.add(n)));
  return [...set].sort((a, b) => a.localeCompare(b, "vi"));
}
function uniqueSources(rows) {
  const set = new Set();
  (rows || []).forEach((r) => {
    if (isTally(r)) set.add("tally");
    else if (r.source) set.add(r.source);
  });
  return [...set];
}
function groupRows(rows, by) {
  const map = new Map();
  (rows || []).forEach((r) => {
    let label = "Khác";
    if (by === "parent") label = r.full_name || r.customer_name || "Chưa có ba mẹ";
    else if (by === "dest") {
      const names = destNamesOf(r);
      label = names[0] || "Chưa có nước đến";
    }
    if (!map.has(label)) map.set(label, []);
    map.get(label).push(r);
  });
  const keys = [...map.keys()].sort((a, b) => {
    if (String(a).startsWith("Chưa")) return 1;
    if (String(b).startsWith("Chưa")) return -1;
    return String(a).localeCompare(String(b), "vi");
  });
  return keys.map((label) => ({ label, rows: map.get(label) }));
}
function renderGroupedTables(rows, groupBy, tableHtml) {
  if (!groupBy || !rows.length) return `<div class="crm-table-wrap" style="display:block">${tableHtml(rows)}</div>`;
  return groupRows(rows, groupBy).map((g) => `
    <details class="crm-group-block" open>
      <summary>
        <span class="crm-group-title"><strong>${esc(g.label)}</strong></span>
        <span class="crm-group-sum"><span class="seg-n">${g.rows.length}</span></span>
      </summary>
      <div class="crm-table-wrap" style="display:block">${tableHtml(g.rows)}</div>
    </details>`).join("");
}
function closePop() {
  const el = $("crmPop");
  if (el) { el.hidden = true; el.innerHTML = ""; }
}
function closeAddMenu() {
  const m = document.querySelector(".crm-add-menu");
  const b = $("btnSideAdd");
  if (m) m.hidden = true;
  if (b) b.setAttribute("aria-expanded", "false");
}
function openPop(anchor, items, current, onPick) {
  closeKebab();
  closeAddMenu();
  closeDeskAdmin();
  let el = $("crmPop");
  if (!el) {
    el = document.createElement("div");
    el.id = "crmPop";
    el.className = "crm-pop";
    el.setAttribute("role", "listbox");
    document.body.appendChild(el);
  }
  el.innerHTML = items.map((it) =>
    `<button type="button" role="option" data-val="${esc(it.value)}" aria-checked="${it.value === current ? "true" : "false"}">${esc(it.label)}</button>`
  ).join("");
  el.hidden = false;
  const r = anchor.getBoundingClientRect();
  const w = Math.max(200, r.width);
  let left = r.left;
  if (left + w > window.innerWidth - 8) left = window.innerWidth - w - 8;
  if (left < 8) left = 8;
  el.style.left = `${left}px`;
  el.style.top = `${r.bottom + 6}px`;
  el.style.minWidth = `${Math.min(w, 280)}px`;
  requestAnimationFrame(() => {
    const box = el.getBoundingClientRect();
    if (box.bottom > window.innerHeight - 8) {
      el.style.top = `${Math.max(8, r.top - box.height - 6)}px`;
    }
  });
  el.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      closePop();
      onPick(btn.dataset.val);
    });
  });
}
function dashFilterOpts(kind, allRows, key) {
  if (key === "status") return [
    { value: "", label: "Tất cả" },
    { value: "lead", label: L.custStatus.lead },
    { value: "active", label: L.custStatus.active },
    { value: "inactive", label: L.custStatus.inactive },
    { value: "lost", label: L.custStatus.lost },
  ];
  if (key === "stage") return [{ value: "", label: "Tất cả" }].concat(Object.keys(L.stage || {}).map((k) => ({ value: k, label: L.stage[k] })));
  if (key === "dest") return [{ value: "", label: "Tất cả" }].concat(uniqueDests(allRows).map((n) => ({ value: n, label: n })));
  if (key === "source") return [{ value: "", label: "Tất cả" }].concat(uniqueSources(allRows).map((s) => ({ value: s, label: s === "tally" ? "Tally" : (L.source[s] || s) })));
  if (key === "updated") return [
    { value: "", label: "Tất cả" },
    { value: "today", label: "Hôm nay" },
    { value: "7d", label: "7 ngày qua" },
    { value: "30d", label: "30 ngày qua" },
  ];
  return [];
}
function dashFilterBar(kind, allRows) {
  ensureDashFilters();
  const f = state.dashFilters;
  const count = dashFilterCount(kind);
  const labelOf = (opts, val) => ((opts.find((o) => o.value === val) || {}).label || "Tất cả");
  const chips = [];
  if (kind === "khach") {
    const opts = dashFilterOpts(kind, allRows, "status");
    chips.push(["status", "Trạng thái", labelOf(opts, f.status), f.status !== "active"]);
  } else if (kind === "ca") {
    const opts = dashFilterOpts(kind, allRows, "stage");
    chips.push(["stage", "Trạng thái", f.stage ? labelOf(opts, f.stage) : "Tất cả", Boolean(f.stage)]);
  }
  chips.push(["dest", "Nước đến", f.dest || "Tất cả", Boolean(f.dest)]);
  if (kind === "khach") chips.push(["source", "Nguồn", f.source ? labelOf(dashFilterOpts(kind, allRows, "source"), f.source) : "Tất cả", Boolean(f.source)]);
  chips.push(["updated", "Ngày cập nhật", f.updated ? labelOf(dashFilterOpts(kind, allRows, "updated"), f.updated) : "Tất cả", Boolean(f.updated)]);
  const chipHtml = chips.map(([key, name, val, on]) =>
    `<button type="button" class="crm-filter-chip ${on ? "active" : ""}" data-fk="${key}" aria-haspopup="listbox" aria-expanded="false" aria-label="Lọc theo ${name}, đang chọn ${val}">${ico("filter", 14)} ${esc(name)}: ${esc(val)}</button>`
  ).join("");
  return `<div class="crm-filters" role="toolbar" aria-label="Lọc bảng">${chipHtml}
    ${count ? `<span class="crm-filter-count" aria-label="${count} bộ lọc đang bật">${count} lọc</span><button type="button" class="ghost crm-filter-clear" id="dashFilterClear">Xóa lọc</button>` : ""}
    <label class="crm-groupby"><span>Gom theo</span>
      <select id="dashGroup" aria-label="Gom hàng theo">
        <option value="" ${!state.dashGroup ? "selected" : ""}>Không gom</option>
        <option value="parent" ${state.dashGroup === "parent" ? "selected" : ""}>Ba mẹ</option>
        <option value="dest" ${state.dashGroup === "dest" ? "selected" : ""}>Nước đến</option>
      </select>
    </label>
  </div>`;
}
function bindDashFilters(el, kind, allRows) {
  el.querySelectorAll(".crm-filter-chip").forEach((b) => {
    b.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const key = b.dataset.fk;
      ensureDashFilters();
      b.setAttribute("aria-expanded", "true");
      openPop(b, dashFilterOpts(kind, allRows, key), state.dashFilters[key] || "", (val) => {
        state.dashFilters[key] = val;
        renderDashboardV17().catch(showError);
      });
    });
  });
  if ($("dashFilterClear")) {
    $("dashFilterClear").addEventListener("click", () => {
      state.dashFilters = defaultDashFilters();
      renderDashboardV17().catch(showError);
    });
  }
  if ($("dashGroup")) {
    $("dashGroup").addEventListener("change", () => {
      state.dashGroup = $("dashGroup").value;
      renderDashboardV17().catch(showError);
    });
  }
}


async function renderDocsV17() {
  clearHeadTools();
  const el = $("view-docs");
  const res = await api("/api/docs/inbox");
  const data = res.data || {};
  const items = data.items || [];
  const custody = data.custody || [];
  const today = data.today || todayVNClient();
  const canEdit = can("checklist.edit");
  if (!state.docsOpen) state.docsOpen = {};

  const groups = [];
  const map = new Map();
  items.forEach((it) => {
    const key = `${it.case_id || ""}::${it.pet_name || ""}`;
    if (!map.has(key)) {
      const g = {
        key,
        pet_name: it.pet_name || "Chưa có bé",
        customer_name: it.customer_name || "",
        case_id: it.case_id,
        case_number: it.case_number,
        destination_name: it.destination_name,
        items: [],
      };
      map.set(key, g);
      groups.push(g);
    }
    map.get(key).items.push(it);
  });
  groups.sort((a, b) => {
    const over = (g) => g.items.some((it) => it.due_bucket === "qua_han" || (it.due_date && it.due_date < today));
    const ao = over(a);
    const bo = over(b);
    if (ao !== bo) return ao ? -1 : 1;
    return String(a.pet_name).localeCompare(String(b.pet_name), "vi");
  });

  const itemStatus = (it) => {
    const missing = it.status === "missing";
    const overdue = it.due_bucket === "qua_han" || (it.due_date && it.due_date < today);
    const stCls = overdue ? "due-over" : (missing ? "st-warn" : "st-info");
    const stIco = overdue ? ico("alert", 12) : (missing ? ico("x", 12) : ico("clock", 12));
    const st = missing ? "Thiếu" : "Đã nhận";
    return { missing, overdue, stCls, stIco, st };
  };
  const itemCard = (it) => {
    const s = itemStatus(it);
    const due = it.due_date ? d(it.due_date) : "Chưa có hạn";
    const hold = custodyText(it);
    return `<article class="crm-card" data-case="${esc(it.case_id)}" data-item="${esc(it.id)}">
      ${avatarHtml(it.pet_name)}
      <div class="crm-card-main">
        <strong class="crm-name">${ico("file", 13)} ${esc(it.label)}</strong>
        <div class="crm-pills">${destPill(it.destination_name)}<span class="crm-pill ${s.stCls}">${s.stIco} ${esc(s.st)}</span>
          ${it.customer_provides ? `<span class="crm-pill">${ico("user", 12)} Ba mẹ gửi</span>` : ""}</div>
        <span class="crm-due ${dueClass(it.due_date, today)}">${ico(dueClass(it.due_date, today) === "over" ? "alert" : "clock", 12)} ${esc(due)}${hold && hold !== L.custody.unknown ? ` · ${ico("hand", 12)} ${esc(hold)}` : ""}</span>
      </div>
      ${canEdit ? `<button type="button" class="secondary small" data-tick="${esc(it.case_id)}" data-item="${esc(it.id)}" data-st="${esc(it.status)}">${it.status === "missing" ? ico("clock", 13) + " Đã nhận" : ico("check", 13) + " Đã kiểm tra"}</button>` : ""}
    </article>`;
  };
  const itemRow = (it) => {
    const s = itemStatus(it);
    return `<tr class="clickable" data-case="${esc(it.case_id)}">
      <td><strong>${esc(it.label)}</strong></td>
      <td>${destPill(it.destination_name) || "—"}</td>
      <td class="${s.overdue ? "overdue" : ""}">${it.due_date ? d(it.due_date) : "—"}</td>
      <td><span class="crm-pill ${s.stCls}">${s.stIco} ${esc(s.st)}</span></td>
      <td class="small">${ico("hand", 12)} ${esc(custodyText(it))}</td>
    </tr>`;
  };

  const blocks = groups.map((g) => {
    const y = g.items.length;
    const x = g.items.filter((it) => it.status !== "missing").length;
    const hasOverdue = g.items.some((it) => it.due_bucket === "qua_han" || (it.due_date && it.due_date < today));
    const remembered = Object.prototype.hasOwnProperty.call(state.docsOpen, g.key) ? state.docsOpen[g.key] : null;
    const open = remembered != null ? remembered : hasOverdue;
    return `<details class="crm-group-block" data-gkey="${esc(g.key)}" ${open ? "open" : ""}>
      <summary>
        <span class="crm-group-title">
          <strong>${esc(g.pet_name)}</strong>
          <span class="crm-sub">${esc(g.customer_name)}${g.case_number ? ` · ${esc(g.case_number)}` : ""}</span>
        </span>
        <span class="crm-group-sum">
          ${hasOverdue ? `<span class="crm-pill due-over">${ico("alert", 12)} Quá hạn</span>` : ""}
          <span>Đã nhận ${x}/${y}</span>
        </span>
      </summary>
      <div class="crm-cards">${g.items.map(itemCard).join("")}</div>
      <div class="crm-table-wrap"><table><thead><tr><th>Giấy tờ</th><th>Nước đến</th><th>Hạn</th><th>Trạng thái</th><th>Người giữ</th></tr></thead><tbody>${g.items.map(itemRow).join("")}</tbody></table></div>
    </details>`;
  }).join("");

  const custCards = custody.map((it) => `<article class="crm-card" data-case="${esc(it.case_id)}">
    ${avatarHtml(it.pet_name)}
    <div class="crm-card-main">
      <strong class="crm-name">${ico("paw", 13)} ${esc(it.pet_name)}</strong>
      <span class="crm-sub">${esc(it.customer_name)} · ${esc(it.case_number)}${it.travel_date ? ` · ${ico("plane", 12)} ${d(it.travel_date)}` : ""}</span>
      <div class="crm-pills">${destPill(it.destination_name)}<span class="crm-pill">${ico("hand", 12)} ${esc(custodyText(it))}</span></div>
    </div>
  </article>`).join("");
  const custTable = `<table><thead><tr><th>Bé</th><th>Ba mẹ</th><th>Nước đến</th><th>Ngày bay</th><th>Người giữ hồ sơ / bé</th></tr></thead><tbody>${custody.map((it) =>
    `<tr class="clickable" data-case="${esc(it.case_id)}"><td class="crm-td-pet">${esc(it.pet_name)}</td><td class="crm-td-name">${esc(it.customer_name)}<br><span class="small muted" style="font-weight:650">${esc(it.case_number || "")}</span></td><td>${destPill(it.destination_name) || "—"}</td><td>${it.travel_date ? d(it.travel_date) : "—"}</td><td>${esc(custodyText(it))}</td></tr>`).join("")}</tbody></table>`;
  el.innerHTML = `
    <div class="crm-page-head"><h2>${ico("file", 20)} Giấy tờ</h2><p>Giấy tờ còn thiếu hoặc đã nhận chưa kiểm tra, gom theo bé. Nhóm có mục quá hạn được mở sẵn.</p></div>
    ${blocks || emptyState("Không còn giấy tờ đang chờ.")}
    <div class="crm-group"><h3>Người giữ (${custody.length})</h3>
      <div class="crm-cards">${custCards || emptyState("Không có ca đang chạy.")}</div>
      <div class="crm-table-wrap">${custody.length ? custTable : emptyState("Không có ca đang chạy.")}</div>
    </div>`;
  el.querySelectorAll(".crm-group-block").forEach((d) => {
    d.addEventListener("toggle", () => {
      state.docsOpen[d.dataset.gkey] = d.open;
    });
  });
  el.querySelectorAll(".crm-card").forEach((c) => c.addEventListener("click", (e) => {
    if (e.target.closest("[data-tick]")) return;
    if (c.dataset.case) { state.scrollToChecklist = true; openCase(c.dataset.case).catch(showError); }
  }));
  el.querySelectorAll("[data-tick]").forEach((b) => b.addEventListener("click", async (e) => {
    e.preventDefault(); e.stopPropagation();
    const next = b.dataset.st === "missing" ? "received" : "verified";
    try {
      await patch(`/api/cases/${b.dataset.tick}/checklist/${b.dataset.item}`, { status: next });
      toast(next === "received" ? "Đã đánh dấu nhận" : "Đã kiểm tra");
      renderDocsV17().catch(showError);
    } catch (err) { toast(err.message); }
  }));
  bindRowLinks(el);
}


/* ---------- Dashboard máy tính ---------- */

function dashTaskKind(t) {
  if (t.kind === "ticket") return "Phản ánh";
  if (t.kind === "task") return "Việc";
  return "Mốc thời gian";
}
function renderDashTaskTable(rows) {
  if (!rows.length) return emptyState("Không có việc trong mục này.");
  return `<div class="crm-table-wrap"><table><thead><tr><th>Loại</th><th>Việc</th><th>Ca</th><th>Hạn</th><th>Ưu tiên</th></tr></thead><tbody>${rows.map((t) => `<tr class="clickable" ${t.case_id ? `data-case="${esc(t.case_id)}"` : ""} ${t.id && String(t.id).startsWith("tkt") ? `data-ticket="${esc(t.id)}"` : ""}>
      <td>${esc(dashTaskKind(t))}</td>
      <td><strong>${esc(t.title || t.label)}</strong></td>
      <td>${esc(t.case_number || "—")}</td>
      <td class="${t.overdue ? "overdue" : ""}">${esc(d(t.due_date || t.planned_date))}</td>
      <td>${t.priority ? `<span class="crm-pill prio-${esc(t.priority)}">${esc(L.priority[t.priority] || t.priority)}</span>` : "—"}</td>
    </tr>`).join("")}</tbody></table></div>`;
}
function renderDashTaskCards(rows) {
  if (!rows.length) return emptyState("Không có việc trong mục này.");
  return `<div class="crm-cards">${rows.map((t) => {
    const due = d(t.due_date || t.planned_date);
    return `<div class="crm-card" ${t.case_id ? `data-case="${esc(t.case_id)}"` : ""} ${t.id && String(t.id).startsWith("tkt") ? `data-ticket="${esc(t.id)}"` : ""}>
      <div class="crm-card-main">
        <strong>${esc(t.title || t.label)}</strong>
        <div class="crm-meta">${esc(dashTaskKind(t))}${t.case_number ? " · " + esc(t.case_number) : ""}</div>
        <div class="${t.overdue ? "overdue" : "crm-meta"}">${t.overdue ? "Quá hạn · " : "Hạn · "}${esc(due)}</div>
      </div>
    </div>`;
  }).join("")}</div>`;
}
function renderDashTaskList(rows) {
  return isDesk() ? renderDashTaskTable(rows) : renderDashTaskCards(rows);
}

async function renderDashboardV17() {
  clearHeadTools();
  if (!isDesk()) {
    const el = $("view-dashboard");
    const res = await api("/api/dashboard");
    const home = res.data.home || {};
    const tasks = home.tasks || [];
    const today = todayVNClient();
    const todayTasks = tasks.filter((t) => String(t.due_date || t.planned_date || "").slice(0, 10) === today);
    const overdueTasks = tasks.filter((t) => t.overdue);
    const dueC = home.due_counts || {};
    const todayN = dueC.today != null ? Number(dueC.today) : todayTasks.length;
    const overdueN = dueC.overdue != null ? Number(dueC.overdue) : overdueTasks.length;
    const cur = state.dashTab === "overdue" || state.dashTab === "today" ? state.dashTab : "";
    const list = cur === "overdue" ? overdueTasks : cur === "today" ? todayTasks : [];
    el.innerHTML = `
      <div class="crm-page-head"><h2>${ico("layout", 20)} Tổng quan</h2><p>Việc quá hạn và việc hôm nay của các ca đang mở.</p></div>
      <div class="crm-strip">
        <a class="crm-stat" href="#cases"><span class="k">${ico("folder", 14)} Danh sách ca</span><span class="v">Ca</span></a>
        <button type="button" class="crm-stat ${cur === "today" ? "active" : ""}" data-dtab="today" aria-pressed="${cur === "today" ? "true" : "false"}"><span class="k">${ico("calendar", 14)} Việc hôm nay</span><span class="v">${todayN}</span></button>
        <button type="button" class="crm-stat ${overdueN ? "overdue" : ""} ${cur === "overdue" ? "active" : ""}" data-dtab="overdue" aria-pressed="${cur === "overdue" ? "true" : "false"}"><span class="k">${ico("alert", 14)} Quá hạn</span><span class="v">${overdueN}</span></button>
      </div>
      ${cur ? renderDashTaskList(list) : ""}`;
    el.querySelectorAll("[data-dtab]").forEach((b) => b.addEventListener("click", () => {
      state.dashTab = state.dashTab === b.dataset.dtab ? "" : b.dataset.dtab;
      renderDashboardV17().catch(showError);
    }));
    bindRowLinks(el);
    return;
  }
  ensureDashFilters();
  const tab = state.dashTab || "khach";
  const q = state.dashQ || "";
  const canMoney = !isPartner() && can("costs.view");
  if (tab === "thu_chi" && !canMoney) state.dashTab = "khach";
  const [dash, customers, cases] = await Promise.all([
    api("/api/dashboard"),
    api("/api/customers?sort=updated_at&dir=desc"),
    api("/api/cases?sort=travel_date&dir=asc"),
  ]);
  const x = dash.data || {};
  const today = x.today || todayVNClient();
  const week = weekEndClient(today);
  const allCustomers = customers.data || [];
  const runningCases = (cases.data || []).filter((r) => r.stage !== "complete");
  const tasks = (x.home && x.home.tasks) || [];
  const todayTasks = tasks.filter((t) => String(t.due_date || t.planned_date || "").slice(0, 10) === today);
  const overdueTasks = tasks.filter((t) => t.overdue);
  const dueC = (x.home && x.home.due_counts) || {};
  const weekTasks = tasks.filter((t) => {
    const due = String(t.due_date || t.planned_date || "").slice(0, 10);
    return due && due >= today && due <= week;
  });
  const textFilter = (rows, fields) => {
    if (!q) return rows;
    const nq = q.toLowerCase();
    return rows.filter((r) => fields.some((f) => String(r[f] || "").toLowerCase().includes(nq)));
  };
  const khachPool = textFilter(allCustomers, ["full_name", "pet_names", "phone", "destination_names", "source"]);
  const khachRows = applyDashFilters(khachPool, "khach");
  const caPool = textFilter(runningCases, ["pet_name", "customer_name", "case_number", "destination_name", "stage"]);
  const caRows = applyDashFilters(caPool, "ca");
  const tabs = [
    ["khach", "Khách đang làm", khachRows.length, "user"],
    ["ca", "Ca đang chạy", caRows.length, "folder"],
    ["today", "Việc hôm nay", dueC.today != null ? Number(dueC.today) : todayTasks.length, "calendar"],
    ["overdue", "Quá hạn", dueC.overdue != null ? Number(dueC.overdue) : overdueTasks.length, "alert"],
    ["week", "Tuần này", weekTasks.length, "clock"],
  ];
  if (canMoney) tabs.push(["thu_chi", "Thu chi", "", "coins"]);
  const el = $("view-dashboard");
  const cur = state.dashTab || "khach";
  let body = "";
  let filterBar = "";
  let actionRows = [];
  if (cur === "khach") {
    filterBar = dashFilterBar("khach", khachPool);
    body = renderGroupedTables(khachRows, state.dashGroup, (rs) => customerTable(rs));
    actionRows = khachRows;
  } else if (cur === "ca") {
    filterBar = dashFilterBar("ca", caPool);
    body = renderGroupedTables(caRows, state.dashGroup, (rs) => caseTable(rs, today));
    actionRows = caRows;
  } else if (cur === "today" || cur === "week" || cur === "overdue") {
    const src = cur === "overdue" ? overdueTasks : cur === "today" ? todayTasks : weekTasks;
    const rows = textFilter(src, ["title", "label", "case_number", "pet_name"]);
    body = renderDashTaskList(rows);
  } else if (cur === "thu_chi" && canMoney) {
    const f = x.finance || {};
    const rec = (f.this_month || f);
    if (rec && (rec.revenue_vnd != null || rec.income_vnd != null || rec.total_in != null || rec.revenue != null)) {
      body = `<div class="crm-table-wrap" style="display:block"><table><thead><tr><th>Chỉ mục</th><th>Số tiền</th></tr></thead><tbody>
        ${[["Doanh thu", rec.revenue_vnd || rec.revenue || rec.total_in], ["Chi phí", rec.cost_vnd || rec.costs || rec.total_out], ["Lãi gộp", rec.gross_profit_vnd || rec.gross || rec.profit]].map(([k, v]) =>
          v != null ? `<tr><td>${k}</td><td class="num">${typeof v === "number" ? money(v, "VND") : esc(String(v))}</td></tr>` : "").join("")}
      </tbody></table></div>
      <p style="padding:12px"><a href="#finance">Mở Thu chi đầy đủ</a></p>`;
    } else {
      body = emptyState("Xem báo cáo đầy đủ tại Thu chi.") + `<p style="padding:12px;text-align:center"><a href="#finance">Mở Thu chi</a></p>`;
    }
  }
  el.innerHTML = `
    <div class="crm-page-head"><h2>${ico("layout", 20)} Tổng quan</h2></div>
    <div class="crm-seg">${tabs.map(([k, lab, n, ic]) => `<button type="button" data-dtab="${k}" class="${cur === k ? "active" : ""} ${k === "overdue" && overdueTasks.length ? "overdue" : ""}">${ico(ic, 14)} ${esc(lab)}${n !== "" ? `<span class="seg-n">${n}</span>` : ""}</button>`).join("")}</div>
    ${toolsRow({ q, placeholder: "Lọc trong bảng", bulk: false, sort: false, filter: false })}
    ${filterBar}
    ${body}`;
  el.querySelectorAll("[data-dtab]").forEach((b) => b.addEventListener("click", () => { state.dashTab = b.dataset.dtab; renderDashboardV17().catch(showError); }));
  bindSearch($("crmQ"), (v) => { state.dashQ = v; renderDashboardV17().catch(showError); });
  if (filterBar) bindDashFilters(el, cur, cur === "khach" ? khachPool : caPool);
  bindRowLinks(el);
  bindQuickRowActions(el, actionRows);
}


function weekEndClient(today) {
  const t = new Date(`${today}T00:00:00+07:00`);
  const day = (t.getDay() + 6) % 7;
  const end = new Date(t);
  end.setDate(t.getDate() + (6 - day));
  const y = end.getFullYear();
  const m = String(end.getMonth() + 1).padStart(2, "0");
  const da = String(end.getDate()).padStart(2, "0");
  return `${y}-${m}-${da}`;
}

/* ---------- Việc / Lịch ---------- */
function workSubBar(active) {
  const viec = canSeeTickets() ? "#tickets" : "#tasks";
  return `<div class="work-sub">
    <a class="subtab ${active === "viec" ? "active" : ""}" href="${viec}">Phản ánh</a>
    <a class="subtab ${active === "lich" ? "active" : ""}" href="#calendar">Lịch</a>
  </div>`;
}

/* ---------- Quick add ---------- */
function runQuickAdd(kind) {
  if (kind === "khach") { openQuickCreate(); return; }
  if (kind === "viec") { openQuickWork(); return; }
  if (kind === "lich") { openQuickMeeting(); return; }
  /* v1.96: các mục do lớp sau cung cấp (v30 việc, v41 tải giấy tờ / ảnh, v51 ghi Zalo) gọi qua hàm toàn cục */
  if (kind === "todo") { if (typeof window.openTodoForm === "function") window.openTodoForm({}); return; }
  if (kind === "pvs") { if (typeof window.pvSharePick === "function") window.pvSharePick(); return; }
  if (kind === "log") { if (typeof window.pvOpenQuickLog === "function") window.pvOpenQuickLog(); return; }
}
/* v1.96: danh sách mục tạo nhanh (nút + điện thoại, nút Thêm thanh bên) dựng ở một chỗ, theo thứ tự thói quen.
   main = 4 việc hay làm nhất; more = ít dùng, nằm trong "Khác". Trước đây 5 lớp mã tự chèn mục, ra 7 mục lộn thứ tự. */
function quickAddItems() {
  const staffW = canWrite() && !(typeof isPartner === "function" && isPartner());
  const main = [];
  const more = [];
  if (staffW) main.push(["log", "Ghi Zalo / cuộc gọi", "message"]);
  if (staffW) main.push(["todo", "Thêm việc", "check-square"]);
  if (canWrite()) main.push(["khach", "Thêm khách", "user-plus"]);
  if (staffW) main.push(["pvs", "Tải giấy tờ / ảnh", "upload"]);
  if (canWrite() && canSeeTickets()) more.push(["viec", "Thêm phản ánh", "checklist"]);
  if (canWrite()) more.push(["lich", "Thêm lịch hẹn", "calendar"]);
  if (typeof canUpload === "function" && canUpload() && !(typeof isPartner === "function" && isPartner())) more.push(["file", "Tải tệp cho khách / bé", "upload"]);
  return { main, more };
}
function openQuickSheet() {
  closeKebab();
  let sheet = $("crmSheet");
  if (!sheet) {
    sheet = document.createElement("div");
    sheet.id = "crmSheet";
    sheet.className = "crm-sheet";
    document.body.appendChild(sheet);
  }
  const { main, more } = quickAddItems();
  const item = ([k, l, ic]) => `<button type="button" class="sheet-item" data-qa="${k}">${ico(ic, 16)} ${esc(l)}</button>`;
  sheet.innerHTML = `<div class="pv-sheet-head"><strong style="color:var(--heading)">${ico("plus", 16)} Tạo nhanh</strong><button type="button" class="ghost pv-x" id="sheetClose" aria-label="Đóng" title="Đóng">${ico("x", 20)}</button></div>${main.map(item).join("")}${more.length ? `<details class="sheet-more"><summary class="sheet-item">${ico("chevron-right", 16)} Khác</summary>${more.map(item).join("")}</details>` : ""}`;
  sheet.hidden = false;
  sheet.querySelectorAll("[data-qa]").forEach((b) => b.addEventListener("click", () => { sheet.remove(); runQuickAdd(b.dataset.qa); }));
  $("sheetClose").addEventListener("click", () => sheet.remove());
}
async function openQuickWork() {
  if (!canSeeTickets() || !can("tickets.edit") && !can("tickets.edit_payment")) {
    toast("Tài khoản này không tạo phản ánh");
    return;
  }
  const cases = (await api("/api/cases?sort=updated_at&dir=desc&picker=1").catch(() => ({ data: [] }))).data || [];
  const opts = cases.slice(0, 80).map((r) => `<option value="${esc(r.id)}">${esc(r.case_number)} · ${esc(r.pet_name)} · ${esc(r.customer_name)}</option>`).join("");
  openModal("Thêm phản ánh", `
    <form id="fQWork" class="form-grid">
      <label class="full">Ca *<select name="case_id" required><option value="">Chọn ca</option>${opts}</select></label>
      <label class="full">Tiêu đề *<input name="title" required /></label>
      <label>Loại<select name="ticket_type">${opt(L.ticketType, "other")}</select></label>
      <label>Ưu tiên<select name="priority">${opt(L.priority, "normal")}</select></label>
      <label>Hạn<input type="date" name="due_date" /></label>
      <div class="full row-actions"><button class="primary" type="submit">Tạo việc</button></div>
    </form>`);
  $("fQWork").addEventListener("submit", async (e) => {
    e.preventDefault();
    const b = Object.fromEntries(new FormData(e.target));
    Object.keys(b).forEach((k) => { if (b[k] === "") delete b[k]; });
    try {
      const r = await post("/api/tickets", b);
      closeModal();
      toast(`Đã tạo phản ánh ${r.data.ticket_number}`);
      location.hash = "#tickets";
    } catch (err) { modalError(err); }
  });
}
async function openQuickMeeting(presetDate) {
  const cases = (await api("/api/cases?sort=updated_at&dir=desc&picker=1").catch(() => ({ data: [] }))).data || [];
  const opts = cases.slice(0, 80).map((r) => `<option value="${esc(r.id)}">${esc(r.case_number)} · ${esc(r.pet_name)} · ${esc(r.customer_name)}</option>`).join("");
  const today = todayVNClient();
  const day = (typeof PvAccLogic !== "undefined" && PvAccLogic.isIsoDate(presetDate)) ? presetDate : today;
  openModal("Thêm lịch hẹn", `
    <form id="fQMeet" class="form-grid">
      <label class="full">Ca *<select name="case_id" required><option value="">Chọn ca</option>${opts}</select></label>
      <label class="full">Nội dung *<input name="label" required placeholder="Ví dụ: gặp ba mẹ chốt ca" /></label>
      <label>Ngày *<input type="date" name="planned_date" required value="${esc(day)}" /></label>
      <div class="full row-actions"><button class="primary" type="submit">Lưu lịch hẹn</button></div>
    </form>`);
  $("fQMeet").addEventListener("submit", async (e) => {
    e.preventDefault();
    const b = Object.fromEntries(new FormData(e.target));
    try {
      await post(`/api/cases/${b.case_id}/milestones`, { milestone_key: "custom", label: b.label, planned_date: b.planned_date });
      closeModal();
      toast("Đã thêm lịch hẹn");
      location.hash = "#calendar";
    } catch (err) { modalError(err); }
  });
}

/* ---------- Nav / shell ---------- */

/** Mục quản trị trên thanh bên máy tính: cùng quyền với tab trong trang Quản trị / menu Thêm trên điện thoại. */
function deskAdminItems() {
  const tabs = (typeof ADMIN_TABS !== "undefined" && Array.isArray(ADMIN_TABS)) ? ADMIN_TABS : [];
  return tabs.filter((row) => {
    try { return typeof row[2] === "function" ? row[2]() : false; } catch { return false; }
  });
}
const DESK_ADMIN_ICO = {
  perms: "settings", users: "user", signup: "user-plus", fx: "coins", tally: "file",
  rules: "file", checklist: "checklist", doctpl: "checklist", airports: "plane",
  templates: "file", autoassign: "user-plus", reminders: "bell", surveys: "file", backups: "inbox", activity: "clock", tools: "settings", datacheck: "alert",
};

let deskAdminOpen = false;
function closeDeskAdmin() {
  deskAdminOpen = false;
  const btn = $("btnSideAdmin");
  const menu = $("sideAdminMenu");
  const wrap = document.querySelector(".side-admin");
  if (wrap) wrap.classList.remove("open");
  if (menu) menu.hidden = true;
  if (btn) btn.setAttribute("aria-expanded", "false");
}
function toggleDeskAdmin(e) {
  if (e) e.stopPropagation();
  const willOpen = !deskAdminOpen;
  closePop();
  closeKebab();
  closeAddMenu();
  deskAdminOpen = willOpen;
  const btn = $("btnSideAdmin");
  const menu = $("sideAdminMenu");
  const wrap = document.querySelector(".side-admin");
  if (wrap) wrap.classList.toggle("open", deskAdminOpen);
  if (menu) menu.hidden = !deskAdminOpen;
  if (btn) btn.setAttribute("aria-expanded", deskAdminOpen ? "true" : "false");
}

function buildSidebar() {
  let el = $("deskSidebar");
  if (!el) {
    el = document.createElement("aside");
    el.id = "deskSidebar";
    el.className = "desk-sidebar";
    el.setAttribute("aria-label", "Mục máy tính");
    document.body.insertBefore(el, document.body.firstChild);
  }
  document.body.classList.toggle("crm-sidebar-collapsed", isSidebarCollapsed());
  const collapsed = isSidebarCollapsed();
  const canMoney = !isPartner() && can("costs.view");
  const viec = canSeeTickets() ? "tickets" : "tasks";
  const link = (href, view, icon, label) =>
    `<a href="#${href}" data-view="${view}" title="${esc(label)}" aria-label="${esc(label)}">${ico(icon, 16)} <span class="side-label">${esc(label)}</span></a>`;
  el.classList.remove("pv-side-skel");
  el.innerHTML = `
    <div class="side-brand">
      <strong><span class="side-mark" aria-hidden="true">P</span><span class="side-label">Petvisa CRM</span></strong>
      <span class="side-tagline">Ca, khách, giấy tờ</span>
      <button type="button" class="crm-side-toggle" id="btnSideCollapse" aria-pressed="${collapsed ? "true" : "false"}" aria-label="${collapsed ? "Mở rộng menu" : "Thu gọn menu"}" title="${collapsed ? "Mở rộng menu" : "Thu gọn menu"}">${ico(collapsed ? "chevron-right" : "chevron-left", 18)}</button>
    </div>
    ${canWrite() ? `<div class="crm-add-wrap">
      <button type="button" class="primary crm-add-btn" id="btnSideAdd" aria-haspopup="menu" aria-expanded="false" aria-label="Thêm">${ico("plus", 16)} <span class="side-label">Thêm</span></button>
      <div class="crm-add-menu" role="menu" hidden>
        ${(() => {
          const { main, more } = quickAddItems();
          const item = ([k, l, ic]) => `<button type="button" role="menuitem" data-qa="${k}">${ico(ic, 15)} ${esc(l)}</button>`;
          return main.map(item).join("") + (more.length ? `<p class="crm-add-sep" role="presentation">Khác</p>` + more.map(item).join("") : "");
        })()}
      </div>
    </div>` : ""}
    <div class="side-main">
    <div class="side-group">
      ${isPartner() ? link("dashboard", "dashboard", "layout", "Tổng quan") : link("today", "today", "sun", "Hôm nay")}
      ${!isPartner() ? (() => {
        /* v1.94: "Việc của tôi" (trùng Hôm nay · Của tôi) thay bằng Chat; link #mywork cũ vẫn vào được */
        const n = typeof window.pvChatUnread === "function" ? window.pvChatUnread() : 0;
        return `<button type="button" class="side-link" data-chat-nav title="Chat nội bộ" aria-label="Chat nội bộ">${ico("message", 16)} <span class="side-label">Chat</span><span class="tab-badge pv-chat-badge" aria-hidden="true">${n ? (n > 99 ? "99+" : n) : ""}</span></button>`;
      })() : ""}
      ${link("notifications", "notifications", "bell", "Thông báo")}
    </div>
    <div class="side-group"><h3>Dữ liệu</h3>
      ${link("customers", "customers", "user", "Khách")}
      ${link("cases", "cases", "folder", "Ca")}
    </div>
    ${!isPartner() || canMoney ? `<div class="side-group"><h3>Dữ liệu khác</h3>
      ${!isPartner() ? link("pets", "pets", "paw", "Bé") : ""}
      ${!isPartner() ? link("files", "files", "folder", "Kho tệp") : ""}
      ${!isPartner() ? link("partners", "partners", "hand", "Đối tác") : ""}
      ${canMoney ? link("finance", "finance", "coins", "Thu chi") : ""}
    </div>` : ""}
    <div class="side-group"><h3>Việc</h3>
      ${link("calendar", "calendar", "calendar", "Lịch")}
      ${link(viec, viec, "checklist", "Phản ánh")}
      ${link("docs", "docs", "file", "Giấy tờ")}
    </div>
    </div>
    ${(() => {
      const items = deskAdminItems();
      if (!items.length) return "";
      const links = items.map(([k, l]) => {
        const ic = DESK_ADMIN_ICO[k] || "settings";
        return `<a href="#admin" role="menuitem" data-view="admin" data-atab="${esc(k)}" title="${esc(l)}" aria-label="${esc(l)}">${ico(ic, 16)} <span class="side-label">${esc(l)}</span></a>`;
      }).join("");
      const open = typeof deskAdminOpen !== "undefined" && deskAdminOpen;
      return `<div class="side-admin${open ? " open" : ""}">
      <button type="button" class="side-admin-btn" id="btnSideAdmin" aria-haspopup="menu" aria-expanded="${open ? "true" : "false"}" aria-controls="sideAdminMenu" title="Quản trị" aria-label="Quản trị">${ico("settings", 16)} <span class="side-label">Quản trị</span></button>
      <div class="side-admin-menu" id="sideAdminMenu" role="menu" ${open ? "" : "hidden"}>${links}</div>
    </div>`;
    })()}`;
  if ($("btnSideCollapse")) {
    $("btnSideCollapse").addEventListener("click", () => {
      setSidebarCollapsed(!isSidebarCollapsed());
      buildSidebar();
      if (typeof syncV17Nav === "function") syncV17Nav();
    });
  }
  if ($("btnSideAdd")) {
    $("btnSideAdd").addEventListener("click", (e) => {
      e.stopPropagation();
      const menu = el.querySelector(".crm-add-menu");
      const willOpen = menu.hidden;
      closePop();
      closeKebab();
      closeDeskAdmin();
      menu.hidden = !willOpen;
      $("btnSideAdd").setAttribute("aria-expanded", willOpen ? "true" : "false");
    });
  }
  el.querySelectorAll("[data-qa]").forEach((b) => b.addEventListener("click", () => { closeAddMenu(); runQuickAdd(b.dataset.qa); }));
  if ($("btnSideAdmin")) {
    $("btnSideAdmin").addEventListener("click", (e) => toggleDeskAdmin(e));
  }
  el.querySelectorAll("[data-atab]").forEach((a) => a.addEventListener("click", (e) => {
    state.adminTab = a.dataset.atab;
    closeDeskAdmin();
    if (state.view === "admin" || (location.hash || "").slice(1) === "admin" || (location.hash || "").slice(1) === "doctpl") {
      e.preventDefault();
      if (location.hash !== "#admin") location.hash = "#admin";
      if (typeof renderAdmin === "function") renderAdmin().catch(showError);
    }
  }));
}


function syncV17Nav() {
  const v = (typeof hashView === "function" ? hashView() : (location.hash || "").slice(1).split("?")[0]) || defaultView();
  document.querySelectorAll("#bottomNav a, #tabs a, #deskSidebar a").forEach((a) => {
    const dv = a.dataset.view;
    let on = dv === v;
    if (a.dataset.atab) {
      on = (v === "admin" || v === "doctpl") && (state.adminTab === a.dataset.atab || (v === "doctpl" && a.dataset.atab === "doctpl"));
    } else if (dv === "admin") {
      on = v === "admin" || v === "doctpl";
    }
    if (a.getAttribute("href") === "#calendar") on = v === "calendar";
    if ((dv === "tickets" || dv === "tasks") && (v === "tickets" || v === "tasks")) on = true;
    if (a.closest && a.closest("#bottomNav")) {
      on = dv === v;
    }
    const fromWork = /(?:\?|&)from=work(?:&|$)/.test(location.hash || "") && v === "today";
    if (fromWork && document.querySelector('#bottomNav a[data-view="mywork"], #deskSidebar a[data-view="mywork"]')) on = dv === "mywork";
    a.classList.toggle("active", Boolean(on));
  });
  const primary = ["today", "cases", "customers", "mywork"];
  document.querySelectorAll("#btnMore, #btnMoreBottom").forEach((b) => {
    if (!b) return;
    const more = !primary.includes(v);
    b.classList.toggle("active", more && !(isDesk() && v === "dashboard"));
    if (isDesk()) b.classList.toggle("active", false);
  });
}
function patchMoreItems() {
  /* MORE_ITEMS is declared in v16.js (grouped, Lịch in Thêm, no Thông báo). */
}

function hookOpenCaseChecklist() {
  if (window.openCase && !window.openCase._v17ui) {
    const orig = window.openCase;
    window.openCase = async function (id) {
      const r = await orig.apply(this, arguments);
      const body = $("drawerBody");
      if (body) {
        const h = [...body.querySelectorAll("h3")].find((n) => /Checklist giấy tờ/.test(n.textContent || ""));
        if (h) h.id = "caseChecklist";
        const noteBtn = body.querySelector("#btnAddCaseNote");
        if (!noteBtn && canWrite()) {
          const bar = document.createElement("div");
          bar.className = "row-actions";
          bar.innerHTML = `<button type="button" class="secondary small" id="btnAddCaseNote">Thêm ghi chú</button>`;
          body.insertBefore(bar, body.firstChild);
          $("btnAddCaseNote").addEventListener("click", async () => {
            try {
              const cur = await api(`/api/cases/${id}`);
              openAddCaseNote(cur.data);
            } catch (err) { toast(err.message); }
          });
        }
        if (state.scrollToChecklist && h) {
          state.scrollToChecklist = false;
          h.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      }
      return r;
    };
    window.openCase._v17ui = true;
  }
}

function hookWorkViews() {
  const wrap = (name, fn, which) => {
    const orig = window[name];
    if (typeof orig !== "function") return;
    window[name] = async function () {
      await orig.apply(this, arguments);
      const el = which === "lich" ? $("view-calendar") : (canSeeTickets() ? $("view-tickets") : $("view-tasks"));
      if (el && !el.querySelector(".work-sub")) {
        el.insertAdjacentHTML("afterbegin", workSubBar(which));
      }
    };
  };
  wrap("renderTickets", null, "viec");
  wrap("renderTasksV16", null, "viec");
  wrap("renderCalendar", null, "lich");
}


function decorateFormIcons(root) {
  if (!root) return;
  const map = [
    [/ba mẹ|họ tên|Tên ba/i, "user"],
    [/điện thoại|SĐT|phone/i, "phone"],
    [/Tên bé|^bé |Loài/i, "paw"],
    [/Nước đến|điểm đến|destination/i, "globe"],
    [/Ngày|Hạn|lịch hẹn|planned/i, "calendar"],
    [/Lý do mất|ghi chú|Nội dung|Tiêu đề/i, "note"],
  ];
  root.querySelectorAll("label").forEach((lab) => {
    if (lab.querySelector(".crm-ico")) return;
    const t = (lab.childNodes[0] && lab.childNodes[0].textContent) || lab.textContent || "";
    const hit = map.find(([re]) => re.test(t));
    if (hit) lab.insertAdjacentHTML("afterbegin", ico(hit[1], 14) + " ");
  });
}
function hookFormIcons() {
  if (typeof openQuickCreate === "function" && !openQuickCreate._v17ico) {
    const orig = openQuickCreate;
    openQuickCreate = function () {
      const r = orig.apply(this, arguments);
      setTimeout(() => decorateFormIcons($("modal")), 0);
      return r;
    };
    openQuickCreate._v17ico = true;
  }
  if (typeof openModal === "function" && !openModal._v17ico) {
    const orig = openModal;
    openModal = function () {
      const r = orig.apply(this, arguments);
      setTimeout(() => decorateFormIcons($("modal")), 0);
      return r;
    };
    openModal._v17ico = true;
  }
}
function decorateBell() {
  const bell = $("btnBell");
  if (bell && !bell.querySelector(".crm-ico")) {
    bell.insertAdjacentHTML("afterbegin", ico("bell", 18));
  }
}

function initV17Ui() {
  document.body.classList.add("crm-ui");
  patchMoreItems();
  hookFormIcons();
  decorateBell();
  VIEWS.customers = () => renderCustomersV17();
  VIEWS.cases = () => renderCasesV17();
  VIEWS.docs = () => renderDocsV17();
  VIEWS.dashboard = () => renderDashboardV17();
  hookOpenCaseChecklist();
  hookWorkViews();
  try { buildSidebar(); } catch { /* meta chưa sẵn */ }
  const fab = $("crmFab");
  if (fab) fab.addEventListener("click", () => openQuickSheet());
  document.body.classList.toggle("crm-sidebar-collapsed", isSidebarCollapsed());
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeDeskAdmin();
  });
  document.addEventListener("click", (e) => {
    const keb = $("crmKebab");
    if (keb && !keb.hidden && !e.target.closest("#crmKebab") && !e.target.closest(".crm-kebab-btn")) closeKebab();
    if (!e.target.closest(".crm-add-wrap")) closeAddMenu();
    if (!e.target.closest(".crm-pop") && !e.target.closest(".crm-filter-chip")) closePop();
    if (!e.target.closest(".side-admin")) closeDeskAdmin();
  });
  const _go = go;
  if (!_go._v17ui) {
    const wrapped = function () {
      const raw = (location.hash || "").slice(1);
      const qi = raw.indexOf("?");
      let v = (qi >= 0 ? raw.slice(0, qi) : raw);
      if (v === "mywork") {
        try { localStorage.setItem("petvisa-today-scope", "me"); } catch (_) {}
        history.replaceState(null, "", "#today?scope=me&from=work");
        v = "today";
      }
      if (!v) {
        v = defaultView();
        history.replaceState(null, "", "#" + v);
      } else if (qi >= 0 && typeof go._rawHash !== "undefined") {
        /* giữ nguyên hash đầy đủ, go() chỉ lấy phần view */
      }
      const r = _go.apply(this, arguments);
      try {
        const qs = qi >= 0 ? new URLSearchParams(raw.slice(qi + 1)) : null;
        const openId = qs && qs.get("open");
        const ticketId = qs && qs.get("ticket");
        Promise.resolve(r).then(() => {
          if (ticketId && typeof openTicket === "function") return openTicket(ticketId).catch(showError);
          if (v === "customers" && openId && typeof openCustomer === "function") return openCustomer(openId).catch(showError);
          if (v === "cases" && openId && typeof openCase === "function") return openCase(openId).catch(showError);
        });
      } catch { /* */ }
      try { buildSidebar(); } catch { /* ignore */ }
      syncV17Nav();
      hookOpenCaseChecklist();
      if (state.view !== "cases") clearHeadTools();
      return r;
    };
    wrapped._v17ui = true;
    go = wrapped;
  }
  window.addEventListener("hashchange", () => { closeKebab(); closePop(); closeAddMenu(); closeDeskAdmin(); syncV17Nav(); });
  window.addEventListener("resize", () => {
    document.body.classList.toggle("is-desk", isDesk());
    syncV17Nav();
  });
  document.body.classList.toggle("is-desk", isDesk());
  syncV17Nav();
  if (state.me && state.view) {
    // boot already painted old view
    if (["customers", "cases", "dashboard"].includes(state.view) || state.view === "docs") {
      VIEWS[state.view]().catch(showError);
    }
  }
}


  window.addEventListener("load", function v17UiOnLoad() {
    VIEWS.dashboard = () => renderDashboardV17();
    VIEWS.customers = () => renderCustomersV17();
    VIEWS.cases = () => renderCasesV17();
    VIEWS.docs = () => renderDocsV17();
    hookFormIcons();
    decorateBell();
    const bootView = (typeof hashView === "function" ? hashView() : (location.hash || "").slice(1).split("?")[0]) || defaultView();
    if (bootView === "dashboard") renderDashboardV17().catch(showError);
  });

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initV17Ui);
else initV17Ui();

window.deskAdminItems = deskAdminItems;
