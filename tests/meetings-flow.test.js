// Feature 11: end-to-end meeting scheduler flow over HTTP against a real MongoDB,
// including Google sign-in and Google Calendar/Meet calls answered by a fake Google.
// Skipped unless TEST_MONGODB_URI is set. Use a throwaway database: it is dropped at the start and end.
//   TEST_MONGODB_URI=mongodb://127.0.0.1:27017/scholarbridge_test npm test
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const uri = process.env.TEST_MONGODB_URI && process.env.TEST_MONGODB_URI.replace(/\/([^/?]+)(\?|$)/, "/$1_meetings$2");
const skip = uri ? false : "set TEST_MONGODB_URI to run the meeting scheduler flow against MongoDB";

let server;
let base;

// ---------- fake Google ----------
const PROFILES = {
  "sup-code": { sub: "g-sup-1", email: "dr.rahman@gmail.com", name: "Dr. Rahman", email_verified: true },
  "new-code": { sub: "g-new-1", email: "nobody@gmail.com", name: "No Body", email_verified: true },
  "stu-code": { sub: "g-stu-1", email: "student.google@gmail.com", name: "Student One", email_verified: true }
};
const calls = [];
let refreshFails = false;
let eventCounter = 0;

function reply(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body
  };
}

async function fakeGoogle(url, options = {}) {
  const method = options.method || "GET";
  calls.push({ url, method, body: options.body });
  if (url.startsWith("https://oauth2.googleapis.com/token")) {
    const form = new URLSearchParams(options.body);
    if (form.get("grant_type") === "authorization_code") {
      const code = form.get("code");
      if (!PROFILES[code]) return reply(400, { error: "invalid_grant" });
      return reply(200, {
        access_token: `at-${code}`,
        refresh_token: `rt-${code}`,
        expires_in: 3599,
        scope: "openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/calendar.events"
      });
    }
    if (refreshFails) return reply(400, { error: "invalid_grant" });
    return reply(200, { access_token: `fresh-${form.get("refresh_token")}`, expires_in: 3599 });
  }
  if (url.startsWith("https://openidconnect.googleapis.com/v1/userinfo")) {
    const code = String(options.headers.Authorization).replace("Bearer at-", "");
    return reply(200, PROFILES[code]);
  }
  if (url.startsWith("https://oauth2.googleapis.com/revoke")) {
    return reply(200, {});
  }
  if (url.startsWith("https://www.googleapis.com/calendar/v3/calendars/primary/events")) {
    if (method === "POST") {
      eventCounter += 1;
      const body = JSON.parse(options.body);
      return reply(200, {
        id: `evt${eventCounter}`,
        htmlLink: `https://calendar.google.com/event?eid=evt${eventCounter}`,
        hangoutLink: body.conferenceData ? `https://meet.google.com/abc-defg-${eventCounter}` : undefined
      });
    }
    if (method === "PATCH") {
      const id = url.split("/events/")[1].split("?")[0];
      return reply(200, { id, htmlLink: `https://calendar.google.com/event?eid=${id}` });
    }
    if (method === "DELETE") {
      return { ok: true, status: 204, json: async () => ({}) };
    }
  }
  return reply(404, { error: "unexpected call in test" });
}

// ---------- helpers ----------
async function call(path, { token, method = "GET", body, redirect } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    redirect: redirect || "follow"
  });
  const location = res.headers.get("location") || "";
  return { status: res.status, location, data: await res.json().catch(() => ({})) };
}

async function register(name, email, role = "user") {
  const res = await call("/api/auth/register", { method: "POST", body: { name, email, password: "Password123", role } });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  return res.data;
}

// Runs the browser side of "Continue with Google": start -> (Google) -> callback.
async function googleSignIn(startPath, code) {
  const start = await call(startPath, { redirect: "manual" });
  assert.equal(start.status, 302);
  assert.match(start.location, /^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?/);
  const state = new URL(start.location).searchParams.get("state");
  return call(`/auth/google/callback?code=${code}&state=${encodeURIComponent(state)}`, { redirect: "manual" });
}

function tokenFrom(location) {
  return new URLSearchParams(location.split("#")[1]).get("token");
}

before(async () => {
  if (skip) return;
  process.env.JWT_SECRET = process.env.JWT_SECRET || "meetings-flow-test-secret-32-chars-long";
  process.env.GOOGLE_CLIENT_ID = "test-client.apps.googleusercontent.com";
  process.env.GOOGLE_CLIENT_SECRET = "GOCSPX-test";
  process.env.GOOGLE_REDIRECT_URI = "http://localhost:9364/auth/google/callback";
  require("../services/googleService").setHttp(fakeGoogle);
  await mongoose.connect(uri);
  await mongoose.connection.dropDatabase();
  await Promise.all(
    ["User", "SupervisionRequest", "SupervisorProfile", "Meeting", "GoogleAccount"].map((name) => require(`../models/${name}`).init())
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

test("Google sign-up, sign-in and the no-account case", { skip }, async () => {
  const User = require("../models/User");
  const GoogleAccount = require("../models/GoogleAccount");
  const SupervisorProfile = require("../models/SupervisorProfile");

  // A new supervisor signs up with Google.
  let res = await googleSignIn("/auth/google?intent=register&role=supervisor&next=/meetings", "sup-code");
  assert.equal(res.status, 302);
  assert.match(res.location, /^\/auth\/google\/done#token=/);
  assert.match(res.location, /next=%2Fsupervisor-profile/, "new supervisors fill in their profile first");
  const token = tokenFrom(res.location);
  res = await call("/api/auth/me", { token });
  assert.equal(res.data.user.role, "supervisor");
  assert.equal(res.data.user.email, "dr.rahman@gmail.com");
  const sup = await User.findOne({ email: "dr.rahman@gmail.com" });
  assert.equal(sup.googleId, "g-sup-1");
  assert.ok(await SupervisorProfile.exists({ user: sup._id }));
  const link = await GoogleAccount.findOne({ user: sup._id }).select("+refreshToken");
  assert.equal(link.calendarAccess, true);
  assert.notEqual(link.refreshToken, "rt-sup-code", "refresh token is stored encrypted");
  assert.equal(require("../services/googleService").decrypt(link.refreshToken), "rt-sup-code");

  // Signing in again with the same Google account finds the same user.
  res = await googleSignIn("/auth/google?intent=login&next=/meetings", "sup-code");
  assert.match(res.location, /next=%2Fmeetings/);
  assert.equal(await User.countDocuments({ email: "dr.rahman@gmail.com" }), 1);

  // Google sign-in without an account sends the user to sign up.
  res = await googleSignIn("/auth/google?intent=login", "new-code");
  assert.equal(res.location, "/register?google=noaccount&email=nobody%40gmail.com");
  assert.equal(await User.countDocuments({ email: "nobody@gmail.com" }), 0);

  // A forged or expired state is refused.
  res = await call("/auth/google/callback?code=sup-code&state=forged", { redirect: "manual" });
  assert.match(res.location, /^\/login\?google_error=/);
  // Cancelling on Google's page goes back with a message.
  const start = await call("/auth/google?intent=login", { redirect: "manual" });
  const state = new URL(start.location).searchParams.get("state");
  res = await call(`/auth/google/callback?error=access_denied&state=${encodeURIComponent(state)}`, { redirect: "manual" });
  assert.match(res.location, /google_error=Google%20access%20was%20cancelled/);

  // Password sign-in is not possible for a Google-only account, but nothing crashes.
  res = await call("/api/auth/login", { method: "POST", body: { email: "dr.rahman@gmail.com", password: "Password123" } });
  assert.equal(res.status, 401);
});

test("students book, supervisors confirm, both reschedule and cancel with Google Calendar in sync", { skip }, async () => {
  const Meeting = require("../models/Meeting");
  const SupervisorProfile = require("../models/SupervisorProfile");
  const User = require("../models/User");

  // The supervisor from the first test signs in with Google again.
  let res = await googleSignIn("/auth/google?intent=login", "sup-code");
  const supToken = tokenFrom(res.location);
  const sup = await User.findOne({ email: "dr.rahman@gmail.com" });
  await SupervisorProfile.updateOne({ user: sup._id }, { researchAreas: ["NLP"], acceptingStudents: true });

  const stu = await register("Student One", "stu1@example.com");
  const outsider = await register("Student Two", "stu2@example.com");

  // No accepted supervisor yet: no slots, no booking.
  res = await call("/api/meetings/slots", { token: stu.token });
  assert.equal(res.status, 409);
  assert.equal(res.data.code, "no_supervisor");

  res = await call("/api/supervision-requests", {
    token: stu.token,
    method: "POST",
    body: { supervisorId: String(sup._id), researchArea: "NLP", message: "I would like to research low-resource NLP for Bangla." }
  });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  res = await call(`/api/supervision-requests/${res.data.id}/status`, { token: supToken, method: "PATCH", body: { status: "accepted" } });
  assert.equal(res.status, 200);

  // Weekly hours: only supervisors; bad windows rejected.
  res = await call("/api/meetings/availability", { token: stu.token, method: "PUT", body: {} });
  assert.equal(res.status, 403);
  res = await call("/api/meetings/availability", {
    token: supToken,
    method: "PUT",
    body: { slotMinutes: 30, availability: [{ dayOfWeek: 1, startTime: "10:00", endTime: "10:10" }] }
  });
  assert.equal(res.status, 400);
  const everyDay = [0, 1, 2, 3, 4, 5, 6].map((d) => ({ dayOfWeek: d, startTime: "09:00", endTime: "17:00" }));
  res = await call("/api/meetings/availability", {
    token: supToken,
    method: "PUT",
    body: { slotMinutes: 30, availability: everyDay, officeLocation: "Room 7A-12" }
  });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal(res.data.availability.length, 7);
  // The supervisor profile form must not wipe the meeting hours.
  res = await call("/api/supervisors/me/profile", { token: supToken, method: "PUT", body: { researchAreas: "NLP", department: "CSE", officeLocation: "Room 7A-12" } });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal((await SupervisorProfile.findOne({ user: sup._id })).availability.length, 7);

  // Slots for the next week (start from tomorrow so the 1-hour lead time never matters).
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  res = await call(`/api/meetings/slots?from=${tomorrow}&days=7`, { token: stu.token });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal(res.data.supervisor.name, "Dr. Rahman");
  assert.equal(res.data.days.length, 7);
  const [slotA, slotB, slotC, slotD, slotE] = res.data.days[1].slots;
  assert.equal(res.data.days[1].slots.length, 16);

  // Booking checks.
  res = await call("/api/meetings", { token: supToken, method: "POST", body: { startAt: slotA.startAt, topic: "Hello" } });
  assert.equal(res.status, 403, "supervisors do not book");
  res = await call("/api/meetings", { token: stu.token, method: "POST", body: { startAt: slotA.startAt, topic: "Hi" } });
  assert.equal(res.status, 400);
  res = await call("/api/meetings", { token: stu.token, method: "POST", body: { startAt: "2026-01-01T00:07:00Z", topic: "Literature review" } });
  assert.equal(res.status, 400);
  res = await call("/api/meetings", { token: outsider.token, method: "POST", body: { startAt: slotA.startAt, topic: "Literature review" } });
  assert.equal(res.status, 409, "only students with an accepted supervisor can book");

  res = await call("/api/meetings", {
    token: stu.token,
    method: "POST",
    body: { startAt: slotA.startAt, topic: "Literature review", note: "Chapter 2 draft", mode: "online" }
  });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  const online = res.data;
  assert.equal(online.status, "pending");
  assert.equal(online.viewerIs, "student");
  assert.equal(online.endAt, slotA.endAt);
  res = await call("/api/meetings", { token: stu.token, method: "POST", body: { startAt: slotA.startAt, topic: "Again" } });
  assert.equal(res.status, 409, "slot already taken");

  // The slot now shows as taken; the bell counts it for the supervisor.
  res = await call(`/api/meetings/slots?from=${tomorrow}&days=7`, { token: stu.token });
  assert.equal(res.data.days[1].slots[0].available, false);
  res = await call("/api/meetings/summary", { token: supToken });
  assert.equal(res.data.waitingForMe, 1);

  // Students cannot confirm; outsiders cannot see the meeting.
  res = await call(`/api/meetings/${online.id}/status`, { token: stu.token, method: "PATCH", body: { status: "confirmed" } });
  assert.equal(res.status, 400);
  res = await call(`/api/meetings/${online.id}/status`, { token: outsider.token, method: "PATCH", body: { status: "cancelled" } });
  assert.equal(res.status, 404);

  // Confirm: a Google Calendar event with a Meet link is created and the student invited.
  calls.length = 0;
  res = await call(`/api/meetings/${online.id}/status`, { token: supToken, method: "PATCH", body: { status: "confirmed", note: "See you then" } });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal(res.data.status, "confirmed");
  assert.equal(res.data.supervisorNote, "See you then");
  assert.match(res.data.google.meetLink, /^https:\/\/meet\.google\.com\//);
  assert.equal(res.data.google.error, "");
  const created = calls.find((c) => c.method === "POST" && c.url.includes("/calendar/v3/"));
  assert.ok(created, "event created");
  assert.match(created.url, /conferenceDataVersion=1&sendUpdates=all/);
  const eventBody = JSON.parse(created.body);
  assert.deepEqual(eventBody.attendees, [{ email: "stu1@example.com" }]);
  assert.equal(eventBody.conferenceData.createRequest.conferenceSolutionKey.type, "hangoutsMeet");
  res = await call("/api/meetings/summary", { token: stu.token });
  assert.equal(res.data.next.id, online.id);
  assert.match(res.data.next.google.meetLink, /meet\.google\.com/);

  // Student proposes a new time; supervisor accepts; the event moves.
  res = await call(`/api/meetings/${online.id}/reschedule`, { token: stu.token, method: "POST", body: { startAt: "2026-01-01T00:07:00Z" } });
  assert.equal(res.status, 400, "students must pick an open slot");
  res = await call(`/api/meetings/${online.id}/reschedule`, { token: stu.token, method: "POST", body: { startAt: slotC.startAt, note: "Clash with a class" } });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal(res.data.displayStatus, "reschedule_proposed");
  res = await call(`/api/meetings/${online.id}/reschedule/respond`, { token: stu.token, method: "POST", body: { accept: true } });
  assert.equal(res.status, 400, "cannot answer your own proposal");
  res = await call("/api/meetings/summary", { token: supToken });
  assert.equal(res.data.waitingForMe, 1);
  calls.length = 0;
  res = await call(`/api/meetings/${online.id}/reschedule/respond`, { token: supToken, method: "POST", body: { accept: true } });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal(res.data.startAt, slotC.startAt);
  assert.equal(res.data.status, "confirmed");
  assert.equal(res.data.proposal, null);
  assert.ok(calls.find((c) => c.method === "PATCH" && c.url.includes("/events/evt1")), "event updated");

  // Supervisor proposes any time; student keeps the current one.
  const custom = new Date(new Date(slotC.startAt).getTime() + 2 * 86400000 + 15 * 60000).toISOString();
  res = await call(`/api/meetings/${online.id}/reschedule`, { token: supToken, method: "POST", body: { startAt: custom } });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  res = await call(`/api/meetings/${online.id}/reschedule/respond`, { token: stu.token, method: "POST", body: { accept: false } });
  assert.equal(res.status, 200);
  assert.equal(res.data.startAt, slotC.startAt);
  assert.equal(res.data.proposal, null);

  // In-person meeting: uses the office; confirmed even after Google is disconnected.
  res = await call("/api/meetings", { token: stu.token, method: "POST", body: { startAt: slotE.startAt, topic: "Draft feedback", mode: "in_person" } });
  assert.equal(res.status, 201);
  const inPerson = res.data;
  assert.equal(inPerson.location, "Room 7A-12");

  // Student cancels the online meeting: the event is deleted.
  calls.length = 0;
  res = await call(`/api/meetings/${online.id}/status`, { token: stu.token, method: "PATCH", body: { status: "cancelled", note: "Feeling ill" } });
  assert.equal(res.status, 200);
  assert.equal(res.data.status, "cancelled");
  assert.equal(res.data.cancelledBy, "student");
  assert.ok(calls.find((c) => c.method === "DELETE" && c.url.includes("/events/evt1")), "event deleted");
  res = await call(`/api/meetings/${online.id}/reschedule`, { token: stu.token, method: "POST", body: { startAt: slotD.startAt } });
  assert.equal(res.status, 400, "cancelled meetings cannot move");

  // The freed slot can be booked again.
  res = await call("/api/meetings", { token: stu.token, method: "POST", body: { startAt: slotA.startAt, topic: "Methodology", mode: "online" } });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  const second = res.data;

  // Without Google, online meetings cannot be confirmed, in-person ones can.
  res = await call("/api/google/connection", { token: supToken, method: "DELETE" });
  assert.equal(res.status, 200);
  res = await call("/api/google/status", { token: supToken });
  assert.equal(res.data.connected, false);
  res = await call(`/api/meetings/${second.id}/status`, { token: supToken, method: "PATCH", body: { status: "confirmed" } });
  assert.equal(res.status, 409);
  assert.equal(res.data.code, "google_required");
  res = await call(`/api/meetings/${inPerson.id}/status`, { token: supToken, method: "PATCH", body: { status: "confirmed" } });
  assert.equal(res.status, 200);
  assert.equal(res.data.google.synced, false);
  assert.equal(res.data.google.error, "");

  // Reconnect from the Meetings page.
  res = await call("/api/google/connect-url", { token: supToken, method: "POST" });
  assert.equal(res.status, 200);
  const connectState = new URL(res.data.url).searchParams.get("state");
  res = await call(`/auth/google/callback?code=sup-code&state=${encodeURIComponent(connectState)}`, { redirect: "manual" });
  assert.equal(res.location, "/meetings?google=connected");

  // An expired Google token: the meeting is still confirmed and shows a reconnect message.
  refreshFails = true;
  require("../services/googleService").setHttp(fakeGoogle); // clears cached access tokens
  res = await call(`/api/meetings/${second.id}/status`, { token: supToken, method: "PATCH", body: { status: "confirmed" } });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal(res.data.status, "confirmed");
  assert.match(res.data.google.error, /Reconnect Google/);
  res = await call("/api/google/status", { token: supToken });
  assert.equal(res.data.needsReconnect, true);

  // After reconnecting, Retry adds it to Google Calendar.
  refreshFails = false;
  res = await call("/api/google/connect-url", { token: supToken, method: "POST" });
  const state2 = new URL(res.data.url).searchParams.get("state");
  await call(`/auth/google/callback?code=sup-code&state=${encodeURIComponent(state2)}`, { redirect: "manual" });
  res = await call(`/api/meetings/${second.id}/sync`, { token: stu.token, method: "POST" });
  assert.equal(res.status, 200);
  assert.equal(res.data.google.error, "");
  assert.match(res.data.google.meetLink, /meet\.google\.com/);

  // Supervisor declines nothing left; lists and counts are consistent.
  res = await call("/api/meetings", { token: stu.token });
  assert.equal(res.data.results.length, 3);
  assert.equal(res.data.counts.past, 1);
  res = await call("/api/meetings", { token: outsider.token });
  assert.equal(res.data.results.length, 0);
  assert.equal(await Meeting.countDocuments({ active: true }), 2);
});
