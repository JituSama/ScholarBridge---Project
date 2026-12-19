const express = require("express");
const { requireAuth, requireRole } = require("../middleware/auth");
const {
  getAvailability,
  updateAvailability,
  getSlots,
  createMeeting,
  listMeetings,
  meetingSummary,
  updateStatus,
  proposeTime,
  respondToProposal,
  retrySync
} = require("../controllers/meetingController");

const router = express.Router();

router.use(requireAuth);

// Supervisors set the weekly hours students can book.
router.get("/availability", requireRole("supervisor"), getAvailability);
router.put("/availability", requireRole("supervisor"), updateAvailability);
// Students see their accepted supervisor's free slots and book one.
router.get("/slots", requireRole("user"), getSlots);
router.post("/", requireRole("user"), createMeeting);

router.get("/", listMeetings);
router.get("/summary", meetingSummary);
router.patch("/:id/status", updateStatus);
router.post("/:id/reschedule", proposeTime);
router.post("/:id/reschedule/respond", respondToProposal);
router.post("/:id/sync", retrySync);

module.exports = router;
