const { test } = require("node:test");
const assert = require("node:assert/strict");
const { searchWorks } = require("../services/openAlexService");

test("live OpenAlex search returns real works", async (t) => {
  let result;
  try {
    result = await searchWorks({ q: "machine learning", perPage: 3, page: 1 });
  } catch (error) {
    t.skip(`OpenAlex unreachable: ${error.message} ${error.details || ""}`);
    return;
  }
  assert.ok(result.meta.count > 0);
  assert.ok(result.results.length > 0);
  assert.ok(result.results[0].openAlexId);
  assert.ok(result.results[0].title);
  assert.notEqual(result.results[0].title, "Untitled work (fake)");
});
