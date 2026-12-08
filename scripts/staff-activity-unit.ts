// Kiểm tra câu UPSERT nhịp hoạt động bằng SQLite thật (node:sqlite), không cần máy chủ.
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { PING_SQL, BEAT_MAX_GAP_S, VISIT_GAP_S, weekStart, addDay } from "../src/lib/staff-activity-core.ts";
const todayVN = (ms: number) => new Date(ms + 7 * 3600e3).toISOString().slice(0, 10);

let fail = 0;
function check(name: string, got: unknown, want: unknown) {
  if (JSON.stringify(got) === JSON.stringify(want)) console.log("PASS  " + name);
  else { console.log("FAIL  " + name + " got=" + JSON.stringify(got) + " want=" + JSON.stringify(want)); fail++; }
}

const db = new DatabaseSync(":memory:");
db.exec("CREATE TABLE users (id TEXT PRIMARY KEY)");
db.exec(readFileSync(new URL("../migrations/0026_staff_activity.sql", import.meta.url), "utf8"));
db.exec("INSERT INTO users (id) VALUES ('u1')");

function ping(kind: "visit" | "beat", ms: number) {
  const ts = new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
  db.prepare(PING_SQL).run("u1", todayVN(ms), ts, kind === "visit" ? 1 : 0, BEAT_MAX_GAP_S, VISIT_GAP_S);
}
const row = (day: string) => db.prepare("SELECT first_seen, last_seen, online_seconds, visits FROM staff_activity_daily WHERE user_id='u1' AND day=?").get(day) as any;

const t0 = Date.parse("2026-12-02T01:00:00Z"); // 08:00 giờ VN
ping("visit", t0);
check("dòng đầu: 1 visit, 0 giây", [row("2026-12-02").visits, row("2026-12-02").online_seconds], [1, 0]);
check("giờ đăng nhập đầu tiên", row("2026-12-02").first_seen, "2026-12-02T01:00:00Z");
ping("beat", t0 + 60e3);
ping("beat", t0 + 120e3);
check("hai nhịp 60s = 120 giây", row("2026-12-02").online_seconds, 120);
ping("beat", t0 + 120e3 + 600e3);
check("nghỉ 10 phút không cộng giờ", row("2026-12-02").online_seconds, 120);
check("last_seen cập nhật", row("2026-12-02").last_seen, "2026-12-02T01:12:00Z");
ping("visit", t0 + 720e3 + 120e3);
check("mở lại sau 2 phút: không tính visit mới", row("2026-12-02").visits, 1);
check("mở lại sau 2 phút: cộng 120 giây", row("2026-12-02").online_seconds, 240);
ping("visit", t0 + 840e3 + 2000e3);
check("quay lại sau > 30 phút: visit thứ 2", row("2026-12-02").visits, 2);
ping("beat", t0 + 840e3 + 2000e3 + 3600e3);
check("nhịp thường sau 1 giờ nghỉ: không thêm visit", row("2026-12-02").visits, 2);
ping("beat", t0 + 840e3 + 2000e3 + 3600e3 - 5e3);
check("nhịp đến muộn (lùi giờ) không làm lùi last_seen", row("2026-12-02").last_seen > "2026-12-02T01:50:00Z", true);

// Khóa ngày theo giờ VN: 23:30 UTC ngày 02 = 06:30 ngày 03 giờ VN
ping("visit", Date.parse("2026-12-02T23:30:00Z"));
check("ngày theo giờ Việt Nam", row("2026-12-03").visits, 1);
check("ngày cũ không bị đụng", row("2026-12-02").visits, 2);

check("tuần bắt đầu thứ Hai (Chủ nhật 06/12 -> 30/11)", weekStart("2026-12-06"), "2026-11-30");
check("tuần bắt đầu thứ Hai (Thứ Tư 02/12 -> 30/11)", weekStart("2026-12-02"), "2026-11-30");
check("tuần bắt đầu thứ Hai (Thứ Hai 30/11)", weekStart("2026-11-30"), "2026-11-30");
check("addDay qua tháng", addDay("2026-11-30", 1), "2026-12-01");

if (fail) { console.log(fail + " lỗi"); process.exit(1); }
console.log("OK");
