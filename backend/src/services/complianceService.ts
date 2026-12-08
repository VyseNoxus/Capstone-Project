import { query, withTransaction } from '../db';
import fs from 'fs';
import path from 'path';
import ExcelJS from 'exceljs';
import {
  Framework,
  FrameworkRequirement,
  ComplianceAssessment,
  ComplianceAssessmentHistory,
  RequirementDocumentLink,
  Evidence,
  ComplianceGap,
  ComplianceStatus,
  FrameworkLifecycleStatus,
  FrameworkSourceType
} from '../types';
import { logAuditTrail } from '../middleware/audit';
import { selectFrameworkParser } from './frameworkParserService';
import { extractPdfText } from './pdfExtractionService';

export class ComplianceService {
  private static readonly frameworkSourceTypes: FrameworkSourceType[] = ['builtin', 'organisation', 'imported'];
  private static readonly lifecycleStatuses: FrameworkLifecycleStatus[] = ['draft', 'active', 'superseded', 'archived'];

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
      LEFT JOIN framework_requirements fr ON f.id = fr.framework_id AND fr.is_assessable = TRUE
      LEFT JOIN compliance_assessments ca ON fr.id = ca.requirement_id
      WHERE f.lifecycle_status <> 'archived'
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
      WHERE fr.is_assessable = TRUE
        AND (ca.applicability = 'applicable' OR ca.applicability IS NULL)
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
      WHERE fr.is_assessable = TRUE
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
      LEFT JOIN framework_requirements fr ON f.id = fr.framework_id AND fr.is_assessable = TRUE
      LEFT JOIN compliance_assessments ca ON fr.id = ca.requirement_id
      LEFT JOIN compliance_gaps cg ON fr.id = cg.requirement_id AND cg.status IN ('open', 'in_progress')
      WHERE f.lifecycle_status <> 'archived'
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
        source_type: row.source_type,
        is_verified: row.is_verified,
        lifecycle_status: row.lifecycle_status,
        applicability_status: row.applicability_status,
        publication_date: row.publication_date,
        effective_date: row.effective_date,
        source_url: row.source_url,
        jurisdiction: row.jurisdiction,
        framework_type: row.framework_type,
        supersedes_framework_id: row.supersedes_framework_id,
        verified_by: row.verified_by,
        verified_at: row.verified_at,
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
      WHERE fr.framework_id = $1 AND fr.requirement_type IS DISTINCT FROM 'superseded'
      GROUP BY fr.id, ca.id
      ORDER BY fr.sort_order ASC, fr.clause_number ASC
    `, [id]);

    return {
      ...framework,
      requirements: reqRes.rows
    };
  }

  static async getFrameworkHierarchy(id: string): Promise<{ framework_id: string; sections: Array<{ section_reference: string; section_title: string | null; requirement_count: number; requirements: FrameworkRequirement[] }> }> {
    const framework = await query<Framework>('SELECT id FROM frameworks WHERE id = $1', [id]);
    if (framework.rows.length === 0) {
      const err: any = new Error('Framework not found');
      err.statusCode = 404;
      throw err;
    }
    const result = await query<FrameworkRequirement>(`
      SELECT id, framework_id, clause_number, title, section_reference, section_title,
             requirement_level, parent_requirement_id, sort_order, requirement_type, is_assessable
      FROM framework_requirements
      WHERE framework_id = $1 AND requirement_type IS DISTINCT FROM 'superseded'
      ORDER BY section_reference NULLS LAST, sort_order, clause_number
    `, [id]);
    const sections = new Map<string, { section_reference: string; section_title: string | null; requirement_count: number; requirements: FrameworkRequirement[] }>();
    result.rows.forEach((requirement) => {
      const reference = requirement.section_reference || requirement.clause_number.split(/[.-]/).slice(0, 2).join('.') || 'Other';
      const section = sections.get(reference) || { section_reference: reference, section_title: requirement.section_title || null, requirement_count: 0, requirements: [] };
      section.requirement_count += 1;
      section.requirements.push(requirement);
      sections.set(reference, section);
    });
    return { framework_id: id, sections: [...sections.values()] };
  }

  static async searchFrameworks(search: string): Promise<Array<{ framework_id: string; framework_code: string; framework_name: string; requirement_id?: string; clause_number?: string; title?: string; section_reference?: string; section_title?: string }>> {
    const term = `%${search}%`;
    const result = await query(`
      SELECT f.id AS framework_id, f.code AS framework_code, f.name AS framework_name,
             fr.id AS requirement_id, fr.clause_number, fr.title, fr.section_reference, fr.section_title
      FROM frameworks f
      LEFT JOIN framework_requirements fr ON fr.framework_id = f.id AND fr.requirement_type IS DISTINCT FROM 'superseded'
      WHERE f.name ILIKE $1 OR f.code ILIKE $1 OR fr.clause_number ILIKE $1 OR fr.title ILIKE $1 OR fr.description ILIKE $1
      ORDER BY f.name, fr.sort_order, fr.clause_number
      LIMIT 100
    `, [term]);
    return result.rows;
  }

  static async createFramework(data: Partial<Framework>, clauses?: Partial<FrameworkRequirement>[], user?: any, ip?: string): Promise<Framework> {
    return await withTransaction(async (client) => {
      if (!data.name?.trim()) {
        const err: any = new Error('Framework name is required');
        err.statusCode = 400;
        throw err;
      }
      if (!Array.isArray(clauses) || clauses.length === 0) {
        const err: any = new Error('At least one framework requirement is required');
        err.statusCode = 422;
        throw err;
      }

      const clauseNumbers = new Set<string>();
      for (const clause of clauses) {
        const clauseNumber = clause.clause_number?.trim().toLowerCase();
        if (!clauseNumber) continue;
        if (clauseNumbers.has(clauseNumber)) {
          const err: any = new Error(`Duplicate clause number "${clause.clause_number}". Remove duplicates before saving.`);
          err.statusCode = 422;
          throw err;
        }
        clauseNumbers.add(clauseNumber);
      }

      const sequenceRes = await client.query<{ next_value: string }>(`
        INSERT INTO grc_number_sequences (sequence_key, next_value)
        VALUES ('framework', 2)
        ON CONFLICT (sequence_key) DO UPDATE SET
          next_value = grc_number_sequences.next_value + 1,
          updated_at = CURRENT_TIMESTAMP
        RETURNING next_value
      `);
      const frameworkCode = `FRM-${String(Number(sequenceRes.rows[0].next_value) - 1).padStart(4, '0')}`;

      const fwInsert = await client.query<Framework>(`
        INSERT INTO frameworks (code, name, version, description, category, authority_body, status, source_type, is_verified, lifecycle_status, applicability_status, publication_date, effective_date, source_url, jurisdiction, framework_type, supersedes_framework_id)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
        RETURNING *
      `, [
        frameworkCode,
        data.name,
        data.version || '1.0',
        data.description || null,
        data.category || 'Cybersecurity Standard',
        data.authority_body || null,
        data.status || 'not_started',
        'imported',
        false,
        'draft',
        data.applicability_status || 'applicable',
        data.publication_date || null,
        data.effective_date || null,
        data.source_url || null,
        data.jurisdiction || null,
        data.framework_type || null,
        data.supersedes_framework_id || null
      ]);

      const framework = fwInsert.rows[0];

      // Add clauses if provided
      if (Array.isArray(clauses) && clauses.length > 0) {
        let sortOrder = 1;
        for (const clause of clauses) {
          if (!clause.clause_number?.trim() || !clause.title?.trim() || !clause.description?.trim()) {
            const err: any = new Error('Each framework requirement must include clause_number, title, and description');
            err.statusCode = 422;
            throw err;
          }

          const reqInsert = await client.query<FrameworkRequirement>(`
            INSERT INTO framework_requirements (framework_id, clause_number, title, description, category, subcategory, sort_order, parent_requirement_id, section_reference, section_title, requirement_level, requirement_type, source_page, source_section, source_file_name, parser_used, requirement_statement)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
            RETURNING id
          `, [
            framework.id,
            clause.clause_number,
            clause.title,
            clause.description || clause.title,
            clause.category || null,
            clause.subcategory || null,
            sortOrder++,
            clause.parent_requirement_id || null,
            clause.section_reference || null,
            clause.section_title || null,
            clause.requirement_level || null,
            clause.requirement_type || null,
            clause.source_page || null,
            clause.source_section || null,
            clause.source_file_name || null,
            clause.parser_used || null,
            clause.requirement_statement ?? (clause.description || clause.title)
          ]);

          const reqId = reqInsert.rows[0].id;

          // Create default unassessed record
          await client.query(`
            INSERT INTO compliance_assessments (requirement_id, applicability, compliance_status, assessment_date)
            VALUES ($1, 'applicable', 'not_assessed', CURRENT_DATE)
          `, [reqId]);

          // Index into framework_clause_embeddings for RAG retrieval
          const fullContent = `${clause.clause_number} ${clause.title} ${clause.description || ''} ${clause.category || ''}`;
          await client.query(`
            INSERT INTO framework_clause_embeddings (requirement_id, framework_id, clause_number, title, content, tsv)
            VALUES ($1, $2, $3, $4, $5, to_tsvector('english', $5))
            ON CONFLICT (requirement_id) DO UPDATE SET
              title = EXCLUDED.title,
              content = EXCLUDED.content,
              tsv = EXCLUDED.tsv
          `, [reqId, framework.id, clause.clause_number, clause.title, fullContent]);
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
        rdl.id as link_id, rdl.relevant_section, rdl.relationship_type, rdl.mapping_status, rdl.mapping_source, rdl.created_at as linked_at,
        d.id as document_id, d.title as document_title, d.document_number, d.document_type, d.status as document_status, d.end_date as review_due_date
      FROM requirement_document_links rdl
      JOIN documents d ON rdl.document_id = d.id
      WHERE rdl.requirement_id = $1 AND COALESCE(rdl.mapping_status, 'approved') = 'approved'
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

    const guidanceRes = await query(
      `SELECT id, source_standard, guidance_reference, guidance_type, guidance_text, source_page
       FROM framework_requirement_guidance
       WHERE requirement_id = $1
       ORDER BY source_standard,
                guidance_reference,
                CASE guidance_type WHEN 'purpose' THEN 1 WHEN 'implementation_guidance' THEN 2 WHEN 'other_information' THEN 3 ELSE 4 END`,
      [id]
    );
    req.guidance = guidanceRes.rows;

    if (req.parent_requirement_id) {
      const parentRes = await query(
        'SELECT id, clause_number, title, requirement_type FROM framework_requirements WHERE id = $1',
        [req.parent_requirement_id]
      );
      req.parent = parentRes.rows[0] || null;
    } else {
      req.parent = null;
    }

    return req;
  }

  /**
   * Headings, objectives, informational provisions and reference material are not assessed on their own.
   * Enforced here (not only by hiding the button) so the rule also holds for direct API calls.
   */
  static async assertAssessable(requirementId: string | undefined): Promise<void> {
    if (!requirementId) return;
    const res = await query<{ clause_number: string; requirement_type: string | null; is_assessable: boolean }>(
      'SELECT clause_number, requirement_type, is_assessable FROM framework_requirements WHERE id = $1',
      [requirementId]
    );
    if (res.rows.length === 0) return;
    const row = res.rows[0];
    if (row.is_assessable === false) {
      const kind = row.requirement_type || 'structural';
      const err: any = new Error(`Clause ${row.clause_number} is ${/^[aeiou]/i.test(kind) ? 'an' : 'a'} ${kind} record and cannot be assessed independently. Assess the obligations beneath it instead.`);
      err.statusCode = 422;
      throw err;
    }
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
    await this.assertAssessable(requirementId);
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
    await this.assertAssessable(data.requirement_id);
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
    await this.assertAssessable(data.requirement_id);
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

  static async verifyFramework(id: string, user?: any, ip?: string): Promise<Framework> {
    const currentRes = await query<Framework>('SELECT * FROM frameworks WHERE id = $1', [id]);
    if (currentRes.rows.length === 0) {
      const err: any = new Error('Framework not found');
      err.statusCode = 404;
      throw err;
    }
    const current = currentRes.rows[0];
    if (current.source_type === 'builtin') {
      const err: any = new Error('Built-in frameworks are already platform-maintained and cannot be promoted.');
      err.statusCode = 422;
      throw err;
    }
    if (current.lifecycle_status === 'archived' || current.lifecycle_status === 'superseded') {
      const err: any = new Error('Archived or superseded frameworks cannot be promoted.');
      err.statusCode = 422;
      throw err;
    }
    const result = await query<Framework>(`
      UPDATE frameworks
      SET source_type = 'organisation', is_verified = TRUE, lifecycle_status = 'active',
          verified_by = $1, verified_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
      WHERE id = $2
      RETURNING *
    `, [user?.userId || null, id]);
    const verified = result.rows[0];
    await logAuditTrail({
      userId: user?.userId, userName: user?.fullName || 'System', userRole: user?.role || 'system',
      action: 'VERIFY_AND_PROMOTE_FRAMEWORK', module: 'compliance', recordId: id,
      recordName: `${verified.code} - ${verified.name}`, previousValue: current, newValue: verified, ipAddress: ip
    });
    return verified;
  }

  static async updateFrameworkLifecycle(id: string, lifecycleStatus: FrameworkLifecycleStatus, supersedesFrameworkId?: string, user?: any, ip?: string): Promise<Framework> {
    if (!this.lifecycleStatuses.includes(lifecycleStatus)) {
      const err: any = new Error('Invalid framework lifecycle status.');
      err.statusCode = 422;
      throw err;
    }
    const currentRes = await query<Framework>('SELECT * FROM frameworks WHERE id = $1', [id]);
    if (currentRes.rows.length === 0) {
      const err: any = new Error('Framework not found');
      err.statusCode = 404;
      throw err;
    }
    const current = currentRes.rows[0];
    if (lifecycleStatus === 'superseded' && !supersedesFrameworkId) {
      const err: any = new Error('A superseding framework is required when marking a framework as superseded.');
      err.statusCode = 422;
      throw err;
    }
    if (supersedesFrameworkId) {
      if (supersedesFrameworkId === id) {
        const err: any = new Error('A framework cannot supersede itself.');
        err.statusCode = 422;
        throw err;
      }
      const successor = await query('SELECT id FROM frameworks WHERE id = $1', [supersedesFrameworkId]);
      if (successor.rows.length === 0) {
        const err: any = new Error('Superseding framework not found.');
        err.statusCode = 404;
        throw err;
      }
    }
    const result = await query<Framework>(`
      UPDATE frameworks SET lifecycle_status = $1, supersedes_framework_id = $2, updated_at = CURRENT_TIMESTAMP
      WHERE id = $3 RETURNING *
    `, [lifecycleStatus, supersedesFrameworkId || null, id]);
    const updated = result.rows[0];
    await logAuditTrail({
      userId: user?.userId, userName: user?.fullName || 'System', userRole: user?.role || 'system',
      action: `FRAMEWORK_${lifecycleStatus.toUpperCase()}`, module: 'compliance', recordId: id,
      recordName: `${updated.code} - ${updated.name}`, previousValue: current, newValue: updated, ipAddress: ip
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

    if (current.source_type !== 'imported' || current.lifecycle_status !== 'draft' || current.is_verified) {
      const err: any = new Error('Only unverified imported draft frameworks can be permanently deleted. Archive or supersede maintained frameworks instead.');
      err.statusCode = 422;
      throw err;
    }
    const dependentRes = await query(`
      SELECT COUNT(*)::int AS count
      FROM framework_requirements fr
      LEFT JOIN compliance_assessments ca ON ca.requirement_id = fr.id AND ca.compliance_status <> 'not_assessed'
      LEFT JOIN requirement_document_links rdl ON rdl.requirement_id = fr.id
      LEFT JOIN evidence e ON e.requirement_id = fr.id
      LEFT JOIN compliance_gaps cg ON cg.requirement_id = fr.id
      LEFT JOIN compliance_assessment_history cah ON cah.requirement_id = fr.id
      WHERE fr.framework_id = $1
        AND (ca.id IS NOT NULL OR rdl.id IS NOT NULL OR e.id IS NOT NULL OR cg.id IS NOT NULL OR cah.id IS NOT NULL)
    `, [id]);
    if (Number(dependentRes.rows[0].count) > 0) {
      const err: any = new Error('This draft framework has assessments, mappings, evidence, gaps, or history and cannot be permanently deleted.');
      err.statusCode = 422;
      throw err;
    }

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
      newValue: null,
      ipAddress: ip
    });
  }

  // =========================================================================
  // 7. MULTI-FORMAT FILE IMPORT PIPELINE (CSV, XLSX, PDF) & RAG SEARCH
  // =========================================================================
  static async parseImportFile(filePath: string, originalName: string, parserChoice = 'auto'): Promise<{
    framework_name: string;
    framework_code: string;
    clauses: Array<{
      clause_number: string;
      title: string;
      description: string;
      category?: string;
      subcategory?: string;
      section_reference?: string;
      section_title?: string;
      requirement_level?: number;
      requirement_type?: string;
      source_page?: number;
      source_section?: string;
      source_file_name?: string;
      parser_used?: string;
    }>;
    warnings: string[];
  }> {
    const ext = path.extname(originalName || filePath).toLowerCase();
    const baseName = path.basename(originalName || filePath, ext);
    let clauses: Array<{
      clause_number: string;
      title: string;
      description: string;
      category?: string;
      subcategory?: string;
      section_reference?: string;
      section_title?: string;
      requirement_level?: number;
      requirement_type?: string;
      source_page?: number;
      source_section?: string;
      source_file_name?: string;
      parser_used?: string;
    }> = [];
    const warnings: string[] = [];

    if (ext === '.xlsx' || ext === '.xls') {
      if (ext === '.xls') {
        const error: any = new Error('Legacy .xls files are not supported. Save the workbook as .xlsx and try again.');
        error.statusCode = 400;
        throw error;
      }
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.readFile(filePath);
      const sheet = workbook.worksheets[0];
      if (!sheet) {
        const error: any = new Error('The workbook does not contain a worksheet.');
        error.statusCode = 400;
        throw error;
      }
      const rawRows = sheet.getSheetValues().slice(1).map((row) => {
        const cells = Array.isArray(row) ? row : [];
        return cells.slice(1).map((cell: ExcelJS.CellValue) => {
          if (cell instanceof Date) return cell.toISOString().slice(0, 10);
          if (typeof cell === 'object' && cell !== null && 'text' in cell) return String(cell.text);
          return cell ?? '';
        });
      });

      if (rawRows.length > 0) {
        // Find header index
        let headerRowIdx = 0;
        let colMap = { clause: -1, title: -1, description: -1, category: -1, subcategory: -1 };

        for (let i = 0; i < Math.min(rawRows.length, 5); i++) {
          const row = rawRows[i] || [];
          for (let j = 0; j < row.length; j++) {
            const cell = String(row[j] || '').toLowerCase().trim();
            if (cell.includes('clause') || cell.includes('control') || cell.includes('section') || cell.includes('req')) {
              colMap.clause = j;
            } else if (cell.includes('title') || cell.includes('name')) {
              colMap.title = j;
            } else if (cell.includes('desc') || cell.includes('statement') || cell.includes('text')) {
              colMap.description = j;
            } else if (cell.includes('category') || cell.includes('domain')) {
              colMap.category = j;
            } else if (cell.includes('subcat')) {
              colMap.subcategory = j;
            }
          }
          if (colMap.clause !== -1 || colMap.title !== -1) {
            headerRowIdx = i;
            break;
          }
        }

        // Fallback default column indices if headers weren't named standardly
        if (colMap.clause === -1) colMap.clause = 0;
        if (colMap.title === -1) colMap.title = 1;
        if (colMap.description === -1) colMap.description = 2;
        if (colMap.category === -1) colMap.category = 3;

        for (let i = headerRowIdx + 1; i < rawRows.length; i++) {
          const row = rawRows[i];
          if (!row || row.length === 0) continue;
          const clauseNum = String(row[colMap.clause] || '').trim();
          const title = String(row[colMap.title] || '').trim();
          const desc = colMap.description !== -1 ? String(row[colMap.description] || '').trim() : title;
          const cat = colMap.category !== -1 ? String(row[colMap.category] || '').trim() : 'General Controls';
          const subcat = colMap.subcategory !== -1 ? String(row[colMap.subcategory] || '').trim() : undefined;

          if (clauseNum || title) {
            clauses.push({
              clause_number: clauseNum || `CLAUSE-${i}`,
              title: title || `Control ${clauseNum}`,
              description: desc || title || `Specification for ${clauseNum}`,
              category: cat || 'General Controls',
              subcategory: subcat
            });
          }
        }
      }
    } else if (ext === '.pdf') {
      const dataBuffer = fs.readFileSync(filePath);
      let pdfData: { text: string; numPages: number };
      try {
        // Layout-aware extraction: keeps table cells apart and removes headers/footers, so titles are
        // not glued to their text and words are not split.
        pdfData = await extractPdfText(dataBuffer);
      } catch (parseErr: any) {
        const err: any = new Error(`PDF parsing failed: ${parseErr.message}. The file may be corrupted or password-protected.`);
        err.statusCode = 422;
        throw err;
      }

      const text = pdfData.text || '';
      // Detect scanned / image-only PDF (very low text density)
      if (text.trim().length < 50) {
        const err: any = new Error(
          'This appears to be a scanned or image-based PDF. OCR processing is required to extract text. ' +
          'Please convert to a text-based PDF or upload a CSV/XLSX version of the framework.'
        );
        err.statusCode = 422;
        throw err;
      }

      warnings.push('PDF clause extraction is deterministic and requires human review before saving.');
      const parser = selectFrameworkParser(parserChoice, text);
      clauses = parser.parse(text).map(clause => ({
        ...clause,
        source_file_name: originalName,
        parser_used: parser.name
      }));

      if (clauses.length === 0) {
        warnings.push('No structurally consistent clauses were found. Review the source or choose a different parser profile.');
      }
    } else {
      // Default CSV / TXT parser
      const rawText = fs.readFileSync(filePath, 'utf8');
      const lines = rawText.split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 0);

      for (let i = 0; i < lines.length; i++) {
        // Skip header if line 0 looks like header
        if (i === 0 && (lines[0].toLowerCase().includes('clause') || lines[0].toLowerCase().includes('number'))) {
          continue;
        }

        // Split CSV by commas taking into account quotes
        const parts = lines[i].match(/(".*?"|[^",\s]+)(?=\s*,|\s*$)/g) || lines[i].split(',');
        const cleanParts = parts.map(p => p.trim().replace(/^["']|["']$/g, ''));

        if (cleanParts.length >= 2) {
          clauses.push({
            clause_number: cleanParts[0] || `CLAUSE-${i + 1}`,
            title: cleanParts[1] || `Requirement ${cleanParts[0]}`,
            description: cleanParts[2] || cleanParts[1],
            category: cleanParts[3] || 'General Controls',
            subcategory: cleanParts[4] || undefined
          });
        }
      }
    }

    clauses = clauses.map(clause => ({
      ...clause,
      source_file_name: clause.source_file_name || originalName,
      parser_used: clause.parser_used || (parserChoice === 'auto' ? 'generic' : parserChoice)
    }));

    // Validation & Warnings
    const seenClauses = new Set<string>();
    clauses.forEach((c, idx) => {
      if (!c.clause_number || c.clause_number.trim() === '') {
        warnings.push(`Row ${idx + 1}: Missing clause number.`);
      } else if (seenClauses.has(c.clause_number.toLowerCase())) {
        warnings.push(`Duplicate clause number detected: "${c.clause_number}".`);
      } else {
        seenClauses.add(c.clause_number.toLowerCase());
      }
      if (!c.title || c.title.trim() === '') {
        warnings.push(`Clause "${c.clause_number}": Missing clause title.`);
      }
    });

    const codeGuess = baseName.toUpperCase().replace(/[^A-Z0-9_-]/g, '').substring(0, 20) || 'FRAMEWORK-IMPORT';
    const nameGuess = baseName.replace(/[_-]/g, ' ').replace(/\b\w/g, c => c.toUpperCase());

    return {
      framework_name: nameGuess,
      framework_code: codeGuess,
      clauses,
      warnings
    };
  }

  static async suggestMappingsForPolicy(policyTitle: string, content: string): Promise<any[]> {
    const text = `${policyTitle} ${content}`.trim();
    const suggestions: any[] = [];

    // 1. Try PostgreSQL full-text search against indexed framework clauses
    try {
      const searchTerms = text
        .replace(/[^a-zA-Z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter(w => w.length > 3)
        .slice(0, 15)
        .join(' | ');

      if (searchTerms) {
        const ftsRes = await query(`
          SELECT 
            fce.requirement_id,
            fce.clause_number,
            fce.title,
            f.name as framework_name,
            f.code as framework_code,
            fr.description,
            ts_rank(fce.tsv, to_tsquery('english', $1)) as rank
          FROM framework_clause_embeddings fce
          JOIN frameworks f ON fce.framework_id = f.id
          JOIN framework_requirements fr ON fce.requirement_id = fr.id
          WHERE fce.tsv @@ to_tsquery('english', $1)
          ORDER BY rank DESC
          LIMIT 8
        `, [searchTerms]);

        for (const row of ftsRes.rows) {
          const confidence = Math.min(95, Math.round(75 + Number(row.rank) * 40));
          suggestions.push({
            requirement_id: row.requirement_id,
            clause_number: row.clause_number,
            title: row.title,
            framework_name: row.framework_name,
            framework_code: row.framework_code,
            confidence,
            reason: `Semantic match on security control domain with relevance score ${(Number(row.rank) * 10).toFixed(1)}.`,
            mapping_status: 'suggested'
          });
        }
      }
    } catch (ftsErr) {
      console.warn('FTS semantic query fallback:', ftsErr);
    }

    // 2. If no full-text results found or table empty, match directly against framework_requirements keywords
    if (suggestions.length === 0) {
      const reqsRes = await query(`
        SELECT fr.id as requirement_id, fr.clause_number, fr.title, fr.description, f.name as framework_name, f.code as framework_code
        FROM framework_requirements fr
        JOIN frameworks f ON fr.framework_id = f.id
        ORDER BY fr.sort_order ASC
        LIMIT 40
      `);

      const keywords = ['access', 'password', 'encryption', 'incident', 'network', 'cloud', 'backup', 'audit', 'risk', 'vulnerability', 'governance', 'training', 'physical', 'patch', 'review', 'identity', 'mfa'];
      const textLower = text.toLowerCase();

      for (const req of reqsRes.rows) {
        const titleLower = (req.title || '').toLowerCase();
        const descLower = (req.description || '').toLowerCase();
        const matched = keywords.filter(k => textLower.includes(k) && (titleLower.includes(k) || descLower.includes(k)));

        if (matched.length > 0) {
          const confidence = Math.min(92, 70 + matched.length * 6);
          suggestions.push({
            requirement_id: req.requirement_id,
            clause_number: req.clause_number,
            title: req.title,
            framework_name: req.framework_name,
            framework_code: req.framework_code,
            confidence,
            reason: `Policy discusses ${matched.join(', ')}, directly matching this control specification.`,
            mapping_status: 'suggested'
          });
        }
        if (suggestions.length >= 6) break;
      }
    }

    return suggestions;
  }
}
