-- ============================================================================
-- Migration: 002_policy_governance_and_fixes.sql
-- Policy Governance & AI enhancements + Database Cascade / Key Deletion Fixes
-- ============================================================================

-- 1. Enhance policy_drafts with first-class document metadata and file handling
ALTER TABLE policy_drafts 
    ADD COLUMN IF NOT EXISTS document_number VARCHAR(100) UNIQUE,
    ADD COLUMN IF NOT EXISTS effective_date DATE,
    ADD COLUMN IF NOT EXISTS next_review_date DATE,
    ADD COLUMN IF NOT EXISTS review_frequency VARCHAR(50) DEFAULT 'annual',
    ADD COLUMN IF NOT EXISTS workflow_stage VARCHAR(50) DEFAULT 'draft',
    ADD COLUMN IF NOT EXISTS reviewer_decision VARCHAR(50),
    ADD COLUMN IF NOT EXISTS reviewer_comments TEXT,
    ADD COLUMN IF NOT EXISTS review_date TIMESTAMP WITH TIME ZONE,
    ADD COLUMN IF NOT EXISTS approver_decision VARCHAR(50),
    ADD COLUMN IF NOT EXISTS approver_comments TEXT,
    ADD COLUMN IF NOT EXISTS file_path TEXT,
    ADD COLUMN IF NOT EXISTS file_name VARCHAR(255),
    ADD COLUMN IF NOT EXISTS file_size INT,
    ADD COLUMN IF NOT EXISTS file_mime_type VARCHAR(100);

-- Update status constraint on policy_drafts to include superseded & archived
DO $$ 
BEGIN 
    ALTER TABLE policy_drafts DROP CONSTRAINT IF EXISTS policy_drafts_status_check;
    ALTER TABLE policy_drafts ADD CONSTRAINT policy_drafts_status_check 
        CHECK (status IN ('draft', 'under_review', 'pending_approval', 'approved', 'superseded', 'archived'));
EXCEPTION
    WHEN OTHERS THEN NULL;
END $$;

-- Backfill document_number for any existing records
UPDATE policy_drafts 
SET document_number = 'POL-CYBER-00' || substr(replace(id::text, '-', ''), 1, 3) 
WHERE document_number IS NULL;

CREATE INDEX IF NOT EXISTS idx_policy_drafts_doc_num ON policy_drafts(document_number);
CREATE INDEX IF NOT EXISTS idx_policy_drafts_next_review ON policy_drafts(next_review_date);

-- 2. Policy Version History
CREATE TABLE IF NOT EXISTS policy_versions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    policy_id UUID NOT NULL REFERENCES policy_drafts(id) ON DELETE CASCADE,
    version VARCHAR(50) NOT NULL,
    content TEXT NOT NULL,
    change_summary TEXT,
    author_name VARCHAR(255) NOT NULL,
    status VARCHAR(50) NOT NULL,
    approver_name VARCHAR(255),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_policy_versions_policy_id ON policy_versions(policy_id);
CREATE INDEX IF NOT EXISTS idx_policy_versions_created ON policy_versions(created_at DESC);

-- 3. Policy Framework & Control Mappings (Manual + AI suggestions)
CREATE TABLE IF NOT EXISTS policy_framework_mappings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    policy_id UUID NOT NULL REFERENCES policy_drafts(id) ON DELETE CASCADE,
    requirement_id UUID NOT NULL REFERENCES framework_requirements(id) ON DELETE CASCADE,
    mapping_status VARCHAR(50) NOT NULL DEFAULT 'approved' CHECK (mapping_status IN ('suggested', 'approved', 'rejected')),
    is_ai_suggested BOOLEAN DEFAULT FALSE,
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (policy_id, requirement_id)
);

CREATE INDEX IF NOT EXISTS idx_policy_mappings_policy_id ON policy_framework_mappings(policy_id);
CREATE INDEX IF NOT EXISTS idx_policy_mappings_req_id ON policy_framework_mappings(requirement_id);

-- 4. Policy Activity & Audit Timeline
CREATE TABLE IF NOT EXISTS policy_activities (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    policy_id UUID NOT NULL REFERENCES policy_drafts(id) ON DELETE CASCADE,
    action VARCHAR(100) NOT NULL,
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    user_name VARCHAR(255) NOT NULL,
    details TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_policy_activities_policy_id ON policy_activities(policy_id);
CREATE INDEX IF NOT EXISTS idx_policy_activities_created ON policy_activities(created_at DESC);

-- 5. Foreign Key and Synchronized Deletion Integrity
-- Ensure linked_document_id properly sets null on delete from documents table
DO $$ 
BEGIN 
    ALTER TABLE policy_drafts DROP CONSTRAINT IF EXISTS policy_drafts_linked_document_id_fkey;
    ALTER TABLE policy_drafts ADD CONSTRAINT policy_drafts_linked_document_id_fkey 
        FOREIGN KEY (linked_document_id) REFERENCES documents(id) ON DELETE SET NULL;
EXCEPTION
    WHEN OTHERS THEN NULL;
END $$;
