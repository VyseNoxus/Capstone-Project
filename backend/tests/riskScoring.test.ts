import { calculateRiskScoreAndRating, invalidFactorMessage, ratingForScore, scoreFactors } from '../src/utils/riskMatrixEngine';
import { deriveTitle } from '../src/services/riskExcelService';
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

describe('Template scoring (likelihood = rounded average, impact = highest factor)', () => {
  const definitions = {
    matrix: {
      calculation_method: 'multiplication' as const,
      factor_calculation_method: 'equal_average' as const,
      impact_factor_method: 'maximum' as const,
      score_thresholds: { low: [1, 4] as [number, number], medium: [5, 9] as [number, number], medium_high: [10, 14] as [number, number], high: [15, 19] as [number, number], critical: [20, 25] as [number, number] },
    },
    likelihoodFactors: [{ factor_key: 'discoverability' }, { factor_key: 'exploitability' }, { factor_key: 'reproducibility' }],
    impactFactors: [{ factor_key: 'confidentiality' }, { factor_key: 'integrity' }, { factor_key: 'availability' }],
  };
  const factors = (d: number, e: number, r: number, c: number, i: number, a: number) =>
    ({ discoverability: d, exploitability: e, reproducibility: r, confidentiality: c, integrity: i, availability: a });

  // Expected values are the ones the organisation's Excel template calculated for its sample rows.
  test.each([
    ['Register RR-2020-001 current', factors(2, 1, 1, 3, 3, 2), 1, 3, 3, 'low'],
    ['Register RR-2020-002 current', factors(3, 2, 2, 2, 2, 2), 2, 2, 4, 'low'],
    ['Risk item 23 inherent', factors(3, 3, 3, 4, 1, 1), 3, 4, 12, 'medium_high'],
    ['Risk item 23 current', factors(1, 1, 1, 4, 1, 1), 1, 4, 4, 'low'],
    ['Exception RE-2025-001 inherent', factors(2, 3, 3, 4, 5, 5), 3, 5, 15, 'high'],
    ['Exception RE-2025-001 current', factors(2, 1, 2, 4, 2, 4), 2, 4, 8, 'medium'],
  ])('%s', (_name, input, likelihood, impact, score, rating) => {
    expect(scoreFactors(input, definitions)).toEqual({ likelihood, impact, score, rating });
  });

  test('rounds a .5 likelihood average up, as Excel ROUND does', () => {
    // (3 + 3 + 2 + 2) / 4 = 2.5 -> 3
    const fourFactor = { ...definitions, likelihoodFactors: [...definitions.likelihoodFactors, { factor_key: 'extra' }] };
    expect(scoreFactors({ ...factors(3, 3, 2, 1, 1, 1), extra: 2 }, fourFactor)?.likelihood).toBe(3);
  });

  test('returns null when no factor was rated', () => {
    expect(scoreFactors({}, definitions)).toBeNull();
    expect(scoreFactors(null, definitions)).toBeNull();
  });

  test('skips bands the matrix does not define', () => {
    expect(ratingForScore(19, definitions.matrix.score_thresholds)).toBe('high');
    expect(ratingForScore(20, definitions.matrix.score_thresholds)).toBe('critical');
    expect(ratingForScore(25, definitions.matrix.score_thresholds)).toBe('critical');
    expect(ratingForScore(12, { low: [1, 4], medium: [5, 9], high: [10, 25] })).toBe('high');
  });

  test('rejects factor ratings outside 1-5', () => {
    expect(invalidFactorMessage({ integrity: 6 })).toMatch(/integrity/);
    expect(invalidFactorMessage({ integrity: 2.5 })).toMatch(/whole number/);
    expect(invalidFactorMessage({ integrity: 3, availability: null })).toBeNull();
  });
});

describe('Imported register titles', () => {
  test('uses the first sentence of the scenario, without "Summary:"', () => {
    expect(deriveTitle('Summary: Session hijacking due to web application vulnerability leads to deletion. More text.\n\n1. Step'))
      .toBe('Session hijacking due to web application vulnerability leads to deletion.');
  });

  test('shortens long titles', () => {
    expect(deriveTitle('x'.repeat(200)).length).toBe(120);
  });
});
