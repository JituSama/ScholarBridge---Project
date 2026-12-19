// Notification center: the full inbox page with filters, paging and email alert settings.
const state = { category: "", unread: false, page: 1, pages: 1, categories: {} };
const $ = (id) => document.getElementById(id);

function renderCategories(data) {
  state.categories = data.categories || state.categories;
  const counts = data.unreadByCategory || {};
  const rows = [["", "All categories", data.unread || 0], ...Object.entries(state.categories).map(([key, label]) => [key, label, counts[key] || 0])];
  $("nf-cats").innerHTML = rows
    .map(
      ([key, label, count]) =>
        `<button type="button" class="col-item${state.category === key ? " on" : ""}" data-cat="${SB.escape(key)}"><span>${SB.escape(label)}</span>${count ? `<span class="cnt">${count}</span>` : ""}</button>`
    )
    .join("");
  $("nf-unread-total").textContent = data.unread || 0;
  SB.setBellCount(data.unread || 0);
}

async function load() {
  const params = new URLSearchParams({ page: String(state.page) });
  if (state.category) params.set("category", state.category);
  if (state.unread) params.set("unread", "1");
  try {
    const data = await SB.api(`/api/notifications?${params}`);
    if (data.results.length === 0 && state.page > 1) {
      state.page -= 1;
      return load();
    }
    state.pages = data.pages;
    renderCategories(data);
    $("nf-list").innerHTML = data.results.map((n) => SB.notifItem(n, { actions: true })).join("");
    $("nf-empty").hidden = data.results.length > 0;
    $("nf-empty-text").textContent = state.unread ? "No unread notifications. You're all caught up." : "No notifications here yet.";
    $("nf-pager").hidden = data.pages <= 1;
    $("nf-page").textContent = `Page ${data.page} of ${data.pages}`;
    $("nf-prev").disabled = data.page <= 1;
    $("nf-next").disabled = data.page >= data.pages;
  } catch (error) {
    $("nf-list").innerHTML = `<p class="err-txt">${SB.escape(error.message)}</p>`;
  }
}

function renderPrefs(prefs) {
  $("nf-email").checked = prefs.email;
  $("nf-catboxes").innerHTML = Object.entries(prefs.categoryLabels)
    .map(
      ([key, label]) =>
        `<label class="nf-check"><input type="checkbox" data-pref="${SB.escape(key)}" ${prefs.categories[key] ? "checked" : ""} /> ${SB.escape(label)}</label>`
    )
    .join("");
  $("nf-catboxes").disabled = !prefs.email;
  $("nf-email-hint").textContent = prefs.emailConfigured
    ? `Emails go to ${prefs.address}. Only you see them.`
    : "Email is not set up on this server yet, so only in-app notifications are sent. Your choice is still saved.";
}

async function loadPrefs() {
  try {
    renderPrefs(await SB.api("/api/notifications/preferences"));
  } catch (error) {
    $("nf-email-hint").textContent = error.message;
  }
}

async function savePrefs(event) {
  event.preventDefault();
  const categories = {};
  document.querySelectorAll("[data-pref]").forEach((box) => {
    categories[box.dataset.pref] = box.checked;
  });
  try {
    const prefs = await SB.api("/api/notifications/preferences", {
      method: "PUT",
      body: JSON.stringify({ email: $("nf-email").checked, categories })
    });
    renderPrefs(prefs);
    SB.toast(prefs.email ? "Email alerts are on." : "Email alerts are off.");
  } catch (error) {
    SB.toast(error.message);
  }
}

function start() {
  const signedIn = Boolean(SB.getToken());
  $("nf-signin").hidden = signedIn;
  $("nf-layout").hidden = !signedIn;
  if (!signedIn) return;
  load();
  loadPrefs();
}

document.addEventListener("DOMContentLoaded", () => {
  $("nf-cats").addEventListener("click", (event) => {
    const btn = event.target.closest("[data-cat]");
    if (!btn) return;
    state.category = btn.dataset.cat;
    state.page = 1;
    load();
  });
  document.querySelectorAll("[data-unread]").forEach((btn) =>
    btn.addEventListener("click", () => {
      state.unread = btn.dataset.unread === "1";
      state.page = 1;
      document.querySelectorAll("[data-unread]").forEach((b) => b.classList.toggle("on", b === btn));
      load();
    })
  );
  $("nf-list").addEventListener("click", async (event) => {
    const open = event.target.closest("[data-open]");
    if (open) {
      event.preventDefault();
      SB.openNotification(open.dataset.open, open.getAttribute("href"));
      return;
    }
    const toggle = event.target.closest("[data-toggle-read]");
    const del = event.target.closest("[data-delete]");
    try {
      if (toggle) {
        const read = toggle.textContent.trim() === "Mark read";
        await SB.api(`/api/notifications/${encodeURIComponent(toggle.dataset.toggleRead)}/read`, { method: "PATCH", body: JSON.stringify({ read }) });
        load();
      } else if (del) {
        await SB.api(`/api/notifications/${encodeURIComponent(del.dataset.delete)}`, { method: "DELETE" });
        SB.toast("Notification deleted.");
        load();
      }
    } catch (error) {
      SB.toast(error.message);
    }
  });
  $("nf-readall").addEventListener("click", async () => {
    try {
      const body = state.category ? { category: state.category } : {};
      const result = await SB.api("/api/notifications/read-all", { method: "POST", body: JSON.stringify(body) });
      SB.toast(result.updated ? `Marked ${result.updated} as read.` : "Nothing unread.");
      load();
    } catch (error) {
      SB.toast(error.message);
    }
  });
  $("nf-prev").addEventListener("click", () => {
    state.page = Math.max(1, state.page - 1);
    load();
  });
  $("nf-next").addEventListener("click", () => {
    state.page = Math.min(state.pages, state.page + 1);
    load();
  });
  $("nf-email").addEventListener("change", () => {
    $("nf-catboxes").disabled = !$("nf-email").checked;
  });
  $("nf-prefs").addEventListener("submit", savePrefs);
  start();
});
window.addEventListener("sb-auth-changed", start);
window.addEventListener("sb-notifications-changed", () => SB.getToken() && load());
