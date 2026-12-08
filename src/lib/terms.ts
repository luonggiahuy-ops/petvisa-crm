import { DEFAULT_FORBIDDEN, getSetting } from "./settings";
import { badRequest } from "./tracking";

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Tìm từ / cụm từ cấm (không phân biệt hoa thường, theo ranh giới chữ). */
export function findForbidden(texts: (string | null | undefined)[], terms: string[]): string[] {
  const hay = texts.filter(Boolean).map((t) => String(t).normalize("NFC")).join("\n");
  const hits: string[] = [];
  for (const raw of terms) {
    const term = String(raw || "").trim().normalize("NFC");
    if (!term) continue;
    const re = new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(term)}(?=$|[^\\p{L}\\p{N}])`, "iu");
    if (re.test(hay)) hits.push(term);
  }
  return hits;
}

export async function loadForbidden(db: D1Database): Promise<string[]> {
  const list = await getSetting<string[]>(db, "forbidden_terms", DEFAULT_FORBIDDEN);
  const set = new Set([...DEFAULT_FORBIDDEN, ...(Array.isArray(list) ? list : [])].map((x) => String(x).trim()).filter(Boolean));
  return [...set];
}

/** Ném lỗi 400 nếu nội dung có từ cấm. */
export async function assertNoForbidden(db: D1Database, texts: (string | null | undefined)[], where = "Nội dung"): Promise<void> {
  const hits = findForbidden(texts, await loadForbidden(db));
  if (hits.length) {
    throw badRequest(`${where} có từ không được dùng: ${hits.map((h) => `"${h}"`).join(", ")}. Vui lòng diễn đạt lại.`);
  }
}
