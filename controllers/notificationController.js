// Notification center: the signed-in user's inbox and email alert settings.
const mongoose = require("mongoose");
const Notification = require("../models/Notification");
const email = require("../services/emailService");
const { CATEGORIES, LIMITS, readPreferences, parsePreferences } = require("../services/notificationRules");

function serialize(doc) {
  return {
    id: String(doc._id),
    category: doc.category,
    categoryLabel: CATEGORIES[doc.category] || doc.category,
    type: doc.type,
    title: doc.title,
    message: doc.message,
    link: doc.link,
    read: Boolean(doc.readAt),
    readAt: doc.readAt,
    emailed: Boolean(doc.emailedAt),
    createdAt: doc.createdAt,
    actor: doc.actor && doc.actor._id ? { id: String(doc.actor._id), name: doc.actor.name } : null
  };
}

function notFound(res) {
  return res.status(404).json({ error: "Notification not found." });
}

// GET /api/notifications?unread=1&category=meetings&page=1&limit=20
async function listNotifications(req, res, next) {
  try {
    const category = String(req.query.category || "");
    if (category && !CATEGORIES[category]) {
      return res.status(400).json({ error: `category must be one of ${Object.keys(CATEGORIES).join(", ")}.` });
    }
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(LIMITS.maxPageSize, Math.max(1, Number.parseInt(req.query.limit, 10) || LIMITS.pageSize));
    const mine = { recipient: req.user._id };
    const filter = { ...mine };
    if (category) filter.category = category;
    if (req.query.unread === "1" || req.query.unread === "true") filter.readAt = null;

    const [items, total, unread, byCategory] = await Promise.all([
      Notification.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate({ path: "actor", select: "name" }),
      Notification.countDocuments(filter),
      Notification.countDocuments({ ...mine, readAt: null }),
      Notification.aggregate([{ $match: { ...mine, readAt: null } }, { $group: { _id: "$category", count: { $sum: 1 } } }])
    ]);
    const unreadByCategory = Object.fromEntries(Object.keys(CATEGORIES).map((c) => [c, 0]));
    byCategory.forEach((row) => {
      unreadByCategory[row._id] = row.count;
    });
    res.json({
      results: items.map(serialize),
      page,
      limit,
      total,
      pages: Math.max(1, Math.ceil(total / limit)),
      unread,
      unreadByCategory,
      categories: CATEGORIES
    });
  } catch (error) {
    next(error);
  }
}

// GET /api/notifications/unread-count — small payload for the navbar bell.
async function unreadCount(req, res, next) {
  try {
    const unread = await Notification.countDocuments({ recipient: req.user._id, readAt: null });
    res.json({ unread });
  } catch (error) {
    next(error);
  }
}

// PATCH /api/notifications/:id/read { read: true|false }
async function markRead(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);
    const read = !(req.body && (req.body.read === false || req.body.read === "false"));
    const doc = await Notification.findOneAndUpdate(
      { _id: req.params.id, recipient: req.user._id },
      { $set: { readAt: read ? new Date() : null } },
      { new: true }
    ).populate({ path: "actor", select: "name" });
    if (!doc) return notFound(res);
    res.json(serialize(doc));
  } catch (error) {
    next(error);
  }
}

// POST /api/notifications/read-all { category? }
async function markAllRead(req, res, next) {
  try {
    const category = String((req.body && req.body.category) || "");
    if (category && !CATEGORIES[category]) {
      return res.status(400).json({ error: "Unknown category." });
    }
    const filter = { recipient: req.user._id, readAt: null };
    if (category) filter.category = category;
    const result = await Notification.updateMany(filter, { $set: { readAt: new Date() } });
    res.json({ updated: result.modifiedCount });
  } catch (error) {
    next(error);
  }
}

// DELETE /api/notifications/:id
async function deleteNotification(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);
    const result = await Notification.deleteOne({ _id: req.params.id, recipient: req.user._id });
    if (!result.deletedCount) return notFound(res);
    res.json({ deleted: true, id: req.params.id });
  } catch (error) {
    next(error);
  }
}

function prefsReply(user) {
  return { ...readPreferences(user), categoryLabels: CATEGORIES, emailConfigured: email.isConfigured(), address: user.email };
}

// GET /api/notifications/preferences
async function getPreferences(req, res) {
  res.json(prefsReply(req.user));
}

// PUT /api/notifications/preferences { email: true, categories: { meetings: false } }
async function updatePreferences(req, res, next) {
  try {
    const current = req.user.notificationPrefs && req.user.notificationPrefs.toObject ? req.user.notificationPrefs.toObject() : req.user.notificationPrefs;
    const { prefs, error } = parsePreferences(req.body, current);
    if (error) return res.status(400).json({ error });
    req.user.notificationPrefs = prefs;
    await req.user.save();
    res.json(prefsReply(req.user));
  } catch (error) {
    next(error);
  }
}

module.exports = { listNotifications, unreadCount, markRead, markAllRead, deleteNotification, getPreferences, updatePreferences, serialize };
