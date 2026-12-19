// Feature 11: Meetings page (students book, supervisors set hours and answer, Google Calendar + Meet).
const TZ = "Asia/Dhaka";
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const STATUS = {
  pending: ["Pending", "st-pending"],
  confirmed: ["Confirmed", "st-accepted"],
  completed: ["Completed", "st-accepted"],
  declined: ["Declined", "st-rejected"],
  cancelled: ["Cancelled", "st-rejected"],
  expired: ["Expired (not confirmed)", "st-withdrawn"],
  reschedule_proposed: ["New time proposed", "st-proposed"]
};

let user = null;
let view = "upcoming";
let meetings = [];
let weekFrom = "";
let slotInfo = null;
let booking = null; // { startAt, endAt }
let noteAction = null; // { id, status }
let rsMeeting = null;

const $ = (id) => document.getElementById(id);

// ---------- dates (always Bangladesh time) ----------

function fmtDay(iso) {
  return new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));
}
function fmtTime(iso) {
  return new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
}
function fmtWhen(start, end) {
  return `${fmtDay(start)} · ${fmtTime(start)}–${fmtTime(end)}`;
}
function todayLocal() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + n));
  return date.toISOString().slice(0, 10);
}
function shortDate(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short" }).format(new Date(Date.UTC(y, m - 1, d)));
}

function banner(html, tone = "") {
  const el = $("mt-banner");
  el.innerHTML = html;
  el.className = `sb-banner ${tone}`.trim();
  el.hidden = !html;
}

function isPast(m) {
  return new Date(m.endAt) <= new Date() || ["declined", "cancelled"].includes(m.status) || m.displayStatus === "expired";
}

// ---------- Google box ----------

async function loadGoogle() {
  const status = $("g-status");
  try {
    const g = await SB.api("/api/google/status");
    $("g-connect").hidden = g.connected && g.calendarAccess && !g.needsReconnect;
    $("g-disconnect").hidden = !g.connected;
    $("g-connect").textContent = g.connected ? "Reconnect Google" : "Connect Google";
    if (!g.configured) {
      status.textContent = "Google is not set up on this server yet (GOOGLE_CLIENT_ID missing in .env).";
      $("g-connect").hidden = true;
    } else if (!g.connected) {
      status.textContent =
        user.role === "supervisor"
          ? "Connect Google so confirmed meetings get a Meet link and go into your and your student's calendars."
          : "Optional: connect Google so meeting invites go to your Google Calendar.";
    } else if (g.needsReconnect) {
      status.innerHTML = `<strong>${SB.escape(g.email)}</strong><br>Google asked to sign in again (this happens weekly while the app is in testing). Click Reconnect.`;
    } else if (!g.calendarAccess) {
      status.innerHTML = `<strong>${SB.escape(g.email)}</strong><br>Calendar access was not allowed. Click Reconnect and tick the calendar box.`;
    } else {
      status.innerHTML = `Connected as <strong>${SB.escape(g.email)}</strong>`;
    }
    return g;
  } catch (_error) {
    status.textContent = "Could not check Google.";
    return null;
  }
}

$("g-connect").addEventListener("click", async () => {
  try {
    const data = await SB.api("/api/google/connect-url", { method: "POST" });
    window.location.assign(data.url);
  } catch (error) {
    SB.toast(error.message);
  }
});

$("g-disconnect").addEventListener("click", async () => {
  const ok = await SB.confirm("Disconnect Google? Meetings already in Google Calendar stay there, but new changes will not sync.");
  if (!ok) return;
  try {
    await SB.api("/api/google/connection", { method: "DELETE" });
    SB.toast("Google disconnected.");
    loadGoogle();
  } catch (error) {
    SB.toast(error.message);
  }
});

// ---------- meeting cards ----------

function otherPerson(m) {
  return m.viewerIs === "student" ? m.supervisor : m.student;
}

function actionsFor(m) {
  const acts = [];
  const live = ["pending", "confirmed"].includes(m.status) && new Date(m.startAt) > new Date();
  if (m.status === "confirmed" && m.mode === "online" && m.google.meetLink && new Date(m.endAt) > new Date()) {
    acts.push(`<a class="srch-btn join-btn" href="${SB.escape(m.google.meetLink)}" target="_blank" rel="noopener">Join Google Meet</a>`);
  }
  if (live && m.proposal && m.proposal.by !== m.viewerIs) {
    acts.push(`<button class="plnk" type="button" data-act="accept-time" data-id="${m.id}">Accept new time</button>`);
    acts.push(`<button class="ghost-btn" type="button" data-act="reject-time" data-id="${m.id}">Keep current time</button>`);
  }
  if (live && m.viewerIs === "supervisor" && m.status === "pending" && !m.proposal) {
    acts.push(`<button class="plnk" type="button" data-act="confirmed" data-id="${m.id}">Confirm</button>`);
    acts.push(`<button class="danger-btn" type="button" data-act="declined" data-id="${m.id}">Decline</button>`);
  }
  if (live) {
    acts.push(`<button class="ghost-btn" type="button" data-act="propose" data-id="${m.id}">Propose new time</button>`);
    acts.push(`<button class="danger-btn" type="button" data-act="cancelled" data-id="${m.id}">Cancel meeting</button>`);
  }
  if (m.google.htmlLink && m.status === "confirmed") {
    acts.push(`<a class="plnk" href="${SB.escape(m.google.htmlLink)}" target="_blank" rel="noopener">Open in Google Calendar</a>`);
  }
  return acts.join("");
}

function meetingCard(m) {
  const other = otherPerson(m);
  const [label, cls] = STATUS[m.displayStatus] || [m.displayStatus, "bdg-off"];
  const who = m.viewerIs === "student" ? "Supervisor" : "Student";
  const where = m.mode === "online" ? "Online · Google Meet" : `In person${m.location ? ` · ${SB.escape(m.location)}` : ""}`;
  const proposer = m.proposal && (m.proposal.by === m.viewerIs ? "You" : m.proposal.by === "supervisor" ? "Your supervisor" : "The student");
  const syncInfo =
    m.status === "confirmed" && !isPast(m)
      ? m.google.error
        ? `<div class="req-note g-warn"><strong>Google Calendar:</strong> ${SB.escape(m.google.error)} <button class="link-btn" type="button" data-act="sync" data-id="${m.id}">Retry</button></div>`
        : m.google.synced
          ? `<span class="bdg bdg-ok">In Google Calendar</span>`
          : ""
      : "";
  return `<article class="pc meet-card${m.waitingForYou ? " needs-me" : ""}">
    <div class="pc-top">
      <div class="badges">
        <span class="bdg ${cls}">${label}</span>
        <span class="bdg bdg-tp">${where}</span>
        ${m.waitingForYou ? '<span class="bdg st-pending">Waiting for you</span>' : ""}
        ${syncInfo.startsWith("<span") ? syncInfo : ""}
      </div>
    </div>
    <h2 class="ptitle" style="cursor:default">${SB.escape(m.topic)}</h2>
    <div class="pmeta">
      <span class="pmi meet-when">${fmtWhen(m.startAt, m.endAt)}</span>
      <span class="pmi">${who}: ${other ? `<a href="/portfolio/${other.id}">${SB.escape(other.name)}</a>` : "Deleted account"}</span>
    </div>
    ${m.note ? `<p class="req-msg">${SB.escape(m.note)}</p>` : ""}
    ${m.proposal ? `<div class="req-note proposal-box"><strong>${proposer} proposed:</strong> ${fmtWhen(m.proposal.startAt, m.proposal.endAt)}${m.proposal.note ? ` · “${SB.escape(m.proposal.note)}”` : ""}</div>` : ""}
    ${m.supervisorNote ? `<div class="req-note"><strong>Supervisor's note:</strong> ${SB.escape(m.supervisorNote)}</div>` : ""}
    ${m.status === "cancelled" ? `<div class="req-note"><strong>Cancelled by ${m.cancelledBy === m.viewerIs ? "you" : `the ${m.cancelledBy}`}</strong>${m.cancelReason ? `: ${SB.escape(m.cancelReason)}` : ""}</div>` : ""}
    ${syncInfo.startsWith("<div") ? syncInfo : ""}
    <div class="pfoot"><div class="plnks pf-acts">${actionsFor(m)}</div><div class="pmi">Requested ${SB.escape(SB.formatDate(m.createdAt))}</div></div>
  </article>`;
}

function renderNext() {
  const next = meetings.filter((m) => m.status === "confirmed" && new Date(m.endAt) > new Date()).sort((a, b) => new Date(a.startAt) - new Date(b.startAt))[0];
  const card = $("next-card");
  if (!next || view === "availability") {
    card.hidden = true;
    return;
  }
  const other = otherPerson(next);
  const join = next.mode === "online" && next.google.meetLink ? `<a class="srch-btn join-btn" href="${SB.escape(next.google.meetLink)}" target="_blank" rel="noopener">Join Google Meet</a>` : "";
  card.innerHTML = `<div class="pf-label" style="margin-top:0">Next meeting</div>
    <div class="next-row"><div><div class="next-topic">${SB.escape(next.topic)}</div>
    <div class="pf-sub">${fmtWhen(next.startAt, next.endAt)} · with ${other ? SB.escape(other.name) : "?"} · ${next.mode === "online" ? "Google Meet" : `In person${next.location ? `, ${SB.escape(next.location)}` : ""}`}</div></div>${join}</div>`;
  card.hidden = false;
}

function renderList() {
  const list = $("mt-list");
  let shown = meetings;
  if (view === "upcoming") shown = meetings.filter((m) => !isPast(m));
  if (view === "waiting") shown = meetings.filter((m) => m.waitingForYou);
  if (view === "past") shown = meetings.filter(isPast).reverse();
  list.innerHTML = shown.map(meetingCard).join("");
  list.style.display = shown.length ? "flex" : "none";
  $("mt-none").style.display = shown.length ? "none" : "block";
  $("mt-count").innerHTML = `<strong>${shown.length}</strong> meeting${shown.length === 1 ? "" : "s"}`;
  $("mt-sub").textContent = { upcoming: "Upcoming", waiting: "Waiting for your answer", past: "Past, declined and cancelled" }[view] || "";
  document.querySelectorAll("#view-list [data-view]").forEach((btn) => btn.classList.toggle("on", btn.dataset.view === view));
  $("list-wrap").hidden = view === "availability";
  $("avail-card").hidden = view !== "availability";
  $("book-card").hidden = !(user && user.role === "user" && view !== "past" && slotInfo !== null);
  renderNext();
}

async function loadMeetings() {
  try {
    const data = await SB.api("/api/meetings");
    meetings = data.results;
    Object.entries(data.counts).forEach(([key, n]) => {
      const el = document.querySelector(`[data-count="${key}"]`);
      if (el) el.textContent = n;
    });
    renderList();
    SB.refreshBell();
  } catch (error) {
    if (error.status === 401) {
      SB.clearSession();
      SB.openAuth();
      return;
    }
    SB.toast(error.message);
  }
}

// ---------- booking (students) ----------

async function loadSlots() {
  const days = $("slot-days");
  days.innerHTML = '<div class="slot-day"><span class="spin"></span></div>';
  try {
    slotInfo = await SB.api(`/api/meetings/slots?from=${weekFrom}&days=7`);
    $("book-title").textContent = `Book a meeting with ${slotInfo.supervisor.name}`;
    $("week-lbl").textContent = `${shortDate(weekFrom)} – ${shortDate(addDays(weekFrom, 6))}`;
    $("week-prev").disabled = weekFrom <= todayLocal();
    $("book-hint").textContent = slotInfo.hasAvailability
      ? `${slotInfo.slotMinutes}-minute meetings. Pick a free time; your supervisor confirms it or suggests another time.`
      : `${slotInfo.supervisor.name} has not set weekly meeting hours yet. Check back later.`;
    days.innerHTML = slotInfo.days
      .map((day) => {
        const slots = day.slots.length
          ? day.slots
              .map((s) => `<button type="button" class="slot-btn" ${s.available ? "" : "disabled"} data-start="${s.startAt}" data-end="${s.endAt}">${s.time}</button>`)
              .join("")
          : '<span class="slot-none">No times</span>';
        return `<div class="slot-day"><div class="slot-head">${day.weekday} <span>${shortDate(day.date)}</span></div>${slots}</div>`;
      })
      .join("");
  } catch (error) {
    slotInfo = null;
    if (error.data && error.data.code === "no_supervisor") {
      banner(`To book meetings you need a supervisor first. <a href="/supervisors">Find a supervisor</a> and send a request; once they accept, you can book here.`);
    } else {
      SB.toast(error.message);
    }
  }
  renderList();
}

$("week-prev").addEventListener("click", () => {
  weekFrom = addDays(weekFrom, -7) < todayLocal() ? todayLocal() : addDays(weekFrom, -7);
  loadSlots();
});
$("week-next").addEventListener("click", () => {
  weekFrom = addDays(weekFrom, 7);
  loadSlots();
});

function updatePlace() {
  const mode = document.querySelector('input[name="bk-mode"]:checked').value;
  $("bk-place").textContent =
    mode === "online"
      ? "A Google Meet link is created when your supervisor confirms."
      : `Meet at ${slotInfo && slotInfo.officeLocation ? slotInfo.officeLocation : "your supervisor's office"}.`;
}
document.querySelectorAll('input[name="bk-mode"]').forEach((el) => el.addEventListener("change", updatePlace));

$("slot-days").addEventListener("click", (event) => {
  const btn = event.target.closest(".slot-btn");
  if (!btn || btn.disabled) return;
  booking = { startAt: btn.dataset.start, endAt: btn.dataset.end };
  $("book-when").textContent = `${fmtWhen(booking.startAt, booking.endAt)} with ${slotInfo.supervisor.name}`;
  $("bk-topic").value = "";
  $("bk-note").value = "";
  $("bk-error").textContent = "";
  updatePlace();
  $("book-overlay").classList.add("show");
  $("bk-topic").focus();
});

$("bk-cancel").addEventListener("click", () => $("book-overlay").classList.remove("show"));
$("bk-ok").addEventListener("click", async () => {
  const topic = $("bk-topic").value.trim();
  if (topic.length < 3) {
    $("bk-error").textContent = "Topic must be 3 to 150 characters.";
    return;
  }
  try {
    await SB.api("/api/meetings", {
      method: "POST",
      body: JSON.stringify({
        startAt: booking.startAt,
        topic,
        note: $("bk-note").value.trim(),
        mode: document.querySelector('input[name="bk-mode"]:checked').value
      })
    });
    $("book-overlay").classList.remove("show");
    SB.toast("Meeting requested. Your supervisor will confirm it.");
    view = "upcoming";
    await Promise.all([loadMeetings(), loadSlots()]);
  } catch (error) {
    $("bk-error").textContent = error.message;
  }
});

// ---------- weekly hours (supervisors) ----------

function windowRow(w = { dayOfWeek: 0, startTime: "10:00", endTime: "12:00" }) {
  const days = DAY_NAMES.map((d, i) => `<option value="${i}" ${i === Number(w.dayOfWeek) ? "selected" : ""}>${d}</option>`).join("");
  return `<div class="av-row">
    <select class="av-day" aria-label="Day">${days}</select>
    <input class="av-start" type="time" value="${w.startTime}" aria-label="From" />
    <span>to</span>
    <input class="av-end" type="time" value="${w.endTime}" aria-label="To" />
    <button class="danger-btn av-rm" type="button" aria-label="Remove">Remove</button>
  </div>`;
}

async function loadAvailability() {
  try {
    const data = await SB.api("/api/meetings/availability");
    $("av-length").innerHTML = data.slotLengths.map((n) => `<option value="${n}" ${n === data.slotMinutes ? "selected" : ""}>${n} minutes</option>`).join("");
    $("av-office").value = data.officeLocation || "";
    $("av-windows").innerHTML = data.availability.length
      ? data.availability.map(windowRow).join("")
      : '<p class="pf-empty" id="av-empty">No weekly hours yet. Add a time window so students can book you.</p>';
    if (!data.availability.length && meetings.length === 0) {
      banner('Set your <button class="link-btn" type="button" data-goto="availability">weekly meeting hours</button> so your students can book meetings.');
    }
  } catch (error) {
    SB.toast(error.message);
  }
}

$("av-add").addEventListener("click", () => {
  $("av-empty")?.remove();
  $("av-windows").insertAdjacentHTML("beforeend", windowRow());
});
$("av-windows").addEventListener("click", (event) => {
  if (event.target.closest(".av-rm")) event.target.closest(".av-row").remove();
});
$("av-save").addEventListener("click", async () => {
  const availability = [...document.querySelectorAll(".av-row")].map((row) => ({
    dayOfWeek: Number(row.querySelector(".av-day").value),
    startTime: row.querySelector(".av-start").value,
    endTime: row.querySelector(".av-end").value
  }));
  try {
    await SB.api("/api/meetings/availability", {
      method: "PUT",
      body: JSON.stringify({ slotMinutes: Number($("av-length").value), availability, officeLocation: $("av-office").value.trim() })
    });
    $("av-error").textContent = "";
    banner("");
    SB.toast("Weekly hours saved.");
    loadAvailability();
  } catch (error) {
    $("av-error").textContent = error.message;
  }
});

// ---------- actions on meetings ----------

function googleRequired(error) {
  if (error.data && error.data.code === "google_required") {
    banner(`${SB.escape(error.message)} <button class="link-btn" type="button" id="banner-connect">Connect Google now</button>`);
    $("banner-connect").addEventListener("click", () => $("g-connect").click());
    return true;
  }
  return false;
}

async function act(path, body, message) {
  try {
    await SB.api(path, { method: path.endsWith("/status") ? "PATCH" : "POST", body: JSON.stringify(body || {}) });
    SB.toast(message);
    await loadMeetings();
    if (user.role === "user" && slotInfo) loadSlots();
    return true;
  } catch (error) {
    if (!googleRequired(error)) SB.toast(error.message);
    return false;
  }
}

$("mt-list").addEventListener("click", async (event) => {
  const btn = event.target.closest("[data-act]");
  if (!btn) return;
  const m = meetings.find((item) => item.id === btn.dataset.id);
  const a = btn.dataset.act;
  if (a === "accept-time") return act(`/api/meetings/${m.id}/reschedule/respond`, { accept: true }, "New time accepted. The meeting is confirmed.");
  if (a === "reject-time") return act(`/api/meetings/${m.id}/reschedule/respond`, { accept: false }, "Kept the current time.");
  if (a === "sync") return act(`/api/meetings/${m.id}/sync`, {}, "Synced with Google Calendar.");
  if (a === "propose") return openReschedule(m);
  noteAction = { id: m.id, status: a };
  const titles = { confirmed: "Confirm meeting", declined: "Decline meeting", cancelled: "Cancel meeting" };
  $("note-title").textContent = titles[a];
  $("note-sub").textContent = `${m.topic} · ${fmtWhen(m.startAt, m.endAt)}`;
  $("note-lbl").textContent = a === "cancelled" ? "Reason (optional, shown to the other person)" : "Note to the student (optional)";
  $("note-text").value = "";
  $("note-error").textContent = "";
  $("note-ok").textContent = titles[a].split(" ")[0];
  $("note-ok").className = a === "confirmed" ? "srch-btn" : "danger-btn";
  $("note-overlay").classList.add("show");
});

$("note-cancel").addEventListener("click", () => $("note-overlay").classList.remove("show"));
$("note-ok").addEventListener("click", async () => {
  const msgs = { confirmed: "Meeting confirmed. Invites are on their way.", declined: "Meeting declined.", cancelled: "Meeting cancelled." };
  try {
    await SB.api(`/api/meetings/${noteAction.id}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status: noteAction.status, note: $("note-text").value.trim() })
    });
    $("note-overlay").classList.remove("show");
    SB.toast(msgs[noteAction.status]);
    await loadMeetings();
    if (user.role === "user" && slotInfo) loadSlots();
  } catch (error) {
    if (googleRequired(error)) {
      $("note-overlay").classList.remove("show");
      return;
    }
    $("note-error").textContent = error.message;
  }
});

// ---------- reschedule ----------

async function loadRescheduleSlots() {
  const select = $("rs-slot");
  select.innerHTML = "<option>Loading...</option>";
  try {
    const data = await SB.api(`/api/meetings/slots?from=${$("rs-date").value}&days=1`);
    const free = (data.days[0] ? data.days[0].slots : []).filter((s) => s.available);
    select.innerHTML = free.length ? free.map((s) => `<option value="${s.startAt}">${s.time}</option>`).join("") : '<option value="">No free times this day</option>';
  } catch (error) {
    select.innerHTML = `<option value="">${SB.escape(error.message)}</option>`;
  }
}

function openReschedule(m) {
  rsMeeting = m;
  const isStudent = m.viewerIs === "student";
  $("rs-sub").textContent = `${m.topic} · now ${fmtWhen(m.startAt, m.endAt)}`;
  $("rs-date").min = todayLocal();
  $("rs-date").value = todayLocal();
  $("rs-slot-fld").hidden = !isStudent;
  $("rs-time-fld").hidden = isStudent;
  $("rs-time").value = fmtTime(m.startAt);
  $("rs-note").value = "";
  $("rs-error").textContent = "";
  if (isStudent) loadRescheduleSlots();
  $("rs-overlay").classList.add("show");
}

$("rs-date").addEventListener("change", () => {
  if (rsMeeting && rsMeeting.viewerIs === "student") loadRescheduleSlots();
});
$("rs-cancel").addEventListener("click", () => $("rs-overlay").classList.remove("show"));
$("rs-ok").addEventListener("click", async () => {
  let startAt;
  if (rsMeeting.viewerIs === "student") {
    startAt = $("rs-slot").value;
  } else if ($("rs-date").value && $("rs-time").value) {
    startAt = new Date(`${$("rs-date").value}T${$("rs-time").value}:00+06:00`).toISOString();
  }
  if (!startAt) {
    $("rs-error").textContent = "Choose a new date and time.";
    return;
  }
  try {
    await SB.api(`/api/meetings/${rsMeeting.id}/reschedule`, {
      method: "POST",
      body: JSON.stringify({ startAt, note: $("rs-note").value.trim() })
    });
    $("rs-overlay").classList.remove("show");
    SB.toast("New time sent. The other person can accept or keep the current time.");
    loadMeetings();
  } catch (error) {
    $("rs-error").textContent = error.message;
  }
});

// ---------- page setup ----------

document.getElementById("view-list").addEventListener("click", (event) => {
  const btn = event.target.closest("[data-view]");
  if (!btn) return;
  view = btn.dataset.view;
  renderList();
});
$("mt-banner").addEventListener("click", (event) => {
  const go = event.target.closest("[data-goto]");
  if (go) {
    view = go.dataset.goto;
    renderList();
  }
});

function showReturnMessages() {
  const params = new URLSearchParams(window.location.search);
  if (params.get("google") === "connected") {
    banner("Google Calendar is connected. Confirmed meetings will appear in Google Calendar with a Meet link.", "ok");
  } else if (params.get("google") === "no_calendar") {
    banner("Google is linked, but calendar access was not allowed. Click Reconnect Google and tick the calendar permission.");
  } else if (params.get("google_error")) {
    banner(SB.escape(params.get("google_error")));
  }
  if (params.toString()) history.replaceState(null, "", "/meetings");
}

async function init() {
  if (!SB.getToken()) {
    $("mt-none").style.display = "block";
    SB.openAuth();
    return;
  }
  user = await SB.refreshUser();
  if (!user) {
    SB.openAuth();
    return;
  }
  showReturnMessages();
  const isSupervisor = user.role === "supervisor";
  $("avail-view").hidden = !isSupervisor;
  $("mt-lead").textContent = isSupervisor
    ? "Set your weekly hours, answer meeting requests from your students, and keep them in Google Calendar with Meet links."
    : "Book a meeting with your supervisor. Confirmed meetings get a Google Meet link and appear in Google Calendar with reminders.";
  $("mt-none-desc").textContent = isSupervisor
    ? "When your students book meetings, they show up here for you to confirm."
    : "Pick a free time above to request a meeting with your supervisor.";
  weekFrom = todayLocal();
  loadGoogle();
  await loadMeetings();
  if (isSupervisor) loadAvailability();
  if (user.role === "user") loadSlots();
}

window.addEventListener("sb-auth-changed", () => window.location.reload());
init();
