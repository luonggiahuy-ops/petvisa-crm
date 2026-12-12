/* v1.13 Sân bay đi / đến: ô chọn có tìm kiếm, nhãn "TP Hồ Chí Minh (SGN)", tab Quản trị > Sân bay. */
(function () {
  state.airports = state.airports || [];
  let loading = null;
  window.loadAirports = function (force) {
    if (!force && state.airports.length) return Promise.resolve(state.airports);
    if (!force && loading) return loading;
    loading = api("/api/airports").then((r) => { state.airports = r.data || []; state.apByCode = Object.fromEntries(state.airports.map((a) => [a.iata, a])); return state.airports; })
      .catch(() => state.airports).finally(() => { loading = null; });
    return loading;
  };
  // tải sớm sau khi đăng nhập
  const boot = setInterval(() => { if (state.me) { clearInterval(boot); if (!isPartner()) loadAirports(); } }, 400);
})();

function apFold(s) {
  return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase().trim();
}
function apGet(code) { return (state.apByCode || {})[String(code || "").toUpperCase()] || null; }
function apLabel(code) {
  if (!code) return "";
  const a = apGet(code);
  return a ? `${a.city} (${a.iata})` : String(code);
}
function apRoute(c) {
  if (!c || (!c.origin_airport && !c.destination_airport)) return "";
  return `${c.origin_airport ? apLabel(c.origin_airport) : "?"} → ${c.destination_airport ? apLabel(c.destination_airport) : "?"}`;
}
function apRouteShort(c) {
  if (!c || (!c.origin_airport && !c.destination_airport)) return "";
  return `${esc(c.origin_airport || "?")} → ${esc(c.destination_airport || "?")}`;
}
/** Bộ yêu cầu suy từ sân bay đến (giống máy chủ): EU -> dst_eu; nước có bộ riêng -> bộ đó; còn lại -> dst_other. */
function apTemplateFor(code) {
  const a = apGet(code);
  if (!a) return null;
  const ds = state.destinations || [];
  if (Number(a.is_eu) && ds.some((d) => d.id === "dst_eu")) return "dst_eu";
  const t = ds.find((d) => d.country_code === a.country_code);
  return t ? t.id : "dst_other";
}
function apNoTemplateNote(code) {
  const a = apGet(code);
  return `Chưa có bộ yêu cầu nhập cảnh cho ${a ? esc(a.country) : "nước này"}. Ca vẫn mở được, checklist để trống; Petvisa kiểm tra yêu cầu của nước đến và thêm giấy tờ thủ công.`;
}

function airportField(name, label, value, opts) {
  opts = opts || {};
  const v = String(value || "").toUpperCase();
  return `<label class="pv-ap ${opts.full ? "full" : ""}" data-ap="${esc(name)}">${esc(label)}
    <span class="pv-ap-box">
      <input type="text" class="pv-ap-q" autocomplete="off" spellcheck="false" role="combobox" aria-autocomplete="list" aria-expanded="false"
        placeholder="${esc(opts.placeholder || "Gõ thành phố hoặc mã, vd Hồ Chí Minh, SGN")}" value="${esc(apLabel(v))}" />
      <input type="hidden" name="${esc(name)}" value="${esc(v)}" />
      <span class="pv-ap-list" role="listbox" hidden></span>
    </span></label>`;
}

function apSearch(q, limit) {
  const list = (state.airports || []).filter((a) => Number(a.is_active));
  const f = apFold(q);
  if (!f) return list.slice(0, limit);
  const up = f.toUpperCase();
  const scored = [];
  for (const a of list) {
    const city = apFold(a.city);
    const hay = `${city} ${apFold(a.name)} ${apFold(a.country)} ${a.iata.toLowerCase()}`;
    let s = -1;
    if (a.iata === up) s = 0;
    else if (city.startsWith(f)) s = 1;
    else if (a.iata.startsWith(up)) s = 2;
    else if (apFold(a.country).startsWith(f)) s = 3;
    else if (hay.includes(f)) s = 4;
    if (s >= 0) scored.push([s, Number(a.is_vn) ? 0 : 1, a]);
  }
  scored.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  return scored.slice(0, limit).map((x) => x[2]);
}

function bindAirportPickers(root, onPick) {
  root.querySelectorAll(".pv-ap").forEach((wrap) => {
    if (wrap.dataset.bound) return;
    wrap.dataset.bound = "1";
    const q = wrap.querySelector(".pv-ap-q");
    const hid = wrap.querySelector("input[type=hidden]");
    const box = wrap.querySelector(".pv-ap-list");
    let items = [];
    let idx = -1;
    const close = () => { box.hidden = true; q.setAttribute("aria-expanded", "false"); idx = -1; };
    const paint = () => {
      box.querySelectorAll("[data-iata]").forEach((el, i) => el.classList.toggle("on", i === idx));
      const on = box.querySelector(".on");
      if (on) on.scrollIntoView({ block: "nearest" });
    };
    const open = () => {
      const typed = q.value.trim() === apLabel(hid.value) ? "" : q.value;
      items = apSearch(typed, 40);
      let lastVn = null;
      box.innerHTML = items.length ? items.map((a) => {
        const head = lastVn !== Number(a.is_vn) && !typed ? `<span class="pv-ap-grp">${Number(a.is_vn) ? "Việt Nam" : "Quốc tế"}</span>` : "";
        lastVn = Number(a.is_vn);
        return `${head}<span class="pv-ap-opt" role="option" data-iata="${esc(a.iata)}"><b>${esc(a.city)} (${esc(a.iata)})</b><small>${esc(a.name)} · ${esc(a.country)}${Number(a.is_international) ? "" : " · nội địa"}</small></span>`;
      }).join("") : `<span class="pv-ap-empty">Không thấy sân bay. Admin thêm ở Quản trị > Sân bay.</span>`;
      box.hidden = false;
      q.setAttribute("aria-expanded", "true");
      idx = items.length && typed ? 0 : -1;
      paint();
    };
    const pick = (code) => {
      hid.value = code || "";
      q.value = apLabel(code);
      close();
      if (onPick) onPick(hid.name, hid.value);
    };
    q.addEventListener("focus", () => { loadAirports().then(open); });
    q.addEventListener("input", () => { if (!q.value.trim()) hid.value = ""; open(); });
    q.addEventListener("keydown", (e) => {
      if (box.hidden && (e.key === "ArrowDown" || e.key === "Enter")) { if (e.key === "ArrowDown") { open(); e.preventDefault(); } return; }
      if (e.key === "ArrowDown") { idx = Math.min(items.length - 1, idx + 1); paint(); e.preventDefault(); }
      else if (e.key === "ArrowUp") { idx = Math.max(0, idx - 1); paint(); e.preventDefault(); }
      else if (e.key === "Enter") { if (idx >= 0 && items[idx]) { pick(items[idx].iata); e.preventDefault(); } }
      else if (e.key === "Escape") { if (!box.hidden) { close(); q.value = apLabel(hid.value); e.preventDefault(); e.stopPropagation(); } }
    });
    box.addEventListener("mousedown", (e) => e.preventDefault());
    box.addEventListener("click", (e) => { const o = e.target.closest("[data-iata]"); if (o) pick(o.dataset.iata); });
    q.addEventListener("blur", () => {
      setTimeout(() => {
        if (!q.value.trim()) { if (hid.value) pick(""); else close(); return; }
        const exact = apSearch(q.value, 2);
        if (q.value.trim() !== apLabel(hid.value) && exact.length === 1) pick(exact[0].iata);
        else { q.value = apLabel(hid.value); close(); }
      }, 120);
    });
    wrap.addEventListener("click", (e) => { if (e.target === wrap) e.preventDefault(); });
  });
}

/** Gắn ô chọn sân bay vào form mở ca: đổi sân bay đến -> chọn sẵn điểm đến; hiện ghi chú khi chưa có bộ yêu cầu. */
function bindCaseAirportForm(form, selName) {
  // PVCB-41: ô điểm đến có thể là ô tìm kiếm mới (hidden input) thay cho <select>.
  if (typeof pvUpgradeDestForm === "function") pvUpgradeDestForm(form, selName, 'select[name="case_kind"]');
  const sel = form.querySelector(`select[name="${selName}"], input[type=hidden][name="${selName}"]`);
  const isHidden = sel && sel.tagName === "INPUT";
  const optionIds = () => (isHidden ? (state.destinations || []).map((d) => d.id) : [...sel.options].map((o) => o.value));
  const setSel = (v) => {
    if (isHidden) { const wrap = sel.closest("[data-dest-picker]"); if (wrap && typeof pvSetDestPicker === "function") pvSetDestPicker(wrap, v); else sel.value = v; }
    else sel.value = v;
  };
  let note = form.querySelector(".pv-ap-note");
  if (sel && !note) {
    note = document.createElement("p");
    note.className = "pv-ap-note small full";
    note.hidden = true;
    (sel.closest("label") || sel).after(note);
  }
  const sync = () => {
    if (!sel || !note) return;
    const dest = form.querySelector('input[name="destination_airport"]');
    const show = sel.value === "dst_other";
    note.hidden = !show;
    note.innerHTML = show ? apNoTemplateNote(dest && dest.value) : "";
  };
  if (sel) {
    // "Nước khác" xuống cuối danh sách
    const other = !isHidden && sel.querySelector('option[value="dst_other"]');
    if (other) sel.appendChild(other);
    sel.addEventListener("change", sync);
  }
  bindAirportPickers(form, (name, code) => {
    if (name === "destination_airport" && code && sel) {
      const kindEl = form.querySelector('select[name="case_kind"]');
      const domestic = kindEl && kindEl.value === "domestic";
      const t = apTemplateFor(code);
      if (!domestic && t && optionIds().includes(t)) setSel(t);
    }
    sync();
  });
  sync();
}

/** Sửa tuyến bay của ca (trong chi tiết ca). */
function openRouteForm(c, reopen) {
  openModal("Tuyến bay của ca", `
    <form id="fRoute" class="form-grid">
      ${airportField("origin_airport", "Sân bay đi", c.origin_airport)}
      ${airportField("destination_airport", "Sân bay đến", c.destination_airport)}
      ${airportField("transit_airport", "Sân bay quá cảnh (nếu có)", c.transit_airport, { placeholder: "Bỏ trống nếu bay thẳng, vd DXB, ICN" })}
      <label class="full check" id="rtTplWrap" hidden><input type="checkbox" name="change_tpl" /> <span id="rtTplText"></span></label>
      <div class="full row-actions"><button class="primary" type="submit">Lưu</button></div>
    </form>`);
  const form = $("fRoute");
  const sync = () => {
    const code = form.querySelector('input[name="destination_airport"]').value;
    const t = code ? apTemplateFor(code) : null;
    const wrap = $("rtTplWrap");
    if (!t || t === c.destination_template_id) { wrap.hidden = true; form.change_tpl.checked = false; return; }
    const name = t === "dst_other" ? `Nước khác: ${apGet(code).country}` : ((state.destinations || []).find((d) => d.id === t) || {}).country_name || t;
    $("rtTplText").innerHTML = `Đổi điểm đến của ca sang <strong>${esc(name)}</strong> (checklist cập nhật theo nước mới)`;
    wrap.hidden = false;
  };
  loadAirports().then(() => { bindAirportPickers(form, sync); form.querySelectorAll(".pv-ap-q").forEach((q) => { q.value = apLabel(q.nextElementSibling.value); }); sync(); });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(form));
    const body = { origin_airport: fd.origin_airport || null, destination_airport: fd.destination_airport || null, transit_airport: fd.transit_airport || null };
    if (fd.change_tpl) body.destination_template_id = apTemplateFor(fd.destination_airport);
    try { await patch(`/api/cases/${c.id}`, body); closeModal(); toast("Đã lưu tuyến bay"); if (reopen) reopen(); else openCase(c.id).catch(showError); refresh(); }
    catch (err) { modalError(err); }
  });
}

/* ---------- Quản trị > Sân bay ---------- */
let apAdminCtx = { q: "", show: "active" };
async function adminAirports(box) {
  await loadAirports(true);
  const manage = can("rules.manage");
  const all = state.airports;
  const nAct = all.filter((a) => Number(a.is_active)).length;
  const nVn = all.filter((a) => Number(a.is_vn)).length;
  box.innerHTML = `<div class="card"><div class="card-head"><h2>Sân bay đi / đến</h2><span class="small muted">${all.length} sân bay · ${nVn} của Việt Nam · ${all.length - nAct} đang ẩn</span></div>
    <p class="small muted" style="margin-top:0">Danh sách dùng cho ô Sân bay đi / Sân bay đến khi mở ca. Sân bay không dùng thì ẩn (không xóa) để ca cũ vẫn hiện đúng tên. Nước đến không có bộ yêu cầu riêng sẽ mở ca với checklist trống.</p>
    <div class="pv-ap-tools">
      <input id="apQ" type="search" placeholder="Lọc theo thành phố, mã, nước" value="${esc(apAdminCtx.q)}" />
      <span class="pv18-chiprow">${[["active", "Đang hiện"], ["vn", "Việt Nam"], ["hidden", "Đã ẩn"], ["all", "Tất cả"]].map(([k, l]) => `<button type="button" class="pv18-chip ${apAdminCtx.show === k ? "active" : ""}" data-apshow="${k}">${l}</button>`).join("")}</span>
    </div>
    <div id="apList"></div>
    ${manage ? `<h3>Thêm sân bay</h3><form id="fAp" class="form-grid">
      <label>Mã IATA *<input name="iata" required maxlength="3" class="mono" placeholder="vd CJU" style="text-transform:uppercase" /></label>
      <label>Thành phố *<input name="city" required placeholder="vd Jeju" /></label>
      <label class="full">Tên sân bay<input name="name" placeholder="vd Sân bay quốc tế Jeju" /></label>
      <label>Nước *<input name="country" required placeholder="vd Hàn Quốc" /></label>
      <label>Mã nước (2 chữ) *<input name="country_code" required maxlength="2" class="mono" placeholder="vd KR" style="text-transform:uppercase" /></label>
      <div class="full row-actions"><button class="primary" type="submit">Thêm sân bay</button></div></form>` : ""}
  </div>`;
  const paintList = () => {
    const f = apFold(apAdminCtx.q);
    const rows = all.filter((a) => {
      if (apAdminCtx.show === "active" && !Number(a.is_active)) return false;
      if (apAdminCtx.show === "hidden" && Number(a.is_active)) return false;
      if (apAdminCtx.show === "vn" && !Number(a.is_vn)) return false;
      return !f || `${apFold(a.city)} ${apFold(a.name)} ${apFold(a.country)} ${a.iata.toLowerCase()} ${a.country_code.toLowerCase()}`.includes(f);
    });
    $("apList").innerHTML = rows.length ? `<div class="table-wrap"><table class="pv-ap-table"><thead><tr><th>Mã</th><th>Thành phố</th><th>Sân bay</th><th>Nước</th><th>Điểm đến</th><th>Trạng thái</th>${manage ? "<th></th>" : ""}</tr></thead><tbody>
      ${rows.map((a) => {
        const t = apTemplateFor(a.iata);
        const tn = t === "dst_other" ? `<span class="small muted">Chưa có bộ yêu cầu</span>` : esc(((state.destinations || []).find((d) => d.id === t) || {}).country_name || "");
        return `<tr class="${Number(a.is_active) ? "" : "pv-ap-off"}"><td class="mono"><strong>${esc(a.iata)}</strong></td><td>${esc(a.city)}</td><td class="small">${esc(a.name)}${Number(a.is_international) ? "" : " · nội địa"}</td><td>${esc(a.country)} <span class="small muted">${esc(a.country_code)}</span></td><td>${tn}</td>
        <td>${Number(a.is_active) ? chip("Đang hiện", "ok") : chip("Đã ẩn", "warn")}</td>
        ${manage ? `<td><button type="button" class="small secondary" data-aptoggle="${esc(a.iata)}" data-on="${Number(a.is_active) ? 0 : 1}">${Number(a.is_active) ? "Ẩn" : "Hiện lại"}</button></td>` : ""}</tr>`;
      }).join("")}</tbody></table></div><p class="small muted">${rows.length} sân bay</p>` : `<p class="empty">Không có sân bay khớp.</p>`;
    $("apList").querySelectorAll("[data-aptoggle]").forEach((b) => b.addEventListener("click", async () => {
      try { await patch(`/api/airports/${b.dataset.aptoggle}`, { is_active: b.dataset.on === "1" }); toast(b.dataset.on === "1" ? "Đã hiện lại" : "Đã ẩn sân bay"); adminAirports(box); } catch (err) { toast(err.message); }
    }));
  };
  paintList();
  $("apQ").addEventListener("input", (e) => { apAdminCtx.q = e.target.value; paintList(); });
  box.querySelectorAll("[data-apshow]").forEach((b) => b.addEventListener("click", () => { apAdminCtx.show = b.dataset.apshow; adminAirports(box); }));
  const f = $("fAp");
  if (f) f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const b = Object.fromEntries(new FormData(f));
    try { await post("/api/airports", b); toast(`Đã thêm ${String(b.iata).toUpperCase()}`); apAdminCtx = { q: String(b.iata).toUpperCase(), show: "all" }; adminAirports(box); } catch (err) { toast(err.message); }
  });
}
