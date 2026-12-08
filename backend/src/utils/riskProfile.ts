import { RISK_RATINGS, RISK_RESPONSES } from '../types';
import { ScoringDefinitions } from './riskMatrixEngine';
import { RiskScoringService } from '../services/riskScoringService';
import { invalidFactorMessage } from './riskMatrixEngine';

/**
 * The template's risk profile columns shared by risk_items and risk_deviations, and helpers that
 * turn request data into column values. Inherent and current scores are always calculated from
 * the factor ratings, never taken from the request.
 */

type ColumnKind = 'text' | 'int' | 'date' | 'rating' | 'response';

export const PROFILE_COLUMNS: Record<string, ColumnKind> = {
  system_name: 'text',
  category: 'text',
  gar_number: 'text',
  record_year: 'int',
  residual_rating: 'rating',
  risk_response: 'response',
  progress_status: 'text',
  remediation_date: 'date',
  reevaluation_date: 'date',
  remarks: 'text',
  last_reviewed_email_date: 'date',
  last_review_date: 'date',
  follow_up_actions: 'text',
  person_in_charge: 'text',
  cg_remarks: 'text',
  bu_remarks: 'text',
};

const SCORE_COLUMNS = [
  'inherent_likelihood', 'inherent_impact', 'inherent_score', 'inherent_rating',
  'current_likelihood', 'current_impact', 'current_score', 'current_rating',
] as const;

const badRequest = (message: string) => Object.assign(new Error(message), { statusCode: 400 });

/** YYYY-MM-DD of a request value, or null when blank. Rejects free text, impossible dates such as
 *  2026-02-31, and the words PostgreSQL would otherwise accept ("today", "tomorrow"). */
export const parseDateInput = (value: unknown, label: string): string | null => {
  if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) return null;
  const text = value instanceof Date ? value.toISOString().slice(0, 10) : String(value).trim().split('T')[0];
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const date = match ? new Date(Date.UTC(+match[1], +match[2] - 1, +match[3])) : null;
  if (!match || !date || date.getUTCMonth() !== +match[2] - 1 || date.getUTCDate() !== +match[3]) {
    throw badRequest(`${label} "${String(value)}" is not a valid date. Use the format YYYY-MM-DD.`);
  }
  return text;
};

/** Validates the date fields present in a request (labels keyed by field name). */
export const assertDateFields = (data: Record<string, any> | null | undefined, labels: Record<string, string>) => {
  if (!data) return;
  for (const [field, label] of Object.entries(labels)) parseDateInput(data[field], label);
};

export const normaliseColumn = (column: string, kind: ColumnKind, value: unknown): unknown => {
  if (value === undefined || value === null) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  switch (kind) {
    case 'int': {
      const number = Number(value);
      if (!Number.isInteger(number)) {
        const label = column.replace(/_/g, ' ');
        throw badRequest(`${label.charAt(0).toUpperCase()}${label.slice(1)} must be a whole number`);
      }
      return number;
    }
    case 'date': {
      const label = column.replace(/_/g, ' ');
      return parseDateInput(value, label.charAt(0).toUpperCase() + label.slice(1));
    }
    case 'rating':
      if (!(RISK_RATINGS as readonly string[]).includes(String(value))) throw badRequest(`Invalid ${column.replace(/_/g, ' ')}: ${value}`);
      return value;
    case 'response':
      if (!(RISK_RESPONSES as readonly string[]).includes(String(value))) throw badRequest(`Invalid risk response: ${value}`);
      return value;
    default:
      return typeof value === 'string' ? value.trim() : value;
  }
};

/**
 * Column values for the shared profile. On create every column is returned; on update only the
 * columns present in `data`. Scoring is recalculated whenever either factor set is sent, using
 * the stored value for the side that was not sent.
 */
export const profileValues = (
  data: Record<string, any>,
  definitions: ScoringDefinitions,
  current?: Record<string, any> | null
): Record<string, unknown> => {
  const values: Record<string, unknown> = {};
  for (const [column, kind] of Object.entries(PROFILE_COLUMNS)) {
    if (!current || data[column] !== undefined) values[column] = normaliseColumn(column, kind, data[column]);
  }

  for (const key of ['inherent_factors', 'current_factors']) {
    const message = invalidFactorMessage(data[key]);
    if (message) throw badRequest(message);
  }

  if (!current || data.inherent_factors !== undefined || data.current_factors !== undefined) {
    const scoring = RiskScoringService.profileScoring(
      data.inherent_factors !== undefined ? data.inherent_factors : current?.inherent_factors,
      data.current_factors !== undefined ? data.current_factors : current?.current_factors,
      definitions
    );
    values.inherent_factors = scoring.inherent_factors ? JSON.stringify(scoring.inherent_factors) : null;
    values.current_factors = scoring.current_factors ? JSON.stringify(scoring.current_factors) : null;
    for (const column of SCORE_COLUMNS) values[column] = scoring[column];
  }
  return values;
};

/** INSERT ... RETURNING * for whitelisted column names. */
export const buildInsert = (table: string, values: Record<string, unknown>) => {
  const columns = Object.keys(values);
  return {
    sql: `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`,
    params: columns.map(column => values[column]),
  };
};

/** UPDATE ... RETURNING * for whitelisted column names; also bumps updated_at. */
export const buildUpdate = (table: string, values: Record<string, unknown>, id: string) => {
  const columns = Object.keys(values);
  const sets = columns.map((column, i) => `${column} = $${i + 1}`);
  sets.push('updated_at = CURRENT_TIMESTAMP');
  return {
    sql: `UPDATE ${table} SET ${sets.join(', ')} WHERE id = $${columns.length + 1} RETURNING *`,
    params: [...columns.map(column => values[column]), id],
  };
};
