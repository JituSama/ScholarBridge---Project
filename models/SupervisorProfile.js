const mongoose = require("mongoose");

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

// Feature 11: one weekly time window when the supervisor takes meetings (Asia/Dhaka time).
const windowSchema = new mongoose.Schema(
  {
    dayOfWeek: { type: Number, required: true, min: 0, max: 6 },
    startTime: { type: String, required: true, match: TIME },
    endTime: { type: String, required: true, match: TIME }
  },
  { _id: false }
);

// Professor-facing part of a research profile. Feature 4 (research portfolio)
// can extend this with skills, publications, projects, and experience.
const supervisorProfileSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    designation: { type: String, trim: true, maxlength: 80, default: "" },
    department: { type: String, trim: true, maxlength: 120, default: "" },
    researchAreas: {
      type: [{ type: String, trim: true, maxlength: 60 }],
      default: [],
      validate: { validator: (list) => list.length <= 15, message: "Add at most 15 research areas." }
    },
    bio: { type: String, trim: true, maxlength: 1500, default: "" },
    officeLocation: { type: String, trim: true, maxlength: 120, default: "" },
    acceptingStudents: { type: Boolean, default: true },
    maxStudents: { type: Number, min: 1, max: 50, default: 5 },
    // Feature 11: meeting scheduler settings
    slotMinutes: { type: Number, enum: [15, 20, 30, 45, 60], default: 30 },
    availability: { type: [windowSchema], default: [] }
  },
  { timestamps: true }
);

supervisorProfileSchema.index({ researchAreas: 1 });

module.exports = mongoose.model("SupervisorProfile", supervisorProfileSchema);
