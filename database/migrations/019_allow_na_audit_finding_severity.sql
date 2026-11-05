ALTER TABLE audit_findings
    DROP CONSTRAINT IF EXISTS audit_findings_severity_check;

ALTER TABLE audit_findings
    ADD CONSTRAINT audit_findings_severity_check
    CHECK (severity IS NULL OR severity IN ('low', 'medium', 'high', 'critical', 'na'));