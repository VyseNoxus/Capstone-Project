import { query, withTransaction } from '../db';
import { Audit, AuditFinding, GovernanceActivity, PolicyDraft, GrcDocument } from '../types';
import { logAuditTrail } from '../middleware/audit';
import { calculateDocumentStatus } from '../utils/dateForecast';

export class GovernanceService {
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
        json_build_object(
          'total', COUNT(f.id),
          'open', COUNT(CASE WHEN f.status IN ('open', 'in_remediation', 'under_review') THEN 1 END),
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
      SELECT ga.*, d.title as related_document_title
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
        COUNT(CASE WHEN status = 'in_remediation' THEN 1 END)::int as in_remediation,
        COUNT(CASE WHEN status = 'under_review' THEN 1 END)::int as under_review,
        COUNT(CASE WHEN status = 'closed' THEN 1 END)::int as closed,
        COUNT(CASE WHEN severity = 'critical' THEN 1 END)::int as critical,
        COUNT(CASE WHEN severity = 'high' THEN 1 END)::int as high,
        COUNT(CASE WHEN severity = 'medium' THEN 1 END)::int as medium,
        COUNT(CASE WHEN severity = 'low' THEN 1 END)::int as low
      FROM audit_findings
    `);

    const findingsRow = findingsRes.rows[0] || { total: 0, open: 0, in_remediation: 0, under_review: 0, closed: 0, critical: 0, high: 0, medium: 0, low: 0 };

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
        in_remediation: findingsRow.in_remediation,
        under_review: findingsRow.under_review,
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
        json_build_object(
          'total', COUNT(f.id),
          'open', COUNT(CASE WHEN f.status != 'closed' THEN 1 END),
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

    return {
      ...auditRes.rows[0],
      findings: findingsRes.rows
    };
  }

  static async createAudit(data: Partial<Audit>, user?: any, ip?: string): Promise<Audit> {
    const res = await query<Audit>(`
      INSERT INTO audits (
        audit_code, name, audit_type, scope, auditor, owner_id, audit_owner,
        start_date, target_completion_date, status, progress, executive_summary, created_by
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
      RETURNING *
    `, [
      data.audit_code,
      data.name,
      data.audit_type || 'internal',
      data.scope || '',
      data.auditor || '',
      data.owner_id || null,
      data.audit_owner || '',
      data.start_date,
      data.target_completion_date,
      data.status || 'planned',
      data.progress || 0,
      data.executive_summary || null,
      user?.userId || null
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
      newValue: created,
      ipAddress: ip
    });

    return created;
  }

  static async updateAudit(id: string, updates: Partial<Audit>, user?: any, ip?: string): Promise<Audit> {
    const currentRes = await query<Audit>('SELECT * FROM audits WHERE id = $1', [id]);
    if (currentRes.rows.length === 0) {
      const err: any = new Error('Audit not found');
      err.statusCode = 404;
      throw err;
    }
    const current = currentRes.rows[0];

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
        progress = COALESCE($11, progress),
        executive_summary = COALESCE($12, executive_summary),
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $13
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
      updates.progress,
      updates.executive_summary,
      id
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
      newValue: updated,
      ipAddress: ip
    });

    return updated;
  }

  static async createFinding(auditId: string, data: Partial<AuditFinding>, user?: any, ip?: string): Promise<AuditFinding> {
    const res = await query<AuditFinding>(`
      INSERT INTO audit_findings (
        audit_id, finding_code, title, description, severity, recommendation,
        remediation_plan, owner_id, responsible_owner, due_date, status, supporting_evidence
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
      RETURNING *
    `, [
      auditId,
      data.finding_code,
      data.title,
      data.description,
      data.severity || 'medium',
      data.recommendation,
      data.remediation_plan || null,
      data.owner_id || null,
      data.responsible_owner || 'Unassigned',
      data.due_date,
      data.status || 'open',
      data.supporting_evidence || null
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
      newValue: created,
      ipAddress: ip
    });

    return created;
  }

  static async updateFinding(id: string, updates: Partial<AuditFinding>, user?: any, ip?: string): Promise<AuditFinding> {
    const currentRes = await query<AuditFinding>('SELECT * FROM audit_findings WHERE id = $1', [id]);
    if (currentRes.rows.length === 0) {
      const err: any = new Error('Finding not found');
      err.statusCode = 404;
      throw err;
    }
    const current = currentRes.rows[0];

    const closureDate = updates.status === 'closed' ? (current.closure_date || new Date().toISOString().split('T')[0]) : null;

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
        closure_date = $11,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $12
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
      closureDate,
      id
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
      newValue: updated,
      ipAddress: ip
    });

    return updated;
  }

  // =========================================================================
  // 3. GOVERNANCE ACTIVITIES
  // =========================================================================
  static async listActivities(filters?: { search?: string; status?: string; type?: string }): Promise<GovernanceActivity[]> {
    const isClean = (v?: string) => Boolean(v && v !== 'all' && v !== 'undefined' && v !== 'null' && v.trim() !== '');

    let sql = `
      SELECT ga.*, d.title as related_document_title, d.document_number as related_document_number
      FROM governance_activities ga
      LEFT JOIN documents d ON ga.related_document_id = d.id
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

  static async createActivity(data: Partial<GovernanceActivity>, user?: any, ip?: string): Promise<GovernanceActivity> {
    const res = await query<GovernanceActivity>(`
      INSERT INTO governance_activities (
        name, activity_type, description, owner_id, owner,
        start_date, due_date, frequency, status, related_document_id, outcome, follow_up_information
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
      RETURNING *
    `, [
      data.name,
      data.activity_type || 'other',
      data.description || null,
      data.owner_id || null,
      data.owner || 'GRC Team',
      data.start_date,
      data.due_date,
      data.frequency || 'annual',
      data.status || 'upcoming',
      data.related_document_id || null,
      data.outcome || null,
      data.follow_up_information || null
    ]);

    const created = res.rows[0];

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'CREATE_ACTIVITY',
      module: 'governance',
      recordId: created.id,
      recordName: created.name,
      newValue: created,
      ipAddress: ip
    });

    return created;
  }

  static async updateActivity(id: string, updates: Partial<GovernanceActivity>, user?: any, ip?: string): Promise<GovernanceActivity> {
    const currentRes = await query<GovernanceActivity>('SELECT * FROM governance_activities WHERE id = $1', [id]);
    if (currentRes.rows.length === 0) {
      const err: any = new Error('Activity not found');
      err.statusCode = 404;
      throw err;
    }
    const current = currentRes.rows[0];

    const res = await query<GovernanceActivity>(`
      UPDATE governance_activities SET
        name = COALESCE($1, name),
        activity_type = COALESCE($2, activity_type),
        description = COALESCE($3, description),
        owner_id = COALESCE($4, owner_id),
        owner = COALESCE($5, owner),
        start_date = COALESCE($6, start_date),
        due_date = COALESCE($7, due_date),
        frequency = COALESCE($8, frequency),
        status = COALESCE($9, status),
        related_document_id = COALESCE($10, related_document_id),
        outcome = COALESCE($11, outcome),
        follow_up_information = COALESCE($12, follow_up_information),
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $13
      RETURNING *
    `, [
      updates.name,
      updates.activity_type,
      updates.description,
      updates.owner_id,
      updates.owner,
      updates.start_date,
      updates.due_date,
      updates.frequency,
      updates.status,
      updates.related_document_id,
      updates.outcome,
      updates.follow_up_information,
      id
    ]);

    const updated = res.rows[0];

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'UPDATE_ACTIVITY',
      module: 'governance',
      recordId: id,
      recordName: updated.name,
      previousValue: current,
      newValue: updated,
      ipAddress: ip
    });

    return updated;
  }

  // =========================================================================
  // 4. POLICY GOVERNANCE & DRAFTING (Human-in-the-Loop)
  // =========================================================================
  static async listPolicyDrafts(): Promise<PolicyDraft[]> {
    const res = await query<PolicyDraft>('SELECT * FROM policy_drafts ORDER BY updated_at DESC');
    return res.rows;
  }

  static async getPolicyDraftById(id: string): Promise<PolicyDraft> {
    const res = await query<PolicyDraft>('SELECT * FROM policy_drafts WHERE id = $1', [id]);
    if (res.rows.length === 0) {
      const err: any = new Error('Policy draft not found');
      err.statusCode = 404;
      throw err;
    }
    return res.rows[0];
  }

  static async createPolicyDraft(data: Partial<PolicyDraft>, user?: any, ip?: string): Promise<PolicyDraft> {
    const res = await query<PolicyDraft>(`
      INSERT INTO policy_drafts (
        title, policy_type, category, context_prompt, generated_content, reviewed_content,
        version, status, author_id, author_name, notes
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
      RETURNING *
    `, [
      data.title,
      data.policy_type || 'policy',
      data.category || 'General Security',
      data.context_prompt || null,
      data.generated_content || null,
      data.reviewed_content || data.generated_content || null,
      data.version || '0.1',
      data.status || 'draft',
      user?.userId || null,
      user?.fullName || 'Author',
      data.notes || null
    ]);

    const created = res.rows[0];

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'CREATE_POLICY_DRAFT',
      module: 'governance',
      recordId: created.id,
      recordName: created.title,
      newValue: created,
      ipAddress: ip
    });

    return created;
  }

  static async updatePolicyDraft(id: string, updates: Partial<PolicyDraft>, user?: any, ip?: string): Promise<PolicyDraft> {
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
        policy_type = COALESCE($2, policy_type),
        category = COALESCE($3, category),
        context_prompt = COALESCE($4, context_prompt),
        generated_content = COALESCE($5, generated_content),
        reviewed_content = COALESCE($6, reviewed_content),
        version = COALESCE($7, version),
        status = COALESCE($8, status),
        reviewer_id = COALESCE($9, reviewer_id),
        reviewer_name = COALESCE($10, reviewer_name),
        approver_id = COALESCE($11, approver_id),
        approver_name = COALESCE($12, approver_name),
        approval_date = COALESCE($13, approval_date),
        notes = COALESCE($14, notes),
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $15
      RETURNING *
    `, [
      updates.title,
      updates.policy_type,
      updates.category,
      updates.context_prompt,
      updates.generated_content,
      updates.reviewed_content,
      updates.version,
      updates.status,
      updates.reviewer_id,
      updates.reviewer_name,
      updates.approver_id,
      updates.approver_name,
      updates.approval_date,
      updates.notes,
      id
    ]);

    const updated = res.rows[0];

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'UPDATE_POLICY_DRAFT',
      module: 'governance',
      recordId: id,
      recordName: updated.title,
      previousValue: current,
      newValue: updated,
      ipAddress: ip
    });

    return updated;
  }

  /**
   * Approves a policy draft and links/publishes it to Document Tracking
   */
  static async approveAndPublishPolicy(id: string, documentNumber: string, user?: any, ip?: string): Promise<{ draft: PolicyDraft; document: GrcDocument }> {
    return await withTransaction(async (client) => {
      const draftRes = await client.query('SELECT * FROM policy_drafts WHERE id = $1 FOR UPDATE', [id]);
      if (draftRes.rows.length === 0) {
        const err: any = new Error('Policy draft not found');
        err.statusCode = 404;
        throw err;
      }
      const draft = draftRes.rows[0];

      // 1. Create published document in Document Tracking
      const startDate = new Date().toISOString().split('T')[0];
      const endDateObj = new Date();
      endDateObj.setFullYear(endDateObj.getFullYear() + 1);
      const endDate = endDateObj.toISOString().split('T')[0];

      const docRes = await client.query(`
        INSERT INTO documents (
          title, document_number, document_type, department, owner_id, owner_name,
          version, status, renewal_duration_months, start_date, end_date,
          content_summary, file_content_text, created_by, updated_by
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $14)
        RETURNING *
      `, [
        draft.title,
        documentNumber,
        draft.policy_type,
        draft.category,
        user?.userId || null,
        user?.fullName || 'Policy Approver',
        '1.0',
        'active',
        12,
        startDate,
        endDate,
        `Approved organisational policy generated via GRC governance workflow. Category: ${draft.category}.`,
        draft.reviewed_content || draft.generated_content,
        user?.userId || null
      ]);

      const newDoc = docRes.rows[0];

      // 2. Update policy draft status to approved and link document
      const updatedDraftRes = await client.query(`
        UPDATE policy_drafts SET
          status = 'approved',
          approver_id = $1,
          approver_name = $2,
          approval_date = CURRENT_TIMESTAMP,
          linked_document_id = $3,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = $4
        RETURNING *
      `, [
        user?.userId || null,
        user?.fullName || 'Approver',
        newDoc.id,
        id
      ]);

      const approvedDraft = updatedDraftRes.rows[0];

      await logAuditTrail({
        userId: user?.userId,
        userName: user?.fullName || 'System',
        userRole: user?.role || 'system',
        action: 'APPROVE_AND_PUBLISH_POLICY',
        module: 'governance',
        recordId: id,
        recordName: `${approvedDraft.title} -> ${newDoc.document_number}`,
        newValue: { draft: approvedDraft, document: newDoc },
        ipAddress: ip
      });

      return { draft: approvedDraft, document: newDoc };
    });
  }

  static async deleteAudit(id: string, user?: any, ip?: string): Promise<void> {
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
      previousValue: current,
      ipAddress: ip
    });
  }

  static async deleteFinding(id: string, user?: any, ip?: string): Promise<void> {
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
      previousValue: current,
      ipAddress: ip
    });
  }

  static async deleteActivity(id: string, user?: any, ip?: string): Promise<void> {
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
      previousValue: current,
      ipAddress: ip
    });
  }

  static async deletePolicyDraft(id: string, user?: any, ip?: string): Promise<void> {
    const currentRes = await query<PolicyDraft>('SELECT * FROM policy_drafts WHERE id = $1', [id]);
    if (currentRes.rows.length === 0) {
      const err: any = new Error('Policy draft not found');
      err.statusCode = 404;
      throw err;
    }
    const current = currentRes.rows[0];

    await query('DELETE FROM policy_drafts WHERE id = $1', [id]);

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'DELETE_POLICY_DRAFT',
      module: 'governance',
      recordId: id,
      recordName: current.title,
      previousValue: current,
      ipAddress: ip
    });
  }
}
