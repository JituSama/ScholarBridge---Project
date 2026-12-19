// Notification center: in-app (and email) reminder about 24 hours before a confirmed meeting.
// Google Calendar sends its own reminders; this one also covers in-person meetings and
// accounts without Google. Runs every 10 minutes while the server is up (never in tests),
// together with the milestone "due soon" and "overdue" reminders.
const Meeting = require("../models/Meeting");
const Milestone = require("../models/Milestone");
const SupervisionRequest = require("../models/SupervisionRequest");
const { notify } = require("./notificationService");
const { todayIn, daysBetween } = require("./milestoneRules");

const LEAD_HOURS = 24;
const EVERY_MINUTES = 10;

async function sendDueReminders(now = new Date()) {
  const until = new Date(now.getTime() + LEAD_HOURS * 60 * 60 * 1000);
  const due = await Meeting.find({ status: "confirmed", reminderSentAt: null, startAt: { $gt: now, $lte: until } })
    .limit(200)
    .populate([
      { path: "student", select: "name" },
      { path: "supervisor", select: "name" }
    ]);
  let sent = 0;
  for (const meeting of due) {
    // Claim the meeting first, so two servers (or a slow run) never send it twice.
    const claimed = await Meeting.updateOne({ _id: meeting._id, reminderSentAt: null }, { $set: { reminderSentAt: now } });
    if (!claimed.modifiedCount) continue;
    const base = { topic: meeting.topic, startAt: meeting.startAt, mode: meeting.mode, location: meeting.location };
    await notify({ recipient: meeting.student, type: "meeting_reminder", refId: meeting._id, data: { ...base, otherName: meeting.supervisor ? meeting.supervisor.name : "your supervisor" } });
    await notify({ recipient: meeting.supervisor, type: "meeting_reminder", refId: meeting._id, data: { ...base, otherName: meeting.student ? meeting.student.name : "your student" } });
    sent += 1;
  }
  return sent;
}

// Supervisor dashboard: "due in 2 days or less" (to the student) and "overdue" (to both), once per due date.
const DUE_SOON_DAYS = 2;

async function stillSupervised(milestone) {
  return Boolean(await SupervisionRequest.exists({ supervisor: milestone.supervisor, student: milestone.student, status: "accepted" }));
}

async function sendMilestoneReminders(now = new Date()) {
  const today = todayIn(now);
  const open = { status: { $in: ["not_started", "in_progress"] }, dueDate: { $ne: "" } };
  const soonLimit = new Date(now.getTime() + DUE_SOON_DAYS * 86400000);
  const [dueSoon, overdue] = await Promise.all([
    Milestone.find({ ...open, dueDate: { $gte: today, $lte: todayIn(soonLimit) }, $expr: { $ne: ["$dueSoonNotifiedFor", "$dueDate"] } }).limit(300),
    Milestone.find({ ...open, dueDate: { $ne: "", $lt: today }, $expr: { $ne: ["$overdueNotifiedFor", "$dueDate"] } })
      .limit(300)
      .populate({ path: "student", select: "name" })
  ]);
  let sent = 0;
  for (const m of dueSoon) {
    const claimed = await Milestone.updateOne({ _id: m._id, dueSoonNotifiedFor: m.dueSoonNotifiedFor }, { $set: { dueSoonNotifiedFor: m.dueDate } });
    if (!claimed.modifiedCount || !(await stillSupervised(m))) continue;
    await notify({ recipient: m.student, type: "milestone_due_soon", refId: m._id, data: { title: m.title, dueDate: m.dueDate, daysLeft: daysBetween(today, m.dueDate) } });
    sent += 1;
  }
  for (const m of overdue) {
    const claimed = await Milestone.updateOne({ _id: m._id, overdueNotifiedFor: m.overdueNotifiedFor }, { $set: { overdueNotifiedFor: m.dueDate } });
    if (!claimed.modifiedCount || !(await stillSupervised(m))) continue;
    const studentId = String((m.student && m.student._id) || m.student);
    await notify({ recipient: studentId, type: "milestone_overdue", refId: m._id, data: { title: m.title, dueDate: m.dueDate } });
    await notify({ recipient: m.supervisor, type: "milestone_overdue", refId: m._id, data: { title: m.title, dueDate: m.dueDate, studentName: m.student && m.student.name, studentId } });
    sent += 1;
  }
  return sent;
}

async function runAll(now = new Date()) {
  const meetings = await sendDueReminders(now);
  const milestones = await sendMilestoneReminders(now);
  return { meetings, milestones };
}

function startReminderTimer() {
  const run = () => runAll().catch((error) => console.error("Reminders failed:", error.message));
  run();
  const timer = setInterval(run, EVERY_MINUTES * 60 * 1000);
  timer.unref();
  return timer;
}

module.exports = { sendDueReminders, sendMilestoneReminders, runAll, startReminderTimer, LEAD_HOURS, DUE_SOON_DAYS };
