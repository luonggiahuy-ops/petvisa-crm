/* Petvisa CRM · logic thuần cho đợt UX nhân viên (gom nhóm, thu gọn, hạn theo dõi).
   Dùng trên trình duyệt và trong unit test Node. */
(function (root) {
  "use strict";

  function groupKey(it) {
    if (it && it.case_id) return "c:" + it.case_id;
    if (it && it.customer_id) return "u:" + it.customer_id;
    return "x:" + String((it && (it.kind || it.id)) || "") + ":" + String((it && it.id) || "");
  }

  function groupByCase(items) {
    const groups = [];
    const byKey = new Map();
    (items || []).forEach((it) => {
      const key = groupKey(it);
      if (!byKey.has(key)) {
        const g = { key, items: [] };
        byKey.set(key, g);
        groups.push(g);
      }
      byKey.get(key).items.push(it);
    });
    return groups;
  }

  function collapseGroups(groups, limit, expanded) {
    const list = groups || [];
    const cap = Number(limit) > 0 ? Number(limit) : 0;
    if (!cap || expanded || list.length <= cap) {
      return { shown: list, hidden: 0, canToggle: Boolean(cap && list.length > cap) };
    }
    return { shown: list.slice(0, cap), hidden: list.length - cap, canToggle: true };
  }

  function addDaysIso(day, n) {
    const t = Date.parse(String(day).slice(0, 10) + "T00:00:00Z") + Number(n) * 86400e3;
    return new Date(t).toISOString().slice(0, 10);
  }

  function followUpDue(kind, custom, today) {
    const k = String(kind || "none");
    if (k === "none" || k === "") return null;
    if (k === "custom") {
      const d = String(custom || "").slice(0, 10);
      return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null;
    }
    const n = Number(k);
    if (!Number.isFinite(n) || n < 0) return null;
    return addDaysIso(today, n);
  }

  function followUpTitle(channel, customerName) {
    const who = String(customerName || "ba mẹ").trim() || "ba mẹ";
    return channel === "call" ? `Theo dõi sau cuộc gọi · ${who}` : `Theo dõi sau Zalo · ${who}`;
  }

  function hashQuery(hash) {
    const raw = String(hash || "").replace(/^#/, "");
    const qi = raw.indexOf("?");
    const view = qi >= 0 ? raw.slice(0, qi) : raw;
    const params = new URLSearchParams(qi >= 0 ? raw.slice(qi + 1) : "");
    return { view, params };
  }

  function myworkRedirectHash() {
    return "#today?scope=me&from=work";
  }

  const api = {
    groupKey,
    groupByCase,
    collapseGroups,
    addDaysIso,
    followUpDue,
    followUpTitle,
    hashQuery,
    myworkRedirectHash,
    OVERDUE_LIMIT: 5,
  };
  root.PvStaffUx = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : typeof globalThis !== "undefined" ? globalThis : this);
