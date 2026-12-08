import { PoolClient } from 'pg';
import { query } from '../db';
import { RiskRating, RiskScoringFactor, RiskScoringMatrix } from '../types';
import { calculateRiskScoreAndRating, FactorScore, ScoringDefinitions, scoreFactors } from '../utils/riskMatrixEngine';

/** A transaction client, or undefined to use the shared pool. */
type Queryable = Pick<PoolClient, 'query'>;

const run = (db: Queryable | undefined, sql: string, params?: unknown[]) =>
  (db ? (db as any).query(sql, params) : query(sql, params as any[])) as Promise<{ rows: any[]; rowCount: number | null }>;

export interface ProfileScoring {
  inherent_factors: Record<string, number> | null;
  inherent_likelihood: number | null;
  inherent_impact: number | null;
  inherent_score: number | null;
  inherent_rating: RiskRating | null;
  current_factors: Record<string, number> | null;
  current_likelihood: number | null;
  current_impact: number | null;
  current_score: number | null;
  current_rating: RiskRating | null;
}

/** Keeps only whole 1-5 ratings, keyed by factor. Returns null when nothing was rated. */
export const cleanFactors = (factors: Record<string, unknown> | null | undefined): Record<string, number> | null => {
  if (!factors || typeof factors !== 'object') return null;
  const cleaned: Record<string, number> = {};
  for (const [key, value] of Object.entries(factors)) {
    const number = Number(value);
    if (value !== null && value !== '' && Number.isInteger(number) && number >= 1 && number <= 5) cleaned[key] = number;
  }
  return Object.keys(cleaned).length > 0 ? cleaned : null;
};

export class RiskScoringService {
  /** Active matrix with its enabled factors, split by category. */
  static async loadDefinitions(db?: Queryable): Promise<ScoringDefinitions & { factors: RiskScoringFactor[] }> {
    const matrixRes = await run(db, 'SELECT * FROM risk_scoring_matrices WHERE is_active = true ORDER BY updated_at DESC LIMIT 1');
    const matrix: RiskScoringMatrix | null = matrixRes.rows[0] || null;
    const factorsRes = matrix
      ? await run(db, 'SELECT * FROM risk_scoring_factors WHERE matrix_id = $1 AND is_enabled = true ORDER BY sort_order, name', [matrix.id])
      : { rows: [] };
    const factors = factorsRes.rows as RiskScoringFactor[];
    return {
      matrix,
      factors,
      likelihoodFactors: factors.filter(f => f.category === 'likelihood'),
      impactFactors: factors.filter(f => f.category === 'impact'),
    };
  }

  static score(factors: Record<string, number> | null, definitions: ScoringDefinitions): FactorScore | null {
    return scoreFactors(factors, definitions);
  }

  /** Inherent and current columns for a Risk Item or Risk Exception, calculated from the factors. */
  static profileScoring(
    inherentFactors: Record<string, unknown> | null | undefined,
    currentFactors: Record<string, unknown> | null | undefined,
    definitions: ScoringDefinitions
  ): ProfileScoring {
    const inherent = cleanFactors(inherentFactors);
    const current = cleanFactors(currentFactors);
    const inherentScore = scoreFactors(inherent, definitions);
    const currentScore = scoreFactors(current, definitions);
    return {
      inherent_factors: inherent,
      inherent_likelihood: inherentScore?.likelihood ?? null,
      inherent_impact: inherentScore?.impact ?? null,
      inherent_score: inherentScore?.score ?? null,
      inherent_rating: inherentScore?.rating ?? null,
      current_factors: current,
      current_likelihood: currentScore?.likelihood ?? null,
      current_impact: currentScore?.impact ?? null,
      current_score: currentScore?.score ?? null,
      current_rating: currentScore?.rating ?? null,
    };
  }

  /**
   * Re-scores every stored register assessment, risk item and risk exception with the active
   * matrix, so ratings stay correct after the matrix, its bands or its factors change.
   * Returns the number of records whose stored score or rating changed.
   */
  static async recalculateAll(db?: Queryable): Promise<number> {
    const definitions = await this.loadDefinitions(db);
    let changed = 0;

    const rescore = (factors: Record<string, number> | null, likelihood: unknown, impact: unknown): FactorScore | null => {
      const fromFactors = scoreFactors(cleanFactors(factors), definitions);
      if (fromFactors) return fromFactors;
      if (likelihood === null || likelihood === undefined || impact === null || impact === undefined) return null;
      const l = Math.round(Number(likelihood));
      const i = Math.round(Number(impact));
      return { likelihood: l, impact: i, ...calculateRiskScoreAndRating(l, i, definitions.matrix) };
    };

    const same = (score: FactorScore | null, row: any, prefix: 'inherent' | 'current') =>
      (score?.rating ?? null) === (row[`${prefix}_rating`] ?? null) &&
      Number(score?.score ?? NaN) === Number(row[`${prefix}_score`] ?? NaN) &&
      Number(score?.likelihood ?? NaN) === Number(row[`${prefix}_likelihood`] ?? NaN) &&
      Number(score?.impact ?? NaN) === Number(row[`${prefix}_impact`] ?? NaN);

    // Register assessments: current scoring is required, inherent is optional.
    const assessments = await run(db, 'SELECT * FROM risk_assessments');
    for (const row of assessments.rows) {
      const inherent = rescore(row.inherent_factors, row.inherent_likelihood, row.inherent_impact);
      const current = rescore(row.current_factors, row.current_likelihood, row.current_impact);
      if (!current || (same(inherent, row, 'inherent') && same(current, row, 'current'))) continue;
      await run(db, `
        UPDATE risk_assessments SET
          inherent_likelihood = $1, inherent_impact = $2, inherent_score = $3, inherent_rating = $4,
          current_likelihood = $5, current_impact = $6, current_score = $7, current_rating = $8
        WHERE id = $9
      `, [inherent?.likelihood ?? null, inherent?.impact ?? null, inherent?.score ?? null, inherent?.rating ?? null,
        current.likelihood, current.impact, current.score, current.rating, row.id]);
      changed++;
    }

    for (const table of ['risk_items', 'risk_deviations'] as const) {
      const rows = await run(db, `SELECT * FROM ${table} WHERE inherent_factors IS NOT NULL OR current_factors IS NOT NULL`);
      for (const row of rows.rows) {
        const inherent = scoreFactors(cleanFactors(row.inherent_factors), definitions);
        const current = scoreFactors(cleanFactors(row.current_factors), definitions);
        if (same(inherent, row, 'inherent') && same(current, row, 'current')) continue;
        const mirror = table === 'risk_items' ? ', severity = COALESCE($9, severity)' : ', risk_rating = COALESCE($9, risk_rating)';
        await run(db, `
          UPDATE ${table} SET
            inherent_likelihood = $1, inherent_impact = $2, inherent_score = $3, inherent_rating = $4,
            current_likelihood = $5, current_impact = $6, current_score = $7, current_rating = $8${mirror}
          WHERE id = $10
        `, [inherent?.likelihood ?? null, inherent?.impact ?? null, inherent?.score ?? null, inherent?.rating ?? null,
          current?.likelihood ?? null, current?.impact ?? null, current?.score ?? null, current?.rating ?? null,
          current?.rating ?? null, row.id]);
        changed++;
      }
    }

    return changed;
  }
}
