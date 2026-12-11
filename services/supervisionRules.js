// Rules for supervision requests, kept free of database code so they can be unit tested.

const MAX_PENDING_PER_STUDENT = 5;

// Who may move a request from one status to another.
// actor is "student" (who sent it) or "supervisor" (who received it).
const TRANSITIONS = {
  supervisor: { pending: ["accepted", "rejected"] },
  student: { pending: ["withdrawn"] }
};

function canTransition({ actor, from, to }) {
  const allowed = (TRANSITIONS[actor] && TRANSITIONS[actor][from]) || [];
  if (allowed.includes(to)) {
    return { ok: true, error: "" };
  }
  if (from !== "pending") {
    return { ok: false, error: `This request is already ${from}.` };
  }
  return { ok: false, error: `A ${actor} cannot mark a request as ${to}.` };
}

// Checks before a student sends a new request. Returns { status, error }; error is "" when the request may be sent.
function requestError({ studentId, supervisorId, profile, researchArea, message, pendingCount, hasSupervisor, acceptedCount }) {
  if (String(studentId) === String(supervisorId)) {
    return { status: 400, error: "You cannot send a request to yourself." };
  }
  if (hasSupervisor) {
    return { status: 409, error: "You already have an accepted supervisor." };
  }
  if (!profile.acceptingStudents) {
    return { status: 409, error: "This supervisor is not taking new students right now." };
  }
  if (acceptedCount >= profile.maxStudents) {
    return { status: 409, error: "This supervisor has no open places right now." };
  }
  const areas = profile.researchAreas.map((a) => a.toLowerCase());
  if (!areas.includes(String(researchArea || "").trim().toLowerCase())) {
    return { status: 400, error: "Choose one of the supervisor's research areas." };
  }
  const length = String(message || "").trim().length;
  if (length < 20 || length > 2000) {
    return { status: 400, error: "Message must be 20 to 2000 characters." };
  }
  if (pendingCount >= MAX_PENDING_PER_STUDENT) {
    return { status: 409, error: `You already have ${MAX_PENDING_PER_STUDENT} pending requests. Wait for a reply or withdraw one first.` };
  }
  return { status: 200, error: "" };
}

module.exports = { MAX_PENDING_PER_STUDENT, TRANSITIONS, canTransition, requestError };
