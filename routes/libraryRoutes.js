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
const {
  noteOptions,
  updateReadingStatus,
  listPaperNotes,
  createNote,
  updateNote,
  deleteNote,
  listNotes
} = require("../controllers/noteController");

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
// Feature 6: reading status and notes. These come before PATCH /papers/:id.
router.patch("/papers/:id/reading-status", updateReadingStatus);
router.get("/papers/:id/notes", listPaperNotes);
router.post("/papers/:id/notes", createNote);
router.patch("/papers/:id", movePaper);
router.delete("/papers/:id", removePaper);

router.get("/note-options", noteOptions);
router.get("/notes", listNotes);
router.patch("/notes/:noteId", updateNote);
router.delete("/notes/:noteId", deleteNote);

module.exports = router;
