const mongoose = require("mongoose");

const STATUSES = ["pending", "accepted", "rejected", "withdrawn"];

const supervisionRequestSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    supervisor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    researchArea: { type: String, required: [true, "Choose a research area."], trim: true, maxlength: 60 },
    message: {
      type: String,
      required: [true, "Write a message about your research interests."],
      trim: true,
      minlength: [20, "Message must be at least 20 characters."],
      maxlength: [2000, "Message must be 2000 characters or fewer."]
    },
    status: { type: String, enum: STATUSES, default: "pending" },
    decisionNote: { type: String, trim: true, maxlength: 1000, default: "" },
    decidedAt: { type: Date, default: null },
    // true while pending. Kept in sync before validation so the partial unique
    // index below allows only one open request per student and supervisor.
    open: { type: Boolean, default: true }
  },
  { timestamps: true }
);

supervisionRequestSchema.pre("validate", function syncOpen(next) {
  this.open = this.status === "pending";
  next();
});

supervisionRequestSchema.index(
  { student: 1, supervisor: 1 },
  { unique: true, partialFilterExpression: { open: true } }
);

module.exports = mongoose.model("SupervisionRequest", supervisionRequestSchema);
module.exports.STATUSES = STATUSES;
