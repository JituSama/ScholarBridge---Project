require("dotenv").config();

const express = require("express");
const path = require("path");
const connectDB = require("./config/db");
const { sanitizeErrorMessage } = connectDB;
const routes = require("./routes");

const app = express();
const port = process.env.PORT || 3000;

app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, "public")));
app.use(routes);

app.use((req, res) => {
  if (req.path.startsWith("/api/")) {
    return res.status(404).json({ error: "Not found." });
  }
  res.status(404).render("error", { title: "Not Found", statusCode: 404, message: "Page not found." });
});

app.use((error, req, res, _next) => {
  console.error(error.name || "Error", sanitizeErrorMessage(error));
  if (error.name === "CastError") {
    error.statusCode = 400;
    error.message = "Invalid id.";
  }
  if (error.name === "ValidationError") {
    error.statusCode = 400;
    error.message = Object.values(error.errors || {}).map((item) => item.message).join(" ") || "Invalid data.";
  }
  const status = error.statusCode || 500;
  const publicMessage = status >= 500 ? "Something went wrong." : error.message;
  if (req.path.startsWith("/api/")) {
    return res.status(status).json({ error: publicMessage });
  }
  res.status(status >= 500 ? 500 : status).render("error", {
    title: "Error",
    statusCode: status >= 500 ? 500 : status,
    message: publicMessage
  });
});

async function startServer() {
  try {
    await connectDB();
    app.listen(port, () => console.log(`Server running at http://localhost:${port}`));
    // Notification center: 24-hour meeting reminders (only when the server really runs, never in tests).
    require("./services/reminderService").startReminderTimer();
  } catch (error) {
    console.error(`Unable to start server: ${sanitizeErrorMessage(error)}`);
    process.exitCode = 1;
  }
}

if (require.main === module) {
  startServer();
}

module.exports = app;
