const mongoose = require("mongoose");

// Feature 11: a meeting between a student and their accepted supervisor.
// "Completed" is not stored: a confirmed meeting whose end time has passed is shown as completed.
const STATUSES = ["pending", "confirmed", "declined", "cancelled"];
const ACTIVE_STATUSES = ["pending", "confirmed"];
const MODES = ["online", "in_person"];
const ACTORS = ["student", "supervisor"];

const historySchema = new mongoose.Schema(
  {
    at: { type: Date, default: Date.now },
    by: { type: String, enum: ACTORS, required: true },
    action: { type: String, required: true, maxlength: 40 },
    note: { type: String, trim: true, maxlength: 500, default: "" },
    startAt: { type: Date, default: null }
  },
  { _id: false }
);

const meetingSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    supervisor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    startAt: { type: Date, required: true },
    endAt: { type: Date, required: true },
    topic: {
      type: String,
      required: [true, "Topic is required."],
      trim: true,
      minlength: [3, "Topic must be 3 to 150 characters."],
      maxlength: [150, "Topic must be 3 to 150 characters."]
    },
    note: { type: String, trim: true, maxlength: 1000, default: "" },
    mode: { type: String, enum: MODES, default: "online" },
    location: { type: String, trim: true, maxlength: 120, default: "" },
    status: { type: String, enum: STATUSES, default: "pending" },
    supervisorNote: { type: String, trim: true, maxlength: 500, default: "" },
    cancelReason: { type: String, trim: true, maxlength: 500, default: "" },
    cancelledBy: { type: String, enum: [...ACTORS, null], default: null },
    // A new time one side has asked for; the other side accepts or rejects it.
    proposal: {
      type: new mongoose.Schema(
        {
          startAt: { type: Date, required: true },
          endAt: { type: Date, required: true },
          by: { type: String, enum: ACTORS, required: true },
          note: { type: String, trim: true, maxlength: 500, default: "" },
          at: { type: Date, default: Date.now }
        },
        { _id: false }
      ),
      default: null
    },
    // Google Calendar event on the supervisor's calendar (the student is invited to it).
    google: {
      eventId: { type: String, default: "" },
      meetLink: { type: String, default: "" },
      htmlLink: { type: String, default: "" },
      syncedAt: { type: Date, default: null },
      error: { type: String, default: "" }
    },
    history: { type: [historySchema], default: [] },
    // Notification center: when the 24-hour reminder went out (cleared when the time changes).
    reminderSentAt: { type: Date, default: null },
    // true while pending or confirmed. Kept in sync before validation so the
    // partial unique index below blocks two live bookings of the same slot.
    active: { type: Boolean, default: true }
  },
  { timestamps: true }
);

meetingSchema.pre("validate", function syncActive(next) {
  this.active = ACTIVE_STATUSES.includes(this.status);
  next();
});

meetingSchema.index({ supervisor: 1, startAt: 1 }, { unique: true, partialFilterExpression: { active: true } });
meetingSchema.index({ supervisor: 1, status: 1, startAt: 1 });

module.exports = mongoose.model("Meeting", meetingSchema);
module.exports.STATUSES = STATUSES;
module.exports.ACTIVE_STATUSES = ACTIVE_STATUSES;
module.exports.MODES = MODES;
