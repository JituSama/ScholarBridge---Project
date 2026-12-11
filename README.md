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
