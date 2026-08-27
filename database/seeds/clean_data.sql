-- ============================================================================
-- Cybersecurity GRC Platform - Clean Data Script
-- Truncates all data while preserving the table schemas
-- ============================================================================

TRUNCATE TABLE 
    notifications,
    compliance_gaps,
    evidence,
    requirement_document_links,
    compliance_assessment_history,
    compliance_assessments,
    framework_requirements,
    frameworks,
    risk_deviations,
    risk_comments,
    risk_treatments,
    risk_assessments,
    risks,
    risk_scoring_matrices,
    policy_drafts,
    governance_activities,
    audit_findings,
    audits,
    documents,
    audit_logs,
    users
CASCADE;

-- Optional: Re-insert default Administrator account so the system remains accessible
INSERT INTO users (id, email, password_hash, full_name, role, department, title) VALUES
('11111111-1111-1111-1111-111111111111', 'admin@grc.local', '$2a$10$4v7gR5k2B6P9Yt5m9v6PqeS2zE4jP0xV8kL2mW5h1rT3bN7qY9zO6', 'System Administrator', 'admin', 'Information Security', 'CISO / Platform Admin');

-- Optional: Re-insert Default 5x5 Scoring Matrix
INSERT INTO risk_scoring_matrices (
    id, name, is_active, likelihood_levels, impact_levels, calculation_method, score_thresholds, rating_labels, matrix_grid
) VALUES (
    '55555555-5555-5555-5555-555555555555',
    'Standard Enterprise 5x5 Matrix',
    TRUE,
    '[
        {"level": 1, "label": "Rare", "description": "Highly unlikely (< 5%)"},
        {"level": 2, "label": "Unlikely", "description": "Unlikely (5% - 20%)"},
        {"level": 3, "label": "Possible", "description": "Possible (20% - 50%)"},
        {"level": 4, "label": "Likely", "description": "Likely (50% - 80%)"},
        {"level": 5, "label": "Almost Certain", "description": "Almost certain (> 80%)"}
    ]'::jsonb,
    '[
        {"level": 1, "label": "Insignificant", "description": "Negligible impact"},
        {"level": 2, "label": "Minor", "description": "Minor impact"},
        {"level": 3, "label": "Moderate", "description": "Moderate impact"},
        {"level": 4, "label": "Major", "description": "Major impact"},
        {"level": 5, "label": "Catastrophic", "description": "Catastrophic impact"}
    ]'::jsonb,
    'multiplication',
    '{
        "low": [1, 4],
        "medium": [5, 9],
        "high": [10, 19],
        "critical": [20, 25]
    }'::jsonb,
    '{
        "low": "Low",
        "medium": "Medium",
        "high": "High",
        "critical": "Critical"
    }'::jsonb,
    '[
        ["low", "low", "medium", "medium", "high"],
        ["low", "low", "medium", "high", "high"],
        ["medium", "medium", "high", "high", "critical"],
        ["medium", "high", "high", "critical", "critical"],
        ["high", "high", "critical", "critical", "critical"]
    ]'::jsonb
);
