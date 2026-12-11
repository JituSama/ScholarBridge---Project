// Feature 4: pure validation for research portfolio forms, so it can be unit tested.

const SECTIONS = ["publications", "projects", "experience"];
const MAX_ENTRIES = 50;
const MAX_INTERESTS = 15;
const MAX_SKILLS = 30;

function cleanText(value, max) {
  return String(value == null ? "" : value).trim().slice(0, max);
}

// Comma separated text or an array -> trimmed, de-duplicated (case-insensitive) list.
// Returns { error, list }.
function cleanTags(value, { max, maxLength, label }) {
  const raw = Array.isArray(value) ? value : String(value || "").split(",");
  const seen = new Set();
  const list = [];
  for (const item of raw) {
    const tag = String(item == null ? "" : item).trim().replace(/\s+/g, " ");
    if (!tag) continue;
    if (tag.length > maxLength) {
      return { error: `Each ${label} must be at most ${maxLength} characters.`, list: [] };
    }
    const key = tag.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      list.push(tag);
    }
  }
  if (list.length > max) {
    return { error: `Add at most ${max} ${label === "skill" ? "skills" : "research interests"}.`, list: [] };
  }
  return { error: "", list };
}

// Empty -> null. Otherwise a whole year from 1900 to 2100. Returns { error, year }.
function cleanYear(value, label) {
  if (value == null || String(value).trim() === "") {
    return { error: "", year: null };
  }
  const year = Number(value);
  if (!Number.isInteger(year) || year < 1900 || year > 2100) {
    return { error: `${label} must be a year such as 2024.`, year: null };
  }
  return { error: "", year };
}

// Empty is allowed. A bare DOI becomes a doi.org link. Only http(s) links are kept.
function cleanUrl(value) {
  let url = cleanText(value, 500);
  if (!url) {
    return { error: "", url: "" };
  }
  if (/^10\.\d{4,9}\/\S+$/.test(url)) {
    url = `https://doi.org/${url}`;
  } else if (/^www\./i.test(url)) {
    url = `https://${url}`;
  }
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error("bad protocol");
    }
  } catch (_error) {
    return { error: "Link must be a web address starting with http:// or https://, or a DOI.", url: "" };
  }
  return { error: "", url };
}

function yearRange(body) {
  const start = cleanYear(body.startYear, "Start year");
  if (start.error) return { error: start.error };
  const end = cleanYear(body.endYear, "End year");
  if (end.error) return { error: end.error };
  if (start.year && end.year && end.year < start.year) {
    return { error: "End year cannot be before the start year." };
  }
  return { error: "", startYear: start.year, endYear: end.year };
}

function requireText(body, key, label, max) {
  const value = cleanText(body[key], max + 1);
  if (!value) return { error: `${label} is required.` };
  if (value.length > max) return { error: `${label} must be at most ${max} characters.` };
  return { error: "", value };
}

// Validates one publication / project / experience entry. Returns { error, fields }.
function entryFields(section, body = {}) {
  if (!SECTIONS.includes(section)) {
    return { error: "Unknown portfolio section." };
  }

  if (section === "publications") {
    const title = requireText(body, "title", "Title", 300);
    if (title.error) return title;
    const year = cleanYear(body.year, "Year");
    if (year.error) return year;
    const link = cleanUrl(body.url);
    if (link.error) return link;
    return {
      error: "",
      fields: {
        title: title.value,
        authors: cleanText(body.authors, 300),
        venue: cleanText(body.venue, 200),
        year: year.year,
        url: link.url
      }
    };
  }

  if (section === "projects") {
    const title = requireText(body, "title", "Project title", 200);
    if (title.error) return title;
    const years = yearRange(body);
    if (years.error) return years;
    const link = cleanUrl(body.url);
    if (link.error) return link;
    return {
      error: "",
      fields: {
        title: title.value,
        role: cleanText(body.role, 100),
        description: cleanText(body.description, 2000),
        url: link.url,
        startYear: years.startYear,
        endYear: years.endYear
      }
    };
  }

  const title = requireText(body, "title", "Position", 120);
  if (title.error) return title;
  const org = requireText(body, "organization", "Organization", 150);
  if (org.error) return org;
  const years = yearRange(body);
  if (years.error) return years;
  return {
    error: "",
    fields: {
      title: title.value,
      organization: org.value,
      description: cleanText(body.description, 1500),
      startYear: years.startYear,
      endYear: years.endYear
    }
  };
}

// Validates the "About" part: headline, bio, research interests, skills.
function aboutFields(body = {}) {
  const interests = cleanTags(body.researchInterests, { max: MAX_INTERESTS, maxLength: 60, label: "research interest" });
  if (interests.error) return { error: interests.error };
  const skills = cleanTags(body.skills, { max: MAX_SKILLS, maxLength: 40, label: "skill" });
  if (skills.error) return { error: skills.error };
  return {
    error: "",
    fields: {
      headline: cleanText(body.headline, 160),
      bio: cleanText(body.bio, 1500),
      researchInterests: interests.list,
      skills: skills.list
    }
  };
}

module.exports = {
  SECTIONS,
  MAX_ENTRIES,
  MAX_INTERESTS,
  MAX_SKILLS,
  cleanTags,
  cleanYear,
  cleanUrl,
  entryFields,
  aboutFields
};
