const express = require("express");
const { requireAuth } = require("../middleware/auth");
const {
  listNotifications,
  unreadCount,
  markRead,
  markAllRead,
  deleteNotification,
  getPreferences,
  updatePreferences
} = require("../controllers/notificationController");

const router = express.Router();

router.use(requireAuth);

router.get("/", listNotifications);
router.get("/unread-count", unreadCount);
router.get("/preferences", getPreferences);
router.put("/preferences", updatePreferences);
router.post("/read-all", markAllRead);
router.patch("/:id/read", markRead);
router.delete("/:id", deleteNotification);

module.exports = router;
