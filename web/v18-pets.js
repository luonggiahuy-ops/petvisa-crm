/* Petvisa CRM v1.11: bé là bản ghi riêng. Chống tạo trùng bé (microchip / tên trong cùng khách),
   gợi ý gắn bé có sẵn; gắn bé có sẵn (kể cả của khách khác) vào ca. Không có tab Bé trên menu. */
(function () {
  const sp = (k) => (L.species && L.species[k]) || k || "";

  function petCard(p) {
    return `<div class="pdup-pet">
      <span class="pdup-ava" aria-hidden="true">${ico("paw", 16)}</span>
      <div><strong>${esc(p.name)}</strong> <span class="small muted">${esc(sp(p.species))}${p.breed ? " · " + esc(p.breed) : ""}</span>
        <div class="small">${p.microchip_number ? `Chip ${esc(p.microchip_number)}` : "Chưa có chip"}${p.date_of_birth ? ` · sinh ${esc(d(p.date_of_birth))}` : ""}</div>
        <div class="small muted">Chủ: ${esc(p.owner_names || "—")}</div></div>
    </div>`;
  }
  /** Khung cảnh báo trùng bé + các lựa chọn. Trả về HTML; gắn sự kiện bằng bindPetDup. */
  function petDupHtml(data, opts) {
    const p = data.existing_pet || {};
    const chipCase = data.reason === "microchip";
    const btns = [];
    if (p.is_owner) btns.push(`<button type="button" class="secondary small" data-pdup="open">Mở bé có sẵn</button>`);
    else if (opts.customerId) btns.push(`<button type="button" class="primary small" data-pdup="attach">Gắn bé này cho khách</button>`);
    if (p.is_owner && opts.destinationId) btns.push(`<button type="button" class="primary small" data-pdup="case">Mở ca cho bé có sẵn</button>`);
    if (data.can_force) btns.push(`<button type="button" class="ghost small" data-pdup="force">${esc(opts.forceLabel || "Vẫn tạo bé mới (bé khác cùng tên)")}</button>`);
    return `<div class="pdup" role="alert">
      <div class="pdup-head">${ico("alert", 16)} <strong>${chipCase ? "Số microchip đã có trong hệ thống" : "Khách này đã có bé cùng tên"}</strong></div>
      <p class="small" style="margin:4px 0 8px">${chipCase ? "Một bé chỉ có một bản ghi. Gắn bé có sẵn thay vì tạo mới." : "Kiểm tra lại: nếu là cùng một bé, mở bé có sẵn thay vì tạo thêm."}</p>
      ${petCard(p)}
      <div class="row-actions" style="margin-top:8px">${btns.join("")}</div>
    </div>`;
  }
  function bindPetDup(root, data, opts) {
    const p = data.existing_pet || {};
    root.querySelectorAll("[data-pdup]").forEach((b) => b.addEventListener("click", async () => {
      const act = b.dataset.pdup;
      try {
        if (act === "open") { closeModal(); openPet(p.id).catch(showError); }
        if (act === "attach") {
          await post(`/api/pets/${p.id}/owners`, { customer_id: opts.customerId, relation: "co_owner" });
          closeModal(); toast(`Đã gắn ${pvbe(p.name)} cho khách`); refresh();
          openCustomer(opts.customerId).catch(showError);
        }
        if (act === "case") {
          const r = await (typeof pvPostCase === "function" ? pvPostCase : (b) => post("/api/cases", b))({ customer_id: opts.customerId, pet_id: p.id, destination_id: opts.destinationId });
          closeModal(); toast(`Đã mở hồ sơ ${r.data.case_number} cho ${pvbe(p.name)}`); refresh();
          openCase(r.data.id).catch(showError);
        }
        if (act === "force" && opts.onForce) opts.onForce();
      } catch (err) { modalError(err); }
    }));
  }
  /** Dùng trong phiếu Thêm khách / Tạo nhanh: hiện cảnh báo trên đầu phiếu. */
  window.showPetDupInForm = function (form, data, opts) {
    form.querySelectorAll(".pdup").forEach((n) => n.remove());
    const box = document.createElement("div");
    box.className = "full";
    box.innerHTML = petDupHtml(data, { ...opts, forceLabel: data.can_force ? `Bấm ${opts.saveLabel || "Lưu"} lần nữa nếu là bé khác` : "" });
    const force = box.querySelector("[data-pdup=force]");
    if (force) force.remove();
    form.prepend(box);
    bindPetDup(box, data, opts);
    box.scrollIntoView({ block: "nearest" });
  };

  /* ---------- Thêm / sửa bé: kiểm trùng ---------- */
  openPetForm = function (p) {
    const editing = Boolean(p.id);
    openModal(editing ? `Sửa thông tin ${pvbe(p.name)}` : "+ Pet", `
      <form id="fPet" class="form-grid">
        <div class="full" id="petDupSlot"></div>
        ${petFields(p)}
        <label>Ngày cấy chip<input type="date" name="microchip_date" value="${esc(p.microchip_date || "")}" /></label>
        <label class="full">Ghi chú<textarea name="notes">${esc(p.notes || "")}</textarea></label>
        ${editing ? "" : `<p class="full small muted">Bé đã có trong hệ thống (ví dụ bé của vợ / chồng)? Bấm + Pet trong hồ sơ khách, chọn Không, để không tạo trùng.</p>`}
        <div class="full row-actions"><button class="primary" type="submit">${editing ? "Lưu" : "+ Pet"}</button></div>
      </form>`);
    const form = $("fPet");
    const submit = async (force) => {
      const body = Object.fromEntries(new FormData(form));
      if (!body.name) { modalError(new Error("Nhập tên bé")); return; }
      try {
        if (editing) await patch(`/api/pets/${p.id}`, body);
        else await post("/api/pets", { ...body, customer_id: p.customer_id, confirm_duplicate: Boolean(force) });
        closeModal();
        toast(editing ? "Đã lưu thông tin bé" : "Đã thêm bé");
        if (editing) openPet(p.id); else openCustomer(p.customer_id);
      } catch (err) {
        if (err.status === 409 && err.data && err.data.code === "pet_duplicate") {
          const slot = $("petDupSlot");
          slot.innerHTML = petDupHtml(err.data, { customerId: editing ? "" : p.customer_id });
          bindPetDup(slot, err.data, { customerId: p.customer_id, onForce: () => submit(true) });
          slot.scrollIntoView({ block: "nearest" });
          return;
        }
        modalError(err);
      }
    };
    form.addEventListener("submit", (e) => { e.preventDefault(); submit(false); });
  };

  /* ---------- Gắn bé có sẵn cho khách: đánh dấu bé đã là của khách ---------- */
  const baseLinkPet = openLinkPet;
  openLinkPet = function (c) {
    baseLinkPet(c);
    const box = $("petResults");
    if (!box) return;
    const mark = async () => {
      let mine = [];
      try { mine = ((await api(`/api/pets?customer_id=${encodeURIComponent(c.id)}`)).data || []).map((x) => x.id); } catch { return; }
      box.querySelectorAll("[data-link]").forEach((b) => {
        if (mine.includes(b.dataset.link) && !b.disabled) { b.disabled = true; b.textContent = "Đã là bé của khách"; b.classList.remove("primary"); b.classList.add("ghost"); }
      });
    };
    new MutationObserver(() => mark()).observe(box, { childList: true });
  };

  /* ---------- Ca: đổi bé / gắn bé có sẵn (cả bé của khách khác) ---------- */
  openCasePetForm = async function (c) {
    const res = await api(`/api/pets?customer_id=${encodeURIComponent(c.customer_id)}`);
    const pets = res.data || [];
    openModal(`Đổi / gắn bé có sẵn · ${esc(c.case_number)}`, `
      <form id="fCasePet" class="form-grid">
        <label class="full">Bé của ${esc(c.customer_name || "khách")}<select name="pet_id">${pets.map((p) => `<option value="${esc(p.id)}" ${p.id === c.pet_id ? "selected" : ""}>${esc(p.name)}${sp(p.species) ? " · " + esc(sp(p.species)) : ""}${p.microchip_number ? " · chip " + esc(p.microchip_number) : ""}</option>`).join("")}</select></label>
        <div class="full row-actions"><button class="primary" type="submit">Lưu</button></div>
      </form>
      <div class="cpet-other">
        <h4>Link Pet của ba mẹ khác</h4>
        <p class="small muted" style="margin:0 0 6px">Ví dụ bé đứng tên vợ / chồng. Ba mẹ của ca sẽ được thêm làm đồng chủ của bé; không tạo bé mới. Mỗi ca có một bé; bé có thể có nhiều ca.</p>
        <div class="toolbar"><input class="grow" id="cpetQ" placeholder="Tên bé, số microchip, tên / SĐT chủ" /><button class="secondary" id="cpetFind" type="button">Tìm</button></div>
        <div id="cpetResults"></div>
      </div>
      <p class="small muted">Đổi bé không xóa giấy tờ đã có trong ca. Nếu bé khác loài, hệ thống sẽ hỏi cập nhật checklist theo loài.</p>`);
    const apply = async (petId, pet, linkOwner) => {
      if (petId === c.pet_id) { closeModal(); return; }
      try {
        await patch(`/api/cases/${c.id}`, linkOwner ? { pet_id: petId, link_owner: true } : { pet_id: petId });
        refresh();
        const oldSpecies = c.pet_species || "";
        if (pet && oldSpecies && pet.species !== oldSpecies && can("checklist.edit")) { openSpeciesSyncPrompt(c, oldSpecies, pet); return; }
        closeModal();
        toast(linkOwner ? `Đã gắn bé ${pet ? pet.name : ""} vào ca` : "Đã đổi bé cho ca");
        openCase(c.id).catch(showError);
      } catch (err) { modalError(err); }
    };
    $("fCasePet").addEventListener("submit", (e) => {
      e.preventDefault();
      const petId = new FormData(e.target).get("pet_id");
      apply(petId, pets.find((p) => p.id === petId), false);
    });
    const mine = new Set(pets.map((p) => p.id));
    const find = async () => {
      const q = $("cpetQ").value.trim();
      const box = $("cpetResults");
      if (!q) { box.innerHTML = ""; return; }
      try {
        const rows = ((await api(`/api/pets?q=${encodeURIComponent(q)}`)).data || []).filter((p) => !mine.has(p.id)).slice(0, 12);
        box.innerHTML = rows.length
          ? `<div class="cpet-list">${rows.map((p) => `<div class="cpet-row">${petCard({ ...p, owner_names: p.owner_names || p.customer_name })}<button type="button" class="primary small" data-cpet="${esc(p.id)}">Gắn vào ca</button></div>`).join("")}</div>`
          : `<p class="empty">Không tìm thấy bé khác khớp "${esc(q)}".</p>`;
        box.querySelectorAll("[data-cpet]").forEach((b) => b.addEventListener("click", () => {
          const pet = rows.find((x) => x.id === b.dataset.cpet);
          apply(pet.id, pet, true);
        }));
      } catch (err) { modalError(err); }
    };
    $("cpetFind").addEventListener("click", find);
    $("cpetQ").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); find(); } });
  };
})();
