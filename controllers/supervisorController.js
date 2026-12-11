const mongoose = require("mongoose");
const User = require("../models/User");
const SupervisorProfile = require("../models/SupervisorProfile");
const SupervisionRequest = require("../models/SupervisionRequest");

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function cleanText(value, max) {
  return String(value == null ? "" : value).trim().slice(0, max);
}

function cleanAreas(value) {
  const list = Array.isArray(value) ? value : String(value || "").split(",");
  const seen = new Set();
  const areas = [];
  for (const item of list) {
    const area = String(item || "").trim().replace(/\s+/g, " ");
    const key = area.toLowerCase();
    if (area && area.length <= 60 && !seen.has(key)) {
      seen.add(key);
      areas.push(area);
    }
  }
  return areas;
}

function serializeProfile(profile, user, acceptedCount = 0) {
  return {
    id: String(user._id),
    name: user.name,
    designation: profile.designation,
    department: profile.department,
    researchAreas: profile.researchAreas,
    bio: profile.bio,
    officeLocation: profile.officeLocation,
    acceptingStudents: profile.acceptingStudents,
    maxStudents: profile.maxStudents,
    acceptedCount,
    openPlaces: Math.max(profile.maxStudents - acceptedCount, 0)
  };
}

// Map of supervisor id -> number of accepted students.
async function acceptedCounts(userIds) {
  const rows = await SupervisionRequest.aggregate([
    { $match: { supervisor: { $in: userIds }, status: "accepted" } },
    { $group: { _id: "$supervisor", count: { $sum: 1 } } }
  ]);
  return new Map(rows.map((row) => [String(row._id), row.count]));
}

async function ensureProfile(userId) {
  return SupervisorProfile.findOneAndUpdate(
    { user: userId },
    { $setOnInsert: { user: userId } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
}

// Profile + user for a supervisor id, or null if the account is not a supervisor.
async function findSupervisor(id) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return null;
  }
  const user = await User.findById(id).select("name email role");
  if (!user || user.role !== "supervisor") {
    return null;
  }
  const profile = await SupervisorProfile.findOne({ user: user._id });
  return profile ? { user, profile } : null;
}

async function listSupervisors(req, res, next) {
  try {
    const q = cleanText(req.query.q, 100);
    const area = cleanText(req.query.area, 60);
    const supervisors = await User.find({ role: "supervisor" }).select("name role").sort({ name: 1 });
    const profiles = await SupervisorProfile.find({ user: { $in: supervisors.map((u) => u._id) } });
    const byUser = new Map(profiles.map((p) => [String(p.user), p]));

    const counts = await acceptedCounts(supervisors.map((u) => u._id));

    const pattern = q ? new RegExp(escapeRegex(q), "i") : null;
    const results = supervisors
      .filter((user) => byUser.has(String(user._id)))
      .map((user) => serializeProfile(byUser.get(String(user._id)), user, counts.get(String(user._id)) || 0))
      .filter((s) => !area || s.researchAreas.some((a) => a.toLowerCase() === area.toLowerCase()))
      .filter(
        (s) =>
          !pattern ||
          pattern.test(s.name) ||
          pattern.test(s.department) ||
          pattern.test(s.designation) ||
          s.researchAreas.some((a) => pattern.test(a))
      );

    const areaCounts = new Map();
    for (const profile of profiles) {
      for (const a of profile.researchAreas) {
        areaCounts.set(a, (areaCounts.get(a) || 0) + 1);
      }
    }
    const areas = [...areaCounts.entries()]
      .sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))
      .slice(0, 20)
      .map(([name, count]) => ({ name, count }));

    res.json({ total: results.length, areas, results });
  } catch (error) {
    next(error);
  }
}

async function getSupervisor(req, res, next) {
  try {
    const found = await findSupervisor(req.params.id);
    if (!found) {
      return res.status(404).json({ error: "Supervisor not found." });
    }
    const counts = await acceptedCounts([found.user._id]);
    res.json({ supervisor: serializeProfile(found.profile, found.user, counts.get(String(found.user._id)) || 0) });
  } catch (error) {
    next(error);
  }
}

async function getMyProfile(req, res, next) {
  try {
    const profile = await ensureProfile(req.user._id);
    const counts = await acceptedCounts([req.user._id]);
    res.json({ profile: serializeProfile(profile, req.user, counts.get(String(req.user._id)) || 0) });
  } catch (error) {
    next(error);
  }
}

// Pure validation of the profile form, so it can be unit tested.
function profileUpdate(body) {
  const maxStudents = Number(body.maxStudents == null || body.maxStudents === "" ? 5 : body.maxStudents);
  if (!Number.isInteger(maxStudents) || maxStudents < 1 || maxStudents > 50) {
    return { error: "Maximum students must be a whole number from 1 to 50." };
  }
  const areas = cleanAreas(body.researchAreas);
  if (areas.length > 15) {
    return { error: "Add at most 15 research areas." };
  }
  return {
    error: "",
    fields: {
      designation: cleanText(body.designation, 80),
      department: cleanText(body.department, 120),
      researchAreas: areas,
      bio: cleanText(body.bio, 1500),
      officeLocation: cleanText(body.officeLocation, 120),
      acceptingStudents: body.acceptingStudents !== false && body.acceptingStudents !== "false",
      maxStudents
    }
  };
}

async function updateMyProfile(req, res, next) {
  try {
    const { error, fields } = profileUpdate(req.body || {});
    if (error) {
      return res.status(400).json({ error });
    }
    const profile = await SupervisorProfile.findOneAndUpdate(
      { user: req.user._id },
      { $set: fields, $setOnInsert: { user: req.user._id } },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
    );
    const counts = await acceptedCounts([req.user._id]);
    res.json({ profile: serializeProfile(profile, req.user, counts.get(String(req.user._id)) || 0) });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  listSupervisors,
  getSupervisor,
  getMyProfile,
  updateMyProfile,
  ensureProfile,
  findSupervisor,
  acceptedCounts,
  profileUpdate,
  cleanAreas
};
