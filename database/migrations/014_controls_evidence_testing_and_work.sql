-- Common control library, reusable evidence, control testing, and actionable work.
-- This migration extends existing compliance evidence without changing assessment authority.

CREATE TABLE IF NOT EXISTS controls (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    control_code VARCHAR(50) NOT NULL UNIQUE,
    control_name VARCHAR(255) NOT NULL,
    description TEXT,
    control_objective TEXT,
    control_category VARCHAR(150),
    control_type VARCHAR(50),
    implementation_status VARCHAR(50) NOT NULL DEFAULT 'not_implemented'
        CHECK (implementation_status IN ('not_implemented', 'partially_implemented', 'implemented', 'not_applicable')),
    control_owner_id UUID REFERENCES users(id) ON DELETE SET NULL,
    business_owner_id UUID REFERENCES users(id) ON DELETE SET NULL,
    test_frequency VARCHAR(50),
    last_test_date DATE,
    next_test_date DATE,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_controls_status ON controls(implementation_status);
CREATE INDEX IF NOT EXISTS idx_controls_owner ON controls(control_owner_id);
CREATE INDEX IF NOT EXISTS idx_controls_next_test ON controls(next_test_date) WHERE is_active = TRUE;

CREATE TABLE IF NOT EXISTS control_requirement_links (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    control_id UUID NOT NULL REFERENCES controls(id) ON DELETE CASCADE,
    framework_requirement_id UUID NOT NULL REFERENCES framework_requirements(id) ON DELETE CASCADE,
    mapping_status VARCHAR(30) NOT NULL DEFAULT 'approved'
        CHECK (mapping_status IN ('suggested', 'approved', 'rejected')),
    mapping_source VARCHAR(30) NOT NULL DEFAULT 'manual'
        CHECK (mapping_source IN ('manual', 'ai_suggested', 'imported')),
    confidence NUMERIC(5,2),
    reason TEXT,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMP WITH TIME ZONE,
    UNIQUE (control_id, framework_requirement_id)
);

CREATE INDEX IF NOT EXISTS idx_control_requirement_requirement ON control_requirement_links(framework_requirement_id);

CREATE TABLE IF NOT EXISTS control_risk_links (
    control_id UUID NOT NULL REFERENCES controls(id) ON DELETE CASCADE,
    risk_id UUID NOT NULL REFERENCES risks(id) ON DELETE CASCADE,
    relationship_note TEXT,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (control_id, risk_id)
);

-- Existing evidence remains valid requirement-level evidence. New metadata makes it reusable.
ALTER TABLE evidence
    ALTER COLUMN requirement_id DROP NOT NULL,
    ADD COLUMN IF NOT EXISTS evidence_type VARCHAR(100),
    ADD COLUMN IF NOT EXISTS source_type VARCHAR(50) NOT NULL DEFAULT 'upload'
        CHECK (source_type IN ('upload', 'document', 'repository', 'external_link', 'manual')),
    ADD COLUMN IF NOT EXISTS document_id UUID REFERENCES documents(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS collection_date DATE,
    ADD COLUMN IF NOT EXISTS valid_from DATE,
    ADD COLUMN IF NOT EXISTS valid_until DATE,
    ADD COLUMN IF NOT EXISTS next_refresh_date DATE,
    ADD COLUMN IF NOT EXISTS refresh_frequency VARCHAR(50),
    ADD COLUMN IF NOT EXISTS updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE evidence
SET collection_date = COALESCE(collection_date, evidence_date),
    valid_from = COALESCE(valid_from, evidence_date)
WHERE collection_date IS NULL OR valid_from IS NULL;

CREATE INDEX IF NOT EXISTS idx_evidence_document ON evidence(document_id);
CREATE INDEX IF NOT EXISTS idx_evidence_refresh ON evidence(next_refresh_date) WHERE is_archived = FALSE;

CREATE TABLE IF NOT EXISTS control_evidence_links (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    control_id UUID NOT NULL REFERENCES controls(id) ON DELETE CASCADE,
    evidence_id UUID NOT NULL REFERENCES evidence(id) ON DELETE CASCADE,
    evidence_purpose TEXT,
    linked_by UUID REFERENCES users(id) ON DELETE SET NULL,
    linked_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (control_id, evidence_id)
);

CREATE INDEX IF NOT EXISTS idx_control_evidence_evidence ON control_evidence_links(evidence_id);

CREATE TABLE IF NOT EXISTS control_tests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    control_id UUID NOT NULL REFERENCES controls(id) ON DELETE CASCADE,
    test_type VARCHAR(100),
    test_period_start DATE,
    test_period_end DATE,
    tester_id UUID REFERENCES users(id) ON DELETE SET NULL,
    test_date DATE NOT NULL DEFAULT CURRENT_DATE,
    design_effectiveness VARCHAR(30) NOT NULL DEFAULT 'not_assessed'
        CHECK (design_effectiveness IN ('effective', 'ineffective', 'not_assessed')),
    operating_effectiveness VARCHAR(30) NOT NULL DEFAULT 'not_assessed'
        CHECK (operating_effectiveness IN ('effective', 'partially_effective', 'ineffective', 'not_assessed')),
    overall_result VARCHAR(30) NOT NULL DEFAULT 'not_tested'
        CHECK (overall_result IN ('effective', 'partially_effective', 'ineffective', 'not_tested')),
    test_procedure TEXT,
    sample_size INTEGER,
    notes TEXT,
    next_test_date DATE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_control_tests_control ON control_tests(control_id, test_date DESC);

CREATE TABLE IF NOT EXISTS control_test_evidence_links (
    control_test_id UUID NOT NULL REFERENCES control_tests(id) ON DELETE CASCADE,
    evidence_id UUID NOT NULL REFERENCES evidence(id) ON DELETE CASCADE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (control_test_id, evidence_id)
);

CREATE TABLE IF NOT EXISTS work_tasks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    task_key VARCHAR(255) UNIQUE,
    task_type VARCHAR(80) NOT NULL,
    title VARCHAR(255) NOT NULL,
    description TEXT,
    assigned_to UUID REFERENCES users(id) ON DELETE SET NULL,
    assigned_by UUID REFERENCES users(id) ON DELETE SET NULL,
    source_module VARCHAR(80) NOT NULL,
    source_entity_type VARCHAR(80) NOT NULL,
    source_entity_id UUID,
    priority VARCHAR(20) NOT NULL DEFAULT 'medium'
        CHECK (priority IN ('low', 'medium', 'high', 'critical')),
    status VARCHAR(20) NOT NULL DEFAULT 'open'
        CHECK (status IN ('open', 'in_progress', 'blocked', 'completed', 'cancelled')),
    due_date DATE,
    completed_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_work_tasks_assignee ON work_tasks(assigned_to, status, due_date);
CREATE INDEX IF NOT EXISTS idx_work_tasks_source ON work_tasks(source_entity_type, source_entity_id);

CREATE TABLE IF NOT EXISTS audit_finding_control_links (
    audit_finding_id UUID NOT NULL REFERENCES audit_findings(id) ON DELETE CASCADE,
    control_id UUID NOT NULL REFERENCES controls(id) ON DELETE CASCADE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (audit_finding_id, control_id)
);

CREATE TABLE IF NOT EXISTS audit_finding_evidence_links (
    audit_finding_id UUID NOT NULL REFERENCES audit_findings(id) ON DELETE CASCADE,
    evidence_id UUID NOT NULL REFERENCES evidence(id) ON DELETE CASCADE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (audit_finding_id, evidence_id)
);

INSERT INTO grc_number_sequences (sequence_key, next_value)
SELECT 'control', COALESCE(MAX(NULLIF(regexp_replace(control_code, '\\D', '', 'g'), '')::BIGINT), 0) + 1
FROM controls
WHERE control_code ~ '^CTL-[0-9]+$'
ON CONFLICT (sequence_key) DO UPDATE SET next_value = GREATEST(grc_number_sequences.next_value, EXCLUDED.next_value);