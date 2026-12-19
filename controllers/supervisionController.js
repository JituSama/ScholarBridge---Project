const SupervisionRequest = require("../models/SupervisionRequest");
const { findSupervisor } = require("./supervisorController");
const { canTransition, requestError } = require("../services/supervisionRules");
const { notify, notifyMany } = require("../services/notificationService");

const { STATUSES } = SupervisionRequest;

function person(doc) {
  if (!doc || !doc._id) {
    return null;
  }
  return { id: String(doc._id), name: doc.name, email: doc.email };
}

function serializeRequest(doc, viewerId) {
  const studentId = String(doc.student._id || doc.student);
  return {
    id: String(doc._id),
    status: doc.status,
    researchArea: doc.researchArea,
    message: doc.message,
    decisionNote: doc.decisionNote,
    decidedAt: doc.decidedAt,
    createdAt: doc.createdAt,
    viewerIs: viewerId === studentId ? "student" : "supervisor",
    student: person(doc.student),
    supervisor: person(doc.supervisor)
  };
}

const POPULATE = [
  { path: "student", select: "name email" },
  { path: "supervisor", select: "name email" }
];

async function createRequest(req, res, next) {
  try {
    const supervisorId = String(req.body.supervisorId || "");
    const found = await findSupervisor(supervisorId);
    if (!found) {
      return res.status(404).json({ error: "Supervisor not found." });
    }
    const { profile, user: supervisor } = found;

    const [pendingCount, hasSupervisor, acceptedCount] = await Promise.all([
      SupervisionRequest.countDocuments({ student: req.user._id, status: "pending" }),
      SupervisionRequest.exists({ student: req.user._id, status: "accepted" }),
      SupervisionRequest.countDocuments({ supervisor: supervisor._id, status: "accepted" })
    ]);
    const check = requestError({
      studentId: req.user._id,
      supervisorId: supervisor._id,
      profile,
      researchArea: req.body.researchArea,
      message: req.body.message,
      pendingCount,
      hasSupervisor: Boolean(hasSupervisor),
      acceptedCount
    });
    if (check.error) {
      return res.status(check.status).json({ error: check.error });
    }

    // Store the area with the supervisor's own spelling.
    const wanted = String(req.body.researchArea).trim().toLowerCase();
    const researchArea = profile.researchAreas.find((a) => a.toLowerCase() === wanted);

    const request = await SupervisionRequest.create({
      student: req.user._id,
      supervisor: supervisor._id,
      researchArea,
      message: String(req.body.message).trim()
    });
    await notify({
      recipient: supervisor._id,
      actor: req.user._id,
      type: "supervision_requested",
      refId: request._id,
      data: { actorName: req.user.name, area: researchArea }
    });
    await request.populate(POPULATE);
    res.status(201).json(serializeRequest(request, String(req.user._id)));
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ error: "You already have a pending request with this supervisor." });
    }
    next(error);
  }
}

async function listRequests(req, res, next) {
  try {
    const status = String(req.query.status || "");
    if (status && !STATUSES.includes(status)) {
      return res.status(400).json({ error: `status must be one of ${STATUSES.join(", ")}.` });
    }
    const mine = { $or: [{ student: req.user._id }, { supervisor: req.user._id }] };
    const filter = status ? { ...mine, status } : mine;
    const [requests, counts] = await Promise.all([
      SupervisionRequest.find(filter).sort({ createdAt: -1 }).populate(POPULATE),
      SupervisionRequest.aggregate([{ $match: mine }, { $group: { _id: "$status", count: { $sum: 1 } } }])
    ]);
    const byStatus = Object.fromEntries(STATUSES.map((s) => [s, 0]));
    counts.forEach((row) => {
      byStatus[row._id] = row.count;
    });
    const viewerId = String(req.user._id);
    res.json({ counts: byStatus, results: requests.map((doc) => serializeRequest(doc, viewerId)) });
  } catch (error) {
    next(error);
  }
}

// Small payload for the navbar bell: requests waiting for this supervisor.
async function requestSummary(req, res, next) {
  try {
    const incomingPending = await SupervisionRequest.countDocuments({ supervisor: req.user._id, status: "pending" });
    res.json({ incomingPending });
  } catch (error) {
    next(error);
  }
}

async function updateStatus(req, res, next) {
  try {
    const to = String(req.body.status || "");
    const note = String(req.body.note || "").trim();
    if (note.length > 1000) {
      return res.status(400).json({ error: "Note must be 1000 characters or fewer." });
    }

    const request = await SupervisionRequest.findOne({
      _id: req.params.id,
      $or: [{ student: req.user._id }, { supervisor: req.user._id }]
    });
    if (!request) {
      return res.status(404).json({ error: "Request not found." });
    }

    const actor = String(request.student) === String(req.user._id) ? "student" : "supervisor";
    const check = canTransition({ actor, from: request.status, to });
    if (!check.ok) {
      return res.status(400).json({ error: check.error });
    }

    if (to === "accepted") {
      const found = await findSupervisor(req.user._id);
      const [studentTaken, acceptedCount] = await Promise.all([
        SupervisionRequest.exists({ student: request.student, status: "accepted" }),
        SupervisionRequest.countDocuments({ supervisor: req.user._id, status: "accepted" })
      ]);
      if (studentTaken) {
        return res.status(409).json({ error: "This student has already been accepted by another supervisor." });
      }
      if (found && acceptedCount >= found.profile.maxStudents) {
        return res.status(409).json({ error: "You have reached your maximum number of students. Raise it on your profile first." });
      }
    }

    request.status = to;
    if (actor === "supervisor") {
      request.decidedAt = new Date();
      request.decisionNote = note;
    }
    await request.save();
    if (actor === "supervisor") {
      await notify({
        recipient: request.student,
        actor: req.user._id,
        type: "supervision_decided",
        refId: request._id,
        data: { actorName: req.user.name, status: to, note }
      });
    } else if (to === "withdrawn") {
      await notify({
        recipient: request.supervisor,
        actor: req.user._id,
        type: "supervision_withdrawn",
        refId: request._id,
        data: { actorName: req.user.name }
      });
    }
    if (to === "accepted") {
      // Tell the other supervisors that this student's requests to them are closed.
      const closing = await SupervisionRequest.find({ student: request.student, status: "pending", _id: { $ne: request._id } }).select("supervisor");
      // A student has one supervisor, so their other open requests close automatically.
      await SupervisionRequest.updateMany(
        { student: request.student, status: "pending", _id: { $ne: request._id } },
        {
          $set: {
            status: "withdrawn",
            open: false,
            decisionNote: "Closed automatically: the student was accepted by another supervisor."
          }
        }
      );
      if (closing.length) {
        await request.populate({ path: "student", select: "name" });
        await notifyMany(
          closing.map((other) => ({
            recipient: other.supervisor,
            type: "supervision_withdrawn",
            refId: other._id,
            data: { actorName: request.student.name, automatic: true }
          }))
        );
      }
    }
    await request.populate(POPULATE);
    res.json(serializeRequest(request, String(req.user._id)));
  } catch (error) {
    next(error);
  }
}

module.exports = { createRequest, listRequests, requestSummary, updateStatus, serializeRequest };
