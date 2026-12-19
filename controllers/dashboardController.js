// Supervisor dashboard: one page with every supervised student's proposal, meetings and progress.
const mongoose = require("mongoose");
const SupervisionRequest = require("../models/SupervisionRequest");
const { buildDashboard, buildStudentDetail, dashboardCsv } = require("../services/dashboardService");
const { serializeMilestone } = require("./milestoneController");

// GET /api/dashboard
async function getDashboard(req, res, next) {
  try {
    res.json(await buildDashboard(req.user._id));
  } catch (error) {
    next(error);
  }
}

// GET /api/dashboard/students/:studentId
async function getStudent(req, res, next) {
  try {
    const studentId = req.params.studentId;
    const request = mongoose.isValidObjectId(studentId)
      ? await SupervisionRequest.findOne({ supervisor: req.user._id, student: studentId, status: "accepted" }).populate({ path: "student", select: "name" })
      : null;
    if (!request || !request.student) {
      return res.status(404).json({ error: "Student not found among the students you supervise." });
    }
    const detail = await buildStudentDetail(req.user._id, request);
    const now = new Date();
    res.json({ ...detail, milestones: detail.milestones.map((m) => serializeMilestone(m, now)) });
  } catch (error) {
    next(error);
  }
}

// GET /api/dashboard/export.csv
async function exportCsv(req, res, next) {
  try {
    const dashboard = await buildDashboard(req.user._id);
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date());
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="scholarbridge-students-${day}.csv"`);
    res.send(dashboardCsv(dashboard));
  } catch (error) {
    next(error);
  }
}

module.exports = { getDashboard, getStudent, exportCsv };
