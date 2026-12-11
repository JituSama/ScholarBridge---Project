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

module.exports = { showPaperSearch, showLibrary, showLogin, showRegister };
