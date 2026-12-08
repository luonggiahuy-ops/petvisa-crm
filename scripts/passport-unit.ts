import { maskPassportNumber, normalizePassportNumber, passportExpiryWarn } from "../src/lib/passports.ts";

let fail = 0;
function check(name: string, ok: boolean) {
  if (ok) console.log("PASS ", name);
  else { console.log("FAIL ", name); fail++; }
}

check("mask giữ đầu và 2 cuối", maskPassportNumber("C12345678") === "C******78");
check("mask ngắn", maskPassportNumber("AB") === "**");
check("mask trống", maskPassportNumber("") === "");
check("norm bỏ khoảng", normalizePassportNumber("c 123-456") === "C123456");
check("hết hạn", passportExpiryWarn("2020-01-01", undefined, "2026-12-01") === "expired");
check("hết hạn trước ngày bay", passportExpiryWarn("2026-03-01", "2026-06-01", "2026-01-01") === "expired");
check("còn dưới 6 tháng so với ngày bay", passportExpiryWarn("2026-08-01", "2026-06-01", "2026-01-01") === "soon");
check("còn dưới 6 tháng khi chưa có ngày bay", passportExpiryWarn("2026-03-01", undefined, "2026-01-01") === "soon");
check("còn hạn đủ 6 tháng", passportExpiryWarn("2027-12-01", "2026-06-01", "2026-01-01") === null);
check("không có ngày hết hạn", passportExpiryWarn("", "2026-06-01", "2026-01-01") === null);

if (fail) {
  console.log(`Unit passport: ${fail} fail`);
  process.exit(1);
}
console.log("Unit passport: all pass");
