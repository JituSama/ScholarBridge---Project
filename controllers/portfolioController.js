const mongoose = require("mongoose");
const User = require("../models/User");
const Portfolio = require("../models/Portfolio");
const SupervisorProfile = require("../models/SupervisorProfile");
const { SECTIONS, MAX_ENTRIES, entryFields, aboutFields } = require("../services/portfolioRules");

// Feature 4: research portfolio for students and supervisors.
// A supervisor's research interests and bio come from SupervisorProfile, which
// the Supervisors page and supervision requests already use.

const PORTFOLIO_ROLES = ["user", "supervisor"];

function roleLabel(role) {
  return role === "supervisor" ? "supervisor" : "student";
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Newest first: entries with no year sort last.
function byYearDesc(a, b) {
  const ay = a.endYear || a.year || a.startYear || 0;
  const by = b.endYear || b.year || b.startYear || 0;
  return by - ay;
}

function entryJSON(entry) {
  const plain = entry.toObject ? entry.toObject() : { ...entry };
  plain.id = String(plain._id);
  delete plain._id;
  return plain;
}

function serializePortfolio(user, portfolio, supervisorProfile) {
  const p = portfolio || {};
  const isSupervisor = user.role === "supervisor";
  const sp = supervisorProfile || {};
  const list = (section) => (p[section] || []).map(entryJSON).sort(byYearDesc);
  return {
    id: String(user._id),
    name: user.name,
    role: roleLabel(user.role),
    headline: p.headline || "",
    bio: isSupervisor ? sp.bio || "" : p.bio || "",
    researchInterests: isSupervisor ? sp.researchAreas || [] : p.researchInterests || [],
    skills: p.skills || [],
    publications: list("publications"),
    projects: list("projects"),
    experience: list("experience"),
    supervisor: isSupervisor
      ? {
          designation: sp.designation || "",
          department: sp.department || "",
          officeLocation: sp.officeLocation || "",
          acceptingStudents: sp.acceptingStudents !== false
        }
      : null,
    updatedAt: p.updatedAt || null
  };
}

async function loadPortfolio(user) {
  const [portfolio, profile] = await Promise.all([
    Portfolio.findOne({ user: user._id }),
    user.role === "supervisor" ? SupervisorProfile.findOne({ user: user._id }) : null
  ]);
  return serializePortfolio(user, portfolio, profile);
}

async function ensurePortfolio(userId) {
  return Portfolio.findOneAndUpdate(
    { user: userId },
    { $setOnInsert: { user: userId } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
}

function portfolioOwner(req, res) {
  if (!PORTFOLIO_ROLES.includes(req.user.role)) {
    res.status(403).json({ error: "Only student and supervisor accounts have a research portfolio." });
    return false;
  }
  return true;
}

async function getMyPortfolio(req, res, next) {
  try {
    if (!portfolioOwner(req, res)) return;
    res.json({ portfolio: await loadPortfolio(req.user) });
  } catch (error) {
    next(error);
  }
}

async function updateAbout(req, res, next) {
  try {
    if (!portfolioOwner(req, res)) return;
    const { error, fields } = aboutFields(req.body || {});
    if (error) {
      return res.status(400).json({ error });
    }
    const { headline, bio, researchInterests, skills } = fields;
    if (req.user.role === "supervisor") {
      await SupervisorProfile.findOneAndUpdate(
        { user: req.user._id },
        { $set: { researchAreas: researchInterests, bio }, $setOnInsert: { user: req.user._id } },
        { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
      );
      await Portfolio.findOneAndUpdate(
        { user: req.user._id },
        { $set: { headline, skills }, $setOnInsert: { user: req.user._id } },
        { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
      );
    } else {
      await Portfolio.findOneAndUpdate(
        { user: req.user._id },
        { $set: fields, $setOnInsert: { user: req.user._id } },
        { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
      );
    }
    res.json({ portfolio: await loadPortfolio(req.user) });
  } catch (error) {
    next(error);
  }
}

function sectionParam(req, res) {
  const section = req.params.section;
  if (!SECTIONS.includes(section)) {
    res.status(404).json({ error: "Unknown portfolio section." });
    return null;
  }
  return section;
}

async function addEntry(req, res, next) {
  try {
    if (!portfolioOwner(req, res)) return;
    const section = sectionParam(req, res);
    if (!section) return;
    const { error, fields } = entryFields(section, req.body || {});
    if (error) {
      return res.status(400).json({ error });
    }
    const portfolio = await ensurePortfolio(req.user._id);
    if (portfolio[section].length >= MAX_ENTRIES) {
      return res.status(400).json({ error: `You can add at most ${MAX_ENTRIES} entries to this section.` });
    }
    portfolio[section].push(fields);
    await portfolio.save();
    const entry = portfolio[section][portfolio[section].length - 1];
    res.status(201).json({ entry: entryJSON(entry), portfolio: await loadPortfolio(req.user) });
  } catch (error) {
    next(error);
  }
}

async function findEntry(req, res, section) {
  const portfolio = await Portfolio.findOne({ user: req.user._id });
  const entry =
    portfolio && mongoose.Types.ObjectId.isValid(req.params.entryId) ? portfolio[section].id(req.params.entryId) : null;
  if (!entry) {
    res.status(404).json({ error: "Entry not found." });
    return {};
  }
  return { portfolio, entry };
}

async function updateEntry(req, res, next) {
  try {
    if (!portfolioOwner(req, res)) return;
    const section = sectionParam(req, res);
    if (!section) return;
    const { error, fields } = entryFields(section, req.body || {});
    if (error) {
      return res.status(400).json({ error });
    }
    const { portfolio, entry } = await findEntry(req, res, section);
    if (!entry) return;
    entry.set(fields);
    await portfolio.save();
    res.json({ entry: entryJSON(entry), portfolio: await loadPortfolio(req.user) });
  } catch (error) {
    next(error);
  }
}

async function deleteEntry(req, res, next) {
  try {
    if (!portfolioOwner(req, res)) return;
    const section = sectionParam(req, res);
    if (!section) return;
    const { portfolio, entry } = await findEntry(req, res, section);
    if (!entry) return;
    entry.deleteOne();
    await portfolio.save();
    res.json({ portfolio: await loadPortfolio(req.user) });
  } catch (error) {
    next(error);
  }
}

// Any signed-in account can view a student's or supervisor's portfolio.
async function getPortfolio(req, res, next) {
  try {
    const id = req.params.userId;
    const user = mongoose.Types.ObjectId.isValid(id) ? await User.findById(id).select("name role") : null;
    if (!user || !PORTFOLIO_ROLES.includes(user.role)) {
      return res.status(404).json({ error: "Portfolio not found." });
    }
    res.json({ portfolio: await loadPortfolio(user), isOwner: String(user._id) === String(req.user._id) });
  } catch (error) {
    next(error);
  }
}

// Directory of portfolios: search by name, headline, research interests, skills.
async function listPortfolios(req, res, next) {
  try {
    const q = String(req.query.q || "").trim().slice(0, 100);
    const roleQuery = String(req.query.role || "");
    const filter = {
      role: roleQuery === "student" ? "user" : roleQuery === "supervisor" ? "supervisor" : { $in: PORTFOLIO_ROLES }
    };

    if (q) {
      const pattern = new RegExp(escapeRegex(q), "i");
      const [portfolioUsers, profileUsers] = await Promise.all([
        Portfolio.distinct("user", {
          $or: [{ headline: pattern }, { researchInterests: pattern }, { skills: pattern }]
        }),
        SupervisorProfile.distinct("user", { $or: [{ researchAreas: pattern }, { department: pattern }] })
      ]);
      filter.$or = [{ name: pattern }, { _id: { $in: [...portfolioUsers, ...profileUsers] } }];
    }

    const users = await User.find(filter).select("name role").sort({ name: 1 }).limit(50);
    const ids = users.map((u) => u._id);
    const [portfolios, profiles] = await Promise.all([
      Portfolio.find({ user: { $in: ids } }),
      SupervisorProfile.find({ user: { $in: ids } })
    ]);
    const portfolioBy = new Map(portfolios.map((p) => [String(p.user), p]));
    const profileBy = new Map(profiles.map((p) => [String(p.user), p]));

    const results = users.map((user) => {
      const full = serializePortfolio(user, portfolioBy.get(String(user._id)), profileBy.get(String(user._id)));
      return {
        id: full.id,
        name: full.name,
        role: full.role,
        headline: full.headline,
        department: full.supervisor ? full.supervisor.department : "",
        researchInterests: full.researchInterests.slice(0, 8),
        skills: full.skills.slice(0, 8),
        counts: {
          publications: full.publications.length,
          projects: full.projects.length,
          experience: full.experience.length
        }
      };
    });
    res.json({ total: results.length, results });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getMyPortfolio,
  updateAbout,
  addEntry,
  updateEntry,
  deleteEntry,
  getPortfolio,
  listPortfolios,
  serializePortfolio,
  ensurePortfolio
};
