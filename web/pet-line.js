/* Dòng tên bé dưới tên ba mẹ: "Mèo Bobo", "2 mèo (Bobo & Bibi)", "Mèo Bobo, Chó Kiki". */
(function (root) {
  const SPECIES_VI = { cat: { one: "Mèo", many: "mèo" }, dog: { one: "Chó", many: "chó" } };
  function speciesKey(raw) {
    const s = String(raw || "").trim().toLowerCase();
    if (s === "cat" || s === "mèo" || s === "meo") return "cat";
    if (s === "dog" || s === "chó" || s === "cho") return "dog";
    return "";
  }
  function joinNames(names) {
    if (names.length <= 1) return names[0] || "";
    if (names.length === 2) return names[0] + " & " + names[1];
    return names.slice(0, -1).join(", ") + " & " + names[names.length - 1];
  }
  function formatPetLine(pets) {
    const list = (pets || [])
      .map((p) => ({ name: String((p && p.name) || "").trim(), species: speciesKey(p && p.species) }))
      .filter((p) => p.name);
    if (!list.length) return "";
    const groups = [];
    const idx = {};
    for (const p of list) {
      const key = p.species;
      if (key && idx[key] != null) { groups[idx[key]].names.push(p.name); continue; }
      if (key) idx[key] = groups.length;
      groups.push({ species: key, names: [p.name] });
    }
    return groups.map((g) => {
      const lab = SPECIES_VI[g.species];
      if (!lab) return g.names.join(", ");
      if (g.names.length === 1) return lab.one + " " + g.names[0];
      return g.names.length + " " + lab.many + " (" + joinNames(g.names) + ")";
    }).join(", ");
  }
  function petsOf(r) {
    if (r && Array.isArray(r.pets) && r.pets.length) return r.pets;
    if (r && r.pets_json) {
      try {
        const v = typeof r.pets_json === "string" ? JSON.parse(r.pets_json) : r.pets_json;
        if (Array.isArray(v) && v.length) return v;
      } catch { /* */ }
    }
    if (r && (r.pet_name || r.pet_names)) {
      if (r.pet_name) return [{ name: r.pet_name, species: r.pet_species || "" }];
      return String(r.pet_names || "").split(/\s*,\s*/).filter(Boolean).map((name) => ({ name, species: "" }));
    }
    return [];
  }
  function petLineText(r) { return formatPetLine(petsOf(r)); }
  function petLineHtml(r, empty) {
    const t = petLineText(r);
    if (!t) return `<span class="pv18-pets-line is-empty">${esc(empty || "Chưa có bé")}</span>`;
    return `<span class="pv18-pets-line" title="${esc(t)}">${esc(t)}</span>`;
  }
  /* v1.50: icon loài (🐶 / 🐱 / 🐾), chữ trong tooltip và cho trình đọc màn hình */
  function pvSpeciesIcon(raw) {
    const k = speciesKey(raw) || (String(raw || "").toLowerCase() === "other" ? "other" : "");
    const map = { dog: ["🐶", "Chó"], cat: ["🐱", "Mèo"], other: ["🐾", "Loài khác"] };
    const v = map[k];
    if (!v) return "";
    return `<span class="pv-sp-ico" role="img" aria-label="${v[1]}" title="${v[1]}">${v[0]}</span>`;
  }
  root.pvSpeciesIcon = pvSpeciesIcon;
  /* v1.54: mã định danh bé = số chip nếu có, chưa có thì mã tạm BE-xxxx */
  function pvPetId(p) {
    const chip = String((p && p.microchip_number) || "").trim();
    return chip || String((p && p.pet_code) || "");
  }
  function escH(v) { return String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
  /** Cành bé trong sơ đồ cây: 🐱 Mao · 9810… · 📄 4/9 */
  function pvPetTreeHtml(pets, opts) {
    opts = opts || {};
    const list = (pets || []).filter((p) => p && p.name);
    if (!list.length) return "";
    return `<ul class="pv-tree">${list.map((p) => {
      const id = pvPetId(p);
      const chip = String(p.microchip_number || "").trim();
      const docs = p.docs_total ? `<span class="pv-tree-docs${Number(p.docs_done) >= Number(p.docs_total) ? " ok" : ""}" title="Giấy tờ đã có ${p.docs_done}/${p.docs_total}">📄 ${p.docs_done}/${p.docs_total}</span>` : "";
      return `<li class="pv-tree-pet"${opts.clickable && p.id ? ` data-pet="${escH(p.id)}" role="button" tabindex="0"` : ""}>
        ${pvSpeciesIcon(p.species) || "🐾"} <b>${escH(p.name)}</b>${id ? ` <span class="pv-pid${chip ? " is-chip" : ""}" title="${chip ? "Số microchip" : "Mã tạm (chưa có chip)"}">${escH(id)}</span>` : ""}${docs}${opts.caseRow && typeof root.pvReqPetHtml === "function" && (opts.caseRow.req_items || []).length ? ` ${root.pvReqPetHtml(opts.caseRow, p)}` : ""}
      </li>`;
    }).join("")}</ul>`;
  }
  root.pvPetId = pvPetId;
  /* v1.55: thẻ ca kiểu mới */
  const COUNTRY_VI = { VN: "Việt Nam", EU: "Liên minh châu Âu", US: "Hoa Kỳ", CA: "Canada", AU: "Úc", NZ: "New Zealand", JP: "Nhật Bản", KR: "Hàn Quốc", SG: "Singapore", GB: "Anh", TW: "Đài Loan", TH: "Thái Lan", HK: "Hồng Kông", CN: "Trung Quốc", FR: "Pháp", DE: "Đức" };
  /** Cờ nước (ảnh SVG tự lưu trong /flags, chạy được cả trên Windows là nơi không hiện cờ emoji). */
  function pvFlag(code, name) {
    const c = String(code || "").trim().toLowerCase();
    const label = name || COUNTRY_VI[c.toUpperCase()] || c.toUpperCase();
    if (!/^[a-z]{2}$/.test(c) || c === "xx") return `<span class="pv-flag is-unknown" title="Chưa rõ nước" aria-label="Chưa rõ nước">?</span>`;
    return `<img class="pv-flag" src="/flags/${c}.svg" alt="${escH(label)}" title="${escH(label)}" loading="lazy" width="28" height="21" />`;
  }
  const HON = /^(anh|chị|chi|chú|cô|bác|ông|bà|em|mr\.?|mrs\.?|ms\.?|miss)\s+/i;
  /** "MS. Dương Huyền": danh xưng đã lưu, không có thì đoán theo chữ đầu tên; bỏ chữ "Chị/Anh..." trùng ý. */
  function pvSalName(name, sal) {
    const n = String(name || "").trim();
    let s = sal === "mr" || sal === "ms" ? sal : null;
    if (!s) {
      if (/^(anh|chú|ông|mr\.?)\s/i.test(n)) s = "mr";
      else if (/^(chị|chi|cô|bà|mrs\.?|ms\.?|miss)\s/i.test(n)) s = "ms";
    }
    const bare = s ? n.replace(HON, "") : n;
    return { prefix: s ? s.toUpperCase() + "." : "", name: bare };
  }
  /** Mã ngắn của bé trên thẻ: *4 số cuối chip, chưa có chip thì mã tạm. */
  function pvPetShortId(p) {
    const chip = String((p && p.microchip_number) || "").replace(/\s/g, "");
    if (chip) return { text: "*" + chip.slice(-4), chip: true, full: chip };
    return { text: String((p && p.pet_code) || ""), chip: false, full: String((p && p.pet_code) || "") };
  }
  root.pvFlag = pvFlag;
  root.pvSalName = pvSalName;
  root.pvPetShortId = pvPetShortId;
  root.pvPetTreeHtml = pvPetTreeHtml;
  root.formatPetLine = formatPetLine;
  root.petsOf = petsOf;
  root.petLineText = petLineText;
  root.petLineHtml = petLineHtml;
})(typeof window !== "undefined" ? window : this);

/* v1.57: biểu tượng trạng thái trên ca — xám = chưa có, màu = xong, cam viền = đã nhận chờ kiểm tra, đỏ = quá hạn.
   Nét vẽ theo bộ Lucide (giấy phép ISC). */
(function (root) {
  "use strict";
  const P = {
    syringe: '<path d="m18 2 4 4"/><path d="m17 7 3-3"/><path d="M19 9 8.7 19.3c-1 1-2.5 1-3.4 0l-.6-.6c-1-1-1-2.5 0-3.4L15 5"/><path d="m9 11 4 4"/><path d="m5 19-3 3"/><path d="m14 4 6 6"/>',
    tube: '<path d="M14.5 2v17.5c0 1.4-1.1 2.5-2.5 2.5s-2.5-1.1-2.5-2.5V2"/><path d="M8.5 2h7"/><path d="M14.5 16h-5"/>',
    chip: '<rect x="5" y="5" width="14" height="14" rx="2"/><rect x="9" y="9" width="6" height="6" rx="1"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/>',
    steth: '<path d="M11 2v2"/><path d="M5 2v2"/><path d="M5 3H4a2 2 0 0 0-2 2v4a6 6 0 0 0 12 0V5a2 2 0 0 0-2-2h-1"/><path d="M8 15a6 6 0 0 0 12 0v-3"/><circle cx="20" cy="10" r="2"/>',
    stamp: '<path d="M5 22h14"/><path d="M19.3 13.7a2.5 2.5 0 0 0-1.8-.7h-11A2.5 2.5 0 0 0 4 15.5V17a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-1.5c0-.7-.3-1.3-.7-1.8Z"/><path d="M14 13V8.5C14 7 15 7 15 5a3 3 0 0 0-3-3c-1.7 0-3 1-3 3s1 2 1 3.5V13"/>',
    camera: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/>',
    ticket: '<path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/><path d="M13 5v2"/><path d="M13 17v2"/><path d="M13 11v2"/>',
    passport: '<rect x="5" y="2" width="14" height="20" rx="2"/><circle cx="12" cy="10" r="3"/><path d="M9 17h6"/>',
    pen: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    receipt: '<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/><path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8"/><path d="M12 17.5v-11"/>',
    wallet: '<path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/>',
    seat: '<path d="M19 9V6a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v3"/><path d="M3 16a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5a2 2 0 0 0-4 0v1.5a.5.5 0 0 1-.5.5h-9a.5.5 0 0 1-.5-.5V11a2 2 0 0 0-4 0z"/><path d="M5 18v2"/><path d="M19 18v2"/>',
    doc: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M16 13H8"/><path d="M16 17H8"/>',
  };
  /* nhóm giấy tờ theo bé (thứ tự hiển thị) và theo khách */
  const PET_GROUPS = [
    ["chip", "Microchip", ["microchip_cert", "microchip_recommended"]],
    ["syringe", "Tiêm phòng dại", ["rabies_cert", "vaccine_book", "foreign_rabies_cert"]],
    ["tube", "Xét nghiệm kháng thể (titer)", ["titer_report", "rnatt_report"]],
    ["steth", "Giấy sức khỏe", ["health_cert", "health_cert_unaccompanied"]],
    ["stamp", "Xác nhận cơ quan thú y", ["authority_endorsement"]],
    ["camera", "Ảnh của bé", ["pet_photo"]],
  ];
  const OWNER_KEYS = { owner_passport: ["passport", "Hộ chiếu ba mẹ"], owner_ticket: ["ticket", "Vé máy bay ba mẹ"], owner_declaration: ["pen", "Tờ khai ba mẹ ký"] };
  const KNOWN = new Set(PET_GROUPS.flatMap((g) => g[2]).concat(Object.keys(OWNER_KEYS)));
  const ST_TXT = { done: "Xong", recv: "Đã nhận, chờ kiểm tra", todo: "Chưa có", over: "Quá hạn" };

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]); }
  function today() { try { return typeof todayVNClient === "function" ? todayVNClient() : new Date().toISOString().slice(0, 10); } catch { return new Date().toISOString().slice(0, 10); } }
  function addDays(iso, n) { const d = new Date(iso + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  /* gộp nhiều mục thành 1 trạng thái: cần tất cả xong mới "xong" */
  function stateOf(items, travel) {
    const live = items.filter((x) => x.s !== "not_applicable");
    if (!live.length) return null;
    if (live.every((x) => x.s === "verified")) return "done";
    if (live.every((x) => x.s === "verified" || x.s === "received")) return "recv";
    const t = today();
    const over = travel && live.some((x) => x.s === "missing" && x.d != null && addDays(String(travel).slice(0, 10), -Number(x.d)) < t);
    return over ? "over" : "todo";
  }
  function icon(name, st, label, extra, stText) {
    const tip = `${label}: ${stText || ST_TXT[st] || st}${extra ? ` · ${extra}` : ""}`;
    return `<span class="pvr-i pvr-${st}" role="img" aria-label="${esc(tip)}" title="${esc(tip)}" data-pvr-tip="${esc(tip)}"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name]}</svg></span>`;
  }
  /* biểu tượng của khách (cả ca): báo giá, cọc, hộ chiếu, vé, tờ khai, chỗ cho bé */
  function pvReqOwnerHtml(r) {
    const items = Array.isArray(r.req_items) ? r.req_items : [];
    const travel = r.travel_date || r.earliest_flight || "";
    const out = [];
    const quoted = Number(r.quote_amount || 0) > 0 || Boolean(r.quote_date);
    out.push(icon("receipt", quoted ? "done" : "todo", "Báo giá", quoted && r.quote_date ? `ngày ${String(r.quote_date).slice(0, 10)}` : ""));
    const dep = r.deposit_status === "paid_full" ? "done" : r.deposit_status === "deposited" ? "recv" : "todo";
    out.push(icon("wallet", dep, "Thanh toán", "", dep === "done" ? "Đã thanh toán đủ" : dep === "recv" ? "Đã cọc, chưa đủ" : "Chưa cọc"));
    for (const k of Object.keys(OWNER_KEYS)) {
      const [ic, lab] = OWNER_KEYS[k];
      let st = stateOf(items.filter((x) => x.k === k), travel);
      if (k === "owner_ticket") {
        if (r.ticket_issued_at || r.owner_ticket_ref) st = "done";
        if (!st && r.case_kind !== "domestic") st = "todo";
      }
      if (st) out.push(icon(ic, st, lab, k === "owner_ticket" && r.owner_ticket_ref ? `mã ${r.owner_ticket_ref}` : ""));
    }
    if (r.case_kind !== "domestic" || r.pet_space_ref) {
      out.push(icon("seat", r.pet_space_ref ? "done" : "todo", "Chỗ cho bé trên chuyến bay", r.pet_space_ref ? `mã ${r.pet_space_ref}` : ""));
    }
    return `<span class="pvr pvr-owner">${out.join("")}</span>`;
  }
  /* biểu tượng của từng bé: chip, tiêm dại, xét nghiệm, giấy sức khỏe, kiểm dịch, ảnh, giấy khác */
  function pvReqPetHtml(r, pet) {
    const all = Array.isArray(r.req_items) ? r.req_items : [];
    const pets = Array.isArray(r.pets) ? r.pets : [];
    const isPrimary = pet && (pet.role === "primary" || pets.length <= 1);
    const mine = all.filter((x) => (x.p ? x.p === pet.id : isPrimary) && !OWNER_KEYS[x.k]);
    const travel = r.travel_date || r.earliest_flight || "";
    const out = [];
    for (const [ic, lab, keys] of PET_GROUPS) {
      let st = stateOf(mine.filter((x) => keys.includes(x.k)), travel);
      if (ic === "chip") st = pet.microchip_number ? "done" : (st || "todo"); // chip luôn hiện
      if (ic === "camera" && !st && pet.photo_id) st = "done";
      if (ic === "camera" && pet.photo_id && st && st !== "done") st = "recv";
      if (st) out.push(icon(ic, st, lab, ic === "chip" && pet.microchip_number ? `số ${pet.microchip_number}` : ""));
    }
    const other = mine.filter((x) => !KNOWN.has(x.k) && x.s !== "not_applicable");
    if (other.length) {
      const st = stateOf(other, travel);
      const left = other.filter((x) => x.s !== "verified").map((x) => x.l);
      out.push(icon("doc", st, `Giấy khác (${other.length})`, left.length ? `còn: ${left.slice(0, 3).join(", ")}${left.length > 3 ? "…" : ""}` : ""));
    }
    return out.length ? `<span class="pvr pvr-pet">${out.join("")}</span>` : "";
  }
  function pvReqLegendHtml() {
    const row = (ic, lab) => `<li>${icon(ic, "done", lab, "")}<span>${esc(lab)}</span></li>`;
    return `<div class="pvr-legend">
      <p><b>Màu:</b> ${icon("syringe", "todo", "Ví dụ", "")} chưa có · ${icon("syringe", "recv", "Ví dụ", "")} đã nhận, chờ kiểm tra · ${icon("syringe", "done", "Ví dụ", "")} xong · ${icon("syringe", "over", "Ví dụ", "")} quá hạn</p>
      <h4>Của khách (dòng dưới tên chủ)</h4>
      <ul class="pvr-owner">${row("receipt", "Báo giá")}${row("wallet", "Thanh toán (cam: đã cọc, xanh: đã đủ)")}${row("passport", "Hộ chiếu ba mẹ")}${row("ticket", "Vé máy bay ba mẹ")}${row("pen", "Tờ khai ba mẹ ký")}${row("seat", "Chỗ cho bé trên chuyến bay")}</ul>
      <h4>Của từng bé (dưới tên bé)</h4>
      <ul>${PET_GROUPS.map(([ic, lab]) => row(ic, lab)).join("")}${row("doc", "Giấy khác theo nước đến")}</ul>
      <p class="small muted">Chỉ hiện giấy tờ mà nước đến yêu cầu. Rê chuột (hoặc chạm trên điện thoại) vào biểu tượng để xem chi tiết.</p>
    </div>`;
  }
  root.pvReqLegendHtml = pvReqLegendHtml;
  /* v1.59: dùng cho bảng xem nhanh / trang bé */
  function groupOfKey(k) {
    if (OWNER_KEYS[k]) return { ic: OWNER_KEYS[k][0], label: OWNER_KEYS[k][1], owner: true };
    const g = PET_GROUPS.find((x) => x[2].includes(k));
    return g ? { ic: g[0], label: g[1], owner: false } : { ic: "doc", label: "Giấy khác", owner: false };
  }
  root.pvReqGroupOf = groupOfKey;
  root.pvReqIcon = (ic, st, label, extra) => icon(ic, st || "todo", label || "", extra || "");
  root.pvReqItemState = (x, travel) => stateOf([x], travel) || "todo";
  root.pvReqPetItems = (r, pet) => {
    const all = Array.isArray(r.req_items) ? r.req_items : [];
    const pets = Array.isArray(r.pets) ? r.pets : [];
    const isPrimary = pet && (pet.role === "primary" || pets.length <= 1);
    return all.filter((x) => (x.p ? x.p === pet.id : isPrimary) && !OWNER_KEYS[x.k]);
  };
  root.pvReqOwnerItems = (r) => (Array.isArray(r.req_items) ? r.req_items : []).filter((x) => OWNER_KEYS[x.k])
    .filter((x, i, arr) => arr.findIndex((y) => y.k === x.k) === i || x.s !== "not_applicable");
  root.pvReqOwnerHtml = pvReqOwnerHtml;
  root.pvReqPetHtml = pvReqPetHtml;
})(typeof window !== "undefined" ? window : this);
