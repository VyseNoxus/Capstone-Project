import { calculateRiskScoreAndRating } from '../src/utils/riskMatrixEngine';
import { RiskScoringMatrix } from '../src/types';

describe('Risk Scoring Matrix Engine', () => {
  const customMatrix: Partial<RiskScoringMatrix> = {
    calculation_method: 'multiplication',
    score_thresholds: {
      low: [1, 4],
      medium: [5, 9],
      high: [10, 19],
      critical: [20, 25]
    }
  };

  test('should calculate Low risk for 1 x 2 = 2', () => {
    const result = calculateRiskScoreAndRating(1, 2, customMatrix);
    expect(result.score).toBe(2);
    expect(result.rating).toBe('low');
  });

  test('should calculate Medium risk for 2 x 3 = 6', () => {
    const result = calculateRiskScoreAndRating(2, 3, customMatrix);
    expect(result.score).toBe(6);
    expect(result.rating).toBe('medium');
  });

  test('should calculate High risk for 3 x 4 = 12', () => {
    const result = calculateRiskScoreAndRating(3, 4, customMatrix);
    expect(result.score).toBe(12);
    expect(result.rating).toBe('high');
  });

  test('should calculate Critical risk for 4 x 5 = 20', () => {
    const result = calculateRiskScoreAndRating(4, 5, customMatrix);
    expect(result.score).toBe(20);
    expect(result.rating).toBe('critical');
  });

  test('should calculate Critical risk for 5 x 5 = 25', () => {
    const result = calculateRiskScoreAndRating(5, 5, customMatrix);
    expect(result.score).toBe(25);
    expect(result.rating).toBe('critical');
  });

  test('should clamp out-of-range inputs to 1..5', () => {
    const result = calculateRiskScoreAndRating(10, 0, customMatrix);
    // likelihood clamped to 5, impact clamped to 1 => 5 * 1 = 5 (medium)
    expect(result.score).toBe(5);
    expect(result.rating).toBe('medium');
  });

  test('should support custom addition calculation method', () => {
    const additionMatrix: Partial<RiskScoringMatrix> = {
      calculation_method: 'addition',
      score_thresholds: {
        low: [2, 3],
        medium: [4, 6],
        high: [7, 8],
        critical: [9, 10]
      }
    };
    const result = calculateRiskScoreAndRating(4, 5, additionMatrix);
    expect(result.score).toBe(9);
    expect(result.rating).toBe('critical');
  });
});
