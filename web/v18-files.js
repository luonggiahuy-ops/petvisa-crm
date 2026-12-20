/* Petvisa CRM v1.9: Tải file lên từ menu tạo nhanh (chọn bé / khách / ca), tệp của khách,
   checklist theo loài (ẩn mục không áp dụng, không xóa). */
(function () {
  if (typeof ICO_PATHS === "object" && !ICO_PATHS.upload) {
    ICO_PATHS.upload = '<path d="M12 15V4"/><path d="M7.5 8.5 12 4l4.5 4.5"/><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>';
  }
  const SPECIES_VI = { dog: "Chó", cat: "Mèo", other: "Khác" };
  const TYPE_VI = { pet: "Bé", customer: "Khách", case: "Ca" };

  /* ---------- Menu tạo nhanh ---------- */
  const origRun = runQuickAdd;
  runQuickAdd = function (kind) {
    if (kind === "file") { openQuickUpload().catch((err) => toast(err.message)); return; }
    return origRun(kind);
  };
  const itemHtml = (cls) => `<button type="button" class="${cls}" ${cls === "sheet-item" ? "" : 'role="menuitem"'} data-qa-file="1">${ico("upload", cls === "sheet-item" ? 16 : 15)} Tải file lên</button>`;
  const origSheet = openQuickSheet;
  openQuickSheet = function () {
    origSheet();
    const sheet = $("crmSheet");
    if (!sheet || !canUpload() || isPartner() || sheet.querySelector("[data-qa-file]")) return;
    const head = sheet.querySelector(".pv-sheet-head");
    if (head) head.insertAdjacentHTML("afterend", itemHtml("sheet-item"));
    else sheet.insertAdjacentHTML("beforeend", itemHtml("sheet-item"));
    sheet.querySelector("[data-qa-file]").addEventListener("click", () => { sheet.remove(); runQuickAdd("file"); });
  };
  const origSide = buildSidebar;
  buildSidebar = function () {
    origSide.apply(this, arguments);
    const menu = document.querySelector("#deskSidebar .crm-add-menu");
    if (!menu || !canUpload() || isPartner() || menu.querySelector("[data-qa-file]")) return;
    menu.insertAdjacentHTML("beforeend", itemHtml(""));
    menu.querySelector("[data-qa-file]").addEventListener("click", () => { closeAddMenu(); runQuickAdd("file"); });
  };

  /* ---------- Hộp thoại tải file ---------- */
  async function recent(type) {
    try {
      if (type === "case") {
        const r = await api("/api/cases?sort=updated_at&dir=desc&picker=1");
        return (r.data || []).slice(0, 8).map((x) => ({ id: x.id, kind: "case", title: `${x.case_number} · ${pvbe(x.pet_name)}`, subtitle: [x.customer_name, x.destination_name].filter(Boolean).join(" · ") }));
      }
      if (type === "customer") {
        const r = await api("/api/customers?picker=1");
        return (r.data || []).slice(0, 8).map((x) => ({ id: x.id, kind: "customer", title: x.full_name, subtitle: [x.phone, x.city].filter(Boolean).join(" · ") }));
      }
      const r = await api("/api/pets");
      return (r.data || []).slice(0, 8).map((x) => ({ id: x.id, kind: "pet", title: x.name, subtitle: [SPECIES_VI[x.species] || x.species, x.breed, x.microchip_number ? `chip ${x.microchip_number}` : ""].filter(Boolean).join(" · ") }));
    } catch { return []; }
  }
  async function searchTargets(type, q) {
    if (!q || q.trim().length < 2) return recent(type);
    const r = await api(`/api/search?picker=1&q=${encodeURIComponent(q.trim())}`);
    const g = (r.data && r.data.groups) || {};
    return ({ case: g.cases, customer: g.customers, pet: g.pets }[type] || []).slice(0, 10);
  }

  async function openQuickUpload(preset) {
    if (!canUpload() || isPartner()) { toast("Tài khoản này không tải tệp lên"); return; }
    let files = [];
    let type = preset && preset.type || "";
    let target = preset && preset.target || null;
    let seq = 0;
    openModal("Tải file lên", `
      <form id="fQUp" class="form-grid qup">
        <label class="full">Chọn tệp *<input type="file" id="qupFile" multiple accept="${ACCEPT_FILES}" /></label>
        <div class="full qup-files small muted" id="qupFiles">Chưa chọn tệp. PDF, JPG, PNG, HEIC, DOC, DOCX, tối đa 25 MB mỗi tệp.</div>
        <div class="full"><span class="qup-lbl">Tệp này thuộc về *</span>
          <div class="qup-seg" role="radiogroup" aria-label="Tệp thuộc về">
            ${["pet", "customer", "case"].map((k) => `<button type="button" role="radio" data-qtype="${k}" aria-checked="false">${ico(k === "pet" ? "paw" : k === "customer" ? "user" : "folder", 15)} ${TYPE_VI[k]}</button>`).join("")}
          </div></div>
        <div class="full qup-pick" id="qupPick" hidden>
          <input id="qupQ" placeholder="Tìm..." autocomplete="off" />
          <div class="qup-results" id="qupRes" role="listbox"></div>
        </div>
        <div class="full qup-chosen" id="qupChosen" hidden></div>
        <label class="full" id="qupCkWrap" hidden>Gắn vào mục checklist (không bắt buộc)<select id="qupCk"><option value="">Không gắn mục checklist</option></select></label>
        <label class="full">Mô tả (không bắt buộc)<input id="qupLabel" placeholder="Ví dụ: hộ chiếu ba mẹ, sổ tiêm" /></label>
        <p class="full small muted" style="margin:0">Ảnh được nén mặc định để giấy tờ vẫn đọc được. Tệp chỉ tải được khi đã đăng nhập.</p>
        <div class="full row-actions"><button class="primary" type="submit" id="qupSubmit" disabled>Tải lên</button></div>
      </form>`);
    const form = $("fQUp");
    const sync = () => {
      $("qupSubmit").disabled = !(files.length && target);
      $("qupSubmit").textContent = files.length > 1 ? `Tải ${files.length} tệp lên` : "Tải lên";
    };
    const renderFiles = () => {
      $("qupFiles").innerHTML = files.length
        ? files.map((f) => `<span class="qup-file">${ico("file", 14)} ${esc(f.name)} <span class="muted">${esc(fileSize(f.size))}</span>${f.size > 25 * 1024 * 1024 ? ' <span class="crm-pill st-bad">quá 25 MB</span>' : ""}</span>`).join("")
        : "Chưa chọn tệp.";
    };
    const renderChosen = async () => {
      const el = $("qupChosen");
      if (!target) { el.hidden = true; $("qupCkWrap").hidden = true; $("qupPick").hidden = !type; sync(); return; }
      el.hidden = false;
      $("qupPick").hidden = true;
      el.innerHTML = `<span class="qup-chip">${ico(type === "pet" ? "paw" : type === "customer" ? "user" : "folder", 15)} <span><strong>${esc(TYPE_VI[type])}: ${esc(target.title)}</strong>${target.subtitle ? `<br><span class="small muted">${esc(target.subtitle)}</span>` : ""}</span></span><button type="button" class="small ghost" id="qupChange">Đổi</button>`;
      $("qupChange").addEventListener("click", () => { target = null; renderChosen(); $("qupQ").focus(); });
      const wrap = $("qupCkWrap");
      wrap.hidden = type !== "case";
      if (type === "case") {
        const sel = $("qupCk");
        sel.innerHTML = '<option value="">Không gắn mục checklist</option>';
        try {
          const r = await api(`/api/cases/${target.id}/checklist`);
          const items = (r.data && (r.data.items || r.data)) || [];
          sel.innerHTML += items.filter((i) => !i.species_hidden).map((i) => `<option value="${esc(i.id)}">${esc(i.label)}${i.status === "missing" ? " (còn thiếu)" : ""}</option>`).join("");
        } catch { /* có thể không có quyền xem checklist */ }
      }
      sync();
    };
    const runSearch = async () => {
      const my = ++seq;
      const res = $("qupRes");
      res.innerHTML = '<p class="small muted">Đang tìm...</p>';
      let list = [];
      try { list = await searchTargets(type, $("qupQ").value); } catch (err) { res.innerHTML = `<p class="small error">${esc(err.message)}</p>`; return; }
      if (my !== seq) return;
      res.innerHTML = list.length
        ? `${$("qupQ").value.trim().length < 2 ? '<p class="small muted qup-hint">Gần đây</p>' : ""}${list.map((x, i) => `<button type="button" role="option" class="qup-opt" data-i="${i}"><strong>${esc(x.title)}</strong>${x.subtitle ? `<span class="small muted">${esc(x.subtitle)}</span>` : ""}</button>`).join("")}`
        : '<p class="small muted">Không tìm thấy. Thử tên khách, tên bé, số điện thoại hoặc mã ca.</p>';
      res.querySelectorAll("[data-i]").forEach((b) => b.addEventListener("click", () => { target = list[Number(b.dataset.i)]; renderChosen(); }));
    };
    let timer = 0;
    $("qupQ").addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(runSearch, 220); });
    form.querySelectorAll("[data-qtype]").forEach((b) => b.addEventListener("click", () => {
      type = b.dataset.qtype;
      target = null;
      form.querySelectorAll("[data-qtype]").forEach((x) => x.setAttribute("aria-checked", x === b ? "true" : "false"));
      $("qupQ").value = "";
      $("qupQ").placeholder = type === "case" ? "Tìm mã ca, tên bé, tên khách..." : type === "pet" ? "Tìm tên bé hoặc số chip..." : "Tìm tên khách hoặc số điện thoại...";
      renderChosen();
      runSearch();
      setTimeout(() => $("qupQ").focus(), 0);
    }));
    $("qupFile").addEventListener("change", (e) => { files = Array.from(e.target.files || []); renderFiles(); sync(); });
    if (type) { const b = form.querySelector(`[data-qtype="${type}"]`); if (b) b.setAttribute("aria-checked", "true"); renderChosen(); }
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      modalError(null);
      if (!files.length) { modalError(new Error("Chọn ít nhất một tệp")); return; }
      if (!type || !target) { modalError(new Error("Chọn tệp thuộc bé, khách hay ca trước khi tải lên")); return; }
      const big = files.find((f) => f.size > 25 * 1024 * 1024);
      if (big) { modalError(new Error(`Tệp ${big.name} vượt quá 25 MB`)); return; }
      const btn = $("qupSubmit");
      btn.disabled = true;
      const key = { pet: "pet_id", customer: "customer_id", case: "case_id" }[type];
      const ck = type === "case" ? $("qupCk").value : "";
      const label = $("qupLabel").value.trim();
      let ok = 0;
      const notes = [];
      try {
        for (const f of files) {
          btn.textContent = `Đang tải ${ok + 1}/${files.length}...`;
          const fd = new FormData();
          fd.append("file", f, f.name);
          if (typeof prepareFormDataImages === "function") await prepareFormDataImages(fd);
          notes.push(...(fd._petvisaCompressNotes || []));
          fd.set(key, target.id);
          if (ck) fd.set("checklist_item_id", ck);
          if (label) fd.set("label", files.length > 1 ? `${label} (${f.name})` : label);
          await api("/api/attachments", { method: "POST", body: fd });
          ok++;
        }
      } catch (err) {
        modalError(new Error(`${ok ? `Đã tải ${ok}/${files.length} tệp. ` : ""}${err.message}`));
        btn.disabled = false; btn.textContent = "Thử lại";
        files = files.slice(ok); renderFiles();
        return;
      }
      closeModal();
      toast([`Đã tải ${ok} tệp lên ${TYPE_VI[type].toLowerCase()} ${target.title}`, ...notes].join(" · "));
      if (type === "case") openCase(target.id).catch(showError);
      else if (type === "pet") openPet(target.id).catch(showError);
      else openCustomer(target.id).catch(showError);
    });
  }
  window.openQuickUpload = openQuickUpload;

  /* ---------- Tệp của khách trong trang khách ---------- */
  const origCust = openCustomer;
  openCustomer = async function (id) {
    await origCust(id);
    const body = $("drawerBody");
    if (!body || isPartner() && !can("documents.upload")) return;
    let list = [];
    try { list = (await api(`/api/attachments?customer_id=${encodeURIComponent(id)}`)).data || []; } catch { return; }
    if (body.querySelector("#custFiles")) return;
    const sec = document.createElement("section");
    sec.id = "custFiles";
    sec.className = "pvc-sec";
    const rest = body.querySelector("#pvcRest");
    const count = list.length ? `<span class="small muted">${list.length} tệp</span>` : "";
    sec.innerHTML = `<h3 class="pvc-sec-head">Tệp của khách ${count}</h3>
      ${list.length ? `<p class="small muted pvc-sec-help">Giấy tờ của ba mẹ (hộ chiếu, CCCD...). Giấy tờ của bé hoặc của ca nên tải vào bé hoặc ca.</p>` : ""}
      ${attachmentsBlock(list, {})}`;
    if (rest) rest.appendChild(sec); else body.appendChild(sec);
    bindAttachments(sec, { customer_id: id }, () => openCustomer(id).catch(showError));
  };

  /* ---------- Checklist theo loài ---------- */
  const usCatNote = "Mèo đi Mỹ: không áp dụng CDC Dog Import Form, không giới hạn sân bay theo CDC, không cần RNATT/titer. Giấy tiêm dại và giấy sức khỏe tùy bang và hãng bay.";
  function speciesNote(c) {
    const sp = c.pet_species || (c.checklist_species && c.checklist_species.species);
    const cc = String(c.destination_country_code || c.destination_code || "").toUpperCase();
    if (cc === "US" && sp && sp !== "dog") return usCatNote.replace("Mèo", SPECIES_VI[sp] || "Bé");
    return "";
  }
  window.checklistSpeciesNote = speciesNote;
  const origCk = checklistBlock;
  checklistBlock = function (c, ckOpts) {
    let html = origCk(c, ckOpts);
    if (!c.checklist) return html;
    const petId = ckOpts && ckOpts.petId;
    const pet = petId && Array.isArray(c.case_pets) ? c.case_pets.find((x) => x.pet_id === petId) : null;
    const info = c.checklist_species || {};
    const note = speciesNote(pet ? { ...c, pet_species: pet.species } : c);
    const pending = petId ? 0 : Number(info.to_hide || 0) + Number(info.to_restore || 0);
    const canEdit = can("checklist.edit");
    const banner = `${pending ? `<div class="ck-species-banner warn">${ico("alert", 16)} <span>Checklist chưa khớp loài của bé (${esc(SPECIES_VI[info.species] || info.species || "")}): ${info.to_hide ? `${info.to_hide} mục không còn áp dụng` : ""}${info.to_hide && info.to_restore ? ", " : ""}${info.to_restore ? `${info.to_restore} mục áp dụng lại` : ""}.</span>${canEdit ? ' <button class="small primary" type="button" id="btnCkSpecies">Cập nhật checklist theo loài</button>' : ""}</div>` : ""}
      ${note ? `<div class="ck-species-banner info">${ico("paw", 16)} <span>${esc(note)}</span></div>` : ""}`;
    html = html.replace(/(<h3[^>]*>Checklist giấy tờ theo điểm đến[\s\S]*?<\/h3>)/, `$1${banner}`);
    return html;
  };

})();
