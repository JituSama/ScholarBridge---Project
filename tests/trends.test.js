// Feature 12: trend maths and the OpenAlex yearly-count request.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { yearRange, percentChange, buildTrend, trendLabel, cleanTopic, topicError } = require("../services/trendRules");
const openAlex = require("../services/openAlexService");

test("ranges end at the last full year", () => {
  assert.deepEqual(yearRange(5, new Date("2026-12-18T00:00:00Z")), { fromYear: 2021, toYear: 2025, currentYear: 2026 });
  assert.deepEqual(yearRange(20, new Date("2026-03-01T00:00:00Z")), { fromYear: 2006, toYear: 2025, currentYear: 2026 });
});

test("year-over-year change handles growth, decline and zero years", () => {
  assert.equal(percentChange(100, 150), 50);
  assert.equal(percentChange(200, 150), -25);
  assert.equal(percentChange(3, 4), 33.3);
  assert.equal(percentChange(0, 10), null, "cannot grow from zero by a percentage");
  assert.equal(percentChange(null, 10), null);
});

test("buildTrend gives rows, peak year and average growth", () => {
  const trend = buildTrend({ 2021: 100, 2022: 150, 2023: 0, 2024: 200, 2025: 400 }, 2021, 2025);
  assert.deepEqual(trend.rows.map((r) => r.change), [null, 50, -100, null, 100]);
  assert.equal(trend.summary.total, 850);
  assert.equal(trend.summary.peakYear, 2025);
  assert.equal(trend.summary.peakCount, 400);
  assert.equal(trend.summary.avgGrowth, 41.4, "(400/100)^(1/4) - 1");
  assert.equal(trend.summary.latestChange, 100);
  assert.equal(trend.summary.label, "Growing fast");

  const empty = buildTrend({}, 2021, 2025);
  assert.equal(empty.summary.total, 0);
  assert.equal(empty.summary.peakYear, null);
  assert.equal(empty.summary.label, "No papers found");
  assert.equal(empty.rows.length, 5);
});

test("trend labels", () => {
  assert.equal(trendLabel(12, 10), "Growing fast");
  assert.equal(trendLabel(3, 10), "Growing");
  assert.equal(trendLabel(0.5, 10), "Steady");
  assert.equal(trendLabel(-5, 10), "Declining");
  assert.equal(trendLabel(null, 10), "Too new to tell");
});

test("topics are tidied and checked", () => {
  assert.equal(cleanTopic("  deep   learning "), "deep learning");
  assert.match(topicError("a"), /2 to 100/);
  assert.equal(topicError("NLP"), "");
});

test("the OpenAlex trend URL groups one search by publication year", () => {
  const url = new URL(openAlex.buildTrendUrl("federated learning", 2016, 2026));
  assert.equal(url.origin + url.pathname, "https://api.openalex.org/works");
  assert.equal(url.searchParams.get("search"), "federated learning");
  assert.equal(url.searchParams.get("filter"), "publication_year:2016-2026");
  assert.equal(url.searchParams.get("group_by"), "publication_year");
});

test("yearlyCounts fills missing years with zero and ignores years outside the range", async () => {
  const realFetch = global.fetch;
  global.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ group_by: [{ key: "2024", count: 120 }, { key: "2022", count: 80 }, { key: "1999", count: 5 }] })
  });
  try {
    const counts = await openAlex.yearlyCounts("x", 2022, 2025);
    assert.deepEqual(counts, { 2022: 80, 2023: 0, 2024: 120, 2025: 0 });
  } finally {
    global.fetch = realFetch;
  }
});
