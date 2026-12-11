function listUsers(req, res) {
  res.render("users", { title: "Users", users: [] });
}

module.exports = { listUsers };
