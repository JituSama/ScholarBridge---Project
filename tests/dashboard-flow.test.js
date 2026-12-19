// Supervisor dashboard: end-to-end over HTTP against a real MongoDB.
// Skipped unless TEST_MONGODB_URI is set. Uses its own throwaway database (name + "_dashboard").
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const uri = process.env.TEST_MONGODB_URI && process.env.TEST_MONGODB_URI.replace(/\/([^/?]+)(\?|$)/, "/$1_dashboard$2");
const skip = uri ? false : "set TEST_MONGODB_URI to run the supervisor dashboard flow against MongoDB";

let server;
let base;

async function call(path, { token, method = "GET", body } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${base}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data = {};
  try {
    data = JSON.parse(text);
  } catch (_error) {
    data = { text };
  }
  return { status: res.status, data, headers: res.headers };
}

async function register(name, email, role) {
  const res = await call("/api/auth/register", { method: "POST", body: { name, email, password: "Password123", role } });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  return res.data;
}

async function accept(student, supervisor) {
  let res = await call("/api/supervision-requests", {
    token: student.token,
    method: "POST",
    body: { supervisorId: supervisor.user.id, researchArea: "NLP", message: "I would like to research low-resource NLP for Bangla with you." }
  });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  res = await call(`/api/supervision-requests/${res.data.id}/status`, { token: supervisor.token, method: "PATCH", body: { status: "accepted" } });
  assert.equal(res.status, 200, JSON.stringify(res.data));
}

const LONG = " This sentence pads the section past the thirty character minimum.";
const COMPLETE = {
  title: "Bangla sentiment analysis",
  researchProblem: `Few labelled Bangla datasets exist.${LONG}`,
  objectives: `Build a dataset and a baseline model.${LONG}`,
  methodology: `Collect posts, annotate them, fine-tune a transformer.${LONG}`,
  expectedOutcome: `A public dataset and an evaluated model.${LONG}`
};

function dhakaDate(offsetDays) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date(Date.now() + offsetDays * 86400000));
}

before(async () => {
  if (skip) return;
  process.env.JWT_SECRET = process.env.JWT_SECRET || "dashboard-flow-secret-32-characters-ok";
  await mongoose.connect(uri);
  await mongoose.connection.dropDatabase();
  await Promise.all(
    ["User", "SupervisionRequest", "SupervisorProfile", "ResearchProposal", "Meeting", "Milestone", "Notification"].map((name) => require(`../models/${name}`).init())
  );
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

test("a supervisor follows every student on one page", { skip }, async () => {
  const SupervisorProfile = require("../models/SupervisorProfile");
  const prof = await register("Dr. Ahmed", "ahmed@example.com", "supervisor");
  const other = await register("Dr. Karim", "karim@example.com", "supervisor");
  const alice = await register("Alice", "alice@example.com");
  const bob = await register("Bob", "bob@example.com");
  const carol = await register("Carol", "carol@example.com");
  const dan = await register("Dan", "dan@example.com");
  await SupervisorProfile.updateMany({}, { researchAreas: ["NLP"], acceptingStudents: true, maxStudents: 5 });

  // Only supervisors open the dashboard.
  assert.equal((await call("/api/dashboard")).status, 401);
  assert.equal((await call("/api/dashboard", { token: alice.token })).status, 403);
  let res = await call("/api/dashboard", { token: prof.token });
  assert.equal(res.status, 200);
  assert.equal(res.data.students.length, 0);
  assert.equal(res.data.capacity.maxStudents, 5);

  await accept(alice, prof);
  await accept(bob, prof);
  await accept(carol, prof);
  await accept(dan, other);
  // A pending request shows on the attention strip.
  const eve = await register("Eve", "eve@example.com");
  res = await call("/api/supervision-requests", { token: eve.token, method: "POST", body: { supervisorId: prof.user.id, researchArea: "NLP", message: "I would like to work on Bangla speech recognition with you." } });
  assert.equal(res.status, 201);

  // Alice submits a proposal; Bob only has a draft.
  res = await call("/api/proposals", { token: alice.token, method: "POST", body: COMPLETE });
  const aliceProposal = res.data.id;
  assert.equal((await call(`/api/proposals/${aliceProposal}/submit`, { token: alice.token, method: "POST" })).status, 200);
  res = await call("/api/proposals", { token: bob.token, method: "POST", body: { title: "Secret draft title", researchProblem: "Not ready yet." } });
  assert.equal(res.status, 201);

  // Alice books an in-person meeting.
  const everyDay = [0, 1, 2, 3, 4, 5, 6].map((d) => ({ dayOfWeek: d, startTime: "09:00", endTime: "17:00" }));
  assert.equal((await call("/api/meetings/availability", { token: prof.token, method: "PUT", body: { slotMinutes: 30, availability: everyDay, officeLocation: "Room 7A" } })).status, 200);
  res = await call(`/api/meetings/slots?from=${dhakaDate(1)}&days=7`, { token: alice.token });
  const slot = res.data.days[1].slots.find((s) => s.available !== false);
  res = await call("/api/meetings", { token: alice.token, method: "POST", body: { startAt: slot.startAt, topic: "Dataset plan", mode: "in_person" } });
  assert.equal(res.status, 201, JSON.stringify(res.data));

  // Milestones: validation, permissions, template, custom ones.
  assert.equal((await call("/api/milestones", { token: prof.token, method: "POST", body: { student: dan.user.id, title: "Not my student" } })).status, 404);
  assert.equal((await call("/api/milestones", { token: alice.token, method: "POST", body: { student: alice.user.id, title: "Self planned" } })).status, 403);
  assert.equal((await call("/api/milestones", { token: prof.token, method: "POST", body: { student: alice.user.id, title: "ab" } })).status, 400);
  res = await call("/api/milestones/template", { token: prof.token, method: "POST", body: { student: alice.user.id } });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  assert.equal(res.data.added, 8);
  assert.equal(res.data.results[0].title, "Topic finalised");
  assert.equal((await call("/api/milestones/template", { token: prof.token, method: "POST", body: { student: alice.user.id } })).status, 409, "template only once");
  const ids = res.data.results.map((m) => m.id);
  res = await call(`/api/milestones/${ids[1]}`, { token: prof.token, method: "PUT", body: { dueDate: dhakaDate(-3), note: "Ten key papers" } });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal(res.data.overdue, true);
  res = await call("/api/milestones", { token: prof.token, method: "POST", body: { student: bob.user.id, title: "Pick a dataset", dueDate: dhakaDate(1) } });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  const bobMs = res.data.id;
  assert.equal(res.data.daysLeft, 1);

  // Students see their own plan and notifications about it.
  res = await call("/api/milestones", { token: alice.token });
  assert.equal(res.status, 200);
  assert.equal(res.data.results.length, 8);
  assert.equal(res.data.supervisor.name, "Dr. Ahmed");
  let inbox = await call("/api/notifications?category=milestones", { token: alice.token });
  assert.equal(inbox.data.results[0].title, "8 new thesis milestones");
  res = await call("/api/milestones", { token: dan.token });
  assert.equal(res.data.results.length, 0, "Dan sees only his own supervisor's plan");

  // Alice marks two done; the supervisor confirms one and reopens nothing yet.
  res = await call(`/api/milestones/${ids[0]}/status`, { token: alice.token, method: "PATCH", body: { status: "done", note: "Topic agreed in class" } });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal(res.data.studentNote, "Topic agreed in class");
  assert.equal((await call(`/api/milestones/${ids[0]}/status`, { token: alice.token, method: "PATCH", body: { status: "confirmed" } })).status, 400, "students cannot confirm");
  assert.equal((await call(`/api/milestones/${ids[0]}/status`, { token: bob.token, method: "PATCH", body: { status: "in_progress" } })).status, 404, "not Bob's");
  assert.equal((await call(`/api/milestones/${ids[0]}/status`, { token: other.token, method: "PATCH", body: { status: "confirmed" } })).status, 404, "not Dr. Karim's");
  inbox = await call("/api/notifications?category=milestones", { token: prof.token });
  assert.equal(inbox.data.results[0].type, "milestone_done");
  assert.equal(inbox.data.results[0].link, `/dashboard?student=${alice.user.id}`);
  res = await call(`/api/milestones/${ids[0]}/status`, { token: prof.token, method: "PATCH", body: { status: "confirmed" } });
  assert.equal(res.status, 200);
  assert.equal((await call("/api/notifications?category=milestones", { token: alice.token })).data.results[0].type, "milestone_confirmed");
  res = await call(`/api/milestones/${ids[2]}/status`, { token: alice.token, method: "PATCH", body: { status: "done" } });
  assert.equal(res.status, 200);

  // Reorder: must list every milestone once.
  assert.equal((await call("/api/milestones/reorder", { token: prof.token, method: "PUT", body: { student: alice.user.id, ids: ids.slice(1) } })).status, 400);
  const reordered = [ids[7], ...ids.slice(0, 7)];
  res = await call("/api/milestones/reorder", { token: prof.token, method: "PUT", body: { student: alice.user.id, ids: reordered } });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal(res.data.results[0].id, ids[7]);

  // The dashboard pulls it all together.
  res = await call("/api/dashboard", { token: prof.token });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  const d = res.data;
  assert.deepEqual(d.students.map((s) => s.name).sort(), ["Alice", "Bob", "Carol"], "only my accepted students");
  assert.equal(d.capacity.students, 3);
  assert.deepEqual(d.attention, { proposalsToReview: 1, meetingsToAnswer: 1, supervisionRequests: 1, milestonesToConfirm: 1, overdueMilestones: 1 });
  const a = d.students.find((s) => s.name === "Alice");
  assert.equal(a.proposal.status, "submitted");
  assert.equal(a.proposal.title, "Bangla sentiment analysis");
  assert.equal(a.nextMeeting.topic, "Dataset plan");
  assert.equal(a.nextMeeting.waitingForYou, true);
  assert.deepEqual(a.progress, { total: 8, confirmed: 1, done: 1, percent: 19 });
  assert.equal(a.nextMilestone.title, "Final submission", "first unfinished one in the new order");
  assert.equal(a.overdueMilestones, 1);
  assert.equal(a.needsAttention, true);
  const b = d.students.find((s) => s.name === "Bob");
  assert.equal(b.proposal.status, "draft");
  assert.equal(b.proposal.title, "", "draft titles stay private");
  assert.equal(b.nextMilestone.title, "Pick a dataset");
  assert.equal(b.needsAttention, false);
  const c = d.students.find((s) => s.name === "Carol");
  assert.equal(c.proposal.status, "none");
  assert.equal(c.progress.percent, null);
  assert.equal(d.thisWeek.length, 1);
  assert.equal(d.thisWeek[0].student.name, "Alice");
  assert.ok(!JSON.stringify(d).includes("@example.com"), "no email addresses on the dashboard");

  // Student detail panel.
  assert.equal((await call(`/api/dashboard/students/${dan.user.id}`, { token: prof.token })).status, 404);
  assert.equal((await call("/api/dashboard/students/nope", { token: prof.token })).status, 404);
  res = await call(`/api/dashboard/students/${bob.user.id}`, { token: prof.token });
  assert.equal(res.status, 200);
  assert.equal(res.data.hasDraft, true);
  assert.equal(res.data.proposals.length, 0);
  assert.ok(!JSON.stringify(res.data).includes("Secret draft title"));
  res = await call(`/api/dashboard/students/${alice.user.id}`, { token: prof.token });
  assert.ok(res.data.proposals[0].history.some((h) => h.statusLabel === "Submitted" && h.by === "Alice"));
  assert.equal(res.data.meetings.length, 1);
  assert.equal(res.data.milestones.length, 8);

  // CSV export.
  res = await call("/api/dashboard/export.csv", { token: prof.token });
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /text\/csv/);
  assert.match(res.headers.get("content-disposition"), /scholarbridge-students-\d{4}-\d{2}-\d{2}\.csv/);
  const lines = res.data.text.replace(/^\uFEFF/, "").trim().split("\r\n");
  assert.equal(lines.length, 4);
  assert.match(lines[0], /^Student,Research area/);
  assert.ok(lines.some((l) => l.startsWith("Alice,NLP")));
  assert.equal((await call("/api/dashboard/export.csv", { token: alice.token })).status, 403);

  // Milestone reminders: due soon to the student, overdue to both, each only once.
  const { sendMilestoneReminders } = require("../services/reminderService");
  assert.equal(await sendMilestoneReminders(new Date()), 2);
  assert.equal(await sendMilestoneReminders(new Date()), 0);
  inbox = await call("/api/notifications?category=milestones", { token: bob.token });
  assert.equal(inbox.data.results[0].type, "milestone_due_soon");
  assert.match(inbox.data.results[0].message, /due tomorrow/);
  inbox = await call("/api/notifications?category=milestones", { token: prof.token });
  assert.equal(inbox.data.results[0].type, "milestone_overdue");
  assert.match(inbox.data.results[0].message, /Alice's milestone “Literature review”/);

  // Reopen and delete; a supervisor who stops supervising loses access.
  res = await call(`/api/milestones/${ids[0]}/status`, { token: prof.token, method: "PATCH", body: { status: "in_progress", note: "Let's revisit the scope" } });
  assert.equal(res.status, 200);
  assert.equal((await call("/api/notifications?category=milestones", { token: alice.token })).data.results[0].type, "milestone_reopened");
  assert.equal((await call(`/api/milestones/${bobMs}`, { token: other.token, method: "DELETE" })).status, 404);
  assert.equal((await call(`/api/milestones/${bobMs}`, { token: prof.token, method: "DELETE" })).status, 200);
  assert.equal((await call("/api/milestones", { token: bob.token })).data.results.length, 0);
});

test("pages render and supervisors get the dashboard link", { skip }, async () => {
  const page = await fetch(`${base}/dashboard`);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /<h1 class="pg-title">Supervisor Dashboard<\/h1>/);
  assert.match(html, /\/js\/dashboard\.js/);
  assert.match(html, /id="nl-dash"[^>]*data-role="supervisor" hidden/, "hidden until the browser knows the user is a supervisor");
  assert.match(html, /class="nav-group-btn active" id="ng-thesis"/);
  const proposals = await (await fetch(`${base}/proposals`)).text();
  assert.match(proposals, /id="my-progress"/);
  assert.match(proposals, /\/js\/my-progress\.js/);
});
