// Unit tests for research team rules (feature 8). No database needed.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { normalizeSkills, opportunityFields, applyError, canTransition, matchingSkills } = require("../services/teamRules");
const TeamOpportunity = require("../models/TeamOpportunity");
const TeamApplication = require("../models/TeamApplication");

const id = () => new mongoose.Types.ObjectId();
const VALID = { title: "Bangla NLP team", description: "We are building a Bangla sentiment dataset.", researchArea: "NLP", requiredSkills: "Python, PyTorch", positions: 3 };

test("skills are trimmed, de-duplicated case-insensitively and limited", () => {
  assert.deepEqual(normalizeSkills(" Python , python, PyTorch ,, ").skills, ["Python", "PyTorch"]);
  assert.deepEqual(normalizeSkills(["R", "r", "SQL"]).skills, ["R", "SQL"]);
  assert.match(normalizeSkills(["x".repeat(41)]).error, /at most 40/);
  assert.match(normalizeSkills(Array.from({ length: 16 }, (_, i) => `s${i}`)).error, /at most 15/);
});

test("an opportunity needs a title, description and 1 to 20 positions", () => {
  const ok = opportunityFields(VALID);
  assert.equal(ok.error, "");
  assert.deepEqual(ok.fields.requiredSkills, ["Python", "PyTorch"]);
  assert.match(opportunityFields({ ...VALID, title: "abc" }).error, /Title/);
  assert.match(opportunityFields({ ...VALID, description: "too short" }).error, /Description/);
  assert.match(opportunityFields({ ...VALID, positions: 0 }).error, /positions/);
  assert.match(opportunityFields({ ...VALID, positions: 2.5 }).error, /positions/);
  assert.match(opportunityFields({ ...VALID, positions: 21 }).error, /positions/);
});

test("edits change only what is sent and never drop positions below the members", () => {
  assert.deepEqual(opportunityFields({ positions: 4 }, { partial: true, acceptedCount: 2 }).fields, { positions: 4 });
  assert.match(opportunityFields({ positions: 1 }, { partial: true, acceptedCount: 2 }).error, /already has 2 members/);
  assert.match(opportunityFields({}, { partial: true }).error, /Nothing to update/);
});

test("applying checks ownership, status, earlier applications, places and the motivation", () => {
  const owner = id();
  const opportunity = { owner, status: "open", positions: 2 };
  const motivation = "I have built sentiment models in Python before.";
  const base = { opportunity, applicantId: id(), motivation, existing: null, acceptedCount: 0 };
  assert.equal(applyError(base).error, "");
  assert.match(applyError({ ...base, applicantId: owner }).error, /your own/);
  assert.match(applyError({ ...base, opportunity: { ...opportunity, status: "closed" } }).error, /closed/);
  assert.match(applyError({ ...base, existing: { status: "pending" } }).error, /already applied/);
  assert.match(applyError({ ...base, existing: { status: "accepted" } }).error, /already a member/);
  assert.match(applyError({ ...base, existing: { status: "rejected" } }).error, /already decided/);
  assert.equal(applyError({ ...base, existing: { status: "withdrawn" } }).error, "", "can apply again after withdrawing");
  assert.equal(applyError({ ...base, existing: { status: "left" } }).error, "", "can apply again after leaving");
  assert.match(applyError({ ...base, acceptedCount: 2 }).error, /filled/);
  assert.match(applyError({ ...base, motivation: "short" }).error, /Motivation/);
});

test("owners decide and remove; applicants withdraw and leave", () => {
  assert.ok(canTransition({ actor: "owner", from: "pending", to: "accepted" }).ok);
  assert.ok(canTransition({ actor: "owner", from: "pending", to: "rejected" }).ok);
  assert.ok(canTransition({ actor: "owner", from: "accepted", to: "removed" }).ok);
  assert.ok(canTransition({ actor: "applicant", from: "pending", to: "withdrawn" }).ok);
  assert.ok(canTransition({ actor: "applicant", from: "accepted", to: "left" }).ok);
  assert.equal(canTransition({ actor: "applicant", from: "pending", to: "accepted" }).ok, false);
  assert.equal(canTransition({ actor: "owner", from: "rejected", to: "accepted" }).ok, false);
  assert.equal(canTransition({ actor: "owner", from: "pending", to: "bogus" }).ok, false);
});

test("matching skills ignore case", () => {
  assert.deepEqual(matchingSkills(["Python", "PyTorch", "SQL"], ["python", "sql", "Java"]), ["Python", "SQL"]);
});

test("models enforce status values and limits", () => {
  const opp = new TeamOpportunity({ owner: id(), title: "Team", description: "d", positions: 30, status: "paused" });
  const errs = opp.validateSync().errors;
  assert.ok(errs.positions && errs.status);
  const app = new TeamApplication({ opportunity: id(), applicant: id(), motivation: "x", status: "maybe" });
  assert.ok(app.validateSync().errors.status);
  assert.equal(new TeamApplication({}).status, "pending");
});
