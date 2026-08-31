import { query, withTransaction } from '../db';
import {
  Framework,
  FrameworkRequirement,
  ComplianceAssessment,
  ComplianceAssessmentHistory,
  RequirementDocumentLink,
  Evidence,
  ComplianceGap,
  ComplianceStatus
} from '../types';
import { logAuditTrail } from '../middleware/audit';

export class ComplianceService {
  // =========================================================================
  // 1. COMPLIANCE DASHBOARD
  // =========================================================================
  static async getDashboardMetrics(): Promise<{
    overall_compliance_percentage: number;
    total_requirements: number;
    status_counts: {
      compliant: number;
      partially_compliant: number;
      non_compliant: number;
      not_applicable: number;
      not_assessed: number;
    };
    framework_metrics: Array<{
      id: string;
      code: string;
      name: string;
      version: string;
      total: number;
      applicable: number;
      compliant: number;
      partially_compliant: number;
      non_compliant: number;
      not_applicable: number;
      not_assessed: number;
      compliance_percentage: number;
      open_gaps: number;
      missing_evidence: number;
    }>;
    open_gaps_count: number;
    overdue_gaps_count: number;
    missing_evidence_count: number;
    overdue_actions_count: number;
    by_business_unit: Array<{
      business_unit: string;
      total: number;
      compliant: number;
      partially_compliant: number;
      non_compliant: number;
      compliance_percentage: number;
    }>;
  }> {
    // 1. Fetch frameworks with child clause compliance counts
    const fwRes = await query(`
      SELECT 
        f.id, f.code, f.name, f.version,
        COUNT(fr.id)::int as total,
        COUNT(CASE WHEN ca.applicability = 'applicable' OR ca.applicability IS NULL THEN 1 END)::int as applicable,
        COUNT(CASE WHEN ca.compliance_status = 'compliant' THEN 1 END)::int as compliant,
        COUNT(CASE WHEN ca.compliance_status = 'partially_compliant' THEN 1 END)::int as partially_compliant,
        COUNT(CASE WHEN ca.compliance_status = 'non_compliant' THEN 1 END)::int as non_compliant,
        COUNT(CASE WHEN ca.compliance_status = 'not_applicable' OR ca.applicability = 'not_applicable' THEN 1 END)::int as not_applicable,
        COUNT(CASE WHEN ca.compliance_status = 'not_assessed' OR ca.compliance_status IS NULL THEN 1 END)::int as not_assessed
      FROM frameworks f
      LEFT JOIN framework_requirements fr ON f.id = fr.framework_id
      LEFT JOIN compliance_assessments ca ON fr.id = ca.requirement_id
      GROUP BY f.id
      ORDER BY f.code ASC
    `);

    // 2. Open gaps & overdue gaps
    const gapsRes = await query(`
      SELECT 
        COUNT(CASE WHEN status IN ('open', 'in_progress') THEN 1 END)::int as open_gaps,
        COUNT(CASE WHEN status IN ('open', 'in_progress') AND due_date < CURRENT_DATE THEN 1 END)::int as overdue_gaps
      FROM compliance_gaps
    `);
    const gapStats = gapsRes.rows[0] || { open_gaps: 0, overdue_gaps: 0 };

    // 3. Missing evidence count (applicable clauses that have 0 evidence linked and are non_compliant or partially_compliant or not_assessed)
    const missingEvidenceRes = await query(`
      SELECT COUNT(fr.id)::int as missing_evidence_count
      FROM framework_requirements fr
      LEFT JOIN compliance_assessments ca ON fr.id = ca.requirement_id
      LEFT JOIN evidence e ON fr.id = e.requirement_id
      WHERE (ca.applicability = 'applicable' OR ca.applicability IS NULL)
        AND (ca.compliance_status != 'compliant' OR ca.compliance_status IS NULL)
      GROUP BY fr.id
      HAVING COUNT(e.id) = 0
    `);
    const missingEvidenceCount = missingEvidenceRes.rows.length;

    // 4. Group by Business Unit
    const buRes = await query(`
      SELECT 
        COALESCE(ca.business_unit, 'Enterprise IT') as business_unit,
        COUNT(fr.id)::int as total,
        COUNT(CASE WHEN ca.compliance_status = 'compliant' THEN 1 END)::int as compliant,
        COUNT(CASE WHEN ca.compliance_status = 'partially_compliant' THEN 1 END)::int as partially_compliant,
        COUNT(CASE WHEN ca.compliance_status = 'non_compliant' THEN 1 END)::int as non_compliant
      FROM framework_requirements fr
      LEFT JOIN compliance_assessments ca ON fr.id = ca.requirement_id
      GROUP BY COALESCE(ca.business_unit, 'Enterprise IT')
    `);

    // Calculate framework-level percentages and totals
    let totalAll = 0;
    let totalApplicableAll = 0;
    let compliantAll = 0;
    let partiallyAll = 0;
    let nonCompliantAll = 0;
    let notApplicableAll = 0;
    let notAssessedAll = 0;

    const frameworkMetrics = fwRes.rows.map((row) => {
      const total = Number(row.total);
      const applicable = Number(row.applicable);
      const compliant = Number(row.compliant);
      const partially = Number(row.partially_compliant);
      const nonCompliant = Number(row.non_compliant);
      const notApplicable = Number(row.not_applicable);
      const notAssessed = Number(row.not_assessed);

      totalAll += total;
      totalApplicableAll += applicable;
      compliantAll += compliant;
      partiallyAll += partially;
      nonCompliantAll += nonCompliant;
      notApplicableAll += notApplicable;
      notAssessedAll += notAssessed;

      // Formula: (Compliant + 0.5 * Partially Compliant) / Applicable * 100
      const pct = applicable > 0 ? Math.round(((compliant + 0.5 * partially) / applicable) * 100) : 0;

      return {
        id: row.id,
        code: row.code,
        name: row.name,
        version: row.version,
        total,
        applicable,
        compliant,
        partially_compliant: partially,
        non_compliant: nonCompliant,
        not_applicable: notApplicable,
        not_assessed: notAssessed,
        compliance_percentage: pct,
        open_gaps: 0,
        missing_evidence: 0
      };
    });

    const overallPct = totalApplicableAll > 0
      ? Math.round(((compliantAll + 0.5 * partiallyAll) / totalApplicableAll) * 100)
      : 0;

    const buMetrics = buRes.rows.map((r) => {
      const applicable = Number(r.compliant) + Number(r.partially_compliant) + Number(r.non_compliant);
      const pct = applicable > 0
        ? Math.round(((Number(r.compliant) + 0.5 * Number(r.partially_compliant)) / applicable) * 100)
        : 0;
      return {
        business_unit: r.business_unit,
        total: Number(r.total),
        compliant: Number(r.compliant),
        partially_compliant: Number(r.partially_compliant),
        non_compliant: Number(r.non_compliant),
        compliance_percentage: pct
      };
    });

    return {
      overall_compliance_percentage: overallPct,
      total_requirements: totalAll,
      status_counts: {
        compliant: compliantAll,
        partially_compliant: partiallyAll,
        non_compliant: nonCompliantAll,
        not_applicable: notApplicableAll,
        not_assessed: notAssessedAll
      },
      framework_metrics: frameworkMetrics,
      open_gaps_count: Number(gapStats.open_gaps),
      overdue_gaps_count: Number(gapStats.overdue_gaps),
      missing_evidence_count: missingEvidenceCount,
      overdue_actions_count: Number(gapStats.overdue_gaps),
      by_business_unit: buMetrics
    };
  }

  // =========================================================================
  // 2. FRAMEWORK LIBRARY & DETAIL
  // =========================================================================
  static async listFrameworks(): Promise<Framework[]> {
    const res = await query(`
      SELECT 
        f.*,
        COUNT(fr.id)::int as total_clauses,
        COUNT(CASE WHEN ca.applicability = 'applicable' OR ca.applicability IS NULL THEN 1 END)::int as applicable_clauses,
        COUNT(CASE WHEN ca.compliance_status = 'compliant' THEN 1 END)::int as compliant_count,
        COUNT(CASE WHEN ca.compliance_status = 'partially_compliant' THEN 1 END)::int as partially_compliant_count,
        COUNT(CASE WHEN ca.compliance_status = 'non_compliant' THEN 1 END)::int as non_compliant_count,
        COUNT(CASE WHEN ca.compliance_status = 'not_applicable' OR ca.applicability = 'not_applicable' THEN 1 END)::int as not_applicable_count,
        COUNT(CASE WHEN ca.compliance_status = 'not_assessed' OR ca.compliance_status IS NULL THEN 1 END)::int as not_assessed_count,
        COUNT(DISTINCT cg.id)::int as open_gaps
      FROM frameworks f
      LEFT JOIN framework_requirements fr ON f.id = fr.framework_id
      LEFT JOIN compliance_assessments ca ON fr.id = ca.requirement_id
      LEFT JOIN compliance_gaps cg ON fr.id = cg.requirement_id AND cg.status IN ('open', 'in_progress')
      GROUP BY f.id
      ORDER BY f.code ASC
    `);

    return res.rows.map((row) => {
      const applicable = Number(row.applicable_clauses);
      const compliant = Number(row.compliant_count);
      const partially = Number(row.partially_compliant_count);
      const pct = applicable > 0 ? Math.round(((compliant + 0.5 * partially) / applicable) * 100) : 0;

      return {
        id: row.id,
        code: row.code,
        name: row.name,
        version: row.version,
        description: row.description,
        category: row.category,
        authority_body: row.authority_body,
        status: row.status,
        created_at: row.created_at,
        updated_at: row.updated_at,
        stats: {
          total_clauses: Number(row.total_clauses),
          applicable_clauses: applicable,
          compliant_count: compliant,
          partially_compliant_count: partially,
          non_compliant_count: Number(row.non_compliant_count),
          not_applicable_count: Number(row.not_applicable_count),
          not_assessed_count: Number(row.not_assessed_count),
          compliance_percentage: pct,
          open_gaps: Number(row.open_gaps)
        }
      };
    });
  }

  static async getFrameworkById(id: string): Promise<Framework & { requirements: FrameworkRequirement[] }> {
    const fwRes = await query<Framework>('SELECT * FROM frameworks WHERE id = $1', [id]);
    if (fwRes.rows.length === 0) {
      const err: any = new Error('Framework not found');
      err.statusCode = 404;
      throw err;
    }
    const framework = fwRes.rows[0];

    // Fetch requirements with compliance assessments & evidence/document counts
    const reqRes = await query(`
      SELECT 
        fr.*,
        json_build_object(
          'id', ca.id,
          'applicability', COALESCE(ca.applicability, 'applicable'),
          'compliance_status', COALESCE(ca.compliance_status, 'not_assessed'),
          'assessor_name', ca.assessor_name,
          'assessment_date', ca.assessment_date,
          'comments', ca.comments,
          'business_unit', ca.business_unit
        ) as assessment,
        COUNT(DISTINCT rdl.id)::int as linked_docs_count,
        COUNT(DISTINCT e.id)::int as evidence_count,
        COUNT(DISTINCT cg.id)::int as gaps_count
      FROM framework_requirements fr
      LEFT JOIN compliance_assessments ca ON fr.id = ca.requirement_id
      LEFT JOIN requirement_document_links rdl ON fr.id = rdl.requirement_id
      LEFT JOIN evidence e ON fr.id = e.requirement_id
      LEFT JOIN compliance_gaps cg ON fr.id = cg.requirement_id
      WHERE fr.framework_id = $1
      GROUP BY fr.id, ca.id
      ORDER BY fr.sort_order ASC, fr.clause_number ASC
    `, [id]);

    return {
      ...framework,
      requirements: reqRes.rows
    };
  }

  static async createFramework(data: Partial<Framework>, clauses?: Partial<FrameworkRequirement>[], user?: any, ip?: string): Promise<Framework> {
    return await withTransaction(async (client) => {
      const fwInsert = await client.query<Framework>(`
        INSERT INTO frameworks (code, name, version, description, category, authority_body, status)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        RETURNING *
      `, [
        data.code,
        data.name,
        data.version || '1.0',
        data.description || null,
        data.category || 'Cybersecurity Standard',
        data.authority_body || null,
        data.status || 'not_started'
      ]);

      const framework = fwInsert.rows[0];

      // Add clauses if provided
      if (Array.isArray(clauses) && clauses.length > 0) {
        let sortOrder = 1;
        for (const clause of clauses) {
          if (!clause.clause_number || !clause.title) continue;

          const reqInsert = await client.query<FrameworkRequirement>(`
            INSERT INTO framework_requirements (framework_id, clause_number, title, description, category, subcategory, sort_order)
            VALUES ($1, $2, $3, $4, $5, $6, $7)
            RETURNING id
          `, [
            framework.id,
            clause.clause_number,
            clause.title,
            clause.description || clause.title,
            clause.category || null,
            clause.subcategory || null,
            sortOrder++
          ]);

          // Create default unassessed record
          await client.query(`
            INSERT INTO compliance_assessments (requirement_id, applicability, compliance_status, assessment_date)
            VALUES ($1, 'applicable', 'not_assessed', CURRENT_DATE)
          `, [reqInsert.rows[0].id]);
        }
      }

      await logAuditTrail({
        userId: user?.userId,
        userName: user?.fullName || 'System',
        userRole: user?.role || 'system',
        action: 'CREATE_FRAMEWORK',
        module: 'compliance',
        recordId: framework.id,
        recordName: `${framework.code} - ${framework.name}`,
        newValue: framework,
        ipAddress: ip
      });

      return framework;
    });
  }

  // =========================================================================
  // 3. REQUIREMENT / CLAUSE DETAIL (5 TABS)
  // =========================================================================
  static async getRequirementById(id: string): Promise<FrameworkRequirement & {
    framework_code: string;
    framework_name: string;
    assessment: ComplianceAssessment;
    linked_documents: RequirementDocumentLink[];
    evidence_list: Evidence[];
    gaps: ComplianceGap[];
    history: ComplianceAssessmentHistory[];
  }> {
    const reqRes = await query(`
      SELECT fr.*, f.code as framework_code, f.name as framework_name
      FROM framework_requirements fr
      JOIN frameworks f ON fr.framework_id = f.id
      WHERE fr.id = $1
    `, [id]);

    if (reqRes.rows.length === 0) {
      const err: any = new Error('Requirement clause not found');
      err.statusCode = 404;
      throw err;
    }
    const req = reqRes.rows[0];

    // 1. Assessment Tab
    const assessRes = await query<ComplianceAssessment>(
      'SELECT * FROM compliance_assessments WHERE requirement_id = $1',
      [id]
    );
    req.assessment = assessRes.rows[0] || {
      requirement_id: id,
      applicability: 'applicable',
      compliance_status: 'not_assessed',
      assessment_date: new Date().toISOString().split('T')[0]
    };

    // 2. Policy / Document Tab (linked to Document Tracking)
    const docRes = await query(`
      SELECT 
        rdl.id as link_id, rdl.relevant_section, rdl.relationship_type, rdl.created_at as linked_at,
        d.id as document_id, d.title as document_title, d.document_number, d.document_type, d.status as document_status, d.end_date as review_due_date
      FROM requirement_document_links rdl
      JOIN documents d ON rdl.document_id = d.id
      WHERE rdl.requirement_id = $1
      ORDER BY d.title ASC
    `, [id]);
    req.linked_documents = docRes.rows;

    // 3. Evidence Tab
    const evRes = await query<Evidence>(
      'SELECT * FROM evidence WHERE requirement_id = $1 ORDER BY evidence_date DESC',
      [id]
    );
    req.evidence_list = evRes.rows;

    // 4. Gap / Remediation Tab
    const gapRes = await query<ComplianceGap>(
      'SELECT * FROM compliance_gaps WHERE requirement_id = $1 ORDER BY due_date ASC',
      [id]
    );
    req.gaps = gapRes.rows;

    // 5. History Tab (Immutable chronological audit history)
    const histRes = await query<ComplianceAssessmentHistory>(
      'SELECT * FROM compliance_assessment_history WHERE requirement_id = $1 ORDER BY created_at DESC',
      [id]
    );
    req.history = histRes.rows;

    return req;
  }

  // Update Assessment + Log to immutable History
  static async updateAssessment(
    requirementId: string,
    data: {
      applicability: 'applicable' | 'not_applicable';
      compliance_status: ComplianceStatus;
      business_unit?: string;
      comments?: string;
    },
    user?: any,
    ip?: string
  ): Promise<ComplianceAssessment> {
    return await withTransaction(async (client) => {
      const currentRes = await client.query<ComplianceAssessment>(
        'SELECT * FROM compliance_assessments WHERE requirement_id = $1',
        [requirementId]
      );
      const current = currentRes.rows[0];

      let updatedAssessment: ComplianceAssessment;

      if (current) {
        const updateRes = await client.query<ComplianceAssessment>(`
          UPDATE compliance_assessments SET
            applicability = $1,
            compliance_status = $2,
            business_unit = COALESCE($3, business_unit),
            comments = COALESCE($4, comments),
            assessor_id = $5,
            assessor_name = $6,
            assessment_date = CURRENT_DATE,
            updated_at = CURRENT_TIMESTAMP
          WHERE requirement_id = $7
          RETURNING *
        `, [
          data.applicability,
          data.compliance_status,
          data.business_unit,
          data.comments,
          user?.userId || null,
          user?.fullName || 'Assessor',
          requirementId
        ]);
        updatedAssessment = updateRes.rows[0];
      } else {
        const insertRes = await client.query<ComplianceAssessment>(`
          INSERT INTO compliance_assessments (
            requirement_id, applicability, compliance_status, business_unit, comments,
            assessor_id, assessor_name, assessment_date
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, CURRENT_DATE)
          RETURNING *
        `, [
          requirementId,
          data.applicability,
          data.compliance_status,
          data.business_unit || 'Enterprise IT',
          data.comments || null,
          user?.userId || null,
          user?.fullName || 'Assessor'
        ]);
        updatedAssessment = insertRes.rows[0];
      }

      // Record immutable entry in compliance_assessment_history
      await client.query(`
        INSERT INTO compliance_assessment_history (
          requirement_id, previous_status, new_status, assessor_name, comments, updated_by_user_id, updated_by_name
        ) VALUES ($1, $2, $3, $4, $5, $6, $7)
      `, [
        requirementId,
        current?.compliance_status || 'not_assessed',
        data.compliance_status,
        user?.fullName || 'Assessor',
        data.comments || 'Assessment status updated',
        user?.userId || null,
        user?.fullName || 'Assessor'
      ]);

      await logAuditTrail({
        userId: user?.userId,
        userName: user?.fullName || 'System',
        userRole: user?.role || 'system',
        action: 'UPDATE_COMPLIANCE_ASSESSMENT',
        module: 'compliance',
        recordId: requirementId,
        recordName: `Assessment on Requirement ${requirementId}`,
        previousValue: current,
        newValue: updatedAssessment,
        ipAddress: ip
      });

      return updatedAssessment;
    });
  }

  // Link Document from Document Tracking
  static async linkDocument(
    requirementId: string,
    documentId: string,
    relevantSection?: string,
    relationshipType: string = 'mandates_control',
    user?: any,
    ip?: string
  ): Promise<any> {
    const res = await query(`
      INSERT INTO requirement_document_links (requirement_id, document_id, relevant_section, relationship_type)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (requirement_id, document_id) DO UPDATE SET
        relevant_section = EXCLUDED.relevant_section,
        relationship_type = EXCLUDED.relationship_type
      RETURNING *
    `, [requirementId, documentId, relevantSection || null, relationshipType]);

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'LINK_DOCUMENT_TO_REQUIREMENT',
      module: 'compliance',
      recordId: requirementId,
      recordName: `Requirement ${requirementId} <-> Document ${documentId}`,
      newValue: res.rows[0],
      ipAddress: ip
    });

    return res.rows[0];
  }

  static async unlinkDocument(requirementId: string, documentId: string, user?: any, ip?: string): Promise<void> {
    await query('DELETE FROM requirement_document_links WHERE requirement_id = $1 AND document_id = $2', [requirementId, documentId]);

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'UNLINK_DOCUMENT_FROM_REQUIREMENT',
      module: 'compliance',
      recordId: requirementId,
      recordName: `Requirement ${requirementId} <-> Document ${documentId}`,
      ipAddress: ip
    });
  }

  // Operational Evidence
  static async addEvidence(data: Partial<Evidence>, user?: any, ip?: string): Promise<Evidence> {
    const res = await query<Evidence>(`
      INSERT INTO evidence (requirement_id, name, description, owner_id, owner, evidence_date, file_path, file_name, file_size, external_link)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      RETURNING *
    `, [
      data.requirement_id,
      data.name,
      data.description || null,
      user?.userId || null,
      data.owner || user?.fullName || 'Evidence Owner',
      data.evidence_date || new Date().toISOString().split('T')[0],
      data.file_path || null,
      data.file_name || null,
      data.file_size || null,
      data.external_link || null
    ]);

    const created = res.rows[0];

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'ADD_EVIDENCE',
      module: 'compliance',
      recordId: created.id,
      recordName: created.name,
      newValue: created,
      ipAddress: ip
    });

    return created;
  }

  static async deleteEvidence(id: string, user?: any, ip?: string): Promise<void> {
    const currentRes = await query<Evidence>('SELECT * FROM evidence WHERE id = $1', [id]);
    if (currentRes.rows.length === 0) {
      const err: any = new Error('Evidence record not found');
      err.statusCode = 404;
      throw err;
    }
    const current = currentRes.rows[0];

    await query('DELETE FROM evidence WHERE id = $1', [id]);

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'DELETE_EVIDENCE',
      module: 'compliance',
      recordId: id,
      recordName: current.name,
      previousValue: current,
      ipAddress: ip
    });
  }

  // Compliance Gaps
  static async addGap(data: Partial<ComplianceGap>, user?: any, ip?: string): Promise<ComplianceGap> {
    const res = await query<ComplianceGap>(`
      INSERT INTO compliance_gaps (requirement_id, gap_description, severity, recommended_remediation, status, due_date, remediation_owner)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING *
    `, [
      data.requirement_id,
      data.gap_description,
      data.severity || 'medium',
      data.recommended_remediation,
      data.status || 'open',
      data.due_date,
      data.remediation_owner || 'Unassigned'
    ]);

    const created = res.rows[0];

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'ADD_COMPLIANCE_GAP',
      module: 'compliance',
      recordId: created.id,
      recordName: created.gap_description.substring(0, 50),
      newValue: created,
      ipAddress: ip
    });

    return created;
  }

  static async updateGap(id: string, updates: Partial<ComplianceGap>, user?: any, ip?: string): Promise<ComplianceGap> {
    const currentRes = await query<ComplianceGap>('SELECT * FROM compliance_gaps WHERE id = $1', [id]);
    if (currentRes.rows.length === 0) {
      const err: any = new Error('Gap not found');
      err.statusCode = 404;
      throw err;
    }
    const current = currentRes.rows[0];

    const closureDate = updates.status === 'remediated' ? new Date().toISOString().split('T')[0] : null;

    const res = await query<ComplianceGap>(`
      UPDATE compliance_gaps SET
        gap_description = COALESCE($1, gap_description),
        severity = COALESCE($2, severity),
        recommended_remediation = COALESCE($3, recommended_remediation),
        status = COALESCE($4, status),
        due_date = COALESCE($5, due_date),
        remediation_owner = COALESCE($6, remediation_owner),
        closure_date = $7,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $8
      RETURNING *
    `, [
      updates.gap_description,
      updates.severity,
      updates.recommended_remediation,
      updates.status,
      updates.due_date,
      updates.remediation_owner,
      closureDate,
      id
    ]);

    const updated = res.rows[0];

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'UPDATE_COMPLIANCE_GAP',
      module: 'compliance',
      recordId: id,
      recordName: updated.gap_description.substring(0, 50),
      previousValue: current,
      newValue: updated,
      ipAddress: ip
    });

    return updated;
  }

  static async deleteGap(id: string, user?: any, ip?: string): Promise<void> {
    const currentRes = await query<ComplianceGap>('SELECT * FROM compliance_gaps WHERE id = $1', [id]);
    if (currentRes.rows.length === 0) {
      const err: any = new Error('Gap record not found');
      err.statusCode = 404;
      throw err;
    }
    const current = currentRes.rows[0];

    await query('DELETE FROM compliance_gaps WHERE id = $1', [id]);

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'DELETE_COMPLIANCE_GAP',
      module: 'compliance',
      recordId: id,
      recordName: current.gap_description.substring(0, 50),
      previousValue: current,
      ipAddress: ip
    });
  }

  static async updateFramework(id: string, updates: Partial<Framework>, user?: any, ip?: string): Promise<Framework> {
    const currentRes = await query<Framework>('SELECT * FROM frameworks WHERE id = $1', [id]);
    if (currentRes.rows.length === 0) {
      const err: any = new Error('Framework not found');
      err.statusCode = 404;
      throw err;
    }
    const current = currentRes.rows[0];

    const res = await query<Framework>(`
      UPDATE frameworks SET
        name = COALESCE($1, name),
        code = COALESCE($2, code),
        version = COALESCE($3, version),
        description = COALESCE($4, description),
        category = COALESCE($5, category),
        authority_body = COALESCE($6, authority_body),
        status = COALESCE($7, status),
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $8
      RETURNING *
    `, [
      updates.name,
      updates.code,
      updates.version,
      updates.description,
      updates.category,
      updates.authority_body,
      updates.status,
      id
    ]);

    const updated = res.rows[0];

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'UPDATE_FRAMEWORK',
      module: 'compliance',
      recordId: id,
      recordName: updated.name,
      previousValue: current,
      newValue: updated,
      ipAddress: ip
    });

    return updated;
  }

  static async deleteFramework(id: string, user?: any, ip?: string): Promise<void> {
    const currentRes = await query<Framework>('SELECT * FROM frameworks WHERE id = $1', [id]);
    if (currentRes.rows.length === 0) {
      const err: any = new Error('Framework not found');
      err.statusCode = 404;
      throw err;
    }
    const current = currentRes.rows[0];

    await query('DELETE FROM frameworks WHERE id = $1', [id]);

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'DELETE_FRAMEWORK',
      module: 'compliance',
      recordId: id,
      recordName: current.name,
      previousValue: current,
      ipAddress: ip
    });
  }
}
