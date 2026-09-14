-- Additive stabilisation migration. Existing identifiers are preserved.

CREATE TABLE IF NOT EXISTS grc_number_sequences (
    sequence_key VARCHAR(255) PRIMARY KEY,
    next_value BIGINT NOT NULL DEFAULT 1,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

DO $$
BEGIN
    ALTER TABLE audit_findings DROP CONSTRAINT IF EXISTS audit_findings_status_check;
    ALTER TABLE audit_findings ADD CONSTRAINT audit_findings_status_check
        CHECK (status IN ('open', 'remediation_in_progress', 'pending_verification', 'closed'));
EXCEPTION WHEN OTHERS THEN
    NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_grc_number_sequences_updated_at ON grc_number_sequences(updated_at);

-- Seed counters above existing values so new records cannot collide with legacy data.
INSERT INTO grc_number_sequences (sequence_key, next_value)
SELECT 'framework', COALESCE(MAX(NULLIF(regexp_replace(code, '\\D', '', 'g'), '')::BIGINT), 0) + 1
FROM frameworks
WHERE code ~ '^FRM-[0-9]+$'
ON CONFLICT (sequence_key) DO UPDATE SET next_value = GREATEST(grc_number_sequences.next_value, EXCLUDED.next_value);

INSERT INTO grc_number_sequences (sequence_key, next_value)
SELECT 'risk:' || EXTRACT(YEAR FROM CURRENT_DATE)::INT,
    COALESCE(MAX(substring(risk_code FROM '-([0-9]+)$')::BIGINT), 0) + 1
FROM risks
WHERE risk_code LIKE 'RSK-' || EXTRACT(YEAR FROM CURRENT_DATE)::INT || '-%'
ON CONFLICT (sequence_key) DO UPDATE SET next_value = GREATEST(grc_number_sequences.next_value, EXCLUDED.next_value);

INSERT INTO grc_number_sequences (sequence_key, next_value)
SELECT 'document:' || split_part(document_number, '-', 1) || ':' || split_part(document_number, '-', 2),
    COALESCE(MAX(substring(document_number FROM '-([0-9]+)$')::BIGINT), 0) + 1
FROM documents
WHERE document_number ~ '^[A-Z]+-[A-Z0-9]+-[0-9]+$'
GROUP BY split_part(document_number, '-', 1), split_part(document_number, '-', 2)
ON CONFLICT (sequence_key) DO UPDATE SET next_value = GREATEST(grc_number_sequences.next_value, EXCLUDED.next_value);

INSERT INTO grc_number_sequences (sequence_key, next_value)
SELECT 'finding:' || audit_id, COALESCE(MAX(substring(finding_code FROM '-FND-([0-9]+)$')::BIGINT), 0) + 1
FROM audit_findings
WHERE finding_code ~ '-FND-[0-9]+$'
GROUP BY audit_id
ON CONFLICT (sequence_key) DO UPDATE SET next_value = GREATEST(grc_number_sequences.next_value, EXCLUDED.next_value);