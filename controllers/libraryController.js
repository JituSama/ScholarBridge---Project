const mongoose = require("mongoose");
const Paper = require("../models/Paper");
const Collection = require("../models/Collection");
const SavedPaper = require("../models/SavedPaper");
const PaperNote = require("../models/PaperNote");
const { readingStatusError } = require("../services/noteRules");
const { getWork, stripOpenAlexId } = require("../services/openAlexService");
const { ensureDefaultCollection } = require("./authController");

function serializeSaved(doc, noteCount = 0) {
  return {
    id: doc._id,
    openAlexId: doc.openAlexId,
    collectionId: doc.libraryCollection ? String(doc.libraryCollection._id || doc.libraryCollection) : null,
    savedAt: doc.createdAt,
    readingStatus: doc.readingStatus || "to_read",
    noteCount,
    paper: doc.paper
  };
}

async function listCollections(req, res, next) {
  try {
    await ensureDefaultCollection(req.user._id);
    const collections = await Collection.find({ user: req.user._id }).sort({ isDefault: -1, name: 1 });
    const counts = await SavedPaper.aggregate([
      { $match: { user: req.user._id } },
      { $group: { _id: "$libraryCollection", count: { $sum: 1 } } }
    ]);
    const countMap = new Map(counts.map((row) => [String(row._id), row.count]));
    const total = counts.reduce((sum, row) => sum + row.count, 0);

    res.json({
      total,
      collections: collections.map((col) => ({
        id: col._id,
        name: col.name,
        isDefault: col.isDefault,
        count: countMap.get(String(col._id)) || 0
      }))
    });
  } catch (error) {
    next(error);
  }
}

async function createCollection(req, res, next) {
  try {
    const name = cleanName(req.body.name);
    if (!name) {
      return res.status(400).json({ error: "Collection name is required and must be 80 characters or fewer." });
    }
    const collection = await Collection.create({ user: req.user._id, name, isDefault: false });
    res.status(201).json({ id: collection._id, name: collection.name, isDefault: false, count: 0 });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ error: "You already have a collection with that name." });
    }
    next(error);
  }
}

function cleanName(value) {
  const name = String(value || "").trim();
  if (!name || name.length > 80) {
    return "";
  }
  return name;
}

async function getCollection(req, res, next) {
  try {
    const collection = await Collection.findOne({ _id: req.params.id, user: req.user._id });
    if (!collection) {
      return res.status(404).json({ error: "Collection not found." });
    }
    const papers = await SavedPaper.find({
      user: req.user._id,
      libraryCollection: collection._id
    })
      .sort({ createdAt: -1 })
      .populate("paper");
    res.json({
      id: collection._id,
      name: collection.name,
      isDefault: collection.isDefault,
      count: papers.length,
      papers: papers.map((doc) => serializeSaved(doc))
    });
  } catch (error) {
    next(error);
  }
}

async function renameCollection(req, res, next) {
  try {
    const name = cleanName(req.body.name);
    if (!name) {
      return res.status(400).json({ error: "Collection name is required and must be 80 characters or fewer." });
    }
    const collection = await Collection.findOneAndUpdate(
      { _id: req.params.id, user: req.user._id },
      { name },
      { new: true }
    );
    if (!collection) {
      return res.status(404).json({ error: "Collection not found." });
    }
    res.json({ id: collection._id, name: collection.name, isDefault: collection.isDefault });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ error: "You already have a collection with that name." });
    }
    next(error);
  }
}

async function deleteCollection(req, res, next) {
  try {
    const collection = await Collection.findOne({ _id: req.params.id, user: req.user._id });
    if (!collection) {
      return res.status(404).json({ error: "Collection not found." });
    }
    if (collection.isDefault) {
      return res.status(400).json({ error: "The default collection cannot be deleted." });
    }
    const fallback = await ensureDefaultCollection(req.user._id);
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        await SavedPaper.updateMany(
          { user: req.user._id, libraryCollection: collection._id },
          { $set: { libraryCollection: fallback._id } },
          { session }
        );
        await Collection.deleteOne({ _id: collection._id, user: req.user._id }).session(session);
      });
    } catch (error) {
      const unsupported = /replica set|transaction numbers/i.test(String(error.message || ""));
      if (!unsupported) {
        throw error;
      }
      await SavedPaper.updateMany(
        { user: req.user._id, libraryCollection: collection._id },
        { $set: { libraryCollection: fallback._id } }
      );
      await Collection.deleteOne({ _id: collection._id, user: req.user._id });
    } finally {
      await session.endSession();
    }
    res.json({ ok: true, movedTo: fallback._id });
  } catch (error) {
    next(error);
  }
}

async function listSavedPapers(req, res, next) {
  try {
    const filter = { user: req.user._id };
    if (req.query.collectionId) {
      filter.libraryCollection = req.query.collectionId;
    }
    if (req.query.readingStatus) {
      const status = String(req.query.readingStatus);
      const error = readingStatusError(status);
      if (error) {
        return res.status(400).json({ error });
      }
      // Papers saved before reading status existed have no value and count as "to_read".
      filter.readingStatus = status === "to_read" ? { $in: ["to_read", null] } : status;
    }
    const papers = await SavedPaper.find(filter)
      .sort({ createdAt: -1 })
      .populate("paper")
      .populate("libraryCollection");
    const counts = await PaperNote.aggregate([
      { $match: { user: req.user._id, savedPaper: { $in: papers.map((p) => p._id) } } },
      { $group: { _id: "$savedPaper", count: { $sum: 1 } } }
    ]);
    const countMap = new Map(counts.map((row) => [String(row._id), row.count]));
    res.json({
      results: papers.map((doc) => serializeSaved(doc, countMap.get(String(doc._id)) || 0))
    });
  } catch (error) {
    next(error);
  }
}

async function upsertPaperSnapshot(payload) {
  const openAlexId = stripOpenAlexId(payload.openAlexId);
  if (!openAlexId) {
    const error = new Error("openAlexId is required.");
    error.statusCode = 400;
    throw error;
  }

  let snapshot = payload;
  if (!payload.title) {
    snapshot = await getWork(openAlexId);
  }
  if (!snapshot.title) {
    const error = new Error("This paper has no title, so it cannot be saved.");
    error.statusCode = 400;
    throw error;
  }

  const paper = await Paper.findOneAndUpdate(
    { openAlexId },
    {
      openAlexId,
      doi: snapshot.doi || "",
      title: snapshot.title,
      authors: snapshot.authors || [],
      year: snapshot.year || null,
      publicationDate: snapshot.publicationDate || "",
      type: snapshot.type || "article",
      typeLabel: snapshot.typeLabel || "Journal Article",
      journal: snapshot.journal || "",
      isOpenAccess: Boolean(snapshot.isOpenAccess),
      hasPdf: Boolean(snapshot.hasPdf || snapshot.pdfUrl),
      pdfUrl: snapshot.pdfUrl || "",
      landingUrl: snapshot.landingUrl || "",
      citedByCount: Number.isFinite(snapshot.citedByCount) ? snapshot.citedByCount : null,
      abstract: snapshot.abstract || "",
      language: snapshot.language || ""
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  return paper;
}

async function getSavedPaper(req, res, next) {
  try {
    const saved = await SavedPaper.findOne({ _id: req.params.id, user: req.user._id }).populate("paper");
    if (!saved) {
      return res.status(404).json({ error: "Saved paper not found." });
    }
    res.json(serializeSaved(saved));
  } catch (error) {
    next(error);
  }
}

async function savePaper(req, res, next) {
  try {
    const paper = await upsertPaperSnapshot(req.body || {});
    let collection;
    if (req.body.collectionId) {
      collection = await Collection.findOne({ _id: req.body.collectionId, user: req.user._id });
      if (!collection) {
        return res.status(404).json({ error: "Collection not found." });
      }
    } else {
      collection = await ensureDefaultCollection(req.user._id);
    }

    try {
      const saved = await SavedPaper.create({
        user: req.user._id,
        paper: paper._id,
        openAlexId: paper.openAlexId,
        libraryCollection: collection._id
      });
      const populated = await saved.populate("paper");
      return res.status(201).json(serializeSaved(populated));
    } catch (error) {
      if (error.code === 11000) {
        const existing = await SavedPaper.findOne({
          user: req.user._id,
          openAlexId: paper.openAlexId
        }).populate("paper");
        return res.status(409).json({
          error: "This paper is already in your library.",
          savedPaper: existing ? serializeSaved(existing) : null
        });
      }
      throw error;
    }
  } catch (error) {
    next(error);
  }
}

async function movePaper(req, res, next) {
  try {
    if (!req.body || !req.body.collectionId) {
      return res.status(400).json({ error: "collectionId is required." });
    }
    const collection = await Collection.findOne({ _id: req.body.collectionId, user: req.user._id });
    if (!collection) {
      return res.status(404).json({ error: "Collection not found." });
    }
    const saved = await SavedPaper.findOneAndUpdate(
      { _id: req.params.id, user: req.user._id },
      { libraryCollection: collection._id },
      { new: true }
    ).populate("paper");
    if (!saved) {
      return res.status(404).json({ error: "Saved paper not found." });
    }
    res.json(serializeSaved(saved));
  } catch (error) {
    next(error);
  }
}

async function removePaper(req, res, next) {
  try {
    const saved = await SavedPaper.findOneAndDelete({ _id: req.params.id, user: req.user._id });
    if (!saved) {
      return res.status(404).json({ error: "Saved paper not found." });
    }
    // Notes belong to the saved copy of the paper, so they go with it.
    const { deletedCount } = await PaperNote.deleteMany({ user: req.user._id, savedPaper: saved._id });
    res.json({ ok: true, notesDeleted: deletedCount });
  } catch (error) {
    next(error);
  }
}

module.exports = {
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
};
