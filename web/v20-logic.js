/* Petvisa CRM v1.21 Đợt 4: hàm thuần cho accordion chi tiết ca và bấm ô ngày trên lịch. */
(function (root) {
  const KEYS = ["info", "money", "docs", "ms", "notes"];
  const TITLES = {
    info: "Thông tin đơn",
    money: "Báo giá và thanh toán",
    docs: "Giấy tờ",
    ms: "Mốc thời gian",
    notes: "Ghi chú và khác",
  };
  const STORE = "petvisa-case-acc-v1";

  const MONEY_H = /^(Báo giá và thanh toán|Lịch sử báo giá|Báo giá và hợp đồng|Thu chi của hồ sơ)/;
  const DOCS_H = /^(Checklist giấy tờ|Điều kiện nhập cảnh|Hồ sơ gốc đang ở đâu|Tệp và link hồ sơ|Tài liệu đã tải|Tài liệu OneDrive)/;
  const MS_H = /^Mốc thời gian/;
  const NOTES_H = /^(Chặng bay|Link tra cứu cho ba mẹ|Phản ánh|Khảo sát sau chuyến đi|Lịch sử giai đoạn|Hộ chiếu ba mẹ)/;

  function headingBucket(text) {
    const t = String(text || "").replace(/\s+/g, " ").trim();
    if (MONEY_H.test(t)) return "money";
    if (DOCS_H.test(t)) return "docs";
    if (MS_H.test(t)) return "ms";
    if (NOTES_H.test(t)) return "notes";
    return null;
  }

  function defaults(stage) {
    const open = { info: true, money: false, docs: false, ms: false, notes: false };
    const st = String(stage || "");
    if (st === "documents" || st === "operation" || st === "flight") open.docs = true;
    else open.money = true;
    return open;
  }

  function storageKey(userId) {
    return STORE + ":" + (userId || "anon");
  }

  function normalizeState(raw, fallback) {
    const base = fallback || defaults("");
    const out = {};
    KEYS.forEach((k) => {
      if (raw && typeof raw[k] === "boolean") out[k] = raw[k];
      else out[k] = base[k];
    });
    return out;
  }

  function isIsoDate(v) {
    return /^\d{4}-\d{2}-\d{2}$/.test(String(v || ""));
  }

  /** Click trên ô ngày mở form, trừ khi bấm vào sự kiện / link / nút sẵn có. */
  function isExistingEventClick(target) {
    if (!target || typeof target.closest !== "function") return false;
    return Boolean(target.closest(".ev, a, button, [data-case], [data-ticket]"));
  }

  root.PvAccLogic = {
    KEYS: KEYS,
    TITLES: TITLES,
    STORE: STORE,
    headingBucket: headingBucket,
    defaults: defaults,
    storageKey: storageKey,
    normalizeState: normalizeState,
    isIsoDate: isIsoDate,
    isExistingEventClick: isExistingEventClick,
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
