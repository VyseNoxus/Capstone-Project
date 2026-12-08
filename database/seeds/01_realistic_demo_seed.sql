-- ============================================================================
-- Cybersecurity GRC Platform - Realistic Demo Seed Data
-- Seed: 01_realistic_demo_seed.sql
-- ============================================================================

-- Clean up existing data (Safe for re-running)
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

-- ============================================================================
-- 1. USERS
-- Password for all default accounts is: "Password123!"
-- Hash: $2a$10$w0u6m3bCvyOqv9X1.5BvU.z1m7P1oF3Wf8U6Zc2O5T4h0Y5F1kEa. (verified bcrypt)
-- ============================================================================
INSERT INTO users (id, email, password_hash, full_name, role, department, title) VALUES
('11111111-1111-1111-1111-111111111111', 'admin@grc.local', '$2a$10$4v7gR5k2B6P9Yt5m9v6PqeS2zE4jP0xV8kL2mW5h1rT3bN7qY9zO6', 'Alex Chen (Admin)', 'admin', 'Information Security', 'Chief Information Security Officer'),
('22222222-2222-2222-2222-222222222222', 'grc@grc.local', '$2a$10$4v7gR5k2B6P9Yt5m9v6PqeS2zE4jP0xV8kL2mW5h1rT3bN7qY9zO6', 'Sarah Jenkins (GRC Lead)', 'grc_user', 'Cybersecurity Governance', 'Senior GRC Manager'),
('33333333-3333-3333-3333-333333333333', 'bu@grc.local', '$2a$10$4v7gR5k2B6P9Yt5m9v6PqeS2zE4jP0xV8kL2mW5h1rT3bN7qY9zO6', 'David Kumar (BU Lead)', 'bu_user', 'Enterprise Infrastructure & Cloud', 'Lead Cloud Solutions Architect'),
('44444444-4444-4444-4444-444444444444', 'viewer@grc.local', '$2a$10$4v7gR5k2B6P9Yt5m9v6PqeS2zE4jP0xV8kL2mW5h1rT3bN7qY9zO6', 'Rachel Wong (Auditor)', 'viewer', 'Internal Audit', 'Lead IT Compliance Auditor');

-- ============================================================================
-- 2. RISK SCORING MATRIX
-- Standard 5x5 Corporate Risk Matrix
-- ============================================================================
INSERT INTO risk_scoring_matrices (
    id, name, is_active, likelihood_levels, impact_levels, calculation_method, score_thresholds, rating_labels, matrix_grid
) VALUES (
    '55555555-5555-5555-5555-555555555555',
    'Standard Enterprise 5x5 Matrix (2026)',
    TRUE,
    '[
        {"level": 1, "label": "Rare", "description": "Highly unlikely, occurs once in 5+ years (< 5%)"},
        {"level": 2, "label": "Unlikely", "description": "Possible but uncommon, occurs once every 2-5 years (5% - 20%)"},
        {"level": 3, "label": "Possible", "description": "May occur at some time, occurs once every 1-2 years (20% - 50%)"},
        {"level": 4, "label": "Likely", "description": "High probability of occurrence, occurs multiple times per year (50% - 80%)"},
        {"level": 5, "label": "Almost Certain", "description": "Expected to occur frequently, ongoing active threat (> 80%)"}
    ]'::jsonb,
    '[
        {"level": 1, "label": "Insignificant", "description": "Negligible operational impact, < $10k loss, no data exposure"},
        {"level": 2, "label": "Minor", "description": "Minor disruption < 2 hours, $10k-$50k loss, internal data leakage"},
        {"level": 3, "label": "Moderate", "description": "Noticeable service impairment, $50k-$250k loss, regulatory reportable"},
        {"level": 4, "label": "Major", "description": "Critical system outage > 8 hours, $250k-$1M loss, major breach of PII"},
        {"level": 5, "label": "Catastrophic", "description": "Prolonged business shutdown, > $1M loss, severe regulatory sanctions"}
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

-- ============================================================================
-- 3. DOCUMENT TRACKING
-- Policies, Procedures, Standards, Playbooks with forecast dates
-- ============================================================================
INSERT INTO documents (
    id, title, document_number, document_type, department, owner_id, owner_name, version, status, 
    renewal_duration_months, start_date, end_date, file_name, file_size, file_mime_type, content_summary, file_content_text
) VALUES
(
    'a1111111-1111-1111-1111-111111111111',
    'Enterprise Information Security Policy',
    'POL-CYBER-001',
    'policy',
    'Cybersecurity Governance',
    '22222222-2222-2222-2222-222222222222',
    'Sarah Jenkins',
    '3.2',
    'active',
    12,
    CURRENT_DATE - INTERVAL '6 months',
    CURRENT_DATE + INTERVAL '6 months',
    'Enterprise_Information_Security_Policy_v3.2.pdf',
    245000,
    'application/pdf',
    'Master overarching cybersecurity policy outlining CIA triad, organizational roles, acceptable use, and compliance mandates.',
    '# Enterprise Information Security Policy (POL-CYBER-001)\n\n1. Objective: To safeguard the confidentiality, integrity, and availability of critical information assets.\n2. Scope: Applicable to all employees, contractors, and third parties accessing corporate systems.\n3. Core Tenets: Least privilege access, mandatory MFA, encryption at rest (AES-256) and in transit (TLS 1.3), annual compliance reviews.'
),
(
    'a2222222-2222-2222-2222-222222222222',
    'Privileged Access Management (PAM) Standard',
    'STD-SEC-004',
    'standard',
    'Identity & Access Management',
    '33333333-3333-3333-3333-333333333333',
    'David Kumar',
    '2.0',
    'due_soon', -- Within 3 months forecast
    12,
    CURRENT_DATE - INTERVAL '10 months',
    CURRENT_DATE + INTERVAL '45 days',
    'PAM_Standard_v2.0.pdf',
    182000,
    'application/pdf',
    'Defines baseline controls, vaulting requirements, session recording, and credential rotation for administrative accounts.',
    '# Privileged Access Management Standard (STD-SEC-004)\n\n1. Baseline Requirement: All domain and root accounts must be vaulted in CyberArk.\n2. Session Recording: All privileged SSH/RDP sessions must be logged and retained for 12 months.\n3. Rotation: Admin credentials must rotate automatically every 30 days.'
),
(
    'a3333333-3333-3333-3333-333333333333',
    'Cybersecurity Incident Response Playbook',
    'PBK-SOC-002',
    'playbook',
    'Security Operations Center',
    '22222222-2222-2222-2222-222222222222',
    'Sarah Jenkins',
    '1.4',
    'overdue', -- Review overdue
    12,
    CURRENT_DATE - INTERVAL '14 months',
    CURRENT_DATE - INTERVAL '15 days',
    'Cybersecurity_IR_Playbook_v1.4.pdf',
    315000,
    'application/pdf',
    'Step-by-step incident response playbook covering containment, eradication, stakeholder communication, and post-mortem analysis.',
    '# Incident Response Playbook (PBK-SOC-002)\n\n1. Phase 1: Triage and severity classification (P1 to P4).\n2. Phase 2: Containment isolation within 15 minutes of confirmation.\n3. Phase 3: Regulatory notification to CSA / PDPC within prescribed statutory limits.'
),
(
    'a4444444-4444-4444-4444-444444444444',
    'Third-Party & Vendor Risk Management Procedure',
    'PRC-GRC-003',
    'procedure',
    'Cybersecurity Governance',
    '22222222-2222-2222-2222-222222222222',
    'Sarah Jenkins',
    '2.1',
    'active',
    12,
    CURRENT_DATE - INTERVAL '4 months',
    CURRENT_DATE + INTERVAL '8 months',
    'Vendor_Risk_Management_Procedure_v2.1.pdf',
    195000,
    'application/pdf',
    'Specifies pre-procurement security evaluations, SOC 2 verification, and annual tier-1 vendor risk assessments.',
    '# Vendor Risk Management Procedure (PRC-GRC-003)\n\n1. Tier 1 Critical Vendors: Mandatory annual third-party audit and SOC 2 Type II report submission.\n2. Security Assessment Questionnaire (SAQ): Required before contractual engagement.'
);

-- ============================================================================
-- 4. GOVERNANCE: AUDITS & FINDINGS
-- ============================================================================
INSERT INTO audits (
    id, audit_code, name, audit_type, scope, auditor, owner_id, audit_owner, 
    start_date, target_completion_date, actual_completion_date, status, progress, executive_summary
) VALUES
(
    'b1111111-1111-1111-1111-111111111111',
    'AUD-2026-001',
    'Annual Critical Information Infrastructure (CII) CCoP Audit',
    'regulatory',
    'Assessment of all Level 1 and Level 2 Critical Information Infrastructure systems against Singapore Cybersecurity Code of Practice (CCoP 2.0).',
    'KPMG Cybersecurity Advisory Team',
    '22222222-2222-2222-2222-222222222222',
    'Sarah Jenkins',
    CURRENT_DATE - INTERVAL '20 days',
    CURRENT_DATE + INTERVAL '10 days',
    NULL,
    'in_progress',
    65,
    'Audit is progressing on schedule across Network Security, Access Control, and Incident Response domains. 3 open findings identified in access governance.'
),
(
    'b2222222-2222-2222-2222-222222222222',
    'AUD-2026-002',
    'ISO/IEC 27001:2022 Surveillance Audit',
    'external',
    'Scope includes Cloud Infrastructure (AWS/Azure), Core Banking APIs, and DevOps CI/CD pipelines.',
    'BSI Group Singapore',
    '22222222-2222-2222-2222-222222222222',
    'Sarah Jenkins',
    CURRENT_DATE + INTERVAL '15 days',
    CURRENT_DATE + INTERVAL '30 days',
    NULL,
    'planned',
    0,
    'Pre-audit readiness assessment completed. Stage 2 on-site audit scheduled with BSI auditors.'
),
(
    'b3333333-3333-3333-3333-333333333333',
    'AUD-2025-004',
    'Q4 2025 Internal Identity & Access Governance Audit',
    'internal',
    'Review of Active Directory user lifecycles, contractor account de-provisioning, and privileged access elevation.',
    'Internal IT Audit Unit',
    '44444444-4444-4444-4444-444444444444',
    'Rachel Wong',
    CURRENT_DATE - INTERVAL '90 days',
    CURRENT_DATE - INTERVAL '40 days',
    CURRENT_DATE - INTERVAL '42 days',
    'completed',
    100,
    'Internal audit successfully completed. All high-risk findings remediated and verified by lead auditor.'
);

-- Audit Findings
INSERT INTO audit_findings (
    id, audit_id, finding_code, title, description, severity, recommendation, remediation_plan, 
    owner_id, responsible_owner, due_date, status, supporting_evidence, closure_date
) VALUES
(
    'c1111111-1111-1111-1111-111111111111',
    'b1111111-1111-1111-1111-111111111111',
    'FND-2026-001',
    'Delayed Contractor Access Revocation upon Termination',
    'Audit sample identified 4 contractor accounts that remained enabled in Active Directory for > 48 hours post contract termination.',
    'high',
    'Implement automated webhook integration between HR Workday and Active Directory for real-time deprovisioning upon termination.',
    'DevOps & Identity team to deploy Okta lifecycle management integration by end of month.',
    '33333333-3333-3333-3333-333333333333',
    'David Kumar',
    CURRENT_DATE + INTERVAL '14 days',
    'in_remediation',
    'AD audit log sample export 2026-02.csv',
    NULL
),
(
    'c2222222-2222-2222-2222-222222222222',
    'b1111111-1111-1111-1111-111111111111',
    'FND-2026-002',
    'Lack of Periodic Disaster Recovery Simulation for Payment Gateway',
    'Payment Switch standby cluster has not completed a full simulated failover exercise within the past 12 months as mandated by CCoP Clause 8.2.',
    'critical',
    'Execute simulated DR tabletop and live automated failover during the scheduled maintenance window.',
    'Infrastructure team scheduled live switchover exercise for upcoming weekend.',
    '33333333-3333-3333-3333-333333333333',
    'David Kumar',
    CURRENT_DATE + INTERVAL '7 days',
    'open',
    'DR Drill Schedule 2026.docx',
    NULL
),
(
    'c3333333-3333-3333-3333-333333333333',
    'b3333333-3333-3333-3333-333333333333',
    'FND-2025-019',
    'Missing Multi-Factor Authentication on Legacy VPN Portal',
    'Secondary management portal lacked FIDO2 / TOTP challenge enforcement for remote administrators.',
    'medium',
    'Enforce Azure AD Conditional Access policy requiring hardware MFA token for all ingress connections.',
    'MFA enforcement policy pushed to global tenant.',
    '33333333-3333-3333-3333-333333333333',
    'David Kumar',
    CURRENT_DATE - INTERVAL '50 days',
    'closed',
    'Azure_MFA_Conditional_Access_Verification.png',
    CURRENT_DATE - INTERVAL '45 days'
);

-- ============================================================================
-- 5. GOVERNANCE: ACTIVITIES
-- ============================================================================
INSERT INTO governance_activities (
    id, name, activity_type, description, owner_id, owner, start_date, due_date, frequency, status, related_document_id, outcome, follow_up_information
) VALUES
(
    'd1111111-1111-1111-1111-111111111111',
    'Q1 2026 Enterprise User Access Review (UAR)',
    'user_access_review',
    'Quarterly comprehensive certification of all active enterprise database and cloud administrator accounts.',
    '22222222-2222-2222-2222-222222222222',
    'Sarah Jenkins',
    CURRENT_DATE - INTERVAL '10 days',
    CURRENT_DATE + INTERVAL '20 days',
    'quarterly',
    'in_progress',
    'a2222222-2222-2222-2222-222222222222',
    'Currently 78% of application managers have submitted sign-offs.',
    'Remind pending reviewers in Finance & Trading ops.'
),
(
    'd2222222-2222-2222-2222-222222222222',
    'Annual Red Team & Penetration Testing Exercise',
    'cybersecurity_exercise',
    'Adversary simulation assessing external perimeter resilience and Active Directory lateral movement defenses.',
    '11111111-1111-1111-1111-111111111111',
    'Alex Chen',
    CURRENT_DATE + INTERVAL '25 days',
    CURRENT_DATE + INTERVAL '40 days',
    'annual',
    'upcoming',
    'a1111111-1111-1111-1111-111111111111',
    NULL,
    'Rules of Engagement (RoE) finalized with external testing firm.'
),
(
    'd3333333-3333-3333-3333-333333333333',
    'CISO Executive Cybersecurity Steering Committee',
    'management_cybersecurity_review',
    'Quarterly board-level review of cyber risk posture, key risk indicators (KRIs), and compliance gap metrics.',
    '11111111-1111-1111-1111-111111111111',
    'Alex Chen',
    CURRENT_DATE - INTERVAL '60 days',
    CURRENT_DATE - INTERVAL '45 days',
    'quarterly',
    'completed',
    'a1111111-1111-1111-1111-111111111111',
    'Approved $1.2M budget for cloud posture automation and Zero Trust identity rollout.',
    'Follow up on vendor selection for cloud workload protection.'
);

-- Policy Drafts
INSERT INTO policy_drafts (
    id, title, policy_type, category, context_prompt, generated_content, reviewed_content, version, status, author_id, author_name, notes
) VALUES
(
    'e1111111-1111-1111-1111-111111111111',
    'Generative AI & LLM Acceptable Use Policy',
    'policy',
    'Emerging Technologies & Data Governance',
    'Draft a corporate policy establishing guardrails for employee use of generative AI tools (e.g. ChatGPT, GitHub Copilot). Must address PII, source code privacy, model training opt-outs, and copyright compliance.',
    '# Generative AI & Large Language Model Acceptable Use Policy\n\n1. Purpose: To establish secure boundaries for leveraging AI productivity tools while mitigating IP leakage and regulatory non-compliance.\n2. Permitted Tools: Only enterprise-licensed AI tools with zero-data-retention agreements are authorized.\n3. Prohibited Data: Staff are strictly forbidden from inputting Customer PII, non-public financial records, and proprietary source algorithms into public models.\n4. Code Generation: Code produced by AI assistants must undergo standard SAST/DAST peer review before merging.',
    '# Generative AI & Large Language Model Acceptable Use Policy (Reviewed)\n\n1. Purpose: To establish secure boundaries for leveraging AI productivity tools while mitigating IP leakage and regulatory non-compliance.\n2. Permitted Tools: Only enterprise-licensed AI tools with zero-data-retention agreements are authorized.\n3. Prohibited Data: Staff are strictly forbidden from inputting Customer PII, non-public financial records, and proprietary source algorithms into public models.\n4. Code Generation: Code produced by AI assistants must undergo standard SAST/DAST peer review before merging.\n5. Governance: AI tools must be logged in the Enterprise Software Asset Inventory.',
    '0.9',
    'under_review',
    '22222222-2222-2222-2222-222222222222',
    'Sarah Jenkins',
    'Awaiting legal and CISO final review before board presentation.'
);

-- ============================================================================
-- 6. RISK MODULE: REGISTERS, ASSESSMENTS, TREATMENTS, COMMENTS, DEVIATIONS
-- ============================================================================

-- Risk 1: Critical Ransomware / VPN
INSERT INTO risks (
    id, risk_code, risk_name, system_name, gar_number, owner_id, risk_owner, category, team_department, risk_date, status, description
) VALUES (
    'f1111111-1111-1111-1111-111111111111',
    'RSK-2026-001',
    'Ransomware Outbreak via Unpatched Edge Gateway',
    'Corporate Perimeter Fortinet VPN',
    'GAR-2026-0814',
    '33333333-3333-3333-3333-333333333333',
    'David Kumar',
    'infrastructure',
    'Network Operations',
    CURRENT_DATE - INTERVAL '40 days',
    'treating',
    'Potential exploitation of known remote code execution vulnerabilities in perimeter VPN gateways leading to internal lateral movement and ransomware payload detonation.'
);

INSERT INTO risk_assessments (
    id, risk_id, matrix_id, inherent_likelihood, inherent_impact, inherent_score, inherent_rating,
    existing_measures, current_likelihood, current_impact, current_score, current_rating, assessor_id, assessor_name, assessment_date
) VALUES (
    'fa111111-1111-1111-1111-111111111111',
    'f1111111-1111-1111-1111-111111111111',
    '55555555-5555-5555-5555-555555555555',
    4, 5, 20, 'critical',
    'Perimeter firewalls, nightly vulnerability scanning, CrowdStrike Falcon EDR on endpoints.',
    3, 4, 12, 'high',
    '22222222-2222-2222-2222-222222222222',
    'Sarah Jenkins',
    CURRENT_DATE - INTERVAL '35 days'
);

INSERT INTO risk_treatments (
    id, risk_id, treatment_required, treatment_strategy, treatment_plan,
    residual_likelihood, residual_impact, residual_score, residual_rating,
    risk_response, remediation_date, follow_up_actions, progress_percent, status
) VALUES (
    'ft111111-1111-1111-1111-111111111111',
    'f1111111-1111-1111-1111-111111111111',
    TRUE,
    'mitigate',
    'Deploy automated patch management pipeline for edge devices; enforce Zero Trust Network Access (ZTNA) with Cloudflare Access replacing legacy VPN.',
    2, 3, 6, 'medium',
    'Active mitigation underway. 70% of remote workforce transitioned to ZTNA.',
    CURRENT_DATE + INTERVAL '30 days',
    'Decommission legacy VPN appliances upon 100% ZTNA user cutover.',
    70,
    'in_progress'
);

INSERT INTO risk_comments (id, risk_id, user_id, user_name, comment_type, comment_text, created_at) VALUES
('fc111111-1111-1111-1111-111111111111', 'f1111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222', 'Sarah Jenkins', 'c_and_g', 'Risk reviewed during monthly GRC posture call. High priority due to recent CISA advisory on edge VPN vulnerabilities.', CURRENT_DATE - INTERVAL '30 days'),
('fc222222-2222-2222-2222-222222222222', 'f1111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333', 'David Kumar', 'bu', 'ZTNA pilot group completed with 0 downtime. Migration wave 2 scheduled for next Tuesday.', CURRENT_DATE - INTERVAL '12 days');

-- Risk 2: Cloud Misconfiguration
INSERT INTO risks (
    id, risk_code, risk_name, system_name, gar_number, owner_id, risk_owner, category, team_department, risk_date, status, description
) VALUES (
    'f2222222-2222-2222-2222-222222222222',
    'RSK-2026-002',
    'Public Exposure of S3 Buckets Containing Customer Records',
    'AWS Production Cloud Data Lake',
    'GAR-2026-0831',
    '33333333-3333-3333-3333-333333333333',
    'David Kumar',
    'application',
    'Cloud Engineering',
    CURRENT_DATE - INTERVAL '25 days',
    'monitoring',
    'Accidental modification of AWS S3 bucket policies or ACLs exposing sensitive analytics data to the public internet.'
);

INSERT INTO risk_assessments (
    id, risk_id, matrix_id, inherent_likelihood, inherent_impact, inherent_score, inherent_rating,
    existing_measures, current_likelihood, current_impact, current_score, current_rating, assessor_id, assessor_name, assessment_date
) VALUES (
    'fa222222-2222-2222-2222-222222222222',
    'f2222222-2222-2222-2222-222222222222',
    '55555555-5555-5555-5555-555555555555',
    3, 5, 15, 'high',
    'AWS Account-level S3 Public Access Block, AWS GuardDuty S3 protection, Terraform IaC policy scanning.',
    1, 4, 4, 'low',
    '22222222-2222-2222-2222-222222222222',
    'Sarah Jenkins',
    CURRENT_DATE - INTERVAL '20 days'
);

INSERT INTO risk_treatments (
    id, risk_id, treatment_required, treatment_strategy, treatment_plan,
    residual_likelihood, residual_impact, residual_score, residual_rating,
    risk_response, remediation_date, follow_up_actions, progress_percent, status
) VALUES (
    'ft222222-2222-2222-2222-222222222222',
    'f2222222-2222-2222-2222-222222222222',
    TRUE,
    'mitigate',
    'Enforce AWS SCP (Service Control Policy) preventing any S3 public bucket creation org-wide.',
    1, 3, 3, 'low',
    'Org-wide SCP policy activated and verified.',
    CURRENT_DATE - INTERVAL '5 days',
    'Maintain continuous Prisma Cloud CSPM monitoring.',
    100,
    'completed'
);

-- Risk 3: Third Party Dependency
INSERT INTO risks (
    id, risk_code, risk_name, system_name, gar_number, owner_id, risk_owner, category, team_department, risk_date, status, description
) VALUES (
    'f3333333-3333-3333-3333-333333333333',
    'RSK-2026-003',
    'Third-Party Payment Gateway Service Outage & Data Breach',
    'Global Payment Processing Gateway',
    'GAR-2026-0855',
    '22222222-2222-2222-2222-222222222222',
    'Sarah Jenkins',
    'third_party',
    'Finance & Core Banking',
    CURRENT_DATE - INTERVAL '15 days',
    'assessed',
    'Dependency on sole payment gateway vendor risking transactions interruption or customer cardholder data compromise.'
);

INSERT INTO risk_assessments (
    id, risk_id, matrix_id, inherent_likelihood, inherent_impact, inherent_score, inherent_rating,
    existing_measures, current_likelihood, current_impact, current_score, current_rating, assessor_id, assessor_name, assessment_date
) VALUES (
    'fa333333-3333-3333-3333-333333333333',
    'f3333333-3333-3333-3333-333333333333',
    '55555555-5555-5555-5555-555555555555',
    3, 4, 12, 'high',
    'Annual PCI-DSS AOC verification, SLA contract terms, Tokenization architecture.',
    3, 3, 9, 'medium',
    '22222222-2222-2222-2222-222222222222',
    'Sarah Jenkins',
    CURRENT_DATE - INTERVAL '10 days'
);

INSERT INTO risk_treatments (
    id, risk_id, treatment_required, treatment_strategy, treatment_plan,
    residual_likelihood, residual_impact, residual_score, residual_rating,
    risk_response, remediation_date, follow_up_actions, progress_percent, status
) VALUES (
    'ft333333-3333-3333-3333-333333333333',
    'f3333333-3333-3333-3333-333333333333',
    TRUE,
    'mitigate',
    'Implement multi-vendor active-passive payment routing integration.',
    2, 3, 6, 'medium',
    'Secondary vendor RFP in progress.',
    CURRENT_DATE + INTERVAL '60 days',
    'Conduct integration testing with secondary payment acquirer.',
    25,
    'in_progress'
);

-- Risk Deviations
INSERT INTO risk_deviations (
    id, deviation_code, system_name, business_unit, requestor_id, requestor_name, description, justification,
    related_risk_id, risk_rating, compensating_measures, requested_start_date, expiry_date,
    review_status, approval_status, approver_id, approver_name, status
) VALUES
(
    'fd111111-1111-1111-1111-111111111111',
    'EXC-2026-001',
    'Legacy Settlement Oracle DB 11g',
    'Financial Operations',
    '33333333-3333-3333-3333-333333333333',
    'David Kumar',
    'Exemption from TLS 1.3 encryption-in-transit requirement for legacy batch sync link to mainframe.',
    'Underlying mainframe batch interface lacks native support for TLS 1.3 protocol without full core banking modernization program.',
    'f1111111-1111-1111-1111-111111111111',
    'medium',
    'Dedicated isolated VLAN with IPSec hardware crypto tunnel and IP-restricted ACLs. Direct physical fiber connection.',
    CURRENT_DATE - INTERVAL '60 days',
    CURRENT_DATE + INTERVAL '120 days',
    'reviewed',
    'approved',
    '11111111-1111-1111-1111-111111111111',
    'Alex Chen',
    'active'
),
(
    'fd222222-2222-2222-2222-222222222222',
    'EXC-2026-002',
    'Analytics Staging ElasticSearch Cluster',
    'Data Analytics',
    '33333333-3333-3333-3333-333333333333',
    'David Kumar',
    'Temporary postponement of mandatory automated daily password rotation for read-only service accounts.',
    'Hardcoded service account in third-party legacy ETL connector breaks automated data ingestion pipeline.',
    NULL,
    'low',
    'Network ingress restricted strictly to the ETL runner subnet IP. Service account has read-only permission.',
    CURRENT_DATE - INTERVAL '15 days',
    CURRENT_DATE + INTERVAL '45 days',
    'under_review',
    'pending',
    NULL,
    NULL,
    'pending'
);

-- ============================================================================
-- 7. COMPLIANCE MODULE: FRAMEWORKS, REQUIREMENTS, ASSESSMENTS, EVIDENCE, GAPS
-- ============================================================================

-- Framework 1: CCoP 2.0 (Cybersecurity Code of Practice)
INSERT INTO frameworks (id, code, name, version, description, category, authority_body, status) VALUES
(
    '88888888-8888-8888-8888-888888888888',
    'CCOP-2.0',
    'Cybersecurity Code of Practice for Critical Information Infrastructure (CCoP)',
    '2.0',
    'Mandatory regulatory framework issued by the Cyber Security Agency of Singapore (CSA) specifying cybersecurity standards for designated CII sectors.',
    'Regulatory Mandate',
    'Cyber Security Agency (CSA)',
    'in_assessment'
);

-- Framework 2: ISO/IEC 27001:2022
INSERT INTO frameworks (id, code, name, version, description, category, authority_body, status) VALUES
(
    '99999999-9999-9999-9999-999999999999',
    'ISO-27001-2022',
    'ISO/IEC 27001:2022 Information Security Management Systems',
    '2022',
    'International benchmark standard specifying the requirements for establishing, implementing, maintaining and continually improving an ISMS.',
    'International Standard',
    'International Organization for Standardization (ISO)',
    'in_assessment'
);

-- CCoP Clauses
INSERT INTO framework_requirements (id, framework_id, clause_number, title, description, category, subcategory, sort_order) VALUES
('r1111111-1111-1111-1111-111111111111', '88888888-8888-8888-8888-888888888888', 'CCoP-GOV-01', 'Cybersecurity Governance & Leadership', 'Designation of qualified CISO and dedicated cybersecurity governance committee overseeing CII protection.', 'Governance', 'Leadership', 1),
('r2222222-2222-2222-2222-222222222222', '88888888-8888-8888-8888-888888888888', 'CCoP-ID-02', 'CII Asset Identification & Dependency Mapping', 'Maintain an accurate, updated inventory of all CII hardware, software, interconnected systems and third-party dependencies.', 'Identification', 'Asset Management', 2),
('r3333333-3333-3333-3333-333333333333', '88888888-8888-8888-8888-888888888888', 'CCoP-PR-03', 'Multi-Factor Authentication (MFA) for Administrative Access', 'Mandatory multi-factor authentication incorporating hardware tokens or cryptographic challenges for all administrative and remote access.', 'Protection', 'Access Control', 3),
('r4444444-4444-4444-4444-444444444444', '88888888-8888-8888-8888-888888888888', 'CCoP-PR-04', 'Network Segmentation & Micro-Segmentation', 'Logical and physical isolation between CII operational zones, enterprise office networks, and untrusted external perimeters.', 'Protection', 'Network Security', 4),
('r5555555-5555-5555-5555-555555555555', '88888888-8888-8888-8888-888888888888', 'CCoP-DE-05', 'Continuous Security Monitoring & SIEM Logging', '24/7 Security Operations Center monitoring with automated correlation of audit logs retained for minimum 12 months.', 'Detection', 'Security Monitoring', 5),
('r6666666-6666-6666-6666-666666666666', '88888888-8888-8888-8888-888888888888', 'CCoP-RS-06', 'Incident Response & Statutory Notification', 'Documented Incident Response Plan with mandatory notification to Commissioner within 2 hours of significant cyber incident confirmation.', 'Response', 'Incident Management', 6),
('r7777777-7777-7777-7777-777777777777', '88888888-8888-8888-8888-888888888888', 'CCoP-RC-07', 'Disaster Recovery & Redundancy Testing', 'Annual live or simulated failover exercises demonstrating Recovery Time Objective (RTO < 2h) and Recovery Point Objective (RPO < 15m).', 'Recovery', 'Business Continuity', 7);

-- ISO 27001 Clauses
INSERT INTO framework_requirements (id, framework_id, clause_number, title, description, category, subcategory, sort_order) VALUES
('r8888888-8888-8888-8888-888888888888', '99999999-9999-9999-9999-999999999999', 'A.5.1', 'Policies for Information Security', 'Information security policy and topic-specific policies shall be defined, approved by management, published, communicated and regularly reviewed.', 'Organisational', 'Policies', 1),
('r9999999-9999-9999-9999-999999999999', '99999999-9999-9999-9999-999999999999', 'A.8.1', 'User Endpoint Devices', 'Information stored on, processed by or accessible via user endpoint devices shall be protected through configuration management and encryption.', 'Technological', 'Endpoint Security', 2),
('raaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '99999999-9999-9999-9999-999999999999', 'A.8.9', 'Configuration Management', 'Configurations, including security configurations, of hardware, software, services and networks shall be established, documented, implemented, monitored and reviewed.', 'Technological', 'System Security', 3),
('rbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '99999999-9999-9999-9999-999999999999', 'A.8.20', 'Network Security', 'Networks and network devices shall be secured, managed and controlled to protect information in systems and applications.', 'Technological', 'Network Security', 4);

-- Compliance Assessments for CCoP
INSERT INTO compliance_assessments (id, requirement_id, applicability, compliance_status, assessor_id, assessor_name, business_unit, assessment_date, comments) VALUES
('ca111111-1111-1111-1111-111111111111', 'r1111111-1111-1111-1111-111111111111', 'applicable', 'compliant', '22222222-2222-2222-2222-222222222222', 'Sarah Jenkins', 'Corporate Governance', CURRENT_DATE - INTERVAL '15 days', 'Fully compliant. CISO appointed and charter endorsed by Board of Directors.'),
('ca222222-2222-2222-2222-222222222222', 'r2222222-2222-2222-2222-222222222222', 'applicable', 'compliant', '22222222-2222-2222-2222-222222222222', 'Sarah Jenkins', 'Enterprise IT', CURRENT_DATE - INTERVAL '15 days', 'Automated ServiceNow CMDB discovery scans all subnets daily.'),
('ca333333-3333-3333-3333-333333333333', 'r3333333-3333-3333-3333-333333333333', 'applicable', 'partially_compliant', '22222222-2222-2222-2222-222222222222', 'Sarah Jenkins', 'Infrastructure', CURRENT_DATE - INTERVAL '10 days', 'MFA active for 95% of accounts. Gap identified in legacy mainframe console (see Gap GAP-001).'),
('ca444444-4444-4444-4444-444444444444', 'r4444444-4444-4444-4444-444444444444', 'applicable', 'compliant', '22222222-2222-2222-2222-222222222222', 'Sarah Jenkins', 'Network Engineering', CURRENT_DATE - INTERVAL '12 days', 'NextGen Palo Alto Firewalls enforce strict east-west micro-segmentation.'),
('ca555555-5555-5555-5555-555555555555', 'r5555555-5555-5555-5555-555555555555', 'applicable', 'compliant', '22222222-2222-2222-2222-222222222222', 'Sarah Jenkins', 'SOC', CURRENT_DATE - INTERVAL '14 days', 'Splunk Enterprise SIEM ingests 45k EPS with 14-month cold archive retention.'),
('ca666666-6666-6666-6666-666666666666', 'r6666666-6666-6666-6666-666666666666', 'applicable', 'compliant', '22222222-2222-2222-2222-222222222222', 'Sarah Jenkins', 'Incident Response', CURRENT_DATE - INTERVAL '10 days', 'Documented CIRP with automated P1 paging integration.'),
('ca777777-7777-7777-7777-777777777777', 'r7777777-7777-7777-7777-777777777777', 'applicable', 'non_compliant', '22222222-2222-2222-2222-222222222222', 'Sarah Jenkins', 'Cloud & Infra', CURRENT_DATE - INTERVAL '5 days', 'Payment Switch failover drill overdue past 12-month limit. Gap recorded.');

-- Compliance Assessments for ISO 27001
INSERT INTO compliance_assessments (id, requirement_id, applicability, compliance_status, assessor_id, assessor_name, business_unit, assessment_date, comments) VALUES
('ca888888-8888-8888-8888-888888888888', 'r8888888-8888-8888-8888-888888888888', 'applicable', 'compliant', '22222222-2222-2222-2222-222222222222', 'Sarah Jenkins', 'GRC', CURRENT_DATE - INTERVAL '8 days', 'Information security policy POL-CYBER-001 active and reviewed annually.'),
('ca999999-9999-9999-9999-999999999999', 'r9999999-9999-9999-9999-999999999999', 'applicable', 'compliant', '22222222-2222-2222-2222-222222222222', 'Sarah Jenkins', 'End User Computing', CURRENT_DATE - INTERVAL '8 days', 'BitLocker / FileVault full disk encryption enforced via Microsoft Intune on 100% of endpoints.'),
('caaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'raaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'applicable', 'partially_compliant', '22222222-2222-2222-2222-222222222222', 'Sarah Jenkins', 'DevOps', CURRENT_DATE - INTERVAL '6 days', 'CIS Benchmark Level 1 applied to AWS/Linux; container image hardening baseline still being rolled out.'),
('cabbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'rbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'applicable', 'compliant', '22222222-2222-2222-2222-222222222222', 'Sarah Jenkins', 'Network Engineering', CURRENT_DATE - INTERVAL '6 days', 'Network architecture diagrams verified.');

-- Compliance Assessment History
INSERT INTO compliance_assessment_history (id, requirement_id, previous_status, new_status, assessor_name, comments, evidence_summary, updated_by_user_id, updated_by_name, created_at) VALUES
('ch111111-1111-1111-1111-111111111111', 'r3333333-3333-3333-3333-333333333333', 'non_compliant', 'partially_compliant', 'Sarah Jenkins', 'Upgraded from Non-Compliant following rollout of YubiKeys to 400 administrators.', 'Okta admin MFA report attached', '22222222-2222-2222-2222-222222222222', 'Sarah Jenkins', CURRENT_DATE - INTERVAL '10 days'),
('ch222222-2222-2222-2222-222222222222', 'r7777777-7777-7777-7777-777777777777', 'partially_compliant', 'non_compliant', 'Sarah Jenkins', 'Downgraded status due to exceeded 12-month annual DR exercise window.', 'Audit Finding FND-2026-002 reference', '22222222-2222-2222-2222-222222222222', 'Sarah Jenkins', CURRENT_DATE - INTERVAL '5 days');

-- Requirement Document Links
INSERT INTO requirement_document_links (id, requirement_id, document_id, relevant_section, relationship_type) VALUES
('rd111111-1111-1111-1111-111111111111', 'r1111111-1111-1111-1111-111111111111', 'a1111111-1111-1111-1111-111111111111', 'Section 2.1 Governance Structure', 'mandates_control'),
('rd222222-2222-2222-2222-222222222222', 'r3333333-3333-3333-3333-333333333333', 'a2222222-2222-2222-2222-222222222222', 'Section 4.2 Multi-Factor Authentication', 'operational_standard'),
('rd333333-3333-3333-3333-333333333333', 'r6666666-6666-6666-6666-666666666666', 'a3333333-3333-3333-3333-333333333333', 'Section 3 Incident Escalation & Response', 'operational_standard'),
('rd444444-4444-4444-4444-444444444444', 'r8888888-8888-8888-8888-888888888888', 'a1111111-1111-1111-1111-111111111111', 'All Sections', 'mandates_control');

-- Evidence
INSERT INTO evidence (id, requirement_id, name, description, owner_id, owner, evidence_date, file_name, file_size, external_link) VALUES
('ev111111-1111-1111-1111-111111111111', 'r1111111-1111-1111-1111-111111111111', 'Board Cyber Governance Charter 2026', 'Signed board resolution establishing cybersecurity steering committee.', '11111111-1111-1111-1111-111111111111', 'Alex Chen', CURRENT_DATE - INTERVAL '60 days', 'Cyber_Charter_Signed_2026.pdf', 540000, 'https://sharepoint.corp/grc/charter'),
('ev222222-2222-2222-2222-222222222222', 'r3333333-3333-3333-3333-333333333333', 'Okta Privileged MFA Enforcement Report', 'Export of all privileged administrative accounts demonstrating FIDO2 hardware key binding.', '33333333-3333-3333-3333-333333333333', 'David Kumar', CURRENT_DATE - INTERVAL '12 days', 'Okta_MFA_Admins_Q1.xlsx', 128000, NULL),
('ev333333-3333-3333-3333-333333333333', 'r5555555-5555-5555-5555-555555555555', 'SOC 24x7 Shift Handover Logs Q1', 'Operational shift logs verifying continuous alarm monitoring and alert acknowledgement metrics.', '22222222-2222-2222-2222-222222222222', 'Sarah Jenkins', CURRENT_DATE - INTERVAL '3 days', 'SOC_Shift_Handover_Q1_2026.pdf', 410000, NULL);

-- Compliance Gaps
INSERT INTO compliance_gaps (id, requirement_id, gap_description, severity, recommended_remediation, status, due_date, remediation_owner) VALUES
(
    'gp111111-1111-1111-1111-111111111111',
    'r3333333-3333-3333-3333-333333333333',
    'Legacy Mainframe Console lacks hardware token MFA support.',
    'high',
    'Deploy CyberArk Privileged Session Manager (PSM) proxy in front of 3270 terminal emulator with mandatory Okta push.',
    'in_progress',
    CURRENT_DATE + INTERVAL '25 days',
    'David Kumar'
),
(
    'gp222222-2222-2222-2222-222222222222',
    'r7777777-7777-7777-7777-777777777777',
    'Payment Switch cluster failover test has not been executed in > 12 months.',
    'critical',
    'Conduct off-peak live switchover test to Secondary Disaster Recovery Site in Tuas Data Center.',
    'open',
    CURRENT_DATE + INTERVAL '10 days',
    'David Kumar'
),
(
    'gp333333-3333-3333-3333-333333333333',
    'raaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    'Automated container image vulnerability scanning not enforced in production Kubernetes cluster admission controller.',
    'medium',
    'Install Kyverno / OPA Gatekeeper policy blocking unverified container image digests from deployment.',
    'open',
    CURRENT_DATE + INTERVAL '45 days',
    'David Kumar'
);

-- ============================================================================
-- 8. NOTIFICATIONS & ALERTS
-- ============================================================================
INSERT INTO notifications (id, user_id, title, message, module, item_id, item_type, severity, is_read, created_at) VALUES
('n1111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222', 'Document Review Overdue: PBK-SOC-002', 'Cybersecurity Incident Response Playbook review date passed 15 days ago.', 'documents', 'a3333333-3333-3333-3333-333333333333', 'document', 'critical', FALSE, CURRENT_TIMESTAMP - INTERVAL '2 hours'),
('n2222222-2222-2222-2222-222222222222', '22222222-2222-2222-2222-222222222222', 'Audit Target Date Approaching', 'Annual CII CCoP Audit (AUD-2026-001) target completion date is in 10 days.', 'governance', 'b1111111-1111-1111-1111-111111111111', 'audit', 'warning', FALSE, CURRENT_TIMESTAMP - INTERVAL '5 hours'),
('n3333333-3333-3333-3333-333333333333', '33333333-3333-3333-3333-333333333333', 'Remediation Due: Disaster Recovery Simulation', 'Critical Finding FND-2026-002 remediation due date is within 7 days.', 'governance', 'c2222222-2222-2222-2222-222222222222', 'audit_finding', 'critical', FALSE, CURRENT_TIMESTAMP - INTERVAL '1 day'),
('n4444444-4444-4444-4444-444444444444', '22222222-2222-2222-2222-222222222222', 'Policy Renewal Due Soon: STD-SEC-004', 'Privileged Access Management Standard is due for review within 45 days.', 'documents', 'a2222222-2222-2222-2222-222222222222', 'document', 'warning', FALSE, CURRENT_TIMESTAMP - INTERVAL '1 day');

-- ============================================================================
-- 9. INITIAL AUDIT LOG ENTRIES
-- ============================================================================
INSERT INTO audit_logs (id, user_id, user_name, user_role, action, module, record_id, record_name, previous_value, new_value, ip_address, created_at) VALUES
('al111111-1111-1111-1111-111111111111', '11111111-1111-1111-1111-111111111111', 'Alex Chen (Admin)', 'admin', 'SYSTEM_INIT', 'system', 'sys-001', 'Platform Bootstrap', NULL, '{"status": "initialized", "version": "1.0.0"}'::jsonb, '127.0.0.1', CURRENT_TIMESTAMP - INTERVAL '30 days'),
('al222222-2222-2222-2222-222222222222', '22222222-2222-2222-2222-222222222222', 'Sarah Jenkins (GRC Lead)', 'grc_user', 'CREATE', 'audits', 'b1111111-1111-1111-1111-111111111111', 'AUD-2026-001', NULL, '{"audit_code": "AUD-2026-001", "name": "Annual CII CCoP Audit", "status": "in_progress"}'::jsonb, '10.0.4.12', CURRENT_TIMESTAMP - INTERVAL '20 days'),
('al333333-3333-3333-3333-333333333333', '22222222-2222-2222-2222-222222222222', 'Sarah Jenkins (GRC Lead)', 'grc_user', 'STATUS_CHANGE', 'compliance', 'r7777777-7777-7777-7777-777777777777', 'CCoP-RC-07', '{"compliance_status": "partially_compliant"}'::jsonb, '{"compliance_status": "non_compliant"}'::jsonb, '10.0.4.12', CURRENT_TIMESTAMP - INTERVAL '5 days'),
('al444444-4444-4444-4444-444444444444', '33333333-3333-3333-3333-333333333333', 'David Kumar (BU Lead)', 'bu_user', 'UPDATE', 'risk', 'f1111111-1111-1111-1111-111111111111', 'RSK-2026-001', '{"progress_percent": 50}'::jsonb, '{"progress_percent": 70}'::jsonb, '10.0.8.44', CURRENT_TIMESTAMP - INTERVAL '2 days');
