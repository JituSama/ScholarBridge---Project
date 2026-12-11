const express = require("express");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const { searchPapers } = require("../controllers/paperController");

const router = express.Router();

async function optionalAuth(req, res, next) {
  const header = req.headers.authorization || "";
  if (!header.startsWith("Bearer ") || !process.env.JWT_SECRET) {
    return next();
  }
  try {
    const payload = jwt.verify(header.slice(7), process.env.JWT_SECRET);
    req.user = await User.findById(payload.userId);
  } catch (_error) {
    req.user = null;
  }
  next();
}

router.get("/search", optionalAuth, searchPapers);

module.exports = router;
