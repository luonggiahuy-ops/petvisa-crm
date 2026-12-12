/* Petvisa CRM v1.59: bảng xem nhanh trên thẻ / dòng ca.
   Bấm đúng chỗ nào thì chỉ hiện phần đó, không mở cả ca:
     - bấm bé (tên hoặc biểu tượng)  → thông tin bé + giấy tờ của bé trong ca này (đổi trạng thái được)
     - bấm cờ / máy bay              → tuyến bay: sân bay đi / đến (sửa được) + các chặng bay
     - bấm tên chủ / biểu tượng khách → liên hệ + việc của khách (báo giá, thanh toán, hộ chiếu, vé, tờ khai, chỗ bay)
   Mỗi bảng có nút mở hồ sơ đầy đủ. Bấm chỗ khác trên thẻ vẫn mở ca như cũ. */
(function () {
  "use strict";
  const ST = { missing: "Thiếu", received: "Đã nhận", verified: "Đã kiểm tra", not_applicable: "Không áp dụng" };
  const SEX = { male: ["♂", "Đực", "m"], female: ["♀", "Cái", "f"] };
  const SPECIES = { dog: "Chó", cat: "Mèo", other: "Loài khác" };

  const caseRow = (id) => (typeof window.pvCaseRow === "function" ? window.pvCaseRow(id) : null);
  const relist = () => { if (typeof window.pvCasesRerender === "function") window.pvCasesRerender(); };
  const canGive = () => typeof pvCanAssignAny === "function" && pvCanAssignAny();
  const canEditCk = () => typeof can === "function" && can("checklist.edit") && canWrite();
  const sexHtml = (s) => (SEX[s] ? `<span class="pv-sex ${SEX[s][2]}" title="${SEX[s][1]}">${SEX[s][0]}</span>` : "");
  function age(dob) {
    if (!dob) return "";
    const b = new Date(String(dob).slice(0, 10) + "T00:00:00Z");
    if (isNaN(b)) return "";
    const n = new Date();
    let m = (n.getUTCFullYear() - b.getUTCFullYear()) * 12 + (n.getUTCMonth() - b.getUTCMonth());
    if (n.getUTCDate() < b.getUTCDate()) m -= 1;
    if (m < 0) return "";
    return m < 12 ? `${m} tháng` : `${Math.floor(m / 12)} tuổi${m % 12 ? ` ${m % 12} tháng` : ""}`;
  }
  const kv = (k, v) => (v ? `<div class="pvq-kv"><span>${esc(k)}</span><b>${v}</b></div>` : "");

  /* một dòng giấy tờ: biểu tượng + tên + 3 nút trạng thái (hoặc chữ trạng thái nếu không có quyền sửa) */
  function ckRowHtml(items, travel, caseId, extra) {
    const x = items[0];
    const g = window.pvReqGroupOf(x.k, x.l);
    const st = items.every((y) => y.s === "verified") ? "verified" : items.every((y) => y.s === "not_applicable") ? "not_applicable"
      : items.every((y) => y.s === "verified" || y.s === "received" || y.s === "not_applicable") ? "received" : "missing";
    const vis = window.pvReqItemState({ ...x, s: st }, travel);
    const ids = items.map((y) => y.i).filter(Boolean).join(",");
    const btns = canEditCk() && ids
      ? `<span class="pvq-seg" role="group" aria-label="Trạng thái ${esc(x.l)}">${["missing", "received", "verified"].map((s2) =>
        `<button type="button" class="${st === s2 ? `on ${s2}` : ""}" data-ck="${esc(ids)}" data-case="${esc(caseId)}" data-st="${s2}">${ST[s2]}</button>`).join("")}</span>`
      : `<span class="pvq-st ${st}">${ST[st] || st}</span>`;
    const files = items.reduce((a, y) => a + Number(y.f || 0), 0);
    const canUp = typeof can === "function" && can("documents.upload") && canWrite() && x.i;
    /* v1.65: mọi mục giấy tờ đều có nút Tải lên; mục còn thiếu thì nút nổi bật, tải xong tự chuyển "Đã nhận" */
    /* v1.65: nửa phải viên thuốc đổi theo trạng thái: Thiếu → ⬆ tải lên · Đã nhận → 👁 xem · Đã kiểm tra → ✓ */
    const up = st === "not_applicable" || !x.i ? ""
      : st === "missing"
        ? (canUp ? `<label class="pvq-upi is-need" title="Tải ảnh / tệp lên" aria-label="Tải lên ${esc(x.l)}">${ico("upload", 16)}<input type="file" hidden accept="image/*,.pdf,.doc,.docx,.heic" data-up="${esc(x.i)}" data-case="${esc(caseId)}" /></label>` : "")
        : `<button type="button" class="pvq-upi ${st === "verified" ? "is-ok" : "is-view"}" data-view="${esc(ids)}" data-st="${st}" data-label="${esc(x.l)}" title="${st === "verified" ? "Đã kiểm tra · xem tệp" : "Xem tệp đã nhận"}" aria-label="Xem tệp ${esc(x.l)}">${ico(st === "verified" ? "check" : "eye", 16)}</button>`;
    const pill = (stHtml) => up ? `<span class="pvq-pill2">${stHtml}${up}</span>` : stHtml;
    const fileTag = files ? `<span class="pvq-files" title="Đã có ${files} tệp">📎 ${files}</span>` : "";
    const fk = g.ic === "passport" ? "passport" : g.ic === "ticket" ? "ticket" : "";
    if (fk && canWrite()) {
      return `<li class="pvq-ck pvq-ck-form" data-pvq-form="${fk}" data-items="${esc(ids)}" role="button" tabindex="0">${window.pvReqIcon(g.ic, vis, g.label)}<span class="pvq-ck-l">${esc(x.l)}${extra ? ` <b class="mono pvq-ref">${esc(extra)}</b>` : ""}${vis === "over" ? ` <em class="pvq-over">quá hạn</em>` : ""} ${fileTag}</span>${pill(`<span class="pvq-st ${st}">${ST[st] || st}</span>`)}<span class="pvq-go">›</span></li>`;
    }
    return `<li class="pvq-ck">${window.pvReqIcon(g.ic, vis, g.label)}<span class="pvq-ck-l">${esc(x.l)}${vis === "over" ? ` <em class="pvq-over">quá hạn</em>` : ""} ${fileTag}</span>${canEditCk() && ids ? btns.replace(/<\/span>$/, `${up}</span>`) : pill(btns)}</li>`;
  }
  function groupByKey(items) {
    const m = new Map();
    items.forEach((x) => { const l = m.get(x.k) || []; l.push(x); m.set(x.k, l); });
    return [...m.values()];
  }
  function bindCk(box, after) {
    box.querySelectorAll("[data-ck]").forEach((b) => b.addEventListener("click", async () => {
      const ids = b.dataset.ck.split(",");
      const st = b.dataset.st;
      b.closest(".pvq-seg").querySelectorAll("button").forEach((x) => { x.disabled = true; });
      try {
        for (const iid of ids) await patch(`/api/cases/${b.dataset.case}/checklist/${iid}`, { status: st });
        toast(`Đã cập nhật: ${ST[st]}`);
        if (after) after(ids, st);
      } catch (err) {
        toast(err.message || "Không cập nhật được");
        b.closest(".pvq-seg").querySelectorAll("button").forEach((x) => { x.disabled = false; });
      }
    }));
  }
  function bindUp(box, r, after) {
    box.querySelectorAll("[data-up]").forEach((inp) => inp.addEventListener("change", async () => {
      const f = inp.files && inp.files[0];
      if (!f) return;
      const fd = new FormData();
      fd.append("file", f);
      fd.append("case_id", inp.dataset.case);
      fd.append("checklist_item_id", inp.dataset.up);
      const lab = inp.closest("label");
      if (lab) lab.classList.add("is-busy");
      toast(`Đang tải ${f.name}…`);
      try {
        await api("/api/attachments", { method: "POST", body: fd });
        let mk = false;
        for (const x of r.req_items || []) {
          if (x.i !== inp.dataset.up) continue;
          x.f = Number(x.f || 0) + 1;
          if (!x.s || x.s === "missing") {
            try { await patch(`/api/cases/${inp.dataset.case}/checklist/${x.i}`, { status: "received" }); x.s = "received"; mk = true; } catch { /* vẫn giữ tệp */ }
          }
        }
        toast(mk ? "Đã tải lên · chuyển Đã nhận" : "Đã tải tệp lên");
        if (after) after();
      } catch (err) { toast(err.message || "Không tải được tệp"); }
      finally { if (lab) lab.classList.remove("is-busy"); inp.value = ""; }
    }));
  }
  function applyLocal(r, ids, st) {
    (r.req_items || []).forEach((x) => { if (ids.includes(x.i)) x.s = st; });
  }

  /* ---------- bé ---------- */
  async function quickPet(r, petId) {
    const pet = (r.pets || []).find((p) => p.id === petId) || { id: petId, name: r.pet_name };
    openModal(pvBe(pet.name), `<div class="pvq" id="pvqBox"><p class="small muted">Đang tải…</p></div>`);
    let p = {};
    try { p = (await api(`/api/pets/${encodeURIComponent(petId)}`)).data || {}; } catch (err) { p = { ...pet }; }
    const paint = () => {
      const box = $("pvqBox");
      if (!box) return;
      const items = window.pvReqPetItems(r, pet);
      const travel = r.travel_date || r.earliest_flight || "";
      const photo = p.photo_id ? `<img class="pvq-photo" src="/api/pets/${encodeURIComponent(p.id)}/photo?v=${encodeURIComponent(p.photo_id)}" alt="" />`
        : `<span class="pvq-photo is-empty">${typeof pvSpeciesIcon === "function" ? pvSpeciesIcon(p.species || pet.species) : "🐾"}</span>`;
      box.innerHTML = `
        <div class="pvq-hero">${photo}
          <div><div class="pvq-name">${esc(p.name || pet.name || "")} ${sexHtml(p.sex || pet.sex)}</div>
          <div class="small muted">${esc([SPECIES[p.species] || "", p.breed || "", age(p.date_of_birth)].filter(Boolean).join(" · "))}</div></div>
        </div>
        <div class="pvq-kvs">
          ${kv("Số chip", p.microchip_number ? `<span class="pv-pid is-chip">${esc(p.microchip_number)}</span>` : `<span class="muted">Chưa có</span>${p.pet_code ? ` · mã tạm <span class="pv-pid">${esc(p.pet_code)}</span>` : ""}`)}
          ${kv("Ngày sinh", p.date_of_birth ? esc(d(p.date_of_birth)) : "")}
          ${kv("Cân nặng", p.weight_kg ? `${esc(p.weight_kg)} kg` : "")}
          ${kv("Màu lông", p.color ? esc(p.color) : "")}
        </div>
        <h4 class="pvq-h">Giấy tờ của bé · ca ${esc(r.case_number || "")}</h4>
        ${items.length ? `<ul class="pvq-cks">${groupByKey(items).map((g) => ckRowHtml(g, travel, r.id)).join("")}</ul>`
          : `<p class="small muted">Ca chưa có checklist giấy tờ theo nước đến. Mở ca để áp dụng mẫu checklist.</p>`}
        <div class="row-actions pvq-acts">
          <button type="button" class="secondary" id="pvqOpenCase">Mở ca</button>
          <button type="button" class="primary" id="pvqOpenFull">Mở hồ sơ bé</button>
        </div>`;
      bindCk(box, (ids, st) => { applyLocal(r, ids, st); paint(); relist(); });
      bindUp(box, r, () => { paint(); relist(); });
      $("pvqOpenFull").onclick = () => { closeModal(); openPet(petId).catch(showError); };
      $("pvqOpenCase").onclick = () => { closeModal(); openCase(r.id).catch(showError); };
    };
    paint();
  }

  /* ---------- tuyến bay ---------- */
  async function quickRoute(r) {
    if (typeof openRouteForm !== "function") { openCase(r.id).catch(showError); return; }
    openRouteForm(r, () => relist());
    const t = $("modalTitle");
    if (t) t.textContent = `Tuyến bay · ${r.case_number || ""}`;
    const body = $("modalBody");
    const flag = (c, n) => (typeof pvFlag === "function" ? pvFlag(c, n) : "");
    const rt = Number(r.round_trip || 0) === 1;
    body.insertAdjacentHTML("afterbegin", `<div class="pvq-route">
        <span class="pvq-stop">${flag(r.route_from)}<b>${esc(r.route_from_iata || "?")}</b></span>
        <span class="pvq-plane">${rt ? "⇄ khứ hồi" : "→ một chiều"}${r.transit_airport ? `<br><small>quá cảnh <b class="mono">${esc(r.transit_airport)}</b></small>` : ""}</span>
        <span class="pvq-stop">${flag(r.route_to, r.destination_name)}<b>${esc(r.route_to_iata || "?")}</b></span>
        <span class="small muted pvq-date">${r.travel_date ? `Ngày bay ${esc(d(r.travel_date))}` : "Chưa có ngày bay"}</span>
      </div>`);
    const segBox = document.createElement("div");
    segBox.className = "pvq-segs";
    segBox.innerHTML = `<h4 class="pvq-h">Chặng bay</h4><p class="small muted">Đang tải…</p>`;
    body.appendChild(segBox);
    try {
      const segs = (await api(`/api/cases/${encodeURIComponent(r.id)}/flights`)).data || [];
      segBox.innerHTML = `<h4 class="pvq-h">Chặng bay</h4>${segs.length ? `<ol class="pvq-seglist">${segs.map((g) => `<li>
          <b class="mono">${esc(g.origin || "?")} → ${esc(g.destination || "?")}</b>
          <span>${esc([g.airline_code && g.flight_number ? `${g.airline_code}${g.flight_number}` : (g.flight_number || ""), g.depart_date ? d(g.depart_date) : "", g.depart_time || ""].filter(Boolean).join(" · ")) || "—"}</span>
          ${g.space_status ? `<small class="muted">Chỗ cho bé: ${esc((typeof L14 !== "undefined" && L14.space && L14.space[g.space_status]) || g.space_status)}</small>` : ""}
        </li>`).join("")}</ol>` : `<p class="small muted">Chưa nhập chặng bay.</p>`}
        <div class="row-actions"><button type="button" class="secondary small" id="pvqSegCase">Sửa chặng bay trong ca</button></div>`;
    } catch {
      segBox.innerHTML = `<div class="row-actions"><button type="button" class="secondary small" id="pvqSegCase">Xem chặng bay trong ca</button></div>`;
    }
    const sb = $("pvqSegCase");
    if (sb) sb.onclick = () => { closeModal(); openCase(r.id).catch(showError); };
  }

  /* ---------- v1.65: ô tệp + xem trước ảnh / PDF ngay trong app ---------- */
  const fileUrl = (a, inline) => {
    const id = String(a.id || "");
    if (id.startsWith("psp:")) { const [, cid, pid] = id.split(":"); return `/api/customers/${encodeURIComponent(cid)}/passports/${encodeURIComponent(pid)}/photo${inline ? "?inline=1" : ""}`; }
    return `/api/attachments/${encodeURIComponent(id)}/download${inline ? "?inline=1" : ""}`;
  };
  const isPdfA = (a) => /pdf/i.test(a.content_type || "") || /\.pdf$/i.test(a.file_name || "");
  const isImgA = (a) => /^image\//.test(a.content_type || "") || /\.(jpe?g|png|webp|gif|heic)$/i.test(a.file_name || "");
  function fileTile(a) {
    const nm = esc(a.file_name || "Tệp");
    const kind = isImgA(a) ? "img" : isPdfA(a) ? "pdf" : "other";
    const inner = kind === "img" ? `<img src="${fileUrl(a, true)}" alt="${nm}" loading="lazy" />`
      : kind === "pdf" ? `<span class="pvo-pdf">${ico("file", 26)}<b>PDF</b></span>` : `<span class="pvo-pdf">${ico("file", 26)}</span>`;
    return `<button type="button" class="pvo-thumb" data-prev="${esc(a.id)}" data-kind="${kind}" data-name="${nm}">${inner}<span>${nm}</span></button>`;
  }
  function bindTiles(box) {
    box.querySelectorAll("[data-prev]").forEach((b) => b.addEventListener("click", () => (window.pvViewerOpen ? window.pvPreviewFile : pvPreviewFile)({ id: b.dataset.prev, file_name: b.dataset.name }, b.dataset.kind)));
  }
  function pvPreviewFile(a, kind) {
    const old = document.getElementById("pvPrev"); if (old) old.remove();
    const el = document.createElement("div");
    el.id = "pvPrev"; el.className = "pv-prev"; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "Xem trước tệp");
    const body = kind === "img" ? `<img src="${fileUrl(a, true)}" alt="${esc(a.file_name || "")}" />`
      : kind === "pdf" ? `<div class="pv-prev-pdf" id="pvPrevPdf"><p class="pv-prev-load">Đang mở PDF…</p></div>`
      : `<p>Không xem trước được loại tệp này.</p>`;
    el.innerHTML = `<div class="pv-prev-bar"><span>${esc(a.file_name || "")}</span><a class="pv-prev-btn" href="${fileUrl(a, true)}" target="_blank" rel="noopener" aria-label="Mở tab mới">${ico("eye", 18)}</a><a class="pv-prev-btn" href="${fileUrl(a, false)}" aria-label="Tải về">${ico("download", 18)}</a><button type="button" class="pv-prev-btn" aria-label="Đóng">×</button></div><div class="pv-prev-body">${body}</div>`;
    document.body.appendChild(el);
    const close = () => { el.remove(); document.removeEventListener("keydown", esc2); };
    const esc2 = (e) => { if (e.key === "Escape") close(); };
    el.querySelector("button.pv-prev-btn").onclick = close;
    el.addEventListener("click", (e) => { if (e.target === el || e.target.classList.contains("pv-prev-body")) close(); });
    document.addEventListener("keydown", esc2);
    if (kind === "pdf") renderPdf(fileUrl(a, true), el.querySelector("#pvPrevPdf"));
  }
  window.pvPreviewFile = pvPreviewFile;
  /* PDF xem bằng pdf.js tự host (chạy được trên iPhone + Android, không bị tải về) */
  let pdfLib = null;
  async function renderPdf(url, host) {
    try {
      if (!pdfLib) {
        pdfLib = await import("/vendor/pdfjs/pdf.min.mjs");
        pdfLib.GlobalWorkerOptions.workerSrc = "/vendor/pdfjs/pdf.worker.min.mjs";
      }
      const doc = await pdfLib.getDocument({ url, withCredentials: true }).promise;
      host.innerHTML = "";
      const w = Math.min(host.clientWidth || 360, 900);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      for (let i = 1; i <= Math.min(doc.numPages, 30); i++) {
        if (!host.isConnected) return;
        const page = await doc.getPage(i);
        const vp1 = page.getViewport({ scale: 1 });
        const vp = page.getViewport({ scale: (w / vp1.width) * dpr });
        const cv = document.createElement("canvas");
        cv.width = vp.width; cv.height = vp.height;
        cv.style.width = w + "px";
        host.appendChild(cv);
        await page.render({ canvasContext: cv.getContext("2d"), viewport: vp }).promise;
      }
      if (doc.numPages > 30) host.insertAdjacentHTML("beforeend", `<p class="pv-prev-load">Còn ${doc.numPages - 30} trang — bấm 👁 để mở đầy đủ</p>`);
    } catch (err) {
      host.innerHTML = `<iframe src="${url}" title="PDF"></iframe>`;
    }
  }

  /* ---------- v1.65: xem tệp đã nhận của 1 mục giấy tờ ---------- */
  async function viewFiles(r, ids, label, st, back) {
    const box = $("pvqBox");
    if (!box) return;
    box.innerHTML = `<button type="button" class="ghost pvo-back" id="pvoBack">‹ Việc của khách</button><h4 class="pvq-h">${esc(label || "Tệp")}</h4><p class="small muted">Đang tải…</p>`;
    $("pvoBack").onclick = back;
    let rows = [];
    try { rows = ((await api(`/api/attachments?case_id=${encodeURIComponent(r.id)}`)).data || []).filter((a) => ids.includes(a.checklist_item_id)); } catch { /* */ }
    /* v1.75: giấy tờ tuỳ thân của ba mẹ nằm trong dữ liệu KHÁCH → lấy thêm tệp của khách + ảnh hộ chiếu đã lưu */
    const it0 = (r.req_items || []).find((x) => ids.includes(x.i));
    const g0 = it0 && window.pvReqGroupOf ? window.pvReqGroupOf(it0.k, it0.l) : null;
    const idDoc = Boolean(g0 && g0.ic === "passport" && g0.owner);
    if (idDoc && r.customer_id) {
      try {
        const cf = ((await api(`/api/attachments?customer_id=${encodeURIComponent(r.customer_id)}`)).data || [])
          .filter((a) => a.kind !== "link" && (String(a.label || "").startsWith(it0.l) || /hộ chiếu|passport|cccd|căn cước|cmnd|tu[ỳy] thân/i.test(`${a.label || ""} ${a.file_name || ""}`)));
        rows = rows.concat(cf);
      } catch { /* */ }
      try {
        const ps = (await api(`/api/customers/${encodeURIComponent(r.customer_id)}/passports`)).data || [];
        ps.filter((x) => x.has_photo).forEach((x) => rows.push({ id: `psp:${r.customer_id}:${x.id}`, file_name: `Hộ chiếu ${x.full_name || ""}`.trim(), content_type: x.photo_content_type || "image/jpeg", _psp: `/api/customers/${encodeURIComponent(r.customer_id)}/passports/${encodeURIComponent(x.id)}/photo` }));
      } catch { /* */ }
    }
    const canV = typeof can === "function" && can("checklist.verify") && canWrite();
    const canUp = typeof can === "function" && can("documents.upload") && canWrite();
    const isImg = (a) => /^image\//.test(a.content_type || "") || /\.(jpe?g|png|webp|gif|heic)$/i.test(a.file_name || "");
    box.innerHTML = `<button type="button" class="ghost pvo-back" id="pvoBack">‹ Việc của khách</button>
      <h4 class="pvq-h">${esc(label || "Tệp")} <span class="pvq-st ${st}">${ST[st] || st}</span></h4>
      ${rows.length ? `<div class="pvo-files">${rows.map((a) => {
        return fileTile(a);
      }).join("")}</div>` : `<p class="small muted">Mục này đã đánh dấu nhận nhưng chưa có tệp nào.</p>`}
      <div class="row-actions pvo-acts">
        ${canUp ? `<label class="secondary pvo-addfile">${ico("upload", 15)} Tải thêm<input type="file" hidden accept="image/*,.pdf,.doc,.docx,.heic" data-up="${esc(ids[0])}" data-case="${esc(r.id)}" /></label>` : ""}
        ${canV && st === "received" ? `<button type="button" class="primary" id="pvoVerify">${ico("check", 15)} Đánh dấu đã kiểm tra</button>` : ""}
        ${canV && st === "verified" ? `<button type="button" class="secondary" id="pvoUnverify">Bỏ đã kiểm tra</button>` : ""}
      </div>`;
    $("pvoBack").onclick = back;
    bindTiles(box);
    bindUp(box, r, () => viewFiles(r, ids, label, st, back));
    const setSt = async (s2) => {
      try {
        for (const iid of ids) await patch(`/api/cases/${r.id}/checklist/${iid}`, { status: s2 });
        applyLocal(r, ids, s2);
        toast(s2 === "verified" ? "Đã kiểm tra ✓" : "Đã chuyển về Đã nhận");
        back(); relist();
      } catch (err) { toast(err.message || "Không đổi được"); }
    };
    const v1 = $("pvoVerify"); if (v1) v1.onclick = () => setSt("verified");
    const v2 = $("pvoUnverify"); if (v2) v2.onclick = () => setSt("received");
  }

  /* ---------- v1.65: form nhập nhanh việc của khách (cọc / vé / hộ chiếu) ---------- */
  const today = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  const fileInput = (id, label) => `<label class="pvo-file"><span>${ico("upload", 16)} ${esc(label)}</span><input type="file" id="${id}" accept="image/*,.pdf,.heic" multiple /><small class="muted" id="${id}N">Chưa chọn tệp</small></label>`;
  async function upFiles(files, extra) {
    let n = 0;
    for (const f of files) {
      const fd = new FormData();
      fd.append("file", f);
      Object.entries(extra).forEach(([k, v]) => { if (v) fd.append(k, v); });
      await api("/api/attachments", { method: "POST", body: fd });
      n++;
    }
    return n;
  }
  async function markReceived(r, ids) {
    for (const iid of ids) {
      const it = (r.req_items || []).find((x) => x.i === iid);
      if (it && (it.s === "missing" || !it.s)) { try { await patch(`/api/cases/${r.id}/checklist/${iid}`, { status: "received" }); it.s = "received"; } catch { /* */ } }
    }
  }
  async function ownerForm(r, kind, itemIds, back) {
    const box = $("pvqBox");
    if (!box) return;
    const head = (t) => `<button type="button" class="ghost pvo-back" id="pvoBack">‹ Việc của khách</button><h4 class="pvq-h">${esc(t)}</h4>`;
    const saveLabel = kind === "pay" ? "Lưu thanh toán" : kind === "ticket" ? "Lưu vé" : kind === "seat" ? "Lưu chỗ cho bé" : kind === "quote" ? "Lưu báo giá" : "Lưu hộ chiếu";
    const foot = `<div class="row-actions pvo-acts"><button type="button" class="secondary" id="pvoCancel">Huỷ</button><button type="button" class="primary" id="pvoSubmit">${saveLabel}</button></div>`;
    let pp = null;
    if (kind === "pay") {
      let pays = [];
      try { pays = ((await api(`/api/cases/${encodeURIComponent(r.id)}`)).data || {}).payments || []; } catch { /* */ }
      const paid = pays.filter((x) => x.kind !== "refund").reduce((a, x) => a + Number(x.amount_vnd || x.amount || 0), 0);
      const quote = Number(r.quote_amount || 0);
      box.innerHTML = `${head("Ghi nhận cọc / thanh toán")}
        <div class="pvq-kvs">${kv("Báo giá", quote ? esc(money(quote, r.currency)) : `<span class="muted">Chưa báo giá</span>`)}${kv("Đã nhận", paid ? esc(money(paid, "VND")) : "0")}</div>
        ${pays.length ? `<ul class="pvo-pays">${pays.map((x) => `<li><b>${esc(money(x.amount, x.currency))}</b> · ${x.kind === "deposit" ? "Cọc" : x.kind === "balance" ? "Phần còn lại" : esc(x.kind)} · ${x.paid_at ? d(x.paid_at) : ""}${x.reference ? ` · ${esc(x.reference)}` : ""}</li>`).join("")}</ul>` : ""}
        <form class="pvo-form" id="pvoForm">
          <div class="pvo-seg" role="group"><label><input type="radio" name="kind" value="deposit" ${pays.length ? "" : "checked"}/> Cọc</label><label><input type="radio" name="kind" value="balance" ${pays.length ? "checked" : ""}/> Thanh toán phần còn lại</label></div>
          <label>Số tiền (đ)<input id="pvoAmt" inputmode="numeric" placeholder="vd 5.000.000" value="${pays.length && quote > paid ? (quote - paid).toLocaleString("vi-VN") : ""}" required /></label>
          <div class="pvo-2"><label>Ngày nhận<input type="date" id="pvoDate" value="${today()}" /></label>
          <label>Hình thức<select id="pvoMethod"><option value="bank_transfer">Chuyển khoản</option><option value="cash">Tiền mặt</option><option value="other">Khác</option></select></label></div>
          <label>Mã giao dịch / nội dung CK<input id="pvoRef" placeholder="tuỳ chọn" /></label>
          ${fileInput("pvoFiles", "Ảnh chụp màn hình chuyển khoản")}
        </form>${foot}`;
    } else if (kind === "quote") {
      const cur = r.currency || "VND";
      box.innerHTML = `${head("Báo giá nhanh")}
        <form class="pvo-form" id="pvoForm">
          <div class="pvo-2"><label>Số tiền<input id="pvoQAmt" inputmode="numeric" placeholder="vd 25.000.000" value="${Number(r.quote_amount || 0) ? Number(r.quote_amount).toLocaleString("vi-VN") : ""}" required /></label>
          <label>Tiền tệ<select id="pvoQCur">${["VND", "USD", "EUR"].map((c0) => `<option ${c0 === cur ? "selected" : ""}>${c0}</option>`).join("")}</select></label></div>
          <label>Ngày báo giá<input type="date" id="pvoQDate" value="${esc((r.quote_date || "").slice(0, 10) || today())}" /></label>
          <p class="small muted">Lưu xong mã ca tự đổi từ HS sang BG.</p>
          <p class="small pvo-qwarn" id="pvoQWarn" hidden></p>
        </form>${foot}`;
      const qa = $("pvoQAmt");
      /* v1.83: đã có báo giá PDF phát hành → nhắc khi số tiền nhập khác số trên PDF (PDF đã gửi khách không tự sửa) */
      let issued = null;
      try {
        const qs = ((await api(`/api/cases/${encodeURIComponent(r.id)}/quotes`)).data || []).filter((q) => q.status === "issued" || q.status === "accepted");
        issued = qs.sort((a, b) => String(b.issue_date || b.updated_at || "").localeCompare(String(a.issue_date || a.updated_at || "")) || Number(b.version || 0) - Number(a.version || 0))[0] || null;
      } catch { issued = null; }
      const qWarn = () => {
        const w = $("pvoQWarn"); if (!w || !issued) return;
        const n = Number(String(qa.value).replace(/[^\d]/g, ""));
        const diff = n && (n !== Number(issued.total) || $("pvoQCur").value !== (issued.currency || "VND"));
        w.hidden = !diff;
        w.innerHTML = diff ? `⚠ Khác báo giá PDF <b>${esc(issued.quote_number || "")}</b> đã phát hành (${esc(money(Number(issued.total), issued.currency || "VND"))}). Nếu gửi khách số mới, lập báo giá mới trong tab Tiền của ca.` : "";
      };
      if (qa) qa.addEventListener("input", () => { const n = Number(qa.value.replace(/[^\d]/g, "")); qa.value = n ? n.toLocaleString("vi-VN") : ""; qWarn(); });
      const qc = $("pvoQCur"); if (qc) qc.addEventListener("change", qWarn);
      qWarn();
    } else if (kind === "seat") {
      let old = [];
      try { old = ((await api(`/api/attachments?case_id=${encodeURIComponent(r.id)}`)).data || []).filter((a) => /^Chỗ cho bé/.test(a.label || "")); } catch { /* */ }
      box.innerHTML = `${head("Chỗ cho bé trên chuyến bay")}
        ${old.length ? `<div class="pvo-files">${old.map(fileTile).join("")}</div>` : ""}
        <form class="pvo-form" id="pvoForm">
          <label>Mã xác nhận chỗ / ghi chú hãng bay<input id="pvoSeat" value="${esc(r.pet_space_ref || "")}" placeholder="vd VN-PETC 2 chỗ / mã email hãng" /></label>
          ${fileInput("pvoFiles", "Ảnh / PDF xác nhận chỗ của hãng")}
        </form>${foot}`;
      bindTiles(box);
    } else if (kind === "ticket") {
      box.innerHTML = `${head("Vé máy bay ba mẹ")}
        <form class="pvo-form" id="pvoForm">
          <label>Mã đặt chỗ / số vé<input id="pvoTk" value="${esc(r.owner_ticket_ref || "")}" placeholder="vd ABC123" autocapitalize="characters" /></label>
          <label class="check"><input type="checkbox" id="pvoIssued" ${r.ticket_issued_at ? "checked disabled" : "checked"}/> Đã xuất vé</label>
          ${fileInput("pvoFiles", "Ảnh / PDF vé máy bay")}
        </form>${foot}`;
    } else {
      let list = [];
      try { list = (await api(`/api/customers/${encodeURIComponent(r.customer_id)}/passports`)).data || []; } catch { /* */ }
      pp = list.find((x) => x.traveler_role === "primary") || list[0] || null;
      const nm = (pp && pp.full_name) || String(r.customer_name || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toUpperCase();
      box.innerHTML = `${head("Hộ chiếu ba mẹ")}
        ${pp && pp.expiry_warn_label ? `<p class="pvo-warn">${esc(pp.expiry_warn_label)}</p>` : ""}
        <form class="pvo-form" id="pvoForm">
          <label>Họ tên trên hộ chiếu<input id="pvoName" value="${esc(nm)}" autocapitalize="characters" /></label>
          <label>Số hộ chiếu<input id="pvoNo" value="${esc((pp && pp.passport_number_full) || "")}" placeholder="${esc((pp && pp.passport_number_masked) || "")}" autocapitalize="characters" /></label>
          <div class="pvo-2"><label>Ngày sinh<input type="date" id="pvoDob" value="${esc((pp && pp.date_of_birth) || "")}" /></label>
          <label>Ngày hết hạn<input type="date" id="pvoExp" value="${esc((pp && pp.expiry_date) || "")}" /></label></div>
          ${fileInput("pvoFiles", pp && pp.photo_file_name ? "Đổi ảnh trang hộ chiếu (đã có ảnh)" : "Ảnh trang thông tin hộ chiếu")}
        </form>${foot}`;
    }
    const fi = $("pvoFiles");
    if (fi) fi.onchange = () => { const n = $("pvoFilesN"); if (n) n.textContent = fi.files.length ? [...fi.files].map((f) => f.name).join(", ") : "Chưa chọn tệp"; };
    $("pvoBack").onclick = back;
    $("pvoCancel").onclick = back;
    const save = $("pvoSubmit");
    save.onclick = async () => {
      const files = fi ? [...fi.files] : [];
      save.disabled = true; save.textContent = "Đang lưu…";
      try {
        if (kind === "pay") {
          const amt = Number(String($("pvoAmt").value).replace(/[^\d]/g, ""));
          if (!amt) throw new Error("Nhập số tiền");
          const k = (box.querySelector('input[name="kind"]:checked') || {}).value || "deposit";
          const dt0 = $("pvoDate").value || today();
          await post(`/api/cases/${r.id}/payments`, { kind: k, amount: amt, currency: "VND", method: $("pvoMethod").value, paid_at: dt0, reference: $("pvoRef").value.trim() || undefined });
          if (files.length) await upFiles(files, { case_id: r.id, label: `Ảnh CK ${k === "deposit" ? "cọc" : "thanh toán"} ${amt.toLocaleString("vi-VN")}đ ${dt0}` });
          try { const c2 = (await api(`/api/cases/${encodeURIComponent(r.id)}`)).data || {}; r.deposit_status = c2.deposit_status; r.deposit_amount = c2.deposit_amount; } catch { r.deposit_status = r.deposit_status === "paid_full" ? "paid_full" : "deposited"; }
          toast(files.length ? `Đã ghi nhận ${amt.toLocaleString("vi-VN")}đ + ${files.length} ảnh CK` : `Đã ghi nhận ${amt.toLocaleString("vi-VN")}đ`);
        } else if (kind === "quote") {
          const amt = Number(String($("pvoQAmt").value).replace(/[^\d]/g, ""));
          if (!amt) throw new Error("Nhập số tiền báo giá");
          const res = await patch(`/api/cases/${r.id}`, { quote_amount: amt, currency: $("pvoQCur").value, quote_date: $("pvoQDate").value || today() });
          r.quote_amount = amt; r.currency = $("pvoQCur").value; r.quote_date = $("pvoQDate").value;
          const cn = res && res.data && (res.data.case_number || (res.data.case && res.data.case.case_number));
          if (cn) r.case_number = cn;
          toast(`Đã lưu báo giá${cn ? ` · ${cn}` : ""}`);
        } else if (kind === "seat") {
          const ref = $("pvoSeat").value.trim();
          if (!ref && !files.length) throw new Error("Nhập mã xác nhận hoặc chọn ảnh");
          if (ref !== (r.pet_space_ref || "")) { await patch(`/api/cases/${r.id}`, { pet_space_ref: ref || null }); r.pet_space_ref = ref; }
          if (files.length) {
            await upFiles(files, { case_id: r.id, label: `Chỗ cho bé trên chuyến bay${ref ? " " + ref : ""}` });
            if (!r.pet_space_ref) { await patch(`/api/cases/${r.id}`, { pet_space_ref: "Đã có xác nhận" }); r.pet_space_ref = "Đã có xác nhận"; }
          }
          toast("Đã lưu chỗ cho bé");
        } else if (kind === "ticket") {
          const ref = $("pvoTk").value.trim();
          const body = { owner_ticket_ref: ref || null };
          if ($("pvoIssued").checked && !r.ticket_issued_at) body.ticket_issued = true;
          await patch(`/api/cases/${r.id}`, body);
          r.owner_ticket_ref = ref; if (body.ticket_issued) r.ticket_issued_at = new Date().toISOString();
          if (files.length) {
            await upFiles(files, { case_id: r.id, checklist_item_id: itemIds[0] || "", label: `Vé máy bay ba mẹ${ref ? " " + ref : ""}` });
            (r.req_items || []).forEach((x) => { if (x.i === itemIds[0]) x.f = Number(x.f || 0) + files.length; });
          }
          if (ref || files.length) await markReceived(r, itemIds);
          toast("Đã lưu vé máy bay");
        } else {
          const body = { full_name: $("pvoName").value.trim(), passport_number: $("pvoNo").value.trim(), date_of_birth: $("pvoDob").value, expiry_date: $("pvoExp").value };
          if (!body.full_name) throw new Error("Nhập họ tên trên hộ chiếu");
          if (pp && !body.passport_number) delete body.passport_number; /* không ghi đè số đang bị che */
          const base = `/api/customers/${encodeURIComponent(r.customer_id)}/passports`;
          const saved = pp ? (await patch(`${base}/${pp.id}`, body)).data : (await post(base, { traveler_role: "primary", ...body })).data;
          if (files.length && saved) {
            const fd = new FormData(); fd.append("file", files[0]);
            await api(`${base}/${saved.id}/photo`, { method: "POST", body: fd });
          }
          if (body.passport_number || files.length) await markReceived(r, itemIds);
          toast("Đã lưu hộ chiếu");
        }
        back();
        relist();
      } catch (err) {
        toast(err.message || "Không lưu được");
        save.disabled = false; save.textContent = saveLabel;
      }
    };
  }

  /* ---------- khách ---------- */
  function quickOwner(r) {
    const sn = typeof pvSalName === "function" ? pvSalName(r.customer_name, r.customer_salutation) : { prefix: "", name: r.customer_name || "" };
    openModal(`${sn.prefix ? sn.prefix + " " : ""}${sn.name}`, `<div class="pvq" id="pvqBox"></div>`);
    /* v1.68: bấm tên khách trên đầu bảng → mở trang khách */
    const mt = $("modalTitle");
    if (mt && r.customer_id) {
      mt.innerHTML = `<button type="button" class="pvq-titlelink" title="Mở trang khách">${sn.prefix ? `<span class="pvx-sal">${esc(sn.prefix)}</span> ` : ""}${esc(sn.name)} ${ico("chevron-right", 18)}</button>`;
      mt.querySelector("button").onclick = () => { closeModal(); openCustomer(r.customer_id).catch(showError); };
    }
    const paint = () => {
      const box = $("pvqBox");
      if (!box) return;
      const tel = typeof telHref === "function" ? telHref(r.customer_phone) : "";
      const z = typeof zaloHref === "function" ? zaloHref(r.customer_phone, r.customer_zalo_id) : "";
      const travel = r.travel_date || r.earliest_flight || "";
      const quoted = Number(r.quote_amount || 0) > 0;
      const dep = r.deposit_status === "paid_full" ? "done" : r.deposit_status === "deposited" ? "recv" : "todo";
      const info = (ic, st, label, text, form) => form && canWrite()
        ? `<li class="pvq-ck pvq-ck-form" data-pvq-form="${form}" role="button" tabindex="0">${window.pvReqIcon(ic, st, label)}<span class="pvq-ck-l">${esc(label)}</span><span class="pvq-pill2"><span class="pvq-st ${st}">${text}</span><span class="pvq-upi ${st === "todo" ? "is-need" : st === "done" ? "is-ok" : "is-view"}" aria-hidden="true">${ico(st === "todo" ? (form === "pay" || form === "quote" ? "plus" : "upload") : st === "done" ? "check" : "eye", 16)}</span></span><span class="pvq-go">›</span></li>`
        : `<li class="pvq-ck">${window.pvReqIcon(ic, st, label)}<span class="pvq-ck-l">${esc(label)}</span><span class="pvq-st ${st}">${text}</span></li>`;
      const owners = groupByKey(window.pvReqOwnerItems(r));
      box.innerHTML = `
        <div class="pvq-kvs">
          ${kv("Điện thoại", r.customer_phone ? esc(r.customer_phone) : `<span class="muted">Chưa có</span>`)}
          ${kv("Phụ trách", `<span class="pvq-staffline">${r.primary_owner_name
            ? `<button type="button" class="pvq-staffbtn" id="pvqStaffChat" title="Nhắn tin cho ${esc(r.primary_owner_name)}"><span class="pvx-sdot is-main" style="--av:${typeof pvStaffColor === "function" ? pvStaffColor(r.primary_owner_id) : "#c2410c"}">${esc(typeof pvStaffInitials === "function" ? pvStaffInitials(r.primary_owner_name) : "")}</span>${esc(r.primary_owner_name)}</button>`
            : `<span class="muted">Chưa giao</span>`}${canGive() ? `<button type="button" class="pvq-swap" id="pvqStaffSwap" title="${r.primary_owner_name ? "Đổi người phụ trách" : "Giao ca"}" aria-label="${r.primary_owner_name ? "Đổi người phụ trách" : "Giao ca"}">${ico("refresh", 16)}</button>` : ""}</span>`)}
        </div>
        <div class="row-actions pvq-contact">
          ${tel ? `<a class="secondary small" href="${esc(tel)}" data-direct>${ico("phone", 15)} Gọi</a>` : ""}
          ${z ? `<a class="secondary small" href="${esc(z)}" target="_blank" rel="noopener" data-direct>${ico("message", 15)} Zalo</a>` : ""}
        </div>
        <h4 class="pvq-h">Việc của khách · ca ${esc(r.case_number || "")}</h4>
        <ul class="pvq-cks pvr-owner">
          ${info("receipt", quoted ? "done" : "todo", "Báo giá", quoted ? esc(money(r.quote_amount, r.currency)) : "Chưa báo giá", typeof can === "function" && can("money.edit") ? "quote" : "")}
          ${info("wallet", dep, "Thanh toán", dep === "done" ? "Đã đủ" : dep === "recv" ? `Đã cọc${r.deposit_amount ? ` ${esc(money(r.deposit_amount, r.currency))}` : ""}` : "Chưa cọc", typeof can === "function" && can("money.edit") ? "pay" : "")}
          ${owners.map((g) => ckRowHtml(g, travel, r.id, window.pvReqGroupOf(g[0].k, g[0].l).ic === "ticket" ? r.owner_ticket_ref : "")).join("")}
          ${owners.some((g) => window.pvReqGroupOf(g[0].k, g[0].l).ic === "ticket") ? "" : r.owner_ticket_ref || r.ticket_issued_at ? info("ticket", "done", "Vé máy bay ba mẹ", esc(r.owner_ticket_ref || "Đã xuất vé"), "ticket") : info("ticket", "todo", "Vé máy bay ba mẹ", "Chưa có", "ticket")}
          ${!owners.some((g) => window.pvReqGroupOf(g[0].k, g[0].l).ic === "passport") ? info("passport", "todo", "Hộ chiếu ba mẹ", "Xem / nhập", "passport") : ""}
          ${info("seat", r.pet_space_ref ? "done" : "todo", "Chỗ cho bé trên chuyến bay", r.pet_space_ref ? esc(r.pet_space_ref) : "Chưa có", "seat")}
        </ul>
        <div class="row-actions pvq-acts">
          <button type="button" class="secondary" id="pvqOpenCase">Mở ca</button>
          <button type="button" class="primary" id="pvqOpenFull">Mở trang khách</button>
        </div>`;
      bindCk(box, (ids, st) => { applyLocal(r, ids, st); paint(); relist(); });
      bindUp(box, r, () => { paint(); relist(); });
      const sc = $("pvqStaffChat");
      if (sc) sc.onclick = async () => {
        if (!r.primary_owner_id || (state.me && state.me.id === r.primary_owner_id)) { toast("Đây là bạn"); return; }
        try {
          const room = (await post("/api/chat/rooms", { kind: "dm", user_id: r.primary_owner_id })).data;
          closeModal();
          if (room && typeof window.pvChatOpen === "function") window.pvChatOpen(room.id);
        } catch (err) { toast(err.message || "Không mở được chat"); }
      };
      const sw = $("pvqStaffSwap");
      if (sw) sw.onclick = async () => {
        try {
          const done = typeof pvIsAdmin === "function" && pvIsAdmin() ? await window.pvGiveCase(r.id) : await window.pvClaimCase(r.id);
          if (!done) return;
          try {
            const c2 = (await api(`/api/cases/${encodeURIComponent(r.id)}`)).data || {};
            const cc = c2.case || c2;
            if (cc.primary_owner_id) { r.primary_owner_id = cc.primary_owner_id; r.primary_owner_name = cc.primary_owner_name || r.primary_owner_name; }
          } catch { /* */ }
          relist();
          quickOwner(r);
        } catch (err) { toast(err.message || "Không đổi được"); }
      };
      box.querySelectorAll("[data-pvq-form]").forEach((li) => {
        const go = () => ownerForm(r, li.dataset.pvqForm, (li.dataset.items || "").split(",").filter(Boolean), paint);
        li.addEventListener("click", (e) => { if (!e.target.closest("button, a, label, input")) go(); });
        li.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
      });
      box.querySelectorAll("[data-view]").forEach((bt) => bt.addEventListener("click", (e) => {
        e.stopPropagation();
        viewFiles(r, bt.dataset.view.split(",").filter(Boolean), bt.dataset.label, bt.dataset.st, paint);
      }));
      $("pvqOpenFull").onclick = () => { closeModal(); openCustomer(r.customer_id).catch(showError); };
      $("pvqOpenCase").onclick = () => { closeModal(); openCase(r.id).catch(showError); };
    };
    paint();
  }

  /* ---------- bắt sự kiện (chạy trước bộ mở ca của thẻ) ---------- */
  document.addEventListener("click", (ev) => {
    const t = ev.target && ev.target.closest ? ev.target.closest("[data-pvx-pet], [data-pvx-cust], [data-pvx-route], [data-pvx-ownreq]") : null;
    if (!t) return;
    const host = t.closest("[data-case-row]");
    const r = host ? caseRow(host.dataset.caseRow) : null;
    ev.preventDefault();
    ev.stopPropagation();
    if (!r) { /* ngoài danh sách ca (vd thẻ khách): mở trang đầy đủ như cũ */
      if (t.dataset.pvxPet) openPet(t.dataset.pvxPet).catch(showError);
      else if (t.dataset.pvxCust) openCustomer(t.dataset.pvxCust).catch(showError);
      return;
    }
    if (t.dataset.pvxPet) quickPet(r, t.dataset.pvxPet).catch(showError);
    else if (t.dataset.pvxRoute) quickRoute(r).catch(showError);
    else quickOwner(r);
  }, true);
  document.addEventListener("keydown", (ev) => {
    if (ev.key !== "Enter" && ev.key !== " ") return;
    const t = ev.target && ev.target.matches && ev.target.matches("[data-pvx-route], [data-pvx-ownreq]") ? ev.target : null;
    if (t) { ev.preventDefault(); t.click(); }
  }, true);

  /* ---------- trang bé: thêm dải biểu tượng giấy tờ của ca đang làm ---------- */
  function enhancePetPage() {
    const p = state.currentPet;
    const hero = document.getElementById("pvpHero");
    if (!p || !hero || hero.querySelector(".pvq-petreq")) return;
    const cs = (p.cases || []).find((c) => c.stage !== "complete" && (c.req_items || []).length) || (p.cases || []).find((c) => (c.req_items || []).length);
    const main = hero.querySelector(".pvp-hero-main") || hero;
    const strip = document.createElement("div");
    strip.className = "pvq-petreq";
    const sexEl = SEX[p.sex] ? ` ${sexHtml(p.sex)}` : "";
    if (!cs) {
      strip.innerHTML = `${sexEl ? `<span class="small">Giới tính:${sexEl}</span>` : ""}`;
      if (sexEl) main.appendChild(strip);
      return;
    }
    const r = { req_items: cs.req_items, pets: [{ ...p, role: "primary" }], travel_date: cs.travel_date };
    const html = typeof window.pvReqPetHtml === "function" ? window.pvReqPetHtml(r, { ...p, role: "primary" }) : "";
    strip.innerHTML = `<span class="small muted">Giấy tờ · ca ${esc(cs.case_number || "")}${sexEl}</span>${html}`;
    main.appendChild(strip);
  }
  const orig = window.openPet;
  if (typeof orig === "function" && !orig._pvq) {
    const w = async function () {
      const res = await orig.apply(this, arguments);
      try { enhancePetPage(); } catch (err) { console.warn("pv-quick", err); }
      return res;
    };
    Object.keys(orig).forEach((k) => { w[k] = orig[k]; });
    w._pvq = true;
    window.openPet = w;
    try { openPet = w; } catch { /* */ }
  }
})();
