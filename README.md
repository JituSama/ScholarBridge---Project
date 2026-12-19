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

## Feature 11: Meeting scheduler (Google Calendar + Google Meet)

Students book meetings with their accepted supervisor; confirmed meetings become Google Calendar events with a Google Meet link. This is the project's second external API (the first is OpenAlex).

- `/meetings` (navbar **Meetings**). Supervisors set **My weekly hours** (days, time windows, 15–60 minute meetings, office room). Students see their supervisor's free slots week by week and book one with a topic, an optional note, and **Online (Google Meet)** or **In person**.
- Supervisors **confirm** or **decline** (with a note). Either side can **propose a new time** (students pick a free slot, supervisors any time); the other side accepts it (the meeting is then confirmed) or keeps the current time. Either side can **cancel** before the start.
- Only a student and their **accepted** supervisor can meet. No double booking (unique index plus an overlap check), 1 hour to 60 days ahead, at most 5 pending requests per student. Times are Asia/Dhaka.
- **Continue with Google** on `/login` and `/register` (email and password still work). A new Google user chooses Student or Supervisor first. Accounts made with a password can link Google with **Connect Google** on `/meetings`.
- When a meeting is confirmed, the event is created on the **supervisor's** Google Calendar with the student invited (`sendUpdates=all`), so both get the invite and reminders (email 1 day before, pop-up 30 minutes before). A new time moves the event; cancelling deletes it. Online meetings need the supervisor's Google connected; if Google fails the meeting still saves and shows a **Retry** button.
- Google refresh tokens are stored encrypted (AES-256-GCM, key from `JWT_SECRET` or `GOOGLE_TOKEN_KEY`) in `GoogleAccount` and never sent to the browser.
- The bell counts supervision requests plus meetings waiting for your answer.

Google setup (once, free): in Google Cloud Console create a project, enable **Google Calendar API**, set up the OAuth consent screen (External, Testing, add your test Gmail accounts), and create a **Web application** OAuth client with the redirect URI `http://localhost:<PORT>/auth/google/callback`. Then add to `.env`:

```env
GOOGLE_CLIENT_ID=<CLIENT_ID>.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=<CLIENT_SECRET>
GOOGLE_REDIRECT_URI=http://localhost:<PORT>/auth/google/callback
```

In Testing mode Google ends calendar access after 7 days; users then click **Reconnect Google** on `/meetings`.

Code: `models/Meeting.js`, `models/GoogleAccount.js`, `services/availabilityService.js`, `services/meetingRules.js`, `services/googleService.js` (OAuth + Calendar REST calls with `fetch`, no extra package), `controllers/meetingController.js`, `controllers/googleAuthController.js`, `routes/meetingRoutes.js`, `routes/googleRoutes.js`, `views/meetings.ejs`, `views/google-done.ejs`, `public/js/meetings.js`.

| Method | Path | Who |
| --- | --- | --- |
| GET | `/auth/google?intent=login\|register&role=user\|supervisor`, `/auth/google/callback` | browser |
| GET, PUT | `/api/meetings/availability` `{ slotMinutes, availability, officeLocation }` | supervisor |
| GET | `/api/meetings/slots?from=YYYY-MM-DD&days=7` | student |
| POST | `/api/meetings` `{ startAt, topic, note, mode }` | student |
| GET | `/api/meetings`, `/api/meetings/summary` | signed in |
| PATCH | `/api/meetings/:id/status` `{ status: confirmed\|declined\|cancelled, note }` | participant |
| POST | `/api/meetings/:id/reschedule` `{ startAt, note }`, `/api/meetings/:id/reschedule/respond` `{ accept }`, `/api/meetings/:id/sync` | participant |
| GET, POST, DELETE | `/api/google/status`, `/api/google/connect-url`, `/api/google/connection` | signed in |

`tests/meetings.test.js` covers slots, rules and the Google helpers; `tests/meetings-flow.test.js` runs Google sign-in and the whole booking flow against a fake Google when `TEST_MONGODB_URI` is set (database `_meetings`).

## Feature 12: Research trend analysis

- `/trends` (navbar **Trends**, sign-in required). Type a topic, pick the last **5, 10 or 20 years**, and see a line chart of papers per year from OpenAlex, with a year-by-year table and **% change** from the year before.
- Summary per topic: total papers, peak year, average yearly growth, latest change, and a plain label (Growing fast, Growing, Steady, Declining).
- **Compare** up to 3 topics on the same chart. The current year is shown dashed as "so far" and left out of the growth numbers.
- **Save topic** keeps it under **My saved topics** (up to 30, private). Click to reopen, **+** to add it to the comparison, **×** to remove. **Search papers on this topic** opens the paper search with the topic filled in.
- One OpenAlex request per topic (`group_by=publication_year`), cached for an hour to save the daily OpenAlex budget.

Code: `models/SavedTopic.js`, `services/trendRules.js`, `yearlyCounts` in `services/openAlexService.js`, `controllers/trendController.js`, `routes/trendRoutes.js`, `views/trends.ejs`, `public/js/trends.js`.

| Method | Path | Who |
| --- | --- | --- |
| GET | `/api/trends?topic=...&topic=...&years=5\|10\|20` | signed in |
| GET, POST, DELETE | `/api/trends/saved`, `/api/trends/saved/:id` | signed in |

`tests/trends.test.js` covers the maths and the OpenAlex request; `tests/trends-flow.test.js` runs the API and saved topics when `TEST_MONGODB_URI` is set (database `_trends`).

## Notification center

- The navbar bell shows the number of **unread notifications**. Click it for the latest 8 (each opens its page and is marked read), **Mark all as read**, or **See all notifications**.
- `/notifications`: the full inbox with **All / Unread**, a filter per category (Proposals, Supervision, Meetings, Teams, Milestones), mark read or unread, delete, and pages of 20. Notifications are removed automatically after 90 days.
- Notified events: proposal submitted / reviewed; supervision request sent, accepted, rejected, withdrawn (and closed automatically when another supervisor accepts); meeting requested, confirmed, declined, cancelled, new time proposed / accepted / rejected, and a **reminder about 24 hours before** a confirmed meeting; team application sent, accepted, rejected, removed, withdrawn, left. Nobody is notified about their own action.
- **Email alerts** are off by default. On `/notifications` each user can switch them on and pick categories. Emails go only to the recipient's own address and are sent in the background; a mail problem never blocks the action.

Email setup (optional, free): use a Gmail account made for ScholarBridge, turn on 2-Step Verification, create an **App password** (Google Account > Security > App passwords), then add to `.env`:

```env
EMAIL_USER=<SCHOLARBRIDGE_GMAIL>@gmail.com
EMAIL_APP_PASSWORD=<16_CHARACTER_APP_PASSWORD>
EMAIL_FROM_NAME=ScholarBridge
APP_URL=http://localhost:<PORT>
```

Without these keys the app only sends in-app notifications. Run `npm install` once after pulling, for the `nodemailer` package.

Code: `models/Notification.js`, `services/notificationRules.js` (message text, preferences), `services/notificationService.js` (`notify()` used by the proposal, supervision, meeting and team controllers), `services/emailService.js` (Nodemailer + Gmail), `services/reminderService.js` (24-hour meeting reminders every 10 minutes, started in `app.js`), `controllers/notificationController.js`, `routes/notificationRoutes.js`, `views/notifications.ejs`, `public/js/notifications.js`; bell panel in `views/partials/sb-nav.ejs` and `public/js/sb-api.js`.

| Method | Path | Who |
| --- | --- | --- |
| GET | `/api/notifications?unread=1&category=meetings&page=1&limit=20` | signed in |
| GET | `/api/notifications/unread-count` | signed in |
| PATCH | `/api/notifications/:id/read` `{ read: true\|false }` | recipient |
| POST | `/api/notifications/read-all` `{ category? }` | signed in |
| DELETE | `/api/notifications/:id` | recipient |
| GET, PUT | `/api/notifications/preferences` `{ email, categories: { meetings: false } }` | signed in |

`tests/notifications.test.js` covers the messages, preferences and email text; `tests/notifications-flow.test.js` runs every event, the inbox tools, reminders and email (with a fake mail server) when `TEST_MONGODB_URI` is set (database `_notifications`).

## Navbar

Pages are grouped into four menus so the bar stays short: **Research** (Search papers, Saved papers, Trends), **My Thesis** (Proposals, Meetings, and Supervisor dashboard for supervisors), **Supervision** (Find a supervisor, Supervision requests) and **Network** (My portfolio, Browse portfolios, Research teams). The menu of the current page is highlighted. On narrow screens the menus fold into a ☰ button.

## Supervisor dashboard

- `/dashboard` (menu **My Thesis > Supervisor dashboard**, supervisors only). Supervisors land here after signing in; students land on paper search as before.
- **Needs my attention**: proposals to review, meetings to answer (new requests and new times the student proposed), new supervision requests, milestones to confirm, overdue milestones.
- **My students** table: one row per accepted student with research area, latest proposal and its status (drafts show only as "Draft", never their text), next meeting, meetings held, a progress bar, the next milestone with its due date, and last activity. Search by name, filter by proposal status, sort by name, progress, next meeting or last activity, **Needs attention** filter, and **Export CSV**.
- **Next 7 days**: all meetings with your students this week, with a Join Google Meet button for online ones.
- Click a student for the side panel: their **milestones** (add, edit, delete, reorder, set status, Confirm, or one click **Add standard thesis milestones**: Topic finalised, Literature review, Proposal accepted, Methodology, Data collection / implementation, Results, Draft report, Final submission), their proposal history with feedback, and their meetings.
- Capacity shows "4 of 5 students" from the supervisor profile.
- Students see **My thesis progress** at the top of **My Proposals**: their milestones, due dates and progress. They can Start a milestone or **Mark done** with a note; the supervisor confirms or reopens it.
- Milestone statuses: Not started, In progress, Done (waiting for confirmation), Confirmed. Overdue is worked out from the due date (Bangladesh date). Progress = confirmed + half of done, out of all milestones. Up to 20 milestones per student.
- Notifications (category Milestones): milestones added, marked done, confirmed, reopened, due in 2 days or less (student), and overdue (student and supervisor), each reminder sent once per due date by the same 10-minute timer as meeting reminders.

Code: `models/Milestone.js`, `services/milestoneRules.js`, `services/dashboardService.js` (grouped queries for all students, CSV), `controllers/milestoneController.js`, `controllers/dashboardController.js`, `routes/milestoneRoutes.js`, `routes/dashboardRoutes.js`, `views/dashboard.ejs`, `public/js/dashboard.js`, `public/js/my-progress.js` (student card on `views/proposals.ejs`).

| Method | Path | Who |
| --- | --- | --- |
| GET | `/api/dashboard`, `/api/dashboard/students/:studentId`, `/api/dashboard/export.csv` | supervisor |
| GET | `/api/milestones?student=ID` (supervisor) or `/api/milestones` (student's own) | signed in |
| POST | `/api/milestones` `{ student, title, dueDate, note }`, `/api/milestones/template` `{ student }` | supervisor |
| PUT, DELETE | `/api/milestones/:id` `{ title, dueDate, note }` | supervisor |
| PUT | `/api/milestones/reorder` `{ student, ids }` | supervisor |
| PATCH | `/api/milestones/:id/status` `{ status, note }` | student or supervisor |

`tests/dashboard.test.js` covers milestone rules, progress and CSV; `tests/dashboard-flow.test.js` runs the dashboard, milestones, permissions, CSV and reminders when `TEST_MONGODB_URI` is set (database `_dashboard`).
