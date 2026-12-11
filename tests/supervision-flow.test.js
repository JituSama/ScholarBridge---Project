// End-to-end supervision request flow over HTTP against a real MongoDB.
// Skipped unless TEST_MONGODB_URI is set. Use a throwaway database: it is dropped at the end.
//   TEST_MONGODB_URI=mongodb://127.0.0.1:27017/scholarbridge_test npm test
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const uri = process.env.TEST_MONGODB_URI;
const skip = uri ? false : "set TEST_MONGODB_URI to run the supervision flow against MongoDB";

let server;
let base;

async function call(path, { token, method = "GET", body } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${base}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

async function register(name, email) {
  const res = await call("/api/auth/register", { method: "POST", body: { name, email, password: "Password123" } });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  return res.data;
}

const MESSAGE = "I would like to research low-resource NLP for Bangla.";

before(async () => {
  if (skip) return;
  process.env.JWT_SECRET = process.env.JWT_SECRET || "supervision-flow-test-secret-32-chars";
  await mongoose.connect(uri);
  await mongoose.connection.dropDatabase();
  // Build indexes (including one-open-request-per-pair) before the first request.
  await Promise.all(["User", "SupervisionRequest", "SupervisorProfile"].map((name) => require(`../models/${name}`).init()));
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

test("students request supervision, professors accept or reject", { skip }, async () => {
  const User = require("../models/User");

  const admin = await register("Admin Person", "admin@example.com");
  await User.updateOne({ email: "admin@example.com" }, { role: "admin" });
  const profA = await register("Dr. Ahmed", "ahmed@example.com");
  const profB = await register("Dr. Hossain", "hossain@example.com");
  const stu = await register("Student One", "stu1@example.com");
  const stu2 = await register("Student Two", "stu2@example.com");

  // Only admins change roles.
  let res = await call(`/api/admin/users/${stu.user.id}/role`, { token: stu.token, method: "PATCH", body: { role: "supervisor" } });
  assert.equal(res.status, 403);
  for (const prof of [profA, profB]) {
    res = await call(`/api/admin/users/${prof.user.id}/role`, { token: admin.token, method: "PATCH", body: { role: "supervisor" } });
    assert.equal(res.status, 200);
    assert.equal(res.data.user.role, "supervisor");
  }

  // Students cannot edit supervisor profiles.
  res = await call("/api/supervisors/me/profile", { token: stu.token, method: "PUT", body: {} });
  assert.equal(res.status, 403);

  res = await call("/api/supervisors/me/profile", {
    token: profA.token,
    method: "PUT",
    body: { department: "CSE", researchAreas: "NLP, Computer Vision", maxStudents: 1 }
  });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  res = await call("/api/supervisors/me/profile", { token: profB.token, method: "PUT", body: { researchAreas: "NLP, Robotics" } });
  assert.equal(res.status, 200);

  // Browse and filter.
  res = await call("/api/supervisors?area=NLP");
  assert.equal(res.data.total, 2);
  res = await call("/api/supervisors?q=vision");
  assert.equal(res.data.total, 1);
  assert.equal(res.data.results[0].name, "Dr. Ahmed");
  assert.equal(res.data.results[0].openPlaces, 1);

  // Supervisors cannot send requests; bad area and short messages are rejected.
  res = await call("/api/supervision-requests", { token: profB.token, method: "POST", body: { supervisorId: profA.user.id, researchArea: "NLP", message: MESSAGE } });
  assert.equal(res.status, 403);
  res = await call("/api/supervision-requests", { token: stu.token, method: "POST", body: { supervisorId: profA.user.id, researchArea: "Robotics", message: MESSAGE } });
  assert.equal(res.status, 400);
  res = await call("/api/supervision-requests", { token: stu.token, method: "POST", body: { supervisorId: profA.user.id, researchArea: "NLP", message: "hi" } });
  assert.equal(res.status, 400);

  // Student One asks both professors.
  res = await call("/api/supervision-requests", { token: stu.token, method: "POST", body: { supervisorId: profA.user.id, researchArea: "nlp", message: MESSAGE } });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  const toA = res.data;
  assert.equal(toA.researchArea, "NLP", "area stored in the supervisor's spelling");
  assert.equal(toA.status, "pending");
  res = await call("/api/supervision-requests", { token: stu.token, method: "POST", body: { supervisorId: profA.user.id, researchArea: "NLP", message: MESSAGE } });
  assert.equal(res.status, 409, "second open request to the same professor");
  res = await call("/api/supervision-requests", { token: stu.token, method: "POST", body: { supervisorId: profB.user.id, researchArea: "Robotics", message: MESSAGE } });
  assert.equal(res.status, 201);
  const toB = res.data;

  // Student Two asks Dr. Ahmed too.
  res = await call("/api/supervision-requests", { token: stu2.token, method: "POST", body: { supervisorId: profA.user.id, researchArea: "Computer Vision", message: MESSAGE } });
  assert.equal(res.status, 201);
  const stu2ToA = res.data;

  // Dr. Ahmed sees two requests and the bell count.
  res = await call("/api/supervision-requests/summary", { token: profA.token });
  assert.equal(res.data.incomingPending, 2);
  res = await call("/api/supervision-requests?status=pending", { token: profA.token });
  assert.equal(res.data.results.length, 2);
  assert.equal(res.data.results[0].viewerIs, "supervisor");

  // Outsiders cannot touch the request; students cannot accept their own.
  res = await call(`/api/supervision-requests/${toA.id}/status`, { token: stu2.token, method: "PATCH", body: { status: "withdrawn" } });
  assert.equal(res.status, 404);
  res = await call(`/api/supervision-requests/${toA.id}/status`, { token: profB.token, method: "PATCH", body: { status: "accepted" } });
  assert.equal(res.status, 404);
  res = await call(`/api/supervision-requests/${toA.id}/status`, { token: stu.token, method: "PATCH", body: { status: "accepted" } });
  assert.equal(res.status, 400);

  // Dr. Ahmed accepts Student One with a note.
  res = await call(`/api/supervision-requests/${toA.id}/status`, { token: profA.token, method: "PATCH", body: { status: "accepted", note: "Welcome! Book a meeting next week." } });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal(res.data.status, "accepted");
  assert.equal(res.data.decisionNote, "Welcome! Book a meeting next week.");

  // Student One's other open request closed automatically, and they cannot send new ones.
  res = await call("/api/supervision-requests", { token: stu.token });
  const byId = Object.fromEntries(res.data.results.map((r) => [r.id, r]));
  assert.equal(byId[toA.id].status, "accepted");
  assert.equal(byId[toB.id].status, "withdrawn");
  assert.deepEqual(res.data.counts, { pending: 0, accepted: 1, rejected: 0, withdrawn: 1 });
  res = await call("/api/supervision-requests", { token: stu.token, method: "POST", body: { supervisorId: profB.user.id, researchArea: "NLP", message: MESSAGE } });
  assert.equal(res.status, 409);

  // Dr. Ahmed is now full (maxStudents 1), so accepting Student Two fails until he rejects or raises the limit.
  res = await call(`/api/supervision-requests/${stu2ToA.id}/status`, { token: profA.token, method: "PATCH", body: { status: "accepted" } });
  assert.equal(res.status, 409);
  res = await call("/api/supervisors?q=ahmed");
  assert.equal(res.data.results[0].openPlaces, 0);
  res = await call(`/api/supervision-requests/${stu2ToA.id}/status`, { token: profA.token, method: "PATCH", body: { status: "rejected", note: "No places left this term." } });
  assert.equal(res.data.status, "rejected");

  // A decision is final.
  res = await call(`/api/supervision-requests/${stu2ToA.id}/status`, { token: profA.token, method: "PATCH", body: { status: "accepted" } });
  assert.equal(res.status, 400);

  // Student Two sees the decision, and can withdraw a new request.
  res = await call("/api/supervision-requests?status=rejected", { token: stu2.token });
  assert.equal(res.data.results[0].decisionNote, "No places left this term.");
  res = await call("/api/supervision-requests", { token: stu2.token, method: "POST", body: { supervisorId: profB.user.id, researchArea: "Robotics", message: MESSAGE } });
  assert.equal(res.status, 201);
  res = await call(`/api/supervision-requests/${res.data.id}/status`, { token: stu2.token, method: "PATCH", body: { status: "withdrawn" } });
  assert.equal(res.data.status, "withdrawn");

  // Pages render.
  for (const page of ["/supervisors", "/supervision", "/supervisor-profile", "/admin", "/search", "/library"]) {
    const html = await fetch(`${base}${page}`);
    assert.equal(html.status, 200, page);
  }
});
