const express = require("express");
const { showHome } = require("../controllers/homeController");
const { showPaperSearch, showLibrary, showLogin, showRegister, ...supervisionPages } = require("../controllers/pageController");
const userRoutes = require("./userRoutes");
const authRoutes = require("./authRoutes");
const paperRoutes = require("./paperRoutes");
const libraryRoutes = require("./libraryRoutes");
const adminRoutes = require("./adminRoutes");

const router = express.Router();

router.get("/", showHome);
router.get("/search", showPaperSearch);
router.get("/library", showLibrary);
router.get("/login", showLogin);
router.get("/register", showRegister);
router.use("/users", userRoutes);
router.use("/api/auth", authRoutes);
router.use("/api/papers", paperRoutes);
router.use("/api/library", libraryRoutes);
router.use("/api/admin", adminRoutes);

// Feature 7: supervisors and supervision requests
const supervisorRoutes = require("./supervisorRoutes");
const supervisionRoutes = require("./supervisionRoutes");

router.get("/supervisors", supervisionPages.showSupervisors);
router.get("/supervision", supervisionPages.showSupervision);
router.get("/supervisor-profile", supervisionPages.showSupervisorProfile);
router.get("/admin", supervisionPages.showAdmin);
router.use("/api/supervisors", supervisorRoutes);
router.use("/api/supervision-requests", supervisionRoutes);

// Feature 3: research proposal submission
const proposalRoutes = require("./proposalRoutes");

router.get("/proposals", supervisionPages.showProposals);
router.use("/api/proposals", proposalRoutes);

// Feature 4: research portfolio (students and supervisors)
const portfolioRoutes = require("./portfolioRoutes");

router.get("/portfolio", supervisionPages.showMyPortfolio);
router.get("/portfolio/:userId", supervisionPages.showPortfolio);
router.get("/people", supervisionPages.showPeople);
router.use("/api/portfolios", portfolioRoutes);

// Feature 8: research team opportunities and membership requests
const teamRoutes = require("./teamRoutes");

router.get("/teams", supervisionPages.showTeams);
router.get("/teams/:id", supervisionPages.showTeam);
router.use("/api/teams", teamRoutes);

// Feature 11: meeting scheduler with Google sign-in, Google Calendar and Google Meet
const meetingRoutes = require("./meetingRoutes");
const googleRoutes = require("./googleRoutes");

router.get("/meetings", supervisionPages.showMeetings);
router.use("/auth/google", googleRoutes.pages);
router.use("/api/google", googleRoutes.api);
router.use("/api/meetings", meetingRoutes);

// Feature 12: research trend analysis (OpenAlex yearly counts)
const trendRoutes = require("./trendRoutes");

router.get("/trends", supervisionPages.showTrends);
router.use("/api/trends", trendRoutes);

// Notification center: one inbox behind the navbar bell, with optional email alerts
const notificationRoutes = require("./notificationRoutes");

router.get("/notifications", supervisionPages.showNotifications);
router.use("/api/notifications", notificationRoutes);

// Supervisor dashboard: supervised students, their proposals, meetings and thesis milestones
const dashboardRoutes = require("./dashboardRoutes");
const milestoneRoutes = require("./milestoneRoutes");

router.get("/dashboard", supervisionPages.showDashboard);
router.use("/api/dashboard", dashboardRoutes);
router.use("/api/milestones", milestoneRoutes);

module.exports = router;
