/** Tiện ích ngày (YYYY-MM-DD, tính theo lịch, không theo múi giờ). */
const DAY = 86400e3;

export function isDate(v: unknown): v is string {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v);
}

export function d10(v: unknown): string | null {
  return isDate(v) ? v.slice(0, 10) : null;
}

function toUtc(d: string): number {
  const [y, m, day] = d.slice(0, 10).split("-").map(Number);
  return Date.UTC(y, m - 1, day);
}

function fromUtc(t: number): string {
  return new Date(t).toISOString().slice(0, 10);
}

export function addDays(d: string, n: number): string {
  return fromUtc(toUtc(d) + n * DAY);
}

/** Cộng tháng lịch; ngày không tồn tại thì lấy ngày cuối tháng (31/01 + 1 tháng = 28 hoặc 29/02). */
export function addMonths(d: string, n: number): string {
  const [y, m, day] = d.slice(0, 10).split("-").map(Number);
  const target = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, last));
  return fromUtc(target.getTime());
}

/** Số ngày từ a đến b (b - a). */
export function diffDays(a: string, b: string): number {
  return Math.round((toUtc(b) - toUtc(a)) / DAY);
}

export function maxDate(...ds: (string | null | undefined)[]): string | null {
  const v = ds.filter(isDate).map((x) => x.slice(0, 10)).sort();
  return v.length ? v[v.length - 1] : null;
}

/** dd/mm/yyyy cho thông báo tiếng Việt. */
export function vnDate(d: string | null | undefined): string {
  if (!isDate(d)) return "—";
  const [y, m, day] = d.slice(0, 10).split("-");
  return `${day}/${m}/${y}`;
}

/** Ngày (YYYY-MM-DD) theo giờ Việt Nam của một timestamp ISO; chuỗi chỉ có ngày giữ nguyên. */
export function vnDay(ts: string | null | undefined): string | null {
  if (!ts) return null;
  const v = String(ts);
  if (v.length <= 10) return isDate(v) ? v : null;
  const t = Date.parse(v);
  if (Number.isNaN(t)) return v.slice(0, 10);
  return new Date(t + 7 * 3600_000).toISOString().slice(0, 10);
}
