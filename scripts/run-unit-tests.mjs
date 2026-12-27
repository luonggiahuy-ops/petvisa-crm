#!/usr/bin/env node
/**
 * Chạy mọi bài kiểm thử đơn vị trong scripts/ (tệp *-unit.ts và *-unit.mjs) trong một lượt.
 * Bài mới chỉ cần đặt tên đúng mẫu là tự được chạy, không phải sửa package.json.
 * case-claim-unit.ts cần đóng gói bằng esbuild nên chạy riêng: npm run test:claim.
 * Thoát mã 1 nếu có bài nào hỏng, để GitHub Actions báo đỏ.
 */
import { readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const scriptsDir = dirname(fileURLToPath(import.meta.url));
const SEPARATE = new Set(["case-claim-unit.ts"]);

const files = readdirSync(scriptsDir)
  .filter((f) => /-unit\.(ts|mjs)$/.test(f) && !SEPARATE.has(f))
  .sort();

const failed = [];
for (const f of files) {
  const res = spawnSync(
    process.execPath,
    ["--experimental-strip-types", "--disable-warning=ExperimentalWarning", join(scriptsDir, f)],
    { cwd: join(scriptsDir, ".."), encoding: "utf8", timeout: 120_000 },
  );
  const ok = res.status === 0;
  console.log(`${ok ? "PASS" : "FAIL"}  ${f}`);
  if (!ok) {
    failed.push(f);
    const out = `${res.stdout || ""}${res.stderr || ""}`.trim().split("\n").slice(-30).join("\n");
    console.log(out.replace(/^/gm, "      "));
  }
}

console.log(`\n${files.length - failed.length}/${files.length} bộ kiểm thử đạt${failed.length ? `; hỏng: ${failed.join(", ")}` : ""}`);
process.exit(failed.length ? 1 : 0);
