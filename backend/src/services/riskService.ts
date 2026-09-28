import { query, withTransaction } from '../db';
import { Risk, RiskAssessment, RiskTreatment, RiskComment, RiskScoringMatrix, RiskDeviation, RiskRating, RiskScoringFactor, FactorCalculationMethod } from '../types';
import { calculateRiskScoreAndRating, calculateSubFactorAverage } from '../utils/riskMatrixEngine';
import { logAuditTrail } from '../middleware/audit';

export class RiskService {
  // =========================================================================
  // 1. RISK DASHBOARD METRICS
  // =========================================================================
  static async getDashboardMetrics(): Promise<{
    heatmap: { likelihood: number; impact: number; count: number; risks: Array<{ id: string; risk_code: string; risk_name: string; rating: string }> }[];
    by_rating: { low: number; medium: number; high: number; critical: number };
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

    // Initialize 5x5 grid
    const gridMap = new Map<string, { likelihood: number; impact: number; count: number; risks: any[] }>();
    for (let l = 1; l <= 5; l++) {
      for (let i = 1; i <= 5; i++) {
        gridMap.set(`${l}-${i}`, { likelihood: l, impact: i, count: 0, risks: [] });
      }
    }

    const ratingCounts = { low: 0, medium: 0, high: 0, critical: 0 };
    const categoryMap: { [key: string]: number } = {};
    const ownerMap: { [key: string]: number } = {};
    const statusMap: { [key: string]: number } = {};
    const yearMap: { [key: number]: number } = {};

    let totalInherentScore = 0;
    let totalCurrentScore = 0;
    let scoredRisksCount = 0;

    for (const row of risksWithAssessments.rows) {
      const l = Math.max(1, Math.min(5, Math.round(Number(row.current_likelihood) || 3)));
      const i = Math.max(1, Math.min(5, Math.round(Number(row.current_impact) || 3)));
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
          'remediation_date', rt.remediation_date,
          'progress_percent', rt.progress_percent,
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
    system_name: string;
    gar_number: string;
    risk_owner: string;
    category: any;
    team_department: string;
    risk_date: string;
    status?: any;
    description: string;
    assessment?: {
      inherent_likelihood: number;
      inherent_impact: number;
      inherent_factors?: Record<string, number>;
      existing_measures?: string;
      current_likelihood: number;
      current_impact: number;
      current_factors?: Record<string, number>;
    };
    treatment?: {
      treatment_required?: boolean;
      treatment_strategy?: any;
      treatment_plan?: string;
      remediation_date?: string;
      follow_up_actions?: string;
      progress_percent?: number;
      status?: any;
    };
  }, user?: any, ip?: string): Promise<Risk> {
    return await withTransaction(async (client) => {
      // 1. Get active scoring matrix
      const matrixRes = await client.query<RiskScoringMatrix>('SELECT * FROM risk_scoring_matrices WHERE is_active = true LIMIT 1');
      const matrix = matrixRes.rows[0] || null;

      const year = new Date().getFullYear();
      const sequenceKey = `risk:${year}`;
      const sequenceRes = await client.query<{ next_value: string }>(`
        INSERT INTO grc_number_sequences (sequence_key, next_value)
        VALUES ($1, 2)
        ON CONFLICT (sequence_key) DO UPDATE SET
          next_value = grc_number_sequences.next_value + 1,
          updated_at = CURRENT_TIMESTAMP
        RETURNING next_value
      `, [sequenceKey]);
      const sequenceNumber = Number(sequenceRes.rows[0].next_value) - 1;
      const riskCode = `RSK-${year}-${String(sequenceNumber).padStart(3, '0')}`;

      // 2. Create Risk
      const riskInsert = await client.query<Risk>(`
        INSERT INTO risks (
          risk_code, risk_name, system_name, gar_number, owner_id, risk_owner,
          category, team_department, risk_date, status, description
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
        RETURNING *
      `, [
        riskCode,
        data.risk_name,
        data.system_name,
        data.gar_number,
        user?.userId || null,
        data.risk_owner,
        data.category,
        data.team_department,
        data.risk_date || new Date().toISOString().split('T')[0],
        data.status || 'identified',
        data.description
      ]);

      const createdRisk = riskInsert.rows[0];

      // 3. Create Assessment if provided
      const assessData = data.assessment || {
        inherent_likelihood: 3,
        inherent_impact: 3,
        current_likelihood: 3,
        current_impact: 3,
        existing_measures: ''
      };

      const matrixId = matrix?.id || '55555555-5555-5555-5555-555555555555';
      const factorsRes = await client.query<RiskScoringFactor>(
        'SELECT * FROM risk_scoring_factors WHERE matrix_id = $1 AND is_enabled = true ORDER BY sort_order ASC',
        [matrixId]
      );
      const factors = factorsRes.rows;
      const likelihoodFactors = factors.filter(f => f.category === 'likelihood');
      const impactFactors = factors.filter(f => f.category === 'impact');

      let inherentL = assessData.inherent_likelihood || 3;
      let inherentI = assessData.inherent_impact || 3;
      let currentL = assessData.current_likelihood || 3;
      let currentI = assessData.current_impact || 3;

      if (assessData.inherent_factors && likelihoodFactors.length > 0) {
        inherentL = calculateSubFactorAverage(assessData.inherent_factors, likelihoodFactors, matrix?.factor_calculation_method);
      }
      if (assessData.inherent_factors && impactFactors.length > 0) {
        inherentI = calculateSubFactorAverage(assessData.inherent_factors, impactFactors, matrix?.factor_calculation_method);
      }
      if (assessData.current_factors && likelihoodFactors.length > 0) {
        currentL = calculateSubFactorAverage(assessData.current_factors, likelihoodFactors, matrix?.factor_calculation_method);
      }
      if (assessData.current_factors && impactFactors.length > 0) {
        currentI = calculateSubFactorAverage(assessData.current_factors, impactFactors, matrix?.factor_calculation_method);
      }

      const inherentCalc = calculateRiskScoreAndRating(inherentL, inherentI, matrix);
      const currentCalc = calculateRiskScoreAndRating(currentL, currentI, matrix);

      const assessInsert = await client.query<RiskAssessment>(`
        INSERT INTO risk_assessments (
          risk_id, matrix_id, inherent_likelihood, inherent_impact, inherent_score, inherent_rating, inherent_factors,
          existing_measures, current_likelihood, current_impact, current_score, current_rating, current_factors,
          assessor_id, assessor_name, assessment_date
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, CURRENT_DATE)
        RETURNING *
      `, [
        createdRisk.id,
        matrix?.id || null,
        inherentL,
        inherentI,
        inherentCalc.score,
        inherentCalc.rating,
        assessData.inherent_factors ? JSON.stringify(assessData.inherent_factors) : null,
        assessData.existing_measures || null,
        currentL,
        currentI,
        currentCalc.score,
        currentCalc.rating,
        assessData.current_factors ? JSON.stringify(assessData.current_factors) : null,
        user?.userId || null,
        user?.fullName || 'Assessor'
      ]);

      createdRisk.assessment = assessInsert.rows[0];

      // 4. Create Treatment
      const treatData = data.treatment || {
        treatment_required: true,
        treatment_strategy: 'mitigate',
        treatment_plan: '',
        progress_percent: 0,
        status: 'not_started'
      };

      const treatInsert = await client.query<RiskTreatment>(`
        INSERT INTO risk_treatments (
          risk_id, treatment_required, treatment_strategy, treatment_plan,
          remediation_date, follow_up_actions, progress_percent, status
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        RETURNING *
      `, [
        createdRisk.id,
        treatData.treatment_required ?? true,
        treatData.treatment_strategy || 'mitigate',
        treatData.treatment_plan || null,
        treatData.remediation_date || null,
        treatData.follow_up_actions || null,
        treatData.progress_percent || 0,
        treatData.status || 'not_started'
      ]);

      createdRisk.treatment = treatInsert.rows[0];

      await logAuditTrail({
        userId: user?.userId,
        userName: user?.fullName || 'System',
        userRole: user?.role || 'system',
        action: 'CREATE_RISK',
        module: 'risk',
        recordId: createdRisk.id,
        recordName: `${createdRisk.risk_code} - ${createdRisk.risk_name}`,
        newValue: createdRisk,
        ipAddress: ip
      });

      return createdRisk;
    });
  }

  static async updateRisk(id: string, updates: Partial<Risk>, user?: any, ip?: string): Promise<Risk> {
    const currentRes = await query<Risk>('SELECT * FROM risks WHERE id = $1', [id]);
    if (currentRes.rows.length === 0) {
      const err: any = new Error('Risk not found');
      err.statusCode = 404;
      throw err;
    }
    const current = currentRes.rows[0];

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
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $11
      RETURNING *
    `, [
      updates.risk_name,
      updates.system_name,
      updates.gar_number,
      updates.owner_id,
      updates.risk_owner,
      updates.category,
      updates.team_department,
      updates.risk_date,
      updates.status,
      updates.description,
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
      newValue: updated,
      ipAddress: ip
    });

    return updated;
  }

  static async updateAssessment(riskId: string, data: Partial<RiskAssessment>, user?: any, ip?: string): Promise<RiskAssessment> {
    const matrixRes = await query<RiskScoringMatrix>('SELECT * FROM risk_scoring_matrices WHERE is_active = true LIMIT 1');
    const matrix = matrixRes.rows[0] || null;

    const currentRes = await query<RiskAssessment>('SELECT * FROM risk_assessments WHERE risk_id = $1', [riskId]);
    const current = currentRes.rows[0];

    // Fetch active factors for matrix
    const matrixId = matrix?.id || '55555555-5555-5555-5555-555555555555';
    const factorsRes = await query<RiskScoringFactor>(
      'SELECT * FROM risk_scoring_factors WHERE matrix_id = $1 AND is_enabled = true ORDER BY sort_order ASC',
      [matrixId]
    );
    const factors = factorsRes.rows;
    const likelihoodFactors = factors.filter(f => f.category === 'likelihood');
    const impactFactors = factors.filter(f => f.category === 'impact');

    const inherentFactors = data.inherent_factors || current?.inherent_factors || null;
    const currentFactors = data.current_factors || current?.current_factors || null;

    // Validate 1-5 range for any provided factors
    if (data.inherent_factors) {
      for (const [k, v] of Object.entries(data.inherent_factors)) {
        const val = Number(v);
        if (isNaN(val) || val < 1 || val > 5) {
          const err: any = new Error(`Factor "${k}" value (${v}) must be between 1 and 5`);
          err.statusCode = 400;
          throw err;
        }
      }
    }
    if (data.current_factors) {
      for (const [k, v] of Object.entries(data.current_factors)) {
        const val = Number(v);
        if (isNaN(val) || val < 1 || val > 5) {
          const err: any = new Error(`Factor "${k}" value (${v}) must be between 1 and 5`);
          err.statusCode = 400;
          throw err;
        }
      }
    }

    let inherentL = data.inherent_likelihood ?? current?.inherent_likelihood ?? 3;
    let inherentI = data.inherent_impact ?? current?.inherent_impact ?? 3;
    let currentL = data.current_likelihood ?? current?.current_likelihood ?? 3;
    let currentI = data.current_impact ?? current?.current_impact ?? 3;

    if (inherentFactors && likelihoodFactors.length > 0) {
      inherentL = calculateSubFactorAverage(inherentFactors, likelihoodFactors, matrix?.factor_calculation_method);
    }
    if (inherentFactors && impactFactors.length > 0) {
      inherentI = calculateSubFactorAverage(inherentFactors, impactFactors, matrix?.factor_calculation_method);
    }
    if (currentFactors && likelihoodFactors.length > 0) {
      currentL = calculateSubFactorAverage(currentFactors, likelihoodFactors, matrix?.factor_calculation_method);
    }
    if (currentFactors && impactFactors.length > 0) {
      currentI = calculateSubFactorAverage(currentFactors, impactFactors, matrix?.factor_calculation_method);
    }

    inherentL = Math.round(inherentL);
    inherentI = Math.round(inherentI);
    currentL = Math.round(currentL);
    currentI = Math.round(currentI);

    const inherentCalc = calculateRiskScoreAndRating(inherentL, inherentI, matrix);
    const currentCalc = calculateRiskScoreAndRating(currentL, currentI, matrix);

    let res;
    if (current) {
      res = await query<RiskAssessment>(`
        UPDATE risk_assessments SET
          matrix_id = $1,
          inherent_likelihood = $2,
          inherent_impact = $3,
          inherent_score = $4,
          inherent_rating = $5,
          inherent_factors = $6,
          existing_measures = COALESCE($7, existing_measures),
          current_likelihood = $8,
          current_impact = $9,
          current_score = $10,
          current_rating = $11,
          current_factors = $12,
          assessor_id = $13,
          assessor_name = $14,
          assessment_date = CURRENT_DATE,
          updated_at = CURRENT_TIMESTAMP
        WHERE risk_id = $15
        RETURNING *
      `, [
        matrix?.id || null,
        inherentL,
        inherentI,
        inherentCalc.score,
        inherentCalc.rating,
        inherentFactors ? JSON.stringify(inherentFactors) : null,
        data.existing_measures,
        currentL,
        currentI,
        currentCalc.score,
        currentCalc.rating,
        currentFactors ? JSON.stringify(currentFactors) : null,
        user?.userId || null,
        user?.fullName || 'Assessor',
        riskId
      ]);
    } else {
      res = await query<RiskAssessment>(`
        INSERT INTO risk_assessments (
          risk_id, matrix_id, inherent_likelihood, inherent_impact, inherent_score, inherent_rating,
          inherent_factors, existing_measures, current_likelihood, current_impact, current_score, current_rating,
          current_factors, assessor_id, assessor_name, assessment_date
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, CURRENT_DATE)
        RETURNING *
      `, [
        riskId,
        matrix?.id || null,
        inherentL,
        inherentI,
        inherentCalc.score,
        inherentCalc.rating,
        inherentFactors ? JSON.stringify(inherentFactors) : null,
        data.existing_measures || null,
        currentL,
        currentI,
        currentCalc.score,
        currentCalc.rating,
        currentFactors ? JSON.stringify(currentFactors) : null,
        user?.userId || null,
        user?.fullName || 'Assessor'
      ]);
    }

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
      newValue: updated,
      ipAddress: ip
    });

    return updated;
  }

  static async updateTreatment(riskId: string, data: Partial<RiskTreatment>, user?: any, ip?: string): Promise<RiskTreatment> {
    const currentRes = await query<RiskTreatment>('SELECT * FROM risk_treatments WHERE risk_id = $1', [riskId]);
    const current = currentRes.rows[0];

    let res;
    if (current) {
      res = await query<RiskTreatment>(`
        UPDATE risk_treatments SET
          treatment_required = COALESCE($1, treatment_required),
          treatment_strategy = COALESCE($2, treatment_strategy),
          treatment_plan = COALESCE($3, treatment_plan),
          residual_likelihood = COALESCE($4, residual_likelihood),
          residual_impact = COALESCE($5, residual_impact),
          residual_score = COALESCE($6, residual_score),
          residual_rating = COALESCE($7, residual_rating),
          risk_response = COALESCE($8, risk_response),
          remediation_date = COALESCE($9, remediation_date),
          follow_up_actions = COALESCE($10, follow_up_actions),
          progress_percent = COALESCE($11, progress_percent),
          status = COALESCE($12, status),
          updated_at = CURRENT_TIMESTAMP
        WHERE risk_id = $13
        RETURNING *
      `, [
        data.treatment_required,
        data.treatment_strategy,
        data.treatment_plan,
        data.residual_likelihood,
        data.residual_impact,
        data.residual_score,
        data.residual_rating,
        data.risk_response,
        data.remediation_date,
        data.follow_up_actions,
        data.progress_percent,
        data.status,
        riskId
      ]);
    } else {
      res = await query<RiskTreatment>(`
        INSERT INTO risk_treatments (
          risk_id, treatment_required, treatment_strategy, treatment_plan,
          residual_likelihood, residual_impact, residual_score, residual_rating,
          risk_response, remediation_date, follow_up_actions, progress_percent, status
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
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
        data.status || 'not_started'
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
      newValue: updated,
      ipAddress: ip
    });

    return updated;
  }

  static async addRemark(riskId: string, commentType: 'c_and_g' | 'bu', commentText: string, user: any, ip?: string): Promise<RiskComment> {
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
      newValue: created,
      ipAddress: ip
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

  static async createFactor(matrixId: string, data: Partial<RiskScoringFactor>, user?: any, ip?: string): Promise<RiskScoringFactor> {
    const factorKey = (data.factor_key || data.name || '').toLowerCase().replace(/[^a-z0-9]/g, '_');
    const res = await query<RiskScoringFactor>(`
      INSERT INTO risk_scoring_factors (matrix_id, factor_key, name, category, description, weight, is_enabled, sort_order)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      RETURNING *
    `, [
      matrixId,
      factorKey,
      data.name || 'New Factor',
      data.category || 'likelihood',
      data.description || null,
      data.weight ?? 1.0,
      data.is_enabled ?? true,
      data.sort_order ?? 0
    ]);
    const created = res.rows[0];
    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'CREATE_RISK_FACTOR',
      module: 'risk',
      recordId: created.id,
      recordName: created.name,
      newValue: created,
      ipAddress: ip
    });
    return created;
  }

  static async updateFactor(factorId: string, data: Partial<RiskScoringFactor>, user?: any, ip?: string): Promise<RiskScoringFactor> {
    const res = await query<RiskScoringFactor>(`
      UPDATE risk_scoring_factors SET
        name = COALESCE($1, name),
        category = COALESCE($2, category),
        description = COALESCE($3, description),
        weight = COALESCE($4, weight),
        is_enabled = COALESCE($5, is_enabled),
        sort_order = COALESCE($6, sort_order),
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $7
      RETURNING *
    `, [
      data.name,
      data.category,
      data.description,
      data.weight,
      data.is_enabled,
      data.sort_order,
      factorId
    ]);
    const updated = res.rows[0];
    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'UPDATE_RISK_FACTOR',
      module: 'risk',
      recordId: factorId,
      recordName: updated?.name,
      newValue: updated,
      ipAddress: ip
    });
    return updated;
  }

  static async deleteFactor(factorId: string, user?: any, ip?: string): Promise<void> {
    await query('DELETE FROM risk_scoring_factors WHERE id = $1', [factorId]);
    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'DELETE_RISK_FACTOR',
      module: 'risk',
      recordId: factorId,
      ipAddress: ip
    });
  }

  static async updateCalculationMethod(matrixId: string, method: FactorCalculationMethod, user?: any, ip?: string): Promise<RiskScoringMatrix> {
    const res = await query<RiskScoringMatrix>(`
      UPDATE risk_scoring_matrices SET
        factor_calculation_method = $1,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $2
      RETURNING *
    `, [method, matrixId]);
    const updated = res.rows[0];
    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'UPDATE_FACTOR_CALCULATION_METHOD',
      module: 'risk',
      recordId: matrixId,
      newValue: { factor_calculation_method: method },
      ipAddress: ip
    });
    return updated;
  }

  static async saveMatrix(data: Partial<RiskScoringMatrix>, user?: any, ip?: string): Promise<RiskScoringMatrix> {
    return await withTransaction(async (client) => {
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
            score_thresholds = COALESCE($7, score_thresholds),
            rating_labels = COALESCE($8, rating_labels),
            matrix_grid = COALESCE($9, matrix_grid),
            updated_at = CURRENT_TIMESTAMP
          WHERE id = $10
          RETURNING *
        `, [
          data.name,
          data.is_active,
          JSON.stringify(data.likelihood_levels),
          JSON.stringify(data.impact_levels),
          data.calculation_method,
          data.factor_calculation_method,
          JSON.stringify(data.score_thresholds),
          JSON.stringify(data.rating_labels),
          JSON.stringify(data.matrix_grid),
          data.id
        ]);
      } else {
        res = await client.query<RiskScoringMatrix>(`
          INSERT INTO risk_scoring_matrices (
            name, is_active, likelihood_levels, impact_levels, calculation_method,
            factor_calculation_method, score_thresholds, rating_labels, matrix_grid, created_by
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
          RETURNING *
        `, [
          data.name || 'Custom Enterprise Scoring Matrix',
          data.is_active ?? true,
          JSON.stringify(data.likelihood_levels),
          JSON.stringify(data.impact_levels),
          data.calculation_method || 'multiplication',
          data.factor_calculation_method || 'equal_average',
          JSON.stringify(data.score_thresholds),
          JSON.stringify(data.rating_labels),
          JSON.stringify(data.matrix_grid),
          user?.userId || null
        ]);
      }

      const saved = res.rows[0];

      await logAuditTrail({
        userId: user?.userId,
        userName: user?.fullName || 'System',
        userRole: user?.role || 'system',
        action: 'UPDATE_SCORING_MATRIX',
        module: 'risk',
        recordId: saved.id,
        recordName: saved.name,
        newValue: saved,
        ipAddress: ip
      });

      return saved;
    });
  }

  // =========================================================================
  // 4. RISK DEVIATIONS
  // =========================================================================
  static async listDeviations(filters?: { search?: string; status?: string; business_unit?: string }): Promise<RiskDeviation[]> {
    const isClean = (v?: string) => Boolean(v && v !== 'all' && v !== 'undefined' && v !== 'null' && v.trim() !== '');

    let sql = `
      SELECT rd.*,
        CASE WHEN rd.status = 'active' AND rd.expiry_date < CURRENT_DATE THEN 'expired' ELSE rd.status END AS status,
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
          WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 WHEN 'low' THEN 1 ELSE 0 END DESC)
          FILTER (WHERE ra.current_rating IS NOT NULL))[1] AS highest_current_risk_rating
      FROM risk_deviations rd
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
      sql += ` AND (rd.deviation_code ILIKE $${idx} OR rd.system_name ILIKE $${idx} OR rd.description ILIKE $${idx} OR rd.requestor_name ILIKE $${idx})`;
      params.push(`%${filters!.search}%`);
      idx++;
    }

    sql += ' GROUP BY rd.id ORDER BY rd.expiry_date ASC';

    const res = await query<RiskDeviation>(sql, params);
    return res.rows;
  }

  static async createDeviation(data: Partial<RiskDeviation>, user?: any, ip?: string): Promise<RiskDeviation> {
    const created = await withTransaction(async (client) => {
      const year = new Date().getFullYear();
      const sequenceKey = `deviation:${year}`;
      const sequenceRes = await client.query<{ next_value: string }>(`
        INSERT INTO grc_number_sequences (sequence_key, next_value)
        VALUES ($1, 2)
        ON CONFLICT (sequence_key) DO UPDATE SET
          next_value = grc_number_sequences.next_value + 1,
          updated_at = CURRENT_TIMESTAMP
        RETURNING next_value
      `, [sequenceKey]);
      const deviationCode = `DEV-${year}-${String(Number(sequenceRes.rows[0].next_value) - 1).padStart(3, '0')}`;
      const riskIds = [...new Set((data.risk_ids || (data.related_risk_id ? [data.related_risk_id] : [])).filter(Boolean))];
      if (riskIds.length > 0) {
        const risks = await client.query('SELECT id FROM risks WHERE id = ANY($1::uuid[])', [riskIds]);
        if (risks.rows.length !== riskIds.length) {
          const err: any = new Error('One or more related risk scenarios do not exist');
          err.statusCode = 400;
          throw err;
        }
      }
      if (data.approval_status === 'approved' && riskIds.length === 0) {
        const err: any = new Error('At least one related risk scenario is required before approval.');
        err.statusCode = 400;
        throw err;
      }
      const res = await client.query<RiskDeviation>(`
      INSERT INTO risk_deviations (
        deviation_code, system_name, business_unit, requestor_id, requestor_name,
        description, justification, related_risk_id, risk_rating, compensating_measures,
        requested_start_date, expiry_date, review_status, approval_status, status, deviated_requirement, review_date, approval_comments
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'low', $9, $10, $11, $12, $13, $14, $15, $16, $17)
      RETURNING *
      `, [
      deviationCode,
      data.system_name,
      data.business_unit || 'Enterprise BU',
      user?.userId || null,
      data.requestor_name || user?.fullName || 'BU Requestor',
      data.description,
      data.justification,
      riskIds[0] || null,
      data.compensating_measures,
      data.requested_start_date || new Date().toISOString().split('T')[0],
      data.expiry_date,
      data.review_status || 'pending_review',
      data.approval_status || 'pending',
      data.approval_status === 'approved' ? 'active' : (data.status || 'pending'),
      data.deviated_requirement || null,
      data.review_date || null,
      data.approval_comments || null
      ]);
      for (const riskId of riskIds) {
        await client.query('INSERT INTO risk_deviation_risks (deviation_id, risk_id) VALUES ($1, $2)', [res.rows[0].id, riskId]);
      }
      return res.rows[0];
    });

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'CREATE_RISK_DEVIATION',
      module: 'risk',
      recordId: created.id,
      recordName: created.deviation_code,
      newValue: created,
      ipAddress: ip
    });

    return created;
  }

  static async updateDeviation(id: string, updates: Partial<RiskDeviation>, user?: any, ip?: string): Promise<RiskDeviation> {
    const { current, updated } = await withTransaction(async (client) => {
      const currentRes = await client.query<RiskDeviation>('SELECT * FROM risk_deviations WHERE id = $1 FOR UPDATE', [id]);
      if (currentRes.rows.length === 0) {
        const err: any = new Error('Deviation not found');
        err.statusCode = 404;
        throw err;
      }
      const current = currentRes.rows[0];
      const existingLinks = await client.query<{ risk_id: string }>('SELECT risk_id FROM risk_deviation_risks WHERE deviation_id = $1', [id]);
      const riskIds = updates.risk_ids === undefined
        ? existingLinks.rows.map((row) => row.risk_id)
        : [...new Set(updates.risk_ids.filter(Boolean))];
      if (riskIds.length > 0) {
        const risks = await client.query('SELECT id FROM risks WHERE id = ANY($1::uuid[])', [riskIds]);
        if (risks.rows.length !== riskIds.length) {
          const err: any = new Error('One or more related risk scenarios do not exist');
          err.statusCode = 400;
          throw err;
        }
      }
      const approvalStatus = updates.approval_status || current.approval_status;
      if (approvalStatus === 'approved' && riskIds.length === 0) {
        const err: any = new Error('At least one related risk scenario is required before approval.');
        err.statusCode = 400;
        throw err;
      }
      const approverId = approvalStatus === 'approved' ? (user?.userId || current.approver_id) : current.approver_id;
      const approverName = approvalStatus === 'approved' ? (user?.fullName || current.approver_name) : current.approver_name;
      const status = approvalStatus === 'approved' ? 'active' : (approvalStatus === 'rejected' ? 'revoked' : (updates.status || current.status));
      const res = await client.query<RiskDeviation>(`
      UPDATE risk_deviations SET
        system_name = COALESCE($1, system_name),
        business_unit = COALESCE($2, business_unit),
        description = COALESCE($3, description),
        justification = COALESCE($4, justification),
        related_risk_id = $5,
        compensating_measures = COALESCE($6, compensating_measures),
        requested_start_date = COALESCE($7, requested_start_date),
        expiry_date = COALESCE($8, expiry_date),
        review_status = COALESCE($9, review_status),
        approval_status = $10,
        approver_id = $11,
        approver_name = $12,
        status = $13,
        deviated_requirement = COALESCE($14, deviated_requirement),
        review_date = COALESCE($15, review_date),
        approval_comments = COALESCE($16, approval_comments),
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $17
      RETURNING *
      `, [
      updates.system_name,
      updates.business_unit,
      updates.description,
      updates.justification,
      riskIds[0] || null,
      updates.compensating_measures,
      updates.requested_start_date,
      updates.expiry_date,
      updates.review_status,
      approvalStatus,
      approverId,
      approverName,
      status,
      updates.deviated_requirement,
      updates.review_date,
      updates.approval_comments,
      id
      ]);
      if (updates.risk_ids !== undefined) {
        await client.query('DELETE FROM risk_deviation_risks WHERE deviation_id = $1', [id]);
        for (const riskId of riskIds) {
          await client.query('INSERT INTO risk_deviation_risks (deviation_id, risk_id) VALUES ($1, $2)', [id, riskId]);
        }
      }
      return { current, updated: res.rows[0] };
    });

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'UPDATE_RISK_DEVIATION',
      module: 'risk',
      recordId: id,
      recordName: updated.deviation_code,
      previousValue: current,
      newValue: updated,
      ipAddress: ip
    });

    return updated;
  }

  static async deleteRisk(id: string, user?: any, ip?: string): Promise<void> {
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
      previousValue: current,
      ipAddress: ip
    });
  }

  static async deleteDeviation(id: string, user?: any, ip?: string): Promise<void> {
    const currentRes = await query<RiskDeviation>('SELECT * FROM risk_deviations WHERE id = $1', [id]);
    if (currentRes.rows.length === 0) {
      const err: any = new Error('Risk deviation not found');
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
      previousValue: current,
      ipAddress: ip
    });
  }
}
