import fs from 'fs';
import ExcelJS from 'exceljs';

/**
 * Spreadsheet side of framework import. The file is returned as plain tables so the person
 * importing chooses which columns hold the clause ID, title, description and category; this works
 * for any framework (CCoP, ISO, NIST, custom) because nothing depends on the document's layout.
 */
export const IMPORT_FIELDS = ['clause_number', 'title', 'description', 'category', 'subcategory'] as const;
export type ImportField = typeof IMPORT_FIELDS[number];

export interface ImportTable { name: string; rows: string[][] }
export interface MappingSuggestion { sheet: number; header_row: number; columns: Partial<Record<ImportField, number>> }

const MAX_ROWS = 5000;
const MAX_COLUMNS = 40;
const MAX_CELL = 10000;

const cellText = (value: ExcelJS.CellValue): string => {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object') {
    if ('richText' in value && Array.isArray(value.richText)) return value.richText.map(part => part.text).join('');
    if ('text' in value && value.text !== undefined) return String(value.text);
    if ('result' in value && value.result !== undefined) return cellText(value.result as ExcelJS.CellValue);
    if ('hyperlink' in value) return String((value as any).text || (value as any).hyperlink || '');
    return '';
  }
  return String(value);
};

const tidy = (rows: string[][]): string[][] => {
  const trimmed = rows.slice(0, MAX_ROWS).map(row => row.slice(0, MAX_COLUMNS).map(cell => cell.replace(/\r/g, '').trim().slice(0, MAX_CELL)));
  // Drop trailing empty rows and pad to a common width so columns line up in the mapping preview.
  while (trimmed.length && trimmed[trimmed.length - 1].every(cell => !cell)) trimmed.pop();
  const width = Math.max(0, ...trimmed.map(row => {
    let last = row.length;
    while (last > 0 && !row[last - 1]) last -= 1;
    return last;
  }));
  return trimmed.map(row => Array.from({ length: width }, (_, i) => row[i] || ''));
};

/** RFC 4180 CSV: quoted fields may contain commas, quotes ("") and line breaks. */
export function parseCsv(text: string): string[][] {
  const source = text.replace(/^﻿/, '');
  const delimiter = (source.split('\n')[0].match(/;/g)?.length || 0) > (source.split('\n')[0].match(/,/g)?.length || 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"' && source[i + 1] === '"') { field += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === delimiter) { row.push(field); field = ''; }
    else if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (ch !== '\r') field += ch;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

export async function readImportTables(filePath: string, ext: string): Promise<ImportTable[]> {
  if (ext === '.csv' || ext === '.txt') {
    return [{ name: 'CSV', rows: tidy(parseCsv(fs.readFileSync(filePath, 'utf8'))) }];
  }
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(filePath);
  const tables: ImportTable[] = [];
  workbook.worksheets.forEach(sheet => {
    if (sheet.state && sheet.state !== 'visible') return;
    const rows: string[][] = [];
    for (let r = 1; r <= Math.min(sheet.rowCount, MAX_ROWS); r++) {
      const row = sheet.getRow(r);
      const cells: string[] = [];
      for (let c = 1; c <= Math.min(sheet.columnCount, MAX_COLUMNS); c++) cells.push(cellText(row.getCell(c).value));
      rows.push(cells);
    }
    const tidied = tidy(rows);
    if (tidied.some(row => row.some(Boolean))) tables.push({ name: sheet.name, rows: tidied });
  });
  return tables;
}

/** Header names recognised for each field; checked most specific first, so "Control Name" is a title. */
const HEADER_RULES: Array<[ImportField, RegExp]> = [
  // Any header ending in an identifier word is the clause ID ("Control ID", "Subcategory ID", "Ref No.").
  ['clause_number', /(^|\s)(id|no\.?|number|num|#|ref(erence)?|code|identifier)$|^(clause|control|section|article|ref)$/],
  ['subcategory', /^sub[\s-]?(category|domain|section)/],
  ['title', /(title|name|heading)$|^(title|name|heading|control objective)/],
  ['description', /desc|statement|requirement( text)?$|text$|detail|guidance|specification/],
  ['category', /categor|domain|function|family|theme|chapter|group|area/],
];

const normaliseHeader = (cell: string) => cell.toLowerCase().replace(/[_*:]/g, ' ').replace(/\s+/g, ' ').trim();

function matchHeaders(row: string[]): Partial<Record<ImportField, number>> {
  const columns: Partial<Record<ImportField, number>> = {};
  row.forEach((raw, index) => {
    const header = normaliseHeader(raw);
    if (!header || header.length > 60) return;
    const rule = HEADER_RULES.find(([field, pattern]) => columns[field] === undefined && pattern.test(header));
    if (rule) columns[rule[0]] = index;
  });
  return columns;
}

/** Guesses the sheet, header row and columns; the person importing can change all of them. */
export function suggestMapping(tables: ImportTable[]): MappingSuggestion {
  let best: MappingSuggestion = { sheet: 0, header_row: 0, columns: {} };
  let bestScore = -1;
  tables.forEach((table, sheet) => {
    table.rows.slice(0, 10).forEach((row, headerRow) => {
      const columns = matchHeaders(row);
      const score = Object.keys(columns).length + (columns.clause_number !== undefined ? 1 : 0) + (columns.title !== undefined ? 1 : 0);
      if (score > bestScore) { best = { sheet, header_row: headerRow, columns }; bestScore = score; }
    });
  });
  if (bestScore <= 1) {
    // No recognisable headers: assume the template order (ID, title, description, category).
    const width = tables[best.sheet]?.rows[0]?.length || 0;
    best.columns = Object.fromEntries(IMPORT_FIELDS.slice(0, Math.min(4, width)).map((field, i) => [field, i]));
  }
  return best;
}

/** Applies a mapping on the server; used for the default clause list returned with the tables. */
export function applyMapping(tables: ImportTable[], mapping: MappingSuggestion) {
  const table = tables[mapping.sheet];
  if (!table) return [];
  const col = (row: string[], field: ImportField) => (mapping.columns[field] !== undefined ? row[mapping.columns[field]!] || '' : '');
  const clauses: Array<{ clause_number: string; title: string; description: string; category?: string; subcategory?: string }> = [];
  let lastCategory = '';
  table.rows.slice(mapping.header_row + 1).forEach(row => {
    lastCategory = col(row, 'category') || lastCategory;
    const id = col(row, 'clause_number');
    if (!id) return;
    const title = col(row, 'title');
    const description = col(row, 'description');
    clauses.push({ clause_number: id, title: title || description.slice(0, 120) || id, description: description || title, category: lastCategory || undefined, subcategory: col(row, 'subcategory') || undefined });
  });
  return clauses;
}

/** Blank framework template with an instructions sheet. */
export async function buildFrameworkTemplate(): Promise<ExcelJS.Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'GRC Platform';
  const sheet = workbook.addWorksheet('Framework');
  sheet.columns = [
    { header: 'Clause ID', key: 'id', width: 14 },
    { header: 'Title', key: 'title', width: 40 },
    { header: 'Description', key: 'description', width: 80 },
    { header: 'Category', key: 'category', width: 28 },
    { header: 'Subcategory', key: 'subcategory', width: 28 },
  ];
  [
    ['1.1', 'Information security policy', 'The organisation shall define, approve and publish an information security policy.', 'Governance', 'Policy'],
    ['1.2', 'Roles and responsibilities', 'Information security roles and responsibilities shall be defined and allocated.', 'Governance', 'Organisation'],
    ['2.1', 'Access control policy', 'Rules to control physical and logical access shall be established and reviewed.', 'Access Control', ''],
  ].forEach(row => sheet.addRow(row));
  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E79' } };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  sheet.getColumn('description').alignment = { wrapText: true, vertical: 'top' };

  const help = workbook.addWorksheet('Instructions');
  help.getColumn(1).width = 110;
  [
    'How to fill in this template',
    '',
    'One row per clause or control. Replace the three example rows with your framework.',
    'Clause ID (required): the clause or control number exactly as the framework writes it, e.g. 5.1.3, A.5.15, GV.OC-01, AC-2(1).',
    'Title (required): the clause heading. If the framework has no headings, leave it blank and the start of the description is used.',
    'Description: the full requirement text. Line breaks inside a cell are kept.',
    'Category: the chapter, domain or function the clause belongs to. You only need to fill it on the first row of each group; it carries down.',
    'Subcategory: optional second level.',
    '',
    'Other layouts also work: on import you choose the sheet, the header row and which column is which, so you can import a vendor or regulator spreadsheet as it is.',
    'Before saving you can review and edit every clause, and the import lists any gaps in the numbering (e.g. 5.1.2 missing between 5.1.1 and 5.1.3).',
  ].forEach((line, i) => {
    const row = help.addRow([line]);
    if (i === 0) row.font = { bold: true, size: 13 };
  });
  return workbook.xlsx.writeBuffer();
}
