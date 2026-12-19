const mongoose = require("mongoose");
const { CATEGORIES, LIMITS } = require("../services/notificationRules");

// Notification center: one message in a user's inbox.
const KEEP_DAYS = 90;

const notificationSchema = new mongoose.Schema(
  {
    recipient: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    // Who caused it (null for reminders sent by the app itself).
    actor: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    category: { type: String, enum: Object.keys(CATEGORIES), required: true },
    type: { type: String, required: true, maxlength: 40 },
    title: { type: String, required: true, trim: true, maxlength: LIMITS.title },
    message: { type: String, trim: true, maxlength: LIMITS.message, default: "" },
    link: { type: String, trim: true, maxlength: 200, default: "/notifications" },
    // The item it is about, for example a proposal or meeting id.
    refId: { type: mongoose.Schema.Types.ObjectId, default: null },
    readAt: { type: Date, default: null },
    emailedAt: { type: Date, default: null }
  },
  { timestamps: true }
);

notificationSchema.index({ recipient: 1, createdAt: -1 });
notificationSchema.index({ recipient: 1, readAt: 1 });
// MongoDB removes notifications automatically after 90 days.
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: KEEP_DAYS * 24 * 60 * 60 });

module.exports = mongoose.model("Notification", notificationSchema);
module.exports.KEEP_DAYS = KEEP_DAYS;
