const mongoose = require("mongoose");
const { STATUSES, LIMITS } = require("../services/milestoneRules");

// Supervisor dashboard: one step of a student's thesis, set by their supervisor.
// "Overdue" is not stored: it is worked out from dueDate and status.
const historySchema = new mongoose.Schema(
  {
    at: { type: Date, default: Date.now },
    by: { type: String, enum: ["student", "supervisor"], required: true },
    action: { type: String, required: true, maxlength: 30 },
    note: { type: String, trim: true, maxlength: LIMITS.studentNote, default: "" }
  },
  { _id: false }
);

const milestoneSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    supervisor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    title: { type: String, required: true, trim: true, minlength: LIMITS.title.min, maxlength: LIMITS.title.max },
    note: { type: String, trim: true, maxlength: LIMITS.note, default: "" },
    // Bangladesh date as YYYY-MM-DD, or "" for no due date.
    dueDate: { type: String, default: "", match: [/^(\d{4}-\d{2}-\d{2})?$/, "Due date must be YYYY-MM-DD."] },
    order: { type: Number, default: 0 },
    status: { type: String, enum: Object.keys(STATUSES), default: "not_started" },
    studentNote: { type: String, trim: true, maxlength: LIMITS.studentNote, default: "" },
    doneAt: { type: Date, default: null },
    confirmedAt: { type: Date, default: null },
    // Reminder bookkeeping, so "due soon" and "overdue" notifications go out once per due date.
    dueSoonNotifiedFor: { type: String, default: "" },
    overdueNotifiedFor: { type: String, default: "" },
    history: { type: [historySchema], default: [] }
  },
  { timestamps: true }
);

milestoneSchema.index({ supervisor: 1, student: 1, order: 1 });
milestoneSchema.index({ student: 1, order: 1 });
milestoneSchema.index({ status: 1, dueDate: 1 });

module.exports = mongoose.model("Milestone", milestoneSchema);
