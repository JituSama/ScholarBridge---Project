const { test } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const Portfolio = require("../models/Portfolio");
const { cleanTags, cleanYear, cleanUrl, entryFields, aboutFields, SECTIONS } = require("../services/portfolioRules");
const { serializePortfolio } = require("../controllers/portfolioController");

test("tags are trimmed, de-duplicated, and limited", () => {
  const opts = { max: 3, maxLength: 10, label: "skill" };
  assert.deepEqual(cleanTags(" Python ,python, SQL,, R ", opts), { error: "", list: ["Python", "SQL", "R"] });
  assert.deepEqual(cleanTags(["A", "B"], opts).list, ["A", "B"]);
  assert.match(cleanTags("a,b,c,d", opts).error, /at most 3 skills/);
  assert.match(cleanTags("way too long a skill", opts).error, /at most 10 characters/);
});

test("years are optional but must be real years", () => {
  assert.deepEqual(cleanYear("", "Year"), { error: "", year: null });
  assert.deepEqual(cleanYear("2024", "Year"), { error: "", year: 2024 });
  assert.match(cleanYear("24.5", "Year").error, /Year must be a year/);
  assert.match(cleanYear(1800, "Start year").error, /Start year/);
});

test("links accept http(s) and bare DOIs only", () => {
  assert.equal(cleanUrl("").url, "");
  assert.equal(cleanUrl("10.1145/3292500.3330701").url, "https://doi.org/10.1145/3292500.3330701");
  assert.equal(cleanUrl("www.example.com").url, "https://www.example.com");
  assert.equal(cleanUrl("https://github.com/x/y").url, "https://github.com/x/y");
  assert.ok(cleanUrl("javascript:alert(1)").error);
  assert.ok(cleanUrl("not a link").error);
});

test("publication, project, and experience entries are validated", () => {
  assert.deepEqual(SECTIONS, ["publications", "projects", "experience"]);
  assert.match(entryFields("awards", {}).error, /Unknown/);
  assert.match(entryFields("publications", { title: "  " }).error, /Title is required/);

  const pub = entryFields("publications", { title: " Bangla NER ", venue: "ACL", year: "2023", url: "10.1234/abc", extra: "ignored" });
  assert.deepEqual(pub, {
    error: "",
    fields: { title: "Bangla NER", authors: "", venue: "ACL", year: 2023, url: "https://doi.org/10.1234/abc" }
  });
  assert.match(entryFields("publications", { title: "X", url: "ftp://files" }).error, /Link must be/);

  const proj = entryFields("projects", { title: "Crop disease app", startYear: 2024, endYear: "" });
  assert.equal(proj.error, "");
  assert.equal(proj.fields.endYear, null);
  assert.match(entryFields("projects", { title: "X", startYear: 2024, endYear: 2022 }).error, /End year cannot be before/);

  assert.match(entryFields("experience", { title: "Research Assistant" }).error, /Organization is required/);
  const exp = entryFields("experience", { title: "Research Assistant", organization: "BRACU", startYear: "2025" });
  assert.equal(exp.error, "");
  assert.equal(exp.fields.organization, "BRACU");
  assert.match(entryFields("experience", { title: "x".repeat(121), organization: "BRACU" }).error, /at most 120/);
});

test("about section cleans interests and skills", () => {
  const { error, fields } = aboutFields({ headline: " CSE student ", researchInterests: "NLP, nlp, Vision", skills: ["Python"] });
  assert.equal(error, "");
  assert.deepEqual(fields, { headline: "CSE student", bio: "", researchInterests: ["NLP", "Vision"], skills: ["Python"] });
  const sixteen = Array.from({ length: 16 }, (_, i) => `Area ${i}`);
  assert.match(aboutFields({ researchInterests: sixteen }).error, /at most 15 research interests/);
});

test("supervisor portfolios take interests and bio from the supervisor profile", () => {
  const userId = new mongoose.Types.ObjectId();
  const portfolio = new Portfolio({
    user: userId,
    headline: "Professor of CSE",
    researchInterests: ["stale"],
    bio: "stale",
    skills: ["Teaching"],
    publications: [
      { title: "Old", year: 2015 },
      { title: "New", year: 2023 }
    ]
  });
  const profile = { researchAreas: ["NLP"], bio: "Works on NLP.", department: "CSE", designation: "Professor", acceptingStudents: true };

  const sup = serializePortfolio({ _id: userId, name: "Dr. Ahmed", role: "supervisor" }, portfolio, profile);
  assert.equal(sup.role, "supervisor");
  assert.deepEqual(sup.researchInterests, ["NLP"]);
  assert.equal(sup.bio, "Works on NLP.");
  assert.equal(sup.supervisor.department, "CSE");
  assert.deepEqual(sup.publications.map((p) => p.title), ["New", "Old"]);
  assert.ok(sup.publications[0].id);

  const stu = serializePortfolio({ _id: userId, name: "Student", role: "user" }, portfolio, null);
  assert.equal(stu.role, "student");
  assert.deepEqual(stu.researchInterests, ["stale"]);
  assert.equal(stu.supervisor, null);

  const empty = serializePortfolio({ _id: userId, name: "New", role: "user" }, null, null);
  assert.deepEqual(empty.projects, []);
  assert.equal(empty.headline, "");
});
