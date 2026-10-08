-- Preserve the policy's stated review cycle alongside existing start/end lifecycle dates.
ALTER TABLE documents
    ADD COLUMN IF NOT EXISTS review_cycle_value INTEGER,
    ADD COLUMN IF NOT EXISTS review_cycle_unit VARCHAR(10),
    ADD COLUMN IF NOT EXISTS review_cycle_text TEXT;

ALTER TABLE documents
    ADD CONSTRAINT chk_documents_review_cycle
    CHECK (
        (review_cycle_value IS NULL AND review_cycle_unit IS NULL)
        OR (review_cycle_value > 0 AND review_cycle_unit IN ('month', 'year'))
    );