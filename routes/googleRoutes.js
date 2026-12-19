const express = require("express");
const { requireAuth } = require("../middleware/auth");
const {
  startGoogle,
  connectUrl,
  googleCallback,
  googleDone,
  googleStatus,
  googleDisconnect
} = require("../controllers/googleAuthController");

// Browser pages: /auth/google, /auth/google/callback, /auth/google/done
const pages = express.Router();
pages.get("/", startGoogle);
pages.get("/callback", googleCallback);
pages.get("/done", googleDone);

// JSON API: /api/google/...
const api = express.Router();
api.use(requireAuth);
api.get("/status", googleStatus);
api.post("/connect-url", connectUrl);
api.delete("/connection", googleDisconnect);

module.exports = { pages, api };
