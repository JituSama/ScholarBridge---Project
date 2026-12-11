// Paper annotation and notes (feature 6) on the library page.
// Opens a panel for one saved paper (notes + reading status), or for all notes with a tag filter.
const NOTE_TAGS = { methodology: "Methodology", findings: "Findings", limitation: "Limitation", future_work: "Future Work" };

const notesState = {
  savedPaperId: "", // "" means the "My notes" view across all papers
  editingId: "",
  selectedTags: [],
  filterTag: "",
  notes: []
};

const $n = (id) => document.getElementById(id);

function renderTagPicker() {
  $n("note-tags").innerHTML = Object.entries(NOTE_TAGS)
    .map(
      ([key, label]) =>
        `<button class="chip${notesState.selectedTags.includes(key) ? " on" : ""}" type="button" data-tag="${key}" aria-pressed="${notesState.selectedTags.includes(key)}">${label}</button>`
    )
    .join("");
}

function renderFilter() {
  const el = $n("notes-filter");
  el.hidden = Boolean(notesState.savedPaperId);
  el.innerHTML = [["", "All tags"], ...Object.entries(NOTE_TAGS)]
    .map(
      ([key, label]) =>
        `<button class="chip${notesState.filterTag === key ? " on" : ""}" type="button" data-filter="${key}">${label}</button>`
    )
    .join("");
}

function noteHtml(note) {
  const tags = note.tags.map((tag) => `<span class="bdg tag-${tag}">${NOTE_TAGS[tag] || tag}</span>`).join("");
  const ref = [note.page ? `Page ${SB.escape(note.page)}` : "", new Date(note.updatedAt || note.createdAt).toLocaleDateString()]
    .filter(Boolean)
    .join(" · ");
  const paper =
    !notesState.savedPaperId && note.paper
      ? `<div class="pf-sub"><button class="link-btn" type="button" data-open="${note.savedPaperId}" data-title="${SB.escape(note.paper.title)}">${SB.escape(note.paper.title)}</button></div>`
      : "";
  const actions = notesState.savedPaperId
    ? `<div class="pf-acts">
        <button class="ghost-btn" type="button" data-edit="${note.id}">Edit</button>
        <button class="danger-btn" type="button" data-del="${note.id}">Delete</button>
      </div>`
    : "";
  return `<div class="pf-entry note-item">
    ${paper}
    ${tags ? `<div class="pf-tags">${tags}</div>` : ""}
    <p class="pf-desc">${SB.escape(note.text)}</p>
    ${note.passage ? `<blockquote class="note-passage">${SB.escape(note.passage)}</blockquote>` : ""}
    <div class="pf-sub">${ref}</div>
    ${actions}
  </div>`;
}

function renderNotes() {
  const list = $n("notes-list");
  if (!notesState.notes.length) {
    list.innerHTML = `<p class="pf-empty">${
      notesState.savedPaperId ? "No notes on this paper yet. Add your first one below." : "No notes found. Open a paper's Notes to add one."
    }</p>`;
    return;
  }
  list.innerHTML = notesState.notes.map(noteHtml).join("");
}

function resetForm() {
  notesState.editingId = "";
  notesState.selectedTags = [];
  $n("note-text").value = "";
  $n("note-page").value = "";
  $n("note-passage").value = "";
  $n("note-error").textContent = "";
  $n("note-form-title").textContent = "Add a note";
  $n("note-save").textContent = "Add note";
  $n("note-cancel").hidden = true;
  renderTagPicker();
}

async function loadNotes() {
  try {
    if (notesState.savedPaperId) {
      const data = await SB.api(`/api/library/papers/${notesState.savedPaperId}/notes`);
      notesState.notes = data.results;
      $n("notes-status").value = data.readingStatus;
    } else {
      const query = notesState.filterTag ? `?tag=${encodeURIComponent(notesState.filterTag)}` : "";
      const data = await SB.api(`/api/library/notes${query}`);
      notesState.notes = data.results;
    }
    renderNotes();
  } catch (error) {
    $n("notes-list").innerHTML = `<p class="err-txt">${SB.escape(error.message)}</p>`;
  }
}

function openNotes(savedPaperId, title) {
  notesState.savedPaperId = savedPaperId || "";
  notesState.filterTag = "";
  notesState.notes = [];
  $n("notes-title").textContent = savedPaperId ? "Notes" : "My notes";
  $n("notes-paper").textContent = savedPaperId ? title || "" : "Every note you have written, newest first. Filter by tag to collect, for example, all limitations.";
  $n("notes-status-row").hidden = !savedPaperId;
  $n("note-form").hidden = !savedPaperId;
  $n("notes-list").innerHTML = '<p class="pf-empty">Loading…</p>';
  resetForm();
  renderFilter();
  $n("notes-overlay").classList.add("show");
  loadNotes();
}

function closeNotes() {
  $n("notes-overlay").classList.remove("show");
  // Refresh counts and statuses on the cards.
  if (typeof loadLibrary === "function") loadLibrary();
}

$n("papers").addEventListener("click", (event) => {
  const btn = event.target.closest("[data-notes]");
  if (!btn) return;
  openNotes(btn.dataset.notes, btn.dataset.title);
});

$n("all-notes-btn").addEventListener("click", () => {
  if (!SB.getToken()) {
    SB.openAuth();
    return;
  }
  openNotes("", "");
});

$n("notes-close").addEventListener("click", closeNotes);
$n("notes-overlay").addEventListener("click", (event) => {
  if (event.target === $n("notes-overlay")) closeNotes();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && $n("notes-overlay").classList.contains("show")) closeNotes();
});

$n("note-tags").addEventListener("click", (event) => {
  const chip = event.target.closest("[data-tag]");
  if (!chip) return;
  const tag = chip.dataset.tag;
  notesState.selectedTags = notesState.selectedTags.includes(tag)
    ? notesState.selectedTags.filter((t) => t !== tag)
    : [...notesState.selectedTags, tag];
  renderTagPicker();
});

$n("notes-filter").addEventListener("click", (event) => {
  const chip = event.target.closest("[data-filter]");
  if (!chip) return;
  notesState.filterTag = chip.dataset.filter;
  renderFilter();
  loadNotes();
});

$n("notes-status").addEventListener("change", async () => {
  try {
    await SB.api(`/api/library/papers/${notesState.savedPaperId}/reading-status`, {
      method: "PATCH",
      body: JSON.stringify({ readingStatus: $n("notes-status").value })
    });
    SB.toast("Reading status updated.");
  } catch (error) {
    SB.toast(error.message);
  }
});

$n("notes-list").addEventListener("click", async (event) => {
  const open = event.target.closest("[data-open]");
  if (open) {
    openNotes(open.dataset.open, open.dataset.title);
    return;
  }
  const edit = event.target.closest("[data-edit]");
  if (edit) {
    const note = notesState.notes.find((n) => String(n.id) === edit.dataset.edit);
    if (!note) return;
    notesState.editingId = String(note.id);
    notesState.selectedTags = [...note.tags];
    $n("note-text").value = note.text;
    $n("note-page").value = note.page || "";
    $n("note-passage").value = note.passage || "";
    $n("note-form-title").textContent = "Edit note";
    $n("note-save").textContent = "Save changes";
    $n("note-cancel").hidden = false;
    renderTagPicker();
    $n("note-text").focus();
    return;
  }
  const del = event.target.closest("[data-del]");
  if (del) {
    const ok = await SB.confirm("Delete this note?");
    if (!ok) return;
    try {
      await SB.api(`/api/library/notes/${del.dataset.del}`, { method: "DELETE" });
      if (notesState.editingId === del.dataset.del) resetForm();
      loadNotes();
    } catch (error) {
      SB.toast(error.message);
    }
  }
});

$n("note-cancel").addEventListener("click", resetForm);

$n("note-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const body = {
    text: $n("note-text").value,
    tags: notesState.selectedTags,
    page: $n("note-page").value,
    passage: $n("note-passage").value
  };
  if (!body.text.trim()) {
    $n("note-error").textContent = "Write the note before saving it.";
    return;
  }
  const save = $n("note-save");
  save.disabled = true;
  try {
    if (notesState.editingId) {
      await SB.api(`/api/library/notes/${notesState.editingId}`, { method: "PATCH", body: JSON.stringify(body) });
      SB.toast("Note updated.");
    } else {
      await SB.api(`/api/library/papers/${notesState.savedPaperId}/notes`, { method: "POST", body: JSON.stringify(body) });
      SB.toast("Note added.");
    }
    resetForm();
    loadNotes();
  } catch (error) {
    $n("note-error").textContent = error.message;
  } finally {
    save.disabled = false;
  }
});
