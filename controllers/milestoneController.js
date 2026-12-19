// Supervisor dashboard: thesis milestones. Supervisors add, edit, order and delete them for
// the students they supervise; students mark their own as in progress or done.
const mongoose = require("mongoose");
const Milestone = require("../models/Milestone");
const SupervisionRequest = require("../models/SupervisionRequest");
const User = require("../models/User");
const { notify } = require("../services/notificationService");
const { STATUSES, LIMITS, TEMPLATE, canChangeStatus, milestoneFields, isOverdue, daysLeft, progress } = require("../services/milestoneRules");

function serializeMilestone(doc, now = new Date()) {
  return {
    id: String(doc._id),
    student: String(doc.student._id || doc.student),
    title: doc.title,
    note: doc.note,
    dueDate: doc.dueDate,
    order: doc.order,
    status: doc.status,
    statusLabel: STATUSES[doc.status],
    studentNote: doc.studentNote,
    overdue: isOverdue(doc, now),
    daysLeft: daysLeft(doc, now),
    doneAt: doc.doneAt,
    confirmedAt: doc.confirmedAt,
    updatedAt: doc.updatedAt
  };
}

function listReply(milestones) {
  const now = new Date();
  return { results: milestones.map((m) => serializeMilestone(m, now)), progress: progress(milestones), statuses: STATUSES, limit: LIMITS.perStudent };
}

async function supervises(supervisorId, studentId) {
  if (!mongoose.isValidObjectId(studentId)) return false;
  return Boolean(await SupervisionRequest.exists({ supervisor: supervisorId, student: studentId, status: "accepted" }));
}

async function currentSupervisorOf(studentId) {
  const request = await SupervisionRequest.findOne({ student: studentId, status: "accepted" }).select("supervisor");
  return request ? request.supervisor : null;
}

function notFound(res) {
  return res.status(404).json({ error: "Milestone not found." });
}

function notYourStudent(res) {
  return res.status(404).json({ error: "Student not found among the students you supervise." });
}

async function forStudent(supervisorId, studentId) {
  return Milestone.find({ supervisor: supervisorId, student: studentId }).sort({ order: 1, createdAt: 1 });
}

// GET /api/milestones?student=ID (supervisor) or /api/milestones (student: their own plan)
async function listMilestones(req, res, next) {
  try {
    if (req.auth.role === "supervisor") {
      const studentId = String(req.query.student || "");
      if (!(await supervises(req.user._id, studentId))) return notYourStudent(res);
      return res.json(listReply(await forStudent(req.user._id, studentId)));
    }
    const supervisorId = await currentSupervisorOf(req.user._id);
    if (!supervisorId) {
      return res.json({ ...listReply([]), supervisor: null });
    }
    const supervisor = await User.findById(supervisorId).select("name");
    res.json({ ...listReply(await forStudent(supervisorId, req.user._id)), supervisor: supervisor ? { id: String(supervisor._id), name: supervisor.name } : null });
  } catch (error) {
    next(error);
  }
}

async function nextOrder(supervisorId, studentId) {
  const last = await Milestone.findOne({ supervisor: supervisorId, student: studentId }).sort({ order: -1 }).select("order");
  return last ? last.order + 1 : 0;
}

// POST /api/milestones { student, title, dueDate, note }
async function createMilestone(req, res, next) {
  try {
    const studentId = String((req.body && req.body.student) || "");
    if (!(await supervises(req.user._id, studentId))) return notYourStudent(res);
    const { fields, error } = milestoneFields(req.body);
    if (error) return res.status(400).json({ error });
    const count = await Milestone.countDocuments({ supervisor: req.user._id, student: studentId });
    if (count >= LIMITS.perStudent) {
      return res.status(409).json({ error: `A student can have at most ${LIMITS.perStudent} milestones.` });
    }
    const milestone = await Milestone.create({
      ...fields,
      student: studentId,
      supervisor: req.user._id,
      order: await nextOrder(req.user._id, studentId),
      history: [{ by: "supervisor", action: "created" }]
    });
    await notify({
      recipient: studentId,
      actor: req.user._id,
      type: "milestone_added",
      refId: milestone._id,
      data: { actorName: req.user.name, title: milestone.title, dueDate: milestone.dueDate, count: 1 }
    });
    res.status(201).json(serializeMilestone(milestone));
  } catch (error) {
    next(error);
  }
}

// POST /api/milestones/template { student } — adds the standard thesis steps that are missing.
async function addTemplate(req, res, next) {
  try {
    const studentId = String((req.body && req.body.student) || "");
    if (!(await supervises(req.user._id, studentId))) return notYourStudent(res);
    const existing = await forStudent(req.user._id, studentId);
    const have = new Set(existing.map((m) => m.title.toLowerCase()));
    const missing = TEMPLATE.filter((title) => !have.has(title.toLowerCase())).slice(0, Math.max(0, LIMITS.perStudent - existing.length));
    if (!missing.length) {
      return res.status(409).json({ error: existing.length >= LIMITS.perStudent ? `A student can have at most ${LIMITS.perStudent} milestones.` : "This student already has every standard milestone." });
    }
    let order = await nextOrder(req.user._id, studentId);
    await Milestone.insertMany(
      missing.map((title) => ({ title, student: studentId, supervisor: req.user._id, order: order++, history: [{ by: "supervisor", action: "created" }] }))
    );
    await notify({
      recipient: studentId,
      actor: req.user._id,
      type: "milestone_added",
      data: { actorName: req.user.name, title: missing[0], count: missing.length }
    });
    res.status(201).json({ added: missing.length, ...listReply(await forStudent(req.user._id, studentId)) });
  } catch (error) {
    next(error);
  }
}

async function loadOwned(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) {
    notFound(res);
    return null;
  }
  const milestone = await Milestone.findOne({ _id: req.params.id, supervisor: req.user._id });
  if (!milestone || !(await supervises(req.user._id, milestone.student))) {
    notFound(res);
    return null;
  }
  return milestone;
}

// PUT /api/milestones/:id { title, dueDate, note }
async function updateMilestone(req, res, next) {
  try {
    const milestone = await loadOwned(req, res);
    if (!milestone) return;
    const { fields, error } = milestoneFields(req.body, { partial: true });
    if (error) return res.status(400).json({ error });
    if (fields.dueDate !== undefined && fields.dueDate !== milestone.dueDate) {
      milestone.dueSoonNotifiedFor = "";
      milestone.overdueNotifiedFor = "";
    }
    Object.assign(milestone, fields);
    milestone.history.push({ by: "supervisor", action: "edited" });
    await milestone.save();
    res.json(serializeMilestone(milestone));
  } catch (error) {
    next(error);
  }
}

// DELETE /api/milestones/:id
async function deleteMilestone(req, res, next) {
  try {
    const milestone = await loadOwned(req, res);
    if (!milestone) return;
    await milestone.deleteOne();
    res.json({ deleted: true, id: String(milestone._id) });
  } catch (error) {
    next(error);
  }
}

// PUT /api/milestones/reorder { student, ids: [...] } — ids in the new order.
async function reorderMilestones(req, res, next) {
  try {
    const studentId = String((req.body && req.body.student) || "");
    if (!(await supervises(req.user._id, studentId))) return notYourStudent(res);
    const ids = Array.isArray(req.body.ids) ? req.body.ids.map(String) : [];
    const current = await forStudent(req.user._id, studentId);
    const known = current.map((m) => String(m._id));
    if (ids.length !== known.length || new Set(ids).size !== ids.length || !ids.every((id) => known.includes(id))) {
      return res.status(400).json({ error: "Send every milestone of this student exactly once." });
    }
    await Milestone.bulkWrite(ids.map((id, order) => ({ updateOne: { filter: { _id: id }, update: { $set: { order } } } })));
    res.json(listReply(await forStudent(req.user._id, studentId)));
  } catch (error) {
    next(error);
  }
}

// PATCH /api/milestones/:id/status { status, note }
async function updateMilestoneStatus(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);
    const milestone = await Milestone.findById(req.params.id);
    const me = String(req.user._id);
    const actor = milestone && String(milestone.supervisor) === me ? "supervisor" : milestone && String(milestone.student) === me ? "student" : null;
    if (!actor) return notFound(res);
    // The supervision must still be active for either side to change it.
    if (!(await supervises(milestone.supervisor, milestone.student))) return notFound(res);

    const to = String((req.body && req.body.status) || "");
    const note = String((req.body && req.body.note) || "").trim();
    if (note.length > LIMITS.studentNote) {
      return res.status(400).json({ error: `Note must be ${LIMITS.studentNote} characters or fewer.` });
    }
    const check = canChangeStatus({ actor, from: milestone.status, to });
    if (!check.ok) return res.status(400).json({ error: check.error });

    const from = milestone.status;
    milestone.status = to;
    if (to === "done") milestone.doneAt = new Date();
    if (to === "confirmed") {
      milestone.confirmedAt = new Date();
      if (!milestone.doneAt) milestone.doneAt = new Date();
    }
    if (to === "not_started" || to === "in_progress") {
      milestone.doneAt = null;
      milestone.confirmedAt = null;
    }
    if (actor === "student" && (note || to === "done")) milestone.studentNote = note;
    milestone.history.push({ by: actor, action: to, note });
    await milestone.save();

    const data = { actorName: req.user.name, title: milestone.title, note, studentId: String(milestone.student) };
    if (actor === "student" && to === "done") {
      await notify({ recipient: milestone.supervisor, actor: req.user._id, type: "milestone_done", refId: milestone._id, data });
    } else if (actor === "supervisor" && to === "confirmed") {
      await notify({ recipient: milestone.student, actor: req.user._id, type: "milestone_confirmed", refId: milestone._id, data });
    } else if (actor === "supervisor" && ["done", "confirmed"].includes(from) && ["not_started", "in_progress"].includes(to)) {
      await notify({ recipient: milestone.student, actor: req.user._id, type: "milestone_reopened", refId: milestone._id, data });
    }
    res.json(serializeMilestone(milestone));
  } catch (error) {
    next(error);
  }
}

module.exports = {
  listMilestones,
  createMilestone,
  addTemplate,
  updateMilestone,
  deleteMilestone,
  reorderMilestones,
  updateMilestoneStatus,
  serializeMilestone,
  supervises
};
