/* Petvisa CRM v1.49 · Bé là một mục riêng:
   - Tab "Bé": tìm theo tên bé, chip, tên / SĐT ba mẹ; thẻ có ảnh, chủ, ca gần nhất. Bấm vào mở trang bé.
   - Trang bé: ảnh đại diện (thêm / đổi ảnh, tự thu nhỏ trước khi tải lên), gọi / Zalo ba mẹ chính, mở ca hiện tại.
   Ảnh lưu như một tệp của bé, nhãn "Ảnh đại diện bé" (không cần migration). */
(function () {
  "use strict";
  const PHOTO_LABEL = "Ảnh đại diện bé";
  const e = (s) => (typeof esc === "function" ? esc(s) : String(s == null ? "" : s));
  const icon = (n, s) => (typeof ico === "function" ? ico(n, s || 16) : "");
  const partner = () => typeof isPartner === "function" && isPartner();
  const canUpload = () => typeof canWrite === "function" && canWrite() && !partner() && (typeof can !== "function" || can("documents.upload") || (state.me && state.me.role === "admin"));
  const sp = (k) => (L.species && L.species[k]) || ({ dog: "Chó", cat: "Mèo", other: "Khác" })[k] || k || "";
  const photoUrl = (p) => (p && p.photo_id ? `${typeof apiUrl === "function" ? apiUrl("") : ""}/api/pets/${encodeURIComponent(p.id)}/photo?v=${encodeURIComponent(p.photo_id)}` : "");
  const tel = (ph) => (typeof telHref === "function" ? telHref(ph) : (ph ? "tel:" + String(ph).replace(/[^\d+]/g, "") : ""));
  const zalo = (ph, zid) => (typeof zaloHref === "function" ? zaloHref(ph, zid) : "");

  function avatar(p, size) {
    const url = photoUrl(p);
    const cls = `pvp-ava pvp-ava-${size || "md"}`;
    if (url) return `<span class="${cls}"><img src="${e(url)}" alt="Ảnh bé ${e(p.name || "")}" loading="lazy" decoding="async" /></span>`;
    return `<span class="${cls} is-empty" aria-hidden="true">${icon("paw", size === "lg" ? 34 : 20)}</span>`;
  }

  /* ---------------- tab Bé ---------------- */
  const ctx = { q: "", species: "", hasCase: "" };
  let lastRows = [];
  let searchTimer = null;

  function stagePillLite(cs) {
    if (!cs) return `<span class="pvp-nocase">Chưa có ca</span>`;
    const label = (L.stage && L.stage[cs.stage]) || cs.stage || "";
    const color = (L.stageColor && L.stageColor[cs.stage]) || "#e8823f";
    const bits = [cs.case_number, cs.destination_name, cs.travel_date ? `bay ${typeof d === "function" ? d(cs.travel_date) : cs.travel_date}` : ""].filter(Boolean).map(e).join(" · ");
    return `<span class="pv18-stage" style="--st:${color}">${e(label)}</span> <span class="pvp-case-sub">${bits}</span>`;
  }

  function petCardHtml(p) {
    /* v1.66: thẻ bé gọn kiểu thẻ ca / khách
         [ảnh]  Mochi ♀  🐱 Anh lông ngắn            BE-0053
                👤 Ngô Thị Smoke · 0900…          [📞][💬]
                ─────────────────────────────────────────
                [Tiếp nhận]  BG261212-65 · Liên minh… · bay 22/12 */
    const t = tel(p.customer_phone);
    const z = zalo(p.customer_phone, p.customer_zalo_id);
    const info = { customer_id: p.customer_id, customer_name: p.customer_name, case_id: p.last_case_id || "", case_number: (p.last_case && p.last_case.case_number) || "", phone: p.customer_phone };
    const ca = typeof pvCallAttrs === "function" ? pvCallAttrs(info) : "";
    const za = typeof pvZaloAttrs === "function" ? pvZaloAttrs(info) : "";
    const sex = p.sex === "male" ? `<span class="pv-sex m" title="Đực" aria-label="Đực">♂</span>` : p.sex === "female" ? `<span class="pv-sex f" title="Cái" aria-label="Cái">♀</span>` : "";
    const pid = p.microchip_number ? `<span class="pv-pid is-chip" title="Chip ${e(p.microchip_number)}">${e(String(p.microchip_number).slice(-6))}</span>` : p.pet_code ? `<span class="pv-pid" title="Mã tạm (chưa có chip)">${e(p.pet_code)}</span>` : "";
    const cs = p.last_case;
    let caseRow = `<span class="pvp-nocase">Chưa có ca</span>`;
    if (cs) {
      const label = (L.stage && L.stage[cs.stage]) || cs.stage || "";
      const color = (L.stageColor && L.stageColor[cs.stage]) || "#e8823f";
      const dest = typeof shortDest === "function" ? shortDest(cs.destination_name || "") : cs.destination_name || "";
      caseRow = `<span class="pv18-stage" style="--st:${color}">${e(label)}</span><span class="pvp-case-sub"><b class="mono pvp-cnum">${e(cs.case_number || "")}</b>${dest ? `<span class="pvp-dest"><span class="pvp-sep"> · </span>${e(dest)}</span>` : ""}${cs.travel_date ? ` · ✈ ${typeof d === "function" ? d(cs.travel_date) : e(cs.travel_date)}` : ""}</span>`;
    }
    return `<article class="pvp-card pvp-card2" data-pet-open="${e(p.id)}" tabindex="0" role="button" aria-label="Mở bé ${e(p.name || "")}">
      ${avatar(p, "md")}
      <div class="pvp-main">
        <div class="pvp-l1"><strong class="pvp-name">${e(p.name || "Chưa rõ tên")}</strong>${sex}<span class="pvp-sp">${typeof pvSpeciesIcon === "function" ? pvSpeciesIcon(p.species) : e(sp(p.species))}${p.breed ? ` ${e(p.breed)}` : ""}</span>${pid}</div>
        <div class="pvp-l2"><span class="pvp-owner">${icon("user", 13)} <span class="pvp-owner-lab">Ba mẹ: </span>${e(p.owner_names || p.customer_name || "—")}${p.customer_phone ? `<span class="pvp-phone"> · ${e(p.customer_phone)}</span>` : ""}</span>
          <span class="pvp-acts2">${t ? `<a class="pvp-mini" href="${e(t)}" data-direct ${ca} aria-label="Gọi ${e(p.customer_name || "")}" title="Gọi ba mẹ">${icon("phone", 15)}</a>` : ""}${z ? `<a class="pvp-mini" href="${e(z)}" target="_blank" rel="noopener" data-direct ${za} aria-label="Zalo ${e(p.customer_name || "")}" title="Zalo ba mẹ">${icon("message", 15)}</a>` : ""}</span></div>
        <div class="pvp-case">${caseRow}</div>
      </div>
    </article>`;
  }

  function ensureView() {
    let el = document.getElementById("view-pets");
    if (!el) {
      const ref = document.getElementById("view-customers");
      el = document.createElement("section");
      el.className = "view";
      el.id = "view-pets";
      if (ref && ref.parentNode) ref.parentNode.insertBefore(el, ref.nextSibling);
      else document.body.appendChild(el);
    }
    return el;
  }

  async function renderPets() {
    const el = ensureView();
    if (!el.querySelector(".pvp-wrap")) {
      el.innerHTML = `<div class="pvp-wrap">
        <div class="crm-page-head pvp-head"><h2>Bé</h2><span class="pv18-count" id="pvpCount"></span></div>
        <div class="pvp-tools">
          <label class="pvp-search">${icon("search", 16)}<input type="search" id="pvpQ" placeholder="Tên bé, số chip, tên hoặc SĐT ba mẹ" autocomplete="off" aria-label="Tìm bé" /></label>
          <div class="pvp-seg" role="group" aria-label="Loài">
            <button type="button" data-sp="" class="active">Tất cả</button><button type="button" data-sp="dog" title="Chó">🐶 Chó</button><button type="button" data-sp="cat" title="Mèo">🐱 Mèo</button><button type="button" data-sp="other" title="Loài khác">🐾 Khác</button>
          </div>
          <div class="pvp-seg pvp-seg-case" role="group" aria-label="Ca">
            <button type="button" data-hc="yes" aria-pressed="false">Đang có ca</button><button type="button" data-hc="no" aria-pressed="false">Chưa có ca</button>
          </div>
        </div>
        <div class="pvp-grid" id="pvpGrid"><p class="small muted">Đang tải...</p></div>
      </div>`;
      const q = el.querySelector("#pvpQ");
      q.value = ctx.q;
      q.addEventListener("input", () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => { ctx.q = q.value.trim(); load().catch(showError); }, 250);
      });
      el.querySelectorAll("[data-sp]").forEach((b) => b.addEventListener("click", () => {
        ctx.species = b.dataset.sp;
        el.querySelectorAll("[data-sp]").forEach((x) => x.classList.toggle("active", x === b));
        load().catch(showError);
      }));
      /* v2.03: lọc bé đang có ca / chưa có ca (bấm lại để bỏ lọc), lọc ngay trên danh sách đã tải */
      el.querySelectorAll("[data-hc]").forEach((b) => b.addEventListener("click", () => {
        ctx.hasCase = ctx.hasCase === b.dataset.hc ? "" : b.dataset.hc;
        el.querySelectorAll("[data-hc]").forEach((x) => { const on = x.dataset.hc === ctx.hasCase; x.classList.toggle("active", on); x.setAttribute("aria-pressed", on ? "true" : "false"); });
        paintGrid(el);
      }));
    }
    await load();
  }

  async function load() {
    const el = ensureView();
    const params = new URLSearchParams({ view: "list" });
    if (ctx.q) params.set("q", ctx.q);
    if (ctx.species) params.set("species", ctx.species);
    const res = await api(`/api/pets?${params.toString()}`);
    lastRows = res.data || [];
    paintGrid(el);
  }
  function filterHasCase(rows, hc) {
    if (hc === "yes") return rows.filter((p) => p.last_case);
    if (hc === "no") return rows.filter((p) => !p.last_case);
    return rows;
  }
  function paintGrid(el) {
    const rows = filterHasCase(lastRows, ctx.hasCase);
    const grid = el.querySelector("#pvpGrid");
    const cnt = el.querySelector("#pvpCount");
    if (cnt) cnt.textContent = `${rows.length}${lastRows.length >= 300 ? "+" : ""} bé`;
    grid.innerHTML = rows.length
      ? rows.map(petCardHtml).join("")
      : `<div class="card"><p class="empty">${ctx.q || ctx.hasCase ? "Không tìm thấy bé nào khớp." : "Chưa có bé nào."}</p></div>`;
    grid.querySelectorAll("[data-direct]").forEach((a) => a.addEventListener("click", (ev) => ev.stopPropagation()));
    grid.querySelectorAll("[data-pet-open]").forEach((n) => {
      const open = () => openPet(n.dataset.petOpen).catch(showError);
      n.addEventListener("click", (ev) => { if (ev.target.closest("a, button")) return; open(); });
      n.addEventListener("keydown", (ev) => { if ((ev.key === "Enter" || ev.key === " ") && ev.target === n) { ev.preventDefault(); open(); } });
    });
  }

  /* ---------------- ảnh: thu nhỏ rồi tải lên ---------------- */
  function shrinkImage(file, maxSide) {
    return new Promise((resolve) => {
      if (!/^image\/(jpeg|png|webp)$/i.test(file.type || "")) { resolve(null); return; }
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try {
          const k = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
          const w = Math.max(1, Math.round(img.naturalWidth * k));
          const h = Math.max(1, Math.round(img.naturalHeight * k));
          const cv = document.createElement("canvas");
          cv.width = w; cv.height = h;
          cv.getContext("2d").drawImage(img, 0, 0, w, h);
          cv.toBlob((blob) => { URL.revokeObjectURL(url); resolve(blob ? new File([blob], "anh-be.jpg", { type: "image/jpeg" }) : null); }, "image/jpeg", 0.85);
        } catch { URL.revokeObjectURL(url); resolve(null); }
      };
      img.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
      img.src = url;
    });
  }

  async function uploadPhoto(pet, file) {
    let toSend = await shrinkImage(file, 1024);
    if (!toSend) {
      if (/heic|heif/i.test(file.type || file.name || "")) throw new Error("Ảnh HEIC chưa xem được trên trình duyệt. Chọn ảnh JPG/PNG, hoặc trên iPhone chọn ảnh từ Thư viện (máy sẽ tự đổi sang JPG).");
      if (!/^image\//i.test(file.type || "")) throw new Error("Chỉ nhận tệp ảnh (JPG, PNG).");
      toSend = file;
    }
    const fd = new FormData();
    fd.append("file", toSend);
    fd.append("pet_id", pet.id);
    fd.append("label", PHOTO_LABEL);
    await api("/api/attachments", { method: "POST", body: fd });
  }

  /* ---------------- trang bé ---------------- */
  function enhancePet() {
    const p = state.currentPet;
    const body = document.getElementById("drawerBody");
    if (!p || !body || body.querySelector("#pvpHero")) return;
    const owner = (p.owners || []).find((o) => o.is_primary) || (p.owners || [])[0] || null;
    const t = owner ? tel(owner.phone) : "";
    const z = owner ? zalo(owner.phone, owner.zalo_id) : "";
    const openCase = (p.cases || []).find((c) => c.stage !== "complete") || (p.cases || [])[0] || null;
    const info = owner ? { customer_id: owner.customer_id, customer_name: owner.full_name, case_id: openCase ? openCase.id : "", case_number: openCase ? openCase.case_number : "", phone: owner.phone } : null;
    const hero = document.createElement("div");
    hero.id = "pvpHero";
    hero.className = "pvp-hero";
    hero.innerHTML = `
      <div class="pvp-hero-photo">
        ${avatar(p, "lg")}
        ${canUpload() ? `<label class="pvp-photo-btn secondary small" title="${p.photo_id ? "Đổi ảnh" : "Thêm ảnh"}" aria-label="${p.photo_id ? "Đổi ảnh" : "Thêm ảnh"}">${icon("camera", 14)}<span class="pvp-photo-t"> ${p.photo_id ? "Đổi ảnh" : "Thêm ảnh"}</span><input type="file" id="pvpPhotoIn" accept="image/*" hidden /></label>` : ""}
      </div>
      <div class="pvp-hero-main">
        <div class="pvp-hero-id">${p.microchip_number ? `<span class="pv-pid is-chip">${e(p.microchip_number)}</span> <span class="small muted">số chip</span>` : p.pet_code ? `<span class="pv-pid">${e(p.pet_code)}</span> <span class="small muted">mã tạm, nhập chip để thay</span>` : ""}</div>
        <div class="pvp-hero-acts">
          ${t && info ? `<a class="secondary small pvp-btn is-icon" href="${e(t)}" data-direct ${typeof pvCallAttrs === "function" ? pvCallAttrs(info) : ""} title="Gọi ${e(owner.full_name)}" aria-label="Gọi ${e(owner.full_name)}">${icon("phone", 16)}</a>` : ""}
          ${z && info ? `<a class="secondary small pvp-btn is-icon" href="${e(z)}" target="_blank" rel="noopener" data-direct ${typeof pvZaloAttrs === "function" ? pvZaloAttrs(info) : ""} title="Zalo ${e(owner.full_name)}" aria-label="Zalo ${e(owner.full_name)}">${icon("message", 16)}</a>` : ""}
          ${openCase ? `<button type="button" class="primary small pvp-btn" data-case="${e(openCase.id)}">${icon("folder", 14)} Mở ca ${e(openCase.case_number)}</button>` : ""}
        </div>
        <p class="pvp-err small" id="pvpErr" role="alert" hidden></p>
      </div>`;
    body.insertBefore(hero, body.firstChild);
    hero.querySelectorAll("[data-case]").forEach((b) => b.addEventListener("click", (ev) => { ev.preventDefault(); window.openCase(b.dataset.case).catch(showError); }));
    hero.querySelectorAll("[data-customer]").forEach((b) => b.addEventListener("click", (ev) => { ev.preventDefault(); openCustomer(b.dataset.customer).catch(showError); }));
    const inp = hero.querySelector("#pvpPhotoIn");
    if (inp) inp.addEventListener("change", async () => {
      const f = inp.files && inp.files[0];
      if (!f) return;
      const err = hero.querySelector("#pvpErr");
      err.hidden = true;
      const lab = inp.closest("label");
      if (lab) lab.classList.add("is-busy");
      try {
        await uploadPhoto(p, f);
        if (typeof toast === "function") toast("Đã lưu ảnh của bé");
        await openPet(p.id);
        if (state.view === "pets") load().catch(() => {});
      } catch (ex) {
        err.textContent = ex.message || "Không tải được ảnh";
        err.hidden = false;
      } finally { if (lab) lab.classList.remove("is-busy"); inp.value = ""; }
    });
  }

  /* ---------------- gắn vào ứng dụng ---------------- */
  function install() {
    if (typeof VIEWS === "object" && VIEWS && !VIEWS.pets) VIEWS.pets = () => renderPets();
    ensureView();
    /* menu Thêm (điện thoại): thêm "Bé" lên đầu nhóm Công việc */
    try {
      if (typeof MORE_ITEMS !== "undefined" && !MORE_ITEMS.some((x) => x[0] === "pets")) MORE_ITEMS.unshift(["pets", "Bé (thú cưng)", () => !partner()]);
      if (typeof MORE_GROUPS !== "undefined") {
        const g = MORE_GROUPS.find((x) => x[0] === "Công việc");
        if (g && !g[1].includes("pets")) g[1].unshift("pets");
      }
    } catch { /* */ }
  }
  install();

  const orig = window.openPet;
  if (typeof orig === "function" && !orig._pvp) {
    const w = async function () {
      const r = await orig.apply(this, arguments);
      try { enhancePet(); } catch (err) { console.warn("pv-pets", err); }
      return r;
    };
    w._pvp = true;
    window.openPet = w;
    try { openPet = w; } catch { /* */ }
  }
  window.pvPetAvatar = avatar;
  window.renderPets = renderPets;
  window.PvPetsList = { petCardHtml, filterHasCase };
})();
