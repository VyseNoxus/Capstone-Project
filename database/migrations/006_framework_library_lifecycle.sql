-- Framework Library lifecycle, provenance, and hierarchy enhancements.
-- This migration is additive and preserves the legacy frameworks.status assessment-workflow field.

ALTER TABLE frameworks
    ADD COLUMN IF NOT EXISTS source_type VARCHAR(20) NOT NULL DEFAULT 'imported',
    ADD COLUMN IF NOT EXISTS is_verified BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS lifecycle_status VARCHAR(20) NOT NULL DEFAULT 'draft',
    ADD COLUMN IF NOT EXISTS applicability_status VARCHAR(30) NOT NULL DEFAULT 'applicable',
    ADD COLUMN IF NOT EXISTS publication_date DATE,
    ADD COLUMN IF NOT EXISTS effective_date DATE,
    ADD COLUMN IF NOT EXISTS source_url TEXT,
    ADD COLUMN IF NOT EXISTS jurisdiction VARCHAR(150),
    ADD COLUMN IF NOT EXISTS framework_type VARCHAR(50),
    ADD COLUMN IF NOT EXISTS supersedes_framework_id UUID REFERENCES frameworks(id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS verified_by UUID REFERENCES users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS verified_at TIMESTAMP WITH TIME ZONE;

DO $$
BEGIN
    ALTER TABLE frameworks DROP CONSTRAINT IF EXISTS frameworks_source_type_check;
    ALTER TABLE frameworks ADD CONSTRAINT frameworks_source_type_check
        CHECK (source_type IN ('builtin', 'organisation', 'imported'));

    ALTER TABLE frameworks DROP CONSTRAINT IF EXISTS frameworks_lifecycle_status_check;
    ALTER TABLE frameworks ADD CONSTRAINT frameworks_lifecycle_status_check
        CHECK (lifecycle_status IN ('draft', 'active', 'superseded', 'archived'));

    ALTER TABLE frameworks DROP CONSTRAINT IF EXISTS frameworks_applicability_status_check;
    ALTER TABLE frameworks ADD CONSTRAINT frameworks_applicability_status_check
        CHECK (applicability_status IN ('applicable', 'partially_applicable', 'reference_only', 'not_applicable'));

    ALTER TABLE frameworks DROP CONSTRAINT IF EXISTS frameworks_framework_type_check;
    ALTER TABLE frameworks ADD CONSTRAINT frameworks_framework_type_check
        CHECK (framework_type IS NULL OR framework_type IN ('regulatory', 'standard', 'guidance', 'control_framework', 'internal', 'contractual', 'other'));
END $$;

-- Preserve legacy records as operationally available imports; do not infer verification.
UPDATE frameworks
SET lifecycle_status = CASE
    WHEN status = 'completed' THEN 'active'
    WHEN status = 'in_assessment' THEN 'active'
    ELSE 'draft'
END
WHERE lifecycle_status = 'draft';

ALTER TABLE framework_requirements
    ADD COLUMN IF NOT EXISTS parent_requirement_id UUID REFERENCES framework_requirements(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS section_reference VARCHAR(100),
    ADD COLUMN IF NOT EXISTS section_title VARCHAR(255),
    ADD COLUMN IF NOT EXISTS requirement_level SMALLINT,
    ADD COLUMN IF NOT EXISTS requirement_type VARCHAR(50),
    ADD COLUMN IF NOT EXISTS source_page INTEGER,
    ADD COLUMN IF NOT EXISTS source_section VARCHAR(255),
    ADD COLUMN IF NOT EXISTS source_file_name VARCHAR(255),
    ADD COLUMN IF NOT EXISTS parser_used VARCHAR(30);

CREATE INDEX IF NOT EXISTS idx_frameworks_source_lifecycle ON frameworks(source_type, lifecycle_status);
CREATE INDEX IF NOT EXISTS idx_frameworks_verified ON frameworks(is_verified);
CREATE INDEX IF NOT EXISTS idx_frameworks_supersedes ON frameworks(supersedes_framework_id);
CREATE INDEX IF NOT EXISTS idx_framework_requirements_section ON framework_requirements(framework_id, section_reference);
CREATE INDEX IF NOT EXISTS idx_framework_requirements_parent ON framework_requirements(parent_requirement_id);
