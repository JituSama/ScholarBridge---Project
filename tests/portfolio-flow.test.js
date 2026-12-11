// End-to-end research portfolio flow (feature 4) over HTTP against a real MongoDB.
// Skipped unless TEST_MONGODB_URI is set. Use a throwaway database: it is dropped at the start and end.
//   TEST_MONGODB_URI=mongodb://127.0.0.1:27017/scholarbridge_test npm test
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

// Own database (name + "_portfolio"), because node --test runs the flow files in parallel.
const uri = process.env.TEST_MONGODB_URI && process.env.TEST_MONGODB_URI.replace(/\/([^/?]+)(\?|$)/, "/$1_portfolio$2");
const skip = uri ? false : "set TEST_MONGODB_URI to run the portfolio flow against MongoDB";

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

before(async () => {
  if (skip) return;
  process.env.JWT_SECRET = process.env.JWT_SECRET || "portfolio-flow-test-secret-32-chars!";
  await mongoose.connect(uri);
  await mongoose.connection.dropDatabase();
  await Promise.all(["User", "SupervisionRequest", "SupervisorProfile", "Portfolio"].map((name) => require(`../models/${name}`).init()));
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

test("students and supervisors build portfolios that others can view", { skip }, async () => {
  const stu = await register("Student One", "stu1@example.com");
  const stu2 = await register("Student Two", "stu2@example.com");
  const prof = await register("Dr. Ahmed", "ahmed@example.com", "supervisor");

  // Signed-out visitors cannot read or edit portfolios.
  let res = await call("/api/portfolios/me");
  assert.equal(res.status, 401);
  res = await call(`/api/portfolios/${stu.user.id}`);
  assert.equal(res.status, 401);

  // A new account starts with an empty portfolio.
  res = await call("/api/portfolios/me", { token: stu.token });
  assert.equal(res.status, 200);
  assert.equal(res.data.portfolio.role, "student");
  assert.deepEqual(res.data.portfolio.publications, []);

  // About section.
  res = await call("/api/portfolios/me", {
    token: stu.token,
    method: "PUT",
    body: { headline: "CSE undergrad", researchInterests: "NLP, Bangla NLP, nlp", skills: "Python, PyTorch", bio: "I like language." }
  });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.deepEqual(res.data.portfolio.researchInterests, ["NLP", "Bangla NLP"]);
  assert.deepEqual(res.data.portfolio.skills, ["Python", "PyTorch"]);

  // Add, edit, and delete entries in each section.
  res = await call("/api/portfolios/me/publications", { token: stu.token, method: "POST", body: { title: "", year: 2024 } });
  assert.equal(res.status, 400);
  res = await call("/api/portfolios/me/awards", { token: stu.token, method: "POST", body: { title: "x" } });
  assert.equal(res.status, 404);

  res = await call("/api/portfolios/me/publications", {
    token: stu.token,
    method: "POST",
    body: { title: "Bangla NER", venue: "BLP Workshop", year: 2024, url: "10.1234/abcd" }
  });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  const pubId = res.data.entry.id;
  assert.equal(res.data.entry.url, "https://doi.org/10.1234/abcd");

  res = await call("/api/portfolios/me/projects", {
    token: stu.token,
    method: "POST",
    body: { title: "Sentiment app", role: "Developer", startYear: 2025, description: "Flask + BERT" }
  });
  assert.equal(res.status, 201);
  const projectId = res.data.entry.id;

  res = await call("/api/portfolios/me/experience", {
    token: stu.token,
    method: "POST",
    body: { title: "Research Assistant", organization: "BRACU NLP Lab", startYear: 2025 }
  });
  assert.equal(res.status, 201);
  assert.equal(res.data.portfolio.experience.length, 1);

  res = await call(`/api/portfolios/me/projects/${projectId}`, {
    token: stu.token,
    method: "PUT",
    body: { title: "Sentiment app v2", startYear: 2025, endYear: 2024 }
  });
  assert.equal(res.status, 400);
  res = await call(`/api/portfolios/me/projects/${projectId}`, {
    token: stu.token,
    method: "PUT",
    body: { title: "Sentiment app v2", startYear: 2025, endYear: 2026 }
  });
  assert.equal(res.status, 200);
  assert.equal(res.data.entry.title, "Sentiment app v2");
  assert.equal(res.data.entry.role, "");

  // Nobody can edit another person's entries: ids are looked up in your own portfolio only.
  res = await call(`/api/portfolios/me/projects/${projectId}`, { token: stu2.token, method: "PUT", body: { title: "Hijack" } });
  assert.equal(res.status, 404);
  res = await call(`/api/portfolios/me/publications/${pubId}`, { token: stu2.token, method: "DELETE" });
  assert.equal(res.status, 404);
  res = await call("/api/portfolios/me/publications/not-an-id", { token: stu.token, method: "DELETE" });
  assert.equal(res.status, 404);

  res = await call(`/api/portfolios/me/publications/${pubId}`, { token: stu.token, method: "DELETE" });
  assert.equal(res.status, 200);
  assert.equal(res.data.portfolio.publications.length, 0);

  // Supervisor: interests and bio are the supervisor profile's research areas and bio.
  res = await call("/api/portfolios/me", {
    token: prof.token,
    method: "PUT",
    body: { headline: "Associate Professor", researchInterests: "NLP, Speech", bio: "Speech and language.", skills: "Supervision" }
  });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  res = await call("/api/supervisors/me/profile", { token: prof.token });
  assert.deepEqual(res.data.profile.researchAreas, ["NLP", "Speech"]);
  assert.equal(res.data.profile.bio, "Speech and language.");
  res = await call("/api/supervisors/me/profile", {
    token: prof.token,
    method: "PUT",
    body: { researchAreas: "NLP, Speech, Robotics", bio: "Updated bio.", department: "CSE" }
  });
  assert.equal(res.status, 200);
  res = await call(`/api/portfolios/${prof.user.id}`, { token: stu.token });
  assert.equal(res.status, 200);
  assert.equal(res.data.isOwner, false);
  assert.deepEqual(res.data.portfolio.researchInterests, ["NLP", "Speech", "Robotics"]);
  assert.equal(res.data.portfolio.bio, "Updated bio.");
  assert.equal(res.data.portfolio.supervisor.department, "CSE");
  assert.deepEqual(res.data.portfolio.skills, ["Supervision"]);

  // The supervisor reviewing a request can open the student's portfolio from it.
  res = await call("/api/supervision-requests", {
    token: stu.token,
    method: "POST",
    body: { supervisorId: prof.user.id, researchArea: "NLP", message: "I would like to research low-resource NLP for Bangla." }
  });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  res = await call("/api/supervision-requests", { token: prof.token });
  const studentId = res.data.results[0].student.id;
  res = await call(`/api/portfolios/${studentId}`, { token: prof.token });
  assert.equal(res.status, 200);
  assert.equal(res.data.portfolio.name, "Student One");
  assert.equal(res.data.portfolio.projects[0].title, "Sentiment app v2");
  assert.equal(res.data.portfolio.experience[0].organization, "BRACU NLP Lab");
  assert.equal(res.data.portfolio.email, undefined);

  // Owners see isOwner; unknown ids are 404.
  res = await call(`/api/portfolios/${stu.user.id}`, { token: stu.token });
  assert.equal(res.data.isOwner, true);
  res = await call(`/api/portfolios/${new mongoose.Types.ObjectId()}`, { token: stu.token });
  assert.equal(res.status, 404);
  res = await call("/api/portfolios/nope", { token: stu.token });
  assert.equal(res.status, 404);

  // Directory search by name, interest, skill, and role.
  res = await call("/api/portfolios", { token: stu2.token });
  assert.equal(res.data.total, 3);
  res = await call("/api/portfolios?q=pytorch", { token: stu2.token });
  assert.deepEqual(res.data.results.map((r) => r.name), ["Student One"]);
  assert.equal(res.data.results[0].counts.projects, 1);
  res = await call("/api/portfolios?q=robotics", { token: stu2.token });
  assert.deepEqual(res.data.results.map((r) => r.name), ["Dr. Ahmed"]);
  res = await call("/api/portfolios?role=supervisor", { token: stu2.token });
  assert.deepEqual(res.data.results.map((r) => r.role), ["supervisor"]);
  res = await call("/api/portfolios?q=Two&role=student", { token: stu.token });
  assert.deepEqual(res.data.results.map((r) => r.name), ["Student Two"]);
});

test("portfolio pages render", { skip }, async () => {
  for (const path of ["/portfolio", "/people", `/portfolio/${new mongoose.Types.ObjectId()}`]) {
    const res = await fetch(`${base}${path}`);
    assert.equal(res.status, 200, path);
    const html = await res.text();
    assert.match(html, /Portfolio/);
  }
  const res = await fetch(`${base}/portfolio/%22%3E%3Cscript%3E`);
  const html = await res.text();
  assert.doesNotMatch(html, /"><script>/);
});
