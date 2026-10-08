-- Additive repository metadata for provider-backed documents.
-- Existing local file columns remain the backward-compatible storage path.
ALTER TABLE documents
    ADD COLUMN IF NOT EXISTS storage_provider VARCHAR(50) NOT NULL DEFAULT 'local',
    ADD COLUMN IF NOT EXISTS repository_site_id VARCHAR(255),
    ADD COLUMN IF NOT EXISTS repository_drive_id VARCHAR(255),
    ADD COLUMN IF NOT EXISTS repository_item_id VARCHAR(255),
    ADD COLUMN IF NOT EXISTS repository_web_url TEXT,
    ADD COLUMN IF NOT EXISTS repository_path TEXT,
    ADD COLUMN IF NOT EXISTS repository_etag VARCHAR(255),
    ADD COLUMN IF NOT EXISTS repository_last_synced_at TIMESTAMP WITH TIME ZONE;

ALTER TABLE documents
    ADD CONSTRAINT chk_documents_storage_provider
    CHECK (storage_provider IN ('local', 'onedrive', 'sharepoint'));

CREATE INDEX IF NOT EXISTS idx_documents_repository_item
    ON documents(storage_provider, repository_drive_id, repository_item_id);