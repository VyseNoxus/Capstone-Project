import { FactorCalculationMethod, RISK_RATINGS, RiskRating, RiskScoringMatrix } from '../types';

/**
 * Risk scoring, mirroring the organisation's Excel template:
 *   Likelihood = ROUND(AVERAGE(likelihood factors))   (factor_calculation_method)
 *   Impact     = MAX(impact factors)                  (impact_factor_method)
 *   Score      = Likelihood x Impact, then banded by the matrix's score thresholds.
 * The frontend has a copy of this logic for live previews (frontend/src/utils/riskScoring.ts);
 * keep the two in step.
 */

export interface ScoreCalculationResult {
  score: number;
  rating: RiskRating;
}

export const defaultThresholds: Partial<Record<RiskRating, [number, number]>> = {
  low: [1, 4],
  medium: [5, 9],
  high: [10, 19],
  critical: [20, 25],
};

/**
 * Number of levels on each axis of the matrix (3 for a 3x3, 5 for a 5x5). Factor ratings and the
 * resulting likelihood and impact are capped at this level.
 */
export const matrixSize = (matrix?: Partial<RiskScoringMatrix> | null): number => {
  const levels = Array.isArray(matrix?.likelihood_levels) ? matrix!.likelihood_levels!.length : 0;
  return levels >= 2 && levels <= 5 ? levels : 5;
};

/** Highest band whose minimum the score reaches; bands without a range are skipped. */
export const ratingForScore = (
  score: number,
  thresholds: Partial<Record<RiskRating, [number, number]>> | null | undefined = defaultThresholds
): RiskRating => {
  const bands = thresholds && Object.keys(thresholds).length > 0 ? thresholds : defaultThresholds;
  for (const rating of [...RISK_RATINGS].reverse()) {
    const range = bands[rating];
    if (Array.isArray(range) && score >= Number(range[0])) return rating;
  }
  return 'low';
};

export const calculateRiskScoreAndRating = (
  likelihood: number,
  impact: number,
  matrix?: Partial<RiskScoringMatrix> | null
): ScoreCalculationResult => {
  const size = matrixSize(matrix);
  const l = Math.max(1, Math.min(size, Number(likelihood) || 1));
  const i = Math.max(1, Math.min(size, Number(impact) || 1));

  const method = matrix?.calculation_method || 'multiplication';
  const score = Number((method === 'addition' ? l + i : l * i).toFixed(2));

  const roundL = Math.round(l);
  const roundI = Math.round(i);
  const gridRating = method === 'matrix_lookup' ? matrix?.matrix_grid?.[roundL - 1]?.[roundI - 1] : undefined;
  if (gridRating && (RISK_RATINGS as readonly string[]).includes(gridRating.toLowerCase())) {
    return { score, rating: gridRating.toLowerCase() as RiskRating };
  }

  return { score, rating: ratingForScore(score, matrix?.score_thresholds) };
};

export interface FactorDefinition {
  factor_key: string;
  weight?: number;
  is_enabled?: boolean;
}

const factorValue = (factors: Record<string, number>, key: string) =>
  Math.max(1, Math.min(5, Number(factors[key]) || 1));

/** Combines 1-5 factor ratings into a single likelihood or impact value (not rounded). */
export const calculateSubFactorAverage = (
  factors: Record<string, number>,
  factorDefs: FactorDefinition[],
  method: FactorCalculationMethod = 'equal_average'
): number => {
  const activeDefs = factorDefs.filter(f => f.is_enabled !== false);
  if (activeDefs.length === 0) return 1;

  if (method === 'maximum') {
    return Math.max(...activeDefs.map(def => factorValue(factors, def.factor_key)));
  }

  if (method === 'weighted_average') {
    let weightedSum = 0;
    let totalWeight = 0;
    for (const def of activeDefs) {
      const weight = Number(def.weight) || 1.0;
      weightedSum += factorValue(factors, def.factor_key) * weight;
      totalWeight += weight;
    }
    return totalWeight > 0 ? Number((weightedSum / totalWeight).toFixed(2)) : 1;
  }

  const sum = activeDefs.reduce((total, def) => total + factorValue(factors, def.factor_key), 0);
  return Number((sum / activeDefs.length).toFixed(2));
};

/** Excel ROUND: halves round away from zero (all values here are positive). */
const excelRound = (value: number) => Math.round(value + Number.EPSILON);

export interface ScoringDefinitions {
  matrix: Partial<RiskScoringMatrix> | null;
  likelihoodFactors: FactorDefinition[];
  impactFactors: FactorDefinition[];
}

export interface FactorScore {
  likelihood: number;
  impact: number;
  score: number;
  rating: RiskRating;
}

/**
 * Scores a set of factor ratings. Returns null when no factor of either category has a value,
 * i.e. that side (inherent or current) was not assessed.
 */
export const scoreFactors = (
  factors: Record<string, number> | null | undefined,
  definitions: ScoringDefinitions
): FactorScore | null => {
  if (!factors) return null;
  const hasValue = (defs: FactorDefinition[]) =>
    defs.some(def => def.is_enabled !== false && factors[def.factor_key] !== undefined && factors[def.factor_key] !== null);
  if (!hasValue(definitions.likelihoodFactors) && !hasValue(definitions.impactFactors)) return null;

  // A rating above the matrix size (for example a 5 kept from before a switch to 3x3) counts as the top level.
  const size = matrixSize(definitions.matrix);
  const likelihood = Math.min(size, excelRound(calculateSubFactorAverage(
    factors, definitions.likelihoodFactors, definitions.matrix?.factor_calculation_method || 'equal_average'
  )));
  const impact = Math.min(size, excelRound(calculateSubFactorAverage(
    factors, definitions.impactFactors, definitions.matrix?.impact_factor_method || 'maximum'
  )));
  const { score, rating } = calculateRiskScoreAndRating(likelihood, impact, definitions.matrix);
  return { likelihood, impact, score, rating };
};

/** Rejects factor ratings that are not whole numbers from 1 to 5. */
export const invalidFactorMessage = (factors: Record<string, unknown> | null | undefined): string | null => {
  if (!factors) return null;
  for (const [key, value] of Object.entries(factors)) {
    if (value === null || value === undefined || value === '') continue;
    const number = Number(value);
    if (!Number.isInteger(number) || number < 1 || number > 5) {
      return `Factor "${key}" must be a whole number from 1 to 5 (got ${value}).`;
    }
  }
  return null;
};
