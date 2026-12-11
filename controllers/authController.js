const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const Collection = require("../models/Collection");

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validatePassword(password) {
  if (typeof password !== "string" || password.length < 8 || password.length > 128) {
    return "Password must be 8 to 128 characters.";
  }
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return "Password must include at least one letter and one number.";
  }
  return "";
}

function signToken(user) {
  if (!process.env.JWT_SECRET) {
    const error = new Error("JWT_SECRET is missing. Add it to your .env file.");
    error.statusCode = 500;
    throw error;
  }
  return jwt.sign(
    {
      userId: String(user._id),
      role: ["admin", "supervisor"].includes(user.role) ? user.role : "user"
    },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || "7d" }
  );
}

function publicUser(user) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    role: ["admin", "supervisor"].includes(user.role) ? user.role : "user"
  };
}

// Sign-up offers two account types: student ("user") and supervisor (a professor).
// Anything else, including "admin", becomes a student account.
const SIGNUP_ROLES = ["user", "supervisor"];

function registrationFields({ name, email, passwordHash, role }) {
  return { name, email, passwordHash, role: SIGNUP_ROLES.includes(role) ? role : "user" };
}

async function ensureDefaultCollection(userId) {
  const existing = await Collection.findOne({ user: userId, isDefault: true });
  if (existing) {
    return existing;
  }
  return Collection.create({ user: userId, name: "Saved Papers", isDefault: true });
}

async function register(req, res, next) {
  try {
    const name = String(req.body.name || "").trim();
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");
    const passwordError = validatePassword(password);

    if (name.length < 2 || name.length > 80 || !EMAIL_PATTERN.test(email) || passwordError) {
      return res.status(400).json({
        success: false,
        error: passwordError || "Name, a valid email, and a password of at least 8 characters are required."
      });
    }

    const exists = await User.findOne({ email });
    if (exists) {
      return res.status(409).json({ success: false, error: "An account with that email already exists." });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await User.create(registrationFields({ name, email, passwordHash, role: String(req.body.role || "user") }));
    await ensureDefaultCollection(user._id);
    if (user.role === "supervisor") {
      // Lazy require: supervisorController is only needed for supervisor sign-ups.
      await require("./supervisorController").ensureProfile(user._id);
    }

    res.status(201).json({
      success: true,
      message: "Account created",
      token: signToken(user),
      user: publicUser(user)
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ success: false, error: "An account with that email already exists." });
    }
    next(error);
  }
}

async function login(req, res, next) {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");

    if (!email || !password) {
      return res.status(400).json({ success: false, error: "Email and password are required." });
    }
    if (!EMAIL_PATTERN.test(email)) {
      return res.status(400).json({ success: false, error: "Enter a valid email address." });
    }

    const user = await User.findOne({ email }).select("+passwordHash");
    if (!user || !user.passwordHash) {
      return res.status(401).json({ success: false, error: "Invalid email or password." });
    }

    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) {
      return res.status(401).json({ success: false, error: "Invalid email or password." });
    }

    await ensureDefaultCollection(user._id);
    res.json({
      success: true,
      message: "Login successful",
      token: signToken(user),
      user: publicUser(user)
    });
  } catch (error) {
    next(error);
  }
}

async function me(req, res) {
  res.json({ success: true, user: publicUser(req.user) });
}

module.exports = {
  register,
  login,
  me,
  ensureDefaultCollection,
  publicUser,
  signToken,
  validatePassword,
  registrationFields,
  EMAIL_PATTERN
};
