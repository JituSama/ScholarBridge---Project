const jwt = require("jsonwebtoken");
const User = require("../models/User");

function getToken(req) {
  const header = req.headers.authorization || "";
  if (header.startsWith("Bearer ")) {
    return header.slice(7).trim();
  }
  return null;
}

function accountRole(user) {
  return user && ["admin", "supervisor"].includes(user.role) ? user.role : "user";
}

async function requireAuth(req, res, next) {
  try {
    const token = getToken(req);
    if (!token) {
      return res.status(401).json({ success: false, error: "Sign in to use your research library." });
    }
    if (!process.env.JWT_SECRET) {
      return res.status(500).json({ success: false, error: "JWT_SECRET is missing. Add it to your .env file." });
    }

    const payload = jwt.verify(token, process.env.JWT_SECRET);
    if (!payload.userId) {
      return res.status(401).json({ success: false, error: "Session expired. Sign in again." });
    }

    // Role comes from the database document, never from payload.role.

    const user = await User.findById(payload.userId);
    if (!user) {
      return res.status(401).json({ success: false, error: "Account not found." });
    }

    req.user = user;
    req.auth = {
      userId: String(user._id),
      role: accountRole(user)
    };
    next();
  } catch (error) {
    if (error.name === "JsonWebTokenError" || error.name === "TokenExpiredError" || error.name === "NotBeforeError") {
      return res.status(401).json({ success: false, error: "Session expired. Sign in again." });
    }
    next(error);
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    const role = req.auth ? req.auth.role : accountRole(req.user);
    if (!roles.includes(role)) {
      return res.status(403).json({
        success: false,
        error: "You do not have permission to perform this action."
      });
    }
    next();
  };
}

module.exports = { requireAuth, requireRole, getToken, accountRole };
