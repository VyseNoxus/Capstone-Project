# Web App Test Checklist

## Before Testing

- [ ] Configure `.env` with valid `DB_PASSWORD` and `JWT_SECRET` values.
- [ ] Start the platform with `docker compose --env-file .env up --build`.
- [ ] Confirm that the database migration `014_controls_evidence_testing_and_work.sql` has run.
- [ ] Open the frontend at `http://localhost:3000` and sign in.
- [ ] Test with an Administrator or GRC Manager account first. Use the demo persona switcher to verify role restrictions afterward.

## Navigation And Session

- [ ] Open every sidebar area: Home, Governance, Risk Management, Compliance, and Document Tracking.
- [ ] Expand and collapse each module menu.
- [ ] Change between Dark and Light mode, if enabled, and verify controls remain readable.
- [ ] Refresh while on a sub-page and confirm the selected module/view is retained.
- [ ] Log out, then confirm protected pages cannot be used without signing in again.

## Home

- [ ] Confirm calendar events load.
- [ ] Confirm notifications display overdue and due-soon source records where applicable.
- [ ] Open the audit trail and verify recent create/update actions appear.
- [ ] Verify a notification opens the relevant module or record.

## Governance

### Audit Register

- [ ] Create an audit with a future target completion date.
- [ ] Open the audit row and confirm audit details load.
- [ ] Add an audit finding and set severity, owner, due date, and remediation status.
- [ ] Update a finding through each workflow status.
- [ ] Verify the audit dashboard severity filtering and finding counts update correctly.

### Governance Activities

- [ ] Create a governance activity.
- [ ] Update its status and due date.
- [ ] For a recurring activity, complete it and confirm the next occurrence behaves as expected.

### Document Governance

- [ ] Open a governed document and check its review/approval status.
- [ ] Test the Pending Review, Pending Approval, Approved, and Unmapped summary filters.
- [ ] Add and remove a framework requirement mapping.
- [ ] Submit a document for review, approve or reject it, and verify the activity history.

## Risk Management

- [ ] Create a risk with inherent and current ratings.
- [ ] Update the risk assessment and confirm heat-map/dashboard values update.
- [ ] Create or update a risk treatment with a remediation date.
- [ ] Add a risk remark and verify it remains in history.
- [ ] Create a risk deviation and link it to one or more existing risks.
- [ ] Open the scoring matrix and close it; confirm the page remains usable.

## Compliance And Framework Library

- [ ] View the compliance dashboard and verify framework totals and status metrics.
- [ ] Open a framework and a requirement.
- [ ] Update the requirement-level compliance assessment.
- [ ] Link an existing document to the requirement and verify the link appears.
- [ ] Add requirement-level evidence and confirm it is still visible after refresh.
- [ ] Create and update a compliance gap, including its remediation owner and due date.
- [ ] Review assessment history and verify status changes are retained.
- [ ] Import or create a framework only when using a GRC Manager or Administrator role.

## Control Library

- [ ] Go to Compliance > Control Library.
- [ ] Create a control; verify a `CTL-###` code is generated when no code is entered.
- [ ] Assign a control owner, category, type, implementation status, objective, and description.
- [ ] Open the control row and verify its Overview loads.
- [ ] Map the same control to multiple framework requirements.
- [ ] Map a second control to one of those same requirements.
- [ ] Verify that mapping a control does not automatically change a compliance assessment to Compliant.
- [ ] Link an existing risk to a control and verify it appears in Related Risks.
- [ ] Verify the Control Library metrics reflect created and due-for-testing controls.

## Evidence Register

- [ ] Go to Compliance > Evidence Register.
- [ ] Create evidence with a name, type, collection date, and next refresh date.
- [ ] Link an existing document, including a OneDrive/SharePoint-backed document, to the evidence record.
- [ ] Confirm the original document remains the file source and is not duplicated.
- [ ] Link one evidence item to more than one control.
- [ ] Link multiple evidence items to one control.
- [ ] Verify freshness behaviour:
  - [ ] A future refresh date displays Current.
  - [ ] A refresh date within 30 days displays Expiring.
  - [ ] A past refresh date displays Expired.
- [ ] Confirm expired/expiring metrics update after refresh.

## Control Testing

- [ ] Open a control and record a test with period, procedure/notes, overall result, and next test date.
- [ ] Test Effective, Partially Effective, and Ineffective outcomes.
- [ ] Verify the latest test appears in the control Testing section.
- [ ] Verify a previous test remains in history after recording another test.
- [ ] Record a Partially Effective or Ineffective test and confirm a remediation task is created only once.
- [ ] Confirm the control's Last Test and Next Test dates update.
- [ ] Confirm test results do not automatically close findings, alter risks, or mark framework requirements compliant.

## Document Tracking And Repository

- [ ] Create a document and confirm a document number is generated.
- [ ] Preview supported PDF/DOCX documents.
- [ ] Download a document.
- [ ] Register or synchronize OneDrive/SharePoint repository content.
- [ ] Confirm linked repository evidence still opens through the source document.
- [ ] Verify a missing repository item is flagged rather than silently deleted.

## Role And Regression Checks

- [ ] As Viewer, confirm create/edit/delete actions are unavailable or rejected.
- [ ] As Business Unit Lead, verify only permitted evidence, testing, and assigned-task actions work.
- [ ] As GRC Manager or Administrator, verify control/framework mapping and governance actions work.
- [ ] Confirm existing audit, risk, compliance, document governance, and document tracking data still loads.
- [ ] Check the audit trail for control creation, control updates, framework mappings, evidence links, tests, and task changes.

## Result Log

| Area | Tester | Date | Result | Notes / Defect ID |
| --- | --- | --- | --- | --- |
| Governance |  |  | Pass / Fail |  |
| Risk Management |  |  | Pass / Fail |  |
| Compliance |  |  | Pass / Fail |  |
| Control Library |  |  | Pass / Fail |  |
| Evidence Register |  |  | Pass / Fail |  |
| Control Testing |  |  | Pass / Fail |  |
| Document Tracking / Repository |  |  | Pass / Fail |  |
| Roles / Regression |  |  | Pass / Fail |  |