const mongoose = require("mongoose");

// Feature 4: research portfolio, one per account (students and supervisors).
// For supervisor accounts, research interests and bio live in SupervisorProfile
// (researchAreas, bio) so they are never stored twice. Students keep theirs here.

const yearField = { type: Number, min: 1900, max: 2100, default: null };

const publicationSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 300 },
  authors: { type: String, trim: true, maxlength: 300, default: "" },
  venue: { type: String, trim: true, maxlength: 200, default: "" },
  year: yearField,
  url: { type: String, trim: true, maxlength: 500, default: "" }
});

const projectSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 200 },
  role: { type: String, trim: true, maxlength: 100, default: "" },
  description: { type: String, trim: true, maxlength: 2000, default: "" },
  url: { type: String, trim: true, maxlength: 500, default: "" },
  startYear: yearField,
  endYear: yearField
});

const experienceSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 120 },
  organization: { type: String, required: true, trim: true, maxlength: 150 },
  description: { type: String, trim: true, maxlength: 1500, default: "" },
  startYear: yearField,
  endYear: yearField
});

const portfolioSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    headline: { type: String, trim: true, maxlength: 160, default: "" },
    bio: { type: String, trim: true, maxlength: 1500, default: "" },
    researchInterests: { type: [{ type: String, trim: true, maxlength: 60 }], default: [] },
    skills: { type: [{ type: String, trim: true, maxlength: 40 }], default: [] },
    publications: { type: [publicationSchema], default: [] },
    projects: { type: [projectSchema], default: [] },
    experience: { type: [experienceSchema], default: [] }
  },
  { timestamps: true }
);

portfolioSchema.index({ researchInterests: 1 });
portfolioSchema.index({ skills: 1 });

module.exports = mongoose.model("Portfolio", portfolioSchema);
