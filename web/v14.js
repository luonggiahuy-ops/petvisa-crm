/* Petvisa CRM v1.4: quy tắc điểm đến, checklist theo điểm đến, báo giá / hợp đồng PDF,
   chặng bay của bé, link tra cứu cho ba mẹ, thông báo nhắc việc. Dùng chung hàm của app.js. */

const L14 = {
  rule: { green: "Đạt", pending: "Chưa tới hạn", yellow: "Cần chú ý", red: "Chưa đạt", info: "Lưu ý", none: "Chưa có quy tắc" },
  ruleCls: { green: "ok", pending: "grey", yellow: "warn", red: "danger", info: "info", none: "grey" },
  ck: { missing: "Thiếu", received: "Đã nhận", verified: "Đã kiểm tra", not_applicable: "Không áp dụng" },
  ckCls: { missing: "danger", received: "warn", verified: "ok", not_applicable: "grey" },
  space: { not_requested: "Chưa xin chỗ", requested: "Đã xin chỗ", waitlisted: "Chờ chỗ", confirmed: "Đã xác nhận", rejected: "Bị từ chối" },
  spaceCls: { not_requested: "grey", requested: "warn", waitlisted: "warn", confirmed: "ok", rejected: "danger" },
  mode: { tbd: "Chưa chốt", petc: "Cabin (PETC)", avih: "Ký gửi (AVIH)", cargo: "Cargo" },
  tix: { held: "Giữ chỗ", issued: "Đã xuất vé", changed: "Đã đổi", cancelled: "Đã hủy" },
  tixCls: { held: "warn", issued: "ok", changed: "info", cancelled: "grey" },
  cabin: { economy: "Phổ thông", premium_economy: "Phổ thông đặc biệt", business: "Thương gia", first: "Hạng nhất", other: "Khác" },
  quote: { draft: "Nháp", issued: "Đã phát hành", accepted: "Ba mẹ đồng ý", superseded: "Đã thay thế", cancelled: "Đã hủy" },
  quoteCls: { draft: "grey", issued: "info", accepted: "ok", superseded: "grey", cancelled: "danger" },
  sev: { danger: "danger", warn: "warn", info: "info" },
  ruleType: {
    microchip_required: "Bắt buộc microchip", microchip_before_rabies: "Chip trước mũi dại", rabies_required: "Bắt buộc tiêm dại",
    rabies_min_age: "Tuổi tối thiểu khi tiêm dại", rabies_wait_before_flight: "Chờ sau tiêm dại", rabies_valid_at_flight: "Dại còn hiệu lực",
    titer_after_rabies: "Titer sau tiêm dại", flight_after_titer: "Bay sau lấy máu", health_cert_window: "Thời hạn giấy sức khỏe",
    min_age_at_entry: "Tuổi tối thiểu khi nhập cảnh", milestone_required: "Mốc bắt buộc", info: "Lưu ý",
  },
};
const ruleChip = (s) => chip(L14.rule[s] || s, L14.ruleCls[s] || "");

/* ---------------------------------------------------------------- Chuông thông báo */
async function updateBell() {
  const b = $("bellBadge");
  if (!b || !state.me) return;
  try {
    const r = await api("/api/notifications/count");
    b.textContent = r.data.unread ? String(r.data.unread) : "";
    b.style.display = r.data.unread ? "inline-block" : "none";
  } catch { b.style.display = "none"; }
}

async function openInbox(status = "open") {
  const r = await api(`/api/notifications?status=${status}`);
  const rows = r.data;
  const kinds = r.kinds || {};
  const list = rows.length
    ? `<ul class="list notif-list">${rows.map((n) => `<li class="notif ${n.read_at ? "read" : "unread"} ${n.resolved_at ? "resolved" : ""}" data-nid="${esc(n.id)}" ${n.case_id ? `data-ncase="${esc(n.case_id)}"` : ""} ${n.ticket_id ? `data-nticket="${esc(n.ticket_id)}"` : ""} ${n.customer_id ? `data-ncust="${esc(n.customer_id)}"` : ""}>
        <span><span class="sev-dot ${esc(L14.sev[n.severity] || "")}"></span><strong>${esc(n.title)}</strong><br>
        <span class="small">${esc(n.body || "")}</span><br>
        <span class="small muted">${esc(kinds[n.kind] || n.kind)}${n.due_date ? ` · hạn ${d(n.due_date)}` : ""} · thấy lần đầu ${dt(n.first_seen_at)}${n.resolved_at ? " · đã xong" : ""}</span></span>
        <span>${n.read_at ? "" : chip("Mới", "danger")}</span></li>`).join("")}</ul>`
    : `<p class="empty">Không có việc cần nhắc. Hệ thống tính lại mỗi sáng 07:30.</p>`;
  openDrawer("Thông báo nhắc việc", `
    <div class="row-actions">
      <button class="${status === "open" ? "primary" : "secondary"} small" data-nst="open">Đang mở (${r.counts.open})</button>
      <button class="${status === "all" ? "primary" : "secondary"} small" data-nst="all">Tất cả</button>
      <button class="ghost small" id="btnReadAll">Đánh dấu đã đọc hết</button>
    </div>
    <p class="small muted">Việc được tính tự động mỗi sáng 07:30 (giờ Việt Nam) theo ca bạn phụ trách. Việc đã xử lý sẽ tự đóng ở lần chạy sau.</p>
    ${list}`);
  const body = $("drawerBody");
  body.querySelectorAll("[data-nst]").forEach((b) => b.addEventListener("click", () => openInbox(b.dataset.nst).catch(showError)));
  $("btnReadAll").addEventListener("click", async () => { await post("/api/notifications/read-all"); updateBell(); openInbox(status).catch(showError); });
  body.querySelectorAll("[data-nid]").forEach((li) => li.addEventListener("click", async () => {
    try { await post(`/api/notifications/${li.dataset.nid}/read`); } catch { /* bỏ qua */ }
    updateBell();
    if (li.dataset.ncase) openCase(li.dataset.ncase).catch(showError);
    else if (li.dataset.ncust && !li.dataset.nticket) openCustomer(li.dataset.ncust).catch(showError); /* v1.91: thông báo chỉ gắn ba mẹ */
    else if (li.dataset.nticket) openTicket(li.dataset.nticket).catch(showError);
  }));
}

/* ---------------------------------------------------------------- Chuyển giai đoạn có chặn checklist */
async function transitionWithGate(id, toStage, note, reopen) {
  try {
    const tr = await post(`/api/cases/${id}/transition`, { to_stage: toStage, note });
    const warns = (tr && tr.warnings) || [];
    toast(warns.length ? ("Đã chuyển giai đoạn. " + warns.map((w) => w.text).join(" ")) : "Đã chuyển giai đoạn"); reopen(); refresh();
  } catch (err) {
    const dta = err.data || {};
    if (!(err.status === 409 || err.status === 400) || dta.code !== "checklist_incomplete") { toast(err.message); return; }
    openModal("Chuyển sang Đã bay khi còn thiếu giấy tờ", `
      <p>Các giấy tờ bắt buộc sau chưa ở trạng thái <strong>Đã kiểm tra</strong> hoặc <strong>Không áp dụng</strong>. Có thể chuyển tiếp nếu ghi rõ lý do:</p>
      <ul class="list">${(dta.missing || []).map((g) => `<li><span>${esc(g.label)}</span>${chip(L14.ck[g.status] || g.status, L14.ckCls[g.status])}</li>`).join("")}</ul>
      <form id="fOverride" class="form-grid">
        <label class="full">Lý do (bắt buộc, ít nhất 5 ký tự, ghi vào lịch sử)<textarea name="reason" minlength="5" placeholder="Ví dụ: đã xem bản gốc tại văn phòng, bản scan sẽ bổ sung trước ngày bay"></textarea></label>
        <p class="small pv-stg-over-err" id="fOverrideErr" hidden></p>
        <div class="full row-actions"><button class="primary" type="submit">Chuyển sang Đã bay</button></div></form>`);
    const f = $("fOverride");
    if (f) f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const reason = (new FormData(f).get("reason") || "").toString().trim();
      const errEl = $("fOverrideErr");
      if (!reason || reason.length < 5) {
        if (errEl) { errEl.hidden = false; errEl.textContent = reason ? "Lý do phải rõ ràng (ít nhất 5 ký tự)." : "Cần ghi lý do khi chuyển giai đoạn mà còn thiếu giấy tờ."; }
        return;
      }
      try {
        await post(`/api/cases/${id}/transition`, { to_stage: toStage, note, override_reason: reason });
        closeModal(); toast("Đã chuyển giai đoạn, có ghi lý do vào lịch sử"); reopen(); refresh();
      } catch (e2) { modalError(e2); }
    });
  }
}

/* ---------------------------------------------------------------- Khối mới trong ca */
function rulesBlock(c) {
  const r = c.rules;
  if (!r) return "";
  const rows = (r.results || []).map((x) => `<tr><td>${esc(x.label)}</td><td>${ruleChip(x.status)}</td><td class="small">${esc(x.message)}${x.projected ? ' <span class="muted">(theo ngày dự kiến)</span>' : ""}</td></tr>`).join("");
  return `<h3>Điều kiện nhập cảnh ${ruleChip(r.status)}</h3>
    <div class="card rules-card">
      <div class="stat-row">
        <div class="stat"><div class="label">Ngày bay đang chọn</div><div class="value">${d(r.flight_date)}</div></div>
        <div class="stat"><div class="label">Ngày bay sớm nhất hợp lệ</div><div class="value">${d(r.earliest_flight)}</div><div class="small muted">${r.earliest_projected ? "Tính theo ngày dự kiến của các mốc" : r.earliest_flight ? "Theo ngày thực tế" : ""}</div></div>
        <div class="stat"><div class="label">Chưa đạt / cần chú ý</div><div class="value">${r.red} / ${r.yellow}</div></div>
      </div>
      ${rows ? `<table class="rule-table"><thead><tr><th>Quy tắc</th><th>Kết quả</th><th>Chi tiết</th></tr></thead><tbody>${rows}</tbody></table>` : `<p class="empty">Điểm đến này chưa có quy tắc.</p>`}
      <p class="disclaimer">${esc(c.rules_disclaimer || "")}</p>
    </div>`;
}

/* ---------- v2.00: dòng giấy tờ trong ca (giống hồ sơ bé) ---------- */
const CK_LOCK = ["verified", "not_applicable"];
const CK_BY = { parent: "Ba mẹ gửi", vet: "Thú y", authority: "Chi cục" };
function ckKey14(i) { return String(i.item_key || "").split("__")[0]; }
function ckGroup14(i) {
  return typeof window.pvReqGroupOf === "function" ? window.pvReqGroupOf(ckKey14(i), i.label || "") : { ic: "doc", label: i.label || "", owner: false };
}
/* hộ chiếu / CCCD của ba mẹ: tệp lưu ở dữ liệu khách (không nằm trong tệp của ca) */
function ckIsIdentity14(i) { const g = ckGroup14(i); return Boolean(g && g.ic === "passport" && g.owner); }
function ckCanSet14(cur, next) {
  if (cur === next) return false;
  if (can("checklist.verify")) return true;
  return !CK_LOCK.includes(next) && !CK_LOCK.includes(cur);
}
function ckFileKind14(a) {
  const t = String(a.content_type || "").toLowerCase(), n = String(a.file_name || "").toLowerCase();
  if (t.includes("pdf") || /\.pdf$/.test(n)) return "pdf";
  if (t.startsWith("image/") || /\.(jpe?g|png|webp|gif|heic|heif|bmp)$/.test(n)) return "img";
  return "";
}
function ckTags14(i) {
  const by = i.customer_provides ? "Ba mẹ gửi" : CK_BY[i.prepared_by] || "";
  return `${i.is_required ? `<span class="pvd-tag is-req">Bắt buộc</span>` : ""}${by ? `<span class="pvd-tag${by === "Ba mẹ gửi" ? " is-parent" : ""}">${by}</span>` : ""}${i.needs_confirm ? `<span class="pvd-tag is-warn">Cần xác nhận</span>` : ""}`;
}
function ckRow14(c, i, files, travel) {
  const st = i.status || "missing";
  const fs = (files || []).filter((f) => f.checklist_item_id === i.id);
  const g = ckGroup14(i);
  const vis = st === "not_applicable" ? "todo" : (typeof window.pvReqItemState === "function" ? window.pvReqItemState({ s: st, d: i.due_days_before_flight ?? null }, travel) : "todo");
  const icon = typeof window.pvReqIcon === "function" ? window.pvReqIcon(g.ic, st === "not_applicable" ? "todo" : vis, i.label) : "";
  const canEdit = can("checklist.edit") && canWrite();
  const canUp = canEdit && canUpload();
  const lab = esc(i.label);
  const hasView = fs.length > 0 || (ckIsIdentity14(i) && st !== "missing");
  const right = hasView
    ? `<button type="button" class="pvq-upi ${st === "verified" ? "is-ok" : "is-view"}" data-ckview="${esc(i.id)}" title="Xem tệp" aria-label="Xem tệp ${lab}">${ico("eye", 16)}</button>`
    : canUp && st !== "not_applicable"
      ? `<label class="pvq-upi${st === "missing" ? " is-need" : ""}" title="Tải ảnh / tệp lên" aria-label="Tải lên ${lab}">${ico("upload", 16)}<input type="file" hidden accept="${ACCEPT_FILES}" data-ckup="${esc(i.id)}" /></label>`
      : "";
  const seg = canEdit
    ? `<span class="pvq-seg" role="group" aria-label="Trạng thái ${lab}">${["missing", "received", "verified"].map((k) =>
      `<button type="button" class="${st === k ? `on ${k}` : ""}" data-ckset="${k}"${st !== k && !ckCanSet14(st, k) ? " disabled" : ""}${st === k ? ' aria-pressed="true"' : ""}>${esc(L14.ck[k])}</button>`).join("")}${right}</span>`
    : `<span class="pvq-pill2"><span class="pvq-st ${esc(st)}">${esc(L14.ck[st] || st)}</span>${right}</span>`;
  const files0 = fs.length ? `<span class="pvq-files" title="Đã có ${fs.length} tệp">📎 ${fs.length}</span>` : "";
  const over = vis === "over" ? `<em class="pvq-over">quá hạn</em>` : "";
  const na = st === "not_applicable" ? `<span class="pvq-st not_applicable">Không áp dụng</span>` : "";
  return `<li class="pvq-ck pvd-ck${st === "not_applicable" ? " is-na" : ""}" data-ck="${esc(i.id)}">${icon}<button type="button" class="pvd-name" data-ckinfo="${esc(i.id)}" title="${esc(i.description || "Xem chi tiết")}"><span class="pvd-l">${lab}</span>${ckTags14(i)}${na}${over}${files0}</button>${seg}</li>`;
}
/* cập nhật số "x/y đã kiểm tra" trên tiêu đề của khối (ca 1 bé hoặc từng bé) */
function ckUpdateHead14(c, row) {
  const pane = row.closest(".pvcp-pane, .pv-acc-petblock") || row.closest("#drawerBody") || document;
  const petId = pane.dataset && pane.dataset.pet ? pane.dataset.pet : null;
  const isHid = (i) => Number(i.species_hidden) === 1 || Number(i.rule_hidden) === 1 || Number(i.kind_hidden) === 1 || Number(i.tpl_hidden) === 1 || Number(i.pet_hidden) === 1;
  const items = (c.checklist || []).filter((i) => Number(i.pet_hidden) !== 1 && (!petId || (i.pet_id || c.pet_id) === petId));
  const shown = items.filter((i) => !isHid(i));
  const done = shown.filter((i) => CK_LOCK.includes(i.status)).length;
  const hiddenN = items.filter(isHid).length;
  const h = [...pane.querySelectorAll("h3")].find((n) => /Checklist giấy tờ/.test(n.textContent || ""));
  const small = h && h.querySelector(".small.muted");
  if (small) small.textContent = `${done}/${shown.length} đã kiểm tra${hiddenN ? ` · ${hiddenN} mục không áp dụng` : ""}`;
}
function ckMem14(c, item) {
  [c.checklist, state.currentCase && state.currentCase.id === c.id ? state.currentCase.checklist : null].forEach((list) => {
    if (!Array.isArray(list)) return;
    const m = list.find((x) => x.id === item.id);
    if (m && m !== item) Object.assign(m, item);
  });
}
async function ckSetStatus14(c, itemId, status) {
  const r = await patch(`/api/cases/${c.id}/checklist/${itemId}`, { status });
  const item = { ...((c.checklist || []).find((x) => x.id === itemId) || {}), ...(r.data || {}), id: itemId, status };
  ckMem14(c, item);
  return item;
}
async function ckUpload14(c, item, file) {
  const fd = new FormData();
  fd.append("file", file);
  if (typeof prepareFormDataImages === "function") await prepareFormDataImages(fd);
  fd.set("case_id", c.id); fd.set("checklist_item_id", item.id); fd.set("label", item.label || "");
  await api("/api/attachments", { method: "POST", body: fd });
  (typeof toastWithCompress === "function" ? toastWithCompress : toast)(item.status === "missing" ? "Đã tải lên · chuyển Đã nhận" : "Đã tải tệp lên", fd);
}
/* tệp của 1 mục: tệp gắn trong ca; với hộ chiếu / CCCD ba mẹ thì thêm tệp của khách + ảnh hộ chiếu đã lưu */
async function ckFilesFor14(c, item) {
  let rows = (c.attachments || []).filter((a) => a.checklist_item_id === item.id && !a.deleted_at);
  if (ckIsIdentity14(item) && c.customer_id) {
    try {
      const cf = ((await api(`/api/attachments?customer_id=${encodeURIComponent(c.customer_id)}`)).data || [])
        .filter((a) => !a.deleted_at && (String(a.label || "").startsWith(item.label) || /hộ chiếu|passport|cccd|căn cước|cmnd|tu[ỳy] thân/i.test(`${a.label || ""} ${a.file_name || ""}`)));
      rows = rows.concat(cf);
    } catch { /* */ }
    try {
      const ps = (await api(`/api/customers/${encodeURIComponent(c.customer_id)}/passports`)).data || [];
      ps.filter((x) => x.has_photo).forEach((x) => rows.push({ id: `psp:${c.customer_id}:${x.id}`, file_name: `Hộ chiếu ${x.full_name || ""}`.trim(), content_type: x.photo_content_type || "image/jpeg" }));
    } catch { /* */ }
  }
  return rows;
}
function ckPreview14(a) {
  if (a.kind === "link") { window.open(a.url, "_blank", "noopener"); return; }
  const k = ckFileKind14(a);
  if (typeof window.pvPreviewFile === "function" && k) { window.pvPreviewFile(a, k); return; }
  downloadFile(`/api/attachments/${encodeURIComponent(a.id)}/download`, a.file_name || "tep").catch((err) => toast(err.message));
}
function ckTile14(a) {
  const nm = esc(a.file_name || a.label || "Tệp");
  const id = String(a.id || "");
  const src = id.startsWith("psp:") ? (() => { const [, cid, pid] = id.split(":"); return `/api/customers/${encodeURIComponent(cid)}/passports/${encodeURIComponent(pid)}/photo?inline=1`; })()
    : `/api/attachments/${encodeURIComponent(id)}/download?inline=1`;
  const k = a.kind === "link" ? "link" : ckFileKind14(a);
  const inner = k === "img" ? `<img src="${src}" alt="${nm}" loading="lazy" />`
    : k === "pdf" ? `<span class="pvo-pdf">${ico("file", 26)}<b>PDF</b></span>`
    : `<span class="pvo-pdf">${ico(k === "link" ? "arrow" : "file", 26)}${k === "link" ? "<b>Link</b>" : ""}</span>`;
  return `<button type="button" class="pvo-thumb" data-ckprev="${esc(id)}">${inner}<span>${nm}</span></button>`;
}
/* bảng chi tiết 1 giấy tờ: mô tả, ai gửi, giờ nhận / kiểm tra, các tệp (bấm để xem ngay), tải thêm, gắn link, không áp dụng */
async function openCkSheet14(c, itemId, reopen) {
  const item = (c.checklist || []).find((x) => x.id === itemId);
  if (!item) return;
  const canEdit = can("checklist.edit") && canWrite();
  const canUp = canEdit && canUpload();
  const canVerify = can("checklist.verify") && canWrite();
  openModal(item.label, `<div class="pvq pvd-sheet" id="pvdSheet"><p class="small muted">Đang tải…</p></div>`);
  const rows = await ckFilesFor14(c, item);
  const box = $("pvdSheet");
  if (!box) return;
  const st = item.status || "missing";
  const when = [item.received_at ? `nhận ${dt(item.received_at)}` : "", item.reviewer_name ? `kiểm tra: ${esc(item.reviewer_name)} ${item.reviewed_at ? dt(item.reviewed_at) : ""}` : ""].filter(Boolean).join(" · ");
  box.innerHTML = `
    <p class="pvd-sheet-tags"><span class="pvq-st ${esc(st)}">${esc(L14.ck[st] || st)}</span>${ckTags14(item)}</p>
    ${item.description ? `<p class="small">${esc(item.description)}</p>` : ""}
    ${when ? `<p class="small muted">${when}</p>` : ""}
    ${rows.length ? `<div class="pvo-files">${rows.map(ckTile14).join("")}</div>` : `<p class="small muted">${st === "missing" ? "Chưa có tệp." : "Mục đã đánh dấu nhận nhưng chưa có tệp trong CRM."}</p>`}
    ${ckIsIdentity14(item) ? `<p class="small muted">Hộ chiếu / CCCD của ba mẹ lưu ở hồ sơ khách, dùng chung cho các ca.</p>` : ""}
    <div class="row-actions pvo-acts">
      ${canUp ? `<label class="secondary pvo-addfile">${ico("upload", 15)} ${rows.length ? "Tải thêm" : "Tải tệp lên"}<input type="file" hidden accept="${ACCEPT_FILES}" id="pvdUp" /></label>
      <button type="button" class="secondary" id="pvdLink">Gắn link</button>` : ""}
      ${canVerify && st !== "not_applicable" ? `<button type="button" class="ghost" id="pvdNa">Không áp dụng</button>` : ""}
      ${canVerify && st === "not_applicable" ? `<button type="button" class="ghost" id="pvdNaOff">Áp dụng lại</button>` : ""}
    </div>`;
  box.querySelectorAll("[data-ckprev]").forEach((b) => b.addEventListener("click", () => {
    const a = rows.find((x) => String(x.id) === b.dataset.ckprev);
    if (a) ckPreview14(a);
  }));
  const up = $("pvdUp");
  if (up) up.addEventListener("change", async () => {
    const f = up.files && up.files[0];
    if (!f) return;
    up.closest("label").classList.add("is-busy");
    try { await ckUpload14(c, item, f); closeModal(); reopen(); } catch (err) { toast(err.message || "Không tải được tệp"); up.closest("label").classList.remove("is-busy"); }
    up.value = "";
  });
  const lk = $("pvdLink");
  if (lk) lk.addEventListener("click", () => openChecklistFile(c, item.id, reopen));
  const naSet = async (s2) => {
    try { await ckSetStatus14(c, item.id, s2); closeModal(); toast(s2 === "not_applicable" ? "Đã đánh dấu không áp dụng" : "Đã áp dụng lại · Thiếu"); reopen(); } catch (err) { toast(err.message); }
  };
  const na = $("pvdNa"); if (na) na.addEventListener("click", () => naSet("not_applicable"));
  const na2 = $("pvdNaOff"); if (na2) na2.addEventListener("click", () => naSet("missing"));
}
/* gắn thao tác cho các dòng (gọi lại được: dòng đã gắn thì bỏ qua) */
function bindCkRows14(c, root, reopen) {
  root.querySelectorAll("li.pvd-ck[data-ck]").forEach((row) => {
    if (row.dataset.pvdBound) return;
    row.dataset.pvdBound = "1";
    const itemId = row.dataset.ck;
    const item = () => (c.checklist || []).find((x) => x.id === itemId) || { id: itemId };
    row.querySelectorAll("[data-ckset]").forEach((b) => b.addEventListener("click", async () => {
      const prev = item().status || "missing";
      const next = b.dataset.ckset;
      if (next === prev || !ckCanSet14(prev, next)) return;
      row.querySelectorAll("[data-ckset]").forEach((x) => { x.disabled = true; });
      try {
        const it = await ckSetStatus14(c, itemId, next);
        const files = (c.attachments || []).filter((a) => a.checklist_item_id && !a.deleted_at);
        const tmp = document.createElement("ul");
        tmp.innerHTML = ckRow14(c, it, files, c.travel_date || c.earliest_flight || "");
        const fresh = tmp.firstElementChild;
        row.replaceWith(fresh);
        bindCkRows14(c, fresh.parentElement || root, reopen);
        ckUpdateHead14(c, fresh);
        toast(`Đã cập nhật: ${L14.ck[next] || next}`);
      } catch (err) {
        toast(err.message || "Không cập nhật được");
        row.querySelectorAll("[data-ckset]").forEach((x) => { x.disabled = x.classList.contains("on") ? false : !ckCanSet14(prev, x.dataset.ckset); });
      }
    }));
    const view = row.querySelector("[data-ckview]");
    if (view) view.addEventListener("click", async () => {
      const it = item();
      /* 1 tệp xem được → mở ngay trình xem (ảnh / PDF); nhiều tệp hoặc hộ chiếu ba mẹ → bảng chi tiết */
      const fs = (c.attachments || []).filter((a) => a.checklist_item_id === itemId && !a.deleted_at);
      if (fs.length === 1 && !ckIsIdentity14(it) && (fs[0].kind === "link" || ckFileKind14(fs[0]))) { ckPreview14(fs[0]); return; }
      openCkSheet14(c, itemId, reopen).catch((err) => toast(err.message));
    });
    const info = row.querySelector("[data-ckinfo]");
    if (info) info.addEventListener("click", () => openCkSheet14(c, itemId, reopen).catch((err) => toast(err.message)));
    const inp = row.querySelector("input[data-ckup]");
    if (inp) inp.addEventListener("change", async () => {
      const f = inp.files && inp.files[0];
      if (!f) return;
      const lab = inp.closest("label");
      if (lab) lab.classList.add("is-busy");
      toast(`Đang tải ${f.name}…`);
      try { await ckUpload14(c, item(), f); reopen(); } catch (err) { toast(err.message || "Không tải được tệp"); if (lab) lab.classList.remove("is-busy"); }
      inp.value = "";
    });
  });
}

function checklistBlock(c, ckOpts) {
  ckOpts = ckOpts || {};
  const petId = ckOpts.petId || null;
  const allItems = c.checklist;
  if (!allItems) return "";
  if (ckOpts.skip) return "";
  const items = petId
    ? allItems.filter((i) => Number(i.pet_hidden) !== 1 && (i.pet_id || c.pet_id) === petId)
    : allItems.filter((i) => Number(i.pet_hidden) !== 1);
  const files = (c.attachments || []).filter((a) => a.checklist_item_id && !a.deleted_at);
  const canEdit = can("checklist.edit");
  const isHid = (i) => Number(i.species_hidden) === 1 || Number(i.rule_hidden) === 1 || Number(i.kind_hidden) === 1 || Number(i.tpl_hidden) === 1 || Number(i.pet_hidden) === 1;
  const hiddenN = items.filter(isHid).length;
  const shown = items.filter((i) => !isHid(i));
  const done = shown.filter((i) => ["verified", "not_applicable"].includes(i.status)).length;
  /* v2.00: mỗi giấy tờ một dòng như hồ sơ bé: biểu tượng + tên + 3 nút trạng thái bấm 1 lần + 👁 xem tệp / ⬆ tải lên.
     Mô tả, giờ nhận, người kiểm tra nằm trong bảng chi tiết (bấm tên giấy tờ). Mục không áp dụng gom vào 1 dòng gập. */
  const travel = c.travel_date || c.earliest_flight || "";
  const rows = shown.map((i) => ckRow14(c, i, files, travel)).join("");
  const hidRows = items.filter(isHid).map((i) => {
    const bySpecies = Number(i.species_hidden) === 1;
    const byKind = Number(i.kind_hidden) === 1;
    const byTpl = Number(i.tpl_hidden) === 1;
    const hidLab = byTpl ? "Ẩn theo template" : byKind ? "Ẩn theo loại ca" : bySpecies ? "Ẩn theo loài" : "Không áp dụng cho nước này";
    const hidHint = byTpl ? "Không thuộc template đang áp dụng cho ca. Mục được giữ lại; đổi lại điểm đến hoặc loại ca sẽ khôi phục trạng thái cũ." : byKind ? "Không thuộc loại ca hiện tại (Ca xuất / Ca nhập / nội địa). Mục được giữ lại; đổi loại ca sẽ khôi phục trạng thái cũ." : bySpecies ? "Không áp dụng cho loài của bé hiện tại. Mục được giữ lại, đổi lại loài sẽ khôi phục trạng thái cũ." : "Đã bỏ khỏi yêu cầu của nước đến. Mục được giữ lại cùng trạng thái cũ.";
    return `<li class="pvq-ck pvd-ck ck-hidden" data-ck-hid="${esc(i.id)}" title="${esc(hidHint)}"><span class="pvq-ck-l">${esc(i.label)}</span><span class="crm-pill ck-hidden-pill">${hidLab}</span></li>`;
  }).join("");
  const sid = petId ? ` data-ck-pet="${esc(petId)}"` : "";
  const idS = petId ? `-${esc(petId)}` : "";
  return `<h3${sid}>Checklist giấy tờ${c.applied_checklist_template_name ? ` · ${esc(c.applied_checklist_template_name)}` : ""} <span class="small muted">${done}/${shown.length} đã kiểm tra${hiddenN ? ` · ${hiddenN} mục không áp dụng` : ""}</span></h3>
    ${items.length ? `${shown.length ? `<ul class="pvq-cks pvd-cks">${rows}</ul>` : ""}${hiddenN ? `<details class="pvd-hid"><summary>${hiddenN} mục không áp dụng cho ca này</summary><ul class="pvq-cks pvd-cks">${hidRows}</ul></details>` : ""}`
      : `<p class="empty">Chưa có checklist cho ca này.</p>`}
    ${canEdit ? `<div class="row-actions">
      <button class="secondary small" id="btnCkSync${idS}" data-ck-sync${sid}>${items.length ? "Cập nhật theo yêu cầu mới" : "Tạo checklist theo điểm đến"}</button>
      <button class="secondary small" id="btnCkRequest${idS}" data-ck-request${sid}>Xin giấy tờ</button>
      <input id="ckLabel${idS}" data-ck-label placeholder="Giấy tờ khác"${sid} /><label class="small"><input type="checkbox" id="ckCust${idS}" data-ck-cust${sid} /> Ba mẹ gửi</label><button class="secondary small" id="btnCkAdd${idS}" data-ck-add${sid}>Thêm giấy tờ</button>
    </div>` : ""}
    <p class="small muted">Chỉ chuyển sang giai đoạn Bay khi mọi giấy tờ bắt buộc đã kiểm tra hoặc không áp dụng.</p>`;
}

function flightsBlock(c) {
  const segs = c.flight_segments;
  if (!segs) return "";
  const canEdit = can("flights.edit");
  const rows = segs.map((s) => `<tr>
      <td><strong>${esc(s.origin || "?")} → ${esc(s.destination || "?")}</strong><br><span class="small muted">${esc(s.airline_code || "")}${esc(s.flight_number || "")} · ${d(s.depart_date)}${s.depart_time ? " " + esc(s.depart_time) : ""}</span></td>
      <td>${esc(L14.mode[s.travel_mode] || "—")}<br><span class="small muted">${s.total_weight_kg != null ? `${s.total_weight_kg} kg gồm lồng` : ""}${s.volumetric_kg != null ? ` · quy đổi ${s.volumetric_kg} kg` : ""}</span>${s.crate_length_cm ? `<br><span class="small muted">Lồng ${s.crate_length_cm}×${s.crate_width_cm}×${s.crate_height_cm} cm</span>` : ""}</td>
      <td>${chip(L14.space[s.space_status] || s.space_status, L14.spaceCls[s.space_status])}<br><span class="small muted">${s.space_request_date ? "xin ngày " + d(s.space_request_date) : ""}${s.space_ref ? " · " + esc(s.space_ref) : ""}</span></td>
      <td>${s.owner_ticket_status ? chip(L14.tix[s.owner_ticket_status] || s.owner_ticket_status, L14.tixCls[s.owner_ticket_status] || "") : (s.owner_pnr || s.owner_eticket ? chip("Vé máy bay", "info") : "")}
        ${s.owner_pnr ? `<br>PNR <strong>${esc(s.owner_pnr)}</strong>` : ""}
        ${s.owner_eticket ? `<br><span class="small">Số vé ${esc(s.owner_eticket)}</span>` : ""}
        ${s.owner_cabin_class ? `<br><span class="small">${esc(L14.cabin[s.owner_cabin_class] || s.owner_cabin_class)}${s.owner_baggage ? " · " + esc(s.owner_baggage) : ""}</span>` : (s.owner_baggage ? `<br><span class="small">${esc(s.owner_baggage)}</span>` : "")}
        ${s.owner_ticket_price != null ? `<br><span class="small">${typeof money === "function" ? money(s.owner_ticket_price, s.owner_ticket_currency || "VND") : esc(s.owner_ticket_price)}</span>` : ""}
        ${s.has_ticket_file || s.ticket_r2_key ? `<br><a href="#" class="small" data-tixfile="${esc(s.id)}" data-name="${esc(s.ticket_file_name || "ve-may-bay")}">Xem vé máy bay</a>` : ""}
        ${!s.owner_pnr && !s.owner_eticket && !s.owner_ticket_status ? `<span class="small">Hạn xuất vé ${d(s.ticketing_deadline)}</span>` : (s.ticketing_deadline && !s.owner_pnr ? `<br><span class="small">Hạn xuất vé ${d(s.ticketing_deadline)}</span>` : "")}</td>
      <td>${canEdit ? `<button class="small ghost" data-segedit="${esc(s.id)}">Sửa</button>` : ""}</td></tr>
      ${(s.warnings || []).length ? `<tr class="seg-warn"><td colspan="5">${s.warnings.map((w) => `<div class="small ${w.severity === "danger" ? "txt-danger" : "txt-warn"}">${esc(w.message)}</div>`).join("")}</td></tr>` : ""}`).join("");
  return `<h3>Chặng bay, chỗ cho bé và vé máy bay ba mẹ</h3>
    ${segs.length ? `<table class="seg-table"><thead><tr><th>Chặng</th><th>Hình thức</th><th>Chỗ cho bé</th><th>Vé ba mẹ</th><th></th></tr></thead><tbody>${rows}</tbody></table>` : `<p class="empty">Chưa có chặng bay.</p>`}
    ${canEdit ? `<div class="row-actions"><button class="secondary small" id="btnSegAdd">Thêm chặng bay</button></div>` : ""}`;
}

function quotesBlock(c) {
  const qs = c.quotes;
  if (!qs) return "";
  const manage = can("quotes.manage");
  const rows = qs.map((q) => `<tr>
      <td><strong>${esc(q.quote_number)}</strong> v${q.version}<br><span class="small muted">${esc(q.created_by_name || "")} · ${dt(q.created_at)}</span></td>
      <td>${chip(L14.quote[q.status] || q.status, L14.quoteCls[q.status])}</td>
      <td class="num">${money(q.total, q.currency)}${q.currency !== "VND" && q.total_vnd != null ? `<br><span class="small muted">≈ ${money(q.total_vnd)}</span>` : ""}</td>
      <td class="small">${q.issue_date ? `${d(q.issue_date)} → ${d(q.valid_until)}` : "—"}</td>
      <td class="att-actions">
        ${q.pdf_attachment_id ? `<a href="#" data-attdl="${esc(q.pdf_attachment_id)}" data-name="${esc(q.quote_number)}-v${q.version}.pdf">PDF</a>` : ""}
        ${q.contract_attachment_id ? `<a href="#" data-attdl="${esc(q.contract_attachment_id)}" data-name="${esc(q.contract_number)}.pdf">Hợp đồng ${esc(q.contract_number)}</a>` : ""}
        ${manage && q.status === "draft" ? `<button class="small secondary" data-qedit="${esc(q.id)}">Sửa</button><button class="small primary" data-qissue="${esc(q.id)}">Phát hành</button>` : ""}
        ${manage && q.status === "issued" ? `<button class="small secondary" data-qaccept="${esc(q.id)}">Ba mẹ đồng ý</button>` : ""}
        ${manage && ["issued", "accepted"].includes(q.status) ? `<button class="small secondary" data-qcontract="${esc(q.id)}">${q.contract_attachment_id ? "Lập lại hợp đồng" : "Lập hợp đồng"}</button>` : ""}
        ${manage && ["draft", "issued"].includes(q.status) ? `<button class="small ghost" data-qcancel="${esc(q.id)}">Hủy</button>` : ""}
      </td></tr>`).join("");
  return `<h3>Báo giá và hợp đồng</h3>
    ${qs.length ? `<table class="q-table"><thead><tr><th>Số</th><th>Trạng thái</th><th class="num">Tổng</th><th>Hiệu lực</th><th></th></tr></thead><tbody>${rows}</tbody></table>` : `<p class="empty">Chưa có báo giá.</p>`}
    ${manage ? `<div class="row-actions"><button class="secondary small" id="btnQuoteNew">${qs.length ? "Tạo phiên bản mới" : "Lập báo giá"}</button><span class="small muted">PDF lưu vào tệp của ca. Phát hành sẽ cập nhật số báo giá của ca.</span></div>` : ""}`;
}

function portalBlock(c) {
  const toks = c.portal_tokens;
  if (!toks) return "";
  const active = toks.find((t) => !t.revoked_at);
  return `<h3>Link tra cứu cho ba mẹ</h3>
    <div class="card portal-card">
      ${active ? `<p>Đang dùng link kết thúc bằng <code>...${esc(active.token_hint)}</code> · tạo ${dt(active.created_at)} bởi ${esc(active.created_by_name || "")}${active.expires_at ? ` · hết hạn ${d(active.expires_at)}` : ""} · ${active.view_count} lượt xem${active.last_viewed_at ? `, lần cuối ${dt(active.last_viewed_at)}` : ""}</p>
        <div class="row-actions">${canMoney() ? `<label class="small"><input type="checkbox" id="ptMoney" ${active.show_money ? "checked" : ""} /> Hiện báo giá và thanh toán trên link</label>` : ""}
        <button class="secondary small" id="btnPortalNew">Tạo link mới (thu hồi link cũ)</button><button class="danger small" id="btnPortalRevoke" data-tid="${esc(active.id)}">Thu hồi</button></div>`
        : `<p class="small muted">Chưa có link đang dùng. Link chỉ hiện tên bé, giai đoạn, mốc sắp tới và giấy tờ ba mẹ cần gửi; không hiện tên nhân viên và ghi chú nội bộ.</p>
        <div class="row-actions">${canMoney() ? `<label class="small"><input type="checkbox" id="ptMoneyNew" /> Hiện báo giá và thanh toán</label>` : ""}<select id="ptDays"><option value="">Không hết hạn</option><option value="30">30 ngày</option><option value="90" selected>90 ngày</option><option value="180">180 ngày</option></select><button class="primary small" id="btnPortalNew">Tạo link tra cứu</button></div>`}
      <div id="portalOnce"></div>
      ${toks.filter((t) => t.revoked_at).length ? `<p class="small muted">${toks.filter((t) => t.revoked_at).length} link cũ đã thu hồi.</p>` : ""}
    </div>`;
}

function caseV14Html(c) {
  if (isPartner()) return "";
  const perPet = Array.isArray(c.case_pets) && c.case_pets.length > 0;
  return [rulesBlock(c), perPet ? "" : checklistBlock(c), flightsBlock(c), quotesBlock(c), portalBlock(c)].join("");
}

function bindChecklistBlock(c, body, reopen) {
  if (!body || isPartner()) return;
  const id = c.id;
  bindCkRows14(c, body, reopen);
  const ckSync = async () => {
    try {
      const r = await post(`/api/cases/${id}/checklist/init`);
      const d = r.data || {};
      const parts = [d.created ? `thêm ${d.created} mục` : "", d.hidden ? `ẩn ${d.hidden} mục không áp dụng cho loài này` : "", d.restored ? `khôi phục ${d.restored} mục` : ""].filter(Boolean);
      toast(parts.length ? `Đã cập nhật checklist: ${parts.join(", ")}. Không xóa mục nào.` : "Checklist đã khớp yêu cầu hiện tại. Không thêm, không xóa mục.");
      reopen();
    } catch (err) { toast(err.message); }
  };
  const bound = new Set();
  const bindOnce = (nodes, fn) => nodes.forEach((b) => { if (bound.has(b) || b.dataset.ckBound) return; bound.add(b); b.dataset.ckBound = "1"; b.addEventListener("click", fn); });
  bindOnce(body.querySelectorAll("[data-ck-sync], #btnCkSync, #btnCkSpecies"), ckSync);
  bindOnce(body.querySelectorAll("[data-ck-request], #btnCkRequest"), async () => { try { await openXinHoSo(c); } catch (err) { toast(err.message); } });
  bindOnce(body.querySelectorAll("[data-ck-add], #btnCkAdd"), async (e) => {
    const b = e.currentTarget;
    const pane = b.closest(".pvcp-pane");
    const petId = b.getAttribute("data-ck-pet") || (pane && pane.dataset.pet) || "";
    const labelEl = (pane && pane.querySelector("[data-ck-label]")) || $("ckLabel");
    const custEl = (pane && pane.querySelector("[data-ck-cust]")) || $("ckCust");
    const label = labelEl && labelEl.value ? labelEl.value.trim() : "";
    if (!label) return;
    const payload = { label, customer_provides: !!(custEl && custEl.checked) };
    if (petId) payload.pet_id = petId;
    try { await post(`/api/cases/${id}/checklist`, payload); reopen(); } catch (err) { toast(err.message); }
  });
}

function bindCaseV14(c, body, reopen) {
  if (isPartner()) return;
  const id = c.id;
  const on = (bid, fn) => { const b = $(bid); if (b) b.addEventListener("click", fn); };
  bindChecklistBlock(c, body, reopen);
  on("btnSegAdd", () => openSegmentForm(c, null, reopen));
  body.querySelectorAll("[data-segedit]").forEach((b) => b.addEventListener("click", () => openSegmentForm(c, (c.flight_segments || []).find((s) => s.id === b.dataset.segedit), reopen)));
  body.querySelectorAll("[data-tixfile]").forEach((a) => a.addEventListener("click", (e) => {
    e.preventDefault();
    const path = `/api/cases/${c.id}/flights/${a.dataset.tixfile}/ticket-file?inline=1`;
    if (typeof openFilePreview === "function") openFilePreview(path, a.dataset.name || "ve-may-bay").catch((err) => toast(err.message));
    else downloadFile(path, a.dataset.name).catch((err) => toast(err.message));
  }));
  on("btnQuoteNew", async () => {
    try { const r = await post(`/api/cases/${id}/quotes`, {}); openQuoteEditor(c, r.data, reopen); } catch (err) { toast(err.message); }
  });
  body.querySelectorAll("[data-qedit]").forEach((b) => b.addEventListener("click", async () => {
    const r = await api(`/api/cases/${id}/quotes`);
    openQuoteEditor(c, r.data.find((q) => q.id === b.dataset.qedit), reopen);
  }));
  const qact = (sel, path, okMsg, confirmMsg) => body.querySelectorAll(sel).forEach((b) => b.addEventListener("click", async () => {
    if (confirmMsg && !(await pvConfirm(confirmMsg))) return;
    b.disabled = true;
    try { await post(`/api/cases/${id}/quotes/${b.getAttribute(sel.slice(1, -1))}/${path}`, {}); toast(okMsg); reopen(); refresh(); } catch (err) { toast(err.message); b.disabled = false; }
  }));
  qact("[data-qissue]", "issue", "Đã phát hành báo giá, PDF đã lưu vào tệp ca", "Phát hành báo giá? Báo giá sẽ khóa sửa, tạo PDF và cập nhật số báo giá của ca.");
  qact("[data-qaccept]", "accept", "Đã ghi nhận ba mẹ đồng ý");
  qact("[data-qcontract]", "contract", "Đã lập hợp đồng PDF");
  qact("[data-qcancel]", "cancel", "Đã hủy báo giá", "Hủy báo giá này?");
  on("btnPortalNew", async () => {
    const existing = (c.portal_tokens || []).find((t) => !t.revoked_at);
    if (existing && !(await pvConfirm("Tạo link mới sẽ thu hồi link cũ. Ba mẹ cần nhận link mới. Tiếp tục?"))) return;
    try {
      const r = await post(`/api/cases/${id}/portal`, {
        show_money: $("ptMoneyNew") ? $("ptMoneyNew").checked : existing ? Boolean(existing.show_money) : false,
        expires_days: $("ptDays") && $("ptDays").value ? Number($("ptDays").value) : undefined,
      });
      await reopen();
      const box = $("portalOnce");
      if (box) {
        box.innerHTML = `<div class="callout warn"><strong>Link chỉ hiện một lần.</strong> Sao chép và gửi cho ba mẹ qua Zalo / email.<div class="row-actions"><input class="grow mono" id="ptUrl" readonly value="${esc(r.data.url)}" /><button class="primary small" id="btnPtCopy">Sao chép</button></div></div>`;
        $("btnPtCopy").addEventListener("click", async () => { $("ptUrl").select(); try { await navigator.clipboard.writeText(r.data.url); } catch { document.execCommand("copy"); } toast("Đã sao chép link"); });
      }
    } catch (err) { toast(err.message); }
  });
  on("btnPortalRevoke", async (e) => {
    if (!(await pvConfirm("Thu hồi link? Ba mẹ sẽ không mở được link này nữa."))) return;
    try { await api(`/api/cases/${id}/portal/${e.target.dataset.tid}`, { method: "DELETE" }); toast("Đã thu hồi link"); reopen(); } catch (err) { toast(err.message); }
  });
  const pm = $("ptMoney");
  if (pm) pm.addEventListener("change", async () => {
    const active = (c.portal_tokens || []).find((t) => !t.revoked_at);
    try { await patch(`/api/cases/${id}/portal/${active.id}`, { show_money: pm.checked }); toast(pm.checked ? "Link sẽ hiện tiền" : "Link đã ẩn tiền"); } catch (err) { toast(err.message); pm.checked = !pm.checked; }
  });
}

function openChecklistFile(c, itemId, reopen) {
  const item = (c.checklist || []).find((i) => i.id === itemId);
  openModal(`Gắn tệp: ${item ? item.label : ""}`, `
    <form id="fCkUp" class="form-grid"><label class="full">Tệp<input type="file" name="file" accept="${ACCEPT_FILES}" required /></label>
      <div class="full row-actions"><button class="primary" type="submit">Tải lên</button></div></form>
    <form id="fCkLink" class="form-grid"><label class="full">Hoặc link (Tally, Google Drive...)<input type="url" name="url" required /></label>
      <div class="full row-actions"><button class="secondary" type="submit">Gắn link</button></div></form>
    <p class="small muted">Mục đang thiếu sẽ chuyển sang Đã nhận. Nhân viên Giấy tờ kiểm tra rồi đánh dấu Đã kiểm tra.</p>`);
  $("fCkUp").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    if (typeof prepareFormDataImages === "function") await prepareFormDataImages(fd);
    fd.set("case_id", c.id); fd.set("checklist_item_id", itemId); fd.set("label", item ? item.label : "");
    try { await api("/api/attachments", { method: "POST", body: fd }); closeModal(); (typeof toastWithCompress === "function" ? toastWithCompress : toast)("Đã tải tệp", fd); reopen(); } catch (err) { modalError(err); }
  });
  $("fCkLink").addEventListener("submit", async (e) => {
    e.preventDefault();
    try { await post("/api/attachments", { kind: "link", case_id: c.id, checklist_item_id: itemId, url: new FormData(e.target).get("url"), label: item ? item.label : null }); closeModal(); toast("Đã gắn link"); reopen(); } catch (err) { modalError(err); }
  });
}

function openSegmentForm(c, s, reopen) {
  s = s || {};
  const v = (k) => esc(s[k] ?? "");
  openModal(s.id ? "Sửa chặng bay" : "Thêm chặng bay", `
    <form id="fSeg" class="form-grid">
      <label>Từ (IATA)<input name="origin" value="${v("origin") || esc(c.origin_airport || "")}" placeholder="SGN" /></label>
      <label>Đến (IATA)<input name="destination" value="${v("destination") || esc(c.destination_airport || "")}" placeholder="CDG" /></label>
      <label>Hãng<input name="airline_code" value="${v("airline_code") || esc(c.airline_code || "")}" placeholder="AF" /></label>
      <label>Số hiệu<input name="flight_number" value="${v("flight_number")}" placeholder="257" /></label>
      <label>Ngày bay<input type="date" name="depart_date" value="${v("depart_date") || esc(c.travel_date || "")}" /></label>
      <label>Giờ bay<input type="time" name="depart_time" value="${v("depart_time")}" /></label>
      <label>Hình thức<select name="travel_mode">${opt(L14.mode, s.travel_mode || c.pet_travel_mode || "tbd")}</select></label>
      <label>Cân nặng bé (kg)<input type="number" step="0.1" min="0" name="pet_weight_kg" value="${v("pet_weight_kg")}" /></label>
      <label>Lồng dài (cm)<input type="number" min="0" name="crate_length_cm" value="${v("crate_length_cm")}" /></label>
      <label>Lồng rộng (cm)<input type="number" min="0" name="crate_width_cm" value="${v("crate_width_cm")}" /></label>
      <label>Lồng cao (cm)<input type="number" min="0" name="crate_height_cm" value="${v("crate_height_cm")}" /></label>
      <label>Cân lồng (kg)<input type="number" step="0.1" min="0" name="crate_weight_kg" value="${v("crate_weight_kg")}" /></label>
      <label>Trạng thái chỗ cho bé<select name="space_status">${opt(L14.space, s.space_status || "not_requested")}</select></label>
      <label>Ngày xin chỗ<input type="date" name="space_request_date" value="${v("space_request_date")}" /></label>
      <label>Mã xác nhận chỗ<input name="space_ref" value="${v("space_ref")}" /></label>
      <label>Hạn xuất vé<input type="date" name="ticketing_deadline" value="${v("ticketing_deadline")}" /></label>
      <p class="full small muted" style="margin:4px 0 0">Vé máy bay của ba mẹ (cùng chặng với chỗ PETC/AVIH của bé)</p>
      <label>Mã đặt chỗ (PNR)<input name="owner_pnr" value="${v("owner_pnr")}" /></label>
      <label>Số vé điện tử (13 số)<input name="owner_eticket" value="${v("owner_eticket")}" inputmode="numeric" maxlength="13" placeholder="0001234567890" /></label>
      <label>Hạng<select name="owner_cabin_class">${opt(L14.cabin, s.owner_cabin_class || "", "Chưa ghi")}</select></label>
      <label>Hành lý<input name="owner_baggage" value="${v("owner_baggage")}" placeholder="23 kg x 2" /></label>
      <label>Trạng thái vé<select name="owner_ticket_status">${opt(L14.tix, s.owner_ticket_status || "", "Chưa ghi")}</select></label>
      <label>Giá vé<input type="number" min="0" step="1" name="owner_ticket_price" value="${v("owner_ticket_price")}" /></label>
      <label>Tiền tệ<input name="owner_ticket_currency" value="${v("owner_ticket_currency") || "VND"}" maxlength="6" /></label>
      <label class="full">Tệp vé máy bay (PDF / ảnh)<input type="file" name="ticket_file" accept=".pdf,.jpg,.jpeg,.png,.heic,.heif" /></label>
      ${s.has_ticket_file || s.ticket_r2_key ? `<p class="full small muted">Đã có tệp${s.ticket_file_name ? ": " + esc(s.ticket_file_name) : ""}. Chọn tệp mới để thay.</p>` : ""}
      <label class="full">Ghi chú nội bộ<input name="notes" value="${v("notes")}" /></label>
      <div class="full row-actions"><button class="primary" type="submit">Lưu chặng</button>${s.id ? `<button class="danger" type="button" id="btnSegDel">Xóa chặng</button>` : ""}</div>
    </form>`);
  $("fSeg").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const file = fd.get("ticket_file");
    fd.delete("ticket_file");
    const b = Object.fromEntries(fd);
    Object.keys(b).forEach((k) => { if (b[k] === "") delete b[k]; });
    try {
      let sid = s.id;
      if (sid) await patch(`/api/cases/${c.id}/flights/${sid}`, b);
      else {
        const r = await post(`/api/cases/${c.id}/flights`, b);
        sid = r.data && r.data.id;
      }
      if (file instanceof File && file.size && sid) {
        const up = new FormData();
        up.set("file", file);
        if (typeof prepareFormDataImages === "function") await prepareFormDataImages(up);
        await api(`/api/cases/${c.id}/flights/${sid}/ticket-file`, { method: "POST", body: up });
      }
      closeModal(); toast("Đã lưu chặng bay và vé máy bay"); reopen();
    } catch (err) { modalError(err); }
  });
  const del = $("btnSegDel");
  if (del) del.addEventListener("click", async () => {
    if (!(await pvConfirm("Xóa chặng bay này?"))) return;
    try { await api(`/api/cases/${c.id}/flights/${s.id}`, { method: "DELETE" }); closeModal(); reopen(); } catch (err) { modalError(err); }
  });
}

function openQuoteEditor(c, q, reopen) {
  if (!q) return;
  const items = (q.items || JSON.parse(q.items_json || "[]")).map((x) => ({ ...x }));
  const row = (it, i) => `<tr data-i="${i}"><td><input data-k="label" value="${esc(it.label)}" class="grow" /><input data-k="note" value="${esc(it.note || "")}" placeholder="Ghi chú (không bắt buộc)" class="small-input" /></td>
    <td><input data-k="qty" type="number" min="0" step="1" value="${esc(it.qty)}" style="width:64px" /></td>
    <td><input data-k="unit_price" type="number" min="0" step="0.01" value="${esc(it.unit_price)}" style="width:130px" /></td>
    <td class="num" data-line>${money(it.qty * it.unit_price, q.currency)}</td><td><button type="button" class="small ghost" data-rm="${i}">Bỏ</button></td></tr>`;
  openModal(`Báo giá ${q.quote_number} v${q.version} (nháp)`, `
    <form id="fQuote">
      <div class="form-grid">
        <label>Tiền tệ<select name="currency">${["VND", "USD", "EUR"].map((x) => `<option ${x === q.currency ? "selected" : ""}>${x}</option>`).join("")}</select></label>
        <label>Hiệu lực đến (để trống: tự tính khi phát hành)<input type="date" name="valid_until" value="${esc(q.valid_until || "")}" /></label>
      </div>
      <table class="q-edit"><thead><tr><th>Hạng mục</th><th>SL</th><th>Đơn giá</th><th class="num">Thành tiền</th><th></th></tr></thead><tbody id="qRows">${items.map(row).join("")}</tbody></table>
      <div class="row-actions"><button type="button" class="secondary small" id="qAdd">Thêm hạng mục</button></div>
      <div class="form-grid">
        <label>Giảm trừ<input type="number" min="0" step="0.01" name="discount" value="${esc(q.discount || 0)}" /></label>
        <label>Tổng<input id="qTotal" readonly /></label>
        <label class="full">Ghi chú in trên báo giá<textarea name="notes">${esc(q.notes || "")}</textarea></label>
        <label class="full">Điều khoản<textarea name="terms">${esc(q.terms || "")}</textarea></label>
      </div>
      <p class="small muted">Không dùng các từ: "an toàn", "đảm bảo", "bảo đảm", "100%" và tên đối tác cấp trên; hệ thống sẽ chặn khi lưu. Ngoại tệ được quy đổi VND theo tỷ giá ngày phát hành.</p>
      <div class="row-actions"><button class="primary" type="submit">Lưu nháp</button><button class="secondary" type="button" id="qSaveIssue">Lưu và phát hành PDF</button></div>
    </form>`);
  const form = $("fQuote");
  const read = () => [...form.querySelectorAll("#qRows tr")].map((tr) => {
    const g = (k) => tr.querySelector(`[data-k=${k}]`).value;
    return { label: g("label"), note: g("note") || null, qty: Number(g("qty") || 0), unit_price: Number(g("unit_price") || 0) };
  });
  const recalc = () => {
    const cur = form.currency.value;
    const its = read();
    form.querySelectorAll("#qRows tr").forEach((tr, i) => { tr.querySelector("[data-line]").textContent = money(its[i].qty * its[i].unit_price, cur); });
    const sub = its.reduce((a, x) => a + x.qty * x.unit_price, 0);
    $("qTotal").value = money(Math.max(0, sub - Number(form.discount.value || 0)), cur);
  };
  const rebind = () => {
    form.querySelectorAll("#qRows input").forEach((i) => i.addEventListener("input", recalc));
    form.querySelectorAll("[data-rm]").forEach((b) => b.addEventListener("click", () => { b.closest("tr").remove(); recalc(); }));
  };
  $("qAdd").addEventListener("click", () => { $("qRows").insertAdjacentHTML("beforeend", row({ label: "", qty: 1, unit_price: 0 }, Date.now())); rebind(); });
  form.discount.addEventListener("input", recalc);
  form.currency.addEventListener("change", recalc);
  rebind(); recalc();
  const save = async () => {
    const b = { currency: form.currency.value, valid_until: form.valid_until.value || null, discount: Number(form.discount.value || 0), notes: form.notes.value, terms: form.terms.value, items: read().filter((x) => x.label.trim()) };
    await patch(`/api/cases/${c.id}/quotes/${q.id}`, b);
  };
  form.addEventListener("submit", async (e) => { e.preventDefault(); try { await save(); closeModal(); toast("Đã lưu nháp báo giá"); reopen(); } catch (err) { modalError(err); } });
  $("qSaveIssue").addEventListener("click", async () => {
    try { await save(); await post(`/api/cases/${c.id}/quotes/${q.id}/issue`, {}); closeModal(); toast("Đã phát hành, PDF đã lưu vào tệp ca"); reopen(); refresh(); } catch (err) { modalError(err); }
  });
}

/* ---------------------------------------------------------------- Tổng quan */
function dashboardV14Cards(x) {
  const cards = [];
  if (x.compliance) {
    const cc = x.compliance.counts;
    const list = x.compliance.list.length
      ? `<table><thead><tr><th>Ca</th><th>Bé</th><th>Kết quả</th><th>Ngày bay / sớm nhất</th></tr></thead><tbody>${x.compliance.list.map((r) =>
          `<tr class="clickable" data-case="${esc(r.case_id)}"><td>${esc(r.case_number)}</td><td>${esc(r.pet_name)}<br><span class="small muted">${esc(r.destination || "")}</span></td><td>${ruleChip(r.rule_status)}<br><span class="small">${esc(r.issue || "")}</span></td><td>${d(r.travel_date)}<br><span class="small muted">sớm nhất ${d(r.earliest_flight)}</span></td></tr>`).join("")}</tbody></table>`
      : `<p class="empty">Không có ca vướng điều kiện nhập cảnh.</p>`;
    cards.push(`<div class="card"><div class="card-head"><h2>Điều kiện nhập cảnh</h2><span>${chip(`Chưa đạt ${cc.red}`, "danger")} ${chip(`Chú ý ${cc.yellow}`, "warn")} ${chip(`Đạt ${cc.green}`, "ok")}</span></div>${list}<p class="disclaimer">Kết quả tự tính để nhắc việc; nhân viên phải kiểm tra lại quy định hiện hành.</p></div>`);
  }
  if (x.flights_not_ready) {
    cards.push(`<div class="card"><div class="card-head"><h2>Bay trong 7 ngày, chưa sẵn sàng</h2></div>${x.flights_not_ready.length
      ? `<ul class="list">${x.flights_not_ready.map((r) => `<li class="clickable" data-case="${esc(r.case_id)}"><span><strong>${esc(r.case_number)}</strong> ${esc(r.pet_name)} · bay ${d(r.travel_date)}<br><span class="small muted">${r.checklist_open ? `${r.checklist_open} giấy tờ chưa kiểm tra` : ""}${r.rule_status === "red" ? " · chưa đạt điều kiện nhập cảnh" : ""}</span></span>${ruleChip(r.rule_status)}</li>`).join("")}</ul>`
      : `<p class="empty">Các ca bay 7 ngày tới đã sẵn sàng.</p>`}</div>`);
  }
  if (x.segment_alerts) {
    cards.push(`<div class="card"><div class="card-head"><h2>Chỗ cho bé và hạn xuất vé</h2><a href="#calendar">Mở lịch</a></div>${x.segment_alerts.length
      ? `<ul class="list">${x.segment_alerts.map((w) => `<li class="clickable" data-case="${esc(w.case_id)}"><span><strong>${esc(w.case_number)}</strong> ${esc(w.pet_name)}<br><span class="small">${esc(w.message)}</span></span>${chip(w.due_date ? d(w.due_date) : "Cần xử lý", w.severity === "danger" ? "danger" : "warn")}</li>`).join("")}</ul>`
      : `<p class="empty">Không có cảnh báo chặng bay.</p>`}</div>`);
  }
  return cards;
}

/* ---------------------------------------------------------------- Quản trị v1.4 */
async function adminRules(box) {
  const res = await api("/api/destination-rules");
  const { rules, types, disclaimer } = res.data;
  const manage = can("rules.manage");
  const byDst = {};
  rules.forEach((r) => { (byDst[r.country_name] = byDst[r.country_name] || []).push(r); });
  box.innerHTML = `
    <div class="card">
      <h2 style="margin-top:0">Quy tắc điểm đến</h2>
      <div class="callout warn"><strong>Lưu ý:</strong> ${esc(disclaimer)}</div>
      ${manage ? `<div class="row-actions"><textarea id="ruleDisc" class="grow" style="min-height:50px">${esc(disclaimer)}</textarea><button class="secondary small" id="btnDisc">Lưu lời nhắc</button></div>` : ""}
      ${Object.entries(byDst).map(([dst, list]) => `<h3>${esc(dst)}</h3>
        <table class="rule-admin"><thead><tr><th>Quy tắc</th><th>Loại</th><th>Tham số</th><th>Loài</th><th>Mức</th><th>Bật</th>${manage ? "<th></th>" : ""}</tr></thead><tbody>
        ${list.map((r) => `<tr data-rule="${esc(r.id)}"><td><strong>${esc(r.label)}</strong><br><span class="small muted">${esc(r.description || "")}</span>${r.source_note ? `<br><span class="small">Nguồn: ${esc(r.source_note)}</span>` : ""}</td>
          <td class="small">${esc(L14.ruleType[r.rule_type] || r.rule_type)}</td>
          <td>${manage ? `<input class="mono" data-f="params" value="${esc(r.params_json)}" />` : `<code>${esc(r.params_json)}</code>`}<br><span class="small muted">${esc(Object.entries((types[r.rule_type] || {}).params || {}).map(([k, v]) => `${k}: ${v}`).join("; "))}</span></td>
          <td>${esc(L.species[r.species] || "Mọi loài")}</td><td>${chip(r.severity === "red" ? "Đỏ" : "Vàng", r.severity === "red" ? "danger" : "warn")}</td>
          <td>${manage ? `<input type="checkbox" data-f="is_active" ${r.is_active ? "checked" : ""} />` : r.is_active ? "Có" : "Không"}</td>
          ${manage ? `<td><button class="small secondary" data-rsave="${esc(r.id)}">Lưu</button></td>` : ""}</tr>`).join("")}
        </tbody></table>`).join("")}
      ${manage ? `<h3>Thêm quy tắc</h3><form id="fRule" class="form-grid">
        <label>Điểm đến<select name="destination_template_id">${state.destinations.map((x) => `<option value="${esc(x.id)}">${esc(x.country_name)}</option>`).join("")}</select></label>
        <label>Loại<select name="rule_type">${opt(Object.fromEntries(Object.keys(types).map((k) => [k, L14.ruleType[k] || k])), "milestone_required")}</select></label>
        <label class="full">Tên quy tắc<input name="label" required /></label>
        <label>Tham số (JSON)<input name="params" class="mono" value="{}" /></label>
        <label>Loài<select name="species">${opt({ all: "Mọi loài", dog: "Chó", cat: "Mèo", other: "Khác" }, "all")}</select></label>
        <label>Mức<select name="severity"><option value="red">Đỏ</option><option value="yellow">Vàng</option></select></label>
        <label class="full">Nguồn / văn bản tham chiếu<input name="source_note" /></label>
        <div class="full row-actions"><button class="primary" type="submit">Thêm quy tắc</button></div></form>` : ""}
    </div>`;
  const disc = $("btnDisc");
  if (disc) disc.addEventListener("click", async () => { try { await api("/api/destination-rules/disclaimer", { method: "PUT", body: JSON.stringify({ text: $("ruleDisc").value }) }); toast("Đã lưu"); } catch (err) { toast(err.message); } });
  box.querySelectorAll("[data-rsave]").forEach((b) => b.addEventListener("click", async () => {
    const tr = b.closest("tr");
    try { await patch(`/api/destination-rules/${b.dataset.rsave}`, { params: tr.querySelector("[data-f=params]").value, is_active: tr.querySelector("[data-f=is_active]").checked }); toast("Đã lưu quy tắc"); } catch (err) { toast(err.message); }
  }));
  const f = $("fRule");
  if (f) f.addEventListener("submit", async (e) => { e.preventDefault(); try { await post("/api/destination-rules", Object.fromEntries(new FormData(f))); toast("Đã thêm"); adminRules(box); } catch (err) { toast(err.message); } });
}

async function adminChecklist(box) {
  const res = await api("/api/checklist-templates");
  const manage = can("rules.manage");
  const byDst = {};
  res.data.forEach((r) => { (byDst[r.country_name] = byDst[r.country_name] || []).push(r); });
  box.innerHTML = `<div class="card"><h2 style="margin-top:0">Checklist giấy tờ mẫu theo điểm đến</h2>
    <p class="small muted">Checklist được sao vào hồ sơ khi mở ca hoặc đổi điểm đến. Sửa mẫu không đổi checklist của ca đã tạo.</p>
    ${Object.entries(byDst).map(([dst, list]) => `<h3>${esc(dst)}</h3><table><thead><tr><th>Giấy tờ</th><th>Loài</th><th>Ba mẹ gửi</th><th>Bắt buộc</th><th>Bật</th>${manage ? "<th></th>" : ""}</tr></thead><tbody>
      ${list.map((i) => `<tr data-ci="${esc(i.id)}"><td>${manage ? `<input data-f="label" value="${esc(i.label)}" class="grow" />` : `<strong>${esc(i.label)}</strong>`}<br><span class="small muted">${esc(i.description || "")}</span></td>
        <td>${esc(L.species[i.species] || "Mọi loài")}</td>
        ${["customer_provides", "is_required", "is_active"].map((k) => `<td>${manage ? `<input type="checkbox" data-f="${k}" ${i[k] ? "checked" : ""} />` : i[k] ? "Có" : "Không"}</td>`).join("")}
        ${manage ? `<td><button class="small secondary" data-cisave="${esc(i.id)}">Lưu</button></td>` : ""}</tr>`).join("")}</tbody></table>`).join("")}
    ${manage ? `<h3>Thêm giấy tờ mẫu</h3><form id="fCi" class="form-grid">
      <label>Điểm đến<select name="destination_template_id">${state.destinations.map((x) => `<option value="${esc(x.id)}">${esc(x.country_name)}</option>`).join("")}</select></label>
      <label>Mã (không dấu)<input name="item_key" required placeholder="vd: translated_docs" /></label>
      <label class="full">Tên giấy tờ<input name="label" required /></label>
      <label>Loài<select name="species">${opt({ all: "Mọi loài", dog: "Chó", cat: "Mèo", other: "Khác" }, "all")}</select></label>
      <label class="check"><input type="checkbox" name="customer_provides" /> Ba mẹ gửi</label>
      <div class="full row-actions"><button class="primary" type="submit">Thêm</button></div></form>` : ""}</div>`;
  box.querySelectorAll("[data-cisave]").forEach((b) => b.addEventListener("click", async () => {
    const tr = b.closest("tr");
    const g = (k) => tr.querySelector(`[data-f=${k}]`);
    try { await patch(`/api/checklist-templates/${b.dataset.cisave}`, { label: g("label").value, customer_provides: g("customer_provides").checked, is_required: g("is_required").checked, is_active: g("is_active").checked }); toast("Đã lưu"); } catch (err) { toast(err.message); }
  }));
  const f = $("fCi");
  if (f) f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const b = Object.fromEntries(new FormData(f));
    b.customer_provides = Boolean(b.customer_provides);
    try { await post("/api/checklist-templates", b); toast("Đã thêm"); adminChecklist(box); } catch (err) { toast(err.message); }
  });
}

async function adminTemplates(box) {
  const res = await api("/api/templates");
  const { docs, placeholders, company, forbidden_terms: terms, forbidden_defaults: defs } = res.data;
  const manage = can("templates.manage");
  const contract = docs.find((x) => x.key === "contract") || { body: "" };
  const qterms = docs.find((x) => x.key === "quote_terms") || { body: "" };
  const extra = (terms || []).filter((t) => !defs.includes(t));
  box.innerHTML = `
    <div class="card"><h2 style="margin-top:0">Thông tin công ty in trên báo giá / hợp đồng</h2>
      <p class="small muted">Báo giá chỉ in thương hiệu <strong>Petvisa</strong>. Tên pháp lý <strong>Pet Visa</strong> chỉ in ở đầu hợp đồng.</p>
      <form id="fCompany" class="form-grid">
        <label>Thương hiệu<input name="brand" value="${esc(company.brand)}" ${manage ? "" : "disabled"} /></label>
        <label>Tên pháp lý (hợp đồng)<input name="legal_name" value="${esc(company.legal_name)}" ${manage ? "" : "disabled"} /></label>
        <label class="full">Địa chỉ<input name="address" value="${esc(company.address)}" ${manage ? "" : "disabled"} /></label>
        <label>Điện thoại<input name="phone" value="${esc(company.phone)}" ${manage ? "" : "disabled"} /></label>
        <label>Email<input name="email" value="${esc(company.email)}" ${manage ? "" : "disabled"} /></label>
        <label>Website<input name="website" value="${esc(company.website)}" ${manage ? "" : "disabled"} /></label>
        <label>Mã số thuế<input name="tax_code" value="${esc(company.tax_code)}" ${manage ? "" : "disabled"} /></label>
        <label>Số ngày hiệu lực báo giá<input type="number" min="1" max="180" name="quote_validity_days" value="${esc(company.quote_validity_days)}" ${manage ? "" : "disabled"} /></label>
        <label class="full">Thông tin chuyển khoản<textarea name="bank_info" ${manage ? "" : "disabled"}>${esc(company.bank_info)}</textarea></label>
        ${manage ? `<div class="full row-actions"><button class="primary" type="submit">Lưu thông tin công ty</button></div>` : ""}
      </form></div>
    <div class="card"><h2 style="margin-top:0">Mẫu hợp đồng</h2>
      <p class="small muted">Biến được thay khi lập hợp đồng: ${Object.entries(placeholders).map(([k, v]) => `<code title="${esc(v)}">{{${esc(k)}}}</code>`).join(" ")}</p>
      <textarea id="tplContract" class="mono" style="min-height:360px" ${manage ? "" : "disabled"}>${esc(contract.body)}</textarea>
      ${manage ? `<div class="row-actions"><button class="primary" id="btnTplContract">Lưu mẫu hợp đồng</button><span class="small muted">${contract.updated_by_name ? `Sửa lần cuối: ${esc(contract.updated_by_name)} · ${dt(contract.updated_at)}` : ""}</span></div>` : ""}
      <h3>Điều khoản in cuối báo giá</h3>
      <textarea id="tplTerms" style="width:100%;min-height:90px" ${manage ? "" : "disabled"}>${esc(qterms.body)}</textarea>
      ${manage ? `<div class="row-actions"><button class="secondary" id="btnTplTerms">Lưu điều khoản</button></div>` : ""}</div>
    <div class="card"><h2 style="margin-top:0">Từ không được dùng</h2>
      <p>Luôn chặn: ${defs.map((t) => chip(t, "danger")).join(" ")}</p>
      <p class="small muted">Thêm từ khác (ví dụ tên đối tác cấp trên), mỗi dòng một từ. Danh sách không ghi vào nhật ký.</p>
      <textarea id="tplForbidden" style="width:100%;min-height:80px" ${manage ? "" : "disabled"}>${esc(extra.join("\n"))}</textarea>
      ${manage ? `<div class="row-actions"><button class="secondary" id="btnForbidden">Lưu danh sách</button></div>` : ""}</div>`;
  if (!manage) return;
  $("fCompany").addEventListener("submit", async (e) => { e.preventDefault(); try { await api("/api/templates/company", { method: "PUT", body: JSON.stringify(Object.fromEntries(new FormData(e.target))) }); toast("Đã lưu"); } catch (err) { toast(err.message); } });
  $("btnTplContract").addEventListener("click", async () => { try { await api("/api/templates/doc/contract", { method: "PUT", body: JSON.stringify({ body: $("tplContract").value }) }); toast("Đã lưu mẫu hợp đồng"); } catch (err) { toast(err.message); } });
  $("btnTplTerms").addEventListener("click", async () => { try { await api("/api/templates/doc/quote_terms", { method: "PUT", body: JSON.stringify({ body: $("tplTerms").value }) }); toast("Đã lưu"); } catch (err) { toast(err.message); } });
  $("btnForbidden").addEventListener("click", async () => { try { await api("/api/templates/forbidden", { method: "PUT", body: JSON.stringify({ terms: $("tplForbidden").value.split("\n").map((x) => x.trim()).filter(Boolean) }) }); toast("Đã lưu"); } catch (err) { toast(err.message); } });
}

async function adminReminders(box) {
  const [s, runs] = await Promise.all([api("/api/notifications/settings"), api("/api/notifications/runs")]);
  const st = s.data.settings;
  const num = (k, label) => `<label>${esc(label)}<input type="number" min="0" name="${k}" value="${esc(st[k])}" /></label>`;
  box.innerHTML = `
    <div class="card"><h2 style="margin-top:0">Nhắc việc hằng ngày</h2>
      <p>Lịch chạy: <strong>${esc(s.data.cron)}</strong>. Mỗi người nhận thông báo cho ca mình phụ trách (chưa giao thì gửi Admin).</p>
      <p class="small muted">Các loại: ${Object.values(s.data.kinds).map((k) => chip(k)).join(" ")}</p>
      <form id="fRem" class="form-grid">
        <label class="check"><input type="checkbox" name="enabled" ${st.enabled ? "checked" : ""} /> Bật nhắc việc</label>
        <label class="check"><input type="checkbox" name="email_enabled" ${st.email_enabled ? "checked" : ""} /> Gửi email tóm tắt</label>
        ${num("quote_followup_days", "Báo giá chưa cọc quá (ngày)")}
        ${num("flight_window_days", "Cảnh báo trước ngày bay (ngày)")}
        ${num("titer_result_expected_days", "Chờ kết quả titer (ngày)")}
        ${num("rabies_validity_days", "Hiệu lực vaccine dại (ngày)")}
        ${num("ticketing_deadline_days", "Nhắc trước hạn xuất vé (ngày)")}
        ${num("space_confirm_days", "Cần xác nhận chỗ trước bay (ngày)")}
        <label>Email gửi<input name="email_from" value="${esc(st.email_from)}" /></label>
        <label>Tên người gửi<input name="email_from_name" value="${esc(st.email_from_name)}" /></label>
        <label class="full">Đường dẫn CRM (in trong email)<input name="app_url" value="${esc(st.app_url)}" /></label>
        <div class="full row-actions"><button class="primary" type="submit">Lưu cài đặt</button><button class="secondary" type="button" id="btnRunNow">Chạy ngay</button></div>
      </form>
      <div class="callout ${s.data.email_binding ? "" : "warn"}">${s.data.email_binding
        ? "Đã có kết nối Cloudflare Email Sending (binding EMAIL)."
        : "Chưa có kết nối gửi email (binding EMAIL). Email đang tắt; thông báo vẫn hiện trong CRM. Cách bật: xem HUONG-DAN-SETUP mục 16. Zalo sẽ làm sau."}</div>
      <p id="runOut" class="small"></p></div>
    <div class="card"><h2 style="margin-top:0">Lịch sử chạy</h2>${runs.data.length
      ? `<table><thead><tr><th>Lúc</th><th>Kiểu</th><th class="num">Việc</th><th class="num">Mới</th><th class="num">Cập nhật</th><th class="num">Tự đóng</th><th class="num">Email</th><th>Ghi chú</th></tr></thead><tbody>${runs.data.map((r) =>
          `<tr><td>${dt(r.started_at)}</td><td>${r.trigger === "cron" ? "Tự động" : `Bấm tay${r.run_by_name ? " · " + esc(r.run_by_name) : ""}`}</td><td class="num">${r.items_found}</td><td class="num">${r.created}</td><td class="num">${r.updated}</td><td class="num">${r.resolved}</td><td class="num">${r.emails_sent}</td><td class="small">${esc(r.error || r.email_note || "")}</td></tr>`).join("")}</tbody></table>`
      : `<p class="empty">Chưa chạy lần nào.</p>`}</div>`;
  $("fRem").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    const b = Object.fromEntries(new FormData(f));
    b.enabled = f.enabled.checked; b.email_enabled = f.email_enabled.checked;
    try { await api("/api/notifications/settings", { method: "PUT", body: JSON.stringify(b) }); toast("Đã lưu"); adminReminders(box); } catch (err) { toast(err.message); }
  });
  $("btnRunNow").addEventListener("click", async () => {
    try { const r = await post("/api/notifications/run", {}); $("runOut").textContent = `Tìm thấy ${r.data.items_found} việc: ${r.data.created} mới, ${r.data.updated} cập nhật, ${r.data.resolved} tự đóng.${r.data.email_note ? " " + r.data.email_note : ""}`; updateBell(); setTimeout(() => adminReminders(box), 1500); } catch (err) { toast(err.message); }
  });
}

async function openXinHoSo(c) {
  const r = await api(`/api/cases/${c.id}/checklist/request-message`);
  const data = r.data || {};
  const text = data.text || "";
  const phone = data.phone || c.customer_phone || "";
  const zaloId = data.zalo_id || c.customer_zalo_id || "";
  const zalo = typeof zaloHref === "function" ? zaloHref(phone, zaloId) : (phone ? `https://zalo.me/${String(phone).replace(/\D/g, "")}` : "");
  openModal("Xin giấy tờ", `
    <p class="small muted">Nội dung liệt kê giấy tờ ba mẹ còn thiếu, lấy từ yêu cầu theo nước. Sao chép hoặc mở Zalo để gửi tay. Petvisa không tự gửi tin.</p>
    <label class="full">Nội dung
      <textarea id="xinText" rows="16" class="mono" style="width:100%;min-height:280px">${esc(text)}</textarea>
    </label>
    <div class="row-actions" style="margin-top:12px">
      <button type="button" class="primary" id="btnXinCopy">Sao chép</button>
      ${zalo ? `<a class="secondary" id="btnXinZalo" href="${esc(zalo)}" target="_blank" rel="noopener">Mở Zalo</a>` : `<span class="small muted">Chưa có số Zalo / điện thoại để mở Zalo.</span>`}
    </div>`);
  const btn = $("btnXinCopy");
  if (btn) btn.addEventListener("click", async () => {
    const val = $("xinText").value;
    try { await navigator.clipboard.writeText(val); toast("Đã sao chép nội dung"); }
    catch {
      $("xinText").select();
      try { document.execCommand("copy"); toast("Đã sao chép nội dung"); } catch (e) { toast("Không sao chép được, hãy chọn và sao chép tay"); }
    }
  });
}
