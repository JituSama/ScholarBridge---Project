const express = require("express");
const { requireAuth } = require("../middleware/auth");
const { getTrends, listSaved, saveTopic, deleteSaved } = require("../controllers/trendController");

const router = express.Router();

// Trend analysis needs a signed-in account.
router.use(requireAuth);

router.get("/", getTrends);
router.get("/saved", listSaved);
router.post("/saved", saveTopic);
router.delete("/saved/:id", deleteSaved);

module.exports = router;
