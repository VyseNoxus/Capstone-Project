# Cybersecurity GRC Platform

A containerised full-stack web application that consolidates cybersecurity **Governance, Risk and Compliance (GRC)** work — audits, policies, risks, frameworks, controls, evidence and document reviews — into one linked, relational platform instead of scattered spreadsheets and manual follow-ups.

**Stack:** React 18 + TypeScript + Vite + Tailwind · Node.js / Express + TypeScript · PostgreSQL 16 · Docker Compose

> Capstone project, under active development. Intended for local development and controlled demonstration — see [SECURITY.md](SECURITY.md) before deploying anywhere else.

---

## Contents

- [Quick Start](#quick-start)
- [Demo Accounts and Roles](#demo-accounts-and-roles)
- [Modules](#modules)
- [Project Structure](#project-structure)
- [Configuration](#configuration)
- [Database](#database)
- [Development Without Docker](#development-without-docker)
- [Testing](#testing)
- [Core Business Logic](#core-business-logic)
- [Troubleshooting](#troubleshooting)
- [Further Documentation](#further-documentation)

---

## Quick Start

**Prerequisites:** Docker Desktop (with Docker Compose v2).

```bash
# 1. Start the stack using the committed development/demo configuration
docker compose --env-file .env.dev up -d --build

# 2. Check that all three containers are healthy
docker compose ps
```

Alternatively, copy a template to `.env` (which Compose reads automatically and which is git-ignored) and edit it:

```bash
cp .env.dev .env          # demo setup: demo accounts + seed data
# or
cp .env.example .env      # blank setup: no demo data
docker compose up -d --build
```

Once running:

| Service | URL |
|---|---|
| Frontend | http://localhost:3000 |
| Backend API | http://localhost:5000/api |
| Health check | http://localhost:5000/health |
| PostgreSQL (from host) | `127.0.0.1:5433` |

Stop without losing data:

```bash
docker compose down
```

> ⚠️ `docker compose down -v` also deletes the database and uploads volumes. Use it only for an intentional full reset.

---

## Demo Accounts and Roles

When `DEMO_MODE=true` **and** `NODE_ENV=development` (as in `.env.dev`), the backend creates/resets four demo accounts on startup. With `VITE_DEMO_MODE=true`, the sidebar also offers a quick role switcher.

| Email | Role | Typical use |
|---|---|---|
| `admin@grc.local` | Administrator | Full system and configuration access |
| `grc@grc.local` | GRC Manager | Manage governance, risk and compliance records |
| `bu@grc.local` | Business Unit Lead | Assigned records, remarks, evidence, risk items, risk exceptions |
| `viewer@grc.local` | Internal Auditor (Viewer) | Read-only oversight |

Password: the value of `DEFAULT_SEED_PASSWORD` (`Password123!` in `.env.dev`).

> The frontend quick role switcher always logs in with `Password123!`, so keep `DEFAULT_SEED_PASSWORD=Password123!` if you want it to work.

Roles are enforced on the backend API routes, not only by hiding UI controls. The backend refuses to start with `DEMO_MODE=true` outside development.

---

## Modules

### Home
- **Upcoming GRC activities** aggregated across Governance, Risk, Compliance and Document Tracking.
- **GRC calendar** of deadlines, plus due/overdue **notifications**.
- **Application-wide audit trail** of user and record changes.

### Governance
- **Dashboard** — audit status, findings metrics, upcoming activities, documents nearing review.
- **Audit Register** — upcoming / ongoing / completed audits with their findings (`open → remediation_in_progress → pending_verification → closed`), evidence and history. Supports **Excel export, a downloadable import template, and staged Excel import** (preview, then confirm).
- **Governance Activities** — owner, frequency, dates and status; recurring activities and links to audits.
- **Document Governance** — policy lifecycle (`Draft → Under Review → Pending Approval → Approved`), version history and diffs, framework mapping, and AI-assisted drafting.

### Risk Management
- **Dashboard** with a 5×5 heat map.
- **Risk Assessments** — past and ongoing risk assessment exercises (scope, lead assessor, timeline, outcome) and the risk items each raised.
- **Enterprise Risk Register** — inherent and current (post-control) assessments, treatment and remediation, remarks history.
- **Risk Items** — open and closed risk items from assessments, audits, incidents and other sources; closing an item requires closure notes.
- **Risk Exceptions** — approved, time-bound exceptions to policy or control requirements, with compensating measures.
- **Scoring Matrix** — configurable likelihood/impact levels, factors (e.g. discoverability, exploitability, reproducibility; confidentiality, integrity, availability), aggregation method and rating thresholds. Scores are always system-calculated.

### Compliance
- **Dashboard** — framework-level posture metrics.
- **Framework Library** — built-in frameworks (CCoP 2026, ISO/IEC 27001/2 — ISO/IEC 27001:2022 with ISO/IEC 27002:2022 guidance on each Annex A control — and ISO/IEC 42001:2023 Annex A) plus custom framework import from PDF/DOCX with clause extraction and human review.
- **Control Library** — reusable controls mapped to framework requirements and risks, with implementation status and control testing.
- **Evidence Register** — reusable evidence with refresh dates and current / expiring / expired tracking.
- Assessments, gaps and remediation, and assessment history.

### Document Tracking
- Central register of policies, procedures, standards, playbooks and guidelines.
- Effective/review dates, review frequency, 90-day review forecast, and baseline/change tracking.
- Upload, download and in-browser preview (sanitised with DOMPurify).
- Optional **Microsoft OneDrive** repository: browse and link files through delegated MSAL sign-in (requires `VITE_MS_CLIENT_ID`).

### AI assistance (optional)
Policy drafting and framework clause extraction can call OpenAI when `OPENAI_API_KEY` is set; otherwise a built-in offline template engine is used. AI output is always **human-in-the-loop** — suggestions never become authoritative records without review.

---

## Project Structure

```text
.
├── backend/                  # Express REST API (TypeScript)
│   ├── src/
│   │   ├── routes/           # auth, governance, risk, compliance, controls, documents, shared
│   │   ├── controllers/
│   │   ├── services/         # business logic, AI, Excel, file storage, notifications
│   │   ├── middleware/       # JWT auth + RBAC, upload validation, audit trail, errors
│   │   ├── utils/            # risk matrix engine, recurrence, review forecasting
│   │   └── db/               # migration runner, seed/clean, built-in framework tooling
│   └── tests/                # Jest unit tests
├── frontend/                 # React + Vite SPA, served by Nginx in Docker
│   └── src/
│       ├── pages/            # Home, Governance, Risk, Compliance, Controls, Document Tracking
│       ├── components/
│       ├── contexts/         # auth, theme
│       └── services/         # API client, Microsoft Graph / OneDrive provider
├── database/
│   ├── migrations/           # Ordered SQL migrations (001 … 019)
│   ├── seeds/                # Demo seed and clean scripts
│   └── frameworks/           # Built-in framework dataset (builtin-frameworks.json)
├── docs/
│   ├── standards/            # Source framework PDFs for the built-in datasets
│   ├── templates/            # Organisation's risk and audit Excel workbooks
│   ├── notes/                # Working notes
│   ├── GUIDE.md              # In-depth guide (API reference, schema, architecture)
│   └── WEB_APP_TEST_CHECKLIST.md
├── docker-compose.yml
├── .env.example              # Configuration template (no demo data)
├── .env.dev                  # Development/demo configuration
└── SECURITY.md               # Implemented controls and known limitations
```

Runtime flow:

```text
Browser → Frontend (Nginx, :3000) → Express API (:5000) → PostgreSQL (container :5432, host :5433)
```

---

## Configuration

Compose reads variables from `.env` (or the file given with `--env-file`). `DB_PASSWORD` and `JWT_SECRET` are **required** — Compose refuses to start without them.

| Variable | Default | Purpose |
|---|---|---|
| `DB_NAME` / `DB_USER` / `DB_PASSWORD` | `grc_platform` / `postgres` / — | PostgreSQL credentials |
| `DB_PORT` | `5433` | **Host** port for PostgreSQL. The backend always uses `database:5432` inside Docker. |
| `JWT_SECRET` | — | Token signing secret; at least 32 characters outside development |
| `NODE_ENV` | `development` | Must be `development` for demo mode |
| `ALLOWED_ORIGINS` | `http://localhost:3000` | Comma-separated CORS allow-list |
| `DEMO_MODE` | `false` | Create/reset demo accounts on startup |
| `DEFAULT_SEED_PASSWORD` | — | Password for demo accounts |
| `AUTO_MIGRATE` | `true` | Apply pending migrations on backend start |
| `AUTO_SEED` | `false` | Load demo records on start (only if the risk table is empty) |
| `OPENAI_API_KEY` / `OPENAI_MODEL` | empty / `gpt-4o` | Optional AI integration |
| `VITE_API_URL` | `http://localhost:5000` | Backend URL used by the browser |
| `VITE_DEMO_MODE` | `false` | Show the demo role switcher |
| `VITE_APP_ENV` | `DEVELOPMENT` | Environment label shown in the UI |
| `VITE_MS_CLIENT_ID` / `VITE_MS_REDIRECT_URI` | empty / `…/auth-redirect.html` | Microsoft Entra SPA app for OneDrive |

> `VITE_*` values are compiled into the frontend at **build time** and are public. Rebuild the frontend (`docker compose up -d --build frontend`) after changing them, and never put secrets in them.

---

## Database

- **Migrations** live in [database/migrations/](database/migrations/) and run in filename order. The backend's migration runner records applied migrations and skips them on later starts. To add a schema change, create the next numbered file (e.g. `020_description.sql`).
- **Persistence:** data lives in the `postgres_data` volume and uploaded files in `uploads_data`. Files are only served through authenticated backend endpoints.
- **Built-in frameworks:** see [database/frameworks/README.md](database/frameworks/README.md).

Database commands (run from `backend/`, with DB variables pointing at your database):

```bash
npm run db:migrate                # apply pending migrations
npm run db:seed                   # load demo records
npm run db:clean                  # remove demo/application records
npm run frameworks:build-builtin  # regenerate builtin-frameworks.json from the PDFs in docs/standards
npm run frameworks:seed-builtin   # upsert built-in frameworks into the database
```

### Connecting with a database client (e.g. TablePlus)

| Setting | Value |
|---|---|
| Host | `127.0.0.1` |
| Port | `5433` |
| User / Database | `postgres` / `grc_platform` |
| Password | `DB_PASSWORD` from your env file |
| SSL | `DISABLE` or `PREFERRED` for local use |

Or open a shell directly: `docker compose exec database psql -U postgres -d grc_platform`

---

## Development Without Docker

Requires Node.js 20+ and a reachable PostgreSQL 16 instance (e.g. just the Compose database: `docker compose up -d database`).

```bash
# Backend — reads .env from backend/ or environment variables; use DB_HOST=localhost, DB_PORT=5433
cd backend
npm install
npm run dev          # ts-node-dev with reload on :5000

# Frontend
cd frontend
npm install
npm run dev          # Vite dev server
```

---

## Testing

```bash
cd backend && npm test        # Jest unit tests: risk scoring, compliance maths, recurrence,
                              # review forecasting, framework parsing, audit Excel import
cd frontend && npm run build  # type-check + production build
```

Manual end-to-end checks are listed in [docs/WEB_APP_TEST_CHECKLIST.md](docs/WEB_APP_TEST_CHECKLIST.md).

---

## Core Business Logic

| Metric | Rule |
|---|---|
| Document review status | **Overdue** if review due date < today · **Due Soon** if within 90 days · otherwise **Active** |
| Audit finding closure | Closed findings ÷ total findings × 100 — shown as `N/A` when an audit has no findings |
| Compliance % | (Compliant + 0.5 × Partially Compliant) ÷ applicable requirements × 100, derived from assessment records |
| Risk score | Likelihood × impact from the active scoring matrix, with inherent and current assessments scored separately |

---

## Troubleshooting

**Database client can't connect / "password authentication failed"**
Confirm you are on port `5433` (`docker compose port database 5432`), not a local PostgreSQL on `5432` (`netstat -ano | findstr :5432` on Windows). Note that `DB_PASSWORD` only takes effect when the volume is **first** created; changing it later doesn't change the existing user's password.

**"Database directory appears to contain a database; Skipping initialization"**
Normal — the existing volume is being reused.

**Backend can't reach the database inside Docker**
The backend must use `DB_HOST=database`, `DB_PORT=5432`. `localhost` inside a container refers to that container itself. (Compose already sets this.)

**Compose error "Set DB_PASSWORD in .env" / "Set JWT_SECRET in .env"**
No env file was loaded. Create `.env` or pass `--env-file .env.dev`.

**Backend exits with "DEMO_MODE may only be enabled in development"**
Set `NODE_ENV=development`, or set `DEMO_MODE=false`.

**Frontend changes to `VITE_*` values have no effect**
Rebuild the frontend image: `docker compose up -d --build frontend`.

---

## Further Documentation

- [docs/GUIDE.md](docs/GUIDE.md) — detailed architecture, API reference, schema and module walkthrough
- [SECURITY.md](SECURITY.md) — implemented security controls, known limitations, production checklist
- [docs/WEB_APP_TEST_CHECKLIST.md](docs/WEB_APP_TEST_CHECKLIST.md) — manual test checklist
- [database/frameworks/README.md](database/frameworks/README.md) — built-in framework datasets
