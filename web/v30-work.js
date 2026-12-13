/* PVCB-45: việc nội bộ, popup ô ngày trên lịch, menu nhảy tới mục. */
(function () {
  const CHEV = '<svg class="pv-jump-chev" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function staffOpts(selected) {
    const sel = new Set((selected || []).map(String));
    return (state.staff || []).filter((s) => s.user_kind !== "partner" && s.role !== "viewer").map((s) =>
      `<label class="pv-todo-assignee"><input type="checkbox" name="assignee" value="${esc(s.id)}" ${sel.has(String(s.id)) ? "checked" : ""}/> ${esc(s.name)}</label>`
    ).join("");
  }
  function pickedAssignees(form) {
    return [...form.querySelectorAll('input[name="assignee"]:checked')].map((x) => x.value);
  }
  function dmy(iso) {
    const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
  }

  /* ---------- Việc nội bộ ---------- */
  function todoRowHtml(t, opts) {
    const who = (t.assignees || []).map((a) => a.name).join(", ") || t.assignee_names || "Chưa giao";
    const link = [
      t.ticket_number ? `Phản ánh ${esc(t.ticket_number)}` : "",
      t.case_number ? esc(t.case_number) : "",
      t.customer_name ? esc(t.customer_name) : "",
    ].filter(Boolean).join(" · ");
    const done = t.status === "done";
    return `<li class="pv-todo-row ${done ? "is-done" : ""}" data-todo="${esc(t.id)}">
      <label class="pv-todo-check"><input type="checkbox" data-todo-done="${esc(t.id)}" ${done ? "checked" : ""} aria-label="Đánh dấu xong"/></label>
      <button type="button" class="pv-todo-open" data-todo-open="${esc(t.id)}">
        <strong>${esc(t.title)}</strong>
        <span class="small muted">${esc(who)}${t.due_date ? ` · hạn ${esc(dmy(t.due_date))}` : ""}${link ? ` · ${link}` : ""}</span>
      </button>
    </li>`;
  }

  /* v1.47: Hôm nay mở chi tiết việc nội bộ. */
  window.pvOpenTodoDetail = (id) => openTodoDetail(id);
  async function openTodoDetail(id) {
    const res = await api(`/api/todos/${id}`);
    const t = res.data;
    const who = (t.assignees || []).map((a) => a.name).join(", ") || "Chưa giao";
    openModal(`Việc · ${t.title}`, `
      <div class="pv-todo-detail">
        <p>${esc(t.description || "Không có ghi chú.")}</p>
        <div class="kv">
          <span class="k">Người làm</span><span>${esc(who)}</span>
          <span class="k">Hạn</span><span>${t.due_date ? esc(dmy(t.due_date)) : "—"}</span>
          <span class="k">Trạng thái</span><span>${t.status === "done" ? "Đã xong" : "Đang làm"}</span>
          ${t.customer_name ? `<span class="k">Ba mẹ</span><span>${t.customer_id ? `<a href="#" data-customer="${esc(t.customer_id)}">${esc(t.customer_name)}</a>` : esc(t.customer_name)}</span>` : ""}
          ${t.case_number ? `<span class="k">Ca</span><span>${t.case_id ? `<a href="#" data-case="${esc(t.case_id)}">${esc(t.case_number)}</a>` : esc(t.case_number)}</span>` : ""}
          ${t.ticket_number ? `<span class="k">Phản ánh</span><span>${t.ticket_id ? `<a href="#" data-ticket="${esc(t.ticket_id)}">${esc(t.ticket_number)}</a>` : esc(t.ticket_number)}</span>` : ""}
        </div>
        <div class="row-actions">
          <button type="button" class="secondary small" id="pvTodoEdit">Sửa</button>
          <button type="button" class="primary small" id="pvTodoToggle">${t.status === "done" ? "Mở lại" : "Đánh dấu xong"}</button>
        </div>
      </div>`);
    bindRowLinks($("modalBody"));
    $("pvTodoEdit").addEventListener("click", () => openTodoEdit(t));
    $("pvTodoToggle").addEventListener("click", async () => {
      try {
        await patch(`/api/todos/${id}`, { status: t.status === "done" ? "open" : "done" });
        closeModal();
        toast(t.status === "done" ? "Đã mở lại việc" : "Đã xong việc");
        refreshTodosEverywhere();
        if (t.status !== "done" && t.case_id && typeof pvAfterDone === "function") pvAfterDone({ caseId: t.case_id, title: t.title }); /* v1.90 */
      } catch (err) { modalError(err); }
    });
  }

  function refreshTodosEverywhere() {
    if (state.view === "mywork" && typeof renderMyWork === "function") renderMyWork().catch(showError);
    if (state.view === "calendar" && typeof renderCalendar === "function") renderCalendar().catch(showError);
    const ticketBox = document.querySelector("[data-ticket-todos]");
    if (ticketBox) loadTicketTodos(ticketBox.dataset.ticketTodos);
    try { document.dispatchEvent(new CustomEvent("pv:todos-changed")); } catch { /* */ }
  }

  async function openTodoForm(preset) {
    preset = preset || {};
    const ed = preset.todo || null; /* v1.79: sửa việc đã tạo */
    let customers = [];
    if (!ed) try {
      customers = (await api("/api/customers?picker=1&sort=updated_at&dir=desc")).data || [];
    } catch { customers = []; }
    if (ed) return openTodoEdit(ed);
    /* v1.79: khách đang mở luôn có trong danh sách chọn (kể cả khi không nằm trong 120 khách gần nhất) */
    if (preset.customer_id && !customers.slice(0, 120).some((c) => c.id === preset.customer_id)) {
      const cur = (state.currentCustomer && state.currentCustomer.id === preset.customer_id) ? state.currentCustomer : { id: preset.customer_id, full_name: preset.customer_name || "Ba mẹ đang mở" };
      customers.unshift(cur);
    }
    const custOpts = customers.slice(0, 120).map((c) =>
      `<option value="${esc(c.id)}" ${preset.customer_id === c.id ? "selected" : ""}>${esc(c.full_name)}${c.phone ? ` · ${esc(c.phone)}` : ""}</option>`
    ).join("");
    openModal("Thêm việc cần làm", `
      <form id="fTodo" class="form-grid">
        <label class="full">Nội dung *<input name="title" required placeholder="Ví dụ: gọi lại ba mẹ, chuẩn bị hồ sơ nội bộ" /></label>
        <label class="full">Ghi chú<textarea name="description" rows="2" placeholder="Ghi chú nội bộ (không bắt buộc)"></textarea></label>
        <fieldset class="full pv-todo-kind">
          <legend>Gắn với</legend>
          <label><input type="radio" name="link" value="internal" ${preset.customer_id || preset.ticket_id ? "" : "checked"}/> Nội bộ, không gắn khách</label>
          <label><input type="radio" name="link" value="customer" ${preset.customer_id && !preset.ticket_id ? "checked" : ""}/> Một ba mẹ (kể cả khi chưa có ca)</label>
        </fieldset>
        <label class="full" id="pvTodoCustWrap" ${preset.customer_id && !preset.ticket_id ? "" : "hidden"}>Ba mẹ (kể cả khi chưa có ca)
          <select name="customer_id"><option value="">Chọn ba mẹ</option>${custOpts}</select>
        </label>
        <label>Hạn<input type="date" name="due_date" value="${esc(preset.due_date || "")}" /></label>
        <div class="full">
          <span class="pv-todo-lab">Người làm (chọn một hoặc nhiều)</span>
          <div class="pv-todo-assignees">${staffOpts(preset.assignee_ids || (state.me ? [state.me.id] : []))}</div>
        </div>
        <div class="full row-actions"><button class="primary" type="submit">Lưu việc</button></div>
      </form>`);
    const form = $("fTodo");
    form.querySelectorAll('input[name="link"]').forEach((r) => r.addEventListener("change", () => {
      $("pvTodoCustWrap").hidden = form.link.value !== "customer";
    }));
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const body = {
        title: form.title.value.trim(),
        description: form.description.value.trim() || null,
        due_date: form.due_date.value || null,
        assignee_ids: pickedAssignees(form),
      };
      if (preset.ticket_id) body.ticket_id = preset.ticket_id;
      if (preset.case_id) body.case_id = preset.case_id; /* v1.48: "+ Việc" trên trang ca */
      if (form.link && form.link.value === "customer") {
        body.customer_id = form.customer_id.value || (form.link.value === "customer" && preset.customer_id && !preset.ticket_id ? preset.customer_id : null);
        if (!body.customer_id) { modalError(new Error("Chọn ba mẹ")); return; }
      }
      try {
        await post("/api/todos", body);
        closeModal();
        toast("Đã thêm việc");
        refreshTodosEverywhere();
      } catch (err) { modalError(err); }
    });
  }
  window.openTodoForm = openTodoForm;

  /* v1.79: form sửa việc (nội dung, ghi chú, hạn, người làm) + đánh dấu xong / huỷ việc */
  function openTodoEdit(t) {
    const ids = (t.assignees || []).map((a) => a.id || a.user_id).filter(Boolean);
    const done = t.status === "done";
    openModal("Sửa việc", `
      <form id="fTodoEd" class="form-grid">
        <label class="full">Nội dung *<input name="title" required value="${esc(t.title || "")}" /></label>
        <label class="full">Ghi chú<textarea name="description" rows="2">${esc(t.description || "")}</textarea></label>
        <label>Hạn<input type="date" name="due_date" value="${esc(String(t.due_date || "").slice(0, 10))}" /></label>
        <div class="full">
          <span class="pv-todo-lab">Người làm</span>
          <div class="pv-todo-assignees">${staffOpts(ids)}</div>
        </div>
        <div class="full row-actions">
          <button class="secondary" type="button" id="pvTodoCancel">Huỷ việc</button>
          <button class="secondary" type="button" id="pvTodoDoneBtn">${done ? "Mở lại" : "✓ Xong"}</button>
          <button class="primary" type="submit">Lưu việc</button>
        </div>
      </form>`);
    const form = $("fTodoEd");
    const finish = (msg) => { closeModal(); toast(msg); refreshTodosEverywhere(); };
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await patch(`/api/todos/${t.id}`, {
          title: form.title.value.trim(),
          description: form.description.value.trim() || null,
          due_date: form.due_date.value || null,
          assignee_ids: pickedAssignees(form),
        });
        finish("Đã lưu việc");
      } catch (err) { modalError(err); }
    });
    $("pvTodoDoneBtn").addEventListener("click", async () => {
      try { await patch(`/api/todos/${t.id}`, { status: done ? "open" : "done" }); finish(done ? "Đã mở lại việc" : "Đã xong việc"); if (!done && t.case_id && typeof pvAfterDone === "function") pvAfterDone({ caseId: t.case_id, title: t.title }); /* v1.90 */ } catch (err) { modalError(err); }
    });
    const cb = $("pvTodoCancel");
    cb.addEventListener("click", async () => {
      if (!cb.dataset.sure) { cb.dataset.sure = "1"; cb.textContent = "Bấm lần nữa để huỷ"; cb.classList.add("danger"); return; }
      try { await patch(`/api/todos/${t.id}`, { status: "cancelled" }); finish("Đã huỷ việc"); } catch (err) { modalError(err); }
    });
  }
  window.pvEditTodo = async (id) => { const r = await api(`/api/todos/${id}`); openTodoEdit(r.data); };

  async function loadTicketTodos(ticketId) {
    const box = document.querySelector(`[data-ticket-todos="${CSS.escape(ticketId)}"]`);
    if (!box) return;
    try {
      const res = await api(`/api/todos?ticket_id=${encodeURIComponent(ticketId)}&status=all`);
      const rows = res.data || [];
      box.innerHTML = `<div class="pv-todo-head"><h3>Việc nội bộ</h3><button type="button" class="secondary small" data-add-ticket-todo="${esc(ticketId)}">Thêm việc</button></div>
        ${rows.length ? `<ul class="pv-todo-list">${rows.map((t) => todoRowHtml(t)).join("")}</ul>` : `<p class="empty">Chưa có việc nội bộ cho phản ánh này.</p>`}`;
      bindTodoList(box);
    } catch (err) {
      box.innerHTML = `<p class="small muted">${esc(err.message || "Không tải được việc")}</p>`;
    }
  }

  function bindTodoList(root) {
    root.querySelectorAll("[data-todo-done]").forEach((cb) => cb.addEventListener("change", async () => {
      try {
        await patch(`/api/todos/${cb.dataset.todoDone}`, { status: cb.checked ? "done" : "open" });
        toast(cb.checked ? "Đã xong việc" : "Đã mở lại việc");
        refreshTodosEverywhere();
      } catch (err) { toast(err.message); cb.checked = !cb.checked; }
    }));
    root.querySelectorAll("[data-todo-open]").forEach((b) => b.addEventListener("click", () => openTodoDetail(b.dataset.todoOpen).catch(showError)));
    root.querySelectorAll("[data-add-ticket-todo]").forEach((b) => b.addEventListener("click", () => openTodoForm({ ticket_id: b.dataset.addTicketTodo })));
  }

  function hookTicket() {
    const orig = window.openTicket;
    if (typeof orig !== "function" || orig._pvTodo) return;
    const w = async function (id) {
      const r = await orig.apply(this, arguments);
      const body = $("drawerBody");
      if (body && !body.querySelector("[data-ticket-todos]")) {
        const box = document.createElement("section");
        box.className = "pv-todo-box";
        box.dataset.ticketTodos = id;
        const anchor = [...body.querySelectorAll("h3")].find((h) => /Trao đổi/.test(h.textContent || ""));
        if (anchor) body.insertBefore(box, anchor);
        else body.appendChild(box);
        loadTicketTodos(id);
      }
      return r;
    };
    w._pvTodo = true;
    window.openTicket = w;
  }

  function hookTicketCreate() {
    ["openTicketForm", "openQuickWork"].forEach((name) => {
      const orig = window[name];
      if (typeof orig !== "function" || orig._pvTodo) return;
      const w = async function () {
        const r = await orig.apply(this, arguments);
        addTodoDraftBlock($("fTicket"));
        addTodoDraftBlock($("fQWork"));
        return r;
      };
      w._pvTodo = true;
      window[name] = w;
    });
  }

  // Gắn việc nháp sau khi phản ánh được tạo: theo dõi phản hồi POST /api/tickets của handler gốc,
  // nên case_id / pet_id do handler gốc gửi vẫn giữ nguyên.
  let pendingDrafts = null;
  function hookTicketSubmit() {
    if (window.__pvTodoFetch) return;
    window.__pvTodoFetch = true;
    const origFetch = window.fetch;
    window.fetch = async function (input, init) {
      const res = await origFetch.apply(this, arguments);
      try {
        const url = typeof input === "string" ? input : (input && input.url) || "";
        const method = String((init && init.method) || (input && input.method) || "GET").toUpperCase();
        if (pendingDrafts && pendingDrafts.length && method === "POST" && /\/api\/tickets\/?(\?|$)/.test(url) && res.ok) {
          const drafts = pendingDrafts;
          pendingDrafts = null;
          const j = await res.clone().json().catch(() => null);
          const tid = j && j.data && j.data.id;
          if (tid) {
            for (const d of drafts) {
              await origFetch("/api/todos", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ ...d, ticket_id: tid }),
              }).catch(() => null);
            }
          }
        }
      } catch (err) { console.warn("pv-todo-draft", err); }
      return res;
    };
    document.addEventListener("submit", (e) => {
      const form = e.target;
      if (!(form instanceof HTMLFormElement)) return;
      if (form.id !== "fTicket" && form.id !== "fQWork") return;
      const drafts = [...form.querySelectorAll(".pv-todo-draft-row")].map((row) => {
        const a = row.querySelector('[name="todo_assignee"]');
        const due = row.querySelector('[name="todo_due"]');
        return {
          title: (row.querySelector('[name="todo_title"]').value || "").trim(),
          due_date: due && due.value ? due.value : null,
          assignee_ids: a && a.value ? [a.value] : [],
        };
      }).filter((x) => x.title);
      pendingDrafts = drafts.length ? drafts : null;
    }, true);
  }

  function addTodoDraftBlock(form) {
    if (!form || form.querySelector(".pv-todo-draft")) return;
    const wrap = document.createElement("div");
    wrap.className = "full pv-todo-draft";
    wrap.innerHTML = `<span class="pv-todo-lab">Việc nội bộ (không bắt buộc)</span>
      <div class="pv-todo-draft-rows"></div>
      <button type="button" class="secondary small pv-todo-draft-add">Thêm dòng việc</button>`;
    const submit = form.querySelector('button[type="submit"]');
    const submitRow = submit ? (submit.parentElement.matches(".row-actions") && submit.parentElement.parentElement === form ? submit.parentElement : submit) : null;
    if (submitRow && submitRow.parentElement === form) form.insertBefore(wrap, submitRow);
    else form.appendChild(wrap);
    const addRow = () => {
      const row = document.createElement("div");
      row.className = "pv-todo-draft-row";
      row.innerHTML = `<input name="todo_title" placeholder="Việc nội bộ, ví dụ: gọi hãng bay" aria-label="Nội dung việc nội bộ" />
        <input type="date" name="todo_due" aria-label="Hạn việc nội bộ" />
        <select name="todo_assignee" aria-label="Người làm">${typeof staffOptions === "function" ? staffOptions("") : ""}</select>
        <button type="button" class="ghost small pv-todo-draft-del" aria-label="Bỏ dòng này">Bỏ</button>`;
      wrap.querySelector(".pv-todo-draft-rows").appendChild(row);
      row.querySelector(".pv-todo-draft-del").addEventListener("click", () => row.remove());
    };
    wrap.querySelector(".pv-todo-draft-add").addEventListener("click", addRow);
  }

  function hookQuickWork() {
    const orig = window.openQuickWork;
    if (typeof orig !== "function" || orig._pvTodo) return;
    // quick work uses fQWork and requires case. Leave it; ticket form from case is main.
  }

  function hookMyWork() {
    const orig = window.renderMyWork;
    if (typeof orig !== "function" || orig._pvTodo) return;
    const w = async function () {
      const r = await orig.apply(this, arguments);
      const el = $("view-mywork");
      if (!el) return r;
      try {
        const scopeBtn = el.querySelector("[data-scope].active");
        const scope = scopeBtn ? scopeBtn.dataset.scope : "me";
        const res = await api(`/api/my-work?scope=${scope}`);
        const todos = (res.data && res.data.todos) || [];
        let sec = el.querySelector("#pvw-todos");
        if (!sec) {
          sec = document.createElement("section");
          sec.className = "card pvw-sec";
          sec.id = "pvw-todos";
          const wrap = el.querySelector(".pvw-wrap") || el;
          const over = el.querySelector("#pvw-over");
          if (over) wrap.insertBefore(sec, over);
          else wrap.appendChild(sec);
        }
        /* v1.48: lọc nhanh việc nội bộ theo hạn */
        const TF_KEY = "petvisa-todo-filter";
        let tf = "all";
        try { tf = localStorage.getItem(TF_KEY) || "all"; } catch { /* */ }
        const today = typeof todayVN === "function" ? todayVN() : new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
        const week = new Date(Date.parse(today + "T00:00:00Z") + 7 * 864e5).toISOString().slice(0, 10);
        const dueOf = (t) => String(t.due_date || "").slice(0, 10);
        const FILTERS = [
          ["all", "Tất cả", () => true],
          ["over", "Quá hạn", (t) => dueOf(t) && dueOf(t) < today],
          ["today", "Hôm nay", (t) => dueOf(t) === today],
          ["week", "7 ngày tới", (t) => dueOf(t) && dueOf(t) >= today && dueOf(t) <= week],
          ["nodue", "Chưa có hạn", (t) => !dueOf(t)],
        ];
        if (!FILTERS.some((f) => f[0] === tf)) tf = "all";
        const paintTodos = () => {
          const fn = FILTERS.find((f) => f[0] === tf)[2];
          const shown = todos.filter(fn);
          const chips = FILTERS.map(([k, lab, f]) => {
            const n = todos.filter(f).length;
            return `<button type="button" class="pv-todo-chip ${k === tf ? "active" : ""} ${k === "over" && n ? "is-over" : ""}" data-tf="${k}" aria-pressed="${k === tf}">${esc(lab)}<span class="n">${n}</span></button>`;
          }).join("");
          sec.innerHTML = `<div class="pv-todo-head"><h3>Việc nội bộ</h3><button type="button" class="secondary small" id="pvAddTodo">Thêm việc</button></div>
            ${todos.length ? `<div class="pv-todo-chips" role="group" aria-label="Lọc việc nội bộ">${chips}</div>` : ""}
            ${shown.length ? `<ul class="pv-todo-list">${shown.map((t) => todoRowHtml(t)).join("")}</ul>` : `<p class="empty">${todos.length ? "Không có việc nào trong mục này." : "Chưa có việc nội bộ."}</p>`}`;
          bindTodoList(sec);
          sec.querySelectorAll("[data-tf]").forEach((b) => b.addEventListener("click", () => {
            tf = b.dataset.tf;
            try { localStorage.setItem(TF_KEY, tf); } catch { /* */ }
            paintTodos();
          }));
          const add2 = $("pvAddTodo");
          if (add2) add2.addEventListener("click", () => openTodoForm({}));
        };
        paintTodos();
      } catch (err) { console.warn("pv-todos", err); }
      return r;
    };
    w._pvTodo = true;
    window.renderMyWork = w;
  }

  function hookQuickAddDelegate() {
    if (window.__pvTodoQa) return;
    window.__pvTodoQa = true;
    document.addEventListener("click", (e) => {
      const b = e.target.closest && e.target.closest('[data-qa="todo"]');
      if (!b) return;
      e.preventDefault();
      const sheet = $("crmSheet");
      if (sheet) sheet.remove();
      const menu = b.closest(".crm-add-menu");
      if (menu) menu.hidden = true;
      openTodoForm({});
    });
  }

  function addTodoQuickButtons() {
    const staff = typeof canWrite === "function" && canWrite() && !(typeof isPartner === "function" && isPartner());
    if (!staff) return;
    document.querySelectorAll(".crm-add-menu").forEach((menu) => {
      if (menu.querySelector('[data-qa="todo"]')) return;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.setAttribute("role", "menuitem");
      btn.dataset.qa = "todo";
      btn.innerHTML = `${typeof ico === "function" ? ico("check-square", 15) : ""} Thêm việc cần làm`;
      menu.appendChild(btn);
    });
  }

  function hookQuickAdd() {
    if (typeof buildSidebar === "function" && !buildSidebar._pvTodo) {
      const origSide = buildSidebar;
      const ws = function () {
        const r = origSide.apply(this, arguments);
        addTodoQuickButtons();
        return r;
      };
      ws._pvTodo = true;
      buildSidebar = ws;
    }
    addTodoQuickButtons();
    const orig = window.openQuickSheet;
    if (typeof orig !== "function" || orig._pvTodo) return;
    const w = function () {
      const r = orig.apply(this, arguments);
      const sheet = $("crmSheet");
      if (sheet && !sheet.querySelector("[data-qa=todo]") && typeof canWrite === "function" && canWrite() && !(typeof isPartner === "function" && isPartner())) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "sheet-item";
        btn.dataset.qa = "todo";
        btn.innerHTML = `${ico("checklist", 16)} Thêm việc cần làm`;
        btn.addEventListener("click", () => { sheet.remove(); openTodoForm({}); });
        const close = sheet.querySelector("#sheetClose");
        if (close && close.parentElement === sheet) sheet.insertBefore(btn, close.nextSibling);
        else sheet.appendChild(btn);
      }
      return r;
    };
    w._pvTodo = true;
    window.openQuickSheet = w;
  }

  /* ---------- Lịch: bấm ô ngày mở danh sách ---------- */
  let calEvents = [];
  function hookCalendarData() {
    const orig = window.renderCalendar;
    if (typeof orig !== "function" || orig._pvDayList) return;
    const w = async function () {
      const r = await orig.apply(this, arguments);
      const month = state.calMonth;
      try {
        const res = await api(`/api/schedule/calendar?month=${month}`);
        calEvents = (res.data && res.data.events) || [];
      } catch { calEvents = []; }
      return r;
    };
    w._pvDayList = true;
    window.renderCalendar = w;
  }

  function kindLabel(ev) {
    if (ev.kind === "todo") return "Việc";
    if (ev.kind === "ticket") return "Phản ánh";
    if (ev.kind === "flight" || ev.kind === "segment") return "Chuyến bay";
    if (ev.kind === "deadline") return "Hạn xuất vé";
    if (ev.kind === "task") return "Việc của ca";
    if (ev.kind === "appointment" || ev.milestone_key === "custom") return "Lịch hẹn";
    if (ev.kind === "milestone") return "Mốc";
    return "Lịch hẹn / mốc";
  }

  function openDayPopup(iso) {
    const items = calEvents.filter((ev) => String(ev.date).slice(0, 10) === iso);
    const rows = items.map((ev, i) => `<li>
      <button type="button" class="pv-day-item" data-day-i="${i}">
        <span class="pv-todo-kind">${esc(kindLabel(ev))}</span>
        <strong>${esc(ev.title || ev.label || "")}</strong>
        <span class="small muted">${esc([ev.case_number, ev.customer_name, ev.pet_name].filter(Boolean).join(" · "))}</span>
      </button>
    </li>`).join("");
    openModal(`Ngày ${dmy(iso)}`, `
      ${items.length ? `<ul class="pv-day-list">${rows}</ul>` : `<p class="empty">Ngày này chưa có việc.</p>`}
      ${typeof canWrite === "function" && canWrite() ? `<div class="row-actions"><button type="button" class="secondary" id="pvDayAddMeet">Thêm lịch hẹn</button><button type="button" class="secondary" id="pvDayAddTodo">Thêm việc</button></div>` : ""}`);
    $("modalBody").querySelectorAll("[data-day-i]").forEach((b) => b.addEventListener("click", async () => {
      const ev = items[Number(b.dataset.dayI)];
      closeModal();
      if (!ev) return;
      if (ev.kind === "todo") { openTodoDetail(ev.id).catch(showError); return; }
      if (ev.kind === "ticket" && typeof openTicket === "function") { openTicket(ev.id).catch(showError); return; }
      if (ev.case_id && typeof openCase === "function") { openCase(ev.case_id).catch(showError); return; }
      if (ev.customer_id && typeof openCustomer === "function") { openCustomer(ev.customer_id).catch(showError); }
    }));
    const m = $("pvDayAddMeet");
    if (m) m.addEventListener("click", () => { closeModal(); if (typeof openQuickMeeting === "function") openQuickMeeting(iso); });
    const td = $("pvDayAddTodo");
    if (td) td.addEventListener("click", () => { closeModal(); openTodoForm({ due_date: iso }); });
  }

  function hookDayClick() {
    document.addEventListener("click", (e) => {
      const day = e.target.closest && e.target.closest("#view-calendar .cal .day[data-cal-date]");
      if (!day) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      openDayPopup(day.dataset.calDate);
    }, true);
  }

  /* ---------- Accordion + menu nhảy tới mục ---------- */
  const HEAD_SEL = "h2, h3, .card-head, .travel-head, .pv-todo-head, .pv-acc-head";
  const SKIP_SEL = ".pv-jump, .crm-page-head, .pvw-head, .pv18-head, .pv-stagebar, .pv-acc-prefix, .row-actions";

  function cleanTitle(node) {
    let s = "";
    if (node && node.nodeType === 1) {
      const c = node.cloneNode(true);
      c.querySelectorAll("button, select, input, .pv-acc-sum, .pv-topic-toggle, svg").forEach((x) => x.remove());
      s = c.textContent;
    } else s = String(node || "");
    return s.replace(/\s+/g, " ").trim().slice(0, 60);
  }

  function headOf(el) {
    if (el.matches(HEAD_SEL)) return el;
    return el.querySelector(`:scope > ${HEAD_SEL.split(", ").join(", :scope > ")}`);
  }

  function isSectionEl(el) {
    if (el.matches(SKIP_SEL)) return false;
    if (el.matches("section.pv-acc-sec, section.pvw-sec, section.travel-sec, section.card, div.card, section.pv-todo-box")) return Boolean(headOf(el));
    if (el.matches("section") && headOf(el)) return true;
    return false;
  }

  function containersOf(root) {
    const list = [root];
    [...root.children].forEach((c) => {
      if (c.matches(".pvw-wrap, .pv-acc, .crm-dash, .dash-wrap")) list.push(c);
    });
    return list;
  }

  /** Gom các khối mục: khối có tiêu đề, hoặc tiêu đề h3 đứng riêng + các phần tử theo sau. */
  function collectSections(root) {
    for (const cont of containersOf(root)) {
      const kids = [...cont.children];
      const out = [];
      let i = 0;
      while (i < kids.length) {
        const el = kids[i];
        if (el.matches(SKIP_SEL)) { i++; continue; }
        if (isSectionEl(el)) {
          const h = headOf(el);
          out.push({ el, title: cleanTitle(el.matches(".pv-acc-sec") ? el.querySelector(".pv-acc-title") : h) || `Mục ${out.length + 1}`, accordion: el.matches(".pv-acc-sec"), cont });
          i++;
          continue;
        }
        if (el.matches("h3")) {
          const group = document.createElement("section");
          group.className = "pv-topic-group";
          cont.insertBefore(group, el);
          const title = cleanTitle(el);
          let j = i;
          while (j < kids.length) {
            const n = kids[j];
            if (j > i && (n.matches("h3") || isSectionEl(n) || n.matches(SKIP_SEL))) break;
            group.appendChild(n);
            j++;
          }
          out.push({ el: group, title, cont });
          i = j;
          continue;
        }
        i++;
      }
      if (out.length >= 2) return out;
    }
    return [];
  }

  const jumpSeq = { n: 0 };
  function ensureJump(host, sections) {
    if (!host || sections.length < 2) return;
    const slot = host.querySelector("#pvcJump");
    const mount = slot || host;
    let bar = mount.querySelector(":scope > .pv-jump") || host.querySelector(":scope > .pv-jump");
    if (!bar) {
      bar = document.createElement("div");
      bar.className = "pv-jump";
      if (slot) {
        bar.classList.add("is-inline");
        slot.appendChild(bar);
      } else {
        host.insertBefore(bar, host.firstChild);
      }
    } else if (slot && bar.parentElement !== slot) {
      bar.classList.add("is-inline");
      slot.appendChild(bar);
    }
    const sig = sections.map((s) => s.title).join("|");
    if (bar.dataset.sig === sig) return;
    bar.dataset.sig = sig;
    sections.forEach((s) => { if (!s.el.id) s.el.id = "pv-topic-" + (++jumpSeq.n); });
    bar.innerHTML = `<button type="button" class="pv-jump-btn" aria-haspopup="listbox" aria-expanded="false" title="Menu" aria-label="Menu">${CHEV}</button>
      <div class="pv-jump-menu" hidden role="listbox">
        ${sections.map((s) => `<button type="button" role="option" data-jump-id="${esc(s.el.id)}">${esc(s.title)}</button>`).join("")}
      </div>`;
    const btn = bar.querySelector(".pv-jump-btn");
    const menu = bar.querySelector(".pv-jump-menu");
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const open = menu.hidden;
      menu.hidden = !open;
      btn.setAttribute("aria-expanded", open ? "true" : "false");
    });
    menu.querySelectorAll("[data-jump-id]").forEach((b) => b.addEventListener("click", (e) => {
      e.stopPropagation();
      menu.hidden = true;
      btn.setAttribute("aria-expanded", "false");
      const el = document.getElementById(b.dataset.jumpId);
      if (!el) return;
      if (el.matches(".pv-acc-sec")) {
        const head = el.querySelector(".pv-acc-head");
        if (head && !el.classList.contains("is-open")) head.click();
      } else if (el.classList.contains("pv-topic-acc")) {
        el.classList.add("is-open");
        const tg = el.querySelector(":scope .pv-topic-toggle");
        if (tg) tg.setAttribute("aria-expanded", "true");
      }
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }));
    if (!window.__pvJumpClose) {
      window.__pvJumpClose = true;
      document.addEventListener("click", (e) => {
        document.querySelectorAll(".pv-jump").forEach((j) => {
          if (j.contains(e.target)) return;
          const m = j.querySelector(".pv-jump-menu");
          if (m) m.hidden = true;
          const bb = j.querySelector(".pv-jump-btn");
          if (bb) bb.setAttribute("aria-expanded", "false");
        });
      });
    }
  }

  function accordionCards(sections) {
    sections.forEach((s) => {
      if (s.accordion) return;
      const el = s.el;
      if (el.dataset.pvTopicAcc === "1") return;
      const head = headOf(el);
      if (!head) return;
      el.dataset.pvTopicAcc = "1";
      el.classList.add("pv-topic-acc", "is-open");
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "pv-topic-toggle";
      toggle.setAttribute("aria-expanded", "true");
      toggle.setAttribute("aria-label", "Gập / mở mục");
      toggle.innerHTML = CHEV;
      const flip = () => {
        const on = !el.classList.contains("is-open");
        el.classList.toggle("is-open", on);
        toggle.setAttribute("aria-expanded", on ? "true" : "false");
      };
      toggle.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); flip(); });
      head.classList.add("pv-topic-head");
      head.appendChild(toggle);
      head.addEventListener("click", (e) => {
        if (e.target.closest("a, button, input, select, textarea, label")) return;
        flip();
      });
    });
  }

  function enhanceTopics(root) {
    if (!root) return;
    const sections = collectSections(root);
    if (sections.length < 2) return;
    accordionCards(sections);
    ensureJump(root, sections);
  }

  function enhanceView(viewId) {
    const root = $(viewId);
    if (!root || !root.classList.contains("active")) return;
    enhanceTopics(root);
  }

  function enhanceDrawer() {
    const body = $("drawerBody");
    if (!body || !$("drawer") || !$("drawer").classList.contains("open")) return;
    enhanceTopics(body);
  }

  // Các lớp bọc khác (thanh tiến trình...) có thể bọc lại openCase/openTicket sau v30, nên theo dõi DOM thay vì chỉ bọc hàm.
  function hookTopicsObserver() {
    if (window.__pvTopicsMo) return;
    window.__pvTopicsMo = true;
    let pending = null;
    const mo = new MutationObserver(() => {
      clearTimeout(pending);
      pending = setTimeout(() => {
        try { enhanceDrawer(); } catch (err) { console.warn("pv-jump", err); }
        try {
          const v = document.querySelector(".view.active");
          if (v) enhanceTopics(v);
        } catch (err) { console.warn("pv-jump", err); }
      }, 120);
    });
    ["drawerBody", ...[...document.querySelectorAll(".view")].map((v) => v.id)].forEach((id) => {
      const el = $(id);
      if (el) mo.observe(el, { childList: true });
    });
  }

  function hookViews() {
    Object.keys(VIEWS || {}).forEach((k) => {
      const orig = VIEWS[k];
      if (typeof orig !== "function" || orig._pvJump) return;
      const w = async function () {
        const r = await orig.apply(this, arguments);
        try { enhanceView(`view-${k}`); } catch (err) { console.warn("pv-jump", err); }
        return r;
      };
      w._pvJump = true;
      VIEWS[k] = w;
    });
  }

  function hookDrawerFns() {
    ["openCase", "openCustomer", "openTicket", "openPet"].forEach((name) => {
      const orig = window[name];
      if (typeof orig !== "function" || orig._pvJump) return;
      const w = async function () {
        const r = await orig.apply(this, arguments);
        setTimeout(() => { try { enhanceDrawer(); } catch (err) { console.warn(err); } }, 0);
        return r;
      };
      Object.keys(orig).forEach((k) => { w[k] = orig[k]; });
      w._pvJump = true;
      window[name] = w;
    });
  }

  function hookNotifications() {
    if (window.__pvTodoNotif) return;
    window.__pvTodoNotif = true;
    const mo = new MutationObserver(() => {
      document.querySelectorAll(".pvn-item").forEach((li) => {
        if (li.dataset.pvTodoChecked) return;
        li.dataset.pvTodoChecked = "1";
      });
    });
    mo.observe(document.body, { childList: true, subtree: true });
    document.addEventListener("click", (e) => {
      const li = e.target.closest && e.target.closest(".pvn-item");
      if (!li) return;
      const key = li.dataset.dedupe || "";
      const m = key.match(/^todo:([^:]+):/);
      if (!m) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      openTodoDetail(m[1]).catch(showError);
    }, true);
  }


  /* ---------- t145u: ô chọn ca / ba mẹ gõ tay có gợi ý ---------- */
  function foldTxt(s) {
    return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase().trim();
  }
  function digitsOf(s) { return String(s || "").replace(/\D/g, ""); }

  function casePetLine(r) {
    if (typeof petLineText === "function") { try { const t = petLineText(r); if (t) return t; } catch { /* */ } }
    return r.pet_name ? pvBe(r.pet_name) : "";
  }

  function caseHaystack(r) {
    const pets = (Array.isArray(r.pets) ? r.pets.map((x) => x.name) : []).concat([r.pet_name || ""]);
    return { text: foldTxt([r.case_number, r.customer_name, ...pets].join(" ")), phone: digitsOf(r.customer_phone) };
  }

  function matchesQuery(hay, q) {
    const f = foldTxt(q);
    if (!f) return true;
    if (hay.text.includes(f)) return true;
    const d = digitsOf(q);
    return d.length >= 3 && hay.phone.includes(d);
  }

  function comboHtml(kind, name, required, placeholder) {
    return `<div class="pv-combo" data-combo="${kind}">
      <input type="text" class="pv-combo-input" autocomplete="off" autocapitalize="off" spellcheck="false"
        role="combobox" aria-expanded="false" aria-autocomplete="list" placeholder="${esc(placeholder)}" />
      <input type="hidden" name="${name}" ${required ? "required" : ""} />
      <button type="button" class="pv-combo-clear" aria-label="Xoá lựa chọn" hidden>&times;</button>
      <ul class="pv-combo-list" role="listbox" hidden></ul>
    </div>`;
  }

  const comboCache = { case: null, customer: null, at: 0 };
  async function comboLoad(kind) {
    if (comboCache[kind] && Date.now() - comboCache.at < 60000) return comboCache[kind];
    const path = kind === "case" ? "/api/cases?sort=updated_at&dir=desc&picker=1" : "/api/customers?picker=1&sort=updated_at&dir=desc";
    const r = await api(path).catch(() => ({ data: [] }));
    comboCache[kind] = r.data || [];
    comboCache.at = Date.now();
    return comboCache[kind];
  }

  function bindCombo(box, kind) {
    if (!box || box.dataset.bound) return;
    box.dataset.bound = "1";
    const input = box.querySelector(".pv-combo-input");
    const hidden = box.querySelector('input[type="hidden"]');
    const list = box.querySelector(".pv-combo-list");
    const clear = box.querySelector(".pv-combo-clear");
    let items = [];
    let active = -1;
    let timer = null;
    let seq = 0;

    const renderList = (rows, note) => {
      items = rows;
      active = rows.length ? 0 : -1;
      if (!rows.length) {
        list.innerHTML = `<li class="pv-combo-empty">${esc(note || "Không tìm thấy")}</li>`;
      } else {
        list.innerHTML = rows.map((r, i) => {
          if (kind === "case") {
            return `<li role="option" class="pv-combo-opt ${i === active ? "is-active" : ""}" data-i="${i}" aria-selected="${i === active}">
              <strong>${esc(r.case_number)}</strong> <span>${esc(r.customer_name || "")}</span>
              <span class="pv-combo-pets">${esc(casePetLine(r))}${r.customer_phone ? ` · ${esc(r.customer_phone)}` : ""}</span>
            </li>`;
          }
          return `<li role="option" class="pv-combo-opt ${i === active ? "is-active" : ""}" data-i="${i}">
            <strong>${esc(r.full_name)}</strong>
            <span class="pv-combo-pets">${esc([r.phone, typeof petLineText === "function" ? "" : ""].filter(Boolean).join(" · "))}</span>
          </li>`;
        }).join("");
      }
      list.hidden = false;
      input.setAttribute("aria-expanded", "true");
    };

    const setActive = (i) => {
      const opts = [...list.querySelectorAll(".pv-combo-opt")];
      if (!opts.length) return;
      active = (i + opts.length) % opts.length;
      opts.forEach((o, k) => o.classList.toggle("is-active", k === active));
      opts[active].scrollIntoView({ block: "nearest" });
    };

    const choose = (i) => {
      const r = items[i];
      if (!r) return;
      hidden.value = r.id;
      input.value = kind === "case"
        ? [r.case_number, r.customer_name].filter(Boolean).join(" · ")
        : r.full_name;
      clear.hidden = false;
      list.hidden = true;
      input.setAttribute("aria-expanded", "false");
      hidden.dispatchEvent(new Event("change", { bubbles: true }));
    };

    const search = async () => {
      const q = input.value.trim();
      const my = ++seq;
      const all = await comboLoad(kind);
      let rows;
      if (kind === "case") rows = all.filter((r) => matchesQuery(caseHaystack(r), q));
      else rows = all.filter((r) => matchesQuery({ text: foldTxt(r.full_name), phone: digitsOf(r.phone) }, q));
      // Gõ có dấu khác / dữ liệu mới: hỏi thêm server (đã loại ba mẹ đã mất bằng picker=1).
      if (q.length >= 2 && kind === "case") {
        try {
          const r = await api(`/api/cases?picker=1&sort=updated_at&dir=desc&q=${encodeURIComponent(q)}`);
          const seen = new Set(rows.map((x) => x.id));
          (r.data || []).forEach((x) => { if (!seen.has(x.id)) rows.push(x); });
        } catch { /* giữ kết quả tại chỗ */ }
      }
      if (my !== seq) return;
      renderList(rows.slice(0, 30), q ? "Không tìm thấy ca phù hợp" : "Chưa có ca");
    };

    input.addEventListener("input", () => {
      hidden.value = "";
      clear.hidden = true;
      clearTimeout(timer);
      timer = setTimeout(search, 200);
    });
    input.addEventListener("focus", () => { search(); });
    input.addEventListener("blur", () => {
      setTimeout(() => {
        if (box.contains(document.activeElement)) return;
        list.hidden = true;
        input.setAttribute("aria-expanded", "false");
      }, 180);
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") { e.preventDefault(); if (list.hidden) search(); else setActive(active + 1); }
      else if (e.key === "ArrowUp") { e.preventDefault(); setActive(active - 1); }
      else if (e.key === "Enter") {
        if (!list.hidden && active >= 0) { e.preventDefault(); choose(active); }
      } else if (e.key === "Escape") {
        if (!list.hidden) { e.preventDefault(); e.stopPropagation(); list.hidden = true; input.setAttribute("aria-expanded", "false"); }
      }
    });
    list.addEventListener("pointerdown", (e) => {
      const li = e.target.closest(".pv-combo-opt");
      if (!li) return;
      e.preventDefault();
      choose(Number(li.dataset.i));
    });
    clear.addEventListener("click", () => {
      hidden.value = "";
      input.value = "";
      clear.hidden = true;
      input.focus();
    });
    document.addEventListener("pointerdown", (e) => {
      if (!box.contains(e.target)) { list.hidden = true; input.setAttribute("aria-expanded", "false"); }
    });
  }

  function replaceSelectWithCombo(select, kind) {
    if (!select || select.dataset.pvCombo) return;
    select.dataset.pvCombo = "1";
    const name = select.getAttribute("name") || (kind === "case" ? "case_id" : "customer_id");
    const required = select.required;
    const holder = document.createElement("div");
    holder.innerHTML = comboHtml(kind, name, required, kind === "case" ? "Gõ mã ca, tên ba mẹ, SĐT hoặc tên bé" : "Gõ tên ba mẹ hoặc SĐT");
    const box = holder.firstElementChild;
    select.removeAttribute("name");
    select.required = false;
    select.hidden = true;
    select.setAttribute("aria-hidden", "true");
    select.parentNode.insertBefore(box, select.nextSibling);
    bindCombo(box, kind);
  }

  function enhancePickers(root) {
    (root || document).querySelectorAll('select[name="case_id"]:not([data-pv-combo])').forEach((s) => {
      if (s.closest("#fQMeet, #fQWork")) replaceSelectWithCombo(s, "case");
    });
    (root || document).querySelectorAll('select[name="customer_id"]:not([data-pv-combo])').forEach((s) => {
      if (s.closest("#fTodo")) replaceSelectWithCombo(s, "customer");
    });
  }

  function hookPickers() {
    if (window.__pvComboMo) return;
    window.__pvComboMo = true;
    const mo = new MutationObserver(() => enhancePickers(document));
    mo.observe(document.body, { childList: true, subtree: true });
    // Chặn lưu khi chưa chọn ca từ gợi ý.
    document.addEventListener("submit", (e) => {
      const form = e.target;
      if (!(form instanceof HTMLFormElement)) return;
      const box = form.querySelector(".pv-combo");
      if (!box) return;
      const hidden = box.querySelector('input[type="hidden"]');
      if (hidden && hidden.required && !hidden.value) {
        e.preventDefault();
        e.stopImmediatePropagation();
        const inp = box.querySelector(".pv-combo-input");
        if (typeof modalError === "function") modalError(new Error("Chọn một ca trong danh sách gợi ý"));
        if (inp) inp.focus();
      }
    }, true);
  }

  function boot() {
    hookQuickAddDelegate();
    hookTicket();
    hookTicketCreate();
    hookTicketSubmit();
    hookMyWork();
    hookQuickAdd();
    hookNotifications();
    hookCalendarData();
    hookDayClick();
    hookViews();
    hookDrawerFns();
    hookTopicsObserver();
    hookPickers();
  }
  boot();
  document.addEventListener("DOMContentLoaded", boot);
})();
