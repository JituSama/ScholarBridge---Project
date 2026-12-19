const express = require("express");
const { requireAuth, requireRole } = require("../middleware/auth");
const { getDashboard, getStudent, exportCsv } = require("../controllers/dashboardController");

const router = express.Router();

// The dashboard is for supervisors only.
router.use(requireAuth, requireRole("supervisor"));

router.get("/", getDashboard);
router.get("/export.csv", exportCsv);
router.get("/students/:studentId", getStudent);

module.exports = router;
