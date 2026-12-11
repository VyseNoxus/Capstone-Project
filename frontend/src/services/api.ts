import { FactorCalculationMethod, RiskScoringFactor, RiskScoringMatrix } from '../types';

const API_BASE = '/api';

const getHeaders = (isMultipart = false): HeadersInit => {
  const headers: Record<string, string> = {};
  if (!isMultipart) {
    headers['Content-Type'] = 'application/json';
  }
  const token = localStorage.getItem('grc_token');
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
};

async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const isFormData = options.body instanceof FormData;
  const headers = {
    ...getHeaders(isFormData),
    ...(options.headers || {})
  };

  const response = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers
  });

  if (response.status === 401) {
    // If not already on login, clear token
    if (window.location.pathname !== '/login') {
      localStorage.removeItem('grc_token');
      localStorage.removeItem('grc_user');
      window.dispatchEvent(new Event('grc-unauthorized'));
    }
  }

  if (!response.ok) {
    let errorMessage = `HTTP error! status: ${response.status}`;
    try {
      const errorData = await response.json();
      errorMessage = errorData.message || errorData.error || errorMessage;
    } catch {
      // ignore
    }
    throw new Error(errorMessage);
  }

  if (response.status === 204) return undefined as T;
  return response.json();
}

const buildQueryString = (params?: Record<string, any>): string => {
  if (!params) return '';
  const searchParams = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '' && value !== 'all' && value !== 'undefined' && value !== 'null') {
      searchParams.append(key, String(value));
    }
  });
  const queryString = searchParams.toString();
  return queryString ? `?${queryString}` : '';
};

export interface AuditExcelImportRow {
  rowNumber: number;
  code: string | null;
  title: string;
  /** audit: a row without an issue, which only creates the audit. */
  action: 'create' | 'update' | 'audit' | 'error';
  errors: string[];
  warnings: string[];
}

export interface AuditExcelImportGroup {
  key: string;
  auditName: string;
  auditYear: number | null;
  auditCode: string | null;
  action: 'create' | 'existing';
  warnings: string[];
  rows: AuditExcelImportRow[];
}

export interface AuditExcelImportStage {
  token: string;
  sheetName: string;
  unknownHeaders: string[];
  groups: AuditExcelImportGroup[];
}

export interface AuditExcelImportResult {
  groups: Array<{ key: string; auditCode: string; auditName: string; auditCreated: boolean; created: string[]; updated: string[]; skipped: number }>;
}

export interface ControlExcelImportRow {
  rowNumber: number;
  /** The template's "No" column. */
  no: string | null;
  code: string | null;
  title: string;
  /** duplicate: the same measure as an earlier row, which is imported once. */
  action: 'create' | 'update' | 'duplicate' | 'error';
  duplicateOf?: number;
  errors: string[];
  warnings: string[];
}

export interface ControlExcelImportStage {
  token: string;
  sheetName: string;
  unknownHeaders: string[];
  rows: ControlExcelImportRow[];
}

export interface ControlExcelImportResult {
  created: string[];
  updated: string[];
  mappingsAdded: number;
  skipped: number;
  duplicates: number;
}

export type RiskExcelSheetKey = 'assessments' | 'register' | 'items' | 'exceptions';

export interface RiskExcelImportRow {
  rowNumber: number;
  code: string | null;
  title: string;
  action: 'create' | 'update' | 'error';
  errors: string[];
  warnings: string[];
}

export interface RiskExcelImportStage {
  token: string;
  sheets: Array<{ key: RiskExcelSheetKey; sheetName: string; found: boolean; rows: RiskExcelImportRow[]; unknownHeaders: string[] }>;
}

export interface RiskExcelImportResult {
  sheets: Partial<Record<RiskExcelSheetKey, { created: string[]; updated: string[]; skipped: number }>>;
}

/** API scoring factor (factor_key, category, is_enabled) -> frontend shape (code, factor_type, is_active). */
const toScoringFactor = (factor: any): RiskScoringFactor => ({
  id: factor.id,
  matrix_id: factor.matrix_id,
  factor_type: factor.category === 'impact' ? 'impact' : 'likelihood',
  name: factor.name,
  code: factor.factor_key,
  description: factor.description || undefined,
  weight: Number(factor.weight) || 1,
  sort_order: Number(factor.sort_order) || 0,
  is_active: factor.is_enabled !== false,
  level_criteria: factor.level_criteria || {},
});

const fromScoringFactor = (factor: Partial<RiskScoringFactor>) => ({
  name: factor.name,
  factor_key: factor.code,
  category: factor.factor_type,
  description: factor.description,
  weight: factor.weight,
  is_enabled: factor.is_active,
  sort_order: factor.sort_order,
  level_criteria: factor.level_criteria,
});

export const api = {
  // Generic request passthrough (for components that need custom endpoints)
  request: <T = any>(method: string, endpoint: string, body?: any): Promise<T> => {
    const isForm = body instanceof FormData;
    return request<T>(endpoint, {
      method,
      body: body ? (isForm ? body : JSON.stringify(body)) : undefined
    });
  },

  login: (email: string, password: string) => request<{ token: string; user: any }>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password })
  }),
  getMe: () => request<{ user: any }>('/auth/me'),
  getUsers: () => request<{ users: any[] }>('/auth/users'),

  // Documents
  getDocuments: (params?: { search?: string; type?: string; status?: string; department?: string }) => {
    return request<{ documents: any[]; stats: any }>(`/documents${buildQueryString(params)}`);
  },
  getDocument: (id: string) => request<any>(`/documents/${id}`),
  createDocument: (formData: FormData) => request<any>('/documents', {
    method: 'POST',
    body: formData
  }),
  updateDocument: (id: string, formData: FormData) => request<any>(`/documents/${id}`, {
    method: 'PUT',
    body: formData
  }),
  deleteDocument: (id: string) => request<any>(`/documents/${id}`, { method: 'DELETE' }),
  getNextDocumentNumber: (type: string, department?: string) =>
    request<{ document_number: string }>(`/documents/next-number?type=${encodeURIComponent(type)}${department ? `&department=${encodeURIComponent(department)}` : ''}`),
  analyzePolicyPdf: (formData: FormData) => request<{
    effectiveDate: string | null;
    reviewCycleText: string | null;
    reviewCycleValue: number | null;
    reviewCycleUnit: 'month' | 'year' | null;
    nextReviewDate: string | null;
    effectiveDateDetected: boolean;
    reviewCycleDetected: boolean;
    warning?: string;
  }>('/documents/analyze-policy', { method: 'POST', body: formData }),
  getRepositoryBaseline: (driveId: string, rootItemId: string) =>
    request<{ established: boolean }>(`/documents/repository-baseline?drive_id=${encodeURIComponent(driveId)}&root_item_id=${encodeURIComponent(rootItemId)}`),
  establishRepositoryBaseline: (driveId: string, rootItemId: string) =>
    request<void>('/documents/repository-baseline', { method: 'POST', body: JSON.stringify({ drive_id: driveId, root_item_id: rootItemId }) }),
  reconcileRepositoryItem: (data: {
    driveId: string; itemId: string; title: string; fileName: string; fileSize?: number; fileMimeType?: string;
    webUrl?: string; path?: string; etag?: string; contentEtag?: string; baseline: boolean;
  }) => request<{ changed: boolean; documentId?: string }>('/documents/reconcile-repository-item', { method: 'POST', body: JSON.stringify(data) }),
  markMissingRepositoryItems: (driveId: string, presentItemIds: string[]) =>
    request<{ missingCount: number }>('/documents/mark-missing-repository-items', { method: 'POST', body: JSON.stringify({ drive_id: driveId, present_item_ids: presentItemIds }) }),

  // Governance
  getGovernanceDashboard: () => request<any>('/governance/dashboard-metrics'),
  getAudits: (params?: { search?: string; status?: string; type?: string }) => {
    return request<{ audits: any[] }>(`/governance/audits${buildQueryString(params)}`);
  },
  getAudit: (id: string) => request<any>(`/governance/audits/${id}`),
  createAudit: (data: any) => request<any>('/governance/audits', { method: 'POST', body: JSON.stringify(data) }),
  updateAudit: (id: string, data: any) => request<any>(`/governance/audits/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteAudit: (id: string) => request<any>(`/governance/audits/${id}`, { method: 'DELETE' }),
  stageAuditExcelImport: (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return request<AuditExcelImportStage>('/governance/audits/import/stage', { method: 'POST', body: formData });
  },
  confirmAuditExcelImport: (token: string, groupKeys: string[]) =>
    request<AuditExcelImportResult>('/governance/audits/import/confirm', { method: 'POST', body: JSON.stringify({ token, groupKeys }) }),
  getAuditExcelExportUrl: () => `${API_BASE}/governance/audits/export`,
  getAuditExcelImportTemplateUrl: () => `${API_BASE}/governance/audits/import-template`,
  createFinding: (auditId: string, data: any) => request<any>(`/governance/audits/${auditId}/findings`, { method: 'POST', body: JSON.stringify(data) }),
  updateFinding: (findingId: string, data: any) => request<any>(`/governance/findings/${findingId}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteFinding: (findingId: string) => request<any>(`/governance/findings/${findingId}`, { method: 'DELETE' }),
  
  getActivities: (params?: { search?: string; status?: string; type?: string }) => {
    return request<{ activities: any[] }>(`/governance/activities${buildQueryString(params)}`);
  },
  getActivityLinkableRecords: (entityType: string, search?: string) =>
    request<{ records: Array<{ id: string; code: string; label: string }> }>(`/governance/activities/linkable-records${buildQueryString({ entity_type: entityType, search })}`),
  createActivity: (data: any) => request<any>('/governance/activities', { method: 'POST', body: JSON.stringify(data) }),
  updateActivity: (id: string, data: any) => request<any>(`/governance/activities/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteActivity: (id: string) => request<any>(`/governance/activities/${id}`, { method: 'DELETE' }),

  getDocumentGovernance: (params?: { type?: string; status?: string; framework_id?: string; search?: string }) =>
    request<{ documents: any[] }>(`/governance/document-governance${buildQueryString(params)}`),
  getDocumentGovernanceDetail: (documentId: string) => request<any>(`/governance/document-governance/${documentId}`),
  updateDocumentGovernance: (documentId: string, governance_status: string, comments?: string) =>
    request<any>(`/governance/document-governance/${documentId}`, { method: 'PUT', body: JSON.stringify({ governance_status, comments }) }),
  addDocumentGovernanceMapping: (documentId: string, data: { requirement_id: string; relevant_section?: string; reason?: string; mapping_source?: 'manual' | 'ai_suggested'; confidence?: number }) =>
    request<any>(`/governance/document-governance/${documentId}/mappings`, { method: 'POST', body: JSON.stringify(data) }),
  updateDocumentGovernanceMapping: (mappingId: string, status: 'approved' | 'rejected') =>
    request<any>(`/governance/document-governance/mappings/${mappingId}`, { method: 'PUT', body: JSON.stringify({ status }) }),
  deleteDocumentGovernanceMapping: (mappingId: string) => request<void>(`/governance/document-governance/mappings/${mappingId}`, { method: 'DELETE' }),

  getPolicyDrafts: () => request<{ drafts: any[]; policies: any[] }>('/governance/policy-drafts'),
  getPolicy: (id: string) => request<any>(`/governance/policy-drafts/${id}`),
  createPolicyDraft: (data: any) => {
    const isForm = data instanceof FormData;
    return request<any>('/governance/policy-drafts', {
      method: 'POST',
      body: isForm ? data : JSON.stringify(data)
    });
  },
  createPolicy: (data: any) => {
    const isForm = data instanceof FormData;
    return request<any>('/governance/policy-drafts', {
      method: 'POST',
      body: isForm ? data : JSON.stringify(data)
    });
  },
  updatePolicy: (id: string, data: any) => request<any>(`/governance/policy-drafts/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deletePolicyDraft: (id: string) => request<any>(`/governance/policy-drafts/${id}`, { method: 'DELETE' }),
  submitPolicyForReview: (id: string) => request<any>(`/governance/policy-drafts/${id}/submit`, { method: 'POST' }),
  requestPolicyChanges: (id: string, comments: string) => request<any>(`/governance/policy-drafts/${id}/request-changes`, {
    method: 'POST',
    body: JSON.stringify({ comments })
  }),
  approvePolicy: (id: string, comments?: string) => request<any>(`/governance/policy-drafts/${id}/approve`, {
    method: 'POST',
    body: JSON.stringify({ comments })
  }),
  rejectPolicy: (id: string, comments?: string) => request<any>(`/governance/policy-drafts/${id}/reject`, {
    method: 'POST',
    body: JSON.stringify({ comments })
  }),
  startNewPolicyRevision: (id: string, change_summary?: string) => request<any>(`/governance/policy-drafts/${id}/revision`, {
    method: 'POST',
    body: JSON.stringify({ change_summary })
  }),
  publishPolicyDraft: (id: string, document_number: string) => request<any>(`/governance/policy-drafts/${id}/publish`, {
    method: 'POST',
    body: JSON.stringify({ document_number })
  }),
  addPolicyMapping: (id: string, requirement_id: string, is_ai_suggested = false, notes?: string) => request<any>(`/governance/policy-drafts/${id}/mappings`, {
    method: 'POST',
    body: JSON.stringify({ requirement_id, is_ai_suggested, notes })
  }),
  updatePolicyMapping: (mappingId: string, status: 'approved' | 'rejected') => request<any>(`/governance/policy-drafts/mappings/${mappingId}`, {
    method: 'PUT',
    body: JSON.stringify({ status })
  }),
  deletePolicyMapping: (mappingId: string) => request<any>(`/governance/policy-drafts/mappings/${mappingId}`, {
    method: 'DELETE'
  }),
  aiRewriteText: (text: string, instruction?: string) => request<{ result: string }>('/governance/policy-drafts/ai/rewrite', {
    method: 'POST',
    body: JSON.stringify({ text, instruction })
  }),
  aiSuggestMissingSections: (title: string, content: string) => request<{ suggestions: any[] }>('/governance/policy-drafts/ai/suggest-missing', {
    method: 'POST',
    body: JSON.stringify({ title, content })
  }),
  aiSuggestMappings: (title: string, content: string) => request<{ suggestions: any[] }>('/governance/policy-drafts/ai/suggest-mappings', {
    method: 'POST',
    body: JSON.stringify({ title, content })
  }),
  aiSummarizeDiff: (old_content: string, new_content: string) => request<{ summary: string }>('/governance/policy-drafts/ai/summarize-diff', {
    method: 'POST',
    body: JSON.stringify({ old_content, new_content })
  }),

  // Risk
  getRiskDashboard: () => request<any>('/risk/dashboard-metrics'),
  getRisks: (params?: { search?: string; owner?: string; category?: string; status?: string; rating?: string; year?: string }) => {
    return request<{ risks: any[] }>(`/risk/registers${buildQueryString(params)}`);
  },
  getRisk: (id: string) => request<any>(`/risk/registers/${id}`),
  createRisk: (data: any) => request<any>('/risk/registers', { method: 'POST', body: JSON.stringify(data) }),
  updateRisk: (id: string, data: any) => request<any>(`/risk/registers/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteRisk: (id: string) => request<any>(`/risk/registers/${id}`, { method: 'DELETE' }),
  updateRiskAssessment: (riskId: string, data: any) => request<any>(`/risk/registers/${riskId}/assessment`, { method: 'PUT', body: JSON.stringify(data) }),
  updateRiskTreatment: (riskId: string, data: any) => request<any>(`/risk/registers/${riskId}/treatment`, { method: 'PUT', body: JSON.stringify(data) }),
  addRiskRemark: (riskId: string, comment_type: 'c_and_g' | 'bu', comment_text: string) => request<any>(`/risk/registers/${riskId}/remarks`, {
    method: 'POST',
    body: JSON.stringify({ comment_type, comment_text })
  }),

  getScoringMatrices: () => request<{ matrices: any[] }>('/risk/matrices'),
  getActiveMatrix: async (): Promise<RiskScoringMatrix> => {
    const matrix = await request<any>('/risk/matrices/active');
    return { ...matrix, factors: (matrix.factors || []).map(toScoringFactor) };
  },
  saveScoringMatrix: (data: Partial<RiskScoringMatrix>) => request<any>('/risk/matrices', { method: 'POST', body: JSON.stringify(data) }),
  listFactors: async (matrixId?: string): Promise<{ factors: RiskScoringFactor[] }> => {
    const res = await request<{ factors: any[] }>(`/risk/matrices/factors${matrixId ? `?matrix_id=${matrixId}` : ''}`);
    return { factors: (res.factors || []).map(toScoringFactor) };
  },
  createFactor: (matrixId: string, factor: Partial<RiskScoringFactor>) =>
    request<any>(`/risk/matrices/${matrixId}/factors`, { method: 'POST', body: JSON.stringify(fromScoringFactor(factor)) }),
  updateFactor: (id: string, factor: Partial<RiskScoringFactor>) =>
    request<any>(`/risk/factors/${id}`, { method: 'PUT', body: JSON.stringify(fromScoringFactor(factor)) }),
  deleteFactor: (id: string) => request<any>(`/risk/factors/${id}`, { method: 'DELETE' }),
  updateCalculationMethod: (matrixId: string, methods: { factor_calculation_method?: FactorCalculationMethod; impact_factor_method?: FactorCalculationMethod }) =>
    request<any>(`/risk/matrices/${matrixId}/calculation-method`, { method: 'PUT', body: JSON.stringify(methods) }),

  // Risk workbook (Enterprise Risk Register, Risk Assessment, Risk Items and Risk Exceptions sheets)
  getRiskExcelExportUrl: () => `${API_BASE}/risk/excel/export`,
  getRiskExcelTemplateUrl: () => `${API_BASE}/risk/excel/template`,
  stageRiskExcelImport: (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return request<RiskExcelImportStage>('/risk/excel/import/stage', { method: 'POST', body: formData });
  },
  confirmRiskExcelImport: (token: string, sheets: RiskExcelSheetKey[]) =>
    request<RiskExcelImportResult>('/risk/excel/import/confirm', { method: 'POST', body: JSON.stringify({ token, sheets }) }),

  // Risk Assessments (assessment exercises)
  getRiskAssessmentExercises: (params?: { status?: string; search?: string }) =>
    request<{ assessments: any[] }>(`/risk/assessment-exercises${buildQueryString(params)}`),
  getRiskAssessmentExercise: (id: string) => request<any>(`/risk/assessment-exercises/${id}`),
  createRiskAssessmentExercise: (data: any) => request<any>('/risk/assessment-exercises', { method: 'POST', body: JSON.stringify(data) }),
  updateRiskAssessmentExercise: (id: string, data: any) => request<any>(`/risk/assessment-exercises/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteRiskAssessmentExercise: (id: string) => request<any>(`/risk/assessment-exercises/${id}`, { method: 'DELETE' }),

  // Risk Items
  getRiskItems: (params?: { status?: string; assessment_id?: string; severity?: string; search?: string }) =>
    request<{ items: any[] }>(`/risk/items${buildQueryString(params)}`),
  createRiskItem: (data: any) => request<any>('/risk/items', { method: 'POST', body: JSON.stringify(data) }),
  updateRiskItem: (id: string, data: any) => request<any>(`/risk/items/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteRiskItem: (id: string) => request<any>(`/risk/items/${id}`, { method: 'DELETE' }),

  // Risk Exceptions (API path keeps the original 'deviations' name)
  getDeviations: (params?: { search?: string; status?: string; business_unit?: string }) => {
    return request<{ deviations: any[] }>(`/risk/deviations${buildQueryString(params)}`);
  },
  createDeviation: (data: any) => request<any>('/risk/deviations', { method: 'POST', body: JSON.stringify(data) }),
  updateDeviation: (id: string, data: any) => request<any>(`/risk/deviations/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteDeviation: (id: string) => request<any>(`/risk/deviations/${id}`, { method: 'DELETE' }),

  // Compliance
  getComplianceDashboard: () => request<any>('/compliance/dashboard-metrics'),
  getFrameworks: () => request<{ frameworks: any[] }>('/compliance/frameworks'),
  getFramework: (id: string) => request<any>(`/compliance/frameworks/${id}`),
  getFrameworkHierarchy: (id: string) => request<any>(`/compliance/frameworks/${id}/hierarchy`),
  searchFrameworks: (query: string) => request<{ results: any[] }>(`/compliance/frameworks/search?q=${encodeURIComponent(query)}`),
  createFramework: (data: any) => request<any>('/compliance/frameworks', { method: 'POST', body: JSON.stringify(data) }),
  updateFramework: (id: string, data: any) => request<any>(`/compliance/frameworks/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  verifyFramework: (id: string) => request<any>(`/compliance/frameworks/${id}/verify`, { method: 'POST' }),
  updateFrameworkLifecycle: (id: string, data: { lifecycle_status: string; supersedes_framework_id?: string }) => request<any>(`/compliance/frameworks/${id}/lifecycle`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteFramework: (id: string) => request<any>(`/compliance/frameworks/${id}`, { method: 'DELETE' }),
  extractFrameworkFile: (formData: FormData) => request<{ clauses: any[]; total_clauses: number; file_type: string }>('/compliance/frameworks/extract-file', {
    method: 'POST',
    body: formData
  }),

  getRequirement: (id: string) => request<any>(`/compliance/requirements/${id}`),
  updateComplianceAssessment: (id: string, data: any) => request<any>(`/compliance/requirements/${id}/assessment`, { method: 'PUT', body: JSON.stringify(data) }),
  linkRequirementDocument: (reqId: string, data: { document_id: string; relevant_section?: string; relationship_type?: string }) => request<any>(`/compliance/requirements/${reqId}/documents`, {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  unlinkRequirementDocument: (reqId: string, docId: string) => request<any>(`/compliance/requirements/${reqId}/documents/${docId}`, { method: 'DELETE' }),

  addEvidence: (reqId: string, formData: FormData) => request<any>(`/compliance/requirements/${reqId}/evidence`, {
    method: 'POST',
    body: formData
  }),
  deleteEvidence: (id: string) => request<any>(`/compliance/evidence/${id}`, { method: 'DELETE' }),
  // Returns a URL string to use in a fetch/download call (auth header must be added by caller)
  getEvidenceDownloadUrl: (evidenceId: string) => `/api/compliance/evidence/${evidenceId}/download`,
  getFindingEvidenceDownloadUrl: (findingId: string) => `/api/governance/findings/${findingId}/evidence/download`,

  addGap: (reqId: string, data: any) => request<any>(`/compliance/requirements/${reqId}/gaps`, { method: 'POST', body: JSON.stringify(data) }),
  updateGap: (gapId: string, data: any) => request<any>(`/compliance/gaps/${gapId}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteGap: (gapId: string) => request<any>(`/compliance/gaps/${gapId}`, { method: 'DELETE' }),

  // Common controls, reusable evidence, and work management
  // Executive Overview: read-only summary of all four modules
  getExecutiveOverview: () => request<any>('/executive/overview'),
  // Organisation settings (admin and GRC users can change them)
  getSettings: () => request<{ settings: Array<{ key: string; label: string; value: unknown; default: unknown; updated_at: string | null; updated_by: string | null }> }>('/settings'),
  // Email notifications (administrators only)
  getEmailOverview: () => request<any>('/email/overview'),
  saveEmailSettings: (settings: unknown) => request<any>('/email/settings', { method: 'PUT', body: JSON.stringify({ settings }) }),
  sendTestEmail: (to?: string) => request<any>('/email/test', { method: 'POST', body: JSON.stringify({ to }) }),
  previewEmailDigest: () => request<any>('/email/digest/preview'),
  runEmailDigest: () => request<any>('/email/digest/run', { method: 'POST', body: JSON.stringify({}) }),
  getEmailOutbox: (params?: { limit?: number; status?: string }) => request<any>(`/email/outbox${buildQueryString(params)}`),
  getOutboxEmail: (id: string) => request<any>(`/email/outbox/${id}`),
  retryOutboxEmail: (id: string) => request<any>(`/email/outbox/${id}/retry`, { method: 'POST', body: JSON.stringify({}) }),
  updateSetting: (key: string, value: unknown) => request<{ key: string; value: unknown }>(`/settings/${key}`, { method: 'PUT', body: JSON.stringify({ value }) }),

  getControls: (params?: any) => request<any>(`/controls${buildQueryString(params)}`),
  getControl: (id: string) => request<any>(`/controls/${id}`),
  stageControlExcelImport: (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return request<ControlExcelImportStage>('/controls/excel/import/stage', { method: 'POST', body: formData });
  },
  confirmControlExcelImport: (token: string) =>
    request<ControlExcelImportResult>('/controls/excel/import/confirm', { method: 'POST', body: JSON.stringify({ token }) }),
  getControlExcelExportUrl: () => `${API_BASE}/controls/excel/export`,
  getControlExcelTemplateUrl: () => `${API_BASE}/controls/excel/template`,
  getFrameworkTemplateUrl: () => `${API_BASE}/compliance/frameworks/import-template`,
  createControl: (data: any) => request<any>('/controls', { method: 'POST', body: JSON.stringify(data) }),
  updateControl: (id: string, data: any) => request<any>(`/controls/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteControl: (id: string) => request<any>(`/controls/${id}`, { method: 'DELETE' }),
  addControlRequirement: (id: string, data: any) => request<any>(`/controls/${id}/requirements`, { method: 'POST', body: JSON.stringify(data) }),
  /** Replace a control's clause mappings (any frameworks) with exactly these clause IDs. */
  setControlRequirements: (id: string, requirementIds: string[]) =>
    request<any>(`/controls/${id}/requirements`, { method: 'PUT', body: JSON.stringify({ requirement_ids: requirementIds }) }),
  /** Assessable clauses of every framework, for clause pickers. */
  getRequirementOptions: () => request<{ frameworks: any[]; requirements: any[] }>('/compliance/requirements/options'),
  addControlRisk: (id: string, data: any) => request<any>(`/controls/${id}/risks`, { method: 'POST', body: JSON.stringify(data) }),
  linkControlEvidence: (id: string, data: any) => request<any>(`/controls/${id}/evidence`, { method: 'POST', body: JSON.stringify(data) }),
  createControlTest: (id: string, data: any) => request<any>(`/controls/${id}/tests`, { method: 'POST', body: JSON.stringify(data) }),
  getEvidenceRegister: (params?: any) => request<any>(`/evidence${buildQueryString(params)}`),
  createReusableEvidence: (data: any) => request<any>('/evidence', { method: 'POST', body: JSON.stringify(data) }),
  updateReusableEvidence: (id: string, data: any) => request<any>(`/evidence/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  // Recurring evidence: one requirement, one period per year/quarter/...
  getEvidenceItem: (id: string) => request<any>(`/evidence/${id}`),
  openEvidencePeriod: (id: string, data: any) => request<any>(`/evidence/${id}/periods`, { method: 'POST', body: JSON.stringify(data) }),
  updateEvidencePeriod: (id: string, periodId: string, data: any) =>
    request<any>(`/evidence/${id}/periods/${periodId}`, { method: 'PUT', body: JSON.stringify(data) }),
  submitEvidencePeriod: (id: string, periodId: string, formData: FormData) =>
    request<any>(`/evidence/${id}/periods/${periodId}/submit`, { method: 'POST', body: formData }),
  reopenEvidencePeriod: (id: string, periodId: string) => request<any>(`/evidence/${id}/periods/${periodId}/reopen`, { method: 'POST' }),
  getEvidencePeriodDownloadUrl: (id: string, periodId: string) => `${API_BASE}/evidence/${id}/periods/${periodId}/download`,

  // Shared
  getCalendarEvents: (params?: { start?: string; end?: string; module?: string }) => {
    return request<{ events: any[] }>(`/calendar/events${buildQueryString(params)}`);
  },
  getNotifications: () => request<any>('/notifications'),
  getAuditTrailFacets: () => request<{ modules: string[]; actions: string[]; users: string[] }>('/audit-trail/facets'),
  getAuditTrail: (params?: any) => {
    return request<{ logs: any[]; total: number }>(`/audit-trail${buildQueryString(params)}`);
  },

  // AI Assistant
  aiDraftPolicy: (data: { title?: string; policy_type: string; category: string; context_prompt?: string; target_audience?: string }) => request<any>('/ai/draft-policy', {
    method: 'POST',
    body: JSON.stringify(data)
  })
};

// ─── Auth helpers exported for components ────────────────────────────────────
export const getAuthHeaders = () => ({
  Authorization: `Bearer ${localStorage.getItem('grc_token') || ''}`
});

export const downloadAuthenticatedFile = async (url: string, fallbackFilename = 'download') => {
  const response = await fetch(url, { headers: getAuthHeaders() });
  if (!response.ok) {
    let message = `Download failed (${response.status})`;
    try {
      const data = await response.json();
      message = data.message || data.error || message;
    } catch {
      // The response may be a non-JSON gateway error.
    }
    throw new Error(message);
  }
  const blob = await response.blob();
  const disposition = response.headers.get('Content-Disposition') || '';
  const filenameMatch = disposition.match(/filename="?([^";]+)"?/i);
  const filename = filenameMatch?.[1] || fallbackFilename;
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);
};
