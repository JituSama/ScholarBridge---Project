// Paper annotation and notes (feature 6): notes on saved papers, tags, and reading status.
const mongoose = require("mongoose");
const SavedPaper = require("../models/SavedPaper");
const PaperNote = require("../models/PaperNote");
const { NOTE_TAGS, READING_STATUSES, noteFields, normalizeTags, readingStatusError } = require("../services/noteRules");

function serializeNote(note) {
  const paper = note.paper && note.paper.title ? note.paper : null;
  return {
    id: note._id,
    savedPaperId: String(note.savedPaper && note.savedPaper._id ? note.savedPaper._id : note.savedPaper),
    openAlexId: note.openAlexId,
    text: note.text,
    tags: note.tags,
    tagLabels: note.tags.map((tag) => NOTE_TAGS[tag]),
    page: note.page,
    passage: note.passage,
    createdAt: note.createdAt,
    updatedAt: note.updatedAt,
    paper: paper ? { id: paper._id, title: paper.title, year: paper.year, openAlexId: paper.openAlexId } : undefined
  };
}

function badId(id) {
  return !mongoose.isValidObjectId(id);
}

async function findSaved(req, res) {
  if (badId(req.params.id)) {
    res.status(404).json({ error: "Saved paper not found." });
    return null;
  }
  const saved = await SavedPaper.findOne({ _id: req.params.id, user: req.user._id });
  if (!saved) {
    res.status(404).json({ error: "Saved paper not found." });
    return null;
  }
  return saved;
}

// GET /api/library/note-options: the tags and reading statuses the UI can offer.
function noteOptions(_req, res) {
  res.json({ tags: NOTE_TAGS, readingStatuses: READING_STATUSES });
}

// PATCH /api/library/papers/:id/reading-status { readingStatus }
async function updateReadingStatus(req, res, next) {
  try {
    const status = String((req.body && req.body.readingStatus) || "");
    const error = readingStatusError(status);
    if (error) {
      return res.status(400).json({ error });
    }
    const saved = await findSaved(req, res);
    if (!saved) return;
    saved.readingStatus = status;
    await saved.save();
    res.json({ id: saved._id, readingStatus: saved.readingStatus });
  } catch (error) {
    next(error);
  }
}

// GET /api/library/papers/:id/notes
async function listPaperNotes(req, res, next) {
  try {
    const saved = await findSaved(req, res);
    if (!saved) return;
    const notes = await PaperNote.find({ user: req.user._id, savedPaper: saved._id }).sort({ createdAt: -1 });
    res.json({ savedPaperId: saved._id, readingStatus: saved.readingStatus || "to_read", results: notes.map(serializeNote) });
  } catch (error) {
    next(error);
  }
}

// POST /api/library/papers/:id/notes { text, tags, page, passage }
async function createNote(req, res, next) {
  try {
    const { fields, error } = noteFields(req.body || {});
    if (error) {
      return res.status(400).json({ error });
    }
    const saved = await findSaved(req, res);
    if (!saved) return;
    const note = await PaperNote.create({
      ...fields,
      user: req.user._id,
      savedPaper: saved._id,
      paper: saved.paper,
      openAlexId: saved.openAlexId
    });
    res.status(201).json(serializeNote(note));
  } catch (error) {
    next(error);
  }
}

// PATCH /api/library/notes/:noteId
async function updateNote(req, res, next) {
  try {
    const { fields, error } = noteFields(req.body || {}, { partial: true });
    if (error) {
      return res.status(400).json({ error });
    }
    if (badId(req.params.noteId)) {
      return res.status(404).json({ error: "Note not found." });
    }
    const note = await PaperNote.findOneAndUpdate({ _id: req.params.noteId, user: req.user._id }, fields, {
      new: true,
      runValidators: true
    });
    if (!note) {
      return res.status(404).json({ error: "Note not found." });
    }
    res.json(serializeNote(note));
  } catch (error) {
    next(error);
  }
}

// DELETE /api/library/notes/:noteId
async function deleteNote(req, res, next) {
  try {
    if (badId(req.params.noteId)) {
      return res.status(404).json({ error: "Note not found." });
    }
    const note = await PaperNote.findOneAndDelete({ _id: req.params.noteId, user: req.user._id });
    if (!note) {
      return res.status(404).json({ error: "Note not found." });
    }
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
}

// GET /api/library/notes?tag=limitation,future_work&q=...
// All of the signed-in student's notes across papers, optionally filtered by tag.
// Research gap exploration (feature 9) uses this with the Limitation and Future Work tags.
async function listNotes(req, res, next) {
  try {
    const filter = { user: req.user._id };
    if (req.query.tag) {
      const { tags, error } = normalizeTags(req.query.tag);
      if (error) {
        return res.status(400).json({ error });
      }
      if (tags.length) filter.tags = { $in: tags };
    }
    if (req.query.savedPaperId) {
      if (badId(req.query.savedPaperId)) {
        return res.status(400).json({ error: "Invalid savedPaperId." });
      }
      filter.savedPaper = req.query.savedPaperId;
    }
    const notes = await PaperNote.find(filter).sort({ createdAt: -1 }).limit(500).populate("paper", "title year openAlexId");
    res.json({ results: notes.map(serializeNote) });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  noteOptions,
  updateReadingStatus,
  listPaperNotes,
  createNote,
  updateNote,
  deleteNote,
  listNotes,
  serializeNote
};
