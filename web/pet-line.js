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
        ${pvSpeciesIcon(p.species) || "🐾"} <b>${escH(p.name)}</b>${id ? ` <span class="pv-pid${chip ? " is-chip" : ""}" title="${chip ? "Số microchip" : "Mã tạm (chưa có chip)"}">${escH(id)}</span>` : ""}${docs}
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
