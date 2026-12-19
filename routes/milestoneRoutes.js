const express = require("express");
const { requireAuth, requireRole } = require("../middleware/auth");
const {
  listMilestones,
  createMilestone,
  addTemplate,
  updateMilestone,
  deleteMilestone,
  reorderMilestones,
  updateMilestoneStatus
} = require("../controllers/milestoneController");

const router = express.Router();

router.use(requireAuth);

router.get("/", requireRole("user", "supervisor"), listMilestones);
// Only supervisors plan milestones.
router.post("/", requireRole("supervisor"), createMilestone);
router.post("/template", requireRole("supervisor"), addTemplate);
router.put("/reorder", requireRole("supervisor"), reorderMilestones);
router.put("/:id", requireRole("supervisor"), updateMilestone);
router.delete("/:id", requireRole("supervisor"), deleteMilestone);
// Students mark progress; supervisors confirm or reopen.
router.patch("/:id/status", requireRole("user", "supervisor"), updateMilestoneStatus);

module.exports = router;
