/** So sánh engine template mới với checklist cũ, cho mọi điểm đến / loại ca / loài. */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { modeMatches, pickBestTemplate, scoreTemplate, type MatchableTemplate } from "../src/lib/doc-template-match.ts";

let failed = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) console.log("PASS ", name);
  else {
    failed += 1;
    console.log("FAIL ", name, detail);
  }
}

type Tpl = MatchableTemplate & { name?: string; is_active?: number };

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const sqlite = new DatabaseSync(":memory:");
sqlite.exec("PRAGMA foreign_keys = OFF");
const files = readdirSync(join(root, "migrations")).filter((f) => f.endsWith(".sql")).sort();
for (const f of files) {
  const sql = readFileSync(join(root, "migrations", f), "utf8");
  try { sqlite.exec(sql); }
  catch (e) { throw new Error(`Migration ${f}: ${(e as Error).message}`); }
}

function loadTemplates(): Tpl[] {
  const rows = sqlite.prepare("SELECT id, name, case_kind, species, dest_any, is_active, sort_order FROM ck_templates WHERE is_active = 1").all() as Tpl[];
  const dests = sqlite.prepare("SELECT template_id, destination_template_id AS id FROM ck_template_destinations").all() as { template_id: string; id: string }[];
  const by: Record<string, { id: string }[]> = {};
  for (const d of dests) (by[d.template_id] ||= []).push({ id: d.id });
  for (const t of rows) t.destinations = by[t.id] || [];
  return rows;
}

function listNew(ctx: { destination_template_id: string; case_kind: string; species: string; travel_mode: string }) {
  const hit = pickBestTemplate(loadTemplates(), ctx);
  if (!hit) return { template_id: null as string | null, items: [] as { item_key: string; label: string; is_required: number; species: string }[] };
  const rows = sqlite.prepare(
    `SELECT item_key, label, is_required, species, travel_modes
     FROM ck_template_items
     WHERE template_id = ? AND is_active = 1 AND (species = 'all' OR species = ?)
     ORDER BY sort_order, item_key`,
  ).all(hit.template.id, ctx.species) as { item_key: string; label: string; is_required: number; species: string; travel_modes: string | null }[];
  return {
    template_id: hit.template.id,
    items: rows.filter((t) => modeMatches(t.travel_modes, ctx.travel_mode)).map(({ travel_modes: _t, ...r }) => r),
  };
}

function listLegacy(ctx: { destination_template_id: string; case_kind: string; species: string; travel_mode: string }) {
  const kind = ctx.case_kind === "domestic" ? "export" : ctx.case_kind;
  if (kind === "import") {
    const rows = sqlite.prepare(
      `SELECT item_key, label, is_required, 'all' AS species FROM import_checklist_items WHERE is_active = 1 ORDER BY sort_order, item_key`,
    ).all() as { item_key: string; label: string; is_required: number; species: string }[];
    return { source: "import", items: rows };
  }
  const rows = sqlite.prepare(
    `SELECT item_key, label, is_required, species, travel_modes
     FROM destination_checklist_items
     WHERE destination_template_id = ? AND is_active = 1 AND (species = 'all' OR species = ?)
     ORDER BY sort_order, item_key`,
  ).all(ctx.destination_template_id, ctx.species) as { item_key: string; label: string; is_required: number; species: string; travel_modes: string | null }[];
  return { source: ctx.destination_template_id, items: rows.filter((t) => modeMatches(t.travel_modes, ctx.travel_mode)).map(({ travel_modes: _t, ...r }) => r) };
}

const tpls = loadTemplates();
check("co template Ca xuat US/EU/CA va Ca nhap",
  tpls.some((t) => t.id === "dtpl_dst_us")
  && tpls.some((t) => t.id === "dtpl_dst_eu")
  && tpls.some((t) => t.id === "dtpl_dst_ca")
  && tpls.some((t) => t.id === "dtpl_import" && Number(t.dest_any) === 1));

const us = tpls.find((t) => t.id === "dtpl_dst_us")!;
const imp = tpls.find((t) => t.id === "dtpl_import")!;
const anyLike: Tpl = { ...imp, destinations: [], dest_any: 1, case_kind: "any", species: "all", sort_order: 99, id: "dtpl_fake_any" };
check("diem den cu the thang moi diem den", (scoreTemplate(us, { destination_template_id: "dst_us", case_kind: "export" }) ?? 0)
  > (scoreTemplate(anyLike, { destination_template_id: "dst_us", case_kind: "export" }) ?? 0));
check("loai ca cu the thang moi loai", (scoreTemplate(us, { destination_template_id: "dst_us", case_kind: "export" }) ?? 0)
  > (scoreTemplate({ ...us, case_kind: "any", id: "x" }, { destination_template_id: "dst_us", case_kind: "export" }) ?? 0));
check("template US khong khop Japan", scoreTemplate(us, { destination_template_id: "dst_jp", case_kind: "export" }) === null);

const dests = sqlite.prepare("SELECT id FROM destination_templates ORDER BY id").all() as { id: string }[];
const kinds = ["export", "import", "domestic"] as const;
const species = ["dog", "cat", "other"] as const;
const modes = ["tbd", "petc", "cargo"] as const;

let compared = 0;
let firstFail = failed;
for (const d of dests) {
  for (const kind of kinds) {
    for (const sp of species) {
      for (const mode of modes) {
        const ctx = { destination_template_id: d.id, case_kind: kind, species: sp, travel_mode: mode };
        const legacy = listLegacy(ctx);
        const neu = listNew(ctx);
        const a = legacy.items.map((i) => `${i.item_key}|${i.is_required}|${i.label}|${i.species}`).sort().join("\n");
        const b = neu.items.map((i) => `${i.item_key}|${i.is_required}|${i.label}|${i.species}`).sort().join("\n");
        if (a !== b) {
          check(`parity ${d.id} ${kind} ${sp} ${mode}`, false, `\n  legacy(${legacy.items.length}): ${a}\n  new(${neu.items.length}): ${b}`);
        }
        compared += 1;
      }
    }
  }
}
check(`so sanh ${compared} to hop dest/kind/species/mode`, failed === firstFail);

const usDog = listNew({ destination_template_id: "dst_us", case_kind: "export", species: "dog", travel_mode: "tbd" });
const usCat = listNew({ destination_template_id: "dst_us", case_kind: "export", species: "cat", travel_mode: "tbd" });
// v1.77 (migration 0041): chó đi Mỹ thêm 3 ảnh cho CDC (toàn thân, răng cửa, răng nanh) nên 9 + 3 = 12 mục.
const CDC_DOG_KEYS = ["pet_photo_body", "pet_teeth_incisor", "pet_teeth_canine"];
check("US cho 12 muc (co 3 anh CDC), meo 5 muc", usDog.items.length === 12 && usCat.items.length === 5
  && CDC_DOG_KEYS.every((k) => usDog.items.some((i) => i.item_key === k))
  && !usCat.items.some((i) => CDC_DOG_KEYS.includes(i.item_key)));

const ca = listNew({ destination_template_id: "dst_ca", case_kind: "export", species: "dog", travel_mode: "tbd" });
const caChip = ca.items.find((i) => i.item_key.includes("microchip"));
check("Canada microchip khong bat buoc (0018)", !!caChip && Number(caChip.is_required) === 0);
check("Canada 11 muc dang dung", ca.items.length === 11);

const pe = listNew({ destination_template_id: "dst_pe", case_kind: "export", species: "dog", travel_mode: "tbd" });
check("Peru xuat: chua co catalog, checklist rong", pe.items.length === 0 && pe.template_id === null);

// 0047: mẫu theo công cụ "Bé đi được chưa?" (Nhật, Hàn, Singapore, Úc; Đức dùng mẫu EU).
const keysOf = (r: { items: { item_key: string }[] }) => r.items.map((i) => i.item_key);
const jp = listNew({ destination_template_id: "dst_jp", case_kind: "export", species: "dog", travel_mode: "tbd" });
check("Nhat Ban xuat: mau dtpl_dst_jp 9 muc", jp.template_id === "dtpl_dst_jp" && jp.items.length === 9);
check("Nhat Ban: co titer, 2 mui dai, thong bao AQS, Form AC", ["titer_report", "rabies_cert", "import_notice", "health_cert", "authority_endorsement"].every((k) => keysOf(jp).includes(k))
  && jp.items.some((i) => i.label.includes("2 mũi")) && jp.items.some((i) => i.label.includes("Form AC")));
const jpCat = listNew({ destination_template_id: "dst_jp", case_kind: "export", species: "cat", travel_mode: "tbd" });
check("Nhat Ban: meo cung 9 muc", jpCat.items.length === 9);
const kr = listNew({ destination_template_id: "dst_kr", case_kind: "export", species: "dog", travel_mode: "tbd" });
check("Han Quoc xuat: 8 muc, co titer", kr.template_id === "dtpl_dst_kr" && kr.items.length === 8 && keysOf(kr).includes("titer_report"));
const sg = listNew({ destination_template_id: "dst_sg", case_kind: "export", species: "cat", travel_mode: "tbd" });
check("Singapore xuat: 10 muc, co PALS va AQC", sg.template_id === "dtpl_dst_sg" && sg.items.length === 10 && keysOf(sg).includes("import_permit") && keysOf(sg).includes("aqc_booking"));
const au = listNew({ destination_template_id: "dst_au", case_kind: "export", species: "dog", travel_mode: "tbd" });
check("Uc xuat: 8 muc, co ke hoach 180 ngay nuoc thu ba, khong titer", au.template_id === "dtpl_dst_au" && au.items.length === 8 && keysOf(au).includes("third_country_plan") && !keysOf(au).includes("titer_report"));
const de = listNew({ destination_template_id: "dst_de", case_kind: "export", species: "dog", travel_mode: "tbd" });
const eu = listNew({ destination_template_id: "dst_eu", case_kind: "export", species: "dog", travel_mode: "tbd" });
check("Duc dung chung mau EU", de.template_id === "dtpl_dst_eu" && de.items.length === eu.items.length && eu.items.length === 10);

// 0048: các nước còn lại của công cụ.
const th = listNew({ destination_template_id: "dst_th", case_kind: "export", species: "dog", travel_mode: "tbd" });
check("Thai Lan xuat: mau rieng, co giay phep Ror.1/1, khong titer", th.template_id === "dtpl_dst_th" && keysOf(th).includes("import_permit") && !keysOf(th).includes("titer_report"));
const fr = listNew({ destination_template_id: "dst_fr", case_kind: "export", species: "cat", travel_mode: "tbd" });
check("Phap dung chung mau EU", fr.template_id === "dtpl_dst_eu");
const fiDog = listNew({ destination_template_id: "dst_fi", case_kind: "export", species: "dog", travel_mode: "tbd" });
const fiCat = listNew({ destination_template_id: "dst_fi", case_kind: "export", species: "cat", travel_mode: "tbd" });
check("Phan Lan: mau EU + tri san day cho cho, meo khong co", fiDog.template_id === "dtpl_dst_fi" && keysOf(fiDog).includes("tapeworm_treatment") && !keysOf(fiCat).includes("tapeworm_treatment") && keysOf(fiDog).includes("owner_declaration"));
const nz = listNew({ destination_template_id: "dst_nz", case_kind: "export", species: "dog", travel_mode: "tbd" });
check("New Zealand: ke hoach nuoc thu ba, khong titer", keysOf(nz).includes("third_country_plan") && !keysOf(nz).includes("titer_report"));
const hk = listNew({ destination_template_id: "dst_hk", case_kind: "export", species: "dog", travel_mode: "tbd" });
check("Hong Kong: dat cho cach ly va giay phep AFCD", keysOf(hk).includes("quarantine_booking") && keysOf(hk).includes("import_permit"));
const tw = listNew({ destination_template_id: "dst_tw", case_kind: "export", species: "cat", travel_mode: "tbd" });
check("Dai Loan: titer va giay phep APHIA", keysOf(tw).includes("titer_report") && tw.items.some((i) => i.label.includes("APHIA")));
const covered = sqlite.prepare("SELECT COUNT(DISTINCT destination_template_id) AS n FROM ck_template_destinations x JOIN ck_templates t ON t.id = x.template_id WHERE t.case_kind = 'export' AND t.is_active = 1").get() as { n: number };
check("Co mau Ca xuat cho it nhat 70 diem den (39 tuyen cong cu, ca nuoc EU)", Number(covered.n) >= 70, ` (${covered.n})`);

const im = listNew({ destination_template_id: "dst_jp", case_kind: "import", species: "dog", travel_mode: "tbd" });
check("Ca nhap 6 muc moi diem den", im.items.length === 6 && im.template_id === "dtpl_import");
check("Ca nhap da gop so tiem / giay tiem dai", im.items.some((i) => i.label.includes("Sổ tiêm / giấy chứng nhận tiêm dại")));

const dom = listNew({ destination_template_id: "dst_us", case_kind: "domestic", species: "dog", travel_mode: "tbd" });
check("Bay noi dia fallback template Ca xuat US", dom.template_id === "dtpl_dst_us" && dom.items.length === 12);

console.log(failed ? `\nFAIL ${failed}` : "\nUnit doc-templates: all pass");
if (failed) process.exit(1);
