const express = require("express");
const { requireAuth, requireRole } = require("../middleware/auth");
const { createRequest, listRequests, requestSummary, updateStatus } = require("../controllers/supervisionController");

const router = express.Router();

router.use(requireAuth);

router.get("/", listRequests);
router.get("/summary", requestSummary);
// Only student accounts (role "user") can ask for supervision.
router.post("/", requireRole("user"), createRequest);
router.patch("/:id/status", updateStatus);

module.exports = router;
