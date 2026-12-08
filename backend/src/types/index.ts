export type UserRole = 'admin' | 'grc_user' | 'bu_user' | 'viewer';

export interface User {
  id: string;
  email: string;
  password_hash?: string;
  full_name: string;
  role: UserRole;
  department?: string;
  title?: string;
  avatar_url?: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface JWTPayload {
  userId: string;
  email: string;
  role: UserRole;
  fullName: string;
}

export interface AuditLog {
  id: string;
  user_id?: string;
  user_name: string;
  user_role: string;
  action: string;
  module: string;
  record_id?: string;
  record_name?: string;
  previous_value?: any;
  new_value?: any;
  ip_address?: string;
  created_at: string;
}

export type DocumentType = 'policy' | 'procedure' | 'standard' | 'playbook' | 'guideline' | 'unclassified';
export type DocumentStatus = 'active' | 'due_soon' | 'overdue' | 'archived' | 'draft';

export interface GrcDocument {
  id: string;
  title: string;
  document_number: string;
  document_type: DocumentType;
  department?: string;
  owner_id?: string;
  owner_name?: string;
  version: string;
  status: DocumentStatus;
  renewal_duration_months: number;
  review_cycle_value?: number;
  review_cycle_unit?: 'month' | 'year';
  review_cycle_text?: string;
  metadata_status?: 'baseline' | 'auto_detected' | 'review_required' | 'manual';
  start_date?: string;
  end_date?: string; // Review due date
  file_path?: string;
  file_name?: string;
  file_size?: number;
  file_mime_type?: string;
  storage_provider?: 'local' | 'onedrive' | 'sharepoint';
  repository_site_id?: string;
  repository_drive_id?: string;
  repository_item_id?: string;
  repository_web_url?: string;
  repository_path?: string;
  repository_etag?: string;
  repository_content_etag?: string;
  is_repository_baseline?: boolean;
  repository_status?: 'available' | 'missing';
  first_seen_at?: string;
  repository_last_synced_at?: string;
  content_summary?: string;
  file_content_text?: string;
  created_by?: string;
  updated_by?: string;
  created_at: string;
  updated_at: string;
}

export type AuditType = 'internal' | 'external' | 'regulatory' | 'third_party';
export type AuditStatus = 'planned' | 'in_progress' | 'under_review' | 'completed' | 'cancelled';
export type FindingSeverity = 'low' | 'medium' | 'high' | 'critical' | 'na';
export type FindingStatus = 'open' | 'remediation_in_progress' | 'pending_verification' | 'closed';

export interface Audit {
  id: string;
  audit_code: string;
  name: string;
  audit_type: AuditType;
  scope: string;
  auditor: string;
  owner_id?: string;
  audit_owner: string;
  start_date: string;
  target_completion_date: string;
  audit_year?: number | null;
  actual_completion_date?: string;
  status: AuditStatus;
  progress: number;
  executive_summary?: string;
  created_by?: string;
  created_at: string;
  updated_at: string;
  findings_count?: {
    total: number;
    open: number;
    closed: number;
    remediation_in_progress?: number;
    pending_verification?: number;
    critical: number;
    high: number;
    medium: number;
    low: number;
  };
}

export interface AuditFinding {
  id: string;
  audit_id: string;
  finding_code: string;
  title: string;
  description: string;
  severity: FindingSeverity | null;
  recommendation: string;
  remediation_plan?: string;
  owner_id?: string;
  responsible_owner: string;
  due_date: string;
  status: FindingStatus;
  supporting_evidence?: string;
  actions_done?: string;
  governance_remarks?: string;
  document_reference?: string;
  responsible_bu?: string | null;
  closure_date?: string;
  created_at: string;
  updated_at: string;
}

export type GovernanceActivityType = 
  | 'user_access_review'
  | 'management_cybersecurity_review'
  | 'periodic_governance_review'
  | 'cybersecurity_exercise'
  | 'control_review'
  | 'third_party_review'
  | 'other';

export type ActivityFrequency = 'annual' | 'semi_annual' | 'quarterly' | 'monthly' | 'ad_hoc';
export type ActivityStatus = 'upcoming' | 'in_progress' | 'completed' | 'overdue';

export interface GovernanceActivity {
  id: string;
  name: string;
  activity_type?: GovernanceActivityType | null;
  description?: string;
  owner_id?: string;
  owner: string;
  start_date: string;
  due_date: string;
  frequency: ActivityFrequency;
  status: ActivityStatus;
  related_document_id?: string;
  related_document_title?: string;
  related_document_number?: string;
  related_audit_id?: string;
  related_audit_code?: string;
  related_audit_name?: string;
  primary_link_type?: GovernanceActivityLinkEntityType;
  primary_link_id?: string;
  primary_link_code?: string;
  primary_link_label?: string;
  outcome?: string;
  follow_up_information?: string;
  recurrence_series_id: string;
  previous_occurrence_id?: string;
  completion_date?: string;
  occurrence_number: number;
  is_recurring: boolean;
  created_at: string;
  updated_at: string;
}

export type GovernanceActivityLinkEntityType =
  | 'audit'
  | 'risk'
  | 'risk_deviation'
  | 'document'
  | 'framework'
  | 'framework_requirement'
  | 'compliance_assessment'
  | 'control'
  | 'evidence';

export interface GovernanceActivityLink {
  entity_type: GovernanceActivityLinkEntityType;
  entity_id: string;
  relationship_type: 'primary' | 'supporting' | 'related';
}

export type PolicyDraftStatus = 'draft' | 'under_review' | 'pending_approval' | 'approved' | 'superseded' | 'archived';

export interface PolicyDraft {
  id: string;
  document_number?: string;
  title: string;
  policy_type: DocumentType;
  category: string;
  context_prompt?: string;
  generated_content?: string;
  reviewed_content?: string;
  version: string;
  status: PolicyDraftStatus;
  author_id?: string;
  author_name: string;
  reviewer_id?: string;
  reviewer_name?: string;
  approver_id?: string;
  approver_name?: string;
  approval_date?: string;
  effective_date?: string;
  next_review_date?: string;
  review_frequency?: string;
  workflow_stage?: string;
  reviewer_decision?: string;
  reviewer_comments?: string;
  review_date?: string;
  approver_decision?: string;
  approver_comments?: string;
  file_path?: string;
  file_name?: string;
  file_size?: number;
  file_mime_type?: string;
  linked_document_id?: string;
  notes?: string;
  created_at: string;
  updated_at: string;
}

export type Policy = PolicyDraft;

export interface PolicyVersion {
  id: string;
  policy_id: string;
  version: string;
  content: string;
  change_summary?: string;
  author_name: string;
  status: string;
  approver_name?: string;
  created_at: string;
}

export interface PolicyFrameworkMapping {
  id: string;
  policy_id: string;
  requirement_id: string;
  mapping_status: 'suggested' | 'approved' | 'rejected';
  is_ai_suggested: boolean;
  notes?: string;
  created_at: string;
  clause_number?: string;
  framework_name?: string;
  framework_code?: string;
  requirement_title?: string;
}

export interface PolicyActivity {
  id: string;
  policy_id: string;
  action: string;
  user_id?: string;
  user_name: string;
  details?: string;
  created_at: string;
}

/** Rating bands, lowest to highest. A matrix uses the bands it defines thresholds for. */
export const RISK_RATINGS = ['low', 'medium', 'medium_high', 'high', 'critical'] as const;
export type RiskRating = typeof RISK_RATINGS[number];
export type RiskStatus = 'identified' | 'assessed' | 'treating' | 'monitoring' | 'accepted' | 'closed';
/** Free text: the template uses values such as "Technology/Network/External" or "Application". */
export type RiskCategory = string;
export type TreatmentStrategy = 'mitigate' | 'transfer' | 'avoid' | 'accept';
export type TreatmentStatus = 'not_started' | 'in_progress' | 'completed' | 'delayed';

export interface LikelihoodLevel {
  level: number;
  label: string;
  description: string;
}

export interface ImpactLevel {
  level: number;
  label: string;
  description: string;
}

/** How sub-factor ratings combine into likelihood or impact ('maximum' = highest factor). */
export type FactorCalculationMethod = 'equal_average' | 'weighted_average' | 'maximum';

export interface RiskScoringFactor {
  id: string;
  matrix_id: string;
  factor_key: string;
  name: string;
  category: 'likelihood' | 'impact';
  description?: string;
  weight: number;
  is_enabled: boolean;
  sort_order: number;
  /** Criteria for each level, keyed "1".."5". */
  level_criteria?: Record<string, string>;
  created_at?: string;
  updated_at?: string;
}

export interface RiskScoringMatrix {
  id: string;
  name: string;
  is_active: boolean;
  likelihood_levels: LikelihoodLevel[];
  impact_levels: ImpactLevel[];
  calculation_method: 'multiplication' | 'addition' | 'matrix_lookup';
  /** Likelihood sub-factor method. */
  factor_calculation_method?: FactorCalculationMethod;
  /** Impact sub-factor method. */
  impact_factor_method?: FactorCalculationMethod;
  factors?: RiskScoringFactor[];
  /** Inclusive [min, max] score range per band; bands without a range are not used. */
  score_thresholds: Partial<Record<RiskRating, [number, number]>>;
  rating_labels: Partial<Record<RiskRating, string>>;
  matrix_grid?: string[][];
  created_by?: string;
  created_at: string;
  updated_at: string;
}

export interface Risk {
  id: string;
  risk_code: string;
  risk_name: string;
  system_name: string;
  gar_number: string;
  owner_id?: string;
  risk_owner: string;
  category: RiskCategory;
  team_department: string;
  risk_date: string;
  status: RiskStatus;
  description: string;
  identification_source?: string | null;
  reevaluation_date?: string | null;
  additional_details?: string | null;
  created_at: string;
  updated_at: string;
  assessment?: RiskAssessment;
  treatment?: RiskTreatment;
  comments?: RiskComment[];
}

export interface RiskAssessment {
  id: string;
  risk_id: string;
  matrix_id?: string;
  /** Inherent scoring is optional: the register template only carries current scoring. */
  inherent_likelihood: number | null;
  inherent_impact: number | null;
  inherent_score: number | null;
  inherent_rating: RiskRating | null;
  inherent_factors?: Record<string, number>;
  existing_measures?: string;
  current_likelihood: number;
  current_impact: number;
  current_score: number;
  current_rating: RiskRating;
  current_factors?: Record<string, number>;
  assessor_id?: string;
  assessor_name?: string;
  assessment_date: string;
  created_at: string;
  updated_at: string;
}

export interface RiskTreatment {
  id: string;
  risk_id: string;
  treatment_required: boolean;
  treatment_strategy: TreatmentStrategy;
  treatment_plan?: string;
  residual_likelihood?: number;
  residual_impact?: number;
  residual_score?: number;
  residual_rating?: RiskRating;
  risk_response?: string;
  remediation_date?: string;
  follow_up_actions?: string;
  progress_percent: number;
  progress_status?: string | null;
  status: TreatmentStatus;
  created_at: string;
  updated_at: string;
}

export interface RiskComment {
  id: string;
  risk_id: string;
  user_id?: string;
  user_name: string;
  comment_type: 'c_and_g' | 'bu';
  comment_text: string;
  created_at: string;
}

export type RiskAssessmentExerciseStatus = 'planned' | 'in_progress' | 'under_review' | 'completed' | 'cancelled';

/** An assessment exercise conducted in the organisation (Risk Assessments tab). */
export interface RiskAssessmentExercise {
  id: string;
  assessment_code: string;
  title: string;
  /** Free text, e.g. "CCoP Security Risk Assessment"; legacy keys such as 'periodic' still display. */
  assessment_type: string;
  scope?: string | null;
  methodology?: string | null;
  business_unit?: string | null;
  system_name?: string | null;
  business_owner?: string | null;
  lead_assessor: string;
  start_date?: string | null;
  target_end_date?: string | null;
  completed_date?: string | null;
  next_review_date?: string | null;
  status: RiskAssessmentExerciseStatus;
  overall_rating?: RiskRating | null;
  summary?: string | null;
  /** Counts recorded by hand (or imported); kept alongside the counts derived from linked records. */
  scenario_count?: number | null;
  issue_count?: number | null;
  exception_count?: number | null;
  linked_issues?: string | null;
  item_count?: number;
  open_item_count?: number;
  linked_exception_count?: number;
  linked_risk_count?: number;
  created_at: string;
  updated_at: string;
}

/**
 * The risk profile the organisation's template records for every Risk Item and Risk Exception:
 * scenario, inherent and current scoring, treatment, and the review cycle.
 */
export interface RiskProfileFields {
  system_name?: string | null;
  category?: string | null;
  gar_number?: string | null;
  record_year?: number | null;
  inherent_factors?: Record<string, number> | null;
  inherent_likelihood?: number | null;
  inherent_impact?: number | null;
  inherent_score?: number | null;
  inherent_rating?: RiskRating | null;
  current_factors?: Record<string, number> | null;
  current_likelihood?: number | null;
  current_impact?: number | null;
  current_score?: number | null;
  current_rating?: RiskRating | null;
  residual_rating?: RiskRating | null;
  risk_response?: RiskResponse | null;
  progress_status?: string | null;
  remediation_date?: string | null;
  reevaluation_date?: string | null;
  remarks?: string | null;
  last_reviewed_email_date?: string | null;
  last_review_date?: string | null;
  follow_up_actions?: string | null;
  person_in_charge?: string | null;
  cg_remarks?: string | null;
  bu_remarks?: string | null;
}

export const RISK_RESPONSES = ['accept', 'mitigate', 'avoid', 'transfer'] as const;
export type RiskResponse = typeof RISK_RESPONSES[number];

export type RiskItemStatus = 'open' | 'in_progress' | 'closed';

/** An open/closed risk item (Risk Items tab). */
export interface RiskItem extends RiskProfileFields {
  id: string;
  item_code: string;
  title: string;
  /** Risk scenario. */
  description?: string | null;
  assessment_id?: string | null;
  assessment_code?: string | null;
  assessment_title?: string | null;
  risk_id?: string | null;
  risk_code?: string | null;
  risk_name?: string | null;
  source: 'risk_assessment' | 'audit' | 'incident' | 'vulnerability' | 'third_party' | 'self_identified';
  /** Kept in step with current_rating for consumers that predate the template fields. */
  severity: RiskRating;
  owner: string;
  business_unit?: string | null;
  /** Risk treatment plan. */
  action_plan?: string | null;
  existing_measures?: string | null;
  identified_date: string;
  due_date?: string | null;
  status: RiskItemStatus;
  closed_date?: string | null;
  closure_notes?: string | null;
  is_overdue?: boolean;
  created_at: string;
  updated_at: string;
}

/** Risk Exception (stored in risk_deviations; the API and table keep the original name). */
export interface RiskDeviation extends RiskProfileFields {
  id: string;
  deviation_code: string;
  title?: string | null;
  risk_owner?: string | null;
  identification_date?: string | null;
  assessment_id?: string | null;
  assessment_code?: string | null;
  business_unit?: string | null;
  requestor_id?: string;
  requestor_name?: string | null;
  /** Risk scenario. */
  description: string;
  justification?: string | null;
  related_risk_id?: string;
  related_risk_code?: string;
  risk_rating?: RiskRating | null;
  risk_ids?: string[];
  related_risks?: Array<{
    id: string;
    risk_code: string;
    risk_name: string;
    inherent_rating?: RiskRating;
    current_rating?: RiskRating;
    treatment_strategy?: TreatmentStrategy;
    status: RiskStatus;
  }>;
  highest_current_risk_rating?: RiskRating;
  /** Existing measures. */
  compensating_measures?: string | null;
  treatment_plan?: string | null;
  requested_start_date?: string | null;
  expiry_date?: string | null;
  review_status: 'pending_review' | 'under_review' | 'reviewed';
  approval_status: 'pending' | 'approved' | 'rejected';
  approver_id?: string;
  approver_name?: string;
  status: 'active' | 'expired' | 'revoked' | 'pending' | 'closed';
  deviated_requirement?: string;
  review_date?: string;
  closure_reason?: string;
  approval_comments?: string;
  created_at: string;
  updated_at: string;
}

export type ComplianceStatus = 
  | 'compliant'
  | 'partially_compliant'
  | 'non_compliant'
  | 'not_applicable'
  | 'not_assessed';

export type FrameworkSourceType = 'builtin' | 'organisation' | 'imported';
export type FrameworkLifecycleStatus = 'draft' | 'active' | 'superseded' | 'archived';
export type FrameworkApplicabilityStatus = 'applicable' | 'partially_applicable' | 'reference_only' | 'not_applicable';

export interface Framework {
  id: string;
  code: string;
  name: string;
  version: string;
  description?: string;
  category?: string;
  authority_body?: string;
  status: 'not_started' | 'in_assessment' | 'completed';
  source_type: FrameworkSourceType;
  is_verified: boolean;
  lifecycle_status: FrameworkLifecycleStatus;
  applicability_status: FrameworkApplicabilityStatus;
  publication_date?: string;
  effective_date?: string;
  source_url?: string;
  jurisdiction?: string;
  framework_type?: 'regulatory' | 'standard' | 'guidance' | 'control_framework' | 'internal' | 'contractual' | 'other';
  supersedes_framework_id?: string;
  verified_by?: string;
  verified_at?: string;
  created_at: string;
  updated_at: string;
  stats?: {
    total_clauses: number;
    applicable_clauses: number;
    compliant_count: number;
    partially_compliant_count: number;
    non_compliant_count: number;
    not_applicable_count: number;
    not_assessed_count: number;
    compliance_percentage: number;
    open_gaps: number;
  };
}

export interface FrameworkRequirement {
  id: string;
  framework_id: string;
  clause_number: string;
  title: string;
  description: string;
  category?: string;
  subcategory?: string;
  parent_requirement_id?: string;
  section_reference?: string;
  section_title?: string;
  requirement_level?: number;
  requirement_type?: string;
  /** Normative text only; the title, notes, purpose and guidance are stored separately. */
  requirement_statement?: string | null;
  objective?: string | null;
  purpose?: string | null;
  /** Control attributes, e.g. { control_type: ['Preventive'], security_domains: [...] }. */
  attributes?: Record<string, string[]>;
  /** False for headings, objectives, informational and reference records. */
  is_assessable?: boolean;
  source_page?: number;
  source_section?: string;
  source_file_name?: string;
  parser_used?: string;
  parent?: { id: string; clause_number: string; title: string; requirement_type?: string } | null;
  guidance?: Array<{
    id: string;
    source_standard: string;
    guidance_reference: string;
    guidance_type?: 'purpose' | 'implementation_guidance' | 'other_information' | 'note' | string;
    guidance_text: string;
    source_page?: number;
  }>;
  sort_order: number;
  created_at: string;
  updated_at: string;
  assessment?: ComplianceAssessment;
  linked_documents?: RequirementDocumentLink[];
  evidence_list?: Evidence[];
  gaps?: ComplianceGap[];
}

export interface ComplianceAssessment {
  id: string;
  requirement_id: string;
  applicability: 'applicable' | 'not_applicable';
  compliance_status: ComplianceStatus;
  assessor_id?: string;
  assessor_name?: string;
  business_unit?: string;
  assessment_date: string;
  comments?: string;
  created_at: string;
  updated_at: string;
}

export interface ComplianceAssessmentHistory {
  id: string;
  requirement_id: string;
  previous_status?: string;
  new_status: string;
  assessor_name?: string;
  comments?: string;
  evidence_summary?: string;
  updated_by_user_id?: string;
  updated_by_name: string;
  created_at: string;
}

export interface RequirementDocumentLink {
  id: string;
  requirement_id: string;
  document_id: string;
  document_title?: string;
  document_number?: string;
  document_type?: string;
  document_status?: string;
  relevant_section?: string;
  relationship_type: string;
  created_at: string;
}

export interface Evidence {
  id: string;
  requirement_id: string;
  name: string;
  description?: string;
  owner_id?: string;
  owner: string;
  evidence_date: string;
  file_path?: string;
  file_name?: string;
  file_size?: number;
  external_link?: string;
  created_at: string;
  updated_at: string;
}

export interface ComplianceGap {
  id: string;
  requirement_id: string;
  gap_description: string;
  severity: FindingSeverity;
  recommended_remediation: string;
  status: 'open' | 'in_progress' | 'remediated' | 'accepted';
  due_date: string;
  remediation_owner: string;
  closure_date?: string;
  created_at: string;
  updated_at: string;
}

export interface Notification {
  id: string;
  user_id: string;
  title: string;
  message: string;
  module: 'governance' | 'risk' | 'compliance' | 'documents' | 'system';
  item_id?: string;
  item_type?: string;
  severity: 'info' | 'warning' | 'critical';
  is_read: boolean;
  created_at: string;
}

export interface CalendarEvent {
  id: string;
  title: string;
  description?: string;
  date: string; // ISO date string YYYY-MM-DD
  due_date?: string;
  end_date?: string;
  owner?: string;
  module: 'governance' | 'risk' | 'compliance' | 'documents';
  category: string; // e.g. 'audit_start', 'audit_due', 'activity_due', 'risk_remediation', 'exception_expiry', 'risk_item_due', 'risk_assessment_due', 'compliance_gap', 'document_review', 'finding_due'
  status?: string;
  severity?: 'low' | 'medium' | 'high' | 'critical';
  record_id: string;
  link_url: string;
}
