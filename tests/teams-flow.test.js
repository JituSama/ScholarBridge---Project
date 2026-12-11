// End-to-end research team flow (feature 8) over HTTP against a real MongoDB.
// Skipped unless TEST_MONGODB_URI is set. Use a throwaway database: it is dropped at the start and end.
//   TEST_MONGODB_URI=mongodb://127.0.0.1:27017/scholarbridge_test npm test
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

// Own database (name + "_teams"), because node --test runs the flow files in parallel.
const uri = process.env.TEST_MONGODB_URI && process.env.TEST_MONGODB_URI.replace(/\/([^/?]+)(\?|$)/, "/$1_teams$2");
const skip = uri ? false : "set TEST_MONGODB_URI to run the research team flow against MongoDB";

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

const MOTIVATION = "I have worked on Bangla text classification in my CSE courses.";

before(async () => {
  if (skip) return;
  process.env.JWT_SECRET = process.env.JWT_SECRET || "teams-flow-test-secret-32-characters!";
  await mongoose.connect(uri);
  await mongoose.connection.dropDatabase();
  await Promise.all(["User", "Portfolio", "SupervisorProfile", "TeamOpportunity", "TeamApplication"].map((name) => require(`../models/${name}`).init()));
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

test("students and supervisors run research teams end to end", { skip }, async () => {
  const prof = await register("Dr. Ahmed", "ahmed@example.com", "supervisor");
  const alice = await register("Alice", "alice@example.com");
  const bob = await register("Bob", "bob@example.com");
  const carol = await register("Carol", "carol@example.com");

  // Signed-out users cannot see teams.
  let res = await call("/api/teams");
  assert.equal(res.status, 401);

  // Alice fills in her portfolio so owners can judge her.
  res = await call("/api/portfolios/me", { token: alice.token, method: "PUT", body: { headline: "CSE undergrad", skills: ["python", "Data annotation"], researchInterests: ["NLP"] } });
  assert.equal(res.status, 200, JSON.stringify(res.data));

  // A supervisor creates an opportunity; validation runs.
  res = await call("/api/teams", { token: prof.token, method: "POST", body: { title: "abc", description: "short", positions: 0 } });
  assert.equal(res.status, 400);
  res = await call("/api/teams", {
    token: prof.token,
    method: "POST",
    body: { title: "Bangla fake-news detection", description: "Build a dataset and models to detect fake news in Bangla.", researchArea: "NLP", requiredSkills: "Python, PyTorch", positions: 1 }
  });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  const opp = res.data;
  assert.equal(opp.isOwner, true);
  assert.equal(opp.openPlaces, 1);

  // A student creates one too.
  res = await call("/api/teams", { token: bob.token, method: "POST", body: { title: "Climate data study group", description: "Reading group on climate data analysis with R.", requiredSkills: ["R"], positions: 3 } });
  assert.equal(res.status, 201);
  const bobOpp = res.data;

  // Browse and filter.
  res = await call("/api/teams", { token: carol.token });
  assert.equal(res.data.total, 2);
  assert.ok(res.data.skills.some((s) => s.name === "Python"));
  res = await call("/api/teams?skill=pytorch", { token: carol.token });
  assert.deepEqual(res.data.results.map((o) => o.id), [opp.id]);
  res = await call("/api/teams?q=climate", { token: carol.token });
  assert.deepEqual(res.data.results.map((o) => o.id), [bobOpp.id]);
  res = await call("/api/teams?mine=1&status=all", { token: bob.token });
  assert.deepEqual(res.data.results.map((o) => o.id), [bobOpp.id]);

  // Applying: owners cannot apply to their own; motivation is checked; no double applications.
  res = await call(`/api/teams/${opp.id}/applications`, { token: prof.token, method: "POST", body: { motivation: MOTIVATION } });
  assert.equal(res.status, 400);
  res = await call(`/api/teams/${opp.id}/applications`, { token: alice.token, method: "POST", body: { motivation: "hi" } });
  assert.equal(res.status, 400);
  res = await call(`/api/teams/${opp.id}/applications`, { token: alice.token, method: "POST", body: { motivation: MOTIVATION } });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  const aliceApp = res.data;
  assert.equal(aliceApp.status, "pending");
  res = await call(`/api/teams/${opp.id}/applications`, { token: alice.token, method: "POST", body: { motivation: MOTIVATION } });
  assert.equal(res.status, 409);
  res = await call(`/api/teams/${opp.id}/applications`, { token: carol.token, method: "POST", body: { motivation: MOTIVATION } });
  assert.equal(res.status, 201);
  const carolApp = res.data;

  // The owner sees applicants with portfolio summaries and matching skills; others do not.
  res = await call(`/api/teams/${opp.id}`, { token: prof.token });
  assert.equal(res.data.applications.length, 2);
  const aliceRow = res.data.applications.find((a) => a.id === aliceApp.id);
  assert.equal(aliceRow.portfolio.headline, "CSE undergrad");
  assert.deepEqual(aliceRow.matchingSkills, ["Python"]);
  res = await call(`/api/teams/${opp.id}`, { token: alice.token });
  assert.equal(res.data.applications, undefined);
  assert.equal(res.data.myApplication.status, "pending");

  // Only the owner decides.
  res = await call(`/api/teams/applications/${aliceApp.id}/status`, { token: carol.token, method: "PATCH", body: { status: "accepted" } });
  assert.equal(res.status, 404);
  res = await call(`/api/teams/applications/${aliceApp.id}/status`, { token: alice.token, method: "PATCH", body: { status: "accepted" } });
  assert.equal(res.status, 409);
  res = await call(`/api/teams/applications/${aliceApp.id}/status`, { token: prof.token, method: "PATCH", body: { status: "accepted", note: "Welcome!" } });
  assert.equal(res.status, 200);

  // One position: the team is now full, so Carol cannot be accepted.
  res = await call(`/api/teams/applications/${carolApp.id}/status`, { token: prof.token, method: "PATCH", body: { status: "accepted" } });
  assert.equal(res.status, 409);
  res = await call(`/api/teams/applications/${carolApp.id}/status`, { token: prof.token, method: "PATCH", body: { status: "rejected", note: "Team is full." } });
  assert.equal(res.status, 200);
  res = await call(`/api/teams/${opp.id}/applications`, { token: carol.token, method: "POST", body: { motivation: MOTIVATION } });
  assert.equal(res.status, 409, "a rejected applicant cannot reapply");

  // Positions cannot drop below the member count.
  res = await call(`/api/teams/${opp.id}`, { token: prof.token, method: "PUT", body: { positions: 0 } });
  assert.equal(res.status, 400);
  res = await call(`/api/teams/${opp.id}`, { token: alice.token, method: "PUT", body: { positions: 5 } });
  assert.equal(res.status, 403);

  // Status tracking for the applicant.
  res = await call("/api/teams/applications/mine", { token: alice.token });
  assert.equal(res.data.results[0].status, "accepted");
  assert.equal(res.data.results[0].decisionNote, "Welcome!");
  assert.equal(res.data.results[0].opportunity.acceptedCount, 1);
  res = await call(`/api/teams/${opp.id}`, { token: carol.token });
  assert.deepEqual(res.data.members.map((m) => m.name), ["Alice"]);
  assert.equal(res.data.myApplication.status, "rejected");

  // Alice leaves, her place opens up, and she can apply again.
  res = await call(`/api/teams/applications/${aliceApp.id}/status`, { token: alice.token, method: "PATCH", body: { status: "left" } });
  assert.equal(res.status, 200);
  res = await call(`/api/teams/${opp.id}`, { token: carol.token });
  assert.equal(res.data.openPlaces, 1);
  res = await call(`/api/teams/${opp.id}/applications`, { token: alice.token, method: "POST", body: { motivation: MOTIVATION } });
  assert.equal(res.status, 201);
  assert.equal(res.data.id, aliceApp.id, "the same application is reopened");

  // Closing stops new applications; reopening allows them.
  res = await call(`/api/teams/${bobOpp.id}/status`, { token: bob.token, method: "PATCH", body: { status: "closed" } });
  assert.equal(res.status, 200);
  res = await call(`/api/teams/${bobOpp.id}/applications`, { token: carol.token, method: "POST", body: { motivation: MOTIVATION } });
  assert.equal(res.status, 409);
  res = await call("/api/teams", { token: carol.token });
  assert.ok(!res.data.results.some((o) => o.id === bobOpp.id), "closed opportunities are not listed as open");

  // Deleting removes the opportunity and its applications.
  res = await call(`/api/teams/${opp.id}`, { token: alice.token, method: "DELETE" });
  assert.equal(res.status, 403);
  res = await call(`/api/teams/${opp.id}`, { token: prof.token, method: "DELETE" });
  assert.equal(res.status, 200);
  res = await call("/api/teams/applications/mine", { token: alice.token });
  assert.equal(res.data.results.length, 0);
  res = await call(`/api/teams/${opp.id}`, { token: alice.token });
  assert.equal(res.status, 404);
});

test("team pages render", { skip }, async () => {
  for (const path of ["/teams", "/teams/000000000000000000000000"]) {
    const res = await fetch(`${base}${path}`);
    assert.equal(res.status, 200, path);
    assert.match(await res.text(), /id="nl-teams"/);
  }
});
