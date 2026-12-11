import { query, withTransaction } from '../db';
import { Risk, RiskAssessment, RiskTreatment, RiskComment, RiskScoringMatrix, RiskDeviation, RiskScoringFactor, FactorCalculationMethod, RISK_RATINGS, RISK_RESPONSES, RiskRating } from '../types';
import { invalidFactorMessage, matrixSize } from '../utils/riskMatrixEngine';
import { nextRecordCode } from '../utils/recordCodes';
import { cleanFactors, RiskScoringService } from './riskScoringService';
import { buildInsert, buildUpdate, profileValues, assertDateFields } from '../utils/riskProfile';
import { logAuditTrail } from '../middleware/audit';

const badRequest = (message: string) => Object.assign(new Error(message), { statusCode: 400 });
const blankToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v ?? null);
const FACTOR_METHODS: FactorCalculationMethod[] = ['equal_average', 'weighted_average', 'maximum'];

const assertRating = (value: unknown, field: string) => {
  if (value !== undefined && value !== null && value !== '' && !(RISK_RATINGS as readonly string[]).includes(String(value))) {
    throw badRequest(`Invalid ${field}: ${value}`);
  }
};
const assertResponse = (value: unknown) => {
  if (value !== undefined && value !== null && value !== '' && !(RISK_RESPONSES as readonly string[]).includes(String(value))) {
    throw badRequest(`Invalid risk response: ${value}`);
  }
};
const assertFactors = (...sets: Array<Record<string, unknown> | null | undefined>) => {
  for (const set of sets) {
    const message = invalidFactorMessage(set);
    if (message) throw badRequest(message);
  }
};

export class RiskService {
  // =========================================================================
  // 1. RISK DASHBOARD METRICS
  // =========================================================================
  static async getDashboardMetrics(): Promise<{
    heatmap: { likelihood: number; impact: number; count: number; risks: Array<{ id: string; risk_code: string; risk_name: string; rating: string }> }[];
    by_rating: Record<RiskRating, number>;
    by_category: { category: string; count: number }[];
    by_owner: { owner: string; count: number }[];
    by_status: { status: string; count: number }[];
    by_year: { year: number; count: number }[];
    trend: { posture: 'increasing' | 'decreasing' | 'stable'; description: string };
    active_matrix: RiskScoringMatrix | null;
  }> {
    // 1. Fetch active matrix
    const matrixRes = await query<RiskScoringMatrix>('SELECT * FROM risk_scoring_matrices WHERE is_active = true LIMIT 1');
    const activeMatrix = matrixRes.rows[0] || null;

    // 2. Heatmap & Ratings
    const risksWithAssessments = await query(`
      SELECT 
        r.id, r.risk_code, r.risk_name, r.category, r.risk_owner, r.status, r.risk_date,
        ra.current_likelihood, ra.current_impact, ra.current_score, ra.current_rating,
        ra.inherent_score, ra.inherent_rating
      FROM risks r
      LEFT JOIN risk_assessments ra ON r.id = ra.risk_id
      WHERE r.status != 'closed'
    `);

    // Initialise the grid at the active matrix's size (3x3, 4x4 or 5x5)
    const size = matrixSize(activeMatrix);
    const gridMap = new Map<string, { likelihood: number; impact: number; count: number; risks: any[] }>();
    for (let l = 1; l <= size; l++) {
      for (let i = 1; i <= size; i++) {
        gridMap.set(`${l}-${i}`, { likelihood: l, impact: i, count: 0, risks: [] });
      }
    }

    const ratingCounts: Record<RiskRating, number> = { low: 0, medium: 0, medium_high: 0, high: 0, critical: 0 };
    const categoryMap: { [key: string]: number } = {};
    const ownerMap: { [key: string]: number } = {};
    const statusMap: { [key: string]: number } = {};
    const yearMap: { [key: number]: number } = {};

    let totalInherentScore = 0;
    let totalCurrentScore = 0;
    let scoredRisksCount = 0;

    for (const row of risksWithAssessments.rows) {
      const l = Math.max(1, Math.min(size, Math.round(Number(row.current_likelihood) || Math.ceil(size / 2))));
      const i = Math.max(1, Math.min(size, Math.round(Number(row.current_impact) || Math.ceil(size / 2))));
      const key = `${l}-${i}`;

      const cell = gridMap.get(key);
      if (cell) {
        cell.count += 1;
        cell.risks.push({
          id: row.id,
          risk_code: row.risk_code,
          risk_name: row.risk_name,
          rating: row.current_rating || 'medium'
        });
      }

      // Rating counts
      const r = (row.current_rating || 'medium').toLowerCase() as keyof typeof ratingCounts;
      if (ratingCounts[r] !== undefined) {
        ratingCounts[r] += 1;
      }

      // Category counts
      categoryMap[row.category] = (categoryMap[row.category] || 0) + 1;

      // Owner counts
      ownerMap[row.risk_owner] = (ownerMap[row.risk_owner] || 0) + 1;

      // Status counts
      statusMap[row.status] = (statusMap[row.status] || 0) + 1;

      // Year counts
      const year = new Date(row.risk_date).getFullYear();
      if (!isNaN(year)) {
        yearMap[year] = (yearMap[year] || 0) + 1;
      }

      if (row.inherent_score && row.current_score) {
        totalInherentScore += Number(row.inherent_score);
        totalCurrentScore += Number(row.current_score);
        scoredRisksCount++;
      }
    }

    // Trend calculation
    let posture: 'increasing' | 'decreasing' | 'stable' = 'stable';
    let description = 'Risk posture is steady with balanced mitigations in place.';

    if (scoredRisksCount > 0) {
      const avgInherent = totalInherentScore / scoredRisksCount;
      const avgCurrent = totalCurrentScore / scoredRisksCount;
      if (avgCurrent < avgInherent * 0.8) {
        posture = 'decreasing';
        description = `Risk posture is decreasing (improving). Average risk score reduced by ${Math.round(((avgInherent - avgCurrent) / avgInherent) * 100)}% via active security treatments.`;
      } else if (avgCurrent > avgInherent * 1.05) {
        posture = 'increasing';
        description = 'Risk posture is increasing due to unmitigated residual exposures.';
      }
    }

    return {
      heatmap: Array.from(gridMap.values()),
      by_rating: ratingCounts,
      by_category: Object.entries(categoryMap).map(([category, count]) => ({ category, count })),
      by_owner: Object.entries(ownerMap).map(([owner, count]) => ({ owner, count })),
      by_status: Object.entries(statusMap).map(([status, count]) => ({ status, count })),
      by_year: Object.entries(yearMap).map(([year, count]) => ({ year: Number(year), count })),
      trend: { posture, description },
      active_matrix: activeMatrix
    };
  }

  // =========================================================================
  // 2. RISK REGISTER & DETAIL
  // =========================================================================
  static async listRisks(filters?: {
    search?: string;
    owner?: string;
    category?: string;
    status?: string;
    rating?: string;
    year?: string;
  }): Promise<Risk[]> {
    let sql = `
      SELECT 
        r.*,
        json_build_object(
          'id', ra.id,
          'inherent_likelihood', ra.inherent_likelihood,
          'inherent_impact', ra.inherent_impact,
          'inherent_score', ra.inherent_score,
          'inherent_rating', ra.inherent_rating,
          'inherent_factors', ra.inherent_factors,
          'existing_measures', ra.existing_measures,
          'current_likelihood', ra.current_likelihood,
          'current_impact', ra.current_impact,
          'current_score', ra.current_score,
          'current_rating', ra.current_rating,
          'current_factors', ra.current_factors,
          'assessment_date', ra.assessment_date
        ) as assessment,
        json_build_object(
          'id', rt.id,
          'treatment_required', rt.treatment_required,
          'treatment_strategy', rt.treatment_strategy,
          'treatment_plan', rt.treatment_plan,
          'residual_rating', rt.residual_rating,
          'risk_response', rt.risk_response,
          'remediation_date', rt.remediation_date,
          'progress_percent', rt.progress_percent,
          'progress_status', rt.progress_status,
          'status', rt.status
        ) as treatment
      FROM risks r
      LEFT JOIN risk_assessments ra ON r.id = ra.risk_id
      LEFT JOIN risk_treatments rt ON r.id = rt.risk_id
      WHERE 1=1
    `;
    const isClean = (v?: string) => Boolean(v && v !== 'all' && v !== 'undefined' && v !== 'null' && v.trim() !== '');
    const params: any[] = [];
    let idx = 1;

    if (isClean(filters?.owner)) {
      sql += ` AND r.risk_owner ILIKE $${idx++}`;
      params.push(`%${filters!.owner}%`);
    }

    if (isClean(filters?.category)) {
      sql += ` AND r.category = $${idx++}`;
      params.push(filters!.category);
    }

    if (isClean(filters?.status)) {
      sql += ` AND r.status = $${idx++}`;
      params.push(filters!.status);
    }

    if (isClean(filters?.rating)) {
      sql += ` AND ra.current_rating = $${idx++}`;
      params.push(filters!.rating!.toLowerCase());
    }

    if (isClean(filters?.year)) {
      sql += ` AND EXTRACT(YEAR FROM r.risk_date) = $${idx++}`;
      params.push(Number(filters!.year));
    }

    if (isClean(filters?.search)) {
      sql += ` AND (r.risk_name ILIKE $${idx} OR r.risk_code ILIKE $${idx} OR r.system_name ILIKE $${idx} OR r.gar_number ILIKE $${idx} OR r.description ILIKE $${idx})`;
      params.push(`%${filters!.search}%`);
      idx++;
    }

    sql += ' ORDER BY ra.current_score DESC NULLS LAST, r.created_at DESC';

    const res = await query<Risk>(sql, params);
    return res.rows;
  }

  static async getRiskById(id: string): Promise<Risk> {
    const riskRes = await query<Risk>('SELECT * FROM risks WHERE id = $1', [id]);
    if (riskRes.rows.length === 0) {
      const err: any = new Error('Risk scenario not found');
      err.statusCode = 404;
      throw err;
    }
    const risk = riskRes.rows[0];

    // Fetch assessment
    const assessRes = await query<RiskAssessment>('SELECT * FROM risk_assessments WHERE risk_id = $1', [id]);
    risk.assessment = assessRes.rows[0] || undefined;

    // Fetch treatment
    const treatRes = await query<RiskTreatment>('SELECT * FROM risk_treatments WHERE risk_id = $1', [id]);
    risk.treatment = treatRes.rows[0] || undefined;

    // Fetch remarks
    const commRes = await query<RiskComment>('SELECT * FROM risk_comments WHERE risk_id = $1 ORDER BY created_at ASC', [id]);
    risk.comments = commRes.rows;

    return risk;
  }

  static async createRisk(data: {
    risk_code?: string;
    risk_name: string;
    system_name?: string;
    gar_number?: string;
    risk_owner: string;
    category: string;
    team_department?: string;
    risk_date: string;
    status?: any;
    description: string;
    identification_source?: string | null;
    reevaluation_date?: string | null;
    additional_details?: string | null;
    assessment?: {
      inherent_factors?: Record<string, number> | null;
      existing_measures?: string;
      current_factors?: Record<string, number> | null;
    };
    treatment?: {
      treatment_required?: boolean;
      treatment_strategy?: any;
      treatment_plan?: string;
      residual_rating?: RiskRating | null;
      risk_response?: string | null;
      remediation_date?: string;
      follow_up_actions?: string;
      progress_percent?: number;
      progress_status?: string | null;
      status?: any;
    };
  }, user?: any, options: { client?: any; keepCode?: boolean; skipAudit?: boolean } = {}): Promise<Risk> {
    if (!data.risk_name?.trim()) throw badRequest('Risk title is required');
    if (!data.risk_owner?.trim()) throw badRequest('Risk owner is required');
    assertFactors(data.assessment?.inherent_factors, data.assessment?.current_factors);
    if (!data.assessment?.current_factors || !Object.values(data.assessment.current_factors).some(v => v !== null && v !== undefined && String(v) !== '')) {
      throw badRequest('Current risk scoring is required: rate at least one current likelihood or impact factor.');
    }
    assertDateFields(data, { risk_date: 'Identification date', reevaluation_date: 'Re-evaluation date' });
    assertDateFields(data.treatment, { remediation_date: 'Remediation date' });
    assertRating(data.treatment?.residual_rating, 'residual risk');

    const work = async (client: any) => {
      const definitions = await RiskScoringService.loadDefinitions(client);
      const riskCode = options.keepCode && data.risk_code?.trim()
        ? data.risk_code.trim()
        : await nextRecordCode(client, 'RR', 'risk', 'risks', 'risk_code');

      const riskInsert = await client.query(`
        INSERT INTO risks (
          risk_code, risk_name, system_name, gar_number, owner_id, risk_owner, category, team_department,
          risk_date, status, description, identification_source, reevaluation_date, additional_details
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
        RETURNING *
      `, [
        riskCode,
        data.risk_name.trim(),
        data.system_name?.trim() || '',
        data.gar_number?.trim() || '',
        user?.userId || null,
        data.risk_owner.trim(),
        data.category?.trim() || 'Uncategorised',
        data.team_department?.trim() || '',
        blankToNull(data.risk_date) || new Date().toISOString().split('T')[0],
        data.status || 'identified',
        data.description || '',
        blankToNull(data.identification_source),
        blankToNull(data.reevaluation_date),
        blankToNull(data.additional_details),
      ]);
      const createdRisk: Risk = riskInsert.rows[0];

      // Current scoring is required for a register entry; without factors it defaults to 3 / 3.
      const inherentFactors = cleanFactors(data.assessment?.inherent_factors);
      const currentFactors = cleanFactors(data.assessment?.current_factors);
      const inherent = RiskScoringService.score(inherentFactors, definitions);
      const current = RiskScoringService.score(currentFactors, definitions)
        || RiskScoringService.score(
          Object.fromEntries([...definitions.likelihoodFactors, ...definitions.impactFactors].map(f => [f.factor_key, 3])),
          definitions
        );

      const assessInsert = await client.query(`
        INSERT INTO risk_assessments (
          risk_id, matrix_id, inherent_likelihood, inherent_impact, inherent_score, inherent_rating, inherent_factors,
          existing_measures, current_likelihood, current_impact, current_score, current_rating, current_factors,
          assessor_id, assessor_name, assessment_date
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, CURRENT_DATE)
        RETURNING *
      `, [
        createdRisk.id,
        definitions.matrix?.id || null,
        inherent?.likelihood ?? null,
        inherent?.impact ?? null,
        inherent?.score ?? null,
        inherent?.rating ?? null,
        inherentFactors ? JSON.stringify(inherentFactors) : null,
        blankToNull(data.assessment?.existing_measures),
        current?.likelihood ?? 3,
        current?.impact ?? 3,
        current?.score ?? 9,
        current?.rating ?? 'medium',
        currentFactors ? JSON.stringify(currentFactors) : null,
        user?.userId || null,
        user?.fullName || 'Assessor'
      ]);
      createdRisk.assessment = assessInsert.rows[0];

      const treatData = data.treatment || {};
      assertResponse(treatData.risk_response);
      const treatInsert = await client.query(`
        INSERT INTO risk_treatments (
          risk_id, treatment_required, treatment_strategy, treatment_plan, residual_rating, risk_response,
          remediation_date, follow_up_actions, progress_percent, progress_status, status
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
        RETURNING *
      `, [
        createdRisk.id,
        treatData.treatment_required ?? true,
        treatData.treatment_strategy || (treatData.risk_response && treatData.risk_response !== '' ? treatData.risk_response : 'mitigate'),
        blankToNull(treatData.treatment_plan),
        blankToNull(treatData.residual_rating),
        blankToNull(treatData.risk_response),
        blankToNull(treatData.remediation_date),
        blankToNull(treatData.follow_up_actions),
        treatData.progress_percent || 0,
        blankToNull(treatData.progress_status),
        treatData.status || 'not_started'
      ]);
      createdRisk.treatment = treatInsert.rows[0];
      return createdRisk;
    };

    const createdRisk = options.client ? await work(options.client) : await withTransaction(work);
    if (options.skipAudit) return createdRisk;

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'CREATE_RISK',
      module: 'risk',
      recordId: createdRisk.id,
      recordName: `${createdRisk.risk_code} - ${createdRisk.risk_name}`,
      newValue: createdRisk
    });

    return createdRisk;
  }

  static async updateRisk(id: string, updates: Partial<Risk>, user?: any): Promise<Risk> {
    assertDateFields(updates as Record<string, any>, { risk_date: 'Identification date', reevaluation_date: 'Re-evaluation date' });
    const currentRes = await query<Risk>('SELECT * FROM risks WHERE id = $1', [id]);
    if (currentRes.rows.length === 0) {
      const err: any = new Error('Risk not found');
      err.statusCode = 404;
      throw err;
    }
    const current = currentRes.rows[0];
    if (updates.risk_name !== undefined && !String(updates.risk_name).trim()) throw badRequest('Risk title cannot be empty');
    const has = (key: keyof Risk) => updates[key] !== undefined;

    const res = await query<Risk>(`
      UPDATE risks SET
        risk_name = COALESCE($1, risk_name),
        system_name = COALESCE($2, system_name),
        gar_number = COALESCE($3, gar_number),
        owner_id = COALESCE($4, owner_id),
        risk_owner = COALESCE($5, risk_owner),
        category = COALESCE($6, category),
        team_department = COALESCE($7, team_department),
        risk_date = COALESCE($8, risk_date),
        status = COALESCE($9, status),
        description = COALESCE($10, description),
        identification_source = CASE WHEN $11::boolean THEN $12 ELSE identification_source END,
        reevaluation_date = CASE WHEN $13::boolean THEN $14::date ELSE reevaluation_date END,
        additional_details = CASE WHEN $15::boolean THEN $16 ELSE additional_details END,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $17
      RETURNING *
    `, [
      typeof updates.risk_name === 'string' ? updates.risk_name.trim() : undefined,
      updates.system_name,
      updates.gar_number,
      updates.owner_id,
      updates.risk_owner,
      updates.category,
      updates.team_department,
      blankToNull(updates.risk_date),
      updates.status,
      updates.description,
      has('identification_source'), blankToNull(updates.identification_source),
      has('reevaluation_date'), blankToNull(updates.reevaluation_date),
      has('additional_details'), blankToNull(updates.additional_details),
      id
    ]);

    const updated = res.rows[0];

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'UPDATE_RISK',
      module: 'risk',
      recordId: id,
      recordName: updated.risk_code,
      previousValue: current,
      newValue: updated
    });

    return updated;
  }

  /**
   * Re-scores a register risk from its factor ratings. Inherent scoring is optional and is
   * cleared when inherent_factors is sent as null.
   */
  static async updateAssessment(riskId: string, data: Partial<RiskAssessment>, user?: any): Promise<RiskAssessment> {
    assertFactors(data.inherent_factors, data.current_factors);
    const definitions = await RiskScoringService.loadDefinitions();

    const currentRes = await query<RiskAssessment>('SELECT * FROM risk_assessments WHERE risk_id = $1', [riskId]);
    const current = currentRes.rows[0];

    const inherentFactors = data.inherent_factors !== undefined ? cleanFactors(data.inherent_factors) : cleanFactors(current?.inherent_factors);
    const currentFactors = data.current_factors !== undefined ? cleanFactors(data.current_factors) : cleanFactors(current?.current_factors);
    const inherent = RiskScoringService.score(inherentFactors, definitions);
    const currentScore = RiskScoringService.score(currentFactors, definitions);
    if (!currentScore) throw badRequest('Current risk scoring is required: rate at least one current likelihood or impact factor.');

    const values = [
      definitions.matrix?.id || null,
      inherent?.likelihood ?? null,
      inherent?.impact ?? null,
      inherent?.score ?? null,
      inherent?.rating ?? null,
      inherentFactors ? JSON.stringify(inherentFactors) : null,
      data.existing_measures !== undefined ? blankToNull(data.existing_measures) : (current?.existing_measures ?? null),
      currentScore.likelihood,
      currentScore.impact,
      currentScore.score,
      currentScore.rating,
      currentFactors ? JSON.stringify(currentFactors) : null,
      user?.userId || null,
      user?.fullName || 'Assessor',
      riskId,
    ];

    const res = current
      ? await query<RiskAssessment>(`
        UPDATE risk_assessments SET
          matrix_id = $1, inherent_likelihood = $2, inherent_impact = $3, inherent_score = $4, inherent_rating = $5,
          inherent_factors = $6, existing_measures = $7, current_likelihood = $8, current_impact = $9,
          current_score = $10, current_rating = $11, current_factors = $12, assessor_id = $13, assessor_name = $14,
          assessment_date = CURRENT_DATE, updated_at = CURRENT_TIMESTAMP
        WHERE risk_id = $15
        RETURNING *
      `, values)
      : await query<RiskAssessment>(`
        INSERT INTO risk_assessments (
          matrix_id, inherent_likelihood, inherent_impact, inherent_score, inherent_rating, inherent_factors,
          existing_measures, current_likelihood, current_impact, current_score, current_rating, current_factors,
          assessor_id, assessor_name, risk_id, assessment_date
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, CURRENT_DATE)
        RETURNING *
      `, values);

    const updated = res.rows[0];

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'UPDATE_RISK_ASSESSMENT',
      module: 'risk',
      recordId: riskId,
      recordName: `Assessment for Risk ${riskId}`,
      previousValue: current,
      newValue: updated
    });

    return updated;
  }

  static async updateTreatment(riskId: string, data: Partial<RiskTreatment>, user?: any): Promise<RiskTreatment> {
    assertRating(data.residual_rating, 'residual risk');
    assertResponse(data.risk_response);
    assertDateFields(data as Record<string, any>, { remediation_date: 'Remediation date' });
    const currentRes = await query<RiskTreatment>('SELECT * FROM risk_treatments WHERE risk_id = $1', [riskId]);
    const current = currentRes.rows[0];

    let res;
    if (current) {
      res = await query<RiskTreatment>(`
        UPDATE risk_treatments SET
          treatment_required = COALESCE($1, treatment_required),
          treatment_strategy = COALESCE($2, treatment_strategy),
          treatment_plan = CASE WHEN $16::boolean THEN $3 ELSE treatment_plan END,
          residual_likelihood = COALESCE($4, residual_likelihood),
          residual_impact = COALESCE($5, residual_impact),
          residual_score = COALESCE($6, residual_score),
          residual_rating = CASE WHEN $17::boolean THEN $7 ELSE residual_rating END,
          risk_response = CASE WHEN $18::boolean THEN $8 ELSE risk_response END,
          remediation_date = CASE WHEN $19::boolean THEN $9::date ELSE remediation_date END,
          follow_up_actions = CASE WHEN $20::boolean THEN $10 ELSE follow_up_actions END,
          progress_percent = COALESCE($11, progress_percent),
          status = COALESCE($12, status),
          progress_status = CASE WHEN $14::boolean THEN $15 ELSE progress_status END,
          updated_at = CURRENT_TIMESTAMP
        WHERE risk_id = $13
        RETURNING *
      `, [
        data.treatment_required,
        data.treatment_strategy,
        blankToNull(data.treatment_plan),
        data.residual_likelihood,
        data.residual_impact,
        data.residual_score,
        blankToNull(data.residual_rating),
        blankToNull(data.risk_response),
        blankToNull(data.remediation_date),
        blankToNull(data.follow_up_actions),
        data.progress_percent,
        data.status,
        riskId,
        data.progress_status !== undefined,
        blankToNull(data.progress_status),
        data.treatment_plan !== undefined,
        data.residual_rating !== undefined,
        data.risk_response !== undefined,
        data.remediation_date !== undefined,
        data.follow_up_actions !== undefined
      ]);
    } else {
      res = await query<RiskTreatment>(`
        INSERT INTO risk_treatments (
          risk_id, treatment_required, treatment_strategy, treatment_plan,
          residual_likelihood, residual_impact, residual_score, residual_rating,
          risk_response, remediation_date, follow_up_actions, progress_percent, status, progress_status
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
        RETURNING *
      `, [
        riskId,
        data.treatment_required ?? true,
        data.treatment_strategy || 'mitigate',
        data.treatment_plan || null,
        data.residual_likelihood || null,
        data.residual_impact || null,
        data.residual_score || null,
        data.residual_rating || null,
        data.risk_response || null,
        data.remediation_date || null,
        data.follow_up_actions || null,
        data.progress_percent || 0,
        data.status || 'not_started',
        blankToNull(data.progress_status)
      ]);
    }

    const updated = res.rows[0];

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'UPDATE_RISK_TREATMENT',
      module: 'risk',
      recordId: riskId,
      recordName: `Treatment for Risk ${riskId}`,
      previousValue: current,
      newValue: updated
    });

    return updated;
  }

  static async addRemark(riskId: string, commentType: 'c_and_g' | 'bu', commentText: string, user: any): Promise<RiskComment> {
    const res = await query<RiskComment>(`
      INSERT INTO risk_comments (risk_id, user_id, user_name, comment_type, comment_text)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING *
    `, [
      riskId,
      user?.userId || null,
      user?.fullName || 'User',
      commentType,
      commentText
    ]);

    const created = res.rows[0];

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'User',
      userRole: user?.role || 'user',
      action: 'ADD_RISK_REMARK',
      module: 'risk',
      recordId: riskId,
      recordName: `Remark on Risk ${riskId} (${commentType.toUpperCase()})`,
      newValue: created
    });

    return created;
  }

  // =========================================================================
  // 3. CUSTOM SCORING MATRIX & FACTORS
  // =========================================================================
  static async getActiveMatrix(): Promise<RiskScoringMatrix> {
    const res = await query<RiskScoringMatrix>('SELECT * FROM risk_scoring_matrices WHERE is_active = true ORDER BY created_at DESC LIMIT 1');
    if (res.rows.length === 0) {
      const err: any = new Error('No active scoring matrix configured');
      err.statusCode = 404;
      throw err;
    }
    const matrix = res.rows[0];
    const factorsRes = await query<RiskScoringFactor>(
      'SELECT * FROM risk_scoring_factors WHERE matrix_id = $1 ORDER BY category ASC, sort_order ASC, name ASC',
      [matrix.id]
    );
    matrix.factors = factorsRes.rows;
    return matrix;
  }

  static async listMatrices(): Promise<RiskScoringMatrix[]> {
    const res = await query<RiskScoringMatrix>('SELECT * FROM risk_scoring_matrices ORDER BY created_at DESC');
    return res.rows;
  }

  static async listFactors(matrixId?: string): Promise<RiskScoringFactor[]> {
    let mId = matrixId;
    if (!mId) {
      try {
        const active = await this.getActiveMatrix();
        mId = active.id;
      } catch {
        // No active matrix — return empty factors list instead of throwing
        return [];
      }
    }
    const res = await query<RiskScoringFactor>(
      'SELECT * FROM risk_scoring_factors WHERE matrix_id = $1 ORDER BY category ASC, sort_order ASC, name ASC',
      [mId]
    );
    return res.rows;
  }

  static async createFactor(matrixId: string, data: Partial<RiskScoringFactor>, user?: any): Promise<RiskScoringFactor> {
    this.validateFactor(data, true);
    const factorKey = (data.factor_key || data.name || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '_');
    if (!factorKey.replace(/_/g, '')) throw badRequest('Factor name is required');
    const res = await query<RiskScoringFactor>(`
      INSERT INTO risk_scoring_factors (matrix_id, factor_key, name, category, description, weight, is_enabled, sort_order, level_criteria)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      RETURNING *
    `, [
      matrixId,
      factorKey,
      data.name || 'New Factor',
      data.category || 'likelihood',
      data.description || null,
      data.weight ?? 1.0,
      data.is_enabled ?? true,
      data.sort_order ?? 0,
      JSON.stringify(data.level_criteria || {})
    ]);
    const created = res.rows[0];
    await RiskScoringService.recalculateAll();
    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'CREATE_RISK_FACTOR',
      module: 'risk',
      recordId: created.id,
      recordName: created.name,
      newValue: created
    });
    return created;
  }

  static async updateFactor(factorId: string, data: Partial<RiskScoringFactor>, user?: any): Promise<RiskScoringFactor> {
    this.validateFactor(data, false);
    const res = await query<RiskScoringFactor>(`
      UPDATE risk_scoring_factors SET
        name = COALESCE($1, name),
        category = COALESCE($2, category),
        description = COALESCE($3, description),
        weight = COALESCE($4, weight),
        is_enabled = COALESCE($5, is_enabled),
        sort_order = COALESCE($6, sort_order),
        level_criteria = COALESCE($7, level_criteria),
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $8
      RETURNING *
    `, [
      data.name,
      data.category,
      data.description,
      data.weight,
      data.is_enabled,
      data.sort_order,
      data.level_criteria ? JSON.stringify(data.level_criteria) : null,
      factorId
    ]);
    const updated = res.rows[0];
    if (!updated) throw Object.assign(new Error('Scoring factor not found'), { statusCode: 404 });
    await RiskScoringService.recalculateAll();
    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'UPDATE_RISK_FACTOR',
      module: 'risk',
      recordId: factorId,
      recordName: updated?.name,
      newValue: updated
    });
    return updated;
  }

  static async deleteFactor(factorId: string, user?: any): Promise<void> {
    await query('DELETE FROM risk_scoring_factors WHERE id = $1', [factorId]);
    await RiskScoringService.recalculateAll();
    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'DELETE_RISK_FACTOR',
      module: 'risk',
      recordId: factorId
    });
  }

  /** Likelihood (factor_calculation_method) and/or impact (impact_factor_method) aggregation. */
  static async updateCalculationMethod(
    matrixId: string,
    methods: { factor_calculation_method?: FactorCalculationMethod; impact_factor_method?: FactorCalculationMethod },
    user?: any
  ): Promise<RiskScoringMatrix> {
    for (const method of [methods.factor_calculation_method, methods.impact_factor_method]) {
      if (method !== undefined && !FACTOR_METHODS.includes(method)) throw badRequest(`Invalid factor calculation method: ${method}`);
    }
    const res = await query<RiskScoringMatrix>(`
      UPDATE risk_scoring_matrices SET
        factor_calculation_method = COALESCE($1, factor_calculation_method),
        impact_factor_method = COALESCE($2, impact_factor_method),
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $3
      RETURNING *
    `, [methods.factor_calculation_method || null, methods.impact_factor_method || null, matrixId]);
    const updated = res.rows[0];
    await RiskScoringService.recalculateAll();
    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'UPDATE_FACTOR_CALCULATION_METHOD',
      module: 'risk',
      recordId: matrixId,
      newValue: methods
    });
    return updated;
  }

  private static validateFactor(data: Partial<RiskScoringFactor>, isCreate: boolean) {
    if ((isCreate || data.name !== undefined) && !String(data.name ?? '').trim()) throw badRequest('Factor name is required');
    if (data.category !== undefined && data.category !== null && !['likelihood', 'impact'].includes(String(data.category))) {
      throw badRequest(`Invalid factor category "${data.category}". Use likelihood or impact.`);
    }
    if (data.weight !== undefined && data.weight !== null && String(data.weight) !== '') {
      const weight = Number(data.weight);
      if (!Number.isFinite(weight) || weight <= 0 || weight > 100) throw badRequest('Factor weight must be a number greater than 0 and no more than 100.');
    }
  }

  private static validateThresholds(thresholds: RiskScoringMatrix['score_thresholds'] | undefined) {
    if (!thresholds) return;
    const bands = RISK_RATINGS
      .map(rating => ({ rating, range: thresholds[rating] }))
      .filter((band): band is { rating: RiskRating; range: [number, number] } => Array.isArray(band.range));
    if (bands.length === 0) throw badRequest('At least one rating band is required');
    for (const { rating, range } of bands) {
      if (!range.every(value => Number.isFinite(Number(value))) || Number(range[0]) > Number(range[1])) {
        throw badRequest(`The ${rating.replace('_', ' ')} band must have a minimum no greater than its maximum`);
      }
    }
    for (let i = 1; i < bands.length; i++) {
      if (Number(bands[i].range[0]) <= Number(bands[i - 1].range[1])) {
        throw badRequest(`Rating bands overlap: ${bands[i - 1].rating.replace('_', ' ')} and ${bands[i].rating.replace('_', ' ')}`);
      }
    }
  }

  static async saveMatrix(data: Partial<RiskScoringMatrix>, user?: any): Promise<RiskScoringMatrix> {
    if (data.name !== undefined && !String(data.name ?? '').trim()) throw badRequest('Matrix name is required');
    this.validateThresholds(data.score_thresholds);
    // Square matrices of 3 to 5 levels, numbered 1..n on both axes.
    const axes = [data.likelihood_levels, data.impact_levels].filter(levels => levels !== undefined);
    for (const levels of axes) {
      if (!Array.isArray(levels) || levels.length < 3 || levels.length > 5
        || levels.some((level: any, index: number) => Number(level?.level) !== index + 1 || !String(level?.label ?? '').trim())) {
        throw badRequest('Likelihood and impact levels must be numbered 1 to n (3 to 5 levels), each with a label.');
      }
    }
    if (axes.length === 2 && (axes[0] as unknown[]).length !== (axes[1] as unknown[]).length) {
      throw badRequest('Likelihood and impact must have the same number of levels (for example 3x3 or 5x5).');
    }
    for (const method of [data.factor_calculation_method, data.impact_factor_method]) {
      if (method !== undefined && !FACTOR_METHODS.includes(method)) throw badRequest(`Invalid factor calculation method: ${method}`);
    }
    const json = (value: unknown) => (value === undefined ? null : JSON.stringify(value));
    const saved = await withTransaction(async (client) => {
      if (data.is_active) {
        await client.query('UPDATE risk_scoring_matrices SET is_active = false');
      }

      let res;
      if (data.id) {
        res = await client.query<RiskScoringMatrix>(`
          UPDATE risk_scoring_matrices SET
            name = COALESCE($1, name),
            is_active = COALESCE($2, is_active),
            likelihood_levels = COALESCE($3, likelihood_levels),
            impact_levels = COALESCE($4, impact_levels),
            calculation_method = COALESCE($5, calculation_method),
            factor_calculation_method = COALESCE($6, factor_calculation_method),
            impact_factor_method = COALESCE($7, impact_factor_method),
            score_thresholds = COALESCE($8, score_thresholds),
            rating_labels = COALESCE($9, rating_labels),
            matrix_grid = COALESCE($10, matrix_grid),
            updated_at = CURRENT_TIMESTAMP
          WHERE id = $11
          RETURNING *
        `, [
          data.name,
          data.is_active,
          json(data.likelihood_levels),
          json(data.impact_levels),
          data.calculation_method,
          data.factor_calculation_method,
          data.impact_factor_method,
          json(data.score_thresholds),
          json(data.rating_labels),
          json(data.matrix_grid),
          data.id
        ]);
      } else {
        res = await client.query<RiskScoringMatrix>(`
          INSERT INTO risk_scoring_matrices (
            name, is_active, likelihood_levels, impact_levels, calculation_method,
            factor_calculation_method, impact_factor_method, score_thresholds, rating_labels, matrix_grid, created_by
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
          RETURNING *
        `, [
          data.name || 'Custom Enterprise Scoring Matrix',
          data.is_active ?? true,
          json(data.likelihood_levels),
          json(data.impact_levels),
          data.calculation_method || 'multiplication',
          data.factor_calculation_method || 'equal_average',
          data.impact_factor_method || 'maximum',
          json(data.score_thresholds),
          json(data.rating_labels),
          json(data.matrix_grid),
          user?.userId || null
        ]);
      }
      const row = res.rows[0];
      await RiskScoringService.recalculateAll(client);
      return row;
    });

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'UPDATE_SCORING_MATRIX',
      module: 'risk',
      recordId: saved.id,
      recordName: saved.name,
      newValue: saved
    });

    return saved;
  }

  // =========================================================================
  // 4. RISK EXCEPTIONS (table and API keep the original 'deviation' name)
  // =========================================================================
  static async listDeviations(filters?: { search?: string; status?: string; business_unit?: string }): Promise<RiskDeviation[]> {
    const isClean = (v?: string) => Boolean(v && v !== 'all' && v !== 'undefined' && v !== 'null' && v.trim() !== '');

    let sql = `
      SELECT rd.*,
        CASE WHEN rd.status = 'active' AND rd.expiry_date < CURRENT_DATE THEN 'expired' ELSE rd.status END AS status,
        ex.assessment_code, ex.title AS assessment_title,
        COUNT(rdr.risk_id)::int AS linked_risk_count,
        COALESCE(json_agg(json_build_object(
          'id', r.id,
          'risk_code', r.risk_code,
          'risk_name', r.risk_name,
          'inherent_rating', ra.inherent_rating,
          'current_rating', ra.current_rating,
          'treatment_strategy', rt.treatment_strategy,
          'status', r.status
        ) ORDER BY r.risk_code) FILTER (WHERE r.id IS NOT NULL), '[]'::json) AS related_risks,
        (array_agg(ra.current_rating ORDER BY CASE ra.current_rating
          WHEN 'critical' THEN 5 WHEN 'high' THEN 4 WHEN 'medium_high' THEN 3 WHEN 'medium' THEN 2 WHEN 'low' THEN 1 ELSE 0 END DESC)
          FILTER (WHERE ra.current_rating IS NOT NULL))[1] AS highest_current_risk_rating
      FROM risk_deviations rd
      LEFT JOIN risk_assessment_exercises ex ON ex.id = rd.assessment_id
      LEFT JOIN risk_deviation_risks rdr ON rdr.deviation_id = rd.id
      LEFT JOIN risks r ON r.id = rdr.risk_id
      LEFT JOIN risk_assessments ra ON ra.risk_id = r.id
      LEFT JOIN risk_treatments rt ON rt.risk_id = r.id
      WHERE 1=1
    `;
    const params: any[] = [];
    let idx = 1;

    if (isClean(filters?.status)) {
      sql += ` AND rd.status = $${idx++}`;
      params.push(filters!.status);
    }

    if (isClean(filters?.business_unit)) {
      sql += ` AND rd.business_unit ILIKE $${idx++}`;
      params.push(`%${filters!.business_unit}%`);
    }

    if (isClean(filters?.search)) {
      sql += ` AND (rd.deviation_code ILIKE $${idx} OR rd.title ILIKE $${idx} OR rd.system_name ILIKE $${idx} OR rd.description ILIKE $${idx} OR rd.risk_owner ILIKE $${idx} OR rd.gar_number ILIKE $${idx})`;
      params.push(`%${filters!.search}%`);
      idx++;
    }

    sql += ' GROUP BY rd.id, ex.assessment_code, ex.title ORDER BY rd.current_score DESC NULLS LAST, rd.deviation_code';

    const res = await query<RiskDeviation>(sql, params);
    return res.rows;
  }

  /** Columns specific to Risk Exceptions (the template profile is handled by profileValues). */
  private static deviationValues(data: Partial<RiskDeviation>, current?: RiskDeviation | null): Record<string, unknown> {
    const values: Record<string, unknown> = {};
    const text = (key: keyof RiskDeviation, column: string = key as string) => {
      if (!current || data[key] !== undefined) values[column] = blankToNull(typeof data[key] === 'string' ? (data[key] as string).trim() : data[key]);
    };
    text('title');
    text('risk_owner');
    text('business_unit');
    text('requestor_name');
    text('justification');
    text('compensating_measures');
    text('treatment_plan');
    text('deviated_requirement');
    text('approval_comments');
    text('assessment_id');
    for (const key of ['identification_date', 'requested_start_date', 'expiry_date', 'review_date'] as const) {
      if (!current || data[key] !== undefined) values[key] = blankToNull(data[key] ? String(data[key]).split('T')[0] : data[key]);
    }
    if (!current || data.description !== undefined) values.description = data.description?.trim() || '';
    return values;
  }

  /**
   * Request checks for exceptions: valid dates and approval values, approval decisions only by
   * admin / GRC users, a reason when rejecting, and an expiry no earlier than the start date.
   */
  private static assertDeviationInput(data: Partial<RiskDeviation>, current: RiskDeviation | null, user?: any) {
    assertDateFields(data as Record<string, any>, {
      identification_date: 'Identification date',
      requested_start_date: 'Start date',
      expiry_date: 'Expiry date',
      review_date: 'Review date',
    });
    const approval = data.approval_status;
    if (approval !== undefined && approval !== null && !['pending', 'approved', 'rejected'].includes(String(approval))) {
      throw badRequest(`Invalid approval status "${approval}". Allowed values: pending, approved, rejected.`);
    }
    const approvalChanged = approval && approval !== (current?.approval_status || 'pending');
    if (approvalChanged && user && !['admin', 'grc_user'].includes(user.role)) {
      throw Object.assign(new Error('Only admin or GRC users can approve or reject a risk exception.'), { statusCode: 403 });
    }
    if (approvalChanged && approval === 'rejected') {
      const comments = data.approval_comments !== undefined ? data.approval_comments : current?.approval_comments;
      if (!String(comments || '').trim()) throw badRequest('Comments are required to reject a risk exception.');
    }
    const day = (v: unknown) => (v ? (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10) : null);
    const start = day(data.requested_start_date !== undefined ? data.requested_start_date : current?.requested_start_date);
    const expiry = day(data.expiry_date !== undefined ? data.expiry_date : current?.expiry_date);
    if (start && expiry && expiry < start) throw badRequest('Expiry date cannot be before the start date.');
  }

  private static async validateDeviationLinks(client: any, data: Partial<RiskDeviation>, riskIds: string[]) {
    if (riskIds.length > 0) {
      const risks = await client.query('SELECT id FROM risks WHERE id = ANY($1::uuid[])', [riskIds]);
      if (risks.rows.length !== riskIds.length) throw badRequest('One or more related risk scenarios do not exist');
    }
    if (data.assessment_id) {
      const res = await client.query('SELECT 1 FROM risk_assessment_exercises WHERE id = $1', [data.assessment_id]);
      if (res.rows.length === 0) throw badRequest('The selected risk assessment does not exist');
    }
  }

  static async createDeviation(data: Partial<RiskDeviation>, user?: any, options: { client?: any; keepCode?: boolean; skipAudit?: boolean } = {}): Promise<RiskDeviation> {
    if (!(data.title || data.system_name)?.trim()) throw badRequest('Risk exception title is required');
    this.assertDeviationInput(data, null, user);
    const work = async (client: any) => {
      const definitions = await RiskScoringService.loadDefinitions(client);
      const deviationCode = options.keepCode && data.deviation_code?.trim()
        ? data.deviation_code.trim()
        : await nextRecordCode(client, 'RE', 'deviation', 'risk_deviations', 'deviation_code');
      const riskIds = [...new Set((data.risk_ids || (data.related_risk_id ? [data.related_risk_id] : [])).filter(Boolean))];
      await this.validateDeviationLinks(client, data, riskIds);
      if (data.approval_status === 'approved' && riskIds.length === 0 && !options.keepCode) {
        throw badRequest('At least one related risk scenario is required before approval.');
      }
      const profile = profileValues(data as Record<string, any>, definitions);
      const approvalStatus = data.approval_status || 'pending';
      const values: Record<string, unknown> = {
        ...profile,
        ...this.deviationValues(data),
        deviation_code: deviationCode,
        title: (data.title || data.system_name)!.trim(),
        system_name: data.system_name?.trim() || '',
        requestor_id: user?.userId || null,
        requestor_name: data.requestor_name?.trim() || user?.fullName || null,
        risk_owner: data.risk_owner?.trim() || data.requestor_name?.trim() || user?.fullName || null,
        related_risk_id: riskIds[0] || null,
        risk_rating: profile.current_rating ?? null,
        requested_start_date: blankToNull(data.requested_start_date) || new Date().toISOString().split('T')[0],
        review_status: data.review_status || 'pending_review',
        approval_status: approvalStatus,
        status: data.status || (approvalStatus === 'approved' ? 'active' : 'pending'),
      };
      const insert = buildInsert('risk_deviations', values);
      const res = await client.query(insert.sql, insert.params);
      for (const riskId of riskIds) {
        await client.query('INSERT INTO risk_deviation_risks (deviation_id, risk_id) VALUES ($1, $2)', [res.rows[0].id, riskId]);
      }
      return res.rows[0] as RiskDeviation;
    };
    const created = options.client ? await work(options.client) : await withTransaction(work);
    if (options.skipAudit) return created;

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'CREATE_RISK_DEVIATION',
      module: 'risk',
      recordId: created.id,
      recordName: created.deviation_code,
      newValue: created
    });

    return created;
  }

  static async updateDeviation(id: string, updates: Partial<RiskDeviation>, user?: any, options: { client?: any; skipAudit?: boolean } = {}): Promise<RiskDeviation> {
    const work = async (client: any) => {
      const currentRes = await client.query('SELECT * FROM risk_deviations WHERE id = $1 FOR UPDATE', [id]);
      if (currentRes.rows.length === 0) {
        const err: any = new Error('Risk exception not found');
        err.statusCode = 404;
        throw err;
      }
      const current: RiskDeviation = currentRes.rows[0];
      if (updates.title !== undefined && !String(updates.title).trim()) throw badRequest('Risk exception title cannot be empty');
      this.assertDeviationInput(updates, current, user);
      const existingLinks = await client.query('SELECT risk_id FROM risk_deviation_risks WHERE deviation_id = $1', [id]);
      const riskIds: string[] = updates.risk_ids === undefined
        ? existingLinks.rows.map((row: { risk_id: string }) => row.risk_id)
        : [...new Set(updates.risk_ids.filter(Boolean))];
      await this.validateDeviationLinks(client, updates, riskIds);

      // A related register risk is required when an exception is approved, not on every later edit
      // (imported exceptions are already approved and may have no register link).
      const approvalStatus = updates.approval_status || current.approval_status;
      const newlyApproved = approvalStatus === 'approved' && current.approval_status !== 'approved';
      if (newlyApproved && riskIds.length === 0) throw badRequest('At least one related risk scenario is required before approval.');

      const definitions = await RiskScoringService.loadDefinitions(client);
      const values: Record<string, unknown> = {
        ...profileValues(updates as Record<string, any>, definitions, current),
        ...this.deviationValues(updates, current),
      };
      if (updates.system_name !== undefined) values.system_name = updates.system_name?.trim() || '';
      if ('current_rating' in values) values.risk_rating = values.current_rating;
      if (updates.review_status) values.review_status = updates.review_status;
      if (updates.risk_ids !== undefined) values.related_risk_id = riskIds[0] || null;
      values.approval_status = approvalStatus;
      if (newlyApproved) {
        values.approver_id = user?.userId || current.approver_id || null;
        values.approver_name = user?.fullName || current.approver_name || null;
      }
      values.status = newlyApproved
        ? 'active'
        : (approvalStatus === 'rejected' && current.approval_status !== 'rejected' ? 'revoked' : (updates.status || current.status));

      const update = buildUpdate('risk_deviations', values, id);
      const res = await client.query(update.sql, update.params);
      if (updates.risk_ids !== undefined) {
        await client.query('DELETE FROM risk_deviation_risks WHERE deviation_id = $1', [id]);
        for (const riskId of riskIds) {
          await client.query('INSERT INTO risk_deviation_risks (deviation_id, risk_id) VALUES ($1, $2)', [id, riskId]);
        }
      }
      return { current, updated: res.rows[0] as RiskDeviation };
    };
    const { current, updated } = options.client ? await work(options.client) : await withTransaction(work);
    if (options.skipAudit) return updated;

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'UPDATE_RISK_DEVIATION',
      module: 'risk',
      recordId: id,
      recordName: updated.deviation_code,
      previousValue: current,
      newValue: updated
    });

    return updated;
  }

  static async deleteRisk(id: string, user?: any): Promise<void> {
    const currentRes = await query<Risk>('SELECT * FROM risks WHERE id = $1', [id]);
    if (currentRes.rows.length === 0) {
      const err: any = new Error('Risk record not found');
      err.statusCode = 404;
      throw err;
    }
    const current = currentRes.rows[0];

    await query('DELETE FROM risks WHERE id = $1', [id]);

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'DELETE_RISK',
      module: 'risk',
      recordId: id,
      recordName: current.risk_code,
      previousValue: current
    });
  }

  static async deleteDeviation(id: string, user?: any): Promise<void> {
    const currentRes = await query<RiskDeviation>('SELECT * FROM risk_deviations WHERE id = $1', [id]);
    if (currentRes.rows.length === 0) {
      const err: any = new Error('Risk exception not found');
      err.statusCode = 404;
      throw err;
    }
    const current = currentRes.rows[0];

    await query('DELETE FROM risk_deviations WHERE id = $1', [id]);

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'DELETE_RISK_DEVIATION',
      module: 'risk',
      recordId: id,
      recordName: current.deviation_code,
      previousValue: current
    });
  }
}
