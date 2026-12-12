# ScholarBridge (Express MVC)

Module 1 adds academic paper search (OpenAlex, server-side) and a personal research library on top of the Express MVC boilerplate.

## MVC in this project

- **Model:** `models/` — `User` (reused), `Paper`, `Collection`, `SavedPaper`
- **View:** EJS in `views/` — paper search and library keep the original Paper Search visual design
- **Controller:** `controllers/` — pages, auth, papers, library
- **Service:** `services/openAlexService.js` — OpenAlex HTTP and mapping (not called from the browser)

```text
Browser → Route → Controller → Model or OpenAlex → JSON or EJS
```

## Setup

```bash
npm install
copy .env.example .env
```

Fill `.env` using [../docs/ATLAS_SETUP.md](../docs/ATLAS_SETUP.md). Never commit `.env`.

```env
PORT=3000
MONGODB_URI=mongodb+srv://<USERNAME>:<PASSWORD>@<CLUSTER>.mongodb.net/scholarbridge?retryWrites=true&w=majority
JWT_SECRET=<LONG_RANDOM_STRING>
OPENALEX_MAILTO=<YOUR_EMAIL>
# Optional but recommended: a free key from https://openalex.org/settings/api.
# Without it, OpenAlex allows only about 100 searches a day shared by everyone on your network.
OPENALEX_API_KEY=<YOUR_FREE_OPENALEX_KEY>
```

The server starts only after MongoDB connects.

## Run

```bash
npm start
npm run dev
npm test
```

Open:

- `http://localhost:3000/search` — Academic Paper Search
- `http://localhost:3000/library` — Personal Research Library

Create an account with **Sign in → Create account**, then search and bookmark papers.

API details: [../docs/MODULE1_API.md](../docs/MODULE1_API.md)

## Tests

`npm test` runs Node's built-in test runner. Mapper/auth tests do not need MongoDB. Live OpenAlex is attempted and skipped if the network blocks it. Live Atlas tests are not run until you set `MONGODB_URI`.

## Boilerplate credit

Original Express MVC boilerplate by **Pollock Nag**.

## Feature 7: Supervision requests

Roles are `user` (student), `supervisor` (professor), and `admin`. Sign-up asks "I am a Student / Supervisor" and creates that account type; a new supervisor goes straight to `/supervisor-profile`. Sign-up never creates an admin. An admin can still change roles at `/admin` (or `PATCH /api/admin/users/:id/role`), and `npm run seed` creates a supervisor when `SEED_SUPERVISOR_NAME`, `SEED_SUPERVISOR_EMAIL`, and `SEED_SUPERVISOR_PASSWORD` are set in `.env`.

Pages:

- `/supervisors` — browse professors, search by name or department, filter by research area, and send a supervision request: pick one of the professor's research areas and write a message about your research interests (students only)
- `/supervision` — students track their requests and read the decision; professors accept or reject requests with an optional note. The navbar bell shows a professor's pending count.
- `/supervisor-profile` — professors edit designation, department, research areas, bio, office, maximum students, and whether they accept new requests
- `/admin` — admins change account roles

Rules:

- One open request per student and professor (a database index enforces it). A student can have at most 5 pending requests.
- Professors accept or reject; students can withdraw a pending request. Decisions are final.
- A student has one supervisor. When a request is accepted, the student's other pending requests close automatically and they cannot send new ones.
- A professor cannot accept more students than their maximum.

`SupervisorProfile` is the professor part of a research profile. Feature 4 (research portfolio) can extend it with skills, publications, projects, and experience.

API:

| Method | Path | Who |
| --- | --- | --- |
| GET | `/api/supervisors?q=&area=` and `/api/supervisors/:id` | anyone |
| GET, PUT | `/api/supervisors/me/profile` | supervisor |
| GET | `/api/supervision-requests?status=` and `/api/supervision-requests/summary` | signed in |
| POST | `/api/supervision-requests` `{ supervisorId, researchArea, message }` | student |
| PATCH | `/api/supervision-requests/:id/status` `{ status, note }` | the student or professor on it |
| PATCH | `/api/admin/users/:id/role` `{ role }` | admin |

`tests/supervision-flow.test.js` runs the whole flow over HTTP against a real MongoDB when `TEST_MONGODB_URI` points to a throwaway database (it drops that database):

```bash
TEST_MONGODB_URI=mongodb://127.0.0.1:27017/scholarbridge_test npm test
```

## Feature 3: Research proposal submission

`/proposals` (navbar **My Proposals**):

- **Students** create a proposal with a title, research problem, objectives, methodology, and expected outcome. Drafts can be incomplete and saved any time; drafts can be edited or deleted.
- **Submit** sends the proposal to the student's accepted supervisor from feature 7. A student without an accepted supervisor can write drafts but cannot submit. Every section needs at least 30 characters before submitting.
- **Supervisors** see proposals their students have sent (drafts stay private), and accept, reject, or request a revision with written feedback. Feedback is required for a revision or a rejection.
- A student can edit and resubmit a proposal marked Revision Required. Accepted and Rejected are final. Each card keeps a history of every status change and note.

Statuses: Draft → Submitted → Revision Required / Accepted / Rejected (Revision Required → Submitted again).

Code: `models/ResearchProposal.js`, `services/proposalRules.js` (rules, unit tested), `controllers/proposalController.js`, `routes/proposalRoutes.js`, `views/proposals.ejs`, `public/js/proposals.js`.

| Method | Path | Who |
| --- | --- | --- |
| GET | `/api/proposals?view=mine\|review&status=` and `/api/proposals/:id` | signed in (own, or sent to you) |
| POST | `/api/proposals` `{ title, researchProblem, objectives, methodology, expectedOutcome }` | student |
| PUT | `/api/proposals/:id` (same body) | the student, while Draft or Revision Required |
| DELETE | `/api/proposals/:id` | the student, Draft only |
| POST | `/api/proposals/:id/submit` | the student |
| PATCH | `/api/proposals/:id/review` `{ status: accepted\|rejected\|revision_required, feedback }` | the supervisor it was sent to |

Tests: `tests/proposals.test.js` (rules, no database) and `tests/proposal-flow.test.js` (full HTTP flow; runs with `TEST_MONGODB_URI` and uses its own `<name>_proposals` database).

## Feature 4: Research portfolio

Every student and supervisor account has one reusable research portfolio.

- `/portfolio` (navbar **Portfolio**) — edit your headline, research interests, skills, and bio, and add, edit, or delete publications, projects, and experience entries.
- `/portfolio/:userId` — read-only view of anyone's portfolio. The Requests page links each student's portfolio so a supervisor can check qualifications before accepting, and the Supervisors page links each professor's portfolio.
- `/people` — search portfolios by name, research interest, or skill, and filter to students or supervisors (up to 50 results).
- Portfolios are visible to any signed-in account and never show email addresses.
- For supervisors, research interests and bio are the same data as the supervisor profile's research areas and bio (`SupervisorProfile`), so editing either page updates both. Designation, department, office, and student limit stay on `/supervisor-profile`.
- Links accept `http(s)` URLs or a bare DOI (turned into a `https://doi.org/` link). Years are optional; an empty end year shows as "Present". Up to 50 entries per section, 15 research interests, and 30 skills.

Code: `models/Portfolio.js`, `services/portfolioRules.js` (validation, unit tested), `controllers/portfolioController.js`, `routes/portfolioRoutes.js`, `views/portfolio.ejs`, `views/portfolio-view.ejs`, `views/people.ejs`, `public/js/portfolio-render.js`, `public/js/portfolio.js`, `public/js/portfolio-view.js`, `public/js/people.js`.

| Method | Path | Who |
| --- | --- | --- |
| GET, PUT | `/api/portfolios/me` `{ headline, bio, researchInterests, skills }` | student or supervisor |
| POST | `/api/portfolios/me/:section` (`publications`, `projects`, `experience`) | owner |
| PUT, DELETE | `/api/portfolios/me/:section/:entryId` | owner |
| GET | `/api/portfolios?q=&role=student\|supervisor` and `/api/portfolios/:userId` | signed in |

`tests/portfolio.test.js` covers the validation rules; `tests/portfolio-flow.test.js` runs the whole flow over HTTP when `TEST_MONGODB_URI` is set (it uses its own `_portfolio` database).
