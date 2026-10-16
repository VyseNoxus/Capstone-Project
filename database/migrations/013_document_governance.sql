CREATE TABLE IF NOT EXISTS document_governance (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id UUID NOT NULL UNIQUE REFERENCES documents(id) ON DELETE CASCADE,
    governance_status VARCHAR(30) NOT NULL DEFAULT 'draft'
        CHECK (governance_status IN ('draft', 'under_review', 'pending_approval', 'approved', 'rejected', 'superseded', 'archived')),
    reviewer_id UUID REFERENCES users(id) ON DELETE SET NULL,
    approver_id UUID REFERENCES users(id) ON DELETE SET NULL,
    review_started_at TIMESTAMP WITH TIME ZONE,
    submitted_for_approval_at TIMESTAMP WITH TIME ZONE,
    approved_at TIMESTAMP WITH TIME ZONE,
    rejected_at TIMESTAMP WITH TIME ZONE,
    approval_comments TEXT,
    supersedes_document_id UUID REFERENCES documents(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_document_governance_status ON document_governance(governance_status);

ALTER TABLE requirement_document_links
    ADD COLUMN IF NOT EXISTS mapping_status VARCHAR(30) NOT NULL DEFAULT 'approved',
    ADD COLUMN IF NOT EXISTS mapping_source VARCHAR(30) NOT NULL DEFAULT 'manual',
    ADD COLUMN IF NOT EXISTS confidence NUMERIC(5,2),
    ADD COLUMN IF NOT EXISTS reason TEXT,
    ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMP WITH TIME ZONE;

ALTER TABLE requirement_document_links
    DROP CONSTRAINT IF EXISTS chk_requirement_document_links_mapping_status;
ALTER TABLE requirement_document_links
    ADD CONSTRAINT chk_requirement_document_links_mapping_status
    CHECK (mapping_status IN ('suggested', 'approved', 'rejected'));

ALTER TABLE requirement_document_links
    DROP CONSTRAINT IF EXISTS chk_requirement_document_links_mapping_source;
ALTER TABLE requirement_document_links
    ADD CONSTRAINT chk_requirement_document_links_mapping_source
    CHECK (mapping_source IN ('manual', 'ai_suggested', 'imported'));

INSERT INTO document_governance (document_id, governance_status, approved_at, approval_comments)
SELECT linked_document_id, COALESCE(status, 'draft'), approval_date, approver_comments
FROM policy_drafts
WHERE linked_document_id IS NOT NULL
ON CONFLICT (document_id) DO NOTHING;

INSERT INTO requirement_document_links (
    requirement_id, document_id, relationship_type, mapping_status, mapping_source, reason
)
SELECT pfm.requirement_id, pd.linked_document_id, 'supports_requirement', pfm.mapping_status,
       CASE WHEN pfm.is_ai_suggested THEN 'ai_suggested' ELSE 'imported' END, pfm.notes
FROM policy_framework_mappings pfm
JOIN policy_drafts pd ON pd.id = pfm.policy_id
WHERE pd.linked_document_id IS NOT NULL
ON CONFLICT (requirement_id, document_id) DO UPDATE SET
    mapping_status = EXCLUDED.mapping_status,
    mapping_source = EXCLUDED.mapping_source,
    reason = COALESCE(requirement_document_links.reason, EXCLUDED.reason);