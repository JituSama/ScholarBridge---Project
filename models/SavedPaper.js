const mongoose = require("mongoose");

const savedPaperSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    paper: { type: mongoose.Schema.Types.ObjectId, ref: "Paper", required: true },
    openAlexId: { type: String, required: true, trim: true },
    libraryCollection: { type: mongoose.Schema.Types.ObjectId, ref: "Collection", default: null },
    // Feature 6: where the student is in reading this paper.
    readingStatus: { type: String, enum: ["to_read", "reading", "reviewed"], default: "to_read" }
  },
  { timestamps: true }
);

savedPaperSchema.index({ user: 1, openAlexId: 1 }, { unique: true });
savedPaperSchema.index({ user: 1, libraryCollection: 1 });

module.exports = mongoose.model("SavedPaper", savedPaperSchema);
