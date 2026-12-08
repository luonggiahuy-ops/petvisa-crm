import { milestoneStatus, MILESTONE_STATUS_LABELS } from "../src/lib/milestones.ts";

let fail = 0;
function check(name: string, got: string, want: string) {
  if (got === want) console.log("PASS  " + name);
  else { console.log("FAIL  " + name + " got=" + got + " want=" + want); fail++; }
}

const t = "2026-12-02";
check("chưa lên lịch", milestoneStatus({}, t), "unscheduled");
check("đã lên lịch (tương lai)", milestoneStatus({ planned_date: "2026-12-10" }, t), "scheduled");
check("đã lên lịch (hôm nay)", milestoneStatus({ planned_date: "2026-12-02" }, t), "scheduled");
check("quá hạn, chưa làm", milestoneStatus({ planned_date: "2026-12-01" }, t), "overdue");
check("làm đúng hạn → Xong", milestoneStatus({ planned_date: "2026-12-01", actual_date: "2026-12-01" }, t), "done");
check("làm trước hạn → Xong", milestoneStatus({ planned_date: "2026-12-10", actual_date: "2026-12-02" }, t), "done");
check("làm sau hạn → Trễ", milestoneStatus({ planned_date: "2026-11-20", actual_date: "2026-11-25" }, t), "late");
check("làm sau hạn (có giờ)", milestoneStatus({ planned_date: "2026-11-20T00:00:00Z", actual_date: "2026-11-21T08:00:00Z" }, t), "late");
check("chỉ có thực tế → Xong", milestoneStatus({ actual_date: "2026-11-21" }, t), "done");
check("nhãn Trễ cho late", MILESTONE_STATUS_LABELS.late, "Trễ");
check("nhãn Trễ cho overdue", MILESTONE_STATUS_LABELS.overdue, "Trễ");
check("nhãn Xong", MILESTONE_STATUS_LABELS.done, "Xong");

if (fail) { console.log("Unit milestone: " + fail + " fail"); process.exit(1); }
console.log("Unit milestone: all pass");
