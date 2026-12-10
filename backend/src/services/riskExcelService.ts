import ExcelJS from 'exceljs';
import crypto from 'crypto';
import { PoolClient } from 'pg';
import { query, withTransaction } from '../db';
import { logAuditTrail } from '../middleware/audit';
import { RISK_RATINGS, RiskRating, RiskScoringFactor, RiskScoringMatrix } from '../types';
import { scoreFactors, ScoringDefinitions } from '../utils/riskMatrixEngine';
import { RiskProgrammeService } from './riskProgrammeService';
import { RiskScoringService } from './riskScoringService';
import { RiskService } from './riskService';
import { ControlExcelService } from './controlExcelService';

/**
 * Import and export of the organisation's risk workbook (docs/templates/Risk Template.xlsx):
 * Enterprise Risk Register, Risk Assessment, Risk Items and Risk Exceptions sheets.
 *
 * Columns are matched by header text, so their order may change. Overall scores and ratings in
 * the file are never imported: they are recalculated from the factor ratings with the active
 * scoring matrix (the template's own formulas point at a separate SharePoint workbook). Rows are
 * matched to existing records by their ID; rows without an ID, or with an unknown one, are created.
 */

export type RiskSheetKey = 'assessments' | 'register' | 'items' | 'exceptions';

type Kind = 'text' | 'longtext' | 'date' | 'int' | 'count' | 'rating' | 'response' | 'itemStatus' | 'assessmentStatus';

interface ColumnSpec {
  field: string;
  header: string;
  aliases?: string[];
  kind: Kind;
  /** Calculated on export, ignored on import (except for a comparison warning). */
  derived?: boolean;
  /** Not in the organisation's template; added after its columns so the round trip keeps links. */
  extra?: boolean;
  width?: number;
}

export interface ImportRowPreview {
  rowNumber: number;
  code: string | null;
  title: string;
  action: 'create' | 'update' | 'error';
  errors: string[];
  warnings: string[];
}

export interface ImportSheetPreview {
  key: RiskSheetKey;
  sheetName: string;
  found: boolean;
  rows: ImportRowPreview[];
  unknownHeaders: string[];
}

interface StagedRow extends ImportRowPreview {
  data: Record<string, any>;
}

interface StagedSheet extends Omit<ImportSheetPreview, 'rows'> {
  rows: StagedRow[];
}

const stagedImports = new Map<string, { sheets: StagedSheet[]; expiresAt: number }>();
const STAGE_TTL_MS = 30 * 60 * 1000;

const SHEET_NAMES: Record<RiskSheetKey, { name: string; aliases: string[] }> = {
  register: { name: 'Enterprise Risk Register', aliases: ['risk register', 'enterprise risk register'] },
  assessments: { name: 'Risk Assessment', aliases: ['risk assessments', 'risk assessment'] },
  items: { name: 'Risk Items', aliases: ['risk item', 'risk items'] },
  exceptions: { name: 'Risk Exceptions', aliases: ['risk exception', 'risk exceptions', 'risk deviations'] },
};

/** Imported in this order so items and exceptions can link to assessments and register risks in the same file. */
const IMPORT_ORDER: RiskSheetKey[] = ['assessments', 'register', 'items', 'exceptions'];
const EXPORT_ORDER: RiskSheetKey[] = ['register', 'assessments', 'items', 'exceptions'];

const NULL_WORDS = new Set(['nil', 'na', 'n/a', 'n.a.', '-', '--', 'none', 'null', 'tbc', 'not applicable']);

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
    if ('text' in value) return String((value as ExcelJS.CellHyperlinkValue).text ?? '');
    if ('error' in value) return '';
  }
  return String(value);
};

const cellDate = (value: ExcelJS.CellValue): Date | null => {
  if (value instanceof Date) return value;
  if (value && typeof value === 'object' && 'result' in value && (value as any).result instanceof Date) return (value as any).result;
  return null;
};

/** Factor column header, e.g. "Current Likelihood Discoverability". */
const factorHeader = (side: 'inherent' | 'current', factor: RiskScoringFactor) =>
  `${side === 'inherent' ? 'Inherent' : 'Current'} ${factor.category === 'likelihood' ? 'Likelihood' : 'Impact'}\n${factor.name}`;

/** Column layouts, in the template's order. Factor columns come from the active matrix. */
const sheetColumns = (key: RiskSheetKey, definitions: ScoringDefinitions & { factors: RiskScoringFactor[] }): ColumnSpec[] => {
  const ordered = (category: 'likelihood' | 'impact') => definitions.factors
    .filter(f => f.category === category)
    .sort((a, b) => a.sort_order - b.sort_order);
  const scoring = (side: 'inherent' | 'current'): ColumnSpec[] => {
    const label = side === 'inherent' ? 'Inherent' : 'Current';
    return [
      ...ordered('likelihood').map(f => ({ field: `${side}.${f.factor_key}`, header: factorHeader(side, f), kind: 'int' as Kind, width: 15 })),
      { field: `${side}_likelihood`, header: `${label} Likelihood\nOverall Score`, kind: 'int', derived: true, width: 14 },
      { field: `${side}_likelihood_label`, header: `${label} Likelihood\nRating`, kind: 'text', derived: true, width: 15 },
      ...ordered('impact').map(f => ({ field: `${side}.${f.factor_key}`, header: factorHeader(side, f), kind: 'int' as Kind, width: 15 })),
      { field: `${side}_impact`, header: `${label} Impact\nOverall Score`, kind: 'int', derived: true, width: 14 },
      { field: `${side}_impact_label`, header: `${label} Impact\nRating`, kind: 'text', derived: true, width: 15 },
    ];
  };

  if (key === 'register') {
    return [
      { field: 'code', header: 'Risk Id', aliases: ['risk id', 'risk code'], kind: 'text', width: 15 },
      { field: 'description', header: 'Risk Scenario (Updates in 2026)', aliases: ['risk scenario', 'scenario', 'risk scenario (updates in 2026)'], kind: 'longtext', width: 60 },
      { field: 'category', header: 'Category', aliases: ['risk category'], kind: 'text', width: 24 },
      { field: 'identification_source', header: 'Identification Source', kind: 'text', width: 20 },
      { field: 'risk_date', header: 'Identification Date', kind: 'date', width: 16 },
      { field: 'existing_measures', header: 'Existing Measures', kind: 'longtext', width: 60 },
      ...scoring('current'),
      { field: 'current_rating', header: 'Current Risk', kind: 'rating', derived: true, width: 14 },
      { field: 'treatment_plan', header: 'Risk Treatment Plan', kind: 'longtext', width: 40 },
      { field: 'residual_rating', header: 'Residual Risk', kind: 'rating', width: 14 },
      { field: 'risk_response', header: 'Risk Response', kind: 'response', width: 14 },
      { field: 'risk_owner', header: 'Risk Owner', aliases: ['owner'], kind: 'text', width: 28 },
      { field: 'progress_status', header: 'Progress Status', kind: 'text', width: 20 },
      { field: 'remediation_date', header: 'Remediation Date', kind: 'date', width: 16 },
      { field: 'reevaluation_date', header: 'Risk Treatment Re-evaluation Date', aliases: ['re-evaluation date', 'reevaluation date'], kind: 'date', width: 18 },
      { field: 'additional_details', header: 'Additional details', aliases: ['additional details'], kind: 'longtext', width: 30 },
      { field: 'title', header: 'Risk Title', aliases: ['title', 'risk name'], kind: 'text', extra: true, width: 40 },
      { field: 'system_name', header: 'System / Asset', aliases: ['system/asset', 'system', 'asset'], kind: 'text', extra: true, width: 22 },
      { field: 'gar_number', header: 'GAR Number', aliases: ['gar no', 'gar #', 'gar'], kind: 'text', extra: true, width: 18 },
    ];
  }

  if (key === 'assessments') {
    return [
      { field: 'code', header: 'Assessment ID', aliases: ['assessment id', 'assessment code'], kind: 'text', width: 15 },
      { field: 'title', header: 'Assessment Name', aliases: ['assessment name', 'assessment title', 'name'], kind: 'text', width: 30 },
      { field: 'system_name', header: 'System / Asset', aliases: ['system/asset', 'system', 'asset'], kind: 'text', width: 24 },
      { field: 'business_owner', header: 'Business Owner', kind: 'text', width: 20 },
      { field: 'assessment_type', header: 'Assessment Type', aliases: ['type'], kind: 'text', width: 30 },
      { field: 'start_date', header: 'Assessment Date', aliases: ['date', 'start date'], kind: 'date', width: 16 },
      { field: 'lead_assessor', header: 'Assessor', aliases: ['lead assessor'], kind: 'text', width: 24 },
      { field: 'overall_rating', header: 'Overall Risk Rating', aliases: ['overall rating'], kind: 'rating', width: 16 },
      { field: 'scenario_count', header: 'No of Scenarios', aliases: ['no. of scenarios', 'number of scenarios'], kind: 'count', width: 12 },
      { field: 'issue_count', header: 'No. of Issues Raised', aliases: ['no of issues raised', 'number of issues raised'], kind: 'count', width: 12 },
      { field: 'exception_count', header: 'No of Exceptions', aliases: ['no. of exceptions', 'number of exceptions'], kind: 'count', width: 12 },
      { field: 'linked_issues', header: 'Linked Issues', kind: 'longtext', width: 30 },
      { field: 'status', header: 'Status', kind: 'assessmentStatus', width: 14 },
      { field: 'next_review_date', header: 'Next Review Date', kind: 'date', width: 16 },
    ];
  }

  const isItems = key === 'items';
  return [
    {
      field: 'title',
      header: isItems ? 'Risk Issue Title' : 'Risk Exception Title',
      aliases: isItems ? ['risk issue title', 'risk item title', 'title'] : ['risk exception title', 'exception title', 'title'],
      kind: 'text',
      width: 32,
    },
    { field: 'code', header: 'Risk Id', aliases: ['risk id', isItems ? 'item id' : 'exception id'], kind: 'text', width: 14 },
    { field: 'description', header: 'Risk Scenario', aliases: ['scenario'], kind: 'longtext', width: 60 },
    { field: 'category', header: 'Risk Category', aliases: ['category'], kind: 'text', width: 16 },
    { field: 'owner', header: 'Risk Owner', aliases: ['owner'], kind: 'text', width: 22 },
    { field: 'identified_date', header: 'Identification Date', kind: 'date', width: 16 },
    ...scoring('inherent'),
    { field: 'inherent_rating', header: 'Inherent Risk', kind: 'rating', derived: true, width: 14 },
    { field: 'existing_measures', header: 'Existing Measures', kind: 'longtext', width: 60 },
    ...scoring('current'),
    { field: 'current_rating', header: 'Current Risk', kind: 'rating', derived: true, width: 14 },
    { field: 'risk_treatment', header: 'Risk Treatment', kind: 'text', derived: true, width: 12 },
    { field: 'risk_treatment_helper', header: 'Risk Treatment Helper ', aliases: ['risk treatment helper'], kind: 'text', derived: true, width: 12 },
    { field: 'treatment_plan', header: 'Risk Treatment Plan', kind: 'longtext', width: 40 },
    { field: 'residual_rating', header: 'Residual Risk', kind: 'rating', width: 14 },
    { field: 'risk_response', header: 'Risk Response', kind: 'response', width: 14 },
    { field: 'progress_status', header: 'Progress Status', kind: 'text', width: 18 },
    { field: 'status', header: 'Risk Status ', aliases: ['risk status', 'status'], kind: 'itemStatus', width: 12 },
    { field: 'remediation_date', header: 'Remediation Date', kind: 'date', width: 16 },
    { field: 'reevaluation_date', header: 'Risk Treatment Re-evaluation Date', aliases: ['re-evaluation date', 'reevaluation date'], kind: 'date', width: 18 },
    { field: 'remarks', header: 'Remarks', kind: 'longtext', width: 30 },
    { field: 'record_year', header: 'Year', kind: 'int', width: 8 },
    { field: 'gar_number', header: 'GAR Number', aliases: ['gar no', 'gar #', 'gar'], kind: 'text', width: 18 },
    {
      field: 'last_reviewed_email_date',
      header: 'Last Reviewed (The day email was sent to the BUs/PICs)',
      aliases: ['last reviewed'],
      kind: 'date',
      width: 20,
    },
    { field: 'last_review_date', header: 'Last Review Date', kind: 'date', width: 16 },
    { field: 'follow_up_actions', header: 'Follow Up Actions ', aliases: ['follow up actions', 'follow-up actions'], kind: 'longtext', width: 20 },
    { field: 'person_in_charge', header: 'Person-In-Charge', aliases: ['person in charge', 'pic'], kind: 'text', width: 20 },
    { field: 'cg_remarks', header: 'C&G Remarks', aliases: ['c&g remarks', 'cg remarks'], kind: 'longtext', width: 40 },
    { field: 'bu_remarks', header: 'BUs Remarks', aliases: ['bu remarks', 'bus remarks'], kind: 'longtext', width: 40 },
    { field: 'system_name', header: 'System / Asset', aliases: ['system/asset', 'system', 'asset'], kind: 'text', extra: true, width: 22 },
    { field: 'assessment_code', header: 'Assessment ID', aliases: ['assessment code', 'linked assessment'], kind: 'text', extra: true, width: 15 },
    ...(isItems
      ? [{ field: 'register_code', header: 'Register Risk ID', aliases: ['register risk', 'linked register risk'], kind: 'text' as Kind, extra: true, width: 15 }]
      : []),
  ];
};

const fail = (message: string, statusCode = 400) => Object.assign(new Error(message), { statusCode });

// ---------------------------------------------------------------------------
// Value parsing
// ---------------------------------------------------------------------------
const ratingFromText = (text: string, labels: Partial<Record<RiskRating, string>>): RiskRating | null => {
  const key = text.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if ((RISK_RATINGS as readonly string[]).includes(key)) return key as RiskRating;
  for (const rating of RISK_RATINGS) {
    if (labels[rating] && labels[rating]!.trim().toLowerCase() === text.trim().toLowerCase()) return rating;
  }
  if (key === 'very_high') return 'critical';
  return null;
};

const parseDate = (raw: ExcelJS.CellValue, text: string): { value: string | null; error?: string } => {
  const date = cellDate(raw);
  if (date) return { value: date.toISOString().slice(0, 10) };
  if (!text || NULL_WORDS.has(text.toLowerCase())) return { value: null };
  const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) return { value: `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}` };
  const dmy = text.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/); // dd/mm/yyyy, as used in Singapore
  if (dmy) return { value: `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}` };
  const compact = text.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (compact) return { value: `${compact[1]}-${compact[2]}-${compact[3]}` };
  const parsed = new Date(text);
  if (!Number.isNaN(parsed.getTime()) && /[a-z]/i.test(text)) {
    return { value: `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')}` };
  }
  return { value: null, error: `"${text}" is not a date` };
};

interface ParsedValue { value: any; error?: string; warning?: string }

const parseValue = (
  column: ColumnSpec,
  raw: ExcelJS.CellValue,
  labels: Partial<Record<RiskRating, string>>
): ParsedValue => {
  const text = cellText(raw).replace(/\r\n/g, '\n').trim();
  const isNullWord = NULL_WORDS.has(text.toLowerCase());
  switch (column.kind) {
    case 'longtext':
      return { value: text && !isNullWord ? text : null };
    case 'text':
      return { value: text && !isNullWord ? text.replace(/\s+/g, ' ') : null };
    case 'date':
      return parseDate(raw, text);
    case 'int':
    case 'count': {
      if (!text || isNullWord) return { value: null };
      const number = Number(text);
      if (!Number.isInteger(number) || number < 0) return { value: null, error: `"${text}" is not a whole number` };
      if (column.field.includes('.') && (number < 1 || number > 5)) return { value: null, error: `"${text}" must be from 1 to 5` };
      return { value: number };
    }
    case 'rating': {
      if (!text || isNullWord) return { value: null };
      const rating = ratingFromText(text, labels);
      return rating ? { value: rating } : { value: null, error: `"${text}" is not a rating (${RISK_RATINGS.map(r => labels[r] || r).join(', ')})` };
    }
    case 'response': {
      if (!text || isNullWord) return { value: null };
      const response = text.toLowerCase();
      return ['accept', 'mitigate', 'avoid', 'transfer'].includes(response)
        ? { value: response }
        : { value: null, error: `"${text}" is not a risk response (Accept, Mitigate, Avoid, Transfer)` };
    }
    case 'itemStatus': {
      if (!text) return { value: null };
      const status = text.toLowerCase();
      if (['open', 'opened', 'active', 'ongoing'].includes(status)) return { value: 'open' };
      if (['closed', 'close', 'completed', 'complete', 'resolved', 'retired'].includes(status)) return { value: 'closed' };
      if (['in progress', 'in_progress'].includes(status)) return { value: 'in_progress' };
      return { value: null, error: `"${text}" is not a risk status (Open, Closed)` };
    }
    case 'assessmentStatus': {
      if (!text) return { value: null };
      const status = text.toLowerCase().replace(/[\s-]+/g, '_');
      const map: Record<string, string> = {
        complete: 'completed', completed: 'completed', closed: 'completed', done: 'completed',
        planned: 'planned', not_started: 'planned',
        in_progress: 'in_progress', ongoing: 'in_progress', open: 'in_progress',
        under_review: 'under_review', review: 'under_review',
        cancelled: 'cancelled', canceled: 'cancelled',
      };
      return map[status] ? { value: map[status] } : { value: null, error: `"${text}" is not an assessment status (Planned, In Progress, Under Review, Complete, Cancelled)` };
    }
  }
  return { value: text || null };
};

/** First line of the scenario, without a leading "Summary:", as an editable title. */
export const deriveTitle = (scenario: string | null | undefined): string => {
  const firstLine = String(scenario || '')
    .split('\n')
    .map(line => line.trim())
    .find(Boolean) || 'Imported risk';
  const text = firstLine.replace(/^summary\s*:\s*/i, '');
  const sentence = text.split(/(?<=[.!?])\s+/)[0] || text;
  return sentence.length > 120 ? `${sentence.slice(0, 117).trimEnd()}...` : sentence;
};

// ---------------------------------------------------------------------------
// Staging
// ---------------------------------------------------------------------------
const findSheet = (workbook: ExcelJS.Workbook, key: RiskSheetKey) => {
  const { name, aliases } = SHEET_NAMES[key];
  const wanted = [name, ...aliases].map(normalizeHeader);
  return workbook.worksheets.find(sheet => wanted.includes(normalizeHeader(sheet.name)));
};

const cleanupStages = () => {
  const now = Date.now();
  for (const [token, stage] of stagedImports) if (stage.expiresAt < now) stagedImports.delete(token);
};

const lookupCodes = async (sql: string): Promise<Set<string>> =>
  new Set((await query<{ code: string }>(sql)).rows.map(row => row.code.toLowerCase()));

export class RiskExcelService {
  static async stageWorkbook(buffer: Buffer): Promise<{ token: string; sheets: ImportSheetPreview[] }> {
    const workbook = new ExcelJS.Workbook();
    try {
      await workbook.xlsx.load(buffer as any);
    } catch {
      throw fail('The file could not be read as an Excel workbook (.xlsx).');
    }
    const definitions = await RiskScoringService.loadDefinitions();
    const labels = definitions.matrix?.rating_labels || {};

    const existing: Record<RiskSheetKey, Set<string>> = {
      register: await lookupCodes('SELECT risk_code AS code FROM risks'),
      assessments: await lookupCodes('SELECT assessment_code AS code FROM risk_assessment_exercises'),
      items: await lookupCodes('SELECT item_code AS code FROM risk_items'),
      exceptions: await lookupCodes('SELECT deviation_code AS code FROM risk_deviations'),
    };

    const sheets: StagedSheet[] = [];
    for (const key of IMPORT_ORDER) {
      const sheet = findSheet(workbook, key);
      const staged: StagedSheet = { key, sheetName: sheet?.name || SHEET_NAMES[key].name, found: Boolean(sheet), rows: [], unknownHeaders: [] };
      sheets.push(staged);
      if (!sheet) continue;

      const columns = sheetColumns(key, definitions);
      const byHeader = new Map<string, ColumnSpec>();
      for (const column of columns) {
        for (const header of [column.header, ...(column.aliases || [])]) byHeader.set(normalizeHeader(header), column);
      }
      const headerColumns = new Map<number, ColumnSpec>();
      sheet.getRow(1).eachCell((cell, index) => {
        const header = normalizeHeader(cellText(cell.value));
        if (!header) return;
        const column = byHeader.get(header);
        if (column) {
          if (![...headerColumns.values()].includes(column)) headerColumns.set(index, column);
        } else {
          staged.unknownHeaders.push(cellText(cell.value).replace(/\s+/g, ' ').trim());
        }
      });

      const seenCodes = new Set<string>();
      sheet.eachRow((row, rowNumber) => {
        if (rowNumber === 1) return;
        const data: Record<string, any> = { inherent_factors: {}, current_factors: {} };
        const fileValues: Record<string, any> = {};
        const errors: string[] = [];
        const warnings: string[] = [];
        let hasContent = false;

        for (const [index, column] of headerColumns) {
          const raw = row.getCell(index).value;
          if (cellText(raw).trim()) hasContent = true;
          const parsed = parseValue(column, raw, labels);
          if (parsed.error) errors.push(`${column.header.replace(/\s+/g, ' ').trim()}: ${parsed.error}`);
          if (column.derived) {
            fileValues[column.field] = parsed.value;
            continue;
          }
          if (column.field.includes('.')) {
            const [side, factor] = column.field.split('.');
            if (parsed.value !== null && parsed.value !== undefined) data[`${side}_factors`][factor] = parsed.value;
          } else {
            data[column.field] = parsed.value;
          }
        }
        if (!hasContent) return;

        const code = data.code ? String(data.code).trim() : null;
        if (code) {
          if (seenCodes.has(code.toLowerCase())) errors.push(`ID ${code} appears more than once in this sheet.`);
          seenCodes.add(code.toLowerCase());
        }
        let title = data.title || '';
        if (key === 'register' && !title && data.description) {
          title = deriveTitle(data.description);
          data.title = title;
          warnings.push('No Risk Title column: the title was taken from the scenario and can be edited in the app.');
        }

        // Required fields
        if (key === 'assessments') {
          if (!data.title) errors.push('Assessment Name is required.');
          if (!data.lead_assessor) errors.push('Assessor is required.');
        } else {
          if (!title) errors.push(key === 'register' ? 'Risk Scenario is required.' : `${key === 'items' ? 'Risk Issue Title' : 'Risk Exception Title'} is required.`);
          const owner = key === 'register' ? data.risk_owner : data.owner;
          if (!owner && key !== 'exceptions') errors.push('Risk Owner is required.');
        }
        if (key === 'register' && Object.keys(data.current_factors).length === 0) {
          errors.push('Current likelihood and impact factor ratings are required for a register risk.');
        }

        // Compare the file's own ratings with the app's calculation.
        for (const side of ['inherent', 'current'] as const) {
          if (key === 'assessments' || (key === 'register' && side === 'inherent')) continue;
          const factors = data[`${side}_factors`];
          if (Object.keys(factors).length === 0) continue;
          const missing = definitions.factors.filter(f => factors[f.factor_key] === undefined);
          if (missing.length > 0) warnings.push(`${side === 'inherent' ? 'Inherent' : 'Current'} scoring has no rating for ${missing.map(f => f.name).join(', ')}.`);
          const calculated = scoreFactors(factors, definitions);
          const stated = fileValues[`${side}_rating`];
          if (calculated && stated && stated !== calculated.rating) {
            const label = (rating: RiskRating) => labels[rating] || rating;
            warnings.push(`The file's ${side} risk is ${label(stated)}; the app calculates ${label(calculated.rating)} (L${calculated.likelihood} x I${calculated.impact} = ${calculated.score}).`);
          }
        }

        staged.rows.push({
          rowNumber,
          code,
          title: key === 'assessments' ? (data.title || '') : title,
          action: errors.length > 0 ? 'error' : (code && existing[key].has(code.toLowerCase()) ? 'update' : 'create'),
          errors,
          warnings,
          data,
        });
      });
    }

    if (sheets.every(sheet => !sheet.found)) {
      throw fail(`No risk sheets found. Expected sheets named ${EXPORT_ORDER.map(key => `"${SHEET_NAMES[key].name}"`).join(', ')}.`);
    }

    cleanupStages();
    const token = crypto.randomUUID();
    stagedImports.set(token, { sheets, expiresAt: Date.now() + STAGE_TTL_MS });
    return {
      token,
      sheets: sheets.map(({ rows, ...sheet }) => ({ ...sheet, rows: rows.map(({ data: _data, ...row }) => row) })),
    };
  }

  /**
   * Imports every row without errors from the chosen sheets, in one transaction: if any row fails,
   * nothing is saved.
   */
  static async confirmImport(token: string, sheetKeys: RiskSheetKey[] | undefined, user?: any) {
    cleanupStages();
    const stage = stagedImports.get(token);
    if (!stage) throw fail('The import preview has expired. Upload the workbook again.', 404);
    const selected = stage.sheets.filter(sheet => sheet.found && (!sheetKeys || sheetKeys.includes(sheet.key)));

    const results = await withTransaction(async (client) => {
      const summary: Record<string, { created: string[]; updated: string[]; skipped: number }> = {};
      for (const sheet of selected) {
        const result = { created: [] as string[], updated: [] as string[], skipped: 0 };
        summary[sheet.key] = result;
        for (const row of sheet.rows) {
          if (row.action === 'error') { result.skipped++; continue; }
          try {
            const outcome = await this.importRow(client, sheet.key, row.data, user);
            result[outcome.action === 'create' ? 'created' : 'updated'].push(outcome.code);
          } catch (error: any) {
            throw fail(`${sheet.sheetName}, row ${row.rowNumber}: ${error.message}`);
          }
        }
      }
      return summary;
    });

    stagedImports.delete(token);
    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'RISK_EXCEL_IMPORT',
      module: 'risk',
      recordName: 'Risk workbook import',
      newValue: results,
    });
    return { sheets: results };
  }

  private static async findId(client: PoolClient, sql: string, code: string | null | undefined): Promise<string | null> {
    if (!code) return null;
    const res = await client.query<{ id: string }>(sql, [code]);
    return res.rows[0]?.id || null;
  }

  private static async importRow(client: PoolClient, key: RiskSheetKey, data: Record<string, any>, user: any): Promise<{ action: 'create' | 'update'; code: string }> {
    const options = { client, keepCode: true, skipAudit: true };

    if (key === 'assessments') {
      const payload: Record<string, any> = { ...data, assessment_code: data.code };
      const id = await this.findId(client, 'SELECT id FROM risk_assessment_exercises WHERE lower(assessment_code) = lower($1)', data.code);
      if (id) {
        const updated = await RiskProgrammeService.updateAssessment(id, payload, user, options);
        return { action: 'update', code: updated.assessment_code };
      }
      const created = await RiskProgrammeService.createAssessment({ ...payload, status: payload.status || 'completed' }, user, options);
      return { action: 'create', code: created.assessment_code };
    }

    if (key === 'register') return this.importRegisterRow(client, data, user);

    const assessmentId = await this.findId(client, 'SELECT id FROM risk_assessment_exercises WHERE lower(assessment_code) = lower($1)', data.assessment_code);
    if (data.assessment_code && !assessmentId) throw new Error(`Assessment ID ${data.assessment_code} was not found.`);
    const linked = data.assessment_code ? { assessment_id: assessmentId } : {};

    if (key === 'items') {
      const riskId = await this.findId(client, 'SELECT id FROM risks WHERE lower(risk_code) = lower($1)', data.register_code);
      if (data.register_code && !riskId) throw new Error(`Register Risk ID ${data.register_code} was not found.`);
      const payload: Record<string, any> = {
        ...data,
        ...linked,
        ...(data.register_code ? { risk_id: riskId } : {}),
        item_code: data.code,
        action_plan: data.treatment_plan,
      };
      delete payload.treatment_plan;
      const id = await this.findId(client, 'SELECT id FROM risk_items WHERE lower(item_code) = lower($1)', data.code);
      if (id) {
        const updated = await RiskProgrammeService.updateItem(id, payload, user, { ...options, requireClosureNotes: false });
        return { action: 'update', code: updated.item_code };
      }
      const created = await RiskProgrammeService.createItem({ ...payload, status: payload.status || 'open' }, user, { ...options, requireClosureNotes: false });
      return { action: 'create', code: created.item_code };
    }

    // Risk Exceptions: Open / Closed maps onto the exception lifecycle; imported exceptions are
    // recorded as approved.
    const payload: Record<string, any> = {
      ...data,
      ...linked,
      deviation_code: data.code,
      risk_owner: data.owner,
      identification_date: data.identified_date,
      compensating_measures: data.existing_measures,
    };
    delete payload.owner;
    delete payload.identified_date;
    delete payload.existing_measures;
    const id = await this.findId(client, 'SELECT id FROM risk_deviations WHERE lower(deviation_code) = lower($1)', data.code);
    if (id) {
      const current = (await client.query('SELECT status FROM risk_deviations WHERE id = $1', [id])).rows[0];
      if (payload.status === 'closed') payload.status = 'closed';
      else if (payload.status) payload.status = current.status === 'closed' ? 'active' : current.status;
      const updated = await RiskService.updateDeviation(id, payload, user, options);
      return { action: 'update', code: updated.deviation_code };
    }
    const created = await RiskService.createDeviation({
      ...payload,
      approval_status: 'approved',
      review_status: 'reviewed',
      status: payload.status === 'closed' ? 'closed' : 'active',
    }, user, options);
    return { action: 'create', code: created.deviation_code };
  }

  /** Register risks span three tables (risks, risk_assessments, risk_treatments). */
  private static async importRegisterRow(client: PoolClient, data: Record<string, any>, user: any): Promise<{ action: 'create' | 'update'; code: string }> {
    const id = await this.findId(client, 'SELECT id FROM risks WHERE lower(risk_code) = lower($1)', data.code);
    const treatment = {
      treatment_plan: data.treatment_plan,
      residual_rating: data.residual_rating,
      risk_response: data.risk_response,
      remediation_date: data.remediation_date,
      progress_status: data.progress_status,
    };

    if (!id) {
      const created = await RiskService.createRisk({
        risk_code: data.code,
        risk_name: data.title,
        system_name: data.system_name,
        gar_number: data.gar_number,
        risk_owner: data.risk_owner,
        category: data.category,
        risk_date: data.risk_date,
        description: data.description,
        identification_source: data.identification_source,
        reevaluation_date: data.reevaluation_date,
        additional_details: data.additional_details,
        assessment: { current_factors: data.current_factors, existing_measures: data.existing_measures },
        treatment: { ...treatment, treatment_strategy: data.risk_response || undefined },
      }, user, { client, keepCode: true, skipAudit: true });
      return { action: 'create', code: created.risk_code };
    }

    const definitions = await RiskScoringService.loadDefinitions(client);
    const current = RiskScoringService.score(data.current_factors, definitions);
    if (!current) throw new Error('Current likelihood and impact factor ratings are required.');
    const res = await client.query<{ risk_code: string }>(`
      UPDATE risks SET
        risk_name = COALESCE($1, risk_name), description = COALESCE($2, description), category = COALESCE($3, category),
        identification_source = $4, risk_date = COALESCE($5, risk_date), risk_owner = COALESCE($6, risk_owner),
        reevaluation_date = $7, additional_details = $8,
        system_name = COALESCE($9, system_name), gar_number = COALESCE($10, gar_number),
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $11
      RETURNING risk_code
    `, [data.title, data.description, data.category, data.identification_source, data.risk_date, data.risk_owner,
      data.reevaluation_date, data.additional_details, data.system_name, data.gar_number, id]);

    await client.query(`
      INSERT INTO risk_assessments (risk_id, matrix_id, existing_measures, current_factors, current_likelihood, current_impact,
        current_score, current_rating, assessor_id, assessor_name, assessment_date)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, CURRENT_DATE)
      ON CONFLICT (risk_id) DO UPDATE SET
        matrix_id = EXCLUDED.matrix_id, existing_measures = EXCLUDED.existing_measures,
        current_factors = EXCLUDED.current_factors, current_likelihood = EXCLUDED.current_likelihood,
        current_impact = EXCLUDED.current_impact, current_score = EXCLUDED.current_score,
        current_rating = EXCLUDED.current_rating, assessor_id = EXCLUDED.assessor_id,
        assessor_name = EXCLUDED.assessor_name, assessment_date = CURRENT_DATE, updated_at = CURRENT_TIMESTAMP
    `, [id, definitions.matrix?.id || null, data.existing_measures, JSON.stringify(data.current_factors),
      current.likelihood, current.impact, current.score, current.rating, user?.userId || null, user?.fullName || 'Import']);

    await client.query(`
      INSERT INTO risk_treatments (risk_id, treatment_plan, residual_rating, risk_response, remediation_date, progress_status, treatment_strategy)
      VALUES ($1, $2, $3, $4, $5, $6, COALESCE($4, 'mitigate'))
      ON CONFLICT (risk_id) DO UPDATE SET
        treatment_plan = EXCLUDED.treatment_plan, residual_rating = EXCLUDED.residual_rating,
        risk_response = EXCLUDED.risk_response, remediation_date = EXCLUDED.remediation_date,
        progress_status = EXCLUDED.progress_status,
        treatment_strategy = COALESCE($4, risk_treatments.treatment_strategy),
        updated_at = CURRENT_TIMESTAMP
    `, [id, treatment.treatment_plan, treatment.residual_rating, treatment.risk_response, treatment.remediation_date, treatment.progress_status]);

    return { action: 'update', code: res.rows[0].risk_code };
  }

  // ---------------------------------------------------------------------------
  // Export
  // ---------------------------------------------------------------------------
  /** The four sheets in the template's layout, a Scoring Matrix reference sheet and the Existing Controls sheet. */
  static async exportWorkbook(options: { empty?: boolean } = {}): Promise<Buffer> {
    const definitions = await RiskScoringService.loadDefinitions();
    const matrix = definitions.matrix;
    const labels = matrix?.rating_labels || {};
    const ratingLabel = (rating: unknown) => (rating ? (labels[rating as RiskRating] || String(rating)) : null);
    const levelLabel = (levels: RiskScoringMatrix['likelihood_levels'] | undefined, value: unknown) =>
      value === null || value === undefined ? null : (levels?.find(level => level.level === Number(value))?.label || null);
    const responseLabel = (value: unknown) => (value ? String(value).charAt(0).toUpperCase() + String(value).slice(1) : null);
    const num = (value: unknown) => (value === null || value === undefined ? null : Number(value));
    const date = (value: unknown) => (value ? new Date(`${String(value instanceof Date ? value.toISOString() : value).slice(0, 10)}T00:00:00Z`) : null);

    const scoringValues = (side: 'inherent' | 'current', row: any) => {
      const values: Record<string, unknown> = {};
      for (const [factor, rating] of Object.entries(row[`${side}_factors`] || {})) values[`${side}.${factor}`] = rating;
      values[`${side}_likelihood`] = num(row[`${side}_likelihood`]);
      values[`${side}_likelihood_label`] = levelLabel(matrix?.likelihood_levels, row[`${side}_likelihood`]);
      values[`${side}_impact`] = num(row[`${side}_impact`]);
      values[`${side}_impact_label`] = levelLabel(matrix?.impact_levels, row[`${side}_impact`]);
      values[`${side}_rating`] = ratingLabel(row[`${side}_rating`]);
      return values;
    };

    const rowsFor = async (key: RiskSheetKey): Promise<Record<string, unknown>[]> => {
      if (options.empty) return [];
      if (key === 'register') {
        const rows = (await query(`
          SELECT r.*, ra.existing_measures, ra.current_factors, ra.current_likelihood, ra.current_impact, ra.current_rating,
            rt.treatment_plan, rt.residual_rating, rt.risk_response, rt.progress_status, rt.remediation_date
          FROM risks r
          LEFT JOIN risk_assessments ra ON ra.risk_id = r.id
          LEFT JOIN risk_treatments rt ON rt.risk_id = r.id
          ORDER BY r.risk_code
        `)).rows;
        return rows.map(row => ({
          code: row.risk_code, description: row.description, category: row.category,
          identification_source: row.identification_source, risk_date: date(row.risk_date),
          existing_measures: row.existing_measures, ...scoringValues('current', row),
          treatment_plan: row.treatment_plan, residual_rating: ratingLabel(row.residual_rating),
          risk_response: responseLabel(row.risk_response), risk_owner: row.risk_owner,
          progress_status: row.progress_status, remediation_date: date(row.remediation_date),
          reevaluation_date: date(row.reevaluation_date), additional_details: row.additional_details,
          title: row.risk_name, system_name: row.system_name || null, gar_number: row.gar_number || null,
        }));
      }
      if (key === 'assessments') {
        const rows = await RiskProgrammeService.listAssessments();
        return rows.map(row => ({
          code: row.assessment_code, title: row.title, system_name: row.system_name, business_owner: row.business_owner,
          assessment_type: row.assessment_type, start_date: date(row.start_date), lead_assessor: row.lead_assessor,
          overall_rating: ratingLabel(row.overall_rating),
          scenario_count: row.scenario_count,
          issue_count: row.issue_count ?? (row.item_count || null),
          exception_count: row.exception_count ?? (row.linked_exception_count || null),
          linked_issues: row.linked_issues,
          status: row.status === 'completed' ? 'Complete' : row.status.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()),
          next_review_date: date(row.next_review_date),
        }));
      }

      const isItems = key === 'items';
      const rows = isItems
        ? (await query(`
            SELECT i.*, e.assessment_code, r.risk_code AS register_code
            FROM risk_items i
            LEFT JOIN risk_assessment_exercises e ON e.id = i.assessment_id
            LEFT JOIN risks r ON r.id = i.risk_id
            ORDER BY i.item_code
          `)).rows
        : (await query(`
            SELECT d.*, e.assessment_code
            FROM risk_deviations d
            LEFT JOIN risk_assessment_exercises e ON e.id = d.assessment_id
            ORDER BY d.deviation_code
          `)).rows;
      const plan = (row: any) => (isItems ? row.action_plan : row.treatment_plan);
      const hasPlan = (row: any) => Boolean(plan(row) && !NULL_WORDS.has(String(plan(row)).trim().toLowerCase()));
      const titlesWithPlan = new Set(rows.filter(hasPlan).map(row => String(row.title || '').toLowerCase()));
      return rows.map(row => ({
        title: row.title,
        code: isItems ? row.item_code : row.deviation_code,
        description: row.description,
        category: row.category,
        owner: isItems ? row.owner : row.risk_owner,
        identified_date: date(isItems ? row.identified_date : row.identification_date),
        ...scoringValues('inherent', row),
        existing_measures: isItems ? row.existing_measures : row.compensating_measures,
        ...scoringValues('current', row),
        risk_treatment: hasPlan(row) ? 'Yes' : 'No',
        risk_treatment_helper: titlesWithPlan.has(String(row.title || '').toLowerCase()) ? 'Yes' : 'No',
        treatment_plan: plan(row),
        residual_rating: ratingLabel(row.residual_rating),
        risk_response: responseLabel(row.risk_response),
        progress_status: row.progress_status,
        status: isItems
          ? (row.status === 'closed' ? 'Closed' : 'Open')
          : (['closed', 'revoked', 'expired'].includes(row.status) ? 'Closed' : 'Open'),
        remediation_date: date(row.remediation_date),
        reevaluation_date: date(row.reevaluation_date),
        remarks: row.remarks,
        record_year: row.record_year,
        gar_number: row.gar_number,
        last_reviewed_email_date: date(row.last_reviewed_email_date),
        last_review_date: date(row.last_review_date),
        follow_up_actions: row.follow_up_actions,
        person_in_charge: row.person_in_charge,
        cg_remarks: row.cg_remarks,
        bu_remarks: row.bu_remarks,
        system_name: row.system_name || null,
        assessment_code: row.assessment_code,
        register_code: row.register_code,
      }));
    };

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'GRC Platform';
    workbook.created = new Date();
    const definitionsWithFactors = definitions;

    for (const key of EXPORT_ORDER) {
      const columns = sheetColumns(key, definitionsWithFactors);
      const sheet = workbook.addWorksheet(SHEET_NAMES[key].name, { views: [{ state: 'frozen', ySplit: 1 }] });
      sheet.columns = columns.map(column => ({ header: column.header, key: column.field, width: column.width || 18 }));
      const header = sheet.getRow(1);
      header.height = 32;
      header.eachCell((cell, index) => {
        const column = columns[index - 1];
        cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
        cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: column.extra ? 'FF64748B' : column.derived ? 'FF0F766E' : 'FF1E3A8A' } };
        if (column.derived) cell.note = 'Calculated by the GRC platform from the factor ratings. Ignored on import.';
        if (column.extra) cell.note = 'Added by the GRC platform so records keep their links when the workbook is imported back.';
      });
      for (const values of await rowsFor(key)) {
        const row = sheet.addRow(values);
        row.alignment = { vertical: 'top', wrapText: true };
      }
      columns.forEach((column, index) => {
        if (column.kind === 'date') sheet.getColumn(index + 1).numFmt = 'dd-mmm-yyyy';
      });
      const ratingValues = RISK_RATINGS.filter(rating => matrix?.score_thresholds?.[rating]).map(rating => labels[rating] || rating);
      // Drop-down lists for the data rows plus room for new ones. The limit is fixed first:
      // getCell() creates rows, so sheet.rowCount grows while the lists are added.
      const lastValidatedRow = sheet.rowCount + 200;
      columns.forEach((column, index) => {
        const list = column.kind === 'response'
          ? ['Accept', 'Mitigate', 'Avoid', 'Transfer']
          : column.kind === 'rating' && !column.derived ? ratingValues
            : column.kind === 'itemStatus' ? ['Open', 'Closed']
              : column.field.includes('.') ? ['1', '2', '3', '4', '5'] : null;
        if (!list) return;
        const letter = sheet.getColumn(index + 1).letter;
        for (let rowNumber = 2; rowNumber <= lastValidatedRow; rowNumber++) {
          sheet.getCell(`${letter}${rowNumber}`).dataValidation = {
            type: 'list',
            allowBlank: true,
            formulae: [`"${list.join(',')}"`],
          };
        }
      });
    }

    this.addScoringMatrixSheet(workbook, definitions);
    // The template keeps the control library on its own sheet; it is imported from the Control Library page.
    await ControlExcelService.addControlsSheet(workbook, options);
    return Buffer.from(await workbook.xlsx.writeBuffer());
  }

  /** Reference copy of the active matrix: factor criteria per level and the rating bands. */
  private static addScoringMatrixSheet(workbook: ExcelJS.Workbook, definitions: ScoringDefinitions & { factors: RiskScoringFactor[] }) {
    const matrix = definitions.matrix;
    const sheet = workbook.addWorksheet('Scoring Matrix');
    const bold = { bold: true };
    sheet.getColumn(1).width = 22;
    for (let column = 2; column <= 5; column++) sheet.getColumn(column).width = 48;

    const method = (value?: string) => (value === 'maximum' ? 'highest factor' : value === 'weighted_average' ? 'weighted average' : 'average');
    sheet.addRow([`${matrix?.name || 'Scoring matrix'} (reference only: the matrix is configured in the GRC platform and is not imported)`]).font = bold;
    sheet.addRow([`Likelihood = ${method(matrix?.factor_calculation_method)} of the likelihood factors, rounded; Impact = ${method(matrix?.impact_factor_method)} of the impact factors, rounded; Score = Likelihood ${matrix?.calculation_method === 'addition' ? '+' : 'x'} Impact.`]);
    sheet.addRow([]);

    for (const [category, levels] of [['likelihood', matrix?.likelihood_levels], ['impact', matrix?.impact_levels]] as const) {
      const factors = definitions.factors.filter(f => f.category === category).sort((a, b) => a.sort_order - b.sort_order);
      const header = sheet.addRow([`${category === 'likelihood' ? 'Likelihood' : 'Impact'} Rating`, ...factors.map(f => f.name)]);
      header.font = bold;
      for (const level of [...(levels || [])].sort((a, b) => b.level - a.level)) {
        const row = sheet.addRow([`${level.label} (${level.level})`, ...factors.map(f => f.level_criteria?.[String(level.level)] || '')]);
        row.alignment = { vertical: 'top', wrapText: true };
      }
      sheet.addRow([]);
    }

    sheet.addRow(['Risk Rating', 'Score range']).font = bold;
    for (const rating of RISK_RATINGS) {
      const range = matrix?.score_thresholds?.[rating];
      if (range) sheet.addRow([matrix?.rating_labels?.[rating] || rating, `${range[0]} - ${range[1]}`]);
    }
  }
}
