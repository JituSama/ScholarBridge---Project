const mongoose = require("mongoose");

const paperSchema = new mongoose.Schema(
  {
    openAlexId: { type: String, required: true, unique: true, trim: true },
    doi: { type: String, trim: true, default: "" },
    title: { type: String, required: true, trim: true },
    authors: { type: [String], default: [] },
    year: { type: Number, default: null },
    publicationDate: { type: String, default: "" },
    type: { type: String, default: "article" },
    typeLabel: { type: String, default: "Journal Article" },
    journal: { type: String, default: "" },
    isOpenAccess: { type: Boolean, default: false },
    hasPdf: { type: Boolean, default: false },
    pdfUrl: { type: String, default: "" },
    landingUrl: { type: String, default: "" },
    citedByCount: { type: Number, default: null },
    abstract: { type: String, default: "" },
    language: { type: String, default: "" }
  },
  { timestamps: true }
);

module.exports = mongoose.model("Paper", paperSchema);
