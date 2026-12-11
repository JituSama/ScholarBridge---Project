const User = require("../models/User");

async function listAccounts(req, res, next) {
  try {
    const users = await User.find().select("name email role createdAt").sort({ createdAt: 1 });
    res.json({
      success: true,
      users: users.map((user) => ({
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role === "admin" ? "admin" : "user",
        createdAt: user.createdAt
      }))
    });
  } catch (error) {
    next(error);
  }
}

module.exports = { listAccounts };
