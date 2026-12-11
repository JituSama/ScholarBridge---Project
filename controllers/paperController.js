const { searchWorks } = require("../services/openAlexService");
const SavedPaper = require("../models/SavedPaper");

const SORTS = new Set(["relevance", "cited", "recent", "oldest"]);
const TYPES = new Set(["journal", "conference", "review", "preprint", "article", "proceedings-article"]);

function badRequest(message) {
  const error = new Error(message);
  error.statusCode = 400;
  return error;
}

function optionalWholeNumber(value, name, min, max) {
  if (value == null || value === "") {
    return undefined;
  }
  if (!/^\d+$/.test(String(value).trim())) {
    throw badRequest(`${name} must be a whole number.`);
  }
  const number = Number(value);
  if (number < min || number > max) {
    throw badRequest(`${name} must be between ${min} and ${max}.`);
  }
  return number;
}

function optionalFlag(value, name) {
  if (value == null || value === "") {
    return undefined;
  }
  if (value === true || value === "true" || value === "1") {
    return "true";
  }
  if (value === false || value === "false" || value === "0") {
    return "false";
  }
  throw badRequest(`${name} must be true or false.`);
}

function searchOptions(query) {
  const q = String(query.q || "").trim();
  if (!q) {
    throw badRequest("Search query q is required.");
  }
  if (q.length > 300) {
    throw badRequest("Search query q must be 300 characters or fewer.");
  }

  const fromYear = optionalWholeNumber(query.fromYear, "fromYear", 1000, 2100);
  const toYear = optionalWholeNumber(query.toYear, "toYear", 1000, 2100);
  if (fromYear && toYear && fromYear > toYear) {
    throw badRequest("fromYear cannot be later than toYear.");
  }

  const sort = String(query.sort || "relevance");
  if (!SORTS.has(sort)) {
    throw badRequest("sort must be relevance, cited, recent, or oldest.");
  }

  let types;
  if (query.types) {
    types = String(query.types)
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    if (types.some((item) => !TYPES.has(item))) {
      throw badRequest("types contains an unsupported value.");
    }
  }

  const language = String(query.language || "").trim();
  if (language && !/^[a-z]{2,3}$/i.test(language)) {
    throw badRequest("language must be a 2 or 3 letter code.");
  }

  return {
    q,
    fromYear,
    toYear,
    openAccess: optionalFlag(query.openAccess, "openAccess"),
    hasPdf: optionalFlag(query.hasPdf, "hasPdf"),
    types,
    minCitations: optionalWholeNumber(query.minCitations, "minCitations", 0, 10000000),
    language,
    sort,
    page: optionalWholeNumber(query.page, "page", 1, 10000) || 1,
    perPage: optionalWholeNumber(query.perPage, "perPage", 1, 50) || 10
  };
}

async function searchPapers(req, res, next) {
  try {
    const options = searchOptions(req.query || {});
    const result = await searchWorks(options);

    let savedIds = [];
    if (req.user) {
      const saved = await SavedPaper.find({
        user: req.user._id,
        openAlexId: { $in: result.results.map((paper) => paper.openAlexId) }
      }).select("openAlexId");
      savedIds = saved.map((item) => item.openAlexId);
    }

    res.json({
      meta: result.meta,
      query: options.q,
      results: result.results.map((paper) => ({
        ...paper,
        saved: savedIds.includes(paper.openAlexId)
      }))
    });
  } catch (error) {
    next(error);
  }
}

module.exports = { searchPapers, searchOptions };
