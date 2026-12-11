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
  FrameworkLifecycleStatus
} from '../types';
import { logAuditTrail } from '../middleware/audit';
import { EvidenceService, normaliseFrequency, removeStoredFile } from './evidenceService';
import { selectFrameworkParser } from './frameworkParserService';
import { ImportTable, MappingSuggestion, applyMapping, readImportTables, suggestMapping } from './frameworkImportService';
import { PdfItem, extractPdf, itemsToPlainText } from './pdfExtractionService';
import { GuidanceSection } from './isoStructuredParsers';
import { detectStructuredFramework } from './structuredFrameworkDetection';

export class ComplianceService {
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
      LEFT JOIN clause_evidence_v ce ON ce.requirement_id = fr.id
      LEFT JOIN evidence_status_v es ON es.evidence_id = ce.evidence_id AND es.status IN ('up_to_date', 'due_soon')
      WHERE fr.is_assessable = TRUE
        AND (ca.applicability = 'applicable' OR ca.applicability IS NULL)
        AND (ca.compliance_status != 'compliant' OR ca.compliance_status IS NULL)
      GROUP BY fr.id
      HAVING COUNT(es.evidence_id) = 0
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
        COUNT(DISTINCT CASE WHEN es.status IN ('up_to_date', 'due_soon') THEN es.evidence_id END)::int as evidence_count,
        COUNT(DISTINCT CASE WHEN es.status = 'overdue' THEN es.evidence_id END)::int as overdue_evidence_count,
        COUNT(DISTINCT cg.id)::int as gaps_count
      FROM framework_requirements fr
      LEFT JOIN compliance_assessments ca ON fr.id = ca.requirement_id
      LEFT JOIN requirement_document_links rdl ON fr.id = rdl.requirement_id
      -- Evidence uploaded on the clause or linked through a mapped control; only evidence whose
      -- current period is covered counts (overdue is counted separately, awaiting not at all).
      LEFT JOIN clause_evidence_v ce ON ce.requirement_id = fr.id
      LEFT JOIN evidence_status_v es ON es.evidence_id = ce.evidence_id AND es.status IN ('up_to_date', 'due_soon', 'overdue')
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

  static async createFramework(data: Partial<Framework>, clauses?: Partial<FrameworkRequirement>[], user?: any): Promise<Framework> {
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
        const idByClause = new Map<string, string>();
        for (const clause of clauses as Array<Partial<FrameworkRequirement> & { purpose?: string | null; objective?: string | null; attributes?: Record<string, string[]>; guidance?: GuidanceSection[]; is_assessable?: boolean; parent_clause?: string | null }>) {
          if (!clause.clause_number?.trim() || !clause.title?.trim() || !clause.description?.trim()) {
            const err: any = new Error('Each framework requirement must include clause_number, title, and description');
            err.statusCode = 422;
            throw err;
          }
          // Structured imports name their parent heading by clause number; headings come first.
          const parentId = clause.parent_requirement_id || (clause.parent_clause ? idByClause.get(clause.parent_clause) : null) || null;
          const isHeading = clause.requirement_type === 'heading';

          const reqInsert = await client.query<FrameworkRequirement>(`
            INSERT INTO framework_requirements (framework_id, clause_number, title, description, category, subcategory, sort_order, parent_requirement_id, section_reference, section_title, requirement_level, requirement_type, source_page, source_section, source_file_name, parser_used, requirement_statement, purpose, is_assessable, objective, attributes)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)
            RETURNING id
          `, [
            framework.id,
            clause.clause_number,
            clause.title,
            clause.description || clause.title,
            clause.category || null,
            clause.subcategory || null,
            sortOrder++,
            parentId,
            clause.section_reference || null,
            clause.section_title || null,
            clause.requirement_level || null,
            clause.requirement_type || null,
            clause.source_page || null,
            clause.source_section || null,
            clause.source_file_name || null,
            clause.parser_used || null,
            clause.requirement_statement !== undefined ? clause.requirement_statement : (isHeading ? null : (clause.description || clause.title)),
            clause.purpose || null,
            clause.is_assessable !== undefined ? clause.is_assessable !== false : !isHeading,
            clause.objective || null,
            JSON.stringify(clause.attributes && typeof clause.attributes === 'object' ? clause.attributes : {})
          ]);

          const reqId = reqInsert.rows[0].id;
          idByClause.set(clause.clause_number.trim(), reqId);

          // Guidance found by a structured parser (for example ISO/IEC 27002 purpose and implementation guidance).
          for (const section of Array.isArray(clause.guidance) ? clause.guidance : []) {
            if (!section?.text?.trim()) continue;
            await client.query(`
              INSERT INTO framework_requirement_guidance (requirement_id, source_standard, guidance_reference, guidance_type, guidance_text, source_page)
              VALUES ($1, $2, $3, $4, $5, $6)
            `, [
              reqId,
              String(section.source_standard || data.name).slice(0, 255),
              String(section.guidance_reference || clause.clause_number).slice(0, 100),
              ['purpose', 'implementation_guidance', 'other_information', 'note'].includes(section.guidance_type) ? section.guidance_type : 'implementation_guidance',
              section.text,
              Number.isInteger(section.source_page) ? section.source_page : null
            ]);
          }

          // Create default unassessed record (headings and informational text are never assessed)
          if (clause.is_assessable !== false && !isHeading) {
            await client.query(`
              INSERT INTO compliance_assessments (requirement_id, applicability, compliance_status, assessment_date)
              VALUES ($1, 'applicable', 'not_assessed', CURRENT_DATE)
            `, [reqId]);
          }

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
        newValue: framework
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
    // Uploaded on this clause, linked to it in the Evidence Register, or proving a control mapped to
    // it (marked with via_control_code).
    const evRes = await query<Evidence>(`
      SELECT DISTINCT ON (e.id) e.*, es.status, es.open_due_date, es.last_period_end, es.last_submitted_at,
        c.id AS via_control_id, c.control_code AS via_control_code, c.control_name AS via_control_name,
        COALESCE(e.requirement_id = $1, FALSE) AS uploaded_here
      FROM clause_evidence_v ce
      JOIN evidence e ON e.id = ce.evidence_id
      JOIN evidence_status_v es ON es.evidence_id = e.id
      LEFT JOIN controls c ON c.id = ce.via_control_id
      WHERE ce.requirement_id = $1 AND e.is_archived = FALSE
      ORDER BY e.id, (ce.via_control_id IS NULL) DESC, c.control_code`,
      [id]
    );
    evRes.rows.sort((a: any, b: any) => new Date(b.evidence_date || 0).getTime() - new Date(a.evidence_date || 0).getTime());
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
    user?: any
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
        newValue: updatedAssessment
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
    user?: any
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
      newValue: res.rows[0]
    });

    return res.rows[0];
  }

  static async unlinkDocument(requirementId: string, documentId: string, user?: any): Promise<void> {
    await query('DELETE FROM requirement_document_links WHERE requirement_id = $1 AND document_id = $2', [requirementId, documentId]);

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'UNLINK_DOCUMENT_FROM_REQUIREMENT',
      module: 'compliance',
      recordId: requirementId,
      recordName: `Requirement ${requirementId} <-> Document ${documentId}`
    });
  }

  // Operational Evidence
  static async addEvidence(data: Partial<Evidence> & { refresh_frequency?: string; file_mime_type?: string }, user?: any): Promise<Evidence> {
    await this.assertAssessable(data.requirement_id);
    const frequency = normaliseFrequency(data.refresh_frequency);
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
    // The upload is this evidence's first submitted period; a repeating one also gets its next period.
    await EvidenceService.recordInitialSubmission(created, frequency,
      data.file_path ? { path: data.file_path, name: data.file_name, size: data.file_size, mime: data.file_mime_type } : null, user);

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'ADD_EVIDENCE',
      module: 'compliance',
      recordId: created.id,
      recordName: created.name,
      newValue: created
    });

    return created;
  }

  static async deleteEvidence(id: string, user?: any): Promise<void> {
    const currentRes = await query<Evidence>('SELECT * FROM evidence WHERE id = $1', [id]);
    if (currentRes.rows.length === 0) {
      const err: any = new Error('Evidence record not found');
      err.statusCode = 404;
      throw err;
    }
    const current = currentRes.rows[0];
    const storedFiles = await EvidenceService.storedFiles(id);

    await query('DELETE FROM evidence WHERE id = $1', [id]);

    // Remove the uploaded files of every period as well (only ones inside the uploads folder).
    for (const filePath of storedFiles) await removeStoredFile(filePath);

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'DELETE_EVIDENCE',
      module: 'compliance',
      recordId: id,
      recordName: current.name,
      previousValue: current
    });
  }

  // Compliance Gaps
  static async addGap(data: Partial<ComplianceGap>, user?: any): Promise<ComplianceGap> {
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
      newValue: created
    });

    return created;
  }

  static async updateGap(id: string, updates: Partial<ComplianceGap>, user?: any): Promise<ComplianceGap> {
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
      newValue: updated
    });

    return updated;
  }

  static async deleteGap(id: string, user?: any): Promise<void> {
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
      previousValue: current
    });
  }

  static async updateFramework(id: string, updates: Partial<Framework>, user?: any): Promise<Framework> {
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
      newValue: updated
    });

    return updated;
  }

  static async verifyFramework(id: string, user?: any): Promise<Framework> {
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
      recordName: `${verified.code} - ${verified.name}`, previousValue: current, newValue: verified
    });
    return verified;
  }

  static async updateFrameworkLifecycle(id: string, lifecycleStatus: FrameworkLifecycleStatus, supersedesFrameworkId?: string, user?: any): Promise<Framework> {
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
      recordName: `${updated.code} - ${updated.name}`, previousValue: current, newValue: updated
    });
    return updated;
  }

  static async deleteFramework(id: string, user?: any): Promise<void> {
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
      newValue: null
    });
  }

  /**
   * Every assessable clause of every framework, with only the fields a picker needs, so controls
   * and evidence can be linked to clauses from several frameworks at once.
   */
  static async listRequirementOptions(): Promise<{ frameworks: any[]; requirements: any[] }> {
    const [frameworks, requirements] = await Promise.all([
      query(`SELECT id, code, name, version FROM frameworks ORDER BY name`),
      query(`SELECT fr.id, fr.framework_id, f.code AS framework_code, fr.clause_number, fr.title,
          parent.clause_number AS section_number, parent.title AS section_title
        FROM framework_requirements fr
        JOIN frameworks f ON f.id = fr.framework_id
        LEFT JOIN framework_requirements parent ON parent.id = fr.parent_requirement_id
        WHERE fr.is_assessable = TRUE
        ORDER BY f.name, fr.sort_order, fr.clause_number`)
    ]);
    return { frameworks: frameworks.rows, requirements: requirements.rows };
  }

  // =========================================================================
  // 7. MULTI-FORMAT FILE IMPORT PIPELINE (CSV, XLSX, PDF) & RAG SEARCH
  // =========================================================================
  static async parseImportFile(filePath: string, originalName: string, parserChoice = 'auto', customExample?: string): Promise<{
    framework_name: string;
    framework_code: string;
    /** 'table' = spreadsheet returned as tables for column mapping; 'pdf' = clauses found by numbering style. */
    kind: 'table' | 'pdf';
    tables?: ImportTable[];
    suggestion?: MappingSuggestion;
    parser_used?: string;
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
      requirement_statement?: string | null;
      purpose?: string | null;
      objective?: string | null;
      attributes?: Record<string, string[]>;
      guidance?: GuidanceSection[];
      is_assessable?: boolean;
      parent_clause?: string | null;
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
      requirement_statement?: string | null;
      purpose?: string | null;
      objective?: string | null;
      attributes?: Record<string, string[]>;
      guidance?: GuidanceSection[];
      is_assessable?: boolean;
      parent_clause?: string | null;
    }> = [];
    const warnings: string[] = [];

    let kind: 'table' | 'pdf' = 'table';
    let tables: ImportTable[] | undefined;
    let suggestion: MappingSuggestion | undefined;
    let parserUsed: string | undefined;

    if (ext === '.xlsx' || ext === '.xls' || ext === '.csv' || ext === '.txt') {
      if (ext === '.xls') {
        const error: any = new Error('Legacy .xls files are not supported. Save the workbook as .xlsx and try again.');
        error.statusCode = 400;
        throw error;
      }
      tables = await readImportTables(filePath, ext);
      if (tables.length === 0) {
        const error: any = new Error('The file does not contain any rows.');
        error.statusCode = 400;
        throw error;
      }
      suggestion = suggestMapping(tables);
      clauses = applyMapping(tables, suggestion);
    } else if (ext === '.pdf') {
      const dataBuffer = fs.readFileSync(filePath);
      let pdfData: { text: string; numPages: number };
      let pdfItems: PdfItem[] = [];
      try {
        // Layout-aware extraction: keeps table cells apart and removes headers/footers, so titles are
        // not glued to their text and words are not split.
        const extraction = await extractPdf(dataBuffer);
        pdfItems = extraction.items;
        pdfData = { text: itemsToPlainText(extraction.items), numPages: extraction.numPages };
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
      kind = 'pdf';
      // A standard the platform knows (CCoP, ISO/IEC 27001, 27002 and 42001, NIST CSF 2.0 and the
      // NIST AI RMF) goes through the same structured parser as the built-in copy, so an import gets
      // the same clauses, titles, headings, assessability and guidance. The document is recognised by
      // whether a parser's own validation passes, not by keywords. Other documents use the line parsers.
      const custom = parserChoice === 'custom';
      const detected = custom ? null : detectStructuredFramework(pdfItems, parserChoice);
      if (detected) {
        parserUsed = detected.parser;
        warnings.push(`Recognised as ${detected.label}: clauses, headings and assessability follow the platform's structured parser for this standard.`);
        if (detected.parser === 'iso27001_structured') {
          warnings.push('ISO/IEC 27001 Annex A has no implementation guidance of its own. Import ISO/IEC 27002 as well, or use the built-in ISO/IEC 27001:2022, for control guidance.');
        }
        if (detected.parser === 'nist_ai_rmf_structured') {
          warnings.push('The AI RMF tables have two columns that the PDF sometimes merges, so a few category words can appear inside a subcategory. Check the statements before saving.');
        }
        clauses = detected.requirements.map(requirement => ({
          clause_number: requirement.clause_number,
          title: requirement.title,
          description: requirement.description,
          requirement_statement: requirement.requirement_statement,
          purpose: requirement.purpose ?? null,
          objective: requirement.objective ?? null,
          attributes: requirement.attributes,
          guidance: requirement.guidance,
          category: requirement.category,
          subcategory: requirement.subcategory,
          section_reference: requirement.section_reference,
          section_title: requirement.section_title,
          requirement_level: requirement.requirement_level,
          requirement_type: requirement.requirement_type,
          is_assessable: requirement.is_assessable,
          parent_clause: requirement.parent_clause ?? null,
          source_page: requirement.source_page,
          source_file_name: originalName,
          parser_used: detected.parser
        }));
      } else {
        const parser = selectFrameworkParser(parserChoice, text, customExample);
        parserUsed = parser.name;
        clauses = parser.parse(text).map(clause => ({
          ...clause,
          source_file_name: originalName,
          parser_used: parser.name
        }));
      }

      if (clauses.length === 0) {
        warnings.push('No structurally consistent clauses were found. Review the source or choose a different parser profile.');
      }
    }

    clauses = clauses.map(clause => ({
      ...clause,
      source_file_name: clause.source_file_name || originalName,
      parser_used: clause.parser_used || parserUsed || 'column_mapping'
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
      kind,
      tables,
      suggestion,
      parser_used: parserUsed,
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
