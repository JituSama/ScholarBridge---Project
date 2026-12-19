const ResearchProposal = require("../models/ResearchProposal");
const SupervisionRequest = require("../models/SupervisionRequest");
const { notify } = require("../services/notificationService");
const {
  STATUS_LABELS,
  canEdit,
  canDelete,
  canTransition,
  proposalFields,
  submitError,
  reviewError
} = require("../services/proposalRules");

const { STATUSES } = ResearchProposal;

const POPULATE = [
  { path: "student", select: "name email" },
  { path: "reviewer", select: "name email" },
  { path: "history.by", select: "name" }
];

function person(doc) {
  if (!doc || !doc._id) {
    return null;
  }
  return { id: String(doc._id), name: doc.name, email: doc.email };
}

function serializeProposal(doc, viewer) {
  const studentId = String(doc.student._id || doc.student);
  const viewerIs = String(viewer._id) === studentId ? "student" : "supervisor";
  return {
    id: String(doc._id),
    title: doc.title,
    researchProblem: doc.researchProblem,
    objectives: doc.objectives,
    methodology: doc.methodology,
    expectedOutcome: doc.expectedOutcome,
    status: doc.status,
    statusLabel: STATUS_LABELS[doc.status],
    feedback: doc.feedback,
    submittedAt: doc.submittedAt,
    reviewedAt: doc.reviewedAt,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    viewerIs,
    canEdit: viewerIs === "student" && canEdit(doc.status),
    canDelete: viewerIs === "student" && canDelete(doc.status),
    canReview: viewerIs === "supervisor" && doc.status === "submitted",
    student: person(doc.student),
    // The supervisor the proposal was sent to (null while it is a first draft).
    reviewer: person(doc.reviewer),
    history: (doc.history || []).map((h) => ({
      status: h.status,
      statusLabel: STATUS_LABELS[h.status],
      by: h.by && h.by.name ? h.by.name : "",
      note: h.note,
      at: h.at
    }))
  };
}

// Proposals this user may see: the ones they wrote, and sent proposals addressed to them
// as supervisor. Drafts stay private to the student.
function visibleFilter(user) {
  return { $or: [{ student: user._id }, { status: { $ne: "draft" }, reviewer: user._id }] };
}

// The student's accepted supervisor from feature 7, or null.
async function supervisorOf(studentId) {
  const accepted = await SupervisionRequest.findOne({ student: studentId, status: "accepted" })
    .sort({ decidedAt: -1 })
    .select("supervisor");
  return accepted ? accepted.supervisor : null;
}

async function findVisible(req) {
  return ResearchProposal.findOne({ _id: req.params.id, ...visibleFilter(req.user) });
}

async function listProposals(req, res, next) {
  try {
    const status = String(req.query.status || "");
    if (status && !STATUSES.includes(status)) {
      return res.status(400).json({ error: `status must be one of ${STATUSES.join(", ")}.` });
    }
    // view=mine: proposals I wrote. view=review: proposals sent to me. Default: both.
    const view = String(req.query.view || "");
    let scope = visibleFilter(req.user);
    if (view === "mine") {
      scope = { student: req.user._id };
    } else if (view === "review") {
      scope = { status: { $ne: "draft" }, reviewer: req.user._id };
    } else if (view) {
      return res.status(400).json({ error: "view must be mine or review." });
    }
    const filter = status ? { $and: [scope, { status }] } : scope;
    const [proposals, counts] = await Promise.all([
      ResearchProposal.find(filter).sort({ updatedAt: -1 }).populate(POPULATE),
      ResearchProposal.aggregate([{ $match: scope }, { $group: { _id: "$status", count: { $sum: 1 } } }])
    ]);
    const byStatus = Object.fromEntries(STATUSES.map((s) => [s, 0]));
    counts.forEach((row) => {
      byStatus[row._id] = row.count;
    });
    res.json({ counts: byStatus, results: proposals.map((doc) => serializeProposal(doc, req.user)) });
  } catch (error) {
    next(error);
  }
}

async function getProposal(req, res, next) {
  try {
    const proposal = await findVisible(req);
    if (!proposal) {
      return res.status(404).json({ error: "Proposal not found." });
    }
    await proposal.populate(POPULATE);
    res.json(serializeProposal(proposal, req.user));
  } catch (error) {
    next(error);
  }
}

async function createProposal(req, res, next) {
  try {
    const { error, fields } = proposalFields(req.body);
    if (error) {
      return res.status(400).json({ error });
    }
    const proposal = await ResearchProposal.create({
      ...fields,
      student: req.user._id,
      history: [{ status: "draft", by: req.user._id }]
    });
    await proposal.populate(POPULATE);
    res.status(201).json(serializeProposal(proposal, req.user));
  } catch (error) {
    next(error);
  }
}

async function updateProposal(req, res, next) {
  try {
    const proposal = await ResearchProposal.findOne({ _id: req.params.id, student: req.user._id });
    if (!proposal) {
      return res.status(404).json({ error: "Proposal not found." });
    }
    if (!canEdit(proposal.status)) {
      return res.status(409).json({ error: `A proposal that is ${STATUS_LABELS[proposal.status]} cannot be edited.` });
    }
    const { error, fields } = proposalFields(req.body);
    if (error) {
      return res.status(400).json({ error });
    }
    proposal.set(fields);
    await proposal.save();
    await proposal.populate(POPULATE);
    res.json(serializeProposal(proposal, req.user));
  } catch (error) {
    next(error);
  }
}

async function deleteProposal(req, res, next) {
  try {
    const proposal = await ResearchProposal.findOne({ _id: req.params.id, student: req.user._id });
    if (!proposal) {
      return res.status(404).json({ error: "Proposal not found." });
    }
    if (!canDelete(proposal.status)) {
      return res.status(409).json({ error: "Only drafts can be deleted. A sent proposal stays on record." });
    }
    await proposal.deleteOne();
    res.json({ deleted: true, id: String(proposal._id) });
  } catch (error) {
    next(error);
  }
}

async function submitProposal(req, res, next) {
  try {
    const proposal = await ResearchProposal.findOne({ _id: req.params.id, student: req.user._id });
    if (!proposal) {
      return res.status(404).json({ error: "Proposal not found." });
    }
    const check = canTransition({ actor: "student", from: proposal.status, to: "submitted" });
    if (!check.ok) {
      return res.status(409).json({ error: check.error });
    }
    const incomplete = submitError(proposal);
    if (incomplete) {
      return res.status(400).json({ error: incomplete });
    }
    // Proposals go to the student's accepted supervisor (feature 7). Looked up on each
    // submission, so a resubmitted proposal follows the student's current supervisor.
    const supervisor = await supervisorOf(req.user._id);
    if (!supervisor) {
      return res.status(409).json({ error: "You need an accepted supervisor before you can submit. Send a supervision request first." });
    }
    proposal.reviewer = supervisor;
    proposal.status = "submitted";
    proposal.submittedAt = new Date();
    proposal.history.push({ status: "submitted", by: req.user._id });
    await proposal.save();
    await notify({
      recipient: supervisor,
      actor: req.user._id,
      type: "proposal_submitted",
      refId: proposal._id,
      data: { actorName: req.user.name, title: proposal.title }
    });
    await proposal.populate(POPULATE);
    res.json(serializeProposal(proposal, req.user));
  } catch (error) {
    next(error);
  }
}

async function reviewProposal(req, res, next) {
  try {
    const proposal = await ResearchProposal.findOne({ _id: req.params.id, reviewer: req.user._id, status: { $ne: "draft" } });
    if (!proposal) {
      return res.status(404).json({ error: "Proposal not found." });
    }
    const to = String(req.body.status || "");
    const check = canTransition({ actor: "supervisor", from: proposal.status, to });
    if (!check.ok) {
      return res.status(400).json({ error: check.error });
    }
    const feedbackProblem = reviewError({ status: to, feedback: req.body.feedback });
    if (feedbackProblem) {
      return res.status(400).json({ error: feedbackProblem });
    }
    const feedback = String(req.body.feedback || "").trim();
    proposal.status = to;
    proposal.feedback = feedback;
    proposal.reviewedAt = new Date();
    proposal.history.push({ status: to, by: req.user._id, note: feedback });
    await proposal.save();
    await notify({
      recipient: proposal.student,
      actor: req.user._id,
      type: "proposal_reviewed",
      refId: proposal._id,
      data: { actorName: req.user.name, title: proposal.title, status: to, note: feedback }
    });
    await proposal.populate(POPULATE);
    res.json(serializeProposal(proposal, req.user));
  } catch (error) {
    next(error);
  }
}

module.exports = {
  listProposals,
  getProposal,
  createProposal,
  updateProposal,
  deleteProposal,
  submitProposal,
  reviewProposal,
  serializeProposal,
  visibleFilter
};
