/* Petvisa CRM v1.9 · Màn Ca: bảng trên máy tính, thẻ trên điện thoại, bộ lọc nhanh, sắp xếp,
   thao tác nhanh (Gọi, Zalo, Mở chi tiết, Chuyển giai đoạn), giữ ngữ cảnh qua URL + localStorage. */
(function () {
  "use strict";
  const CTX_KEY = "petvisa-cases-ctx-v1";
  const LIST_CACHE_KEY = "petvisa-cases-list-v1";
  const LIST_CACHE_MS = 6 * 60 * 60 * 1000;
  const ANCHOR_KEY = "petvisa-cases-anchor-v1";
  const CTX_FIELDS = ["tab", "q", "sort", "dest", "sales", "docs", "flight", "due", "archived", "hidden", "kind", "unclaimed"];
  const DEFAULT_CTX = { tab: "tu_van", q: "", sort: "updated_at", dest: "", sales: "", docs: "", flight: "", due: "", archived: "", hidden: "", kind: "", unclaimed: "" };
  const KIND_OPTS = [["", "Tất cả"], ["export", "Ca xuất"], ["import", "Ca nhập"], ["domestic", "Bay nội địa"]];
  let archivedCount = 0;
  let hiddenCount = 0;
  const SORTS = [
    ["updated_at", "Mới cập nhật"],
    ["travel_date", "Ngày bay gần nhất"],
    ["priority", "Ưu tiên cao trước"],
  ];
  const DOCS_OPTS = [
    ["", "Tất cả"],
    ["thieu", "Còn thiếu"],
    ["qua_han", "Quá hạn nộp"],
    ["du", "Đủ giấy tờ"],
    ["chua_co", "Chưa có checklist"],
  ];
  const FLIGHT_OPTS = [
    ["", "Tất cả"],
    ["7d", "7 ngày tới"],
    ["30d", "30 ngày tới"],
    ["none", "Chưa có ngày"],
    ["past", "Đã qua"],
  ];
  const SPECIES = { dog: "Chó", cat: "Mèo", other: "Khác" };

  let lastRows = [];
  let lastDesk = null;
  let ctx = null;

  /* ---------- ngữ cảnh ---------- */
  function readCtx() {
    const out = { ...DEFAULT_CTX };
    let stored = {};
    try { stored = JSON.parse(localStorage.getItem(CTX_KEY) || "{}") || {}; } catch { stored = {}; }
    const sp = new URLSearchParams(location.search);
    const fromUrl = CTX_FIELDS.some((k) => sp.has(k));
    for (const k of CTX_FIELDS) {
      const v = fromUrl ? sp.get(k) : stored[k];
      if (v != null && v !== "") out[k] = String(v);
    }
    if (out.tab !== "all" && !WORK_TABS.some((t) => t[0] === out.tab)) out.tab = DEFAULT_CTX.tab;
    if (!fromUrl && stored.tab == null && typeof isDesk === "function" && !isDesk()) out.tab = "all";
    if (!SORTS.some((s) => s[0] === out.sort)) out.sort = DEFAULT_CTX.sort;
    return out;
  }
  function saveCtx() {
    try { localStorage.setItem(CTX_KEY, JSON.stringify(ctx)); } catch { /* bỏ qua */ }
    const sp = new URLSearchParams();
    for (const k of CTX_FIELDS) if (ctx[k] && ctx[k] !== DEFAULT_CTX[k]) sp.set(k, ctx[k]);
    if (ctx.tab !== DEFAULT_CTX.tab) sp.set("tab", ctx.tab);
    const qs = sp.toString();
    const url = `${location.pathname}${qs ? "?" + qs : ""}#cases`;
    if (location.hash === "#cases" && url !== location.pathname + location.search + location.hash) {
      history.replaceState(history.state, "", url);
    }
    // giữ tương thích biến cũ
    state.caseWorkTab = ctx.tab;
    state.caseQ = ctx.q;
    state.caseSort = ctx.sort === "priority" ? "priority" : ctx.sort;
    state.caseDir = ctx.sort === "updated_at" ? "desc" : "asc";
  }
  function activeFilterCount() {
    return ["dest", "sales", "docs", "flight", "due", "archived", "hidden", "kind", "unclaimed"].filter((k) => ctx[k]).length;
  }

  /* v1.48: dòng "Đang lọc: …" ở đầu danh sách để người dùng không quên bộ lọc đang bật (ví dụ ?sales=none). */
  function activeFilterLabels() {
    const out = [];
    const lab = (opts, v) => { const o = opts.find((x) => String(x[0]) === String(v)); return o ? o[1] : v; };
    if (ctx.kind) out.push(lab(KIND_OPTS, ctx.kind));
    if (ctx.dest) out.push("Nước đến: " + lab(destOptions(), ctx.dest));
    if (ctx.sales) out.push("Phụ trách: " + lab(salesOptions(), ctx.sales));
    if (ctx.docs) out.push("Giấy tờ: " + lab(DOCS_OPTS, ctx.docs));
    if (ctx.flight) out.push("Ngày bay: " + lab(FLIGHT_OPTS, ctx.flight));
    if (ctx.due === "today") out.push("Việc hôm nay");
    if (ctx.due === "overdue") out.push("Quá hạn");
    if (ctx.unclaimed) out.push("Chưa nhận");
    return out;
  }
  function filterNoteHtml() {
    const labs = activeFilterLabels();
    if (!labs.length) return "";
    return `<div class="pv18-filternote" role="status">${ico("filter", 15)} <span><b>Đang lọc:</b> ${labs.map(esc).join(" · ")}</span><button type="button" class="small secondary" id="pv18NoteClear">Xoá lọc</button></div>`;
  }

  /* ---------- quyền ---------- */
  function canStage() {
    if (!state.me || !canWrite()) return false;
    if (state.me.role === "admin") return true;
    return (state.me.permissions || []).some((p) => String(p).startsWith("workflow."));
  }

  /* ---------- định dạng ---------- */
  function relTime(iso) {
    if (!iso) return { text: "—", title: "" };
    const t = Date.parse(iso);
    if (Number.isNaN(t)) return { text: d(iso), title: "" };
    const diff = Math.max(0, Date.now() - t);
    const m = Math.floor(diff / 60000);
    const title = new Date(t).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
    if (m < 1) return { text: "Vừa xong", title };
    if (m < 60) return { text: `${m} phút trước`, title };
    const h = Math.floor(m / 60);
    if (h < 24) return { text: `${h} giờ trước`, title };
    const dd = Math.floor(h / 24);
    if (dd < 7) return { text: `${dd} ngày trước`, title };
    return { text: d(iso), title };
  }
  function daysBetween(a, b) {
    const pa = Date.parse(a + "T00:00:00Z");
    const pb = Date.parse(b + "T00:00:00Z");
    return Math.round((pa - pb) / 86400000);
  }
  function routeHtml(r) {
    if (typeof apRouteShort !== "function") return "";
    const t = apRouteShort(r);
    return t ? `<span class="pv-route" title="${esc(apRoute(r))}">${ico("plane", 12)} ${t}</span>` : "";
  }
    function flightInfo(r, today) {
    const t = String(r.travel_date || "").slice(0, 10);
    if (!t) return { html: `<span class="pv18-flight none" title="Chưa có ngày bay">${ico("plane", 13)} Chưa có ngày</span>`, cls: "none" };
    const n = daysBetween(t, today);
    let tail = "";
    let cls = "";
    if (n < 0) { tail = r.stage === "complete" ? "" : " · đã qua"; cls = "past"; }
    else if (n === 0) { tail = " · hôm nay"; cls = "soon"; }
    else if (n <= 7) { tail = ` · còn ${n} ngày`; cls = "soon"; }
    else if (n <= 30) { tail = ` · còn ${n} ngày`; cls = "near"; }
    return { html: `<span class="pv18-flight ${cls}">${ico("plane", 13)} ${d(t)}${tail}</span>`, cls };
  }
  function nextAction(r, today) {
    const cands = [];
    if (r.next_task_title) cands.push({ label: r.next_task_title, due: String(r.next_task_due || "").slice(0, 10), kind: "Việc" });
    if (r.next_milestone_label) cands.push({ label: r.next_milestone_label, due: String(r.next_milestone_due || "").slice(0, 10), kind: "Mốc" });
    if (!cands.length) return null;
    cands.sort((a, b) => (a.due || "9999") < (b.due || "9999") ? -1 : 1);
    const c = cands[0];
    const cls = c.due ? (c.due < today ? "over" : c.due === today ? "today" : "") : "";
    const when = c.due ? (cls === "over" ? `Quá hạn · ${d(c.due)}` : cls === "today" ? "Hôm nay" : d(c.due)) : "Chưa có hạn";
    return { ...c, cls, when };
  }
  function docsBadge(r) {
    const open = Number(r.missing_docs != null ? r.missing_docs : r.checklist_open || 0);
    const over = Number(r.overdue_docs || 0);
    if (!Number(r.checklist_total || 0)) return `<span class="pv18-docs none">Chưa có checklist</span>`;
    if (!open) return `<span class="pv18-docs ok">${ico("check-circle", 13)} Đủ</span>`;
    return `<span class="pv18-docs ${over ? "over" : "warn"}" title="Còn thiếu ${open} giấy tờ${over ? `, ${over} quá hạn` : ""}">${ico("file", 13)} ${open}${over ? ` · ${ico("alert", 12)} ${over}` : ""}</span>`;
  }
  function priorityTag(r) {
    const p = Number(r.priority_score || 0);
    if (p >= 45) return `<span class="pv18-prio high" title="Mức ưu tiên ${p}/100">Gấp</span>`;
    if (p >= 25) return `<span class="pv18-prio mid" title="Mức ưu tiên ${p}/100">Cần chú ý</span>`;
    return "";
  }
  function archPill(r) {
    if (r.hidden_at) return `<span class="pv18-pill pv18-hid">${ico("trash", 12)} Đã xoá</span>`;
    return r.archived_at ? `<span class="pv18-pill pv18-arch">${ico("inbox", 12)} Đã ẩn</span>` : "";
  }
  function stagePill(r) {
    const st = r.stage || r.current_stage;
    const color = (L.stageColor && L.stageColor[st]) || "#e8823f";
    return `<span class="pv18-stage" style="--st:${color}">${esc(L.stage[st] || st)}</span>`;
  }
  function opsPills(r) {
    const bits = [];
    if (r.case_kind === "import") bits.push(`<span class="pv-kind-pill import">Ca nhập</span>`);
    else if (r.case_kind === "domestic") bits.push(`<span class="pv-kind-pill domestic">Bay nội địa</span>`);
    if (!isPartner() && !r.primary_owner_id && !r.archived_at) {
      bits.push(`<span class="pv-claim-pill">Chưa nhận</span>`);
    }
    if (!isPartner() && !r.primary_source && (r.stage || r.current_stage) !== "complete" && !Number(r.is_cancelled || 0)) {
      bits.push(`<span class="pv-hh-miss">Thiếu nguồn HH</span>`);
    }
    return bits.length ? `<div class="pv18-mt pv-ops-pills">${bits.join("")}</div>` : "";
  }
  function petLine(r) {
    const sp = SPECIES[r.pet_species] || "";
    /* v1.50: loài hiện bằng icon (🐶 / 🐱), chữ nằm trong tooltip */
    return `${esc(r.pet_name || "Bé")}${sp ? ` ${typeof pvSpeciesIcon === "function" ? pvSpeciesIcon(r.pet_species) : `<span class="pv18-species">${esc(sp)}</span>`}` : ""}`;
  }

  /* v1.47: tên bước tiếp theo, ví dụ "Gửi báo giá", "Nhận cọc", "Đặt vé", "Đã bay". */
  function nextStageText(r) {
    const cur = r.stage || r.current_stage;
    const fwd = suggestStages(cur)[0];
    return (typeof window.pvNextStageLabel === "function" && window.pvNextStageLabel(cur)) || (L.stage[fwd] || fwd || "Giai đoạn");
  }
  function goNextStage(r) {
    const fwd = suggestStages(r.stage || r.current_stage)[0];
    if (!fwd) { openStageQuick(r); return; }
    if (!canStage()) { toast("Tài khoản này không được chuyển giai đoạn hồ sơ"); return; }
    transitionWithGate(r.id, fwd, undefined, () => {});
  }

  /* v1.48: gắn dữ liệu để bấm Gọi / Zalo xong quay lại app thì mời ghi chú nhanh (v34-call). */
  function contactAttrs(r, kind) {
    const info = { customer_id: r.customer_id, customer_name: r.customer_name, case_id: r.id, case_number: r.case_number, phone: r.customer_phone };
    const fn = kind === "zalo" ? window.pvZaloAttrs : window.pvCallAttrs;
    return typeof fn === "function" ? fn(info) : "";
  }
  /* ---------- thao tác nhanh ---------- */
  function quickActions(r, mode) {
    const tel = telHref(r.customer_phone);
    const z = zaloHref(r.customer_phone, r.customer_zalo_id);
    const who = esc(r.pet_name || r.customer_name || "");
    const lab = mode === "card";
    const stageOk = canStage() && r.stage !== "complete" && !Number(r.is_cancelled || 0) && suggestStages(r.stage).length;
    const btn = (inner, label, attrs, off) => off
      ? `<span class="pv18-act is-off" aria-hidden="true">${inner}${lab ? `<span>${label}</span>` : ""}</span>`
      : `${attrs.replace("%L", `aria-label="${label} ${who}" title="${label}"`)}${inner}${lab ? `<span>${label}</span>` : ""}`;
    const parts = [
      btn(ico("phone", 17), "Gọi", `<a class="pv18-act" href="${esc(tel)}" data-direct ${contactAttrs(r, "call")} %L>`, !tel) + (tel ? "</a>" : ""),
      btn(ico("message", 17), "Zalo", `<a class="pv18-act" href="${esc(z)}" target="_blank" rel="noopener" data-direct ${contactAttrs(r, "zalo")} %L>`, !z) + (z ? "</a>" : ""),
      btn(ico("folder", 17), "Chi tiết", `<button type="button" class="pv18-act" data-act="open" data-id="${esc(r.id)}" %L>`, false) + "</button>",
    ];
    if (typeof pvCanClaimCase === "function" && pvCanClaimCase(r)) {
      parts.push(btn(ico("user", 17), "Nhận ca", `<button type="button" class="pv18-act claim" data-act="claim" data-id="${esc(r.id)}" %L>`, false) + "</button>");
    }
    if (canStage()) {
      /* v1.47: nút ghi tên bước tiếp theo; danh sách đủ các bước vẫn ở menu "..." (Chuyển giai đoạn). */
      const nx = stageOk ? nextStageText(r) : "Giai đoạn";
      parts.push(btn(ico("arrow", 17), nx, `<button type="button" class="pv18-act stage" data-act="stagenext" data-id="${esc(r.id)}" %L>`, !stageOk) + (stageOk ? "</button>" : ""));
    }
    if (r.can_hide) {
      parts.push(btn(ico("trash", 17), "Xoá", `<button type="button" class="pv18-act danger" data-act="hide" data-id="${esc(r.id)}" %L>`, false) + "</button>");
    } else if (r.can_restore) {
      parts.push(btn(ico("inbox", 17), "Khôi phục", `<button type="button" class="pv18-act" data-act="unhide" data-id="${esc(r.id)}" %L>`, false) + "</button>");
    }
    if (!lab) parts.push(`<button type="button" class="pv18-act pv18-act-more crm-kebab-btn" data-act="more" data-id="${esc(r.id)}" aria-label="Thao tác khác ${who}" title="Ghi chú, checklist" aria-haspopup="menu">...</button>`);
    return `<div class="pv18-acts ${lab ? "labeled" : ""}">${parts.join("")}</div>`;
  }

  /* v1.17: dòng phụ trách; chưa giao thì hiện rõ. */
  function ptLine(r, mode) {
    if (isPartner()) return "";
    if (r.primary_owner_name) {
      const t = `<span class="pv18-owner-pt" title="Phụ trách chính">${ico("user", 12)} ${esc(r.primary_owner_name)}</span>`;
      return mode === "row" ? `<span class="pv18-sub">${t}</span>` : ` · ${t}`;
    }
    return mode === "row" ? `<span class="pv18-sub pva-none-sub">Chưa nhận</span>` : ` · <span class="pva-none-sub">Chưa nhận</span>`;
  }
  const canBulkAssign = () => typeof pvCanAssignAny === "function" && pvCanAssignAny();

  function ownerGroupClass(rows, i) {
    const cid = rows[i] && rows[i].customer_id;
    if (!cid) return "";
    const prev = i > 0 && rows[i - 1].customer_id === cid;
    const next = i < rows.length - 1 && rows[i + 1].customer_id === cid;
    if (!prev && !next) return "";
    if (!prev) return " is-owner-start";
    if (!next) return " is-owner-end";
    return " is-owner-mid";
  }

  /* ---------- bảng / thẻ ---------- */
  function tableHtml(rows, today) {
    if (!rows.length) return emptyState(ctx.hidden ? "Không có ca đã xoá trong mục này." : ctx.archived ? "Không có ca đã ẩn trong mục này." : activeFilterCount() ? "Không có ca khớp bộ lọc." : "Không có ca trong mục này.");
    return `<table class="pv18-table pvx-table"><thead><tr>
      <th class="pvc-th-bulk"><span class="sr-only">Chọn</span></th><th class="pvx-c-pet">Khách · bé</th><th class="pvx-c-dest">Điểm đến · tuyến bay</th><th class="pvx-c-st">Trạng thái · phụ trách</th><th class="pvx-th-docs" title="Giấy tờ còn thiếu">Giấy tờ</th><th class="pvx-c-next">Việc tiếp theo</th><th class="pvx-c-upd">Cập nhật</th>
      <th class="pv18-th-acts">Thao tác</th>
    </tr></thead><tbody>${rows.map((r, i) => {
      const na = nextAction(r, today);
      const up = relTime(r.updated_at);
      const fl = flightInfo(r, today);
      return `<tr class="pv18-row${ownerGroupClass(rows, i)}" data-case-row="${esc(r.id)}" data-owner="${esc(r.customer_id || "")}" tabindex="0" aria-label="Mở ca ${esc(r.case_number || "")}">
        <td class="pvc-td-bulk"><input type="checkbox" class="crm-bulk" data-id="${esc(r.id)}" aria-label="Chọn ${esc(r.case_number || "")}" /></td>
        <td class="pvx-td-pet">${(() => { const sn = typeof pvSalName === "function" ? pvSalName(r.customer_name, r.customer_salutation) : { prefix: "", name: r.customer_name || "" }; return `<div class="pvx-td-head"><button type="button" class="pvx-owner" data-pvx-cust="${esc(r.customer_id || "")}">${sn.prefix ? `<span class="pvx-sal">${esc(sn.prefix)}</span>` : ""}<span class="pvx-owner-name">${esc(sn.name)}</span></button><span class="pvx-cnum">${esc(r.case_number || "")}</span></div>`; })()}${petsListHtml(r)}</td>
        <td><div class="pvx-route-inline">${flagRouteHtml(r)}${destPill(r.destination_name) || ""}</div>${routeHtml(r)}<div class="pv18-mt">${fl.html}</div></td>
        <td>${archPill(r)}${stagePill(r)}${opsPills(r)}${priorityTag(r) ? `<div class="pv18-mt">${priorityTag(r)}</div>` : ""}<div class="pv18-mt">${ptLine(r, "row")}</div></td>
        <td>${docsBadge(r)}</td>
        <td>${na ? `<div class="pvx-remind ${na.cls}">${ico(na.cls === "over" ? "alert" : na.cls === "today" ? "clock" : "bell", 14)}<span class="pvx-remind-text"><b>${esc(na.label)}</b> · ${esc(na.when)}</span></div>` : `<span class="pv18-sub">—</span>`}</td>
        <td><span class="pv18-upd" title="${esc(up.title)}">${esc(up.text)}</span></td>
        <td class="pv18-td-acts">${quickActions(r, "row")}</td>
      </tr>`;
    }).join("")}</tbody></table>`;
  }
  function cardPrimary(r) {
    const who = esc(r.pet_name || r.customer_name || "");
    const canClaim = typeof pvCanClaimCase === "function" && pvCanClaimCase(r);
    const stageOk = canStage() && r.stage !== "complete" && !Number(r.is_cancelled || 0) && suggestStages(r.stage).length;
    if (canClaim) {
      return `<button type="button" class="pv18-act claim primary-act" data-act="claim" data-id="${esc(r.id)}" aria-label="Nhận ca ${who}" title="Nhận ca">${ico("user", 17)}<span>Nhận ca</span></button>`;
    }
    if (stageOk) {
      const nx = nextStageText(r);
      return `<span class="pv18-stage-split"><button type="button" class="pv18-act stage primary-act" data-act="stagenext" data-id="${esc(r.id)}" aria-label="Chuyển ${who} sang bước ${esc(nx)}" title="Chuyển sang bước ${esc(nx)}"><span>→ ${esc(nx)}</span></button><button type="button" class="pv18-act stage pv18-stage-pick" data-act="stage" data-id="${esc(r.id)}" aria-label="Chọn giai đoạn khác cho ${who}" title="Chọn giai đoạn khác">${ico("chevron-down", 16)}</button></span>`;
    }
    return `<button type="button" class="pv18-act primary-act" data-act="open" data-id="${esc(r.id)}" aria-label="Chi tiết ${who}" title="Chi tiết">${ico("folder", 17)}<span>Chi tiết</span></button>`;
  }
  /* v1.55: thẻ ca kiểu mới
       [cờ nước đi]   MS. Tên chủ           (bấm tên → trang khách)
       [↓ hoặc ⇅ ]    – Bé 1 · BE-0012      (bấm bé → trang bé)
       [cờ nước đến]  – Bé 2 · *2345
     Nhắc việc 1 hàng, icon đầu dòng. Bấm chỗ khác của thẻ → mở ca. */
  function reminderHtml(r, today) {
    const na = nextAction(r, today);
    if (na) {
      const icon = na.cls === "over" ? "alert" : na.cls === "today" ? "clock" : "bell";
      return `<div class="pvx-remind ${na.cls}">${ico(icon, 14)}<span class="pvx-remind-text"><b>${esc(na.label)}</b> · ${esc(na.when)}</span></div>`;
    }
    const fl = flightInfo(r, today);
    return `<div class="pvx-remind ${fl.cls || ""}">${fl.html}</div>`;
  }
  function flagRouteHtml(r) {
    const from = typeof pvFlag === "function" ? pvFlag(r.route_from) : "";
    const to = typeof pvFlag === "function" ? pvFlag(r.route_to, r.destination_name) : "";
    const rt = Number(r.round_trip || 0) === 1;
    return `<div class="pvx-route" aria-label="${rt ? "Khứ hồi" : "Một chiều"}: ${esc(r.route_from || "?")} đến ${esc(r.destination_name || r.route_to || "?")}">
      ${from}<span class="pvx-arrow" title="${rt ? "Khứ hồi" : "Một chiều"}">${rt ? "⇅" : "↓"}</span>${to}
    </div>`;
  }
  function petsListHtml(r) {
    const pets = Array.isArray(r.pets) && r.pets.length ? r.pets : [{ id: r.pet_id, name: r.pet_name, species: r.pet_species }];
    return `<ul class="pvx-pets">${pets.filter((p) => p && p.name).map((p) => {
      const sid = typeof pvPetShortId === "function" ? pvPetShortId(p) : { text: "" };
      const sp = typeof pvSpeciesIcon === "function" ? pvSpeciesIcon(p.species) : "";
      return `<li><button type="button" class="pvx-pet" ${p.id ? `data-pvx-pet="${esc(p.id)}"` : "disabled"} aria-label="Mở bé ${esc(p.name)}">
        ${sp}<span class="pvx-pet-name">${esc(p.name)}</span>${sid.text ? `<span class="pvx-pid pv-pid${sid.chip ? " is-chip" : ""}" title="${sid.chip ? `Chip ${esc(sid.full)}` : "Mã tạm (chưa có chip)"}">${esc(sid.text)}</span>` : ""}
      </button></li>`;
    }).join("")}</ul>`;
  }
  window.pvPetsListHtml = petsListHtml;
  function cardHtml(r, today, groupCls) {
    const tel = telHref(r.customer_phone);
    const z = zaloHref(r.customer_phone, r.customer_zalo_id);
    const swipe = `${tel ? `<a class="pv18-swipe-act call" href="${esc(tel)}" data-direct ${contactAttrs(r, "call")} aria-label="Gọi">${ico("phone", 18)}<span>Gọi</span></a>` : ""}` +
      `${z ? `<a class="pv18-swipe-act zalo" href="${esc(z)}" target="_blank" rel="noopener" data-direct ${contactAttrs(r, "zalo")} aria-label="Zalo">${ico("message", 18)}<span>Zalo</span></a>` : ""}`;
    const sn = typeof pvSalName === "function" ? pvSalName(r.customer_name, r.customer_salutation) : { prefix: "", name: r.customer_name || "" };
    return `<article class="pv18-card pv18-swipe pvx-card${groupCls || ""}" data-case-row="${esc(r.id)}" data-owner="${esc(r.customer_id || "")}">
      <div class="pv18-swipe-actions">${swipe || `<span class="pv18-swipe-empty">Không có số gọi</span>`}</div>
      <div class="pv18-swipe-front">
        <div class="pvx-grid">
          <div class="pvx-rail"><input type="checkbox" class="crm-bulk" data-id="${esc(r.id)}" aria-label="Chọn ${esc(r.case_number || "")}" />${flagRouteHtml(r)}</div>
          <button type="button" class="pvx-owner" data-pvx-cust="${esc(r.customer_id || "")}" aria-label="Mở khách ${esc(r.customer_name || "")}">${sn.prefix ? `<span class="pvx-sal">${esc(sn.prefix)}</span>` : ""}<span class="pvx-owner-name">${esc(sn.name)}</span></button>
          <button type="button" class="pv18-more crm-kebab-btn pvx-kebab" data-act="more" data-id="${esc(r.id)}" aria-label="Thao tác khác" aria-haspopup="menu">...</button>
          ${petsListHtml(r)}
          <div class="pvx-row pvx-status">${archPill(r)}${stagePill(r)}<span class="pvx-cnum">${esc(r.case_number || "")}</span></div>
          ${reminderHtml(r, today)}
          <div class="pv18-acts labeled pvx-acts">${cardPrimary(r)}</div>
        </div>
      </div>
    </article>`;
  }

  /* ---------- v1.48: gom ca theo chuyến (cùng ba mẹ + cùng ngày bay) trên điện thoại ---------- */
  function tripGroups(rows) {
    const map = new Map();
    const order = [];
    rows.forEach((r) => {
      const key = r.customer_id ? `${r.customer_id}|${String(r.travel_date || "").slice(0, 10) || "none"}` : `solo|${r.id}`;
      if (!map.has(key)) { map.set(key, []); order.push(key); }
      map.get(key).push(r);
    });
    return order.map((k) => map.get(k));
  }
  function tripCardHtml(list, today, groupCls) {
    const r0 = list[0];
    const fl = flightInfo(r0, today);
    const stages = new Set(list.map((r) => r.stage || r.current_stage));
    const sameStage = stages.size === 1;
    const tel = telHref(r0.customer_phone);
    const z = zaloHref(r0.customer_phone, r0.customer_zalo_id);
    const allOk = sameStage && list.every((r) => canStage() && r.stage !== "complete" && !Number(r.is_cancelled || 0) && suggestStages(r.stage).length && !(typeof pvCanClaimCase === "function" && pvCanClaimCase(r)));
    const nx = allOk ? nextStageText(r0) : "";
    const sn0 = typeof pvSalName === "function" ? pvSalName(r0.customer_name, r0.customer_salutation) : { prefix: "", name: r0.customer_name || "" };
    const pets = list.map((r) => {
      const na = nextAction(r, today);
      return `<div class="pv18-trip-pet pvx-sub" data-case-row="${esc(r.id)}" tabindex="0" aria-label="Mở ca ${esc(r.case_number || "")}">
        <input type="checkbox" class="crm-bulk" data-id="${esc(r.id)}" aria-label="Chọn ${esc(r.case_number || "")}" />
        ${sameStage && allOk ? `<span class="pvx-cnum pvx-subnum">${esc(r.case_number || "")}</span>` : `<div class="pvx-row pvx-subrow">${sameStage ? "" : stagePill(r)}<span class="pvx-cnum">${esc(r.case_number || "")}</span></div>`}
        ${petsListHtml(r)}
        ${allOk ? "" : `<div class="pvx-subact">${cardPrimary(r)}</div>`}
        ${na && na.cls === "over" ? reminderHtml(r, today) : ""}
      </div>`;
    }).join("");
    return `<article class="pv18-card pv18-trip pvx-card${groupCls || ""}" data-trip="${esc(list.map((r) => r.id).join(","))}">
      <div class="pvx-grid">
        <div class="pvx-rail">${flagRouteHtml(r0)}</div>
        <button type="button" class="pvx-owner" data-pvx-cust="${esc(r0.customer_id || "")}" aria-label="Mở khách ${esc(r0.customer_name || "")}">${sn0.prefix ? `<span class="pvx-sal">${esc(sn0.prefix)}</span>` : ""}<span class="pvx-owner-name">${esc(sn0.name)}</span></button>
        <span class="pvx-meta">${list.length} ca chưa gộp</span>
        <div class="pvx-row pvx-status">${sameStage ? stagePill(r0) : `<span class="pv18-stage" style="--st:#9a8b7d">Nhiều giai đoạn</span>`}</div>
        <div class="pvx-remind ${fl.cls || ""}">${fl.html}</div>
        <div class="pv18-trip-pets pvx-subs">${pets}</div>
      ${canWrite() && !isPartner() && new Set(list.map((r) => (r.destination_template_id && r.destination_template_id !== "dst_other" ? r.destination_template_id : r.destination_name || "")).filter((x) => x && !/Nước khác/i.test(x))).size <= 1 ? `<button type="button" class="pv18-trip-merge pvx-wide" data-trip-merge="${esc(list.map((r) => r.id).join(","))}" title="Gộp các ca này thành 1 ca (1 báo giá cho cả chuyến)">${ico("swap", 14)} Gộp thành 1 ca</button>` : ""}
      <div class="pv18-acts labeled pv18-trip-acts pvx-acts">
        ${tel ? `<a class="pv18-act" href="${esc(tel)}" data-direct ${contactAttrs(r0, "call")} aria-label="Gọi ${esc(r0.customer_name || "")}" title="Gọi">${ico("phone", 18)}<span class="sr-only">Gọi</span></a>` : ""}
        ${z ? `<a class="pv18-act" href="${esc(z)}" target="_blank" rel="noopener" data-direct ${contactAttrs(r0, "zalo")} aria-label="Zalo ${esc(r0.customer_name || "")}" title="Zalo">${ico("message", 18)}<span class="sr-only">Zalo</span></a>` : ""}
        ${allOk ? `<button type="button" class="pv18-act stage primary-act" data-trip-next="${esc(list.map((r) => r.id).join(","))}" aria-label="Chuyển cả ${list.length} bé sang bước ${esc(nx)}"><span>→ ${esc(nx)} (cả ${list.length} bé)</span></button>` : ""}
      </div>
      </div>
    </article>`;
  }
  function cardsHtml(rows, today) {
    return tripGroups(rows).map((list) => {
      if (list.length > 1) return tripCardHtml(list, today, "");
      const r = list[0];
      return cardHtml(r, today, "");
    }).join("");
  }
  /* v1.52: gộp các ca của cùng chuyến thành 1 ca (giữ ca ở bước xa nhất, rồi ca tạo sớm nhất) */
  const STAGE_ORDER = ["lead", "consult_quote", "deposit", "documents", "operation", "flight", "complete"];
  async function tripMerge(ids) {
    const list = ids.map((id) => findRow(id)).filter(Boolean);
    if (list.length < 2) return;
    const target = [...list].sort((a, b) => STAGE_ORDER.indexOf(b.stage || b.current_stage) - STAGE_ORDER.indexOf(a.stage || a.current_stage) || String(a.created_at || "").localeCompare(String(b.created_at || "")))[0];
    const others = list.filter((r) => r.id !== target.id);
    if (!window.confirm(`Gộp ${others.map((r) => `${r.case_number} (${r.pet_name || ""})`).join(", ")} vào ca ${target.case_number}?\nCả chuyến sẽ còn 1 ca, 1 báo giá; các ca kia được ẩn (không xoá).`)) return;
    try {
      const r = await post(`/api/cases/${target.id}/merge`, { source_ids: others.map((x) => x.id) });
      toast(`Đã gộp thành ca ${r.data.case_number}`);
      (r.data.notes || []).forEach((n) => toast(n));
      rerender(false);
    } catch (err) { toast(err.message); }
  }
  async function tripNext(ids) {
    const list = ids.map((id) => findRow(id)).filter(Boolean);
    if (!list.length) return;
    const fwd = suggestStages(list[0].stage || list[0].current_stage)[0];
    if (!fwd) return;
    const label = (L.stage && L.stage[fwd]) || fwd;
    if (!window.confirm(`Chuyển cả ${list.length} bé (${list.map((r) => r.pet_name || r.case_number).join(", ")}) sang bước "${label}"?`)) return;
    let ok = 0;
    const fails = [];
    for (const r of list) {
      try { await post(`/api/cases/${r.id}/transition`, { to_stage: fwd }); ok++; }
      catch (err) { fails.push(`${r.pet_name || r.case_number}: ${err.message || "lỗi"}`); }
    }
    toast(fails.length ? `Đã chuyển ${ok}/${list.length} bé. Chưa chuyển được: ${fails.join("; ")}. Mở từng ca để xử lý.` : `Đã chuyển cả ${ok} bé sang "${label}"`);
    rerender(false);
    if (typeof refresh === "function") try { refresh(); } catch { /* */ }
  }

  /* ---------- bộ lọc ---------- */
  function destOptions() {
    const list = (state.destinations || []).filter((x) => x.is_active !== 0);
    return [["", "Tất cả"]].concat(list.map((x) => [x.id, shortDest(x.country_name || x.country_code)]));
  }
  function salesOptions() {
    const staff = (state.staff || []).filter((u) => ["sales", "admin"].includes(u.role));
    return [["", "Tất cả"], ["me", "Ca của tôi"], ["none", "Chưa giao"]].concat(staff.map((u) => [u.id, u.name]));
  }
  function optLabel(opts, v) { const o = opts.find((x) => x[0] === v); return o ? o[1] : "Tất cả"; }
  function filterBar() {
    const chips = [
      ["kind", "Loại ca", KIND_OPTS],
      ["dest", "Nước đến", destOptions()],
      ...(isPartner() ? [] : [["sales", "Phụ trách", salesOptions()]]),
      ["docs", "Giấy tờ", DOCS_OPTS],
      ["flight", "Ngày bay", FLIGHT_OPTS],
    ];
    const chipHtml = chips.map(([k, name, opts]) => {
      const on = Boolean(ctx[k]);
      const val = on ? optLabel(opts, ctx[k]) : "Tất cả";
      return `<button type="button" class="pv18-chip ${on ? "active" : ""}" data-fk="${k}" aria-haspopup="listbox" aria-expanded="false" aria-label="Lọc theo ${name}, đang chọn ${esc(val)}">${ico("filter", 14)} <span>${esc(name)}:</span> <b>${esc(val)}</b></button>`;
    }).join("");
    const n = activeFilterCount();
    return `<div class="pv18-filters" id="pv18Filters" role="toolbar" aria-label="Lọc danh sách ca">
      <div class="pv18-chiprow">${chipHtml}
        <button type="button" class="pv18-chip ${ctx.due === "today" ? "active" : ""}" data-fk="due-today" aria-pressed="${ctx.due === "today" ? "true" : "false"}">${ico("calendar", 14)} <span>Việc hôm nay</span></button>
        <button type="button" class="pv18-chip ${ctx.due === "overdue" ? "active" : ""}" data-fk="due-overdue" aria-pressed="${ctx.due === "overdue" ? "true" : "false"}">${ico("alert", 14)} <span>Quá hạn</span></button>
        ${isPartner() ? "" : `<button type="button" class="pv18-chip pva-unchip ${ctx.sales === "none" ? "active" : ""}" data-fk="unassigned" aria-pressed="${ctx.sales === "none" ? "true" : "false"}">${ico("alert", 14)} <span>Chưa giao</span></button>`}
        ${isPartner() ? "" : `<button type="button" class="pv18-chip pva-claimchip ${ctx.unclaimed ? "active" : ""}" data-fk="unclaimed" aria-pressed="${ctx.unclaimed ? "true" : "false"}">${ico("user", 14)} <span>Chưa nhận</span></button>`}
        <button type="button" class="pv18-chip pv18-archchip ${ctx.archived ? "active" : ""}" data-fk="archived" aria-pressed="${ctx.archived ? "true" : "false"}" aria-label="Xem ca đã ẩn">${ico("inbox", 14)} <span>Đã ẩn</span>${archivedCount ? ` <b>${archivedCount}</b>` : ""}</button>
        ${typeof pvIsAdminHiddenView === "function" && pvIsAdminHiddenView() ? `<button type="button" class="pv18-chip pv18-hidchip ${ctx.hidden ? "active" : ""}" data-fk="hidden" aria-pressed="${ctx.hidden ? "true" : "false"}" aria-label="Xem ca đã xoá">${ico("trash", 14)} <span>Ca đã xoá</span>${hiddenCount ? ` <b>${hiddenCount}</b>` : ""}</button>` : ""}
        <button type="button" class="pv18-chip pv18-sortchip" data-fk="sort" aria-haspopup="listbox" aria-label="Sắp xếp, đang chọn ${esc(optLabel(SORTS, ctx.sort))}">${ico("sort", 14)} <span>Sắp xếp:</span> <b>${esc(optLabel(SORTS, ctx.sort))}</b></button>
        ${canBulkAssign() && !ctx.archived && !ctx.hidden ? `<button type="button" class="pv18-chip ${state.caseBulk ? "active" : ""}" id="pv18Bulk" aria-pressed="${state.caseBulk ? "true" : "false"}">${ico("check", 14)} <span>Chọn nhiều</span></button>` : ""}
        ${n ? `<button type="button" class="pv18-clear" id="pv18Clear">Xóa lọc (${n})</button>` : ""}
      </div>
    </div>
    <div class="crm-bulkbar" id="caseBulkBar">
      <span class="small muted" id="caseBulkN">Đã chọn 0</span>
      <button type="button" class="secondary small" id="caseBulkAll">Chọn tất cả</button>
      <button type="button" class="primary small" id="caseBulkAssign">${ico("user", 14)} Gán phụ trách</button>
    </div>`;
  }

  function filterSheetHtml() {
    const n = activeFilterCount();
    const tabOpts = [["all", "Tất cả giai đoạn"]].concat(WORK_TABS.map(([k, lab]) => [k, lab]));
    const sel = (opts, cur) => opts.map(([v, l]) => `<option value="${esc(v)}" ${String(cur || "") === String(v) ? "selected" : ""}>${esc(l)}</option>`).join("");
    return `<div class="pv18-fsheet" id="pv18FilterSheet" hidden>
        <div class="pv18-fsheet-card" role="dialog" aria-label="Lọc danh sách ca">
          <div class="pv18-fsheet-head"><h3>Lọc</h3><button type="button" class="ghost pv-x" id="pv18FilterClose" aria-label="Đóng">×</button></div>
          <label>Giai đoạn<select id="pv18f-tab">${sel(tabOpts, ctx.tab)}</select></label>
          <label>Việc hạn<select id="pv18f-due">${sel([["", "Tất cả"], ["today", "Việc hôm nay"], ["overdue", "Quá hạn"]], ctx.due)}</select></label>
          <label>Loại ca<select id="pv18f-kind">${sel(KIND_OPTS, ctx.kind)}</select></label>
          <label>Nước đến<select id="pv18f-dest">${sel(destOptions(), ctx.dest)}</select></label>
          ${isPartner() ? "" : `<label>Phụ trách<select id="pv18f-sales">${sel(salesOptions(), ctx.sales)}</select></label>`}
          <label>Giấy tờ<select id="pv18f-docs">${sel(DOCS_OPTS, ctx.docs)}</select></label>
          <label>Ngày bay<select id="pv18f-flight">${sel(FLIGHT_OPTS, ctx.flight)}</select></label>
          ${isPartner() ? "" : `<label class="check"><input type="checkbox" id="pv18f-unclaimed" ${ctx.unclaimed ? "checked" : ""}/> Chưa nhận</label>`}
          <label class="check"><input type="checkbox" id="pv18f-archived" ${ctx.archived ? "checked" : ""}/> Đã ẩn</label>
          ${typeof pvIsAdminHiddenView === "function" && pvIsAdminHiddenView() ? `<label class="check"><input type="checkbox" id="pv18f-hidden" ${ctx.hidden ? "checked" : ""}/> Ca đã xoá</label>` : ""}
          <label>Sắp xếp<select id="pv18f-sort">${sel(SORTS, ctx.sort)}</select></label>
          <div class="row-actions">
            <button type="button" class="secondary" id="pv18FilterClear">Xóa lọc</button>
            <button type="button" class="primary" id="pv18FilterApply">Xem kết quả</button>
          </div>
        </div>
      </div>`;
  }
  function openFilterSheet(on) {
    const sheet = $("pv18FilterSheet");
    const btn = $("pv18FilterBtn");
    if (!sheet) return;
    sheet.hidden = !on;
    if (btn) btn.setAttribute("aria-expanded", on ? "true" : "false");
    document.body.classList.toggle("pv18-fsheet-open", !!on);
  }
  function applyFilterSheet() {
    const val = (id) => { const el = $(id); return el ? el.value : ""; };
    ctx.tab = val("pv18f-tab") || "all";
    ctx.due = val("pv18f-due");
    ctx.kind = val("pv18f-kind");
    ctx.dest = val("pv18f-dest");
    if ($("pv18f-sales")) ctx.sales = val("pv18f-sales");
    ctx.docs = val("pv18f-docs");
    ctx.flight = val("pv18f-flight");
    ctx.sort = val("pv18f-sort") || "updated_at";
    const u = $("pv18f-unclaimed");
    ctx.unclaimed = u && u.checked ? "1" : "";
    const a = $("pv18f-archived");
    ctx.archived = a && a.checked ? "1" : "";
    const hid = $("pv18f-hidden");
    ctx.hidden = hid && hid.checked ? "1" : "";
    if (ctx.hidden) ctx.archived = "";
    if (ctx.archived) ctx.hidden = "";
    if (ctx.due) ctx.tab = "all";
    openFilterSheet(false);
    rerender(true);
  }

  function chipOptions(k) {
    if (k === "kind") return KIND_OPTS;
    if (k === "dest") return destOptions();
    if (k === "sales") return salesOptions();
    if (k === "docs") return DOCS_OPTS;
    if (k === "flight") return FLIGHT_OPTS;
    if (k === "sort") return SORTS;
    return [];
  }

  /* ---------- vị trí cuộn ---------- */
  function visibleList() {
    return document.querySelector(isDesk() ? "#view-cases .pv18-table" : "#view-cases .pv18-cards");
  }
  function topVisibleId() {
    const root = visibleList();
    if (!root) return null;
    const items = root.querySelectorAll("[data-case-row]");
    for (const it of items) {
      const b = it.getBoundingClientRect();
      if (b.bottom > 90) return it.dataset.caseRow;
    }
    return null;
  }
  let suppressAnchorUntil = 0;
  function rememberAnchor() {
    if (state.view !== "cases" || Date.now() < suppressAnchorUntil) return;
    const id = topVisibleId();
    try { sessionStorage.setItem(ANCHOR_KEY, JSON.stringify({ id, ctx: JSON.stringify(ctx), y: window.scrollY })); } catch { /* */ }
  }
  function restoreAnchor() {
    let a = null;
    try { a = JSON.parse(sessionStorage.getItem(ANCHOR_KEY) || "null"); } catch { a = null; }
    if (!a || a.ctx !== JSON.stringify(ctx)) return;
    if (!a.id) { if (a.y) window.scrollTo(0, a.y); return; }
    const root = visibleList();
    const el = root && root.querySelector(`[data-case-row="${CSS.escape(a.id)}"]`);
    if (el) {
      const top = el.getBoundingClientRect().top + window.scrollY - (isDesk() ? 96 : 120);
      window.scrollTo(0, Math.max(0, top));
    }
  }

  /* ---------- render ---------- */
  async function renderCasesV18(opts) {
    const el = $("view-cases");
    if (!ctx) ctx = readCtx();
    ctx.q = ""; // v1.12: chỉ còn ô tìm chung ở đầu trang; danh sách lọc bằng chip.
    saveCtx();
    const params = new URLSearchParams({ sort: ctx.sort, dir: ctx.sort === "updated_at" || ctx.sort === "priority" ? "desc" : "asc" });
    if (ctx.tab && ctx.tab !== "all") params.set("work_tab", ctx.tab);
    for (const k of ["q", "dest", "sales", "docs", "flight", "due", "kind"]) if (ctx[k]) params.set(k === "kind" ? "case_kind" : k, ctx[k]);
    if (ctx.archived) params.set("archived", "1");
    if (ctx.hidden) params.set("hidden", "1");
    if (ctx.unclaimed) params.set("unclaimed", "1");
    const reqPath = `/api/cases?${params.toString()}`;
    const paint = (res) => {
    const rows = res.data || [];
    lastRows = rows;
    archivedCount = Number(res.archived_count || 0);
    hiddenCount = Number(res.hidden_count || 0);
    const counts = res.work_counts || {};
    if (ctx.archived && !rows.length && !(opts && opts.noJump)) {
      // Vừa bật "Đã ẩn" mà mục hiện tại trống: nhảy sang mục đầu tiên có ca lưu trữ.
      const hit = WORK_TABS.map((t) => t[0]).find((k) => Number(counts[k] || 0) > 0);
      if (hit && hit !== ctx.tab) { ctx.tab = hit; return renderCasesV18({ ...(opts || {}), noJump: true }); }
    }
    const today = todayVNClient();
    const todayN = Number((res.due_counts && res.due_counts.today) || 0);
    const overdue = Number((res.due_counts && res.due_counts.overdue) || 0);
    const segs = WORK_TABS.map(([k, lab, ic]) =>
      `<button type="button" data-wtab="${k}" class="${k === ctx.tab ? "active" : ""}" aria-pressed="${k === ctx.tab}">${ico(ic, 15)} ${esc(lab)}<span class="seg-n">${counts[k] || 0}</span></button>`).join("");
    const focusQ = document.activeElement && document.activeElement.id === "pv18Q";
    const fn = activeFilterCount();
    const deskChrome = `<div class="crm-strip">
          <button type="button" class="crm-stat ${ctx.due === "today" ? "active" : ""}" data-due="today" aria-pressed="${ctx.due === "today" ? "true" : "false"}"><span class="k">${ico("calendar", 14)} Việc hôm nay</span><span class="v">${todayN}</span></button>
          <button type="button" class="crm-stat ${overdue ? "overdue" : ""} ${ctx.due === "overdue" ? "active" : ""}" data-due="overdue" aria-pressed="${ctx.due === "overdue" ? "true" : "false"}"><span class="k">${ico("alert", 14)} Quá hạn</span><span class="v">${overdue}</span></button>
        </div>
        <div class="crm-seg pv18-seg" role="group" aria-label="Giai đoạn">${segs}</div>
        ${filterBar()}`;
    const mobChrome = `<div class="pv18-mobbar">
        <span class="pv18-count">${rows.length}${rows.length >= 200 ? "+" : ""} ca</span>
        <button type="button" class="pv18-filter-btn" id="pv18FilterBtn" aria-haspopup="dialog" aria-expanded="false" aria-controls="pv18FilterSheet">${ico("filter", 16)} Lọc${fn ? `<span class="pv18-filter-n">${fn}</span>` : ""}</button>
      </div>${filterSheetHtml()}`;
    el.innerHTML = `
      <div class="pv18-cases">
        <div class="crm-page-head pv18-head"><h2>Ca</h2><span class="pv18-count">${rows.length}${rows.length >= 200 ? "+" : ""} ca</span></div>
        <div class="pv18-desk-chrome">${deskChrome}</div>
        <div class="pv18-mob-chrome">${mobChrome}</div>
        ${filterNoteHtml()}
        ${ctx.archived ? `<div class="pv18-archnote">${ico("inbox", 15)} <span>Đang xem ca đã ẩn. Ca đã ẩn không hiện trong danh sách, lịch, nhắc việc; tiền vẫn tính ở Thu chi.</span><button type="button" class="small secondary" id="pv18ArchOff">Về danh sách đang dùng</button></div>` : ""}
        ${ctx.hidden ? `<div class="pv18-hidnote">${ico("trash", 15)} <span>Đang xem ca đã xoá. Ca ẩn không hiện trong danh sách, việc của tôi, nhắc việc và thông báo. Tệp trên OneDrive giữ nguyên.</span><button type="button" class="small secondary" id="pv18HidOff">Về danh sách đang dùng</button></div>` : ""}
        <div class="pv18-cards">${rows.length ? cardsHtml(rows, today) : emptyState(ctx.hidden ? "Không có ca đã xoá trong mục này." : ctx.archived ? "Không có ca đã ẩn trong mục này." : activeFilterCount() ? "Không có ca khớp bộ lọc." : "Không có ca trong mục này.")}</div>
        <div class="pv18-table-wrap">${tableHtml(rows, today)}</div>
      </div>`;
    bindAll(el);
    document.body.classList.toggle("crm-bulk-on", Boolean(state.caseBulk && canBulkAssign() && !ctx.archived && !ctx.hidden && !ctx.hidden));
    mountCaseHeadTools();
    if (focusQ) { const qi = $("pv18Q"); if (qi) { qi.focus(); qi.setSelectionRange(qi.value.length, qi.value.length); } }
    lastDesk = isDesk();
    if (!opts || opts.restore !== false) requestAnimationFrame(restoreAnchor);
    };
    const cached = readListCache(reqPath);
    if (cached) paint(cached);
    const res = await api(reqPath);
    writeListCache(reqPath, res);
    paint(res);
  }
  function readListCache(reqPath) {
    try {
      const o = JSON.parse(localStorage.getItem(LIST_CACHE_KEY) || "null");
      if (!o || o.path !== reqPath || !Array.isArray(o.data)) return null;
      if (Date.now() - Number(o.at || 0) > LIST_CACHE_MS) return null;
      return { data: o.data, work_counts: o.work_counts || {}, due_counts: o.due_counts || {}, archived_count: o.archived_count || 0, hidden_count: o.hidden_count || 0 };
    } catch { return null; }
  }
  function writeListCache(reqPath, res) {
    try {
      localStorage.setItem(LIST_CACHE_KEY, JSON.stringify({
        path: reqPath,
        at: Date.now(),
        data: res.data || [],
        work_counts: res.work_counts || {},
        due_counts: res.due_counts || {},
        archived_count: res.archived_count || 0,
        hidden_count: res.hidden_count || 0,
      }));
    } catch { /* quota */ }
  }
  function mountCaseHeadTools() {
    if (!isDesk()) { clearHeadTools(); return; }
    mountHeadTools(`<button type="button" class="crm-icon-btn" id="crmSort" title="Sắp xếp" aria-label="Sắp xếp">${icoSort()}</button>
      <button type="button" class="crm-icon-btn ${activeFilterCount() ? "active" : ""}" id="crmFilter" title="Lọc" aria-label="Lọc">${icoFilter()}</button>`, (slot) => {
      const s = slot.querySelector("#crmSort");
      const f = slot.querySelector("#crmFilter");
      if (s) s.addEventListener("click", (e) => { e.stopPropagation(); openChip(s, "sort"); });
      if (f) f.addEventListener("click", () => {
        const bar = $("pv18Filters");
        if (bar) { bar.scrollIntoView({ block: "center", behavior: "smooth" }); bar.classList.add("pulse"); setTimeout(() => bar.classList.remove("pulse"), 900); }
      });
    });
  }
  function rerender(resetScroll) {
    if (resetScroll) { try { sessionStorage.removeItem(ANCHOR_KEY); } catch { /* */ } }
    saveCtx();
    const run = VIEWS.cases || (() => renderCasesV18());
    Promise.resolve(run()).catch(showError);
  }
  function openChip(btn, k) {
    if (!k) return; // nút không phải bộ lọc (vd Chọn nhiều)
    if (k === "archived") { ctx.archived = ctx.archived ? "" : "1"; if (ctx.archived) ctx.hidden = ""; rerender(true); return; }
    if (k === "hidden") { ctx.hidden = ctx.hidden ? "" : "1"; if (ctx.hidden) ctx.archived = ""; rerender(true); return; }
    if (k === "unassigned") { ctx.sales = ctx.sales === "none" ? "" : "none"; rerender(true); return; }
    if (k === "unclaimed") { ctx.unclaimed = ctx.unclaimed ? "" : "1"; rerender(true); return; }
    if (k === "due-today") { ctx.due = ctx.due === "today" ? "" : "today"; if (ctx.due) ctx.tab = "all"; rerender(true); return; }
    if (k === "due-overdue") { ctx.due = ctx.due === "overdue" ? "" : "overdue"; if (ctx.due) ctx.tab = "all"; rerender(true); return; }
    btn.setAttribute("aria-expanded", "true");
    openPop(btn, chipOptions(k).map(([value, label]) => ({ value, label })), ctx[k] || "", (val) => {
      ctx[k] = val;
      rerender(true);
    });
  }
  function findRow(id) { return lastRows.find((r) => r.id === id); }
  function bindSwipe(el) {
    el.querySelectorAll(".pv18-card.pv18-swipe").forEach((card) => {
      const front = card.querySelector(".pv18-swipe-front");
      if (!front) return;
      let x0 = 0, y0 = 0, dx = 0, locked = "";
      const max = 156;
      const close = () => { card.classList.remove("is-swipe"); front.style.transform = ""; };
      card.addEventListener("touchstart", (e) => {
        if (e.touches.length !== 1) return;
        x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; locked = "";
      }, { passive: true });
      card.addEventListener("touchmove", (e) => {
        if (e.touches.length !== 1) return;
        const x = e.touches[0].clientX - x0;
        const y = e.touches[0].clientY - y0;
        if (!locked) {
          if (Math.abs(x) < 8 && Math.abs(y) < 8) return;
          locked = Math.abs(x) > Math.abs(y) ? "x" : "y";
        }
        if (locked !== "x") return;
        dx = Math.min(0, Math.max(-max, x));
        card.classList.add("is-swiping");
        front.style.transform = `translateX(${dx}px)`;
        front.style.transition = "none";
      }, { passive: true });
      card.addEventListener("touchend", () => {
        front.style.transition = "";
        card.classList.remove("is-swiping");
        if (locked === "x" && dx < -72) { card.classList.add("is-swipe"); front.style.transform = `translateX(-${max}px)`; }
        else close();
      });
      let pressT;
      card.addEventListener("touchstart", () => {
        pressT = setTimeout(() => {
          const btn = card.querySelector("[data-act=more]");
          const r = findRow(card.dataset.caseRow);
          if (btn && r) moreMenu(btn, r);
        }, 520);
      }, { passive: true });
      card.addEventListener("touchend", () => clearTimeout(pressT));
      card.addEventListener("touchmove", () => clearTimeout(pressT), { passive: true });
    });
    document.addEventListener("click", (e) => {
      if (e.target.closest(".pv18-card.is-swipe")) return;
      el.querySelectorAll(".pv18-card.is-swipe").forEach((c) => {
        c.classList.remove("is-swipe");
        const f = c.querySelector(".pv18-swipe-front");
        if (f) f.style.transform = "";
      });
    });
  }
  function bindFilterSheet(el) {
    const btn = el.querySelector("#pv18FilterBtn");
    if (btn) btn.addEventListener("click", () => openFilterSheet(true));
    const cl = el.querySelector("#pv18FilterClose");
    if (cl) cl.addEventListener("click", () => openFilterSheet(false));
    const sheet = el.querySelector("#pv18FilterSheet");
    if (sheet) sheet.addEventListener("click", (e) => { if (e.target === sheet) openFilterSheet(false); });
    const ap = el.querySelector("#pv18FilterApply");
    if (ap) ap.addEventListener("click", applyFilterSheet);
    const clr = el.querySelector("#pv18FilterClear");
    if (clr) clr.addEventListener("click", () => { ctx = { ...DEFAULT_CTX, tab: "all", sort: ctx.sort }; openFilterSheet(false); rerender(true); });
  }
  function bindAll(el) {
    bindFilterSheet(el);
    bindSwipe(el);
    const row = el.querySelector(".pv18-chiprow");
    const act = row && row.querySelector(".pv18-chip.active");
    if (row && act) row.scrollLeft = Math.max(0, act.offsetLeft - row.offsetLeft - 12);
    el.querySelectorAll("[data-wtab]").forEach((b) => b.addEventListener("click", () => { ctx.tab = b.dataset.wtab; rerender(true); }));
    el.querySelectorAll("[data-due]").forEach((b) => b.addEventListener("click", (e) => {
      e.preventDefault();
      const v = b.dataset.due;
      ctx.due = ctx.due === v ? "" : v;
      if (ctx.due) ctx.tab = "all";
      rerender(true);
    }));
    el.querySelectorAll(".pv18-chip").forEach((b) => b.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); openChip(b, b.dataset.fk); }));
    const bulkN = () => { const nEl = $("caseBulkN"); if (nEl) nEl.textContent = `Đã chọn ${el.querySelectorAll(visibleSel() + " .crm-bulk:checked").length}`; };
    const visibleSel = () => (isDesk() ? ".pv18-table" : ".pv18-cards");
    const bb = $("pv18Bulk");
    if (bb) bb.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); state.caseBulk = !state.caseBulk; rerender(false); });
    el.querySelectorAll(".crm-bulk").forEach((b) => b.addEventListener("click", (e) => {
      e.stopPropagation();
      el.querySelectorAll(`.crm-bulk[data-id="${CSS.escape(b.dataset.id)}"]`).forEach((x) => { x.checked = b.checked; });
      bulkN();
    }));
    const ball = $("caseBulkAll");
    if (ball) ball.addEventListener("click", () => {
      const boxes = [...el.querySelectorAll(".crm-bulk")];
      const all = boxes.every((x) => x.checked);
      boxes.forEach((x) => { x.checked = !all; });
      bulkN();
    });
    const bas = $("caseBulkAssign");
    if (bas) bas.addEventListener("click", () => {
      const ids = [...new Set([...el.querySelectorAll(".crm-bulk:checked")].map((x) => x.dataset.id))];
      if (!ids.length) { toast("Chưa chọn ca nào"); return; }
      pvBulkAssign("case", ids, () => rerender(false));
    });
    const ao = $("pv18ArchOff");
    if (ao) ao.addEventListener("click", () => { ctx.archived = ""; rerender(true); });
    const ho = $("pv18HidOff");
    if (ho) ho.addEventListener("click", () => { ctx.hidden = ""; rerender(true); });
    const nc = $("pv18NoteClear");
    if (nc) nc.addEventListener("click", () => { ctx = { ...DEFAULT_CTX, tab: ctx.tab, sort: ctx.sort, archived: ctx.archived, hidden: ctx.hidden }; rerender(true); });
    const clr = $("pv18Clear");
    if (clr) clr.addEventListener("click", () => { ctx = { ...DEFAULT_CTX, tab: ctx.tab, sort: ctx.sort }; rerender(true); });
    const qi = $("pv18Q");
    if (qi) bindSearch(qi, (v) => { if (v === ctx.q) return; ctx.q = v; rerender(true); });
    el.querySelectorAll("[data-direct]").forEach((a) => a.addEventListener("click", (e) => e.stopPropagation()));
    el.querySelectorAll("[data-act]").forEach((b) => b.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const r = findRow(b.dataset.id);
      if (!r) return;
      if (b.dataset.act === "open") openCase(r.id).catch(showError);
      if (b.dataset.act === "claim" && typeof pvClaimCase === "function") pvClaimCase(r.id).then(() => renderCasesV18()).catch(showError);
      if (b.dataset.act === "stage") openStageQuick(r);
      if (b.dataset.act === "stagenext") goNextStage(r);
      if (b.dataset.act === "hide") openHideOverdueDialog(r, () => rerender(false));
      if (b.dataset.act === "unhide") openRestoreHiddenDialog(r, () => rerender(false));
      if (b.dataset.act === "more") moreMenu(b, r);
    }));
    el.querySelectorAll("[data-trip-merge]").forEach((b) => b.addEventListener("click", (e) => {
      e.preventDefault(); e.stopPropagation();
      tripMerge(b.dataset.tripMerge.split(",")).catch(showError);
    }));
    el.querySelectorAll("[data-trip-next]").forEach((b) => b.addEventListener("click", (e) => {
      e.preventDefault(); e.stopPropagation();
      tripNext(b.dataset.tripNext.split(",")).catch(showError);
    }));
    el.querySelectorAll("[data-case-row]").forEach((n) => {
      n.addEventListener("click", (e) => {
        if (e.target.closest(".pv18-acts, .pv18-more, a, button, input")) return;
        if (document.body.classList.contains("crm-bulk-on")) {
          const box = n.querySelector(".crm-bulk");
          if (box) box.click();
          return;
        }
        rememberAnchor();
        openCase(n.dataset.caseRow).catch(showError);
      });
      n.addEventListener("keydown", (e) => {
        if ((e.key === "Enter" || e.key === " ") && e.target === n) { e.preventDefault(); openCase(n.dataset.caseRow).catch(showError); }
      });
    });
  }
  function moreMenu(btn, r) {
    const arch = typeof canArchiveItem === "function" && canArchiveItem("case", r);
    openKebab._handler = (act) => {
      if (act === "call" && tel) location.href = tel;
      if (act === "zalo" && z) window.open(z, "_blank", "noopener");
      if (act === "claim" && typeof pvClaimCase === "function") pvClaimCase(r.id).then(() => renderCasesV18()).catch(showError);
      if (act === "stage") openStageQuick(r);
      if (act === "note") openAddCaseNote(r);
      if (act === "check") { state.scrollToChecklist = true; openCase(r.id).catch(showError); }
      if (act === "archive") openArchiveDialog("case", r, () => rerender(false));
      if (act === "restore") openRestoreDialog("case", r, () => rerender(false));
      if (act === "hide") openHideOverdueDialog(r, () => rerender(false));
      if (act === "unhide") openRestoreHiddenDialog(r, () => rerender(false));
    };
    const tel = telHref(r.customer_phone);
    const z = zaloHref(r.customer_phone, r.customer_zalo_id);
    const canClaim = typeof pvCanClaimCase === "function" && pvCanClaimCase(r);
    const stageOk = canStage() && r.stage !== "complete" && !Number(r.is_cancelled || 0) && suggestStages(r.stage).length;
    const items = [
      { label: "Gọi", act: "call", href: tel || "", disabled: !tel, icon: "phone" },
      { label: "Zalo", act: "zalo", href: z || "", disabled: !z, icon: "message" },
      { label: "Nhận ca", act: "claim", disabled: !canClaim, icon: "user" },
      { label: "Chuyển giai đoạn", act: "stage", disabled: !stageOk, icon: "arrow" },
      { label: "Thêm ghi chú", act: "note", disabled: !canWrite() || Boolean(r.archived_at), icon: "note" },
      { label: "Mở checklist", act: "check", icon: "checklist" },
    ];
    if (arch) items.push(r.archived_at ? { label: "Khôi phục", act: "restore", icon: "inbox" } : { label: "Ẩn", act: "archive", icon: "inbox" });
    if (r.can_hide) items.push({ label: "Xoá ca quá hạn", act: "hide", icon: "trash", danger: true });
    if (r.can_restore) items.push({ label: "Khôi phục ca đã xoá", act: "unhide", icon: "inbox" });
    openKebab(btn, items);
  }

  /* ---------- chuyển giai đoạn nhanh ---------- */
  function openStageQuick(r) {
    if (!canStage()) { toast("Tài khoản này không được chuyển giai đoạn hồ sơ"); return; }
    const cur = r.stage || r.current_stage;
    const nexts = suggestStages(cur);
    if (!nexts.length) { toast("Ca này không chuyển tiếp được từ màn danh sách"); return; }
    const fwd = nexts[0];
    const open = Number(r.missing_docs || 0);
    const btns = nexts.map((s, i) =>
      `<button type="button" class="${i === 0 ? "primary" : "secondary"}" data-to="${esc(s)}">${i === 0 ? ico("arrow", 15) + " Chuyển sang " : "Lùi về "}${esc(L.stage[s] || s)}</button>`).join("");
    openModal(`Chuyển giai đoạn · ${esc(r.case_number || r.pet_name || "")}`, `
      <div class="pv18-stage-modal">
        <p class="pv18-stage-who">${ico("paw", 14)} <strong>${esc(r.pet_name || "Bé")}</strong> · ${esc(r.customer_name || "")}</p>
        <div class="pv18-stage-flow">${stagePill(r)} <span class="pv18-arrow">${ico("arrow", 16)}</span> <span class="pv18-stage next" style="--st:${(L.stageColor && L.stageColor[fwd]) || "#e8823f"}">${esc(L.stage[fwd] || fwd)}</span></div>
        ${open ? `<p class="pv18-stage-warn">${ico("alert", 14)} Ca còn ${open} giấy tờ bắt buộc chưa xong. Một số bước (ví dụ sang Bay) sẽ yêu cầu đủ giấy tờ hoặc Admin cho qua kèm lý do.</p>` : ""}
        <div class="pv18-note"><span id="pv18NoteLab">Ghi chú (tuỳ chọn)</span><textarea id="pv18StageNote" rows="2" aria-labelledby="pv18NoteLab" placeholder="Ví dụ: ba mẹ đã chuyển cọc"></textarea></div>
        <div class="row-actions pv18-stage-btns" id="pv18StageBtns">${btns}</div>
        <p class="small muted">Chỉ hiện các bước hợp lệ theo quy trình. Muốn sửa khác, mở chi tiết ca.</p>
      </div>`);
    $("pv18StageBtns").querySelectorAll("[data-to]").forEach((b) => b.addEventListener("click", async () => {
      const note = ($("pv18StageNote").value || "").trim();
      b.disabled = true;
      closeModal();
      await transitionWithGate(r.id, b.dataset.to, note || undefined, () => {});
    }));
  }

  /* ---------- gắn vào ứng dụng ---------- */

  document.addEventListener("pv-meta-ready", () => {
    if (state.view !== "cases") return;
    const sheet = $("pv18FilterSheet");
    if (!sheet) return;
    const wrap = document.querySelector("#view-cases .pv18-mob-chrome");
    if (wrap && ctx) {
      const fn = activeFilterCount();
      wrap.innerHTML = `<div class="pv18-mobbar">
        <span class="pv18-count">${(lastRows || []).length}${(lastRows || []).length >= 200 ? "+" : ""} ca</span>
        <button type="button" class="pv18-filter-btn" id="pv18FilterBtn" aria-haspopup="dialog" aria-expanded="${!sheet.hidden ? "true" : "false"}" aria-controls="pv18FilterSheet">${ico("filter", 16)} Lọc${fn ? `<span class="pv18-filter-n">${fn}</span>` : ""}</button>
      </div>${filterSheetHtml()}`;
      bindFilterSheet($("view-cases"));
    }
    const desk = document.querySelector("#view-cases .pv18-desk-chrome .crm-filters, #view-cases .pv18-filterbar, #view-cases .pv18-desk-chrome");
    if (desk && typeof filterBar === "function" && isDesk()) {
      /* filterBar is already in desk chrome; a light rerender keeps option labels */
    }
  });
  function install() {
    window.renderCasesV18 = renderCasesV18;
    window.pvCasesFilter = (k, v) => { if (!ctx) ctx = readCtx(); ctx[k] = v; saveCtx(); };
    try { renderCasesV17 = renderCasesV18; } catch { /* */ }
    window.renderCasesV17 = renderCasesV18;
    document.body.classList.add("pv18");
  }
  install();
  window.addEventListener("load", install);

  let scrollT;
  window.addEventListener("scroll", () => {
    if (state.view !== "cases") return;
    clearTimeout(scrollT);
    scrollT = setTimeout(rememberAnchor, 150);
  }, { passive: true });

  window.addEventListener("resize", () => {
    if (state.view !== "cases" || lastDesk === null) return;
    const desk = isDesk();
    if (desk === lastDesk) return;
    lastDesk = desk;
    // Cả bảng và thẻ đã có sẵn trong DOM: chỉ gắn lại công cụ đầu trang rồi cuộn tới đúng ca đang xem.
    suppressAnchorUntil = Date.now() + 800;
    mountCaseHeadTools();
    requestAnimationFrame(() => requestAnimationFrame(restoreAnchor));
  });

  window.addEventListener("hashchange", () => {
    if (location.hash !== "#cases" && location.search) {
      const sp = new URLSearchParams(location.search);
      if (CTX_FIELDS.some((k) => sp.has(k))) history.replaceState(history.state, "", location.pathname + location.hash);
    }
  });
})();
