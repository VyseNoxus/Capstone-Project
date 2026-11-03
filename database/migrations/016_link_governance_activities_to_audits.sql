-- Allow governance activities to be associated with an audit register record.
ALTER TABLE governance_activities
    ADD COLUMN IF NOT EXISTS related_audit_id UUID REFERENCES audits(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_gov_activities_related_audit
    ON governance_activities(related_audit_id);