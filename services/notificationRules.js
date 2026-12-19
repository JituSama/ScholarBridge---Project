// Notification center: categories, message text and links for every event.
// Pure functions only, so they can be unit tested without a database.

const CATEGORIES = {
  proposals: "Proposals",
  supervision: "Supervision",
  meetings: "Meetings",
  teams: "Teams",
  milestones: "Milestones"
};

const LIMITS = { title: 120, message: 400, pageSize: 20, maxPageSize: 50, panelSize: 8 };

const TIME_ZONE = "Asia/Dhaka";

function clip(value, max) {
  const text = String(value == null ? "" : value).replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

function when(date) {
  if (!date) return "";
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return "";
  const day = new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, weekday: "short", day: "numeric", month: "short" }).format(d);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
  return `${day}, ${time}`;
}

function withNote(text, note) {
  const clean = clip(note, 160);
  return clean ? `${text} Note: “${clean}”` : text;
}

const PROPOSAL_DECISIONS = {
  accepted: "accepted",
  rejected: "rejected",
  revision_required: "asked for a revision of"
};

// Each builder gets the event data and returns { category, title, message, link }.
const TYPES = {
  proposal_submitted: (d) => ({
    category: "proposals",
    title: "New proposal to review",
    message: `${d.actorName} submitted “${clip(d.title, 100)}”.`,
    link: "/proposals"
  }),
  proposal_reviewed: (d) => ({
    category: "proposals",
    title: d.status === "accepted" ? "Proposal accepted" : d.status === "rejected" ? "Proposal rejected" : "Revision requested",
    message: withNote(`${d.actorName} ${PROPOSAL_DECISIONS[d.status] || "reviewed"} your proposal “${clip(d.title, 100)}”.`, d.note),
    link: "/proposals"
  }),

  supervision_requested: (d) => ({
    category: "supervision",
    title: "New supervision request",
    message: `${d.actorName} asked you to supervise their research in ${clip(d.area, 60)}.`,
    link: "/supervision"
  }),
  supervision_decided: (d) => ({
    category: "supervision",
    title: d.status === "accepted" ? "Supervision request accepted" : "Supervision request rejected",
    message: withNote(
      d.status === "accepted"
        ? `${d.actorName} accepted your supervision request. You can now submit proposals and book meetings.`
        : `${d.actorName} rejected your supervision request.`,
      d.note
    ),
    link: "/supervision"
  }),
  supervision_withdrawn: (d) => ({
    category: "supervision",
    title: "Supervision request withdrawn",
    message: d.automatic
      ? `${d.actorName}'s request to you was closed because another supervisor accepted them.`
      : `${d.actorName} withdrew their supervision request.`,
    link: "/supervision"
  }),

  meeting_requested: (d) => ({
    category: "meetings",
    title: "New meeting request",
    message: `${d.actorName} asked to meet on ${when(d.startAt)} about “${clip(d.topic, 80)}”.`,
    link: "/meetings"
  }),
  meeting_confirmed: (d) => ({
    category: "meetings",
    title: "Meeting confirmed",
    message: withNote(`${d.actorName} confirmed your meeting on ${when(d.startAt)}.`, d.note),
    link: "/meetings"
  }),
  meeting_declined: (d) => ({
    category: "meetings",
    title: "Meeting declined",
    message: withNote(`${d.actorName} declined your meeting request for ${when(d.startAt)}.`, d.note),
    link: "/meetings"
  }),
  meeting_cancelled: (d) => ({
    category: "meetings",
    title: "Meeting cancelled",
    message: withNote(`${d.actorName} cancelled the meeting on ${when(d.startAt)}.`, d.note),
    link: "/meetings"
  }),
  meeting_time_proposed: (d) => ({
    category: "meetings",
    title: "New meeting time proposed",
    message: withNote(`${d.actorName} proposed moving “${clip(d.topic, 80)}” to ${when(d.startAt)}.`, d.note),
    link: "/meetings"
  }),
  meeting_time_accepted: (d) => ({
    category: "meetings",
    title: "New meeting time accepted",
    message: `${d.actorName} accepted the new time. The meeting is now on ${when(d.startAt)}.`,
    link: "/meetings"
  }),
  meeting_time_rejected: (d) => ({
    category: "meetings",
    title: "New meeting time rejected",
    message: `${d.actorName} did not accept the new time you proposed for “${clip(d.topic, 80)}”.`,
    link: "/meetings"
  }),
  meeting_reminder: (d) => ({
    category: "meetings",
    title: "Meeting in about 24 hours",
    message: `Reminder: your meeting with ${d.otherName} about “${clip(d.topic, 80)}” is on ${when(d.startAt)}${
      d.mode === "in_person" ? (d.location ? ` at ${clip(d.location, 80)}` : " (in person)") : " (online)"
    }.`,
    link: "/meetings"
  }),

  team_applied: (d) => ({
    category: "teams",
    title: "New team application",
    message: `${d.actorName} applied to join “${clip(d.teamTitle, 100)}”.`,
    link: `/teams/${d.teamId}`
  }),
  team_decided: (d) => {
    const titles = { accepted: "Team application accepted", rejected: "Team application rejected", removed: "Removed from team" };
    const verbs = {
      accepted: `${d.actorName} accepted you into “${clip(d.teamTitle, 100)}”.`,
      rejected: `${d.actorName} rejected your application to “${clip(d.teamTitle, 100)}”.`,
      removed: `${d.actorName} removed you from “${clip(d.teamTitle, 100)}”.`
    };
    return { category: "teams", title: titles[d.status], message: withNote(verbs[d.status], d.note), link: `/teams/${d.teamId}` };
  },
  milestone_added: (d) => ({
    category: "milestones",
    title: d.count > 1 ? `${d.count} new thesis milestones` : "New thesis milestone",
    message:
      d.count > 1
        ? `${d.actorName} added ${d.count} milestones to your thesis plan.`
        : `${d.actorName} added “${clip(d.title, 100)}”${d.dueDate ? `, due ${d.dueDate}` : ""}.`,
    link: "/proposals#my-progress"
  }),
  milestone_done: (d) => ({
    category: "milestones",
    title: "Milestone marked done",
    message: withNote(`${d.actorName} marked “${clip(d.title, 100)}” as done. Confirm it or reopen it.`, d.note),
    link: `/dashboard?student=${d.studentId}`
  }),
  milestone_confirmed: (d) => ({
    category: "milestones",
    title: "Milestone confirmed",
    message: withNote(`${d.actorName} confirmed “${clip(d.title, 100)}”.`, d.note),
    link: "/proposals#my-progress"
  }),
  milestone_reopened: (d) => ({
    category: "milestones",
    title: "Milestone reopened",
    message: withNote(`${d.actorName} reopened “${clip(d.title, 100)}”.`, d.note),
    link: "/proposals#my-progress"
  }),
  milestone_due_soon: (d) => ({
    category: "milestones",
    title: "Milestone due soon",
    message: `“${clip(d.title, 100)}” is due ${d.daysLeft === 0 ? "today" : d.daysLeft === 1 ? "tomorrow" : `in ${d.daysLeft} days`} (${d.dueDate}).`,
    link: "/proposals#my-progress"
  }),
  milestone_overdue: (d) => ({
    category: "milestones",
    title: "Milestone overdue",
    message: d.studentName
      ? `${d.studentName}'s milestone “${clip(d.title, 100)}” was due ${d.dueDate} and is not done yet.`
      : `“${clip(d.title, 100)}” was due ${d.dueDate} and is not done yet.`,
    link: d.studentId ? `/dashboard?student=${d.studentId}` : "/proposals#my-progress"
  }),

  team_left: (d) => ({
    category: "teams",
    title: d.status === "left" ? "A member left your team" : "Team application withdrawn",
    message:
      d.status === "left"
        ? `${d.actorName} left “${clip(d.teamTitle, 100)}”.`
        : `${d.actorName} withdrew their application to “${clip(d.teamTitle, 100)}”.`,
    link: `/teams/${d.teamId}`
  })
};

// Returns the stored text for an event, or null when the type is unknown.
function buildNotification(type, data = {}) {
  const builder = TYPES[type];
  if (!builder) return null;
  const built = builder({ actorName: "Someone", ...data });
  if (!built || !built.title || !CATEGORIES[built.category]) return null;
  return {
    category: built.category,
    title: clip(built.title, LIMITS.title),
    message: clip(built.message, LIMITS.message),
    link: built.link && built.link.startsWith("/") ? built.link : "/notifications"
  };
}

// Email preferences: off by default; every category on once email is switched on.
function defaultPreferences() {
  return { email: false, categories: Object.fromEntries(Object.keys(CATEGORIES).map((c) => [c, true])) };
}

function readPreferences(user) {
  const stored = (user && user.notificationPrefs) || {};
  const base = defaultPreferences();
  const categories = { ...base.categories };
  const storedCats = stored.categories || {};
  Object.keys(CATEGORIES).forEach((c) => {
    if (typeof storedCats[c] === "boolean") categories[c] = storedCats[c];
  });
  return { email: stored.email === true, categories };
}

// Checks a PUT /preferences body. Unknown keys are ignored; values must be booleans.
function parsePreferences(body, current) {
  const next = readPreferences({ notificationPrefs: current });
  if (!body || typeof body !== "object") return { error: "Send the preferences as JSON." };
  if (body.email !== undefined) {
    if (typeof body.email !== "boolean") return { error: "email must be true or false." };
    next.email = body.email;
  }
  if (body.categories !== undefined) {
    if (!body.categories || typeof body.categories !== "object") return { error: "categories must be an object." };
    for (const [key, value] of Object.entries(body.categories)) {
      if (!CATEGORIES[key]) continue;
      if (typeof value !== "boolean") return { error: `${CATEGORIES[key]} must be true or false.` };
      next.categories[key] = value;
    }
  }
  return { prefs: next };
}

function wantsEmail(prefs, category) {
  return Boolean(prefs && prefs.email && prefs.categories && prefs.categories[category]);
}

module.exports = {
  CATEGORIES,
  LIMITS,
  TYPES,
  buildNotification,
  defaultPreferences,
  readPreferences,
  parsePreferences,
  wantsEmail,
  when
};
