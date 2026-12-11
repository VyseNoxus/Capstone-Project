import fs from 'fs';
import path from 'path';
import { PoolClient } from 'pg';
import { query, withTransaction } from '../db';
import { logAuditTrail } from '../middleware/audit';
import { uploadsDir } from '../middleware/upload';

/**
 * Recurring evidence. An evidence record is a standing requirement ("Firewall logs, IT Ops, yearly");
 * each period it must cover is a row in evidence_periods. Submitting the open period records the proof
 * (a file, a link or a document), keeps it as history and, for a recurring requirement, opens the next
 * period. Status comes from evidence_status_v so the register, controls and clauses agree.
 */

export const FREQUENCY_MONTHS: Record<string, number> = { monthly: 1, quarterly: 3, semi_annually: 6, annually: 12 };
export const FREQUENCIES = [...Object.keys(FREQUENCY_MONTHS), 'ad_hoc'];
/** Days between the end of a period and its due date when nothing else says otherwise. */
const DEFAULT_DUE_AFTER_DAYS = 30;

type Db = Pick<PoolClient, 'query'>;
const db: Db = { query: ((text: string, params?: any[]) => query(text, params)) as any };

const fail = (statusCode: number, message: string) => Object.assign(new Error(message), { statusCode });
const blank = (value: any) => value === undefined || value === null || String(value).trim() === '';
const orNull = (value: any) => (blank(value) ? null : value);

export const normaliseFrequency = (value: any): string | null => {
  if (blank(value)) return null;
  const key = String(value).trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (FREQUENCIES.includes(key)) return key;
  throw fail(400, `Frequency must be one of: ${FREQUENCIES.join(', ')}.`);
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A list of record IDs from a request: undefined when not given, otherwise unique valid UUIDs. */
export const idList = (value: any, what: string): string[] | undefined => {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) throw fail(400, `${what} must be a list.`);
  const ids = [...new Set(value.map(item => String(item).trim()).filter(Boolean))];
  const bad = ids.find(id => !UUID.test(id));
  if (bad) throw fail(400, `${what} contains an invalid ID: ${bad}`);
  return ids;
};

/**
 * Makes a link table hold exactly the given IDs for one owner record: removes the others and adds
 * the missing ones. Returns what was added and removed, for the audit trail.
 */
export const replaceLinks = async (
  client: Db,
  table: 'control_requirement_links' | 'control_evidence_links' | 'evidence_requirement_links',
  ownerColumn: string, ownerId: string, targetColumn: string, targetIds: string[],
  insertSql: string, userId: string | null
): Promise<{ added: string[]; removed: string[] }> => {
  const current = (await client.query(`SELECT ${targetColumn} AS id FROM ${table} WHERE ${ownerColumn} = $1`, [ownerId])).rows.map((row: any) => String(row.id));
  const removed = current.filter((id: string) => !targetIds.includes(id));
  const added = targetIds.filter(id => !current.includes(id));
  if (removed.length) await client.query(`DELETE FROM ${table} WHERE ${ownerColumn} = $1 AND ${targetColumn} = ANY($2::uuid[])`, [ownerId, removed]);
  for (const id of added) await client.query(insertSql, [ownerId, id, userId]);
  return { added, removed };
};

/** Deletes an uploaded file, but only one stored inside the uploads folder. */
export const removeStoredFile = async (filePath?: string | null): Promise<void> => {
  if (!filePath) return;
  const stored = path.resolve(filePath);
  if (stored.startsWith(path.resolve(uploadsDir) + path.sep)) {
    await fs.promises.unlink(stored).catch(() => undefined);
  }
};

const audit = (user: any, action: string, recordId: string, recordName: string, previousValue?: any, newValue?: any) =>
  logAuditTrail({
    userId: user?.userId, userName: user?.fullName || 'System', userRole: user?.role || 'system',
    action, module: 'controls', recordId, recordName, previousValue, newValue
  });

export class EvidenceService {
  /**
   * Copies the latest submission onto the evidence row (dates, file, link) so older screens and
   * exports that read the evidence row directly stay correct.
   */
  static async sync(evidenceId: string, client: Db = db): Promise<void> {
    await client.query(`
      UPDATE evidence e SET
        valid_from = s.last_period_start,
        valid_until = s.last_period_end,
        collection_date = COALESCE(s.last_submitted_at::date, e.collection_date),
        next_refresh_date = s.open_due_date,
        file_path = lp.file_path, file_name = lp.file_name, file_size = lp.file_size, file_mime_type = lp.file_mime_type,
        external_link = lp.external_link,
        updated_at = CURRENT_TIMESTAMP
      FROM evidence_status_v s
      LEFT JOIN evidence_periods lp ON lp.id = s.last_period_id
      WHERE e.id = $1 AND s.evidence_id = e.id`, [evidenceId]);
  }

  /** Opens the period that follows `previous`, keeping the same gap between period end and due date. */
  static async openNextPeriod(evidenceId: string, frequency: string | null, previous: any, client: Db = db): Promise<any | null> {
    const months = frequency ? FREQUENCY_MONTHS[frequency] : undefined;
    if (!months || !previous?.period_end) return null;
    const result = await client.query(`
      INSERT INTO evidence_periods (evidence_id, period_start, period_end, due_date, status)
      SELECT $1, n.start, n.finish, n.finish + $4::int, 'pending'
      FROM (SELECT ($2::date + 1) AS start, (($2::date + 1) + make_interval(months => $3::int) - INTERVAL '1 day')::date AS finish) n
      RETURNING *`,
      [evidenceId, previous.period_end, months, previous.due_date && previous.period_end
        ? Math.max(0, Math.round((new Date(previous.due_date).getTime() - new Date(previous.period_end).getTime()) / 86400000))
        : DEFAULT_DUE_AFTER_DAYS]);
    return result.rows[0];
  }

  static async getEvidence(id: string): Promise<any> {
    const evidence = (await query(`
      SELECT e.*, s.status, s.open_period_id, s.open_period_start, s.open_period_end, s.open_due_date,
        s.last_period_end, s.last_submitted_at, s.last_submitted_by, s.submitted_count,
        u.full_name AS owner_name, d.title AS document_title, d.document_number,
        fr.clause_number AS requirement_clause, fr.title AS requirement_title, f.code AS requirement_framework
      FROM evidence e JOIN evidence_status_v s ON s.evidence_id = e.id
      LEFT JOIN users u ON u.id = e.owner_id
      LEFT JOIN documents d ON d.id = e.document_id
      LEFT JOIN framework_requirements fr ON fr.id = e.requirement_id
      LEFT JOIN frameworks f ON f.id = fr.framework_id
      WHERE e.id = $1`, [id])).rows[0];
    if (!evidence) throw fail(404, 'Evidence not found');
    const [periods, controls, clauses] = await Promise.all([
      query(`SELECT p.id, p.period_start, p.period_end, p.due_date, p.status, p.submitted_at, p.submitted_by_name,
          p.file_name, p.file_size, (p.file_path IS NOT NULL) AS has_file, p.external_link, p.document_id, p.notes,
          d.title AS document_title, d.document_number
        FROM evidence_periods p LEFT JOIN documents d ON d.id = p.document_id
        WHERE p.evidence_id = $1
        ORDER BY (p.status = 'pending') DESC, p.period_end DESC NULLS LAST, p.created_at DESC`, [id]),
      query(`SELECT c.id, c.control_code, c.control_name, c.implementation_status
        FROM control_evidence_links cel JOIN controls c ON c.id = cel.control_id
        WHERE cel.evidence_id = $1 ORDER BY c.control_code`, [id]),
      query(`SELECT DISTINCT fr.id, f.id AS framework_id, f.code AS framework_code, f.name AS framework_name, fr.clause_number, fr.title,
          c.control_code AS via_control_code, (ce.via_control_id IS NULL) AS is_direct, (fr.id = $2::uuid) AS is_upload_clause
        FROM clause_evidence_v ce JOIN framework_requirements fr ON fr.id = ce.requirement_id
        JOIN frameworks f ON f.id = fr.framework_id LEFT JOIN controls c ON c.id = ce.via_control_id
        WHERE ce.evidence_id = $1 ORDER BY f.code, fr.clause_number`, [id, evidence.requirement_id || null])
    ]);
    return { ...evidence, periods: periods.rows, controls: controls.rows, clauses: clauses.rows };
  }

  /**
   * Sets which controls the evidence proves and which clauses it supports directly, across any
   * frameworks. A list that is not given is left alone. The clause the evidence was uploaded on
   * always stays linked.
   */
  static async setLinks(evidenceId: string, data: { control_ids?: any; requirement_ids?: any }, user: any, client: Db = db): Promise<Record<string, { added: string[]; removed: string[] }>> {
    const controlIds = idList(data.control_ids, 'control_ids');
    const requirementIds = idList(data.requirement_ids, 'requirement_ids');
    const changes: Record<string, { added: string[]; removed: string[] }> = {};
    if (controlIds) {
      const found = (await client.query('SELECT COUNT(*)::int AS n FROM controls WHERE id = ANY($1::uuid[])', [controlIds])).rows[0].n;
      if (found !== controlIds.length) throw fail(400, 'One or more controls do not exist.');
      changes.controls = await replaceLinks(client, 'control_evidence_links', 'evidence_id', evidenceId, 'control_id', controlIds,
        `INSERT INTO control_evidence_links (evidence_id, control_id, linked_by) VALUES ($1, $2, $3) ON CONFLICT (control_id, evidence_id) DO NOTHING`, user?.userId || null);
    }
    if (requirementIds) {
      const found = (await client.query('SELECT COUNT(*)::int AS n FROM framework_requirements WHERE id = ANY($1::uuid[])', [requirementIds])).rows[0].n;
      if (found !== requirementIds.length) throw fail(400, 'One or more clauses do not exist.');
      const uploadedOn = (await client.query('SELECT requirement_id FROM evidence WHERE id = $1', [evidenceId])).rows[0]?.requirement_id;
      const keep = uploadedOn && !requirementIds.includes(uploadedOn) ? [...requirementIds, uploadedOn] : requirementIds;
      changes.clauses = await replaceLinks(client, 'evidence_requirement_links', 'evidence_id', evidenceId, 'requirement_id', keep,
        `INSERT INTO evidence_requirement_links (evidence_id, requirement_id, linked_by) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, user?.userId || null);
    }
    return changes;
  }

  /** Creates an evidence requirement and its first open period. */
  static async createRequirement(data: any, user: any): Promise<any> {
    if (blank(data.name)) throw fail(400, 'Evidence name is required');
    const frequency = normaliseFrequency(data.refresh_frequency);
    if (blank(data.period_end)) throw fail(400, 'Enter the end of the first period this evidence must cover.');
    const created = await withTransaction(async client => {
      const evidence = (await client.query(`
        INSERT INTO evidence (name, description, owner_id, owner, evidence_type, source_type, document_id, refresh_frequency, updated_by)
        VALUES ($1, $2, $3, COALESCE((SELECT full_name FROM users WHERE id = $3), $4, 'Evidence Owner'), $5,
          CASE WHEN $6::uuid IS NOT NULL THEN 'document' ELSE 'manual' END, $6, $7, $8)
        RETURNING *`,
        [String(data.name).trim(), orNull(data.description), orNull(data.owner_id) || user?.userId || null, user?.fullName || null,
          orNull(data.evidence_type), orNull(data.document_id), frequency, user?.userId || null])).rows[0];
      await client.query(`
        INSERT INTO evidence_periods (evidence_id, period_start, period_end, due_date, status)
        VALUES ($1, $2, $3, COALESCE($4::date, $3::date + ${DEFAULT_DUE_AFTER_DAYS}), 'pending')`,
        [evidence.id, orNull(data.period_start), data.period_end, orNull(data.due_date)]);
      await this.setLinks(evidence.id, { control_ids: data.control_ids, requirement_ids: data.requirement_ids }, user, client);
      await this.sync(evidence.id, client);
      return evidence;
    });
    await audit(user, 'CREATE_EVIDENCE', created.id, created.name, null, { ...created, first_period: { start: data.period_start, end: data.period_end, due: data.due_date } });
    return this.getEvidence(created.id);
  }

  /**
   * Records evidence that already exists when it is created (a clause upload): one submitted period,
   * plus the next open period when it repeats.
   */
  static async recordInitialSubmission(evidence: any, frequency: string | null, file: { path?: string; name?: string; size?: number; mime?: string } | null, user: any): Promise<void> {
    await withTransaction(async client => {
      const months = frequency ? FREQUENCY_MONTHS[frequency] : undefined;
      // The submission covers the period that ends on the evidence date.
      const submitted = (await client.query(`
        INSERT INTO evidence_periods (evidence_id, period_start, period_end, due_date, status, submitted_at, submitted_by,
          submitted_by_name, file_path, file_name, file_size, file_mime_type, external_link)
        VALUES ($1, CASE WHEN $3::int IS NULL THEN $2::date ELSE ($2::date - make_interval(months => $3::int) + INTERVAL '1 day')::date END,
          $2::date, $2::date, 'submitted', CURRENT_TIMESTAMP, $4, $5, $6, $7, $8, $9, $10)
        RETURNING *`,
        [evidence.id, evidence.evidence_date, months ?? null, user?.userId || null, user?.fullName || evidence.owner,
          file?.path || null, file?.name || null, file?.size || null, file?.mime || null, evidence.external_link || null])).rows[0];
      if (frequency) await client.query('UPDATE evidence SET refresh_frequency = $2 WHERE id = $1', [evidence.id, frequency]);
      await this.openNextPeriod(evidence.id, frequency, { period_end: submitted.period_end, due_date: submitted.period_end }, client);
      await this.sync(evidence.id, client);
    });
  }

  /** Changes the dates of the open period. Submitted periods are history and cannot be changed. */
  static async updateOpenPeriod(evidenceId: string, periodId: string, data: any, user: any): Promise<any> {
    const before = (await query('SELECT * FROM evidence_periods WHERE id = $1 AND evidence_id = $2', [periodId, evidenceId])).rows[0];
    if (!before) throw fail(404, 'Period not found');
    if (before.status !== 'pending') throw fail(409, 'This period has been submitted and can no longer be changed.');
    if (blank(data.period_end)) throw fail(400, 'The period end date is required.');
    const after = (await query(`UPDATE evidence_periods SET period_start = $2, period_end = $3, due_date = COALESCE($4::date, $3::date + ${DEFAULT_DUE_AFTER_DAYS}),
      updated_at = CURRENT_TIMESTAMP WHERE id = $1 RETURNING *`, [periodId, orNull(data.period_start), data.period_end, orNull(data.due_date)])).rows[0];
    await this.sync(evidenceId);
    const evidence = (await query('SELECT name FROM evidence WHERE id = $1', [evidenceId])).rows[0];
    await audit(user, 'UPDATE_EVIDENCE_PERIOD', evidenceId, evidence?.name || evidenceId, before, after);
    return this.getEvidence(evidenceId);
  }

  /** Opens a new period when none is open (for one-off or ad hoc evidence that is needed again). */
  static async openPeriod(evidenceId: string, data: any, user: any): Promise<any> {
    const evidence = (await query('SELECT * FROM evidence WHERE id = $1', [evidenceId])).rows[0];
    if (!evidence) throw fail(404, 'Evidence not found');
    const open = (await query(`SELECT 1 FROM evidence_periods WHERE evidence_id = $1 AND status = 'pending'`, [evidenceId])).rows[0];
    if (open) throw fail(409, 'This evidence already has an open period. Submit it or change its dates.');
    if (blank(data.period_end)) throw fail(400, 'The period end date is required.');
    const period = (await query(`INSERT INTO evidence_periods (evidence_id, period_start, period_end, due_date, status)
      VALUES ($1, $2, $3, COALESCE($4::date, $3::date + ${DEFAULT_DUE_AFTER_DAYS}), 'pending') RETURNING *`,
      [evidenceId, orNull(data.period_start), data.period_end, orNull(data.due_date)])).rows[0];
    await this.sync(evidenceId);
    await audit(user, 'OPEN_EVIDENCE_PERIOD', evidenceId, evidence.name, null, period);
    return this.getEvidence(evidenceId);
  }

  /**
   * Submits proof for the open period, then opens the next one when the requirement repeats.
   * Needs at least one of: an uploaded file, a link, or a document from Document Tracking.
   */
  static async submitPeriod(evidenceId: string, periodId: string, data: any, file: Express.Multer.File | undefined, user: any): Promise<any> {
    const fileInfo = file ? { path: file.path, name: file.originalname, size: file.size, mime: file.mimetype } : null;
    try {
      const evidence = (await query('SELECT * FROM evidence WHERE id = $1', [evidenceId])).rows[0];
      if (!evidence) throw fail(404, 'Evidence not found');
      if (!fileInfo && blank(data.external_link) && blank(data.document_id)) {
        throw fail(400, 'Attach a file, a link or a document as proof for this period.');
      }
      const { submitted, next } = await withTransaction(async client => {
        const period = (await client.query('SELECT * FROM evidence_periods WHERE id = $1 AND evidence_id = $2 FOR UPDATE', [periodId, evidenceId])).rows[0];
        if (!period) throw fail(404, 'Period not found');
        if (period.status !== 'pending') throw fail(409, 'This period has already been submitted.');
        const submittedRow = (await client.query(`
          UPDATE evidence_periods SET status = 'submitted', submitted_at = CURRENT_TIMESTAMP, submitted_by = $2, submitted_by_name = $3,
            file_path = $4, file_name = $5, file_size = $6, file_mime_type = $7, external_link = $8, document_id = $9, notes = $10,
            updated_at = CURRENT_TIMESTAMP
          WHERE id = $1 RETURNING *`,
          [periodId, user?.userId || null, user?.fullName || 'Unknown', fileInfo?.path || null, fileInfo?.name || null,
            fileInfo?.size || null, fileInfo?.mime || null, orNull(data.external_link), orNull(data.document_id), orNull(data.notes)])).rows[0];
        const nextRow = await this.openNextPeriod(evidenceId, evidence.refresh_frequency, submittedRow, client);
        await this.sync(evidenceId, client);
        return { submitted: submittedRow, next: nextRow };
      });
      await audit(user, 'SUBMIT_EVIDENCE_PERIOD', evidenceId, evidence.name, null, { ...submitted, file_path: undefined, next_period: next });
      return this.getEvidence(evidenceId);
    } catch (error) {
      await removeStoredFile(fileInfo?.path); // nothing was recorded, so do not keep the upload
      throw error;
    }
  }

  /**
   * Admin correction: turns the most recent submission back into the open period (for example the
   * wrong file was uploaded). The period opened automatically after it is removed if still empty.
   */
  static async reopenPeriod(evidenceId: string, periodId: string, user: any): Promise<any> {
    const evidence = (await query('SELECT * FROM evidence WHERE id = $1', [evidenceId])).rows[0];
    if (!evidence) throw fail(404, 'Evidence not found');
    const previous = await withTransaction(async client => {
      const period = (await client.query('SELECT * FROM evidence_periods WHERE id = $1 AND evidence_id = $2 FOR UPDATE', [periodId, evidenceId])).rows[0];
      if (!period) throw fail(404, 'Period not found');
      if (period.status !== 'submitted') throw fail(409, 'Only a submitted period can be reopened.');
      const latest = (await client.query(`SELECT id FROM evidence_periods WHERE evidence_id = $1 AND status = 'submitted'
        ORDER BY period_end DESC NULLS LAST, submitted_at DESC NULLS LAST LIMIT 1`, [evidenceId])).rows[0];
      if (latest?.id !== periodId) throw fail(409, 'Only the most recent submission can be reopened; earlier periods are kept as history.');
      const open = (await client.query(`SELECT * FROM evidence_periods WHERE evidence_id = $1 AND status = 'pending'`, [evidenceId])).rows[0];
      if (open) {
        if (open.file_path || open.external_link || open.document_id || open.notes) throw fail(409, 'The next period already has content; clear it first.');
        await client.query('DELETE FROM evidence_periods WHERE id = $1', [open.id]);
      }
      await client.query(`UPDATE evidence_periods SET status = 'pending', submitted_at = NULL, submitted_by = NULL, submitted_by_name = NULL,
        file_path = NULL, file_name = NULL, file_size = NULL, file_mime_type = NULL, external_link = NULL, document_id = NULL, notes = NULL,
        due_date = COALESCE(due_date, period_end + ${DEFAULT_DUE_AFTER_DAYS}), updated_at = CURRENT_TIMESTAMP WHERE id = $1`, [periodId]);
      await this.sync(evidenceId, client);
      return period;
    });
    // The evidence row mirrored this file; it was cleared by sync, so the file can go.
    await removeStoredFile(previous.file_path);
    await audit(user, 'REOPEN_EVIDENCE_PERIOD', evidenceId, evidence.name, { ...previous, file_path: undefined }, { status: 'pending' });
    return this.getEvidence(evidenceId);
  }

  static async getPeriodFile(evidenceId: string, periodId: string): Promise<{ file_path: string; file_name: string; file_mime_type: string } | null> {
    const row = (await query('SELECT file_path, file_name, file_mime_type FROM evidence_periods WHERE id = $1 AND evidence_id = $2', [periodId, evidenceId])).rows[0];
    return row?.file_path ? row : null;
  }

  /** Every stored file of an evidence record (all periods plus the mirrored copy), for deletion. */
  static async storedFiles(evidenceId: string): Promise<string[]> {
    const rows = (await query(`SELECT file_path FROM evidence_periods WHERE evidence_id = $1 AND file_path IS NOT NULL
      UNION SELECT file_path FROM evidence WHERE id = $1 AND file_path IS NOT NULL`, [evidenceId])).rows;
    return rows.map((row: any) => row.file_path);
  }
}
