// Feature 12: trend API and saved topics over HTTP against a real MongoDB (OpenAlex is faked).
// Skipped unless TEST_MONGODB_URI is set. Use a throwaway database: it is dropped at the start and end.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const uri = process.env.TEST_MONGODB_URI && process.env.TEST_MONGODB_URI.replace(/\/([^/?]+)(\?|$)/, "/$1_trends$2");
const skip = uri ? false : "set TEST_MONGODB_URI to run the trends flow against MongoDB";

let server;
let base;
const asked = [];

async function call(path, { token, method = "GET", body } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${base}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

before(async () => {
  if (skip) return;
  process.env.JWT_SECRET = process.env.JWT_SECRET || "trends-flow-test-secret-32-chars-long";
  const openAlex = require("../services/openAlexService");
  openAlex.yearlyCounts = async (topic, fromYear, toYear) => {
    asked.push(topic);
    const counts = {};
    for (let y = fromYear; y <= toYear; y += 1) counts[y] = topic === "rising" ? (y - fromYear + 1) * 100 : 50;
    return counts;
  };
  await mongoose.connect(uri);
  await mongoose.connection.dropDatabase();
  await Promise.all(["User", "SavedTopic"].map((name) => require(`../models/${name}`).init()));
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

test("signed-in users see trends, compare topics and save them", { skip }, async () => {
  let res = await call("/api/trends?topic=rising");
  assert.equal(res.status, 401, "sign-in required");

  res = await call("/api/auth/register", { method: "POST", body: { name: "Trend Student", email: "trend@example.com", password: "Password123" } });
  const token = res.data.token;
  res = await call("/api/auth/register", { method: "POST", body: { name: "Other Student", email: "other@example.com", password: "Password123" } });
  const other = res.data.token;

  res = await call("/api/trends", { token });
  assert.equal(res.status, 400);
  res = await call("/api/trends?topic=rising&years=7", { token });
  assert.equal(res.status, 400);
  res = await call("/api/trends?topic=a&topic=b&topic=c&topic=d", { token });
  assert.equal(res.status, 400);

  const currentYear = new Date().getFullYear();
  res = await call("/api/trends?topic=rising&years=5", { token });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal(res.data.fromYear, currentYear - 5);
  assert.equal(res.data.toYear, currentYear - 1);
  const [rising] = res.data.series;
  assert.deepEqual(rising.rows.map((r) => r.count), [100, 200, 300, 400, 500]);
  assert.deepEqual(rising.rows.map((r) => r.change), [null, 100, 50, 33.3, 25]);
  assert.equal(rising.soFar.year, currentYear);
  assert.equal(rising.soFar.count, 600);
  assert.equal(rising.summary.label, "Growing fast");

  // Compare two topics; the repeated topic is answered from the cache.
  const before = asked.length;
  res = await call("/api/trends?topic=rising&topic=steady&topic=Rising&years=5", { token });
  assert.equal(res.status, 200);
  assert.deepEqual(res.data.series.map((s) => s.topic), ["rising", "steady"]);
  assert.equal(res.data.series[1].summary.label, "Steady");
  assert.deepEqual(asked.slice(before), ["steady"], "rising came from the cache");

  // Saved topics.
  res = await call("/api/trends/saved", { token, method: "POST", body: { topic: "x" } });
  assert.equal(res.status, 400);
  res = await call("/api/trends/saved", { token, method: "POST", body: { topic: "Federated  Learning", range: 10 } });
  assert.equal(res.status, 201);
  assert.equal(res.data.topic, "Federated Learning");
  const savedId = res.data.id;
  res = await call("/api/trends/saved", { token, method: "POST", body: { topic: "federated learning", range: 20 } });
  assert.equal(res.status, 200, "same topic updates the range instead of duplicating");
  assert.equal(res.data.range, 20);
  res = await call("/api/trends/saved", { token });
  assert.equal(res.data.results.length, 1);
  res = await call("/api/trends/saved", { token: other });
  assert.equal(res.data.results.length, 0, "saved topics are private");
  res = await call(`/api/trends/saved/${savedId}`, { token: other, method: "DELETE" });
  assert.equal(res.status, 404);
  res = await call(`/api/trends/saved/${savedId}`, { token, method: "DELETE" });
  assert.equal(res.status, 200);
  res = await call("/api/trends/saved", { token });
  assert.equal(res.data.results.length, 0);
});
