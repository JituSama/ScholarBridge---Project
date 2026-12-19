// Supervisor dashboard: milestone rules, progress maths and CSV cells (no database needed).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { canChangeStatus, milestoneFields, isOverdue, daysLeft, progress, nextMilestone, TEMPLATE } = require("../services/milestoneRules");
const { csvCell } = require("../services/dashboardService");

test("students move their own milestones; only supervisors confirm or reopen", () => {
  assert.equal(canChangeStatus({ actor: "student", from: "not_started", to: "in_progress" }).ok, true);
  assert.equal(canChangeStatus({ actor: "student", from: "in_progress", to: "done" }).ok, true);
  assert.equal(canChangeStatus({ actor: "student", from: "done", to: "in_progress" }).ok, true);
  assert.equal(canChangeStatus({ actor: "student", from: "done", to: "confirmed" }).ok, false);
  assert.match(canChangeStatus({ actor: "student", from: "confirmed", to: "in_progress" }).error, /reopen/);
  assert.equal(canChangeStatus({ actor: "supervisor", from: "done", to: "confirmed" }).ok, true);
  assert.equal(canChangeStatus({ actor: "supervisor", from: "confirmed", to: "in_progress" }).ok, true);
  assert.equal(canChangeStatus({ actor: "supervisor", from: "done", to: "done" }).ok, false);
  assert.equal(canChangeStatus({ actor: "supervisor", from: "done", to: "finished" }).ok, false);
  assert.equal(canChangeStatus({ actor: "stranger", from: "done", to: "in_progress" }).ok, false);
});

test("milestone form checks title, note and real dates", () => {
  assert.deepEqual(milestoneFields({ title: "  Literature   review ", dueDate: "2027-01-31", note: "Ten papers" }).fields, {
    title: "Literature review",
    note: "Ten papers",
    dueDate: "2027-01-31"
  });
  assert.ok(milestoneFields({ title: "ab" }).error);
  assert.ok(milestoneFields({ title: "Results", dueDate: "2027-02-30" }).error);
  assert.ok(milestoneFields({ title: "Results", dueDate: "31/01/2027" }).error);
  assert.ok(milestoneFields({ title: "Results", note: "x".repeat(1001) }).error);
  assert.deepEqual(milestoneFields({ dueDate: "" }, { partial: true }).fields, { dueDate: "" });
});

test("overdue and days left use the Bangladesh date", () => {
  // 19 Dec 2026, 20:00 UTC is already 20 Dec in Dhaka.
  const now = new Date("2026-12-19T20:00:00Z");
  assert.equal(isOverdue({ dueDate: "2026-12-19", status: "in_progress" }, now), true);
  assert.equal(isOverdue({ dueDate: "2026-12-20", status: "in_progress" }, now), false);
  assert.equal(isOverdue({ dueDate: "2026-12-19", status: "done" }, now), false);
  assert.equal(isOverdue({ dueDate: "", status: "not_started" }, now), false);
  assert.equal(daysLeft({ dueDate: "2026-12-22" }, now), 2);
  assert.equal(daysLeft({ dueDate: "" }, now), null);
});

test("progress counts confirmed fully and done as half", () => {
  assert.deepEqual(progress([]), { total: 0, confirmed: 0, done: 0, percent: null });
  const list = [{ status: "confirmed" }, { status: "done" }, { status: "in_progress" }, { status: "not_started" }];
  assert.deepEqual(progress(list), { total: 4, confirmed: 1, done: 1, percent: 38 });
  assert.equal(progress([{ status: "confirmed" }, { status: "confirmed" }]).percent, 100);
  const next = nextMilestone([
    { order: 2, status: "not_started", title: "C" },
    { order: 0, status: "confirmed", title: "A" },
    { order: 1, status: "in_progress", title: "B" }
  ]);
  assert.equal(next.title, "B");
  assert.equal(nextMilestone([{ order: 0, status: "done" }]), null);
  assert.equal(TEMPLATE.length, 8);
});

test("CSV cells are quoted and never run as formulas", () => {
  assert.equal(csvCell("Alice"), "Alice");
  assert.equal(csvCell('Say "hi", ok'), '"Say ""hi"", ok"');
  assert.equal(csvCell("=HYPERLINK(1)"), "'=HYPERLINK(1)");
  assert.equal(csvCell("-5"), "'-5");
  assert.equal(csvCell(null), "");
  assert.equal(csvCell(40), "40");
});
