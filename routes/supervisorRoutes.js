const express = require("express");
const { requireAuth, requireRole } = require("../middleware/auth");
const {
  listSupervisors,
  getSupervisor,
  getMyProfile,
  updateMyProfile
} = require("../controllers/supervisorController");

const router = express.Router();

// /me routes come first so "me" is not read as a supervisor id.
router.get("/me/profile", requireAuth, requireRole("supervisor"), getMyProfile);
router.put("/me/profile", requireAuth, requireRole("supervisor"), updateMyProfile);

router.get("/", listSupervisors);
router.get("/:id", getSupervisor);

module.exports = router;
