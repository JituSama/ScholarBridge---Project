// Rules for research team opportunities and applications (feature 8), kept free of database code so they can be unit tested.

const TEAM_ROLES = ["user", "supervisor"]; // students and supervisors can both create and join teams

const OPP_STATUSES = { open: "Open", closed: "Closed" };

const APP_STATUSES = {
  pending: "Pending",
  accepted: "Member",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
  left: "Left team",
  removed: "Removed"
};

const LIMITS = {
  title: { min: 5, max: 150 },
  description: { min: 20, max: 5000 },
  researchArea: { max: 80 },
  skill: { max: 40 },
  skills: { max: 15 },
  positions: { min: 1, max: 20 },
  motivation: { min: 20, max: 2000 },
  note: { max: 1000 }
};

// Who may move an application from one status to another.
// actor is "owner" (created the opportunity) or "applicant".
const TRANSITIONS = {
  owner: { pending: ["accepted", "rejected"], accepted: ["removed"] },
  applicant: { pending: ["withdrawn"], accepted: ["left"] }
};

function cleanText(value) {
  return String(value == null ? "" : value)
    .replace(/\r\n/g, "\n")
    .trim();
}

// Skills come as an array or a comma-separated string. Keeps the first spelling of each, case-insensitively.
function normalizeSkills(value) {
  const list = Array.isArray(value) ? value : String(value == null ? "" : value).split(",");
  const seen = new Set();
  const skills = [];
  for (const raw of list) {
    const skill = cleanText(raw).replace(/\s+/g, " ");
    if (!skill) continue;
    if (skill.length > LIMITS.skill.max) {
      return { skills: [], error: `Each skill can be at most ${LIMITS.skill.max} characters.` };
    }
    const key = skill.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    skills.push(skill);
  }
  if (skills.length > LIMITS.skills.max) {
    return { skills: [], error: `List at most ${LIMITS.skills.max} skills.` };
  }
  return { skills, error: "" };
}

// Validates an opportunity for create (partial = false) or edit (partial = true).
// acceptedCount stops an edit from lowering positions below the current number of members.
function opportunityFields(body = {}, { partial = false, acceptedCount = 0 } = {}) {
  const fields = {};
  const has = (key) => Object.prototype.hasOwnProperty.call(body, key);

  if (!partial || has("title")) {
    const title = cleanText(body.title).replace(/\s+/g, " ");
    if (title.length < LIMITS.title.min || title.length > LIMITS.title.max) {
      return { error: `Title must be ${LIMITS.title.min} to ${LIMITS.title.max} characters.` };
    }
    fields.title = title;
  }
  if (!partial || has("description")) {
    const description = cleanText(body.description);
    if (description.length < LIMITS.description.min || description.length > LIMITS.description.max) {
      return { error: `Description must be ${LIMITS.description.min} to ${LIMITS.description.max} characters.` };
    }
    fields.description = description;
  }
  if (!partial || has("researchArea")) {
    const researchArea = cleanText(body.researchArea).replace(/\s+/g, " ");
    if (researchArea.length > LIMITS.researchArea.max) {
      return { error: `Research area can be at most ${LIMITS.researchArea.max} characters.` };
    }
    fields.researchArea = researchArea;
  }
  if (!partial || has("requiredSkills")) {
    const { skills, error } = normalizeSkills(body.requiredSkills);
    if (error) return { error };
    fields.requiredSkills = skills;
  }
  if (!partial || has("positions")) {
    const positions = Number(body.positions);
    if (!Number.isInteger(positions) || positions < LIMITS.positions.min || positions > LIMITS.positions.max) {
      return { error: `Available positions must be a whole number from ${LIMITS.positions.min} to ${LIMITS.positions.max}.` };
    }
    if (positions < acceptedCount) {
      return { error: `This team already has ${acceptedCount} members, so it needs at least ${acceptedCount} positions.` };
    }
    fields.positions = positions;
  }
  if (partial && !Object.keys(fields).length) {
    return { error: "Nothing to update." };
  }
  return { fields, error: "" };
}

// Checks before someone applies. existing is their earlier application to this opportunity, if any.
function applyError({ opportunity, applicantId, motivation, existing, acceptedCount }) {
  if (String(opportunity.owner) === String(applicantId)) {
    return { status: 400, error: "You cannot apply to your own opportunity." };
  }
  if (opportunity.status !== "open") {
    return { status: 409, error: "This opportunity is closed." };
  }
  if (existing && ["pending", "accepted"].includes(existing.status)) {
    return {
      status: 409,
      error: existing.status === "pending" ? "You have already applied. Wait for the owner's decision." : "You are already a member of this team."
    };
  }
  if (existing && ["rejected", "removed"].includes(existing.status)) {
    return { status: 409, error: "The owner has already decided on your application to this team." };
  }
  if (acceptedCount >= opportunity.positions) {
    return { status: 409, error: "All positions on this team are filled." };
  }
  const text = cleanText(motivation);
  if (text.length < LIMITS.motivation.min || text.length > LIMITS.motivation.max) {
    return { status: 400, error: `Motivation must be ${LIMITS.motivation.min} to ${LIMITS.motivation.max} characters.` };
  }
  return { status: 200, error: "" };
}

function canTransition({ actor, from, to }) {
  const allowed = (TRANSITIONS[actor] && TRANSITIONS[actor][from]) || [];
  if (allowed.includes(to)) {
    return { ok: true, error: "" };
  }
  if (!APP_STATUSES[to]) {
    return { ok: false, error: "Unknown status." };
  }
  return { ok: false, error: `This application is ${APP_STATUSES[from] || from}, so it cannot be changed to ${APP_STATUSES[to]}.` };
}

// Case-insensitive overlap between what the team needs and what the applicant lists.
function matchingSkills(required = [], offered = []) {
  const have = new Set(offered.map((s) => String(s).toLowerCase()));
  return required.filter((s) => have.has(String(s).toLowerCase()));
}

module.exports = {
  TEAM_ROLES,
  OPP_STATUSES,
  APP_STATUSES,
  LIMITS,
  cleanText,
  normalizeSkills,
  opportunityFields,
  applyError,
  canTransition,
  matchingSkills
};
