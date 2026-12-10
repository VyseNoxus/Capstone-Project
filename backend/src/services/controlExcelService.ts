import ExcelJS from 'exceljs';
import crypto from 'crypto';
import { PoolClient } from 'pg';
import { query, withTransaction } from '../db';
import { logAuditTrail } from '../middleware/audit';
import { normalizeImportKey, parseDateText } from './auditExcelService';

/**
 * Import and export of the control library as the "Existing Controls" sheet of the organisation's
 * risk workbook (docs/templates/Risk Template.xlsx): one row per existing measure, with the columns
 * "No" and "Existing Measures".
 *
 * Works like the audit and risk workbooks: columns are matched by header text, the template's two
 * columns come first and the platform's columns (Control ID, name, status, owner, mappings, ...) are
 * appended after them so an export can be edited and imported back without duplicates. The upload
 * is staged and previewed; the confirmed rows are saved in one transaction.
 *
 * Matching: Control ID if given; else an active control whose description is the same measure text
 * (whitespace and case ignored); otherwise a new control. "No" is only the row number in the sheet.
 */

type Kind = 'text' | 'longtext' | 'number' | 'date' | 'status' | 'type' | 'mappings';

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
  { field: 'no', header: 'No', aliases: ['no.', 's/n', 'sn', '#', 'number', 'item'], kind: 'number', width: 6 },
  {
    field: 'description',
    header: 'Existing Measures',
    aliases: ['existing measure', 'existing controls', 'existing control', 'control description', 'description', 'measure', 'measures'],
    kind: 'longtext',
    width: 100,
  },
  // Platform columns
  { field: 'control_code', header: 'Control ID', aliases: ['control code', 'control no', 'control number'], kind: 'text', extra: true, width: 12 },
  { field: 'control_name', header: 'Control Name', aliases: ['control title', 'name', 'title'], kind: 'text', extra: true, width: 40 },
  { field: 'control_category', header: 'Category', aliases: ['control category', 'domain'], kind: 'text', extra: true, width: 22 },
  { field: 'control_type', header: 'Control Type', aliases: ['type'], kind: 'type', extra: true, width: 14 },
  { field: 'implementation_status', header: 'Implementation Status', aliases: ['status', 'implementation'], kind: 'status', extra: true, width: 22 },
  { field: 'control_owner', header: 'Control Owner', aliases: ['owner', 'control owner email'], kind: 'text', extra: true, width: 22 },
  { field: 'test_frequency', header: 'Test Frequency', aliases: ['testing frequency', 'frequency'], kind: 'text', extra: true, width: 14 },
  { field: 'next_test_date', header: 'Next Test Date', aliases: ['next test', 'next review date'], kind: 'date', extra: true, width: 14 },
  { field: 'control_objective', header: 'Control Objective', aliases: ['objective'], kind: 'longtext', extra: true, width: 40 },
  {
    field: 'mappings',
    header: 'Mapped Clauses',
    aliases: ['framework mappings', 'framework clauses', 'clauses', 'mapped requirements'],
    kind: 'mappings',
    extra: true,
    width: 36,
  },
];

const STATUS_LABELS: Record<string, string> = {
  implemented: 'Implemented',
  partially_implemented: 'Partially Implemented',
  not_implemented: 'Not Implemented',
  not_applicable: 'Not Applicable',
};
const CONTROL_TYPES = ['preventive', 'detective', 'corrective', 'directive', 'deterrent', 'compensating', 'recovery'];
const SHEET_NAME = 'Existing Controls';
const NULL_WORDS = new Set(['nil', 'n/a', 'n.a.', '-', '--', 'none', 'null', 'tbc']);
const STAGE_TTL_MS = 30 * 60 * 1000;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ControlImportRowPreview {
  rowNumber: number;
  no: string | null;
  code: string | null;
  title: string;
  /** duplicate: the same measure as an earlier row, which is imported once. */
  action: 'create' | 'update' | 'duplicate' | 'error';
  duplicateOf?: number;
  errors: string[];
  warnings: string[];
}

interface StagedRow extends ControlImportRowPreview {
  data: Record<string, any>;
  controlId: string | null;
  ownerId: string | null | undefined;
  requirementIds: string[];
}

interface Stage {
  rows: StagedRow[];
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

export const normalizeImplementationStatus = (text: string): string | null | undefined => {
  const value = text.trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  if (!value) return null;
  if (['implemented', 'in place', 'yes', 'effective', 'existing', 'done'].includes(value)) return 'implemented';
  if (['partially implemented', 'partial', 'partially', 'in progress', 'partly implemented'].includes(value)) return 'partially_implemented';
  if (['not implemented', 'no', 'not in place', 'planned', 'missing'].includes(value)) return 'not_implemented';
  if (['not applicable', 'na', 'n/a', 'n.a.'].includes(value)) return 'not_applicable';
  return undefined;
};

/** Control name for a row without one: the measure's first sentence, without "a)" / "1." numbering. */
export const deriveControlName = (description: string): string => {
  const firstLine = description.split('\n').map(line => line.trim()).find(Boolean) || 'Imported control';
  const text = firstLine.replace(/^\(?(\d+|[a-z])[.)]\s+/i, '').trim() || firstLine;
  // First sentence: a full stop followed by a space and a capital, so "v2.1" does not split, and not
  // after abbreviations such as "e.g. Session timeout".
  const sentence = text.split(/(?<=(?<!\b(?:[eE]\.g|[iI]\.e|etc|vs|incl|approx|[nN]o))[.!?])\s+(?=[A-Z(])/)[0] || text;
  if (sentence.length <= 150) return sentence;
  const cut = sentence.slice(0, 147);
  return `${(cut.lastIndexOf(' ') > 100 ? cut.slice(0, cut.lastIndexOf(' ')) : cut).replace(/[\s,;:(]+$/, '')}...`;
};

/** "CCOP-2026 5.1.1; ISO-IEC-27001-2022 A.5.15" -> [{ framework, clause }]. */
export const parseMappingList = (text: string): Array<{ framework: string; clause: string; raw: string }> =>
  text.split(/[;\n]+/).map(part => part.trim()).filter(Boolean).map(raw => {
    const m = raw.match(/^(\S+)\s+(.+)$/);
    return m ? { framework: m[1], clause: m[2].trim(), raw } : { framework: '', clause: raw, raw };
  });

const findSheet = (workbook: ExcelJS.Workbook): { sheet: ExcelJS.Worksheet; headers: Map<number, ColumnSpec>; unknownHeaders: string[] } | null => {
  const byHeader = new Map<string, ColumnSpec>();
  for (const column of COLUMNS) for (const header of [column.header, ...(column.aliases || [])]) byHeader.set(normalizeHeader(header), column);
  // Prefer a sheet named like the template's, then any sheet whose first row has the measure column.
  // Sheets of the risk workbook also have an "Existing Measures" column (per risk), so only a sheet
  // named for controls, or one without risk columns, is taken.
  const isControlSheet = (sheet: ExcelJS.Worksheet) => /control/.test(normalizeHeader(sheet.name));
  const ordered = [...workbook.worksheets].sort((a, b) => Number(isControlSheet(b)) - Number(isControlSheet(a)));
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
    const looksLikeRisks = unknownHeaders.some(header => /risk/i.test(header));
    if (fields.has('description') && (isControlSheet(sheet) || !looksLikeRisks)) return { sheet, headers, unknownHeaders };
  }
  return null;
};

const cleanupStages = () => {
  const now = Date.now();
  for (const [token, stage] of stagedImports) if (stage.expiresAt < now) stagedImports.delete(token);
};

interface ExistingControl { id: string; control_code: string; control_name: string; description: string | null; is_active: boolean }
interface UserRow { id: string; full_name: string; email: string }
interface RequirementRow { id: string; framework_code: string; framework_name: string; clause_number: string }

export class ControlExcelService {
  static async stageWorkbook(buffer: Buffer): Promise<{ token: string; sheetName: string; unknownHeaders: string[]; rows: ControlImportRowPreview[] }> {
    const workbook = new ExcelJS.Workbook();
    try {
      await workbook.xlsx.load(buffer as any);
    } catch {
      throw fail('The file could not be read as an Excel workbook (.xlsx).');
    }
    const found = findSheet(workbook);
    if (!found) {
      throw fail('No controls sheet found. Add an "Existing Controls" sheet whose first row has the "No" and "Existing Measures" columns.');
    }
    const { sheet, headers, unknownHeaders } = found;
    const presentFields = new Set([...headers.values()].map(column => column.field));

    const controls = (await query<ExistingControl>('SELECT id, control_code, control_name, description, is_active FROM controls')).rows;
    const users = (await query<UserRow>('SELECT id, full_name, email FROM users')).rows;
    const requirements = (await query<RequirementRow>(`
      SELECT fr.id, f.code AS framework_code, f.name AS framework_name, fr.clause_number
      FROM framework_requirements fr JOIN frameworks f ON f.id = fr.framework_id
      WHERE fr.requirement_type IS DISTINCT FROM 'superseded'
    `)).rows;
    const controlByCode = new Map(controls.map(control => [control.control_code.toLowerCase(), control]));
    const controlById = new Map(controls.map(control => [control.id, control]));
    const activeByText = new Map<string, ExistingControl>();
    for (const control of controls) {
      if (control.is_active && control.description) activeByText.set(normalizeImportKey(control.description), control);
    }

    const rows: StagedRow[] = [];
    const seenCodes = new Set<string>();
    const seenText = new Map<string, number>();

    sheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;
      const data: Record<string, any> = {};
      const errors: string[] = [];
      const warnings: string[] = [];
      let hasContent = false;

      for (const [index, column] of headers) {
        const raw = row.getCell(index).value;
        const text = cellText(raw).replace(/\r\n/g, '\n').trim();
        if (text && column.field !== 'no') hasContent = true;
        const isNull = NULL_WORDS.has(text.toLowerCase());
        switch (column.kind) {
          case 'longtext': data[column.field] = text && !isNull ? text : null; break;
          case 'text': data[column.field] = text && !isNull ? text.replace(/\s+/g, ' ') : null; break;
          case 'number': data[column.field] = text || null; break;
          case 'mappings': data[column.field] = text && !isNull ? parseMappingList(text) : []; break;
          case 'date': {
            const date = raw instanceof Date ? raw.toISOString().slice(0, 10) : parseDateText(text);
            if (text && !isNull && !date) errors.push(`${column.header}: "${text}" is not a date.`);
            data[column.field] = date;
            break;
          }
          case 'status': {
            const status = normalizeImplementationStatus(text);
            if (status === undefined) errors.push(`${column.header}: "${text}" is not a status (${Object.values(STATUS_LABELS).join(', ')}).`);
            data[column.field] = status ?? null;
            break;
          }
          case 'type': {
            const value = text.toLowerCase().replace(/\s+control$/, '').trim();
            if (text && !isNull && !CONTROL_TYPES.includes(value)) warnings.push(`Control Type "${text}" is not one of ${CONTROL_TYPES.join(', ')}; saved as written.`);
            data[column.field] = text && !isNull ? (CONTROL_TYPES.includes(value) ? value : text) : null;
            break;
          }
        }
      }
      if (!hasContent) return;

      // Resolve the control.
      let control: ExistingControl | undefined;
      const code: string | null = data.control_code;
      if (code) {
        if (seenCodes.has(code.toLowerCase())) errors.push(`Control ID ${code} appears more than once in this sheet.`);
        seenCodes.add(code.toLowerCase());
        control = UUID_PATTERN.test(code) ? controlById.get(code.toLowerCase()) : controlByCode.get(code.toLowerCase());
        if (!control && UUID_PATTERN.test(code)) errors.push(`Control ID ${code} was not found.`);
        if (control && !control.is_active) warnings.push(`${control.control_code} is retired; importing it makes it active again.`);
      }
      const textKey = data.description ? normalizeImportKey(data.description) : '';
      if (!control && textKey) {
        control = activeByText.get(textKey);
        if (control) warnings.push(`Matched existing control ${control.control_code} by its measure text.`);
      }
      // The same measure on several rows (one per risk it mitigates) is one control: imported once.
      let duplicateOf: number | undefined;
      if (textKey) {
        const firstRow = seenText.get(textKey);
        if (firstRow && !code) duplicateOf = firstRow;
        else if (!firstRow) seenText.set(textKey, rowNumber);
      }

      if (!data.description && !control) errors.push('Existing Measures is required.');
      if (!data.description && control && presentFields.has('description')) errors.push('Existing Measures is required.');

      // Owner: a user's full name or email.
      let ownerId: string | null | undefined;
      if (data.control_owner) {
        const key = data.control_owner.toLowerCase();
        const matches = users.filter(person => person.email.toLowerCase() === key || person.full_name.toLowerCase() === key);
        if (matches.length === 1) ownerId = matches[0].id;
        else {
          warnings.push(`Control Owner "${data.control_owner}" is not a single user of the platform (use the name or email); ${control ? 'the owner is left unchanged' : 'saved without an owner'}.`);
        }
      } else if (presentFields.has('control_owner')) {
        ownerId = null;
      }

      // Framework mappings: added, never removed.
      const requirementIds: string[] = [];
      for (const mapping of data.mappings || []) {
        const frameworkKey = mapping.framework.toLowerCase();
        const candidates = requirements.filter(requirement =>
          requirement.clause_number.toLowerCase() === mapping.clause.toLowerCase()
          && (!frameworkKey || requirement.framework_code.toLowerCase() === frameworkKey || requirement.framework_name.toLowerCase() === frameworkKey));
        if (candidates.length === 1) requirementIds.push(candidates[0].id);
        else if (candidates.length > 1) warnings.push(`Mapped clause "${mapping.raw}" matches more than one framework; write it as "<framework code> <clause>". Not mapped.`);
        else warnings.push(`Mapped clause "${mapping.raw}" was not found; write it as "<framework code> <clause>", e.g. "CCOP-2026 5.1.1". Not mapped.`);
      }

      // The preview explains the defaults (name from the first sentence, new controls Implemented)
      // once, rather than as a warning on every row of the template.
      const title = data.control_name || (data.description ? deriveControlName(data.description) : control?.control_name || '');

      rows.push({
        rowNumber,
        no: data.no ? String(data.no) : null,
        code: control?.control_code || code || null,
        title,
        action: errors.length ? 'error' : duplicateOf ? 'duplicate' : control ? 'update' : 'create',
        duplicateOf,
        errors,
        warnings,
        data: { ...data, derived_name: title },
        controlId: control?.id || null,
        ownerId,
        requirementIds,
      });
    });

    if (rows.length === 0) throw fail(`The "${sheet.name}" sheet has no controls to import.`);

    cleanupStages();
    const token = crypto.randomUUID();
    stagedImports.set(token, { rows, presentFields, expiresAt: Date.now() + STAGE_TTL_MS });
    return {
      token,
      sheetName: sheet.name,
      unknownHeaders,
      rows: rows.map(({ data: _data, controlId: _controlId, ownerId: _ownerId, requirementIds: _requirementIds, ...row }) => row),
    };
  }

  /** Imports every row without errors in one transaction: if any row fails, nothing is saved. */
  static async confirmImport(token: string, user?: any) {
    cleanupStages();
    const stage = stagedImports.get(token);
    if (!stage) throw fail('The import preview has expired. Upload the workbook again.', 404);
    const importable = stage.rows.filter(row => row.action === 'create' || row.action === 'update');
    if (!importable.length) throw fail('No rows can be imported: fix the errors and upload the workbook again.');

    const result = await withTransaction(async (client) => {
      const summary = { created: [] as string[], updated: [] as string[], mappingsAdded: 0, skipped: stage.rows.filter(row => row.action === 'error').length,
        duplicates: stage.rows.filter(row => row.action === 'duplicate').length };
      for (const row of importable) {
        try {
          const { code, id, previous, next } = row.controlId
            ? await this.updateControl(client, row, stage.presentFields, user)
            : await this.createControl(client, row, user);
          (row.controlId ? summary.updated : summary.created).push(code);
          for (const requirementId of row.requirementIds) {
            const added = await client.query(`
              INSERT INTO control_requirement_links (control_id, framework_requirement_id, mapping_status, mapping_source, created_by)
              VALUES ($1, $2, 'approved', 'imported', $3) ON CONFLICT (control_id, framework_requirement_id) DO NOTHING
            `, [id, requirementId, user?.userId || null]);
            summary.mappingsAdded += added.rowCount || 0;
          }
          await client.query(`
            INSERT INTO audit_logs (user_id, user_name, user_role, action, module, record_id, record_name, previous_value, new_value)
            VALUES ($1, $2, $3, $4, 'controls', $5, $6, $7, $8)
          `, [user?.userId || null, user?.fullName || 'System', user?.role || 'system', row.controlId ? 'UPDATE_CONTROL' : 'CREATE_CONTROL',
            id, code, previous ? JSON.stringify(previous) : null, JSON.stringify({ ...next, source: 'excel_import' })]);
        } catch (error: any) {
          throw fail(`Row ${row.rowNumber}: ${error.message}`);
        }
      }
      return summary;
    });

    stagedImports.delete(token);
    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'CONTROL_EXCEL_IMPORT',
      module: 'controls',
      recordName: 'Control library workbook import',
      newValue: result,
    });
    return result;
  }

  private static async nextControlCode(client: PoolClient): Promise<string> {
    for (;;) {
      const res = await client.query<{ next_value: string }>(`
        INSERT INTO grc_number_sequences (sequence_key, next_value) VALUES ('control', 2)
        ON CONFLICT (sequence_key) DO UPDATE SET next_value = grc_number_sequences.next_value + 1, updated_at = CURRENT_TIMESTAMP
        RETURNING next_value
      `);
      const code = `CTL-${String(Number(res.rows[0].next_value) - 1).padStart(3, '0')}`;
      const taken = await client.query('SELECT 1 FROM controls WHERE lower(control_code) = lower($1)', [code]);
      if (!taken.rowCount) return code;
    }
  }

  private static async createControl(client: PoolClient, row: StagedRow, user: any) {
    const d = row.data;
    const codeTaken = d.control_code && !UUID_PATTERN.test(d.control_code)
      ? (await client.query('SELECT 1 FROM controls WHERE lower(control_code) = lower($1)', [d.control_code])).rowCount! > 0
      : true;
    const code = !codeTaken ? String(d.control_code).slice(0, 50) : await this.nextControlCode(client);
    const res = await client.query(`
      INSERT INTO controls (control_code, control_name, description, control_objective, control_category, control_type,
        implementation_status, control_owner_id, test_frequency, next_test_date, created_by, updated_by)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $11) RETURNING *
    `, [code, d.derived_name.slice(0, 255), d.description, d.control_objective, d.control_category?.slice(0, 150) || null,
      d.control_type?.slice(0, 50) || null, d.implementation_status || 'implemented', row.ownerId || null,
      d.test_frequency?.slice(0, 50) || null, d.next_test_date, user?.userId || null]);
    return { code, id: res.rows[0].id as string, previous: null, next: res.rows[0] };
  }

  /**
   * Columns present in the sheet overwrite the control; a blank cell clears optional values, while
   * the name, measure text and status keep their current value.
   */
  private static async updateControl(client: PoolClient, row: StagedRow, present: Set<string>, user: any) {
    const d = row.data;
    const current = (await client.query('SELECT * FROM controls WHERE id = $1', [row.controlId])).rows[0];
    if (!current) throw new Error(`Control ${row.code} no longer exists.`);
    const set: Record<string, unknown> = {
      control_name: d.control_name ? d.control_name.slice(0, 255) : undefined,
      description: d.description || undefined,
      implementation_status: d.implementation_status || undefined,
      is_active: true,
    };
    const optional: Array<[string, string, number?]> = [
      ['control_category', 'control_category', 150], ['control_type', 'control_type', 50], ['test_frequency', 'test_frequency', 50],
      ['next_test_date', 'next_test_date'], ['control_objective', 'control_objective'],
    ];
    for (const [field, column, max] of optional) {
      if (present.has(field)) set[column] = d[field] && max ? String(d[field]).slice(0, max) : d[field];
    }
    if (row.ownerId !== undefined) set.control_owner_id = row.ownerId;

    const entries = Object.entries(set).filter(([, value]) => value !== undefined);
    const res = await client.query(
      `UPDATE controls SET ${entries.map(([column], i) => `${column} = $${i + 1}`).join(', ')}, updated_by = $${entries.length + 1},
        updated_at = CURRENT_TIMESTAMP WHERE id = $${entries.length + 2} RETURNING *`,
      [...entries.map(([, value]) => value), user?.userId || null, row.controlId],
    );
    return { code: current.control_code as string, id: current.id as string, previous: current, next: res.rows[0] };
  }

  // ---------------------------------------------------------------------------
  // Export
  // ---------------------------------------------------------------------------
  static async exportWorkbook(options: { empty?: boolean } = {}): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'GRC Platform';
    workbook.created = new Date();
    await this.addControlsSheet(workbook, options);
    this.addInstructionsSheet(workbook);
    return Buffer.from(await workbook.xlsx.writeBuffer());
  }

  static async templateWorkbook(): Promise<Buffer> {
    return this.exportWorkbook({ empty: true });
  }

  /** The "Existing Controls" sheet in the template's layout; also added to the risk workbook export. */
  static async addControlsSheet(workbook: ExcelJS.Workbook, options: { empty?: boolean } = {}) {
    const rows = options.empty ? [] : (await query<any>(`
      SELECT c.control_code, c.control_name, c.description, c.control_objective, c.control_category, c.control_type,
        c.implementation_status, c.test_frequency, c.next_test_date, COALESCE(u.email, u.full_name) AS owner,
        COALESCE(string_agg(f.code || ' ' || fr.clause_number, '; ' ORDER BY f.code, fr.sort_order, fr.clause_number)
          FILTER (WHERE fr.id IS NOT NULL), '') AS mappings
      FROM controls c
      LEFT JOIN users u ON u.id = c.control_owner_id
      LEFT JOIN control_requirement_links crl ON crl.control_id = c.id AND crl.mapping_status = 'approved'
      LEFT JOIN framework_requirements fr ON fr.id = crl.framework_requirement_id
      LEFT JOIN frameworks f ON f.id = fr.framework_id
      WHERE c.is_active = TRUE
      GROUP BY c.id, u.email, u.full_name
      ORDER BY c.control_code
    `)).rows;

    const sheet = workbook.addWorksheet(SHEET_NAME, { views: [{ state: 'frozen', ySplit: 1 }] });
    sheet.columns = COLUMNS.map(column => ({ header: column.header, key: column.field, width: column.width }));
    const header = sheet.getRow(1);
    header.height = 30;
    header.eachCell((cell, index) => {
      const column = COLUMNS[index - 1];
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: column.extra ? 'FF64748B' : 'FF1E3A8A' } };
      if (column.extra) cell.note = 'Added by the GRC platform so controls keep their IDs and exact values when the workbook is imported back. Optional.';
    });

    rows.forEach((row, index) => {
      const added = sheet.addRow({
        no: index + 1,
        description: row.description || row.control_name,
        control_code: row.control_code,
        control_name: row.control_name,
        control_category: row.control_category,
        control_type: row.control_type ? row.control_type.charAt(0).toUpperCase() + row.control_type.slice(1) : null,
        implementation_status: STATUS_LABELS[row.implementation_status] || row.implementation_status,
        control_owner: row.owner,
        test_frequency: row.test_frequency,
        next_test_date: row.next_test_date ? new Date(`${String(row.next_test_date instanceof Date ? row.next_test_date.toISOString() : row.next_test_date).slice(0, 10)}T00:00:00Z`) : null,
        control_objective: row.control_objective,
        mappings: row.mappings || null,
      });
      added.alignment = { vertical: 'top', wrapText: true };
      added.getCell(1).alignment = { vertical: 'top', horizontal: 'center' };
    });
    COLUMNS.forEach((column, index) => { if (column.kind === 'date') sheet.getColumn(index + 1).numFmt = 'dd-mmm-yyyy'; });

    // Drop-down lists for the data rows plus room for new ones (the limit is fixed first because
    // getCell() creates rows).
    const lastRow = sheet.rowCount + 200;
    COLUMNS.forEach((column, index) => {
      const list = column.kind === 'status' ? Object.values(STATUS_LABELS)
        : column.kind === 'type' ? CONTROL_TYPES.map(type => type.charAt(0).toUpperCase() + type.slice(1)) : null;
      if (!list) return;
      const letter = sheet.getColumn(index + 1).letter;
      for (let rowNumber = 2; rowNumber <= lastRow; rowNumber++) {
        sheet.getCell(`${letter}${rowNumber}`).dataValidation = { type: 'list', allowBlank: true, formulae: [`"${list.join(',')}"`] };
      }
    });
    return sheet;
  }

  private static addInstructionsSheet(workbook: ExcelJS.Workbook) {
    const sheet = workbook.addWorksheet('Instructions');
    sheet.getColumn(1).width = 30;
    sheet.getColumn(2).width = 100;
    sheet.addRow(['Control library workbook (reference only: this sheet is not imported)']).font = { bold: true };
    sheet.addRow(['One row per existing control (measure). The "Existing Controls" sheet of the risk workbook can be imported as it is.']);
    sheet.addRow([]);
    sheet.addRow(['Column', 'How it is imported']).font = { bold: true };
    const notes: Array<[string, string]> = [
      ['No', 'Row number only; it is not stored. The export numbers the rows again.'],
      ['Existing Measures', 'Required. Saved as the control description. Without a Control Name, the first sentence (without "a)" or "1." numbering) becomes the name.'],
      ['Grey columns', 'Added by the GRC platform and optional. Control ID matches rows to existing controls, so an exported workbook can be edited and imported back without duplicates.'],
      ['Implementation Status', `${Object.values(STATUS_LABELS).join(', ')}. A new control without a status is saved as Implemented, since an existing measure is already in place.`],
      ['Control Owner', 'The name or email of a platform user. An unknown owner is reported and left blank.'],
      ['Mapped Clauses', 'Framework code and clause, separated by ";" e.g. "CCOP-2026 5.1.1; ISO-IEC-27001-2022 A.5.15". Mappings are added, never removed: remove a mapping in the app.'],
      ['Matching', 'A row updates an existing control when its Control ID matches, or when a control has exactly the same measure text. Otherwise a new control (CTL-###) is created.'],
    ];
    for (const note of notes) sheet.addRow(note).alignment = { vertical: 'top', wrapText: true };
  }
}
