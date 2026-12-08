import { PoolClient } from 'pg';
import { query, withTransaction } from '../db';
import { logAuditTrail } from '../middleware/audit';
import { RISK_RATINGS, RiskAssessmentExercise, RiskItem } from '../types';
import { nextRecordCode } from '../utils/recordCodes';
import { buildInsert, buildUpdate, parseDateInput, profileValues } from '../utils/riskProfile';
import { RiskScoringService } from './riskScoringService';

/**
 * Risk Assessments (assessment exercises conducted in the organisation) and Risk Items
 * (open/closed items raised by those assessments or other sources).
 */

const ASSESSMENT_STATUSES = ['planned', 'in_progress', 'under_review', 'completed', 'cancelled'];
const ITEM_SOURCES = ['risk_assessment', 'audit', 'incident', 'vulnerability', 'third_party', 'self_identified'];
const ITEM_STATUSES = ['open', 'in_progress', 'closed'];

const badRequest = (message: string) => Object.assign(new Error(message), { statusCode: 400 });
const notFound = (message: string) => Object.assign(new Error(message), { statusCode: 404 });

const isClean = (v?: string) => Boolean(v && v !== 'all' && v !== 'undefined' && v !== 'null' && v.trim() !== '');
const blankToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v ?? null);
const trimmed = (v: unknown) => (typeof v === 'string' ? (v.trim() || null) : v ?? null);
const dateOrNull = (v: unknown, label = 'Date') => parseDateInput(v, label);
const today = () => new Date().toISOString().split('T')[0];

/** Compare YYYY-MM-DD parts of request strings or pg Date values. */
const dateKey = (value: unknown): string | null => {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString().split('T')[0];
  return String(value).split('T')[0] || null;
};

const assertDateOrder = (start: unknown, end: unknown, message: string) => {
  const startKey = dateKey(start);
  const endKey = dateKey(end);
  if (startKey && endKey && endKey < startKey) throw badRequest(message);
};

const requireOneOf = (value: unknown, allowed: readonly string[], field: string) => {
  if (value !== undefined && value !== null && value !== '' && !allowed.includes(String(value))) {
    throw badRequest(`Invalid ${field}: ${value}`);
  }
};

const countOrNull = (value: unknown, field: string) => {
  if (value === undefined || value === null || value === '') return null;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0) throw badRequest(`${field} must be a whole number of 0 or more`);
  return number;
};

const audit = (user: any, action: string, recordId: string, recordName: string, previousValue?: unknown, newValue?: unknown) =>
  logAuditTrail({
    userId: user?.userId,
    userName: user?.fullName || 'System',
    userRole: user?.role || 'system',
    action,
    module: 'risk',
    recordId,
    recordName,
    previousValue,
    newValue,
  });

const EXERCISE_SELECT = `
  SELECT e.*,
    COUNT(i.id)::int AS item_count,
    COUNT(i.id) FILTER (WHERE i.status <> 'closed')::int AS open_item_count,
    COUNT(DISTINCT i.risk_id)::int AS linked_risk_count,
    (SELECT COUNT(*)::int FROM risk_deviations d WHERE d.assessment_id = e.id) AS linked_exception_count
  FROM risk_assessment_exercises e
  LEFT JOIN risk_items i ON i.assessment_id = e.id
`;

const ITEM_SELECT = `
  SELECT i.*,
    e.assessment_code, e.title AS assessment_title,
    r.risk_code, r.risk_name,
    (i.status <> 'closed' AND COALESCE(i.due_date, i.remediation_date) < CURRENT_DATE) AS is_overdue
  FROM risk_items i
  LEFT JOIN risk_assessment_exercises e ON e.id = i.assessment_id
  LEFT JOIN risks r ON r.id = i.risk_id
`;

/** client: run inside the caller's transaction; keepCode: use the given record code; skipAudit: the caller logs instead. */
type WriteOptions = { client?: PoolClient; keepCode?: boolean; skipAudit?: boolean };

/** Runs on the transaction client when one is given, otherwise on the shared pool. */
const dbQuery = <T extends Record<string, any> = any>(client: PoolClient | undefined, sql: string, params: unknown[]) =>
  (client ? client.query<T>(sql, params as any[]) : query<T>(sql, params as any[]));

export class RiskProgrammeService {
  // ===========================================================================
  // Risk Assessments
  // ===========================================================================
  static async listAssessments(filters?: { status?: string; search?: string }): Promise<RiskAssessmentExercise[]> {
    const params: any[] = [];
    let sql = `${EXERCISE_SELECT} WHERE 1=1`;
    if (isClean(filters?.status)) {
      params.push(filters!.status);
      sql += ` AND e.status = $${params.length}`;
    }
    if (isClean(filters?.search)) {
      params.push(`%${filters!.search}%`);
      sql += ` AND (e.assessment_code ILIKE $${params.length} OR e.title ILIKE $${params.length} OR e.lead_assessor ILIKE $${params.length} OR e.business_unit ILIKE $${params.length} OR e.system_name ILIKE $${params.length})`;
    }
    sql += ' GROUP BY e.id ORDER BY e.start_date DESC NULLS LAST, e.assessment_code DESC';
    return (await query<RiskAssessmentExercise>(sql, params)).rows;
  }

  static async getAssessment(id: string): Promise<RiskAssessmentExercise & { items: RiskItem[]; exceptions: any[] }> {
    const res = await query<RiskAssessmentExercise>(`${EXERCISE_SELECT} WHERE e.id = $1 GROUP BY e.id`, [id]);
    if (res.rows.length === 0) throw notFound('Risk assessment not found');
    const items = await query<RiskItem>(`${ITEM_SELECT} WHERE i.assessment_id = $1 ORDER BY i.item_code`, [id]);
    const exceptions = await query(`
      SELECT id, deviation_code, title, system_name, risk_owner, status, current_score, current_rating
      FROM risk_deviations WHERE assessment_id = $1 ORDER BY deviation_code
    `, [id]);
    return { ...res.rows[0], items: items.rows, exceptions: exceptions.rows };
  }

  /** Column values from request data; on update only the fields that were sent. */
  private static assessmentValues(data: Partial<RiskAssessmentExercise>, current?: RiskAssessmentExercise | null) {
    if (!current && !data.title?.trim()) throw badRequest('Assessment title is required');
    if (!current && !data.lead_assessor?.trim()) throw badRequest('Assessor is required');
    if (current && data.title !== undefined && !data.title?.trim()) throw badRequest('Assessment title cannot be empty');
    if (current && data.lead_assessor !== undefined && !data.lead_assessor?.trim()) throw badRequest('Assessor cannot be empty');
    requireOneOf(data.status, ASSESSMENT_STATUSES, 'assessment status');
    requireOneOf(data.overall_rating, RISK_RATINGS, 'overall risk rating');

    const values: Record<string, unknown> = {};
    const set = (column: string, value: unknown, present = (data as any)[column] !== undefined) => {
      if (!current || present) values[column] = value;
    };
    set('title', trimmed(data.title));
    set('assessment_type', trimmed(data.assessment_type) || (current ? undefined : 'periodic'));
    if (values.assessment_type === undefined) delete values.assessment_type;
    set('scope', blankToNull(data.scope));
    set('methodology', blankToNull(data.methodology));
    set('business_unit', trimmed(data.business_unit));
    set('system_name', trimmed(data.system_name));
    set('business_owner', trimmed(data.business_owner));
    set('lead_assessor', trimmed(data.lead_assessor));
    set('start_date', dateOrNull(data.start_date, 'Assessment date'));
    set('target_end_date', dateOrNull(data.target_end_date, 'Target end date'));
    set('next_review_date', dateOrNull(data.next_review_date, 'Next review date'));
    set('overall_rating', blankToNull(data.overall_rating));
    set('summary', blankToNull(data.summary));
    set('scenario_count', countOrNull(data.scenario_count, 'No. of scenarios'));
    set('issue_count', countOrNull(data.issue_count, 'No. of issues raised'));
    set('exception_count', countOrNull(data.exception_count, 'No. of exceptions'));
    set('linked_issues', blankToNull(data.linked_issues));

    const status = data.status || current?.status || 'planned';
    values.status = status;
    // Completion date is set when an assessment is completed and cleared if it is reopened.
    values.completed_date = status === 'completed'
      ? (dateOrNull(data.completed_date, 'Completed date') || current?.completed_date || today())
      : null;

    assertDateOrder(
      'start_date' in values ? values.start_date : current?.start_date,
      'target_end_date' in values ? values.target_end_date : current?.target_end_date,
      'Target end date cannot be before the start date'
    );
    return values;
  }

  static async createAssessment(data: Partial<RiskAssessmentExercise>, user?: any, options: WriteOptions = {}): Promise<RiskAssessmentExercise> {
    const values = this.assessmentValues(data);
    const work = async (client: PoolClient) => {
      values.assessment_code = options.keepCode && data.assessment_code?.trim()
        ? data.assessment_code.trim()
        : await nextRecordCode(client, 'RA', 'risk_assessment', 'risk_assessment_exercises', 'assessment_code');
      values.created_by = user?.userId || null;
      const insert = buildInsert('risk_assessment_exercises', values);
      return (await client.query<RiskAssessmentExercise>(insert.sql, insert.params)).rows[0];
    };
    const created = options.client ? await work(options.client) : await withTransaction(work);
    if (!options.skipAudit) await audit(user, 'CREATE_RISK_ASSESSMENT_EXERCISE', created.id, created.assessment_code, undefined, created);
    return created;
  }

  static async updateAssessment(id: string, data: Partial<RiskAssessmentExercise>, user?: any, options: WriteOptions = {}): Promise<RiskAssessmentExercise> {
    const currentRes = await dbQuery<RiskAssessmentExercise>(options.client, 'SELECT * FROM risk_assessment_exercises WHERE id = $1', [id]);
    if (currentRes.rows.length === 0) throw notFound('Risk assessment not found');
    const current = currentRes.rows[0];
    const update = buildUpdate('risk_assessment_exercises', this.assessmentValues(data, current), id);
    const updated = (await dbQuery<RiskAssessmentExercise>(options.client, update.sql, update.params)).rows[0];
    if (!options.skipAudit) await audit(user, 'UPDATE_RISK_ASSESSMENT_EXERCISE', id, updated.assessment_code, current, updated);
    return updated;
  }

  static async deleteAssessment(id: string, user?: any): Promise<void> {
    const currentRes = await query<RiskAssessmentExercise>('SELECT * FROM risk_assessment_exercises WHERE id = $1', [id]);
    if (currentRes.rows.length === 0) throw notFound('Risk assessment not found');
    // Items and exceptions raised by the assessment are kept; their link is cleared (ON DELETE SET NULL).
    await query('DELETE FROM risk_assessment_exercises WHERE id = $1', [id]);
    await audit(user, 'DELETE_RISK_ASSESSMENT_EXERCISE', id, currentRes.rows[0].assessment_code, currentRes.rows[0]);
  }

  // ===========================================================================
  // Risk Items
  // ===========================================================================
  static async listItems(filters?: { status?: string; assessment_id?: string; severity?: string; search?: string }): Promise<RiskItem[]> {
    const params: any[] = [];
    let sql = `${ITEM_SELECT} WHERE 1=1`;
    if (filters?.status === 'open_all') {
      sql += ` AND i.status <> 'closed'`;
    } else if (isClean(filters?.status)) {
      params.push(filters!.status);
      sql += ` AND i.status = $${params.length}`;
    }
    if (isClean(filters?.assessment_id)) {
      params.push(filters!.assessment_id);
      sql += ` AND i.assessment_id = $${params.length}`;
    }
    if (isClean(filters?.severity)) {
      params.push(filters!.severity);
      sql += ` AND COALESCE(i.current_rating, i.severity) = $${params.length}`;
    }
    if (isClean(filters?.search)) {
      params.push(`%${filters!.search}%`);
      sql += ` AND (i.item_code ILIKE $${params.length} OR i.title ILIKE $${params.length} OR i.owner ILIKE $${params.length} OR i.system_name ILIKE $${params.length} OR i.gar_number ILIKE $${params.length})`;
    }
    sql += ` ORDER BY (i.status = 'closed'), i.current_score DESC NULLS LAST, i.item_code`;
    return (await query<RiskItem>(sql, params)).rows;
  }

  private static async validateItemLinks(db: Pick<PoolClient, 'query'>, data: Partial<RiskItem>) {
    if (data.assessment_id) {
      const res = await db.query('SELECT 1 FROM risk_assessment_exercises WHERE id = $1', [data.assessment_id]);
      if (res.rows.length === 0) throw badRequest('The selected risk assessment does not exist');
    }
    if (data.risk_id) {
      const res = await db.query('SELECT 1 FROM risks WHERE id = $1', [data.risk_id]);
      if (res.rows.length === 0) throw badRequest('The selected Enterprise Risk Register entry does not exist');
    }
  }

  /** Columns specific to Risk Items (the template profile is handled by profileValues). */
  private static itemValues(data: Partial<RiskItem>, current?: RiskItem | null) {
    if (!current && !data.title?.trim()) throw badRequest('Risk item title is required');
    if (!current && !data.owner?.trim()) throw badRequest('Risk owner is required');
    if (current && data.title !== undefined && !data.title?.trim()) throw badRequest('Risk item title cannot be empty');
    if (current && data.owner !== undefined && !data.owner?.trim()) throw badRequest('Risk owner cannot be empty');
    requireOneOf(data.source, ITEM_SOURCES, 'source');
    requireOneOf(data.status, ITEM_STATUSES, 'status');

    const values: Record<string, unknown> = {};
    const set = (column: string, value: unknown) => {
      if (!current || (data as any)[column] !== undefined) values[column] = value;
    };
    set('title', trimmed(data.title));
    set('description', blankToNull(data.description));
    set('assessment_id', blankToNull(data.assessment_id));
    set('risk_id', blankToNull(data.risk_id));
    set('owner', trimmed(data.owner));
    set('business_unit', trimmed(data.business_unit));
    set('action_plan', blankToNull(data.action_plan));
    set('existing_measures', blankToNull(data.existing_measures));
    set('due_date', dateOrNull(data.due_date, 'Due date'));
    if (!current) {
      values.source = data.source || (data.assessment_id ? 'risk_assessment' : 'self_identified');
      values.identified_date = dateOrNull(data.identified_date, 'Identification date') || today();
    } else {
      if (data.source) values.source = data.source;
      if (blankToNull(data.identified_date)) values.identified_date = dateOrNull(data.identified_date, 'Identification date');
    }
    return values;
  }

  /**
   * Status and closure columns. Closing an item in the app requires closure notes; imported
   * closed items may have none.
   */
  private static closureValues(data: Partial<RiskItem>, current: RiskItem | null, requireClosureNotes: boolean) {
    const status = data.status || current?.status || 'open';
    const closureNotes = data.closure_notes !== undefined ? blankToNull(data.closure_notes) : current?.closure_notes ?? null;
    const closingNow = status === 'closed' && current?.status !== 'closed';
    if (requireClosureNotes && closingNow && !(typeof closureNotes === 'string' && closureNotes.trim())) {
      throw badRequest('Closure notes are required to close a risk item');
    }
    return {
      status,
      // Reopening an item clears its closure record.
      closed_date: status === 'closed' ? (dateOrNull(data.closed_date, 'Closed date') || current?.closed_date || today()) : null,
      closure_notes: status === 'closed' ? closureNotes : null,
    };
  }

  static async createItem(data: Partial<RiskItem>, user?: any, options: WriteOptions & { requireClosureNotes?: boolean } = {}): Promise<RiskItem> {
    const values = this.itemValues(data);
    const work = async (client: PoolClient) => {
      await this.validateItemLinks(client, data);
      const definitions = await RiskScoringService.loadDefinitions(client);
      const profile = profileValues(data as Record<string, any>, definitions);
      Object.assign(values, profile, this.closureValues(data, null, options.requireClosureNotes !== false));
      values.severity = profile.current_rating || 'medium';
      values.item_code = options.keepCode && data.item_code?.trim()
        ? data.item_code.trim()
        : await nextRecordCode(client, 'RI', 'risk_item', 'risk_items', 'item_code');
      values.created_by = user?.userId || null;
      const insert = buildInsert('risk_items', values);
      return (await client.query<RiskItem>(insert.sql, insert.params)).rows[0];
    };
    const created = options.client ? await work(options.client) : await withTransaction(work);
    if (!options.skipAudit) await audit(user, 'CREATE_RISK_ITEM', created.id, created.item_code, undefined, created);
    return created;
  }

  static async updateItem(id: string, data: Partial<RiskItem>, user?: any, options: WriteOptions & { requireClosureNotes?: boolean } = {}): Promise<RiskItem> {
    const currentRes = await dbQuery<RiskItem>(options.client, 'SELECT * FROM risk_items WHERE id = $1', [id]);
    if (currentRes.rows.length === 0) throw notFound('Risk item not found');
    const current = currentRes.rows[0];
    await this.validateItemLinks(options.client || ({ query } as unknown as Pick<PoolClient, 'query'>), data);

    const definitions = await RiskScoringService.loadDefinitions(options.client);
    const values: Record<string, unknown> = {
      ...this.itemValues(data, current),
      ...profileValues(data as Record<string, any>, definitions, current),
      ...this.closureValues(data, current, options.requireClosureNotes !== false),
    };
    if ('current_rating' in values && values.current_rating) values.severity = values.current_rating;

    const update = buildUpdate('risk_items', values, id);
    const updated = (await dbQuery<RiskItem>(options.client, update.sql, update.params)).rows[0];
    const closing = updated.status === 'closed' && current.status !== 'closed';
    if (!options.skipAudit) await audit(user, closing ? 'CLOSE_RISK_ITEM' : 'UPDATE_RISK_ITEM', id, updated.item_code, current, updated);
    return updated;
  }

  static async deleteItem(id: string, user?: any): Promise<void> {
    const currentRes = await query<RiskItem>('SELECT * FROM risk_items WHERE id = $1', [id]);
    if (currentRes.rows.length === 0) throw notFound('Risk item not found');
    await query('DELETE FROM risk_items WHERE id = $1', [id]);
    await audit(user, 'DELETE_RISK_ITEM', id, currentRes.rows[0].item_code, currentRes.rows[0]);
  }
}
