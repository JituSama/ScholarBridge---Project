let currentPage = 1;
const lastResults = new Map();
 
const TYPE_BOXES = [
  { id: "f-jrnl", value: "journal", label: "Journal" },
  { id: "f-conf", value: "conference", label: "Conference" },
  { id: "f-rev", value: "review", label: "Review" },
  { id: "f-pre", value: "preprint", label: "Preprint" }
];
const LANGUAGE_NAMES = { en: "English", fr: "French", de: "German", zh: "Chinese" };
const FILTER_INPUTS = ["yr-from", "yr-to", "f-oa", "f-pdf", "f-jrnl", "f-conf", "f-rev", "f-pre", "f-cit", "f-lang"];
 
const $ = (id) => document.getElementById(id);
 
// Snapshot of the filter controls as they are in the HTML, used by "Reset".
function readFilterControls() {
  const state = {};
  FILTER_INPUTS.forEach((id) => {
    const el = $(id);
    state[id] = el.type === "checkbox" ? el.checked : el.value;
  });
  return state;
}
 
function writeFilterControls(state) {
  FILTER_INPUTS.forEach((id) => {
    const el = $(id);
    if (el.type === "checkbox") el.checked = Boolean(state[id]);
    else el.value = state[id] ?? "";
  });
}
 
const DEFAULT_FILTERS = readFilterControls();
const EMPTY_FILTERS = Object.fromEntries(FILTER_INPUTS.map((id) => [id, $(id).type === "checkbox" ? false : ""]));
 
// Filters that the current results were fetched with. The sidebar can be
// edited freely; nothing changes until "Apply Filters" copies it here.
let appliedFilters = { ...DEFAULT_FILTERS };
 
function selectedTypes(state) {
  return TYPE_BOXES.filter((box) => state[box.id]).map((box) => box.value);
}
 
// Returns an error message, or "" when the year range is fine.
function validateFilters(state) {
  const now = new Date().getFullYear() + 1;
  const years = [state["yr-from"], state["yr-to"]];
  for (const value of years) {
    if (value === "" || value == null) continue;
    if (!/^\d{4}$/.test(String(value)) || Number(value) < 1900 || Number(value) > now) {
      return `Years must be between 1900 and ${now}.`;
    }
  }
  if (years[0] && years[1] && Number(years[0]) > Number(years[1])) {
    return "The \"from\" year cannot be later than the \"to\" year.";
  }
  return "";
}
 
function queryParams(page = 1) {
  const state = appliedFilters;
  const params = new URLSearchParams();
  params.set("q", $("srch-inp").value.trim());
  params.set("page", String(page));
  params.set("perPage", "10");
  if (state["yr-from"]) params.set("fromYear", state["yr-from"]);
  if (state["yr-to"]) params.set("toYear", state["yr-to"]);
  if (state["f-oa"]) params.set("openAccess", "true");
  if (state["f-pdf"]) params.set("hasPdf", "true");
  const types = selectedTypes(state);
  if (types.length) params.set("types", types.join(","));
  if (state["f-cit"]) params.set("minCitations", state["f-cit"]);
  if (state["f-lang"]) params.set("language", state["f-lang"]);
  params.set("sort", $("sort-sel").value);
  return params;
}
 
function sameFilters(a, b) {
  return FILTER_INPUTS.every((id) => String(a[id]) === String(b[id]));
}
 
// Highlights "Apply Filters" when the sidebar differs from what is applied.
function updateApplyState() {
  const dirty = !sameFilters(readFilterControls(), appliedFilters);
  const btn = $("f-apply");
  btn.classList.toggle("dirty", dirty);
  btn.textContent = dirty ? "Apply Filters •" : "Apply Filters";
}
 
function renderActiveFilters() {
  const state = appliedFilters;
  const chips = [];
  const fromYear = state["yr-from"];
  const toYear = state["yr-to"];
  if (fromYear || toYear) chips.push(`${fromYear || "…"} – ${toYear || "…"}`);
  if (state["f-oa"]) chips.push("Open Access");
  if (state["f-pdf"]) chips.push("Has PDF");
  TYPE_BOXES.forEach((box) => {
    if (state[box.id]) chips.push(box.label);
  });
  if (state["f-cit"]) chips.push(`Citations ${state["f-cit"]}+`);
  if (state["f-lang"]) chips.push(LANGUAGE_NAMES[state["f-lang"]] || state["f-lang"].toUpperCase());
  $("act-filters").innerHTML = chips.length
    ? `<span class="act-lbl">Active:</span>${chips.map((c) => `<span class="act-chip">${SB.escape(c)}</span>`).join("")}`
    : "";
}
 
function applyFilters() {
  const state = readFilterControls();
  const error = validateFilters(state);
  if (error) {
    SB.toast(error);
    return;
  }
  appliedFilters = state;
  updateApplyState();
  if ($("srch-inp").value.trim()) {
    search(1);
  } else {
    renderActiveFilters();
    SB.toast("Filters saved. Enter a search query to see results.");
  }
}
 
function renderPagination(meta) {
  const wrap = document.getElementById("pgn");
  const pages = Math.max(1, Math.ceil(meta.count / meta.perPage));
  const page = meta.page;
  let buttons = `<button class="pg-btn" ${page <= 1 ? "disabled" : ""} data-page="${page - 1}" aria-label="Prev">&lsaquo;</button>`;
  const start = Math.max(1, page - 2);
  const end = Math.min(pages, start + 4);
  for (let i = start; i <= end; i += 1) {
    buttons += `<button class="pg-btn${i === page ? " on" : ""}" data-page="${i}">${i}</button>`;
  }
  buttons += `<button class="pg-btn" ${page >= pages ? "disabled" : ""} data-page="${page + 1}" aria-label="Next">&rsaquo;</button>`;
  const from = (page - 1) * meta.perPage + 1;
  const to = Math.min(page * meta.perPage, meta.count);
  wrap.innerHTML = `<div class="pg-pages">${buttons}</div>
    <p class="pg-info">Showing <strong>${meta.count ? from : 0}–${to}</strong> of <strong>${meta.count.toLocaleString()}</strong> results</p>`;
  wrap.style.display = "flex";
  wrap.querySelectorAll("[data-page]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (!btn.disabled) search(Number(btn.dataset.page));
    });
  });
}
 
function bindAbstractToggles() {
  document.querySelectorAll(".pabs").forEach((el) => {
    if (el.nextElementSibling?.classList.contains("pabs-tog")) {
      return;
    }
    const tog = document.createElement("button");
    tog.className = "pabs-tog";
    tog.type = "button";
    tog.textContent = "Show more";
    tog.addEventListener("click", () => {
      if (el.style.webkitLineClamp === "unset" || el.style.overflow === "visible") {
        el.style.webkitLineClamp = "3";
        el.style.overflow = "hidden";
        tog.textContent = "Show more";
      } else {
        el.style.webkitLineClamp = "unset";
        el.style.overflow = "visible";
        tog.textContent = "Show less";
      }
    });
    el.insertAdjacentElement("afterend", tog);
  });
}
 
async function search(page = 1) {
  const q = document.getElementById("srch-inp").value.trim();
  const papers = document.getElementById("papers");
  const none = document.getElementById("no-res");
  const sk = document.getElementById("sk-list");
  const pgn = document.getElementById("pgn");
  if (!q) {
    SB.toast("Enter a search query.");
    return;
  }
  currentPage = page;
  document.querySelector(".nr-title").textContent = "No papers found";
  document.querySelector(".nr-desc").innerHTML = "We couldn't find papers matching your search.<br>Try different keywords, broaden your filters, or check for typos.";
  papers.style.display = "none";
  none.style.display = "none";
  pgn.style.display = "none";
  sk.style.display = "flex";
  renderActiveFilters();
  try {
    const data = await SB.api(`/api/papers/search?${queryParams(page)}`);
    lastResults.clear();
    data.results.forEach((paper) => lastResults.set(paper.openAlexId, paper));
    sk.style.display = "none";
    document.getElementById("res-count").innerHTML = `<strong>${data.meta.count.toLocaleString()}</strong> papers found`;
    document.getElementById("res-qry").innerHTML = `Results for <em>&ldquo;${SB.escape(data.query)}&rdquo;</em>`;
    if (!data.results.length) {
      none.style.display = "block";
      papers.innerHTML = "";
      return;
    }
    papers.innerHTML = data.results.map((paper) => SB.paperCard(paper)).join("");
    papers.style.display = "flex";
    bindAbstractToggles();
    renderPagination(data.meta);
  } catch (error) {
    sk.style.display = "none";
    none.style.display = "block";
    document.querySelector(".nr-title").textContent = "Search failed";
    document.querySelector(".nr-desc").textContent = error.message;
    SB.toast(error.message);
  }
}
 
async function toggleSave(openAlexId, btn) {
  if (!SB.getToken()) {
    SB.openAuth();
    return;
  }
  const paper = lastResults.get(openAlexId);
  const already = btn.classList.contains("saved");
  try {
    if (already) {
      const library = await SB.api("/api/library/papers");
      const match = library.results.find((item) => item.openAlexId === openAlexId);
      if (!match) {
        return;
      }
      const ok = await SB.confirm("Remove this paper from your library?");
      if (!ok) {
        return;
      }
      await SB.api(`/api/library/papers/${match.id}`, { method: "DELETE" });
      btn.classList.remove("saved");
      SB.toast("Removed from library.");
      return;
    }
    await SB.api("/api/library/papers", {
      method: "POST",
      body: JSON.stringify(paper)
    });
    btn.classList.add("saved");
    SB.toast("Saved to library.");
  } catch (error) {
    if (error.status === 409) {
      btn.classList.add("saved");
      SB.toast("Already in your library.");
      return;
    }
    if (error.status === 401) {
      SB.openAuth();
      return;
    }
    SB.toast(error.message);
  }
}
 
document.getElementById("srch-clr").addEventListener("click", () => {
  document.getElementById("srch-inp").value = "";
  document.getElementById("srch-inp").focus();
});
// A new search also picks up any sidebar edits that weren't applied yet.
document.getElementById("srch-btn").addEventListener("click", applyFilters);
document.getElementById("srch-inp").addEventListener("keydown", (event) => {
  if (event.key === "Enter") applyFilters();
});
document.getElementById("f-apply").addEventListener("click", applyFilters);
document.getElementById("f-reset").addEventListener("click", () => {
  writeFilterControls(DEFAULT_FILTERS);
  applyFilters();
});
document.getElementById("sb-clr-all").addEventListener("click", () => {
  writeFilterControls(EMPTY_FILTERS);
  applyFilters();
});
document.getElementById("ry-btn").addEventListener("click", () => {
  document.getElementById("yr-from").value = "";
  document.getElementById("yr-to").value = "";
  updateApplyState();
});
document.getElementById("sort-sel").addEventListener("change", () => search(1));
FILTER_INPUTS.forEach((id) => {
  const el = document.getElementById(id);
  el.addEventListener("change", updateApplyState);
  el.addEventListener("input", updateApplyState);
  if (el.classList.contains("yr-inp")) {
    el.addEventListener("keydown", (event) => {
      if (event.key === "Enter") applyFilters();
    });
  }
});
document.getElementById("rst-btn").addEventListener("click", () => {
  document.getElementById("srch-inp").value = "";
  writeFilterControls(EMPTY_FILTERS);
  appliedFilters = readFilterControls();
  updateApplyState();
  renderActiveFilters();
  document.getElementById("papers").innerHTML = "";
  document.getElementById("pgn").style.display = "none";
  document.getElementById("no-res").style.display = "none";
  document.getElementById("res-count").textContent = "Search to find papers";
  document.getElementById("res-qry").textContent = "Results are loaded from OpenAlex through the ScholarBridge API.";
  document.getElementById("srch-inp").focus();
});
document.querySelectorAll(".chip[data-q]").forEach((chip) => {
  chip.addEventListener("click", () => {
    document.getElementById("srch-inp").value = chip.dataset.q;
    applyFilters();
  });
});
document.getElementById("papers").addEventListener("click", (event) => {
  const btn = event.target.closest("[data-save]");
  if (btn) {
    toggleSave(btn.dataset.save, btn);
  }
});
document.getElementById("vb-list").addEventListener("click", function () {
  this.classList.add("on");
  document.getElementById("vb-grid").classList.remove("on");
  document.getElementById("papers").classList.remove("grid");
});
document.getElementById("vb-grid").addEventListener("click", function () {
  this.classList.add("on");
  document.getElementById("vb-list").classList.remove("on");
  document.getElementById("papers").classList.add("grid");
});
 
// Feature 12: the Trends page links here with ?q=<topic> to list papers on that topic.
const linkedTopic = new URLSearchParams(window.location.search).get("q");
if (linkedTopic) {
  $("srch-inp").value = linkedTopic.slice(0, 200);
}

search(1);
