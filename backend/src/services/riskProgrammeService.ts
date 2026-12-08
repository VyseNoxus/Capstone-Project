import { PoolClient } from 'pg';
import { query, withTransaction } from '../db';
import { logAuditTrail } from '../middleware/audit';
import { RiskAssessmentExercise, RiskItem } from '../types';

/**
 * Risk Assessments (assessment exercises conducted in the organisation) and Risk Items
 * (open/closed items raised by those assessments or other sources).
 */

const ASSESSMENT_TYPES = ['periodic', 'project', 'third_party', 'change', 'regulatory', 'ad_hoc'];
const ASSESSMENT_STATUSES = ['planned', 'in_progress', 'under_review', 'completed', 'cancelled'];
const ITEM_SOURCES = ['risk_assessment', 'audit', 'incident', 'vulnerability', 'third_party', 'self_identified'];
const SEVERITIES = ['low', 'medium', 'high', 'critical'];
const ITEM_STATUSES = ['open', 'in_progress', 'closed'];

const badRequest = (message: string) => Object.assign(new Error(message), { statusCode: 400 });
const notFound = (message: string) => Object.assign(new Error(message), { statusCode: 404 });

const isClean = (v?: string) => Boolean(v && v !== 'all' && v !== 'undefined' && v !== 'null' && v.trim() !== '');
const blankToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v ?? null);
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

const requireOneOf = (value: unknown, allowed: string[], field: string) => {
  if (value !== undefined && value !== null && !allowed.includes(String(value))) {
    throw badRequest(`Invalid ${field}: ${value}`);
  }
};

/** Next human-readable code, e.g. RA-2026-004, from the shared grc_number_sequences table. */
const nextCode = async (client: PoolClient, prefix: string, sequenceName: string): Promise<string> => {
  const year = new Date().getFullYear();
  const res = await client.query<{ next_value: string }>(`
    INSERT INTO grc_number_sequences (sequence_key, next_value)
    VALUES ($1, 2)
    ON CONFLICT (sequence_key) DO UPDATE SET
      next_value = grc_number_sequences.next_value + 1,
      updated_at = CURRENT_TIMESTAMP
    RETURNING next_value
  `, [`${sequenceName}:${year}`]);
  return `${prefix}-${year}-${String(Number(res.rows[0].next_value) - 1).padStart(3, '0')}`;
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
    COUNT(DISTINCT i.risk_id)::int AS linked_risk_count
  FROM risk_assessment_exercises e
  LEFT JOIN risk_items i ON i.assessment_id = e.id
`;

const ITEM_SELECT = `
  SELECT i.*,
    e.assessment_code, e.title AS assessment_title,
    r.risk_code, r.risk_name,
    (i.status <> 'closed' AND i.due_date IS NOT NULL AND i.due_date < CURRENT_DATE) AS is_overdue
  FROM risk_items i
  LEFT JOIN risk_assessment_exercises e ON e.id = i.assessment_id
  LEFT JOIN risks r ON r.id = i.risk_id
`;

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
      sql += ` AND (e.assessment_code ILIKE $${params.length} OR e.title ILIKE $${params.length} OR e.lead_assessor ILIKE $${params.length} OR e.business_unit ILIKE $${params.length})`;
    }
    sql += ' GROUP BY e.id ORDER BY e.start_date DESC, e.assessment_code DESC';
    return (await query<RiskAssessmentExercise>(sql, params)).rows;
  }

  static async getAssessment(id: string): Promise<RiskAssessmentExercise & { items: RiskItem[] }> {
    const res = await query<RiskAssessmentExercise>(`${EXERCISE_SELECT} WHERE e.id = $1 GROUP BY e.id`, [id]);
    if (res.rows.length === 0) throw notFound('Risk assessment not found');
    const items = await query<RiskItem>(`${ITEM_SELECT} WHERE i.assessment_id = $1 ORDER BY i.item_code`, [id]);
    return { ...res.rows[0], items: items.rows };
  }

  private static validateAssessment(data: Partial<RiskAssessmentExercise>, isCreate: boolean) {
    if (isCreate && !data.title?.trim()) throw badRequest('Assessment title is required');
    if (isCreate && !data.lead_assessor?.trim()) throw badRequest('Lead assessor is required');
    requireOneOf(data.assessment_type, ASSESSMENT_TYPES, 'assessment type');
    requireOneOf(data.status, ASSESSMENT_STATUSES, 'assessment status');
  }

  static async createAssessment(data: Partial<RiskAssessmentExercise>, user?: any): Promise<RiskAssessmentExercise> {
    this.validateAssessment(data, true);
    assertDateOrder(data.start_date || today(), data.target_end_date, 'Target end date cannot be before the start date');
    const status = data.status || 'planned';
    const created = await withTransaction(async (client) => {
      const code = await nextCode(client, 'RA', 'risk_assessment');
      const res = await client.query<RiskAssessmentExercise>(`
        INSERT INTO risk_assessment_exercises (
          assessment_code, title, assessment_type, scope, methodology, business_unit, lead_assessor,
          start_date, target_end_date, completed_date, status, summary, created_by
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
        RETURNING *
      `, [
        code,
        data.title!.trim(),
        data.assessment_type || 'periodic',
        blankToNull(data.scope),
        blankToNull(data.methodology),
        blankToNull(data.business_unit),
        data.lead_assessor!.trim(),
        blankToNull(data.start_date) || today(),
        blankToNull(data.target_end_date),
        status === 'completed' ? (blankToNull(data.completed_date) || today()) : null,
        status,
        blankToNull(data.summary),
        user?.userId || null,
      ]);
      return res.rows[0];
    });
    await audit(user, 'CREATE_RISK_ASSESSMENT_EXERCISE', created.id, created.assessment_code, undefined, created);
    return created;
  }

  static async updateAssessment(id: string, data: Partial<RiskAssessmentExercise>, user?: any): Promise<RiskAssessmentExercise> {
    this.validateAssessment(data, false);
    const currentRes = await query<RiskAssessmentExercise>('SELECT * FROM risk_assessment_exercises WHERE id = $1', [id]);
    if (currentRes.rows.length === 0) throw notFound('Risk assessment not found');
    const current = currentRes.rows[0];
    assertDateOrder(
      blankToNull(data.start_date) || current.start_date,
      data.target_end_date !== undefined ? blankToNull(data.target_end_date) : current.target_end_date,
      'Target end date cannot be before the start date'
    );

    const status = data.status || current.status;
    // Completion date is set when an assessment is completed and cleared if it is reopened.
    const completedDate = status === 'completed'
      ? (blankToNull(data.completed_date) || current.completed_date || today())
      : null;

    const res = await query<RiskAssessmentExercise>(`
      UPDATE risk_assessment_exercises SET
        title = COALESCE($1, title),
        assessment_type = COALESCE($2, assessment_type),
        scope = CASE WHEN $3::boolean THEN $4 ELSE scope END,
        methodology = CASE WHEN $5::boolean THEN $6 ELSE methodology END,
        business_unit = CASE WHEN $7::boolean THEN $8 ELSE business_unit END,
        lead_assessor = COALESCE($9, lead_assessor),
        start_date = COALESCE($10, start_date),
        target_end_date = CASE WHEN $11::boolean THEN $12::date ELSE target_end_date END,
        completed_date = $13,
        status = $14,
        summary = CASE WHEN $15::boolean THEN $16 ELSE summary END,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $17
      RETURNING *
    `, [
      blankToNull(data.title?.trim()),
      data.assessment_type || null,
      data.scope !== undefined, blankToNull(data.scope),
      data.methodology !== undefined, blankToNull(data.methodology),
      data.business_unit !== undefined, blankToNull(data.business_unit),
      blankToNull(data.lead_assessor?.trim()),
      blankToNull(data.start_date),
      data.target_end_date !== undefined, blankToNull(data.target_end_date),
      completedDate,
      status,
      data.summary !== undefined, blankToNull(data.summary),
      id,
    ]);
    const updated = res.rows[0];
    await audit(user, 'UPDATE_RISK_ASSESSMENT_EXERCISE', id, updated.assessment_code, current, updated);
    return updated;
  }

  static async deleteAssessment(id: string, user?: any): Promise<void> {
    const currentRes = await query<RiskAssessmentExercise>('SELECT * FROM risk_assessment_exercises WHERE id = $1', [id]);
    if (currentRes.rows.length === 0) throw notFound('Risk assessment not found');
    // Items raised by the assessment are kept; their assessment link is cleared (ON DELETE SET NULL).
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
      sql += ` AND i.severity = $${params.length}`;
    }
    if (isClean(filters?.search)) {
      params.push(`%${filters!.search}%`);
      sql += ` AND (i.item_code ILIKE $${params.length} OR i.title ILIKE $${params.length} OR i.owner ILIKE $${params.length})`;
    }
    sql += ` ORDER BY (i.status = 'closed'), i.due_date NULLS LAST, i.item_code`;
    return (await query<RiskItem>(sql, params)).rows;
  }

  private static async validateItemLinks(data: Partial<RiskItem>) {
    if (data.assessment_id) {
      const res = await query('SELECT 1 FROM risk_assessment_exercises WHERE id = $1', [data.assessment_id]);
      if (res.rows.length === 0) throw badRequest('The selected risk assessment does not exist');
    }
    if (data.risk_id) {
      const res = await query('SELECT 1 FROM risks WHERE id = $1', [data.risk_id]);
      if (res.rows.length === 0) throw badRequest('The selected Enterprise Risk Register entry does not exist');
    }
  }

  private static validateItem(data: Partial<RiskItem>, isCreate: boolean) {
    if (isCreate && !data.title?.trim()) throw badRequest('Risk item title is required');
    if (isCreate && !data.owner?.trim()) throw badRequest('Risk item owner is required');
    requireOneOf(data.source, ITEM_SOURCES, 'source');
    requireOneOf(data.severity, SEVERITIES, 'severity');
    requireOneOf(data.status, ITEM_STATUSES, 'status');
  }

  static async createItem(data: Partial<RiskItem>, user?: any): Promise<RiskItem> {
    this.validateItem(data, true);
    await this.validateItemLinks(data);
    const status = data.status || 'open';
    if (status === 'closed' && !data.closure_notes?.trim()) throw badRequest('Closure notes are required to close a risk item');

    const created = await withTransaction(async (client) => {
      const code = await nextCode(client, 'RI', 'risk_item');
      const res = await client.query<RiskItem>(`
        INSERT INTO risk_items (
          item_code, title, description, assessment_id, risk_id, source, severity, owner, business_unit,
          action_plan, identified_date, due_date, status, closed_date, closure_notes, created_by
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
        RETURNING *
      `, [
        code,
        data.title!.trim(),
        blankToNull(data.description),
        blankToNull(data.assessment_id),
        blankToNull(data.risk_id),
        data.source || (data.assessment_id ? 'risk_assessment' : 'self_identified'),
        data.severity || 'medium',
        data.owner!.trim(),
        blankToNull(data.business_unit),
        blankToNull(data.action_plan),
        blankToNull(data.identified_date) || today(),
        blankToNull(data.due_date),
        status,
        status === 'closed' ? (blankToNull(data.closed_date) || today()) : null,
        status === 'closed' ? data.closure_notes!.trim() : null,
        user?.userId || null,
      ]);
      return res.rows[0];
    });
    await audit(user, 'CREATE_RISK_ITEM', created.id, created.item_code, undefined, created);
    return created;
  }

  static async updateItem(id: string, data: Partial<RiskItem>, user?: any): Promise<RiskItem> {
    this.validateItem(data, false);
    await this.validateItemLinks(data);
    const currentRes = await query<RiskItem>('SELECT * FROM risk_items WHERE id = $1', [id]);
    if (currentRes.rows.length === 0) throw notFound('Risk item not found');
    const current = currentRes.rows[0];

    const status = data.status || current.status;
    const closureNotes = data.closure_notes !== undefined ? blankToNull(data.closure_notes) : current.closure_notes;
    if (status === 'closed' && !(typeof closureNotes === 'string' && closureNotes.trim())) {
      throw badRequest('Closure notes are required to close a risk item');
    }
    // Reopening an item clears its closure record.
    const closedDate = status === 'closed' ? (blankToNull(data.closed_date) || current.closed_date || today()) : null;

    const res = await query<RiskItem>(`
      UPDATE risk_items SET
        title = COALESCE($1, title),
        description = CASE WHEN $2::boolean THEN $3 ELSE description END,
        assessment_id = CASE WHEN $4::boolean THEN $5::uuid ELSE assessment_id END,
        risk_id = CASE WHEN $6::boolean THEN $7::uuid ELSE risk_id END,
        source = COALESCE($8, source),
        severity = COALESCE($9, severity),
        owner = COALESCE($10, owner),
        business_unit = CASE WHEN $11::boolean THEN $12 ELSE business_unit END,
        action_plan = CASE WHEN $13::boolean THEN $14 ELSE action_plan END,
        identified_date = COALESCE($15, identified_date),
        due_date = CASE WHEN $16::boolean THEN $17::date ELSE due_date END,
        status = $18,
        closed_date = $19,
        closure_notes = $20,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $21
      RETURNING *
    `, [
      blankToNull(data.title?.trim()),
      data.description !== undefined, blankToNull(data.description),
      data.assessment_id !== undefined, blankToNull(data.assessment_id),
      data.risk_id !== undefined, blankToNull(data.risk_id),
      data.source || null,
      data.severity || null,
      blankToNull(data.owner?.trim()),
      data.business_unit !== undefined, blankToNull(data.business_unit),
      data.action_plan !== undefined, blankToNull(data.action_plan),
      blankToNull(data.identified_date),
      data.due_date !== undefined, blankToNull(data.due_date),
      status,
      closedDate,
      status === 'closed' ? closureNotes : null,
      id,
    ]);
    const updated = res.rows[0];
    await audit(user, status === 'closed' && current.status !== 'closed' ? 'CLOSE_RISK_ITEM' : 'UPDATE_RISK_ITEM', id, updated.item_code, current, updated);
    return updated;
  }

  static async deleteItem(id: string, user?: any): Promise<void> {
    const currentRes = await query<RiskItem>('SELECT * FROM risk_items WHERE id = $1', [id]);
    if (currentRes.rows.length === 0) throw notFound('Risk item not found');
    await query('DELETE FROM risk_items WHERE id = $1', [id]);
    await audit(user, 'DELETE_RISK_ITEM', id, currentRes.rows[0].item_code, currentRes.rows[0]);
  }
}
