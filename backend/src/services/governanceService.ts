import { query, withTransaction } from '../db';
import { Audit, AuditFinding, GovernanceActivity, GovernanceActivityLink, GovernanceActivityLinkEntityType, PolicyDraft, GrcDocument } from '../types';
import { logAuditTrail } from '../middleware/audit';
import { calculateDocumentStatus } from '../utils/dateForecast';
import { calculateNextOccurrenceDate } from '../utils/governanceRecurrence';


const policyNotFound = () => Object.assign(new Error('Policy not found'), { statusCode: 404 });

/** Record a policy workflow step in the central audit trail (Home > Application Audit Trail). */
const logPolicyWorkflow = (action: string, policy: PolicyDraft, user: any, details?: Record<string, unknown>) =>
  logAuditTrail({
    userId: user?.userId,
    userName: user?.fullName || 'System',
    userRole: user?.role || 'system',
    action,
    module: 'governance',
    recordId: policy.id,
    recordName: `${policy.document_number || 'Draft'} - ${policy.title}`,
    newValue: { status: policy.status, version: policy.version, ...details },
  });

const badRequest = (message: string) => Object.assign(new Error(message), { statusCode: 400 });
const present = (value: unknown) => value !== undefined && value !== null && String(value).trim() !== '';

/** A real calendar date in YYYY-MM-DD form (rejects 2026-02-31 and free text). */
const isValidDate = (value: unknown): boolean => {
  const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return false;
  const date = new Date(Date.UTC(+match[1], +match[2] - 1, +match[3]));
  return date.getUTCFullYear() === +match[1] && date.getUTCMonth() === +match[2] - 1 && date.getUTCDate() === +match[3];
};

const requireText = (data: Record<string, any>, field: string, label: string, required: boolean, max = 255) => {
  if (!(field in data) && !required) return;
  const value = data[field];
  if (!present(value)) throw badRequest(`${label} is required.`);
  if (String(value).trim().length > max) throw badRequest(`${label} must be ${max} characters or fewer.`);
  data[field] = String(value).trim();
};

const checkDate = (data: Record<string, any>, field: string, label: string, required = false) => {
  if (!present(data[field])) {
    if (required) throw badRequest(`${label} is required.`);
    return;
  }
  if (!isValidDate(data[field])) throw badRequest(`${label} "${data[field]}" is not a valid date. Use the format YYYY-MM-DD.`);
};

const AUDIT_TYPES = ['internal', 'external', 'regulatory', 'third_party'];
const AUDIT_STATUSES = ['planned', 'in_progress', 'under_review', 'completed', 'cancelled'];
const FINDING_SEVERITIES = ['low', 'medium', 'high', 'critical', 'na'];

const validateAuditInput = (data: Record<string, any>, isCreate: boolean, current?: Partial<Audit>) => {
  requireText(data, 'name', 'Audit name', isCreate);
  if (present(data.audit_type) && !AUDIT_TYPES.includes(data.audit_type)) {
    throw badRequest(`Invalid audit type "${data.audit_type}". Allowed values: ${AUDIT_TYPES.join(', ')}.`);
  }
  if (present(data.status) && !AUDIT_STATUSES.includes(data.status)) {
    throw badRequest(`Invalid audit status "${data.status}". Allowed values: ${AUDIT_STATUSES.join(', ')}.`);
  }
  if (present(data.audit_year)) {
    const year = Number(data.audit_year);
    if (!Number.isInteger(year) || year < 1990 || year > 2100) throw badRequest('Audit year must be a four-digit year between 1990 and 2100.');
  }
  checkDate(data, 'start_date', 'Start date');
  checkDate(data, 'target_completion_date', 'Target completion date');
  checkDate(data, 'actual_completion_date', 'Actual completion date');
  const start = present(data.start_date) ? String(data.start_date).slice(0, 10) : current?.start_date ? new Date(current.start_date).toISOString().slice(0, 10) : null;
  const target = present(data.target_completion_date) ? String(data.target_completion_date).slice(0, 10) : current?.target_completion_date ? new Date(current.target_completion_date).toISOString().slice(0, 10) : null;
  if (start && target && target < start) throw badRequest('Target completion date cannot be before the start date.');
};

const validateFindingInput = (data: Record<string, any>, isCreate: boolean) => {
  requireText(data, 'title', 'Finding title', isCreate);
  requireText(data, 'description', 'Issue description', isCreate, 100000);
  if ('responsible_owner' in data && !isCreate) requireText(data, 'responsible_owner', 'Action party / owner', false);
  if (present(data.severity) && !FINDING_SEVERITIES.includes(String(data.severity))) {
    throw badRequest(`Invalid risk level "${data.severity}". Allowed values: ${FINDING_SEVERITIES.join(', ')}.`);
  }
  checkDate(data, 'due_date', 'Remediation due date', isCreate);
};

/** The audit's reporting year: the given year, else the start date's year. */
const auditYearFrom = (value: unknown, startDate: unknown): number | null => {
  const year = Number(value);
  if (Number.isInteger(year) && year >= 1990 && year <= 2100) return year;
  const fromDate = startDate ? new Date(String(startDate)).getFullYear() : NaN;
  return Number.isInteger(fromDate) && fromDate >= 1990 ? fromDate : null;
};

export class GovernanceService {
  static async listDocumentGovernance(filters?: { type?: string; status?: string; frameworkId?: string; search?: string }): Promise<any[]> {
    const params: any[] = [];
    let index = 1;
    let sql = `
      SELECT d.*, dg.governance_status, dg.reviewer_id, dg.approver_id, dg.review_started_at,
        dg.submitted_for_approval_at, dg.approved_at, dg.rejected_at, dg.approval_comments,
        COUNT(rdl.id) FILTER (WHERE rdl.mapping_status = 'approved')::int AS mapping_count,
        MAX(f.code) FILTER (WHERE rdl.mapping_status = 'approved') AS framework_code
      FROM documents d
      LEFT JOIN document_governance dg ON dg.document_id = d.id
      LEFT JOIN requirement_document_links rdl ON rdl.document_id = d.id
      LEFT JOIN framework_requirements fr ON fr.id = rdl.requirement_id
      LEFT JOIN frameworks f ON f.id = fr.framework_id
      WHERE COALESCE(d.repository_status, 'available') <> 'missing'
        AND d.document_type IN ('policy', 'procedure', 'standard', 'guideline', 'playbook')`;
    if (filters?.type && filters.type !== 'all') { sql += ` AND d.document_type = $${index++}`; params.push(filters.type); }
    if (filters?.status && filters.status !== 'all') { sql += ` AND COALESCE(dg.governance_status, 'draft') = $${index++}`; params.push(filters.status); }
    if (filters?.frameworkId && filters.frameworkId !== 'all') { sql += ` AND f.id = $${index++}`; params.push(filters.frameworkId); }
    if (filters?.search?.trim()) { sql += ` AND (d.title ILIKE $${index} OR d.document_number ILIKE $${index} OR d.owner_name ILIKE $${index})`; params.push(`%${filters.search.trim()}%`); }
    sql += ` GROUP BY d.id, dg.id ORDER BY d.updated_at DESC`;
    return (await query(sql, params)).rows;
  }

  static async getDocumentGovernance(documentId: string): Promise<any> {
    const documentRes = await query(`
      SELECT d.*, COALESCE(dg.governance_status, 'draft') AS governance_status, dg.reviewer_id, dg.approver_id,
        dg.review_started_at, dg.submitted_for_approval_at, dg.approved_at, dg.rejected_at, dg.approval_comments
      FROM documents d LEFT JOIN document_governance dg ON dg.document_id = d.id WHERE d.id = $1`, [documentId]);
    if (!documentRes.rows[0]) { const error: any = new Error('Document not found'); error.statusCode = 404; throw error; }
    const mappings = await query(`
      SELECT rdl.*, fr.clause_number, fr.title AS requirement_title, f.id AS framework_id, f.code AS framework_code, f.name AS framework_name
      FROM requirement_document_links rdl
      JOIN framework_requirements fr ON fr.id = rdl.requirement_id
      JOIN frameworks f ON f.id = fr.framework_id
      WHERE rdl.document_id = $1 ORDER BY f.code, fr.clause_number`, [documentId]);
    const policyHistory = await query(`
      SELECT pv.id, pv.version, pv.status, pv.change_summary, pv.author_name, pv.approver_name, pv.created_at
      FROM policy_versions pv
      JOIN policy_drafts pd ON pd.id = pv.policy_id
      WHERE pd.linked_document_id = $1
      ORDER BY pv.created_at DESC
    `, [documentId]);
    return { ...documentRes.rows[0], mappings: mappings.rows, versions: policyHistory.rows };
  }

  static async updateDocumentGovernance(documentId: string, governanceStatus: string, comments: string | undefined, user?: any): Promise<any> {
    const allowed = ['draft', 'under_review', 'pending_approval', 'approved', 'rejected', 'superseded', 'archived'];
    if (!allowed.includes(governanceStatus)) { const error: any = new Error('Invalid governance status'); error.statusCode = 400; throw error; }
    const currentResult = await query(`SELECT * FROM document_governance WHERE document_id = $1`, [documentId]);
    const currentStatus = currentResult.rows[0]?.governance_status || 'draft';
    const transitions: Record<string, string[]> = {
      draft: ['under_review'], under_review: ['pending_approval'], pending_approval: ['approved', 'rejected'],
      rejected: ['under_review'], approved: ['archived'], superseded: [], archived: [],
    };
    if (governanceStatus !== currentStatus && user?.role !== 'admin' && !transitions[currentStatus]?.includes(governanceStatus)) {
      const error: any = new Error(`Cannot transition from ${currentStatus.replace('_', ' ')} to ${governanceStatus.replace('_', ' ')}.`);
      error.statusCode = 400;
      throw error;
    }
    if (governanceStatus === 'rejected' && !comments?.trim()) {
      const error: any = new Error('Rejection comments are required.'); error.statusCode = 400; throw error;
    }
    const timestamps: Record<string, string> = { under_review: 'review_started_at', pending_approval: 'submitted_for_approval_at', approved: 'approved_at', rejected: 'rejected_at' };
    const timestampColumn = timestamps[governanceStatus];
    const result = await query(`
      INSERT INTO document_governance (document_id, governance_status, ${timestampColumn || 'updated_at'}, approval_comments, approver_id)
      VALUES ($1, $2, CURRENT_TIMESTAMP, $3, $4)
      ON CONFLICT (document_id) DO UPDATE SET governance_status = EXCLUDED.governance_status,
        ${timestampColumn ? `${timestampColumn} = CURRENT_TIMESTAMP,` : ''} approval_comments = COALESCE(EXCLUDED.approval_comments, document_governance.approval_comments),
        approver_id = CASE WHEN EXCLUDED.governance_status = 'approved' THEN EXCLUDED.approver_id ELSE document_governance.approver_id END,
        updated_at = CURRENT_TIMESTAMP RETURNING *`, [documentId, governanceStatus, comments || null, user?.userId || null]);
    await logAuditTrail({ userId: user?.userId, userName: user?.fullName || 'System', userRole: user?.role || 'system', action: `DOCUMENT_GOVERNANCE_${governanceStatus.toUpperCase()}`, module: 'governance', recordId: documentId, recordName: documentId, previousValue: currentResult.rows[0], newValue: result.rows[0] });
    if (governanceStatus === 'approved' || governanceStatus === 'rejected') {
      await query(`INSERT INTO notifications (user_id, title, message, module, item_id, item_type, severity)
        VALUES ($1, $2, $3, 'governance', $4, 'document', $5)`, [
        user?.userId || null,
        governanceStatus === 'approved' ? 'Document approved' : 'Document rejected',
        governanceStatus === 'approved' ? 'A controlled document was approved.' : `A controlled document was rejected: ${comments}`,
        documentId,
        governanceStatus === 'approved' ? 'info' : 'warning',
      ]);
    }
    return result.rows[0];
  }

  static async addDocumentMapping(documentId: string, requirementId: string, data: { mapping_source?: string; confidence?: number; reason?: string; relevant_section?: string }, user?: any): Promise<any> {
    const source = data.mapping_source === 'ai_suggested' ? 'ai_suggested' : 'manual';
    const status = source === 'ai_suggested' ? 'suggested' : 'approved';
    const reviewerId = status === 'approved' ? user?.userId || null : null;
    const result = await query(`
      INSERT INTO requirement_document_links (requirement_id, document_id, relevant_section, relationship_type, mapping_status, mapping_source, confidence, reason, created_by, reviewed_by, reviewed_at)
      VALUES ($1, $2, $3, 'supports_requirement', $4, $5, $6, $7, $8, $9, CASE WHEN $9::uuid IS NULL THEN NULL ELSE CURRENT_TIMESTAMP END)
      ON CONFLICT (requirement_id, document_id) DO UPDATE SET mapping_status = EXCLUDED.mapping_status, mapping_source = EXCLUDED.mapping_source,
        confidence = EXCLUDED.confidence, reason = EXCLUDED.reason, relevant_section = EXCLUDED.relevant_section, reviewed_by = EXCLUDED.reviewed_by, reviewed_at = EXCLUDED.reviewed_at
      RETURNING *`, [requirementId, documentId, data.relevant_section || null, status, source, data.confidence || null, data.reason || null, user?.userId || null, reviewerId]);
    await logAuditTrail({ userId: user?.userId, userName: user?.fullName || 'System', userRole: user?.role || 'system', action: source === 'ai_suggested' ? 'DOCUMENT_MAPPING_SUGGESTED' : 'DOCUMENT_MAPPING_ADDED', module: 'governance', recordId: documentId, recordName: documentId, newValue: result.rows[0] });
    return result.rows[0];
  }

  static async updateDocumentMapping(mappingId: string, status: 'approved' | 'rejected', user?: any): Promise<any> {
    const result = await query(`UPDATE requirement_document_links SET mapping_status = $1, reviewed_by = $2, reviewed_at = CURRENT_TIMESTAMP WHERE id = $3 RETURNING *`, [status, user?.userId || null, mappingId]);
    if (!result.rows[0]) throw new Error('Mapping not found');
    await logAuditTrail({ userId: user?.userId, userName: user?.fullName || 'System', userRole: user?.role || 'system', action: `DOCUMENT_MAPPING_${status.toUpperCase()}`, module: 'governance', recordId: result.rows[0].document_id, recordName: result.rows[0].document_id, newValue: result.rows[0] });
    return result.rows[0];
  }

  static async deleteDocumentMapping(mappingId: string, user?: any): Promise<void> {
    const result = await query(`DELETE FROM requirement_document_links WHERE id = $1 RETURNING *`, [mappingId]);
    if (result.rows[0]) await logAuditTrail({ userId: user?.userId, userName: user?.fullName || 'System', userRole: user?.role || 'system', action: 'DOCUMENT_MAPPING_REMOVED', module: 'governance', recordId: result.rows[0].document_id, recordName: result.rows[0].document_id, previousValue: result.rows[0] });
  }

  // =========================================================================
  // 1. DASHBOARD METRICS
  // =========================================================================
  static async getDashboardMetrics(): Promise<{
    ongoing_audits: Audit[];
    upcoming_activities: GovernanceActivity[];
    findings_metrics: {
      total: number;
      open: number;
      in_remediation: number;
      under_review: number;
      remediation_in_progress?: number;
      pending_verification?: number;
      closed: number;
      by_severity: { critical: number; high: number; medium: number; low: number };
    };
    policy_reviews: {
      due_soon: GrcDocument[];
      overdue: GrcDocument[];
      total_due_or_overdue: number;
    };
  }> {
    // 1. Ongoing audits ordered by proximity to target completion date
    const auditsRes = await query<Audit>(`
      SELECT a.*,
        CASE 
          WHEN COUNT(f.id) = 0 THEN 0
          ELSE ROUND((COUNT(CASE WHEN f.status = 'closed' THEN 1 END)::numeric / COUNT(f.id)::numeric) * 100)::int
        END as progress,
        json_build_object(
          'total', COUNT(f.id),
          'open', COUNT(CASE WHEN f.status = 'open' THEN 1 END),
          'remediation_in_progress', COUNT(CASE WHEN f.status = 'remediation_in_progress' THEN 1 END),
          'pending_verification', COUNT(CASE WHEN f.status = 'pending_verification' THEN 1 END),
          'closed', COUNT(CASE WHEN f.status = 'closed' THEN 1 END),
          'critical', COUNT(CASE WHEN f.severity = 'critical' AND f.status != 'closed' THEN 1 END),
          'high', COUNT(CASE WHEN f.severity = 'high' AND f.status != 'closed' THEN 1 END),
          'medium', COUNT(CASE WHEN f.severity = 'medium' AND f.status != 'closed' THEN 1 END),
          'low', COUNT(CASE WHEN f.severity = 'low' AND f.status != 'closed' THEN 1 END)
        ) as findings_count
      FROM audits a
      LEFT JOIN audit_findings f ON a.id = f.audit_id
      WHERE a.status IN ('in_progress', 'planned', 'under_review')
      GROUP BY a.id
      ORDER BY a.target_completion_date ASC
    `);

    // 2. Upcoming / Ongoing governance activities
    const activitiesRes = await query<GovernanceActivity>(`
      SELECT ga.*, d.title as related_document_title, d.document_number as related_document_number
      FROM governance_activities ga
      LEFT JOIN documents d ON ga.related_document_id = d.id
      WHERE ga.status IN ('upcoming', 'in_progress')
      ORDER BY ga.due_date ASC
      LIMIT 10
    `);

    // 3. Overall audit findings metrics
    const findingsRes = await query(`
      SELECT 
        COUNT(*)::int as total,
        COUNT(CASE WHEN status = 'open' THEN 1 END)::int as open,
        COUNT(CASE WHEN status = 'remediation_in_progress' THEN 1 END)::int as remediation_in_progress,
        COUNT(CASE WHEN status = 'pending_verification' THEN 1 END)::int as pending_verification,
        COUNT(CASE WHEN status = 'closed' THEN 1 END)::int as closed,
        COUNT(CASE WHEN severity = 'critical' THEN 1 END)::int as critical,
        COUNT(CASE WHEN severity = 'high' THEN 1 END)::int as high,
        COUNT(CASE WHEN severity = 'medium' THEN 1 END)::int as medium,
        COUNT(CASE WHEN severity = 'low' THEN 1 END)::int as low
      FROM audit_findings
    `);

    const findingsRow = findingsRes.rows[0] || { total: 0, open: 0, remediation_in_progress: 0, pending_verification: 0, closed: 0, critical: 0, high: 0, medium: 0, low: 0 };

    // 4. Policy reviews due soon or overdue (sourced relationally from Document Tracking)
    const docsRes = await query<GrcDocument>('SELECT * FROM documents WHERE status != \'archived\' ORDER BY end_date ASC');
    const dueSoonDocs: GrcDocument[] = [];
    const overdueDocs: GrcDocument[] = [];

    for (const doc of docsRes.rows) {
      const dynamicStatus = calculateDocumentStatus(doc.end_date);
      const enrichedDoc = { ...doc, status: dynamicStatus };
      if (dynamicStatus === 'due_soon') dueSoonDocs.push(enrichedDoc);
      if (dynamicStatus === 'overdue') overdueDocs.push(enrichedDoc);
    }

    return {
      ongoing_audits: auditsRes.rows,
      upcoming_activities: activitiesRes.rows,
      findings_metrics: {
        total: findingsRow.total,
        open: findingsRow.open,
        in_remediation: findingsRow.remediation_in_progress,
        under_review: findingsRow.pending_verification,
        remediation_in_progress: findingsRow.remediation_in_progress,
        pending_verification: findingsRow.pending_verification,
        closed: findingsRow.closed,
        by_severity: {
          critical: findingsRow.critical,
          high: findingsRow.high,
          medium: findingsRow.medium,
          low: findingsRow.low
        }
      },
      policy_reviews: {
        due_soon: dueSoonDocs,
        overdue: overdueDocs,
        total_due_or_overdue: dueSoonDocs.length + overdueDocs.length
      }
    };
  }

  // =========================================================================
  // 2. AUDITS & FINDINGS
  // =========================================================================
  static async listAudits(filters?: { search?: string; status?: string; type?: string }): Promise<Audit[]> {
    const isClean = (v?: string) => Boolean(v && v !== 'all' && v !== 'undefined' && v !== 'null' && v.trim() !== '');

    let sql = `
      SELECT a.*,
        CASE 
          WHEN COUNT(f.id) = 0 THEN 0
          ELSE ROUND((COUNT(CASE WHEN f.status = 'closed' THEN 1 END)::numeric / COUNT(f.id)::numeric) * 100)::int
        END as progress,
        json_build_object(
          'total', COUNT(f.id),
          'open', COUNT(CASE WHEN f.status = 'open' THEN 1 END),
          'remediation_in_progress', COUNT(CASE WHEN f.status = 'remediation_in_progress' THEN 1 END),
          'pending_verification', COUNT(CASE WHEN f.status = 'pending_verification' THEN 1 END),
          'closed', COUNT(CASE WHEN f.status = 'closed' THEN 1 END),
          'critical', COUNT(CASE WHEN f.severity = 'critical' AND f.status != 'closed' THEN 1 END),
          'high', COUNT(CASE WHEN f.severity = 'high' AND f.status != 'closed' THEN 1 END),
          'medium', COUNT(CASE WHEN f.severity = 'medium' AND f.status != 'closed' THEN 1 END),
          'low', COUNT(CASE WHEN f.severity = 'low' AND f.status != 'closed' THEN 1 END)
        ) as findings_count
      FROM audits a
      LEFT JOIN audit_findings f ON a.id = f.audit_id
      WHERE 1=1
    `;
    const params: any[] = [];
    let idx = 1;

    if (isClean(filters?.status)) {
      sql += ` AND a.status = $${idx++}`;
      params.push(filters!.status);
    }

    if (isClean(filters?.type)) {
      sql += ` AND a.audit_type = $${idx++}`;
      params.push(filters!.type);
    }

    if (isClean(filters?.search)) {
      sql += ` AND (a.name ILIKE $${idx} OR a.audit_code ILIKE $${idx} OR a.auditor ILIKE $${idx} OR a.audit_owner ILIKE $${idx})`;
      params.push(`%${filters!.search}%`);
      idx++;
    }

    sql += ' GROUP BY a.id ORDER BY a.target_completion_date ASC';

    const res = await query<Audit>(sql, params);
    return res.rows;
  }

  static async getAuditById(id: string): Promise<Audit & { findings: AuditFinding[] }> {
    const auditRes = await query<Audit>('SELECT * FROM audits WHERE id = $1', [id]);
    if (auditRes.rows.length === 0) {
      const err: any = new Error('Audit not found');
      err.statusCode = 404;
      throw err;
    }

    const findingsRes = await query<AuditFinding>(
      'SELECT * FROM audit_findings WHERE audit_id = $1 ORDER BY CASE severity WHEN \'critical\' THEN 1 WHEN \'high\' THEN 2 WHEN \'medium\' THEN 3 ELSE 4 END, due_date ASC',
      [id]
    );

    const findings = findingsRes.rows;
    const totalFindings = findings.length;
    const closedFindings = findings.filter(f => f.status === 'closed').length;
    const dynamicProgress = totalFindings > 0 ? Math.round((closedFindings / totalFindings) * 100) : 0;

    return {
      ...auditRes.rows[0],
      progress: dynamicProgress,
      findings
    };
  }

  static async createAudit(data: Partial<Audit>, user?: any): Promise<Audit> {
    validateAuditInput(data as Record<string, any>, true);
    return await withTransaction(async (client) => {
      const year = new Date().getFullYear();
      const sequenceKey = `audit:${year}`;
      const sequenceRes = await client.query<{ next_value: string }>(`
        INSERT INTO grc_number_sequences (sequence_key, next_value)
        VALUES ($1, 2)
        ON CONFLICT (sequence_key) DO UPDATE SET
          next_value = grc_number_sequences.next_value + 1,
          updated_at = CURRENT_TIMESTAMP
        RETURNING next_value
      `, [sequenceKey]);
      const sequenceNumber = Number(sequenceRes.rows[0].next_value) - 1;
      const auditCode = `AUD-${year}-${String(sequenceNumber).padStart(3, '0')}`;

      const res = await client.query<Audit>(`
      INSERT INTO audits (
        audit_code, name, audit_type, scope, auditor, owner_id, audit_owner,
        start_date, target_completion_date, status, progress, executive_summary, created_by, audit_year
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
      RETURNING *
    `, [
      auditCode,
      data.name,
      data.audit_type || 'internal',
      data.scope || '',
      data.auditor || '',
      data.owner_id || null,
      data.audit_owner || '',
      data.start_date,
      data.target_completion_date,
      data.status || 'planned',
      0,
      data.executive_summary || null,
      user?.userId || null,
      auditYearFrom(data.audit_year, data.start_date) ?? year
      ]);

      const created = res.rows[0];

      await logAuditTrail({
        userId: user?.userId,
        userName: user?.fullName || 'System',
        userRole: user?.role || 'system',
        action: 'CREATE',
        module: 'governance',
        recordId: created.id,
        recordName: created.audit_code,
        newValue: created
      });

      return created;
    });
  }

  static async updateAudit(id: string, updates: Partial<Audit>, user?: any): Promise<Audit> {
    const currentRes = await query<Audit>('SELECT * FROM audits WHERE id = $1', [id]);
    if (currentRes.rows.length === 0) {
      const err: any = new Error('Audit not found');
      err.statusCode = 404;
      throw err;
    }
    const current = currentRes.rows[0];
    validateAuditInput(updates as Record<string, any>, false, current);

    const res = await query<Audit>(`
      UPDATE audits SET
        name = COALESCE($1, name),
        audit_type = COALESCE($2, audit_type),
        scope = COALESCE($3, scope),
        auditor = COALESCE($4, auditor),
        owner_id = COALESCE($5, owner_id),
        audit_owner = COALESCE($6, audit_owner),
        start_date = COALESCE($7, start_date),
        target_completion_date = COALESCE($8, target_completion_date),
        actual_completion_date = COALESCE($9, actual_completion_date),
        status = COALESCE($10, status),
        progress = progress,
        executive_summary = COALESCE($11, executive_summary),
        audit_year = COALESCE($13, audit_year),
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $12
      RETURNING *
    `, [
      updates.name,
      updates.audit_type,
      updates.scope,
      updates.auditor,
      updates.owner_id,
      updates.audit_owner,
      updates.start_date,
      updates.target_completion_date,
      updates.actual_completion_date,
      updates.status,
      updates.executive_summary,
      id,
      auditYearFrom(updates.audit_year, null)
    ]);

    const updated = res.rows[0];

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'UPDATE',
      module: 'governance',
      recordId: id,
      recordName: updated.audit_code,
      previousValue: current,
      newValue: updated
    });

    return updated;
  }

  static async createFinding(auditId: string, data: Partial<AuditFinding>, user?: any): Promise<AuditFinding> {
    validateFindingInput(data as Record<string, any>, true);
    const validStatuses = ['open', 'remediation_in_progress', 'pending_verification', 'closed'];
    const status = data.status || 'open';
    if (!validStatuses.includes(status)) {
      const err: any = new Error(`Invalid finding status "${status}". Allowed values: ${validStatuses.join(', ')}`);
      err.statusCode = 400;
      throw err;
    }

    const auditRes = await query<{ audit_code: string }>('SELECT audit_code FROM audits WHERE id = $1', [auditId]);
    if (auditRes.rows.length === 0) {
      const err: any = new Error('Audit not found');
      err.statusCode = 404;
      throw err;
    }
    const auditCode = auditRes.rows[0].audit_code || 'AUD';
    const sequenceRes = await query<{ next_value: string }>(`
      INSERT INTO grc_number_sequences (sequence_key, next_value)
      VALUES ($1, 2)
      ON CONFLICT (sequence_key) DO UPDATE SET
        next_value = grc_number_sequences.next_value + 1,
        updated_at = CURRENT_TIMESTAMP
      RETURNING next_value
    `, [`finding:${auditId}`]);
    const findingCode = `${auditCode}-FND-${String(Number(sequenceRes.rows[0].next_value) - 1).padStart(3, '0')}`;

    const res = await query<AuditFinding>(`
      INSERT INTO audit_findings (
        audit_id, finding_code, title, description, severity, recommendation,
        remediation_plan, owner_id, responsible_owner, due_date, status, supporting_evidence, actions_done, governance_remarks, document_reference, responsible_bu
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
      RETURNING *
    `, [
      auditId,
      findingCode,
      data.title,
      data.description,
      data.severity ?? 'medium',
      data.recommendation,
      data.remediation_plan || null,
      data.owner_id || null,
      data.responsible_owner || 'Unassigned',
      data.due_date,
      status,
      data.supporting_evidence || null,
      data.actions_done || null,
      data.governance_remarks || null,
      data.document_reference || null,
      data.responsible_bu || null
    ]);

    const created = res.rows[0];

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'CREATE_FINDING',
      module: 'governance',
      recordId: created.id,
      recordName: `${created.finding_code}: ${created.title}`,
      newValue: created
    });

    return created;
  }

  static async updateFinding(id: string, updates: Partial<AuditFinding>, user?: any): Promise<AuditFinding> {
    const currentRes = await query<AuditFinding>('SELECT * FROM audit_findings WHERE id = $1', [id]);
    if (currentRes.rows.length === 0) {
      const err: any = new Error('Finding not found');
      err.statusCode = 404;
      throw err;
    }
    const current = currentRes.rows[0];

    validateFindingInput(updates as Record<string, any>, false);
    const validStatuses = ['open', 'remediation_in_progress', 'pending_verification', 'closed'];
    if (updates.status && !validStatuses.includes(updates.status)) {
      const err: any = new Error(`Invalid finding status "${updates.status}". Allowed values: ${validStatuses.join(', ')}`);
      err.statusCode = 400;
      throw err;
    }

    const isClosed = updates.status === 'closed';
    const closureDate = isClosed 
      ? (current.closure_date || new Date().toISOString().split('T')[0]) 
      : (updates.status ? null : current.closure_date);

    const res = await query<AuditFinding>(`
      UPDATE audit_findings SET
        title = COALESCE($1, title),
        description = COALESCE($2, description),
        severity = COALESCE($3, severity),
        recommendation = COALESCE($4, recommendation),
        remediation_plan = COALESCE($5, remediation_plan),
        owner_id = COALESCE($6, owner_id),
        responsible_owner = COALESCE($7, responsible_owner),
        due_date = COALESCE($8, due_date),
        status = COALESCE($9, status),
        supporting_evidence = COALESCE($10, supporting_evidence),
        actions_done = COALESCE($11, actions_done),
        governance_remarks = COALESCE($12, governance_remarks),
        document_reference = COALESCE($13, document_reference),
        closure_date = $14,
        responsible_bu = COALESCE($16, responsible_bu),
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $15
      RETURNING *
    `, [
      updates.title,
      updates.description,
      updates.severity,
      updates.recommendation,
      updates.remediation_plan,
      updates.owner_id,
      updates.responsible_owner,
      updates.due_date,
      updates.status,
      updates.supporting_evidence,
      updates.actions_done,
      updates.governance_remarks,
      updates.document_reference,
      closureDate,
      id,
      updates.responsible_bu
    ]);

    const updated = res.rows[0];

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'UPDATE_FINDING',
      module: 'governance',
      recordId: id,
      recordName: updated.finding_code,
      previousValue: current,
      newValue: updated
    });

    return updated;
  }

  // =========================================================================
  // 3. GOVERNANCE ACTIVITIES
  // =========================================================================
  static async listActivities(filters?: { search?: string; status?: string; type?: string }): Promise<GovernanceActivity[]> {
    const isClean = (v?: string) => Boolean(v && v !== 'all' && v !== 'undefined' && v !== 'null' && v.trim() !== '');

    let sql = `
      SELECT ga.*, d.title as related_document_title, d.document_number as related_document_number,
        a.audit_code as related_audit_code, a.name as related_audit_name,
        primary_link.entity_type as primary_link_type,
        primary_link.entity_id as primary_link_id,
        COALESCE(linked_audit.audit_code, linked_risk.risk_code, linked_deviation.deviation_code,
          linked_document.document_number, linked_framework.code,
          linked_requirement_framework.code || ' ' || linked_requirement.clause_number) as primary_link_code,
        COALESCE(linked_audit.name, linked_risk.risk_name, linked_deviation.system_name,
          linked_document.title, linked_framework.name, linked_requirement.title) as primary_link_label,
        CASE
          WHEN ga.status = 'completed' THEN 'completed'
          WHEN ga.due_date < CURRENT_DATE THEN 'overdue'
          ELSE ga.status
        END AS display_status
      FROM governance_activities ga
      LEFT JOIN documents d ON ga.related_document_id = d.id
      LEFT JOIN audits a ON ga.related_audit_id = a.id
      LEFT JOIN LATERAL (
        SELECT entity_type, entity_id
        FROM governance_activity_links
        WHERE activity_id = ga.id AND relationship_type = 'primary'
        LIMIT 1
      ) primary_link ON TRUE
      LEFT JOIN audits linked_audit ON primary_link.entity_type = 'audit' AND linked_audit.id = primary_link.entity_id
      LEFT JOIN risks linked_risk ON primary_link.entity_type = 'risk' AND linked_risk.id = primary_link.entity_id
      LEFT JOIN risk_deviations linked_deviation ON primary_link.entity_type = 'risk_deviation' AND linked_deviation.id = primary_link.entity_id
      LEFT JOIN documents linked_document ON primary_link.entity_type = 'document' AND linked_document.id = primary_link.entity_id
      LEFT JOIN frameworks linked_framework ON primary_link.entity_type = 'framework' AND linked_framework.id = primary_link.entity_id
      LEFT JOIN framework_requirements linked_requirement ON primary_link.entity_type = 'framework_requirement' AND linked_requirement.id = primary_link.entity_id
      LEFT JOIN frameworks linked_requirement_framework ON linked_requirement.framework_id = linked_requirement_framework.id
      WHERE 1=1
    `;
    const params: any[] = [];
    let idx = 1;

    if (isClean(filters?.status)) {
      sql += ` AND ga.status = $${idx++}`;
      params.push(filters!.status);
    }

    if (isClean(filters?.type)) {
      sql += ` AND ga.activity_type = $${idx++}`;
      params.push(filters!.type);
    }

    if (isClean(filters?.search)) {
      sql += ` AND (ga.name ILIKE $${idx} OR ga.owner ILIKE $${idx} OR ga.description ILIKE $${idx})`;
      params.push(`%${filters!.search}%`);
      idx++;
    }

    sql += ' ORDER BY ga.due_date ASC';

    const res = await query<GovernanceActivity>(sql, params);
    return res.rows;
  }

  static async getActivityById(id: string): Promise<GovernanceActivity> {
    const res = await query<GovernanceActivity>('SELECT * FROM governance_activities WHERE id = $1', [id]);
    if (res.rows.length === 0) {
      const err: any = new Error('Activity not found');
      err.statusCode = 404;
      throw err;
    }
    return res.rows[0];
  }

  static async searchLinkableRecords(entityType: GovernanceActivityLinkEntityType, search?: string): Promise<Array<{ id: string; code: string; label: string }>> {
    const term = `%${(search || '').trim()}%`;
    const queries: Partial<Record<GovernanceActivityLinkEntityType, string>> = {
      audit: `SELECT id, audit_code AS code, name AS label FROM audits WHERE audit_code ILIKE $1 OR name ILIKE $1 ORDER BY audit_code LIMIT 50`,
      risk: `SELECT id, risk_code AS code, risk_name AS label FROM risks WHERE risk_code ILIKE $1 OR risk_name ILIKE $1 ORDER BY risk_code LIMIT 50`,
      risk_deviation: `SELECT id, deviation_code AS code, system_name AS label FROM risk_deviations WHERE deviation_code ILIKE $1 OR system_name ILIKE $1 ORDER BY deviation_code LIMIT 50`,
      document: `SELECT id, document_number AS code, title AS label FROM documents WHERE document_number ILIKE $1 OR title ILIKE $1 ORDER BY document_number LIMIT 50`,
      framework: `SELECT id, code, name AS label FROM frameworks WHERE code ILIKE $1 OR name ILIKE $1 ORDER BY code LIMIT 50`,
      framework_requirement: `SELECT fr.id, f.code || ' ' || fr.clause_number AS code, fr.title AS label FROM framework_requirements fr JOIN frameworks f ON f.id = fr.framework_id WHERE fr.clause_number ILIKE $1 OR fr.title ILIKE $1 OR f.code ILIKE $1 ORDER BY f.code, fr.clause_number LIMIT 50`
    };
    const sql = queries[entityType];
    if (!sql) {
      const error: any = new Error('Unsupported related record module');
      error.statusCode = 400;
      throw error;
    }
    return (await query<{ id: string; code: string; label: string }>(sql, [term])).rows;
  }

  private static async createActivityLinks(activityId: string, links: GovernanceActivityLink[], user?: any): Promise<void> {
    if (links.filter((link) => link.relationship_type === 'primary').length > 1) {
      throw new Error('An activity can have only one primary related record');
    }
    for (const link of links) {
      await query(`INSERT INTO governance_activity_links (activity_id, entity_type, entity_id, relationship_type, created_by)
        VALUES ($1, $2, $3, $4, $5)`, [activityId, link.entity_type, link.entity_id, link.relationship_type, user?.userId || null]);
    }
  }

  static async createActivity(data: Partial<GovernanceActivity>, user?: any): Promise<GovernanceActivity> {
    const res = await query<GovernanceActivity>(`
      INSERT INTO governance_activities (
        name, activity_type, description, owner_id, owner,
        start_date, due_date, frequency, status, related_document_id, related_audit_id, outcome, follow_up_information,
        recurrence_series_id, occurrence_number, is_recurring
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, gen_random_uuid(), 1, $14)
      RETURNING *
    `, [
      data.name,
      data.activity_type || null,
      data.description || null,
      data.owner_id || null,
      data.owner || 'GRC Team',
      data.start_date,
      data.due_date,
      data.frequency || 'annual',
      data.status || 'upcoming',
      data.related_document_id || null,
      data.related_audit_id || null,
      data.outcome || null,
      data.follow_up_information || null,
      (data.frequency || 'annual') !== 'ad_hoc'
    ]);

    const created = res.rows[0];
    const links = (data as any).related_links as GovernanceActivityLink[] | undefined;
    if (links) await this.createActivityLinks(created.id, links, user);

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'CREATE_ACTIVITY',
      module: 'governance',
      recordId: created.id,
      recordName: created.name,
      newValue: created
    });

    return created;
  }

  static async updateActivity(id: string, updates: Partial<GovernanceActivity>, user?: any): Promise<GovernanceActivity> {
    const { current, updated, createdOccurrence } = await withTransaction(async (client) => {
      const currentRes = await client.query<GovernanceActivity>('SELECT * FROM governance_activities WHERE id = $1 FOR UPDATE', [id]);
      if (currentRes.rows.length === 0) {
        const err: any = new Error('Activity not found');
        err.statusCode = 404;
        throw err;
      }
      const current = currentRes.rows[0];
      const relatedAuditId = updates.related_audit_id === undefined
        ? current.related_audit_id
        : updates.related_audit_id || null;

      const res = await client.query<GovernanceActivity>(`
      UPDATE governance_activities SET
        name = COALESCE($1, name),
        activity_type = CASE WHEN $2::text IS NOT NULL THEN $2 ELSE activity_type END,
        description = COALESCE($3, description),
        owner_id = COALESCE($4, owner_id),
        owner = COALESCE($5, owner),
        start_date = COALESCE($6, start_date),
        due_date = COALESCE($7, due_date),
        frequency = COALESCE($8, frequency),
        status = COALESCE($9, status),
        related_document_id = COALESCE($10, related_document_id),
        related_audit_id = $11,
        outcome = COALESCE($12, outcome),
        follow_up_information = COALESCE($13, follow_up_information),
        completion_date = CASE
          WHEN $9 = 'completed' AND status <> 'completed' THEN CURRENT_DATE
          ELSE completion_date
        END,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $14
      RETURNING *
      `, [
      updates.name,
      updates.activity_type !== undefined ? updates.activity_type : null,
      updates.description,
      updates.owner_id,
      updates.owner,
      updates.start_date,
      updates.due_date,
      updates.frequency,
      updates.status,
      updates.related_document_id,
      relatedAuditId,
      updates.outcome,
      updates.follow_up_information,
      id
      ]);
      const updated = res.rows[0];
      const links = (updates as any).related_links as GovernanceActivityLink[] | undefined;
      if (links) {
        if (links.filter((link) => link.relationship_type === 'primary').length > 1) {
          throw new Error('An activity can have only one primary related record');
        }
        await client.query('DELETE FROM governance_activity_links WHERE activity_id = $1', [id]);
        for (const link of links) {
          await client.query(`INSERT INTO governance_activity_links (activity_id, entity_type, entity_id, relationship_type, created_by)
            VALUES ($1, $2, $3, $4, $5)`, [id, link.entity_type, link.entity_id, link.relationship_type, user?.userId || null]);
        }
      }
      let createdOccurrence: GovernanceActivity | undefined;

      if (current.status !== 'completed' && updated.status === 'completed' && updated.is_recurring) {
        const nextDueDate = calculateNextOccurrenceDate(updated.due_date, updated.frequency);
        const nextRes = await client.query<GovernanceActivity>(`
          INSERT INTO governance_activities (
            name, activity_type, description, owner_id, owner, start_date, due_date,
            frequency, status, related_document_id, related_audit_id, recurrence_series_id,
            previous_occurrence_id, occurrence_number, is_recurring
          )
          SELECT name, activity_type, description, owner_id, owner, $2::date,
            $3::date, frequency, 'upcoming', related_document_id, related_audit_id,
            recurrence_series_id, id, occurrence_number + 1, TRUE
          FROM governance_activities
          WHERE id = $1
          RETURNING *
        `, [id, updated.due_date, nextDueDate]);
        createdOccurrence = nextRes.rows[0];
        await client.query(`INSERT INTO governance_activity_links (activity_id, entity_type, entity_id, relationship_type, created_by)
          SELECT $2, entity_type, entity_id, relationship_type, created_by
          FROM governance_activity_links WHERE activity_id = $1`, [id, createdOccurrence.id]);
      }

      return { current, updated, createdOccurrence };
    });

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: updated.status === 'completed' && current.status !== 'completed' ? 'COMPLETE_GOVERNANCE_ACTIVITY' : 'UPDATE_ACTIVITY',
      module: 'governance',
      recordId: id,
      recordName: updated.name,
      previousValue: current,
      newValue: updated
    });

    if (createdOccurrence) {
      await logAuditTrail({
        userId: user?.userId,
        userName: user?.fullName || 'System',
        userRole: user?.role || 'system',
        action: 'CREATE_RECURRING_ACTIVITY_OCCURRENCE',
        module: 'governance',
        recordId: createdOccurrence.id,
        recordName: createdOccurrence.name,
        newValue: createdOccurrence
      });
    }

    return updated;
  }

  // =========================================================================
  // =========================================================================
  // 4. POLICY GOVERNANCE (Human-in-the-Loop Lifecycle & Mappings)
  // =========================================================================
  static async listPolicyDrafts(): Promise<PolicyDraft[]> {
    const res = await query<PolicyDraft>(`
      SELECT 
        p.*,
        p.author_name as owner_name,
        COALESCE(p.workflow_stage, p.status) as workflow_stage
      FROM policy_drafts p 
      ORDER BY p.updated_at DESC
    `);
    return res.rows;
  }

  static async getPolicyDraftById(id: string): Promise<any> {
    const res = await query<PolicyDraft>('SELECT * FROM policy_drafts WHERE id = $1', [id]);
    if (res.rows.length === 0) {
      const err: any = new Error('Policy record not found');
      err.statusCode = 404;
      throw err;
    }
    const policy = res.rows[0];

    // Fetch versions
    const versionsRes = await query(
      'SELECT * FROM policy_versions WHERE policy_id = $1 ORDER BY created_at DESC',
      [id]
    );

    // Fetch framework mappings
    const mappingsRes = await query(`
      SELECT 
        pfm.id,
        pfm.policy_id,
        pfm.requirement_id,
        pfm.mapping_status,
        pfm.is_ai_suggested,
        pfm.notes,
        pfm.created_at,
        fr.clause_number,
        fr.title as requirement_title,
        f.name as framework_name,
        f.code as framework_code
      FROM policy_framework_mappings pfm
      JOIN framework_requirements fr ON pfm.requirement_id = fr.id
      JOIN frameworks f ON fr.framework_id = f.id
      WHERE pfm.policy_id = $1
      ORDER BY fr.clause_number ASC
    `, [id]);

    // Fetch activities
    const activitiesRes = await query(
      'SELECT * FROM policy_activities WHERE policy_id = $1 ORDER BY created_at DESC',
      [id]
    );

    return {
      ...policy,
      versions: versionsRes.rows,
      mappings: mappingsRes.rows,
      activities: activitiesRes.rows
    };
  }

  static async createPolicyDraft(data: Partial<PolicyDraft> & { creation_mode?: string }, user?: any): Promise<PolicyDraft> {
    return await withTransaction(async (client) => {
      // Auto-assign document number if not supplied
      let docNumber = data.document_number?.trim();
      if (!docNumber) {
        const sequenceRes = await client.query<{ next_value: string }>(`
          INSERT INTO grc_number_sequences (sequence_key, next_value)
          VALUES ('document:POL:CYBER', 2)
          ON CONFLICT (sequence_key) DO UPDATE SET
            next_value = grc_number_sequences.next_value + 1,
            updated_at = CURRENT_TIMESTAMP
          RETURNING next_value
        `);
        docNumber = `POL-CYBER-${String(Number(sequenceRes.rows[0].next_value) - 1).padStart(3, '0')}`;
      }

      const effectiveDate = data.effective_date || new Date().toISOString().split('T')[0];
      let nextReviewDate = data.next_review_date;
      if (!nextReviewDate) {
        const nextDate = new Date();
        nextDate.setFullYear(nextDate.getFullYear() + 1);
        nextReviewDate = nextDate.toISOString().split('T')[0];
      }

      const initialContent = data.reviewed_content || data.generated_content || '# ' + data.title + '\n\nPolicy content details here.';
      const status = data.status || 'draft';
      const workflowStage = status === 'under_review' ? 'under_review' : 'draft';

      const res = await client.query<PolicyDraft>(`
        INSERT INTO policy_drafts (
          document_number, title, policy_type, category, context_prompt, generated_content, reviewed_content,
          version, status, workflow_stage, author_id, author_name, reviewer_name, approver_name,
          effective_date, next_review_date, review_frequency, file_path, file_name, file_size, file_mime_type, notes
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22)
        RETURNING *
      `, [
        docNumber,
        data.title,
        data.policy_type || 'policy',
        data.category || 'Information Security',
        data.context_prompt || null,
        data.generated_content || null,
        initialContent,
        data.version || '1.0',
        status,
        workflowStage,
        user?.userId || null,
        data.author_name || user?.fullName || 'Policy Owner',
        data.reviewer_name || null,
        data.approver_name || null,
        effectiveDate,
        nextReviewDate,
        data.review_frequency || 'annual',
        data.file_path || null,
        data.file_name || null,
        data.file_size || null,
        data.file_mime_type || null,
        data.notes || null
      ]);

      const created = res.rows[0];

      // Record initial version in policy_versions
      await client.query(`
        INSERT INTO policy_versions (policy_id, version, content, change_summary, author_name, status)
        VALUES ($1, $2, $3, $4, $5, $6)
      `, [
        created.id,
        created.version,
        initialContent,
        'Initial policy creation (' + (data.creation_mode || 'manual') + ')',
        created.author_name,
        created.status
      ]);

      // Record in policy_activities
      await client.query(`
        INSERT INTO policy_activities (policy_id, action, user_id, user_name, details)
        VALUES ($1, $2, $3, $4, $5)
      `, [
        created.id,
        'POLICY_CREATED',
        user?.userId || null,
        user?.fullName || 'System',
        `Policy created as ${created.status} [${created.document_number} - ${created.title}]`
      ]);

      if (created.status === 'under_review') {
        await client.query(`
          INSERT INTO policy_activities (policy_id, action, user_id, user_name, details)
          VALUES ($1, $2, $3, $4, $5)
        `, [
          created.id,
          'SUBMITTED_FOR_REVIEW',
          user?.userId || null,
          user?.fullName || 'System',
          `Submitted directly for review to ${created.reviewer_name || 'Assigned Reviewer'}`
        ]);
      }

      await logAuditTrail({
        userId: user?.userId,
        userName: user?.fullName || 'System',
        userRole: user?.role || 'system',
        action: 'CREATE_POLICY',
        module: 'governance',
        recordId: created.id,
        recordName: `${created.document_number} - ${created.title}`,
        newValue: created
      });

      return created;
    });
  }

  static async updatePolicyDraft(id: string, updates: Partial<PolicyDraft>, user?: any): Promise<PolicyDraft> {
    const currentRes = await query<PolicyDraft>('SELECT * FROM policy_drafts WHERE id = $1', [id]);
    if (currentRes.rows.length === 0) {
      const err: any = new Error('Policy draft not found');
      err.statusCode = 404;
      throw err;
    }
    const current = currentRes.rows[0];

    const res = await query<PolicyDraft>(`
      UPDATE policy_drafts SET
        title = COALESCE($1, title),
        document_number = COALESCE($2, document_number),
        policy_type = COALESCE($3, policy_type),
        category = COALESCE($4, category),
        context_prompt = COALESCE($5, context_prompt),
        generated_content = COALESCE($6, generated_content),
        reviewed_content = COALESCE($7, reviewed_content),
        version = COALESCE($8, version),
        status = COALESCE($9, status),
        workflow_stage = COALESCE($10, workflow_stage),
        author_name = COALESCE($11, author_name),
        reviewer_name = COALESCE($12, reviewer_name),
        approver_name = COALESCE($13, approver_name),
        effective_date = COALESCE($14, effective_date),
        next_review_date = COALESCE($15, next_review_date),
        review_frequency = COALESCE($16, review_frequency),
        reviewer_decision = COALESCE($17, reviewer_decision),
        reviewer_comments = COALESCE($18, reviewer_comments),
        approver_decision = COALESCE($19, approver_decision),
        approver_comments = COALESCE($20, approver_comments),
        notes = COALESCE($21, notes),
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $22
      RETURNING *
    `, [
      updates.title,
      updates.document_number,
      updates.policy_type,
      updates.category,
      updates.context_prompt,
      updates.generated_content,
      updates.reviewed_content,
      updates.version,
      updates.status,
      updates.workflow_stage,
      updates.author_name,
      updates.reviewer_name,
      updates.approver_name,
      updates.effective_date,
      updates.next_review_date,
      updates.review_frequency,
      updates.reviewer_decision,
      updates.reviewer_comments,
      updates.approver_decision,
      updates.approver_comments,
      updates.notes,
      id
    ]);

    const updated = res.rows[0];

    await query(`
      INSERT INTO policy_activities (policy_id, action, user_id, user_name, details)
      VALUES ($1, $2, $3, $4, $5)
    `, [
      id,
      'POLICY_EDITED',
      user?.userId || null,
      user?.fullName || 'System',
      'Policy metadata or content updated'
    ]);

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'UPDATE_POLICY',
      module: 'governance',
      recordId: id,
      recordName: updated.title,
      previousValue: current,
      newValue: updated
    });

    return updated;
  }

  static async submitPolicyForReview(id: string, user?: any): Promise<PolicyDraft> {
    const res = await query<PolicyDraft>(`
      UPDATE policy_drafts SET
        status = 'under_review',
        workflow_stage = 'under_review',
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $1
      RETURNING *
    `, [id]);
    if (res.rows.length === 0) throw policyNotFound();
    const policy = res.rows[0];

    await query(`
      INSERT INTO policy_activities (policy_id, action, user_id, user_name, details)
      VALUES ($1, $2, $3, $4, $5)
    `, [
      id,
      'SUBMITTED_FOR_REVIEW',
      user?.userId || null,
      user?.fullName || 'System',
      `Policy submitted for review to ${policy.reviewer_name || 'Assigned Reviewer'}`
    ]);

    await logPolicyWorkflow('SUBMIT_POLICY_FOR_REVIEW', policy, user);
    return policy;
  }

  static async requestPolicyChanges(id: string, comments: string, user?: any): Promise<PolicyDraft> {
    const res = await query<PolicyDraft>(`
      UPDATE policy_drafts SET
        status = 'draft',
        workflow_stage = 'draft',
        reviewer_decision = 'changes_requested',
        reviewer_comments = $1,
        review_date = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $2
      RETURNING *
    `, [comments, id]);
    if (res.rows.length === 0) throw policyNotFound();

    await query(`
      INSERT INTO policy_activities (policy_id, action, user_id, user_name, details)
      VALUES ($1, $2, $3, $4, $5)
    `, [
      id,
      'CHANGES_REQUESTED',
      user?.userId || null,
      user?.fullName || 'Reviewer',
      `Changes requested by reviewer: ${comments}`
    ]);

    await logPolicyWorkflow('REQUEST_POLICY_CHANGES', res.rows[0], user, { comments });
    return res.rows[0];
  }

  static async approvePolicy(id: string, comments?: string, user?: any): Promise<{ draft: PolicyDraft; document: GrcDocument }> {
    return await withTransaction(async (client) => {
      const draftRes = await client.query<PolicyDraft>('SELECT * FROM policy_drafts WHERE id = $1 FOR UPDATE', [id]);
      if (draftRes.rows.length === 0) throw policyNotFound();
      const draft = draftRes.rows[0];

      const docNumber = draft.document_number || `POL-CYBER-${Date.now().toString().slice(-4)}`;
      const startDate = draft.effective_date || new Date().toISOString().split('T')[0];
      const endDate = draft.next_review_date || new Date(Date.now() + 365 * 24 * 3600 * 1000).toISOString().split('T')[0];

      // Upsert into documents table (linked rather than duplicating records)
      let docRes;
      if (draft.linked_document_id) {
        docRes = await client.query<GrcDocument>(`
          UPDATE documents SET
            title = $1,
            document_number = $2,
            document_type = $3,
            department = $4,
            owner_name = $5,
            version = $6,
            status = 'active',
            start_date = $7,
            end_date = $8,
            content_summary = $9,
            file_content_text = $10,
            file_path = $11,
            file_name = $12,
            file_size = $13,
            file_mime_type = $14,
            updated_at = CURRENT_TIMESTAMP
          WHERE id = $15
          RETURNING *
        `, [
          draft.title,
          docNumber,
          draft.policy_type,
          draft.category,
          draft.author_name,
          draft.version,
          startDate,
          endDate,
          `Approved policy: ${draft.title}. Category: ${draft.category}.`,
          draft.reviewed_content || draft.generated_content,
          draft.file_path,
          draft.file_name,
          draft.file_size,
          draft.file_mime_type,
          draft.linked_document_id
        ]);
      } else {
        docRes = await client.query<GrcDocument>(`
          INSERT INTO documents (
            title, document_number, document_type, department, owner_id, owner_name,
            version, status, renewal_duration_months, start_date, end_date,
            content_summary, file_content_text, file_path, file_name, file_size, file_mime_type, created_by, updated_by
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'active', 12, $8, $9, $10, $11, $12, $13, $14, $15, $16, $16)
          ON CONFLICT (document_number) DO UPDATE SET
            title = EXCLUDED.title,
            version = EXCLUDED.version,
            status = 'active',
            file_content_text = EXCLUDED.file_content_text,
            updated_at = CURRENT_TIMESTAMP
          RETURNING *
        `, [
          draft.title,
          docNumber,
          draft.policy_type,
          draft.category,
          draft.author_id,
          draft.author_name,
          draft.version,
          startDate,
          endDate,
          `Approved policy: ${draft.title}. Category: ${draft.category}.`,
          draft.reviewed_content || draft.generated_content,
          draft.file_path,
          draft.file_name,
          draft.file_size,
          draft.file_mime_type,
          user?.userId || null
        ]);
      }

      const document = docRes.rows[0];

      // Update policy draft status to approved
      const updatedDraftRes = await client.query<PolicyDraft>(`
        UPDATE policy_drafts SET
          status = 'approved',
          workflow_stage = 'approved',
          approver_decision = 'approved',
          approver_comments = $1,
          approval_date = CURRENT_TIMESTAMP,
          approver_name = COALESCE(approver_name, $2),
          linked_document_id = $3,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = $4
        RETURNING *
      `, [
        comments || 'Approved for publication',
        user?.fullName || 'Approver',
        document.id,
        id
      ]);

      const approvedDraft = updatedDraftRes.rows[0];

      await client.query(`
        INSERT INTO document_governance (document_id, governance_status, approver_id, approved_at, approval_comments)
        VALUES ($1, 'approved', $2, CURRENT_TIMESTAMP, $3)
        ON CONFLICT (document_id) DO UPDATE SET
          governance_status = 'approved', approver_id = EXCLUDED.approver_id,
          approved_at = CURRENT_TIMESTAMP, approval_comments = EXCLUDED.approval_comments,
          updated_at = CURRENT_TIMESTAMP
      `, [document.id, user?.userId || null, comments || 'Approved for publication']);

      // Record approved version in policy_versions
      await client.query(`
        INSERT INTO policy_versions (policy_id, version, content, change_summary, author_name, status, approver_name)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
      `, [
        id,
        approvedDraft.version,
        approvedDraft.reviewed_content || approvedDraft.generated_content,
        comments || 'Formally approved and published to Document Tracking',
        approvedDraft.author_name,
        'approved',
        user?.fullName || 'Approver'
      ]);

      // Record activity
      await client.query(`
        INSERT INTO policy_activities (policy_id, action, user_id, user_name, details)
        VALUES ($1, $2, $3, $4, $5)
      `, [
        id,
        'APPROVED_AND_PUBLISHED',
        user?.userId || null,
        user?.fullName || 'Approver',
        `Policy formally approved and published to Master Document Register as ${document.document_number}`
      ]);

      await logAuditTrail({
        userId: user?.userId,
        userName: user?.fullName || 'System',
        userRole: user?.role || 'system',
        action: 'APPROVE_POLICY',
        module: 'governance',
        recordId: id,
        recordName: `${approvedDraft.document_number} - ${approvedDraft.title}`,
        newValue: { draft: approvedDraft, document }
      });

      return { draft: approvedDraft, document };
    });
  }

  static async rejectPolicy(id: string, comments: string, user?: any): Promise<PolicyDraft> {
    const res = await query<PolicyDraft>(`
      UPDATE policy_drafts SET
        status = 'draft',
        workflow_stage = 'draft',
        approver_decision = 'rejected',
        approver_comments = $1,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $2
      RETURNING *
    `, [comments, id]);
    if (res.rows.length === 0) throw policyNotFound();

    await query(`
      INSERT INTO policy_activities (policy_id, action, user_id, user_name, details)
      VALUES ($1, $2, $3, $4, $5)
    `, [
      id,
      'POLICY_REJECTED',
      user?.userId || null,
      user?.fullName || 'Approver',
      `Policy rejected by approver: ${comments}`
    ]);

    await logPolicyWorkflow('REJECT_POLICY', res.rows[0], user, { comments });
    return res.rows[0];
  }

  static async startNewRevision(id: string, changeSummary: string, user?: any): Promise<PolicyDraft> {
    let previousVersion = '';
    const revised = await withTransaction(async (client) => {
      const currentRes = await client.query<PolicyDraft>('SELECT * FROM policy_drafts WHERE id = $1 FOR UPDATE', [id]);
      if (currentRes.rows.length === 0) throw policyNotFound();
      const current = currentRes.rows[0];
      previousVersion = current.version;

      // Calculate next version, e.g. 1.0 -> 1.1 or 2.0
      const verParts = current.version.split('.');
      const nextVer = verParts.length === 2 
        ? `${verParts[0]}.${parseInt(verParts[1] || '0', 10) + 1}`
        : `${current.version}.1`;

      // Save previous version in version history
      await client.query(`
        INSERT INTO policy_versions (policy_id, version, content, change_summary, author_name, status, approver_name)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
      `, [
        id,
        current.version,
        current.reviewed_content || current.generated_content,
        changeSummary || 'Snapshot before new revision',
        current.author_name,
        current.status,
        current.approver_name
      ]);

      const res = await client.query<PolicyDraft>(`
        UPDATE policy_drafts SET
          version = $1,
          status = 'draft',
          workflow_stage = 'draft',
          reviewer_decision = NULL,
          reviewer_comments = NULL,
          approver_decision = NULL,
          approver_comments = NULL,
          approval_date = NULL,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = $2
        RETURNING *
      `, [nextVer, id]);

      await client.query(`
        INSERT INTO policy_activities (policy_id, action, user_id, user_name, details)
        VALUES ($1, $2, $3, $4, $5)
      `, [
        id,
        'NEW_VERSION_CREATED',
        user?.userId || null,
        user?.fullName || 'System',
        `New policy revision ${nextVer} initiated. Summary: ${changeSummary || 'Revision started'}`
      ]);

      return res.rows[0];
    });
    await logPolicyWorkflow('START_POLICY_REVISION', revised, user, { previous_version: previousVersion, change_summary: changeSummary });
    return revised;
  }

  // =========================================================================
  // Policy Framework Mappings
  // =========================================================================
  static async addPolicyMapping(policyId: string, requirementId: string, isAiSuggested = false, notes?: string, user?: any): Promise<any> {
    const res = await query(`
      INSERT INTO policy_framework_mappings (policy_id, requirement_id, is_ai_suggested, mapping_status, notes)
      VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (policy_id, requirement_id) DO UPDATE SET
        mapping_status = EXCLUDED.mapping_status,
        notes = EXCLUDED.notes
      RETURNING *
    `, [policyId, requirementId, isAiSuggested, isAiSuggested ? 'suggested' : 'approved', notes || null]);

    await query(`
      INSERT INTO policy_activities (policy_id, action, user_id, user_name, details)
      VALUES ($1, $2, $3, $4, $5)
    `, [
      policyId,
      isAiSuggested ? 'AI_MAPPING_SUGGESTED' : 'MAPPING_ADDED',
      user?.userId || null,
      user?.fullName || 'System',
      `Framework requirement mapping added (${isAiSuggested ? 'AI Suggested' : 'Manual'})`
    ]);

    return res.rows[0];
  }

  static async updateMappingStatus(mappingId: string, status: 'approved' | 'rejected', user?: any): Promise<any> {
    const res = await query(`
      UPDATE policy_framework_mappings SET
        mapping_status = $1
      WHERE id = $2
      RETURNING *
    `, [status, mappingId]);
    if (res.rows.length === 0) throw new Error('Mapping not found');
    const mapping = res.rows[0];

    await query(`
      INSERT INTO policy_activities (policy_id, action, user_id, user_name, details)
      VALUES ($1, $2, $3, $4, $5)
    `, [
      mapping.policy_id,
      status === 'approved' ? 'MAPPING_APPROVED' : 'MAPPING_REJECTED',
      user?.userId || null,
      user?.fullName || 'System',
      `Mapping status updated to ${status}`
    ]);

    return mapping;
  }

  static async deletePolicyMapping(mappingId: string, user?: any): Promise<void> {
    const current = await query('SELECT * FROM policy_framework_mappings WHERE id = $1', [mappingId]);
    if (current.rows.length > 0) {
      await query('DELETE FROM policy_framework_mappings WHERE id = $1', [mappingId]);
      await query(`
        INSERT INTO policy_activities (policy_id, action, user_id, user_name, details)
        VALUES ($1, $2, $3, $4, $5)
      `, [
        current.rows[0].policy_id,
        'MAPPING_REMOVED',
        user?.userId || null,
        user?.fullName || 'System',
        'Framework requirement mapping removed'
      ]);
    }
  }

  // =========================================================================
  // Policy Versions & Activities
  // =========================================================================
  static async getPolicyVersions(policyId: string): Promise<any[]> {
    const res = await query('SELECT * FROM policy_versions WHERE policy_id = $1 ORDER BY created_at DESC', [policyId]);
    return res.rows;
  }

  static async getPolicyActivities(policyId: string): Promise<any[]> {
    const res = await query('SELECT * FROM policy_activities WHERE policy_id = $1 ORDER BY created_at DESC', [policyId]);
    return res.rows;
  }

  static async deleteAudit(id: string, user?: any): Promise<void> {
    const currentRes = await query<Audit>('SELECT * FROM audits WHERE id = $1', [id]);
    if (currentRes.rows.length === 0) {
      const err: any = new Error('Audit record not found');
      err.statusCode = 404;
      throw err;
    }
    const current = currentRes.rows[0];

    await query('DELETE FROM audits WHERE id = $1', [id]);

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'DELETE_AUDIT',
      module: 'governance',
      recordId: id,
      recordName: current.audit_code,
      previousValue: current
    });
  }

  static async deleteFinding(id: string, user?: any): Promise<void> {
    const currentRes = await query<AuditFinding>('SELECT * FROM audit_findings WHERE id = $1', [id]);
    if (currentRes.rows.length === 0) {
      const err: any = new Error('Finding record not found');
      err.statusCode = 404;
      throw err;
    }
    const current = currentRes.rows[0];

    await query('DELETE FROM audit_findings WHERE id = $1', [id]);

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'DELETE_FINDING',
      module: 'governance',
      recordId: id,
      recordName: current.finding_code,
      previousValue: current
    });
  }

  static async deleteActivity(id: string, user?: any): Promise<void> {
    const currentRes = await query<GovernanceActivity>('SELECT * FROM governance_activities WHERE id = $1', [id]);
    if (currentRes.rows.length === 0) {
      const err: any = new Error('Governance activity not found');
      err.statusCode = 404;
      throw err;
    }
    const current = currentRes.rows[0];

    await query('DELETE FROM governance_activities WHERE id = $1', [id]);

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'DELETE_ACTIVITY',
      module: 'governance',
      recordId: id,
      recordName: current.name,
      previousValue: current
    });
  }

  static async deletePolicyDraft(id: string, user?: any): Promise<void> {
    const currentRes = await query<PolicyDraft>('SELECT * FROM policy_drafts WHERE id = $1', [id]);
    if (currentRes.rows.length === 0) {
      const err: any = new Error('Policy draft not found');
      err.statusCode = 404;
      throw err;
    }
    const current = currentRes.rows[0];

    await withTransaction(async (client) => {
      // 1. Delete associated published document if exists so document_number / primary key ID is released
      if (current.linked_document_id) {
        await client.query('DELETE FROM documents WHERE id = $1', [current.linked_document_id]);
      } else if (current.document_number) {
        await client.query('DELETE FROM documents WHERE document_number = $1', [current.document_number]);
      }

      // 2. Delete policy draft (cascades to versions, mappings, activities)
      await client.query('DELETE FROM policy_drafts WHERE id = $1', [id]);
    });

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'DELETE_POLICY',
      module: 'governance',
      recordId: id,
      recordName: `${current.document_number || ''} - ${current.title}`,
      previousValue: current
    });
  }
}
