-- Clears every record entered in the app, keeping the platform's setup.
--
-- Removed: audits and findings, governance activities, documents and policy drafts, controls and
-- control tests, evidence, risks, risk assessments, risk items, risk exceptions, compliance gaps and
-- assessment history, imported or manually created frameworks, notifications, the audit trail
-- (unless keep_audit_trail is on) and the record numbering, so new records start again at 1.
--
-- Kept: user accounts, settings, the risk scoring matrix and its factors, repository settings and
-- the built-in frameworks (CCoP, ISO/IEC 27001/2, ISO/IEC 42001) with their clauses and guidance.
-- Every assessable built-in clause is set back to "Not assessed".
--
-- Run it with scripts/reset-app-data.sh, which takes a backup first. To run it by hand:
--   psql -v keep_audit_trail=false -f scripts/reset-app-data.sql

\set ON_ERROR_STOP on
\if :{?keep_audit_trail}
\else
  \set keep_audit_trail false
\endif

BEGIN;

DELETE FROM notifications;
DELETE FROM email_outbox;              -- sent and queued emails (email settings are kept)
DELETE FROM email_digest_runs;

-- Governance
DELETE FROM governance_activity_links;
DELETE FROM governance_activities;
DELETE FROM audits;                    -- findings, audit documents and finding links go with them
DELETE FROM policy_drafts;             -- versions, activities and framework mappings go with them
DELETE FROM documents;                 -- document governance and clause links go with them

-- Compliance
DELETE FROM control_tests;             -- test evidence links go with them
DELETE FROM controls;                  -- clause, risk, evidence and finding links go with them
DELETE FROM evidence;                  -- periods and clause links go with them
DELETE FROM compliance_gaps;
DELETE FROM compliance_assessment_history;
DELETE FROM requirement_document_links;
UPDATE frameworks SET supersedes_framework_id = NULL
  WHERE supersedes_framework_id IN (SELECT id FROM frameworks WHERE source_type IS DISTINCT FROM 'builtin');
DELETE FROM frameworks WHERE source_type IS DISTINCT FROM 'builtin';  -- clauses, guidance and assessments go with them

-- Built-in frameworks: every assessable clause back to "Not assessed".
DELETE FROM compliance_assessments;
INSERT INTO compliance_assessments (requirement_id, applicability, compliance_status, assessment_date)
SELECT id, 'applicable', 'not_assessed', CURRENT_DATE
FROM framework_requirements
WHERE is_assessable AND COALESCE(requirement_type, '') <> 'heading';
UPDATE frameworks SET status = 'not_started';

-- Risk
DELETE FROM risk_deviations;           -- before risks: exceptions name the risks they cover
DELETE FROM risk_items;
DELETE FROM risk_assessment_exercises;
DELETE FROM risks;                     -- assessments, treatments, comments and control links go with them

-- Numbering (AUD-, FND-, RSK-, CTL-, DOC-, FRM- ...) starts again at 1.
DELETE FROM grc_number_sequences;

\if :keep_audit_trail
\else
  DELETE FROM audit_logs;
\endif
INSERT INTO audit_logs (user_name, user_role, action, module, record_name, new_value)
VALUES ('System', 'system', 'RESET_APP_DATA', 'settings', 'Application data reset',
        jsonb_build_object('kept', 'users, settings, scoring matrix, built-in frameworks'));

COMMIT;

SELECT 'audits' AS records, count(*) FROM audits
UNION ALL SELECT 'risks', count(*) FROM risks
UNION ALL SELECT 'risk items', count(*) FROM risk_items
UNION ALL SELECT 'controls', count(*) FROM controls
UNION ALL SELECT 'evidence', count(*) FROM evidence
UNION ALL SELECT 'documents', count(*) FROM documents
UNION ALL SELECT 'frameworks (built-in kept)', count(*) FROM frameworks
UNION ALL SELECT 'users (kept)', count(*) FROM users;
