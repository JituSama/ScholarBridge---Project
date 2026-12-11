const mongoose = require("mongoose");
const { APP_STATUSES, LIMITS } = require("../services/teamRules");

// Feature 8: an application to join a research team. "accepted" means the applicant is a member.
const teamApplicationSchema = new mongoose.Schema(
  {
    opportunity: { type: mongoose.Schema.Types.ObjectId, ref: "TeamOpportunity", required: true },
    applicant: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    motivation: { type: String, required: true, trim: true, maxlength: LIMITS.motivation.max },
    status: { type: String, enum: Object.keys(APP_STATUSES), default: "pending" },
    decisionNote: { type: String, trim: true, maxlength: LIMITS.note.max, default: "" },
    decidedAt: { type: Date, default: null }
  },
  { timestamps: true }
);

// One application per person per opportunity; a withdrawn one is reopened when they apply again.
teamApplicationSchema.index({ opportunity: 1, applicant: 1 }, { unique: true });
teamApplicationSchema.index({ applicant: 1, updatedAt: -1 });
teamApplicationSchema.index({ opportunity: 1, status: 1 });

module.exports = mongoose.model("TeamApplication", teamApplicationSchema);
