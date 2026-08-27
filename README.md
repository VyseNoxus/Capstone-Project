# Cybersecurity GRC Platform (Governance, Risk and Compliance)

A complete, production-grade, containerized full-stack web application designed to consolidate cybersecurity spreadsheets, manual documents, and disparate processes into an integrated, relational **Governance, Risk and Compliance (GRC) Platform**.

Built with **React (TypeScript)**, **Node.js / Express REST API**, **PostgreSQL 16**, and **Docker Compose**.

---

## Key Capabilities & Modules

### 1. Home Module
- **GRC Calendar**: Dynamic calendar consolidating upcoming dates across all modules (Audit kickoff/deadlines, Governance activities, Risk remediations, Deviation expiries, Compliance gap milestones, and Document review dates) with module color-coding and direct record click-through.
- **Action Notifications Center**: Deterministic alerts generated directly from record timestamps (overdue audits, policy reviews due soon within 90 days, overdue risk treatments, and missing evidence).
- **Application-wide Audit Trail**: Tamper-evident ledger recording user actions, timestamp, IP address, affected records, and side-by-side JSON diffs (Previous State vs Updated State).

### 2. Governance Module
- **Governance Dashboard**: Ongoing audit progress (prioritized by nearest completion date), audit findings severity breakdown (Critical, High, Medium, Low), upcoming activities, and policies due for review (sourced relationally from Document Tracking).
- **Audit Register & Detail**: Full audit lifecycle management with parent-child relational **Findings Tab** (`Audit 1 → Many Findings`).
- **Governance Activities**: Recurring compliance activities (User Access Reviews, Management Reviews, Red Team Exercises) with frequency and document mapping.
- **Policy Governance & AI Drafting**: Policy draft lifecycle workflow (`Draft` → `Under Review` → `Pending Approval` → `Approved`) with an integrated AI drafting assistant and human-in-the-loop approval that publishes directly to Document Tracking.

### 3. Risk Module
- **5x5 Risk Heat Map**: Interactive 5x5 matrix grid (Likelihood 1-5 vs Impact 1-5) with cell click-to-filter, rating distributions, and trend analysis.
- **Risk Register & Detail**: Compact summary with GAR number, system name, owner, and three dedicated tabs:
  1. *Assessment Tab*: Inherent vs Current score calculation powered by the active scoring matrix.
  2. *Treatment Tab*: Treatment strategy (mitigate/transfer/avoid/accept), remediation dates, and progress tracking.
  3. *Remarks Tab*: Chronological discussion history differentiating C&G (Governance) and BU (Business Unit) comments.
- **Configurable Risk Scoring Matrix**: Dynamic visual matrix configurator allowing authorized users to customize likelihood/impact levels, calculation formulas, and rating thresholds (Low, Medium, High, Critical).
- **Risk Deviation Register**: Technical exemption workflows with business justifications, compensating controls, expiration dates, and approval tracking.

### 4. Compliance Module
- **Compliance Posture Dashboard**: Dynamically computed compliance percentage across all frameworks (CCoP 2.0, ISO/IEC 27001:2022), open gap metrics, missing evidence counter, and departmental breakdown.
- **Framework Library**: Framework register supporting CSV ingestion and AI-assisted PDF clause extraction with human review.
- **Clause / Requirement Detail**: 5 comprehensive tabs:
  1. *Assessment Tab*: Applicability, compliance status, assessor notes, and business unit assignment.
  2. *Policy / Document Tab*: Relational links to authoritative documents in Document Tracking.
  3. *Operational Evidence Tab*: Multi-file upload, descriptions, and verification links.
  4. *Gap & Remediation Tab*: Deficiencies, severity, recommended remediation, due dates, and status.
  5. *History Tab*: Immutable chronological assessment audit log.

### 5. Document Tracking Module
- **Master Document Register**: Centralized tracking for Policies, Procedures, Standards, and Playbooks.
- **Automated 3-Month Forecast**: Deterministic classification into `Active`, `Due Soon` (within 90 days), or `Overdue`.
- **In-Line Preview & Binary Storage**: Direct text reading, markdown rendering, and persistent file download.
- **Relational Traceability**: Direct visual mapping linking documents to compliance requirements and governance drafts.

---

## Technology Architecture

```text
grc-platform/
├── frontend/             # React 18 + Vite + TypeScript + Tailwind CSS
├── backend/              # Node.js + Express + TypeScript REST API
├── database/
│   ├── migrations/       # PostgreSQL SQL schema migrations
│   └── seeds/            # Realistic demo seed data & clean scripts
├── uploads/              # Persistent volume for uploaded policies and evidence
├── docker-compose.yml    # Single-command container orchestration
├── .env.example          # Environment variables template
└── README.md
```

---

## Quick Start (Docker Compose)

The entire platform can be launched with a single command:

```bash
# 1. Clone or navigate to repository
cd grc-platform

# 2. Build and start all containers (Postgres, Backend API, React Frontend)
docker compose up --build
```

Once started, access the application in your browser:
- **Frontend Web UI**: [http://localhost:3000](http://localhost:3000)
- **Backend REST API**: [http://localhost:5000/api](http://localhost:5000/api)
- **API Health Check**: [http://localhost:5000/health](http://localhost:5000/health)

---

## Demo Accounts & Role-Based Access Control (RBAC)

All demo accounts share the default password: `Password123!`

| Role | Email | Password | Permissions & Persona |
| :--- | :--- | :--- | :--- |
| **Administrator** | `admin@grc.local` | `Password123!` | Chief Information Security Officer (Full system & user management) |
| **GRC Manager** | `grc@grc.local` | `Password123!` | Governance, Risk & Compliance Lead (Create/edit registers & assessments) |
| **Business Unit Lead** | `bu@grc.local` | `Password123!` | Cloud Solutions Architect (Submit deviations, BU remarks, evidence) |
| **Internal Auditor** | `viewer@grc.local` | `Password123!` | IT Compliance Auditor (Read-only oversight across all registers) |

> **Note:** The UI includes a 1-click persona switcher on the login screen and the sidebar footer for quick evaluation across different roles.

---

## Seed Data & Database Management

The demo dataset comes pre-loaded with realistic cybersecurity assets, Singapore CCoP 2.0 clauses, ISO 27001:2022 clauses, active audits, risks with GAR numbers, and policy documents.

### Removing Seed Data
You can easily clean or reset the database records:

```bash
# Clean / truncate all demo data while preserving schema and admin account:
cd backend
npm run db:clean

# Re-seed demo records at any time:
npm run db:seed
```

To disable automatic demo seeding completely in production, set `AUTO_SEED=false` in your `.env` or `docker-compose.yml`.

---

## Running Automated Tests

Run backend unit and integration tests (verifying risk scoring calculation, document date forecasting, and compliance math):

```bash
cd backend
npm test
```

---

## Deterministic Business Logic & Formulas

1. **Document 3-Month Forecast Status**:
   - `Overdue`: If `review_due_date < today`
   - `Due Soon`: If `review_due_date <= today + 90 days`
   - `Active`: If `review_due_date > today + 90 days`

2. **Compliance Percentage**:
   $$\text{Compliance } \% = \frac{\text{Compliant Count} + 0.5 \times \text{Partially Compliant Count}}{\text{Total Applicable Requirements}} \times 100$$

3. **Risk Score & Rating Engine**:
   - Configurable calculation: $\text{Score} = \text{Likelihood} \times \text{Impact}$ (or addition / matrix lookup).
   - Rating thresholds dynamically mapped against the active scoring matrix (e.g. Low: 1-4, Medium: 5-9, High: 10-19, Critical: 20-25).
