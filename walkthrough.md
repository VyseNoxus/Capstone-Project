# Walkthrough - Policy Governance Overhaul & Database Fixes

We have completed the overhaul of the **Policy Governance & AI** module in the Cybersecurity GRC Platform based on the *Policy Governance Improvement Plan* specification, and resolved the database primary key ID conflict issue.

---

## Changes Summary

### 1. Database Schema & Fixes (`database/migrations/002_policy_governance_and_fixes.sql`)
- **Metadata Extension**: Added columns to `policy_drafts`:
  - `document_number` (`VARCHAR(100) UNIQUE`)
  - `document_type` (`VARCHAR(100)`)
  - `reviewer_id`, `approver_id`, `review_frequency`, `effective_date`, `next_review_date`
  - `workflow_stage` (`draft`, `under_review`, `pending_approval`, `approved`, `superseded`, `archived`)
  - `file_path`, `file_name`, `file_size`, `file_mime_type`
  - Reviewer and approver decision timestamps and comments (`reviewer_decision`, `reviewed_at`, `reviewer_comments`, `approver_decision`, `approved_at`, `approver_comments`)
- **New Tables**:
  - `policy_versions`: Tracks immutable snapshots of each policy version (`version_number`, `content`, `change_summary`, `created_by`, `created_at`).
  - `policy_framework_mappings`: Tracks policy links to compliance frameworks and controls (`framework_id`, `control_id`, `compliance_status`, `notes`, `mapping_type`, `suggested_by_ai`, `confidence_score`).
  - `policy_activities`: Full audit trail of actions (`action`, `details`, `user_name`, `user_id`, `created_at`).
- **Database ID Deletion Fix**:
  - Previously, deleting a policy draft left its synced entry in the `documents` table, holding the `document_number` unique constraint and primary key relationship.
  - Added atomic transactional cascade logic in both `backend/src/services/governanceService.ts` (`deletePolicyDraft`) and `backend/src/services/documentService.ts` (`deleteDocument`) using `withTransaction` so deleting in either place cleans up linked records and frees the document number immediately.
  - Foreign keys set to `ON DELETE CASCADE`.

### 2. Backend Enhancements
- [governanceService.ts](file:///c:/Users/Vyse/Capstone-Project/backend/src/services/governanceService.ts):
  - Blank creation and file upload support.
  - Full review & approval workflow: `submitPolicyForReview`, `requestPolicyChanges`, `approvePolicy` (upserts into Document Register), `rejectPolicy`, `startNewRevision`.
  - Framework mapping: `addPolicyMapping`, `updateMappingStatus`, `deletePolicyMapping`.
  - Version history: `getPolicyVersions`, `startNewRevision`.
  - Activity audit logging for every lifecycle event.
- [aiService.ts](file:///c:/Users/Vyse/Capstone-Project/backend/src/services/aiService.ts):
  - Added `rewriteText`, `suggestMissingSections`, `suggestMappings`, and `summarizeChanges`.
- [governanceRoutes.ts](file:///c:/Users/Vyse/Capstone-Project/backend/src/routes/governanceRoutes.ts) & [governanceController.ts](file:///c:/Users/Vyse/Capstone-Project/backend/src/controllers/governanceController.ts):
  - Endpoints for file upload, file download, workflow status transitions, framework mappings, and AI helpers.

### 3. Frontend Overhaul
- [GovernancePage.tsx](file:///c:/Users/Vyse/Capstone-Project/frontend/src/pages/GovernancePage.tsx):
  - Renamed tab from **'Policy Governance & AI'** to **'Policy Governance'**.
  - Action buttons updated: **'New Policy'** and **'Draft Policy with AI'**.
  - Removed duplicate header 'AI Policy Drafting Assistant' button.
  - Central Policy Register table enriched with Document Type, Document Number, Owner, Reviewer, Approver, Version, Status, Last Updated, Next Review Date, and Actions.
  - Clicking any policy row opens the dedicated Policy Detail Modal.
- [NewPolicyModal.tsx](file:///c:/Users/Vyse/Capstone-Project/frontend/src/components/governance/NewPolicyModal.tsx):
  - Tabbed toggle between **"Create Blank Policy"** (in-app text editor) and **"Upload Existing Policy"** (`.pdf`, `.docx`, `.txt`, `.md`).
  - Metadata configuration (Document Number, Type, Title, Description, Reviewer, Approver, Effective Date, Review Frequency).
  - Can be saved as draft or immediately submitted for review.
- [PolicyDraftingModal.tsx](file:///c:/Users/Vyse/Capstone-Project/frontend/src/components/ai/PolicyDraftingModal.tsx):
  - Updated title to **'Draft Policy with AI'**.
  - Direct publish restriction enforced per specification requirement #20 (all policies must undergo review).
  - Built-in AI tools: Rewrite/Refine, Identify Missing Sections.
- [PolicyDetailModal.tsx](file:///c:/Users/Vyse/Capstone-Project/frontend/src/components/governance/PolicyDetailModal.tsx):
  - Compact top summary panel with metadata (Type, Number, Version, Owner, Reviewer, Approver, Next Review, Lifecycle status badge).
  - **Sub-Tab 5.1 Content**: Full text viewing/editing, file download button for uploaded documents, locked/read-only when approved unless a revision is started.
  - **Sub-Tab 5.2 Review & Approval**: Visual workflow stage stepper (`Draft` → `Under Review` → `Pending Approval` → `Approved`). Action controls for submit for review, request changes, approve (with auto-sync to Document Register), reject, and start revision.
  - **Sub-Tab 5.3 Framework / Control Mapping**: Manual mapping creation and AI suggestions engine with explicit user **Accept** / **Reject** buttons.
  - **Sub-Tab 5.4 Version History**: Version list, diff visualizer, and AI change summary.
  - **Sub-Tab 5.5 Activity Log**: Chronological audit trail with user attribution and timestamp.

---

## Verification Results

### TypeScript Compilation
- **Frontend**: `npx tsc --noEmit` exited with code 0.
- **Backend**: `npx tsc --noEmit` exited with code 0.

### Database Migration
- Migration `002_policy_governance_and_fixes.sql` executed against PostgreSQL container:
  ```
  Executing migration file: 002_policy_governance_and_fixes.sql
  ✓ Migration applied and recorded: 002_policy_governance_and_fixes.sql
  ✓ All database migrations applied successfully.
  ```

### Automated Tests
- Ran backend test suite (`npm run test`):
  ```
  PASS tests/riskScoring.test.ts
  PASS tests/complianceMath.test.ts
  PASS tests/documentForecast.test.ts
  Test Suites: 3 passed, 3 total
  Tests:       16 passed, 16 total
  ```
