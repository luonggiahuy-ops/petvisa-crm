
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";

const src = readFileSync(new URL("../web/home-boot.js", import.meta.url), "utf8");
const index = readFileSync(new URL("../web/index.html", import.meta.url), "utf8");
const manifest = readFileSync(new URL("../web/manifest.webmanifest", import.meta.url), "utf8");
const sw = readFileSync(new URL("../web/sw.js", import.meta.url), "utf8");
const v17 = readFileSync(new URL("../web/v17.js", import.meta.url), "utf8");

let fail = 0;
function check(name, got, want) {
  if (JSON.stringify(got) === JSON.stringify(want)) console.log("PASS  " + name);
  else { console.log("FAIL  " + name + " got=" + JSON.stringify(got) + " want=" + JSON.stringify(want)); fail++; }
}

const sandbox = {
  location: { hash: "" },
  history: { replaceState(a, b, url) { sandbox.location.hash = String(url); } },
};
sandbox.window = sandbox;
runInContext(src + "\nthis.__pv = { pvIsDeepLink, pvApplyDefaultHome, pvHashParts };", createContext(sandbox));
const { pvIsDeepLink, pvApplyDefaultHome, pvHashParts } = sandbox.__pv;
function setHash(h) { sandbox.location.hash = h; }
function apply() { return pvApplyDefaultHome(); }

check("hash trống không phải link sâu", pvIsDeepLink(""), false);
check("hash #cases trần không phải link sâu", pvIsDeepLink("#cases"), false);
check("hash #dashboard trần không phải link sâu", pvIsDeepLink("#dashboard"), false);
check("hash #customers?open= là link sâu", pvIsDeepLink("#customers?open=cus_1"), true);
check("hash #cases?open= là link sâu", pvIsDeepLink("#cases?open=case_1"), true);
check("hash #notifications là link sâu", pvIsDeepLink("#notifications"), true);
check("hash #tickets?ticket= là link sâu", pvIsDeepLink("#tickets?ticket=tk_1"), true);
check("hash #mywork là link sâu", pvIsDeepLink("#mywork"), true);

setHash("");
check("mở / chuyển về Hôm nay", apply(), true);
check("  hash sau khi mở /", sandbox.location.hash, "#today");

setHash("#cases");
check("tab Ca lần trước chuyển về Hôm nay", apply(), true);
check("  hash sau #cases", sandbox.location.hash, "#today");

setHash("#cases?open=case_1");
check("link sâu mở ca giữ nguyên", apply(), false);
check("  hash sau #cases?open=", sandbox.location.hash, "#cases?open=case_1");

setHash("#notifications");
check("thông báo giữ nguyên", apply(), false);

setHash("#customers");
check("start_url cũ #customers chuyển về Hôm nay", apply(), true);
check("  hash sau #customers", sandbox.location.hash, "#today");

setHash("#today");
check("đã ở Hôm nay thì không đổi lại", apply(), false);

setHash("#customers?open=cus_1");
check("link sâu mở khách giữ nguyên", apply(), false);

check("manifest start_url là /#today", /"start_url":\s*"\/#today"/.test(manifest), true);
check("index nạp home-boot ở head", index.includes('<script src="/home-boot.js"></script>'), true);
check("SW có tên cache dạng v25-N", /petvisa-crm-shell-v25-\d+"/.test(sw) && sw.includes("/home-boot.js"), true);
check("v17 tải lại khi SW mới", v17.includes("controllerchange") && v17.includes("location.reload()"), true);

console.log(fail ? `\n${fail} FAIL` : "\nTất cả PASS");
process.exit(fail ? 1 : 0);
