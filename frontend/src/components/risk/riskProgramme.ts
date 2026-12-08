import { RiskAssessmentExercise, RiskAssessmentType, RiskItem, RiskItemSource, UserRole } from '../../types';
import { apiDateKey, toLocalDateKey } from '../../utils/dateKey';

/** Shared labels, styles and helpers for the Risk Assessments and Risk Items tabs. */

export const ASSESSMENT_TYPE_LABELS: Record<RiskAssessmentType, string> = {
  periodic: 'Periodic / Annual',
  project: 'Project / New System',
  third_party: 'Third-Party / Vendor',
  change: 'Change-Driven',
  regulatory: 'Regulatory',
  ad_hoc: 'Ad Hoc',
};

export const ITEM_SOURCE_LABELS: Record<RiskItemSource, string> = {
  risk_assessment: 'Risk Assessment',
  audit: 'Audit',
  incident: 'Incident',
  vulnerability: 'Vulnerability',
  third_party: 'Third Party',
  self_identified: 'Self-Identified',
};

export const ONGOING_ASSESSMENT_STATUSES = ['planned', 'in_progress', 'under_review'];

export const fieldClass = 'w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white';
export const labelClass = 'block font-semibold text-grc-300 uppercase mb-1';
export const primaryButtonClass = 'px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-md shadow-brand-600/25 transition-all disabled:opacity-60';

export const canManageAssessments = (role?: UserRole) => role === 'admin' || role === 'grc_user';
export const canEditItems = (role?: UserRole) => role === 'admin' || role === 'grc_user' || role === 'bu_user';
export const canDeleteRecords = (role?: UserRole) => role === 'admin' || role === 'grc_user';

export const todayKey = () => toLocalDateKey(new Date());
/** API date -> value for <input type="date">. */
export const dateValue = (value?: string | null) => apiDateKey(value);
export const formatDate = (value?: string | null) => {
  const key = apiDateKey(value);
  if (!key) return '-';
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString();
};

export const isAssessmentOverdue = (assessment: RiskAssessmentExercise) =>
  ONGOING_ASSESSMENT_STATUSES.includes(assessment.status) &&
  Boolean(assessment.target_end_date) &&
  dateValue(assessment.target_end_date) < todayKey();

export const isItemOpen = (item: RiskItem) => item.status !== 'closed';
