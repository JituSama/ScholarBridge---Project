const express = require("express");
const { requireAuth, requireRole } = require("../middleware/auth");
const {
  listProposals,
  getProposal,
  createProposal,
  updateProposal,
  deleteProposal,
  submitProposal,
  reviewProposal
} = require("../controllers/proposalController");

const router = express.Router();

router.use(requireAuth);

router.get("/", listProposals);
router.get("/:id", getProposal);
// Only student accounts (role "user") write proposals.
router.post("/", requireRole("user"), createProposal);
router.put("/:id", requireRole("user"), updateProposal);
router.delete("/:id", requireRole("user"), deleteProposal);
router.post("/:id/submit", requireRole("user"), submitProposal);
router.patch("/:id/review", requireRole("supervisor"), reviewProposal);

module.exports = router;
