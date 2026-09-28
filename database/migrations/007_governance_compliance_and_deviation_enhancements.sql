-- Governance recurrence, control guidance, and multi-risk deviation relationships.
-- This migration is additive and preserves legacy data and workflows.

-- 1. Preserve recurring governance activity occurrences as a traceable series.
ALTER TABLE governance_activities
    ADD COLUMN IF NOT EXISTS recurrence_series_id UUID,
    ADD COLUMN IF NOT EXISTS previous_occurrence_id UUID REFERENCES governance_activities(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS completion_date DATE,
    ADD COLUMN IF NOT EXISTS occurrence_number INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS is_recurring BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE governance_activities
SET recurrence_series_id = id,
    is_recurring = frequency <> 'ad_hoc'
WHERE recurrence_series_id IS NULL;

ALTER TABLE governance_activities
    ALTER COLUMN recurrence_series_id SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_gov_activities_series ON governance_activities(recurrence_series_id, occurrence_number);
CREATE INDEX IF NOT EXISTS idx_gov_activities_previous ON governance_activities(previous_occurrence_id);

-- 2. Keep implementation guidance separate from assessable framework controls.
CREATE TABLE IF NOT EXISTS framework_requirement_guidance (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    requirement_id UUID NOT NULL REFERENCES framework_requirements(id) ON DELETE CASCADE,
    source_standard VARCHAR(255) NOT NULL,
    guidance_reference VARCHAR(100) NOT NULL,
    guidance_text TEXT NOT NULL,
    source_page INTEGER,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (requirement_id, source_standard, guidance_reference)
);

CREATE INDEX IF NOT EXISTS idx_requirement_guidance_requirement ON framework_requirement_guidance(requirement_id);

-- Reclassify ISO/IEC 27002 as implementation guidance for ISO/IEC 27001 controls.
-- Existing ISO 27002 assessments and relationships are retained on the archived framework.
INSERT INTO framework_requirement_guidance (requirement_id, source_standard, guidance_reference, guidance_text)
SELECT target_requirement.id, 'ISO/IEC 27002:2022', guidance_requirement.clause_number, guidance_requirement.description
FROM frameworks target_framework
JOIN framework_requirements target_requirement ON target_requirement.framework_id = target_framework.id
JOIN frameworks guidance_framework ON guidance_framework.code = 'ISO-IEC-27002-2022'
JOIN framework_requirements guidance_requirement
    ON guidance_requirement.framework_id = guidance_framework.id
    AND guidance_requirement.clause_number = target_requirement.clause_number
WHERE target_framework.code = 'ISO-IEC-27001-2022'
ON CONFLICT (requirement_id, source_standard, guidance_reference) DO UPDATE
SET guidance_text = EXCLUDED.guidance_text,
        updated_at = CURRENT_TIMESTAMP;

UPDATE frameworks
SET lifecycle_status = 'archived', applicability_status = 'reference_only', updated_at = CURRENT_TIMESTAMP
WHERE code = 'ISO-IEC-27002-2022';

-- 3. Allow a formal deviation to relate to multiple risk scenarios.
CREATE TABLE IF NOT EXISTS risk_deviation_risks (
    deviation_id UUID NOT NULL REFERENCES risk_deviations(id) ON DELETE CASCADE,
    risk_id UUID NOT NULL REFERENCES risks(id) ON DELETE RESTRICT,
    relationship_note TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (deviation_id, risk_id)
);

INSERT INTO risk_deviation_risks (deviation_id, risk_id)
SELECT id, related_risk_id
FROM risk_deviations
WHERE related_risk_id IS NOT NULL
ON CONFLICT (deviation_id, risk_id) DO NOTHING;

ALTER TABLE risk_deviations
    ADD COLUMN IF NOT EXISTS deviated_requirement TEXT,
    ADD COLUMN IF NOT EXISTS review_date DATE,
    ADD COLUMN IF NOT EXISTS closure_reason TEXT,
    ADD COLUMN IF NOT EXISTS approval_comments TEXT;

CREATE INDEX IF NOT EXISTS idx_risk_deviation_risks_risk ON risk_deviation_risks(risk_id);