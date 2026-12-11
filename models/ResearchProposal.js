const mongoose = require("mongoose");

// Feature 3: research proposal submission.
const STATUSES = ["draft", "submitted", "revision_required", "accepted", "rejected"];

const LIMITS = {
  title: 200,
  researchProblem: 5000,
  objectives: 5000,
  methodology: 5000,
  expectedOutcome: 5000,
  feedback: 2000
};

const historySchema = new mongoose.Schema(
  {
    status: { type: String, enum: STATUSES, required: true },
    by: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    note: { type: String, trim: true, maxlength: LIMITS.feedback, default: "" },
    at: { type: Date, default: Date.now }
  },
  { _id: false }
);

const researchProposalSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    // Set when the proposal is submitted: the student's accepted supervisor from feature 7.
    reviewer: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null, index: true },
    title: {
      type: String,
      required: [true, "Give your proposal a title."],
      trim: true,
      maxlength: [LIMITS.title, `Title must be ${LIMITS.title} characters or fewer.`]
    },
    researchProblem: { type: String, trim: true, maxlength: LIMITS.researchProblem, default: "" },
    objectives: { type: String, trim: true, maxlength: LIMITS.objectives, default: "" },
    methodology: { type: String, trim: true, maxlength: LIMITS.methodology, default: "" },
    expectedOutcome: { type: String, trim: true, maxlength: LIMITS.expectedOutcome, default: "" },
    status: { type: String, enum: STATUSES, default: "draft", index: true },
    // The reviewer's latest feedback. Older feedback stays in history.
    feedback: { type: String, trim: true, maxlength: LIMITS.feedback, default: "" },
    submittedAt: { type: Date, default: null },
    reviewedAt: { type: Date, default: null },
    history: { type: [historySchema], default: [] }
  },
  { timestamps: true }
);

module.exports = mongoose.model("ResearchProposal", researchProposalSchema);
module.exports.STATUSES = STATUSES;
module.exports.LIMITS = LIMITS;
