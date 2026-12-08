/* v1.31 Thanh tiến trình giai đoạn trong chi tiết ca: chevron liền mạch.
   Chỉ tiến 1 bước hoặc lùi 1 bước; điều kiện (giấy tờ, nguồn HH…) lấy từ máy chủ. */
(function () {
function flowOf(c) { return (c && c.stage_flow) || null; }

  function reasonLine(flow) {
    if (!flow) return "";
    if (flow.locked && flow.lock_reason) return `<p class="small muted pv-stg-lock">${esc(flow.lock_reason)}</p>`;
    const blocked = (flow.stages || []).find((s) => s.action === "next" && !s.enabled && s.reason);
    if (blocked) return `<p class="small pv-stg-reason" id="pvStgReason">${esc(blocked.reason)}</p>`;
    return "";
  }

  function btnHtml(s, flow, i, n) {
    const cls = ["pv-stg-btn", s.state];
    if (s.action === "next") cls.push("is-next");
    if (s.action === "prev") cls.push("is-prev");
    if (s.enabled) cls.push("is-action");
    if (s.can_override && s.missing_code === "checklist_incomplete") cls.push("is-warn");
    if (i === 0) cls.push("is-first");
    if (i === n - 1) cls.push("is-last");
    const title = s.reason || (s.action === "next" ? "Chuyển sang " + s.label : s.action === "prev" ? "Quay lại " + s.label : s.label);
    const disabled = !s.enabled;
    const tag = disabled ? "div" : "button";
    const attrs = disabled
      ? `class="${cls.join(" ")}" role="listitem" aria-current="${s.state === "current" ? "step" : "false"}" title="${esc(title)}" aria-disabled="true"`
      : `type="button" class="${cls.join(" ")}" role="listitem" data-stg="${esc(s.key)}" data-act="${esc(s.action)}" aria-current="${s.state === "current" ? "step" : "false"}" title="${esc(title)}"`;
    const z = (s.state === "current" ? 20 : (n - i));
    return `<${tag} ${attrs} style="z-index:${z}"><span class="pv-stg-lab">${esc(s.label)}</span></${tag}>`;
  }

  function html(c) {
    const flow = flowOf(c);
    if (!flow) return "";
    const parts = flow.stages.map((s, i) => btnHtml(s, flow, i, flow.stages.length));
    return `<div class="pv-stagebar-inner${flow.locked ? " is-locked-inner" : ""}">
      <div class="pv-stg-row" role="list" aria-label="Giai đoạn hồ sơ">${parts.join("")}</div>
      ${reasonLine(flow)}
    </div>`;
  }

  function centerCurrent(root) {
    const cur = root.querySelector(".pv-stg-btn.current");
    const row = root.querySelector(".pv-stg-row");
    if (!cur || !row) return;
    if (row.scrollWidth <= row.clientWidth + 2) { row.scrollLeft = 0; return; }
    const rowRect = row.getBoundingClientRect();
    const curRect = cur.getBoundingClientRect();
    row.scrollLeft += (curRect.left + curRect.width / 2) - (rowRect.left + rowRect.width / 2);
  }

  async function goNext(c, st, note) {
    const reopen = () => { if (typeof openCase === "function") openCase(c.id).catch(showError); };
    await transitionWithGate(c.id, st.key, note, reopen);
  }

  function confirmBack(c, st) {
    const curLab = (flowOf(c).stages.find((s) => s.state === "current") || {}).label || "";
    openModal("Quay lại giai đoạn trước", `
      <p>Hồ sơ đang ở <strong>${esc(curLab)}</strong>. Quay lại <strong>${esc(st.label)}</strong>? Thay đổi này sẽ được ghi vào lịch sử giai đoạn.</p>
      <form id="pvStgBackForm" class="form-grid">
        <label class="full">Ghi chú (tuỳ chọn)<textarea name="note" rows="2" placeholder="Lý do quay lại, nếu có"></textarea></label>
        <div class="full row-actions">
          <button type="button" class="secondary" id="pvStgBackCancel">Không</button>
          <button type="submit" class="primary" id="pvStgBackOk">Quay lại ${esc(st.label)}</button>
        </div>
      </form>`);
    $("pvStgBackCancel").addEventListener("click", () => closeModal());
    $("pvStgBackForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const note = (new FormData($("pvStgBackForm")).get("note") || "").toString().trim() || "Quay lại giai đoạn trước";
      const btn = $("pvStgBackOk");
      if (btn) btn.disabled = true;
      try {
        await post(`/api/cases/${c.id}/transition`, { to_stage: st.key, note });
        closeModal();
        toast("Đã quay lại " + st.label);
        if (typeof openCase === "function") openCase(c.id).catch(showError);
        if (typeof refresh === "function") refresh();
      } catch (err) {
        if (btn) btn.disabled = false;
        if (typeof modalError === "function") modalError(err); else toast(err.message);
      }
    });
  }

  function confirmOverride(c, st) {
    const gaps = st.missing || [];
    openModal("Chuyển sang " + st.label + " khi còn thiếu giấy tờ", `
      <p>Các giấy tờ bắt buộc sau chưa ở trạng thái đã kiểm tra hoặc không áp dụng. Có thể chuyển tiếp nếu ghi rõ lý do:</p>
      <ul class="list">${gaps.map((g) => `<li><span>${esc(g.label || g)}</span></li>`).join("")}</ul>
      <form id="pvStgOverForm" class="form-grid">
        <label class="full">Lý do (bắt buộc, ít nhất 5 ký tự, ghi vào lịch sử)<textarea id="pvStgOverReason" name="reason" minlength="5" placeholder="Ví dụ: đã xem bản gốc tại văn phòng, bản scan sẽ bổ sung trước ngày bay"></textarea></label>
        <p class="small pv-stg-over-err" id="pvStgOverErr" hidden></p>
        <div class="full row-actions">
          <button type="button" class="secondary" id="pvStgOverCancel">Không</button>
          <button class="primary" type="submit" id="pvStgOverOk">Chuyển sang ${esc(st.label)}</button>
        </div>
      </form>`);
    const showErr = (msg) => { const el = $("pvStgOverErr"); if (el) { el.hidden = !msg; el.textContent = msg || ""; } };
    const cancel = $("pvStgOverCancel");
    if (cancel) cancel.addEventListener("click", () => closeModal());
    $("pvStgOverForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const reason = (new FormData($("pvStgOverForm")).get("reason") || "").toString().trim();
      if (!reason) { showErr("Cần ghi lý do khi chuyển giai đoạn mà còn thiếu giấy tờ."); const ta=$("pvStgOverReason"); if (ta) ta.focus(); return; }
      if (reason.length < 5) { showErr("Lý do phải rõ ràng (ít nhất 5 ký tự)."); return; }
      showErr("");
      const btn = $("pvStgOverOk");
      if (btn) btn.disabled = true;
      try {
        await post(`/api/cases/${c.id}/transition`, { to_stage: st.key, override_reason: reason });
        closeModal();
        toast("Đã chuyển giai đoạn, có ghi lý do vào lịch sử");
        if (typeof openCase === "function") openCase(c.id).catch(showError);
        if (typeof refresh === "function") refresh();
      } catch (err) {
        if (btn) btn.disabled = false;
        showErr(err.message || "Không chuyển được");
      }
    });
  }

  function bind(root, c) {
    const flow = flowOf(c);
    if (!flow) return;
    root.querySelectorAll("button[data-stg]").forEach((b) => b.addEventListener("click", () => {
      const st = flow.stages.find((s) => s.key === b.dataset.stg);
      if (!st || !st.enabled) return;
      if (st.action === "prev") confirmBack(c, st);
      else if (st.can_override && st.missing_code === "checklist_incomplete") confirmOverride(c, st);
      else goNext(c, st);
    }));
    requestAnimationFrame(() => centerCurrent(root));
    setTimeout(() => centerCurrent(root), 80);
  }

  function mount(c) {
    const el = document.getElementById("pvStageBar") || document.querySelector(".pv-stagebar");
    if (!el || !c) return;
    el.classList.add("pv-stagebar");
    el.classList.toggle("is-locked", !!(flowOf(c) && flowOf(c).locked));
    el.hidden = false;
    el.innerHTML = html(c);
    const pref = document.querySelector("#drawerBody .pv-acc-prefix");
    if (pref && el.parentElement !== pref) pref.insertBefore(el, pref.firstChild);
    else if (pref && pref.firstChild !== el) pref.insertBefore(el, pref.firstChild);
    bind(el, c);
  }

  function hook() {
    const orig = window.openCase;
    if (typeof orig !== "function" || orig._pvStg) return;
    const w = async function (id) {
      const r = await orig.apply(this, arguments);
      try { mount(state.currentCase); } catch (e) { console.warn(e); }
      return r;
    };
    w._pvStg = true;
    window.openCase = w;
  }
  hook();
  document.addEventListener("DOMContentLoaded", hook);
})();
