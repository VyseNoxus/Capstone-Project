-- 023: Align the risk module with the organisation's Excel risk template
--      (docs/templates/Risk Template.xlsx), so all four sheets can be imported and exported.
--   * New 'medium_high' rating band (template ratings: Low, Medium, Medium High, High).
--   * Enterprise Risk Register: identification source, re-evaluation date, additional details,
--     treatment progress status; inherent scoring becomes optional (the register sheet only
--     carries current scoring).
--   * Risk Items and Risk Exceptions: the template's full risk profile (scenario, inherent and
--     current scoring, treatment, review cycle and C&G / BU remarks).
--   * Risk Assessments: template fields plus manually recorded counts, kept alongside the counts
--     derived from linked risk items and exceptions.
--   * Record codes follow the template: RR- (register) and RE- (exceptions).
-- Idempotent: also executed by docker-entrypoint-initdb.d on a fresh database.

-- ---------------------------------------------------------------------------
-- 1. Rating bands: add medium_high everywhere a risk rating is stored
-- ---------------------------------------------------------------------------
ALTER TABLE risk_assessments DROP CONSTRAINT IF EXISTS risk_assessments_inherent_rating_check;
ALTER TABLE risk_assessments DROP CONSTRAINT IF EXISTS risk_assessments_current_rating_check;
ALTER TABLE risk_assessments
    ADD CONSTRAINT risk_assessments_inherent_rating_check
        CHECK (inherent_rating IN ('low', 'medium', 'medium_high', 'high', 'critical')),
    ADD CONSTRAINT risk_assessments_current_rating_check
        CHECK (current_rating IN ('low', 'medium', 'medium_high', 'high', 'critical'));

ALTER TABLE risk_treatments DROP CONSTRAINT IF EXISTS risk_treatments_residual_rating_check;
ALTER TABLE risk_treatments
    ADD CONSTRAINT risk_treatments_residual_rating_check
        CHECK (residual_rating IN ('low', 'medium', 'medium_high', 'high', 'critical'));

ALTER TABLE risk_deviations DROP CONSTRAINT IF EXISTS risk_deviations_risk_rating_check;
ALTER TABLE risk_deviations
    ADD CONSTRAINT risk_deviations_risk_rating_check
        CHECK (risk_rating IN ('low', 'medium', 'medium_high', 'high', 'critical'));

ALTER TABLE risk_items DROP CONSTRAINT IF EXISTS risk_items_severity_check;
ALTER TABLE risk_items
    ADD CONSTRAINT risk_items_severity_check
        CHECK (severity IN ('low', 'medium', 'medium_high', 'high', 'critical'));

-- ---------------------------------------------------------------------------
-- 2. Scoring matrix: per-category factor aggregation and per-level factor criteria
-- ---------------------------------------------------------------------------
-- factor_calculation_method now applies to likelihood; impact has its own method because the
-- template takes the highest of Confidentiality / Integrity / Availability.
ALTER TABLE risk_scoring_matrices
    ADD COLUMN IF NOT EXISTS impact_factor_method VARCHAR(30) NOT NULL DEFAULT 'maximum';
ALTER TABLE risk_scoring_matrices DROP CONSTRAINT IF EXISTS risk_scoring_matrices_impact_factor_method_check;
ALTER TABLE risk_scoring_matrices
    ADD CONSTRAINT risk_scoring_matrices_impact_factor_method_check
        CHECK (impact_factor_method IN ('equal_average', 'weighted_average', 'maximum'));
ALTER TABLE risk_scoring_matrices DROP CONSTRAINT IF EXISTS risk_scoring_matrices_factor_calculation_method_check;
ALTER TABLE risk_scoring_matrices
    ADD CONSTRAINT risk_scoring_matrices_factor_calculation_method_check
        CHECK (factor_calculation_method IN ('equal_average', 'weighted_average', 'maximum'));

-- {"1": "criteria for level 1", ..., "5": "criteria for level 5"}
ALTER TABLE risk_scoring_factors
    ADD COLUMN IF NOT EXISTS level_criteria JSONB NOT NULL DEFAULT '{}'::jsonb;

-- ---------------------------------------------------------------------------
-- 3. Enterprise Risk Register
-- ---------------------------------------------------------------------------
ALTER TABLE risks
    ADD COLUMN IF NOT EXISTS identification_source VARCHAR(255),
    ADD COLUMN IF NOT EXISTS reevaluation_date DATE,
    ADD COLUMN IF NOT EXISTS additional_details TEXT;
-- The register sheet carries no system, GAR number or department; titles are editable in-app.
ALTER TABLE risks ALTER COLUMN system_name SET DEFAULT '';
ALTER TABLE risks ALTER COLUMN gar_number SET DEFAULT '';
ALTER TABLE risks ALTER COLUMN team_department SET DEFAULT '';

-- Inherent scoring is optional (the register sheet only carries current scoring).
ALTER TABLE risk_assessments ALTER COLUMN inherent_likelihood DROP NOT NULL;
ALTER TABLE risk_assessments ALTER COLUMN inherent_impact DROP NOT NULL;
ALTER TABLE risk_assessments ALTER COLUMN inherent_score DROP NOT NULL;
ALTER TABLE risk_assessments ALTER COLUMN inherent_rating DROP NOT NULL;

ALTER TABLE risk_treatments
    ADD COLUMN IF NOT EXISTS progress_status TEXT;

-- ---------------------------------------------------------------------------
-- 4. Risk Items: full template risk profile
-- ---------------------------------------------------------------------------
ALTER TABLE risk_items
    ADD COLUMN IF NOT EXISTS system_name VARCHAR(255),
    ADD COLUMN IF NOT EXISTS category VARCHAR(100),
    ADD COLUMN IF NOT EXISTS gar_number VARCHAR(100),
    ADD COLUMN IF NOT EXISTS record_year INTEGER,
    ADD COLUMN IF NOT EXISTS inherent_factors JSONB,
    ADD COLUMN IF NOT EXISTS inherent_likelihood NUMERIC(6,2),
    ADD COLUMN IF NOT EXISTS inherent_impact NUMERIC(6,2),
    ADD COLUMN IF NOT EXISTS inherent_score NUMERIC(6,2),
    ADD COLUMN IF NOT EXISTS inherent_rating VARCHAR(20),
    ADD COLUMN IF NOT EXISTS existing_measures TEXT,
    ADD COLUMN IF NOT EXISTS current_factors JSONB,
    ADD COLUMN IF NOT EXISTS current_likelihood NUMERIC(6,2),
    ADD COLUMN IF NOT EXISTS current_impact NUMERIC(6,2),
    ADD COLUMN IF NOT EXISTS current_score NUMERIC(6,2),
    ADD COLUMN IF NOT EXISTS current_rating VARCHAR(20),
    ADD COLUMN IF NOT EXISTS residual_rating VARCHAR(20),
    ADD COLUMN IF NOT EXISTS risk_response VARCHAR(30),
    ADD COLUMN IF NOT EXISTS progress_status TEXT,
    ADD COLUMN IF NOT EXISTS remediation_date DATE,
    ADD COLUMN IF NOT EXISTS reevaluation_date DATE,
    ADD COLUMN IF NOT EXISTS remarks TEXT,
    ADD COLUMN IF NOT EXISTS last_reviewed_email_date DATE,
    ADD COLUMN IF NOT EXISTS last_review_date DATE,
    ADD COLUMN IF NOT EXISTS follow_up_actions TEXT,
    ADD COLUMN IF NOT EXISTS person_in_charge VARCHAR(255),
    ADD COLUMN IF NOT EXISTS cg_remarks TEXT,
    ADD COLUMN IF NOT EXISTS bu_remarks TEXT;

-- Imported closed items may have no closure notes; the app still asks for them when an item is
-- closed in the UI.
ALTER TABLE risk_items DROP CONSTRAINT IF EXISTS chk_risk_item_closure;

-- ---------------------------------------------------------------------------
-- 5. Risk Exceptions (risk_deviations): full template risk profile, assessment link
-- ---------------------------------------------------------------------------
ALTER TABLE risk_deviations
    ADD COLUMN IF NOT EXISTS title VARCHAR(255),
    ADD COLUMN IF NOT EXISTS category VARCHAR(100),
    ADD COLUMN IF NOT EXISTS risk_owner VARCHAR(255),
    ADD COLUMN IF NOT EXISTS identification_date DATE,
    ADD COLUMN IF NOT EXISTS gar_number VARCHAR(100),
    ADD COLUMN IF NOT EXISTS record_year INTEGER,
    ADD COLUMN IF NOT EXISTS assessment_id UUID REFERENCES risk_assessment_exercises(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS inherent_factors JSONB,
    ADD COLUMN IF NOT EXISTS inherent_likelihood NUMERIC(6,2),
    ADD COLUMN IF NOT EXISTS inherent_impact NUMERIC(6,2),
    ADD COLUMN IF NOT EXISTS inherent_score NUMERIC(6,2),
    ADD COLUMN IF NOT EXISTS inherent_rating VARCHAR(20),
    ADD COLUMN IF NOT EXISTS current_factors JSONB,
    ADD COLUMN IF NOT EXISTS current_likelihood NUMERIC(6,2),
    ADD COLUMN IF NOT EXISTS current_impact NUMERIC(6,2),
    ADD COLUMN IF NOT EXISTS current_score NUMERIC(6,2),
    ADD COLUMN IF NOT EXISTS current_rating VARCHAR(20),
    ADD COLUMN IF NOT EXISTS treatment_plan TEXT,
    ADD COLUMN IF NOT EXISTS residual_rating VARCHAR(20),
    ADD COLUMN IF NOT EXISTS risk_response VARCHAR(30),
    ADD COLUMN IF NOT EXISTS progress_status TEXT,
    ADD COLUMN IF NOT EXISTS remediation_date DATE,
    ADD COLUMN IF NOT EXISTS reevaluation_date DATE,
    ADD COLUMN IF NOT EXISTS remarks TEXT,
    ADD COLUMN IF NOT EXISTS last_reviewed_email_date DATE,
    ADD COLUMN IF NOT EXISTS last_review_date DATE,
    ADD COLUMN IF NOT EXISTS follow_up_actions TEXT,
    ADD COLUMN IF NOT EXISTS person_in_charge VARCHAR(255),
    ADD COLUMN IF NOT EXISTS cg_remarks TEXT,
    ADD COLUMN IF NOT EXISTS bu_remarks TEXT;

CREATE INDEX IF NOT EXISTS idx_risk_deviations_assessment ON risk_deviations(assessment_id);

-- Imported exceptions carry the template's columns, not the approval-request fields.
ALTER TABLE risk_deviations ALTER COLUMN business_unit DROP NOT NULL;
ALTER TABLE risk_deviations ALTER COLUMN requestor_name DROP NOT NULL;
ALTER TABLE risk_deviations ALTER COLUMN justification DROP NOT NULL;
ALTER TABLE risk_deviations ALTER COLUMN compensating_measures DROP NOT NULL;
ALTER TABLE risk_deviations ALTER COLUMN requested_start_date DROP NOT NULL;
ALTER TABLE risk_deviations ALTER COLUMN expiry_date DROP NOT NULL;
ALTER TABLE risk_deviations ALTER COLUMN risk_rating DROP NOT NULL;
ALTER TABLE risk_deviations ALTER COLUMN system_name SET DEFAULT '';

-- Template "Risk Status" Open / Closed: closed exceptions need their own status.
ALTER TABLE risk_deviations DROP CONSTRAINT IF EXISTS risk_deviations_status_check;
ALTER TABLE risk_deviations
    ADD CONSTRAINT risk_deviations_status_check
        CHECK (status IN ('active', 'expired', 'revoked', 'pending', 'closed'));

-- Existing exceptions: the title defaults to the system, the owner to the requestor.
UPDATE risk_deviations SET title = system_name WHERE title IS NULL;
UPDATE risk_deviations SET risk_owner = requestor_name WHERE risk_owner IS NULL;

-- ---------------------------------------------------------------------------
-- 6. Risk Assessments: template fields and manually recorded counts
-- ---------------------------------------------------------------------------
ALTER TABLE risk_assessment_exercises
    ADD COLUMN IF NOT EXISTS system_name VARCHAR(255),
    ADD COLUMN IF NOT EXISTS business_owner VARCHAR(255),
    ADD COLUMN IF NOT EXISTS overall_rating VARCHAR(20),
    ADD COLUMN IF NOT EXISTS scenario_count INTEGER,
    ADD COLUMN IF NOT EXISTS issue_count INTEGER,
    ADD COLUMN IF NOT EXISTS exception_count INTEGER,
    ADD COLUMN IF NOT EXISTS linked_issues TEXT,
    ADD COLUMN IF NOT EXISTS next_review_date DATE;

-- Assessment types are free text in the template (e.g. "CCoP Security Risk Assessment").
ALTER TABLE risk_assessment_exercises DROP CONSTRAINT IF EXISTS risk_assessment_exercises_assessment_type_check;
ALTER TABLE risk_assessment_exercises ALTER COLUMN assessment_type TYPE VARCHAR(150);
-- The template's assessment date may be blank.
ALTER TABLE risk_assessment_exercises ALTER COLUMN start_date DROP NOT NULL;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_risk_assessment_exercise_counts') THEN
        ALTER TABLE risk_assessment_exercises ADD CONSTRAINT chk_risk_assessment_exercise_counts
            CHECK (COALESCE(scenario_count, 0) >= 0 AND COALESCE(issue_count, 0) >= 0 AND COALESCE(exception_count, 0) >= 0);
    END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 7. Record codes: RR- for the register, RE- for exceptions (numbering continues from the
--    same 'risk:<year>' and 'deviation:<year>' sequences)
-- ---------------------------------------------------------------------------
UPDATE risks SET risk_code = 'RR-' || substring(risk_code FROM 5)
WHERE risk_code LIKE 'RSK-%'
  AND NOT EXISTS (SELECT 1 FROM risks other WHERE other.risk_code = 'RR-' || substring(risks.risk_code FROM 5));

UPDATE risk_deviations SET deviation_code = 'RE-' || substring(deviation_code FROM 5)
WHERE deviation_code LIKE 'EXC-%'
  AND NOT EXISTS (SELECT 1 FROM risk_deviations other WHERE other.deviation_code = 'RE-' || substring(risk_deviations.deviation_code FROM 5));
