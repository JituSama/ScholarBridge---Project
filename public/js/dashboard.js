// Supervisor dashboard: students table, attention strip, this week's meetings and the student panel.
const TZ = "Asia/Dhaka";
const $ = (id) => document.getElementById(id);
const esc = (v) => SB.escape(v);
const state = { data: null, q: "", status: "", sort: "name", attentionOnly: false, open: null, detail: null };

function fmtWhen(iso) {
  const d = new Date(iso);
  const day = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "short", day: "numeric", month: "short" }).format(d);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
  return `${day}, ${time}`;
}

function fmtDue(dateStr) {
  if (!dateStr) return "";
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }).format(new Date(Date.UTC(y, m - 1, d)));
}

function dueBadge(ms) {
  if (!ms || !ms.dueDate) return "";
  if (ms.overdue) return `<span class="bdg st-rejected">Overdue · ${esc(fmtDue(ms.dueDate))}</span>`;
  if (ms.daysLeft != null && ms.daysLeft <= 2 && !["done", "confirmed"].includes(ms.status)) {
    return `<span class="bdg st-pending">Due ${ms.daysLeft === 0 ? "today" : ms.daysLeft === 1 ? "tomorrow" : `in ${ms.daysLeft} days`}</span>`;
  }
  return `<span class="hint">Due ${esc(fmtDue(ms.dueDate))}</span>`;
}

function progressBar(p) {
  if (!p || !p.total) return '<span class="hint">No milestones yet</span>';
  return `<div class="db-prog" title="${p.confirmed} confirmed, ${p.done} waiting for you, ${p.total} total">
    <div class="db-prog-bar"><span style="width:${Number(p.percent) || 0}%"></span></div>
    <span class="db-prog-num">${Number(p.percent) || 0}%</span>
  </div><div class="hint">${p.confirmed} of ${p.total} confirmed${p.done ? ` · ${p.done} to confirm` : ""}</div>`;
}

const MEETING_LABELS = { pending: "Pending", confirmed: "Confirmed", reschedule_proposed: "New time proposed", completed: "Completed", declined: "Declined", cancelled: "Cancelled", expired: "Expired" };
const MEETING_CLASS = { pending: "st-pending", confirmed: "st-accepted", reschedule_proposed: "st-proposed", completed: "st-accepted", declined: "st-rejected", cancelled: "st-rejected", expired: "st-withdrawn" };

function meetingLine(m, { withName = false } = {}) {
  const join = m.meetLink && m.status === "confirmed" ? `<a class="np-link" href="${esc(m.meetLink)}" target="_blank" rel="noopener">Join Google Meet</a>` : "";
  return `<div class="db-meet">
    <div class="db-meet-when">${esc(fmtWhen(m.startAt))}</div>
    <div class="db-meet-what">${withName && m.student && m.student.name ? `<strong>${esc(m.student.name)}</strong> · ` : ""}${esc(m.topic)}</div>
    <div class="db-meet-meta"><span class="bdg ${MEETING_CLASS[m.displayStatus] || "st-draft"}">${esc(MEETING_LABELS[m.displayStatus] || m.displayStatus)}</span>
      <span class="hint">${m.mode === "in_person" ? `In person${m.location ? ` · ${esc(m.location)}` : ""}` : "Online"}</span>${m.waitingForYou ? '<span class="bdg st-submitted">Waiting for you</span>' : ""}${join}</div>
  </div>`;
}

// ---------- attention strip ----------

function renderAttention(a) {
  const tiles = [
    ["proposalsToReview", "Proposals to review", "/proposals", "proposals"],
    ["meetingsToAnswer", "Meetings to answer", "/meetings", "meetings"],
    ["supervisionRequests", "New supervision requests", "/supervision", "supervision"],
    ["milestonesToConfirm", "Milestones to confirm", "#attention", "milestones"],
    ["overdueMilestones", "Overdue milestones", "#attention", "overdue"]
  ];
  $("db-attn").innerHTML = tiles
    .map(
      ([key, label, href, kind]) =>
        `<a class="db-tile${a[key] ? " hot" : ""} db-tile-${kind}" href="${href}" data-attn="${href === "#attention" ? "1" : ""}">
          <span class="db-tile-num">${Number(a[key]) || 0}</span><span class="db-tile-lbl">${esc(label)}</span></a>`
    )
    .join("");
}

// ---------- students table ----------

function sortedStudents() {
  const list = state.data.students.filter((s) => {
    if (state.q && !s.name.toLowerCase().includes(state.q)) return false;
    if (state.status && s.proposal.status !== state.status) return false;
    if (state.attentionOnly && !s.needsAttention) return false;
    return true;
  });
  const far = 8.64e15;
  const by = {
    name: (a, b) => a.name.localeCompare(b.name),
    progress: (a, b) => (a.progress.percent ?? -1) - (b.progress.percent ?? -1) || a.name.localeCompare(b.name),
    meeting: (a, b) => (a.nextMeeting ? new Date(a.nextMeeting.startAt).getTime() : far) - (b.nextMeeting ? new Date(b.nextMeeting.startAt).getTime() : far),
    activity: (a, b) => (b.lastActivity ? new Date(b.lastActivity).getTime() : 0) - (a.lastActivity ? new Date(a.lastActivity).getTime() : 0)
  };
  return list.sort(by[state.sort] || by.name);
}

function renderStudents() {
  const all = state.data.students;
  const list = sortedStudents();
  $("db-count").textContent = all.length;
  $("db-rows").innerHTML = list
    .map((s) => {
      const flags = [
        s.waiting.proposal ? '<span class="bdg st-submitted">Proposal to review</span>' : "",
        s.waiting.meetings ? `<span class="bdg st-pending">${s.waiting.meetings} meeting${s.waiting.meetings > 1 ? "s" : ""} to answer</span>` : "",
        s.waiting.milestones ? `<span class="bdg st-proposed">${s.waiting.milestones} to confirm</span>` : ""
      ].join("");
      const next = s.nextMilestone;
      return `<tr class="db-row${s.needsAttention ? " attn" : ""}" data-student="${esc(s.id)}" tabindex="0">
        <td><div class="db-name"><a href="/portfolio/${esc(s.id)}" class="db-port" title="Open portfolio">${esc(s.name)}</a></div>
          <div class="hint">${esc(s.researchArea)}</div><div class="db-flags">${flags}</div></td>
        <td><span class="bdg st-${esc(s.proposal.status === "none" ? "withdrawn" : s.proposal.status)}">${esc(s.proposal.statusLabel)}</span>
          ${s.proposal.title ? `<div class="db-ptitle">${esc(s.proposal.title)}</div>` : ""}</td>
        <td>${s.nextMeeting ? `${esc(fmtWhen(s.nextMeeting.startAt))}<div class="hint">${s.nextMeeting.mode === "in_person" ? "In person" : "Online"} · ${esc(MEETING_LABELS[s.nextMeeting.displayStatus] || "")}</div>` : '<span class="hint">None booked</span>'}
          <div class="hint">${s.completedMeetings} held</div></td>
        <td class="db-prog-cell">${progressBar(s.progress)}</td>
        <td>${next ? `${esc(next.title)}<div>${dueBadge(next)}</div>` : s.progress.total ? '<span class="bdg st-accepted">All done</span>' : '<span class="hint">—</span>'}
          ${s.overdueMilestones > 1 ? `<div class="hint db-overdue">${s.overdueMilestones} overdue</div>` : ""}</td>
        <td>${s.lastActivity ? esc(SB.timeAgo(s.lastActivity)) : '<span class="hint">—</span>'}</td>
      </tr>`;
    })
    .join("");
  $("db-empty").hidden = list.length > 0;
  $("db-empty-text").textContent = all.length
    ? "No students match these filters."
    : "You are not supervising anyone yet. Accept a supervision request and the student shows up here.";
}

function renderWeek() {
  const list = state.data.thisWeek;
  $("db-week-list").innerHTML = list.length ? list.map((m) => meetingLine(m, { withName: true })).join("") : '<p class="hint">No meetings in the next 7 days.</p>';
}

function renderCapacity(c) {
  if (!c.maxStudents) return;
  $("db-cap").hidden = false;
  const full = c.students >= c.maxStudents;
  $("db-cap").innerHTML = `<span class="db-cap-num">${c.students} of ${c.maxStudents}</span><span class="db-cap-lbl">students${full ? " · full" : c.acceptingStudents === false ? " · not accepting" : ""}</span>
    <a class="np-link" href="/supervisor-profile">Change</a>`;
}

async function load() {
  try {
    state.data = await SB.api("/api/dashboard");
    const select = $("db-status");
    if (!select.options.length) {
      select.innerHTML = `<option value="">All proposal statuses</option>${Object.entries(state.data.proposalStatuses)
        .map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`)
        .join("")}`;
    }
    renderAttention(state.data.attention);
    renderCapacity(state.data.capacity);
    renderStudents();
    renderWeek();
    if (state.open) loadDetail(state.open, { keepForm: true });
  } catch (error) {
    $("db-rows").innerHTML = "";
    $("db-empty").hidden = false;
    $("db-empty-text").textContent = error.message;
  }
}

// ---------- student panel ----------

function msRow(m, i, total) {
  const statuses = state.detail.statuses || {};
  return `<div class="dd-ms-item st-row-${esc(m.status)}${m.overdue ? " overdue" : ""}" data-ms="${esc(m.id)}">
    <div class="dd-ms-order">
      <button type="button" class="dd-mini" data-move="-1" ${i === 0 ? "disabled" : ""} aria-label="Move up">▲</button>
      <button type="button" class="dd-mini" data-move="1" ${i === total - 1 ? "disabled" : ""} aria-label="Move down">▼</button>
    </div>
    <div class="dd-ms-main">
      <div class="dd-ms-title">${esc(m.title)}</div>
      <div class="dd-ms-meta">${dueBadge(m)}</div>
      ${m.note ? `<div class="hint">${esc(m.note)}</div>` : ""}
      ${m.studentNote ? `<div class="dd-ms-snote">Student: “${esc(m.studentNote)}”</div>` : ""}
    </div>
    <div class="dd-ms-side">
      <select data-status aria-label="Status of ${esc(m.title)}">${Object.entries(statuses)
        .map(([k, v]) => `<option value="${esc(k)}" ${k === m.status ? "selected" : ""}>${esc(k === "done" ? "Done (to confirm)" : v)}</option>`)
        .join("")}</select>
      ${m.status === "done" ? '<button type="button" class="srch-btn dd-confirm" data-confirm>Confirm</button>' : ""}
      <div class="dd-ms-tools"><button type="button" class="np-link" data-edit>Edit</button><button type="button" class="np-link np-danger" data-del>Delete</button></div>
    </div>
  </div>`;
}

function renderDetail() {
  const d = state.detail;
  $("dd-name").textContent = d.student.name;
  $("dd-sub").textContent = `${d.student.researchArea} · supervised since ${SB.formatDate(d.student.supervisedSince)}`;
  const p = d.progress;
  $("dd-prog").innerHTML = p.total ? `${progressBar(p)}` : "";
  $("dd-ms").innerHTML = d.milestones.length
    ? d.milestones.map((m, i) => msRow(m, i, d.milestones.length)).join("")
    : '<p class="hint">No milestones yet. Add your own or the standard thesis steps.</p>';
  $("dd-props").innerHTML = d.proposals.length
    ? d.proposals
        .map(
          (pr) => `<div class="dd-prop"><div><strong>${esc(pr.title)}</strong> <span class="bdg st-${esc(pr.status)}">${esc(pr.statusLabel)}</span></div>
          ${pr.feedback ? `<div class="hint">Your feedback: ${esc(pr.feedback)}</div>` : ""}
          <ul class="dd-hist">${pr.history
            .slice()
            .reverse()
            .map((h) => `<li>${esc(SB.formatDate(h.at))} · ${esc(h.statusLabel)}${h.by ? ` by ${esc(h.by)}` : ""}${h.note ? ` · “${esc(h.note)}”` : ""}</li>`)
            .join("")}</ul></div>`
        )
        .join("")
    : `<p class="hint">${d.hasDraft ? "The student is writing a draft. You'll see it once it is submitted." : "No proposal submitted yet."}</p>`;
  $("dd-meets").innerHTML = d.meetings.length ? d.meetings.slice(0, 10).map((m) => meetingLine(m)).join("") : '<p class="hint">No meetings yet.</p>';
}

function resetForm() {
  $("ms-id").value = "";
  $("ms-title").value = "";
  $("ms-due").value = "";
  $("ms-note").value = "";
  $("ms-error").textContent = "";
  $("ms-save").textContent = "Add milestone";
  $("ms-cancel").hidden = true;
}

async function loadDetail(studentId, { keepForm = false } = {}) {
  try {
    const [detail, list] = await Promise.all([
      SB.api(`/api/dashboard/students/${encodeURIComponent(studentId)}`),
      SB.api(`/api/milestones?student=${encodeURIComponent(studentId)}`)
    ]);
    state.detail = { ...detail, statuses: list.statuses };
    state.open = studentId;
    if (!keepForm) resetForm();
    renderDetail();
  } catch (error) {
    SB.toast(error.message);
    closeDrawer();
  }
}

function openDrawer(studentId) {
  $("db-drawer").classList.add("open");
  $("db-drawer").setAttribute("aria-hidden", "false");
  $("db-drawer-bg").hidden = false;
  history.replaceState(null, "", `/dashboard?student=${encodeURIComponent(studentId)}`);
  loadDetail(studentId);
}

function closeDrawer() {
  $("db-drawer").classList.remove("open");
  $("db-drawer").setAttribute("aria-hidden", "true");
  $("db-drawer-bg").hidden = true;
  state.open = null;
  history.replaceState(null, "", "/dashboard");
}

async function afterChange(message) {
  if (message) SB.toast(message);
  await load();
}

async function saveMilestone(event) {
  event.preventDefault();
  const id = $("ms-id").value;
  const body = { title: $("ms-title").value, dueDate: $("ms-due").value, note: $("ms-note").value };
  try {
    if (id) {
      await SB.api(`/api/milestones/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(body) });
    } else {
      await SB.api("/api/milestones", { method: "POST", body: JSON.stringify({ ...body, student: state.open }) });
    }
    resetForm();
    afterChange(id ? "Milestone saved." : "Milestone added. The student has been notified.");
  } catch (error) {
    $("ms-error").textContent = error.message;
  }
}

async function onMilestoneClick(event) {
  const row = event.target.closest("[data-ms]");
  if (!row) return;
  const id = row.dataset.ms;
  const ms = state.detail.milestones.find((m) => m.id === id);
  try {
    if (event.target.closest("[data-move]")) {
      const ids = state.detail.milestones.map((m) => m.id);
      const i = ids.indexOf(id);
      const j = i + Number(event.target.closest("[data-move]").dataset.move);
      if (j < 0 || j >= ids.length) return;
      [ids[i], ids[j]] = [ids[j], ids[i]];
      await SB.api("/api/milestones/reorder", { method: "PUT", body: JSON.stringify({ student: state.open, ids }) });
      afterChange();
    } else if (event.target.closest("[data-confirm]")) {
      await SB.api(`/api/milestones/${encodeURIComponent(id)}/status`, { method: "PATCH", body: JSON.stringify({ status: "confirmed" }) });
      afterChange("Milestone confirmed.");
    } else if (event.target.closest("[data-edit]")) {
      $("ms-id").value = id;
      $("ms-title").value = ms.title;
      $("ms-due").value = ms.dueDate;
      $("ms-note").value = ms.note;
      $("ms-save").textContent = "Save milestone";
      $("ms-cancel").hidden = false;
      $("ms-title").focus();
    } else if (event.target.closest("[data-del]")) {
      if (!(await SB.confirm(`Delete the milestone “${ms.title}”?`))) return;
      await SB.api(`/api/milestones/${encodeURIComponent(id)}`, { method: "DELETE" });
      afterChange("Milestone deleted.");
    }
  } catch (error) {
    SB.toast(error.message);
  }
}

async function onMilestoneStatus(event) {
  const select = event.target.closest("[data-status]");
  if (!select) return;
  const id = select.closest("[data-ms]").dataset.ms;
  try {
    await SB.api(`/api/milestones/${encodeURIComponent(id)}/status`, { method: "PATCH", body: JSON.stringify({ status: select.value }) });
    afterChange("Status updated.");
  } catch (error) {
    SB.toast(error.message);
    afterChange();
  }
}

async function exportCsv() {
  try {
    const response = await fetch("/api/dashboard/export.csv", { headers: { Authorization: `Bearer ${SB.getToken()}` } });
    if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || "Export failed.");
    const blob = await response.blob();
    const match = /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition") || "");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = match ? match[1] : "scholarbridge-students.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  } catch (error) {
    SB.toast(error.message);
  }
}

async function start() {
  const user = SB.getToken() ? await SB.refreshUser() : null;
  const isSupervisor = Boolean(user && user.role === "supervisor");
  $("db-gate").hidden = isSupervisor;
  $("db-main").hidden = !isSupervisor;
  if (!isSupervisor) {
    if (user) {
      $("db-gate-text").textContent = "The dashboard is for supervisors. Students can follow their own progress on My Proposals.";
      $("db-gate-btn").textContent = "Go to My Proposals";
      $("db-gate-btn").href = "/proposals#my-progress";
    }
    return;
  }
  await load();
  const wanted = new URLSearchParams(window.location.search).get("student");
  if (wanted && state.data.students.some((s) => s.id === wanted)) openDrawer(wanted);
}

document.addEventListener("DOMContentLoaded", () => {
  $("db-q").addEventListener("input", (e) => {
    state.q = e.target.value.trim().toLowerCase();
    renderStudents();
  });
  $("db-status").addEventListener("change", (e) => {
    state.status = e.target.value;
    renderStudents();
  });
  $("db-sort").addEventListener("change", (e) => {
    state.sort = e.target.value;
    renderStudents();
  });
  $("db-attn-only").addEventListener("click", (e) => {
    state.attentionOnly = !state.attentionOnly;
    e.currentTarget.classList.toggle("on", state.attentionOnly);
    e.currentTarget.setAttribute("aria-pressed", String(state.attentionOnly));
    renderStudents();
  });
  $("db-attn").addEventListener("click", (e) => {
    const tile = e.target.closest("[data-attn='1']");
    if (!tile) return;
    e.preventDefault();
    state.attentionOnly = true;
    $("db-attn-only").classList.add("on");
    $("db-attn-only").setAttribute("aria-pressed", "true");
    renderStudents();
    $("db-rows").closest("section").scrollIntoView({ behavior: "smooth" });
  });
  $("db-export").addEventListener("click", exportCsv);
  $("db-rows").addEventListener("click", (e) => {
    if (e.target.closest(".db-port")) return;
    const row = e.target.closest("[data-student]");
    if (row) openDrawer(row.dataset.student);
  });
  $("db-rows").addEventListener("keydown", (e) => {
    const row = e.target.closest("[data-student]");
    if (row && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      openDrawer(row.dataset.student);
    }
  });
  $("dd-close").addEventListener("click", closeDrawer);
  $("db-drawer-bg").addEventListener("click", closeDrawer);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && state.open) closeDrawer();
  });
  $("dd-ms").addEventListener("click", onMilestoneClick);
  $("dd-ms").addEventListener("change", onMilestoneStatus);
  $("dd-ms-form").addEventListener("submit", saveMilestone);
  $("ms-cancel").addEventListener("click", resetForm);
  $("ms-template").addEventListener("click", async () => {
    try {
      const result = await SB.api("/api/milestones/template", { method: "POST", body: JSON.stringify({ student: state.open }) });
      afterChange(`Added ${result.added} milestone${result.added === 1 ? "" : "s"}. The student has been notified.`);
    } catch (error) {
      SB.toast(error.message);
    }
  });
  start();
});
window.addEventListener("sb-auth-changed", start);
