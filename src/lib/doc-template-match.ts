/** Điểm khớp template checklist. Không phụ thuộc D1. */

export const DOC_KINDS = ["export", "import", "domestic", "any"] as const;
export type DocKind = (typeof DOC_KINDS)[number];
export const DOC_KIND_LABELS: Record<DocKind, string> = {
  export: "Ca xuất",
  import: "Ca nhập",
  domestic: "Bay nội địa",
  any: "Mọi loại ca",
};
export const DOC_SPECIES = ["all", "dog", "cat", "other"] as const;

export function parseDocKind(v: unknown, fallback: DocKind = "export"): DocKind {
  const s = String(v || "").trim();
  return (DOC_KINDS as readonly string[]).includes(s) ? (s as DocKind) : fallback;
}

export function parseCaseKindExtended(v: unknown, fallback: "export" | "import" | "domestic" = "export"): "export" | "import" | "domestic" {
  const s = String(v || "").trim();
  if (s === "domestic" || s === "import" || s === "export") return s;
  return fallback;
}

export type MatchableTemplate = {
  id: string;
  case_kind: string;
  species: string;
  dest_any: number;
  sort_order: number;
  destinations?: { id: string }[];
};

export type MatchContext = {
  destination_template_id: string | null;
  case_kind: string | null;
  species?: string | null;
};

/**
 * Điểm khớp: điểm đến cụ thể +100, mọi điểm đến +10;
 * loại ca đúng +20, mọi loại +2; loài đúng +5, mọi loài +1.
 * Không khớp điều kiện bắt buộc thì loại.
 * Điểm cao hơn thắng; hòa thì sort_order nhỏ hơn, rồi id.
 */
export function scoreTemplate(t: MatchableTemplate, ctx: MatchContext): number | null {
  const destId = String(ctx.destination_template_id || "");
  const destIds = (t.destinations || []).map((d) => d.id);
  const destOk = Number(t.dest_any) === 1 || (destId && destIds.includes(destId));
  if (!destOk) return null;
  const kind = parseCaseKindExtended(ctx.case_kind);
  const kindOk = t.case_kind === "any" || t.case_kind === kind;
  if (!kindOk) return null;
  const sp = String(ctx.species || "all");
  if (t.species !== "all" && sp !== "all" && t.species !== sp) return null;

  let score = 0;
  score += Number(t.dest_any) === 1 ? 10 : 100;
  score += t.case_kind === "any" ? 2 : 20;
  score += t.species === "all" ? 1 : 5;
  return score;
}

export function pickBestTemplate<T extends MatchableTemplate>(templates: T[], ctx: MatchContext): { template: T; score: number } | null {
  const kind = parseCaseKindExtended(ctx.case_kind);
  const tryCtx: MatchContext[] = [ctx];
  if (kind === "domestic") tryCtx.push({ ...ctx, case_kind: "export" });
  let best: { template: T; score: number } | null = null;
  for (const c of tryCtx) {
    for (const t of templates) {
      const s = scoreTemplate(t, c);
      if (s == null) continue;
      if (!best || s > best.score || (s === best.score && (t.sort_order < best.template.sort_order || (t.sort_order === best.template.sort_order && t.id < best.template.id)))) {
        best = { template: t, score: s };
      }
    }
    if (best) return best;
  }
  return null;
}

export function modeMatches(travelModes: unknown, caseMode: string | null | undefined): boolean {
  const raw = String(travelModes || "").trim();
  if (!raw) return true;
  const mode = String(caseMode || "").trim().toLowerCase();
  if (!mode || mode === "tbd") return true;
  return raw.split(",").map((s) => s.trim()).includes(mode);
}
