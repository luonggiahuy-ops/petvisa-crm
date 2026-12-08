/* Petvisa CRM v1.7: màn hình master "Yêu cầu theo nước". */
(function () {
  const SPECIES_L = { all: "Cả hai", dog: "Chó", cat: "Mèo", other: "Khác" };
  const PREP_L = { parent: "Ba mẹ", petvisa: "Petvisa", vet: "Thú y", authority: "Chi cục" };
  const MODE_L = { petc: "PETC", avih: "AVIH", cargo: "Cargo" };

  function icoSafe(name, size) {
    return typeof ico === "function" ? ico(name, size) : "";
  }
  function modesOf(raw) {
    return String(raw || "").split(",").map((s) => s.trim()).filter(Boolean);
  }
  function fmtUpdated(r) {
    const when = typeof dt === "function" ? dt(r.updated_at) : (r.updated_at || "");
    const who = r.updated_by_name ? ` · ${r.updated_by_name}` : "";
    return when ? `${when}${who}` : "—";
  }

  async function renderReqMasterV17(box) {
    if (!box) return;
    const destId = state.reqDst || "";
    const hidden = Boolean(state.reqShowHidden);
    const params = new URLSearchParams();
    if (destId) params.set("destination_id", destId);
    if (hidden) params.set("include_hidden", "1");
    const res = await api(`/api/checklist-templates?${params.toString()}`);
    const rows = (res.data || []).filter((r) => hidden || Number(r.is_active) === 1);
    const meta = res.meta || {};
    const dests = meta.destinations || state.destinations || [];
    const manage = can("rules.manage");
    const confirmN = rows.filter((r) => Number(r.needs_confirm) === 1 && Number(r.is_active) === 1).length;

    const destTabs = `<div class="crm-seg req-dests" role="tablist" aria-label="Nước đến">
      <button type="button" data-rdst="" class="${!destId ? "active" : ""}">Tất cả</button>
      ${dests.map((d) => `<button type="button" data-rdst="${esc(d.id)}" class="${destId === d.id ? "active" : ""}">${esc(d.country_name)}${Number(d.confirm_count) ? `<span class="seg-n">${d.confirm_count}</span>` : ""}</button>`).join("")}
    </div>`;

    const cards = rows.length ? rows.map((r) => reqCard(r, manage)).join("") : emptyState("Chưa có yêu cầu cho mục này.");
    const table = rows.length ? reqTable(rows, manage) : emptyState("Chưa có yêu cầu cho mục này.");

    box.innerHTML = `
      <div class="crm-page-head">
        <h2>${icoSafe("file", 20)} Yêu cầu theo nước</h2>
        <p>Bảng gốc các giấy tờ / yêu cầu theo từng nước đến. Hồ sơ mới lấy checklist từ đây. Sửa mẫu không tự đổi mục đã có trên hồ sơ — nhân viên bấm "Cập nhật theo yêu cầu mới" để thêm mục còn thiếu, không xóa mục đã nhận.</p>
      </div>
      ${destTabs}
      <div class="crm-tools" style="margin-bottom:var(--space-16,16px)">
        <label class="check" style="display:inline-flex;align-items:center;gap:8px;min-height:44px">
          <input type="checkbox" id="reqShowHidden" ${hidden ? "checked" : ""} /> Hiện mục đã ẩn
        </label>
        ${confirmN ? `<span class="crm-pill st-warn">Cần xác nhận ${confirmN}</span>` : ""}
        ${manage ? `<button type="button" class="primary" id="btnReqAdd" style="margin-left:auto">${icoSafe("plus", 16)} Thêm yêu cầu</button>` : `<span class="small muted" style="margin-left:auto">Chỉ xem. Liên hệ admin để sửa bảng này.</span>`}
      </div>
      <div class="crm-cards">${cards}</div>
      <div class="crm-table-wrap" style="display:${window.matchMedia && window.matchMedia("(min-width:1024px)").matches ? "block" : ""}">${table}</div>`;

    box.querySelectorAll("[data-rdst]").forEach((b) => b.addEventListener("click", () => {
      state.reqDst = b.dataset.rdst || "";
      renderReqMasterV17(box).catch(showError);
    }));
    const sh = $("reqShowHidden");
    if (sh) sh.addEventListener("change", () => { state.reqShowHidden = sh.checked; renderReqMasterV17(box).catch(showError); });
    if ($("btnReqAdd")) $("btnReqAdd").addEventListener("click", () => openReqForm(null, dests, destId, box));
    box.querySelectorAll("[data-reqedit]").forEach((b) => b.addEventListener("click", (e) => {
      e.stopPropagation();
      const item = rows.find((r) => r.id === b.dataset.reqedit);
      if (item) openReqForm(item, dests, destId, box);
    }));
    box.querySelectorAll("[data-reqhide]").forEach((b) => b.addEventListener("click", async (e) => {
      e.stopPropagation();
      const item = rows.find((r) => r.id === b.dataset.reqhide);
      if (!item) return;
      const next = Number(item.is_active) ? 0 : 1;
      try {
        await patch(`/api/checklist-templates/${item.id}`, { is_active: next });
        toast(next ? "Đã hiện lại yêu cầu" : "Đã ẩn yêu cầu");
        renderReqMasterV17(box).catch(showError);
      } catch (err) { toast(err.message); }
    }));
    box.querySelectorAll("[data-reqmove]").forEach((b) => b.addEventListener("click", async (e) => {
      e.stopPropagation();
      const dir = Number(b.dataset.reqmove);
      const id = b.dataset.id;
      const list = rows.slice();
      const i = list.findIndex((r) => r.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= list.length) return;
      if (list[i].destination_template_id !== list[j].destination_template_id) return;
      const swap = list[i];
      list[i] = list[j];
      list[j] = swap;
      try {
        await api("/api/checklist-templates/reorder", { method: "POST", body: JSON.stringify({ ids: list.filter((r) => r.destination_template_id === swap.destination_template_id).map((r) => r.id) }) });
        renderReqMasterV17(box).catch(showError);
      } catch (err) { toast(err.message); }
    }));
  }

  function reqBadges(r) {
    const req = Number(r.is_required) ? `<span class="crm-pill status-active">Bắt buộc</span>` : `<span class="crm-pill">Tùy trường hợp</span>`;
    const prep = PREP_L[r.prepared_by] || (Number(r.customer_provides) ? "Ba mẹ" : "Petvisa");
    const sp = SPECIES_L[r.species] || "Cả hai";
    const modes = modesOf(r.travel_modes).map((m) => MODE_L[m] || m);
    const confirm = Number(r.needs_confirm) ? `<span class="crm-pill st-warn">Cần xác nhận</span>` : "";
    const hidden = Number(r.is_active) ? "" : `<span class="crm-pill">Đã ẩn</span>`;
    return `${req}<span class="crm-pill">${esc(prep)}</span><span class="crm-pill">${esc(sp)}</span>${modes.length ? `<span class="crm-pill dest">${esc(modes.join(", "))}</span>` : ""}${confirm}${hidden}`;
  }

  function reqCard(r, manage) {
    return `<article class="crm-card">
      <div class="crm-card-main">
        <strong class="crm-name">${esc(r.label)}</strong>
        <span class="crm-sub">${esc(r.country_name || "")}${r.due_days_before_flight != null ? ` · ${r.due_days_before_flight} ngày trước bay` : ""}</span>
        <div class="crm-pills">${reqBadges(r)}</div>
        ${r.customer_guidance ? `<span class="crm-sub">Hướng dẫn: ${esc(r.customer_guidance)}</span>` : ""}
        <span class="crm-sub">Cập nhật ${esc(fmtUpdated(r))}</span>
      </div>
      ${manage ? `<div class="crm-side-actions">
        <button type="button" class="secondary small" data-reqedit="${esc(r.id)}" style="min-height:44px">Sửa</button>
      </div>` : ""}
    </article>`;
  }

  function reqTable(rows, manage) {
    return `<table class="crm-data"><thead><tr>
      <th>Tên giấy tờ / yêu cầu</th><th>Nước đến</th><th>Áp dụng</th><th>Mức</th><th>Ai chuẩn bị</th><th>Mốc</th><th>Cập nhật</th>
      ${manage ? `<th class="crm-th-actions"><span class="sr-only">Thao tác</span></th>` : ""}
    </tr></thead><tbody>${rows.map((r) => {
      const modes = modesOf(r.travel_modes).map((m) => MODE_L[m] || m).join(", ");
      const apply = [SPECIES_L[r.species] || "Cả hai", modes].filter(Boolean).join(" · ");
      return `<tr data-req="${esc(r.id)}" class="${Number(r.is_active) ? "" : "muted"}">
        <td class="crm-td-name">${esc(r.label)} ${Number(r.needs_confirm) ? `<span class="crm-pill st-warn">Cần xác nhận</span>` : ""}${Number(r.is_active) ? "" : ` <span class="crm-pill">Đã ẩn</span>`}
          ${r.customer_guidance ? `<br><span class="small muted">${esc(r.customer_guidance)}</span>` : (r.description ? `<br><span class="small muted">${esc(r.description)}</span>` : "")}</td>
        <td>${esc(r.country_name || "")}</td>
        <td>${esc(apply)}</td>
        <td>${Number(r.is_required) ? `<span class="crm-pill status-active">Bắt buộc</span>` : `<span class="crm-pill">Tùy trường hợp</span>`}</td>
        <td>${esc(PREP_L[r.prepared_by] || (Number(r.customer_provides) ? "Ba mẹ" : "Petvisa"))}</td>
        <td>${r.due_days_before_flight != null ? `${esc(String(r.due_days_before_flight))} ngày trước bay` : "—"}</td>
        <td class="small muted">${esc(fmtUpdated(r))}</td>
        ${manage ? `<td class="crm-row-actions" style="opacity:1">
          <div class="crm-row-actions-inner" style="opacity:1">
            <button type="button" class="ghost small" data-reqmove="-1" data-id="${esc(r.id)}" aria-label="Đưa lên">Lên</button>
            <button type="button" class="ghost small" data-reqmove="1" data-id="${esc(r.id)}" aria-label="Đưa xuống">Xuống</button>
            <button type="button" class="secondary small" data-reqedit="${esc(r.id)}">Sửa</button>
            <button type="button" class="ghost small" data-reqhide="${esc(r.id)}">${Number(r.is_active) ? "Ẩn" : "Hiện"}</button>
          </div>
        </td>` : ""}
      </tr>`;
    }).join("")}</tbody></table>`;
  }

  function openReqForm(item, dests, defaultDest, box) {
    const r = item || {};
    const modes = new Set(modesOf(r.travel_modes));
    const destOpts = (dests.length ? dests : (state.destinations || [])).map((d) =>
      `<option value="${esc(d.id)}" ${(r.destination_template_id || defaultDest) === d.id ? "selected" : ""}>${esc(d.country_name)}</option>`).join("");
    openModal(item ? "Sửa yêu cầu" : "Thêm yêu cầu", `
      <form id="fReq" class="form-grid">
        ${item ? "" : `<label>Nước đến<select name="destination_template_id" required>${destOpts}</select></label>
          <label>Mã (không dấu)<input name="item_key" required placeholder="vd: health_cert" /></label>`}
        <label class="full">Tên giấy tờ / yêu cầu<input name="label" required maxlength="200" value="${esc(r.label || "")}" /></label>
        <label>Áp dụng cho
          <select name="species">
            ${Object.entries(SPECIES_L).map(([k, v]) => `<option value="${k}" ${ (r.species || "all") === k ? "selected" : ""}>${esc(v)}</option>`).join("")}
          </select>
        </label>
        <fieldset class="full" style="border:0;padding:0;margin:0">
          <legend class="small muted" style="font-weight:700">Hình thức đi (bỏ trống = mọi hình thức)</legend>
          <div class="row-actions" style="flex-wrap:wrap">
            ${Object.entries(MODE_L).map(([k, v]) => `<label class="check"><input type="checkbox" name="travel_modes" value="${k}" ${modes.has(k) ? "checked" : ""} /> ${esc(v)}</label>`).join("")}
          </div>
        </fieldset>
        <label>Mức
          <select name="is_required">
            <option value="1" ${Number(r.is_required) !== 0 ? "selected" : ""}>Bắt buộc</option>
            <option value="0" ${Number(r.is_required) === 0 ? "selected" : ""}>Tùy trường hợp</option>
          </select>
        </label>
        <label>Ai chuẩn bị
          <select name="prepared_by">
            ${Object.entries(PREP_L).map(([k, v]) => `<option value="${k}" ${(r.prepared_by || (Number(r.customer_provides) ? "parent" : "petvisa")) === k ? "selected" : ""}>${esc(v)}</option>`).join("")}
          </select>
        </label>
        <label>Mốc (ngày trước bay)<input name="due_days_before_flight" type="number" min="0" max="730" placeholder="Không bắt mốc" value="${r.due_days_before_flight != null ? esc(String(r.due_days_before_flight)) : ""}" /></label>
        <label class="full">Hướng dẫn cho ba mẹ (dùng khi xin hồ sơ)<textarea name="customer_guidance" rows="3" maxlength="2000">${esc(r.customer_guidance || "")}</textarea></label>
        <label class="full">Ghi chú nội bộ<textarea name="internal_note" rows="2" maxlength="2000">${esc(r.internal_note || "")}</textarea></label>
        <label class="full">Nguồn / link quy định<input name="source_url" type="url" maxlength="500" placeholder="https://..." value="${esc(r.source_url || "")}" /></label>
        <label class="check"><input type="checkbox" name="needs_confirm" ${Number(r.needs_confirm) ? "checked" : ""} /> Cần xác nhận</label>
        <label class="check"><input type="checkbox" name="is_active" ${item ? (Number(r.is_active) ? "checked" : "") : "checked"} /> Đang dùng</label>
        ${item ? `<p class="small muted full">Cập nhật ${esc(fmtUpdated(r))}. Mã: ${esc(r.item_key || "")}</p>` : ""}
        <div class="full row-actions"><button class="primary" type="submit">${item ? "Lưu" : "Thêm"}</button></div>
      </form>`);
    const f = $("fReq");
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(f);
      const body = {
        label: fd.get("label"),
        species: fd.get("species"),
        prepared_by: fd.get("prepared_by"),
        is_required: fd.get("is_required") === "1",
        due_days_before_flight: String(fd.get("due_days_before_flight") || "").trim() === "" ? null : Number(fd.get("due_days_before_flight")),
        customer_guidance: fd.get("customer_guidance") || "",
        internal_note: fd.get("internal_note") || "",
        source_url: fd.get("source_url") || "",
        needs_confirm: f.querySelector("[name=needs_confirm]").checked,
        is_active: f.querySelector("[name=is_active]").checked,
        travel_modes: [...f.querySelectorAll("[name=travel_modes]:checked")].map((x) => x.value),
      };
      try {
        if (item) await patch(`/api/checklist-templates/${item.id}`, body);
        else {
          body.destination_template_id = fd.get("destination_template_id");
          body.item_key = fd.get("item_key");
          await post("/api/checklist-templates", body);
        }
        closeModal();
        toast(item ? "Đã lưu yêu cầu" : "Đã thêm yêu cầu");
        renderReqMasterV17(box).catch(showError);
      } catch (err) { modalError(err); }
    });
  }

  function hookReqMaster() {
    if (typeof adminChecklist === "function") adminChecklist = renderReqMasterV17;
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", hookReqMaster);
  else hookReqMaster();
  window.addEventListener("load", hookReqMaster);
})();
