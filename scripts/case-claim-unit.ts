/** Kiểm tra giao / nhận ca: tự giao Sales, nhận ca không trùng, gán lại phụ trách chính. */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import {
  autoAssignNewCase,
  canClaimCase,
  canSetPrimary,
  claimCase,
  resetPrimaryOwnerReadyCache,
  setPrimaryOwner,
} from "../src/lib/case-claim.ts";
import { canAssignCase } from "../src/lib/assign.ts";
import type { AppUser } from "../src/lib/types.ts";

let failed = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) console.log("PASS ", name);
  else {
    failed += 1;
    console.log("FAIL ", name, detail);
  }
}

const root = process.env.CLAIM_TEST_ROOT || (process.cwd().endsWith("petvisa-crm") ? process.cwd() : join(dirname(fileURLToPath(import.meta.url)), ".."));
const sqlite = new DatabaseSync(":memory:");
sqlite.exec("PRAGMA foreign_keys = OFF");
const files = readdirSync(join(root, "migrations")).filter((f) => f.endsWith(".sql")).sort();
for (const f of files) {
  try { sqlite.exec(readFileSync(join(root, "migrations", f), "utf8")); }
  catch (e) { throw new Error(`Migration ${f}: ${(e as Error).message}`); }
}
resetPrimaryOwnerReadyCache();

function wrap(db: DatabaseSync): D1Database {
  return {
    prepare(sql: string) {
      return {
        bind(...params: unknown[]) {
          const runStmt = () => db.prepare(sql);
          return {
            async all() { return { results: runStmt().all(...(params as never[])) }; },
            async first() { return runStmt().get(...(params as never[])) ?? null; },
            async run() {
              const info = runStmt().run(...(params as never[]));
              return { success: true, meta: { changes: Number(info.changes || 0), last_row_id: Number(info.lastInsertRowid || 0) } };
            },
          };
        },
      };
    },
  } as unknown as D1Database;
}

const env = { DB: wrap(sqlite) } as Env;
const now = "2026-12-02T06:00:00.000Z";

function user(partial: Partial<AppUser> & { id: string; role: AppUser["role"]; full_name?: string }): AppUser {
  return {
    email: `${partial.id}@petvisa.vn`,
    full_name: partial.full_name || partial.id,
    is_active: 1,
    user_kind: "internal",
    permissions: [],
    ...partial,
  } as AppUser;
}

function insUser(id: string, role: string, name: string, extra = "") {
  sqlite.prepare(
    `INSERT INTO users (id, email, full_name, role, is_active, created_at, updated_at)
     VALUES (?, ?, ?, ?, 1, ?, ?)`,
  ).run(id, `${id}@petvisa.vn`, name, role, now, now);
  if (extra) sqlite.exec(extra);
}

insUser("u_admin", "admin", "Admin");
insUser("u_sales_a", "sales", "Sales A");
insUser("u_sales_b", "sales", "Sales B");
insUser("u_docs", "document_staff", "Ho so A");
insUser("u_ops", "operation", "Van hanh A");
insUser("u_sales_only", "sales", "Sales Only");
// deactivate later for single-sales tests via flag; keep all active first

sqlite.prepare(
  `INSERT INTO customers (id, full_name, created_at, updated_at) VALUES (?, ?, ?, ?)`,
).run("cu1", "Ba me Thu", now, now);
sqlite.prepare(
  `INSERT INTO pets (id, customer_id, name, species, created_at, updated_at) VALUES (?, ?, ?, 'dog', ?, ?)`,
).run("pe1", "cu1", "Bong", now, now);

const dest = sqlite.prepare("SELECT id, country_code FROM destination_templates LIMIT 1").get() as { id: string; country_code: string } | undefined;
const destId = dest?.id || "dst_us";
const destCc = dest?.country_code || "US";

let caseN = 0;
function insCase(id: string, opts: { sales?: string | null; docs?: string | null; primary?: string | null; archived?: boolean } = {}) {
  caseN += 1;
  const num = `PV-TEST-${String(caseN).padStart(4, "0")}`;
  sqlite.prepare(
    `INSERT INTO cases (
      id, case_number, customer_id, pet_id, destination_country_code, destination_template_id,
      service_type, current_stage, stage_status, owner_sales_id, owner_document_id, owner_operation_id,
      created_at, updated_at, primary_owner_id
    ) VALUES (?, ?, 'cu1', 'pe1', ?, ?, 'relocation', 'lead', 'in_progress', ?, ?, NULL, ?, ?, ?)`,
  ).run(id, num, destCc, destId, opts.sales ?? null, opts.docs ?? null, now, now, opts.primary ?? null);
  if (opts.archived) sqlite.prepare("UPDATE cases SET archived_at = ? WHERE id = ?").run(now, id);
  return num;
}

const admin = user({ id: "u_admin", role: "admin", full_name: "Admin" });
const salesA = user({ id: "u_sales_a", role: "sales", full_name: "Sales A" });
const salesB = user({ id: "u_sales_b", role: "sales", full_name: "Sales B" });
const docs = user({ id: "u_docs", role: "document_staff", full_name: "Ho so A" });
const ops = user({ id: "u_ops", role: "operation", full_name: "Van hanh A" });

check("admin doi duoc phu trach chinh", canSetPrimary(admin) === true);
check("sales khong doi duoc phu trach chinh", canSetPrimary(salesA) === false);
check("sales nhan ca chua co nguoi", canClaimCase(salesA, { primary_owner_id: null }) === true);
check("ho so nhan ca chua co nguoi", canClaimCase(docs, { primary_owner_id: null }) === true);
check("van hanh khong nhan ca", canClaimCase(ops, { primary_owner_id: null }) === false);
check("khong nhan khi da co nguoi", canClaimCase(salesA, { primary_owner_id: "u_sales_b" }) === false);
check("khong nhan ca luu tru", canClaimCase(salesA, { primary_owner_id: null, archived_at: now }) === false);

check("sales chua giao van sua phu trach", canAssignCase(salesA, { owner_sales_id: null, primary_owner_id: null }) === true);
check("ho so khong sua khi chua la phu trach chinh", canAssignCase(docs, { owner_sales_id: "u_sales_a", primary_owner_id: "u_sales_a" }) === false);
check("ho so sua khi la phu trach chinh", canAssignCase(docs, { owner_document_id: "u_docs", primary_owner_id: "u_docs" }) === true);
check("sales sua khi la phu trach chinh", canAssignCase(salesA, { owner_sales_id: null, primary_owner_id: "u_sales_a" }) === true);

// backfill SQL (cung logic migration 0025)
insCase("c_bf_s", { sales: "u_sales_a", primary: null });
insCase("c_bf_d", { docs: "u_docs", primary: null });
insCase("c_bf_n", {});
sqlite.exec(`
  UPDATE cases SET primary_owner_id = owner_sales_id WHERE primary_owner_id IS NULL AND IFNULL(owner_sales_id, '') <> '';
  UPDATE cases SET primary_owner_id = owner_document_id WHERE primary_owner_id IS NULL AND IFNULL(owner_document_id, '') <> '';
`);
const bfS = sqlite.prepare("SELECT primary_owner_id FROM cases WHERE id='c_bf_s'").get() as { primary_owner_id: string };
const bfD = sqlite.prepare("SELECT primary_owner_id FROM cases WHERE id='c_bf_d'").get() as { primary_owner_id: string };
const bfN = sqlite.prepare("SELECT primary_owner_id FROM cases WHERE id='c_bf_n'").get() as { primary_owner_id: string | null };
check("gan lai: co sales thi sales la phu trach chinh", bfS.primary_owner_id === "u_sales_a");
check("gan lai: khong sales thi ho so la phu trach chinh", bfD.primary_owner_id === "u_docs");
check("gan lai: khong ai thi de trong", !bfN.primary_owner_id);

// auto-assign: nhieu sales
const numPool = insCase("c_pool");
const pool = await autoAssignNewCase(env, { id: "c_pool", case_number: numPool, customer_id: "cu1", pet_id: "pe1" }, admin);
check("nhieu sales: de trong, khong tu giao", pool.mode === "pool" && pool.primary_owner_id == null);
const ntf = sqlite.prepare("SELECT user_id, kind, title FROM notifications WHERE case_id='c_pool' AND kind='case_claim' ORDER BY user_id").all() as { user_id: string; kind: string; title: string }[];
check("nhieu sales: moi sales nhan thong bao Nhan ca", ntf.length === 3 && ntf.every((r) => r.kind === "case_claim") && ntf.some((r) => r.user_id === "u_sales_a") && ntf.some((r) => r.user_id === "u_sales_b") && ntf.some((r) => r.user_id === "u_sales_only"));

// atomic / concurrent claim
const r1p = claimCase(env, salesA, "c_pool");
const r2p = claimCase(env, salesB, "c_pool");
const settled = await Promise.allSettled([r1p, r2p]);
const ok = settled.filter((s) => s.status === "fulfilled") as PromiseFulfilledResult<{ primary_owner_id: string }>[];
const bad = settled.filter((s) => s.status === "rejected") as PromiseRejectedResult[];
check("nhan dong thoi: dung mot nguoi thanh cong", ok.length === 1, `ok=${ok.length} bad=${bad.length}`);
check("nhan dong thoi: nguoi kia bao ca da co nguoi nhan", bad.length === 1 && String(bad[0]?.reason?.message || "").includes("Ca đã có người nhận"), String(bad[0]?.reason?.message || bad.length));
const winner = ok[0]?.value.primary_owner_id;
const rowPool = sqlite.prepare("SELECT primary_owner_id, owner_sales_id FROM cases WHERE id='c_pool'").get() as { primary_owner_id: string; owner_sales_id: string };
check("nhan dong thoi: phu trach chinh = sales duoc giao", rowPool.primary_owner_id === winner && rowPool.owner_sales_id === winner);
const resolved = sqlite.prepare("SELECT COUNT(*) AS n FROM notifications WHERE case_id='c_pool' AND kind='case_claim' AND resolved_at IS NOT NULL").get() as { n: number };
check("sau khi nhan: thong bao nhan ca duoc danh dau xong", Number(resolved.n) === 3, String(resolved.n));
const taken = sqlite.prepare("SELECT COUNT(*) AS n FROM notifications WHERE kind='case_claimed' AND case_id='c_pool'").get() as { n: number };
check("sales khac nhan thong bao ca da co nguoi", Number(taken.n) >= 1, String(taken.n));

// second claim after already taken
try {
  await claimCase(env, docs, "c_pool");
  check("nhan sau khi da co nguoi: phai loi", false);
} catch (e) {
  check("nhan sau khi da co nguoi: Ca da co nguoi nhan", (e as Error).message === "Ca đã có người nhận", (e as Error).message);
}

// ho so nhan ca khac
insCase("c_docs");
const claimedDocs = await claimCase(env, docs, "c_docs");
const rowDocs = sqlite.prepare("SELECT primary_owner_id, owner_document_id, owner_sales_id FROM cases WHERE id='c_docs'").get() as { primary_owner_id: string; owner_document_id: string; owner_sales_id: string | null };
check("ho so nhan: thanh phu trach chinh va o ho so", claimedDocs.primary_owner_id === "u_docs" && rowDocs.owner_document_id === "u_docs" && !rowDocs.owner_sales_id);

try {
  await claimCase(env, ops, "c_docs");
  check("van hanh khong duoc nhan", false);
} catch (e) {
  // already has owner or 403 — case already claimed by docs, so "Ca đã có người nhận"
  check("van hanh khong nhan ca da co nguoi (hoac bi tu choi)", /Ca đã có người nhận|Chỉ Sales hoặc Giấy tờ/.test((e as Error).message), (e as Error).message);
}

insCase("c_ops");
try {
  await claimCase(env, ops, "c_ops");
  check("van hanh khong duoc nhan ca trong", false);
} catch (e) {
  check("van hanh khong duoc nhan ca trong", (e as Error).message.includes("Chỉ Sales hoặc Giấy tờ"), (e as Error).message);
}

// nhan ca cua chinh minh
const again = await claimCase(env, docs, "c_docs");
check("nhan lai ca minh dang phu trach: khong loi", again.already === true && again.primary_owner_id === "u_docs");

// admin doi phu trach chinh
const setp = await setPrimaryOwner(env.DB, admin, "c_docs", "u_sales_b");
check("admin doi phu trach chinh", setp.primary_owner_id === "u_sales_b");
try {
  await setPrimaryOwner(env.DB, salesA, "c_docs", "u_sales_a");
  check("sales khong doi duoc phu trach chinh qua API", false);
} catch (e) {
  check("sales khong doi duoc phu trach chinh qua API", (e as Error).message.includes("Chỉ Admin"), (e as Error).message);
}

// mot sales duy nhat
sqlite.prepare("UPDATE users SET is_active = 0 WHERE role = 'sales' AND id <> 'u_sales_only'").run();
insCase("c_one");
const one = await autoAssignNewCase(env, { id: "c_one", case_number: "PV-ONE", customer_id: "cu1", pet_id: "pe1" }, admin);
const rowOne = sqlite.prepare("SELECT primary_owner_id, owner_sales_id FROM cases WHERE id='c_one'").get() as { primary_owner_id: string; owner_sales_id: string };
check("mot sales: tu giao phu trach chinh va o sales", one.mode === "single" && rowOne.primary_owner_id === "u_sales_only" && rowOne.owner_sales_id === "u_sales_only", JSON.stringify({ one, rowOne }));

// khong sales
sqlite.prepare("UPDATE users SET is_active = 0 WHERE role = 'sales'").run();
insCase("c_none");
const none = await autoAssignNewCase(env, { id: "c_none", case_number: "PV-NONE", customer_id: "cu1", pet_id: "pe1" }, admin);
const rowNone = sqlite.prepare("SELECT primary_owner_id, owner_sales_id FROM cases WHERE id='c_none'").get() as { primary_owner_id: string | null; owner_sales_id: string | null };
check("khong sales: de trong", none.mode === "none" && !rowNone.primary_owner_id && !rowNone.owner_sales_id);

// chi dinh san luc mo
sqlite.prepare("UPDATE users SET is_active = 1 WHERE id = 'u_sales_a'").run();
insCase("c_exp", { sales: "u_sales_a" });
const exp = await autoAssignNewCase(env, { id: "c_exp", case_number: "PV-EXP", owner_sales_id: "u_sales_a", customer_id: "cu1", pet_id: "pe1" }, admin);
const rowExp = sqlite.prepare("SELECT primary_owner_id FROM cases WHERE id='c_exp'").get() as { primary_owner_id: string };
check("chi dinh sales luc mo: nguoi do la phu trach chinh", exp.mode === "explicit" && rowExp.primary_owner_id === "u_sales_a");

const col = sqlite.prepare("PRAGMA table_info(cases)").all() as { name: string }[];
check("migration 0025: co cot primary_owner_id", col.some((c) => c.name === "primary_owner_id"));

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nAll case-claim unit tests passed");
