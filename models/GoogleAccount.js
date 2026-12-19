const mongoose = require("mongoose");

// Feature 11: a user's linked Google account. The refresh token lets the server
// create, move and delete Google Calendar events (with Meet links) for this user.
// It is stored encrypted (see services/googleService.js) and never sent to the browser.
const googleAccountSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    googleId: { type: String, required: true },
    email: { type: String, required: true, trim: true, lowercase: true },
    refreshToken: { type: String, default: "", select: false },
    calendarAccess: { type: Boolean, default: false },
    // true when Google refused the saved token (Testing-mode tokens expire after 7 days).
    needsReconnect: { type: Boolean, default: false },
    connectedAt: { type: Date, default: Date.now }
  },
  { timestamps: true }
);

module.exports = mongoose.model("GoogleAccount", googleAccountSchema);
