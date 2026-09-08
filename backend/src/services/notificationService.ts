import { query } from '../db';
import { Notification } from '../types';
import { calculateDocumentStatus } from '../utils/dateForecast';

export class NotificationService {
  static async getLiveAlerts(userId?: string): Promise<{
    notifications: any[];
    summary: {
      total: number;
      critical: number;
      warning: number;
      info: number;
      overdue_items: number;
      due_soon_items: number;
    };
  }> {
    const alerts: any[] = [];
    let overdueCount = 0;
    let dueSoonCount = 0;

    // 1. Check Document Reviews
    const docs = await query('SELECT id, title, document_number, end_date FROM documents WHERE status != \'archived\'');
    for (const doc of docs.rows) {
      const status = calculateDocumentStatus(doc.end_date);
      const daysLeft = Math.ceil((new Date(doc.end_date).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
      
      if (status === 'overdue') {
        overdueCount++;
        alerts.push({
          id: `notif-doc-overdue-${doc.id}`,
          title: `Overdue Policy Review: ${doc.document_number}`,
          message: `${doc.title} review date was ${Math.abs(daysLeft)} days ago. Immediate governance review required.`,
          module: 'documents',
          severity: 'critical',
          item_id: doc.id,
          link_url: `/documents/${doc.id}`,
          date: doc.end_date
        });
      } else if (status === 'due_soon') {
        dueSoonCount++;
        alerts.push({
          id: `notif-doc-duesoon-${doc.id}`,
          title: `Policy Renewal Due Soon: ${doc.document_number}`,
          message: `${doc.title} is scheduled for review in ${daysLeft} days.`,
          module: 'documents',
          severity: 'warning',
          item_id: doc.id,
          link_url: `/documents/${doc.id}`,
          date: doc.end_date
        });
      }

      // 21-Day Reviewer Notification / Email Reminder Trigger
      if (daysLeft <= 21 && daysLeft > 0) {
        alerts.push({
          id: `notif-doc-reminder21-${doc.id}`,
          title: `Reviewer Reminder (21 Days): ${doc.document_number}`,
          message: `${doc.title} review is due in ${daysLeft} days. Automated reviewer email notification triggered.`,
          module: 'documents',
          severity: 'warning',
          item_id: doc.id,
          link_url: `/documents/${doc.id}`,
          date: doc.end_date
        });
      }
    }

    // 2. Check Ongoing Audits
    const audits = await query(`
      SELECT id, audit_code, name, target_completion_date, status
      FROM audits
      WHERE status IN ('in_progress', 'planned', 'under_review')
    `);
    for (const a of audits.rows) {
      const daysLeft = Math.ceil((new Date(a.target_completion_date).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
      if (daysLeft < 0) {
        overdueCount++;
        alerts.push({
          id: `notif-audit-overdue-${a.id}`,
          title: `Audit Past Target Completion Date: ${a.audit_code}`,
          message: `${a.name} target completion date was ${Math.abs(daysLeft)} days ago.`,
          module: 'governance',
          severity: 'critical',
          item_id: a.id,
          link_url: `/governance/audits/${a.id}`,
          date: a.target_completion_date
        });
      } else if (daysLeft <= 14) {
        dueSoonCount++;
        alerts.push({
          id: `notif-audit-duesoon-${a.id}`,
          title: `Audit Target Date Approaching: ${a.audit_code}`,
          message: `${a.name} completion deadline is in ${daysLeft} days.`,
          module: 'governance',
          severity: 'warning',
          item_id: a.id,
          link_url: `/governance/audits/${a.id}`,
          date: a.target_completion_date
        });
      }
    }

    // 3. Check Audit Findings Remediation
    const findings = await query(`
      SELECT f.id, f.finding_code, f.title, f.due_date, f.severity, a.id as audit_id, a.audit_code
      FROM audit_findings f
      JOIN audits a ON f.audit_id = a.id
      WHERE f.status IN ('open', 'remediation_in_progress')
    `);
    for (const f of findings.rows) {
      const daysLeft = Math.ceil((new Date(f.due_date).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
      if (daysLeft < 0) {
        overdueCount++;
        alerts.push({
          id: `notif-finding-overdue-${f.id}`,
          title: `Overdue Finding Remediation: ${f.finding_code}`,
          message: `Finding "${f.title}" (${f.severity.toUpperCase()}) was due for remediation ${Math.abs(daysLeft)} days ago.`,
          module: 'governance',
          severity: 'critical',
          item_id: f.audit_id,
          link_url: `/governance/audits/${f.audit_id}`,
          date: f.due_date
        });
      } else if (daysLeft <= 7) {
        dueSoonCount++;
        alerts.push({
          id: `notif-finding-duesoon-${f.id}`,
          title: `Finding Remediation Due Soon: ${f.finding_code}`,
          message: `Finding "${f.title}" remediation deadline in ${daysLeft} days.`,
          module: 'governance',
          severity: f.severity === 'critical' ? 'critical' : 'warning',
          item_id: f.audit_id,
          link_url: `/governance/audits/${f.audit_id}`,
          date: f.due_date
        });
      }
    }

    // 4. Check Risk Treatment Deadlines
    const riskTreatments = await query(`
      SELECT rt.id, rt.risk_id, rt.remediation_date, r.risk_code, r.risk_name, ra.current_rating
      FROM risk_treatments rt
      JOIN risks r ON rt.risk_id = r.id
      LEFT JOIN risk_assessments ra ON r.id = ra.risk_id
      WHERE rt.status IN ('in_progress', 'not_started') AND rt.remediation_date IS NOT NULL
    `);
    for (const rt of riskTreatments.rows) {
      const daysLeft = Math.ceil((new Date(rt.remediation_date).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
      if (daysLeft < 0) {
        overdueCount++;
        alerts.push({
          id: `notif-risk-overdue-${rt.id}`,
          title: `Overdue Risk Treatment: ${rt.risk_code}`,
          message: `Remediation plan for "${rt.risk_name}" is overdue by ${Math.abs(daysLeft)} days.`,
          module: 'risk',
          severity: 'critical',
          item_id: rt.risk_id,
          link_url: `/risk/registers/${rt.risk_id}`,
          date: rt.remediation_date
        });
      } else if (daysLeft <= 14) {
        dueSoonCount++;
        alerts.push({
          id: `notif-risk-duesoon-${rt.id}`,
          title: `Risk Treatment Milestone Due Soon: ${rt.risk_code}`,
          message: `Remediation for "${rt.risk_name}" is due in ${daysLeft} days.`,
          module: 'risk',
          severity: rt.current_rating === 'critical' ? 'critical' : 'warning',
          item_id: rt.risk_id,
          link_url: `/risk/registers/${rt.risk_id}`,
          date: rt.remediation_date
        });
      }
    }

    // 5. Check Compliance Gaps
    const compGaps = await query(`
      SELECT cg.id, cg.gap_description, cg.due_date, cg.severity, fr.id as req_id, fr.clause_number, f.code as framework_code
      FROM compliance_gaps cg
      JOIN framework_requirements fr ON cg.requirement_id = fr.id
      JOIN frameworks f ON fr.framework_id = f.id
      WHERE cg.status IN ('open', 'in_progress')
    `);
    for (const g of compGaps.rows) {
      const daysLeft = Math.ceil((new Date(g.due_date).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
      if (daysLeft < 0) {
        overdueCount++;
        alerts.push({
          id: `notif-gap-overdue-${g.id}`,
          title: `Overdue Compliance Gap: ${g.framework_code} ${g.clause_number}`,
          message: `Gap remediation action was due ${Math.abs(daysLeft)} days ago.`,
          module: 'compliance',
          severity: 'critical',
          item_id: g.req_id,
          link_url: `/compliance/requirements/${g.req_id}`,
          date: g.due_date
        });
      } else if (daysLeft <= 14) {
        dueSoonCount++;
        alerts.push({
          id: `notif-gap-duesoon-${g.id}`,
          title: `Compliance Action Due Soon: ${g.framework_code} ${g.clause_number}`,
          message: `Gap remediation action due in ${daysLeft} days.`,
          module: 'compliance',
          severity: 'warning',
          item_id: g.req_id,
          link_url: `/compliance/requirements/${g.req_id}`,
          date: g.due_date
        });
      }
    }

    // Sort by severity (critical first) then by date
    alerts.sort((a, b) => {
      if (a.severity === 'critical' && b.severity !== 'critical') return -1;
      if (b.severity === 'critical' && a.severity !== 'critical') return 1;
      return new Date(a.date).getTime() - new Date(b.date).getTime();
    });

    const criticalCount = alerts.filter(a => a.severity === 'critical').length;
    const warningCount = alerts.filter(a => a.severity === 'warning').length;
    const infoCount = alerts.filter(a => a.severity === 'info').length;

    return {
      notifications: alerts,
      summary: {
        total: alerts.length,
        critical: criticalCount,
        warning: warningCount,
        info: infoCount,
        overdue_items: overdueCount,
        due_soon_items: dueSoonCount
      }
    };
  }
}
