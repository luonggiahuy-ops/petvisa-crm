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
    tooth: '<path d="M7.5 3.5c1.6 0 2.6.9 4.5.9s2.9-.9 4.5-.9c2.3 0 3.8 2 3.4 4.6-.4 2.4-1.5 3.5-1.9 5.6-.5 2.8-.7 6.8-2.4 6.8-1.6 0-1.6-4.6-3.6-4.6s-2 4.6-3.6 4.6c-1.7 0-1.9-4-2.4-6.8-.4-2.1-1.5-3.2-1.9-5.6C3.7 5.5 5.2 3.5 7.5 3.5z"/>',
    camera: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/>',
    ticket: '<path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/><path d="M13 5v2"/><path d="M13 17v2"/><path d="M13 11v2"/>',
    passport: '<rect x="5" y="2" width="14" height="20" rx="2"/><circle cx="12" cy="10" r="3"/><path d="M9 17h6"/>',
    pen: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    receipt: '<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/><path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8"/><path d="M12 17.5v-11"/>',
    wallet: '<path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/>',
    seat: '<path d="M19 9V6a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v3"/><path d="M3 16a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5a2 2 0 0 0-4 0v1.5a.5.5 0 0 1-.5.5h-9a.5.5 0 0 1-.5-.5V11a2 2 0 0 0-4 0z"/><path d="M5 18v2"/><path d="M19 18v2"/>',
    translate: '<path d="m5 8 6 6"/><path d="m4 14 6-6 2-3"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="m22 22-5-10-5 10"/><path d="M14 18h6"/>',
    globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
    plane: '<path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/>',
    cake: '<path d="M20 21v-8a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8"/><path d="M4 16s.5-1 2-1 2.5 2 4 2 2.5-2 4-2 2.5 2 4 2 2-1 2-1"/><path d="M2 21h20"/><path d="M7 8v3"/><path d="M12 8v3"/><path d="M17 8v3"/><path d="M7 4h.01"/><path d="M12 4h.01"/><path d="M17 4h.01"/>',
    box: '<path d="M21 8a2 2 0 0 0-1-1.7l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.7l7 4a2 2 0 0 0 2 0l7-4a2 2 0 0 0 1-1.7Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>',
    doc: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M16 13H8"/><path d="M16 17H8"/>',
  };
  /* nhóm giấy tờ (thứ tự hiển thị). Nhận theo mã mục, không khớp thì đoán theo tên giấy tờ. */
  const PET_GROUPS = [
    ["chip", "Microchip", ["microchip_cert", "microchip_recommended", "imp_microchip"], /chip/i],
    ["syringe", "Tiêm phòng dại", ["rabies_cert", "vaccine_book", "foreign_rabies_cert", "imp_vaccine_book"], /tiêm|vắc|vac?xin|vaccin|dại|rabies/i],
    ["tube", "Xét nghiệm kháng thể (titer)", ["titer_report", "rnatt_report"], /titer|kháng thể|rnatt|favn|xét nghiệm/i],
    ["steth", "Giấy sức khỏe", ["health_cert", "health_cert_unaccompanied", "imp_health_cert"], /sức khỏe|sức khoẻ|health/i],
    ["stamp", "Kiểm dịch / xác nhận cơ quan thú y", ["authority_endorsement", "imp_kiem_dich"], /kiểm dịch|cơ quan|chi cục|endorse|thú y nhà nước|khai báo nhập/i],
    ["shield", "Giấy phép nhập khẩu", [], /giấy phép|permit|cấp phép/i],
    ["globe", "Biên nhận CDC / khai báo nước đến", ["cdc_receipt"], /cdc|khai báo online|pre-?notification/i],
    ["translate", "Dịch thuật / công chứng", ["translation"], /dịch|công chứng|translat|notar/i],
    ["plane", "Yêu cầu hãng bay / lồng vận chuyển", ["airline_requirements"], /hãng bay|airline|lồng|crate|iata/i],
    ["cake", "Giấy chứng minh tuổi", ["age_proof"], /tuổi|ngày sinh|age/i],
    ["tooth", "Ảnh răng cửa / răng nanh (CDC)", ["pet_teeth_incisor", "pet_teeth_canine"], /răng|teeth|tooth/i],
    ["camera", "Ảnh của bé", ["pet_photo", "pet_photo_body"], /ảnh|hình|photo/i],
  ];
  const OWNER_GROUPS = [
    ["passport", "Hộ chiếu / giấy tờ tùy thân ba mẹ", ["owner_passport", "imp_parent_id"], /hộ chiếu|tùy thân|tuỳ thân|cccd|căn cước|passport/i],
    ["ticket", "Vé máy bay ba mẹ", ["owner_ticket", "imp_ticket"], /vé máy bay|vé bay|e-?ticket|boarding/i],
    ["pen", "Tờ khai / giấy ba mẹ ký", ["owner_declaration", "personal_pet_confirm"], /ba mẹ ký|tờ khai|cam kết|declaration|phi thương mại/i],
  ];
  const DOC_GROUP = ["doc", "Giấy khác", [], null];
  const groupCache = new Map();
  /** trả [ic, nhãn nhóm, owner?] cho 1 mục giấy tờ */
  function classify(x) {
    const ck = `${x.k}|${x.l}`;
    if (groupCache.has(ck)) return groupCache.get(ck);
    let out = null;
    for (const g of OWNER_GROUPS) if (g[2].includes(x.k)) { out = [g, true]; break; }
    if (!out) for (const g of PET_GROUPS) if (g[2].includes(x.k)) { out = [g, false]; break; }
    const lab = String(x.l || "");
    if (!out) for (const g of OWNER_GROUPS) if (g[3].test(lab)) { out = [g, true]; break; }
    if (!out && /ba mẹ|chủ nuôi|của chủ/i.test(lab)) out = [OWNER_GROUPS[2], true];
    if (!out) for (const g of PET_GROUPS) if (g[3] && g[3].test(lab)) { out = [g, false]; break; }
    if (!out) out = [DOC_GROUP, false];
    groupCache.set(ck, out);
    return out;
  }
  const isOwnerItem = (x) => classify(x)[1];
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
    for (const g of OWNER_GROUPS) {
      const [ic, lab] = g;
      let st = stateOf(items.filter((x) => classify(x)[0] === g), travel);
      if (ic === "ticket") {
        if (r.ticket_issued_at || r.owner_ticket_ref) st = "done";
        if (!st && r.case_kind !== "domestic") st = "todo";
      }
      if (st) out.push(icon(ic, st, lab, ic === "ticket" && r.owner_ticket_ref ? `mã ${r.owner_ticket_ref}` : ""));
    }
    if (r.case_kind !== "domestic" || r.pet_space_ref) {
      out.push(icon("seat", r.pet_space_ref ? "done" : "todo", "Chỗ cho bé trên chuyến bay", r.pet_space_ref ? `mã ${r.pet_space_ref}` : ""));
    }
    return `<span class="pvr pvr-owner">${out.join("")}</span>`;
  }
  function petItems(r, pet) {
    const all = Array.isArray(r.req_items) ? r.req_items : [];
    const pets = Array.isArray(r.pets) ? r.pets : [];
    const isPrimary = pet && (pet.role === "primary" || pets.length <= 1);
    return all.filter((x) => (x.p ? x.p === pet.id : isPrimary) && !isOwnerItem(x));
  }
  /* biểu tượng của từng bé: mỗi nhóm giấy tờ 1 biểu tượng riêng đúng mục đích */
  function pvReqPetHtml(r, pet) {
    const mine = petItems(r, pet);
    const travel = r.travel_date || r.earliest_flight || "";
    const out = [];
    for (const g of PET_GROUPS.concat([DOC_GROUP])) {
      const [ic, lab] = g;
      const gi = mine.filter((x) => classify(x)[0] === g);
      let st = stateOf(gi, travel);
      if (ic === "chip") st = pet.microchip_number ? "done" : (st || "todo"); // chip luôn hiện
      if (ic === "camera" && !st && pet.photo_id) st = "done";
      /* v1.77: ảnh đại diện không thay được ảnh CDC (toàn thân / răng) nên không tự nâng trạng thái khi đã có mục ảnh */
      if (!st) continue;
      const label = g === DOC_GROUP ? gi.map((x) => x.l).join(", ") || lab : lab;
      out.push(icon(ic, st, label, ic === "chip" && pet.microchip_number ? `số ${pet.microchip_number}` : ""));
    }
    return out.length ? `<span class="pvr pvr-pet">${out.join("")}</span>` : "";
  }
  function pvReqLegendHtml() {
    const row = (ic, lab) => `<li>${icon(ic, "done", lab, "")}<span>${esc(lab)}</span></li>`;
    return `<div class="pvr-legend">
      <p><b>Màu:</b> ${icon("syringe", "todo", "Ví dụ", "")} chưa có · ${icon("syringe", "recv", "Ví dụ", "")} đã nhận, chờ kiểm tra · ${icon("syringe", "done", "Ví dụ", "")} xong · ${icon("syringe", "over", "Ví dụ", "")} quá hạn</p>
      <h4>Của khách (dòng dưới tên chủ)</h4>
      <ul class="pvr-owner">${row("receipt", "Báo giá")}${row("wallet", "Thanh toán (cam: đã cọc, xanh: đã đủ)")}${OWNER_GROUPS.map(([ic, lab]) => row(ic, lab)).join("")}${row("seat", "Chỗ cho bé trên chuyến bay")}</ul>
      <h4>Của từng bé (cạnh tên bé)</h4>
      <ul>${PET_GROUPS.map(([ic, lab]) => row(ic, lab)).join("")}${row("doc", "Giấy khác (rê chuột xem tên)")}</ul>
      <p class="small muted">Chỉ hiện giấy tờ mà nước đến yêu cầu. Bấm vào bé hoặc tên chủ để xem tên từng giấy tờ, đổi trạng thái và tải tệp lên.</p>
    </div>`;
  }
  root.pvReqLegendHtml = pvReqLegendHtml;
  /* dùng cho bảng xem nhanh / trang bé */
  root.pvReqGroupOf = (k, l) => { const [g, owner] = classify({ k, l: l || "" }); return { ic: g[0], label: g[1], owner }; };
  root.pvReqIcon = (ic, st, label, extra) => icon(ic, st || "todo", label || "", extra || "");
  root.pvReqItemState = (x, travel) => stateOf([x], travel) || "todo";
  root.pvReqPetItems = petItems;
  root.pvReqOwnerItems = (r) => (Array.isArray(r.req_items) ? r.req_items : []).filter(isOwnerItem);
  root.pvReqOwnerHtml = pvReqOwnerHtml;
  root.pvReqPetHtml = pvReqPetHtml;
})(typeof window !== "undefined" ? window : this);

/* v1.89: đếm ngược ngày bay, dùng chung (thẻ ca, đầu trang ca, trang khách).
   Còn ≤ 7 ngày: đỏ · ≤ 14 ngày: vàng · xa hơn: xám. Ngày đã qua hoặc ca đã xong: không hiện. */
function pvCountdownDays(iso) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  return Math.round((Date.UTC(+m[1], +m[2] - 1, +m[3]) - Date.parse(today + "T00:00:00Z")) / 864e5);
}
function pvCountdown(iso, opts) {
  opts = opts || {};
  if (opts.done) return "";
  const n = pvCountdownDays(iso);
  if (n == null || n < 0) return "";
  const cls = n <= 7 ? "is-red" : n <= 14 ? "is-amber" : "is-far";
  const txt = n === 0 ? "bay hôm nay" : n === 1 ? "bay ngày mai" : `còn ${n} ngày`;
  return `<span class="pv-cd ${cls}${opts.cls ? " " + opts.cls : ""}" title="Ngày bay: còn ${n} ngày">${txt}</span>`;
}
window.pvCountdown = pvCountdown;
window.pvCountdownDays = pvCountdownDays;


/* v1.91: link quay lại ca / ba mẹ cho mỗi việc (Việc của tôi, trang khách, lịch...).
   Là link thật (#cases?open= / #customers?open=): bấm trong app → mở ngay; nhấn giữ → copy gửi Zalo; Ctrl/⌘ → tab mới.
   opts.skip = "case" | "customer" để bỏ link trùng với trang đang đứng. */
function pvTodoLinks(t, opts) {
  opts = opts || {};
  if (!t) return "";
  const h = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
  const out = [];
  if (t.case_id && opts.skip !== "case") {
    out.push(`<a class="pv-tlink is-case" href="#cases?open=${encodeURIComponent(t.case_id)}" data-tl-case="${h(t.case_id)}" title="Mở ca ${h(t.case_number || "")}">📁 Ca ${h(t.case_number || "")}</a>`);
  }
  if (t.customer_id && opts.skip !== "customer") {
    out.push(`<a class="pv-tlink is-cust" href="#customers?open=${encodeURIComponent(t.customer_id)}" data-tl-cust="${h(t.customer_id)}" title="Mở trang ba mẹ ${h(t.customer_name || "")}">👤 ${h(t.customer_name || "Ba mẹ")}</a>`);
  }
  return out.length ? `<span class="pv-tlinks">${out.join("")}</span>` : "";
}
window.pvTodoLinks = pvTodoLinks;
document.addEventListener("click", (ev) => {
  const a = ev.target.closest && ev.target.closest(".pv-tlink");
  if (!a) return;
  if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button > 0) return; /* để trình duyệt mở tab mới */
  ev.preventDefault();
  ev.stopPropagation();
  const m = document.getElementById("modal");
  if (m && m.classList.contains("open") && typeof closeModal === "function") closeModal();
  const p = a.dataset.tlCase ? openCase(a.dataset.tlCase) : openCustomer(a.dataset.tlCust);
  if (p && p.catch) p.catch((err) => (typeof showError === "function" ? showError(err) : console.warn(err)));
}, true);
