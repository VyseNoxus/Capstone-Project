-- 021: Store framework requirements as structured parts instead of one text blob, and mark which
-- records can be assessed on their own.
--
-- Before this migration a requirement kept its title, control attributes, requirement statement,
-- purpose, guidance and page furniture in one `description` column, and every record exposed
-- "Assess & Evidence". This adds separate fields and an explicit is_assessable flag.

-- 1. Separate fields for the parts of a requirement.
ALTER TABLE framework_requirements
    ADD COLUMN IF NOT EXISTS requirement_statement TEXT,
    ADD COLUMN IF NOT EXISTS objective TEXT,
    ADD COLUMN IF NOT EXISTS purpose TEXT,
    ADD COLUMN IF NOT EXISTS attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS is_assessable BOOLEAN NOT NULL DEFAULT TRUE;

COMMENT ON COLUMN framework_requirements.requirement_statement IS 'Normative text only: never the title, notes, purpose or guidance.';
COMMENT ON COLUMN framework_requirements.is_assessable IS 'FALSE for headings, objectives, informational and reference records. Only assessable records can be assessed, carry evidence, or count in compliance metrics.';
COMMENT ON COLUMN framework_requirements.requirement_type IS 'clause | objective | control | obligation | heading | informational | reference | superseded (legacy value: requirement)';

-- Records created before this migration (including custom and uploaded frameworks) keep their text
-- as the statement so the detail view still shows it, and stay assessable as they were.
UPDATE framework_requirements
SET requirement_statement = description
WHERE requirement_statement IS NULL;

CREATE INDEX IF NOT EXISTS idx_framework_requirements_assessable ON framework_requirements(framework_id, is_assessable);

-- 2. Guidance can now hold several typed sections (purpose, implementation guidance, other information, notes)
--    per control, so uniqueness includes the type.
DO $$
DECLARE constraint_name TEXT;
BEGIN
    FOR constraint_name IN
        SELECT conname FROM pg_constraint
        WHERE conrelid = 'framework_requirement_guidance'::regclass AND contype = 'u'
    LOOP
        EXECUTE format('ALTER TABLE framework_requirement_guidance DROP CONSTRAINT %I', constraint_name);
    END LOOP;
END $$;

ALTER TABLE framework_requirement_guidance
    ADD COLUMN IF NOT EXISTS guidance_type VARCHAR(50) NOT NULL DEFAULT 'implementation_guidance';

CREATE UNIQUE INDEX IF NOT EXISTS ux_requirement_guidance_section
    ON framework_requirement_guidance (requirement_id, source_standard, guidance_reference, guidance_type);

-- 3. ISO/IEC 27001 was previously built as a relabelled copy of ISO/IEC 27002, so its Annex A controls
--    were stored as "5.1" ... "8.34". Those identifiers belong to the management-system clauses
--    (5.1 = Leadership and commitment). Move the existing control rows to their Annex A identifiers
--    (A.5.1 ...) so existing assessments, evidence, mappings and gaps stay attached to the right control.
UPDATE framework_requirements fr
SET clause_number = 'A.' || fr.clause_number,
    updated_at = CURRENT_TIMESTAMP
FROM frameworks f
WHERE f.id = fr.framework_id
  AND f.code = 'ISO-IEC-27001-2022'
  AND fr.clause_number ~ '^[5-8]\.[0-9]+$'
  AND NOT EXISTS (
      SELECT 1 FROM framework_requirements other
      WHERE other.framework_id = fr.framework_id AND other.clause_number = 'A.' || fr.clause_number
  );

-- The old single-blob guidance rows (the whole 27002 text copied into one field) are replaced by typed
-- sections when the built-in frameworks are re-seeded: run `npm run frameworks:seed-builtin`.
