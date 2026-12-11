const mongoose = require("mongoose");
const { LIMITS } = require("../services/teamRules");

// Feature 8: a research team opportunity that a student or supervisor opens for others to join.
// Members are the accepted TeamApplications, so they are never stored twice.
const teamOpportunitySchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    title: { type: String, required: true, trim: true, minlength: LIMITS.title.min, maxlength: LIMITS.title.max },
    description: { type: String, required: true, trim: true, maxlength: LIMITS.description.max },
    researchArea: { type: String, trim: true, maxlength: LIMITS.researchArea.max, default: "" },
    requiredSkills: {
      type: [{ type: String, trim: true, maxlength: LIMITS.skill.max }],
      default: [],
      validate: { validator: (list) => list.length <= LIMITS.skills.max, message: `List at most ${LIMITS.skills.max} skills.` }
    },
    positions: { type: Number, required: true, min: LIMITS.positions.min, max: LIMITS.positions.max },
    status: { type: String, enum: ["open", "closed"], default: "open" }
  },
  { timestamps: true }
);

teamOpportunitySchema.index({ status: 1, createdAt: -1 });
teamOpportunitySchema.index({ owner: 1, createdAt: -1 });
teamOpportunitySchema.index({ requiredSkills: 1 });

module.exports = mongoose.model("TeamOpportunity", teamOpportunitySchema);
