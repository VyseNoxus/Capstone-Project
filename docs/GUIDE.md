# Cybersecurity GRC Platform — Comprehensive Guide

> A production-grade, containerized full-stack **Governance, Risk and Compliance (GRC)** platform built as a Capstone Project.

---

## Table of Contents

1. [Project Overview](#1-project-overview)
2. [Architecture Overview](#2-architecture-overview)
3. [Technology Stack](#3-technology-stack)
4. [Project Structure](#4-project-structure)
5. [Getting Started](#5-getting-started)
   - [Prerequisites](#prerequisites)
   - [Docker Compose (Recommended)](#docker-compose-recommended)
   - [Local Development (No Docker)](#local-development-no-docker)
6. [Environment Variables](#6-environment-variables)
7. [Demo Accounts & RBAC](#7-demo-accounts--role-based-access-control-rbac)
8. [Application Modules](#8-application-modules)
   - [Home Module](#home-module)
   - [Governance Module](#governance-module)
   - [Risk Module](#risk-module)
   - [Compliance Module](#compliance-module)
   - [Document Tracking Module](#document-tracking-module)
9. [Backend API Reference](#9-backend-api-reference)
10. [Database Schema & Migrations](#10-database-schema--migrations)
11. [Seed Data & Database Management](#11-seed-data--database-management)
12. [Business Logic & Formulas](#12-business-logic--formulas)
13. [AI Integration](#13-ai-integration)
14. [Frontend Architecture](#14-frontend-architecture)
15. [Automated Tests](#15-automated-tests)
16. [Security Design](#16-security-design)
17. [Troubleshooting](#17-troubleshooting)

---

## 1. Project Overview

The GRC Platform consolidates fragmented cybersecurity spreadsheets, manual tracking documents, and ad-hoc processes into a single integrated web application. It is designed to serve multiple personas simultaneously — security teams, business units, auditors, and administrators — through a role-based access control system.

**Key design goals:**
- **Relational data model** — all modules are linked (risks to controls to documents to compliance requirements)
- **Deterministic, formula-driven** — compliance scores, risk ratings, and document statuses are calculated from database values, not manually set
- **Audit-trail-first** — every mutation is logged in a tamper-evident ledger
- **AI-assisted** — optional OpenAI integration for policy drafting and framework clause extraction

---

## 2. Architecture Overview

```
Browser (port 3000)
  React 18 + Vite + TypeScript + Tailwind CSS
  Served by Nginx in production container
           |
           | HTTP REST (JSON)
           v
Backend API (port 5000)
  Node.js + Express + TypeScript
  Auth: JWT (8h expiry)
  Middleware: helmet, cors, morgan, multer
           |
           | pg (node-postgres)
           v
PostgreSQL 16-alpine (port 5432)
  Schema auto-migrated on startup via AUTO_MIGRATE
  Persistent volumes: postgres_data, uploads_data
```

All three services are orchestrated by **Docker Compose** from a single `docker-compose.yml`. The database runs a health check before the backend starts, and the backend runs a health check before the frontend starts.

---

## 3. Technology Stack

### Frontend

| Technology | Version | Purpose |
|---|---|---|
| React | 18.3 | UI framework |
| TypeScript | 5.4 | Type safety |
| Vite | 8.x | Build tool and dev server |
| Tailwind CSS | 3.4 | Utility-first styling |
| lucide-react | 0.378 | Icon library |
| clsx + tailwind-merge | latest | Conditional class management |
| Nginx | alpine | Production static file server |

### Backend

| Technology | Version | Purpose |
|---|---|---|
| Node.js | 20.x | Runtime |
| Express | 4.x | HTTP framework |
| TypeScript | 5.4 | Type safety |
| pg (node-postgres) | 8.x | PostgreSQL client |
| jsonwebtoken | 9.x | JWT authentication |
| bcryptjs | 2.x | Password hashing |
| multer | 1.x | Multipart file uploads |
| helmet | 7.x | Security HTTP headers |
| morgan | 1.x | Request logging |
| zod | 3.x | Request validation |
| uuid | 9.x | UUID generation |
| Jest + ts-jest | 29.x | Unit and integration testing |

### Database

| Technology | Version | Purpose |
|---|---|---|
| PostgreSQL | 16-alpine | Primary relational store |
| Docker Volume | local | Persistent data storage |

---

## 4. Project Structure

```
Capstone-Project/
|
+-- docker-compose.yml          # Single-command container orchestration
+-- .env.example                # Template for environment variables
+-- README.md                   # Project summary
+-- SECURITY.md                 # Security controls and known limitations
+-- docs/
|   +-- GUIDE.md                # You are here
|   +-- WEB_APP_TEST_CHECKLIST.md
|   +-- standards/              # Source framework PDFs for the built-in datasets
|   +-- templates/              # Risk and audit Excel workbooks
|   +-- notes/                  # Working notes
|
+-- frontend/
|   +-- Dockerfile              # Multi-stage: Vite build -> Nginx
|   +-- nginx.conf              # Nginx config (SPA routing)
|   +-- vite.config.ts          # Vite config (proxy to :5000 in dev)
|   +-- tailwind.config.js      # Custom GRC color palette
|   +-- tsconfig.json
|   +-- src/
|       +-- main.tsx            # React entry point
|       +-- App.tsx             # Root component, tab-based routing
|       +-- index.css           # Global styles
|       +-- contexts/
|       |   +-- AuthContext.tsx  # JWT auth state, login/logout
|       |   +-- ThemeContext.tsx # Dark/light theme toggle
|       +-- services/
|       |   +-- api.ts          # Centralised fetch wrapper for all API calls
|       +-- components/
|       |   +-- layout/         # Sidebar, Header
|       |   +-- common/         # Shared UI primitives
|       |   +-- ai/             # AI assistant components
|       |   +-- calendar/       # GRC calendar components
|       |   +-- risk/           # Risk heat map components
|       +-- pages/
|       |   +-- LoginPage.tsx
|       |   +-- HomePage.tsx
|       |   +-- GovernancePage.tsx
|       |   +-- RiskPage.tsx
|       |   +-- CompliancePage.tsx
|       |   +-- DocumentTrackingPage.tsx
|       +-- types/              # Shared TypeScript interfaces
|
+-- backend/
|   +-- Dockerfile              # Node.js build -> production image
|   +-- jest.config.js          # Jest config (ts-jest transformer)
|   +-- tsconfig.json
|   +-- src/
|   |   +-- server.ts           # Entry: DB init, migration, seed, listen
|   |   +-- app.ts              # Express app setup (middleware, routes)
|   |   +-- db/
|   |   |   +-- index.ts        # pg Pool singleton
|   |   |   +-- migrate.ts      # Reads and executes SQL migration files
|   |   |   +-- seed.ts         # Programmatic seed runner
|   |   |   +-- clean.ts        # Truncation script
|   |   +-- middleware/
|   |   |   +-- auth.ts         # JWT verify + role guard
|   |   |   +-- audit.ts        # Injects audit-trail logging
|   |   |   +-- upload.ts       # Multer config (disk -> /app/uploads)
|   |   |   +-- errorHandler.ts # Global Express error handler
|   |   +-- routes/
|   |   |   +-- index.ts        # Mounts all sub-routers under /api
|   |   |   +-- authRoutes.ts
|   |   |   +-- governanceRoutes.ts
|   |   |   +-- riskRoutes.ts
|   |   |   +-- complianceRoutes.ts
|   |   |   +-- documentRoutes.ts
|   |   |   +-- sharedRoutes.ts # Calendar, notifications, audit trail, AI
|   |   +-- controllers/        # Route handlers (thin, delegates to services)
|   |   +-- services/           # Business logic layer
|   |   |   +-- aiService.ts
|   |   |   +-- auditTrailService.ts
|   |   |   +-- authService.ts
|   |   |   +-- calendarService.ts
|   |   |   +-- complianceService.ts
|   |   |   +-- documentService.ts
|   |   |   +-- governanceService.ts
|   |   |   +-- notificationService.ts
|   |   |   +-- riskService.ts
|   |   +-- types/              # TypeScript interfaces matching DB schema
|   |   +-- utils/
|   |       +-- riskMatrixEngine.ts  # Pure risk calculation functions
|   +-- tests/
|       +-- riskScoring.test.ts
|       +-- complianceMath.test.ts
|       +-- documentForecast.test.ts
|
+-- database/
|   +-- migrations/
|   |   +-- 001_initial_schema.sql   # Full schema DDL
|   +-- seeds/
|       +-- 01_realistic_demo_seed.sql  # Full demo dataset
|       +-- clean_data.sql              # Truncation + reset script
|
+-- uploads/                    # Persistent file storage (Docker volume)
```

---

## 5. Getting Started

### Prerequisites

For Docker Compose (recommended):
- [Docker Desktop](https://www.docker.com/products/docker-desktop/) 4.x or later with Docker Compose v2

For local development (without Docker):
- Node.js 20.x or later
- npm 10.x or later
- PostgreSQL 16

---

### Docker Compose (Recommended)

This is the fastest way to spin up the full stack with zero configuration.

```bash
# 1. Navigate into the project root
cd Capstone-Project

# 2. Copy and configure environment (optional -- defaults work out of the box)
copy .env.example .env

# 3. Build and start all three containers
docker compose up --build
```

**What happens on first run:**
1. PostgreSQL 16 container starts and creates the `grc_platform` database.
2. Backend container waits for Postgres health check, then:
   - Runs the SQL migration (`001_initial_schema.sql`) to create all tables.
   - Inserts / refreshes the 4 default demo user accounts.
   - Inserts the default `Standard Enterprise 5x5` risk scoring matrix.
   - If `AUTO_SEED=true`, populates demo data (CCoP 2.0, ISO 27001, risks, audits, etc.).
3. Frontend container builds the React app with Vite and serves it via Nginx.

**Access points:**

| Service | URL |
|---|---|
| Web UI | http://localhost:3000 |
| REST API | http://localhost:5000/api |
| Health Check | http://localhost:5000/health |
| PostgreSQL | localhost:5432 (user: postgres, db: grc_platform) |

**Stopping the stack:**
```bash
docker compose down          # Stop containers, keep volumes
docker compose down -v       # Stop containers AND delete all data volumes
```

---

### Local Development (No Docker)

#### 1. Start PostgreSQL

Ensure a local PostgreSQL 16 instance is running and create the database:

```sql
CREATE DATABASE grc_platform;
```

#### 2. Backend

```bash
cd backend
npm install

# Create a .env file (copy from root .env.example, adjust DB_HOST=localhost)
copy ..\.env.example .env

# Run migrations manually
npm run db:migrate

# Start the dev server (ts-node-dev with hot reload)
npm run dev
```

The API will be available at `http://localhost:5000`.

#### 3. Frontend

```bash
cd frontend
npm install

# Start Vite dev server
npm run dev
```

The UI will be available at `http://localhost:5173` (Vite default). The `vite.config.ts` proxies `/api` requests to `http://localhost:5000`.

---

## 6. Environment Variables

All variables are defined in `.env.example` at the project root. Copy it to `.env` before running locally.

| Variable | Default | Description |
|---|---|---|
| `DB_HOST` | `localhost` | PostgreSQL host (`database` inside Docker) |
| `DB_PORT` | `5432` | PostgreSQL port |
| `DB_NAME` | `grc_platform` | Database name |
| `DB_USER` | `postgres` | Database user |
| `DB_PASSWORD` | `postgres_secure_pass_2026` | Database password |
| `PORT` | `5000` | Backend server port |
| `NODE_ENV` | `development` | Environment mode |
| `JWT_SECRET` | *(see .env.example)* | Secret for signing JWTs -- **change in production** |
| `AUTO_MIGRATE` | `true` | Run SQL migrations on startup |
| `AUTO_SEED` | `false` | Auto-populate demo data on first boot |
| `DEFAULT_SEED_PASSWORD` | `Password123!` | Password applied to all demo accounts |
| `OPENAI_API_KEY` | *(empty)* | OpenAI API key -- leave blank to use offline templates |
| `OPENAI_MODEL` | `gpt-4o` | OpenAI model to use for AI features |
| `VITE_API_URL` | `http://localhost:5000` | Frontend API base URL (injected by Vite at build time) |

> **Production hardening:** Always set a strong, random `JWT_SECRET` and `DB_PASSWORD` via secrets management. Never commit a populated `.env` to source control.

---

## 7. Demo Accounts & Role-Based Access Control (RBAC)

All demo accounts share the password: **`Password123!`**

| Role | Email | Full Name | Persona | Key Permissions |
|---|---|---|---|---|
| `admin` | `admin@grc.local` | Alex Chen | Chief Information Security Officer | Full system access, user management, all CRUD operations |
| `grc_user` | `grc@grc.local` | Sarah Jenkins | Senior GRC Manager | Create/edit all registers, assessments, policy drafts, publish policies |
| `bu_user` | `bu@grc.local` | David Kumar | Lead Cloud Solutions Architect | Submit risk exceptions and risk items, add BU remarks, upload evidence, limited edits |
| `viewer` | `viewer@grc.local` | Rachel Wong | Lead IT Compliance Auditor | Read-only access across all modules; can view audit trail |

### RBAC Enforcement

RBAC is enforced at the **API layer** via two Express middleware functions:

- **`authenticateJWT`** -- validates the `Bearer <token>` header on every protected route
- **`requireRoles(['admin', 'grc_user'])`** -- guards write operations to specific role sets

JWTs are signed with an 8-hour expiry. The token is stored in `localStorage` by the frontend `AuthContext`.

### Quick Role Switcher

The Login page and sidebar footer include a **1-click persona switcher** to instantly log in as any demo account for evaluation.

---

## 8. Application Modules

### Home Module

**Page:** `HomePage.tsx`

The Home module is the executive overview and serves as the GRC command centre.

#### GRC Calendar
- Aggregates upcoming events from **all five modules**: audit kickoffs/deadlines, governance activities, risk remediation dates, risk item and risk assessment due dates, risk exception expiry dates, compliance gap due dates, and document review dates.
- Events are color-coded by module for quick visual scanning.
- Clicking any event navigates directly to the relevant record.

#### Action Notifications Centre
Deterministic alerts generated from record timestamps -- no manual flagging required:
- **Overdue Audits** -- completion date is in the past with status not `completed`
- **Policies Due for Review** -- review date within the next 90 days
- **Overdue Risk Treatments** -- remediation target date is past with treatment not closed
- **Missing Evidence** -- compliance requirements marked applicable with no evidence uploaded

#### Application-wide Audit Trail
A tamper-evident log of every write operation in the system:

| Field | Description |
|---|---|
| Timestamp | Server-side UTC timestamp |
| User | Acting user account (user ID, name and role) |
| Action | `CREATE`, `UPDATE`, or `DELETE` |
| Entity | Table and record affected |
| Previous State | JSON snapshot before the change |
| Updated State | JSON snapshot after the change |

Entries are attributed to the user account, not the network address: client IP addresses are not recorded. When sign-in moves to Microsoft Entra ID, network, device and location details for each session come from the Entra sign-in logs, which can be matched to audit entries by account and time.

---

### Governance Module

**Page:** `GovernancePage.tsx`

#### Governance Dashboard
- **Audit Progress** cards sorted by nearest completion date
- **Findings Severity Breakdown** chart (Critical / High / Medium / Low)
- **Upcoming Activities** list
- **Policies Due for Review** sourced relationally from Document Tracking

#### Audit Register
Full audit lifecycle management:
- Fields: Audit name, type, scope, auditor, status, start/end dates
- **Findings Tab** (parent-child): Each audit contains unlimited findings with severity, description, recommendation, and remediation status

#### Governance Activities
Recurring compliance activities (e.g., User Access Reviews, Management Reviews, Red Team Exercises) with:
- Frequency configuration
- Linked document mapping
- Next due date tracking

#### Policy Governance & AI Drafting
A structured policy lifecycle workflow:

```
Draft  ->  Under Review  ->  Pending Approval  ->  Approved
```

- **AI Drafting Assistant**: Generates a structured policy draft from a title and scope using either OpenAI or the built-in offline template engine
- **Human-in-the-loop approval**: Drafts must be manually reviewed and approved before publishing
- **Auto-publish to Document Tracking**: Approved policies are automatically registered in the Master Document Register

---

### Risk Module

**Page:** `RiskPage.tsx`

#### 5x5 Risk Heat Map
- Interactive grid: **Likelihood (1-5)** on Y-axis x **Impact (1-5)** on X-axis
- Each cell is color-coded (green to yellow to orange to red) by rating
- Click any cell to filter the Enterprise Risk Register to matching risks
- Shows risk count distributions and trend analysis

#### Risk Assessments
Past and ongoing risk assessment exercises conducted in the organisation (e.g. an annual IT risk assessment or a project assessment):
- Code (`RA-YYYY-NNN`), type, scope, methodology, business unit, lead assessor
- Start, target end and completion dates; status Planned → In Progress → Under Review → Completed (or Cancelled)
- Summary cards for ongoing, past-target-date and completed assessments
- Detail view lists the risk items the assessment raised, with a **Raise Risk Item** action

#### Enterprise Risk Register
Each risk entry (identified by a **GAR number**) shows:
- System name, owner, department
- Three dedicated tabs:

| Tab | Contents |
|---|---|
| **Assessment** | Inherent likelihood/impact, current likelihood/impact, calculated scores, rating |
| **Treatment** | Strategy (mitigate/transfer/avoid/accept), owner, remediation target date, progress % |
| **Remarks** | Chronological discussion log with C&G (governance team) vs BU (business unit) differentiation |

#### Configurable Risk Scoring Matrix
Authorized users (`admin`, `grc_user`) can define and activate custom matrices:
- Configure likelihood and impact level labels and descriptions
- Choose calculation method: **multiplication** or **addition**
- Set custom score thresholds for Low / Medium / High / Critical ratings
- Visual matrix grid preview shows the resulting rating for every cell combination

The active matrix drives all risk score calculations platform-wide.

#### Risk Items
Open and closed risk items (issues, weaknesses, observations):
- Code (`RI-YYYY-NNN`), severity, owner, business unit, source (risk assessment, audit, incident, vulnerability, third party, self-identified)
- Optional links to the risk assessment that raised it and to an Enterprise Risk Register entry
- Target closure date with overdue flagging; open items appear in the shared GRC calendar
- Closing an item requires a closed date and closure notes; reopening clears the closure record

#### Risk Exceptions
Formal, time-bound exceptions to policy or control requirements (codes `EXC-YYYY-NNN`; stored in the `risk_deviations` table):
- Business justification
- Compensating controls description
- Exception period (start/expiry dates)
- Approval status and approver

---

### Compliance Module

**Page:** `CompliancePage.tsx`

#### Compliance Posture Dashboard
Dynamically computed metrics (no manual overrides):
- **Overall Compliance %** -- formula-driven (see Business Logic section)
- Per-framework breakdown: **CCoP 2.0**, **ISO/IEC 27001:2022**
- Open gap count
- Missing evidence counter
- Departmental compliance breakdown

#### Framework Library
- Register and manage compliance frameworks
- **CSV Import**: Bulk-ingest requirements via structured CSV upload
- **AI-assisted PDF Extraction**: Upload a PDF of a compliance standard; the AI extracts clauses into structured requirements for human review

#### Clause / Requirement Detail View
Each requirement has 5 comprehensive tabs:

| Tab | Contents |
|---|---|
| **Assessment** | Applicability toggle, compliance status, assessor notes, assigned BU |
| **Policy / Document** | Relational links to authoritative documents in Document Tracking |
| **Operational Evidence** | Multi-file upload (stored in /uploads), descriptions, verification links |
| **Gap & Remediation** | Deficiency description, severity, recommended remediation action, due date, status |
| **History** | Immutable chronological log of all assessment changes |

Compliance Status values: `Not Assessed`, `Non-Compliant`, `Partially Compliant`, `Compliant`

---

### Document Tracking Module

**Page:** `DocumentTrackingPage.tsx`

#### Master Document Register
Centralized registry for:
- **Policies** -- organizational security policies
- **Procedures** -- step-by-step operational procedures
- **Standards** -- technical and configuration standards
- **Playbooks** -- incident response and operational runbooks

#### Automated 3-Month Forecast
Status is computed deterministically from `review_due_date`:

| Status | Condition |
|---|---|
| `Overdue` | `review_due_date < today` |
| `Due Soon` | `review_due_date <= today + 90 days` |
| `Active` | `review_due_date > today + 90 days` |

#### In-Line Preview & File Download
- Plain text documents are rendered directly in the browser
- Markdown content is rendered with formatting
- Binary files (PDF, DOCX, etc.) are available for download

#### Relational Traceability
- Each document shows which **compliance requirements** reference it
- Links back to any **governance policy draft** that generated it

---

## 9. Backend API Reference

All endpoints are prefixed with `/api`. Every endpoint except `/health` and `/api/auth/login` requires a valid JWT in the `Authorization: Bearer <token>` header.

### Authentication

| Method | Endpoint | Role | Description |
|---|---|---|---|
| `POST` | `/api/auth/login` | Public | Returns JWT token |

### Governance

| Method | Endpoint | Min Role | Description |
|---|---|---|---|
| `GET` | `/api/governance/dashboard-metrics` | viewer | Dashboard KPI data |
| `GET` | `/api/governance/audits` | viewer | List all audits |
| `GET` | `/api/governance/audits/:id` | viewer | Audit detail + findings |
| `POST` | `/api/governance/audits` | grc_user | Create audit |
| `PUT` | `/api/governance/audits/:id` | grc_user | Update audit |
| `DELETE` | `/api/governance/audits/:id` | grc_user | Delete audit |
| `POST` | `/api/governance/audits/:id/findings` | grc_user | Add finding to audit |
| `PUT` | `/api/governance/findings/:id` | bu_user | Update finding |
| `DELETE` | `/api/governance/findings/:id` | grc_user | Delete finding |
| `GET` | `/api/governance/activities` | viewer | List activities |
| `POST` | `/api/governance/activities` | grc_user | Create activity |
| `PUT` | `/api/governance/activities/:id` | bu_user | Update activity |
| `DELETE` | `/api/governance/activities/:id` | grc_user | Delete activity |
| `GET` | `/api/governance/policy-drafts` | viewer | List policy drafts |
| `GET` | `/api/governance/policy-drafts/:id` | viewer | Policy draft detail |
| `POST` | `/api/governance/policy-drafts` | grc_user | Create policy draft |
| `PUT` | `/api/governance/policy-drafts/:id` | grc_user | Update policy draft |
| `POST` | `/api/governance/policy-drafts/:id/publish` | grc_user | Publish to Document Tracking |
| `DELETE` | `/api/governance/policy-drafts/:id` | grc_user | Delete policy draft |

### Risk

| Method | Endpoint | Min Role | Description |
|---|---|---|---|
| `GET` | `/api/risk/dashboard-metrics` | viewer | Heat map + KPI data |
| `GET` | `/api/risk/matrices` | viewer | List all scoring matrices |
| `GET` | `/api/risk/matrices/active` | viewer | Active matrix config |
| `POST` | `/api/risk/matrices` | grc_user | Save / activate new matrix |
| `GET` | `/api/risk/registers` | viewer | List all risks |
| `GET` | `/api/risk/registers/:id` | viewer | Risk detail |
| `POST` | `/api/risk/registers` | bu_user | Create risk |
| `PUT` | `/api/risk/registers/:id` | bu_user | Update risk |
| `DELETE` | `/api/risk/registers/:id` | grc_user | Delete risk |
| `PUT` | `/api/risk/registers/:id/assessment` | grc_user | Update assessment tab |
| `PUT` | `/api/risk/registers/:id/treatment` | bu_user | Update treatment tab |
| `POST` | `/api/risk/registers/:id/remarks` | viewer | Add remark |
| `GET` | `/api/risk/assessment-exercises` | viewer | List risk assessments |
| `GET` | `/api/risk/assessment-exercises/:id` | viewer | Risk assessment with its risk items |
| `POST` | `/api/risk/assessment-exercises` | grc_user | Create risk assessment |
| `PUT` | `/api/risk/assessment-exercises/:id` | grc_user | Update risk assessment |
| `DELETE` | `/api/risk/assessment-exercises/:id` | grc_user | Delete risk assessment (its items are kept, unlinked) |
| `GET` | `/api/risk/items` | viewer | List risk items (`status=open_all` for open + in progress) |
| `POST` | `/api/risk/items` | bu_user | Create risk item |
| `PUT` | `/api/risk/items/:id` | bu_user | Update / close / reopen risk item |
| `DELETE` | `/api/risk/items/:id` | grc_user | Delete risk item |
| `GET` | `/api/risk/deviations` | viewer | List risk exceptions |
| `POST` | `/api/risk/deviations` | bu_user | Create risk exception |
| `PUT` | `/api/risk/deviations/:id` | bu_user | Update risk exception |
| `DELETE` | `/api/risk/deviations/:id` | bu_user | Delete risk exception |

### Compliance

| Method | Endpoint | Min Role | Description |
|---|---|---|---|
| `GET` | `/api/compliance/dashboard-metrics` | viewer | Posture dashboard data |
| `GET` | `/api/compliance/frameworks` | viewer | List frameworks |
| `GET` | `/api/compliance/frameworks/:id` | viewer | Framework + requirements |
| `POST` | `/api/compliance/frameworks` | grc_user | Create framework |
| `PUT` | `/api/compliance/frameworks/:id` | grc_user | Update framework |
| `DELETE` | `/api/compliance/frameworks/:id` | grc_user | Delete framework |
| `POST` | `/api/compliance/frameworks/import-csv` | grc_user | Bulk CSV import |
| `GET` | `/api/compliance/requirements/:id` | viewer | Requirement detail (all tabs) |
| `PUT` | `/api/compliance/requirements/:id/assessment` | grc_user | Update assessment tab |
| `POST` | `/api/compliance/requirements/:id/documents` | grc_user | Link document |
| `DELETE` | `/api/compliance/requirements/:id/documents/:docId` | grc_user | Unlink document |
| `POST` | `/api/compliance/requirements/:id/evidence` | bu_user | Upload evidence file |
| `DELETE` | `/api/compliance/evidence/:id` | bu_user | Delete evidence |
| `POST` | `/api/compliance/requirements/:id/gaps` | grc_user | Add gap |
| `PUT` | `/api/compliance/gaps/:id` | bu_user | Update gap |
| `DELETE` | `/api/compliance/gaps/:id` | grc_user | Delete gap |

### Documents

| Method | Endpoint | Min Role | Description |
|---|---|---|---|
| `GET` | `/api/documents` | viewer | List all documents |
| `GET` | `/api/documents/:id` | viewer | Document detail |
| `POST` | `/api/documents` | grc_user | Upload / create document |
| `PUT` | `/api/documents/:id` | grc_user | Update document metadata |
| `DELETE` | `/api/documents/:id` | grc_user | Delete document |

### Shared (Calendar, Notifications, Audit Trail, AI)

| Method | Endpoint | Min Role | Description |
|---|---|---|---|
| `GET` | `/api/calendar/events` | viewer | All GRC calendar events |
| `GET` | `/api/notifications` | viewer | Active action notifications |
| `GET` | `/api/audit-trail` | viewer | Paginated audit trail log |
| `POST` | `/api/ai/draft-policy` | grc_user | AI policy content generation |
| `POST` | `/api/ai/extract-framework` | grc_user | AI PDF clause extraction |

---

## 10. Database Schema & Migrations

The schema is defined in a single migration file: `database/migrations/001_initial_schema.sql`.

Migrations are executed automatically on server startup when `AUTO_MIGRATE=true` (the default). The migration runner tracks which files have been applied and only runs new ones.

**Core tables:**

| Table | Description |
|---|---|
| `users` | Platform accounts with role enum |
| `audit_trail` | Immutable event log (user, action, entity, JSON diffs) |
| `audits` | Governance audit lifecycle records |
| `audit_findings` | Child findings linked to audits (1:many) |
| `governance_activities` | Recurring compliance activities |
| `policy_drafts` | Policy draft lifecycle with content and status |
| `risk_scoring_matrices` | Configurable matrices with JSONB config |
| `risks` | Risk register entries with GAR numbers |
| `risk_assessments` | Inherent/current scores per risk |
| `risk_treatments` | Treatment plans per risk |
| `risk_remarks` | Discussion thread per risk |
| `risk_deviations` | Risk exceptions (formal, time-bound exemption records) |
| `risk_assessment_exercises` | Risk assessments conducted in the organisation |
| `risk_items` | Open/closed risk items, linked to assessments and register risks |
| `compliance_frameworks` | Framework metadata (CCoP, ISO 27001) |
| `compliance_requirements` | Individual clauses/controls per framework |
| `compliance_assessments` | Assessment status per requirement |
| `compliance_evidence` | Uploaded evidence files per requirement |
| `compliance_gaps` | Gap and remediation items per requirement |
| `documents` | Master document register |
| `requirement_documents` | Junction table linking requirements to documents |

---

## 11. Seed Data & Database Management

### Available npm Scripts (run from `/backend`)

| Command | Description |
|---|---|
| `npm run db:migrate` | Run pending SQL migration files |
| `npm run db:seed` | Populate the database with the full realistic demo dataset |
| `npm run db:clean` | Truncate all data tables while preserving schema and default accounts |

### Auto-Seeding at Startup

Controlled by the `AUTO_SEED` environment variable:

```yaml
AUTO_SEED=true    # Populate demo data if risks table is empty
AUTO_SEED=false   # Skip seeding (default) -- clean empty system
```

### Demo Dataset Contents

When seeded, the platform contains:
- **Singapore CCoP 2.0** framework with realistic clause assessments and evidence
- **ISO/IEC 27001:2022** framework with partial compliance assessments
- **Multiple active audits** across different lifecycle stages with findings
- **Risk register** with 10+ risks across different GAR numbers, ratings, and treatment stages
- **Governance activities** with scheduled recurrence
- **Sample policy documents** in the document tracking register
- **Risk exceptions** with expiry dates spanning past and future periods

---

## 12. Business Logic & Formulas

These are the core deterministic formulas that drive the platform's calculated values.

### Document Forecast Status

```
review_due_date < today                 -> "Overdue"
review_due_date <= today + 90 days      -> "Due Soon"
review_due_date >  today + 90 days      -> "Active"
```

### Compliance Percentage

```
Compliance % = (Compliant Count + 0.5 x Partially Compliant Count)
               / Total Applicable Requirements x 100
```

- Only **applicable** requirements are included in the denominator
- Partially compliant clauses are counted as half-credit

### Risk Score Calculation

```
Multiplication (default):  Score = Likelihood x Impact
Addition (optional):       Score = Likelihood + Impact
```

Scores are mapped to ratings using the **active scoring matrix thresholds**:

| Default Threshold | Rating |
|---|---|
| 1 to 4 | Low |
| 5 to 9 | Medium |
| 10 to 19 | High |
| 20 to 25 | Critical |

These thresholds are fully configurable by `admin` and `grc_user` roles via the Risk Scoring Matrix configurator.

### Action Notification Triggers

All notifications are computed server-side at query time -- no scheduled jobs required:

| Notification Type | Trigger Condition |
|---|---|
| Overdue Audit | completion_date is past AND status is not 'completed' |
| Policy Review Due | review_due_date is within 90 days |
| Overdue Risk Treatment | remediation_target_date is past AND treatment is open |
| Missing Evidence | Requirement is applicable AND has no linked evidence |

---

## 13. AI Integration

The platform supports two AI providers with a graceful offline fallback.

### Modes

| Mode | Condition | Behaviour |
|---|---|---|
| **OpenAI (live)** | `OPENAI_API_KEY` is set | Uses GPT-4o (or configured model) for real AI generation |
| **Offline template** | `OPENAI_API_KEY` is empty | Uses the built-in deterministic template engine in `aiService.ts` |

### AI Features

#### Policy Draft Generation (`POST /api/ai/draft-policy`)
- **Input**: Policy title + scope description
- **Output**: Structured policy document with standard sections (Purpose, Scope, Policy Statement, Controls, Roles & Responsibilities, Review Cycle)

#### Framework Clause Extraction (`POST /api/ai/extract-framework`)
- **Input**: PDF binary of a compliance standard
- **Output**: Structured list of clause IDs, titles, and descriptions ready for human review before import

The offline template engine ensures these features work without any API keys, making the demo fully self-contained.

---

## 14. Frontend Architecture

### Routing

The app uses **tab-based state routing** rather than a URL router. The active tab is stored in React state in `App.tsx` and passed down as `currentTab`. This keeps the architecture simple and avoids URL management complexity.

### State Management

| Layer | Technology | Scope |
|---|---|---|
| Auth state | `AuthContext` (React Context + localStorage) | Global -- JWT token, user profile |
| Theme state | `ThemeContext` (React Context) | Global -- dark/light mode |
| Module state | Local `useState` within each Page component | Per-module -- selected records, form state, filters |

### API Layer

All HTTP calls go through `services/api.ts`, a centralised fetch wrapper that:
- Automatically attaches `Authorization: Bearer <token>` from `AuthContext`
- Sets `Content-Type: application/json`
- Handles token expiry by clearing localStorage and reloading to the login page
- Provides typed response helpers for each module's endpoints

### Design System

Tailwind is configured with a custom GRC color palette in `tailwind.config.js`:
- `grc-*` -- dark background scale (950 to 700)
- `brand-*` -- primary accent color scale

---

## 15. Automated Tests

Backend unit tests verify the core deterministic business logic using **Jest + ts-jest**.

### Running Tests

```bash
cd backend
npm test
```

### Test Files

| File | What it tests |
|---|---|
| `riskScoring.test.ts` | `calculateRiskScoreAndRating()` -- multiplication, addition, clamping, custom thresholds |
| `complianceMath.test.ts` | Compliance percentage formula with various compliance status counts |
| `documentForecast.test.ts` | Document status classification (Active / Due Soon / Overdue) |

### Test Coverage Goals

The tests focus on **pure calculation functions** in `utils/` and the math embedded in `services/` -- functions with no database dependency. This enables fast, isolated testing of the formulas that drive key platform outputs.

---

## 16. Security Design

| Concern | Implementation |
|---|---|
| **Authentication** | JWT (Bearer token), 8-hour expiry, signed with `JWT_SECRET` |
| **Password storage** | bcryptjs with salt rounds = 10 |
| **Authorization** | Role-based middleware on every write route |
| **HTTP Security Headers** | helmet middleware (CSP, HSTS, X-Frame-Options, etc.) |
| **CORS** | Configurable origin list in `app.ts` |
| **Input validation** | Zod schemas on request bodies |
| **File uploads** | Multer with MIME-type checks; stored server-side, not in DB |
| **SQL injection** | Parameterised queries via `pg` (never string interpolation) |
| **Audit trail** | Every write operation logged with user, IP, and JSON diffs |

---

## 17. Troubleshooting

### Backend keeps restarting in Docker
The backend waits for PostgreSQL to be healthy before connecting. If it still fails:
```bash
docker compose logs database   # Check Postgres errors
docker compose logs backend    # Check migration / connection errors
```

### Database migration fails with "relation already exists"
The database was partially initialized. Reset completely:
```bash
docker compose down -v          # Remove all volumes (deletes ALL data)
docker compose up --build       # Fresh start
```

### `AUTO_SEED=true` but no demo data appears
The auto-seeder only runs if the `risks` table is **empty**. If data already exists, run `npm run db:clean` first, then set `AUTO_SEED=true` and restart.

### AI features return template content instead of real AI output
This is expected behavior when `OPENAI_API_KEY` is empty or invalid -- the system silently falls back to the offline template engine. Check backend logs for the specific error if you expect live AI to work.

### JWT `401 Unauthorized` after restart
JWT tokens expire after 8 hours. Clear `localStorage` in your browser or log out and log back in.

### Frontend shows blank page after build
Ensure Nginx is configured for SPA routing (`try_files $uri $uri/ /index.html`). The included `nginx.conf` handles this correctly.

### Port conflicts
If ports 3000, 5000, or 5432 are already in use, either stop the conflicting processes or change the port mappings in `docker-compose.yml` and update `VITE_API_URL`.

---

*Comprehensive guide for Capstone-Project -- Cybersecurity GRC Platform*
