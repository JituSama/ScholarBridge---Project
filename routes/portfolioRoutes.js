const express = require("express");
const { requireAuth } = require("../middleware/auth");
const {
  getMyPortfolio,
  updateAbout,
  addEntry,
  updateEntry,
  deleteEntry,
  getPortfolio,
  listPortfolios
} = require("../controllers/portfolioController");

const router = express.Router();

router.use(requireAuth);

// /me routes come first so "me" is not read as a user id.
router.get("/me", getMyPortfolio);
router.put("/me", updateAbout);
// :section is publications, projects, or experience.
router.post("/me/:section", addEntry);
router.put("/me/:section/:entryId", updateEntry);
router.delete("/me/:section/:entryId", deleteEntry);

router.get("/", listPortfolios);
router.get("/:userId", getPortfolio);

module.exports = router;
