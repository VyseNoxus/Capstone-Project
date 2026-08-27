-- ============================================================================
-- Cybersecurity GRC Platform - PostgreSQL Database Schema
-- Migration: 001_initial_schema.sql
-- ============================================================================

-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- 1. USERS & AUTHENTICATION
-- ============================================================================
CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    full_name VARCHAR(255) NOT NULL,
    role VARCHAR(50) NOT NULL CHECK (role IN ('admin', 'grc_user', 'bu_user', 'viewer')),
    department VARCHAR(150),
    title VARCHAR(150),
    avatar_url TEXT,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);

-- ============================================================================
-- 2. AUDIT TRAIL / LOGS
-- ============================================================================
CREATE TABLE IF NOT EXISTS audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    user_name VARCHAR(255) NOT NULL,
    user_role VARCHAR(50) NOT NULL,
    action VARCHAR(100) NOT NULL,
    module VARCHAR(100) NOT NULL,
    record_id VARCHAR(255),
    record_name VARCHAR(255),
    previous_value JSONB,
    new_value JSONB,
    ip_address VARCHAR(100),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_module ON audit_logs(module);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_record_id ON audit_logs(record_id);

-- ============================================================================
-- 3. DOCUMENT TRACKING MODULE
-- ============================================================================
CREATE TABLE IF NOT EXISTS documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title VARCHAR(255) NOT NULL,
    document_number VARCHAR(100) UNIQUE NOT NULL,
    document_type VARCHAR(50) NOT NULL CHECK (document_type IN ('policy', 'procedure', 'standard', 'playbook', 'guideline')),
    department VARCHAR(150),
    owner_id UUID REFERENCES users(id) ON DELETE SET NULL,
    owner_name VARCHAR(255),
    version VARCHAR(50) DEFAULT '1.0',
    status VARCHAR(50) DEFAULT 'active' CHECK (status IN ('active', 'due_soon', 'overdue', 'archived', 'draft')),
    renewal_duration_months INT DEFAULT 12,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    file_path TEXT,
    file_name VARCHAR(255),
    file_size INT,
    file_mime_type VARCHAR(100),
    content_summary TEXT,
    file_content_text TEXT,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_documents_status ON documents(status);
CREATE INDEX IF NOT EXISTS idx_documents_type ON documents(document_type);
CREATE INDEX IF NOT EXISTS idx_documents_end_date ON documents(end_date);

-- ============================================================================
-- 4. GOVERNANCE MODULE
-- ============================================================================

-- 4.1 Audits
CREATE TABLE IF NOT EXISTS audits (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    audit_code VARCHAR(100) UNIQUE NOT NULL,
    name VARCHAR(255) NOT NULL,
    audit_type VARCHAR(50) NOT NULL CHECK (audit_type IN ('internal', 'external', 'regulatory', 'third_party')),
    scope TEXT NOT NULL,
    auditor VARCHAR(255) NOT NULL,
    owner_id UUID REFERENCES users(id) ON DELETE SET NULL,
    audit_owner VARCHAR(255) NOT NULL,
    start_date DATE NOT NULL,
    target_completion_date DATE NOT NULL,
    actual_completion_date DATE,
    status VARCHAR(50) NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'in_progress', 'under_review', 'completed', 'cancelled')),
    progress INT DEFAULT 0 CHECK (progress >= 0 AND progress <= 100),
    executive_summary TEXT,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_audits_status ON audits(status);
CREATE INDEX IF NOT EXISTS idx_audits_target_date ON audits(target_completion_date);

-- 4.2 Audit Findings (Parent: Audit)
CREATE TABLE IF NOT EXISTS audit_findings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    audit_id UUID NOT NULL REFERENCES audits(id) ON DELETE CASCADE,
    finding_code VARCHAR(100) NOT NULL,
    title VARCHAR(255) NOT NULL,
    description TEXT NOT NULL,
    severity VARCHAR(50) NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
    recommendation TEXT NOT NULL,
    remediation_plan TEXT,
    owner_id UUID REFERENCES users(id) ON DELETE SET NULL,
    responsible_owner VARCHAR(255) NOT NULL,
    due_date DATE NOT NULL,
    status VARCHAR(50) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_remediation', 'under_review', 'closed')),
    supporting_evidence TEXT,
    closure_date DATE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_audit_findings_audit_id ON audit_findings(audit_id);
CREATE INDEX IF NOT EXISTS idx_audit_findings_status ON audit_findings(status);
CREATE INDEX IF NOT EXISTS idx_audit_findings_severity ON audit_findings(severity);

-- 4.3 Governance Activities
CREATE TABLE IF NOT EXISTS governance_activities (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(255) NOT NULL,
    activity_type VARCHAR(100) NOT NULL CHECK (activity_type IN (
        'user_access_review',
        'management_cybersecurity_review',
        'periodic_governance_review',
        'cybersecurity_exercise',
        'control_review',
        'third_party_review',
        'other'
    )),
    description TEXT,
    owner_id UUID REFERENCES users(id) ON DELETE SET NULL,
    owner VARCHAR(255) NOT NULL,
    start_date DATE NOT NULL,
    due_date DATE NOT NULL,
    frequency VARCHAR(50) NOT NULL DEFAULT 'annual' CHECK (frequency IN ('annual', 'semi_annual', 'quarterly', 'monthly', 'ad_hoc')),
    status VARCHAR(50) NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming', 'in_progress', 'completed', 'overdue')),
    related_document_id UUID REFERENCES documents(id) ON DELETE SET NULL,
    outcome TEXT,
    follow_up_information TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_gov_activities_status ON governance_activities(status);
CREATE INDEX IF NOT EXISTS idx_gov_activities_due_date ON governance_activities(due_date);

-- 4.4 Policy Governance & Drafting
CREATE TABLE IF NOT EXISTS policy_drafts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title VARCHAR(255) NOT NULL,
    policy_type VARCHAR(50) NOT NULL CHECK (policy_type IN ('policy', 'procedure', 'standard', 'guideline', 'playbook')),
    category VARCHAR(100) NOT NULL,
    context_prompt TEXT,
    generated_content TEXT,
    reviewed_content TEXT,
    version VARCHAR(50) DEFAULT '0.1',
    status VARCHAR(50) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'under_review', 'pending_approval', 'approved')),
    author_id UUID REFERENCES users(id) ON DELETE SET NULL,
    author_name VARCHAR(255) NOT NULL,
    reviewer_id UUID REFERENCES users(id) ON DELETE SET NULL,
    reviewer_name VARCHAR(255),
    approver_id UUID REFERENCES users(id) ON DELETE SET NULL,
    approver_name VARCHAR(255),
    approval_date TIMESTAMP WITH TIME ZONE,
    linked_document_id UUID REFERENCES documents(id) ON DELETE SET NULL,
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_policy_drafts_status ON policy_drafts(status);

-- ============================================================================
-- 5. RISK MODULE
-- ============================================================================

-- 5.1 Configurable Risk Scoring Matrix
CREATE TABLE IF NOT EXISTS risk_scoring_matrices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(255) NOT NULL,
    is_active BOOLEAN DEFAULT TRUE,
    likelihood_levels JSONB NOT NULL,
    impact_levels JSONB NOT NULL,
    calculation_method VARCHAR(50) DEFAULT 'multiplication' CHECK (calculation_method IN ('multiplication', 'addition', 'matrix_lookup')),
    score_thresholds JSONB NOT NULL,
    rating_labels JSONB NOT NULL,
    matrix_grid JSONB,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 5.2 Risk Register
CREATE TABLE IF NOT EXISTS risks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    risk_code VARCHAR(100) UNIQUE NOT NULL,
    risk_name VARCHAR(255) NOT NULL,
    system_name VARCHAR(255) NOT NULL,
    gar_number VARCHAR(100) NOT NULL,
    owner_id UUID REFERENCES users(id) ON DELETE SET NULL,
    risk_owner VARCHAR(255) NOT NULL,
    category VARCHAR(100) NOT NULL,
    team_department VARCHAR(150) NOT NULL,
    risk_date DATE NOT NULL DEFAULT CURRENT_DATE,
    status VARCHAR(50) NOT NULL DEFAULT 'identified' CHECK (status IN ('identified', 'assessed', 'treating', 'monitoring', 'accepted', 'closed')),
    description TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_risks_status ON risks(status);
CREATE INDEX IF NOT EXISTS idx_risks_category ON risks(category);
CREATE INDEX IF NOT EXISTS idx_risks_owner ON risks(risk_owner);

-- 5.3 Risk Assessments (1-to-1 with Risk)
CREATE TABLE IF NOT EXISTS risk_assessments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    risk_id UUID UNIQUE NOT NULL REFERENCES risks(id) ON DELETE CASCADE,
    matrix_id UUID REFERENCES risk_scoring_matrices(id) ON DELETE SET NULL,
    inherent_likelihood INT NOT NULL CHECK (inherent_likelihood BETWEEN 1 AND 5),
    inherent_impact INT NOT NULL CHECK (inherent_impact BETWEEN 1 AND 5),
    inherent_score INT NOT NULL,
    inherent_rating VARCHAR(50) NOT NULL CHECK (inherent_rating IN ('low', 'medium', 'high', 'critical')),
    existing_measures TEXT,
    current_likelihood INT NOT NULL CHECK (current_likelihood BETWEEN 1 AND 5),
    current_impact INT NOT NULL CHECK (current_impact BETWEEN 1 AND 5),
    current_score INT NOT NULL,
    current_rating VARCHAR(50) NOT NULL CHECK (current_rating IN ('low', 'medium', 'high', 'critical')),
    assessor_id UUID REFERENCES users(id) ON DELETE SET NULL,
    assessor_name VARCHAR(255),
    assessment_date DATE NOT NULL DEFAULT CURRENT_DATE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_risk_assessments_current_rating ON risk_assessments(current_rating);

-- 5.4 Risk Treatments (1-to-1 with Risk)
CREATE TABLE IF NOT EXISTS risk_treatments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    risk_id UUID UNIQUE NOT NULL REFERENCES risks(id) ON DELETE CASCADE,
    treatment_required BOOLEAN DEFAULT TRUE,
    treatment_strategy VARCHAR(50) DEFAULT 'mitigate' CHECK (treatment_strategy IN ('mitigate', 'transfer', 'avoid', 'accept')),
    treatment_plan TEXT,
    residual_likelihood INT CHECK (residual_likelihood BETWEEN 1 AND 5),
    residual_impact INT CHECK (residual_impact BETWEEN 1 AND 5),
    residual_score INT,
    residual_rating VARCHAR(50) CHECK (residual_rating IN ('low', 'medium', 'high', 'critical')),
    risk_response TEXT,
    remediation_date DATE,
    follow_up_actions TEXT,
    progress_percent INT DEFAULT 0 CHECK (progress_percent BETWEEN 0 AND 100),
    status VARCHAR(50) DEFAULT 'in_progress' CHECK (status IN ('not_started', 'in_progress', 'completed', 'delayed')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 5.5 Risk Remarks / Comments (1-to-many with Risk)
CREATE TABLE IF NOT EXISTS risk_comments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    risk_id UUID NOT NULL REFERENCES risks(id) ON DELETE CASCADE,
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    user_name VARCHAR(255) NOT NULL,
    comment_type VARCHAR(50) NOT NULL CHECK (comment_type IN ('c_and_g', 'bu')),
    comment_text TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_risk_comments_risk_id ON risk_comments(risk_id);

-- 5.6 Risk Deviations
CREATE TABLE IF NOT EXISTS risk_deviations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    deviation_code VARCHAR(100) UNIQUE NOT NULL,
    system_name VARCHAR(255) NOT NULL,
    business_unit VARCHAR(150) NOT NULL,
    requestor_id UUID REFERENCES users(id) ON DELETE SET NULL,
    requestor_name VARCHAR(255) NOT NULL,
    description TEXT NOT NULL,
    justification TEXT NOT NULL,
    related_risk_id UUID REFERENCES risks(id) ON DELETE SET NULL,
    risk_rating VARCHAR(50) NOT NULL CHECK (risk_rating IN ('low', 'medium', 'high', 'critical')),
    compensating_measures TEXT NOT NULL,
    requested_start_date DATE NOT NULL,
    expiry_date DATE NOT NULL,
    review_status VARCHAR(50) NOT NULL DEFAULT 'pending_review' CHECK (review_status IN ('pending_review', 'under_review', 'reviewed')),
    approval_status VARCHAR(50) NOT NULL DEFAULT 'pending' CHECK (approval_status IN ('pending', 'approved', 'rejected')),
    approver_id UUID REFERENCES users(id) ON DELETE SET NULL,
    approver_name VARCHAR(255),
    status VARCHAR(50) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'revoked', 'pending')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_risk_deviations_status ON risk_deviations(status);
CREATE INDEX IF NOT EXISTS idx_risk_deviations_expiry ON risk_deviations(expiry_date);

-- ============================================================================
-- 6. COMPLIANCE MODULE
-- ============================================================================

-- 6.1 Frameworks
CREATE TABLE IF NOT EXISTS frameworks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(100) UNIQUE NOT NULL,
    name VARCHAR(255) NOT NULL,
    version VARCHAR(50) NOT NULL,
    description TEXT,
    category VARCHAR(100) DEFAULT 'Cybersecurity Standard',
    authority_body VARCHAR(255),
    status VARCHAR(50) DEFAULT 'in_assessment' CHECK (status IN ('not_started', 'in_assessment', 'completed')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 6.2 Framework Requirements / Clauses
CREATE TABLE IF NOT EXISTS framework_requirements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    framework_id UUID NOT NULL REFERENCES frameworks(id) ON DELETE CASCADE,
    clause_number VARCHAR(100) NOT NULL,
    title VARCHAR(255) NOT NULL,
    description TEXT NOT NULL,
    category VARCHAR(150),
    subcategory VARCHAR(150),
    sort_order INT DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (framework_id, clause_number)
);

CREATE INDEX IF NOT EXISTS idx_framework_reqs_framework_id ON framework_requirements(framework_id);
CREATE INDEX IF NOT EXISTS idx_framework_reqs_clause ON framework_requirements(clause_number);

-- 6.3 Compliance Assessments (1-to-1 with Requirement)
CREATE TABLE IF NOT EXISTS compliance_assessments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    requirement_id UUID UNIQUE NOT NULL REFERENCES framework_requirements(id) ON DELETE CASCADE,
    applicability VARCHAR(50) NOT NULL DEFAULT 'applicable' CHECK (applicability IN ('applicable', 'not_applicable')),
    compliance_status VARCHAR(50) NOT NULL DEFAULT 'not_assessed' CHECK (compliance_status IN (
        'compliant',
        'partially_compliant',
        'non_compliant',
        'not_applicable',
        'not_assessed'
    )),
    assessor_id UUID REFERENCES users(id) ON DELETE SET NULL,
    assessor_name VARCHAR(255),
    business_unit VARCHAR(150) DEFAULT 'Enterprise IT',
    assessment_date DATE DEFAULT CURRENT_DATE,
    comments TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_comp_assessments_status ON compliance_assessments(compliance_status);

-- 6.4 Compliance Assessment History (Immutable Timeline)
CREATE TABLE IF NOT EXISTS compliance_assessment_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    requirement_id UUID NOT NULL REFERENCES framework_requirements(id) ON DELETE CASCADE,
    previous_status VARCHAR(50),
    new_status VARCHAR(50) NOT NULL,
    assessor_name VARCHAR(255),
    comments TEXT,
    evidence_summary TEXT,
    updated_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    updated_by_name VARCHAR(255) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_comp_history_req_id ON compliance_assessment_history(requirement_id);

-- 6.5 Requirement to Document Mapping (Many-to-Many)
CREATE TABLE IF NOT EXISTS requirement_document_links (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    requirement_id UUID NOT NULL REFERENCES framework_requirements(id) ON DELETE CASCADE,
    document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    relevant_section VARCHAR(255),
    relationship_type VARCHAR(100) DEFAULT 'mandates_control',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (requirement_id, document_id)
);

-- 6.6 Operational Evidence (1-to-many with Requirement)
CREATE TABLE IF NOT EXISTS evidence (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    requirement_id UUID NOT NULL REFERENCES framework_requirements(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    description TEXT,
    owner_id UUID REFERENCES users(id) ON DELETE SET NULL,
    owner VARCHAR(255) NOT NULL,
    evidence_date DATE NOT NULL DEFAULT CURRENT_DATE,
    file_path TEXT,
    file_name VARCHAR(255),
    file_size INT,
    external_link TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_evidence_req_id ON evidence(requirement_id);

-- 6.7 Compliance Gaps & Remediation (1-to-many with Requirement)
CREATE TABLE IF NOT EXISTS compliance_gaps (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    requirement_id UUID NOT NULL REFERENCES framework_requirements(id) ON DELETE CASCADE,
    gap_description TEXT NOT NULL,
    severity VARCHAR(50) NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
    recommended_remediation TEXT NOT NULL,
    status VARCHAR(50) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'remediated', 'accepted')),
    due_date DATE NOT NULL,
    remediation_owner VARCHAR(255) NOT NULL,
    closure_date DATE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_comp_gaps_status ON compliance_gaps(status);
CREATE INDEX IF NOT EXISTS idx_comp_gaps_req_id ON compliance_gaps(requirement_id);

-- ============================================================================
-- 7. NOTIFICATIONS & ALERTS
-- ============================================================================
CREATE TABLE IF NOT EXISTS notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    title VARCHAR(255) NOT NULL,
    message TEXT NOT NULL,
    module VARCHAR(50) NOT NULL CHECK (module IN ('governance', 'risk', 'compliance', 'documents', 'system')),
    item_id VARCHAR(255),
    item_type VARCHAR(100),
    severity VARCHAR(50) NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'critical')),
    is_read BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON notifications(user_id, is_read);

-- ============================================================================
-- 8. INITIAL BASELINE ACCESS (Users & Default Scoring Matrix)
-- ============================================================================
-- Default system accounts for initial access (Password: "Password123!")
INSERT INTO users (id, email, password_hash, full_name, role, department, title) VALUES
('11111111-1111-1111-1111-111111111111', 'admin@grc.local', '$2a$10$4v7gR5k2B6P9Yt5m9v6PqeS2zE4jP0xV8kL2mW5h1rT3bN7qY9zO6', 'Alex Chen (Admin)', 'admin', 'Information Security', 'Chief Information Security Officer'),
('22222222-2222-2222-2222-222222222222', 'grc@grc.local', '$2a$10$4v7gR5k2B6P9Yt5m9v6PqeS2zE4jP0xV8kL2mW5h1rT3bN7qY9zO6', 'Sarah Jenkins (GRC Lead)', 'grc_user', 'Cybersecurity Governance', 'Senior GRC Manager'),
('33333333-3333-3333-3333-333333333333', 'bu@grc.local', '$2a$10$4v7gR5k2B6P9Yt5m9v6PqeS2zE4jP0xV8kL2mW5h1rT3bN7qY9zO6', 'David Kumar (BU Lead)', 'bu_user', 'Enterprise Infrastructure & Cloud', 'Lead Cloud Solutions Architect'),
('44444444-4444-4444-4444-444444444444', 'viewer@grc.local', '$2a$10$4v7gR5k2B6P9Yt5m9v6PqeS2zE4jP0xV8kL2mW5h1rT3bN7qY9zO6', 'Rachel Wong (Auditor)', 'viewer', 'Internal Audit', 'Lead IT Compliance Auditor')
ON CONFLICT (email) DO NOTHING;

-- Default Active 5x5 Corporate Risk Scoring Matrix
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
)
ON CONFLICT (id) DO NOTHING;
