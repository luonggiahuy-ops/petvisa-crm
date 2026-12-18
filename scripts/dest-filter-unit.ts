/** Bộ lọc nước đến: câu SQL và tham số. Run: node --experimental-strip-types scripts/dest-filter-unit.ts */
import { destMatchParams, destMatchSql } from "../src/lib/dest-filter-core.ts";

let failed = 0;
function check(name: string, cond: boolean) {
  if (cond) console.log(`ok  ${name}`);
  else { failed += 1; console.error(`FAIL ${name}`); }
}

const sql = destMatchSql("cs");
check("khớp mã nước của ca", sql.includes("cs.destination_country_code"));
check("khớp mẫu điểm đến", sql.includes("cs.destination_template_id"));
check("khớp sân bay đến", sql.includes("cs.destination_airport") && sql.includes("airports"));
check("EU/XX không kéo mọi sân bay", sql.includes("NOT IN ('EU', 'XX', '')"));
check("không cần alias dt bên ngoài", !sql.includes("dt.country_code = ?") || sql.includes("FROM destination_templates dt"));

const dk = destMatchParams({ id: "dst_dk", code: "DK" });
check("Đan Mạch: 8 tham số", dk.length === 8 && (sql.match(/\?/g) || []).length === 8);
check("Đan Mạch: id rồi mã", dk.join(",") === "dst_dk,dst_dk,DK,DK,DK,DK,DK,DK");

const us = destMatchParams({ id: "dst_us", code: "us" });
check("Mỹ: mã viết hoa", us[2] === "US" && us[7] === "US");

const eu = destMatchParams({ id: "dst_eu", code: "EU" });
check("EU: mã EU được bind", eu.filter((p) => p === "EU").length === 6);

const unknown = destMatchParams({ id: "dst_missing", code: "" });
check("mã rỗng không thành sân bay", unknown[4] === "" && unknown[2] === "");

const aliased = destMatchSql("c2");
check("alias ca", aliased.includes("c2.destination_country_code") && !aliased.includes("cs.destination_country_code"));

if (failed) {
  console.error(`${failed} kiểm tra thất bại`);
  process.exit(1);
}
console.log("dest-filter: tất cả kiểm tra đạt");
