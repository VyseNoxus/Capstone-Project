import { query, withTransaction } from '../db';
import { GrcDocument, DocumentStatus, DocumentType } from '../types';
import { calculateDocumentStatus } from '../utils/dateForecast';
import { logAuditTrail } from '../middleware/audit';
import { extractFileContent } from './fileStorageService';

// Document type prefix mapping for auto-numbering
const DOC_TYPE_PREFIXES: Record<string, string> = {
  policy:    'POL',
  standard:  'STD',
  procedure: 'PROC',
  playbook:  'PB',
  guideline: 'GUI',
};

export class DocumentService {
  static async getRepositoryBaseline(driveId: string, rootItemId: string): Promise<{ established: boolean }> {
    const result = await query<{ baseline_established_at: string | null }>(
      `SELECT baseline_established_at FROM repository_configurations
       WHERE storage_provider = 'onedrive' AND repository_drive_id = $1 AND repository_root_item_id = $2`,
      [driveId, rootItemId]
    );
    return { established: Boolean(result.rows[0]?.baseline_established_at) };
  }

  static async establishRepositoryBaseline(driveId: string, rootItemId: string, user?: any, ip?: string): Promise<void> {
    await query(
      `INSERT INTO repository_configurations (storage_provider, repository_drive_id, repository_root_item_id, baseline_established_at)
       VALUES ('onedrive', $1, $2, CURRENT_TIMESTAMP)
       ON CONFLICT (storage_provider, repository_drive_id, repository_root_item_id)
       DO UPDATE SET baseline_established_at = COALESCE(repository_configurations.baseline_established_at, CURRENT_TIMESTAMP), updated_at = CURRENT_TIMESTAMP`,
      [driveId, rootItemId]
    );
    await logAuditTrail({ userId: user?.userId, userName: user?.fullName || 'System', userRole: user?.role || 'system', action: 'REPOSITORY_BASELINE_ESTABLISHED', module: 'documents', recordName: driveId, ipAddress: ip });
  }

  static async reconcileRepositoryDocument(data: {
    driveId: string;
    itemId: string;
    title: string;
    fileName: string;
    fileSize?: number;
    fileMimeType?: string;
    webUrl?: string;
    path?: string;
    etag?: string;
    contentEtag?: string;
    baseline: boolean;
  }, user?: any, ip?: string): Promise<{ changed: boolean; documentId?: string }> {
    const existing = await query<GrcDocument>(
      `SELECT * FROM documents WHERE storage_provider = 'onedrive' AND repository_drive_id = $1 AND repository_item_id = $2`,
      [data.driveId, data.itemId]
    );
    if (!existing.rows[0]) return { changed: false };
    const current = existing.rows[0];
    const renamed = current.file_name !== data.fileName || current.title !== data.title || current.repository_path !== data.path;
    const contentChanged = Boolean(current.repository_content_etag && data.contentEtag && current.repository_content_etag !== data.contentEtag);
    const metadataStatus = data.baseline ? 'baseline' : contentChanged ? 'auto_detected' : current.metadata_status;
    await query(
      `UPDATE documents SET title = $1, file_name = $2, file_size = $3, file_mime_type = $4,
       repository_web_url = $5, repository_path = $6, repository_etag = $7, repository_content_etag = $8,
       repository_last_synced_at = CURRENT_TIMESTAMP, repository_status = 'available', metadata_status = $9,
      is_repository_baseline = $10, updated_at = CURRENT_TIMESTAMP WHERE id = $11`,
          [data.title, data.fileName, data.fileSize || null, data.fileMimeType || null, data.webUrl || null, data.path || null, data.etag || null, data.contentEtag || null, metadataStatus, data.baseline || current.is_repository_baseline || false, current.id]
    );
    if (data.baseline || contentChanged || renamed) {
      await logAuditTrail({ userId: user?.userId, userName: user?.fullName || 'System', userRole: user?.role || 'system', action: contentChanged ? 'REPOSITORY_DOCUMENT_CHANGED' : 'REPOSITORY_DOCUMENT_RENAMED', module: 'documents', recordId: current.id, recordName: data.fileName, previousValue: current, newValue: { ...data, metadata_status: metadataStatus }, ipAddress: ip });
    }
    return { changed: contentChanged, documentId: current.id };
  }

  static async markMissingRepositoryDocuments(driveId: string, presentItemIds: string[], user?: any, ip?: string): Promise<{ missingCount: number }> {
    const missing = await query<GrcDocument>(
      `UPDATE documents SET repository_status = 'missing', updated_at = CURRENT_TIMESTAMP
       WHERE storage_provider = 'onedrive' AND repository_drive_id = $1 AND repository_status = 'available'
       AND NOT (repository_item_id = ANY($2::text[])) RETURNING *`,
      [driveId, presentItemIds]
    );
    await Promise.all(missing.rows.map((document) => logAuditTrail({ userId: user?.userId, userName: user?.fullName || 'System', userRole: user?.role || 'system', action: 'REPOSITORY_DOCUMENT_MISSING', module: 'documents', recordId: document.id, recordName: document.file_name, previousValue: document, ipAddress: ip })));
    return { missingCount: missing.rows.length };
  }

  static async listDocuments(filters?: {
    search?: string;
    type?: string;
    status?: string;
    department?: string;
  }): Promise<{ documents: GrcDocument[]; stats: { total: number; active: number; due_soon: number; overdue: number } }> {
    const isClean = (v?: string) => Boolean(v && v !== 'all' && v !== 'undefined' && v !== 'null' && v.trim() !== '');

    let sql = "SELECT * FROM documents WHERE repository_status <> 'missing'";
    const params: any[] = [];
    let paramIndex = 1;

    if (isClean(filters?.type)) {
      sql += ` AND document_type = $${paramIndex++}`;
      params.push(filters!.type);
    }

    if (isClean(filters?.department)) {
      sql += ` AND department ILIKE $${paramIndex++}`;
      params.push(`%${filters!.department}%`);
    }

    if (isClean(filters?.search)) {
      sql += ` AND (title ILIKE $${paramIndex} OR document_number ILIKE $${paramIndex} OR content_summary ILIKE $${paramIndex})`;
      params.push(`%${filters!.search}%`);
      paramIndex++;
    }

    sql += ' ORDER BY end_date ASC';

    const res = await query<GrcDocument>(sql, params);
    
    // Evaluate and auto-sync dynamic statuses (due_soon, overdue, active)
    const processedDocs: GrcDocument[] = [];
    let activeCount = 0;
    let dueSoonCount = 0;
    let overdueCount = 0;

    const targetStatus = isClean(filters?.status) ? filters!.status : null;

    for (const doc of res.rows) {
      const calculatedStatus = calculateDocumentStatus(doc.end_date);
      const updatedDoc = { ...doc, status: calculatedStatus };

      if (calculatedStatus === 'active') activeCount++;
      if (calculatedStatus === 'due_soon') dueSoonCount++;
      if (calculatedStatus === 'overdue') overdueCount++;

      // Filter by calculated status if specified
      if (!targetStatus || targetStatus === calculatedStatus) {
        processedDocs.push(updatedDoc);
      }
    }

    return {
      documents: processedDocs,
      stats: {
        total: res.rows.length,
        active: activeCount,
        due_soon: dueSoonCount,
        overdue: overdueCount
      }
    };
  }

  static async getDocumentById(id: string): Promise<GrcDocument & { linked_requirements: any[]; governance_drafts: any[] }> {
    const res = await query<GrcDocument>('SELECT * FROM documents WHERE id = $1', [id]);
    if (res.rows.length === 0) {
      const err: any = new Error('Document not found');
      err.statusCode = 404;
      throw err;
    }

    const doc = res.rows[0];
    doc.status = calculateDocumentStatus(doc.end_date);

    // Fetch linked compliance requirements
    const reqRes = await query(`
      SELECT 
        fr.id, fr.clause_number, fr.title as clause_title, f.code as framework_code, f.name as framework_name,
        rdl.relevant_section, rdl.relationship_type, ca.compliance_status
      FROM requirement_document_links rdl
      JOIN framework_requirements fr ON rdl.requirement_id = fr.id
      JOIN frameworks f ON fr.framework_id = f.id
      LEFT JOIN compliance_assessments ca ON fr.id = ca.requirement_id
      WHERE rdl.document_id = $1
    `, [id]);

    // Fetch related policy drafts or governance activities
    const draftRes = await query(`
      SELECT id, title, version, status, author_name, updated_at
      FROM policy_drafts
      WHERE linked_document_id = $1
    `, [id]);

    return {
      ...doc,
      linked_requirements: reqRes.rows,
      governance_drafts: draftRes.rows
    };
  }

  // ---------------------------------------------------------------------------
  // Generate the next auto document number: [TYPE_PREFIX]-[DEPT_ABBR]-[NNN]
  // ---------------------------------------------------------------------------
  static async generateNextDocumentNumber(
    documentType: string,
    department?: string
  ): Promise<string> {
    const prefix = DOC_TYPE_PREFIXES[documentType?.toLowerCase()] || 'DOC';
    // Derive department abbreviation: take first word, upper-cased, max 8 chars
    const deptRaw = (department || 'GEN').trim().toUpperCase().split(/[\s_\-]+/)[0].substring(0, 8);

    // Find the highest existing running number for this type+dept prefix
    const pattern = `${prefix}-${deptRaw}-%`;
    const res = await query<{ document_number: string }>(
      `SELECT document_number FROM documents
       WHERE document_number LIKE $1
       ORDER BY document_number DESC
       LIMIT 1`,
      [pattern]
    );

    let nextSeq = 1;
    if (res.rows.length > 0) {
      const lastNum = res.rows[0].document_number;
      const parts = lastNum.split('-');
      const lastSeq = parseInt(parts[parts.length - 1], 10);
      if (!isNaN(lastSeq)) nextSeq = lastSeq + 1;
    }

    return `${prefix}-${deptRaw}-${String(nextSeq).padStart(3, '0')}`;
  }

  static async createDocument(data: {
    title: string;
    document_number?: string;  // Optional: auto-generated if not provided
    document_type: DocumentType;
    department?: string;
    owner_id?: string;
    owner_name?: string;
    version?: string;
    renewal_duration_months?: number;
    review_cycle_value?: number;
    review_cycle_unit?: 'month' | 'year';
    review_cycle_text?: string;
    metadata_status?: 'baseline' | 'auto_detected' | 'review_required' | 'manual';
    start_date?: string;
    end_date?: string;
    file_path?: string;
    file_name?: string;
    file_size?: number;
    file_mime_type?: string;
    content_summary?: string;
    file_content_text?: string;
    storage_provider?: 'local' | 'onedrive' | 'sharepoint';
    repository_site_id?: string;
    repository_drive_id?: string;
    repository_item_id?: string;
    repository_web_url?: string;
    repository_path?: string;
    repository_etag?: string;
    repository_content_etag?: string;
    is_repository_baseline?: boolean;
  }, user?: any, ip?: string): Promise<GrcDocument> {
    const status = calculateDocumentStatus(data.end_date);

    const prefix = DOC_TYPE_PREFIXES[data.document_type?.toLowerCase()] || 'DOC';
    const deptRaw = (data.department || 'GEN').trim().toUpperCase().split(/[\s_\-]+/)[0].substring(0, 8);
    const sequenceKey = `document:${prefix}:${deptRaw}`;
    const sequenceRes = await query<{ next_value: string }>(`
      INSERT INTO grc_number_sequences (sequence_key, next_value)
      VALUES ($1, 2)
      ON CONFLICT (sequence_key) DO UPDATE SET
        next_value = grc_number_sequences.next_value + 1,
        updated_at = CURRENT_TIMESTAMP
      RETURNING next_value
    `, [sequenceKey]);
    const documentNumber = `${prefix}-${deptRaw}-${String(Number(sequenceRes.rows[0].next_value) - 1).padStart(3, '0')}`;

    // Check uniqueness (defend against race conditions at DB level too via UNIQUE constraint)
    const existing = await query('SELECT id FROM documents WHERE document_number = $1', [documentNumber]);
    if (existing.rows.length > 0) {
      const err: any = new Error(`Document number '${documentNumber}' already exists.`);
      err.statusCode = 409;
      throw err;
    }

    // Extract file content for preview if a file was uploaded
    let fileContentText = data.file_content_text || null;
    let previewHtml: string | null = (data as any).preview_html || null;
    if (data.file_path && data.file_name) {
      try {
        const extracted = await extractFileContent(
          data.file_path,
          data.file_mime_type || '',
          data.file_name
        );
        if (extracted.text && !fileContentText) {
          fileContentText = extracted.text;
        }
        previewHtml = extracted.html || null;
      } catch (extractErr) {
        console.warn('[DocumentService] File content extraction failed (non-fatal):', extractErr);
      }
    }

    const storageProvider = data.storage_provider || 'local';
    const repositoryTrackedAt = storageProvider === 'local' ? null : new Date();
    const res = await query<GrcDocument>(`
      INSERT INTO documents (
        title, document_number, document_type, department, owner_id, owner_name,
        version, status, metadata_status, renewal_duration_months, review_cycle_value, review_cycle_unit, review_cycle_text, start_date, end_date,
        file_path, file_name, file_size, file_mime_type, content_summary,
        file_content_text, preview_html, storage_provider, repository_site_id,
        repository_drive_id, repository_item_id, repository_web_url, repository_path,
        repository_etag, repository_content_etag, is_repository_baseline, first_seen_at, repository_last_synced_at, created_by, updated_by
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30, $31, $32, $33, $34, $34)
      RETURNING *
    `, [
      data.title,
      documentNumber,
      data.document_type,
      data.department || null,
      data.owner_id || null,
      data.owner_name || null,
      data.version || '1.0',
      status,
      data.metadata_status || 'manual',
      data.renewal_duration_months || 12,
      data.review_cycle_value || null,
      data.review_cycle_unit || null,
      data.review_cycle_text || null,
      data.start_date || null,
      data.end_date || null,
      data.file_path || null,
      data.file_name || null,
      data.file_size || null,
      data.file_mime_type || null,
      data.content_summary || null,
      fileContentText,
      previewHtml,
      storageProvider,
      data.repository_site_id || null,
      data.repository_drive_id || null,
      data.repository_item_id || null,
      data.repository_web_url || null,
      data.repository_path || null,
      data.repository_etag || null,
      data.repository_content_etag || null,
      data.is_repository_baseline || false,
      repositoryTrackedAt,
      repositoryTrackedAt,
      user?.userId || null
    ]);

    const created = res.rows[0];

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'CREATE',
      module: 'documents',
      recordId: created.id,
      recordName: created.document_number,
      newValue: created,
      ipAddress: ip
    });
    if (created.storage_provider === 'onedrive') {
      await logAuditTrail({
        userId: user?.userId,
        userName: user?.fullName || 'System',
        userRole: user?.role || 'system',
        action: created.is_repository_baseline ? 'REPOSITORY_BASELINE_DOCUMENT_ACCEPTED' : 'REPOSITORY_DOCUMENT_DISCOVERED',
        module: 'documents',
        recordId: created.id,
        recordName: created.file_name || created.document_number,
        newValue: created,
        ipAddress: ip
      });
    }

    return created;
  }

  static async updateDocument(id: string, updates: Partial<GrcDocument>, user?: any, ip?: string): Promise<GrcDocument> {
    const currentRes = await query<GrcDocument>('SELECT * FROM documents WHERE id = $1', [id]);
    if (currentRes.rows.length === 0) {
      const err: any = new Error('Document not found');
      err.statusCode = 404;
      throw err;
    }
    const current = currentRes.rows[0];

    const newEndDate = updates.end_date || current.end_date;
    const newStatus = calculateDocumentStatus(newEndDate);
    let fileContentText = updates.file_content_text;
    let previewHtml = (updates as any).preview_html;

    if (updates.file_path && updates.file_name) {
      const extracted = await extractFileContent(
        updates.file_path,
        updates.file_mime_type || '',
        updates.file_name
      );
      fileContentText = extracted.text || fileContentText;
      previewHtml = extracted.html || previewHtml || null;
    }

    const res = await query<GrcDocument>(`
      UPDATE documents SET
        title = COALESCE($1, title),
        document_number = COALESCE($2, document_number),
        document_type = COALESCE($3, document_type),
        department = COALESCE($4, department),
        owner_id = COALESCE($5, owner_id),
        owner_name = COALESCE($6, owner_name),
        version = COALESCE($7, version),
        status = $8,
        renewal_duration_months = COALESCE($9, renewal_duration_months),
        review_cycle_value = COALESCE($10, review_cycle_value),
        review_cycle_unit = COALESCE($11, review_cycle_unit),
        review_cycle_text = COALESCE($12, review_cycle_text),
        start_date = COALESCE($13, start_date),
        end_date = COALESCE($14, end_date),
        file_path = COALESCE($15, file_path),
        file_name = COALESCE($16, file_name),
        file_size = COALESCE($17, file_size),
        file_mime_type = COALESCE($18, file_mime_type),
        content_summary = COALESCE($19, content_summary),
        file_content_text = COALESCE($20, file_content_text),
        preview_html = COALESCE($21, preview_html),
        storage_provider = COALESCE($22, storage_provider),
        repository_site_id = COALESCE($23, repository_site_id),
        repository_drive_id = COALESCE($24, repository_drive_id),
        repository_item_id = COALESCE($25, repository_item_id),
        repository_web_url = COALESCE($26, repository_web_url),
        repository_path = COALESCE($27, repository_path),
        repository_etag = COALESCE($28, repository_etag),
        repository_last_synced_at = CASE WHEN COALESCE($22, storage_provider) = 'local' THEN repository_last_synced_at ELSE CURRENT_TIMESTAMP END,
        updated_by = $29,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $30
      RETURNING *
    `, [
      updates.title,
      updates.document_number,
      updates.document_type,
      updates.department,
      updates.owner_id,
      updates.owner_name,
      updates.version,
      newStatus,
      updates.renewal_duration_months,
      updates.review_cycle_value,
      updates.review_cycle_unit,
      updates.review_cycle_text,
      updates.start_date,
      updates.end_date,
      updates.file_path,
      updates.file_name,
      updates.file_size,
      updates.file_mime_type,
      updates.content_summary,
      fileContentText,
      previewHtml,
      updates.storage_provider,
      updates.repository_site_id,
      updates.repository_drive_id,
      updates.repository_item_id,
      updates.repository_web_url,
      updates.repository_path,
      updates.repository_etag,
      user?.userId || null,
      id
    ]);

    const updated = res.rows[0];
    if (updates.metadata_status) {
      const metadataResult = await query<GrcDocument>(
        'UPDATE documents SET metadata_status = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 RETURNING *',
        [updates.metadata_status, id]
      );
      Object.assign(updated, metadataResult.rows[0]);
    }

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'UPDATE',
      module: 'documents',
      recordId: id,
      recordName: updated.document_number,
      previousValue: current,
      newValue: updated,
      ipAddress: ip
    });
    if (updates.metadata_status === 'manual' && current.metadata_status === 'review_required') {
      await logAuditTrail({
        userId: user?.userId,
        userName: user?.fullName || 'System',
        userRole: user?.role || 'system',
        action: 'REPOSITORY_METADATA_VALIDATED',
        module: 'documents',
        recordId: id,
        recordName: updated.file_name || updated.document_number,
        previousValue: current,
        newValue: updated,
        ipAddress: ip
      });
    }

    return updated;
  }

  static async deleteDocument(id: string, user?: any, ip?: string): Promise<void> {
    const currentRes = await query<GrcDocument>('SELECT * FROM documents WHERE id = $1', [id]);
    if (currentRes.rows.length === 0) {
      const err: any = new Error('Document not found');
      err.statusCode = 404;
      throw err;
    }
    const current = currentRes.rows[0];

    await withTransaction(async (client) => {
      // Remove any linked policy draft records referencing this document or sharing this document_number so the key is fully released
      await client.query('DELETE FROM policy_drafts WHERE linked_document_id = $1 OR document_number = $2', [id, current.document_number]);
      await client.query('DELETE FROM documents WHERE id = $1', [id]);
    });

    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'DELETE',
      module: 'documents',
      recordId: id,
      recordName: current.document_number,
      previousValue: current,
      ipAddress: ip
    });
  }
}
