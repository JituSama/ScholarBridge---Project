// Notification center: end-to-end over HTTP against a real MongoDB.
// Skipped unless TEST_MONGODB_URI is set. Uses its own throwaway database (name + "_notifications").
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const uri = process.env.TEST_MONGODB_URI && process.env.TEST_MONGODB_URI.replace(/\/([^/?]+)(\?|$)/, "/$1_notifications$2");
const skip = uri ? false : "set TEST_MONGODB_URI to run the notification center flow against MongoDB";

let server;
let base;
const sentMail = [];

async function call(path, { token, method = "GET", body } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${base}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

async function register(name, emailAddress, role) {
  const res = await call("/api/auth/register", { method: "POST", body: { name, email: emailAddress, password: "Password123", role } });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  return res.data;
}

async function inbox(token, query = "") {
  const res = await call(`/api/notifications${query}`, { token });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  return res.data;
}

const MESSAGE = "I would like to research low-resource NLP for Bangla with you.";
const LONG = " This sentence pads the section past the thirty character minimum.";
const COMPLETE = {
  title: "Bangla sentiment analysis",
  researchProblem: `Few labelled Bangla datasets exist.${LONG}`,
  objectives: `Build a dataset and a baseline model.${LONG}`,
  methodology: `Collect posts, annotate them, fine-tune a transformer.${LONG}`,
  expectedOutcome: `A public dataset and an evaluated model.${LONG}`
};

before(async () => {
  if (skip) return;
  process.env.JWT_SECRET = process.env.JWT_SECRET || "notifications-flow-secret-32-characters";
  require("../services/emailService").setTransport({
    async sendMail(message) {
      sentMail.push(message);
      return { messageId: String(sentMail.length) };
    }
  });
  await mongoose.connect(uri);
  await mongoose.connection.dropDatabase();
  await Promise.all(
    ["User", "SupervisionRequest", "SupervisorProfile", "ResearchProposal", "Meeting", "TeamOpportunity", "TeamApplication", "Notification"].map((name) =>
      require(`../models/${name}`).init()
    )
  );
  const app = require("../app");
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (skip) return;
  require("../services/emailService").setTransport(null);
  server?.close();
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

test("actions across the app land in the right inbox", { skip }, async () => {
  const { flushEmails } = require("../services/notificationService");
  const SupervisorProfile = require("../models/SupervisorProfile");
  const profA = await register("Dr. Ahmed", "ahmed@example.com", "supervisor");
  const profB = await register("Dr. Karim", "karim@example.com", "supervisor");
  const alice = await register("Alice", "alice@example.com");
  const bob = await register("Bob", "bob@example.com");
  await SupervisorProfile.updateMany({}, { researchAreas: ["NLP"], acceptingStudents: true });

  // Signed out: no inbox.
  assert.equal((await call("/api/notifications")).status, 401);
  assert.equal((await call("/api/notifications/unread-count")).status, 401);

  // Supervision requests notify the supervisor, never the sender.
  let res = await call("/api/supervision-requests", { token: alice.token, method: "POST", body: { supervisorId: profA.user.id, researchArea: "NLP", message: MESSAGE } });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  const toA = res.data;
  res = await call("/api/supervision-requests", { token: alice.token, method: "POST", body: { supervisorId: profB.user.id, researchArea: "NLP", message: MESSAGE } });
  assert.equal(res.status, 201);
  let box = await inbox(profA.token);
  assert.equal(box.unread, 1);
  assert.equal(box.results[0].type, "supervision_requested");
  assert.equal(box.results[0].title, "New supervision request");
  assert.match(box.results[0].message, /Alice asked you to supervise/);
  assert.equal(box.results[0].actor.name, "Alice");
  assert.equal(box.results[0].link, "/supervision");
  assert.equal((await inbox(alice.token)).total, 0, "no notification about your own action");

  // Accepting tells the student, and tells Dr. Karim his request was closed automatically.
  res = await call(`/api/supervision-requests/${toA.id}/status`, { token: profA.token, method: "PATCH", body: { status: "accepted", note: "Welcome aboard" } });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  box = await inbox(alice.token);
  assert.equal(box.results[0].type, "supervision_decided");
  assert.equal(box.results[0].title, "Supervision request accepted");
  assert.match(box.results[0].message, /Welcome aboard/);
  box = await inbox(profB.token, "?category=supervision");
  assert.equal(box.total, 2);
  assert.equal(box.results[0].type, "supervision_withdrawn");
  assert.match(box.results[0].message, /another supervisor accepted/);

  // Proposals: submit notifies the supervisor; review notifies the student.
  res = await call("/api/proposals", { token: alice.token, method: "POST", body: COMPLETE });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  const proposalId = res.data.id;
  res = await call(`/api/proposals/${proposalId}/submit`, { token: alice.token, method: "POST" });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  box = await inbox(profA.token, "?category=proposals");
  assert.equal(box.total, 1);
  assert.equal(box.results[0].type, "proposal_submitted");
  assert.match(box.results[0].message, /Bangla sentiment analysis/);
  res = await call(`/api/proposals/${proposalId}/review`, { token: profA.token, method: "PATCH", body: { status: "revision_required", feedback: "Narrow the dataset scope." } });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  box = await inbox(alice.token, "?category=proposals");
  assert.equal(box.results[0].title, "Revision requested");
  assert.match(box.results[0].message, /Narrow the dataset scope/);

  // Meetings (in person, so no Google is needed): request, confirm, propose, accept, cancel.
  const everyDay = [0, 1, 2, 3, 4, 5, 6].map((d) => ({ dayOfWeek: d, startTime: "09:00", endTime: "17:00" }));
  res = await call("/api/meetings/availability", { token: profA.token, method: "PUT", body: { slotMinutes: 30, availability: everyDay, officeLocation: "Room 7A" } });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  const tomorrow = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  res = await call(`/api/meetings/slots?from=${tomorrow}&days=7`, { token: alice.token });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  const [slot1, slot2] = res.data.days[1].slots.filter((s) => s.available !== false);
  res = await call("/api/meetings", { token: alice.token, method: "POST", body: { startAt: slot1.startAt, topic: "Dataset plan", mode: "in_person" } });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  const meetingId = res.data.id;
  box = await inbox(profA.token, "?category=meetings");
  assert.equal(box.results[0].type, "meeting_requested");
  assert.match(box.results[0].message, /Dataset plan/);
  res = await call(`/api/meetings/${meetingId}/status`, { token: profA.token, method: "PATCH", body: { status: "confirmed", note: "Bring your notes" } });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal((await inbox(alice.token, "?category=meetings")).results[0].type, "meeting_confirmed");
  res = await call(`/api/meetings/${meetingId}/reschedule`, { token: alice.token, method: "POST", body: { startAt: slot2.startAt, note: "Clash with a class" } });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  box = await inbox(profA.token, "?category=meetings");
  assert.equal(box.results[0].type, "meeting_time_proposed");
  assert.match(box.results[0].message, /Clash with a class/);
  res = await call(`/api/meetings/${meetingId}/reschedule/respond`, { token: profA.token, method: "POST", body: { accept: true } });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal((await inbox(alice.token, "?category=meetings")).results[0].type, "meeting_time_accepted");

  // 24-hour reminder: sent once to both people, and again only after the time changes.
  const Meeting = require("../models/Meeting");
  const { sendDueReminders } = require("../services/reminderService");
  const meeting = await Meeting.findById(meetingId);
  const dayBefore = new Date(meeting.startAt.getTime() - 20 * 60 * 60 * 1000);
  assert.equal(await sendDueReminders(new Date(meeting.startAt.getTime() - 30 * 60 * 60 * 1000)), 0, "too early");
  assert.equal(await sendDueReminders(dayBefore), 1);
  assert.equal(await sendDueReminders(dayBefore), 0, "never twice");
  box = await inbox(alice.token, "?category=meetings");
  assert.equal(box.results[0].type, "meeting_reminder");
  assert.match(box.results[0].message, /Dr\. Ahmed/);
  assert.match(box.results[0].message, /Room 7A/);
  box = await inbox(profA.token, "?category=meetings");
  assert.equal(box.results[0].type, "meeting_reminder");
  assert.match(box.results[0].message, /Alice/);

  res = await call(`/api/meetings/${meetingId}/status`, { token: alice.token, method: "PATCH", body: { status: "cancelled", note: "Feeling unwell" } });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  box = await inbox(profA.token, "?category=meetings");
  assert.equal(box.results[0].type, "meeting_cancelled");
  assert.match(box.results[0].message, /Feeling unwell/);

  // Teams: applying notifies the owner; the decision notifies the applicant.
  res = await call("/api/teams", { token: bob.token, method: "POST", body: { title: "Bangla fake-news detection", description: "Build a dataset and models to detect fake news in Bangla.", positions: 2 } });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  const teamId = res.data.id;
  res = await call(`/api/teams/${teamId}/applications`, { token: alice.token, method: "POST", body: { motivation: "I have worked on Bangla text classification in my CSE courses." } });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  const appId = res.data.id;
  box = await inbox(bob.token);
  assert.equal(box.results[0].type, "team_applied");
  assert.equal(box.results[0].link, `/teams/${teamId}`);
  res = await call(`/api/teams/applications/${appId}/status`, { token: bob.token, method: "PATCH", body: { status: "accepted" } });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal((await inbox(alice.token, "?category=teams")).results[0].title, "Team application accepted");
  res = await call(`/api/teams/applications/${appId}/status`, { token: alice.token, method: "PATCH", body: { status: "left" } });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal((await inbox(bob.token)).results[0].title, "A member left your team");

  // Inbox tools: counts, filters, paging, read, unread, read-all, delete, and privacy.
  box = await inbox(alice.token);
  const aliceTotal = box.total;
  assert.equal(aliceTotal, 6);
  assert.equal(box.unread, aliceTotal);
  assert.equal((await call("/api/notifications/unread-count", { token: alice.token })).data.unread, aliceTotal);
  assert.equal(box.unreadByCategory.meetings, 3);
  assert.equal((await call("/api/notifications?category=bogus", { token: alice.token })).status, 400);
  const page = await inbox(alice.token, "?limit=2&page=2");
  assert.equal(page.results.length, 2);
  assert.equal(page.pages, Math.ceil(aliceTotal / 2));

  const first = box.results[0];
  assert.equal((await call(`/api/notifications/${first.id}/read`, { token: bob.token, method: "PATCH" })).status, 404, "not someone else's");
  assert.equal((await call(`/api/notifications/${first.id}`, { token: bob.token, method: "DELETE" })).status, 404);
  assert.equal((await call("/api/notifications/not-an-id/read", { token: alice.token, method: "PATCH" })).status, 404);
  res = await call(`/api/notifications/${first.id}/read`, { token: alice.token, method: "PATCH", body: { read: true } });
  assert.equal(res.status, 200);
  assert.equal(res.data.read, true);
  assert.equal((await inbox(alice.token, "?unread=1")).total, aliceTotal - 1);
  res = await call(`/api/notifications/${first.id}/read`, { token: alice.token, method: "PATCH", body: { read: false } });
  assert.equal(res.data.read, false);
  res = await call("/api/notifications/read-all", { token: alice.token, method: "POST", body: { category: "teams" } });
  assert.equal(res.data.updated, 1);
  res = await call("/api/notifications/read-all", { token: alice.token, method: "POST", body: {} });
  assert.equal(res.data.updated, aliceTotal - 1);
  assert.equal((await call("/api/notifications/unread-count", { token: alice.token })).data.unread, 0);
  res = await call(`/api/notifications/${first.id}`, { token: alice.token, method: "DELETE" });
  assert.equal(res.status, 200);
  assert.equal((await inbox(alice.token)).total, aliceTotal - 1);

  // No emails were sent: email alerts start switched off.
  await flushEmails();
  assert.equal(sentMail.length, 0);
});

test("email alerts follow each user's settings", { skip }, async () => {
  const { flushEmails } = require("../services/notificationService");
  const Notification = require("../models/Notification");
  const carol = await register("Carol", "carol@example.com");
  const dan = await register("Dan", "dan@example.com");
  sentMail.length = 0;

  let res = await call("/api/notifications/preferences", { token: carol.token });
  assert.equal(res.status, 200);
  assert.equal(res.data.email, false);
  assert.equal(res.data.emailConfigured, true);
  assert.equal(res.data.categories.teams, true);
  assert.equal((await call("/api/notifications/preferences", { token: carol.token, method: "PUT", body: { email: "on" } })).status, 400);
  res = await call("/api/notifications/preferences", { token: carol.token, method: "PUT", body: { email: true, categories: { meetings: false } } });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal(res.data.email, true);
  assert.equal(res.data.categories.meetings, false);
  assert.equal(res.data.categories.teams, true);
  // Saved on the account.
  assert.equal((await call("/api/notifications/preferences", { token: carol.token })).data.categories.meetings, false);

  // A team application to Carol's team is emailed to Carol only.
  res = await call("/api/teams", { token: carol.token, method: "POST", body: { title: "Climate data study group", description: "Reading group on climate data analysis with R.", positions: 3 } });
  assert.equal(res.status, 201);
  res = await call(`/api/teams/${res.data.id}/applications`, { token: dan.token, method: "POST", body: { motivation: "I use R every week for my statistics course work." } });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  await flushEmails();
  assert.equal(sentMail.length, 1);
  assert.equal(sentMail[0].to, "carol@example.com");
  assert.match(sentMail[0].subject, /New team application/);
  assert.match(sentMail[0].text, /Dan applied/);
  assert.doesNotMatch(sentMail[0].html, /dan@example\.com/, "other people's addresses never appear");
  const saved = await Notification.findOne({ type: "team_applied", recipient: carol.user.id });
  assert.ok(saved.emailedAt, "emailedAt is set after sending");

  // Meetings are switched off for Carol, so this one stays in-app only.
  const { notify } = require("../services/notificationService");
  await notify({ recipient: carol.user.id, type: "meeting_reminder", data: { otherName: "Dan", topic: "Plan", startAt: new Date() } });
  await flushEmails();
  assert.equal(sentMail.length, 1);

  // A failing mail server never breaks the action.
  require("../services/emailService").setTransport({
    async sendMail() {
      throw new Error("SMTP down");
    }
  });
  res = await call("/api/notifications/preferences", { token: dan.token, method: "PUT", body: { email: true } });
  assert.equal(res.status, 200);
  res = await call("/api/teams", { token: dan.token, method: "POST", body: { title: "Robotics reading circle", description: "Weekly paper reading on robot learning.", positions: 2 } });
  res = await call(`/api/teams/${res.data.id}/applications`, { token: carol.token, method: "POST", body: { motivation: "I built a line-following robot in my robotics course." } });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  await flushEmails();
  const failed = await Notification.findOne({ type: "team_applied", recipient: dan.user.id });
  assert.ok(failed, "the notification is still saved");
  assert.equal(failed.emailedAt, null);
  require("../services/emailService").setTransport({
    async sendMail(message) {
      sentMail.push(message);
      return { messageId: String(sentMail.length) };
    }
  });
});

test("the notifications page and navbar render", { skip }, async () => {
  const page = await fetch(`${base}/notifications`);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /<h1 class="pg-title">Notifications<\/h1>/);
  assert.match(html, /id="notif-panel"/);
  assert.match(html, /\/js\/notifications\.js/);
  // Grouped navbar: four menus, every page still reachable.
  for (const label of ["Research", "My Thesis", "Supervision", "Network"]) assert.match(html, new RegExp(`>${label}<`));
  for (const href of ["/search", "/library", "/trends", "/proposals", "/meetings", "/supervisors", "/supervision", "/portfolio", "/people", "/teams"]) {
    assert.match(html, new RegExp(`href="${href}"`));
  }
  const meetings = await (await fetch(`${base}/meetings`)).text();
  assert.match(meetings, /class="nav-group-btn active" id="ng-thesis"/, "the current page's menu is highlighted");
});
