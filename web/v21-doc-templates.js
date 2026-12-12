/* Petvisa CRM: quản lý Template checklist (chỉ Admin). */
const DOC_SP_VI = { all: "Mọi loài", dog: "Chó", cat: "Mèo", other: "Khác" };
const DOC_PREP_VI = { parent: "Ba mẹ", petvisa: "Petvisa", vet: "Thú y", authority: "Chi cục" };

async function adminDocTemplates(box) {
  if (typeof isAdmin !== "function" || !isAdmin()) {
    box.innerHTML = `<div class="card"><p class="empty">Chỉ Admin mới quản lý template checklist.</p></div>`;
    return;
  }
  if (state.docTplId) return adminDocTemplateEdit(box, state.docTplId);
  await adminDocTemplateList(box);
}

function docDestLabel(t) {
  if (Number(t.dest_any) === 1) return "Mọi điểm đến";
  const ds = t.destinations || [];
  if (!ds.length) return "Chưa chọn điểm đến";
  return ds.map((d) => d.country_name).join(", ");
}

function docKindLabel(k) {
  return (k === "import" ? "Ca nhập" : k === "domestic" ? "Bay nội địa" : k === "any" ? "Mọi loại ca" : "Ca xuất");
}

async function adminDocTemplateList(box) {
  const includeHidden = Boolean(state.docTplShowHidden);
  const res = await api(`/api/doc-templates?include_hidden=${includeHidden ? "1" : "0"}`);
  const { templates, kinds, destinations } = res.data;
  box.innerHTML = `
    <div class="card pv-dtpl">
      <div class="card-head"><h2>Template checklist</h2>
        <span class="row-actions" style="margin:0">
          <label class="small" style="display:flex;gap:.4rem;align-items:center"><input type="checkbox" id="dtplHidden" ${includeHidden ? "checked" : ""} /> Hiện template đã ẩn</label>
          <button type="button" class="primary small" id="dtplNew">Template mới</button>
        </span>
      </div>
      <p class="small muted" style="margin-top:0">Mỗi template gắn với điểm đến và loại ca. Khi tạo ca hoặc đổi điểm đến / loại ca, hệ thống chọn template khớp nhất (điểm đến cụ thể thắng mọi điểm đến; loại ca cụ thể thắng mọi loại). Sửa template chỉ áp vào ca mới; muốn bổ sung mục còn thiếu cho ca đang mở thì mở template và bấm Cập nhật các ca đang mở. Ẩn template không xóa giấy tờ đã gắn trên ca.</p>
      ${templates.length ? `<table class="pv-dtpl-table"><thead><tr><th>Tên</th><th>Loại ca</th><th>Điểm đến</th><th>Loài</th><th>Giấy tờ</th><th></th></tr></thead><tbody>
        ${templates.map((t) => `<tr class="${t.is_active ? "" : "ck-hidden"}" data-dtpl="${esc(t.id)}">
          <td><strong>${esc(t.name)}</strong>${t.is_active ? "" : ' <span class="crm-pill ck-hidden-pill">Đã ẩn</span>'}
            ${t.description ? `<br><span class="small muted">${esc(t.description)}</span>` : ""}</td>
          <td>${esc(docKindLabel(t.case_kind))}</td>
          <td>${esc(docDestLabel(t))}</td>
          <td>${esc(DOC_SP_VI[t.species] || t.species)}</td>
          <td>${Number(t.item_count || 0)} mục${t.required_count ? ` · ${t.required_count} bắt buộc` : ""}</td>
          <td class="row-actions">${t.is_active ? `<button type="button" class="ghost small" data-hide="${esc(t.id)}">Ẩn</button>` : `<button type="button" class="ghost small" data-restore="${esc(t.id)}">Hiện lại</button>`}</td>
        </tr>`).join("")}
      </tbody></table>` : `<p class="empty">Chưa có template.</p>`}
    </div>`;
  $("dtplHidden").addEventListener("change", () => { state.docTplShowHidden = $("dtplHidden").checked; adminDocTemplateList(box).catch(showError); });
  $("dtplNew").addEventListener("click", () => openDocTplForm({ kinds, destinations }));
  box.querySelectorAll("[data-dtpl]").forEach((tr) => tr.addEventListener("click", (e) => {
    if (e.target.closest("button")) return;
    state.docTplId = tr.dataset.dtpl;
    adminDocTemplates(box).catch(showError);
  }));
  box.querySelectorAll("[data-hide]").forEach((b) => b.addEventListener("click", async (e) => {
    e.stopPropagation();
    if (!(await pvConfirm(`Ẩn template này? Giấy tờ đã gắn trên ca được giữ nguyên.`))) return;
    try { await api(`/api/doc-templates/${b.dataset.hide}`, { method: "DELETE" }); toast("Đã ẩn template"); adminDocTemplateList(box).catch(showError); }
    catch (err) { showError(err); }
  }));
  box.querySelectorAll("[data-restore]").forEach((b) => b.addEventListener("click", async (e) => {
    e.stopPropagation();
    try { await api(`/api/doc-templates/${b.dataset.restore}`, { method: "PATCH", body: JSON.stringify({ is_active: 1 }) }); toast("Đã hiện lại template"); adminDocTemplateList(box).catch(showError); }
    catch (err) { showError(err); }
  }));
}

function openDocTplForm(meta, existing) {
  const kinds = (meta.kinds || []).map((k) => `<option value="${esc(k.id)}" ${existing && existing.case_kind === k.id ? "selected" : k.id === "export" && !existing ? "selected" : ""}>${esc(k.label)}</option>`).join("");
  const destAny = existing ? Number(existing.dest_any) === 1 : false;
  const selected = new Set((existing && existing.destinations || []).map((d) => d.id));
  const dests = (meta.destinations || []).map((d) => `<label class="pv-dtpl-dest"><input type="checkbox" name="destination_ids" value="${esc(d.id)}" ${selected.has(d.id) ? "checked" : ""} ${destAny ? "disabled" : ""} /> ${esc(d.country_name)}</label>`).join("");
  openModal(existing ? "Sửa điều kiện template" : "Template checklist mới", `
    <form id="fDocTpl" class="form-grid">
      <label class="full">Tên *<input name="name" required maxlength="200" value="${esc(existing ? existing.name : "")}" /></label>
      <label class="full">Mô tả<input name="description" maxlength="1000" value="${esc(existing && existing.description ? existing.description : "")}" /></label>
      <label>Loại ca<select name="case_kind">${kinds}</select></label>
      <label>Loài<select name="species">
        ${["all", "dog", "cat", "other"].map((s) => `<option value="${s}" ${existing && existing.species === s ? "selected" : ""}>${DOC_SP_VI[s]}</option>`).join("")}
      </select></label>
      <label class="full"><input type="checkbox" name="dest_any" value="1" ${destAny ? "checked" : ""} /> Mọi điểm đến</label>
      <fieldset class="full pv-dtpl-dests"><legend>Điểm đến</legend>${dests}</fieldset>
      <div class="full row-actions"><button type="submit" class="primary">Lưu</button></div>
    </form>`);
  const form = $("fDocTpl");
  const any = form.querySelector("[name=dest_any]");
  const sync = () => form.querySelectorAll("[name=destination_ids]").forEach((c) => { c.disabled = any.checked; });
  any.addEventListener("change", sync);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const body = {
      name: fd.get("name"),
      description: fd.get("description") || null,
      case_kind: fd.get("case_kind"),
      species: fd.get("species"),
      dest_any: any.checked ? 1 : 0,
      destination_ids: [...form.querySelectorAll("[name=destination_ids]:checked")].map((c) => c.value),
    };
    try {
      if (existing) {
        await api(`/api/doc-templates/${existing.id}`, { method: "PATCH", body: JSON.stringify(body) });
        toast("Đã lưu điều kiện template");
        closeModal();
        const box = $("adminBody");
        if (box) adminDocTemplateEdit(box, existing.id).catch(showError);
      } else {
        const created = await api("/api/doc-templates", { method: "POST", body: JSON.stringify(body) });
        closeModal();
        toast("Đã tạo template");
        state.docTplId = created.data.id;
        adminDocTemplates($("adminBody")).catch(showError);
      }
    } catch (err) { modalError(err); }
  });
}

async function adminDocTemplateEdit(box, id) {
  const res = await api(`/api/doc-templates/${id}`);
  const { template: t, kinds, destinations, prepared_by: prep } = res.data;
  const items = t.items || [];
  const visible = items.filter((i) => i.is_active);
  const hidden = items.filter((i) => !i.is_active);
  const showHid = Boolean(state.docTplItemHidden);
  box.innerHTML = `
    <div class="card pv-dtpl">
      <div class="card-head">
        <h2><button type="button" class="ghost small" id="dtplBack">Quay lại</button> ${esc(t.name)}${t.is_active ? "" : ' <span class="crm-pill ck-hidden-pill">Đã ẩn</span>'}</h2>
        <span class="row-actions" style="margin:0">
          <button type="button" class="secondary small" id="dtplCond">Sửa điều kiện</button>
          ${t.is_active ? `<button type="button" class="secondary small" id="dtplApply">Cập nhật các ca đang mở</button>` : ""}
        </span>
      </div>
      <p class="small muted" style="margin-top:0">${esc(docKindLabel(t.case_kind))} · ${esc(docDestLabel(t))} · ${esc(DOC_SP_VI[t.species] || t.species)}
        ${t.description ? `<br>${esc(t.description)}` : ""}
        <br>Sửa giấy tờ ở đây chỉ áp vào ca mới. Nút Cập nhật các ca đang mở chỉ thêm mục còn thiếu, không xóa và không đổi trạng thái mục đã có.</p>
      <div class="row-actions" style="margin:0 0 0.8rem">
        <button type="button" class="primary small" id="dtplAddItem">Thêm giấy tờ</button>
        <label class="small" style="display:flex;gap:.4rem;align-items:center"><input type="checkbox" id="dtplItemHid" ${showHid ? "checked" : ""} /> Hiện mục đã ẩn</label>
      </div>
      ${visible.length || (showHid && hidden.length) ? `<table class="pv-dtpl-table"><thead><tr><th>Giấy tờ</th><th>Loài</th><th>Người chuẩn bị</th><th>Bắt buộc</th><th></th></tr></thead><tbody>
        ${(showHid ? items : visible).map((i, idx, arr) => {
          const visArr = showHid ? items : visible;
          const pos = visArr.findIndex((x) => x.id === i.id);
          return `<tr class="${i.is_active ? "" : "ck-hidden"}" data-item="${esc(i.id)}">
          <td><strong>${esc(i.label)}</strong>${i.is_active ? "" : ' <span class="crm-pill ck-hidden-pill">Đã ẩn</span>'}
            ${i.description ? `<br><span class="small muted">${esc(i.description)}</span>` : ""}
            <div class="small muted">${esc(i.item_key)}</div></td>
          <td>${esc(DOC_SP_VI[i.species] || i.species)}</td>
          <td>${esc(DOC_PREP_VI[i.prepared_by] || (Number(i.customer_provides) ? "Ba mẹ" : "Petvisa"))}</td>
          <td><button type="button" class="crm-pill ${i.is_required ? "pv-req-badge" : "pv-opt-badge"}" data-toggle-req="${esc(i.id)}" data-req="${i.is_required ? 1 : 0}" aria-pressed="${i.is_required ? "true" : "false"}">${i.is_required ? "Bắt buộc" : "Không bắt buộc"}</button></td>
          <td class="row-actions">
            <button type="button" class="ghost small" data-up="${esc(i.id)}" ${pos === 0 ? "disabled" : ""} aria-label="Lên">Lên</button>
            <button type="button" class="ghost small" data-down="${esc(i.id)}" ${pos === visArr.length - 1 ? "disabled" : ""} aria-label="Xuống">Xuống</button>
            <button type="button" class="ghost small" data-edit-item="${esc(i.id)}">Sửa</button>
            ${i.is_active ? `<button type="button" class="ghost small" data-hide-item="${esc(i.id)}">Ẩn</button>` : `<button type="button" class="ghost small" data-show-item="${esc(i.id)}">Hiện lại</button>`}
          </td></tr>`;
        }).join("")}
      </tbody></table>` : `<p class="empty">Chưa có giấy tờ trong template.</p>`}
    </div>`;
  $("dtplBack").addEventListener("click", () => { state.docTplId = null; adminDocTemplates(box).catch(showError); });
  $("dtplCond").addEventListener("click", () => openDocTplForm({ kinds, destinations }, t));
  const applyBtn = $("dtplApply");
  if (applyBtn) applyBtn.addEventListener("click", async () => {
    if (!(await pvConfirm("Thêm các giấy tờ còn thiếu vào các ca đang mở khớp template này? Không xóa và không đổi trạng thái mục đã có."))) return;
    try {
      const r = await api(`/api/doc-templates/${t.id}/apply-open-cases`, { method: "POST", body: "{}" });
      toast(`Đã rà ${r.data.cases} ca đang mở, thêm ${r.data.created} mục còn thiếu.`);
    } catch (err) { showError(err); }
  });
  $("dtplAddItem").addEventListener("click", () => openDocItemForm(t, null, prep));
  $("dtplItemHid").addEventListener("change", () => { state.docTplItemHidden = $("dtplItemHid").checked; adminDocTemplateEdit(box, id).catch(showError); });
  const refresh = () => adminDocTemplateEdit(box, id).catch(showError);
  const orderIds = () => (showHid ? items : visible).map((i) => i.id);
  box.querySelectorAll("[data-toggle-req]").forEach((b) => b.addEventListener("click", async () => {
    try {
      await api(`/api/doc-templates/${t.id}/items/${b.dataset.toggleReq}`, { method: "PATCH", body: JSON.stringify({ is_required: Number(b.dataset.req) ? 0 : 1 }) });
      refresh();
    } catch (err) { showError(err); }
  }));
  box.querySelectorAll("[data-up]").forEach((b) => b.addEventListener("click", async () => {
    const ids = orderIds();
    const i = ids.indexOf(b.dataset.up);
    if (i <= 0) return;
    [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]];
    try { await api(`/api/doc-templates/${t.id}/items/reorder`, { method: "POST", body: JSON.stringify({ ids }) }); refresh(); }
    catch (err) { showError(err); }
  }));
  box.querySelectorAll("[data-down]").forEach((b) => b.addEventListener("click", async () => {
    const ids = orderIds();
    const i = ids.indexOf(b.dataset.down);
    if (i < 0 || i >= ids.length - 1) return;
    [ids[i + 1], ids[i]] = [ids[i], ids[i + 1]];
    try { await api(`/api/doc-templates/${t.id}/items/reorder`, { method: "POST", body: JSON.stringify({ ids }) }); refresh(); }
    catch (err) { showError(err); }
  }));
  box.querySelectorAll("[data-edit-item]").forEach((b) => b.addEventListener("click", () => {
    const item = items.find((i) => i.id === b.dataset.editItem);
    openDocItemForm(t, item, prep);
  }));
  box.querySelectorAll("[data-hide-item]").forEach((b) => b.addEventListener("click", async () => {
    if (!(await pvConfirm("Ẩn giấy tờ này khỏi template? Ca đã có mục này giữ nguyên."))) return;
    try { await api(`/api/doc-templates/${t.id}/items/${b.dataset.hideItem}`, { method: "DELETE" }); toast("Đã ẩn giấy tờ"); refresh(); }
    catch (err) { showError(err); }
  }));
  box.querySelectorAll("[data-show-item]").forEach((b) => b.addEventListener("click", async () => {
    try { await api(`/api/doc-templates/${t.id}/items/${b.dataset.showItem}`, { method: "PATCH", body: JSON.stringify({ is_active: 1 }) }); toast("Đã hiện lại giấy tờ"); refresh(); }
    catch (err) { showError(err); }
  }));
}

function openDocItemForm(tpl, item, prep) {
  const preps = (prep || [{ id: "parent", label: "Ba mẹ" }, { id: "petvisa", label: "Petvisa" }]);
  openModal(item ? "Sửa giấy tờ" : "Thêm giấy tờ", `
    <form id="fDocItem" class="form-grid">
      <label class="full">Tên giấy tờ *<input name="label" required maxlength="200" value="${esc(item ? item.label : "")}" /></label>
      <label class="full">Mô tả / gợi ý<textarea name="description" rows="3">${esc(item && item.description ? item.description : "")}</textarea></label>
      <label>Loài<select name="species">${["all", "dog", "cat", "other"].map((s) => `<option value="${s}" ${item && item.species === s ? "selected" : ""}>${DOC_SP_VI[s]}</option>`).join("")}</select></label>
      <label>Người chuẩn bị<select name="prepared_by">${preps.map((p) => `<option value="${esc(p.id)}" ${item && item.prepared_by === p.id ? "selected" : (!item && p.id === "parent" ? "selected" : "")}>${esc(p.label || DOC_PREP_VI[p.id] || p.id)}</option>`).join("")}</select></label>
      <label class="full"><input type="checkbox" name="is_required" ${!item || item.is_required ? "checked" : ""} /> Bắt buộc</label>
      <div class="full row-actions"><button type="submit" class="primary">Lưu</button></div>
    </form>`);
  $("fDocItem").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const body = {
      label: fd.get("label"),
      description: fd.get("description") || null,
      species: fd.get("species"),
      prepared_by: fd.get("prepared_by"),
      is_required: e.target.querySelector("[name=is_required]").checked ? 1 : 0,
    };
    try {
      if (item) await api(`/api/doc-templates/${tpl.id}/items/${item.id}`, { method: "PATCH", body: JSON.stringify(body) });
      else await api(`/api/doc-templates/${tpl.id}/items`, { method: "POST", body: JSON.stringify(body) });
      closeModal();
      toast(item ? "Đã lưu giấy tờ" : "Đã thêm giấy tờ");
      const box = $("adminBody");
      if (box) adminDocTemplateEdit(box, tpl.id).catch(showError);
    } catch (err) { modalError(err); }
  });
}
