const mongoose = require("mongoose");

const collectionSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    name: { type: String, required: true, trim: true, minlength: 1, maxlength: 80 },
    isDefault: { type: Boolean, default: false }
  },
  { timestamps: true }
);

collectionSchema.index({ user: 1, name: 1 }, { unique: true });

module.exports = mongoose.model("Collection", collectionSchema);
