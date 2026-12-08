import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { vnDate } from "./dates";
import type { CompanyProfile } from "./settings";

const ORANGE = rgb(0.76, 0.255, 0.047);
const HEADING = rgb(0.478, 0.243, 0.071);
const INK = rgb(0.17, 0.11, 0.07);
const MUTED = rgb(0.54, 0.435, 0.353);
const SOFT = rgb(0.992, 0.906, 0.839);
const LINE = rgb(0.9, 0.82, 0.74);

let fontBytes: { regular: ArrayBuffer; bold: ArrayBuffer } | null = null;

async function loadFonts(env: Env): Promise<{ regular: ArrayBuffer; bold: ArrayBuffer }> {
  if (fontBytes) return fontBytes;
  const get = async (name: string) => {
    if (!env.ASSETS) throw new Error("Thiếu binding ASSETS để đọc font");
    const res = await env.ASSETS.fetch(new Request(`https://assets.local/fonts/${name}`));
    if (!res.ok) throw new Error(`Không tải được font ${name} (${res.status})`);
    return res.arrayBuffer();
  };
  fontBytes = { regular: await get("BeVietnamPro-Regular.ttf"), bold: await get("BeVietnamPro-Bold.ttf") };
  return fontBytes;
}

export function fmtMoney(n: number | null | undefined, cur = "VND"): string {
  if (n == null || !Number.isFinite(Number(n))) return "—";
  if (cur === "VND") return `${new Intl.NumberFormat("vi-VN").format(Math.round(Number(n)))} đ`;
  return `${new Intl.NumberFormat("vi-VN", { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(Number(n))} ${cur}`;
}

type Opts = { size?: number; bold?: boolean; color?: ReturnType<typeof rgb>; x?: number; width?: number; align?: "left" | "right" | "center"; gap?: number };

class Writer {
  doc: PDFDocument;
  regular: PDFFont;
  bold: PDFFont;
  page!: PDFPage;
  y = 0;
  readonly w = 595.28;
  readonly h = 841.89;
  readonly m = 48;
  footer: string;
  pages: PDFPage[] = [];
  constructor(doc: PDFDocument, regular: PDFFont, bold: PDFFont, footer: string) {
    this.doc = doc;
    this.regular = regular;
    this.bold = bold;
    this.footer = footer;
    this.newPage();
  }
  newPage() {
    this.page = this.doc.addPage([this.w, this.h]);
    this.pages.push(this.page);
    this.y = this.h - this.m;
  }
  ensure(height: number) {
    if (this.y - height < this.m + 30) this.newPage();
  }
  wrap(text: string, width: number, font: PDFFont, size: number): string[] {
    const out: string[] = [];
    for (const para of String(text ?? "").replace(/\r/g, "").split("\n")) {
      if (!para.trim()) { out.push(""); continue; }
      const words = para.split(/(\s+)/);
      let line = "";
      for (const word of words) {
        const test = line + word;
        if (font.widthOfTextAtSize(test.trimEnd(), size) <= width || !line.trim()) {
          line = test;
          // từ quá dài: cắt theo ký tự
          while (font.widthOfTextAtSize(line.trimEnd(), size) > width && line.length > 1) {
            let cut = line.length - 1;
            while (cut > 1 && font.widthOfTextAtSize(line.slice(0, cut), size) > width) cut--;
            out.push(line.slice(0, cut));
            line = line.slice(cut);
          }
        } else {
          out.push(line.trimEnd());
          line = word.trimStart();
        }
      }
      out.push(line.trimEnd());
    }
    return out;
  }
  text(str: string, o: Opts = {}): number {
    const size = o.size ?? 10;
    const font = o.bold ? this.bold : this.regular;
    const x = o.x ?? this.m;
    const width = o.width ?? this.w - this.m - x;
    const lines = this.wrap(str, width, font, size);
    const lh = size * 1.45;
    for (const line of lines) {
      this.ensure(lh);
      let dx = x;
      const tw = font.widthOfTextAtSize(line, size);
      if (o.align === "right") dx = x + width - tw;
      if (o.align === "center") dx = x + (width - tw) / 2;
      this.page.drawText(line, { x: dx, y: this.y - size, size, font, color: o.color ?? INK });
      this.y -= lh;
    }
    this.y -= o.gap ?? 0;
    return lines.length * lh;
  }
  rule(color = LINE, thickness = 0.8) {
    this.ensure(8);
    this.page.drawLine({ start: { x: this.m, y: this.y }, end: { x: this.w - this.m, y: this.y }, thickness, color });
    this.y -= 8;
  }
  kv(rows: [string, string][], labelW = 120) {
    for (const [k, v] of rows) {
      if (!v) continue;
      const startY = this.y;
      const lines = this.wrap(v, this.w - 2 * this.m - labelW, this.regular, 10);
      this.ensure(lines.length * 14.5);
      const y0 = this.y;
      this.page.drawText(k, { x: this.m, y: y0 - 10, size: 9.5, font: this.bold, color: MUTED });
      this.text(v, { x: this.m + labelW, size: 10 });
      if (this.y === startY) this.y -= 14.5;
    }
  }
  finish() {
    const n = this.pages.length;
    this.pages.forEach((p, i) => {
      const label = `${this.footer} · Trang ${i + 1}/${n}`;
      const size = 8;
      p.drawLine({ start: { x: this.m, y: this.m - 6 }, end: { x: this.w - this.m, y: this.m - 6 }, thickness: 0.5, color: LINE });
      p.drawText(label, { x: this.w - this.m - this.regular.widthOfTextAtSize(label, size), y: this.m - 18, size, font: this.regular, color: MUTED });
    });
  }
}

async function newDoc(env: Env, title: string, footer: string) {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const f = await loadFonts(env);
  const regular = await doc.embedFont(f.regular, { subset: false });
  const bold = await doc.embedFont(f.bold, { subset: false });
  doc.setTitle(title);
  doc.setAuthor("Petvisa");
  doc.setCreator("Petvisa CRM");
  doc.setProducer("Petvisa CRM");
  return new Writer(doc, regular, bold, footer);
}

export type QuoteItem = { label: string; qty: number; unit_price: number; note?: string | null };

export type QuotePdfData = {
  company: CompanyProfile;
  quote_number: string;
  version: number;
  issue_date: string;
  valid_until: string | null;
  currency: string;
  fx_rate: number | null;
  items: QuoteItem[];
  subtotal: number;
  discount: number;
  total: number;
  total_vnd: number | null;
  notes: string | null;
  terms: string | null;
  customer_name: string;
  customer_phone: string | null;
  customer_email: string | null;
  pet_line: string;
  destination: string;
  travel_date: string | null;
  case_number: string;
};

/** PDF báo giá: chỉ dùng thương hiệu "Petvisa" (không in tên pháp lý). */
export async function renderQuotePdf(env: Env, q: QuotePdfData): Promise<Uint8Array> {
  const brand = q.company.brand || "Petvisa";
  const wr = await newDoc(env, `Báo giá ${q.quote_number}`, `${brand}${q.company.website ? " · " + q.company.website : ""} · Báo giá ${q.quote_number} v${q.version}`);
  const top = wr.y;
  wr.text(brand, { size: 26, bold: true, color: ORANGE });
  wr.text("Hồ sơ và vận chuyển thú cưng quốc tế", { size: 9.5, color: MUTED });
  const contact = [q.company.phone, q.company.email, q.company.website].filter(Boolean).join(" · ");
  if (contact) wr.text(contact, { size: 9, color: MUTED });
  const leftBottom = wr.y;
  wr.y = top;
  const rx = wr.w / 2 + 40;
  wr.text("BÁO GIÁ", { size: 18, bold: true, color: HEADING, x: rx, align: "right" });
  wr.text(`Số: ${q.quote_number} (phiên bản ${q.version})`, { size: 9.5, x: rx, align: "right" });
  wr.text(`Ngày: ${vnDate(q.issue_date)}`, { size: 9.5, x: rx, align: "right" });
  if (q.valid_until) wr.text(`Hiệu lực đến: ${vnDate(q.valid_until)}`, { size: 9.5, x: rx, align: "right", bold: true });
  wr.y = Math.min(leftBottom, wr.y) - 6;
  wr.rule(ORANGE, 1.6);
  wr.y -= 4;
  wr.kv([
    ["Kính gửi ba mẹ", q.customer_name],
    ["Liên hệ", [q.customer_phone, q.customer_email].filter(Boolean).join(" · ")],
    ["Bé", q.pet_line],
    ["Điểm đến", q.destination],
    ["Ngày bay dự kiến", q.travel_date ? vnDate(q.travel_date) : "Sẽ thống nhất"],
    ["Mã hồ sơ", q.case_number],
  ]);
  wr.y -= 10;
  // Bảng hạng mục
  const cols = [
    { t: "STT", w: 30, a: "center" as const },
    { t: "Hạng mục", w: 245, a: "left" as const },
    { t: "SL", w: 35, a: "center" as const },
    { t: "Đơn giá", w: 94, a: "right" as const },
    { t: "Thành tiền", w: 95, a: "right" as const },
  ];
  const drawRow = (cells: string[], bold = false, fill = false) => {
    const pad = 5;
    const wrapped = cells.map((c, i) => wr.wrap(c, cols[i].w - 2 * pad, bold ? wr.bold : wr.regular, 9.5));
    const hgt = Math.max(...wrapped.map((l) => l.length)) * 13.5 + 2 * pad - 2;
    wr.ensure(hgt);
    if (fill) wr.page.drawRectangle({ x: wr.m, y: wr.y - hgt, width: wr.w - 2 * wr.m, height: hgt, color: SOFT });
    let x = wr.m;
    wrapped.forEach((lines, i) => {
      lines.forEach((line, li) => {
        const font = bold ? wr.bold : wr.regular;
        const tw = font.widthOfTextAtSize(line, 9.5);
        const cw = cols[i].w - 2 * pad;
        const dx = cols[i].a === "right" ? x + pad + cw - tw : cols[i].a === "center" ? x + pad + (cw - tw) / 2 : x + pad;
        wr.page.drawText(line, { x: dx, y: wr.y - pad - 9.5 - li * 13.5, size: 9.5, font, color: INK });
      });
      x += cols[i].w;
    });
    wr.y -= hgt;
    wr.page.drawLine({ start: { x: wr.m, y: wr.y }, end: { x: wr.w - wr.m, y: wr.y }, thickness: 0.5, color: LINE });
  };
  drawRow(cols.map((c) => c.t), true, true);
  q.items.forEach((it, i) => {
    const label = it.note ? `${it.label}\n${it.note}` : it.label;
    drawRow([String(i + 1), label, String(it.qty), fmtMoney(it.unit_price, q.currency), fmtMoney(it.qty * it.unit_price, q.currency)]);
  });
  wr.y -= 8;
  const tx = wr.w / 2;
  const totalRow = (k: string, v: string, bold = false) => {
    wr.ensure(16);
    const y0 = wr.y;
    wr.text(k, { x: tx, width: 140, size: bold ? 11 : 10, bold, color: bold ? HEADING : MUTED });
    wr.y = y0;
    wr.text(v, { x: tx + 140, width: wr.w - wr.m - tx - 140, size: bold ? 11 : 10, bold, align: "right" });
  };
  totalRow("Tạm tính", fmtMoney(q.subtotal, q.currency));
  if (q.discount) totalRow("Giảm trừ", `- ${fmtMoney(q.discount, q.currency)}`);
  totalRow("Tổng cộng", fmtMoney(q.total, q.currency), true);
  if (q.currency !== "VND" && q.total_vnd != null) {
    totalRow("Quy đổi VND", fmtMoney(q.total_vnd, "VND"));
    wr.text(`Tỷ giá 1 ${q.currency} = ${new Intl.NumberFormat("vi-VN").format(Number(q.fx_rate))} đ, áp dụng ngày ${vnDate(q.issue_date)}`, { x: tx, size: 8.5, color: MUTED, align: "right" });
  }
  wr.y -= 12;
  if (q.notes) {
    wr.text("Ghi chú", { bold: true, size: 10.5, color: HEADING, gap: 2 });
    wr.text(q.notes, { size: 9.5, gap: 8 });
  }
  if (q.terms) {
    wr.text("Điều khoản", { bold: true, size: 10.5, color: HEADING, gap: 2 });
    wr.text(q.terms, { size: 9, color: MUTED, gap: 8 });
  }
  if (q.company.bank_info) {
    wr.text("Thông tin thanh toán", { bold: true, size: 10.5, color: HEADING, gap: 2 });
    wr.text(q.company.bank_info, { size: 9.5 });
  }
  wr.finish();
  return wr.doc.save();
}

/** PDF hợp đồng: tiêu đề pháp lý dùng tên "Pet Visa" (company.legal_name). */
export async function renderContractPdf(env: Env, company: CompanyProfile, contractNumber: string, body: string): Promise<Uint8Array> {
  const legal = company.legal_name || "Pet Visa";
  const wr = await newDoc(env, `Hợp đồng ${contractNumber}`, `${company.brand || "Petvisa"} · Hợp đồng ${contractNumber}`);
  wr.text(legal.toUpperCase(), { size: 15, bold: true, color: HEADING });
  const legalLine = [company.address, company.tax_code ? `MST: ${company.tax_code}` : "", company.phone, company.email].filter(Boolean).join(" · ");
  if (legalLine) wr.text(legalLine, { size: 9, color: MUTED });
  wr.rule(ORANGE, 1.4);
  wr.y -= 6;
  const lines = body.replace(/\r/g, "").split("\n");
  for (const line of lines) {
    const t = line.trimEnd();
    if (!t.trim()) { wr.y -= 6; continue; }
    // Dòng ký tên "ĐẠI DIỆN BÊN A ... ĐẠI DIỆN BÊN B": chia 2 cột, chừa chỗ ký.
    const sig = t.trim().match(/^(ĐẠI DIỆN BÊN A)\s{2,}(ĐẠI DIỆN BÊN B)$/);
    if (sig) {
      const colW = (wr.w - 2 * wr.m) / 2;
      wr.y -= 10;
      wr.ensure(90);
      const y0 = wr.y;
      wr.text(sig[1], { size: 10, bold: true, x: wr.m, width: colW, align: "center" });
      wr.y = y0;
      wr.text(sig[2], { size: 10, bold: true, x: wr.m + colW, width: colW, align: "center" });
      wr.text("(Ký, ghi rõ họ tên)", { size: 8.5, color: MUTED, x: wr.m, width: colW, align: "center" });
      wr.y += 8.5 * 1.45;
      wr.text("(Ký, ghi rõ họ tên)", { size: 8.5, color: MUTED, x: wr.m + colW, width: colW, align: "center" });
      wr.y -= 60;
      continue;
    }
    const isTitle = t === t.toUpperCase() && /[A-ZÀ-Ỹ]/.test(t) && t.length < 80;
    const isArticle = /^Điều\s+\d+/.test(t.trim());
    if (isTitle && wr.y > wr.h - 140) {
      wr.text(t.trim(), { size: 13, bold: true, color: HEADING, align: "center", width: wr.w - 2 * wr.m, gap: 4 });
    } else if (isArticle) {
      wr.y -= 2;
      wr.text(t.trim(), { size: 10.5, bold: true, color: HEADING, gap: 1 });
    } else if (isTitle) {
      wr.text(t, { size: 10, bold: true });
    } else {
      wr.text(t, { size: 10 });
    }
  }
  wr.finish();
  return wr.doc.save();
}

/* ---------------------------------------------------------------- Đề nghị thanh toán / hoàn ứng */

const DIGITS = ["không", "một", "hai", "ba", "bốn", "năm", "sáu", "bảy", "tám", "chín"];

function readTriple(n: number, full: boolean): string {
  const h = Math.floor(n / 100);
  const t = Math.floor((n % 100) / 10);
  const u = n % 10;
  const out: string[] = [];
  if (full || h > 0) out.push(`${DIGITS[h]} trăm`);
  if (t > 1) {
    out.push(`${DIGITS[t]} mươi`);
    if (u === 1) out.push("mốt");
    else if (u === 5) out.push("lăm");
    else if (u === 4) out.push("tư");
    else if (u > 0) out.push(DIGITS[u]);
  } else if (t === 1) {
    out.push("mười");
    if (u === 5) out.push("lăm");
    else if (u > 0) out.push(DIGITS[u]);
  } else if (u > 0) {
    if (full || h > 0) out.push("lẻ");
    out.push(DIGITS[u]);
  }
  return out.join(" ");
}

/** Đọc số tiền VND thành chữ (đến hàng nghìn tỷ). */
export function vndInWords(amount: number): string {
  let n = Math.round(Math.abs(amount));
  if (n === 0) return "Không đồng";
  const units = ["", " nghìn", " triệu", " tỷ", " nghìn tỷ"];
  const groups: number[] = [];
  while (n > 0) { groups.push(n % 1000); n = Math.floor(n / 1000); }
  const parts: string[] = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i];
    if (g === 0) continue;
    parts.push(readTriple(g, i < groups.length - 1) + units[i]);
  }
  const s = parts.join(" ").replace(/\s+/g, " ").trim();
  return `${s.charAt(0).toUpperCase()}${s.slice(1)} đồng`;
}

export type PaymentRequestPdf = {
  company: CompanyProfile;
  request_number: string;
  kind: "payment" | "reimbursement";
  status_label: string;
  requested_at: string;
  requester: string;
  payee_name: string | null;
  payee_bank: string | null;
  title: string | null;
  notes: string | null;
  approved: string | null;
  paid: string | null;
  items: { case_number: string; category: string; description: string; vendor: string; original: string; amount_vnd: number; cost_date: string }[];
  total_vnd: number;
};

export async function renderPaymentRequestPdf(env: Env, r: PaymentRequestPdf): Promise<Uint8Array> {
  const brand = r.company.brand || "Petvisa";
  const title = r.kind === "reimbursement" ? "ĐỀ NGHỊ HOÀN ỨNG" : "ĐỀ NGHỊ THANH TOÁN";
  const wr = await newDoc(env, `${title} ${r.request_number}`, `${brand} · ${r.request_number} · Tài liệu nội bộ`);
  const top = wr.y;
  wr.text(brand, { size: 20, bold: true, color: ORANGE });
  wr.text("Tài liệu nội bộ", { size: 9, color: MUTED });
  const lb = wr.y;
  wr.y = top;
  const rx = wr.w / 2;
  wr.text(title, { size: 15, bold: true, color: HEADING, x: rx, align: "right" });
  wr.text(`Số: ${r.request_number}`, { size: 9.5, x: rx, align: "right" });
  wr.text(`Ngày lập: ${vnDate(r.requested_at)}`, { size: 9.5, x: rx, align: "right" });
  wr.text(`Trạng thái: ${r.status_label}`, { size: 9.5, x: rx, align: "right", bold: true });
  wr.y = Math.min(lb, wr.y) - 6;
  wr.rule(ORANGE, 1.4);
  wr.y -= 4;
  wr.kv([
    ["Người đề nghị", r.requester],
    ["Nội dung", r.title || (r.kind === "reimbursement" ? "Hoàn ứng chi phí hồ sơ" : "Thanh toán chi phí hồ sơ")],
    ["Người nhận tiền", r.payee_name || ""],
    ["Tài khoản nhận", r.payee_bank || ""],
    ["Ghi chú", r.notes || ""],
  ], 110);
  wr.y -= 8;
  const cols = [
    { t: "STT", w: 26, a: "center" as const },
    { t: "Hồ sơ", w: 78, a: "left" as const },
    { t: "Hạng mục / nhà cung cấp", w: 175, a: "left" as const },
    { t: "Ngày", w: 66, a: "center" as const },
    { t: "Số tiền gốc", w: 78, a: "right" as const },
    { t: "Quy ra VND", w: 76, a: "right" as const },
  ];
  const size = 8.8;
  const drawRow = (cells: string[], bold = false, fill = false) => {
    const pad = 4;
    const font = bold ? wr.bold : wr.regular;
    const wrapped = cells.map((c, i) => wr.wrap(c, cols[i].w - 2 * pad, font, size));
    const hgt = Math.max(...wrapped.map((l) => l.length)) * 12.5 + 2 * pad - 1;
    wr.ensure(hgt);
    if (fill) wr.page.drawRectangle({ x: wr.m, y: wr.y - hgt, width: wr.w - 2 * wr.m, height: hgt, color: SOFT });
    let x = wr.m;
    wrapped.forEach((lines, i) => {
      lines.forEach((line, li) => {
        const tw = font.widthOfTextAtSize(line, size);
        const cw = cols[i].w - 2 * pad;
        const dx = cols[i].a === "right" ? x + pad + cw - tw : cols[i].a === "center" ? x + pad + (cw - tw) / 2 : x + pad;
        wr.page.drawText(line, { x: dx, y: wr.y - pad - size - li * 12.5, size, font, color: INK });
      });
      x += cols[i].w;
    });
    wr.y -= hgt;
    wr.page.drawLine({ start: { x: wr.m, y: wr.y }, end: { x: wr.w - wr.m, y: wr.y }, thickness: 0.5, color: LINE });
  };
  drawRow(cols.map((c) => c.t), true, true);
  r.items.forEach((it, i) => {
    const desc = [it.category, it.description, it.vendor ? `NCC: ${it.vendor}` : ""].filter(Boolean).join("\n");
    drawRow([String(i + 1), it.case_number, desc, vnDate(it.cost_date), it.original, fmtMoney(it.amount_vnd, "VND")]);
  });
  drawRow(["", "", "Tổng cộng", "", "", fmtMoney(r.total_vnd, "VND")], true, true);
  wr.y -= 8;
  wr.text(`Bằng chữ: ${vndInWords(r.total_vnd)}.`, { size: 9.5, bold: true });
  if (r.approved) wr.text(r.approved, { size: 9, color: MUTED });
  if (r.paid) wr.text(r.paid, { size: 9, color: MUTED });
  wr.y -= 16;
  wr.ensure(100);
  const colW = (wr.w - 2 * wr.m) / 3;
  const y0 = wr.y;
  ["NGƯỜI ĐỀ NGHỊ", "KẾ TOÁN", "GIÁM ĐỐC"].forEach((label, i) => {
    wr.y = y0;
    wr.text(label, { size: 9.5, bold: true, x: wr.m + i * colW, width: colW, align: "center" });
    wr.text("(Ký, ghi rõ họ tên)", { size: 8, color: MUTED, x: wr.m + i * colW, width: colW, align: "center" });
  });
  wr.y -= 60;
  wr.finish();
  return wr.doc.save();
}
