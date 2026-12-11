const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  reconstructAbstract,
  stripOpenAlexId,
  mapWork,
  buildSearchUrl,
  searchWorks
} = require("../services/openAlexService");
 
test("stripOpenAlexId removes the host prefix", () => {
  assert.equal(stripOpenAlexId("https://openalex.org/W123"), "W123");
  assert.equal(stripOpenAlexId("W123"), "W123");
});
 
test("reconstructAbstract rebuilds inverted index text", () => {
  const text = reconstructAbstract({ Hello: [0], world: [1] });
  assert.equal(text, "Hello world");
});
 
test("mapWork maps OpenAlex fields used by the UI", () => {
  const paper = mapWork({
    id: "https://openalex.org/W1",
    doi: "https://doi.org/10.1/xyz",
    display_name: "Test paper",
    authorships: [{ author: { display_name: "Ada Lovelace" } }],
    publication_year: 2024,
    publication_date: "2024-01-02",
    type: "review",
    primary_location: {
      source: { display_name: "Nature", type: "journal" },
      landing_page_url: "https://example.com/paper",
      pdf_url: "https://example.com/paper.pdf"
    },
    open_access: { is_oa: true },
    cited_by_count: 12,
    abstract_inverted_index: { Hello: [0] },
    language: "en"
  });
  assert.equal(paper.openAlexId, "W1");
  assert.equal(paper.doi, "10.1/xyz");
  assert.equal(paper.typeLabel, "Review");
  assert.equal(paper.hasPdf, true);
  assert.equal(paper.abstract, "Hello");
});
 
test("buildSearchUrl encodes filters and polite mailto", () => {
  const previous = process.env.OPENALEX_MAILTO;
  process.env.OPENALEX_MAILTO = "student@example.com";
  const url = buildSearchUrl({
    q: "machine learning",
    fromYear: "2019",
    toYear: "2024",
    openAccess: "true",
    types: "journal,review",
    minCitations: "50",
    language: "en",
    sort: "cited",
    page: 2,
    perPage: 10
  });
  process.env.OPENALEX_MAILTO = previous;
  const decoded = decodeURIComponent(url);
  assert.match(decoded, /search=machine\+learning/);
  assert.match(decoded, /publication_year:2019-2024/);
  assert.match(decoded, /is_oa:true/);
  assert.match(decoded, /type:article\|review/);
  assert.match(decoded, /cited_by_count:>49/);
  assert.match(decoded, /language:en/);
  assert.match(decoded, /sort=cited_by_count:desc/);
  assert.match(decoded, /page=2/);
  assert.match(url, /mailto=student%40example.com/);
});
 
test("buildSearchUrl separates journal and conference papers by venue", () => {
  const conf = decodeURIComponent(buildSearchUrl({ q: "x", types: "conference" }));
  assert.match(conf, /type:article(,|&|$)/);
  assert.match(conf, /primary_location\.source\.type:conference/);
 
  const both = decodeURIComponent(buildSearchUrl({ q: "x", types: "journal,conference" }));
  assert.match(both, /primary_location\.source\.type:journal\|conference/);
 
  const withReview = decodeURIComponent(buildSearchUrl({ q: "x", types: "journal,review" }));
  assert.match(withReview, /type:article\|review/);
  assert.doesNotMatch(withReview, /source\.type/);
});
 
test("buildSearchUrl filters PDF availability and leaves filters out when unset", () => {
  const pdf = decodeURIComponent(buildSearchUrl({ q: "x", hasPdf: "true" }));
  assert.match(pdf, /has_content\.pdf:true/);
  const plain = buildSearchUrl({ q: "x" });
  assert.doesNotMatch(plain, /filter=/);
  assert.doesNotMatch(plain, /sort=/);
});
 
test("searchWorks reports OpenAlex failures and timeouts", async () => {
  const original = global.fetch;
  try {
    global.fetch = async () => ({ ok: false, status: 500, text: async () => "upstream" });
    await assert.rejects(() => searchWorks({ q: "test" }), (error) => error.statusCode === 502);
    global.fetch = async () => {
      const error = new Error("The operation was aborted");
      error.name = "TimeoutError";
      throw error;
    };
    await assert.rejects(() => searchWorks({ q: "test" }), (error) => error.statusCode === 504);
  } finally {
    global.fetch = original;
  }
});
 