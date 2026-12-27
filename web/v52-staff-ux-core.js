/* Petvisa CRM · logic thuần đợt UX nhân viên 2 (ca đứng, trường thiếu, Hôm nay theo vai trò). */
(function (root) {
  "use strict";

  const STAGE_ORDER = ["lead", "consult_quote", "deposit", "documents", "operation", "flight", "complete"];
  const SILENT_DAYS = 7;
  const STUCK_LIMIT = 5;

  function isBlank(v) {
    if (v == null) return true;
    if (typeof v === "number") return !Number.isFinite(v);
    return String(v).trim() === "";
  }
  function isForwardStage(from, to) {
    const a = STAGE_ORDER.indexOf(String(from || ""));
    const b = STAGE_ORDER.indexOf(String(to || ""));
    return a >= 0 && b >= 0 && b > a;
  }
  function travelModeBlank(mode) {
    const m = String(mode || "").trim().toLowerCase();
    return !m || m === "tbd";
  }
  function missingFieldsForStage(toStage, cs, pets) {
    const to = String(toStage || "");
    const needTravel = ["deposit", "documents", "operation", "flight"].indexOf(to) >= 0;
    const needChip = ["documents", "operation", "flight"].indexOf(to) >= 0;
    const out = [];
    if (!needTravel && !needChip) return out;
    const row = cs || {};
    if (needTravel) {
      if (isBlank(row.travel_date)) out.push({ key: "travel_date", label: "Ngày bay", scope: "case" });
      if (isBlank(row.origin_airport)) out.push({ key: "origin_airport", label: "Sân bay đi", scope: "case" });
      if (isBlank(row.destination_airport)) out.push({ key: "destination_airport", label: "Sân bay đến", scope: "case" });
      if (travelModeBlank(row.pet_travel_mode)) out.push({ key: "pet_travel_mode", label: "Cách bay", scope: "case" });
    }
    if (needChip || to === "deposit") {
      (pets || []).forEach((p) => {
        const name = String((p && p.name) || "bé").trim() || "bé";
        if (isBlank(p && p.microchip_number)) out.push({ key: "microchip_number", label: "Số chip · " + name, scope: "pet", pet_id: p.id, pet_name: name });
        if (isBlank(p && p.weight_kg)) out.push({ key: "weight_kg", label: "Cân nặng · " + name, scope: "pet", pet_id: p.id, pet_name: name });
      });
    }
    return out;
  }
  function daysBetweenIso(later, earlier) {
    const a = Date.parse(String(later).slice(0, 10) + "T00:00:00Z");
    const b = Date.parse(String(earlier).slice(0, 10) + "T00:00:00Z");
    if (Number.isNaN(a) || Number.isNaN(b)) return 0;
    return Math.round((a - b) / 86400000);
  }
  function stuckReasons(input) {
    const out = [];
    if (!input.has_open_todo && !input.has_upcoming_milestone) {
      out.push({ code: "no_next", label: "Chưa có bước tiếp theo", silent_days: 0 });
    }
    const silent = input.last_touch_day ? daysBetweenIso(input.today, input.last_touch_day) : SILENT_DAYS + 1;
    if (silent > SILENT_DAYS) out.push({ code: "silent", label: "Im lặng " + silent + " ngày", silent_days: silent });
    return out;
  }
  function pickDefaultStaff(users, role) {
    const list = (users || []).filter((u) => (u.base_role || u.role) === role);
    return list.length === 1 ? list[0].id : null;
  }
  function handoverNeeded(toStage, cs) {
    if (String(toStage) !== "deposit") return false;
    return isBlank(cs && cs.owner_document_id) || isBlank(cs && cs.owner_operation_id);
  }
  function todayLayout(role) {
    if (role === "document_staff") return { role: role, prominent: ["docs_queue", "docs_deadlines", "due", "stuck", "overdue"] };
    if (role === "operation") return { role: role, prominent: ["ops_flights", "due", "stuck", "overdue"] };
    return { role: role || "sales", prominent: ["due", "overdue", "stuck", "leads", "pipeline"] };
  }
  /* Hôm nay xếp theo mức gấp: thứ tự các khối của màn Hôm nay theo vai trò.
     "now" = Cần làm ngay (khách mới chờ nhận, quá hạn, đến hạn hôm nay);
     "agenda" và "overview" (giai đoạn + chỉ số) là khối gập ở cuối. */
  function todayOrder(role) {
    if (role === "document_staff") return ["docs_queue", "docs_deadlines", "now", "stuck", "agenda", "overview"];
    if (role === "operation") return ["ops_flights", "now", "stuck", "agenda", "overview"];
    /* v1.97: Admin giao ca, nên ca / khách chưa có người phụ trách là khối riêng "Chờ giao" ở đầu */
    if (role === "admin") return ["assign", "now", "stuck", "agenda", "overview"];
    return ["now", "stuck", "agenda", "overview"];
  }
  /* Vận hành đã có khối "Chuyến bay 14 ngày tới" nên lịch sắp tới bỏ chuyến bay, khỏi hiện 2 lần. */
  function agendaSkipsFlights(role) {
    return role === "operation";
  }
  /* Số việc trong khối Cần làm ngay. */
  function nowCount(data) {
    const d = data || {};
    return (d.leads || []).length + (d.overdue || []).length + (d.due_today || []).length;
  }
  /* v1.95: trang ca mở tab theo giai đoạn của ca; ca có phản ánh đang mở hoặc mốc trễ thì mở tab đó trước.
     avail = các tab đang có trên trang (không có thì coi như đủ). */
  const STAGE_TAB = { lead: "money", consult_quote: "money", deposit: "docs", documents: "docs", operation: "flight", flight: "flight", complete: "ms" };
  function caseDefaultTab(input) {
    const x = input || {};
    const avail = Array.isArray(x.avail) && x.avail.length ? x.avail : null;
    const ok = (k) => !avail || avail.indexOf(k) >= 0;
    if (Number(x.open_tickets || 0) > 0 && ok("tickets")) return "tickets";
    if (Number(x.late_milestones || 0) > 0 && ok("ms")) return "ms";
    const want = STAGE_TAB[String(x.stage || "")] || "docs";
    if (ok(want)) return want;
    if (ok("docs")) return "docs";
    return avail ? avail[0] : "docs";
  }
  function collapseList(list, limit, expanded) {
    const rows = list || [];
    const cap = Number(limit) > 0 ? Number(limit) : 0;
    if (!cap || expanded || rows.length <= cap) return { shown: rows, hidden: 0, canToggle: Boolean(cap && rows.length > cap) };
    return { shown: rows.slice(0, cap), hidden: rows.length - cap, canToggle: true };
  }
  function caseIsUnassigned(c) {
    if (!c) return false;
    return isBlank(c.primary_owner_id) && isBlank(c.owner_sales_id) && isBlank(c.owner_document_id) && isBlank(c.owner_operation_id);
  }
  function followUpDue(kind, custom, today) {
    const k = String(kind || "");
    if (k === "custom") {
      const d = String(custom || "").slice(0, 10);
      return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null;
    }
    const n = Number(k);
    if (!Number.isFinite(n) || n < 0) return null;
    const t = Date.parse(String(today).slice(0, 10) + "T00:00:00Z") + n * 86400e3;
    return new Date(t).toISOString().slice(0, 10);
  }

  const api = {
    STAGE_ORDER, SILENT_DAYS, STUCK_LIMIT,
    isBlank, isForwardStage, missingFieldsForStage, stuckReasons, pickDefaultStaff,
    handoverNeeded, todayLayout, todayOrder, agendaSkipsFlights, nowCount, caseDefaultTab, collapseList, caseIsUnassigned, followUpDue, daysBetweenIso,
  };
  root.PvStaffUx2 = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : typeof globalThis !== "undefined" ? globalThis : this);
