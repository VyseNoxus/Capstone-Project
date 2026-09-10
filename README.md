# Cybersecurity GRC Platform

A containerised full-stack web application for consolidating cybersecurity **Governance, Risk and Compliance (GRC)** activities into a single relational platform.

The platform is designed to reduce reliance on separate spreadsheets, documents, manual follow-ups, and disconnected reporting by providing linked GRC records, dashboards, workflow tracking, document lifecycle management, audit history, and AI-assisted capabilities.

Built with **React (TypeScript)**, **Node.js / Express**, **PostgreSQL 16**, and **Docker Compose**.

---

## Current Platform Modules

### 1. Home

The Home page provides a consolidated view of activities across the GRC platform.

Current functions include:

- **Upcoming GRC Activities** aggregated from Governance, Risk, Compliance, and Document Tracking.
- **GRC Calendar** for viewing scheduled deadlines and activities by date.
- **Notifications** for due and overdue items.
- **Application-wide Audit Trail** recording key user and record changes.

The Home page is intended to answer the operational question: **what requires attention next?**

---

### 2. Governance

The Governance module currently includes:

- **Governance Dashboard**
  - Audit status and findings metrics.
  - Upcoming governance activities.
  - Policies/documents approaching review deadlines.

- **Audit Register**
  - Upcoming, ongoing, and completed audits.
  - Parent-child relationship between an audit and its findings.
  - Audit detail view with Findings, Documents/Evidence, and History support.
  - Audit finding workflow statuses such as `open`, `remediation_in_progress`, `pending_verification`, and `closed`.

- **Governance Activities**
  - Planned, ongoing, and completed governance activities.
  - Activity ownership, frequency, dates, objectives, and status.
  - Activity type is optional to avoid unnecessarily restricting governance activities.

- **Policy Governance**
  - Policy drafting lifecycle.
  - Human review and approval workflow.
  - Policy version history.
  - Policy activity history.
  - Policy-to-framework mapping support.
  - AI-assisted drafting foundation.

Policy lifecycle is structured around states such as:

```text
Draft → Under Review → Pending Approval → Approved
```

---

### 3. Risk Management

The Risk module supports:

- **Risk Dashboard and 5×5 Heatmap**.
- **Risk Register** with system, GAR reference, owner, category/team, date, and status.
- **Risk Assessment** with inherent and current risk scoring.
- **Treatment and Remediation** tracking.
- **Remarks History** for C&G and Business Unit comments.
- **Risk Deviations** for system-specific exceptions/deviations.
- **Configurable Risk Scoring**.

The scoring model supports configurable likelihood and impact factors. The default organisational methodology can use factors such as:

**Likelihood**
- Discoverability
- Exploitability
- Reproducibility

**Impact**
- Confidentiality
- Integrity
- Availability

Factors can be stored separately and aggregated using a configurable method such as equal average or weighted average. Calculated risk scores are intended to remain system-generated rather than manually entered.

---

### 4. Compliance

The Compliance module includes:

- **Compliance Dashboard** with framework-level posture metrics.
- **Framework Library**.
- **Framework Requirements / Clauses**.
- **Compliance Assessments**.
- **Policy / Document Mapping**.
- **Evidence Management**.
- **Compliance Gaps and Remediation**.
- **Assessment History**.

Framework import supports structured ingestion and is being extended towards the following workflow:

```text
Upload Framework
→ Extract / Parse Content
→ Review Structured Clauses
→ Save Framework Requirements
→ Index for AI / RAG Retrieval
```

The database includes a framework clause indexing structure to support future semantic retrieval and RAG-assisted mapping.

AI-assisted mappings should remain **human-in-the-loop**. Suggested mappings are not treated as authoritative until reviewed and accepted by a user.

---

### 5. Document Tracking

The Document Tracking module provides a central register for organisational documents such as:

- Policies
- Procedures
- Standards
- Playbooks
- Guidelines

Functions include:

- Document metadata and lifecycle tracking.
- Effective and review due dates.
- Renewal/review frequency.
- Three-month review forecast.
- File upload and download.
- Cached document preview support.
- Links between documents and compliance requirements.

Document review status is determined from the review due date:

- **Active** — more than 90 days from review due date.
- **Due Soon** — within 90 days of review due date.
- **Overdue** — review due date has passed.

---

## Technology Architecture

```text
grc-platform/
├── frontend/             # React + Vite + TypeScript
├── backend/              # Node.js + Express + TypeScript REST API
├── database/
│   ├── migrations/       # PostgreSQL schema migrations
│   └── seeds/            # Seed and database maintenance scripts
├── docker-compose.yml    # Container orchestration
├── .env                  # Local environment configuration
├── .env.example          # Environment variable template
└── README.md
```

At runtime:

```text
Browser
   ↓
React Frontend (localhost:3000)
   ↓
Express REST API (localhost:5000)
   ↓
PostgreSQL
```

Inside the Docker network, the backend connects to PostgreSQL using:

```text
Host: database
Port: 5432
```

For applications running on the Windows host, such as TablePlus, PostgreSQL should be exposed through a separate host port, recommended as `5433`.

---

## Environment Configuration

Recommended local `.env` configuration:

```env
DB_HOST=localhost
DB_PORT=5433
DB_NAME=grc_platform
DB_USER=postgres
DB_PASSWORD=password123

PORT=5000
NODE_ENV=development
JWT_SECRET=change_this_for_non-development_use

AUTO_MIGRATE=true
AUTO_SEED=false
DEFAULT_SEED_PASSWORD=Password123!

OPENAI_API_KEY=
VITE_API_URL=http://localhost:5000
```

> `DB_PORT=5433` refers to the **host port** exposed by Docker. PostgreSQL still listens on port `5432` inside the container, and the backend container should continue connecting to `database:5432`.

The relevant Docker Compose mapping is:

```yaml
ports:
  - "${DB_PORT:-5433}:5432"
```

This means:

```text
Windows / TablePlus :5433
        ↓
Docker PostgreSQL   :5432
```

---

## Quick Start with Docker Compose

From the project root:

```bash
docker compose up --build
```

To start in detached mode:

```bash
docker compose up -d --build
```

Once started:

- **Frontend:** http://localhost:3000
- **Backend API:** http://localhost:5000/api
- **Health Check:** http://localhost:5000/health
- **PostgreSQL from host:** `127.0.0.1:5433`

Check container status:

```bash
docker compose ps
```

Verify the PostgreSQL host mapping:

```bash
docker compose port database 5432
```

Expected output should be similar to:

```text
0.0.0.0:5433
```

---

## Connecting to PostgreSQL with TablePlus

Create a new **PostgreSQL** connection in TablePlus using:

| Setting | Value |
|---|---|
| Name | GRC Platform |
| Host | `127.0.0.1` |
| Port | `5433` |
| User | `postgres` |
| Password | `password123` unless changed in `.env` |
| Database | `grc_platform` |
| SSL Mode | `PREFERRED` or `DISABLE` for local development |

After connecting, the application tables can be viewed under:

```text
grc_platform → public → Tables
```

### Why port 5433 is used

Port `5432` is the standard PostgreSQL port and may already be occupied by a local PostgreSQL installation or another service on Windows.

Using:

```text
Host port 5433 → Container port 5432
```

avoids that conflict while allowing the application backend to continue using PostgreSQL's normal internal port.

### Password authentication failure

If TablePlus reports:

```text
FATAL: password authentication failed for user "postgres"
```

first confirm that TablePlus is connecting to the Docker database on port `5433`, not another PostgreSQL instance on port `5432`.

You can test PostgreSQL directly inside the container with:

```bash
docker compose exec database psql -U postgres -d grc_platform
```

> PostgreSQL environment variables are applied when the database volume is first initialised. Changing `DB_PASSWORD` later does not automatically change the password of an already-created PostgreSQL user.

Do **not** run `docker compose down -v` merely to fix a password or port issue, because `-v` removes the PostgreSQL data volume.

---

## Default Accounts and RBAC

The application creates/verifies baseline local accounts for development and demonstration. The default development password is:

```text
Password123!
```

Typical roles include:

| Role | Purpose |
|---|---|
| Administrator | Full system and configuration access |
| GRC User / Manager | Governance, risk, and compliance record management |
| Business Unit User | Assigned records, remarks, evidence, and risk deviations |
| Viewer / Auditor | Read-only or limited oversight |

Role permissions should always be enforced by the backend API, not only by hiding frontend controls.

---

## Database Migrations

Database migrations are stored under:

```text
database/migrations/
```

Current migration set includes:

```text
001_initial_schema.sql
002_policy_governance_and_fixes.sql
003_grc_enhancements.sql
004_document_preview_and_enhancements.sql
```

The backend migration runner tracks already-applied migrations and skips them on subsequent starts.

The PostgreSQL Docker volume persists database data between container restarts.

To stop containers without deleting data:

```bash
docker compose down
```

Avoid the following unless an intentional full database reset is required:

```bash
docker compose down -v
```

---

## Database Management Commands

From the backend directory:

```bash
npm run db:migrate
```

Run seed data manually:

```bash
npm run db:seed
```

Clean demo/application records using the project's clean script:

```bash
npm run db:clean
```

Automatic seed loading is controlled by:

```env
AUTO_SEED=false
```

With the default configuration, the application does **not** automatically load the full demonstration dataset on every startup.

---

## Running Tests

Backend tests:

```bash
cd backend
npm test
```

Frontend production build check:

```bash
cd frontend
npm run build
```

For Docker-based verification:

```bash
docker compose up -d --build
docker compose ps
```

Then verify the backend health endpoint:

```text
http://localhost:5000/health
```

---

## Core Business Logic

### Document Review Forecast

```text
Overdue  : review_due_date < today
Due Soon : review_due_date <= today + 90 days
Active   : review_due_date > today + 90 days
```

### Audit Finding Closure Progress

Audit finding remediation progress should be derived from findings rather than manually entered:

```text
Finding Closure Progress = Closed Findings / Total Findings × 100
```

If an audit has no findings, progress should be displayed as `N/A` rather than forcing a 0% or 100% interpretation.

### Compliance Percentage

Compliance metrics are derived from underlying assessment records rather than manually maintained dashboard values.

Where partial compliance is weighted, the application can use a configured formula such as:

```text
(Compliant + 0.5 × Partially Compliant) / Total Applicable Requirements × 100
```

### Risk Scoring

The risk engine supports configurable likelihood and impact scoring factors. Inherent and current assessments can maintain separate factor values so the effect of existing controls can be represented explicitly.

---

## AI / RAG Direction

The application contains foundations for AI-assisted GRC functions, particularly:

- Policy drafting assistance.
- Framework document ingestion.
- Semantic retrieval of framework clauses.
- Policy-to-framework mapping suggestions.
- Compliance gap assistance.

The intended architecture is:

```text
Framework Document
      ↓
Text Extraction / OCR if required
      ↓
Structured Requirements in PostgreSQL
      ↓
Semantic Index / RAG Retrieval
      ↓
LLM Mapping Suggestion
      ↓
Human Review
      ↓
Approved Mapping stored in PostgreSQL
```

PostgreSQL remains the authoritative store for structured GRC records and approved mappings. AI-generated suggestions must not silently become authoritative compliance decisions.

---

## File Storage

Uploaded files are persisted through the Docker `uploads_data` volume.

Application records in PostgreSQL store metadata and references to uploaded files. File preview/download operations are handled through backend endpoints rather than exposing server filesystem paths directly to the browser.

The storage layer is intended to remain replaceable so that an enterprise repository such as SharePoint can be integrated later without redesigning the GRC data model.

---

## Security Notes

This repository is currently intended for capstone development and controlled demonstration.

Before production deployment:

- Replace all default passwords and JWT secrets.
- Store secrets outside source control.
- Use HTTPS/TLS.
- Restrict PostgreSQL exposure to trusted hosts/networks.
- Enforce backend RBAC on every protected API route.
- Validate uploaded file type, MIME type, and filename.
- Apply upload size limits.
- Review authentication/session configuration.
- Add production logging and monitoring.
- Review data retention and backup requirements.

---

## Troubleshooting

### PostgreSQL container is healthy but TablePlus cannot connect

Check the port mapping:

```bash
docker compose port database 5432
```

Use that returned **host port** in TablePlus.

For the recommended configuration this is `5433`.

### Port 5432 is already in use on Windows

Check listeners:

```cmd
netstat -ano | findstr :5432
```

Keep Docker PostgreSQL on host port `5433` rather than competing with a separate local PostgreSQL instance.

### Existing database skips initialisation

A message such as:

```text
PostgreSQL Database directory appears to contain a database; Skipping initialization
```

is normal when the persistent PostgreSQL Docker volume already exists. Existing data is being reused.

### Backend connection

Inside Docker, the backend should connect with:

```text
DB_HOST=database
DB_PORT=5432
```

Do not change the backend container to `localhost:5433`; `localhost` inside the backend container refers to the backend container itself.

---

## Project Status

This application is under active capstone development. Database schemas, workflow logic, AI/RAG integration, SharePoint integration, notifications, and user experience are being iteratively refined as the project progresses.
