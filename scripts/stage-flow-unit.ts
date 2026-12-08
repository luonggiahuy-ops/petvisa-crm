import { buildStageFlow, isAdjacent, neighbors, STAGE_BAR_LABELS, STAGE_ORDER, gateForTarget, type StageFlowInput } from "../src/lib/stage-flow-core.ts";

let fail = 0;
function check(name: string, got: unknown, want: unknown) {
  if (JSON.stringify(got) === JSON.stringify(want)) console.log("PASS  " + name);
  else { console.log("FAIL  " + name + " got=" + JSON.stringify(got) + " want=" + JSON.stringify(want)); fail++; }
}

check("7 giai đoạn hiện có, có Hoàn tất", STAGE_ORDER.slice(), ["lead","consult_quote","deposit","documents","operation","flight","complete"]);
check("nhãn Đã cọc", STAGE_BAR_LABELS.deposit, "Đã cọc");
check("nhãn Làm giấy tờ", STAGE_BAR_LABELS.documents, "Làm giấy tờ");
check("nhãn Chờ bay", STAGE_BAR_LABELS.operation, "Chờ bay");
check("nhãn Đã bay", STAGE_BAR_LABELS.flight, "Đã bay");
check("nhãn Hoàn tất vẫn còn", STAGE_BAR_LABELS.complete, "Hoàn tất");
check("kế bên lead", neighbors("lead"), { prev: null, next: "consult_quote" });
check("kế bên documents", neighbors("documents"), { prev: "deposit", next: "operation" });
check("kế bên flight", neighbors("flight"), { prev: "operation", next: "complete" });
check("kế bên complete", neighbors("complete"), { prev: "flight", next: null });
check("không nhảy cóc documents -> flight", isAdjacent("documents", "flight"), false);
check("tiến 1 bước", isAdjacent("documents", "operation"), true);
check("lùi 1 bước", isAdjacent("documents", "deposit"), true);

const base = (over: Partial<StageFlowInput> = {}): StageFlowInput => ({
  current: "documents",
  is_cancelled: false,
  archived: false,
  primary_source: "fanpage_hotline",
  owner_sales_id: "u1",
  owner_operation_id: "u2",
  can_transition: true,
  has_rule: (from, to) => isAdjacent(from, to),
  has_workflow_perm: () => true,
  checklist_gaps: [],
  can_override_checklist: false,
  ...over,
});

{
  const f = buildStageFlow(base());
  const cur = f.stages.find((s) => s.key === "documents")!;
  const next = f.stages.find((s) => s.key === "operation")!;
  const prev = f.stages.find((s) => s.key === "deposit")!;
  const skip = f.stages.find((s) => s.key === "flight")!;
  check("current highlighted", cur.state, "current");
  check("trước là done", prev.state, "done");
  check("sau là future", next.state, "future");
  check("next bật", next.enabled, true);
  check("prev bật", prev.enabled, true);
  check("nhảy cóc không bật", skip.enabled, false);
  check("không khóa", f.locked, false);
}

{
  const f = buildStageFlow(base({ is_cancelled: true }));
  check("hủy thì khóa", f.locked, true);
  check("hủy: không nút nào bật", f.stages.every((s) => !s.enabled), true);
  check("hủy: có lý do", f.lock_reason?.includes("hủy") ?? false, true);
}
{
  const f = buildStageFlow(base({ archived: true }));
  check("lưu trữ thì khóa", f.locked, true);
  check("lưu trữ: không nút nào bật", f.stages.every((s) => !s.enabled), true);
}
{
  const f = buildStageFlow(base({ current: "complete" }));
  check("hoàn tất: current", f.stages.find((s) => s.key === "complete")!.state, "current");
  check("hoàn tất: không lùi", f.stages.every((s) => !s.enabled), true);
}

{
  const g = gateForTarget(base({
    current: "operation",
    checklist_gaps: [{ id: "1", label: "Giấy tiêm dại", status: "missing" }],
  }), "operation", "flight");
  check("thiếu giấy tờ: bước Đã bay vẫn bấm được (cần lý do)", g.enabled, true);
  check("thiếu giấy tờ: can_override", g.can_override, true);
  check("mã checklist", g.missing_code, "checklist_incomplete");
  check("lý do có tên giấy", (g.reason || "").includes("Giấy tiêm dại"), true);
  check("lý do nhắc ghi lý do", (g.reason || "").includes("Cần ghi lý do"), true);
}

{
  const g = gateForTarget(base({ current: "flight", primary_source: null }), "flight", "complete");
  check("thiếu nguồn HH thì khóa Hoàn tất", g.enabled, false);
  check("mã hh", g.missing_code, "hh_source_required");
  check("lý do nguồn", (g.reason || "").includes("nguồn chia HH"), true);
}

{
  const g = gateForTarget(base({ has_workflow_perm: () => false }), "documents", "operation");
  check("không đủ quyền thì khóa", g.enabled, false);
}

if (fail) { console.log(fail + " lỗi"); process.exit(1); }
console.log("OK");
