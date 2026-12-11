const { test } = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const { getToken } = require("../middleware/auth");
const User = require("../models/User");
const { registrationFields, validatePassword, signToken } = require("../controllers/authController");

test("getToken reads Bearer header", () => {
  assert.equal(getToken({ headers: { authorization: "Bearer abc" } }), "abc");
  assert.equal(getToken({ headers: {} }), null);
});

test("JWT payload carries userId and not a client-supplied role", () => {
  const token = jwt.sign({ userId: "u1" }, "test-secret", { expiresIn: "1h" });
  const payload = jwt.verify(token, "test-secret");
  assert.equal(payload.userId, "u1");
  assert.equal(payload.role, undefined);
});

test("new users default to the user role and cannot take an arbitrary role", () => {
  const user = new User({ name: "Ada Lovelace", email: "ada@example.com", passwordHash: "hash" });
  assert.equal(user.role, "user");
  const invalid = new User({ name: "Ada Lovelace", email: "ada@example.com", role: "superuser" });
  assert.ok(invalid.validateSync());
  assert.equal(user.toJSON().passwordHash, undefined);
});

test("signToken records the account role and omits the password hash", () => {
  const previous = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "unit-test-secret-value-with-32-chars";
  try {
    const token = signToken({ _id: "abc123", role: "admin", passwordHash: "not-included" });
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    assert.equal(payload.userId, "abc123");
    assert.equal(payload.role, "admin");
    assert.equal(payload.passwordHash, undefined);
  } finally {
    if (previous == null) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = previous;
    }
  }
});

test("registration always assigns the user role", () => {
  const fields = registrationFields({
    name: "Ada Lovelace",
    email: "ada@example.com",
    passwordHash: "hash",
    role: "admin"
  });
  assert.equal(fields.role, "user");
  assert.equal(validatePassword("short"), "Password must be 8 to 128 characters.");
  assert.equal(validatePassword("longpassword"), "Password must include at least one letter and one number.");
  assert.equal(validatePassword("Validpass1"), "");
});
