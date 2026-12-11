const mongoose = require("mongoose");
const { NOTE_TAGS, MAX_TEXT, MAX_PAGE, MAX_PASSAGE } = require("../services/noteRules");

// A note a student writes about a paper in their library (feature 6).
// Linked to the SavedPaper (the student's copy) and to the shared Paper, so later
// features (research gap exploration) can query notes by tag together with paper abstracts.
const paperNoteSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    savedPaper: { type: mongoose.Schema.Types.ObjectId, ref: "SavedPaper", required: true },
    paper: { type: mongoose.Schema.Types.ObjectId, ref: "Paper", required: true },
    openAlexId: { type: String, required: true, trim: true },
    text: { type: String, required: true, trim: true, maxlength: MAX_TEXT },
    tags: { type: [{ type: String, enum: Object.keys(NOTE_TAGS) }], default: [] },
    page: { type: String, trim: true, maxlength: MAX_PAGE, default: "" },
    passage: { type: String, trim: true, maxlength: MAX_PASSAGE, default: "" }
  },
  { timestamps: true }
);

paperNoteSchema.index({ user: 1, savedPaper: 1, createdAt: -1 });
paperNoteSchema.index({ user: 1, tags: 1 });

module.exports = mongoose.model("PaperNote", paperNoteSchema);
