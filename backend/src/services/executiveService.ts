import { matrixSize } from '../utils/riskMatrixEngine';
import { query } from '../db';
import { RISK_RATINGS, RiskRating } from '../types';
import { calculateDocumentStatus } from '../utils/dateForecast';
import { ComplianceService } from './complianceService';
import { SettingsService } from './settingsService';

/**
 * One read-only summary of the four modules for the Executive Overview page: the figures management
 * asks for (exposure, compliance, audit issue ageing, document currency), computed with the same
 * rules as each module's own pages so the numbers agree:
 *   - compliance %  = (compliant + 0.5 x partially compliant) / applicable, as on the Compliance dashboard;
 *   - risk ratings  = the current rating of open (not closed) risks, as on the Risk dashboard;
 *   - document status = calculateDocumentStatus (overdue / due within 90 days / current), as in Document Tracking.
 */

/** Annex A themes of ISO/IEC 27001:2022, which have no heading record of their own. */
const ISO27001_THEMES: Record<string, string> = {
  'A.5': 'Organizational controls',
  'A.6': 'People controls',
  'A.7': 'Physical controls',
  'A.8': 'Technological controls',
};

/** "5.1.2" -> "5"; "A.5.15" -> "A.5". */
const domainKeySql = `CASE WHEN fr.clause_number ~ '^[A-Z]\\.' THEN split_part(fr.clause_number, '.', 1) || '.' || split_part(fr.clause_number, '.', 2)
  ELSE split_part(fr.clause_number, '.', 1) END`;

const naturalKey = (key: string) => key.replace(/\d+/g, digits => digits.padStart(4, '0'));
const pct = (compliant: number, partial: number, applicable: number) =>
  applicable > 0 ? Math.round(((compliant + 0.5 * partial) / applicable) * 100) : 0;
const isoDate = (value: unknown) => (value ? String(value instanceof Date ? value.toISOString() : value).slice(0, 10) : null);

export class ExecutiveService {
  static async getOverview() {
    const [risk, compliance, governance, documents] = await Promise.all([
      this.riskSummary(),
      this.complianceSummary(),
      this.governanceSummary(),
      this.documentSummary(),
    ]);
    return { generated_at: new Date().toISOString(), risk, compliance, governance, documents };
  }

  private static async riskSummary() {
    const matrix = (await query<{ rating_labels: Record<string, string> | null; score_thresholds: Record<string, [number, number]> | null; likelihood_levels: any; calculation_method: string | null }>(
      'SELECT rating_labels, score_thresholds, likelihood_levels, calculation_method FROM risk_scoring_matrices WHERE is_active = TRUE LIMIT 1')).rows[0];
    // Highest possible score on the active matrix: 25 on a 5x5, 9 on a 3x3 (Likelihood x Impact).
    const size = matrixSize(matrix as any);
    const maxScore = matrix?.calculation_method === 'addition' ? size * 2 : size * size;
    // Risk Items are the working list of risks being tracked; the Enterprise Risk Register is only the
    // repository of risk definitions. Every risk figure on the overview therefore comes from risk_items.
    const itemRows = (await query<any>(`
      SELECT id, item_code, title, category, owner, person_in_charge, status,
        current_score, COALESCE(current_rating, severity) AS rating, inherent_score,
        COALESCE(remediation_date, due_date) AS due_date, progress_status,
        (status <> 'closed' AND COALESCE(remediation_date, due_date) < CURRENT_DATE) AS overdue
      FROM risk_items
    `)).rows;
    const rows = itemRows.filter(row => row.status !== 'closed');

    const byRating = Object.fromEntries(RISK_RATINGS.map(rating => [rating, 0])) as Record<RiskRating, number>;
    let unrated = 0;
    for (const row of rows) {
      if (row.rating && row.rating in byRating) byRating[row.rating as RiskRating] += 1;
      else unrated += 1;
    }

    const scored = rows.filter(row => row.current_score !== null && row.current_score !== undefined);
    const withInherent = scored.filter(row => row.inherent_score !== null && row.inherent_score !== undefined);
    const avg = (values: number[]) => (values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10 : null);

    const topRisks = [...scored]
      .sort((a, b) => Number(b.current_score) - Number(a.current_score) || String(a.item_code).localeCompare(String(b.item_code), undefined, { numeric: true }))
      .slice(0, 5)
      .map(row => ({
        id: row.id,
        code: row.item_code,
        name: row.title,
        category: row.category,
        owner: row.person_in_charge || row.owner,
        current_score: Number(row.current_score),
        current_rating: row.rating,
        inherent_score: row.inherent_score === null ? null : Number(row.inherent_score),
        treatment_due: isoDate(row.due_date),
        treatment_status: row.progress_status || null,
      }));

    const exceptions = (await query<{ active: number; expiring: number }>(`
      SELECT COUNT(*) FILTER (WHERE status = 'active')::int AS active,
        COUNT(*) FILTER (WHERE status = 'active' AND expiry_date IS NOT NULL AND expiry_date <= CURRENT_DATE + INTERVAL '30 days')::int AS expiring
      FROM risk_deviations
    `)).rows[0];

    const items = {
      total: itemRows.length,
      open: rows.length,
      in_progress: rows.filter(row => row.status === 'in_progress').length,
      closed: itemRows.length - rows.length,
      overdue: rows.filter(row => row.overdue).length,
    };

    // Ratings the Risk headline tracks: the configured lowest rating and everything above it.
    const minRating = await SettingsService.get('executive_risk_min_rating');
    const headlineLabel = await SettingsService.get('executive_risk_headline_label');
    const trackedRatings = RISK_RATINGS.slice(RISK_RATINGS.indexOf(minRating)).reverse() as RiskRating[]; // RISK_RATINGS runs low -> critical

    return {
      open_total: rows.length,
      tracking: {
        min_rating: minRating,
        label: headlineLabel,
        ratings: trackedRatings,
        open: trackedRatings.reduce((sum, rating) => sum + byRating[rating], 0),
      },
      items,
      by_rating: byRating,
      unrated,
      rating_labels: matrix?.rating_labels || {},
      score_thresholds: matrix?.score_thresholds || {},
      matrix_size: size,
      max_score: maxScore,
      top_risks: topRisks,
      reduction: {
        risks_with_both_scores: withInherent.length,
        avg_inherent: avg(withInherent.map(row => Number(row.inherent_score))),
        avg_current: avg(withInherent.map(row => Number(row.current_score))),
      },
      exceptions: { active: exceptions?.active || 0, expiring_30d: exceptions?.expiring || 0 },
    };
  }

  private static async complianceSummary() {
    const dashboard = await ComplianceService.getDashboardMetrics();
    const frameworks = dashboard.framework_metrics;

    const domainRows = (await query<any>(`
      SELECT f.id AS framework_id, f.code, ${domainKeySql} AS domain,
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE ca.compliance_status = 'compliant')::int AS compliant,
        COUNT(*) FILTER (WHERE ca.compliance_status = 'partially_compliant')::int AS partially_compliant,
        COUNT(*) FILTER (WHERE ca.compliance_status = 'non_compliant')::int AS non_compliant,
        COUNT(*) FILTER (WHERE ca.compliance_status = 'not_applicable' OR ca.applicability = 'not_applicable')::int AS not_applicable,
        COUNT(*) FILTER (WHERE ca.compliance_status = 'not_assessed' OR ca.compliance_status IS NULL)::int AS not_assessed,
        COUNT(*) FILTER (WHERE ca.applicability = 'applicable' OR ca.applicability IS NULL)::int AS applicable
      FROM frameworks f
      JOIN framework_requirements fr ON fr.framework_id = f.id AND fr.is_assessable = TRUE
      LEFT JOIN compliance_assessments ca ON ca.requirement_id = fr.id
      WHERE f.lifecycle_status <> 'archived'
      GROUP BY f.id, f.code, domain
    `)).rows;
    const headings = (await query<{ framework_id: string; clause_number: string; title: string }>(`
      SELECT framework_id, clause_number, title FROM framework_requirements
      WHERE is_assessable = FALSE AND clause_number !~ '^[A-Z]?\\.?[0-9]+\\.[0-9]'
    `)).rows;
    const headingTitle = new Map(headings.map(row => [`${row.framework_id}|${row.clause_number}`, row.title]));

    const domainsByFramework = new Map<string, any[]>();
    for (const row of domainRows) {
      const title = headingTitle.get(`${row.framework_id}|${row.domain}`)
        || (row.code.startsWith('ISO-IEC-27001') ? ISO27001_THEMES[row.domain] : null) || null;
      const list = domainsByFramework.get(row.framework_id) || [];
      list.push({
        key: row.domain,
        title,
        total: row.total,
        compliant: row.compliant,
        partially_compliant: row.partially_compliant,
        non_compliant: row.non_compliant,
        not_applicable: row.not_applicable,
        not_assessed: row.not_assessed,
        compliance_percentage: pct(row.compliant, row.partially_compliant, row.applicable),
      });
      domainsByFramework.set(row.framework_id, list);
    }

    const gaps = (await query<{ severity: string | null; open: number; overdue: number }>(`
      SELECT severity, COUNT(*)::int AS open, COUNT(*) FILTER (WHERE due_date < CURRENT_DATE)::int AS overdue
      FROM compliance_gaps WHERE status IN ('open', 'in_progress') GROUP BY severity
    `)).rows;

    return {
      overall_percentage: dashboard.overall_compliance_percentage,
      target_percentage: await SettingsService.get('compliance_target_percentage'),
      frameworks: frameworks.map(framework => ({
        id: framework.id,
        code: framework.code,
        name: framework.name,
        version: framework.version,
        total: framework.total,
        applicable: framework.applicable,
        compliant: framework.compliant,
        partially_compliant: framework.partially_compliant,
        non_compliant: framework.non_compliant,
        not_applicable: framework.not_applicable,
        not_assessed: framework.not_assessed,
        compliance_percentage: framework.compliance_percentage,
        domains: (domainsByFramework.get(framework.id) || []).sort((a, b) => naturalKey(a.key).localeCompare(naturalKey(b.key))),
      })),
      gaps: {
        open: gaps.reduce((sum, row) => sum + row.open, 0),
        overdue: gaps.reduce((sum, row) => sum + row.overdue, 0),
        by_severity: gaps.map(row => ({ severity: row.severity || 'unrated', open: row.open, overdue: row.overdue })),
      },
    };
  }

  private static async governanceSummary() {
    const findings = (await query<any>(`
      SELECT f.id, f.finding_code, f.title, f.severity, f.status, f.due_date, f.responsible_bu, f.responsible_owner,
        a.name AS audit_name, (CURRENT_DATE - f.due_date)::int AS days_overdue
      FROM audit_findings f JOIN audits a ON a.id = f.audit_id
      WHERE f.status <> 'closed'
    `)).rows;
    const closedLast90 = (await query<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM audit_findings WHERE status = 'closed' AND closure_date >= CURRENT_DATE - INTERVAL '90 days'`)).rows[0]?.count || 0;

    type SeverityKey = 'critical' | 'high' | 'medium' | 'low' | 'not_rated';
    const severityKey = (severity: string | null): SeverityKey =>
      severity === 'critical' || severity === 'high' || severity === 'medium' || severity === 'low' ? severity : 'not_rated';
    const buckets = [
      { key: 'not_due', label: 'Not yet due' },
      { key: '1_30', label: '1-30 days overdue' },
      { key: '31_90', label: '31-90 days overdue' },
      { key: '90_plus', label: 'Over 90 days overdue' },
    ].map(bucket => ({ ...bucket, critical: 0, high: 0, medium: 0, low: 0, not_rated: 0, total: 0 }));
    const bucketFor = (days: number | null) =>
      days === null || days <= 0 ? buckets[0] : days <= 30 ? buckets[1] : days <= 90 ? buckets[2] : buckets[3];

    const overdueByBu = new Map<string, number>();
    for (const finding of findings) {
      const bucket = bucketFor(finding.days_overdue);
      bucket[severityKey(finding.severity)] += 1;
      bucket.total += 1;
      if (finding.days_overdue > 0) {
        const unit = finding.responsible_bu || finding.responsible_owner || 'Unassigned';
        overdueByBu.set(unit, (overdueByBu.get(unit) || 0) + 1);
      }
    }

    return {
      open_findings: findings.length,
      overdue_findings: findings.filter(finding => finding.days_overdue > 0).length,
      critical_high_open: findings.filter(finding => finding.severity === 'critical' || finding.severity === 'high').length,
      closed_last_90d: closedLast90,
      ageing: buckets,
      overdue_by_unit: [...overdueByBu.entries()]
        .map(([unit, count]) => ({ unit, count }))
        .sort((a, b) => b.count - a.count || a.unit.localeCompare(b.unit))
        .slice(0, 6),
    };
  }

  private static async documentSummary() {
    const rows = (await query<any>(`
      SELECT id, document_number, title, document_type, owner_name, department, end_date
      FROM documents WHERE repository_status IS DISTINCT FROM 'missing'
    `)).rows;
    const counts = { current: 0, due_soon: 0, overdue: 0, no_review_date: 0 };
    const today = new Date();
    const upcoming: any[] = [];
    for (const row of rows) {
      const status = calculateDocumentStatus(row.end_date);
      if (status === 'overdue') counts.overdue += 1;
      else if (status === 'due_soon') counts.due_soon += 1;
      else if (status === 'draft') counts.no_review_date += 1;
      else counts.current += 1;
      if (status === 'overdue' || status === 'due_soon') {
        upcoming.push({
          id: row.id,
          number: row.document_number,
          title: row.title,
          type: row.document_type,
          owner: row.owner_name || row.department,
          review_date: isoDate(row.end_date),
          days: Math.round((new Date(row.end_date).getTime() - today.getTime()) / 86400000),
          status,
        });
      }
    }
    const withDate = rows.length - counts.no_review_date;
    return {
      total: rows.length,
      ...counts,
      current_percentage: withDate > 0 ? Math.round((counts.current / withDate) * 100) : 0,
      upcoming: upcoming.sort((a, b) => a.days - b.days).slice(0, 8),
    };
  }
}
