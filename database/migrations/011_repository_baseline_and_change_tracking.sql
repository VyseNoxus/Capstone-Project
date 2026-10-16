CREATE TABLE IF NOT EXISTS repository_configurations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    storage_provider VARCHAR(50) NOT NULL CHECK (storage_provider IN ('onedrive', 'sharepoint')),
    repository_drive_id VARCHAR(255) NOT NULL,
    repository_root_item_id VARCHAR(255) NOT NULL,
    baseline_established_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (storage_provider, repository_drive_id, repository_root_item_id)
);

ALTER TABLE documents
    ADD COLUMN IF NOT EXISTS repository_content_etag VARCHAR(255),
    ADD COLUMN IF NOT EXISTS is_repository_baseline BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS repository_status VARCHAR(30) NOT NULL DEFAULT 'available',
    ADD COLUMN IF NOT EXISTS first_seen_at TIMESTAMP WITH TIME ZONE;

ALTER TABLE documents DROP CONSTRAINT IF EXISTS chk_documents_metadata_status;
ALTER TABLE documents
    ADD CONSTRAINT chk_documents_metadata_status
    CHECK (metadata_status IN ('baseline', 'auto_detected', 'review_required', 'manual'));

ALTER TABLE documents
    ADD CONSTRAINT chk_documents_repository_status
    CHECK (repository_status IN ('available', 'missing'));

CREATE INDEX IF NOT EXISTS idx_documents_repository_identity
    ON documents(storage_provider, repository_drive_id, repository_item_id);