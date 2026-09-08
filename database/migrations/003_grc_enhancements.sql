-- ============================================================================
-- Migration: 003_grc_enhancements.sql
-- GRC UX, Workflow, and Schema Enhancements
-- ============================================================================

-- 1. Governance Activities: Make activity_type nullable for backward compatibility
ALTER TABLE governance_activities ALTER COLUMN activity_type DROP NOT NULL;

-- 2. Audit Findings: Update status constraint to supported workflow statuses
-- Migrate any legacy data first
UPDATE audit_findings 
SET status = 'remediation_in_progress' 
WHERE status IN ('in_remediation', 'risk_accepted');

UPDATE audit_findings 
SET status = 'pending_verification' 
WHERE status = 'under_review';

DO $$ 
BEGIN 
    ALTER TABLE audit_findings DROP CONSTRAINT IF EXISTS audit_findings_status_check;
    ALTER TABLE audit_findings ADD CONSTRAINT audit_findings_status_check 
        CHECK (status IN ('open', 'remediation_in_progress', 'pending_verification', 'closed'));
EXCEPTION
    WHEN OTHERS THEN NULL;
END $$;

-- 3. Risk Assessments: Support Decimal Scoring from Sub-factors and JSONB Factors
DO $$ 
BEGIN 
    ALTER TABLE risk_assessments DROP CONSTRAINT IF EXISTS risk_assessments_inherent_likelihood_check;
    ALTER TABLE risk_assessments DROP CONSTRAINT IF EXISTS risk_assessments_inherent_impact_check;
    ALTER TABLE risk_assessments DROP CONSTRAINT IF EXISTS risk_assessments_current_likelihood_check;
    ALTER TABLE risk_assessments DROP CONSTRAINT IF EXISTS risk_assessments_current_impact_check;
EXCEPTION
    WHEN OTHERS THEN NULL;
END $$;

ALTER TABLE risk_assessments 
    ALTER COLUMN inherent_likelihood TYPE NUMERIC(6,2),
    ALTER COLUMN inherent_impact TYPE NUMERIC(6,2),
    ALTER COLUMN inherent_score TYPE NUMERIC(6,2),
    ALTER COLUMN current_likelihood TYPE NUMERIC(6,2),
    ALTER COLUMN current_impact TYPE NUMERIC(6,2),
    ALTER COLUMN current_score TYPE NUMERIC(6,2),
    ADD COLUMN IF NOT EXISTS inherent_factors JSONB DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS current_factors JSONB DEFAULT '{}'::jsonb;

-- 4. Risk Scoring Factors and Matrix Config
ALTER TABLE risk_scoring_matrices 
    ADD COLUMN IF NOT EXISTS factor_calculation_method VARCHAR(50) DEFAULT 'equal_average' 
    CHECK (factor_calculation_method IN ('equal_average', 'weighted_average'));

CREATE TABLE IF NOT EXISTS risk_scoring_factors (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    matrix_id UUID REFERENCES risk_scoring_matrices(id) ON DELETE CASCADE,
    factor_key VARCHAR(100) NOT NULL,
    name VARCHAR(255) NOT NULL,
    category VARCHAR(50) NOT NULL CHECK (category IN ('likelihood', 'impact')),
    description TEXT,
    weight NUMERIC(5,2) DEFAULT 1.0,
    is_enabled BOOLEAN DEFAULT TRUE,
    sort_order INT DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (matrix_id, factor_key)
);

CREATE INDEX IF NOT EXISTS idx_risk_scoring_factors_matrix ON risk_scoring_factors(matrix_id);
CREATE INDEX IF NOT EXISTS idx_risk_scoring_factors_cat ON risk_scoring_factors(category);

-- Seed default sub-factors for the default 5x5 Matrix
INSERT INTO risk_scoring_factors (matrix_id, factor_key, name, category, description, weight, sort_order)
VALUES 
    ('55555555-5555-5555-5555-555555555555', 'discoverability', 'Discoverability', 'likelihood', 'Ease with which vulnerability can be discovered', 1.0, 1),
    ('55555555-5555-5555-5555-555555555555', 'exploitability', 'Exploitability', 'likelihood', 'Technical complexity required to exploit vulnerability', 1.0, 2),
    ('55555555-5555-5555-5555-555555555555', 'reproducibility', 'Reproducibility', 'likelihood', 'Consistency with which exploit attempts succeed', 1.0, 3),
    ('55555555-5555-5555-5555-555555555555', 'confidentiality', 'Confidentiality', 'impact', 'Potential loss or disclosure of confidential data', 1.0, 1),
    ('55555555-5555-5555-5555-555555555555', 'integrity', 'Integrity', 'impact', 'Potential unauthorized modification or corruption of data/system', 1.0, 2),
    ('55555555-5555-5555-5555-555555555555', 'availability', 'Availability', 'impact', 'Disruption to system uptime, service access, or operations', 1.0, 3)
ON CONFLICT (matrix_id, factor_key) DO NOTHING;

-- 5. Framework Clause Embeddings and Semantic Index for RAG
CREATE TABLE IF NOT EXISTS framework_clause_embeddings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    requirement_id UUID NOT NULL REFERENCES framework_requirements(id) ON DELETE CASCADE,
    framework_id UUID NOT NULL REFERENCES frameworks(id) ON DELETE CASCADE,
    clause_number VARCHAR(100) NOT NULL,
    title VARCHAR(255) NOT NULL,
    content TEXT NOT NULL,
    tsv TSVECTOR,
    embedding JSONB,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (requirement_id)
);

CREATE INDEX IF NOT EXISTS idx_fce_req_id ON framework_clause_embeddings(requirement_id);
CREATE INDEX IF NOT EXISTS idx_fce_framework_id ON framework_clause_embeddings(framework_id);
CREATE INDEX IF NOT EXISTS idx_fce_tsv ON framework_clause_embeddings USING gin(tsv);

-- Populate framework_clause_embeddings with any existing framework_requirements
INSERT INTO framework_clause_embeddings (requirement_id, framework_id, clause_number, title, content, tsv)
SELECT 
    fr.id,
    fr.framework_id,
    fr.clause_number,
    fr.title,
    fr.clause_number || ' ' || fr.title || ' ' || COALESCE(fr.description, '') || ' ' || COALESCE(fr.category, ''),
    to_tsvector('english', fr.clause_number || ' ' || fr.title || ' ' || COALESCE(fr.description, '') || ' ' || COALESCE(fr.category, ''))
FROM framework_requirements fr
ON CONFLICT (requirement_id) DO NOTHING;
