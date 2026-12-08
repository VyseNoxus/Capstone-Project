-- 024: Risk scoring matrix from the organisation's template (Scoring Matrix sheet of
--      docs/templates/Risk Template.xlsx).
--   * Likelihood = ROUND(AVERAGE(Discoverability, Exploitability, Reproducibility))
--   * Impact     = MAX(Confidentiality, Integrity, Availability)
--   * Score      = Likelihood x Impact, banded into Low / Medium / Medium High / High / Very High
--   * Each factor keeps the template's criteria for every level (1-5), shown when scoring.
-- The matrix lives in a function so the demo seed and the clean-data script can re-apply it after
-- truncating risk_scoring_matrices.

CREATE OR REPLACE FUNCTION apply_template_scoring_matrix(p_matrix_id UUID DEFAULT '55555555-5555-5555-5555-555555555555')
RETURNS VOID AS $$
BEGIN
    INSERT INTO risk_scoring_matrices (
        id, name, is_active, likelihood_levels, impact_levels, calculation_method,
        factor_calculation_method, impact_factor_method, score_thresholds, rating_labels, matrix_grid
    ) VALUES (
        p_matrix_id,
        'Enterprise Cyber Risk Matrix (5x5)',
        TRUE,
        '[{"level": 1, "label": "Rare", "description": "Requires physical access, blueprint-level knowledge, expert skills or unpublished exploits."}, {"level": 2, "label": "Unlikely", "description": "Requires interaction with the actual setup, privileged access and advanced skills."}, {"level": 3, "label": "Possible", "description": "Discoverable and exploitable from within the same network segment with moderate skills."}, {"level": 4, "label": "Likely", "description": "Discoverable by probing from adjacent networks; exploitable with basic skills and user access."}, {"level": 5, "label": "Highly Likely", "description": "Publicly discoverable and exploitable from the internet with no access rights or skills."}]'::jsonb,
        '[{"level": 1, "label": "Insignificant", "description": "Minimal or no noticeable impact; disruption up to 2 hours."}, {"level": 2, "label": "Minor", "description": "Limited data or non-critical functionality affected; disruption up to 1 day."}, {"level": 3, "label": "Moderate", "description": "Large amount of non-vital data or non-critical functions affected; disruption up to 2 days."}, {"level": 4, "label": "Major", "description": "Some vital data or critical functions affected; disruption up to 5 days."}, {"level": 5, "label": "Severe", "description": "All data unreliable or sensitive data fully compromised; disruption beyond 5 days."}]'::jsonb,
        'multiplication',
        'equal_average',
        'maximum',
        '{"low": [1, 4], "medium": [5, 9], "medium_high": [10, 14], "high": [15, 19], "critical": [20, 25]}'::jsonb,
        '{"low": "Low", "medium": "Medium", "medium_high": "Medium High", "high": "High", "critical": "Very High"}'::jsonb,
        NULL
    )
    ON CONFLICT (id) DO UPDATE SET
        name = EXCLUDED.name,
        is_active = TRUE,
        likelihood_levels = EXCLUDED.likelihood_levels,
        impact_levels = EXCLUDED.impact_levels,
        calculation_method = EXCLUDED.calculation_method,
        factor_calculation_method = EXCLUDED.factor_calculation_method,
        impact_factor_method = EXCLUDED.impact_factor_method,
        score_thresholds = EXCLUDED.score_thresholds,
        rating_labels = EXCLUDED.rating_labels,
        matrix_grid = NULL,
        updated_at = CURRENT_TIMESTAMP;

    UPDATE risk_scoring_matrices SET is_active = FALSE WHERE id <> p_matrix_id;

    INSERT INTO risk_scoring_factors (matrix_id, factor_key, name, category, description, weight, is_enabled, sort_order, level_criteria)
    VALUES
        (p_matrix_id, 'discoverability', 'Discoverability', 'likelihood', 'How the vulnerability of the target can be discovered and from where it can be attacked.', 1.0, TRUE, 1, '{"5": "Can be discovered by searching / scanning the public domain for published information (eg. Shodan, ExploitDB)\nCan be discovered and attacked from external networks (including the internet)", "4": "Can be discovered by probing the target (e.g. port scans)\nCan be discovered and attacked from adjacent subnets or network segments", "3": "Can be discovered by examining the target’s responses, behavior and communications (e.g. fuzzing with network packets, network sniffing)\nCan be discovered and attacked from within the same subnet or network segment", "2": "Can be discovered by operating and interacting with the actual or similar setup of the target\nCan be discovered and attacked with logical access", "1": "Can be discovered by studying the blueprint (e.g. source code)\nCan be discovered and attacked with physical access"}'::jsonb),
        (p_matrix_id, 'exploitability', 'Exploitability', 'likelihood', 'The access rights, tools and technical knowledge the attack requires.', 1.0, TRUE, 2, '{"5": "Can be performed with no access rights of the target\nCan be performed with publicly available tools without technical knowledge", "4": "Can be performed with restricted access rights of the target (e.g. user)\nCan be performed with publicly available tools with basic technical knowledge", "3": "Can be performed with privilege access rights of the target (e.g. admin/SYSTEM/root)\nCan be performed with publicly available tools that requires moderate technical knowledge", "2": "Can be performed with privilege access rights (e.g. admin/SYSTEM/root)\nCan be performed with publicly available/specialize tools that requires advance technical knowledge\nMay requires chaining of multiple exploits", "1": "Can be performed with privileged access rights (e.g. admin/root/SYSTEM) and required multifactor authentication\nCan be performed with specialized tools that requires expert technical knowledge\nRequires chaining of multiple exploits"}'::jsonb),
        (p_matrix_id, 'reproducibility', 'Reproducibility', 'likelihood', 'How reliably the attack can be repeated against the target.', 1.0, TRUE, 3, '{"5": "Can be repeated at will without any specific configuration or event condition\nCan be repeated at will without any customization of the published exploits", "4": "Can be repeated given certain configuration in the target\nCan be repeated with minimal customization of the published exploits (e.g. change of parameters)", "3": "Can be repeated given certain predictable event condition\nCan be repeated with customisation specific for the target", "2": "Can be repeated given certain random event condition\nCan be repeated theoretically or with published proof of concept exploit", "1": "Cannot be reproduced on the target\nCan be repeated with unpublished exploit specific for the target"}'::jsonb),
        (p_matrix_id, 'confidentiality', 'Confidentiality', 'impact', 'Sensitive, PII or regulatory data compromised.', 1.0, TRUE, 1, '{"5": "100% of “Sensitive” or more than 500 records of “PII” data is compromised.", "4": "50% of “Sensitive” or more than 500 records of “PII” or regulatory data is compromised.", "3": "50% or 100% of regulatory data or any “Sensitive” / “PII” data is compromised.", "2": "50% of regulatory data is compromised.", "1": "Any regulatory data is compromised."}'::jsonb),
        (p_matrix_id, 'integrity', 'Integrity', 'impact', 'Data in the system that is no longer reliable or usable.', 1.0, TRUE, 2, '{"5": "All data in the system is no longer reliable or usable.", "4": "Large amount of data, including some vital data in the system is no longer reliable or usable.", "3": "Large amount of data in the system is no longer reliable or usable, but all vital data is still reliable and usable.", "2": "Small subset of data is no longer reliable or usable, remaining data, including all vital data is still reliable and usable.", "1": "Most data is still reliable and usable as only small amount of non-vital data is affected."}'::jsonb),
        (p_matrix_id, 'availability', 'Availability', 'impact', 'System performance degradation and duration of disruption to business functions.', 1.0, TRUE, 3, '{"5": "System is completely unavailable. Critical business functions are disrupted for more than 5 days.", "4": "System performance is severely degraded, or critical functions are unavailable for more than 2 days up to 5 days.", "3": "System performance is degraded and non-critical functions are unavailable for more than 1 day up to 2 days.", "2": "System performance is impacted with limited loss of non-critical functionality for more than 2 hours up to 1 day", "1": "Minimal or no noticeable impact on operations, with disruption lasting up to 2 hours."}'::jsonb)
    ON CONFLICT (matrix_id, factor_key) DO UPDATE SET
        name = EXCLUDED.name,
        category = EXCLUDED.category,
        description = EXCLUDED.description,
        is_enabled = TRUE,
        sort_order = EXCLUDED.sort_order,
        level_criteria = EXCLUDED.level_criteria,
        updated_at = CURRENT_TIMESTAMP;
END;
$$ LANGUAGE plpgsql;

SELECT apply_template_scoring_matrix();
-- Stored scores and ratings are recalculated with the new method by the backend on start-up
-- (RiskScoringService.recalculateAll).
