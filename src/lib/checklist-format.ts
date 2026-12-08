export const TRAVEL_MODES = ["petc", "avih", "cargo"] as const;
export const TRAVEL_MODE_LABELS: Record<(typeof TRAVEL_MODES)[number], string> = {
  petc: "PETC",
  avih: "AVIH",
  cargo: "Cargo",
};

export function formatDateVN(iso: string | null | undefined): string {
  if (!iso) return "";
  const [y, m, d] = String(iso).slice(0, 10).split("-");
  if (!y || !m || !d) return String(iso);
  return `${d}/${m}/${y}`;
}

export type RequestItem = {
  label: string;
  guidance?: string | null;
  due_date?: string | null;
  due_days_before_flight?: number | null;
};

/** Soạn nội dung "Xin hồ sơ" gửi ba mẹ (chỉ sao chép / mở Zalo, không tự gửi). */
export function formatRequestMessage(opts: {
  customer_name: string;
  pet_name: string;
  destination_name: string;
  items: RequestItem[];
}): string {
  const rawName = String(opts.customer_name || "").trim();
  const greeting = !rawName
    ? "Kính gửi ba mẹ,"
    : /^ba mẹ(\s|$)/i.test(rawName)
      ? `Kính gửi ${rawName},`
      : `Kính gửi ba mẹ ${rawName},`;
  const pet = opts.pet_name || "bé";
  const dest = opts.destination_name || "nước đến";
  if (!opts.items.length) {
    return [
      greeting,
      "",
      `Hiện không còn giấy tờ nào ba mẹ cần gửi cho bé ${pet} đi ${dest}. Nếu đã gửi rồi mà chưa thấy trên hồ sơ, báo lại giúp Petvisa.`,
      "",
      "Trân trọng,",
      "Petvisa",
    ].join("\n");
  }
  const blocks = opts.items.map((it, i) => {
    const lines = [`${i + 1}. ${it.label}`];
    if (it.guidance) lines.push(`   ${it.guidance}`);
    if (it.due_date) lines.push(`   Mốc: trước ngày ${formatDateVN(it.due_date)}`);
    else if (it.due_days_before_flight != null && it.due_days_before_flight !== undefined) {
      lines.push(`   Mốc: ${it.due_days_before_flight} ngày trước bay`);
    }
    return lines.join("\n");
  });
  return [
    greeting,
    "",
    `Petvisa xin các giấy tờ còn thiếu cho bé ${pet} đi ${dest}:`,
    "",
    blocks.join("\n\n"),
    "",
    "Nếu đã gửi rồi, báo lại giúp mình.",
    "",
    "Trân trọng,",
    "Petvisa",
  ].join("\n");
}

export function parseTravelModes(value: unknown): string | null {
  if (value == null || value === "" || value === "all") return null;
  const arr = (Array.isArray(value) ? value : String(value).split(/[,\s]+/))
    .map((s) => String(s).trim().toLowerCase())
    .filter((s): s is (typeof TRAVEL_MODES)[number] => (TRAVEL_MODES as readonly string[]).includes(s));
  if (!arr.length) return null;
  return [...new Set(arr)].join(",");
}
