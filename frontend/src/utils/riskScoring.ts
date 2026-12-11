import { FactorCalculationMethod, RISK_RATINGS, RiskRating, RiskScoringFactor, RiskScoringMatrix } from '../types';

/**
 * Live risk scoring for forms. Mirrors backend/src/utils/riskMatrixEngine.ts, which is the
 * authority: the server always recalculates scores when a record is saved.
 *   Likelihood = ROUND(AVERAGE(likelihood factors))   (factor_calculation_method)
 *   Impact     = MAX(impact factors)                  (impact_factor_method)
 *   Score      = Likelihood x Impact, banded by the matrix's score thresholds.
 */

export const DEFAULT_THRESHOLDS: Partial<Record<RiskRating, [number, number]>> = {
  low: [1, 4],
  medium: [5, 9],
  medium_high: [10, 14],
  high: [15, 19],
  critical: [20, 25],
};

export const DEFAULT_RATING_LABELS: Record<RiskRating, string> = {
  low: 'Low',
  medium: 'Medium',
  medium_high: 'Medium High',
  high: 'High',
  critical: 'Critical',
};

/** Fallback factors when the API has none (matches the organisation's template). */
export const DEFAULT_FACTORS: RiskScoringFactor[] = [
  { id: 'f-1', matrix_id: 'default', factor_type: 'likelihood', name: 'Discoverability', code: 'discoverability', weight: 1, sort_order: 1, is_active: true },
  { id: 'f-2', matrix_id: 'default', factor_type: 'likelihood', name: 'Exploitability', code: 'exploitability', weight: 1, sort_order: 2, is_active: true },
  { id: 'f-3', matrix_id: 'default', factor_type: 'likelihood', name: 'Reproducibility', code: 'reproducibility', weight: 1, sort_order: 3, is_active: true },
  { id: 'f-4', matrix_id: 'default', factor_type: 'impact', name: 'Confidentiality', code: 'confidentiality', weight: 1, sort_order: 1, is_active: true },
  { id: 'f-5', matrix_id: 'default', factor_type: 'impact', name: 'Integrity', code: 'integrity', weight: 1, sort_order: 2, is_active: true },
  { id: 'f-6', matrix_id: 'default', factor_type: 'impact', name: 'Availability', code: 'availability', weight: 1, sort_order: 3, is_active: true },
];

export const METHOD_LABELS: Record<FactorCalculationMethod, string> = {
  equal_average: 'Average (rounded)',
  weighted_average: 'Weighted average (rounded)',
  maximum: 'Highest factor',
};

/** Active factors of one category, in display order. */
export const factorsOf = (factors: RiskScoringFactor[], type: 'likelihood' | 'impact') => {
  const list = (factors.length > 0 ? factors : DEFAULT_FACTORS).filter(f => f.factor_type === type && f.is_active !== false);
  return [...list].sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
};

/** Levels on each axis (3 for a 3x3 matrix, 5 for a 5x5). Mirrors matrixSize in the backend engine. */
export const matrixSize = (matrix?: Pick<RiskScoringMatrix, 'likelihood_levels'> | null): number => {
  const levels = Array.isArray(matrix?.likelihood_levels) ? matrix!.likelihood_levels.length : 0;
  return levels >= 2 && levels <= 5 ? levels : 5;
};

/** Highest score the matrix can produce: 9 on a 3x3 (L x I), 6 on a 3x3 (L + I). */
export const maxMatrixScore = (matrix?: Pick<RiskScoringMatrix, 'likelihood_levels' | 'calculation_method'> | null): number => {
  const size = matrixSize(matrix);
  return matrix?.calculation_method === 'addition' ? size * 2 : size * size;
};

export const ratingLabel = (rating: string | null | undefined, matrix?: Pick<RiskScoringMatrix, 'rating_labels'> | null): string => {
  if (!rating) return '-';
  return matrix?.rating_labels?.[rating as RiskRating] || DEFAULT_RATING_LABELS[rating as RiskRating] || rating;
};

/** Bands the matrix uses, lowest first. */
export const activeRatings = (matrix?: Pick<RiskScoringMatrix, 'score_thresholds'> | null): RiskRating[] => {
  const thresholds = matrix?.score_thresholds && Object.keys(matrix.score_thresholds).length > 0 ? matrix.score_thresholds : DEFAULT_THRESHOLDS;
  return RISK_RATINGS.filter(rating => Array.isArray(thresholds[rating]));
};

export const ratingForScore = (score: number, matrix?: Pick<RiskScoringMatrix, 'score_thresholds'> | null): RiskRating => {
  const thresholds = matrix?.score_thresholds && Object.keys(matrix.score_thresholds).length > 0 ? matrix.score_thresholds : DEFAULT_THRESHOLDS;
  for (const rating of [...RISK_RATINGS].reverse()) {
    const range = thresholds[rating];
    if (Array.isArray(range) && score >= Number(range[0])) return rating;
  }
  return 'low';
};

export const levelLabel = (
  value: number | null | undefined,
  levels?: Array<{ level: number; label: string }> | null
): string => {
  if (value === null || value === undefined) return '-';
  return levels?.find(level => level.level === Math.round(Number(value)))?.label || String(value);
};

const combine = (values: Array<{ value: number; weight: number }>, method: FactorCalculationMethod): number => {
  if (values.length === 0) return 1;
  if (method === 'maximum') return Math.max(...values.map(v => v.value));
  if (method === 'weighted_average') {
    const total = values.reduce((sum, v) => sum + v.weight, 0);
    return total > 0 ? values.reduce((sum, v) => sum + v.value * v.weight, 0) / total : 1;
  }
  return values.reduce((sum, v) => sum + v.value, 0) / values.length;
};

export interface FactorScore {
  likelihood: number;
  impact: number;
  score: number;
  rating: RiskRating;
}

/** Scores factor ratings; null when no factor was rated. Unrated factors count as 1, as on the server. */
export const scoreFactors = (
  ratings: Record<string, number> | null | undefined,
  factors: RiskScoringFactor[],
  matrix?: RiskScoringMatrix | null
): FactorScore | null => {
  if (!ratings) return null;
  const likelihoodFactors = factorsOf(factors, 'likelihood');
  const impactFactors = factorsOf(factors, 'impact');
  const rated = [...likelihoodFactors, ...impactFactors].some(f => ratings[f.code] !== undefined && ratings[f.code] !== null);
  if (!rated) return null;
  const values = (defs: RiskScoringFactor[]) =>
    defs.map(f => ({ value: Math.max(1, Math.min(5, Number(ratings[f.code]) || 1)), weight: Number(f.weight) || 1 }));
  const size = matrixSize(matrix);
  const likelihood = Math.min(size, Math.round(combine(values(likelihoodFactors), matrix?.factor_calculation_method || 'equal_average') + Number.EPSILON));
  const impact = Math.min(size, Math.round(combine(values(impactFactors), matrix?.impact_factor_method || 'maximum') + Number.EPSILON));
  const score = matrix?.calculation_method === 'addition' ? likelihood + impact : likelihood * impact;
  return { likelihood, impact, score, rating: ratingForScore(score, matrix) };
};
