// Research team opportunities and membership requests (feature 8).
// Students and supervisors create opportunities, others apply with a motivation statement,
// and the owner reviews applicants' portfolios (feature 4) before accepting or rejecting.
const mongoose = require("mongoose");
const Portfolio = require("../models/Portfolio");
const SupervisorProfile = require("../models/SupervisorProfile");
const TeamOpportunity = require("../models/TeamOpportunity");
const TeamApplication = require("../models/TeamApplication");
const { serializePortfolio } = require("./portfolioController");
const { notify } = require("../services/notificationService");
const {
  APP_STATUSES,
  LIMITS,
  cleanText,
  opportunityFields,
  applyError,
  canTransition,
  matchingSkills
} = require("../services/teamRules");

const roleLabel = (role) => (role === "supervisor" ? "supervisor" : "student");

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function person(user) {
  return user && user._id ? { id: String(user._id), name: user.name, role: roleLabel(user.role) } : null;
}

async function acceptedCounts(ids) {
  const rows = await TeamApplication.aggregate([
    { $match: { opportunity: { $in: ids }, status: "accepted" } },
    { $group: { _id: "$opportunity", count: { $sum: 1 } } }
  ]);
  return new Map(rows.map((r) => [String(r._id), r.count]));
}

function serializeOpportunity(opp, { acceptedCount = 0, viewerId, myApplication } = {}) {
  const ownerId = String(opp.owner && opp.owner._id ? opp.owner._id : opp.owner);
  return {
    id: String(opp._id),
    title: opp.title,
    description: opp.description,
    researchArea: opp.researchArea || "",
    requiredSkills: opp.requiredSkills,
    positions: opp.positions,
    acceptedCount,
    openPlaces: Math.max(0, opp.positions - acceptedCount),
    status: opp.status,
    owner: person(opp.owner) || { id: ownerId },
    isOwner: viewerId ? ownerId === String(viewerId) : false,
    myApplication: myApplication ? { id: String(myApplication._id), status: myApplication.status, statusLabel: APP_STATUSES[myApplication.status] } : null,
    createdAt: opp.createdAt,
    updatedAt: opp.updatedAt
  };
}

function serializeApplication(app, extra = {}) {
  return {
    id: String(app._id),
    opportunityId: String(app.opportunity && app.opportunity._id ? app.opportunity._id : app.opportunity),
    status: app.status,
    statusLabel: APP_STATUSES[app.status],
    motivation: app.motivation,
    decisionNote: app.decisionNote || "",
    decidedAt: app.decidedAt,
    createdAt: app.createdAt,
    updatedAt: app.updatedAt,
    ...extra
  };
}

function notFound(res) {
  return res.status(404).json({ error: "Opportunity not found." });
}

async function findOpportunity(id) {
  if (!mongoose.isValidObjectId(id)) return null;
  return TeamOpportunity.findById(id).populate("owner", "name role");
}

async function findOwned(req, res) {
  const opp = await findOpportunity(req.params.id);
  if (!opp) {
    notFound(res);
    return null;
  }
  if (String(opp.owner._id) !== String(req.user._id)) {
    res.status(403).json({ error: "Only the person who created this opportunity can change it." });
    return null;
  }
  return opp;
}

// Portfolio summary of each applicant, so the owner can judge them (feature 4 data).
async function portfolioSummaries(users) {
  const ids = users.map((u) => u._id);
  const [portfolios, profiles] = await Promise.all([
    Portfolio.find({ user: { $in: ids } }),
    SupervisorProfile.find({ user: { $in: ids } })
  ]);
  const pMap = new Map(portfolios.map((p) => [String(p.user), p]));
  const sMap = new Map(profiles.map((p) => [String(p.user), p]));
  const out = new Map();
  for (const user of users) {
    const full = serializePortfolio(user, pMap.get(String(user._id)), sMap.get(String(user._id)));
    out.set(String(user._id), {
      headline: full.headline,
      researchInterests: full.researchInterests,
      skills: full.skills,
      publications: full.publications.length,
      projects: full.projects.length,
      experience: full.experience.length
    });
  }
  return out;
}

// GET /api/teams?q=&skill=&area=&status=open|closed|all&mine=1
async function listOpportunities(req, res, next) {
  try {
    const filter = {};
    const status = String(req.query.status || "open");
    if (status === "open" || status === "closed") filter.status = status;
    if (req.query.mine === "1") filter.owner = req.user._id;
    const q = cleanText(req.query.q).slice(0, 100);
    if (q) {
      const rx = new RegExp(escapeRegex(q), "i");
      filter.$or = [{ title: rx }, { description: rx }, { researchArea: rx }, { requiredSkills: rx }];
    }
    const skill = cleanText(req.query.skill).slice(0, LIMITS.skill.max);
    if (skill) filter.requiredSkills = new RegExp(`^${escapeRegex(skill)}$`, "i");
    const area = cleanText(req.query.area).slice(0, LIMITS.researchArea.max);
    if (area) filter.researchArea = new RegExp(`^${escapeRegex(area)}$`, "i");

    const opps = await TeamOpportunity.find(filter).sort({ createdAt: -1 }).limit(200).populate("owner", "name role");
    const ids = opps.map((o) => o._id);
    const [counts, mine, facetRows] = await Promise.all([
      acceptedCounts(ids),
      TeamApplication.find({ opportunity: { $in: ids }, applicant: req.user._id }),
      TeamOpportunity.aggregate([
        { $match: { status: "open" } },
        { $unwind: "$requiredSkills" },
        { $group: { _id: { $toLower: "$requiredSkills" }, name: { $first: "$requiredSkills" }, count: { $sum: 1 } } },
        { $sort: { count: -1, name: 1 } },
        { $limit: 20 }
      ])
    ]);
    const myMap = new Map(mine.map((a) => [String(a.opportunity), a]));
    const results = opps.map((o) =>
      serializeOpportunity(o, { acceptedCount: counts.get(String(o._id)) || 0, viewerId: req.user._id, myApplication: myMap.get(String(o._id)) })
    );
    res.json({ total: results.length, results, skills: facetRows.map((r) => ({ name: r.name, count: r.count })) });
  } catch (error) {
    next(error);
  }
}

// POST /api/teams
async function createOpportunity(req, res, next) {
  try {
    const { fields, error } = opportunityFields(req.body || {});
    if (error) return res.status(400).json({ error });
    const opp = await TeamOpportunity.create({ ...fields, owner: req.user._id });
    await opp.populate("owner", "name role");
    res.status(201).json(serializeOpportunity(opp, { viewerId: req.user._id }));
  } catch (error) {
    next(error);
  }
}

// GET /api/teams/:id — the owner also gets every application with the applicant's portfolio summary.
async function getOpportunity(req, res, next) {
  try {
    const opp = await findOpportunity(req.params.id);
    if (!opp) return notFound(res);
    const isOwner = String(opp.owner._id) === String(req.user._id);
    const apps = await TeamApplication.find({ opportunity: opp._id }).sort({ createdAt: 1 }).populate("applicant", "name role email");
    const accepted = apps.filter((a) => a.status === "accepted");
    const mine = apps.find((a) => a.applicant && String(a.applicant._id) === String(req.user._id));
    const data = serializeOpportunity(opp, { acceptedCount: accepted.length, viewerId: req.user._id, myApplication: mine });
    data.members = accepted.filter((a) => a.applicant).map((a) => ({ ...person(a.applicant), since: a.decidedAt }));
    if (mine) data.myApplication = serializeApplication(mine);
    if (isOwner) {
      const summaries = await portfolioSummaries(apps.map((a) => a.applicant).filter(Boolean));
      data.applications = apps
        .filter((a) => a.applicant)
        .map((a) => {
          const portfolio = summaries.get(String(a.applicant._id));
          return serializeApplication(a, {
            applicant: { ...person(a.applicant), email: a.applicant.email },
            portfolio,
            matchingSkills: matchingSkills(opp.requiredSkills, portfolio ? portfolio.skills : [])
          });
        });
    }
    res.json(data);
  } catch (error) {
    next(error);
  }
}

// PUT /api/teams/:id
async function updateOpportunity(req, res, next) {
  try {
    const opp = await findOwned(req, res);
    if (!opp) return;
    const acceptedCount = await TeamApplication.countDocuments({ opportunity: opp._id, status: "accepted" });
    const { fields, error } = opportunityFields(req.body || {}, { partial: true, acceptedCount });
    if (error) return res.status(400).json({ error });
    Object.assign(opp, fields);
    await opp.save();
    res.json(serializeOpportunity(opp, { acceptedCount, viewerId: req.user._id }));
  } catch (error) {
    next(error);
  }
}

// PATCH /api/teams/:id/status { status: "open" | "closed" }
async function setOpportunityStatus(req, res, next) {
  try {
    const status = String((req.body && req.body.status) || "");
    if (!["open", "closed"].includes(status)) {
      return res.status(400).json({ error: "Status must be open or closed." });
    }
    const opp = await findOwned(req, res);
    if (!opp) return;
    opp.status = status;
    await opp.save();
    const acceptedCount = await TeamApplication.countDocuments({ opportunity: opp._id, status: "accepted" });
    res.json(serializeOpportunity(opp, { acceptedCount, viewerId: req.user._id }));
  } catch (error) {
    next(error);
  }
}

// DELETE /api/teams/:id — removes the opportunity and its applications.
async function deleteOpportunity(req, res, next) {
  try {
    const opp = await findOwned(req, res);
    if (!opp) return;
    await TeamApplication.deleteMany({ opportunity: opp._id });
    await TeamOpportunity.deleteOne({ _id: opp._id });
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
}

// POST /api/teams/:id/applications { motivation }
async function applyToOpportunity(req, res, next) {
  try {
    const opp = await findOpportunity(req.params.id);
    if (!opp) return notFound(res);
    const [existing, acceptedCount] = await Promise.all([
      TeamApplication.findOne({ opportunity: opp._id, applicant: req.user._id }),
      TeamApplication.countDocuments({ opportunity: opp._id, status: "accepted" })
    ]);
    const motivation = req.body ? req.body.motivation : "";
    const check = applyError({
      opportunity: { owner: opp.owner._id, status: opp.status, positions: opp.positions },
      applicantId: req.user._id,
      motivation,
      existing,
      acceptedCount
    });
    if (check.error) return res.status(check.status).json({ error: check.error });

    let app;
    if (existing) {
      // Applying again after withdrawing or leaving reopens the same application.
      Object.assign(existing, { motivation: cleanText(motivation), status: "pending", decisionNote: "", decidedAt: null });
      app = await existing.save();
    } else {
      try {
        app = await TeamApplication.create({ opportunity: opp._id, applicant: req.user._id, motivation: cleanText(motivation) });
      } catch (error) {
        if (error.code === 11000) return res.status(409).json({ error: "You have already applied. Wait for the owner's decision." });
        throw error;
      }
    }
    await notify({
      recipient: opp.owner,
      actor: req.user._id,
      type: "team_applied",
      refId: app._id,
      data: { actorName: req.user.name, teamTitle: opp.title, teamId: String(opp._id) }
    });
    res.status(201).json(serializeApplication(app, { opportunity: { id: String(opp._id), title: opp.title } }));
  } catch (error) {
    next(error);
  }
}

// GET /api/teams/applications/mine — the signed-in user's applications and memberships.
async function listMyApplications(req, res, next) {
  try {
    const apps = await TeamApplication.find({ applicant: req.user._id })
      .sort({ updatedAt: -1 })
      .populate({ path: "opportunity", populate: { path: "owner", select: "name role" } });
    const live = apps.filter((a) => a.opportunity);
    const counts = await acceptedCounts(live.map((a) => a.opportunity._id));
    res.json({
      results: live.map((a) =>
        serializeApplication(a, {
          opportunity: serializeOpportunity(a.opportunity, { acceptedCount: counts.get(String(a.opportunity._id)) || 0, viewerId: req.user._id })
        })
      )
    });
  } catch (error) {
    next(error);
  }
}

// PATCH /api/teams/applications/:appId/status { status, note }
// Owner: pending -> accepted | rejected, accepted -> removed. Applicant: pending -> withdrawn, accepted -> left.
async function updateApplicationStatus(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.appId)) {
      return res.status(404).json({ error: "Application not found." });
    }
    const app = await TeamApplication.findById(req.params.appId);
    if (!app) return res.status(404).json({ error: "Application not found." });
    const opp = await TeamOpportunity.findById(app.opportunity);
    if (!opp) return res.status(404).json({ error: "Opportunity not found." });

    const me = String(req.user._id);
    const actor = String(opp.owner) === me ? "owner" : String(app.applicant) === me ? "applicant" : null;
    if (!actor) return res.status(404).json({ error: "Application not found." });

    const to = String((req.body && req.body.status) || "");
    const move = canTransition({ actor, from: app.status, to });
    if (!move.ok) return res.status(409).json({ error: move.error });

    const note = cleanText(req.body && req.body.note);
    if (note.length > LIMITS.note.max) {
      return res.status(400).json({ error: `Note can be at most ${LIMITS.note.max} characters.` });
    }
    if (to === "accepted") {
      const acceptedCount = await TeamApplication.countDocuments({ opportunity: opp._id, status: "accepted" });
      if (acceptedCount >= opp.positions) {
        return res.status(409).json({ error: "All positions are filled. Add a position or remove a member first." });
      }
    }
    app.status = to;
    if (actor === "owner") app.decisionNote = note;
    app.decidedAt = new Date();
    await app.save();
    const team = { actorName: req.user.name, teamTitle: opp.title, teamId: String(opp._id), status: to, note };
    if (actor === "owner") {
      await notify({ recipient: app.applicant, actor: req.user._id, type: "team_decided", refId: app._id, data: team });
    } else {
      await notify({ recipient: opp.owner, actor: req.user._id, type: "team_left", refId: app._id, data: team });
    }
    res.json(serializeApplication(app));
  } catch (error) {
    next(error);
  }
}

module.exports = {
  listOpportunities,
  createOpportunity,
  getOpportunity,
  updateOpportunity,
  setOpportunityStatus,
  deleteOpportunity,
  applyToOpportunity,
  listMyApplications,
  updateApplicationStatus,
  serializeOpportunity
};
