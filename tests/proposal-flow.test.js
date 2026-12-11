// End-to-end research proposal flow (feature 3) over HTTP against a real MongoDB.
// Skipped unless TEST_MONGODB_URI is set. Use a throwaway database: it is dropped at the start and end.
//   TEST_MONGODB_URI=mongodb://127.0.0.1:27017/scholarbridge_test npm test
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

// Own database (name + "_proposals"), because node --test runs the flow files in parallel.
const uri = process.env.TEST_MONGODB_URI && process.env.TEST_MONGODB_URI.replace(/\/([^/?]+)(\?|$)/, "/$1_proposals$2");
const skip = uri ? false : "set TEST_MONGODB_URI to run the proposal flow against MongoDB";

let server;
let base;

async function call(path, { token, method = "GET", body } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${base}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

async function register(name, email, role) {
  const res = await call("/api/auth/register", { method: "POST", body: { name, email, password: "Password123", role } });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  return res.data;
}

const LONG = " This sentence pads the section past the thirty character minimum.";
const DRAFT = { title: "Bangla sentiment analysis", researchProblem: "Few labelled Bangla datasets exist." };
const COMPLETE = {
  title: "Bangla sentiment analysis",
  researchProblem: `Few labelled Bangla datasets exist.${LONG}`,
  objectives: `Build a dataset and a baseline model.${LONG}`,
  methodology: `Collect posts, annotate them, fine-tune a transformer.${LONG}`,
  expectedOutcome: `A public dataset and an evaluated model.${LONG}`
};

before(async () => {
  if (skip) return;
  process.env.JWT_SECRET = process.env.JWT_SECRET || "proposal-flow-test-secret-32-chars!";
  await mongoose.connect(uri);
  await mongoose.connection.dropDatabase();
  await Promise.all(["User", "SupervisionRequest", "SupervisorProfile", "ResearchProposal"].map((name) => require(`../models/${name}`).init()));
  const app = require("../app");
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (skip) return;
  server?.close();
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

test("students submit proposals to their supervisor, who reviews them", { skip }, async () => {
  // Supervisors sign up directly and get a profile straight away.
  const prof = await register("Dr. Ahmed", "ahmed@example.com", "supervisor");
  assert.equal(prof.user.role, "supervisor");
  const other = await register("Dr. Hossain", "hossain@example.com", "supervisor");
  const stu = await register("Student One", "stu1@example.com");
  assert.equal(stu.user.role, "user");
  const stu2 = await register("Student Two", "stu2@example.com");
  const sneaky = await register("Sneaky", "sneaky@example.com", "admin");
  assert.equal(sneaky.user.role, "user", "sign-up cannot create admins");

  let res = await call("/api/supervisors?q=ahmed");
  assert.equal(res.data.total, 1, "new supervisor is listed");

  // Supervisors do not write proposals; titles are checked.
  res = await call("/api/proposals", { token: prof.token, method: "POST", body: DRAFT });
  assert.equal(res.status, 403);
  res = await call("/api/proposals", { token: stu.token, method: "POST", body: { title: "abc" } });
  assert.equal(res.status, 400);

  // A student saves an incomplete draft and edits it.
  res = await call("/api/proposals", { token: stu.token, method: "POST", body: DRAFT });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  const proposal = res.data;
  assert.equal(proposal.status, "draft");
  assert.equal(proposal.canEdit, true);

  // Incomplete proposals cannot be submitted; nor can anything without an accepted supervisor.
  res = await call(`/api/proposals/${proposal.id}/submit`, { token: stu.token, method: "POST" });
  assert.equal(res.status, 400);
  assert.match(res.data.error, /objectives/);
  res = await call(`/api/proposals/${proposal.id}`, { token: stu.token, method: "PUT", body: COMPLETE });
  assert.equal(res.status, 200);
  res = await call(`/api/proposals/${proposal.id}/submit`, { token: stu.token, method: "POST" });
  assert.equal(res.status, 409);
  assert.match(res.data.error, /accepted supervisor/);

  // Drafts are private.
  res = await call(`/api/proposals/${proposal.id}`, { token: stu2.token });
  assert.equal(res.status, 404);
  res = await call(`/api/proposals/${proposal.id}`, { token: prof.token });
  assert.equal(res.status, 404);

  // Dr. Ahmed takes Student One on (feature 7).
  await call("/api/supervisors/me/profile", { token: prof.token, method: "PUT", body: { researchAreas: "NLP" } });
  res = await call("/api/supervision-requests", {
    token: stu.token,
    method: "POST",
    body: { supervisorId: prof.user.id, researchArea: "NLP", message: "I would like to research low-resource NLP for Bangla." }
  });
  assert.equal(res.status, 201);
  res = await call(`/api/supervision-requests/${res.data.id}/status`, { token: prof.token, method: "PATCH", body: { status: "accepted" } });
  assert.equal(res.status, 200);

  // Now it goes to Dr. Ahmed and is locked.
  res = await call(`/api/proposals/${proposal.id}/submit`, { token: stu.token, method: "POST" });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal(res.data.status, "submitted");
  assert.equal(res.data.reviewer.name, "Dr. Ahmed");
  assert.ok(res.data.submittedAt);
  res = await call(`/api/proposals/${proposal.id}`, { token: stu.token, method: "PUT", body: COMPLETE });
  assert.equal(res.status, 409);
  res = await call(`/api/proposals/${proposal.id}`, { token: stu.token, method: "DELETE" });
  assert.equal(res.status, 409);

  // Only the student's own supervisor reviews it, and only supervisors review.
  res = await call(`/api/proposals/${proposal.id}/review`, { token: other.token, method: "PATCH", body: { status: "accepted" } });
  assert.equal(res.status, 404);
  res = await call(`/api/proposals/${proposal.id}/review`, { token: stu.token, method: "PATCH", body: { status: "accepted" } });
  assert.equal(res.status, 403);
  res = await call("/api/proposals?view=review", { token: other.token });
  assert.equal(res.data.results.length, 0);
  res = await call("/api/proposals?view=review&status=submitted", { token: prof.token });
  assert.equal(res.data.results.length, 1);
  assert.equal(res.data.results[0].canReview, true);
  assert.equal(res.data.results[0].viewerIs, "supervisor");

  // Revision needs feedback.
  res = await call(`/api/proposals/${proposal.id}/review`, { token: prof.token, method: "PATCH", body: { status: "revision_required" } });
  assert.equal(res.status, 400);
  res = await call(`/api/proposals/${proposal.id}/review`, {
    token: prof.token,
    method: "PATCH",
    body: { status: "revision_required", feedback: "Narrow the scope to one platform." }
  });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal(res.data.status, "revision_required");

  // The student sees the feedback, edits, and resubmits.
  res = await call(`/api/proposals?view=mine&status=revision_required`, { token: stu.token });
  assert.equal(res.data.results[0].feedback, "Narrow the scope to one platform.");
  assert.equal(res.data.results[0].canEdit, true);
  res = await call(`/api/proposals/${proposal.id}`, { token: stu.token, method: "PUT", body: { ...COMPLETE, title: "Bangla sentiment analysis on Facebook" } });
  assert.equal(res.status, 200);
  res = await call(`/api/proposals/${proposal.id}/submit`, { token: stu.token, method: "POST" });
  assert.equal(res.data.status, "submitted");

  // Accepted is final.
  res = await call(`/api/proposals/${proposal.id}/review`, { token: prof.token, method: "PATCH", body: { status: "accepted", feedback: "Good. Start with the data." } });
  assert.equal(res.data.status, "accepted");
  res = await call(`/api/proposals/${proposal.id}/review`, { token: prof.token, method: "PATCH", body: { status: "rejected", feedback: "Changed my mind." } });
  assert.equal(res.status, 400);

  res = await call("/api/proposals?view=mine", { token: stu.token });
  assert.equal(res.data.counts.accepted, 1);
  const history = res.data.results[0].history.map((h) => h.status);
  assert.deepEqual(history, ["draft", "submitted", "revision_required", "submitted", "accepted"]);

  // Drafts can be deleted.
  res = await call("/api/proposals", { token: stu.token, method: "POST", body: { title: "Second idea" } });
  res = await call(`/api/proposals/${res.data.id}`, { token: stu.token, method: "DELETE" });
  assert.equal(res.status, 200);

  for (const page of ["/proposals", "/register"]) {
    const html = await fetch(`${base}${page}`);
    assert.equal(html.status, 200, page);
  }
});
