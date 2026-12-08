-- 022: Risk management revamp.
--   * Risk Assessments: assessment exercises conducted in the organisation (past and ongoing),
--     e.g. "FY2026 Annual IT Risk Assessment". Not to be confused with risk_assessments, which
--     holds the 1-to-1 inherent/current scoring of a single register risk.
--   * Risk Items: individual open/closed risk items (issues, weaknesses, observations) raised by an
--     assessment or another source, optionally linked to an Enterprise Risk Register entry.
--   * Risk Deviations are now presented as Risk Exceptions; existing DEV- codes become EXC-.
-- Idempotent: also executed by docker-entrypoint-initdb.d on a fresh database.

CREATE TABLE IF NOT EXISTS risk_assessment_exercises (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    assessment_code VARCHAR(50) NOT NULL UNIQUE,
    title VARCHAR(255) NOT NULL,
    assessment_type VARCHAR(50) NOT NULL DEFAULT 'periodic'
        CHECK (assessment_type IN ('periodic', 'project', 'third_party', 'change', 'regulatory', 'ad_hoc')),
    scope TEXT,
    methodology TEXT,
    business_unit VARCHAR(150),
    lead_assessor VARCHAR(255) NOT NULL,
    start_date DATE NOT NULL DEFAULT CURRENT_DATE,
    target_end_date DATE,
    completed_date DATE,
    status VARCHAR(50) NOT NULL DEFAULT 'planned'
        CHECK (status IN ('planned', 'in_progress', 'under_review', 'completed', 'cancelled')),
    summary TEXT,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_risk_assessment_exercise_dates CHECK (target_end_date IS NULL OR target_end_date >= start_date)
);

CREATE INDEX IF NOT EXISTS idx_risk_assessment_exercises_status ON risk_assessment_exercises(status);

CREATE TABLE IF NOT EXISTS risk_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    item_code VARCHAR(50) NOT NULL UNIQUE,
    title VARCHAR(255) NOT NULL,
    description TEXT,
    assessment_id UUID REFERENCES risk_assessment_exercises(id) ON DELETE SET NULL,
    risk_id UUID REFERENCES risks(id) ON DELETE SET NULL,
    source VARCHAR(50) NOT NULL DEFAULT 'risk_assessment'
        CHECK (source IN ('risk_assessment', 'audit', 'incident', 'vulnerability', 'third_party', 'self_identified')),
    severity VARCHAR(20) NOT NULL DEFAULT 'medium'
        CHECK (severity IN ('low', 'medium', 'high', 'critical')),
    owner VARCHAR(255) NOT NULL,
    business_unit VARCHAR(150),
    action_plan TEXT,
    identified_date DATE NOT NULL DEFAULT CURRENT_DATE,
    due_date DATE,
    status VARCHAR(30) NOT NULL DEFAULT 'open'
        CHECK (status IN ('open', 'in_progress', 'closed')),
    closed_date DATE,
    closure_notes TEXT,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_risk_item_closure CHECK (status <> 'closed' OR (closed_date IS NOT NULL AND closure_notes IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS idx_risk_items_status ON risk_items(status);
CREATE INDEX IF NOT EXISTS idx_risk_items_assessment ON risk_items(assessment_id);
CREATE INDEX IF NOT EXISTS idx_risk_items_risk ON risk_items(risk_id);
CREATE INDEX IF NOT EXISTS idx_risk_items_due ON risk_items(due_date) WHERE status <> 'closed';

-- Risk Exceptions: align existing record codes with the new name. Numbering continues from the
-- same 'deviation:<year>' sequence, so codes stay unique.
UPDATE risk_deviations SET deviation_code = 'EXC-' || substring(deviation_code FROM 5)
WHERE deviation_code LIKE 'DEV-%';
