import { query, withTransaction } from '../db';
import { logAuditTrail } from '../middleware/audit';
import { EvidenceService, idList, normaliseFrequency, replaceLinks } from './evidenceService';

const isActiveFilter = (value?: string) => value && value !== 'all' && value !== 'undefined' && value !== 'null';
const EVIDENCE_STATUSES = ['up_to_date', 'due_soon', 'overdue', 'awaiting'];

export class ControlService {
  private static async nextControlCode(): Promise<string> {
    const result = await query<{ allocated: string }>(`
      UPDATE grc_number_sequences
      SET next_value = next_value + 1, updated_at = CURRENT_TIMESTAMP
      WHERE sequence_key = 'control'
      RETURNING (next_value - 1)::text AS allocated
    `);
    if (!result.rows[0]) {
      await query(`INSERT INTO grc_number_sequences (sequence_key, next_value) VALUES ('control', 2) ON CONFLICT DO NOTHING`);
      return this.nextControlCode();
    }
    return `CTL-${result.rows[0].allocated.padStart(3, '0')}`;
  }

  private static async log(user: any, action: string, recordId: string, recordName: string, previousValue?: any, newValue?: any): Promise<void> {
    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action,
      module: 'controls',
      recordId,
      recordName,
      previousValue,
      newValue
    });
  }

  static async listControls(filters: any = {}): Promise<{ controls: any[]; metrics: any }> {
    const values: any[] = [];
    const conditions = ['c.is_active = TRUE'];
    const add = (column: string, value: any) => { values.push(value); conditions.push(`${column} = $${values.length}`); };

    if (isActiveFilter(filters.search)) {
      const term = `%${filters.search}%`;
      values.push(term, term, term);
      const base = values.length - 2;
      conditions.push(`(c.control_code ILIKE $${base} OR c.control_name ILIKE $${base + 1} OR c.description ILIKE $${base + 2})`);
    }
    if (isActiveFilter(filters.category)) add('c.control_category', filters.category);
    if (isActiveFilter(filters.owner)) add('c.control_owner_id', filters.owner);
    if (isActiveFilter(filters.implementation_status)) add('c.implementation_status', filters.implementation_status);

    const result = await query(`
      SELECT c.*, owner.full_name AS control_owner_name, business.full_name AS business_owner_name,
        COUNT(DISTINCT crl.framework_requirement_id)::int AS framework_coverage,
        COALESCE(ARRAY_AGG(DISTINCT f.code) FILTER (WHERE f.code IS NOT NULL), '{}') AS frameworks,
        COUNT(DISTINCT cel.evidence_id)::int AS evidence_count,
        MAX(ct.test_date) AS latest_test_date,
        MAX(ct.next_test_date) AS latest_next_test_date
      FROM controls c
      LEFT JOIN users owner ON owner.id = c.control_owner_id
      LEFT JOIN users business ON business.id = c.business_owner_id
      LEFT JOIN control_requirement_links crl ON crl.control_id = c.id AND crl.mapping_status = 'approved'
      LEFT JOIN framework_requirements mapped ON mapped.id = crl.framework_requirement_id
      LEFT JOIN frameworks f ON f.id = mapped.framework_id
      LEFT JOIN control_evidence_links cel ON cel.control_id = c.id
      LEFT JOIN control_tests ct ON ct.control_id = c.id
      WHERE ${conditions.join(' AND ')}
      GROUP BY c.id, owner.full_name, business.full_name
      ORDER BY c.control_code ASC
    `, values);

    const metrics = await query(`
      SELECT COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE implementation_status = 'implemented')::int AS implemented,
        COUNT(*) FILTER (WHERE implementation_status = 'partially_implemented')::int AS partially_implemented,
        COUNT(*) FILTER (WHERE implementation_status = 'not_implemented')::int AS not_implemented,
        COUNT(*) FILTER (WHERE next_test_date IS NOT NULL AND next_test_date <= CURRENT_DATE + INTERVAL '30 days')::int AS due_for_testing
      FROM controls WHERE is_active = TRUE
    `);
    return { controls: result.rows, metrics: metrics.rows[0] };
  }

  static async getControl(id: string): Promise<any> {
    const control = await query(`
      SELECT c.*, owner.full_name AS control_owner_name, business.full_name AS business_owner_name
      FROM controls c
      LEFT JOIN users owner ON owner.id = c.control_owner_id
      LEFT JOIN users business ON business.id = c.business_owner_id
      WHERE c.id = $1
    `, [id]);
    if (!control.rows[0]) throw Object.assign(new Error('Control not found'), { statusCode: 404 });

    const [mappings, evidence, tests, risks, history] = await Promise.all([
      query(`SELECT crl.*, fr.clause_number, fr.title AS requirement_title, f.id AS framework_id, f.code AS framework_code, f.name AS framework_name
        FROM control_requirement_links crl JOIN framework_requirements fr ON fr.id = crl.framework_requirement_id
        JOIN frameworks f ON f.id = fr.framework_id WHERE crl.control_id = $1 ORDER BY f.code, fr.clause_number`, [id]),
      query(`SELECT e.*, s.status, s.open_due_date, s.last_period_end, d.title AS document_title, d.document_number, d.repository_web_url
        FROM control_evidence_links cel JOIN evidence e ON e.id = cel.evidence_id JOIN evidence_status_v s ON s.evidence_id = e.id
        LEFT JOIN documents d ON d.id = e.document_id WHERE cel.control_id = $1 ORDER BY s.open_due_date NULLS LAST, e.name`, [id]),
      query(`SELECT ct.*, u.full_name AS tester_name,
        COALESCE(json_agg(json_build_object('id', e.id, 'name', e.name)) FILTER (WHERE e.id IS NOT NULL), '[]') AS evidence
        FROM control_tests ct LEFT JOIN users u ON u.id = ct.tester_id
        LEFT JOIN control_test_evidence_links ctel ON ctel.control_test_id = ct.id
        LEFT JOIN evidence e ON e.id = ctel.evidence_id WHERE ct.control_id = $1
        GROUP BY ct.id, u.full_name ORDER BY ct.test_date DESC`, [id]),
      query(`SELECT r.id, r.risk_code, r.risk_name, r.status, crl.relationship_note
        FROM control_risk_links crl JOIN risks r ON r.id = crl.risk_id WHERE crl.control_id = $1 ORDER BY r.risk_code`, [id]),
      query(`SELECT * FROM audit_logs WHERE module = 'controls' AND record_id = $1 ORDER BY created_at DESC LIMIT 100`, [id])
    ]);
    return { ...control.rows[0], mappings: mappings.rows, evidence: evidence.rows, tests: tests.rows, risks: risks.rows, history: history.rows };
  }

  static async createControl(data: any, user: any): Promise<any> {
    if (!data.control_name) throw Object.assign(new Error('Control name is required'), { statusCode: 400 });
    const code = data.control_code || await this.nextControlCode();
    const result = await query(`
      INSERT INTO controls (control_code, control_name, description, control_objective, control_category, control_type,
        implementation_status, control_owner_id, business_owner_id, test_frequency, next_test_date, created_by, updated_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$12) RETURNING *
    `, [code, data.control_name, data.description || null, data.control_objective || null, data.control_category || null,
      data.control_type || null, data.implementation_status || 'not_implemented', data.control_owner_id || null,
      data.business_owner_id || null, data.test_frequency || null, data.next_test_date || null, user?.userId || null]);
    await this.log(user, 'CREATE_CONTROL', result.rows[0].id, code, undefined, result.rows[0]);
    if (data.requirement_ids !== undefined) await this.setRequirementLinks(result.rows[0].id, data.requirement_ids, user);
    return result.rows[0];
  }

  /** Makes the control map to exactly these clauses, from any number of frameworks. */
  static async setRequirementLinks(controlId: string, requirementIds: any, user: any): Promise<{ added: string[]; removed: string[] }> {
    const ids = idList(requirementIds, 'requirement_ids') || [];
    const control = (await query('SELECT control_code FROM controls WHERE id = $1', [controlId])).rows[0];
    if (!control) throw Object.assign(new Error('Control not found'), { statusCode: 404 });
    const found = ids.length ? (await query('SELECT COUNT(*)::int AS n FROM framework_requirements WHERE id = ANY($1::uuid[])', [ids])).rows[0].n : 0;
    if (found !== ids.length) throw Object.assign(new Error('One or more clauses do not exist.'), { statusCode: 400 });
    const changes = await withTransaction(client => replaceLinks(client, 'control_requirement_links', 'control_id', controlId, 'framework_requirement_id', ids,
      `INSERT INTO control_requirement_links (control_id, framework_requirement_id, mapping_status, mapping_source, created_by)
       VALUES ($1, $2, 'approved', 'manual', $3)
       ON CONFLICT (control_id, framework_requirement_id) DO UPDATE SET mapping_status = 'approved'`, user?.userId || null));
    if (changes.added.length || changes.removed.length) {
      await this.log(user, 'SET_CONTROL_REQUIREMENTS', controlId, control.control_code, { removed: changes.removed }, { added: changes.added });
    }
    return changes;
  }

  static async updateControl(id: string, data: any, user: any): Promise<any> {
    const before = await query('SELECT * FROM controls WHERE id = $1', [id]);
    if (!before.rows[0]) throw Object.assign(new Error('Control not found'), { statusCode: 404 });
    const allowed = ['control_name', 'description', 'control_objective', 'control_category', 'control_type', 'implementation_status', 'control_owner_id', 'business_owner_id', 'test_frequency', 'next_test_date', 'is_active'];
    if (data.control_name !== undefined && !String(data.control_name).trim()) throw Object.assign(new Error('Control name is required'), { statusCode: 400 });
    if (data.requirement_ids !== undefined) await this.setRequirementLinks(id, data.requirement_ids, user);
    const fields = allowed.filter((field) => data[field] !== undefined);
    if (!fields.length) return before.rows[0];
    // Blank strings clear optional values; dates and IDs must be NULL rather than ''.
    const values = fields.map((field) => (data[field] === '' ? null : data[field]));
    const assignments = fields.map((field, index) => `${field} = $${index + 1}`);
    values.push(user?.userId || null, id);
    const result = await query(`UPDATE controls SET ${assignments.join(', ')}, updated_by = $${values.length - 1}, updated_at = CURRENT_TIMESTAMP WHERE id = $${values.length} RETURNING *`, values);
    await this.log(user, 'UPDATE_CONTROL', id, result.rows[0].control_code, before.rows[0], result.rows[0]);
    return result.rows[0];
  }

  /**
   * Deletes a control. Its framework mappings, evidence links, risk links, finding links and test
   * history go with it (ON DELETE CASCADE); the evidence records themselves stay in the register.
   * The full control and the counts removed are kept in the audit trail.
   */
  static async deleteControl(id: string, user: any): Promise<{ removed: Record<string, number> }> {
    const control = (await query('SELECT * FROM controls WHERE id = $1', [id])).rows[0];
    if (!control) throw Object.assign(new Error('Control not found'), { statusCode: 404 });
    const counts = (await query(`SELECT
        (SELECT COUNT(*) FROM control_requirement_links WHERE control_id = $1)::int AS mappings,
        (SELECT COUNT(*) FROM control_evidence_links WHERE control_id = $1)::int AS evidence_links,
        (SELECT COUNT(*) FROM control_risk_links WHERE control_id = $1)::int AS risk_links,
        (SELECT COUNT(*) FROM control_tests WHERE control_id = $1)::int AS tests,
        (SELECT COUNT(*) FROM audit_finding_control_links WHERE control_id = $1)::int AS finding_links`, [id])).rows[0];
    await query('DELETE FROM controls WHERE id = $1', [id]);
    await this.log(user, 'DELETE_CONTROL', id, control.control_code, { ...control, removed_links: counts });
    return { removed: counts };
  }

  static async addRequirementLink(controlId: string, data: any, user: any): Promise<any> {
    const result = await query(`INSERT INTO control_requirement_links (control_id, framework_requirement_id, mapping_status, mapping_source, confidence, reason, created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (control_id, framework_requirement_id) DO UPDATE
      SET mapping_status = EXCLUDED.mapping_status, mapping_source = EXCLUDED.mapping_source, confidence = EXCLUDED.confidence, reason = EXCLUDED.reason
      RETURNING *`, [controlId, data.framework_requirement_id, data.mapping_status || 'approved', data.mapping_source || 'manual', data.confidence || null, data.reason || null, user?.userId || null]);
    await this.log(user, 'MAP_CONTROL_REQUIREMENT', controlId, 'Control framework mapping', undefined, result.rows[0]);
    return result.rows[0];
  }

  static async removeRequirementLink(controlId: string, requirementId: string, user: any): Promise<void> {
    await query('DELETE FROM control_requirement_links WHERE control_id = $1 AND framework_requirement_id = $2', [controlId, requirementId]);
    await this.log(user, 'UNMAP_CONTROL_REQUIREMENT', controlId, 'Control framework mapping', { framework_requirement_id: requirementId });
  }

  static async addRiskLink(controlId: string, data: any, user: any): Promise<any> {
    const result = await query(`INSERT INTO control_risk_links (control_id, risk_id, relationship_note, created_by) VALUES ($1,$2,$3,$4)
      ON CONFLICT (control_id, risk_id) DO UPDATE SET relationship_note = EXCLUDED.relationship_note RETURNING *`, [controlId, data.risk_id, data.relationship_note || null, user?.userId || null]);
    await this.log(user, 'LINK_CONTROL_RISK', controlId, 'Control risk link', undefined, result.rows[0]);
    return result.rows[0];
  }

  static async listEvidence(filters: any = {}): Promise<{ evidence: any[]; metrics: any }> {
    const values: any[] = [];
    const conditions = ['e.is_archived = FALSE'];
    const add = (column: string, value: any) => { values.push(value); conditions.push(`${column} = $${values.length}`); };
    if (isActiveFilter(filters.owner)) add('e.owner_id', filters.owner);
    if (isActiveFilter(filters.type)) add('e.evidence_type', filters.type);
    if (isActiveFilter(filters.search)) {
      const term = `%${filters.search}%`;
      const base = values.length + 1;
      values.push(term, term);
      conditions.push(`(e.name ILIKE $${base} OR e.description ILIKE $${base + 1})`);
    }
    const status = filters.status || filters.freshness;
    if (isActiveFilter(status) && EVIDENCE_STATUSES.includes(status)) add('s.status', status);
    const rows = await query(`SELECT e.*, s.status, s.open_period_id, s.open_period_start, s.open_period_end, s.open_due_date,
      s.last_period_start, s.last_period_end, s.last_submitted_at, s.last_submitted_by, s.submitted_count,
      u.full_name AS owner_name, d.title AS document_title, d.document_number, d.repository_web_url,
      fr.clause_number AS requirement_clause, f.code AS requirement_framework,
      COUNT(DISTINCT cel.control_id)::int AS linked_controls,
      (SELECT COUNT(DISTINCT ce.requirement_id)::int FROM clause_evidence_v ce WHERE ce.evidence_id = e.id) AS linked_clauses,
      (SELECT COALESCE(ARRAY_AGG(DISTINCT lf.code ORDER BY lf.code), '{}') FROM clause_evidence_v ce
        JOIN framework_requirements lr ON lr.id = ce.requirement_id JOIN frameworks lf ON lf.id = lr.framework_id
        WHERE ce.evidence_id = e.id) AS frameworks
      FROM evidence e JOIN evidence_status_v s ON s.evidence_id = e.id
      LEFT JOIN users u ON u.id = e.owner_id LEFT JOIN documents d ON d.id = e.document_id
      LEFT JOIN framework_requirements fr ON fr.id = e.requirement_id LEFT JOIN frameworks f ON f.id = fr.framework_id
      LEFT JOIN control_evidence_links cel ON cel.evidence_id = e.id
      WHERE ${conditions.join(' AND ')}
      GROUP BY e.id, s.evidence_id, s.status, s.open_period_id, s.open_period_start, s.open_period_end, s.open_due_date,
        s.last_period_start, s.last_period_end, s.last_submitted_at, s.last_submitted_by, s.submitted_count,
        u.full_name, d.title, d.document_number, d.repository_web_url, fr.clause_number, f.code
      ORDER BY CASE s.status WHEN 'overdue' THEN 0 WHEN 'due_soon' THEN 1 WHEN 'awaiting' THEN 2 ELSE 3 END,
        s.open_due_date NULLS LAST, e.name`, values);
    const metricRows = await query(`SELECT s.status, COUNT(*)::int AS count FROM evidence e JOIN evidence_status_v s ON s.evidence_id = e.id
      WHERE e.is_archived = FALSE GROUP BY s.status`);
    const metrics = { up_to_date: 0, due_soon: 0, overdue: 0, awaiting: 0 } as Record<string, number>;
    metricRows.rows.forEach((row: any) => { metrics[row.status] = row.count; });
    return { evidence: rows.rows, metrics };
  }

  static async createEvidence(data: any, user: any): Promise<any> {
    return EvidenceService.createRequirement(data, user);
  }

  static async updateEvidence(id: string, data: any, user: any): Promise<any> {
    const before = (await query('SELECT * FROM evidence WHERE id = $1', [id])).rows[0];
    if (!before) throw Object.assign(new Error('Evidence not found'), { statusCode: 404 });
    if (data.name !== undefined && !String(data.name).trim()) throw Object.assign(new Error('Evidence name is required'), { statusCode: 400 });
    // Dates, files and links belong to periods now (see EvidenceService); only the requirement itself is edited here.
    const allowed = ['name', 'description', 'evidence_type', 'document_id', 'refresh_frequency', 'owner_id'];
    if (data.refresh_frequency !== undefined) data = { ...data, refresh_frequency: normaliseFrequency(data.refresh_frequency) ?? '' };
    const links = await EvidenceService.setLinks(id, { control_ids: data.control_ids, requirement_ids: data.requirement_ids }, user);
    if (Object.values(links).some(change => change.added.length || change.removed.length)) {
      await this.log(user, 'SET_EVIDENCE_LINKS', id, before.name, null, links);
    }
    const fields = allowed.filter(field => data[field] !== undefined);
    if (!fields.length) return before;
    // Blank strings clear optional values; dates and IDs must be NULL rather than ''.
    const values = fields.map(field => (data[field] === '' ? null : data[field]));
    const assignments = fields.map((field, index) => `${field} = $${index + 1}`);
    if (fields.includes('document_id')) {
      const p = fields.indexOf('document_id') + 1;
      assignments.push(`source_type = CASE WHEN $${p}::uuid IS NOT NULL THEN 'document' WHEN source_type = 'document' THEN 'manual' ELSE source_type END`);
    }
    if (fields.includes('owner_id')) {
      const p = fields.indexOf('owner_id') + 1;
      assignments.push(`owner = COALESCE((SELECT full_name FROM users WHERE id = $${p}::uuid), owner)`);
    }
    values.push(user?.userId || null, id);
    const result = await query(`UPDATE evidence SET ${assignments.join(', ')}, updated_by = $${values.length - 1}, updated_at = CURRENT_TIMESTAMP
      WHERE id = $${values.length} RETURNING *`, values);
    // Made recurring after its last submission: open the next period straight away.
    if (fields.includes('refresh_frequency') && result.rows[0].refresh_frequency) {
      const hasOpen = (await query(`SELECT 1 FROM evidence_periods WHERE evidence_id = $1 AND status = 'pending'`, [id])).rows[0];
      const last = (await query(`SELECT * FROM evidence_periods WHERE evidence_id = $1 AND status = 'submitted'
        ORDER BY period_end DESC NULLS LAST, submitted_at DESC NULLS LAST LIMIT 1`, [id])).rows[0];
      if (!hasOpen && last) {
        await EvidenceService.openNextPeriod(id, result.rows[0].refresh_frequency, last);
        await EvidenceService.sync(id);
      }
    }
    await this.log(user, 'UPDATE_EVIDENCE', id, result.rows[0].name, before, result.rows[0]);
    return result.rows[0];
  }

  static async linkEvidence(controlId: string, data: any, user: any): Promise<any> {
    const result = await query(`INSERT INTO control_evidence_links (control_id, evidence_id, evidence_purpose, linked_by) VALUES ($1,$2,$3,$4)
      ON CONFLICT (control_id, evidence_id) DO UPDATE SET evidence_purpose = EXCLUDED.evidence_purpose RETURNING *`, [controlId, data.evidence_id, data.evidence_purpose || null, user?.userId || null]);
    await this.log(user, 'LINK_CONTROL_EVIDENCE', controlId, 'Control evidence link', undefined, result.rows[0]);
    return result.rows[0];
  }

  static async createTest(controlId: string, data: any, user: any): Promise<any> {
    const result = await query(`INSERT INTO control_tests (control_id, test_type, test_period_start, test_period_end, tester_id, test_date,
      design_effectiveness, operating_effectiveness, overall_result, test_procedure, sample_size, notes, next_test_date)
      VALUES ($1,$2,$3,$4,$5,COALESCE($6,CURRENT_DATE),$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
      [controlId, data.test_type || null, data.test_period_start || null, data.test_period_end || null, data.tester_id || user?.userId || null,
        data.test_date || null, data.design_effectiveness || 'not_assessed', data.operating_effectiveness || 'not_assessed', data.overall_result || 'not_tested',
        data.test_procedure || null, data.sample_size || null, data.notes || null, data.next_test_date || null]);
    const test = result.rows[0];
    for (const evidenceId of data.evidence_ids || []) {
      await query('INSERT INTO control_test_evidence_links (control_test_id, evidence_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [test.id, evidenceId]);
    }
    await query(`UPDATE controls SET last_test_date = $1, next_test_date = COALESCE($2, next_test_date), updated_at = CURRENT_TIMESTAMP WHERE id = $3`, [test.test_date, test.next_test_date, controlId]);
    await this.log(user, 'PERFORM_CONTROL_TEST', controlId, 'Control test', undefined, test);
    return test;
  }

}
