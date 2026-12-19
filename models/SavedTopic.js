const mongoose = require("mongoose");

// Feature 12: a research topic a user saved on the Trends page.
const savedTopicSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    topic: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
    // Lower-case copy so "Deep Learning" and "deep learning" count as the same topic.
    topicKey: { type: String, required: true },
    range: { type: Number, enum: [5, 10, 20], default: 10 }
  },
  { timestamps: true }
);

savedTopicSchema.index({ user: 1, topicKey: 1 }, { unique: true });

module.exports = mongoose.model("SavedTopic", savedTopicSchema);
