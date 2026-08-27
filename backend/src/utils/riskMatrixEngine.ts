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
  let score = l * i;

  if (method === 'addition') {
    score = l + i;
  }

  // If matrix_grid is present and calculation_method is matrix_lookup
  if (method === 'matrix_lookup' && Array.isArray(matrix?.matrix_grid) && matrix.matrix_grid[l - 1]?.[i - 1]) {
    const gridRating = matrix.matrix_grid[l - 1][i - 1].toLowerCase() as RiskRating;
    return { score, rating: gridRating };
  }

  const thresholds = matrix?.score_thresholds || defaultThresholds;

  let rating: RiskRating = 'low';

  if (thresholds.critical && score >= thresholds.critical[0] && score <= thresholds.critical[1]) {
    rating = 'critical';
  } else if (thresholds.high && score >= thresholds.high[0] && score <= thresholds.high[1]) {
    rating = 'high';
  } else if (thresholds.medium && score >= thresholds.medium[0] && score <= thresholds.medium[1]) {
    rating = 'medium';
  } else {
    rating = 'low';
  }

  return { score, rating };
};
