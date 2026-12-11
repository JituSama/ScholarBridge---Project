let collections = [];
let activeCollectionId = "";
let collectionModalMode = "create";

function requireAuth() {
  if (SB.getToken()) {
    return true;
  }
  document.getElementById("lib-sub").textContent = "Sign in to load your library.";
  document.getElementById("no-res").style.display = "block";
  SB.openAuth();
  return false;
}

function renderCollections() {
  const list = document.getElementById("col-list");
  list.innerHTML = collections
    .map(
      (col) => `<button class="col-item${col.id === activeCollectionId ? " on" : ""}" type="button" data-id="${col.id}">
        <span>${SB.escape(col.name)}${col.isDefault ? " (default)" : ""}</span>
        <span class="cnt">${col.count}</span>
      </button>`
    )
    .join("");
  document.getElementById("col-all").classList.toggle("on", !activeCollectionId);
  list.querySelectorAll("[data-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeCollectionId = btn.dataset.id;
      loadLibrary();
    });
  });
}

async function loadLibrary() {
  if (!requireAuth()) {
    return;
  }
  const sk = document.getElementById("sk-list");
  const papersEl = document.getElementById("papers");
  const none = document.getElementById("no-res");
  sk.style.display = "flex";
  papersEl.style.display = "none";
  none.style.display = "none";
  try {
    const colData = await SB.api("/api/library/collections");
    collections = colData.collections;
    document.getElementById("col-all-count").textContent = colData.total;
    renderCollections();
    const query = activeCollectionId ? `?collectionId=${encodeURIComponent(activeCollectionId)}` : "";
    const data = await SB.api(`/api/library/papers${query}`);
    sk.style.display = "none";
    document.getElementById("lib-count").innerHTML = `<strong>${data.results.length}</strong> saved papers`;
    document.getElementById("lib-sub").textContent = activeCollectionId
      ? collections.find((col) => col.id === activeCollectionId)?.name || "Collection"
      : "All collections";
    if (!data.results.length) {
      none.style.display = "block";
      papersEl.innerHTML = "";
      return;
    }
    const options = collections
      .map((col) => `<option value="${col.id}">${SB.escape(col.name)}</option>`)
      .join("");
    papersEl.innerHTML = data.results
      .map((item) => {
        const extra = `<select class="move-sel" data-move="${item.id}" aria-label="Move to collection">${options.replace(
          `value="${item.collectionId}"`,
          `value="${item.collectionId}" selected`
        )}</select>
        <button class="danger-btn" type="button" data-remove="${item.id}">Remove</button>`;
        return SB.paperCard({ ...item.paper, saved: true }, { hideSave: true, extraFooter: extra });
      })
      .join("");
    papersEl.style.display = "flex";
  } catch (error) {
    sk.style.display = "none";
    if (error.status === 401) {
      SB.clearSession();
      requireAuth();
      return;
    }
    SB.toast(error.message);
  }
}

document.getElementById("col-all").addEventListener("click", () => {
  activeCollectionId = "";
  loadLibrary();
});

document.getElementById("col-new").addEventListener("click", () => {
  if (!requireAuth()) return;
  collectionModalMode = "create";
  document.getElementById("col-modal-title").textContent = "New collection";
  document.getElementById("col-name").value = "";
  document.getElementById("col-error").textContent = "";
  document.getElementById("col-overlay").classList.add("show");
});

document.getElementById("col-rename").addEventListener("click", () => {
  if (!requireAuth()) return;
  if (!activeCollectionId) {
    SB.toast("Select a collection to rename.");
    return;
  }
  collectionModalMode = "rename";
  const current = collections.find((col) => col.id === activeCollectionId);
  document.getElementById("col-modal-title").textContent = "Rename collection";
  document.getElementById("col-name").value = current?.name || "";
  document.getElementById("col-error").textContent = "";
  document.getElementById("col-overlay").classList.add("show");
});

document.getElementById("col-cancel").addEventListener("click", () => {
  document.getElementById("col-overlay").classList.remove("show");
});

document.getElementById("col-save").addEventListener("click", async () => {
  const name = document.getElementById("col-name").value.trim();
  const err = document.getElementById("col-error");
  try {
    if (collectionModalMode === "create") {
      await SB.api("/api/library/collections", { method: "POST", body: JSON.stringify({ name }) });
    } else {
      await SB.api(`/api/library/collections/${activeCollectionId}`, {
        method: "PATCH",
        body: JSON.stringify({ name })
      });
    }
    document.getElementById("col-overlay").classList.remove("show");
    loadLibrary();
  } catch (error) {
    err.textContent = error.message;
  }
});

document.getElementById("col-delete").addEventListener("click", async () => {
  if (!requireAuth()) return;
  if (!activeCollectionId) {
    SB.toast("Select a collection to delete.");
    return;
  }
  const current = collections.find((col) => col.id === activeCollectionId);
  if (current?.isDefault) {
    SB.toast("The default collection cannot be deleted.");
    return;
  }
  const ok = await SB.confirm(`Delete “${current?.name}”? Papers will move to Saved Papers.`);
  if (!ok) return;
  await SB.api(`/api/library/collections/${activeCollectionId}`, { method: "DELETE" });
  activeCollectionId = "";
  loadLibrary();
});

document.getElementById("papers").addEventListener("change", async (event) => {
  const sel = event.target.closest("[data-move]");
  if (!sel) return;
  try {
    await SB.api(`/api/library/papers/${sel.dataset.move}`, {
      method: "PATCH",
      body: JSON.stringify({ collectionId: sel.value })
    });
    SB.toast("Moved.");
    loadLibrary();
  } catch (error) {
    SB.toast(error.message);
  }
});

document.getElementById("papers").addEventListener("click", async (event) => {
  const btn = event.target.closest("[data-remove]");
  if (!btn) return;
  const ok = await SB.confirm("Remove this paper from your library?");
  if (!ok) return;
  try {
    await SB.api(`/api/library/papers/${btn.dataset.remove}`, { method: "DELETE" });
    loadLibrary();
  } catch (error) {
    SB.toast(error.message);
  }
});

window.addEventListener("sb-auth-changed", loadLibrary);
loadLibrary();
