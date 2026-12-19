// Supervisor dashboard: thesis milestones a supervisor sets for each student.
// Pure functions only, so they can be unit tested without a database.
const { localDateString, parseDate } = require("./availabilityService");

const STATUSES = {
  not_started: "Not started",
  in_progress: "In progress",
  done: "Done, waiting for confirmation",
  confirmed: "Confirmed"
};

const LIMITS = { title: { min: 3, max: 120 }, note: 1000, studentNote: 500, perStudent: 20 };

// One click adds these, in this order. Titles that already exist are skipped.
const TEMPLATE = [
  "Topic finalised",
  "Literature review",
  "Proposal accepted",
  "Methodology",
  "Data collection / implementation",
  "Results",
  "Draft report",
  "Final submission"
];

// Students move their own work forward; supervisors can set any status (for example confirm or reopen).
const STUDENT_MOVES = {
  not_started: ["in_progress", "done"],
  in_progress: ["not_started", "done"],
  done: ["in_progress"],
  confirmed: []
};

function canChangeStatus({ actor, from, to }) {
  if (!STATUSES[to]) return { ok: false, error: "Unknown status." };
  if (from === to) return { ok: false, error: `This milestone is already ${STATUSES[to].toLowerCase()}.` };
  if (actor === "supervisor") return { ok: true, error: "" };
  if (actor === "student") {
    if ((STUDENT_MOVES[from] || []).includes(to)) return { ok: true, error: "" };
    if (from === "confirmed") return { ok: false, error: "Your supervisor confirmed this milestone. Ask them to reopen it if something changed." };
    return { ok: false, error: "Only your supervisor can confirm a milestone." };
  }
  return { ok: false, error: "You cannot change this milestone." };
}

function cleanText(value) {
  return String(value == null ? "" : value).trim();
}

// Checks the supervisor's form. Returns { fields } or { error }. With partial=true, missing keys are left out.
function milestoneFields(body = {}, { partial = false } = {}) {
  const fields = {};
  if (!partial || body.title !== undefined) {
    const title = cleanText(body.title).replace(/\s+/g, " ");
    if (title.length < LIMITS.title.min || title.length > LIMITS.title.max) {
      return { error: `Title must be ${LIMITS.title.min} to ${LIMITS.title.max} characters.` };
    }
    fields.title = title;
  }
  if (!partial || body.note !== undefined) {
    const note = cleanText(body.note);
    if (note.length > LIMITS.note) return { error: `Note must be ${LIMITS.note} characters or fewer.` };
    fields.note = note;
  }
  if (!partial || body.dueDate !== undefined) {
    const due = cleanText(body.dueDate);
    if (due && !parseDate(due)) return { error: "Due date must be a real date (YYYY-MM-DD)." };
    fields.dueDate = due;
  }
  return { fields };
}

function todayIn(now = new Date()) {
  return localDateString(now);
}

function daysBetween(fromDate, toDate) {
  const a = parseDate(fromDate);
  const b = parseDate(toDate);
  if (!a || !b) return null;
  return Math.round((Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / 86400000);
}

function isFinished(milestone) {
  return milestone.status === "done" || milestone.status === "confirmed";
}

// Overdue is never stored: the due date (Bangladesh date) has passed and the work is not done.
function isOverdue(milestone, now = new Date()) {
  if (!milestone.dueDate || isFinished(milestone)) return false;
  return milestone.dueDate < todayIn(now);
}

function daysLeft(milestone, now = new Date()) {
  if (!milestone.dueDate) return null;
  return daysBetween(todayIn(now), milestone.dueDate);
}

// Confirmed milestones count fully, done (waiting for confirmation) count as half.
function progress(milestones = []) {
  const total = milestones.length;
  if (!total) return { total: 0, confirmed: 0, done: 0, percent: null };
  const confirmed = milestones.filter((m) => m.status === "confirmed").length;
  const done = milestones.filter((m) => m.status === "done").length;
  return { total, confirmed, done, percent: Math.round(((confirmed + done * 0.5) / total) * 100) };
}

// The first unfinished milestone by order (the one to work on next).
function nextMilestone(milestones = []) {
  return [...milestones].sort((a, b) => a.order - b.order).find((m) => !isFinished(m)) || null;
}

module.exports = {
  STATUSES,
  LIMITS,
  TEMPLATE,
  canChangeStatus,
  milestoneFields,
  todayIn,
  daysBetween,
  isFinished,
  isOverdue,
  daysLeft,
  progress,
  nextMilestone
};
