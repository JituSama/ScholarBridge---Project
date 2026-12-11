const { test } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const ResearchProposal = require("../models/ResearchProposal");
const { registrationFields } = require("../controllers/authController");
const {
  canEdit,
  canDelete,
  canTransition,
  proposalFields,
  submitError,
  reviewError,
  MIN_SECTION
} = require("../services/proposalRules");

const id = () => new mongoose.Types.ObjectId();
const section = (text) => `${text} `.repeat(Math.ceil(MIN_SECTION / (text.length + 1)) + 1).trim();

const COMPLETE = {
  title: "Bangla sentiment analysis",
  researchProblem: section("Few labelled Bangla datasets exist."),
  objectives: section("Build a dataset and a baseline model."),
  methodology: section("Collect posts, annotate, fine-tune a transformer."),
  expectedOutcome: section("A public dataset and an evaluated model.")
};

test("sign-up can create a student or a supervisor, never an admin", () => {
  const base = { name: "Ada", email: "ada@example.com", passwordHash: "hash" };
  assert.equal(registrationFields(base).role, "user");
  assert.equal(registrationFields({ ...base, role: "supervisor" }).role, "supervisor");
  assert.equal(registrationFields({ ...base, role: "admin" }).role, "user");
  assert.equal(registrationFields({ ...base, role: "owner" }).role, "user");
});

test("ResearchProposal starts as a draft and only allows the five statuses", async () => {
  const proposal = new ResearchProposal({ student: id(), title: "A title" });
  await proposal.validate();
  assert.equal(proposal.status, "draft");
  assert.equal(proposal.reviewer, null);
  assert.deepEqual(ResearchProposal.STATUSES, ["draft", "submitted", "revision_required", "accepted", "rejected"]);
  proposal.status = "pending";
  await assert.rejects(proposal.validate());
  assert.ok(new ResearchProposal({ student: id() }).validateSync().errors.title);
});

test("students edit drafts and revisions only; only drafts can be deleted", () => {
  assert.equal(canEdit("draft"), true);
  assert.equal(canEdit("revision_required"), true);
  for (const status of ["submitted", "accepted", "rejected"]) {
    assert.equal(canEdit(status), false, status);
  }
  assert.equal(canDelete("draft"), true);
  assert.equal(canDelete("revision_required"), false);
});

test("status rules: students submit, supervisors decide, decisions are final", () => {
  assert.equal(canTransition({ actor: "student", from: "draft", to: "submitted" }).ok, true);
  assert.equal(canTransition({ actor: "student", from: "revision_required", to: "submitted" }).ok, true);
  assert.equal(canTransition({ actor: "student", from: "submitted", to: "submitted" }).ok, false);
  assert.equal(canTransition({ actor: "student", from: "draft", to: "accepted" }).ok, false);
  for (const to of ["accepted", "rejected", "revision_required"]) {
    assert.equal(canTransition({ actor: "supervisor", from: "submitted", to }).ok, true, to);
  }
  assert.match(canTransition({ actor: "supervisor", from: "draft", to: "accepted" }).error, /Only a submitted proposal/);
  assert.match(canTransition({ actor: "supervisor", from: "accepted", to: "rejected" }).error, /Accepted/);
  assert.equal(canTransition({ actor: "supervisor", from: "submitted", to: "maybe" }).ok, false);
});

test("proposalFields cleans the form and keeps drafts flexible", () => {
  const { error, fields } = proposalFields({ title: "  Bangla   sentiment ", objectives: " one\r\ntwo ", extra: "x" });
  assert.equal(error, "");
  assert.equal(fields.title, "Bangla sentiment");
  assert.equal(fields.objectives, "one\ntwo");
  assert.equal(fields.methodology, "");
  assert.equal("extra" in fields, false);
  assert.match(proposalFields({ title: "abc" }).error, /at least 5/);
  assert.match(proposalFields({ title: "Valid title", methodology: "x".repeat(5001) }).error, /Methodology must be 5000/);
});

test("submitError needs every section before review", () => {
  assert.equal(submitError(COMPLETE), "");
  const missing = submitError({ ...COMPLETE, methodology: "", expectedOutcome: "short" });
  assert.match(missing, /methodology, expected outcome/);
  assert.doesNotMatch(missing, /objectives/);
});

test("reviewError requires feedback for revisions and rejections", () => {
  assert.equal(reviewError({ status: "accepted", feedback: "" }), "");
  assert.match(reviewError({ status: "revision_required", feedback: "" }), /what to revise/);
  assert.match(reviewError({ status: "rejected", feedback: "no" }), /why/);
  assert.equal(reviewError({ status: "rejected", feedback: "Out of scope for this term." }), "");
  assert.match(reviewError({ status: "accepted", feedback: "x".repeat(2001) }), /2000/);
});
