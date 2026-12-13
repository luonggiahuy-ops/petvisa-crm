/* v1.90: Nhắc bước tiếp theo sau khi bấm "Xong".
   Bấm Xong một việc / mốc có gắn ca → bảng nhỏ trượt lên từ dưới:
   - Bước tiếp theo của ca (dùng lại nextSteps() của trang ca) + nút đi thẳng tới chỗ cần làm.
   - Tạo nhanh việc tiếp theo: sửa tên nếu cần, chọn hạn Mai / 3 ngày / 1 tuần → tạo ngay.
   - "Để sau" đóng; "Tắt nhắc" lưu trên máy này (localStorage "pv-nextstep-off").
   Không hiện khi: ca đã hoàn tất / huỷ / lưu trữ, người dùng chỉ xem, hoặc đã tắt nhắc. */
(function () {
  const OFF_KEY = "pv-nextstep-off";
  const e = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
  const addDays = (n) => { const d = new Date(Date.parse(todayVN() + "T00:00:00Z") + n * 86400e3); return d.toISOString().slice(0, 10); };
  let busy = false;

  function off() { try { return localStorage.getItem(OFF_KEY) === "1"; } catch { return false; } }

  function close() {
    const s = document.getElementById("pvNext");
    if (!s) return;
    s.classList.remove("is-open");
    setTimeout(() => s.remove(), 200);
  }

  /* Mở ca rồi bấm hộ nút tương ứng trong hộp "Bước tiếp theo" của trang ca. */
  async function goStep(caseId, text) {
    close();
    await openCase(caseId);
    const li = [...document.querySelectorAll("#drawerBody .pvn-item")].find((x) => (x.querySelector(".pvn-text") || {}).textContent === text);
    const b = li && li.querySelector(".pvn-act");
    if (b) b.click();
  }

  async function pvAfterDone(o) {
    if (!o || !o.caseId || off() || busy) return;
    if (typeof canWrite === "function" && !canWrite()) return;
    busy = true;
    let c = null;
    try { c = (await api(`/api/cases/${encodeURIComponent(o.caseId)}`)).data; } catch { c = null; }
    busy = false;
    if (!c || c.archived_at || Number(c.is_cancelled) || c.stage === "complete") return;
    const title = String(o.title || "").trim();
    let steps = typeof nextSteps === "function" ? nextSteps(c) : [];
    /* việc vừa xong có thể vẫn nằm trong dữ liệu vừa tải nếu là việc khác cùng tên → bỏ dòng trùng */
    steps = steps.filter((s) => !(s.act === "task" && title && s.text.includes(title)));
    const top = steps[0];
    const pets = (c.pets || []).map((p) => (typeof pvBe === "function" ? pvBe(p.name) : p.name)).filter(Boolean).join(", ");
    /* tên việc gợi ý viết dạng hành động (không chép nguyên câu báo) */
    const ACT_TODO = {
      flight: "Hỏi ba mẹ ngày bay",
      route: "Chốt sân bay đến với ba mẹ",
      checklist: "Nhắc ba mẹ gửi giấy tờ còn thiếu",
      milestones: "Cập nhật các mốc quá hạn",
      stage: "Chuyển giai đoạn cho ca",
      pet: "Gắn bé vào ca",
    };
    const suggest = (top && ACT_TODO[top.act]) || (title ? `Theo dõi tiếp: ${title}` : "Theo dõi tiếp ca");

    document.getElementById("pvNext")?.remove();
    const s = document.createElement("div");
    s.id = "pvNext";
    s.className = "pv-next";
    s.setAttribute("role", "dialog");
    s.setAttribute("aria-label", "Bước tiếp theo");
    s.innerHTML = `<div class="pv-next-scrim" data-x></div>
      <div class="pv-next-card">
        <div class="pv-next-grip" aria-hidden="true"></div>
        <p class="pv-next-done">✓ Đã xong${title ? `: <b>${e(title)}</b>` : ""}</p>
        <p class="pv-next-case">Tiếp theo cho ca <b class="mono">${e(c.case_number || "")}</b>${pets ? ` · ${e(pets)}` : ""}</p>
        ${top ? `<div class="pv-next-step is-${e(top.cls)}"><span>${e(top.text)}</span><button type="button" class="primary small" data-go>${e(top.btn)}</button></div>`
              : `<p class="pv-next-none small muted">Ca này chưa có việc gấp. Tạo việc tiếp theo để không quên theo dõi.</p>`}
        <form class="pv-next-form" autocomplete="off">
          <label class="small muted" for="pvNextTitle">Tạo việc tiếp theo</label>
          <input id="pvNextTitle" name="title" maxlength="200" value="${e(suggest)}" />
          <div class="pv-next-due" role="group" aria-label="Hạn">
            <button type="button" class="secondary small" data-due="1">Mai</button>
            <button type="button" class="secondary small" data-due="3">3 ngày</button>
            <button type="button" class="secondary small" data-due="7">1 tuần</button>
          </div>
        </form>
        <div class="pv-next-foot">
          <button type="button" class="ghost small" data-off>Tắt nhắc</button>
          <button type="button" class="secondary small" data-x>Để sau</button>
        </div>
      </div>`;
    document.body.appendChild(s);
    requestAnimationFrame(() => s.classList.add("is-open"));

    s.querySelectorAll("[data-x]").forEach((b) => b.addEventListener("click", close));
    s.querySelector("[data-off]").addEventListener("click", () => {
      try { localStorage.setItem(OFF_KEY, "1"); } catch {}
      close();
      toast("Đã tắt nhắc bước tiếp theo trên máy này");
    });
    const go = s.querySelector("[data-go]");
    if (go) go.addEventListener("click", () => goStep(c.id, top.text).catch(showError));
    s.querySelector("form").addEventListener("submit", (ev) => ev.preventDefault());
    s.querySelectorAll("[data-due]").forEach((b) => b.addEventListener("click", async () => {
      const t = s.querySelector("#pvNextTitle").value.trim();
      if (!t) { s.querySelector("#pvNextTitle").focus(); return; }
      s.querySelectorAll("[data-due]").forEach((x) => (x.disabled = true));
      try {
        await post("/api/todos", { title: t, case_id: c.id, due_date: addDays(Number(b.dataset.due)) });
        close();
        toast(`Đã tạo việc, hạn ${b.textContent.toLowerCase()}`);
        document.dispatchEvent(new CustomEvent("pv:todos-changed"));
        if (typeof refreshTodosEverywhere === "function") refreshTodosEverywhere();
      } catch (err) {
        s.querySelectorAll("[data-due]").forEach((x) => (x.disabled = false));
        toast(err.message || "Không tạo được việc");
      }
    }));
    document.addEventListener("keydown", function esc(ev) {
      if (ev.key === "Escape") { close(); document.removeEventListener("keydown", esc); }
    });
  }

  window.pvAfterDone = pvAfterDone;
})();
