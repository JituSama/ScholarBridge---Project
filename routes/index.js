const express = require("express");
const { showHome } = require("../controllers/homeController");
const { showPaperSearch, showLibrary, showLogin, showRegister } = require("../controllers/pageController");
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

module.exports = router;
