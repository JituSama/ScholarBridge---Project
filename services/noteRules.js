// Rules for paper notes and reading status (feature 6), kept free of database code so they can be unit tested.

const NOTE_TAGS = {
  methodology: "Methodology",
  findings: "Findings",
  limitation: "Limitation",
  future_work: "Future Work"
};

const READING_STATUSES = {
  to_read: "To Read",
  reading: "Reading",
  reviewed: "Reviewed"
};

const MAX_TEXT = 5000;
const MAX_PAGE = 40;
const MAX_PASSAGE = 1000;

function cleanText(value) {
  return String(value == null ? "" : value)
    .replace(/\r\n/g, "\n")
    .trim();
}

// Accepts tag keys ("future_work") or labels ("Future Work"), as an array or a comma-separated string.
function normalizeTags(value) {
  const list = Array.isArray(value) ? value : String(value == null ? "" : value).split(",");
  const out = [];
  for (const raw of list) {
    const text = String(raw == null ? "" : raw).trim().toLowerCase().replace(/[\s-]+/g, "_");
    if (!text) continue;
    if (!NOTE_TAGS[text]) {
      return { tags: [], error: `Unknown tag "${String(raw).trim()}". Use ${Object.values(NOTE_TAGS).join(", ")}.` };
    }
    if (!out.includes(text)) out.push(text);
  }
  return { tags: out, error: "" };
}

// Validates a note body for create (partial = false) or update (partial = true).
function noteFields(body = {}, { partial = false } = {}) {
  const fields = {};
  const has = (key) => Object.prototype.hasOwnProperty.call(body, key);

  if (!partial || has("text")) {
    const text = cleanText(body.text);
    if (!text) return { error: "Write the note before saving it." };
    if (text.length > MAX_TEXT) return { error: `A note can be at most ${MAX_TEXT} characters.` };
    fields.text = text;
  }
  if (!partial || has("tags")) {
    const { tags, error } = normalizeTags(body.tags);
    if (error) return { error };
    fields.tags = tags;
  }
  if (!partial || has("page")) {
    const page = cleanText(body.page);
    if (page.length > MAX_PAGE) return { error: `The page reference can be at most ${MAX_PAGE} characters.` };
    fields.page = page;
  }
  if (!partial || has("passage")) {
    const passage = cleanText(body.passage);
    if (passage.length > MAX_PASSAGE) return { error: `The passage can be at most ${MAX_PASSAGE} characters.` };
    fields.passage = passage;
  }
  if (partial && !Object.keys(fields).length) {
    return { error: "Nothing to update." };
  }
  return { fields, error: "" };
}

function readingStatusError(status) {
  return READING_STATUSES[status] ? "" : `Reading status must be one of ${Object.values(READING_STATUSES).join(", ")}.`;
}

module.exports = {
  NOTE_TAGS,
  READING_STATUSES,
  MAX_TEXT,
  MAX_PAGE,
  MAX_PASSAGE,
  normalizeTags,
  noteFields,
  readingStatusError
};
