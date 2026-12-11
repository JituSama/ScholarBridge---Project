// Unit tests for paper notes and reading status rules (feature 6). No database needed.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { noteFields, normalizeTags, readingStatusError, MAX_TEXT } = require("../services/noteRules");
const PaperNote = require("../models/PaperNote");
const SavedPaper = require("../models/SavedPaper");

test("tags accept keys or labels, drop duplicates and reject unknown tags", () => {
  assert.deepEqual(normalizeTags(["Methodology", "future work", "future_work"]).tags, ["methodology", "future_work"]);
  assert.deepEqual(normalizeTags("Limitation, Findings").tags, ["limitation", "findings"]);
  assert.deepEqual(normalizeTags(undefined).tags, []);
  assert.match(normalizeTags(["Background"]).error, /Unknown tag/);
});

test("a new note needs text; page and passage are optional and limited", () => {
  assert.match(noteFields({ text: "   " }).error, /Write the note/);
  const ok = noteFields({ text: " Uses BERT. ", tags: ["Methodology"] });
  assert.equal(ok.error, "");
  assert.deepEqual(ok.fields, { text: "Uses BERT.", tags: ["methodology"], page: "", passage: "" });
  assert.match(noteFields({ text: "x".repeat(MAX_TEXT + 1) }).error, /at most/);
  assert.match(noteFields({ text: "ok", page: "p".repeat(41) }).error, /page reference/);
  assert.match(noteFields({ text: "ok", passage: "p".repeat(1001) }).error, /passage/);
});

test("an update changes only the fields sent", () => {
  assert.deepEqual(noteFields({ tags: ["limitation"] }, { partial: true }).fields, { tags: ["limitation"] });
  assert.match(noteFields({}, { partial: true }).error, /Nothing to update/);
  assert.match(noteFields({ text: "" }, { partial: true }).error, /Write the note/);
});

test("reading status is To Read, Reading or Reviewed", () => {
  for (const status of ["to_read", "reading", "reviewed"]) assert.equal(readingStatusError(status), "");
  assert.match(readingStatusError("done"), /must be one of/);
});

test("models default and validate reading status and tags", () => {
  const saved = new SavedPaper({});
  assert.equal(saved.readingStatus, "to_read");
  saved.readingStatus = "finished";
  assert.ok(saved.validateSync().errors.readingStatus);
  const note = new PaperNote({ tags: ["future_work", "nonsense"] });
  const errors = note.validateSync().errors;
  assert.ok(errors["tags.1"]);
  assert.ok(errors.text && errors.savedPaper && errors.user);
});
