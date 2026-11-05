import ExcelJS from 'exceljs';
import crypto from 'crypto';
import { query, withTransaction } from '../db';
import { logAuditTrail } from '../middleware/audit';
import { AuditFinding, FindingSeverity, FindingStatus } from '../types';

type ImportAction = 'create' | 'append' | 'skip';

interface ImportRow {
  rowNumber: number;
  auditName: string;
  auditYear: number | null;
  issueDescription: string;
  title: string;
  severity: FindingSeverity | null;
  status: FindingStatus | null;
  actionParty: string | null;
  dueDate: string | null;
  actionsDone: string | null;
  plannedActions: string | null;
  governanceRemarks: string | null;
  documentReference: string | null;
  warnings: string[];
  duplicateFindingIds: string[];
}

interface ImportGroup {
  key: string;
  auditName: string;
  auditYear: number | null;
  findings: ImportRow[];
  exactAudit?: { id: string; audit_code: string; name: string };
  possibleAudits: Array<{ id: string; audit_code: string; name: string; audit_year: number | null }>;
}

interface StagedImport {
  groups: ImportGroup[];
  expiresAt: number;
}

const stagedImports = new Map<string, StagedImport>();
const STAGE_TTL_MS = 30 * 60 * 1000;

const columnAliases: Record<string, string[]> = {
  auditName: ['audit name', 'audit', 'audit title'],
  auditYear: ['year', 'audit year'],
  issueDescription: ['issue description', 'finding description', 'description', 'issue'],
  severity: ['severity', 'risk rating', 'audit risk level'],
  status: ['status', 'finding status', 'current status (open/close)', 'current status'],
  actionParty: ['action party', 'responsible party', 'responsible owner', 'owner'],
  actionPartyDueDate: ['action party due date for planned actions', 'action party, due date for planned actions'],
  dueDate: ['due date', 'target date', 'remediation due date'],
  actionsDone: ['actions done', 'completed actions'],
  plannedActions: ['planned actions', 'planned remediation'],
  responsibleBu: ['bu responsible', 'responsible bu'],
  governanceRemarks: ['governance remarks', 'governance comments', 'remarks'],
  documentReference: ['document reference', 'document link', 'reference', 'evidence link', 'document location'],
};

const normalizeHeader = (value: unknown): string => String(value ?? '')
  .replace(/[\r\n]+/g, ' ')
  .replace(/[_-]+/g, ' ')
  .replace(/\s+/g, ' ')
  .trim()
  .toLowerCase();

export const normalizeImportText = (value: unknown): string => String(value ?? '')
  .replace(/\s+/g, ' ')
  .trim();

export const normalizeImportKey = (value: unknown): string => normalizeImportText(value).toLowerCase();

export const normalizeSeverity = (value: unknown): { value: FindingSeverity | null; warning?: string } => {
  const normalized = normalizeImportKey(value);
  if (['n/a', 'na'].includes(normalized)) return { value: 'na' };
  if (!normalized || ['none', 'not applicable', 'unspecified'].includes(normalized)) {
    return { value: null, warning: 'Severity is unspecified.' };
  }
  if (['critical', 'high', 'medium', 'low'].includes(normalized)) return { value: normalized as FindingSeverity };
  return { value: null, warning: `Unknown severity "${normalizeImportText(value)}".` };
};

export const normalizeFindingStatus = (value: unknown): { value: FindingStatus | null; warning?: string } => {
  const normalized = normalizeImportKey(value);
  if (!normalized) return { value: null, warning: 'Status is unspecified.' };
  if (['open', 'opened', 'active'].includes(normalized)) return { value: 'open' };
  if (['closed', 'close', 'resolved', 'complete', 'completed'].includes(normalized)) return { value: 'closed' };
  if (['remediation in progress', 'in remediation', 'in progress'].includes(normalized)) return { value: 'remediation_in_progress' };
  if (['pending verification', 'under review', 'awaiting verification'].includes(normalized)) return { value: 'pending_verification' };
  return { value: null, warning: `Unknown status "${normalizeImportText(value)}".` };
};

export const deriveFindingTitle = (description: string): string => {
  const firstSentence = normalizeImportText(description).split(/(?<=[.!?])\s+/)[0] || 'Imported finding';
  return firstSentence.slice(0, 255);
};

const asCellText = (value: ExcelJS.CellValue): string => {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object' && value !== null && 'text' in value) return String(value.text ?? '');
  return String(value ?? '');
};

const parseYear = (value: unknown): number | null => {
  const match = normalizeImportText(value).match(/^(?:FY\s*)?(\d{4})$/i);
  return match ? Number(match[1]) : null;
};

const parseDueDate = (value: unknown): string | null => {
  const text = normalizeImportText(value);
  if (!text) return null;
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
};

const parseOwnerAndDueDate = (value: string): { owner: string | null; dueDate: string | null; warning?: string } => {
  const text = normalizeImportText(value);
  if (!text) return { owner: null, dueDate: null };
  const dateMatch = text.match(/(?:\(|,\s*)(\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4}|\d{1,2}\s+[A-Za-z]+\s+\d{4}|[A-Za-z]+\s+\d{4})\)?\s*$/);
  if (!dateMatch) return { owner: text, dueDate: null, warning: 'Action owner and due date could not be separated.' };
  const dueDate = parseDueDate(dateMatch[1]);
  const owner = normalizeImportText(text.slice(0, dateMatch.index).replace(/[,(\s]+$/, '')) || null;
  return dueDate ? { owner, dueDate } : { owner: text, dueDate: null, warning: 'Action due date could not be parsed.' };
};

const valueFor = (row: ExcelJS.Row, headers: Map<string, number>, field: string): string => {
  const index = columnAliases[field].map(alias => headers.get(alias)).find((candidate): candidate is number => candidate !== undefined);
  return index ? asCellText(row.getCell(index).value) : '';
};

const cleanupStages = (): void => {
  const now = Date.now();
  for (const [token, stage] of stagedImports) if (stage.expiresAt < now) stagedImports.delete(token);
};

const findMatches = async (group: ImportGroup): Promise<void> => {
  if (!group.auditYear) return;
  const audits = (await query<{ id: string; audit_code: string; name: string; audit_year: number | null }>(`
    SELECT id, audit_code, name, EXTRACT(YEAR FROM COALESCE(start_date, created_at))::int AS audit_year
    FROM audits WHERE EXTRACT(YEAR FROM COALESCE(start_date, created_at)) = $1
  `, [group.auditYear])).rows;
  group.exactAudit = audits.find(audit => normalizeImportKey(audit.name) === normalizeImportKey(group.auditName));
  group.possibleAudits = audits.filter(audit => audit.id !== group.exactAudit?.id && (
    normalizeImportKey(audit.name).includes(normalizeImportKey(group.auditName)) ||
    normalizeImportKey(group.auditName).includes(normalizeImportKey(audit.name))
  ));
  if (group.exactAudit) {
    const descriptions = (await query<{ id: string; description: string }>('SELECT id, description FROM audit_findings WHERE audit_id = $1', [group.exactAudit.id])).rows;
    for (const finding of group.findings) finding.duplicateFindingIds = descriptions.filter(existing => normalizeImportKey(existing.description) === normalizeImportKey(finding.issueDescription)).map(existing => existing.id);
  }
};

export class AuditExcelService {
  static async stageWorkbook(buffer: Buffer, selectedSheet?: string): Promise<{ worksheets?: string[]; token?: string; groups?: ImportGroup[] }> {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as any);
    const worksheets = workbook.worksheets.map(sheet => sheet.name);
    if (!selectedSheet) return { worksheets };
    const sheet = workbook.getWorksheet(selectedSheet);
    if (!sheet) { const error: any = new Error('Selected worksheet was not found.'); error.statusCode = 400; throw error; }
    const headers = new Map<string, number>();
    sheet.getRow(1).eachCell((cell, index) => headers.set(normalizeHeader(asCellText(cell.value)), index));
    const groupsByKey = new Map<string, ImportGroup>();
    sheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1 || row.values.length === 0) return;
      const auditName = normalizeImportText(valueFor(row, headers, 'auditName'));
      const auditYear = parseYear(valueFor(row, headers, 'auditYear'));
      const issueDescription = normalizeImportText(valueFor(row, headers, 'issueDescription'));
      const warnings: string[] = [];
      if (!auditName) warnings.push('Audit Name is required.');
      if (!auditYear) warnings.push('Year must be a four-digit year.');
      if (!issueDescription) warnings.push('Issue Description is required.');
      const severityResult = normalizeSeverity(valueFor(row, headers, 'severity'));
      const statusResult = normalizeFindingStatus(valueFor(row, headers, 'status'));
      if (severityResult.warning) warnings.push(severityResult.warning);
      if (statusResult.warning) warnings.push(statusResult.warning);
      const dueDateText = valueFor(row, headers, 'dueDate');
      const ownerAndDue = parseOwnerAndDueDate(valueFor(row, headers, 'actionPartyDueDate'));
      const dueDate = parseDueDate(dueDateText) || ownerAndDue.dueDate;
      if (dueDateText && !dueDate) warnings.push(`Due Date "${normalizeImportText(dueDateText)}" could not be parsed.`);
      if (ownerAndDue.warning) warnings.push(ownerAndDue.warning);
      const key = `${normalizeImportKey(auditName)}|${auditYear ?? 'invalid'}`;
      const group = groupsByKey.get(key) || { key, auditName, auditYear, findings: [], possibleAudits: [] };
      group.findings.push({ rowNumber, auditName, auditYear, issueDescription, title: deriveFindingTitle(issueDescription), severity: severityResult.value, status: statusResult.value, actionParty: normalizeImportText(valueFor(row, headers, 'actionParty')) || ownerAndDue.owner || normalizeImportText(valueFor(row, headers, 'responsibleBu')) || null, dueDate, actionsDone: normalizeImportText(valueFor(row, headers, 'actionsDone')) || null, plannedActions: normalizeImportText(valueFor(row, headers, 'plannedActions')) || null, governanceRemarks: normalizeImportText(valueFor(row, headers, 'governanceRemarks')) || null, documentReference: normalizeImportText(valueFor(row, headers, 'documentReference')) || null, warnings, duplicateFindingIds: [] });
      groupsByKey.set(key, group);
    });
    const groups = [...groupsByKey.values()];
    await Promise.all(groups.map(findMatches));
    cleanupStages();
    const token = crypto.randomUUID();
    stagedImports.set(token, { groups, expiresAt: Date.now() + STAGE_TTL_MS });
    return { token, groups };
  }

  static async confirmImport(token: string, decisions: Array<{ key: string; action: ImportAction; auditId?: string; findingRows?: Array<{ rowNumber: number; import: boolean }> }>, user?: any, ip?: string): Promise<{ groups: Array<{ key: string; action: ImportAction; imported: number; skipped: number }> }> {
    cleanupStages();
    const stage = stagedImports.get(token);
    if (!stage) { const error: any = new Error('Import preview has expired or is invalid.'); error.statusCode = 404; throw error; }
    await logAuditTrail({ userId: user?.userId, userName: user?.fullName || 'System', userRole: user?.role || 'system', action: 'AUDIT_IMPORT_STARTED', module: 'governance', recordName: 'Audit register Excel import', newValue: { groupCount: decisions.length }, ipAddress: ip });
    const results: Array<{ key: string; action: ImportAction; imported: number; skipped: number }> = [];
    for (const decision of decisions) {
      const group = stage.groups.find(candidate => candidate.key === decision.key);
      if (!group) continue;
      const selectedRows = group.findings.filter(finding => decision.findingRows?.find(row => row.rowNumber === finding.rowNumber)?.import !== false);
      const skipped = group.findings.length - selectedRows.length;
      if (decision.action === 'skip') { results.push({ key: group.key, action: 'skip', imported: 0, skipped: group.findings.length }); continue; }
      if (!group.auditName || !group.auditYear || group.findings.some(finding => !finding.issueDescription)) { const error: any = new Error(`Group "${group.auditName || 'unnamed'}" has required-field errors.`); error.statusCode = 400; throw error; }
      const unresolvedFinding = selectedRows.find(finding => !finding.severity || !finding.status);
      if (unresolvedFinding) {
        const error: any = new Error(`Row ${unresolvedFinding.rowNumber} has an unspecified or unrecognized severity or status. Correct it in Excel, preview again, or exclude the row.`);
        error.statusCode = 400;
        throw error;
      }
      const result = await withTransaction(async client => {
        let auditId = decision.auditId;
        let auditCode: string;
        if (decision.action === 'append') {
          if (!auditId) throw new Error('An existing audit must be selected to append findings.');
          const exists = await client.query<{ id: string; audit_code: string }>('SELECT id, audit_code FROM audits WHERE id = $1', [auditId]);
          if (!exists.rows[0]) throw new Error('Selected audit was not found.');
          auditCode = exists.rows[0].audit_code;
        } else {
          const sequenceKey = `audit:${group.auditYear}`;
          const sequence = await client.query<{ next_value: string }>(`INSERT INTO grc_number_sequences (sequence_key, next_value) VALUES ($1, 2) ON CONFLICT (sequence_key) DO UPDATE SET next_value = grc_number_sequences.next_value + 1, updated_at = CURRENT_TIMESTAMP RETURNING next_value`, [sequenceKey]);
          const createdAuditCode = `AUD-${group.auditYear}-${String(Number(sequence.rows[0].next_value) - 1).padStart(3, '0')}`;
          const created = await client.query<{ id: string }>(`INSERT INTO audits (audit_code, name, audit_type, status, progress, created_by) VALUES ($1, $2, 'internal', 'planned', 0, $3) RETURNING id`, [createdAuditCode, group.auditName, user?.userId || null]);
          auditId = created.rows[0].id;
          auditCode = createdAuditCode;
        }
        for (const finding of selectedRows) {
          const sequence = await client.query<{ next_value: string }>(`INSERT INTO grc_number_sequences (sequence_key, next_value) VALUES ($1, 2) ON CONFLICT (sequence_key) DO UPDATE SET next_value = grc_number_sequences.next_value + 1, updated_at = CURRENT_TIMESTAMP RETURNING next_value`, [`finding:${auditId}`]);
          const findingCode = `${auditCode}-FND-${String(Number(sequence.rows[0].next_value) - 1).padStart(3, '0')}`;
          await client.query(`INSERT INTO audit_findings (audit_id, finding_code, title, description, severity, recommendation, remediation_plan, responsible_owner, due_date, status, actions_done, governance_remarks, document_reference) VALUES ($1, $2, $3, $4, $5, '', $6, $7, $8, $9, $10, $11, $12)`, [auditId, findingCode, finding.title, finding.issueDescription, finding.severity, finding.plannedActions, finding.actionParty || 'Unassigned', finding.dueDate || `${group.auditYear}-12-31`, finding.status || 'open', finding.actionsDone, finding.governanceRemarks, finding.documentReference]);
        }
        return { auditId: auditId! };
      });
      await logAuditTrail({ userId: user?.userId, userName: user?.fullName || 'System', userRole: user?.role || 'system', action: decision.action === 'create' ? 'AUDIT_IMPORT_CREATED_AUDIT' : 'AUDIT_IMPORT_APPENDED_AUDIT', module: 'governance', recordId: result.auditId, recordName: group.auditName, newValue: { importedFindings: selectedRows.length }, ipAddress: ip });
      results.push({ key: group.key, action: decision.action, imported: selectedRows.length, skipped });
    }
    stagedImports.delete(token);
    await logAuditTrail({ userId: user?.userId, userName: user?.fullName || 'System', userRole: user?.role || 'system', action: 'AUDIT_IMPORT_COMPLETED', module: 'governance', recordName: 'Audit register Excel import', newValue: { groups: results }, ipAddress: ip });
    return { groups: results };
  }

  static async exportWorkbook(): Promise<Buffer> {
    const rows = (await query<any>(`SELECT a.id AS audit_id, a.audit_code, a.name AS audit_name, EXTRACT(YEAR FROM COALESCE(a.start_date, a.created_at))::int AS audit_year, f.id AS finding_id, f.finding_code, f.title, f.description, f.severity, f.status AS finding_status, f.recommendation, f.actions_done, f.remediation_plan, f.responsible_owner, f.due_date, f.governance_remarks, f.document_reference FROM audits a LEFT JOIN audit_findings f ON f.audit_id = a.id ORDER BY a.name, f.finding_code`)).rows;
    const workbook = new ExcelJS.Workbook(); const sheet = workbook.addWorksheet('Audit Register');
    sheet.columns = ['Audit ID', 'Audit Name', 'Year', 'Finding ID', 'Finding Code', 'Finding Title', 'Issue Description', 'Audit Risk Level', 'BU Responsible', 'Current Status', 'Auditor Recommendation', 'Actions Done', 'Planned Actions', 'Action Party', 'Due Date', 'Document Location', 'Governance Remarks'].map(header => ({ header, key: header, width: 24 }));
    rows.forEach(row => sheet.addRow({ 'Audit ID': row.audit_id, 'Audit Name': row.audit_name, Year: row.audit_year, 'Finding ID': row.finding_id, 'Finding Code': row.finding_code, 'Finding Title': row.title, 'Issue Description': row.description, 'Audit Risk Level': row.severity, 'BU Responsible': row.responsible_owner, 'Current Status': row.finding_status, 'Auditor Recommendation': row.recommendation, 'Actions Done': row.actions_done, 'Planned Actions': row.remediation_plan, 'Action Party': row.responsible_owner, 'Due Date': row.due_date, 'Document Location': row.document_reference, 'Governance Remarks': row.governance_remarks }));
    return Buffer.from(await workbook.xlsx.writeBuffer());
  }

  static async templateWorkbook(): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook(); const sheet = workbook.addWorksheet('Import Template');
    sheet.columns = ['Audit ID', 'Audit Name', 'Year', 'Finding ID', 'Finding Code', 'Finding Title', 'Issue Description', 'Audit Risk Level', 'BU Responsible', 'Current Status', 'Auditor Recommendation', 'Actions Done', 'Planned Actions', 'Action Party', 'Due Date', 'Document Location', 'Governance Remarks'].map(header => ({ header, key: header, width: 28 }));
    sheet.addRow({ 'Audit Name': 'Example Internal Audit', Year: new Date().getFullYear(), 'Issue Description': 'Example issue description.', 'Audit Risk Level': 'Medium', 'Current Status': 'Open' });
    const instructions = workbook.addWorksheet('Instructions');
    instructions.getCell('A1').value = 'Provide Audit Name, Year, and Issue Description. Severity accepts Critical, High, Medium, or Low. Status accepts Open or Closed and common equivalents.';
    instructions.getColumn(1).width = 120;
    return Buffer.from(await workbook.xlsx.writeBuffer());
  }
}