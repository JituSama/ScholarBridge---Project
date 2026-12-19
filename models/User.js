const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 80
    },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      unique: true,
      maxlength: 254,
      match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/
    },
    passwordHash: {
      type: String,
      select: false
    },
    role: {
      type: String,
      enum: ["user", "supervisor", "admin"],
      default: "user"
    },
    // Feature 11: Google account id ("sub") when the user signs in with Google.
    googleId: {
      type: String,
      default: undefined
    },
    // Notification center: email alerts are off until the user turns them on.
    notificationPrefs: {
      email: { type: Boolean, default: false },
      categories: {
        proposals: { type: Boolean, default: true },
        supervision: { type: Boolean, default: true },
        meetings: { type: Boolean, default: true },
        teams: { type: Boolean, default: true },
        milestones: { type: Boolean, default: true }
      }
    }
  },
  { timestamps: true }
);

userSchema.index({ googleId: 1 }, { unique: true, sparse: true });

userSchema.set("toJSON", {
  transform(_doc, ret) {
    delete ret.passwordHash;
    return ret;
  }
});

module.exports = mongoose.model("User", userSchema);
