import { query } from '../db';
import { CalendarEvent } from '../types';

export class CalendarService {
  static async getEvents(filters?: { start?: string; end?: string; module?: string }): Promise<CalendarEvent[]> {
    const events: CalendarEvent[] = [];

    // 1. GOVERNANCE: Audits
    const auditsRes = await query(`
      SELECT id, audit_code, name, start_date, target_completion_date, status
      FROM audits
      WHERE status != 'cancelled'
    `);

    for (const a of auditsRes.rows) {
      if (a.start_date) {
        events.push({
          id: `audit-start-${a.id}`,
          title: `[Audit Start] ${a.audit_code}: ${a.name}`,
          description: `Audit kickoff date for ${a.name}. Status: ${a.status}`,
          date: a.start_date.toISOString ? a.start_date.toISOString().split('T')[0] : a.start_date,
          module: 'governance',
          category: 'audit_start',
          status: a.status,
          record_id: a.id,
          link_url: `/governance/audits/${a.id}`
        });
      }
      if (a.target_completion_date) {
        events.push({
          id: `audit-due-${a.id}`,
          title: `[Audit Due] ${a.audit_code}: ${a.name}`,
          description: `Target completion deadline for ${a.name}. Status: ${a.status}`,
          date: a.target_completion_date.toISOString ? a.target_completion_date.toISOString().split('T')[0] : a.target_completion_date,
          module: 'governance',
          category: 'audit_due',
          status: a.status,
          severity: a.status === 'completed' ? 'low' : 'high',
          record_id: a.id,
          link_url: `/governance/audits/${a.id}`
        });
      }
    }

    // 2. GOVERNANCE: Activities
    const activitiesRes = await query(`
      SELECT id, name, due_date, status, activity_type, owner
      FROM governance_activities
    `);

    for (const ga of activitiesRes.rows) {
      if (ga.due_date) {
        events.push({
          id: `activity-${ga.id}`,
          title: `[Gov Activity] ${ga.name}`,
          description: `Owner: ${ga.owner}, Type: ${ga.activity_type}, Status: ${ga.status}`,
          date: ga.due_date.toISOString ? ga.due_date.toISOString().split('T')[0] : ga.due_date,
          module: 'governance',
          category: 'activity_due',
          status: ga.status,
          severity: ga.status === 'completed' ? 'low' : 'medium',
          record_id: ga.id,
          link_url: `/governance/activities`
        });
      }
    }

    // 3. RISK: Remediation Deadlines
    const riskTreatmentsRes = await query(`
      SELECT rt.id, rt.risk_id, rt.remediation_date, rt.status, r.risk_code, r.risk_name, ra.current_rating
      FROM risk_treatments rt
      JOIN risks r ON rt.risk_id = r.id
      LEFT JOIN risk_assessments ra ON r.id = ra.risk_id
      WHERE rt.remediation_date IS NOT NULL AND rt.status != 'completed'
    `);

    for (const rt of riskTreatmentsRes.rows) {
      events.push({
        id: `risk-treatment-${rt.id}`,
        title: `[Risk Remediation] ${rt.risk_code}: ${rt.risk_name}`,
        description: `Risk treatment remediation deadline. Rating: ${rt.current_rating || 'Medium'}, Status: ${rt.status}`,
        date: rt.remediation_date.toISOString ? rt.remediation_date.toISOString().split('T')[0] : rt.remediation_date,
        module: 'risk',
        category: 'risk_remediation',
        status: rt.status,
        severity: rt.current_rating || 'medium',
        record_id: rt.risk_id,
        link_url: `/risk/registers/${rt.risk_id}`
      });
    }

    // 4. RISK: Deviations Expiry
    const deviationsRes = await query(`
      SELECT id, deviation_code, system_name, expiry_date, status, risk_rating
      FROM risk_deviations
      WHERE status = 'active'
    `);

    for (const d of deviationsRes.rows) {
      if (d.expiry_date) {
        events.push({
          id: `deviation-expiry-${d.id}`,
          title: `[Deviation Expiry] ${d.deviation_code}: ${d.system_name}`,
          description: `Approved risk deviation expires on this date. Rating: ${d.risk_rating}`,
          date: d.expiry_date.toISOString ? d.expiry_date.toISOString().split('T')[0] : d.expiry_date,
          module: 'risk',
          category: 'deviation_expiry',
          status: d.status,
          severity: d.risk_rating || 'medium',
          record_id: d.id,
          link_url: `/risk/deviations`
        });
      }
    }

    // 5. COMPLIANCE: Gaps Remediation
    const gapsRes = await query(`
      SELECT cg.id, cg.gap_description, cg.due_date, cg.severity, cg.status, fr.clause_number, f.code as framework_code, fr.id as requirement_id
      FROM compliance_gaps cg
      JOIN framework_requirements fr ON cg.requirement_id = fr.id
      JOIN frameworks f ON fr.framework_id = f.id
      WHERE cg.status IN ('open', 'in_progress')
    `);

    for (const g of gapsRes.rows) {
      if (g.due_date) {
        events.push({
          id: `comp-gap-${g.id}`,
          title: `[Compliance Gap] ${g.framework_code} ${g.clause_number}`,
          description: `${g.gap_description} (Severity: ${g.severity})`,
          date: g.due_date.toISOString ? g.due_date.toISOString().split('T')[0] : g.due_date,
          module: 'compliance',
          category: 'compliance_gap',
          status: g.status,
          severity: g.severity || 'medium',
          record_id: g.requirement_id,
          link_url: `/compliance/requirements/${g.requirement_id}`
        });
      }
    }

    // 6. DOCUMENTS: Review Due Dates
    const docsRes = await query(`
      SELECT id, title, document_number, end_date, status, document_type
      FROM documents
      WHERE status != 'archived'
    `);

    for (const doc of docsRes.rows) {
      if (doc.end_date) {
        events.push({
          id: `doc-review-${doc.id}`,
          title: `[Doc Review] ${doc.document_number}: ${doc.title}`,
          description: `${doc.document_type.toUpperCase()} review deadline. Status: ${doc.status}`,
          date: doc.end_date.toISOString ? doc.end_date.toISOString().split('T')[0] : doc.end_date,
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
