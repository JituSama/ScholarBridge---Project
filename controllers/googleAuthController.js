// Feature 11: "Continue with Google" sign-in/sign-up and connecting Google Calendar.
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const google = require("../services/googleService");
const { signToken, ensureDefaultCollection, registrationFields } = require("./authController");

const STATE_AUDIENCE = "scholarbridge-google";
const INTENTS = ["login", "register", "connect"];
// Pages Google sign-in may return to (same list idea as SB_NEXT_PAGES in public/js/sb-api.js).
const NEXT_PAGES = ["/search", "/library", "/supervisors", "/supervision", "/supervisor-profile", "/proposals", "/portfolio", "/people", "/teams", "/meetings", "/trends", "/notifications", "/dashboard"];

// "" lets the browser pick the landing page (the dashboard for supervisors, paper search for students).
function safeNext(value) {
  return NEXT_PAGES.includes(value) ? value : "";
}

function signState(payload) {
  return jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: "10m", audience: STATE_AUDIENCE });
}

function readState(state) {
  try {
    return jwt.verify(String(state || ""), process.env.JWT_SECRET, { audience: STATE_AUDIENCE });
  } catch (_error) {
    return null;
  }
}

function backWithError(res, intent, message) {
  const page = intent === "connect" ? "/meetings" : intent === "register" ? "/register" : "/login";
  res.redirect(`${page}?google_error=${encodeURIComponent(message)}`);
}

// GET /auth/google?intent=login|register&role=user|supervisor&next=/meetings
function startGoogle(req, res) {
  const intent = ["login", "register"].includes(req.query.intent) ? req.query.intent : "login";
  if (!google.isConfigured()) {
    return backWithError(res, intent, "Google sign-in is not set up yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to .env.");
  }
  if (!process.env.JWT_SECRET) {
    return backWithError(res, intent, "JWT_SECRET is missing. Add it to your .env file.");
  }
  const role = req.query.role === "supervisor" ? "supervisor" : "user";
  const state = signState({ intent, role, next: safeNext(req.query.next) });
  res.redirect(google.authUrl(state));
}

// POST /api/google/connect-url  (signed in) -> { url } to open Google's consent page
function connectUrl(req, res) {
  if (!google.isConfigured()) {
    return res.status(503).json({ error: "Google is not set up yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to .env." });
  }
  const state = signState({ intent: "connect", uid: String(req.user._id), next: "/meetings" });
  res.json({ url: google.authUrl(state, { loginHint: req.user.email }) });
}

async function findOrCreateUser(state, profile) {
  let user = await User.findOne({ googleId: profile.googleId });
  if (!user && profile.emailVerified) {
    user = await User.findOne({ email: profile.email });
    if (user && user.googleId && user.googleId !== profile.googleId) {
      return { error: "This ScholarBridge account is linked to a different Google account." };
    }
  }
  if (user) {
    if (!user.googleId) {
      user.googleId = profile.googleId;
      await user.save();
    }
    return { user, created: false };
  }
  if (state.intent !== "register") {
    return { noAccount: true };
  }
  user = await User.create({ ...registrationFields({ name: profile.name, email: profile.email, role: state.role }), googleId: profile.googleId });
  await ensureDefaultCollection(user._id);
  if (user.role === "supervisor") {
    await require("./supervisorController").ensureProfile(user._id);
  }
  return { user, created: true };
}

// GET /auth/google/callback?code=...&state=...
async function googleCallback(req, res, next) {
  const state = readState(req.query.state);
  if (!state || !INTENTS.includes(state.intent)) {
    return backWithError(res, "login", "Google sign-in expired or was not started here. Please try again.");
  }
  if (req.query.error) {
    const message = req.query.error === "access_denied" ? "Google access was cancelled." : `Google said: ${req.query.error}`;
    return backWithError(res, state.intent, message);
  }
  try {
    const result = await google.exchangeCode(String(req.query.code || ""));
    const { profile } = result;

    if (state.intent === "connect") {
      const user = await User.findById(state.uid);
      if (!user) {
        return backWithError(res, "login", "Account not found. Sign in again.");
      }
      const other = await User.findOne({ googleId: profile.googleId, _id: { $ne: user._id } });
      if (other) {
        return backWithError(res, "connect", "That Google account is already used by another ScholarBridge account.");
      }
      if (!user.googleId) {
        user.googleId = profile.googleId;
        await user.save();
      }
      await google.saveAccount(user._id, result);
      return res.redirect(`/meetings?google=${result.calendarAccess ? "connected" : "no_calendar"}`);
    }

    const found = await findOrCreateUser(state, profile);
    if (found.error) {
      return backWithError(res, state.intent, found.error);
    }
    if (found.noAccount) {
      return res.redirect(`/register?google=noaccount&email=${encodeURIComponent(profile.email)}`);
    }
    const { user, created } = found;
    await google.saveAccount(user._id, result);
    const nextPage = created && user.role === "supervisor" ? "/supervisor-profile" : safeNext(state.next);
    const fragment = new URLSearchParams({ token: signToken(user), next: nextPage });
    res.redirect(`/auth/google/done#${fragment}`);
  } catch (error) {
    if (error.name === "GoogleError") {
      return backWithError(res, state.intent, error.message);
    }
    if (error.code === 11000) {
      return backWithError(res, state.intent, "That Google account is already used by another ScholarBridge account.");
    }
    next(error);
  }
}

// The browser keeps the sign-in token in localStorage, so a tiny page stores it and moves on.
function googleDone(req, res) {
  res.render("google-done", { title: "Signing in", activeNav: "" });
}

async function googleStatus(req, res, next) {
  try {
    res.json(await google.status(req.user._id));
  } catch (error) {
    next(error);
  }
}

async function googleDisconnect(req, res, next) {
  try {
    await google.disconnect(req.user._id);
    res.json({ success: true, message: "Google disconnected." });
  } catch (error) {
    next(error);
  }
}

module.exports = { startGoogle, connectUrl, googleCallback, googleDone, googleStatus, googleDisconnect, safeNext, readState, signState };
