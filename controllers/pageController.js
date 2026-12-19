function showPaperSearch(req, res) {
  res.render("paper-search", { title: "Academic Paper Search", activeNav: "search" });
}

function showLibrary(req, res) {
  res.render("library", { title: "Personal Research Library", activeNav: "library" });
}

function showLogin(req, res) {
  res.render("login", { title: "Sign in", activeNav: "" });
}

function showRegister(req, res) {
  res.render("register", { title: "Create account", activeNav: "" });
}

function showSupervisors(req, res) {
  res.render("supervisors", { title: "Find a Supervisor", activeNav: "supervisors" });
}

function showSupervision(req, res) {
  res.render("supervision", { title: "Supervision Requests", activeNav: "supervision" });
}

function showSupervisorProfile(req, res) {
  res.render("supervisor-profile", { title: "Supervisor Profile", activeNav: "supervision" });
}

function showAdmin(req, res) {
  res.render("admin", { title: "Manage Accounts", activeNav: "" });
}

function showProposals(req, res) {
  res.render("proposals", { title: "Research Proposals", activeNav: "proposals" });
}

// Feature 4: research portfolio pages
function showMyPortfolio(req, res) {
  res.render("portfolio", { title: "My Research Portfolio", activeNav: "portfolio" });
}

function showPortfolio(req, res) {
  res.render("portfolio-view", { title: "Research Portfolio", activeNav: "portfolio", portfolioId: req.params.userId });
}

function showPeople(req, res) {
  res.render("people", { title: "Browse Portfolios", activeNav: "portfolio" });
}

// Feature 8: research teams
function showTeams(req, res) {
  res.render("teams", { title: "Research Teams", activeNav: "teams" });
}

function showTeam(req, res) {
  res.render("team", { title: "Research Team", activeNav: "teams", teamId: req.params.id });
}

// Feature 11: meeting scheduler
function showMeetings(req, res) {
  res.render("meetings", { title: "Meetings", activeNav: "meetings" });
}

// Feature 12: research trend analysis
function showTrends(req, res) {
  res.render("trends", { title: "Research Trends", activeNav: "trends" });
}

// Notification center
function showNotifications(req, res) {
  res.render("notifications", { title: "Notifications", activeNav: "notifications" });
}

// Supervisor dashboard
function showDashboard(req, res) {
  res.render("dashboard", { title: "Supervisor Dashboard", activeNav: "dashboard" });
}

module.exports = {
  showPaperSearch,
  showLibrary,
  showLogin,
  showRegister,
  showSupervisors,
  showSupervision,
  showSupervisorProfile,
  showAdmin,
  showProposals,
  showMyPortfolio,
  showPortfolio,
  showPeople,
  showTeams,
  showTeam,
  showMeetings,
  showTrends,
  showNotifications,
  showDashboard
};
