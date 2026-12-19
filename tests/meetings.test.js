// Feature 11: weekly availability and slot building (Asia/Dhaka).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  parseTime,
  validateAvailability,
  zonedToUtc,
  buildSlots,
  isBookableSlot
} = require("../services/availabilityService");

const TZ = "Asia/Dhaka"; // UTC+6, no daylight saving
// Wednesday 2026-12-09 00:00 in Dhaka.
const NOW = new Date("2026-12-08T18:00:00.000Z");
const MONDAY_MORNING = [{ dayOfWeek: 1, startTime: "10:00", endTime: "11:00" }];

test("parseTime accepts 24-hour HH:MM only", () => {
  assert.equal(parseTime("09:30"), 570);
  assert.equal(parseTime("23:59"), 1439);
  assert.equal(parseTime("24:00"), null);
  assert.equal(parseTime("9:30"), null);
  assert.equal(parseTime(""), null);
});

test("validateAvailability sorts windows and rejects bad input", () => {
  const ok = validateAvailability(
    [
      { dayOfWeek: 3, startTime: "14:00", endTime: "16:00" },
      { dayOfWeek: 1, startTime: "10:00", endTime: "11:00" }
    ],
    30
  );
  assert.equal(ok.error, "");
  assert.deepEqual(ok.windows.map((w) => w.dayOfWeek), [1, 3]);

  assert.match(validateAvailability([{ dayOfWeek: 7, startTime: "10:00", endTime: "11:00" }], 30).error, /day of the week/);
  assert.match(validateAvailability([{ dayOfWeek: 1, startTime: "10:00", endTime: "10:20" }], 30).error, /shorter than one/);
  assert.match(validateAvailability([{ dayOfWeek: 1, startTime: "11:00", endTime: "10:00" }], 30).error, /shorter than one/);
  assert.match(validateAvailability([{ dayOfWeek: 1, startTime: "10am", endTime: "11:00" }], 30).error, /HH:MM/);
  assert.match(
    validateAvailability(
      [
        { dayOfWeek: 1, startTime: "10:00", endTime: "12:00" },
        { dayOfWeek: 1, startTime: "11:30", endTime: "13:00" }
      ],
      30
    ).error,
    /overlap/
  );
  assert.match(validateAvailability("Monday", 30).error, /list/);
});

test("zonedToUtc converts Dhaka wall-clock time to UTC", () => {
  assert.equal(zonedToUtc(2026, 12, 14, 10 * 60, TZ).toISOString(), "2026-12-14T04:00:00.000Z");
});

test("buildSlots splits windows into slots and marks booked ones", () => {
  const booked = new Set(["2026-12-14T04:30:00.000Z"]);
  const days = buildSlots({
    availability: MONDAY_MORNING,
    slotMinutes: 30,
    fromDate: "2026-12-09",
    days: 7,
    bookedStarts: booked,
    now: NOW,
    timeZone: TZ
  });
  assert.equal(days.length, 7);
  const monday = days.find((d) => d.date === "2026-12-14");
  assert.equal(monday.weekday, "Mon");
  assert.deepEqual(
    monday.slots.map((s) => [s.time, s.startAt, s.available]),
    [
      ["10:00", "2026-12-14T04:00:00.000Z", true],
      ["10:30", "2026-12-14T04:30:00.000Z", false]
    ]
  );
  assert.equal(days.filter((d) => d.date !== "2026-12-14").every((d) => d.slots.length === 0), true);
});

test("buildSlots hides slots in the past and inside the one-hour lead time", () => {
  // Monday 2026-12-14 10:10 Dhaka time.
  const now = new Date("2026-12-14T04:10:00.000Z");
  const [today] = buildSlots({ availability: MONDAY_MORNING, slotMinutes: 30, fromDate: "2026-12-14", days: 1, now, timeZone: TZ });
  assert.equal(today.slots.length, 0);
});

test("isBookableSlot only accepts aligned slot starts inside availability", () => {
  const args = { availability: MONDAY_MORNING, slotMinutes: 30, now: NOW, timeZone: TZ };
  assert.equal(isBookableSlot({ ...args, startAt: "2026-12-14T04:00:00.000Z" }), true);
  assert.equal(isBookableSlot({ ...args, startAt: "2026-12-14T04:30:00.000Z" }), true);
  assert.equal(isBookableSlot({ ...args, startAt: "2026-12-14T04:15:00.000Z" }), false, "not aligned");
  assert.equal(isBookableSlot({ ...args, startAt: "2026-12-14T05:00:00.000Z" }), false, "after the window");
  assert.equal(isBookableSlot({ ...args, startAt: "2026-12-15T04:00:00.000Z" }), false, "wrong weekday");
  assert.equal(isBookableSlot({ ...args, startAt: "2026-12-07T04:00:00.000Z" }), false, "in the past");
  assert.equal(isBookableSlot({ ...args, startAt: "2027-06-14T04:00:00.000Z" }), false, "beyond 60 days");
  assert.equal(isBookableSlot({ ...args, startAt: "not a date" }), false);
});

// ---------- meeting rules ----------
const rules = require("../services/meetingRules");

test("meeting status changes follow who may do what", () => {
  const future = new Date(Date.now() + 3 * 3600 * 1000);
  const ok = (actor, from, to) => rules.canTransition({ actor, from, to, startAt: future }).ok;
  assert.equal(ok("supervisor", "pending", "confirmed"), true);
  assert.equal(ok("supervisor", "pending", "declined"), true);
  assert.equal(ok("supervisor", "confirmed", "cancelled"), true);
  assert.equal(ok("student", "pending", "cancelled"), true);
  assert.equal(ok("student", "confirmed", "cancelled"), true);
  assert.equal(ok("student", "pending", "confirmed"), false, "students cannot confirm");
  assert.equal(ok("supervisor", "declined", "confirmed"), false, "declined is final");
  assert.equal(ok("student", "cancelled", "pending"), false);
  const past = rules.canTransition({ actor: "supervisor", from: "pending", to: "confirmed", startAt: new Date(Date.now() - 60000) });
  assert.match(past.error, /already passed/);
});

test("only the other side can answer a proposed time", () => {
  const meeting = {
    status: "confirmed",
    startAt: new Date(Date.now() + 86400000),
    proposal: { by: "student", startAt: new Date(Date.now() + 2 * 86400000) }
  };
  assert.equal(rules.canRespond({ actor: "supervisor", meeting }).ok, true);
  assert.match(rules.canRespond({ actor: "student", meeting }).error, /Wait for the other person/);
  assert.match(rules.canRespond({ actor: "supervisor", meeting: { ...meeting, proposal: null } }).error, /no new time/);
  assert.match(rules.canPropose({ meeting: { ...meeting, status: "cancelled" } }).error, /cannot be rescheduled/);
});

test("display status works out completed, expired and proposed meetings", () => {
  const now = new Date("2026-12-20T10:00:00Z");
  const past = { startAt: new Date("2026-12-19T10:00:00Z"), endAt: new Date("2026-12-19T10:30:00Z") };
  const future = { startAt: new Date("2026-12-21T10:00:00Z"), endAt: new Date("2026-12-21T10:30:00Z") };
  assert.equal(rules.displayStatus({ ...past, status: "confirmed" }, now), "completed");
  assert.equal(rules.displayStatus({ ...past, status: "pending" }, now), "expired");
  assert.equal(rules.displayStatus({ ...future, status: "confirmed", proposal: { by: "student" } }, now), "reschedule_proposed");
  assert.equal(rules.displayStatus({ ...future, status: "declined" }, now), "declined");
});

test("booking fields and custom times are checked", () => {
  assert.match(rules.bookingError({ topic: "Hi" }), /3 to 150/);
  assert.match(rules.bookingError({ topic: "Chapter 2 review", mode: "phone" }), /Online/);
  assert.equal(rules.bookingError({ topic: "Chapter 2 review", note: "", mode: "in_person" }), "");
  const now = new Date("2026-12-20T04:00:00Z");
  assert.match(rules.checkCustomTime("2026-12-20T04:30:00Z", now), /at least 60 minutes/);
  assert.match(rules.checkCustomTime("2026-12-20T06:07:00Z", now), /5-minute/);
  assert.match(rules.checkCustomTime("2027-04-20T06:00:00Z", now), /next 60 days/);
  assert.equal(rules.checkCustomTime("2026-12-21T06:30:00Z", now), "");
});

// ---------- Google service helpers ----------
const google = require("../services/googleService");

test("Google refresh tokens are encrypted and decrypt back", () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || "unit-test-secret-at-least-32-characters";
  const sealed = google.encrypt("1//refresh-token-value");
  assert.notEqual(sealed, "1//refresh-token-value");
  assert.equal(sealed.includes("refresh"), false);
  assert.equal(google.decrypt(sealed), "1//refresh-token-value");
  assert.notEqual(google.encrypt("same"), google.encrypt("same"), "random IV each time");
});

test("Google sign-in URL asks for calendar access and offline tokens", () => {
  process.env.GOOGLE_CLIENT_ID = "client-123.apps.googleusercontent.com";
  process.env.GOOGLE_REDIRECT_URI = "http://localhost:9364/auth/google/callback";
  const url = new URL(google.authUrl("state-abc"));
  assert.equal(url.origin + url.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
  assert.equal(url.searchParams.get("client_id"), "client-123.apps.googleusercontent.com");
  assert.equal(url.searchParams.get("redirect_uri"), "http://localhost:9364/auth/google/callback");
  assert.equal(url.searchParams.get("access_type"), "offline");
  assert.equal(url.searchParams.get("state"), "state-abc");
  assert.match(url.searchParams.get("scope"), /calendar\.events/);
  assert.match(url.searchParams.get("scope"), /openid email profile/);
  delete process.env.GOOGLE_CLIENT_ID;
  delete process.env.GOOGLE_REDIRECT_URI;
});

test("calendar events carry Meet, attendees and reminders for both people", () => {
  const body = google.eventBody({
    requestId: "sb-1",
    summary: "ScholarBridge: Chapter 2",
    description: "x",
    startAt: "2026-12-21T04:00:00.000Z",
    endAt: "2026-12-21T04:30:00.000Z",
    attendees: ["student@example.com"],
    withMeet: true
  });
  assert.equal(body.start.dateTime, "2026-12-21T04:00:00.000Z");
  assert.equal(body.start.timeZone, "Asia/Dhaka");
  assert.deepEqual(body.attendees, [{ email: "student@example.com" }]);
  assert.equal(body.conferenceData.createRequest.conferenceSolutionKey.type, "hangoutsMeet");
  assert.deepEqual(body.reminders.overrides.map((r) => r.minutes), [1440, 30]);
  const inPerson = google.eventBody({ startAt: new Date(), endAt: new Date(), location: "Room 7A", withMeet: false });
  assert.equal(inPerson.conferenceData, undefined);
  assert.equal(inPerson.location, "Room 7A");
});
