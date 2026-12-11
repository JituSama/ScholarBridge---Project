const express = require("express");
const { requireAuth, requireRole } = require("../middleware/auth");
const { listAccounts } = require("../controllers/adminController");

const router = express.Router();

router.use(requireAuth, requireRole("admin"));
router.get("/users", listAccounts);

module.exports = router;
