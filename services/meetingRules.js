// Feature 11: who may change a meeting, and how its status is shown.
// actor is "student" (the person who booked) or "supervisor" (the person booked).

const { MIN_LEAD_MINUTES, BOOKING_HORIZON_DAYS } = require("./availabilityService");

const TRANSITIONS = {
  supervisor: {
    pending: ["confirmed", "declined"],
    confirmed: ["cancelled"]
  },
  student: {
    pending: ["cancelled"],
    confirmed: ["cancelled"]
  }
};

const MODES = ["online", "in_person"];
const MAX_PENDING_PER_STUDENT = 5;

function started(meeting, now = new Date()) {
  return new Date(meeting.startAt).getTime() <= now.getTime();
}

function canTransition({ actor, from, to, startAt, now = new Date() }) {
  const allowed = (TRANSITIONS[actor] && TRANSITIONS[actor][from]) || [];
  if (!allowed.includes(to)) {
    return { ok: false, error: `A ${actor} cannot change a ${from} meeting to ${to}.` };
  }
  if (new Date(startAt).getTime() <= now.getTime()) {
    return { ok: false, error: "This meeting time has already passed." };
  }
  return { ok: true, error: "" };
}

// Either side may propose a new time for a pending or confirmed meeting that has not started.
function canPropose({ meeting, now = new Date() }) {
  if (!["pending", "confirmed"].includes(meeting.status)) {
    return { ok: false, error: `A ${meeting.status} meeting cannot be rescheduled.` };
  }
  if (started(meeting, now)) {
    return { ok: false, error: "This meeting time has already passed." };
  }
  return { ok: true, error: "" };
}

// Only the other side answers a proposal.
function canRespond({ actor, meeting, now = new Date() }) {
  if (!meeting.proposal) {
    return { ok: false, error: "There is no new time to answer." };
  }
  if (meeting.proposal.by === actor) {
    return { ok: false, error: "Wait for the other person to answer your proposed time." };
  }
  if (!["pending", "confirmed"].includes(meeting.status)) {
    return { ok: false, error: `A ${meeting.status} meeting cannot be rescheduled.` };
  }
  if (new Date(meeting.proposal.startAt).getTime() <= now.getTime()) {
    return { ok: false, error: "The proposed time has already passed. Propose another time." };
  }
  return { ok: true, error: "" };
}

// A start time a supervisor may propose freely (not tied to their weekly hours).
function checkCustomTime(startAt, now = new Date()) {
  const date = new Date(startAt);
  if (Number.isNaN(date.getTime())) {
    return "Choose a valid date and time.";
  }
  const time = date.getTime();
  if (time < now.getTime() + MIN_LEAD_MINUTES * 60000) {
    return `Pick a time at least ${MIN_LEAD_MINUTES} minutes from now.`;
  }
  if (time > now.getTime() + BOOKING_HORIZON_DAYS * 24 * 60 * 60000) {
    return `Pick a time within the next ${BOOKING_HORIZON_DAYS} days.`;
  }
  if (date.getUTCSeconds() !== 0 || date.getUTCMilliseconds() !== 0 || date.getUTCMinutes() % 5 !== 0) {
    return "Times must be on a 5-minute mark (for example 10:30).";
  }
  return "";
}

function bookingError({ topic, note, mode }) {
  const t = String(topic || "").trim();
  if (t.length < 3 || t.length > 150) {
    return "Topic must be 3 to 150 characters.";
  }
  if (String(note || "").trim().length > 1000) {
    return "Note must be 1000 characters or fewer.";
  }
  if (mode != null && !MODES.includes(mode)) {
    return "Choose Online (Google Meet) or In person.";
  }
  return "";
}

// What the user sees: completed and expired are worked out from the time, not stored.
function displayStatus(meeting, now = new Date()) {
  const ended = new Date(meeting.endAt).getTime() <= now.getTime();
  if (meeting.status === "confirmed" && ended) return "completed";
  if (meeting.status === "pending" && started(meeting, now)) return "expired";
  if (meeting.proposal && ["pending", "confirmed"].includes(meeting.status)) return "reschedule_proposed";
  return meeting.status;
}

module.exports = {
  TRANSITIONS,
  MODES,
  MAX_PENDING_PER_STUDENT,
  canTransition,
  canPropose,
  canRespond,
  checkCustomTime,
  bookingError,
  displayStatus
};
