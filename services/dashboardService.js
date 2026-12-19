// Supervisor dashboard: builds one page of data for a supervisor from the data the app already
// stores (supervision requests, proposals, meetings) plus milestones. A handful of grouped
// queries for all students at once, never one query per student.
const SupervisionRequest = require("../models/SupervisionRequest");
const SupervisorProfile = require("../models/SupervisorProfile");
const ResearchProposal = require("../models/ResearchProposal");
const Meeting = require("../models/Meeting");
const Milestone = require("../models/Milestone");
const { STATUS_LABELS } = require("./proposalRules");
const { displayStatus } = require("./meetingRules");
const { STATUSES: MILESTONE_STATUSES, isOverdue, daysLeft, progress, nextMilestone } = require("./milestoneRules");

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function idOf(value) {
  return String((value && value._id) || value);
}

function groupBy(list, key) {
  const map = new Map();
  list.forEach((item) => {
    const k = idOf(item[key]);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(item);
  });
  return map;
}

function latest(...dates) {
  const times = dates.filter(Boolean).map((d) => new Date(d).getTime());
  return times.length ? new Date(Math.max(...times)) : null;
}

function meetingSummary(m, supervisorId, now) {
  return {
    id: String(m._id),
    student: m.student && m.student.name ? { id: idOf(m.student), name: m.student.name } : { id: idOf(m.student) },
    topic: m.topic,
    startAt: m.startAt,
    endAt: m.endAt,
    mode: m.mode,
    location: m.location,
    status: m.status,
    displayStatus: displayStatus(m, now),
    meetLink: (m.google && m.google.meetLink) || "",
    // Waiting for the supervisor: a new request, or a new time the student proposed.
    waitingForYou: (m.status === "pending" && !m.proposal) || Boolean(m.proposal && m.proposal.by === "student")
  };
}

// The proposal the supervisor should see: their latest non-draft one, or a note that a draft exists.
function proposalSummary(list) {
  const sent = list.filter((p) => p.status !== "draft").sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
  if (sent.length) {
    const p = sent[0];
    return { id: String(p._id), title: p.title, status: p.status, statusLabel: STATUS_LABELS[p.status], updatedAt: p.updatedAt, submittedAt: p.submittedAt, count: sent.length };
  }
  if (list.length) return { id: null, title: "", status: "draft", statusLabel: "Draft (not submitted yet)", updatedAt: null, count: 0 };
  return { id: null, title: "", status: "none", statusLabel: "No proposal yet", updatedAt: null, count: 0 };
}

async function buildDashboard(supervisorId, now = new Date()) {
  const [accepted, pendingRequests, profile] = await Promise.all([
    SupervisionRequest.find({ supervisor: supervisorId, status: "accepted" }).sort({ decidedAt: 1 }).populate({ path: "student", select: "name" }),
    SupervisionRequest.countDocuments({ supervisor: supervisorId, status: "pending" }),
    SupervisorProfile.findOne({ user: supervisorId }).select("maxStudents acceptingStudents")
  ]);
  const requests = accepted.filter((r) => r.student);
  const studentIds = requests.map((r) => r.student._id);

  const [proposals, meetings, milestones, weekMeetings, toReview] = await Promise.all([
    // Drafts are fetched without their text: the supervisor only learns that one exists.
    ResearchProposal.find({ student: { $in: studentIds }, $or: [{ status: "draft" }, { reviewer: supervisorId }] }).select("student title status updatedAt submittedAt"),
    Meeting.find({ supervisor: supervisorId, student: { $in: studentIds } }).select("student topic startAt endAt mode location status proposal google updatedAt"),
    Milestone.find({ supervisor: supervisorId, student: { $in: studentIds } }).sort({ order: 1, createdAt: 1 }),
    Meeting.find({ supervisor: supervisorId, status: { $in: ["pending", "confirmed"] }, endAt: { $gt: now }, startAt: { $lt: new Date(now.getTime() + WEEK_MS) } })
      .sort({ startAt: 1 })
      .populate({ path: "student", select: "name" }),
    ResearchProposal.countDocuments({ reviewer: supervisorId, status: "submitted" })
  ]);

  const proposalsBy = groupBy(proposals, "student");
  const meetingsBy = groupBy(meetings, "student");
  const milestonesBy = groupBy(milestones, "student");

  const students = requests.map((r) => {
    const id = String(r.student._id);
    const ms = milestonesBy.get(id) || [];
    const mt = meetingsBy.get(id) || [];
    const props = proposalsBy.get(id) || [];
    const upcoming = mt
      .filter((m) => ["pending", "confirmed"].includes(m.status) && new Date(m.endAt) > now && displayStatus(m, now) !== "expired")
      .sort((a, b) => new Date(a.startAt) - new Date(b.startAt));
    const completedMeetings = mt.filter((m) => displayStatus(m, now) === "completed").length;
    const proposal = proposalSummary(props);
    const nextMs = nextMilestone(ms);
    const overdue = ms.filter((m) => isOverdue(m, now)).length;
    const toConfirm = ms.filter((m) => m.status === "done").length;
    const meetingsWaiting = mt.filter((m) => new Date(m.startAt) > now && meetingSummary(m, supervisorId, now).waitingForYou).length;
    const lastActivity = latest(
      r.decidedAt,
      ...props.filter((p) => p.status !== "draft").map((p) => p.updatedAt),
      ...mt.map((m) => m.updatedAt),
      ...ms.map((m) => m.updatedAt)
    );
    return {
      id,
      name: r.student.name,
      researchArea: r.researchArea,
      supervisedSince: r.decidedAt,
      proposal,
      nextMeeting: upcoming.length ? meetingSummary(upcoming[0], supervisorId, now) : null,
      upcomingMeetings: upcoming.length,
      completedMeetings,
      progress: progress(ms),
      nextMilestone: nextMs ? { id: String(nextMs._id), title: nextMs.title, dueDate: nextMs.dueDate, daysLeft: daysLeft(nextMs, now), overdue: isOverdue(nextMs, now), status: nextMs.status } : null,
      overdueMilestones: overdue,
      milestonesToConfirm: toConfirm,
      lastActivity,
      needsAttention: proposal.status === "submitted" || meetingsWaiting > 0 || overdue > 0 || toConfirm > 0,
      waiting: { proposal: proposal.status === "submitted", meetings: meetingsWaiting, milestones: toConfirm, overdue }
    };
  });

  const meetingsWaiting = students.reduce((sum, s) => sum + s.waiting.meetings, 0);
  return {
    attention: {
      proposalsToReview: toReview,
      meetingsToAnswer: meetingsWaiting,
      supervisionRequests: pendingRequests,
      milestonesToConfirm: students.reduce((sum, s) => sum + s.milestonesToConfirm, 0),
      overdueMilestones: students.reduce((sum, s) => sum + s.overdueMilestones, 0)
    },
    capacity: { students: students.length, maxStudents: profile ? profile.maxStudents : null, acceptingStudents: profile ? profile.acceptingStudents : null },
    students,
    thisWeek: weekMeetings.filter((m) => displayStatus(m, now) !== "expired").map((m) => meetingSummary(m, supervisorId, now)),
    proposalStatuses: { none: "No proposal yet", draft: "Draft (not submitted yet)", ...STATUS_LABELS },
    milestoneStatuses: MILESTONE_STATUSES
  };
}

// One student's details for the side panel.
async function buildStudentDetail(supervisorId, request, now = new Date()) {
  const studentId = request.student._id;
  const [proposals, meetings, milestones] = await Promise.all([
    ResearchProposal.find({ student: studentId, reviewer: supervisorId, status: { $ne: "draft" } })
      .sort({ updatedAt: -1 })
      .populate({ path: "history.by", select: "name" }),
    Meeting.find({ supervisor: supervisorId, student: studentId }).sort({ startAt: -1 }).limit(50),
    Milestone.find({ supervisor: supervisorId, student: studentId }).sort({ order: 1, createdAt: 1 })
  ]);
  const hasDraft = Boolean(await ResearchProposal.exists({ student: studentId, status: "draft" }));
  return {
    student: { id: String(studentId), name: request.student.name, researchArea: request.researchArea, supervisedSince: request.decidedAt },
    hasDraft,
    proposals: proposals.map((p) => ({
      id: String(p._id),
      title: p.title,
      status: p.status,
      statusLabel: STATUS_LABELS[p.status],
      feedback: p.feedback,
      submittedAt: p.submittedAt,
      reviewedAt: p.reviewedAt,
      history: p.history.map((h) => ({ status: h.status, statusLabel: STATUS_LABELS[h.status], note: h.note, at: h.at, by: h.by && h.by.name ? h.by.name : "" }))
    })),
    meetings: meetings.map((m) => meetingSummary(m, supervisorId, now)),
    milestones,
    progress: progress(milestones)
  };
}

function csvCell(value) {
  let text = value == null ? "" : String(value);
  // Stop spreadsheet apps from running a cell as a formula.
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function dhaka(date) {
  if (!date) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .format(new Date(date))
    .replace(",", "");
}

function dashboardCsv(dashboard) {
  const header = ["Student", "Research area", "Supervised since", "Proposal", "Proposal status", "Next meeting", "Meetings held", "Progress %", "Milestones confirmed", "Milestones done", "Milestones total", "Next milestone", "Next milestone due", "Overdue milestones", "Last activity"];
  const rows = dashboard.students.map((s) => [
    s.name,
    s.researchArea,
    dhaka(s.supervisedSince).slice(0, 10),
    s.proposal.title,
    s.proposal.statusLabel,
    s.nextMeeting ? dhaka(s.nextMeeting.startAt) : "",
    s.completedMeetings,
    s.progress.percent == null ? "" : s.progress.percent,
    s.progress.confirmed,
    s.progress.done,
    s.progress.total,
    s.nextMilestone ? s.nextMilestone.title : "",
    s.nextMilestone ? s.nextMilestone.dueDate : "",
    s.overdueMilestones,
    dhaka(s.lastActivity)
  ]);
  return `\uFEFF${[header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

module.exports = { buildDashboard, buildStudentDetail, dashboardCsv, csvCell };
