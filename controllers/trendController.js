// Feature 12: research trend analysis with OpenAlex yearly publication counts.
const SavedTopic = require("../models/SavedTopic");
const openAlex = require("../services/openAlexService");
const { RANGES, MAX_TOPICS, MAX_SAVED, cleanTopic, topicError, yearRange, buildTrend } = require("../services/trendRules");

// Counts change slowly, so keep them for an hour to save the OpenAlex daily budget.
const CACHE_MS = 60 * 60 * 1000;
const cache = new Map();

async function cachedCounts(topic, fromYear, toYear) {
  const key = `${topic.toLowerCase()}|${fromYear}|${toYear}`;
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) {
    return hit.counts;
  }
  const counts = await openAlex.yearlyCounts(topic, fromYear, toYear);
  if (cache.size > 300) {
    cache.delete(cache.keys().next().value);
  }
  cache.set(key, { counts, expires: Date.now() + CACHE_MS });
  return counts;
}

function clearCache() {
  cache.clear();
}

function readTopics(query) {
  const raw = [].concat(query.topic || []);
  const seen = new Set();
  const topics = [];
  for (const item of raw) {
    const topic = cleanTopic(item);
    if (topic && !seen.has(topic.toLowerCase())) {
      seen.add(topic.toLowerCase());
      topics.push(topic);
    }
  }
  return topics;
}

// GET /api/trends?topic=deep+learning&topic=transformers&years=10
async function getTrends(req, res, next) {
  try {
    const topics = readTopics(req.query);
    if (!topics.length) {
      return res.status(400).json({ error: "Enter a research topic." });
    }
    if (topics.length > MAX_TOPICS) {
      return res.status(400).json({ error: `Compare at most ${MAX_TOPICS} topics at once.` });
    }
    const bad = topics.map(topicError).find(Boolean);
    if (bad) {
      return res.status(400).json({ error: bad });
    }
    const range = Number(req.query.years || 10);
    if (!RANGES.includes(range)) {
      return res.status(400).json({ error: `years must be one of ${RANGES.join(", ")}.` });
    }
    const { fromYear, toYear, currentYear } = yearRange(range);
    const series = await Promise.all(
      topics.map(async (topic) => {
        const counts = await cachedCounts(topic, fromYear, currentYear);
        const trend = buildTrend(counts, fromYear, toYear);
        return { topic, ...trend, soFar: { year: currentYear, count: counts[currentYear] || 0 } };
      })
    );
    res.json({ range, fromYear, toYear, currentYear, source: "OpenAlex", series });
  } catch (error) {
    next(error);
  }
}

function serializeSaved(doc) {
  return { id: String(doc._id), topic: doc.topic, range: doc.range, createdAt: doc.createdAt };
}

async function listSaved(req, res, next) {
  try {
    const topics = await SavedTopic.find({ user: req.user._id }).sort({ createdAt: -1 });
    res.json({ results: topics.map(serializeSaved), max: MAX_SAVED });
  } catch (error) {
    next(error);
  }
}

async function saveTopic(req, res, next) {
  try {
    const topic = cleanTopic(req.body.topic);
    const error = topicError(topic);
    if (error) {
      return res.status(400).json({ error });
    }
    const range = Number(req.body.range || 10);
    if (!RANGES.includes(range)) {
      return res.status(400).json({ error: `range must be one of ${RANGES.join(", ")}.` });
    }
    const existing = await SavedTopic.findOne({ user: req.user._id, topicKey: topic.toLowerCase() });
    if (existing) {
      existing.range = range;
      await existing.save();
      return res.json(serializeSaved(existing));
    }
    if ((await SavedTopic.countDocuments({ user: req.user._id })) >= MAX_SAVED) {
      return res.status(409).json({ error: `You can save up to ${MAX_SAVED} topics. Remove one first.` });
    }
    const saved = await SavedTopic.create({ user: req.user._id, topic, topicKey: topic.toLowerCase(), range });
    res.status(201).json(serializeSaved(saved));
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ error: "That topic is already saved." });
    }
    next(error);
  }
}

async function deleteSaved(req, res, next) {
  try {
    const removed = await SavedTopic.findOneAndDelete({ _id: req.params.id, user: req.user._id });
    if (!removed) {
      return res.status(404).json({ error: "Saved topic not found." });
    }
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
}

module.exports = { getTrends, listSaved, saveTopic, deleteSaved, clearCache };
