const mongoose = require("mongoose");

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
    maxStudents: { type: Number, min: 1, max: 50, default: 5 }
  },
  { timestamps: true }
);

supervisorProfileSchema.index({ researchAreas: 1 });

module.exports = mongoose.model("SupervisorProfile", supervisorProfileSchema);
