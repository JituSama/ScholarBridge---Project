// Feature 4: edit my research portfolio.
let portfolio = null;
let editing = null; // { section, id } for the entry modal; id is null when adding

const YEAR = { type: "number", min: 1900, max: 2100, placeholder: "e.g. 2024" };
const ENTRY_FIELDS = {
  publications: [
    { key: "title", label: "Title", max: 300, full: true, required: true },
    { key: "authors", label: "Authors", max: 300, full: true, placeholder: "e.g. A. Rahman, J. Biswas" },
    { key: "venue", label: "Journal or conference", max: 200 },
    { key: "year", label: "Year", ...YEAR },
    { key: "url", label: "Link or DOI", max: 500, full: true, placeholder: "https://... or 10.1234/abcd" }
  ],
  projects: [
    { key: "title", label: "Project title", max: 200, full: true, required: true },
    { key: "role", label: "Your role", max: 100, placeholder: "e.g. Lead developer" },
    { key: "url", label: "Link", max: 500, placeholder: "e.g. GitHub or demo link" },
    { key: "startYear", label: "Start year", ...YEAR },
    { key: "endYear", label: "End year (empty if ongoing)", ...YEAR },
    { key: "description", label: "Description", max: 2000, full: true, textarea: true }
  ],
  experience: [
    { key: "title", label: "Position", max: 120, required: true, placeholder: "e.g. Research Assistant" },
    { key: "organization", label: "Organization", max: 150, required: true, placeholder: "e.g. BRAC University" },
    { key: "startYear", label: "Start year", ...YEAR },
    { key: "endYear", label: "End year (empty if current)", ...YEAR },
    { key: "description", label: "What you did", max: 1500, full: true, textarea: true }
  ]
};

function show(id, visible) {
  document.getElementById(id).style.display = visible ? "block" : "none";
}

function render() {
  const p = portfolio;
  document.getElementById("a-headline").value = p.headline;
  document.getElementById("a-interests").value = p.researchInterests.join(", ");
  document.getElementById("a-skills").value = p.skills.join(", ");
  document.getElementById("a-bio").value = p.bio;
  document.getElementById("sup-note").hidden = p.role !== "supervisor";
  document.getElementById("pf-public").href = `/portfolio/${p.id}`;
  document.getElementById("pf-updated").textContent = p.updatedAt ? `Last updated ${SB.formatDate(p.updatedAt)}` : "Not filled in yet";
  document.getElementById("pf-sections").innerHTML = PF.allSectionsHtml(p, true);
}

async function loadPortfolio() {
  const editor = document.getElementById("pf-editor");
  show("pf-noacct", false);
  if (!SB.getToken()) {
    editor.hidden = true;
    show("pf-signin", true);
    SB.openAuth();
    return;
  }
  show("pf-signin", false);
  try {
    const data = await SB.api("/api/portfolios/me");
    portfolio = data.portfolio;
    render();
    editor.hidden = false;
  } catch (error) {
    editor.hidden = true;
    if (error.status === 401) {
      SB.clearSession();
      show("pf-signin", true);
      SB.openAuth();
    } else if (error.status === 403) {
      show("pf-noacct", true);
    } else {
      SB.toast(error.message);
    }
  }
}

document.getElementById("about-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const err = document.getElementById("about-error");
  const btn = document.getElementById("about-save");
  err.textContent = "";
  btn.disabled = true;
  try {
    const data = await SB.api("/api/portfolios/me", {
      method: "PUT",
      body: JSON.stringify({
        headline: document.getElementById("a-headline").value,
        researchInterests: document.getElementById("a-interests").value,
        skills: document.getElementById("a-skills").value,
        bio: document.getElementById("a-bio").value
      })
    });
    portfolio = data.portfolio;
    render();
    SB.toast("Portfolio saved.");
  } catch (error) {
    err.textContent = error.message;
  } finally {
    btn.disabled = false;
  }
});

function fieldHtml(f, value) {
  const attrs = `id="e-${f.key}" name="${f.key}"${f.max && f.type !== "number" ? ` maxlength="${f.max}"` : ""}${f.placeholder ? ` placeholder="${SB.escape(f.placeholder)}"` : ""}`;
  const input = f.textarea
    ? `<textarea ${attrs} rows="4">${SB.escape(value)}</textarea>`
    : `<input ${attrs} type="${f.type || "text"}"${f.min ? ` min="${f.min}" max="${f.max}" step="1"` : ""} value="${SB.escape(value)}" />`;
  return `<div class="fld${f.full ? " full" : ""}"><label for="e-${f.key}">${f.label}${f.required ? " *" : ""}</label>${input}</div>`;
}

function openEntry(section, id) {
  const entry = id ? portfolio[section].find((e) => e.id === id) : null;
  editing = { section, id };
  const word = PF.SECTIONS[section].singular;
  document.getElementById("entry-title").textContent = entry ? `Edit ${word}` : `Add ${word}`;
  document.getElementById("entry-fields").innerHTML = ENTRY_FIELDS[section]
    .map((f) => fieldHtml(f, entry && entry[f.key] != null ? String(entry[f.key]) : ""))
    .join("");
  document.getElementById("entry-error").textContent = "";
  document.getElementById("entry-overlay").classList.add("show");
  document.getElementById("e-title").focus();
}

function closeEntry() {
  document.getElementById("entry-overlay").classList.remove("show");
  editing = null;
}

document.getElementById("pf-sections").addEventListener("click", async (event) => {
  const add = event.target.closest("[data-add]");
  if (add) return openEntry(add.dataset.add);
  const edit = event.target.closest("[data-edit]");
  if (edit) return openEntry(edit.dataset.edit, edit.dataset.id);
  const del = event.target.closest("[data-delete]");
  if (!del) return;
  const section = del.dataset.delete;
  const entry = portfolio[section].find((e) => e.id === del.dataset.id);
  const ok = await SB.confirm(`Delete “${entry.title}” from your ${PF.SECTIONS[section].title.toLowerCase()}?`);
  if (!ok) return;
  try {
    const data = await SB.api(`/api/portfolios/me/${section}/${entry.id}`, { method: "DELETE" });
    portfolio = data.portfolio;
    render();
    SB.toast("Entry deleted.");
  } catch (error) {
    SB.toast(error.message);
  }
});

document.getElementById("entry-cancel").addEventListener("click", closeEntry);

document.getElementById("entry-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const { section, id } = editing;
  const body = {};
  ENTRY_FIELDS[section].forEach((f) => {
    body[f.key] = document.getElementById(`e-${f.key}`).value.trim();
  });
  const err = document.getElementById("entry-error");
  const missing = ENTRY_FIELDS[section].find((f) => f.required && !body[f.key]);
  if (missing) {
    err.textContent = `${missing.label} is required.`;
    return;
  }
  const btn = document.getElementById("entry-save");
  btn.disabled = true;
  err.textContent = "";
  try {
    const path = id ? `/api/portfolios/me/${section}/${id}` : `/api/portfolios/me/${section}`;
    const data = await SB.api(path, { method: id ? "PUT" : "POST", body: JSON.stringify(body) });
    portfolio = data.portfolio;
    render();
    closeEntry();
    SB.toast(id ? "Entry updated." : "Entry added.");
  } catch (error) {
    err.textContent = error.message;
  } finally {
    btn.disabled = false;
  }
});

window.addEventListener("sb-auth-changed", loadPortfolio);
loadPortfolio();
