const OPENALEX_BASE = "https://api.openalex.org/works";
 
// UI publication types -> OpenAlex work `type` values.
const TYPE_FILTERS = {
  journal: "article",
  conference: "article",
  review: "review",
  preprint: "preprint"
};
 
// UI publication types -> OpenAlex `primary_location.source.type` values.
// OpenAlex gives journal and conference papers the same work type ("article"),
// so the venue type is what tells them apart.
const SOURCE_TYPE_FILTERS = {
  journal: "journal",
  conference: "conference",
  preprint: "repository"
};
 
function reconstructAbstract(inverted) {
  if (!inverted || typeof inverted !== "object") {
    return "";
  }
  const positions = [];
  for (const [word, indexes] of Object.entries(inverted)) {
    for (const index of indexes) {
      positions[index] = word;
    }
  }
  return positions.filter(Boolean).join(" ");
}
 
function stripOpenAlexId(id) {
  if (!id) {
    return "";
  }
  return String(id).replace("https://openalex.org/", "");
}
 
function doiValue(doi) {
  if (!doi) {
    return "";
  }
  return String(doi).replace(/^https?:\/\/doi.org\//i, "");
}
 
function typeLabel(work) {
  const type = work.type || "article";
  const sourceType = work.primary_location?.source?.type || "";
  if (type === "review") {
    return "Review";
  }
  if (type === "preprint") {
    return "Preprint";
  }
  if (sourceType === "conference" || type === "proceedings-article") {
    return "Conference Paper";
  }
  return "Journal Article";
}
 
function mapWork(work) {
  const pdfUrl =
    work.best_oa_location?.pdf_url ||
    work.primary_location?.pdf_url ||
    work.open_access?.oa_url ||
    "";
  const landingUrl =
    work.primary_location?.landing_page_url ||
    (work.doi ? `https://doi.org/${doiValue(work.doi)}` : work.id) ||
    "";
 
  return {
    openAlexId: stripOpenAlexId(work.id),
    doi: doiValue(work.doi),
    title: work.display_name || "",
    authors: (work.authorships || [])
      .map((item) => item.author?.display_name)
      .filter(Boolean),
    year: work.publication_year || null,
    publicationDate: work.publication_date || "",
    type: work.type || "article",
    typeLabel: typeLabel(work),
    journal: work.primary_location?.source?.display_name || work.host_venue?.display_name || "",
    isOpenAccess: Boolean(work.open_access?.is_oa || work.best_oa_location),
    hasPdf: Boolean(pdfUrl),
    pdfUrl,
    landingUrl,
    citedByCount: Number.isFinite(work.cited_by_count) ? work.cited_by_count : null,
    abstract: reconstructAbstract(work.abstract_inverted_index),
    language: work.language || ""
  };
}
 
function buildSearchUrl(query) {
  const params = new URLSearchParams();
  const q = (query.q || "").trim();
  if (q) {
    params.set("search", q);
  }
 
  const filters = [];
  const fromYear = String(query.fromYear || "").trim();
  const toYear = String(query.toYear || "").trim();
  if (fromYear && toYear) {
    filters.push(`publication_year:${fromYear}-${toYear}`);
  } else if (fromYear) {
    filters.push(`publication_year:${fromYear}-`);
  } else if (toYear) {
    filters.push(`publication_year:-${toYear}`);
  }
  if (query.openAccess === true || query.openAccess === "true") {
    filters.push("is_oa:true");
  }
  if (query.hasPdf === true || query.hasPdf === "true") {
    filters.push("has_content.pdf:true");
  }
 
  const types = Array.isArray(query.types)
    ? query.types
    : String(query.types || "")
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
  if (types.length) {
    const mapped = [...new Set(types.map((item) => TYPE_FILTERS[item] || item))];
    filters.push(`type:${mapped.join("|")}`);
 
    // Only narrow by venue when every selected type maps to a venue type.
    // Reviews appear in journals, conferences and repositories alike, so
    // selecting "review" (or a raw OpenAlex type) leaves the venue open.
    if (types.every((item) => SOURCE_TYPE_FILTERS[item])) {
      const sources = [...new Set(types.map((item) => SOURCE_TYPE_FILTERS[item]))];
      filters.push(`primary_location.source.type:${sources.join("|")}`);
    }
  }
 
  const minCitations = String(query.minCitations || "").trim();
  if (minCitations) {
    filters.push(`cited_by_count:>${Number(minCitations) - 1}`);
  }
 
  const language = String(query.language || "").trim();
  if (language) {
    filters.push(`language:${language}`);
  }
 
  if (filters.length) {
    params.set("filter", filters.join(","));
  }
 
  const sort = query.sort || "relevance";
  if (sort === "cited") {
    params.set("sort", "cited_by_count:desc");
  } else if (sort === "recent") {
    params.set("sort", "publication_date:desc");
  } else if (sort === "oldest") {
    params.set("sort", "publication_date:asc");
  }
 
  const page = Math.max(1, Number(query.page) || 1);
  const perPage = Math.min(50, Math.max(1, Number(query.perPage) || 10));
  params.set("page", String(page));
  params.set("per-page", String(perPage));
 
  const mailto = process.env.OPENALEX_MAILTO;
  if (mailto) {
    params.set("mailto", mailto);
  }
 
  return `${OPENALEX_BASE}?${params.toString()}`;
}
 
function isTimeout(error) {
  return error.name === "TimeoutError" || error.name === "AbortError" || error.code === "ABORT_ERR";
}
 
// OpenAlex gives requests without an API key a small free daily budget shared by everyone on
// the same network (about 100 searches a day). A free key from https://openalex.org/settings/api
// in OPENALEX_API_KEY gives this app its own budget. The key is added here so it never shows up in
// URLs that are built, logged or tested elsewhere.
function withApiKey(url) {
  const key = String(process.env.OPENALEX_API_KEY || "").trim();
  if (!key) {
    return url;
  }
  const withKey = new URL(url);
  withKey.searchParams.set("api_key", key);
  return withKey.toString();
}

async function fetchOpenAlex(url) {
  let response;
  try {
    response = await fetch(withApiKey(url), {
      signal: AbortSignal.timeout(15000),
      headers: {
        "User-Agent": `ScholarBridge/1.0 (mailto:${process.env.OPENALEX_MAILTO || "scholarbridge@example.com"})`
      }
    });
  } catch (error) {
    if (isTimeout(error)) {
      const timeout = new Error("OpenAlex took too long to respond.");
      timeout.statusCode = 504;
      throw timeout;
    }
    const network = new Error("Could not reach OpenAlex.");
    network.statusCode = 502;
    throw network;
  }
  if (response.status === 429) {
    const limited = new Error(
      process.env.OPENALEX_API_KEY
        ? "OpenAlex is receiving too many requests from this app. Wait a moment and try again."
        : "OpenAlex's free daily search limit for this network has been reached, or too many searches were sent at once. Try again later, or add a free OPENALEX_API_KEY to .env."
    );
    limited.statusCode = 503;
    throw limited;
  }
  return response;
}
 
async function searchWorks(query) {
  const url = buildSearchUrl(query);
  const response = await fetchOpenAlex(url);
 
  if (!response.ok) {
    const body = await response.text();
    const error = new Error(
      response.status >= 500
        ? "OpenAlex is unavailable right now."
        : "OpenAlex rejected the search. Check the query and filters."
    );
    error.statusCode = response.status >= 500 ? 502 : 400;
    error.details = body.slice(0, 300);
    throw error;
  }
 
  const data = await response.json();
  return {
    meta: {
      count: data.meta?.count || 0,
      page: data.meta?.page || 1,
      perPage: data.meta?.per_page || 10
    },
    results: (data.results || []).map(mapWork)
  };
}
 
async function getWork(openAlexId) {
  const id = stripOpenAlexId(openAlexId);
  const params = new URLSearchParams();
  if (process.env.OPENALEX_MAILTO) {
    params.set("mailto", process.env.OPENALEX_MAILTO);
  }
  const url = `${OPENALEX_BASE}/${encodeURIComponent(id)}${params.toString() ? `?${params}` : ""}`;
  const response = await fetchOpenAlex(url);
  if (!response.ok) {
    const error = new Error("Paper not found in OpenAlex.");
    error.statusCode = 404;
    throw error;
  }
  return mapWork(await response.json());
}
 
// Feature 12: number of works per publication year for a topic, in one OpenAlex request.
// Uses the same "search" matching as the paper search page, so the numbers agree with it.
function buildTrendUrl(topic, fromYear, toYear) {
  const params = new URLSearchParams();
  params.set("search", String(topic).trim());
  params.set("filter", `publication_year:${fromYear}-${toYear}`);
  params.set("group_by", "publication_year");
  if (process.env.OPENALEX_MAILTO) {
    params.set("mailto", process.env.OPENALEX_MAILTO);
  }
  return `${OPENALEX_BASE}?${params.toString()}`;
}

// Returns { [year]: count } for every year from fromYear to toYear (missing years are 0).
async function yearlyCounts(topic, fromYear, toYear) {
  const response = await fetchOpenAlex(buildTrendUrl(topic, fromYear, toYear));
  if (!response.ok) {
    const error = new Error(response.status >= 500 ? "OpenAlex is unavailable right now." : "OpenAlex could not count papers for that topic.");
    error.statusCode = response.status >= 500 ? 502 : 400;
    throw error;
  }
  const data = await response.json();
  const counts = {};
  for (let year = fromYear; year <= toYear; year += 1) {
    counts[year] = 0;
  }
  for (const group of data.group_by || []) {
    const year = Number(group.key);
    if (year >= fromYear && year <= toYear) {
      counts[year] = Number(group.count) || 0;
    }
  }
  return counts;
}

module.exports = {
  buildTrendUrl,
  yearlyCounts,
  reconstructAbstract,
  stripOpenAlexId,
  mapWork,
  buildSearchUrl,
  searchWorks,
  getWork,
  TYPE_FILTERS,
  SOURCE_TYPE_FILTERS
};
 