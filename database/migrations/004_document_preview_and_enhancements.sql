-- ============================================================================
-- 004_document_preview_and_enhancements.sql
-- GRC Platform: Document Preview, Audit Evidence Documents & Finding Uniqueness
-- ============================================================================

-- 1. Add preview_html to documents table for cached rich rendering (DOCX, Markdown)
ALTER TABLE documents 
ADD COLUMN IF NOT EXISTS preview_html TEXT;

-- 2. Audit Evidence / Workpaper Documents Table
CREATE TABLE IF NOT EXISTS audit_documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    audit_id UUID NOT NULL REFERENCES audits(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    file_path TEXT NOT NULL,
    file_name VARCHAR(255) NOT NULL,
    file_size INT,
    file_mime_type VARCHAR(100),
    uploaded_by VARCHAR(255) NOT NULL DEFAULT 'GRC Team',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_audit_documents_audit_id ON audit_documents(audit_id);

-- 3. Unique finding code within parent audit constraint
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'uq_audit_findings_audit_code'
    ) THEN
        ALTER TABLE audit_findings ADD CONSTRAINT uq_audit_findings_audit_code UNIQUE (audit_id, finding_code);
    END IF;
EXCEPTION
    WHEN duplicate_table OR duplicate_object THEN
        NULL;
END $$;

-- 4. Unique document_number constraint assurance
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'uq_documents_number'
    ) THEN
        ALTER TABLE documents ADD CONSTRAINT uq_documents_number UNIQUE (document_number);
    END IF;
EXCEPTION
    WHEN duplicate_table OR duplicate_object THEN
        NULL;
END $$;

-- 5. Add evidence file attachment columns to audit_findings
--    (enables per-finding evidence file download via GET /governance/findings/:id/evidence/download)
ALTER TABLE audit_findings
ADD COLUMN IF NOT EXISTS evidence_file_path TEXT,
ADD COLUMN IF NOT EXISTS evidence_file_name VARCHAR(255),
ADD COLUMN IF NOT EXISTS evidence_mime_type VARCHAR(100);

-- 6. Add file_mime_type to policy_drafts for proper Content-Disposition streaming
ALTER TABLE policy_drafts
ADD COLUMN IF NOT EXISTS file_mime_type VARCHAR(100);

-- 7. Add file_mime_type to evidence for proper Content-Disposition streaming
ALTER TABLE evidence
ADD COLUMN IF NOT EXISTS file_mime_type VARCHAR(100);
