const express = require("express");
const { requireAuth } = require("../middleware/auth");
const {
  listCollections,
  createCollection,
  getCollection,
  renameCollection,
  deleteCollection,
  listSavedPapers,
  getSavedPaper,
  savePaper,
  movePaper,
  removePaper
} = require("../controllers/libraryController");

const router = express.Router();

router.use(requireAuth);

router.get("/collections", listCollections);
router.post("/collections", createCollection);
router.get("/collections/:id", getCollection);
router.patch("/collections/:id", renameCollection);
router.delete("/collections/:id", deleteCollection);

router.get("/papers", listSavedPapers);
router.post("/papers", savePaper);
router.get("/papers/:id", getSavedPaper);
router.patch("/papers/:id/collection", movePaper);
router.patch("/papers/:id", movePaper);
router.delete("/papers/:id", removePaper);

module.exports = router;
