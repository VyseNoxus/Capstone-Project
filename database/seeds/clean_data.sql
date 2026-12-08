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

-- Re-apply the default scoring matrix
-- The organisation's template matrix (Likelihood = rounded average of Discoverability,
-- Exploitability and Reproducibility; Impact = highest of Confidentiality, Integrity and
-- Availability), with per-level factor criteria. Defined in migration 024.
SELECT apply_template_scoring_matrix();
