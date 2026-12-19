// Feature 12: research trend maths. Pure functions, so they are easy to test.

const RANGES = [5, 10, 20];
const MAX_TOPICS = 3;
const MAX_SAVED = 30;

function cleanTopic(value) {
  return String(value == null ? "" : value).trim().replace(/\s+/g, " ");
}

function topicError(topic) {
  if (topic.length < 2 || topic.length > 100) {
    return "Each topic must be 2 to 100 characters.";
  }
  return "";
}

// The range ends at the last full year; the current year is reported separately as "so far".
function yearRange(range, now = new Date()) {
  const currentYear = now.getFullYear();
  const toYear = currentYear - 1;
  return { fromYear: toYear - range + 1, toYear, currentYear };
}

// Percent change from one year to the next, rounded to 1 decimal. null when it cannot be worked out.
function percentChange(previous, current) {
  if (previous == null || previous === 0) {
    return null;
  }
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

function trendLabel(avgGrowth, total) {
  if (!total) return "No papers found";
  if (avgGrowth == null) return "Too new to tell";
  if (avgGrowth >= 10) return "Growing fast";
  if (avgGrowth >= 2) return "Growing";
  if (avgGrowth > -2) return "Steady";
  return "Declining";
}

// counts: { [year]: number } covering fromYear..toYear.
function buildTrend(counts, fromYear, toYear) {
  const rows = [];
  for (let year = fromYear; year <= toYear; year += 1) {
    const count = Number(counts[year]) || 0;
    const previous = rows.length ? rows[rows.length - 1].count : null;
    rows.push({ year, count, change: percentChange(previous, count) });
  }
  const total = rows.reduce((sum, r) => sum + r.count, 0);
  const peak = rows.reduce((best, r) => (r.count > best.count ? r : best), rows[0] || { year: null, count: 0 });
  const first = rows[0];
  const last = rows[rows.length - 1];
  // Average yearly growth (compound annual growth rate) from the first to the last year.
  const avgGrowth =
    first && last && first.count > 0 && rows.length > 1
      ? Math.round((Math.pow(last.count / first.count, 1 / (rows.length - 1)) - 1) * 1000) / 10
      : null;
  return {
    rows,
    summary: {
      total,
      peakYear: total ? peak.year : null,
      peakCount: total ? peak.count : 0,
      avgGrowth,
      latestChange: last ? last.change : null,
      label: trendLabel(avgGrowth, total)
    }
  };
}

module.exports = { RANGES, MAX_TOPICS, MAX_SAVED, cleanTopic, topicError, yearRange, percentChange, trendLabel, buildTrend };
