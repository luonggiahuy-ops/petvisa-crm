/* PVCB-41: ô Điểm đến có tìm kiếm, danh sách đầy đủ các nước (tên tiếng Việt), nước hay dùng ghim trên đầu.
   Bay nội địa: điểm đến là Việt Nam (khóa), sân bay đến chọn tỉnh/thành.
   Checklist của ca: trạng thái template + nút Admin "Lưu làm template". */
(function () {
  "use strict";
  const PINNED = ["VN", "US", "CA", "AU", "JP", "KR", "SG", "GB", "EU", "TW", "TH"];
  const PIN_LABEL = { EU: "Liên minh châu Âu" };
  /* Cách gọi khác tên trong danh sách nước, chỉ để tìm (Mỹ -> Hoa Kỳ, Denmark -> Đan Mạch). */
  const SEARCH_ALIAS = {
    US: ["my", "usa", "america", "hoa ky", "united states", "hop chung quoc"],
    DK: ["denmark"],
    GB: ["uk", "england", "anh quoc", "britain"],
    KR: ["korea", "han quoc", "nam han"],
    JP: ["japan", "nhat ban"],
    AU: ["australia"],
    NZ: ["new zealand", "niu di lan"],
    DE: ["germany", "duc"],
    FR: ["france", "phap"],
    CA: ["gia na dai"],
    CN: ["china", "trung quoc"],
    TW: ["taiwan", "dai loan"],
    TH: ["thailand"],
    SG: ["singapore"],
    RU: ["russia", "nga"],
  };
  const KIND_LABEL = { export: "Ca xuất", import: "Ca nhập", domestic: "Bay nội địa" };

  function fold(s) {
    return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase().trim();
  }
  function dests() { return (state.destinations || []).filter((d) => Number(d.is_active ?? 1) === 1); }
  function destById(id) { return dests().find((d) => d.id === id) || null; }
  function vnDest() {
    const list = dests().filter((d) => d.country_code === "VN");
    return list.find((d) => d.id === "dst_vn") || list[0] || null;
  }
  function destName(d) {
    if (!d) return "";
    return PIN_LABEL[d.country_code] || d.country_name || d.country_code;
  }
  function kindOf(v) { return v === "domestic" || v === "import" ? v : "export"; }

  function sortedLists(q) {
    const f = fold(q);
    const all = dests().filter((d) => d.id !== "dst_other");
    const aliasHit = (d) => {
      const list = SEARCH_ALIAS[String(d.country_code || "").toUpperCase()] || [];
      if (list.some((a) => a === f)) return true;
      return f.length >= 3 && list.some((a) => a.startsWith(f));
    };
    const match = (d) => !f || fold(destName(d)).includes(f) || fold(d.country_name).includes(f) || String(d.country_code || "").toLowerCase() === f || aliasHit(d);
    const pinned = PINNED.map((cc) => all.find((d) => d.country_code === cc)).filter(Boolean).filter(match);
    const pinnedIds = new Set(pinned.map((d) => d.id));
    const rest = all.filter((d) => !pinnedIds.has(d.id)).filter(match)
      .sort((a, b) => fold(destName(a)).localeCompare(fold(destName(b)), "vi"));
    const other = dests().find((d) => d.id === "dst_other");
    return { pinned, rest, other: other && match(other) ? other : null };
  }

  /** HTML ô chọn điểm đến. name = tên trường gửi lên; kindSel = selector của ô Loại ca trong cùng form. */
  function destPickerField(name, value, opts) {
    opts = opts || {};
    const d = destById(value);
    const label = opts.label || "Điểm đến";
    const ph = opts.placeholder || "Gõ tên nước, vd Singapore, Nhật";
    const hidId = opts.inputId ? ` id="${esc(opts.inputId)}"` : "";
    const aria = opts.hideLabel ? ` aria-label="${esc(opts.ariaLabel || "Lọc theo nước đến")}"` : "";
    return `<label class="pv-dest ${opts.full ? "full" : ""}" data-dest-picker="${esc(name)}"${opts.sheet ? ` data-dest-filter-sheet="1"` : ""}>
      ${opts.hideLabel ? "" : `<span class="pv-dest-label">${esc(label)}${opts.required ? " *" : ""}</span>`}
      <span class="pv-dest-box">
        <input type="text" class="pv-dest-q" autocomplete="off" spellcheck="false" role="combobox" aria-autocomplete="list" aria-expanded="false"
          placeholder="${esc(ph)}" value="${esc(destName(d))}"${opts.disabled ? " disabled" : ""}${aria} />
        <input type="hidden" name="${esc(name)}" value="${esc(value || "")}"${hidId} />
        <span class="pv-dest-list" role="listbox" hidden></span>
      </span>
      <span class="pv-dest-note small muted" hidden></span>
    </label>`;
  }

  function countryFilterBar(currentId) {
    return `<div class="pv-country-bar" data-country-bar>
      <span class="pv-country-lab">Nước đến</span>
      ${destPickerField("pv_country", currentId || "", { hideLabel: true, placeholder: "Tất cả quốc gia" })}
      <button type="button" class="pv-country-all" data-country-all${currentId ? "" : " hidden"}>Tất cả quốc gia</button>
    </div>`;
  }
  function countrySheetField(inputId, currentId) {
    return destPickerField("destination_filter", currentId || "", {
      label: "Nước đến",
      placeholder: "Tất cả quốc gia",
      inputId,
      sheet: true,
    });
  }
  function publishDestFilter(id) {
    if (typeof state === "undefined" || !state) return;
    const d = id ? destById(id) : null;
    state.destFilter = d
      ? { id: d.id, code: String(d.country_code || "").toUpperCase(), name: destName(d) }
      : null;
  }
  /** Cùng quy tắc với destMatchSql: mẫu, mã nước, hoặc sân bay đến (trừ EU / Nước khác). */
  function caseMatchesDest(cs, filter) {
    if (!cs || !filter) return false;
    const id = String(filter.id || "");
    const code = String(filter.code || "").toUpperCase();
    if (!id && !code) return false;
    if (id && String(cs.destination_template_id || "") === id) return true;
    const cc = String(cs.destination_country_code || cs.dcode || "").toUpperCase();
    if (code && cc === code) return true;
    if (code && typeof state !== "undefined" && state.destinations) {
      const d = state.destinations.find((x) => x.id === cs.destination_template_id);
      if (d && String(d.country_code || "").toUpperCase() === code) return true;
    }
    if (code && code !== "EU" && code !== "XX") {
      if (String(cs.dap || "").toUpperCase() === code) return true;
      const iata = String(cs.destination_airport || "").toUpperCase();
      const ap = iata && state.airports ? state.airports.find((a) => String(a.iata || "").toUpperCase() === iata) : null;
      if (ap && String(ap.country_code || "").toUpperCase() === code) return true;
    }
    return false;
  }
  function bindCountryFilters(root, currentId, onPick) {
    if (!root) return;
    const bar = root.querySelector("[data-country-bar]");
    if (bar && !bar.dataset.bound) {
      bar.dataset.bound = "1";
      const wrap = bar.querySelector("[data-dest-picker]");
      bindDestPicker(wrap, (_name, id) => {
        if ((id || "") !== (currentId || "")) onPick(id || "");
      });
      const q = wrap.querySelector(".pv-dest-q");
      q.addEventListener("blur", () => {
        setTimeout(() => {
          if (!q.isConnected) return;
          if (!q.value.trim() && currentId) onPick("");
        }, 200);
      });
      const all = bar.querySelector("[data-country-all]");
      if (all) all.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); onPick(""); });
    }
    root.querySelectorAll("[data-dest-filter-sheet]").forEach((wrap) => bindDestPicker(wrap));
  }

  function bindDestPicker(wrap, onChange) {
    if (!wrap || wrap.dataset.bound) return;
    wrap.dataset.bound = "1";
    const q = wrap.querySelector(".pv-dest-q");
    const hid = wrap.querySelector("input[type=hidden]");
    const box = wrap.querySelector(".pv-dest-list");
    let items = [];
    let idx = -1;
    const close = () => { box.hidden = true; if (box.parentElement === document.body) wrap.querySelector(".pv-dest-box").appendChild(box); q.setAttribute("aria-expanded", "false"); idx = -1; };
    // danh sách dùng position:fixed để không bị khung cuộn/accordion cắt
    const place = () => {
      if (box.hidden) return;
      // đưa danh sách ra <body>: khung chi tiết ca có transform nên position:fixed bên trong bị lệch
      if (box.parentElement !== document.body) document.body.appendChild(box);
      const r = q.getBoundingClientRect();
      const vh = window.innerHeight;
      const below = vh - r.bottom - 12;
      const above = r.top - 12;
      const want = Math.min(360, Math.max(220, box.scrollHeight));
      box.style.left = `${Math.round(r.left)}px`;
      box.style.width = `${Math.round(r.width)}px`;
      if (below >= Math.min(want, 240) || below >= above) {
        box.style.top = `${Math.round(r.bottom + 4)}px`;
        box.style.bottom = "auto";
        box.style.maxHeight = `${Math.round(Math.max(160, Math.min(360, below)))}px`;
      } else {
        box.style.top = "auto";
        box.style.bottom = `${Math.round(vh - r.top + 4)}px`;
        box.style.maxHeight = `${Math.round(Math.max(160, Math.min(360, above)))}px`;
      }
    };
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    const paint = () => {
      box.querySelectorAll("[data-dest-id]").forEach((el, i) => el.classList.toggle("on", i === idx));
      const on = box.querySelector(".on");
      if (on) on.scrollIntoView({ block: "nearest" });
    };
    const opt = (d, pinned) => `<span class="pv-dest-opt${d.id === hid.value ? " sel" : ""}" role="option" data-dest-id="${esc(d.id)}"><span>${esc(destName(d))}</span><small>${esc(d.country_code === "EU" ? "EU" : d.country_code === "XX" ? "" : d.country_code)}</small></span>`;
    const open = () => {
      if (q.disabled) return;
      const typed = q.value.trim() === destName(destById(hid.value)) ? "" : q.value;
      const { pinned, rest, other } = sortedLists(typed);
      items = pinned.concat(rest, other ? [other] : []);
      let html = "";
      if (pinned.length) html += `<span class="pv-dest-grp">Hay dùng</span>` + pinned.map((d) => opt(d, true)).join("");
      if (rest.length) html += `<span class="pv-dest-grp">${pinned.length ? "Tất cả các nước" : "Kết quả"}</span>` + rest.map((d) => opt(d)).join("");
      if (other) html += `<span class="pv-dest-grp">Khác</span>` + opt(other);
      box.innerHTML = html || `<span class="pv-dest-empty">Không thấy nước này.</span>`;
      box.hidden = false;
      place();
      q.setAttribute("aria-expanded", "true");
      idx = items.length && typed ? 0 : -1;
      paint();
    };
    const pick = (id) => {
      hid.value = id || "";
      q.value = destName(destById(id));
      close();
      if (onChange) onChange(hid.name, hid.value);
      hid.dispatchEvent(new Event("change", { bubbles: true }));
      if (typeof wrap._pvKindSync === "function") wrap._pvKindSync();
    };
    wrap._pvPick = pick;
    q.addEventListener("focus", open);
    q.addEventListener("input", () => { if (!q.value.trim()) hid.value = ""; open(); });
    q.addEventListener("keydown", (e) => {
      if (box.hidden && e.key === "ArrowDown") { open(); e.preventDefault(); return; }
      if (e.key === "ArrowDown") { idx = Math.min(items.length - 1, idx + 1); paint(); e.preventDefault(); }
      else if (e.key === "ArrowUp") { idx = Math.max(0, idx - 1); paint(); e.preventDefault(); }
      else if (e.key === "Enter") { if (!box.hidden && idx >= 0 && items[idx]) { pick(items[idx].id); e.preventDefault(); } }
      else if (e.key === "Escape") { if (!box.hidden) { close(); q.value = destName(destById(hid.value)); e.preventDefault(); e.stopPropagation(); } }
    });
    box.addEventListener("mousedown", (e) => e.preventDefault());
    box.addEventListener("click", (e) => { const o = e.target.closest("[data-dest-id]"); if (o) pick(o.dataset.destId); });
    q.addEventListener("blur", () => {
      setTimeout(() => {
        if (q.disabled) return;
        if (!q.value.trim()) { close(); return; }
        if (q.value.trim() !== destName(destById(hid.value))) {
          const { pinned, rest } = sortedLists(q.value);
          const m = pinned.concat(rest);
          if (m.length === 1) pick(m[0].id);
          else q.value = destName(destById(hid.value));
        }
        close();
      }, 150);
    });
  }

  function setPickerValue(wrap, id) {
    if (!wrap) return;
    const hid = wrap.querySelector("input[type=hidden]");
    const q = wrap.querySelector(".pv-dest-q");
    hid.value = id || "";
    q.value = destName(destById(id));
  }

  /** Bay nội địa -> khóa điểm đến ở Việt Nam. Khi đổi từ nội địa sang loại khác, giữ Việt Nam để nhân viên chọn lại. */
  function applyKindToPicker(form, kindSel, destNameAttr) {
    const kindEl = form.querySelector(kindSel);
    const wrap = form.querySelector(`[data-dest-picker="${destNameAttr}"]`);
    if (!kindEl || !wrap) return;
    const q = wrap.querySelector(".pv-dest-q");
    const note = wrap.querySelector(".pv-dest-note");
    const sync = () => {
      const k = kindOf(kindEl.value);
      const vn = vnDest();
      if (k === "domestic" && vn) {
        if (wrap.dataset.prevDest == null) wrap.dataset.prevDest = wrap.querySelector("input[type=hidden]").value;
        setPickerValue(wrap, vn.id);
        q.disabled = true;
        q.readOnly = true;
        if (note) { note.hidden = false; note.textContent = "Bay nội địa: điểm đến là Việt Nam. Chọn sân bay đến (SGN, HAN, DAD...) để ghi tỉnh/thành."; }
      } else {
        q.disabled = false;
        q.readOnly = false;
        if (wrap.dataset.prevDest != null) {
          const prev = wrap.dataset.prevDest;
          delete wrap.dataset.prevDest;
          if (prev !== (vn && vn.id)) setPickerValue(wrap, prev);
        }
        if (note) {
          const cur = destById(wrap.querySelector("input[type=hidden]").value);
          if (cur && cur.country_code === "VN" && k === "export") { note.hidden = false; note.textContent = "Điểm đến đang là Việt Nam. Chọn nước đến nếu ca này bay ra nước ngoài."; }
          else note.hidden = true;
        }
      }
    };
    wrap._pvKindSync = sync;
    kindEl.addEventListener("change", sync);
    sync();
  }

  /** Thay <select> điểm đến cũ bằng ô tìm kiếm (giữ nguyên name). */
  function upgradeSelect(sel) {
    if (!sel || sel.dataset.pvDestUpgraded) return null;
    const name = sel.getAttribute("name");
    const label = sel.closest("label");
    const value = sel.value;
    const holder = document.createElement("div");
    holder.innerHTML = destPickerField(name, value, { label: label ? (label.childNodes[0] && label.childNodes[0].nodeType === 3 ? label.childNodes[0].textContent.replace("*", "").trim() : "Điểm đến") : "Điểm đến", required: /\*/.test(label ? label.textContent.slice(0, 20) : "") });
    const wrap = holder.firstElementChild;
    if (label && label.classList.contains("full")) wrap.classList.add("full");
    sel.dataset.pvDestUpgraded = "1";
    if (label) label.replaceWith(wrap);
    else sel.replaceWith(wrap);
    bindDestPicker(wrap);
    return wrap;
  }

  function upgradeForm(form, destNameAttr, kindSel) {
    if (!form) return;
    let wrap = form.querySelector(`[data-dest-picker="${destNameAttr}"]`);
    if (!wrap) {
      const sel = form.querySelector(`select[name="${destNameAttr}"]`);
      if (sel) wrap = upgradeSelect(sel);
    }
    if (wrap && kindSel) applyKindToPicker(form, kindSel, destNameAttr);
    return wrap;
  }

  window.pvDestPickerField = destPickerField;
  window.pvCountryFilterBar = countryFilterBar;
  window.pvCountrySheetField = countrySheetField;
  window.pvBindCountryFilters = bindCountryFilters;
  window.pvPublishDestFilter = publishDestFilter;
  window.pvCaseMatchesDest = caseMatchesDest;
  window.pvUpgradeDestForm = upgradeForm;
  window.pvDestById = destById;
  window.pvVnDest = vnDest;
  window.pvDestName = destName;
  window.pvBindDestPicker = bindDestPicker;
  window.pvSetDestPicker = setPickerValue;
  window.PV_DEST_KIND_LABEL = KIND_LABEL;
  document.addEventListener("pv-meta-ready", () => {
    document.querySelectorAll("[data-country-bar] [data-dest-picker]").forEach((wrap) => {
      const hid = wrap.querySelector("input[type=hidden]");
      if (hid && hid.value) setPickerValue(wrap, hid.value);
    });
    const view = typeof state !== "undefined" && state ? state.view : "";
    const root = view === "customers" ? document.getElementById("view-customers") : view === "cases" ? document.getElementById("view-cases") : null;
    const hid = root && root.querySelector("[data-country-bar] input[type=hidden]");
    if (hid) publishDestFilter(hid.value);
  });
})();

/* ---------- Checklist: trạng thái template + lưu làm template (Admin) ---------- */
(function () {
  const cache = {};
  /* v1.88: dùng chung 1 yêu cầu khi bị gọi chồng lúc mở ca (trước gọi 2 lần), giữ kết quả 3 giây */
  const inflight = {};
  async function target(caseId) {
    const hit = cache[caseId];
    if (hit && Date.now() - hit.at < 3000) return hit.data;
    if (!inflight[caseId]) {
      inflight[caseId] = api(`/api/cases/${caseId}/checklist/template-target`)
        .then((r) => { cache[caseId] = { data: r.data, at: Date.now() }; return r.data; })
        .finally(() => { delete inflight[caseId]; });
    }
    return inflight[caseId];
  }
  function isAdmin() { return state.me && (state.me.role === "admin" || state.me.base_role === "admin"); }

  function bannerHtml(c, tg) {
    const kind = window.PV_DEST_KIND_LABEL[tg.case_kind] || tg.case_kind;
    const dest = tg.destination_name || "nước này";
    const has = (tg.existing || []).length > 0;
    const admin = isAdmin();
    let msg;
    if (has) {
      msg = `Template đang dùng: <strong>${esc(tg.existing[0].name)}</strong> (${tg.existing[0].item_count} giấy tờ).`;
    } else if (tg.destination_template_id === "dst_other") {
      msg = `Ca chưa có nước đến cụ thể nên chưa có template checklist. Chọn nước đến ở ô Điểm đến phía trên.`;
    } else {
      msg = `<strong>${esc(dest)}</strong> chưa có template checklist cho ${esc(kind)}. Thêm giấy tờ cho ca này bằng ô "Giấy tờ khác" bên dưới${admin ? `, rồi bấm "Lưu làm template" để các ca ${esc(dest)} sau tự có checklist này` : ""}.`;
    }
    const btn = admin && tg.destination_template_id && tg.destination_template_id !== "dst_other" && tg.source_items > 0
      ? `<button type="button" class="secondary small" data-pv-save-tpl="${esc(c.id)}">${has ? "Cập nhật template từ ca này" : "Lưu làm template"}</button>`
      : "";
    return `<div class="pv-tpl-state ${has ? "has" : "none"}" data-case="${esc(c.id)}"><span>${msg}</span>${btn}</div>`;
  }

  async function saveTpl(caseId, overwrite) {
    try {
      const r = await api(`/api/cases/${caseId}/checklist/save-template`, { method: "POST", body: JSON.stringify({ overwrite: !!overwrite }) });
      delete cache[caseId]; // vừa lưu template: lần mở lại phải lấy trạng thái mới
      const d = r.data;
      toast(`${d.overwrote ? "Đã cập nhật" : "Đã lưu"} template "${d.template_name}" (${d.items} giấy tờ). Ca mới cùng nước và loại ca sẽ tự có checklist này.`);
      closeModal();
      openCase(caseId).catch(showError);
    } catch (err) {
      if (err.status === 409) {
        const ex = (err.data && err.data.existing) || [];
        openModal("Ghi đè template?", `
          <p>Đã có template <strong>${esc(ex.map((x) => x.name).join(", ") || "")}</strong>. Ghi đè bằng checklist hiện tại của ca này?</p>
          <p class="small muted">Mục cũ của template được ẩn, không xóa. Checklist trên các ca đã mở giữ nguyên.</p>
          <div class="row-actions"><button type="button" class="primary" id="pvTplOverwrite">Ghi đè template</button><button type="button" class="secondary" id="pvTplCancel">Hủy</button></div>`);
        $("pvTplOverwrite").addEventListener("click", () => saveTpl(caseId, true));
        $("pvTplCancel").addEventListener("click", () => closeModal());
        return;
      }
      toast(err.message);
    }
  }

  async function decorate(c) {
    if (!c || isPartner()) return;
    const body = $("drawerBody");
    if (!body) return;
    const heads = [...body.querySelectorAll("h3")].filter((h) => /^Checklist giấy tờ/.test(h.textContent.trim()));
    if (!heads.length) return;
    let tg;
    try { tg = await target(c.id); } catch { return; }
    if (!state.currentCase || state.currentCase.id !== c.id) return;
    body.querySelectorAll(".pv-tpl-state").forEach((n) => n.remove());
    const h = heads[0];
    // đổi câu trống mặc định
    const empty = h.parentElement && [...h.parentElement.querySelectorAll("p.empty")].find((p) => p.textContent.includes("Chưa có checklist cho ca này"));
    if (empty && !(tg.existing || []).length) empty.textContent = "Checklist đang trống.";
    const div = document.createElement("div");
    div.innerHTML = bannerHtml(c, tg);
    const node = div.firstElementChild;
    // đặt ngay trên hàng ô "Giấy tờ khác" / nút thêm giấy tờ để câu "bên dưới" đúng; không có thì sau tiêu đề
    const blk = h.parentElement || body;
    const add = [...blk.querySelectorAll("[data-ck-label], [data-ck-add], button")].find((n) => (n.hasAttribute("data-ck-label") || n.hasAttribute("data-ck-add") || /Thêm giấy tờ/.test(n.textContent || "")) && h.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING);
    let row = add;
    while (row && row.parentElement && row.parentElement !== blk && !row.parentElement.contains(h)) row = row.parentElement;
    if (row && row.parentElement && row !== blk) row.before(node);
    else h.after(node);
    node.querySelectorAll("[data-pv-save-tpl]").forEach((b) => b.addEventListener("click", () => {
      const has = (tg.existing || []).length > 0;
      if (!has) {
        openModal("Lưu làm template", `
          <p>Lưu checklist hiện tại của ca <strong>${esc(tg.case_number)}</strong> thành template cho <strong>${esc(tg.destination_name)}</strong> · ${esc(window.PV_DEST_KIND_LABEL[tg.case_kind])}?</p>
          <p class="small muted">${tg.source_items} giấy tờ. Các ca mới cùng nước và loại ca sẽ tự có checklist này.</p>
          <div class="row-actions"><button type="button" class="primary" id="pvTplSave">Lưu template</button><button type="button" class="secondary" id="pvTplCancel">Hủy</button></div>`);
        $("pvTplSave").addEventListener("click", () => saveTpl(c.id, false));
        $("pvTplCancel").addEventListener("click", () => closeModal());
      } else {
        saveTpl(c.id, false);
      }
    }));
  }

  // Theo dõi nội dung chi tiết ca: mỗi lần checklist được vẽ lại thì gắn lại dòng trạng thái template.
  let pending = null;
  const schedule = () => {
    if (pending) return;
    pending = setTimeout(async () => {
      pending = null;
      const c = state.currentCase;
      if (!c) return;
      const body = $("drawerBody");
      if (!body) return;
      const heads = [...body.querySelectorAll("h3")].filter((h) => /^Checklist giấy tờ/.test(h.textContent.trim()));
      if (!heads.length) return;
      const has = body.querySelector(`.pv-tpl-state[data-case="${CSS.escape(c.id)}"]`);
      if (has) return;
      try { await decorate(c); } catch { /* không chặn */ }
    }, 250);
  };
  const start = () => {
    const body = $("drawerBody") || document.body;
    new MutationObserver(schedule).observe(body, { childList: true, subtree: true });
    schedule();
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
