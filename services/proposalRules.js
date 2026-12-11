// Rules for research proposals (feature 3), kept free of database code so they can be unit tested.

const STATUS_LABELS = {
  draft: "Draft",
  submitted: "Submitted",
  revision_required: "Revision Required",
  accepted: "Accepted",
  rejected: "Rejected"
};

const CONTENT_FIELDS = ["title", "researchProblem", "objectives", "methodology", "expectedOutcome"];

const FIELD_LABELS = {
  title: "Title",
  researchProblem: "Research problem",
  objectives: "Objectives",
  methodology: "Methodology",
  expectedOutcome: "Expected outcome"
};

const MAX_LENGTH = { title: 200, researchProblem: 5000, objectives: 5000, methodology: 5000, expectedOutcome: 5000 };
const MIN_TITLE = 5;
const MIN_SECTION = 30; // characters each section needs before the proposal can be submitted
const MAX_FEEDBACK = 2000;

// A student can change the text only before review or when the reviewer asked for changes.
const EDITABLE = ["draft", "revision_required"];

// Who may move a proposal from one status to another.
// actor is "student" (the author) or "supervisor" (the student's accepted supervisor it was sent to).
const TRANSITIONS = {
  student: { draft: ["submitted"], revision_required: ["submitted"] },
  supervisor: { submitted: ["revision_required", "accepted", "rejected"] }
};

function canEdit(status) {
  return EDITABLE.includes(status);
}

function canDelete(status) {
  return status === "draft";
}

function canTransition({ actor, from, to }) {
  const allowed = (TRANSITIONS[actor] && TRANSITIONS[actor][from]) || [];
  if (allowed.includes(to)) {
    return { ok: true, error: "" };
  }
  if (!STATUS_LABELS[to]) {
    return { ok: false, error: "Unknown status." };
  }
  if (actor === "student") {
    return { ok: false, error: `A proposal that is ${STATUS_LABELS[from]} cannot be submitted.` };
  }
  return { ok: false, error: `Only a submitted proposal can be reviewed. This one is ${STATUS_LABELS[from]}.` };
}

function cleanText(value) {
  return String(value == null ? "" : value)
    .replace(/\r\n/g, "\n")
    .trim();
}

// Cleans a create/edit form. Drafts may be incomplete, but every field has a maximum length
// and the title is always needed so the student can find the draft again.
// Returns { error, fields }.
function proposalFields(body = {}) {
  const fields = {};
  for (const key of CONTENT_FIELDS) {
    fields[key] = cleanText(body[key]);
    if (fields[key].length > MAX_LENGTH[key]) {
      return { error: `${FIELD_LABELS[key]} must be ${MAX_LENGTH[key]} characters or fewer.`, fields };
    }
  }
  fields.title = fields.title.replace(/\s+/g, " ");
  if (fields.title.length < MIN_TITLE) {
    return { error: `Title must be at least ${MIN_TITLE} characters.`, fields };
  }
  return { error: "", fields };
}

// Checks a proposal is complete before it goes to review. Returns "" when it is.
function submitError(proposal) {
  const { error } = proposalFields(proposal);
  if (error) {
    return error;
  }
  const missing = CONTENT_FIELDS.filter((key) => key !== "title" && cleanText(proposal[key]).length < MIN_SECTION);
  if (missing.length) {
    const names = missing.map((key) => FIELD_LABELS[key].toLowerCase()).join(", ");
    return `Write at least ${MIN_SECTION} characters for: ${names}.`;
  }
  return "";
}

// Feedback is required when the student has something to act on.
function reviewError({ status, feedback }) {
  const text = cleanText(feedback);
  if (text.length > MAX_FEEDBACK) {
    return `Feedback must be ${MAX_FEEDBACK} characters or fewer.`;
  }
  if (["revision_required", "rejected"].includes(status) && text.length < 10) {
    return status === "rejected"
      ? "Explain why the proposal is rejected (at least 10 characters)."
      : "Tell the student what to revise (at least 10 characters).";
  }
  return "";
}

module.exports = {
  STATUS_LABELS,
  CONTENT_FIELDS,
  FIELD_LABELS,
  MAX_LENGTH,
  MIN_TITLE,
  MIN_SECTION,
  MAX_FEEDBACK,
  TRANSITIONS,
  canEdit,
  canDelete,
  canTransition,
  proposalFields,
  submitError,
  reviewError
};
