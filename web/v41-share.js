/* Petvisa CRM v1.62: xếp ảnh / tệp vào đúng hồ sơ.
   Nguồn tệp:
     - "Chia sẻ" / "Mở bằng" từ Thư viện ảnh hoặc Zalo trên điện thoại → chọn Petvisa (app đã cài, Android Chrome)
       service worker cất tạm tệp rồi mở #share;
     - nút "Tải giấy tờ / ảnh" trong menu + (dùng được cả iPhone và máy tính).
   Các bước: chọn ca (gợi ý ca của tôi, tìm theo mã ca / tên bé / khách / SĐT) → mỗi tệp tự gợi ý mục giấy tờ phù hợp
   (theo tên tệp và lời nhắn kèm, không khớp thì chọn mục còn thiếu đầu tiên) → tải lên, tự đánh dấu "Đã nhận". */
(function () {
  "use strict";
  const SHARE_CACHE = "pv-share-inbox";
  const PET_PHOTO_LABEL = "Ảnh đại diện bé";
  const ST = { missing: "Thiếu", received: "Đã nhận", verified: "Đã kiểm tra", not_applicable: "Không áp dụng" };
  const S = { files: [], note: "", cases: [], picked: null, busy: false };

  /* ---------- đọc tệp được chia sẻ ---------- */
  async function readShared() {
    if (!("caches" in window)) return null;
    const cache = await caches.open(SHARE_CACHE);
    const metaRes = await cache.match("/share-inbox/meta");
    if (!metaRes) return null;
    const meta = await metaRes.json();
    const files = [];
    for (const k of meta.keys || []) {
      const r = await cache.match(k);
      if (!r) continue;
      const blob = await r.blob();
      const name = decodeURIComponent(r.headers.get("x-name") || "tep");
      files.push(new File([blob], name, { type: blob.type || r.headers.get("content-type") || "" }));
    }
    return { files, note: [meta.title, meta.text].filter(Boolean).join(" ") };
  }
  async function clearShared() {
    try { const cache = await caches.open(SHARE_CACHE); const ks = await cache.keys(); await Promise.all(ks.map((k) => cache.delete(k))); } catch { /* */ }
  }

  /* ---------- gợi ý mục giấy tờ cho từng tệp ---------- */
  function fold(s) { return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").toLowerCase(); }
  const HINTS = [ // tên tệp hay đặt (không dấu) → từ khoá để nhận nhóm
    [/passport|ho ?chieu|hochieu|cccd|can ?cuoc/, "hộ chiếu"], [/ticket|ve ?may ?bay|eticket|boarding|\bve\b/, "vé máy bay"],
    [/titer|khang ?the|rnatt|favn|xet ?nghiem/, "titer"], [/vaccin|vacxin|tiem|rabies|\bdai\b|so ?tiem/, "tiêm dại"],
    [/health|suc ?khoe|giay ?kham/, "sức khỏe"], [/chip/, "chip"], [/kiem ?dich|endorse|chi ?cuc/, "kiểm dịch"],
    [/permit|giay ?phep/, "giấy phép"], [/cdc/, "cdc"], [/dich ?thuat|cong ?chung|translat/, "dịch thuật"],
    [/to ?khai|declar|cam ?ket/, "tờ khai"],
  ];
  function guessText(file, withNote) {
    const own = fold(file.name);
    for (const [re, kw] of HINTS) if (re.test(own)) return kw;
    if (withNote) { const n = fold(S.note); for (const [re, kw] of HINTS) if (re.test(n)) return kw; }
    return "";
  }
  /** danh sách mục có thể gắn của ca đã chọn: giấy tờ checklist + ảnh đại diện từng bé + "tệp chung" */
  function targetsFor(r) {
    const items = Array.isArray(r.req_items) ? r.req_items : [];
    const pets = (Array.isArray(r.pets) && r.pets.length) ? r.pets : [{ id: r.pet_id, name: r.pet_name, role: "primary" }];
    const petName = (id) => { const p = pets.find((x) => x.id === id); return p ? p.name : ""; };
    const out = [];
    items.filter((x) => x.s !== "not_applicable").forEach((x) => {
      const g = window.pvReqGroupOf ? window.pvReqGroupOf(x.k, x.l) : { ic: "doc", owner: false };
      const who = g.owner ? "Ba mẹ" : (petName(x.p) || (pets.length === 1 ? pets[0].name : ""));
      out.push({ value: `ck:${x.i}`, label: `${x.l}${who ? ` · ${who}` : ""} (${ST[x.s] || x.s})`, item: x, group: g });
    });
    pets.forEach((p) => p.id && out.push({ value: `photo:${p.id}`, label: `Ảnh đại diện của bé ${p.name || ""}`, photo: p }));
    out.push({ value: "case", label: "Tệp chung của ca (không gắn mục)" });
    return out;
  }
  /** gợi ý cho cả loạt tệp: theo tên tệp (lời nhắn chỉ dùng khi chia sẻ 1 tệp), còn lại lấy các mục còn thiếu, không trùng nhau */
  function suggestAll(files, targets) {
    const used = new Set();
    const out = files.map((f) => {
      const kw = guessText(f, files.length === 1);
      if (kw && window.pvReqGroupOf) {
        const want = window.pvReqGroupOf("", kw);
        const same = targets.filter((t) => t.item && t.group && t.group.ic === want.ic);
        const pick = same.find((t) => t.item.s === "missing" && !used.has(t.value)) || same.find((t) => !used.has(t.value)) || same[0];
        if (pick) { used.add(pick.value); return { value: pick.value, why: "theo tên tệp" }; }
      }
      return null;
    });
    /* ảnh chụp thường (IMG_, PXL_…) hay là giấy tờ của bé: ưu tiên mục của bé trước mục của ba mẹ */
    const ordered = targets.filter((t) => t.item && !t.group.owner).concat(targets.filter((t) => t.item && t.group.owner));
    return out.map((sg) => {
      if (sg) return sg;
      const next = ordered.find((t) => t.item.s === "missing" && !used.has(t.value));
      if (next) { used.add(next.value); return { value: next.value, why: "mục còn thiếu" }; }
      return { value: "case", why: "" };
    });
  }
  /* ---------- giao diện ---------- */
  function thumb(f) {
    if (/^image\//.test(f.type) && !/heic/i.test(f.type)) { const u = URL.createObjectURL(f); return `<img class="pvs-thumb" src="${u}" alt="" />`; }
    return `<span class="pvs-thumb is-file">${/pdf/i.test(f.type || f.name) ? "PDF" : "📄"}</span>`;
  }
  async function open(files, note) {
    S.files = files || [];
    S.note = note || "";
    S.picked = null;
    if (!S.files.length) { toast("Không có tệp nào để xếp"); return; }
    openModal(`Xếp ${S.files.length} tệp vào hồ sơ`, `<div class="pvs" id="pvsBox">
        <div class="pvs-strip">${S.files.map(thumb).join("")}</div>
        <label class="pvs-search">Chọn ca<input type="search" id="pvsQ" placeholder="Mã ca, tên bé, tên khách hoặc SĐT" autocomplete="off" /></label>
        <div class="pvs-cases" id="pvsCases"><p class="small muted">Đang tải ca…</p></div>
      </div>`);
    const q = $("pvsQ");
    let t;
    q.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => loadCases(q.value.trim()), 250); });
    loadCases("");
  }
  async function loadCases(term) {
    const box = $("pvsCases");
    if (!box) return;
    try {
      const qs = term ? `work_tab=all&q=${encodeURIComponent(term)}` : "work_tab=all&sales=me";
      let rows = (await api(`/api/cases?${qs}`)).data || [];
      if (!term && !rows.length) rows = (await api("/api/cases?work_tab=all")).data || [];
      S.cases = rows.filter((r) => (r.stage || r.current_stage) !== "complete" || term).slice(0, 30);
      box.innerHTML = S.cases.length ? `${term ? "" : `<p class="small muted pvs-hint">Ca của tôi đang làm (gõ để tìm ca khác)</p>`}${S.cases.map((r) => `<button type="button" class="pvs-case" data-cid="${esc(r.id)}">
          <b class="mono">${esc(r.case_number)}</b><span>${esc((r.pets || []).map((p) => p.name).join(", ") || r.pet_name || "")} · ${esc(r.customer_name || "")}</span>
          <small>${esc(r.destination_name || "")}</small></button>`).join("")}` : `<p class="small muted">Không thấy ca phù hợp.</p>`;
      box.querySelectorAll("[data-cid]").forEach((b) => b.addEventListener("click", () => pickCase(S.cases.find((r) => r.id === b.dataset.cid))));
    } catch (err) { box.innerHTML = `<p class="small muted">${esc(err.message)}</p>`; }
  }
  function pickCase(r) {
    if (!r) return;
    S.picked = r;
    const box = $("pvsBox");
    const targets = targetsFor(r);
    const canMark = typeof can === "function" && can("checklist.edit");
    const sugg = suggestAll(S.files, targets);
    box.innerHTML = `<div class="pvs-picked"><span><b class="mono">${esc(r.case_number)}</b> · ${esc(r.customer_name || "")}</span><button type="button" class="secondary small" id="pvsChange">Đổi ca</button></div>
      <p class="small muted">Mỗi tệp đã được gợi ý mục phù hợp, kiểm tra lại rồi bấm Tải lên.</p>
      <ul class="pvs-files">${S.files.map((f, i) => {
        const sg = sugg[i];
        return `<li class="pvs-file">${thumb(f)}
          <div class="pvs-file-main"><span class="pvs-name">${esc(f.name)}</span>
            <select data-fi="${i}">${targets.map((t) => `<option value="${esc(t.value)}" ${t.value === sg.value ? "selected" : ""}>${esc(t.label)}</option>`).join("")}</select>
            ${sg.why ? `<small class="pvs-why">✨ Gợi ý ${esc(sg.why)}</small>` : ""}
          </div></li>`;
      }).join("")}</ul>
      ${canMark ? `<label class="check pvs-mark"><input type="checkbox" id="pvsMark" checked /> Đánh dấu giấy tờ là "Đã nhận"</label>` : ""}
      <div class="row-actions"><button type="button" class="primary" id="pvsGo">⬆ Tải lên ${S.files.length} tệp</button></div>`;
    $("pvsChange").onclick = () => open(S.files, S.note);
    $("pvsGo").onclick = () => upload(targets);
  }
  async function upload(targets) {
    if (S.busy || !S.picked) return;
    S.busy = true;
    const go = $("pvsGo");
    if (go) go.disabled = true;
    const mark = $("pvsMark") ? $("pvsMark").checked : false;
    const r = S.picked;
    let ok = 0;
    const fails = [];
    const sels = [...document.querySelectorAll("#pvsBox select[data-fi]")];
    for (const sel of sels) {
      const f = S.files[Number(sel.dataset.fi)];
      const t = targets.find((x) => x.value === sel.value) || { value: "case" };
      const fd = new FormData();
      fd.append("file", f);
      try {
        if (t.photo) { fd.append("pet_id", t.photo.id); fd.append("label", PET_PHOTO_LABEL); }
        else {
          fd.append("case_id", r.id);
          if (t.item) fd.append("checklist_item_id", t.item.i);
        }
        if (go) go.textContent = `Đang tải ${ok + fails.length + 1}/${sels.length}…`;
        await api("/api/attachments", { method: "POST", body: fd });
        if (mark && t.item && t.item.s === "missing") {
          try { await patch(`/api/cases/${r.id}/checklist/${t.item.i}`, { status: "received" }); t.item.s = "received"; } catch { /* không có quyền: bỏ qua */ }
        }
        ok++;
      } catch (err) { fails.push(`${f.name}: ${err.message || "lỗi"}`); }
    }
    S.busy = false;
    if (!fails.length) {
      await clearShared();
      closeModal();
      toast(`Đã xếp ${ok} tệp vào ca ${r.case_number}`);
      if (typeof window.pvCasesRerender === "function" && state.view === "cases") window.pvCasesRerender();
      openCase(r.id).catch(() => {});
    } else {
      if (go) { go.disabled = false; go.textContent = "Thử lại"; }
      modalError(new Error(`Đã tải ${ok}/${sels.length}. Lỗi: ${fails.join("; ")}`));
    }
  }

  /* chọn tệp thủ công (iPhone, máy tính) */
  function pickFiles() {
    const inp = document.createElement("input");
    inp.type = "file";
    inp.multiple = true;
    inp.accept = "image/*,.pdf,.heic,.doc,.docx";
    inp.addEventListener("change", () => { const fs = [...(inp.files || [])]; if (fs.length) open(fs, ""); });
    inp.click();
  }
  window.pvShareOpen = open;
  window.pvSharePick = pickFiles;

  /* thêm "Tải giấy tờ / ảnh" vào menu + */
  function hookQuickSheet() {
    const orig = window.openQuickSheet;
    if (typeof orig !== "function" || orig._pvs) return;
    const w = function () {
      const res = orig.apply(this, arguments);
      try {
        const sheet = $("crmSheet");
        if (sheet && canWrite() && !sheet.querySelector("[data-qa=pvs]")) {
          const b = document.createElement("button");
          b.type = "button";
          b.className = "sheet-item";
          b.dataset.qa = "pvs";
          b.innerHTML = `${ico("upload", 16)} Tải giấy tờ / ảnh vào hồ sơ`;
          b.addEventListener("click", () => { sheet.remove(); pickFiles(); });
          const head = sheet.querySelector(".pv-sheet-head");
          if (head && head.nextSibling) sheet.insertBefore(b, head.nextSibling); else sheet.appendChild(b);
        }
      } catch { /* */ }
      return res;
    };
    w._pvs = true;
    window.openQuickSheet = w;
    try { openQuickSheet = w; } catch { /* */ }
  }

  async function checkInbox() {
    const h = location.hash || "";
    if (h === "#share-again") {
      history.replaceState(history.state, "", location.pathname + "#today");
      toast("Chưa nhận được tệp. Mở app Petvisa một lần rồi chia sẻ lại nhé.");
      return;
    }
    const data = await readShared().catch(() => null);
    if (h === "#share") history.replaceState(history.state, "", location.pathname + "#today");
    if (data && data.files.length) open(data.files, data.note);
    else if (h === "#share") toast("Không đọc được tệp đã chia sẻ, thử chia sẻ lại nhé");
  }
  const t = setInterval(() => {
    if (!state.me) return;
    clearInterval(t);
    if (typeof isPartner === "function" && isPartner()) return;
    hookQuickSheet();
    setTimeout(checkInbox, 600);
  }, 400);
  window.addEventListener("hashchange", () => { if (location.hash === "#share") checkInbox(); });
})();
