require("dotenv").config();

const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const User = require("../models/User");
const connectDB = require("../config/db");
const { classifyMongoError, sanitizeErrorMessage } = connectDB;
const { ensureDefaultCollection, validatePassword, EMAIL_PATTERN } = require("../controllers/authController");
const { ensureProfile } = require("../controllers/supervisorController");

function readAccount(prefix, role) {
  const name = String(process.env[`${prefix}_NAME`] || "").trim();
  const email = String(process.env[`${prefix}_EMAIL`] || "").trim().toLowerCase();
  const password = String(process.env[`${prefix}_PASSWORD`] || "");
  const missing = ["NAME", "EMAIL", "PASSWORD"].filter((field) => !String(process.env[`${prefix}_${field}`] || "").trim());
  return { label: { admin: "Admin", supervisor: "Supervisor" }[role] || "User", role, name, email, password, missing: missing.map((field) => `${prefix}_${field}`) };
}

async function upsertAccount(account) {
  if (account.missing.length) {
    throw new Error(`Missing ${account.missing.join(", ")}. Add them to .env. Passwords are not printed.`);
  }
  if (account.name.length < 2) {
    throw new Error(`${account.label} name must be at least 2 characters.`);
  }
  if (!EMAIL_PATTERN.test(account.email)) {
    throw new Error(`${account.label} email is not a valid email address.`);
  }
  const passwordError = validatePassword(account.password);
  if (passwordError) {
    throw new Error(`${account.label} password was rejected. ${passwordError}`);
  }

  const passwordHash = await bcrypt.hash(account.password, 10);
  const existing = await User.findOne({ email: account.email }).select("+passwordHash");
  if (existing && existing.passwordHash && process.env.SEED_UPDATE_EXISTING !== "true") {
    if (!existing.role) {
      existing.role = account.role;
      await existing.save();
    }
    await ensureDefaultCollection(existing._id);
    console.log(`${account.label} account already exists (${account.email}). Left unchanged.`);
    return;
  }

  if (existing) {
    existing.name = account.name;
    existing.passwordHash = passwordHash;
    existing.role = account.role;
    await existing.save();
    await ensureDefaultCollection(existing._id);
    console.log(`${account.label} account updated (${account.email}). Password stored as a bcrypt hash.`);
    return;
  }

  const user = await User.create({
    name: account.name,
    email: account.email,
    passwordHash,
    role: account.role
  });
  await ensureDefaultCollection(user._id);
  console.log(`${account.label} account created (${account.email}). Password stored as a bcrypt hash.`);
}

async function seed() {
  try {
    await connectDB();
    await User.updateMany({ role: { $exists: false } }, { $set: { role: "user" } });
    await upsertAccount(readAccount("SEED_ADMIN", "admin"));
    await upsertAccount(readAccount("SEED_USER", "user"));
    // Optional: a supervisor account for trying out supervision requests.
    if (process.env.SEED_SUPERVISOR_EMAIL) {
      const supervisor = readAccount("SEED_SUPERVISOR", "supervisor");
      await upsertAccount(supervisor);
      const user = await User.findOne({ email: supervisor.email });
      if (user && user.role === "supervisor") {
        await ensureProfile(user._id);
      }
    }
    console.log("Seed finished. Users are in the users collection. Open .env locally for the account emails and passwords.");
  } catch (error) {
    console.error(`Seeding failed: ${sanitizeErrorMessage(error)}`);
    if (error.cause) {
      console.error(classifyMongoError(error.cause));
    }
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

seed();
