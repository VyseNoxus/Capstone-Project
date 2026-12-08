import { query } from '../db';
import { CalendarEvent } from '../types';

export class CalendarService {
  static async getEvents(filters?: { start?: string; end?: string; module?: string }): Promise<CalendarEvent[]> {
    const events: CalendarEvent[] = [];

    // 1. GOVERNANCE: Audits
    const auditsRes = await query(`
      SELECT id, audit_code, name, start_date, target_completion_date, status, audit_owner
      FROM audits
      WHERE status != 'cancelled'
    `);

    for (const a of auditsRes.rows) {
      if (a.start_date) {
        const dateStr = a.start_date.toISOString ? a.start_date.toISOString().split('T')[0] : a.start_date;
        events.push({
          id: `audit-start-${a.id}`,
          title: `[Audit Start] ${a.audit_code}: ${a.name}`,
          description: `Audit kickoff date for ${a.name}. Status: ${a.status}`,
          date: dateStr,
          due_date: dateStr,
          owner: a.audit_owner || 'Audit Team',
          module: 'governance',
          category: 'audit_start',
          status: a.status,
          record_id: a.id,
          link_url: `/governance/audits/${a.id}`
        });
      }
      if (a.target_completion_date) {
        const dateStr = a.target_completion_date.toISOString ? a.target_completion_date.toISOString().split('T')[0] : a.target_completion_date;
        events.push({
          id: `audit-due-${a.id}`,
          title: `[Audit Due] ${a.audit_code}: ${a.name}`,
          description: `Target completion deadline for ${a.name}. Status: ${a.status}`,
          date: dateStr,
          due_date: dateStr,
          owner: a.audit_owner || 'Audit Team',
          module: 'governance',
          category: 'audit_due',
          status: a.status,
          severity: a.status === 'completed' ? 'low' : 'high',
          record_id: a.id,
          link_url: `/governance/audits/${a.id}`
        });
      }
    }

    // 2. GOVERNANCE: Audit Findings Due Dates
    const findingsRes = await query(`
      SELECT f.id, f.finding_code, f.title, f.due_date, f.status, f.severity, f.responsible_owner, a.id as audit_id, a.audit_code
      FROM audit_findings f
      JOIN audits a ON f.audit_id = a.id
      WHERE f.status != 'closed'
    `);

    for (const f of findingsRes.rows) {
      if (f.due_date) {
        const dateStr = f.due_date.toISOString ? f.due_date.toISOString().split('T')[0] : f.due_date;
        events.push({
          id: `finding-due-${f.id}`,
          title: `[Finding Due] ${f.finding_code}: ${f.title}`,
          description: `Responsible: ${f.responsible_owner}, Severity: ${f.severity}, Status: ${f.status}`,
          date: dateStr,
          due_date: dateStr,
          owner: f.responsible_owner || 'Finding Owner',
          module: 'governance',
          category: 'finding_due',
          status: f.status,
          severity: f.severity || 'medium',
          record_id: f.audit_id,
          link_url: `/governance/audits/${f.audit_id}`
        });
      }
    }

    // 3. GOVERNANCE: Activities
    const activitiesRes = await query(`
      SELECT id, name, due_date, status, activity_type, owner
      FROM governance_activities
    `);

    for (const ga of activitiesRes.rows) {
      if (ga.due_date) {
        const dateStr = ga.due_date.toISOString ? ga.due_date.toISOString().split('T')[0] : ga.due_date;
        events.push({
          id: `activity-${ga.id}`,
          title: `[Gov Activity] ${ga.name}`,
          description: `Owner: ${ga.owner}, Type: ${ga.activity_type || 'General'}, Status: ${ga.status}`,
          date: dateStr,
          due_date: dateStr,
          owner: ga.owner || 'Governance Team',
          module: 'governance',
          category: 'activity_due',
          status: ga.status,
          severity: ga.status === 'completed' ? 'low' : 'medium',
          record_id: ga.id,
          link_url: `/governance/activities`
        });
      }
    }

    // 4. RISK: Remediation Deadlines
    const riskTreatmentsRes = await query(`
      SELECT rt.id, rt.risk_id, rt.remediation_date, rt.status, r.risk_code, r.risk_name, r.risk_owner, ra.current_rating
      FROM risk_treatments rt
      JOIN risks r ON rt.risk_id = r.id
      LEFT JOIN risk_assessments ra ON r.id = ra.risk_id
      WHERE rt.remediation_date IS NOT NULL AND rt.status != 'completed'
    `);

    for (const rt of riskTreatmentsRes.rows) {
      const dateStr = rt.remediation_date.toISOString ? rt.remediation_date.toISOString().split('T')[0] : rt.remediation_date;
      events.push({
        id: `risk-treatment-${rt.id}`,
        title: `[Risk Remediation] ${rt.risk_code}: ${rt.risk_name}`,
        description: `Risk treatment remediation deadline. Rating: ${rt.current_rating || 'Medium'}, Status: ${rt.status}`,
        date: dateStr,
        due_date: dateStr,
        owner: rt.risk_owner || 'Risk Owner',
        module: 'risk',
        category: 'risk_remediation',
        status: rt.status,
        severity: rt.current_rating || 'medium',
        record_id: rt.risk_id,
        link_url: `/risk/registers/${rt.risk_id}`
      });
    }

    // 5. RISK: Exception expiry (risk exceptions are stored in risk_deviations)
    const deviationsRes = await query(`
      SELECT id, deviation_code, system_name, expiry_date, status, risk_rating, requestor_name
      FROM risk_deviations
      WHERE status = 'active'
    `);

    for (const d of deviationsRes.rows) {
      if (d.expiry_date) {
        const dateStr = d.expiry_date.toISOString ? d.expiry_date.toISOString().split('T')[0] : d.expiry_date;
        events.push({
          id: `deviation-expiry-${d.id}`,
          title: `[Exception Expiry] ${d.deviation_code}: ${d.system_name}`,
          description: `Approved risk exception expires on this date. Rating: ${d.risk_rating}`,
          date: dateStr,
          due_date: dateStr,
          owner: d.requestor_name || 'Requestor',
          module: 'risk',
          category: 'exception_expiry',
          status: d.status,
          severity: d.risk_rating || 'medium',
          record_id: d.id,
          link_url: `/risk/deviations`
        });
      }
    }

    // 5b. RISK: Open risk items and ongoing risk assessments
    const toDateStr = (value: any) => (value?.toISOString ? value.toISOString().split('T')[0] : value);
    const riskItemsRes = await query(`
      SELECT id, item_code, title, due_date, status, severity, owner
      FROM risk_items
      WHERE status <> 'closed' AND due_date IS NOT NULL
    `);
    for (const item of riskItemsRes.rows) {
      const dateStr = toDateStr(item.due_date);
      events.push({
        id: `risk-item-due-${item.id}`,
        title: `[Risk Item Due] ${item.item_code}: ${item.title}`,
        description: `Open risk item due for closure. Severity: ${item.severity}`,
        date: dateStr,
        due_date: dateStr,
        owner: item.owner,
        module: 'risk',
        category: 'risk_item_due',
        status: item.status,
        severity: item.severity,
        record_id: item.id,
        link_url: '/risk/items'
      });
    }

    const exercisesRes = await query(`
      SELECT id, assessment_code, title, target_end_date, status, lead_assessor
      FROM risk_assessment_exercises
      WHERE status IN ('planned', 'in_progress', 'under_review') AND target_end_date IS NOT NULL
    `);
    for (const exercise of exercisesRes.rows) {
      const dateStr = toDateStr(exercise.target_end_date);
      events.push({
        id: `risk-assessment-due-${exercise.id}`,
        title: `[Risk Assessment Due] ${exercise.assessment_code}: ${exercise.title}`,
        description: `Target completion date for the risk assessment. Status: ${exercise.status}`,
        date: dateStr,
        due_date: dateStr,
        owner: exercise.lead_assessor,
        module: 'risk',
        category: 'risk_assessment_due',
        status: exercise.status,
        severity: 'medium',
        record_id: exercise.id,
        link_url: '/risk/assessments'
      });
    }

    // 6. COMPLIANCE: Gaps Remediation
    const gapsRes = await query(`
      SELECT cg.id, cg.gap_description, cg.due_date, cg.severity, cg.status, cg.remediation_owner, fr.clause_number, f.code as framework_code, fr.id as requirement_id
      FROM compliance_gaps cg
      JOIN framework_requirements fr ON cg.requirement_id = fr.id
      JOIN frameworks f ON fr.framework_id = f.id
      WHERE cg.status IN ('open', 'in_progress')
    `);

    for (const g of gapsRes.rows) {
      if (g.due_date) {
        const dateStr = g.due_date.toISOString ? g.due_date.toISOString().split('T')[0] : g.due_date;
        events.push({
          id: `comp-gap-${g.id}`,
          title: `[Compliance Gap] ${g.framework_code} ${g.clause_number}`,
          description: `${g.gap_description} (Severity: ${g.severity})`,
          date: dateStr,
          due_date: dateStr,
          owner: g.remediation_owner || 'Remediation Lead',
          module: 'compliance',
          category: 'compliance_gap',
          status: g.status,
          severity: g.severity || 'medium',
          record_id: g.requirement_id,
          link_url: `/compliance/requirements/${g.requirement_id}`
        });
      }
    }

    // 7. DOCUMENTS: Review Due Dates
    const docsRes = await query(`
      SELECT id, title, document_number, end_date, status, document_type, owner_name
      FROM documents
      WHERE status != 'archived'
    `);

    for (const doc of docsRes.rows) {
      if (doc.end_date) {
        const dateStr = doc.end_date.toISOString ? doc.end_date.toISOString().split('T')[0] : doc.end_date;
        events.push({
          id: `doc-review-${doc.id}`,
          title: `[Doc Review] ${doc.document_number}: ${doc.title}`,
          description: `${doc.document_type.toUpperCase()} review deadline. Status: ${doc.status}`,
          date: dateStr,
          due_date: dateStr,
          owner: doc.owner_name || 'Document Owner',
          module: 'documents',
          category: 'document_review',
          status: doc.status,
          severity: doc.status === 'overdue' ? 'critical' : (doc.status === 'due_soon' ? 'high' : 'low'),
          record_id: doc.id,
          link_url: `/documents/${doc.id}`
        });
      }
    }

    // Filter by module if requested
    let filteredEvents = events;
    if (filters?.module && filters.module !== 'all') {
      filteredEvents = filteredEvents.filter(e => e.module === filters.module);
    }

    // Sort by date ascending
    filteredEvents.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    return filteredEvents;
  }
}
