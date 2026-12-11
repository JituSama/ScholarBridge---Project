const express = require("express");
const { requireAuth, requireRole } = require("../middleware/auth");
const { listAccounts, updateRole } = require("../controllers/adminController");

const router = express.Router();

router.use(requireAuth, requireRole("admin"));
router.get("/users", listAccounts);
router.patch("/users/:id/role", updateRole);

module.exports = router;
