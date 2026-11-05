ALTER TABLE audit_findings
    ADD COLUMN IF NOT EXISTS governance_remarks TEXT,
    ADD COLUMN IF NOT EXISTS document_reference TEXT,
    ADD COLUMN IF NOT EXISTS actions_done TEXT;

ALTER TABLE audit_findings
    ALTER COLUMN severity DROP NOT NULL;

ALTER TABLE audits
    ALTER COLUMN scope DROP NOT NULL,
    ALTER COLUMN auditor DROP NOT NULL,
    ALTER COLUMN audit_owner DROP NOT NULL,
    ALTER COLUMN start_date DROP NOT NULL,
    ALTER COLUMN target_completion_date DROP NOT NULL;