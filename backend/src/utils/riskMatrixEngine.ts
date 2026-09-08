import { RiskRating, RiskScoringMatrix } from '../types';

export interface ScoreCalculationResult {
  score: number;
  rating: RiskRating;
}

export const defaultThresholds = {
  low: [1, 4] as [number, number],
  medium: [5, 9] as [number, number],
  high: [10, 19] as [number, number],
  critical: [20, 25] as [number, number],
};

export const calculateRiskScoreAndRating = (
  likelihood: number,
  impact: number,
  matrix?: Partial<RiskScoringMatrix> | null
): ScoreCalculationResult => {
  const l = Math.max(1, Math.min(5, Number(likelihood) || 1));
  const i = Math.max(1, Math.min(5, Number(impact) || 1));

  const method = matrix?.calculation_method || 'multiplication';
  let score = Number((l * i).toFixed(2));

  if (method === 'addition') {
    score = Number((l + i).toFixed(2));
  }

  // If matrix_grid is present and calculation_method is matrix_lookup
  const roundL = Math.round(l);
  const roundI = Math.round(i);
  if (method === 'matrix_lookup' && Array.isArray(matrix?.matrix_grid) && matrix.matrix_grid[roundL - 1]?.[roundI - 1]) {
    const gridRating = matrix.matrix_grid[roundL - 1][roundI - 1].toLowerCase() as RiskRating;
    return { score, rating: gridRating };
  }

  const thresholds = matrix?.score_thresholds || defaultThresholds;

  let rating: RiskRating = 'low';

  const critMin = thresholds.critical ? thresholds.critical[0] : 20;
  const highMin = thresholds.high ? thresholds.high[0] : 10;
  const medMin = thresholds.medium ? thresholds.medium[0] : 5;

  if (score >= critMin) {
    rating = 'critical';
  } else if (score >= highMin) {
    rating = 'high';
  } else if (score >= medMin) {
    rating = 'medium';
  } else {
    rating = 'low';
  }

  return { score, rating };
};

export interface FactorDefinition {
  factor_key: string;
  weight?: number;
  is_enabled?: boolean;
}

export const calculateSubFactorAverage = (
  factors: Record<string, number>,
  factorDefs: FactorDefinition[],
  method: 'equal_average' | 'weighted_average' = 'equal_average'
): number => {
  const activeDefs = factorDefs.filter(f => f.is_enabled !== false);
  if (activeDefs.length === 0) return 1;

  if (method === 'weighted_average') {
    let weightedSum = 0;
    let totalWeight = 0;
    for (const def of activeDefs) {
      const val = Math.max(1, Math.min(5, Number(factors[def.factor_key]) || 1));
      const weight = Number(def.weight) || 1.0;
      weightedSum += val * weight;
      totalWeight += weight;
    }
    return totalWeight > 0 ? Number((weightedSum / totalWeight).toFixed(2)) : 1;
  }

  // Equal average
  let sum = 0;
  let count = 0;
  for (const def of activeDefs) {
    const val = Math.max(1, Math.min(5, Number(factors[def.factor_key]) || 1));
    sum += val;
    count++;
  }
  return count > 0 ? Number((sum / count).toFixed(2)) : 1;
};

