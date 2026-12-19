// Notification center: message text, preferences and email building (no database needed).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { CATEGORIES, TYPES, buildNotification, defaultPreferences, readPreferences, parsePreferences, wantsEmail } = require("../services/notificationRules");
const email = require("../services/emailService");

test("every notification type builds a title, message, known category and local link", () => {
  const data = {
    actorName: "Dr. Ahmed",
    title: "Bangla sentiment analysis",
    status: "accepted",
    note: "Looks good",
    area: "NLP",
    topic: "Literature review",
    startAt: "2026-12-20T04:00:00Z",
    otherName: "Alice",
    mode: "in_person",
    location: "Room 7A",
    teamTitle: "Fake news team",
    teamId: "abc123"
  };
  for (const type of Object.keys(TYPES)) {
    const built = buildNotification(type, data);
    assert.ok(built, type);
    assert.ok(built.title.length > 0, type);
    assert.ok(built.message.length > 0, type);
    assert.ok(CATEGORIES[built.category], type);
    assert.ok(built.link.startsWith("/"), type);
  }
  assert.equal(buildNotification("nope", data), null);
});

test("messages use Bangladesh time, decisions and notes", () => {
  const m = buildNotification("meeting_confirmed", { actorName: "Dr. Ahmed", startAt: "2026-12-20T04:00:00Z", note: "See you" });
  assert.match(m.message, /Sun 20 Dec, 10:00/);
  assert.match(m.message, /See you/);
  const p = buildNotification("proposal_reviewed", { actorName: "Dr. Ahmed", title: "X", status: "revision_required", note: "Fix methods" });
  assert.equal(p.title, "Revision requested");
  assert.match(p.message, /asked for a revision/);
  const auto = buildNotification("supervision_withdrawn", { actorName: "Alice", automatic: true });
  assert.match(auto.message, /another supervisor accepted/);
  const team = buildNotification("team_decided", { actorName: "Bob", teamTitle: "T", teamId: "42", status: "removed" });
  assert.equal(team.title, "Removed from team");
  assert.equal(team.link, "/teams/42");
});

test("long text is clipped to the stored limits", () => {
  const m = buildNotification("proposal_submitted", { actorName: "A", title: "x".repeat(1000) });
  assert.ok(m.message.length <= 400);
  assert.ok(m.message.includes("…"));
});

test("email alerts are off by default and follow the category switches", () => {
  const prefs = defaultPreferences();
  assert.equal(prefs.email, false);
  assert.equal(wantsEmail(prefs, "meetings"), false);
  const on = parsePreferences({ email: true, categories: { teams: false, unknown: true } }, prefs).prefs;
  assert.equal(wantsEmail(on, "meetings"), true);
  assert.equal(wantsEmail(on, "teams"), false);
  assert.equal(on.categories.unknown, undefined);
  assert.ok(parsePreferences({ email: "yes" }, prefs).error);
  assert.ok(parsePreferences({ categories: { meetings: 1 } }, prefs).error);
  assert.deepEqual(readPreferences(null), defaultPreferences());
});

test("alert email escapes text and links back to the app", () => {
  process.env.EMAIL_USER = "scholarbridge.alerts@gmail.com";
  process.env.APP_URL = "http://localhost:9364/";
  const mail = email.buildEmail({ to: "alice@example.com", title: "Hi <b>there</b>", message: "A & B", link: "/meetings" });
  assert.equal(mail.to, "alice@example.com");
  assert.equal(mail.subject, "ScholarBridge: Hi <b>there</b>");
  assert.match(mail.html, /Hi &lt;b&gt;there&lt;\/b&gt;/);
  assert.match(mail.html, /A &amp; B/);
  assert.match(mail.html, /href="http:\/\/localhost:9364\/meetings"/);
  assert.match(mail.text, /http:\/\/localhost:9364\/meetings/);
  assert.match(mail.from, /scholarbridge\.alerts@gmail\.com/);
  delete process.env.EMAIL_USER;
  delete process.env.APP_URL;
});

test("email is off when Gmail is not set up", () => {
  delete process.env.EMAIL_USER;
  delete process.env.EMAIL_APP_PASSWORD;
  assert.equal(email.isConfigured(), false);
});
