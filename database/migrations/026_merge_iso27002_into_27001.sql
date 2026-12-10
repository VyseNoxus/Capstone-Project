-- ISO/IEC 27002:2022 is no longer a separate framework. Its purpose, implementation guidance and
-- attributes already sit on the matching ISO/IEC 27001 Annex A controls (framework_requirement_guidance,
-- source_standard 'ISO/IEC 27002:2022'), so the combined framework is renamed "ISO/IEC 27001/2".
--
-- The archived 27002 framework is deleted only when nothing has been recorded against its controls.
-- If assessments, evidence, gaps or mappings exist, it is left archived so that work is not lost.
DO $$
DECLARE
    fw_id UUID;
    in_use BOOLEAN;
BEGIN
    SELECT id INTO fw_id FROM frameworks WHERE code = 'ISO-IEC-27002-2022' AND source_type = 'builtin';
    IF fw_id IS NOT NULL THEN
        SELECT EXISTS (SELECT 1 FROM compliance_assessments ca JOIN framework_requirements fr ON fr.id = ca.requirement_id WHERE fr.framework_id = fw_id)
            OR EXISTS (SELECT 1 FROM evidence e JOIN framework_requirements fr ON fr.id = e.requirement_id WHERE fr.framework_id = fw_id)
            OR EXISTS (SELECT 1 FROM compliance_gaps g JOIN framework_requirements fr ON fr.id = g.requirement_id WHERE fr.framework_id = fw_id)
            OR EXISTS (SELECT 1 FROM requirement_document_links l JOIN framework_requirements fr ON fr.id = l.requirement_id WHERE fr.framework_id = fw_id)
            OR EXISTS (SELECT 1 FROM control_requirement_links l JOIN framework_requirements fr ON fr.id = l.framework_requirement_id WHERE fr.framework_id = fw_id)
            OR EXISTS (SELECT 1 FROM policy_framework_mappings m JOIN framework_requirements fr ON fr.id = m.requirement_id WHERE fr.framework_id = fw_id)
        INTO in_use;

        IF in_use THEN
            RAISE NOTICE 'ISO/IEC 27002 framework has recorded work against it; kept as archived.';
        ELSE
            DELETE FROM frameworks WHERE id = fw_id;
        END IF;
    END IF;
END $$;

UPDATE frameworks
SET name = 'ISO/IEC 27001/2',
    description = 'ISO/IEC 27001:2022 information security management system requirements (clauses 4-10) and Annex A controls, with the ISO/IEC 27002:2022 purpose, implementation guidance and attributes attached to each control.',
    updated_at = CURRENT_TIMESTAMP
WHERE code = 'ISO-IEC-27001-2022';
