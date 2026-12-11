const User = require("../models/User");
const { ensureProfile } = require("./supervisorController");

async function listAccounts(req, res, next) {
  try {
    const users = await User.find().select("name email role createdAt").sort({ createdAt: 1 });
    res.json({
      success: true,
      users: users.map((user) => ({
        id: user._id,
        name: user.name,
        email: user.email,
        role: ["admin", "supervisor"].includes(user.role) ? user.role : "user",
        createdAt: user.createdAt
      }))
    });
  } catch (error) {
    next(error);
  }
}

const ROLES = ["user", "supervisor", "admin"];

// Returns an error message, or "" when the change is allowed.
function roleChangeError({ actorId, targetId, role }) {
  if (!ROLES.includes(role)) {
    return `role must be one of ${ROLES.join(", ")}.`;
  }
  if (String(actorId) === String(targetId)) {
    return "You cannot change your own role.";
  }
  return "";
}

async function updateRole(req, res, next) {
  try {
    const role = String(req.body.role || "");
    const error = roleChangeError({ actorId: req.user._id, targetId: req.params.id, role });
    if (error) {
      return res.status(400).json({ success: false, error });
    }
    const user = await User.findByIdAndUpdate(req.params.id, { role }, { new: true, runValidators: true });
    if (!user) {
      return res.status(404).json({ success: false, error: "Account not found." });
    }
    if (role === "supervisor") {
      await ensureProfile(user._id);
    }
    res.json({ success: true, user: { id: user._id, name: user.name, email: user.email, role: user.role } });
  } catch (error) {
    next(error);
  }
}

module.exports = { listAccounts, updateRole, roleChangeError, ROLES };
