// Feature 12: Research Trends page. Yearly OpenAlex counts as a hand-drawn SVG line chart,
// year-over-year change, compare up to 3 topics, and saved topics.
const SERIES_COLORS = ["#257de0", "#f47230", "#00b894"]; // fixed order: topic 1, 2, 3
const MAX_TOPICS = 3;
const SVG_NS = "http://www.w3.org/2000/svg";

let years = 10;
let result = null;
let saved = [];

const $ = (id) => document.getElementById(id);
const fmt = (n) => Number(n).toLocaleString("en-US");

function pct(value) {
  if (value == null) return "n/a";
  return `${value > 0 ? "+" : ""}${value.toFixed(1)}%`;
}
function changeHtml(value) {
  if (value == null) return '<span class="tr-flat">n/a</span>';
  const cls = value > 0 ? "tr-up" : value < 0 ? "tr-down" : "tr-flat";
  const arrow = value > 0 ? "▲" : value < 0 ? "▼" : "•";
  return `<span class="${cls}">${arrow} ${pct(value)}</span>`;
}

// ---------- topic inputs ----------

function topicInputs() {
  return [...document.querySelectorAll(".tr-topic-inp")];
}

function addTopicInput(value = "") {
  const count = topicInputs().length;
  if (count >= MAX_TOPICS) return;
  const row = document.createElement("div");
  row.className = "tr-topic-row";
  row.innerHTML = `<span class="tr-key" style="background:${SERIES_COLORS[count]}"></span>
    <input class="srch-inp tr-topic-inp" maxlength="100" placeholder="${count ? "Another topic to compare" : "Research topic, e.g. federated learning"}" aria-label="Topic ${count + 1}" />
    ${count ? '<button type="button" class="ghost-btn tr-rm" aria-label="Remove topic">Remove</button>' : ""}`;
  row.querySelector("input").value = value;
  $("tr-topics").appendChild(row);
  refreshTopicControls();
}

function refreshTopicControls() {
  const inputs = topicInputs();
  inputs.forEach((input, i) => {
    input.parentElement.querySelector(".tr-key").style.background = SERIES_COLORS[i];
  });
  $("tr-add").hidden = inputs.length >= MAX_TOPICS;
}

function setTopics(list) {
  $("tr-topics").innerHTML = "";
  (list.length ? list : [""]).slice(0, MAX_TOPICS).forEach((t) => addTopicInput(t));
}

$("tr-add").addEventListener("click", () => {
  addTopicInput();
  topicInputs().at(-1).focus();
});
$("tr-topics").addEventListener("click", (event) => {
  if (event.target.closest(".tr-rm")) {
    event.target.closest(".tr-topic-row").remove();
    refreshTopicControls();
  }
});

document.querySelectorAll("[data-years]").forEach((btn) =>
  btn.addEventListener("click", () => {
    years = Number(btn.dataset.years);
    document.querySelectorAll("[data-years]").forEach((b) => b.classList.toggle("on", b === btn));
    if (result) analyze();
  })
);

document.querySelectorAll("[data-try]").forEach((chip) =>
  chip.addEventListener("click", () => {
    setTopics(chip.dataset.try.split("|"));
    analyze();
  })
);

// ---------- analysis ----------

async function analyze() {
  const topics = topicInputs().map((i) => i.value.trim()).filter(Boolean);
  if (!topics.length) {
    $("tr-error").textContent = "Enter a research topic.";
    return;
  }
  if (topics.some((t) => t.length < 2)) {
    $("tr-error").textContent = "Each topic must be at least 2 characters.";
    return;
  }
  $("tr-error").textContent = "";
  $("tr-loading").hidden = false;
  $("tr-go").disabled = true;
  try {
    const params = new URLSearchParams({ years: String(years) });
    topics.forEach((t) => params.append("topic", t));
    result = await SB.api(`/api/trends?${params}`);
    render();
  } catch (error) {
    if (error.status === 401) {
      SB.clearSession();
      SB.openAuth();
      return;
    }
    $("tr-error").textContent = error.message;
  } finally {
    $("tr-loading").hidden = true;
    $("tr-go").disabled = false;
  }
}

$("tr-form").addEventListener("submit", (event) => {
  event.preventDefault();
  analyze();
});

function isSaved(topic) {
  return saved.find((s) => s.topic.toLowerCase() === topic.toLowerCase());
}

function render() {
  $("tr-empty").style.display = "none";
  $("tr-result").hidden = false;
  const multi = result.series.length > 1;
  $("chart-title").textContent = `Papers per year, ${result.fromYear}–${result.toYear}`;

  $("tr-cards").innerHTML = result.series
    .map((s, i) => {
      const sm = s.summary;
      return `<article class="form-card tr-card">
        <div class="tr-card-top"><span class="tr-line-key" style="background:${SERIES_COLORS[i]}"></span><h3>${SB.escape(s.topic)}</h3>
          <span class="bdg tr-label">${SB.escape(sm.label)}</span></div>
        <div class="tr-stats">
          <div><div class="tr-num">${fmt(sm.total)}</div><div class="tr-lbl">papers in ${result.range} years</div></div>
          <div><div class="tr-num">${sm.peakYear || "–"}</div><div class="tr-lbl">peak year${sm.peakYear ? ` (${fmt(sm.peakCount)})` : ""}</div></div>
          <div><div class="tr-num">${pct(sm.avgGrowth)}</div><div class="tr-lbl">average growth per year</div></div>
          <div><div class="tr-num">${changeHtml(sm.latestChange)}</div><div class="tr-lbl">${result.toYear} vs ${result.toYear - 1}</div></div>
        </div>
        <div class="pf-acts">
          <button class="plnk" type="button" data-save="${SB.escape(s.topic)}" ${isSaved(s.topic) ? "disabled" : ""}>${isSaved(s.topic) ? "Saved" : "Save topic"}</button>
          <a class="plnk" href="/search?q=${encodeURIComponent(s.topic)}">Search papers on this topic</a>
          <span class="pmi">${result.currentYear} so far: ${fmt(s.soFar.count)}</span>
        </div>
      </article>`;
    })
    .join("");

  $("tr-legend").innerHTML = multi
    ? result.series.map((s, i) => `<span class="tr-leg"><span class="tr-line-key" style="background:${SERIES_COLORS[i]}"></span>${SB.escape(s.topic)}</span>`).join("")
    : "";
  $("tr-note").textContent = `Counts of works in OpenAlex matching each topic by title, abstract or full text. ${result.currentYear} is not finished, so it is drawn dashed and left out of the growth numbers. Counts depend on how OpenAlex indexes papers, so treat them as a guide.`;
  drawChart();
  renderTable();
}

function renderTable() {
  const head = `<thead><tr><th>Year</th>${result.series
    .map((s) => `<th>${SB.escape(s.topic)}</th><th>Change</th>`)
    .join("")}</tr></thead>`;
  const rows = [];
  rows.push(
    `<tr class="tr-sofar"><td>${result.currentYear} (so far)</td>${result.series.map((s) => `<td>${fmt(s.soFar.count)}</td><td><span class="tr-flat">partial year</span></td>`).join("")}</tr>`
  );
  for (let i = result.series[0].rows.length - 1; i >= 0; i -= 1) {
    const year = result.series[0].rows[i].year;
    rows.push(`<tr><td>${year}</td>${result.series.map((s) => `<td>${fmt(s.rows[i].count)}</td><td>${changeHtml(s.rows[i].change)}</td>`).join("")}</tr>`);
  }
  $("tr-table").innerHTML = `${head}<tbody>${rows.join("")}</tbody>`;
}

// ---------- SVG line chart ----------

function niceMax(value) {
  if (value <= 0) return 4;
  const exp = Math.pow(10, Math.floor(Math.log10(value)));
  for (const step of [1, 2, 2.5, 5, 10]) {
    if (step * exp >= value) return step * exp;
  }
  return 10 * exp;
}

function el(name, attrs = {}, parent) {
  const node = document.createElementNS(SVG_NS, name);
  Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
  if (parent) parent.appendChild(node);
  return node;
}

function shortNumber(n) {
  if (n >= 1e6) return `${(n / 1e6).toFixed(n % 1e6 ? 1 : 0)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(n % 1e3 ? 1 : 0)}k`;
  return String(n);
}

function drawChart() {
  const box = $("tr-chart");
  box.innerHTML = "";
  if (!result) return;
  const width = Math.max(box.clientWidth, 320);
  const height = 320;
  const multi = result.series.length > 1;
  const m = { top: 16, right: multi ? 150 : 70, bottom: 34, left: 56 };
  const allYears = [...result.series[0].rows.map((r) => r.year), result.currentYear];
  const maxCount = Math.max(...result.series.flatMap((s) => [...s.rows.map((r) => r.count), s.soFar.count]));
  const yMax = niceMax(maxCount);
  const x = (year) => m.left + ((year - allYears[0]) / (allYears.length - 1)) * (width - m.left - m.right);
  const y = (count) => m.top + (1 - count / yMax) * (height - m.top - m.bottom);

  const svg = el("svg", { width, height, viewBox: `0 0 ${width} ${height}`, role: "img", "aria-label": "Papers per year line chart" }, box);

  // Grid and y axis (recessive)
  for (let i = 0; i <= 4; i += 1) {
    const v = (yMax / 4) * i;
    el("line", { x1: m.left, x2: width - m.right, y1: y(v), y2: y(v), class: "tr-grid" }, svg);
    const t = el("text", { x: m.left - 8, y: y(v) + 4, "text-anchor": "end", class: "tr-axis" }, svg);
    t.textContent = shortNumber(v);
  }
  // x axis labels (thin out for 20 years)
  const every = allYears.length > 12 ? 2 : 1;
  allYears.forEach((year, i) => {
    if (i % every && year !== result.currentYear) return;
    const t = el("text", { x: x(year), y: height - 12, "text-anchor": "middle", class: "tr-axis" }, svg);
    t.textContent = year === result.currentYear ? `${year}*` : String(year);
  });

  // Lines
  const ends = [];
  result.series.forEach((s, i) => {
    const color = SERIES_COLORS[i];
    const pts = s.rows.map((r) => `${x(r.year)},${y(r.count)}`).join(" ");
    el("polyline", { points: pts, fill: "none", stroke: color, "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }, svg);
    const last = s.rows[s.rows.length - 1];
    el("line", { x1: x(last.year), y1: y(last.count), x2: x(result.currentYear), y2: y(s.soFar.count), stroke: color, "stroke-width": 2, "stroke-dasharray": "4 4" }, svg);
    s.rows.forEach((r) => el("circle", { cx: x(r.year), cy: y(r.count), r: 4, fill: color, stroke: "#fff", "stroke-width": 2 }, svg));
    el("circle", { cx: x(result.currentYear), cy: y(s.soFar.count), r: 4, fill: "#fff", stroke: color, "stroke-width": 2 }, svg);
    ends.push({ i, y: y(last.count), label: multi ? s.topic : fmt(last.count), color });
  });

  // Direct labels at the last full year, pushed apart so they never overlap.
  ends.sort((a, b) => a.y - b.y);
  for (let k = 1; k < ends.length; k += 1) {
    if (ends[k].y - ends[k - 1].y < 16) ends[k].y = ends[k - 1].y + 16;
  }
  ends.forEach((e) => {
    const t = el("text", { x: x(result.currentYear) + 10, y: e.y + 4, class: "tr-end" }, svg);
    t.textContent = e.label.length > 22 ? `${e.label.slice(0, 21)}…` : e.label;
  });

  // Crosshair + tooltip
  const cross = el("line", { y1: m.top, y2: height - m.bottom, class: "tr-cross", visibility: "hidden" }, svg);
  const hit = el("rect", { x: m.left - 10, y: m.top, width: width - m.left - m.right + 20, height: height - m.top - m.bottom, fill: "transparent" }, svg);
  const tip = document.createElement("div");
  tip.className = "tr-tip";
  tip.hidden = true;
  box.appendChild(tip);

  function show(evt) {
    const rect = svg.getBoundingClientRect();
    const px = evt.clientX - rect.left;
    let year = allYears[0];
    allYears.forEach((yv) => {
      if (Math.abs(x(yv) - px) < Math.abs(x(year) - px)) year = yv;
    });
    cross.setAttribute("x1", x(year));
    cross.setAttribute("x2", x(year));
    cross.setAttribute("visibility", "visible");
    tip.textContent = "";
    const title = document.createElement("div");
    title.className = "tr-tip-title";
    title.textContent = year === result.currentYear ? `${year} (so far)` : String(year);
    tip.appendChild(title);
    result.series.forEach((s, i) => {
      const row = year === result.currentYear ? { count: s.soFar.count, change: null } : s.rows.find((r) => r.year === year);
      const line = document.createElement("div");
      line.className = "tr-tip-row";
      const key = document.createElement("span");
      key.className = "tr-line-key";
      key.style.background = SERIES_COLORS[i];
      const val = document.createElement("strong");
      val.textContent = fmt(row.count);
      const lbl = document.createElement("span");
      lbl.textContent = ` ${multi ? s.topic : "papers"}${row.change == null ? "" : ` (${pct(row.change)})`}`;
      line.append(key, val, lbl);
      tip.appendChild(line);
    });
    tip.hidden = false;
    const left = Math.min(x(year) + 12, width - tip.offsetWidth - 4);
    tip.style.left = `${left < 0 ? 0 : left}px`;
    tip.style.top = `${m.top}px`;
  }
  hit.addEventListener("pointermove", show);
  hit.addEventListener("pointerleave", () => {
    cross.setAttribute("visibility", "hidden");
    tip.hidden = true;
  });
}

let resizeTimer;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(drawChart, 150);
});

// ---------- saved topics ----------

async function loadSaved() {
  try {
    const data = await SB.api("/api/trends/saved");
    saved = data.results;
  } catch (_error) {
    saved = [];
  }
  $("saved-count").textContent = saved.length;
  $("saved-empty").hidden = saved.length > 0;
  $("saved-list").innerHTML = saved
    .map(
      (s) => `<div class="col-item tr-saved" role="group">
        <button type="button" class="link-btn tr-open" data-open="${s.id}" title="Show trend">${SB.escape(s.topic)}</button>
        <span class="tr-saved-acts">
          <button type="button" class="link-btn" data-compare="${s.id}" title="Add to the chart">+</button>
          <button type="button" class="link-btn tr-del" data-del="${s.id}" title="Remove" aria-label="Remove ${SB.escape(s.topic)}">×</button>
        </span>
      </div>`
    )
    .join("");
  if (result) render();
}

$("saved-list").addEventListener("click", async (event) => {
  const open = event.target.closest("[data-open]");
  const compare = event.target.closest("[data-compare]");
  const del = event.target.closest("[data-del]");
  if (open) {
    const s = saved.find((item) => item.id === open.dataset.open);
    years = s.range;
    document.querySelectorAll("[data-years]").forEach((b) => b.classList.toggle("on", Number(b.dataset.years) === years));
    setTopics([s.topic]);
    analyze();
  } else if (compare) {
    const s = saved.find((item) => item.id === compare.dataset.compare);
    const current = topicInputs().map((i) => i.value.trim()).filter(Boolean);
    if (current.some((t) => t.toLowerCase() === s.topic.toLowerCase())) return;
    if (current.length >= MAX_TOPICS) {
      SB.toast(`Compare at most ${MAX_TOPICS} topics at once.`);
      return;
    }
    setTopics([...current, s.topic]);
    analyze();
  } else if (del) {
    try {
      await SB.api(`/api/trends/saved/${del.dataset.del}`, { method: "DELETE" });
      SB.toast("Topic removed.");
      loadSaved();
    } catch (error) {
      SB.toast(error.message);
    }
  }
});

$("tr-cards").addEventListener("click", async (event) => {
  const btn = event.target.closest("[data-save]");
  if (!btn) return;
  try {
    await SB.api("/api/trends/saved", { method: "POST", body: JSON.stringify({ topic: btn.dataset.save, range: years }) });
    SB.toast("Topic saved.");
    loadSaved();
  } catch (error) {
    SB.toast(error.message);
  }
});

// ---------- start ----------

setTopics([]);
if (!SB.getToken()) {
  SB.openAuth();
} else {
  SB.refreshUser().then((u) => {
    if (!u) SB.openAuth();
    else loadSaved();
  });
}
window.addEventListener("sb-auth-changed", () => window.location.reload());
