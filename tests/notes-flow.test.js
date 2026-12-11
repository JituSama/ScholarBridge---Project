// End-to-end paper notes flow (feature 6) over HTTP against a real MongoDB.
// Skipped unless TEST_MONGODB_URI is set. Use a throwaway database: it is dropped at the start and end.
//   TEST_MONGODB_URI=mongodb://127.0.0.1:27017/scholarbridge_test npm test
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

// Own database (name + "_notes"), because node --test runs the flow files in parallel.
const uri = process.env.TEST_MONGODB_URI && process.env.TEST_MONGODB_URI.replace(/\/([^/?]+)(\?|$)/, "/$1_notes$2");
const skip = uri ? false : "set TEST_MONGODB_URI to run the notes flow against MongoDB";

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

const paper = (n) => ({
  openAlexId: `W90000000${n}`,
  title: `Test paper number ${n}`,
  abstract: `Abstract of paper ${n}.`,
  year: 2020 + n,
  authors: ["A. Author"]
});

before(async () => {
  if (skip) return;
  process.env.JWT_SECRET = process.env.JWT_SECRET || "notes-flow-test-secret-32-characters!";
  await mongoose.connect(uri);
  await mongoose.connection.dropDatabase();
  await Promise.all(["User", "Paper", "Collection", "SavedPaper", "PaperNote"].map((name) => require(`../models/${name}`).init()));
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

test("students annotate saved papers, tag notes and track reading status", { skip }, async () => {
  const stu = await register("Student One", "stu1@example.com");
  const other = await register("Student Two", "stu2@example.com");

  let res = await call("/api/library/papers", { token: stu.token, method: "POST", body: paper(1) });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  const p1 = res.data;
  assert.equal(p1.readingStatus, "to_read");
  res = await call("/api/library/papers", { token: stu.token, method: "POST", body: paper(2) });
  const p2 = res.data;

  // Signed-out and other students cannot touch the notes.
  res = await call(`/api/library/papers/${p1.id}/notes`);
  assert.equal(res.status, 401);
  res = await call(`/api/library/papers/${p1.id}/notes`, { token: other.token });
  assert.equal(res.status, 404);
  res = await call(`/api/library/papers/not-an-id/notes`, { token: stu.token });
  assert.equal(res.status, 404);

  // Add notes with tags, page and passage.
  res = await call(`/api/library/papers/${p1.id}/notes`, { token: stu.token, method: "POST", body: { text: "" } });
  assert.equal(res.status, 400);
  res = await call(`/api/library/papers/${p1.id}/notes`, {
    token: stu.token,
    method: "POST",
    body: { text: "Only tested on English data.", tags: ["Limitation"], page: "9", passage: "We evaluate on English corpora only." }
  });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  const n1 = res.data;
  assert.deepEqual(n1.tags, ["limitation"]);
  assert.equal(n1.page, "9");
  res = await call(`/api/library/papers/${p1.id}/notes`, {
    token: stu.token,
    method: "POST",
    body: { text: "Fine-tunes BERT with a CRF head.", tags: ["methodology"] }
  });
  const n2 = res.data;
  res = await call(`/api/library/papers/${p2.id}/notes`, {
    token: stu.token,
    method: "POST",
    body: { text: "Authors suggest multilingual evaluation.", tags: ["future_work", "findings"] }
  });
  assert.equal(res.status, 201);

  res = await call(`/api/library/papers/${p1.id}/notes`, { token: stu.token });
  assert.equal(res.data.results.length, 2);

  // Edit and delete; other students cannot.
  res = await call(`/api/library/notes/${n2.id}`, { token: other.token, method: "PATCH", body: { text: "hacked" } });
  assert.equal(res.status, 404);
  res = await call(`/api/library/notes/${n2.id}`, { token: stu.token, method: "PATCH", body: { tags: ["Methodology", "Findings"], page: "4-5" } });
  assert.equal(res.status, 200);
  assert.deepEqual(res.data.tags, ["methodology", "findings"]);
  assert.equal(res.data.text, "Fine-tunes BERT with a CRF head.");
  res = await call(`/api/library/notes/${n2.id}`, { token: stu.token, method: "PATCH", body: { tags: ["Bogus"] } });
  assert.equal(res.status, 400);
  res = await call(`/api/library/notes/${n2.id}`, { token: other.token, method: "DELETE" });
  assert.equal(res.status, 404);
  res = await call(`/api/library/notes/${n2.id}`, { token: stu.token, method: "DELETE" });
  assert.equal(res.status, 200);

  // Notes are queryable by tag across papers (used later by research gap exploration).
  res = await call("/api/library/notes?tag=limitation,future_work", { token: stu.token });
  assert.equal(res.status, 200);
  assert.equal(res.data.results.length, 2);
  assert.ok(res.data.results.every((n) => n.paper && n.paper.title));
  res = await call("/api/library/notes?tag=methodology", { token: stu.token });
  assert.equal(res.data.results.length, 0);
  res = await call("/api/library/notes", { token: other.token });
  assert.equal(res.data.results.length, 0, "notes are private");

  // Reading status.
  res = await call(`/api/library/papers/${p1.id}/reading-status`, { token: stu.token, method: "PATCH", body: { readingStatus: "done" } });
  assert.equal(res.status, 400);
  res = await call(`/api/library/papers/${p1.id}/reading-status`, { token: other.token, method: "PATCH", body: { readingStatus: "reading" } });
  assert.equal(res.status, 404);
  res = await call(`/api/library/papers/${p1.id}/reading-status`, { token: stu.token, method: "PATCH", body: { readingStatus: "reviewed" } });
  assert.equal(res.status, 200);
  res = await call("/api/library/papers", { token: stu.token });
  const byId = Object.fromEntries(res.data.results.map((r) => [String(r.id), r]));
  assert.equal(byId[p1.id].readingStatus, "reviewed");
  assert.equal(byId[p1.id].noteCount, 1);
  assert.equal(byId[p2.id].readingStatus, "to_read");
  res = await call("/api/library/papers?readingStatus=reviewed", { token: stu.token });
  assert.deepEqual(res.data.results.map((r) => String(r.id)), [String(p1.id)]);
  res = await call("/api/library/papers?readingStatus=to_read", { token: stu.token });
  assert.deepEqual(res.data.results.map((r) => String(r.id)), [String(p2.id)]);

  // Moving a paper between collections still works next to the new routes.
  res = await call("/api/library/collections", { token: stu.token, method: "POST", body: { name: "Thesis" } });
  const col = res.data;
  res = await call(`/api/library/papers/${p1.id}`, { token: stu.token, method: "PATCH", body: { collectionId: col.id } });
  assert.equal(res.status, 200);
  assert.equal(res.data.readingStatus, "reviewed");

  // Removing a paper removes its notes.
  res = await call(`/api/library/papers/${p1.id}`, { token: stu.token, method: "DELETE" });
  assert.equal(res.status, 200);
  assert.equal(res.data.notesDeleted, 1);
  res = await call("/api/library/notes", { token: stu.token });
  assert.equal(res.data.results.length, 1);
});

test("the library page includes the notes panel", { skip }, async () => {
  const res = await fetch(`${base}/library`);
  const html = await res.text();
  assert.equal(res.status, 200);
  assert.match(html, /id="notes-overlay"/);
  assert.match(html, /\/js\/notes\.js/);
});
