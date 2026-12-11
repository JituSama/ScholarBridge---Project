const express = require("express");
const { requireAuth, requireRole } = require("../middleware/auth");
const {
  listOpportunities,
  createOpportunity,
  getOpportunity,
  updateOpportunity,
  setOpportunityStatus,
  deleteOpportunity,
  applyToOpportunity,
  listMyApplications,
  updateApplicationStatus
} = require("../controllers/teamController");

// Feature 8: research team opportunities. Students and supervisors can both create and join teams.
const router = express.Router();

router.use(requireAuth, requireRole("user", "supervisor"));

router.get("/applications/mine", listMyApplications);
router.patch("/applications/:appId/status", updateApplicationStatus);

router.get("/", listOpportunities);
router.post("/", createOpportunity);
router.get("/:id", getOpportunity);
router.put("/:id", updateOpportunity);
router.patch("/:id/status", setOpportunityStatus);
router.delete("/:id", deleteOpportunity);
router.post("/:id/applications", applyToOpportunity);

module.exports = router;
