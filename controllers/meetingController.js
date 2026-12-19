// Feature 11: meeting scheduler. Students book their accepted supervisor's free slots;
// supervisors confirm or decline; either side can propose a new time or cancel.
// Confirmed meetings become Google Calendar events (with a Google Meet link for online
// meetings) on the supervisor's calendar, with the student invited.
const Meeting = require("../models/Meeting");
const User = require("../models/User");
const GoogleAccount = require("../models/GoogleAccount");
const SupervisorProfile = require("../models/SupervisorProfile");
const SupervisionRequest = require("../models/SupervisionRequest");
const google = require("../services/googleService");
const { notify } = require("../services/notificationService");
const { ensureProfile } = require("./supervisorController");
const {
  TIME_ZONE,
  SLOT_LENGTHS,
  validateAvailability,
  localDateString,
  parseDate,
  buildSlots,
  isBookableSlot
} = require("../services/availabilityService");
const {
  MAX_PENDING_PER_STUDENT,
  canTransition,
  canPropose,
  canRespond,
  checkCustomTime,
  bookingError,
  displayStatus
} = require("../services/meetingRules");

const POPULATE = [
  { path: "student", select: "name email" },
  { path: "supervisor", select: "name email" }
];

function idOf(value) {
  return String((value && value._id) || value);
}

function person(doc) {
  return doc && doc._id ? { id: String(doc._id), name: doc.name, email: doc.email } : null;
}

function actorOf(meeting, userId) {
  if (idOf(meeting.student) === String(userId)) return "student";
  if (idOf(meeting.supervisor) === String(userId)) return "supervisor";
  return null;
}

function serializeMeeting(doc, viewerId, now = new Date()) {
  const viewerIs = actorOf(doc, viewerId);
  const proposal = doc.proposal
    ? { startAt: doc.proposal.startAt, endAt: doc.proposal.endAt, by: doc.proposal.by, note: doc.proposal.note }
    : null;
  return {
    id: String(doc._id),
    status: doc.status,
    displayStatus: displayStatus(doc, now),
    viewerIs,
    student: person(doc.student),
    supervisor: person(doc.supervisor),
    startAt: doc.startAt,
    endAt: doc.endAt,
    topic: doc.topic,
    note: doc.note,
    mode: doc.mode,
    location: doc.location,
    supervisorNote: doc.supervisorNote,
    cancelReason: doc.cancelReason,
    cancelledBy: doc.cancelledBy,
    proposal,
    waitingForYou: Boolean(
      ["pending", "confirmed"].includes(doc.status) &&
        new Date(doc.startAt) > now &&
        ((proposal && proposal.by !== viewerIs) || (!proposal && doc.status === "pending" && viewerIs === "supervisor"))
    ),
    google: {
      synced: Boolean(doc.google && doc.google.eventId),
      meetLink: (doc.google && doc.google.meetLink) || "",
      htmlLink: viewerIs === "supervisor" ? (doc.google && doc.google.htmlLink) || "" : "",
      error: (doc.google && doc.google.error) || ""
    },
    history: doc.history,
    createdAt: doc.createdAt
  };
}

async function acceptedSupervisorId(studentId) {
  const request = await SupervisionRequest.findOne({ student: studentId, status: "accepted" }).select("supervisor");
  return request ? request.supervisor : null;
}

// True when another pending/confirmed meeting of either person overlaps [startAt, endAt).
async function hasClash({ supervisor, student, startAt, endAt, excludeId }) {
  const filter = {
    active: true,
    startAt: { $lt: endAt },
    endAt: { $gt: startAt },
    $or: [{ supervisor }, { student }]
  };
  if (excludeId) filter._id = { $ne: excludeId };
  return Boolean(await Meeting.exists(filter));
}

function sendError(res, status, error, extra = {}) {
  return res.status(status).json({ error, ...extra });
}

// ---------- Google Calendar sync ----------

function appUrl() {
  try {
    return new URL(google.config().redirectUri).origin;
  } catch (_error) {
    return "";
  }
}

async function eventDetails(meeting) {
  await meeting.populate(POPULATE);
  const studentGoogle = await GoogleAccount.findOne({ user: meeting.student._id }).select("email");
  const lines = [
    `ScholarBridge meeting between ${meeting.student.name} (student) and ${meeting.supervisor.name} (supervisor).`,
    `Topic: ${meeting.topic}`
  ];
  if (meeting.note) lines.push(`Student's note: ${meeting.note}`);
  if (meeting.mode === "in_person") lines.push(`Place: ${meeting.location || "to be confirmed"}`);
  if (appUrl()) lines.push(`Manage this meeting: ${appUrl()}/meetings`);
  return {
    requestId: `sb-${meeting._id}-${Date.now()}`,
    summary: `ScholarBridge: ${meeting.topic}`,
    description: lines.join("\n"),
    location: meeting.mode === "in_person" ? meeting.location : "",
    startAt: meeting.startAt,
    endAt: meeting.endAt,
    attendees: [(studentGoogle && studentGoogle.email) || meeting.student.email],
    withMeet: meeting.mode === "online"
  };
}

// Brings the Google event in line with the meeting. Never throws: a Google problem is
// saved on the meeting (shown with a Retry button) and the meeting itself still saves.
async function syncCalendar(meeting) {
  const supervisorId = idOf(meeting.supervisor);
  const eventId = meeting.google && meeting.google.eventId;
  try {
    if (meeting.status === "confirmed") {
      const connected = await GoogleAccount.exists({ user: supervisorId, calendarAccess: true });
      if (!connected) {
        if (meeting.mode === "online") {
          meeting.google.error = "The supervisor has not connected Google Calendar, so there is no Meet link yet.";
        }
        return;
      }
      const details = await eventDetails(meeting);
      const result = eventId
        ? await google.updateEvent(supervisorId, eventId, { ...details, withMeet: false })
        : await google.createEvent(supervisorId, details);
      meeting.google.eventId = result.eventId;
      meeting.google.meetLink = result.meetLink || meeting.google.meetLink;
      meeting.google.htmlLink = result.htmlLink || meeting.google.htmlLink;
      meeting.google.syncedAt = new Date();
      meeting.google.error = meeting.mode === "online" && !meeting.google.meetLink ? "Google did not return a Meet link. Try Retry." : "";
    } else if (eventId) {
      await google.deleteEvent(supervisorId, eventId);
      meeting.google.eventId = "";
      meeting.google.syncedAt = new Date();
      meeting.google.error = "";
    }
  } catch (error) {
    if (error.name !== "GoogleError") {
      console.error("Calendar sync failed:", error.message);
    }
    meeting.google.error = error.name === "GoogleError" ? error.message : "Could not reach Google Calendar. Try Retry.";
  }
}

// Notification center: tells the other person in the meeting what just happened.
async function notifyOther(meeting, user, type, extra = {}) {
  const other = actorOf(meeting, user._id) === "student" ? meeting.supervisor : meeting.student;
  await notify({
    recipient: other,
    actor: user._id,
    type,
    refId: meeting._id,
    data: { actorName: user.name, topic: meeting.topic, startAt: meeting.startAt, ...extra }
  });
}

async function saveAndReply(res, meeting, viewerId, status = 200) {
  await meeting.save();
  await meeting.populate(POPULATE);
  res.status(status).json(serializeMeeting(meeting, viewerId));
}

// ---------- availability (supervisors) ----------

async function getAvailability(req, res, next) {
  try {
    const profile = await ensureProfile(req.user._id);
    res.json({
      slotMinutes: profile.slotMinutes,
      availability: profile.availability,
      officeLocation: profile.officeLocation,
      slotLengths: SLOT_LENGTHS,
      timeZone: TIME_ZONE
    });
  } catch (error) {
    next(error);
  }
}

async function updateAvailability(req, res, next) {
  try {
    const slotMinutes = Number(req.body.slotMinutes || 30);
    if (!SLOT_LENGTHS.includes(slotMinutes)) {
      return sendError(res, 400, `Meeting length must be one of ${SLOT_LENGTHS.join(", ")} minutes.`);
    }
    const { windows, error } = validateAvailability(req.body.availability || [], slotMinutes);
    if (error) {
      return sendError(res, 400, error);
    }
    const officeLocation = String(req.body.officeLocation == null ? "" : req.body.officeLocation).trim();
    if (officeLocation.length > 120) {
      return sendError(res, 400, "Office location must be 120 characters or fewer.");
    }
    const profile = await ensureProfile(req.user._id);
    profile.slotMinutes = slotMinutes;
    profile.availability = windows;
    profile.officeLocation = officeLocation;
    await profile.save();
    res.json({ slotMinutes, availability: profile.availability, officeLocation, slotLengths: SLOT_LENGTHS, timeZone: TIME_ZONE });
  } catch (error) {
    next(error);
  }
}

// ---------- slots (students) ----------

async function getSlots(req, res, next) {
  try {
    const supervisorId = await acceptedSupervisorId(req.user._id);
    if (!supervisorId) {
      return sendError(res, 409, "You can book meetings once a supervisor has accepted your supervision request.", { code: "no_supervisor" });
    }
    const [supervisor, profile] = await Promise.all([
      User.findById(supervisorId).select("name"),
      SupervisorProfile.findOne({ user: supervisorId })
    ]);
    if (!supervisor || !profile) {
      return sendError(res, 404, "Supervisor not found.");
    }
    const days = Math.min(Math.max(Number(req.query.days) || 7, 1), 14);
    const now = new Date();
    const fromDate = parseDate(req.query.from) ? String(req.query.from) : localDateString(now);
    const result = buildSlots({ availability: profile.availability, slotMinutes: profile.slotMinutes, fromDate, days, now });

    // Mark slots that overlap a live meeting of the supervisor or of this student as taken.
    const allSlots = result.flatMap((day) => day.slots);
    if (allSlots.length) {
      const first = new Date(allSlots[0].startAt);
      const last = new Date(allSlots[allSlots.length - 1].endAt);
      const busy = await Meeting.find({
        active: true,
        startAt: { $lt: last },
        endAt: { $gt: first },
        $or: [{ supervisor: supervisorId }, { student: req.user._id }]
      }).select("startAt endAt");
      for (const slot of allSlots) {
        const s = new Date(slot.startAt).getTime();
        const e = new Date(slot.endAt).getTime();
        if (busy.some((m) => m.startAt.getTime() < e && m.endAt.getTime() > s)) {
          slot.available = false;
        }
      }
    }
    res.json({
      supervisor: { id: String(supervisor._id), name: supervisor.name },
      slotMinutes: profile.slotMinutes,
      officeLocation: profile.officeLocation,
      hasAvailability: profile.availability.length > 0,
      timeZone: TIME_ZONE,
      from: fromDate,
      days: result
    });
  } catch (error) {
    next(error);
  }
}

// ---------- booking and listing ----------

async function createMeeting(req, res, next) {
  try {
    const supervisorId = await acceptedSupervisorId(req.user._id);
    if (!supervisorId) {
      return sendError(res, 409, "You can book meetings once a supervisor has accepted your supervision request.", { code: "no_supervisor" });
    }
    const mode = req.body.mode || "online";
    const fieldError = bookingError({ topic: req.body.topic, note: req.body.note, mode });
    if (fieldError) {
      return sendError(res, 400, fieldError);
    }
    const startAt = new Date(req.body.startAt);
    if (Number.isNaN(startAt.getTime())) {
      return sendError(res, 400, "Choose a time slot.");
    }
    const profile = await SupervisorProfile.findOne({ user: supervisorId });
    if (!profile || !isBookableSlot({ availability: profile.availability, slotMinutes: profile.slotMinutes, startAt })) {
      return sendError(res, 400, "That time is not one of your supervisor's open slots. Pick another slot.");
    }
    const endAt = new Date(startAt.getTime() + profile.slotMinutes * 60000);
    const pending = await Meeting.countDocuments({ student: req.user._id, status: "pending", startAt: { $gt: new Date() } });
    if (pending >= MAX_PENDING_PER_STUDENT) {
      return sendError(res, 409, `You already have ${MAX_PENDING_PER_STUDENT} meeting requests waiting. Wait for an answer or cancel one first.`);
    }
    if (await hasClash({ supervisor: supervisorId, student: req.user._id, startAt, endAt })) {
      return sendError(res, 409, "That time is already taken. Pick another slot.");
    }
    const meeting = new Meeting({
      student: req.user._id,
      supervisor: supervisorId,
      startAt,
      endAt,
      topic: String(req.body.topic).trim(),
      note: String(req.body.note || "").trim(),
      mode,
      location: mode === "in_person" ? profile.officeLocation : "",
      history: [{ by: "student", action: "requested", startAt }]
    });
    await saveAndReply(res, meeting, String(req.user._id), 201);
    await notifyOther(meeting, req.user, "meeting_requested");
  } catch (error) {
    if (error.code === 11000) {
      return sendError(res, 409, "Someone just booked that slot. Pick another time.");
    }
    next(error);
  }
}

async function listMeetings(req, res, next) {
  try {
    const mine = { $or: [{ student: req.user._id }, { supervisor: req.user._id }] };
    const meetings = await Meeting.find(mine).sort({ startAt: 1 }).limit(300).populate(POPULATE);
    const now = new Date();
    const viewerId = String(req.user._id);
    const results = meetings.map((doc) => serializeMeeting(doc, viewerId, now));
    const counts = { upcoming: 0, waiting: 0, past: 0 };
    results.forEach((m) => {
      const past = new Date(m.endAt) <= now || ["declined", "cancelled"].includes(m.status) || m.displayStatus === "expired";
      if (past) counts.past += 1;
      else counts.upcoming += 1;
      if (m.waitingForYou) counts.waiting += 1;
    });
    res.json({ counts, results, timeZone: TIME_ZONE });
  } catch (error) {
    next(error);
  }
}

async function meetingSummary(req, res, next) {
  try {
    const now = new Date();
    const me = req.user._id;
    const live = { status: { $in: ["pending", "confirmed"] }, startAt: { $gt: now } };
    const [toConfirm, proposals, nextMeeting] = await Promise.all([
      Meeting.countDocuments({ ...live, supervisor: me, status: "pending", proposal: null }),
      Meeting.find({ ...live, $or: [{ student: me }, { supervisor: me }], proposal: { $ne: null } }).select("student supervisor proposal"),
      Meeting.findOne({ $or: [{ student: me }, { supervisor: me }], status: "confirmed", endAt: { $gt: now } })
        .sort({ startAt: 1 })
        .populate(POPULATE)
    ]);
    const answerProposals = proposals.filter((m) => m.proposal.by !== actorOf(m, me)).length;
    res.json({
      waitingForMe: toConfirm + answerProposals,
      next: nextMeeting ? serializeMeeting(nextMeeting, String(me), now) : null
    });
  } catch (error) {
    next(error);
  }
}

async function loadForUser(req, res) {
  const meeting = await Meeting.findById(req.params.id);
  const actor = meeting && actorOf(meeting, req.user._id);
  if (!meeting || !actor) {
    sendError(res, 404, "Meeting not found.");
    return {};
  }
  return { meeting, actor };
}

async function supervisorHasCalendar(meeting) {
  return Boolean(await GoogleAccount.exists({ user: idOf(meeting.supervisor), calendarAccess: true, needsReconnect: false }));
}

const GOOGLE_REQUIRED =
  "Connect Google Calendar on this page first, so ScholarBridge can create the Google Meet link and invite your student. Or ask the student to switch the meeting to in person.";

// ---------- status changes ----------

async function updateStatus(req, res, next) {
  try {
    const { meeting, actor } = await loadForUser(req, res);
    if (!meeting) return;
    const to = String(req.body.status || "");
    const note = String(req.body.note || "").trim();
    if (note.length > 500) {
      return sendError(res, 400, "Note must be 500 characters or fewer.");
    }
    const check = canTransition({ actor, from: meeting.status, to, startAt: meeting.startAt });
    if (!check.ok) {
      return sendError(res, 400, check.error);
    }
    if (to === "confirmed" && meeting.mode === "online" && !(await supervisorHasCalendar(meeting))) {
      return sendError(res, 409, GOOGLE_REQUIRED, { code: "google_required" });
    }
    meeting.status = to;
    meeting.proposal = null;
    if (actor === "supervisor" && (to === "confirmed" || to === "declined")) {
      meeting.supervisorNote = note;
    }
    if (to === "cancelled") {
      meeting.cancelledBy = actor;
      meeting.cancelReason = note;
    }
    meeting.history.push({ by: actor, action: to, note });
    await syncCalendar(meeting);
    await saveAndReply(res, meeting, String(req.user._id));
    await notifyOther(meeting, req.user, `meeting_${to}`, { note });
  } catch (error) {
    next(error);
  }
}

// ---------- reschedule ----------

async function proposeTime(req, res, next) {
  try {
    const { meeting, actor } = await loadForUser(req, res);
    if (!meeting) return;
    const check = canPropose({ meeting });
    if (!check.ok) {
      return sendError(res, 400, check.error);
    }
    const note = String(req.body.note || "").trim();
    if (note.length > 500) {
      return sendError(res, 400, "Note must be 500 characters or fewer.");
    }
    const startAt = new Date(req.body.startAt);
    const duration = meeting.endAt.getTime() - meeting.startAt.getTime();
    if (actor === "student") {
      const profile = await SupervisorProfile.findOne({ user: meeting.supervisor });
      if (!profile || !isBookableSlot({ availability: profile.availability, slotMinutes: profile.slotMinutes, startAt })) {
        return sendError(res, 400, "That time is not one of your supervisor's open slots. Pick another slot.");
      }
    } else {
      const timeError = checkCustomTime(startAt);
      if (timeError) {
        return sendError(res, 400, timeError);
      }
    }
    if (startAt.getTime() === meeting.startAt.getTime()) {
      return sendError(res, 400, "That is the current meeting time. Pick a different time.");
    }
    const endAt = new Date(startAt.getTime() + duration);
    if (await hasClash({ supervisor: meeting.supervisor, student: meeting.student, startAt, endAt, excludeId: meeting._id })) {
      return sendError(res, 409, "That time clashes with another meeting. Pick another time.");
    }
    meeting.proposal = { startAt, endAt, by: actor, note, at: new Date() };
    meeting.history.push({ by: actor, action: "proposed_time", note, startAt });
    await saveAndReply(res, meeting, String(req.user._id));
    await notifyOther(meeting, req.user, "meeting_time_proposed", { note, startAt });
  } catch (error) {
    next(error);
  }
}

async function respondToProposal(req, res, next) {
  try {
    const { meeting, actor } = await loadForUser(req, res);
    if (!meeting) return;
    const check = canRespond({ actor, meeting });
    if (!check.ok) {
      return sendError(res, 400, check.error);
    }
    const accept = req.body.accept === true || req.body.accept === "true";
    if (!accept) {
      meeting.history.push({ by: actor, action: "rejected_time", startAt: meeting.proposal.startAt });
      meeting.proposal = null;
      await saveAndReply(res, meeting, String(req.user._id));
      return notifyOther(meeting, req.user, "meeting_time_rejected");
    }
    const { startAt, endAt } = meeting.proposal;
    if (await hasClash({ supervisor: meeting.supervisor, student: meeting.student, startAt, endAt, excludeId: meeting._id })) {
      return sendError(res, 409, "That time now clashes with another meeting. Ask for another time.");
    }
    // Accepting a new time also confirms the meeting.
    const becomesConfirmed = meeting.status === "pending";
    if (becomesConfirmed && actor === "supervisor" && meeting.mode === "online" && !(await supervisorHasCalendar(meeting))) {
      return sendError(res, 409, GOOGLE_REQUIRED, { code: "google_required" });
    }
    meeting.startAt = startAt;
    meeting.endAt = endAt;
    meeting.status = "confirmed";
    meeting.proposal = null;
    meeting.history.push({ by: actor, action: "accepted_time", startAt });
    // A new time gets its own 24-hour reminder.
    meeting.reminderSentAt = null;
    await syncCalendar(meeting);
    await saveAndReply(res, meeting, String(req.user._id));
    await notifyOther(meeting, req.user, "meeting_time_accepted");
  } catch (error) {
    if (error.code === 11000) {
      return sendError(res, 409, "That time was just taken. Ask for another time.");
    }
    next(error);
  }
}

// Retry the Google Calendar sync (for example after connecting Google or a network error).
async function retrySync(req, res, next) {
  try {
    const { meeting } = await loadForUser(req, res);
    if (!meeting) return;
    if (meeting.status !== "confirmed" && !(meeting.google && meeting.google.eventId)) {
      return sendError(res, 400, "Only confirmed meetings are added to Google Calendar.");
    }
    await syncCalendar(meeting);
    await saveAndReply(res, meeting, String(req.user._id));
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getAvailability,
  updateAvailability,
  getSlots,
  createMeeting,
  listMeetings,
  meetingSummary,
  updateStatus,
  proposeTime,
  respondToProposal,
  retrySync,
  serializeMeeting,
  syncCalendar
};
