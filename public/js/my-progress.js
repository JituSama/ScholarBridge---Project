// Supervisor dashboard (student side): the student's milestones on My Proposals.
// The supervisor plans them; the student marks them in progress or done, with an optional note.
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (v) => SB.escape(v);
  const LABELS = { not_started: "Not started", in_progress: "In progress", done: "Done, waiting for confirmation", confirmed: "Confirmed" };
  const CLASSES = { not_started: "st-draft", in_progress: "st-submitted", done: "st-proposed", confirmed: "st-accepted" };

  function fmtDue(dateStr) {
    const [y, m, d] = dateStr.split("-").map(Number);
    return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }).format(new Date(Date.UTC(y, m - 1, d)));
  }

  function due(m) {
    if (!m.dueDate) return "";
    if (m.overdue) return `<span class="bdg st-rejected">Overdue · ${esc(fmtDue(m.dueDate))}</span>`;
    if (m.daysLeft != null && m.daysLeft <= 2 && !["done", "confirmed"].includes(m.status)) {
      return `<span class="bdg st-pending">Due ${m.daysLeft === 0 ? "today" : m.daysLeft === 1 ? "tomorrow" : `in ${m.daysLeft} days`}</span>`;
    }
    return `<span class="hint">Due ${esc(fmtDue(m.dueDate))}</span>`;
  }

  function actions(m) {
    if (m.status === "not_started") return '<button type="button" class="ghost-btn" data-to="in_progress">Start</button><button type="button" class="ghost-btn" data-to="done">Mark done</button>';
    if (m.status === "in_progress") return '<button type="button" class="ghost-btn" data-to="done">Mark done</button>';
    if (m.status === "done") return '<button type="button" class="np-link" data-to="in_progress">Undo</button>';
    return "";
  }

  function render(data) {
    const card = $("my-progress");
    card.hidden = false;
    const p = data.progress;
    $("mp-sub").textContent = data.supervisor
      ? data.results.length
        ? `Planned with ${data.supervisor.name}. Mark a step done and your supervisor confirms it.`
        : `${data.supervisor.name} has not added milestones yet.`
      : "Once a supervisor accepts you, they can plan your thesis milestones here.";
    $("mp-prog").innerHTML = p.total
      ? `<div class="db-prog"><div class="db-prog-bar"><span style="width:${Number(p.percent) || 0}%"></span></div><span class="db-prog-num">${Number(p.percent) || 0}%</span></div>
         <div class="hint">${p.confirmed} of ${p.total} confirmed</div>`
      : "";
    $("mp-list").innerHTML = data.results
      .map(
        (m) => `<div class="dd-ms-item${m.overdue ? " overdue" : ""}" data-ms="${esc(m.id)}">
          <div class="dd-ms-main">
            <div class="dd-ms-title">${esc(m.title)} <span class="bdg ${CLASSES[m.status]}">${esc(LABELS[m.status])}</span></div>
            <div class="dd-ms-meta">${due(m)}</div>
            ${m.note ? `<div class="hint">From your supervisor: ${esc(m.note)}</div>` : ""}
            ${m.studentNote ? `<div class="dd-ms-snote">Your note: “${esc(m.studentNote)}”</div>` : ""}
          </div>
          <div class="dd-ms-side mp-acts">${actions(m)}</div>
          <form class="mp-done" data-done-form hidden>
            <input type="text" maxlength="500" placeholder="Note for your supervisor (optional)" aria-label="Note for your supervisor" />
            <button type="submit" class="srch-btn dd-confirm">Send</button>
            <button type="button" class="np-link" data-cancel>Cancel</button>
          </form>
        </div>`
      )
      .join("");
    if (window.location.hash === "#my-progress") card.scrollIntoView({ behavior: "smooth" });
  }

  async function load() {
    const user = SB.getUser();
    if (!SB.getToken() || !user || user.role !== "user") {
      $("my-progress").hidden = true;
      return;
    }
    try {
      render(await SB.api("/api/milestones"));
    } catch (_error) {
      $("my-progress").hidden = true;
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    async function change(id, status, note = "") {
      try {
        await SB.api(`/api/milestones/${encodeURIComponent(id)}/status`, { method: "PATCH", body: JSON.stringify({ status, note }) });
        SB.toast(status === "done" ? "Marked done. Your supervisor has been notified." : "Milestone updated.");
        load();
      } catch (error) {
        SB.toast(error.message);
      }
    }
    $("mp-list").addEventListener("click", (event) => {
      const row = event.target.closest("[data-ms]");
      if (!row) return;
      const form = row.querySelector("[data-done-form]");
      if (event.target.closest("[data-cancel]")) {
        form.hidden = true;
        return;
      }
      const btn = event.target.closest("[data-to]");
      if (!btn) return;
      if (btn.dataset.to === "done") {
        // Ask for an optional note first, right in the row.
        form.hidden = false;
        form.querySelector("input").focus();
        return;
      }
      change(row.dataset.ms, btn.dataset.to);
    });
    $("mp-list").addEventListener("submit", (event) => {
      event.preventDefault();
      const row = event.target.closest("[data-ms]");
      change(row.dataset.ms, "done", event.target.querySelector("input").value);
    });
    load();
  });
  window.addEventListener("sb-auth-changed", load);
})();
