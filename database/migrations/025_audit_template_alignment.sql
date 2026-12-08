-- 025: Audit register aligned with the organisation's audit workbook (docs/templates/test excel.xlsx).
--   * audits.audit_year: the "Year" column. Previously the year was inferred from start_date or
--     created_at, so an imported 2024 audit with no start date was reported as the import year.
--   * audit_findings.responsible_bu: the "BU responsible" column, kept apart from the action party
--     (responsible_owner) instead of being merged into it.

ALTER TABLE audits ADD COLUMN IF NOT EXISTS audit_year INTEGER;
ALTER TABLE audit_findings ADD COLUMN IF NOT EXISTS responsible_bu VARCHAR(255);

-- Audit codes (AUD-YYYY-NNN) carry the audit's year, including for imported audits without a
-- start date, so they are the best source; then the start date, then the creation date.
UPDATE audits
SET audit_year = COALESCE(
    NULLIF(substring(audit_code FROM '^AUD-(\d{4})-'), '')::int,
    EXTRACT(YEAR FROM start_date)::int,
    EXTRACT(YEAR FROM created_at)::int
)
WHERE audit_year IS NULL;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'audits_audit_year_check') THEN
        ALTER TABLE audits ADD CONSTRAINT audits_audit_year_check CHECK (audit_year IS NULL OR audit_year BETWEEN 1990 AND 2100);
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_audits_name_year ON audits (lower(name), audit_year);
