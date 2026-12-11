/* Petvisa CRM v1.48 · đợt 2:
   - Trang khách: mục "Ghi chú" dạng dòng thời gian (mới nhất ở trên, ghi chú cũ thành "Ghi chú ban đầu").
   - Trang ca: nút "+ Việc" (việc gắn với ca, mặc định hạn ngày mai, giao cho tôi).
   - Quản trị > Kiểm tra dữ liệu: ca có thể trùng, nước đến lạ, bé chưa có tên (chỉ đọc). */
(function () {
  "use strict";
  const e = (s) => (typeof esc === "function" ? esc(s) : String(s == null ? "" : s));
  const icon = (n, s) => (typeof ico === "function" ? ico(n, s || 16) : "");
  const partner = () => typeof isPartner === "function" && isPartner();
  const writable = () => typeof canWrite === "function" && canWrite() && !partner();
  const tomorrowVN = () => new Date(Date.now() + 31 * 3600e3).toISOString().slice(0, 10);
  const when = (iso) => {
    const t = Date.parse(iso || "");
    if (!Number.isFinite(t)) return "";
    return new Date(t).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).replace(",", "");
  };

  /* ---------------- Ghi chú khách (timeline) ---------------- */
  function notesListHtml(rows, original) {
    const items = rows.map((r) => `<li class="pvn-item">
        <div class="pvn-text">${e(r.text)}</div>
        <div class="pvn-meta">${e([when(r.created_at), r.actor_name || "", r.case_number || ""].filter(Boolean).join(" · "))}</div>
      </li>`);
    if (original && String(original).trim()) {
      items.push(`<li class="pvn-item is-original">
        <div class="pvn-label">Ghi chú ban đầu</div>
        <div class="pvn-text">${e(original)}</div>
      </li>`);
    }
    return items.length ? `<ol class="pvn-list">${items.join("")}</ol>` : `<p class="small muted">Chưa có ghi chú.</p>`;
  }

  async function renderCustomerNotes() {
    const c = state.currentCustomer;
    const body = document.getElementById("drawerBody");
    const drawer = document.getElementById("drawer");
    if (!c || !body || !drawer || !drawer.classList.contains("is-customer") || partner()) return;
    if (body.querySelector("#pvnSec")) return;
    const sec = document.createElement("section");
    sec.className = "pvc-sec pvn-sec";
    sec.id = "pvnSec";
    sec.innerHTML = `<h3 class="pvc-sec-head">Ghi chú</h3>
      ${writable() ? `<form class="pvn-add" id="pvnForm">
        <textarea id="pvnText" rows="2" placeholder="Thêm ghi chú mới, ví dụ: ba mẹ muốn bay trước Tết, đã gửi báo giá qua Zalo"></textarea>
        <button type="submit" class="primary small">Lưu ghi chú</button>
      </form>` : ""}
      <div class="pvn-body"><p class="small muted">Đang tải...</p></div>`;
    const rest = body.querySelector("#pvcRest");
    if (rest) rest.insertBefore(sec, rest.firstChild); else body.appendChild(sec);
    const paint = async () => {
      try {
        const res = await api(`/api/notes?customer_id=${encodeURIComponent(c.id)}`);
        if (state.currentCustomer && state.currentCustomer.id === c.id) sec.querySelector(".pvn-body").innerHTML = notesListHtml(res.data || [], c.notes);
      } catch { sec.querySelector(".pvn-body").innerHTML = notesListHtml([], c.notes); }
    };
    const form = sec.querySelector("#pvnForm");
    if (form) form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const ta = sec.querySelector("#pvnText");
      const text = ta.value.trim();
      if (!text) { ta.focus(); return; }
      const btn = form.querySelector("button");
      btn.disabled = true;
      try {
        await post("/api/notes", { customer_id: c.id, text });
        ta.value = "";
        if (typeof toast === "function") toast("Đã lưu ghi chú");
        await paint();
      } catch (err) { if (typeof toast === "function") toast(err.message); }
      btn.disabled = false;
    });
    await paint();
  }

  /* ---------------- "+ Việc" trên trang ca ---------------- */
  function enhanceCase() {
    const c = state.currentCase;
    const body = document.getElementById("drawerBody");
    const drawer = document.getElementById("drawer");
    if (!c || !body || !drawer || !drawer.classList.contains("is-case") || !writable()) return;
    const head = body.querySelector(":scope > #pvkHead");
    if (!head || head.querySelector("#pvAddTodoCase")) return;
    /* v1.51: khung bé / phản ánh cũng dùng class is-case; chỉ gắn nút khi tiêu đề đúng là ca đang mở */
    if (!c.case_number || !(head.textContent || "").includes(c.case_number)) return;
    let acts = head.querySelector(".pvk-acts");
    if (!acts) {
      acts = document.createElement("div");
      acts.className = "pvc-acts pvk-acts";
      (head.querySelector(".pvc-name-row") || head).appendChild(acts);
    }
    let btns = acts.querySelector(".pvc-act-btns");
    if (!btns) { btns = document.createElement("div"); btns.className = "pvc-act-btns"; acts.appendChild(btns); }
    const b = document.createElement("button");
    b.type = "button";
    b.id = "pvAddTodoCase";
    b.className = "secondary small pv-addtodo";
    b.title = "Thêm việc cần làm cho ca này";
    b.setAttribute("aria-label", "Thêm việc cần làm cho ca này");
    b.textContent = "+ Việc";
    b.addEventListener("click", () => {
      if (typeof openTodoForm === "function") openTodoForm({ customer_id: c.customer_id, case_id: c.id, due_date: tomorrowVN() });
    });
    btns.appendChild(b);
  }

  /* ---------------- Quản trị > Kiểm tra dữ liệu ---------------- */
  async function adminDataCheck(box) {
    box.innerHTML = `<div class="card"><p class="small muted">Đang kiểm tra...</p></div>`;
    const res = await api("/api/admin/data-check");
    const d = res.data || {};
    const caseLink = (id, label) => `<button type="button" class="linkish" data-open-case="${e(id)}">${e(label)}</button>`;
    const custLink = (id, label) => id ? `<button type="button" class="linkish" data-open-cust="${e(id)}">${e(label)}</button>` : e(label || "—");
    const sec = (title, hint, rows, head, rowFn) => `<section class="card pvdc-sec">
      <div class="card-head"><h2>${e(title)} <span class="pvt-count">${rows.length}</span></h2></div>
      <p class="small muted" style="margin-top:0">${e(hint)}</p>
      ${rows.length ? `<div class="table-wrap"><table class="pvdc-table"><thead><tr>${head.map((h) => `<th>${e(h)}</th>`).join("")}</tr></thead><tbody>${rows.map(rowFn).join("")}</tbody></table></div>` : `<p class="empty">Không có.</p>`}
    </section>`;
    /* v1.52: đổi mã ca cũ + gộp ca tách theo bé */
    let renum = { count: 0, items: [] };
    try { renum = (await api("/api/admin/renumber-cases")).data || renum; } catch { /* */ }
    const groups = d.merge_groups || [];
    const renumHtml = renum.count ? `<section class="card pvdc-sec pvdc-action">
        <div class="card-head"><h2>Đổi mã ca sang HSYYMMDD-XXYZZZ <span class="pvt-count">${renum.count}</span></h2></div>
        <p class="small muted" style="margin-top:0">Ca còn mã kiểu cũ (PV-...). Ngày và số thứ tự lấy theo ngày tạo ca; mã cũ được lưu lại nên ô tìm vẫn ra ca khi gõ mã cũ. Ví dụ: ${(renum.items || []).slice(0, 3).map((x) => `${e(x.old_number)} → <b>${e(x.new_number)}</b>`).join(", ")}${renum.count > 3 ? ", ..." : ""}</p>
        <button type="button" class="primary small" id="pvdcRenum">Đổi mã ${renum.count} ca</button>
      </section>` : "";
    const mergeHtml = `<section class="card pvdc-sec pvdc-action">
        <div class="card-head"><h2>Ca nên gộp (1 chuyến, 1 báo giá) <span class="pvt-count">${groups.length}</span></h2></div>
        <p class="small muted" style="margin-top:0">Cùng ba mẹ, cùng ngày bay, cùng nước đến nhưng đang tách thành nhiều ca. Gộp: các bé, giấy tờ, tệp, việc, ghi chú chuyển vào ca đánh dấu ★; ca còn lại được ẩn (không xoá). Ca đã có thanh toán / hoa hồng phải xử lý tay.</p>
        ${groups.length ? `<div class="table-wrap"><table class="pvdc-table"><thead><tr><th>Ba mẹ</th><th>Ngày bay · nước</th><th>Các ca</th><th></th></tr></thead><tbody>${groups.map((g, gi) => {
          const blocked = g.cases.some((x) => x.has_money && x.id !== g.target_id);
          return `<tr><td>${custLink(g.customer_id, g.customer_name)}</td>
            <td>${e([g.travel_date ? (typeof window.d === "function" ? window.d(g.travel_date) : g.travel_date) : "Chưa có ngày", g.country_name].filter(Boolean).join(" · "))}</td>
            <td>${g.cases.map((x) => `${x.id === g.target_id ? "★ " : ""}${caseLink(x.id, x.case_number)} <span class="small muted">(${e(x.pet_names || "")} · ${e(x.stage_label)}${x.has_money ? " · có tiền" : ""})</span>`).join("<br>")}</td>
            <td>${blocked ? `<span class="small muted">Xử lý tay</span>` : `<button type="button" class="secondary small" data-merge="${gi}">Gộp</button>`}</td></tr>`;
        }).join("")}</tbody></table></div>` : `<p class="empty">Không có.</p>`}
      </section>`;
    box.innerHTML = `
      <div class="card pvdc-intro"><p style="margin:0">Các danh sách bên dưới <b>chỉ để xem</b>; chỉ nút Gộp / Đổi mã mới thay đổi dữ liệu (có hỏi lại trước). Bấm vào mã ca hoặc tên khách để mở và sửa tay.</p></div>
      ${renumHtml}
      ${mergeHtml}
      ${sec("Bé có nhiều ca đang mở", "Có thể là ca trùng. Kiểm tra rồi gộp / huỷ bớt nếu cần.", d.duplicate_open_cases || [], ["Bé", "Ba mẹ", "Các ca đang mở"],
        (r) => `<tr><td>${e(r.pet_name || "—")}</td><td>${custLink(r.customer_id, r.customer_name)}</td><td>${(r.cases || []).map((x) => `${caseLink(x.id, x.case_number)} <span class="small muted">(${e(x.stage_label)})</span>`).join("<br>")}</td></tr>`)}
      ${sec("Nước đến cần kiểm tra", "Ca đang mở có nước đến là \"Nước khác\" hoặc nước ít gặp (có thể do form Tally khớp nhầm, ví dụ \"Georgia\" thành \"Nam Georgia và Quần đảo Nam Sandwich\").", d.odd_destinations || [], ["Ca", "Ba mẹ · bé", "Nước đến", "Lý do"],
        (r) => `<tr><td>${caseLink(r.id, r.case_number)}<br><span class="small muted">${e(r.stage_label)}</span></td><td>${e([r.customer_name, r.pet_name].filter(Boolean).join(" · "))}</td><td>${e(r.country_name || "—")}</td><td>${e(r.reason)}</td></tr>`)}
      ${sec("Ca xuất nhưng nước đến là Việt Nam", "Kiểm tra lại: có phải ca nhập về Việt Nam hoặc bay nội địa không.", d.export_to_vn || [], ["Ca", "Ba mẹ · bé", "Giai đoạn"],
        (r) => `<tr><td>${caseLink(r.id, r.case_number)}</td><td>${e([r.customer_name, r.pet_name].filter(Boolean).join(" · "))}</td><td>${e(r.stage_label)}</td></tr>`)}
      ${sec("Bé chưa có tên / tên tạm", "Tên trống hoặc kiểu \"Không biết tên\", \"chưa có pet\". Hỏi ba mẹ rồi sửa lại.", d.odd_pet_names || [], ["Tên hiện tại", "Loài", "Ba mẹ"],
        (r) => `<tr><td>${e(r.name || "(trống)")}</td><td>${e(({ dog: "Chó", cat: "Mèo" })[r.species] || r.species || "—")}</td><td>${custLink(r.customer_id, r.customer_name)}</td></tr>`)}`;
    const rn = box.querySelector("#pvdcRenum");
    if (rn) rn.addEventListener("click", async () => {
      if (!window.confirm(`Đổi mã ${renum.count} ca sang định dạng HSYYMMDD-XXYZZZ? Mã cũ vẫn tìm được.`)) return;
      rn.disabled = true;
      try { const r = await post("/api/admin/renumber-cases", {}); toast(`Đã đổi mã ${r.data.count} ca`); adminDataCheck(box).catch(showError); }
      catch (err) { rn.disabled = false; toast(err.message); }
    });
    box.querySelectorAll("[data-merge]").forEach((b) => b.addEventListener("click", async () => {
      const g = groups[Number(b.dataset.merge)];
      const target = g.cases.find((x) => x.id === g.target_id);
      const others = g.cases.filter((x) => x.id !== g.target_id);
      if (!window.confirm(`Gộp ${others.map((x) => x.case_number).join(", ")} vào ca ${target.case_number}?\nCác bé và giấy tờ chuyển sang ca ${target.case_number}; ca còn lại được ẩn.`)) return;
      b.disabled = true;
      try {
        const r = await post(`/api/cases/${g.target_id}/merge`, { source_ids: others.map((x) => x.id) });
        toast(`Đã gộp vào ca ${r.data.case_number}`);
        (r.data.notes || []).forEach((n) => toast(n));
        adminDataCheck(box).catch(showError);
      } catch (err) { b.disabled = false; toast(err.message); }
    }));
    box.querySelectorAll("[data-open-case]").forEach((b) => b.addEventListener("click", () => openCase(b.dataset.openCase).catch(showError)));
    box.querySelectorAll("[data-open-cust]").forEach((b) => b.addEventListener("click", () => openCustomer(b.dataset.openCust).catch(showError)));
  }
  window.adminDataCheck = adminDataCheck;

  /* v1.55: trên thẻ, bấm tên chủ → trang khách, bấm bé → trang bé (không mở ca) */
  document.addEventListener("click", (ev) => {
    const t = ev.target && ev.target.closest ? ev.target.closest("[data-pvx-pet], [data-pvx-cust]") : null;
    if (!t) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (t.dataset.pvxPet) openPet(t.dataset.pvxPet).catch(showError);
    else if (t.dataset.pvxCust) openCustomer(t.dataset.pvxCust).catch(showError);
  }, true);

  /* ---------------- gắn vào ứng dụng ---------------- */
  function wrap(name, after) {
    const orig = window[name];
    if (typeof orig !== "function" || orig._pvDot2) return;
    const w = async function () {
      const r = await orig.apply(this, arguments);
      try { after(); } catch (err) { console.warn("pv-dot2", err); }
      return r;
    };
    Object.keys(orig).forEach((k) => { w[k] = orig[k]; });
    w._pvDot2 = true;
    window[name] = w;
  }
  /* v1.51: đánh dấu đang ở Hôm nay (gợi ý cài app chỉ hiện ở đó trên điện thoại) */
  const markView = () => {
    const v = (location.hash || "").slice(1).split("?")[0] || (typeof state !== "undefined" && state.view) || "";
    document.body.classList.toggle("pv-on-today", v === "today" || v === "");
  };
  window.addEventListener("hashchange", markView);
  markView();
  wrap("openCustomer", () => { renderCustomerNotes(); });
  wrap("openCase", enhanceCase);
  const db = document.getElementById("drawerBody");
  if (db) {
    new MutationObserver(() => {
      const drawer = document.getElementById("drawer");
      if (drawer && drawer.classList.contains("is-case")) { try { enhanceCase(); } catch { /* */ } }
    }).observe(db, { childList: true, subtree: false });
  }
})();
