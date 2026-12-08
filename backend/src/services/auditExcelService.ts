import ExcelJS from 'exceljs';
import crypto from 'crypto';
import { PoolClient } from 'pg';
import { query, withTransaction } from '../db';
import { logAuditTrail } from '../middleware/audit';
import { FindingSeverity, FindingStatus } from '../types';

/**
 * Import and export of the organisation's audit workbook (docs/templates/test excel.xlsx): one
 * sheet, one row per audit issue, grouped into audits by Audit Name + Year.
 *
 * Works like the risk workbook (riskExcelService.ts): columns are matched by header text, the
 * template's columns come first and the platform's own columns (IDs, split action party / due date,
 * detailed status) are appended after them so an export can be imported back without duplicates.
 * The upload is staged and previewed; the confirmed rows are saved in one transaction.
 *
 * Matching:
 *   audit   - Audit ID (audit code) if given, else the same name and year; otherwise a new audit.
 *   finding - Finding ID if given; else a finding of that audit with the same issue description;
 *             otherwise a new finding.
 */

type Kind = 'text' | 'longtext' | 'year' | 'date' | 'severity' | 'status' | 'detailedStatus' | 'link';

interface ColumnSpec {
  field: string;
  header: string;
  aliases?: string[];
  kind: Kind;
  /** Not in the organisation's template; appended so a re-import keeps IDs and exact values. */
  extra?: boolean;
  width: number;
}

const COLUMNS: ColumnSpec[] = [
  { field: 'audit_name', header: 'Audit Name', aliases: ['audit', 'audit title'], kind: 'text', width: 28 },
  { field: 'audit_year', header: 'Year', aliases: ['audit year', 'fy', 'financial year'], kind: 'year', width: 8 },
  { field: 'description', header: 'Issue Description', aliases: ['finding description', 'issue', 'description', 'finding'], kind: 'longtext', width: 70 },
  { field: 'severity', header: 'Audit Risk Level', aliases: ['risk level', 'risk rating', 'severity', 'audit risk rating'], kind: 'severity', width: 14 },
  { field: 'responsible_bu', header: 'BU responsible', aliases: ['bu responsible', 'responsible bu', 'bu', 'business unit'], kind: 'text', width: 18 },
  { field: 'simple_status', header: 'Current Status\n(Open/Close)', aliases: ['current status (open/close)', 'current status', 'status'], kind: 'status', width: 14 },
  { field: 'actions_done', header: 'Actions Done', aliases: ['completed actions'], kind: 'longtext', width: 50 },
  { field: 'remediation_plan', header: 'Planned Actions', aliases: ['planned remediation', 'remediation plan', 'management response'], kind: 'longtext', width: 50 },
  {
    field: 'action_party_due',
    header: 'Action party, Due Date for Planned Actions',
    aliases: ['action party due date for planned actions', 'action party, due date', 'action party / due date'],
    kind: 'text',
    width: 28,
  },
  { field: 'document_reference', header: 'Document Location', aliases: ['document reference', 'document link', 'evidence link', 'reference'], kind: 'link', width: 24 },
  { field: 'governance_remarks', header: 'Governance Remarks', aliases: ['governance comments', 'remarks'], kind: 'longtext', width: 24 },
  // Platform columns
  { field: 'finding_code', header: 'Finding ID', aliases: ['finding code', 'issue id'], kind: 'text', extra: true, width: 22 },
  { field: 'audit_code', header: 'Audit ID', aliases: ['audit code'], kind: 'text', extra: true, width: 15 },
  { field: 'title', header: 'Finding Title', aliases: ['issue title', 'title'], kind: 'text', extra: true, width: 36 },
  { field: 'action_party', header: 'Action Party', aliases: ['responsible owner', 'owner'], kind: 'text', extra: true, width: 22 },
  { field: 'due_date', header: 'Due Date', aliases: ['target date', 'remediation due date'], kind: 'date', extra: true, width: 14 },
  { field: 'detailed_status', header: 'Detailed Status', aliases: ['finding status'], kind: 'detailedStatus', extra: true, width: 22 },
  { field: 'recommendation', header: 'Auditor Recommendation', aliases: ['recommendation'], kind: 'longtext', extra: true, width: 40 },
];

const SEVERITY_LABELS: Record<FindingSeverity, string> = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low', na: 'NA' };
const STATUS_LABELS: Record<FindingStatus, string> = {
  open: 'Open',
  remediation_in_progress: 'Remediation In Progress',
  pending_verification: 'Pending Verification',
  closed: 'Closed',
};
const SHEET_NAME = 'Audit Register';
const NULL_WORDS = new Set(['nil', 'n/a', 'n.a.', '-', '--', 'none', 'null', 'tbc']);
const STAGE_TTL_MS = 30 * 60 * 1000;

export interface AuditImportRowPreview {
  rowNumber: number;
  code: string | null;
  title: string;
  /** audit: a row without an issue, which only creates the audit. */
  action: 'create' | 'update' | 'audit' | 'error';
  errors: string[];
  warnings: string[];
}

export interface AuditImportGroupPreview {
  key: string;
  auditName: string;
  auditYear: number | null;
  /** Code of the existing audit the rows go into, or the code the new audit will keep. */
  auditCode: string | null;
  action: 'create' | 'existing';
  warnings: string[];
  rows: AuditImportRowPreview[];
}

interface StagedRow extends AuditImportRowPreview {
  data: Record<string, any>;
  findingId: string | null;
}

interface StagedGroup extends Omit<AuditImportGroupPreview, 'rows'> {
  auditId: string | null;
  rows: StagedRow[];
}

interface Stage {
  groups: StagedGroup[];
  presentFields: Set<string>;
  expiresAt: number;
}

const stagedImports = new Map<string, Stage>();

const fail = (message: string, statusCode = 400) => Object.assign(new Error(message), { statusCode });

const normalizeHeader = (value: unknown): string => String(value ?? '')
  .replace(/[\r\n]+/g, ' ')
  .replace(/[_]+/g, ' ')
  .replace(/\s+/g, ' ')
  .trim()
  .toLowerCase();

/** Whitespace-insensitive key, used to match issue descriptions and audit names. */
export const normalizeImportKey = (value: unknown): string => String(value ?? '').replace(/\s+/g, ' ').trim().toLowerCase();

const cellText = (value: ExcelJS.CellValue): string => {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object') {
    if ('result' in value) return cellText((value as ExcelJS.CellFormulaValue).result as ExcelJS.CellValue);
    if ('richText' in value) return (value as ExcelJS.CellRichTextValue).richText.map(part => part.text).join('');
    if ('text' in value) return cellText((value as ExcelJS.CellHyperlinkValue).text as ExcelJS.CellValue);
    if ('error' in value) return '';
  }
  return String(value);
};

const cellHyperlink = (value: ExcelJS.CellValue): string | null =>
  value && typeof value === 'object' && 'hyperlink' in value ? String((value as ExcelJS.CellHyperlinkValue).hyperlink || '') || null : null;

const isoDate = (year: number, month: number, day: number) =>
  `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const monthIndex = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase());
const lastDayOfMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/**
 * Dates as written in the workbook: Excel dates, 2025-08-31, 31/08/2025 (day first), 31 Aug 2025,
 * Aug 31, 2025, and a month alone ("August 2025"), which means the end of that month.
 */
export const parseDateText = (text: string): string | null => {
  const value = text.trim().replace(/\s+/g, ' ');
  if (!value) return null;
  let m = value.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return isoDate(+m[1], +m[2], +m[3]);
  m = value.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/);
  if (m) {
    const year = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    if (+m[2] >= 1 && +m[2] <= 12 && +m[1] >= 1 && +m[1] <= 31) return isoDate(year, +m[2], +m[1]);
    return null;
  }
  m = value.match(/^(\d{1,2})(?:st|nd|rd|th)? ([A-Za-z]+),? (\d{4})$/);
  if (m && monthIndex(m[2]) >= 0) return isoDate(+m[3], monthIndex(m[2]) + 1, +m[1]);
  m = value.match(/^([A-Za-z]+) (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})$/);
  if (m && monthIndex(m[1]) >= 0) return isoDate(+m[3], monthIndex(m[1]) + 1, +m[2]);
  m = value.match(/^([A-Za-z]+),? (\d{4})$/);
  if (m && monthIndex(m[1]) >= 0) return isoDate(+m[2], monthIndex(m[1]) + 1, lastDayOfMonth(+m[2], monthIndex(m[1]) + 1));
  return null;
};

/**
 * Splits the template's "Action party, Due Date for Planned Actions" cell, e.g. "People B, August 2025"
 * or "People A (Senior Manager, HR)". The date is taken only from the end of the text.
 */
export const parseActionPartyAndDue = (text: string): { owner: string | null; dueDate: string | null } => {
  const value = text.replace(/\s+/g, ' ').trim();
  if (!value) return { owner: null, dueDate: null };
  const separators = [/^(.*?)(?:,|;| - | by | due )\s*([^,;]+)$/i, /^(.*?)\s*\(([^()]+)\)$/];
  for (const pattern of separators) {
    const m = value.match(pattern);
    if (!m) continue;
    const dueDate = parseDateText(m[2]);
    if (dueDate) return { owner: m[1].replace(/[,;\s-]+$/, '').trim() || null, dueDate };
  }
  const dateOnly = parseDateText(value);
  return dateOnly ? { owner: null, dueDate: dateOnly } : { owner: value, dueDate: null };
};

/** The issue's heading line without its numbering: "1. Batch Job management\n\n..." -> "Batch Job management". */
export const deriveFindingTitle = (description: string): string => {
  const firstLine = description.split('\n').map(line => line.trim()).find(Boolean) || 'Imported finding';
  const heading = firstLine.replace(/^\(?(\d+|[a-z])[.)]\s+/i, '').trim() || firstLine;
  const sentence = heading.length > 160 ? (heading.split(/(?<=[.!?])\s+/)[0] || heading) : heading;
  return sentence.length > 160 ? `${sentence.slice(0, 157).trimEnd()}...` : sentence;
};

const isBareNumberTitle = (title: string | null | undefined) => /^\s*\(?\d+[.)]?\s*$/.test(String(title || ''));

export const normalizeSeverity = (text: string): FindingSeverity | null | undefined => {
  const value = text.trim().toLowerCase();
  if (!value) return null;
  if (['na', 'n/a', 'n.a.', 'not applicable', 'not rated'].includes(value)) return 'na';
  if (['critical', 'very high'].includes(value)) return 'critical';
  if (['high', 'medium', 'low'].includes(value)) return value as FindingSeverity;
  if (['moderate', 'med'].includes(value)) return 'medium';
  return undefined;
};

export const normalizeFindingStatus = (text: string): FindingStatus | null | undefined => {
  const value = text.trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  if (!value) return null;
  if (['open', 'opened', 'active', 'outstanding', 'ongoing'].includes(value)) return 'open';
  if (['closed', 'close', 'resolved', 'complete', 'completed', 'done'].includes(value)) return 'closed';
  if (['remediation in progress', 'in remediation', 'in progress'].includes(value)) return 'remediation_in_progress';
  if (['pending verification', 'under review', 'awaiting verification', 'pending closure'].includes(value)) return 'pending_verification';
  return undefined;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface ExistingAudit { id: string; audit_code: string; name: string; audit_year: number | null }
interface ExistingFinding { id: string; audit_id: string; finding_code: string; title: string; description: string; status: FindingStatus }

const findSheet = (workbook: ExcelJS.Workbook): { sheet: ExcelJS.Worksheet; headers: Map<number, ColumnSpec>; unknownHeaders: string[] } | null => {
  const byHeader = new Map<string, ColumnSpec>();
  for (const column of COLUMNS) for (const header of [column.header, ...(column.aliases || [])]) byHeader.set(normalizeHeader(header), column);
  // Prefer a sheet named like the export, then any sheet whose first row has the required headers.
  const ordered = [...workbook.worksheets].sort((a, b) => Number(normalizeHeader(b.name).includes('audit')) - Number(normalizeHeader(a.name).includes('audit')));
  for (const sheet of ordered) {
    const headers = new Map<number, ColumnSpec>();
    const unknownHeaders: string[] = [];
    sheet.getRow(1).eachCell((cell, index) => {
      const text = normalizeHeader(cellText(cell.value));
      if (!text) return;
      const column = byHeader.get(text);
      if (column && ![...headers.values()].includes(column)) headers.set(index, column);
      else if (!column) unknownHeaders.push(cellText(cell.value).replace(/\s+/g, ' ').trim());
    });
    const fields = new Set([...headers.values()].map(column => column.field));
    if (fields.has('description') && (fields.has('audit_name') || fields.has('audit_code'))) return { sheet, headers, unknownHeaders };
  }
  return null;
};

const cleanupStages = () => {
  const now = Date.now();
  for (const [token, stage] of stagedImports) if (stage.expiresAt < now) stagedImports.delete(token);
};

export class AuditExcelService {
  static async stageWorkbook(buffer: Buffer): Promise<{ token: string; sheetName: string; unknownHeaders: string[]; groups: AuditImportGroupPreview[] }> {
    const workbook = new ExcelJS.Workbook();
    try {
      await workbook.xlsx.load(buffer as any);
    } catch {
      throw fail('The file could not be read as an Excel workbook (.xlsx).');
    }
    const found = findSheet(workbook);
    if (!found) {
      throw fail('No audit sheet found. The first row needs at least the "Audit Name", "Year" and "Issue Description" columns.');
    }
    const { sheet, headers, unknownHeaders } = found;
    const presentFields = new Set([...headers.values()].map(column => column.field));

    const audits = (await query<ExistingAudit>(`
      SELECT id, audit_code, name,
        COALESCE(audit_year, EXTRACT(YEAR FROM COALESCE(start_date, created_at))::int) AS audit_year
      FROM audits
    `)).rows;
    const findings = (await query<ExistingFinding>('SELECT id, audit_id, finding_code, title, description, status FROM audit_findings')).rows;
    const auditByCode = new Map(audits.map(audit => [audit.audit_code.toLowerCase(), audit]));
    const auditById = new Map(audits.map(audit => [audit.id, audit]));

    const groups = new Map<string, StagedGroup>();
    const seenFindingCodes = new Set<string>();

    sheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;
      const data: Record<string, any> = {};
      const errors: string[] = [];
      const warnings: string[] = [];
      let hasContent = false;

      for (const [index, column] of headers) {
        const raw = row.getCell(index).value;
        const text = cellText(raw).replace(/\r\n/g, '\n').trim();
        if (text) hasContent = true;
        const isNull = NULL_WORDS.has(text.toLowerCase());
        const label = column.header.replace(/\s+/g, ' ');
        switch (column.kind) {
          case 'longtext': data[column.field] = text && !isNull ? text : null; break;
          case 'text': data[column.field] = text && !isNull ? text.replace(/\s+/g, ' ') : null; break;
          case 'link': data[column.field] = cellHyperlink(raw) || (text && !isNull ? text : null); break;
          case 'year': {
            const m = text.match(/^(?:FY\s*)?(\d{4})$/i);
            if (text && !m) errors.push(`${label}: "${text}" is not a four-digit year.`);
            data[column.field] = m ? Number(m[1]) : null;
            break;
          }
          case 'date': {
            const date = raw instanceof Date ? raw.toISOString().slice(0, 10) : parseDateText(text);
            if (text && !isNull && !date) errors.push(`${label}: "${text}" is not a date.`);
            data[column.field] = date;
            break;
          }
          case 'severity': {
            const severity = normalizeSeverity(text);
            if (severity === undefined) errors.push(`${label}: "${text}" is not a risk level (Critical, High, Medium, Low, NA).`);
            data[column.field] = severity ?? null;
            break;
          }
          case 'status':
          case 'detailedStatus': {
            const status = normalizeFindingStatus(text);
            if (status === undefined) {
              errors.push(`${label}: "${text}" is not a status (${column.kind === 'status' ? 'Open, Closed' : Object.values(STATUS_LABELS).join(', ')}).`);
            }
            data[column.field] = status ?? null;
            break;
          }
        }
      }
      if (!hasContent) return;

      // Action party and due date: the separate platform columns win over the template's combined one.
      const combined = parseActionPartyAndDue(data.action_party_due || '');
      data.owner = data.action_party || combined.owner;
      data.due = data.due_date || combined.dueDate;
      data.status = data.detailed_status || data.simple_status;

      // Resolve the audit.
      let audit: ExistingAudit | undefined;
      const auditCode: string | null = data.audit_code;
      if (auditCode) {
        audit = UUID_PATTERN.test(auditCode) ? auditById.get(auditCode.toLowerCase()) : auditByCode.get(auditCode.toLowerCase());
        if (!audit && UUID_PATTERN.test(auditCode)) errors.push(`Audit ID ${auditCode} was not found.`);
      }
      if (!audit && data.audit_name && data.audit_year) {
        audit = audits.find(candidate => normalizeImportKey(candidate.name) === normalizeImportKey(data.audit_name) && candidate.audit_year === data.audit_year);
      }
      if (!audit) {
        if (!data.audit_name) errors.push('Audit Name is required.');
        if (!data.audit_year) errors.push('Year is required.');
      } else if (data.audit_name && normalizeImportKey(data.audit_name) !== normalizeImportKey(audit.name)) {
        warnings.push(`Audit ID ${audit.audit_code} is named "${audit.name}" in the app; the row's Audit Name is ignored.`);
      }

      // Resolve the finding.
      let finding: ExistingFinding | undefined;
      const findingCode: string | null = data.finding_code;
      if (findingCode) {
        if (seenFindingCodes.has(findingCode.toLowerCase())) errors.push(`Finding ID ${findingCode} appears more than once in this sheet.`);
        seenFindingCodes.add(findingCode.toLowerCase());
        const byCode = findings.filter(candidate =>
          (UUID_PATTERN.test(findingCode) ? candidate.id === findingCode.toLowerCase() : candidate.finding_code.toLowerCase() === findingCode.toLowerCase())
          && (!audit || candidate.audit_id === audit.id));
        if (byCode.length === 1) finding = byCode[0];
        else if (byCode.length > 1) errors.push(`Finding ID ${findingCode} matches more than one finding; add the Audit ID.`);
        if (finding && !audit) audit = auditById.get(finding.audit_id);
      }
      if (!finding && audit && data.description) {
        finding = findings.find(candidate => candidate.audit_id === audit!.id && normalizeImportKey(candidate.description) === normalizeImportKey(data.description));
        if (finding) warnings.push(`Matched existing finding ${finding.finding_code} by its issue description.`);
      }

      const isAuditOnly = !data.description && !finding;
      if (!data.description && finding && presentFields.has('description')) errors.push('Issue Description is required.');

      const title = data.title || (data.description ? deriveFindingTitle(data.description) : finding?.title || '');
      if (!isAuditOnly && !errors.length) {
        if (!finding) {
          if (data.severity === null) warnings.push('No Audit Risk Level: saved as unrated.');
          if (!data.status) warnings.push('No status: saved as Open.');
          if (!data.due && (data.status || 'open') !== 'closed') {
            warnings.push(`No due date: set to 31 Dec ${audit?.audit_year || data.audit_year} until it is updated.`);
          }
          if (!data.owner && !data.responsible_bu) warnings.push('No action party or BU: saved as Unassigned.');
        }
        if (data.action_party_due && !data.action_party && !data.due_date && combined.owner && !combined.dueDate && /\d{4}/.test(data.action_party_due)) {
          warnings.push(`The due date in "${data.action_party_due}" could not be read; use a date such as 31 Aug 2025 or August 2025.`);
        }
      }

      const key = audit ? `audit:${audit.id}` : `new:${(auditCode || '').toLowerCase()}|${normalizeImportKey(data.audit_name)}|${data.audit_year ?? ''}`;
      if (!groups.has(key)) {
        const similar = !audit && data.audit_name
          ? audits.filter(candidate => candidate.audit_year === data.audit_year && (
            normalizeImportKey(candidate.name).includes(normalizeImportKey(data.audit_name)) ||
            normalizeImportKey(data.audit_name).includes(normalizeImportKey(candidate.name))))
          : [];
        groups.set(key, {
          key,
          auditId: audit?.id || null,
          auditName: audit?.name || data.audit_name || '',
          auditYear: audit?.audit_year ?? data.audit_year ?? null,
          auditCode: audit?.audit_code || (auditCode && !UUID_PATTERN.test(auditCode) && !auditByCode.has(auditCode.toLowerCase()) ? auditCode : null),
          action: audit ? 'existing' : 'create',
          warnings: similar.map(candidate => `A similar audit exists: ${candidate.audit_code} ${candidate.name}. A new audit will be created; use the same name or its Audit ID to add to it instead.`),
          rows: [],
        });
      }
      groups.get(key)!.rows.push({
        rowNumber,
        code: finding?.finding_code || findingCode || null,
        title,
        action: errors.length ? 'error' : isAuditOnly ? 'audit' : finding ? 'update' : 'create',
        errors,
        warnings,
        data: { ...data, title: data.title || null, derived_title: title },
        findingId: finding?.id || null,
      });
    });

    if (groups.size === 0) throw fail(`The "${sheet.name}" sheet has no rows to import.`);

    cleanupStages();
    const token = crypto.randomUUID();
    const staged = [...groups.values()];
    stagedImports.set(token, { groups: staged, presentFields, expiresAt: Date.now() + STAGE_TTL_MS });
    return {
      token,
      sheetName: sheet.name,
      unknownHeaders,
      groups: staged.map(({ auditId: _auditId, rows, ...group }) => ({
        ...group,
        rows: rows.map(({ data: _data, findingId: _findingId, ...row }) => row),
      })),
    };
  }

  /** Imports the chosen audits' rows without errors, in one transaction: if any row fails, nothing is saved. */
  static async confirmImport(token: string, groupKeys: string[] | undefined, user?: any) {
    cleanupStages();
    const stage = stagedImports.get(token);
    if (!stage) throw fail('The import preview has expired. Upload the workbook again.', 404);
    const selected = stage.groups.filter(group => !groupKeys || groupKeys.includes(group.key));

    const results = await withTransaction(async (client) => {
      const summary: Array<{ key: string; auditCode: string; auditName: string; auditCreated: boolean; created: string[]; updated: string[]; skipped: number }> = [];
      for (const group of selected) {
        const importable = group.rows.filter(row => row.action !== 'error');
        const skipped = group.rows.length - importable.length;
        if (importable.length === 0) {
          summary.push({ key: group.key, auditCode: group.auditCode || '', auditName: group.auditName, auditCreated: false, created: [], updated: [], skipped });
          continue;
        }
        const audit = group.auditId
          ? (await client.query<{ id: string; audit_code: string; audit_year: number }>(
            'SELECT id, audit_code, COALESCE(audit_year, EXTRACT(YEAR FROM COALESCE(start_date, created_at))::int) AS audit_year FROM audits WHERE id = $1',
            [group.auditId])).rows[0]
          : await this.createAudit(client, group, user);
        if (!audit) throw fail(`Audit ${group.auditName} no longer exists.`);

        const result = { key: group.key, auditCode: audit.audit_code, auditName: group.auditName, auditCreated: !group.auditId, created: [] as string[], updated: [] as string[], skipped };
        for (const row of importable) {
          if (row.action === 'audit') continue;
          try {
            if (row.findingId) result.updated.push(await this.updateFinding(client, row, stage.presentFields));
            else result.created.push(await this.createFinding(client, audit, row));
          } catch (error: any) {
            throw fail(`Row ${row.rowNumber}: ${error.message}`);
          }
        }
        summary.push(result);
      }
      return summary;
    });

    stagedImports.delete(token);
    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'AUDIT_EXCEL_IMPORT',
      module: 'governance',
      recordName: 'Audit workbook import',
      newValue: results,
    });
    return { groups: results };
  }

  private static async nextCode(client: PoolClient, sequenceKey: string, format: (n: number) => string, exists: (code: string) => Promise<boolean>): Promise<string> {
    for (;;) {
      const res = await client.query<{ next_value: string }>(`
        INSERT INTO grc_number_sequences (sequence_key, next_value) VALUES ($1, 2)
        ON CONFLICT (sequence_key) DO UPDATE SET next_value = grc_number_sequences.next_value + 1, updated_at = CURRENT_TIMESTAMP
        RETURNING next_value
      `, [sequenceKey]);
      const code = format(Number(res.rows[0].next_value) - 1);
      if (!(await exists(code))) return code;
    }
  }

  private static async createAudit(client: PoolClient, group: StagedGroup, user: any) {
    const year = group.auditYear || new Date().getFullYear();
    const codeTaken = async (code: string) => (await client.query('SELECT 1 FROM audits WHERE lower(audit_code) = lower($1)', [code])).rowCount! > 0;
    const code = group.auditCode && !(await codeTaken(group.auditCode))
      ? group.auditCode
      : await this.nextCode(client, `audit:${year}`, n => `AUD-${year}-${String(n).padStart(3, '0')}`, codeTaken);
    const res = await client.query<{ id: string; audit_code: string; audit_year: number }>(`
      INSERT INTO audits (audit_code, name, audit_type, status, progress, audit_year, created_by)
      VALUES ($1, $2, 'internal', 'completed', 0, $3, $4)
      RETURNING id, audit_code, audit_year
    `, [code, group.auditName, year, user?.userId || null]);
    return res.rows[0];
  }

  private static async createFinding(client: PoolClient, audit: { id: string; audit_code: string; audit_year: number }, row: StagedRow): Promise<string> {
    const d = row.data;
    const codeTaken = async (code: string) => (await client.query('SELECT 1 FROM audit_findings WHERE audit_id = $1 AND lower(finding_code) = lower($2)', [audit.id, code])).rowCount! > 0;
    const code = d.finding_code && !UUID_PATTERN.test(d.finding_code) && !(await codeTaken(d.finding_code))
      ? d.finding_code
      : await this.nextCode(client, `finding:${audit.id}`, n => `${audit.audit_code}-FND-${String(n).padStart(3, '0')}`, codeTaken);
    const status: FindingStatus = d.status || 'open';
    await client.query(`
      INSERT INTO audit_findings (
        audit_id, finding_code, title, description, severity, recommendation, remediation_plan, responsible_owner,
        responsible_bu, due_date, status, actions_done, governance_remarks, document_reference, closure_date
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
    `, [
      audit.id, code, d.derived_title.slice(0, 255), d.description, d.severity, d.recommendation || '', d.remediation_plan,
      d.owner || d.responsible_bu || 'Unassigned', d.responsible_bu, d.due || `${audit.audit_year}-12-31`, status,
      d.actions_done, d.governance_remarks, d.document_reference, status === 'closed' ? new Date().toISOString().slice(0, 10) : null,
    ]);
    return code;
  }

  /**
   * Columns present in the sheet overwrite the finding; a blank cell clears optional text, while
   * required values (title, description, owner, due date, risk level) keep their current value.
   * An "Open" in the template's Open/Close column keeps a more specific open status.
   */
  private static async updateFinding(client: PoolClient, row: StagedRow, present: Set<string>): Promise<string> {
    const d = row.data;
    const current = (await client.query<ExistingFinding & { closure_date: string | null }>(
      'SELECT id, finding_code, title, status, closure_date FROM audit_findings WHERE id = $1', [row.findingId])).rows[0];
    if (!current) throw new Error(`Finding ${row.code} no longer exists.`);

    let status: FindingStatus = current.status;
    if (d.detailed_status) status = d.detailed_status;
    else if (d.simple_status === 'closed') status = 'closed';
    else if (d.simple_status === 'open' && current.status === 'closed') status = 'open';

    const title = d.title || (isBareNumberTitle(current.title) && d.description ? d.derived_title : null);
    const set: Record<string, unknown> = {
      title: title ? title.slice(0, 255) : undefined,
      description: d.description || undefined,
      severity: d.severity || undefined,
      responsible_owner: d.owner || undefined,
      due_date: d.due || undefined,
      status,
      closure_date: status === 'closed' ? (current.closure_date || new Date().toISOString().slice(0, 10)) : null,
    };
    const optional: Array<[string, string]> = [
      ['responsible_bu', 'responsible_bu'], ['actions_done', 'actions_done'], ['remediation_plan', 'remediation_plan'],
      ['document_reference', 'document_reference'], ['governance_remarks', 'governance_remarks'],
    ];
    for (const [field, column] of optional) if (present.has(field)) set[column] = d[field];
    if (present.has('recommendation')) set.recommendation = d.recommendation || '';

    const entries = Object.entries(set).filter(([, value]) => value !== undefined);
    await client.query(
      `UPDATE audit_findings SET ${entries.map(([column], i) => `${column} = $${i + 1}`).join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = $${entries.length + 1}`,
      [...entries.map(([, value]) => value), row.findingId],
    );
    return current.finding_code;
  }

  // ---------------------------------------------------------------------------
  // Export
  // ---------------------------------------------------------------------------
  static async exportWorkbook(options: { empty?: boolean } = {}): Promise<Buffer> {
    const rows = options.empty ? [] : (await query<any>(`
      SELECT a.audit_code, a.name AS audit_name,
        COALESCE(a.audit_year, EXTRACT(YEAR FROM COALESCE(a.start_date, a.created_at))::int) AS audit_year,
        f.finding_code, f.title, f.description, f.severity, f.status, f.recommendation, f.actions_done,
        f.remediation_plan, f.responsible_owner, f.responsible_bu, f.due_date, f.governance_remarks, f.document_reference
      FROM audits a
      LEFT JOIN audit_findings f ON f.audit_id = a.id
      ORDER BY audit_year DESC, a.name, a.audit_code, f.finding_code
    `)).rows;

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'GRC Platform';
    workbook.created = new Date();
    const sheet = workbook.addWorksheet(SHEET_NAME, { views: [{ state: 'frozen', ySplit: 1 }] });
    sheet.columns = COLUMNS.map(column => ({ header: column.header, key: column.field, width: column.width }));
    const header = sheet.getRow(1);
    header.height = 32;
    header.eachCell((cell, index) => {
      const column = COLUMNS[index - 1];
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: column.extra ? 'FF64748B' : 'FF1E3A8A' } };
      if (column.extra) cell.note = 'Added by the GRC platform so records keep their IDs and exact values when the workbook is imported back. Optional.';
    });

    const dateLabel = (value: unknown) => {
      if (!value) return null;
      const iso = String(value instanceof Date ? value.toISOString() : value).slice(0, 10);
      const [y, m, d] = iso.split('-').map(Number);
      return `${d} ${MONTHS[m - 1].charAt(0).toUpperCase()}${MONTHS[m - 1].slice(1)} ${y}`;
    };
    for (const row of rows) {
      const due = row.due_date ? new Date(`${String(row.due_date instanceof Date ? row.due_date.toISOString() : row.due_date).slice(0, 10)}T00:00:00Z`) : null;
      const added = sheet.addRow({
        audit_name: row.audit_name,
        audit_year: row.audit_year,
        description: row.description,
        severity: row.severity ? SEVERITY_LABELS[row.severity as FindingSeverity] : null,
        responsible_bu: row.responsible_bu,
        simple_status: row.status ? (row.status === 'closed' ? 'Closed' : 'Open') : null,
        actions_done: row.actions_done,
        remediation_plan: row.remediation_plan,
        action_party_due: row.finding_code ? [row.responsible_owner, dateLabel(row.due_date)].filter(Boolean).join(', ') : null,
        document_reference: row.document_reference && /^https?:\/\//i.test(row.document_reference)
          ? { text: row.document_reference, hyperlink: row.document_reference }
          : row.document_reference,
        governance_remarks: row.governance_remarks,
        finding_code: row.finding_code,
        audit_code: row.audit_code,
        title: row.title,
        action_party: row.responsible_owner,
        due_date: due,
        detailed_status: row.status ? STATUS_LABELS[row.status as FindingStatus] : null,
        recommendation: row.recommendation || null,
      });
      added.alignment = { vertical: 'top', wrapText: true };
    }
    COLUMNS.forEach((column, index) => { if (column.kind === 'date') sheet.getColumn(index + 1).numFmt = 'dd-mmm-yyyy'; });

    // Drop-down lists for the data rows plus room for new ones (the limit is fixed first because
    // getCell() creates rows).
    const lastRow = sheet.rowCount + 200;
    COLUMNS.forEach((column, index) => {
      const list = column.kind === 'severity' ? Object.values(SEVERITY_LABELS)
        : column.kind === 'status' ? ['Open', 'Closed']
          : column.kind === 'detailedStatus' ? Object.values(STATUS_LABELS) : null;
      if (!list) return;
      const letter = sheet.getColumn(index + 1).letter;
      for (let rowNumber = 2; rowNumber <= lastRow; rowNumber++) {
        sheet.getCell(`${letter}${rowNumber}`).dataValidation = { type: 'list', allowBlank: true, formulae: [`"${list.join(',')}"`] };
      }
    });

    this.addInstructionsSheet(workbook);
    return Buffer.from(await workbook.xlsx.writeBuffer());
  }

  static async templateWorkbook(): Promise<Buffer> {
    return this.exportWorkbook({ empty: true });
  }

  private static addInstructionsSheet(workbook: ExcelJS.Workbook) {
    const sheet = workbook.addWorksheet('Instructions');
    sheet.getColumn(1).width = 34;
    sheet.getColumn(2).width = 100;
    sheet.addRow(['Audit workbook (reference only: this sheet is not imported)']).font = { bold: true };
    sheet.addRow(['One row per audit issue. Rows with the same Audit Name and Year belong to one audit.']);
    sheet.addRow([]);
    sheet.addRow(['Column', 'How it is imported']).font = { bold: true };
    const notes: Array<[string, string]> = [
      ['Audit Name, Year', 'Required for a new audit. Rows are added to an existing audit with the same name and year, or to the audit in Audit ID.'],
      ['Issue Description', 'Required. The first line, without its numbering, becomes the finding title unless Finding Title is filled in. A row with an Audit Name and Year but no issue only creates the audit.'],
      ['Audit Risk Level', `${Object.values(SEVERITY_LABELS).join(', ')}. Blank is saved as unrated.`],
      ['Current Status (Open/Close)', 'Open or Closed. Open keeps a more specific status (Remediation In Progress, Pending Verification) already set in the app.'],
      ['Action party, Due Date for Planned Actions', 'Name, then the date: "People B, 31 Aug 2025" or "People B, August 2025" (end of that month). A finding with no due date gets 31 Dec of the audit year.'],
      ['Grey columns', 'Added by the GRC platform and optional. Finding ID and Audit ID match rows to existing records, so an exported workbook can be edited and imported back without duplicates. Action Party, Due Date and Detailed Status take priority over the combined and Open/Close columns.'],
      ['Matching', 'A row updates an existing finding when its Finding ID matches, or when its audit already has a finding with the same issue description. Otherwise a new finding is created.'],
    ];
    for (const note of notes) sheet.addRow(note).alignment = { vertical: 'top', wrapText: true };
  }
}
