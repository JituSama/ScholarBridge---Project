const { test } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const User = require("../models/User");
const SupervisionRequest = require("../models/SupervisionRequest");
const SupervisorProfile = require("../models/SupervisorProfile");
const { accountRole } = require("../middleware/auth");
const { publicUser, registrationFields } = require("../controllers/authController");
const { roleChangeError } = require("../controllers/adminController");
const { profileUpdate, cleanAreas } = require("../controllers/supervisorController");
const { canTransition, requestError, MAX_PENDING_PER_STUDENT } = require("../services/supervisionRules");

const id = () => new mongoose.Types.ObjectId();

const PROFILE = { acceptingStudents: true, maxStudents: 3, researchAreas: ["Machine Learning", "NLP"] };
const GOOD = {
  studentId: id(),
  supervisorId: id(),
  profile: PROFILE,
  researchArea: "nlp",
  message: "I want to work on Bangla sentiment analysis.",
  pendingCount: 0,
  hasSupervisor: false,
  acceptedCount: 0
};

test("supervisor is a valid role and is kept by accountRole and publicUser", () => {
  const supervisor = new User({ name: "Dr. Rahman", email: "rahman@example.com", role: "supervisor" });
  assert.equal(supervisor.validateSync(), undefined);
  assert.equal(accountRole(supervisor), "supervisor");
  assert.equal(publicUser(supervisor).role, "supervisor");
  assert.equal(accountRole({ role: "superuser" }), "user");
});

test("self-registration can create a supervisor but never an admin", () => {
  const fields = registrationFields({ name: "Ada", email: "ada@example.com", passwordHash: "hash", role: "supervisor" });
  assert.equal(fields.role, "supervisor");
  assert.equal(registrationFields({ name: "Ada", email: "ada@example.com", passwordHash: "hash", role: "admin" }).role, "user");
});

test("admins can set known roles on other accounts only", () => {
  const admin = id();
  assert.equal(roleChangeError({ actorId: admin, targetId: id(), role: "supervisor" }), "");
  assert.match(roleChangeError({ actorId: admin, targetId: id(), role: "owner" }), /role must be one of/);
  assert.match(roleChangeError({ actorId: admin, targetId: String(admin), role: "user" }), /own role/);
});

test("only one open request per student and supervisor", () => {
  const unique = SupervisionRequest.schema
    .indexes()
    .find((entry) => entry[1]?.unique && entry[0].student && entry[0].supervisor);
  assert.ok(unique, "expected unique index on student + supervisor");
  assert.deepEqual(unique[1].partialFilterExpression, { open: true });
});

test("SupervisionRequest.open follows the status and fields are validated", async () => {
  const request = new SupervisionRequest({
    student: id(),
    supervisor: id(),
    researchArea: "NLP",
    message: "I want to work on Bangla sentiment analysis."
  });
  await request.validate();
  assert.equal(request.status, "pending");
  assert.equal(request.open, true);
  request.status = "rejected";
  await request.validate();
  assert.equal(request.open, false);
  request.status = "maybe";
  await assert.rejects(request.validate());

  const short = new SupervisionRequest({ student: id(), supervisor: id(), researchArea: "NLP", message: "hi" });
  assert.ok(short.validateSync().errors.message);
  const missing = new SupervisionRequest({ student: id(), supervisor: id() });
  assert.ok(missing.validateSync().errors.researchArea);
});

test("status rules: supervisors accept or reject, students withdraw, decisions are final", () => {
  assert.equal(canTransition({ actor: "supervisor", from: "pending", to: "accepted" }).ok, true);
  assert.equal(canTransition({ actor: "supervisor", from: "pending", to: "rejected" }).ok, true);
  assert.equal(canTransition({ actor: "student", from: "pending", to: "withdrawn" }).ok, true);
  assert.equal(canTransition({ actor: "student", from: "pending", to: "accepted" }).ok, false);
  assert.equal(canTransition({ actor: "supervisor", from: "pending", to: "withdrawn" }).ok, false);
  assert.match(canTransition({ actor: "supervisor", from: "rejected", to: "accepted" }).error, /already rejected/);
  assert.match(canTransition({ actor: "student", from: "accepted", to: "withdrawn" }).error, /already accepted/);
});

test("requestError checks the request before it is sent", () => {
  assert.deepEqual(requestError(GOOD), { status: 200, error: "" });
  const same = id();
  assert.match(requestError({ ...GOOD, studentId: same, supervisorId: String(same) }).error, /yourself/);
  assert.match(requestError({ ...GOOD, hasSupervisor: true }).error, /already have an accepted supervisor/);
  assert.match(requestError({ ...GOOD, profile: { ...PROFILE, acceptingStudents: false } }).error, /not taking/);
  assert.match(requestError({ ...GOOD, acceptedCount: 3 }).error, /no open places/);
  assert.match(requestError({ ...GOOD, researchArea: "Astronomy" }).error, /research areas/);
  assert.match(requestError({ ...GOOD, message: "too short" }).error, /20 to 2000/);
  const tooMany = requestError({ ...GOOD, pendingCount: MAX_PENDING_PER_STUDENT });
  assert.equal(tooMany.status, 409);
  assert.match(tooMany.error, /pending requests/);
});

test("profileUpdate cleans the professor profile form", () => {
  const { error, fields } = profileUpdate({
    designation: "  Lecturer ",
    researchAreas: "Machine Learning, NLP, machine learning, ",
    maxStudents: "4",
    acceptingStudents: false
  });
  assert.equal(error, "");
  assert.equal(fields.designation, "Lecturer");
  assert.deepEqual(fields.researchAreas, ["Machine Learning", "NLP"]);
  assert.equal(fields.maxStudents, 4);
  assert.equal(fields.acceptingStudents, false);
  assert.equal(profileUpdate({}).fields.maxStudents, 5);
  assert.match(profileUpdate({ maxStudents: 0 }).error, /Maximum students/);
  assert.match(profileUpdate({ maxStudents: 2.5 }).error, /Maximum students/);
  assert.deepEqual(cleanAreas(["  A  b ", "a B"]), ["A b"]);
});

test("SupervisorProfile has one profile per user", () => {
  assert.equal(SupervisorProfile.schema.path("user").options.unique, true);
  assert.equal(new SupervisorProfile({ user: id() }).maxStudents, 5);
});
