const { test } = require("node:test");
const assert = require("node:assert/strict");
const { searchOptions } = require("../controllers/paperController");
const SavedPaper = require("../models/SavedPaper");
const Collection = require("../models/Collection");

test("SavedPaper enforces one save per user and OpenAlex id", () => {
  const indexes = SavedPaper.schema.indexes();
  const unique = indexes.find((entry) => entry[1]?.unique && entry[0].user && entry[0].openAlexId);
  assert.ok(unique, "expected unique index on user + openAlexId");
});

test("Collection names are unique per user", () => {
  const indexes = Collection.schema.indexes();
  const unique = indexes.find((entry) => entry[1]?.unique && entry[0].user && entry[0].name);
  assert.ok(unique, "expected unique index on user + name");
});

test("search options reject an empty query and a bad page", () => {
  assert.throws(() => searchOptions({ q: "  " }), /Search query q is required/);
  assert.throws(() => searchOptions({ q: "learning", page: "nope" }), /page must be a whole number/);
  const options = searchOptions({ q: "learning", page: "2", perPage: "5" });
  assert.equal(options.page, 2);
  assert.equal(options.perPage, 5);
});
