-- Repository uploads can exist before lifecycle metadata is confirmed.
ALTER TABLE documents
    ADD COLUMN IF NOT EXISTS metadata_status VARCHAR(30) NOT NULL DEFAULT 'manual';

ALTER TABLE documents
    ALTER COLUMN start_date DROP NOT NULL,
    ALTER COLUMN end_date DROP NOT NULL;

ALTER TABLE documents
    DROP CONSTRAINT IF EXISTS documents_document_type_check;

ALTER TABLE documents
    ADD CONSTRAINT documents_document_type_check
    CHECK (document_type IN ('policy', 'procedure', 'standard', 'playbook', 'guideline', 'unclassified'));

ALTER TABLE documents
    ADD CONSTRAINT chk_documents_metadata_status
    CHECK (metadata_status IN ('auto_detected', 'review_required', 'manual'));

CREATE INDEX IF NOT EXISTS idx_documents_metadata_status ON documents(metadata_status);