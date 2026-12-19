// Feature 11: Google sign-in (OAuth 2.0) and Google Calendar API with Google Meet links.
// Talks to Google's REST endpoints with fetch, so no extra npm package is needed.
// Setup: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI in .env
// (see README, "Google Calendar and Meet setup").

const crypto = require("crypto");
const GoogleAccount = require("../models/GoogleAccount");

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";
const EVENTS_URL = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
const CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.events";
const SCOPES = ["openid", "email", "profile", CALENDAR_SCOPE];
const TIME_ZONE = process.env.APP_TIMEZONE || "Asia/Dhaka";

// Tests replace this with a fake so they never call Google.
let http = (url, options) => fetch(url, { ...options, signal: AbortSignal.timeout(10000) });
function setHttp(fn) {
  http = fn;
  accessTokens.clear();
}

class GoogleError extends Error {
  constructor(message, { status = 502, reconnect = false } = {}) {
    super(message);
    this.name = "GoogleError";
    this.statusCode = status;
    this.reconnect = reconnect;
  }
}

function config() {
  return {
    clientId: (process.env.GOOGLE_CLIENT_ID || "").trim(),
    clientSecret: (process.env.GOOGLE_CLIENT_SECRET || "").trim(),
    redirectUri: (process.env.GOOGLE_REDIRECT_URI || `http://localhost:${process.env.PORT || 3000}/auth/google/callback`).trim()
  };
}

function isConfigured() {
  const { clientId, clientSecret } = config();
  return Boolean(clientId && clientSecret);
}

// ---------- token encryption (AES-256-GCM) ----------

function encryptionKey() {
  const secret = process.env.GOOGLE_TOKEN_KEY || process.env.JWT_SECRET;
  if (!secret) {
    throw new GoogleError("JWT_SECRET is missing. Add it to your .env file.", { status: 500 });
  }
  return crypto.createHash("sha256").update(`scholarbridge-google:${secret}`).digest();
}

function encrypt(text) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const data = Buffer.concat([cipher.update(String(text), "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((part) => part.toString("base64")).join(".");
}

function decrypt(value) {
  const [iv, tag, data] = String(value || "").split(".").map((part) => Buffer.from(part, "base64"));
  const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

// ---------- OAuth ----------

function authUrl(state, { loginHint } = {}) {
  const { clientId, redirectUri } = config();
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: SCOPES.join(" "),
    access_type: "offline",
    include_granted_scopes: "true",
    prompt: "consent select_account",
    state
  });
  if (loginHint) {
    params.set("login_hint", loginHint);
  }
  return `${AUTH_URL}?${params}`;
}

async function readJson(response) {
  return response.json().catch(() => ({}));
}

async function postForm(url, fields) {
  const response = await http(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields).toString()
  });
  return { response, data: await readJson(response) };
}

// Trades the one-time code from Google's redirect for tokens and the user's Google profile.
async function exchangeCode(code) {
  const { clientId, clientSecret, redirectUri } = config();
  const { response, data } = await postForm(TOKEN_URL, {
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
    grant_type: "authorization_code"
  });
  if (!response.ok || !data.access_token) {
    throw new GoogleError(`Google sign-in failed (${data.error || response.status}).`);
  }
  const profileRes = await http(USERINFO_URL, { headers: { Authorization: `Bearer ${data.access_token}` } });
  const profile = await readJson(profileRes);
  if (!profileRes.ok || !profile.sub || !profile.email) {
    throw new GoogleError("Could not read your Google profile.");
  }
  const scopes = String(data.scope || "").split(" ");
  return {
    accessToken: data.access_token,
    expiresIn: Number(data.expires_in || 3600),
    refreshToken: data.refresh_token || "",
    calendarAccess: scopes.includes(CALENDAR_SCOPE),
    profile: {
      googleId: String(profile.sub),
      email: String(profile.email).toLowerCase(),
      emailVerified: profile.email_verified !== false,
      name: String(profile.name || profile.email.split("@")[0]).slice(0, 80)
    }
  };
}

// Saves (or updates) the user's Google link. Keeps the old refresh token when Google sends none.
async function saveAccount(userId, result) {
  const update = {
    googleId: result.profile.googleId,
    email: result.profile.email,
    calendarAccess: result.calendarAccess,
    needsReconnect: false,
    connectedAt: new Date()
  };
  if (result.refreshToken) {
    update.refreshToken = encrypt(result.refreshToken);
  }
  const account = await GoogleAccount.findOneAndUpdate({ user: userId }, update, {
    upsert: true,
    new: true,
    setDefaultsOnInsert: true
  });
  accessTokens.set(String(userId), { token: result.accessToken, expires: Date.now() + (result.expiresIn - 60) * 1000 });
  return account;
}

async function disconnect(userId) {
  const account = await GoogleAccount.findOne({ user: userId }).select("+refreshToken");
  accessTokens.delete(String(userId));
  if (!account) {
    return false;
  }
  if (account.refreshToken) {
    try {
      await http(`${REVOKE_URL}?token=${encodeURIComponent(decrypt(account.refreshToken))}`, { method: "POST" });
    } catch (_error) {
      // Revoking is best effort; the link is removed either way.
    }
  }
  await account.deleteOne();
  return true;
}

async function status(userId) {
  const account = await GoogleAccount.findOne({ user: userId });
  return {
    configured: isConfigured(),
    connected: Boolean(account),
    email: account ? account.email : "",
    calendarAccess: Boolean(account && account.calendarAccess),
    needsReconnect: Boolean(account && account.needsReconnect)
  };
}

// ---------- access tokens ----------

const accessTokens = new Map(); // userId -> { token, expires }

async function accessTokenFor(userId) {
  const key = String(userId);
  const cached = accessTokens.get(key);
  if (cached && cached.expires > Date.now()) {
    return cached.token;
  }
  const account = await GoogleAccount.findOne({ user: userId }).select("+refreshToken");
  if (!account || !account.calendarAccess || !account.refreshToken) {
    throw new GoogleError("Connect Google Calendar first.", { status: 409, reconnect: true });
  }
  if (account.needsReconnect) {
    throw new GoogleError("Your Google connection expired. Reconnect Google on the Meetings page.", { status: 409, reconnect: true });
  }
  const { clientId, clientSecret } = config();
  const { response, data } = await postForm(TOKEN_URL, {
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: decrypt(account.refreshToken),
    grant_type: "refresh_token"
  });
  if (!response.ok || !data.access_token) {
    if (data.error === "invalid_grant") {
      account.needsReconnect = true;
      await account.save();
      throw new GoogleError("Your Google connection expired. Reconnect Google on the Meetings page.", { status: 409, reconnect: true });
    }
    throw new GoogleError(`Google did not answer (${data.error || response.status}). Try again.`);
  }
  accessTokens.set(key, { token: data.access_token, expires: Date.now() + (Number(data.expires_in || 3600) - 60) * 1000 });
  return data.access_token;
}

// ---------- Google Calendar events ----------

async function calendarCall(userId, method, url, body) {
  const token = await accessTokenFor(userId);
  const response = await http(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  if (method === "DELETE" && (response.status === 404 || response.status === 410)) {
    return null; // already gone
  }
  const data = response.status === 204 ? {} : await readJson(response);
  if (response.status === 401) {
    accessTokens.delete(String(userId));
    throw new GoogleError("Google refused the request. Reconnect Google on the Meetings page.", { status: 409, reconnect: true });
  }
  if (!response.ok) {
    const reason = (data.error && (data.error.message || data.error)) || response.status;
    throw new GoogleError(`Google Calendar error: ${reason}`);
  }
  return data;
}

function meetLinkOf(event) {
  if (!event) return "";
  if (event.hangoutLink) return event.hangoutLink;
  const entry = ((event.conferenceData && event.conferenceData.entryPoints) || []).find((e) => e.entryPointType === "video");
  return entry ? entry.uri : "";
}

// details: { requestId, summary, description, location, startAt, endAt, attendees: [email], withMeet }
function eventBody(details) {
  const body = {
    summary: details.summary,
    description: details.description,
    start: { dateTime: new Date(details.startAt).toISOString(), timeZone: TIME_ZONE },
    end: { dateTime: new Date(details.endAt).toISOString(), timeZone: TIME_ZONE },
    attendees: (details.attendees || []).filter(Boolean).map((email) => ({ email })),
    reminders: {
      useDefault: false,
      overrides: [
        { method: "email", minutes: 24 * 60 },
        { method: "popup", minutes: 30 }
      ]
    }
  };
  if (details.location) {
    body.location = details.location;
  }
  if (details.withMeet) {
    body.conferenceData = {
      createRequest: { requestId: details.requestId, conferenceSolutionKey: { type: "hangoutsMeet" } }
    };
  }
  return body;
}

const SEND = "conferenceDataVersion=1&sendUpdates=all";

async function createEvent(userId, details) {
  const event = await calendarCall(userId, "POST", `${EVENTS_URL}?${SEND}`, eventBody(details));
  return { eventId: event.id, meetLink: meetLinkOf(event), htmlLink: event.htmlLink || "" };
}

async function updateEvent(userId, eventId, details) {
  const event = await calendarCall(userId, "PATCH", `${EVENTS_URL}/${encodeURIComponent(eventId)}?${SEND}`, eventBody(details));
  return { eventId: event.id || eventId, meetLink: meetLinkOf(event), htmlLink: event.htmlLink || "" };
}

async function deleteEvent(userId, eventId) {
  await calendarCall(userId, "DELETE", `${EVENTS_URL}/${encodeURIComponent(eventId)}?sendUpdates=all`);
}

module.exports = {
  CALENDAR_SCOPE,
  SCOPES,
  GoogleError,
  setHttp,
  config,
  isConfigured,
  encrypt,
  decrypt,
  authUrl,
  exchangeCode,
  saveAccount,
  disconnect,
  status,
  accessTokenFor,
  eventBody,
  createEvent,
  updateEvent,
  deleteEvent
};
