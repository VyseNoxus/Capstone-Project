/**
 * Client-side helpers for framework import: applying a column mapping to a spreadsheet table and
 * checking clause numbering for gaps and duplicates. Both work for any numbering scheme.
 */
export type ImportField = 'clause_number' | 'title' | 'description' | 'category' | 'subcategory';
export interface ImportTable { name: string; rows: string[][] }
export interface ColumnMapping {
  sheet: number;
  header_row: number;
  columns: Partial<Record<ImportField, number>>;
  carryCategory: boolean;
}
export interface MappedClause {
  clause_number: string;
  title: string;
  description: string;
  category?: string;
  subcategory?: string;
}

/** "GV.OC-01: The mission is understood" -> ["GV.OC-01", "The mission is understood"]. */
const splitIdFromText = (value: string): [string, string] => {
  const match = value.match(/^\s*([A-Za-z]{0,6}[A-Za-z0-9]*(?:[.\-][A-Za-z0-9]+)*(?:\(\d+\))?)\s*[:\-–]?\s+(.+)$/s);
  return match && /\d/.test(match[1]) ? [match[1], match[2].trim()] : [value.trim(), ''];
};

export function applyColumnMapping(tables: ImportTable[], mapping: ColumnMapping): { clauses: MappedClause[]; skipped: number } {
  const table = tables[mapping.sheet];
  if (!table) return { clauses: [], skipped: 0 };
  const { columns } = mapping;
  const cell = (row: string[], field: ImportField) => (columns[field] !== undefined ? (row[columns[field]!] || '').trim() : '');
  // When the ID and title share a column (e.g. NIST CSF "GV.OC-01: text"), split the ID off.
  const sharedIdColumn = columns.clause_number !== undefined && (columns.clause_number === columns.title || columns.clause_number === columns.description);

  const clauses: MappedClause[] = [];
  let skipped = 0;
  let category = '';
  let subcategory = '';
  table.rows.slice(mapping.header_row + 1).forEach(row => {
    if (row.every(value => !value.trim())) return;
    const rowCategory = cell(row, 'category');
    const rowSubcategory = cell(row, 'subcategory');
    category = mapping.carryCategory ? rowCategory || category : rowCategory;
    subcategory = mapping.carryCategory ? rowSubcategory || subcategory : rowSubcategory;

    let id = cell(row, 'clause_number');
    let title = cell(row, 'title');
    let description = cell(row, 'description');
    if (sharedIdColumn && id) {
      const [splitId, rest] = splitIdFromText(id);
      id = splitId;
      if (columns.clause_number === columns.title) title = rest;
      if (columns.clause_number === columns.description) description = rest;
    }
    if (!id) { skipped += 1; return; }
    clauses.push({
      clause_number: id,
      title: title || description.split(/(?<=[.;])\s/)[0].slice(0, 150) || id,
      description: description || title,
      category: category || undefined,
      subcategory: subcategory || undefined,
    });
  });
  return { clauses, skipped };
}

export interface NumberingCheck { gaps: string[]; duplicates: string[]; groupsChecked: number }

/**
 * Finds missing numbers within each run of sibling IDs: 5.1.1, 5.1.3 -> 5.1.2; GV.OC-01, GV.OC-03 ->
 * GV.OC-02; AC-2(1), AC-2(3) -> AC-2(2). Only gaps between numbers that exist are reported, so a
 * framework that starts at 0 or skips withdrawn controls shows them as items to check, not errors.
 */
export function checkNumbering(ids: string[], limit = 60): NumberingCheck {
  const seen = new Map<string, number>();
  ids.forEach(id => seen.set(id.trim().toLowerCase(), (seen.get(id.trim().toLowerCase()) || 0) + 1));
  const duplicates = ids.filter((id, i) => ids.findIndex(other => other.trim().toLowerCase() === id.trim().toLowerCase()) === i && (seen.get(id.trim().toLowerCase()) || 0) > 1);

  const groups = new Map<string, { prefix: string; suffix: string; width: number; numbers: Set<number> }>();
  ids.forEach(raw => {
    const match = raw.trim().match(/^(.*?)(\d+)(\D{0,2})$/);
    if (!match) return;
    const [, prefix, digits, suffix] = match;
    const key = `${prefix.toLowerCase()}|${suffix.toLowerCase()}`;
    const group = groups.get(key) || { prefix, suffix, width: digits.length, numbers: new Set<number>() };
    group.numbers.add(Number(digits));
    group.width = Math.min(group.width, digits.length);
    groups.set(key, group);
  });

  const gaps: string[] = [];
  let groupsChecked = 0;
  for (const group of groups.values()) {
    const numbers = [...group.numbers].sort((a, b) => a - b);
    if (numbers.length < 2) continue;
    groupsChecked += 1;
    for (let n = numbers[0] + 1; n < numbers[numbers.length - 1] && gaps.length < limit; n++) {
      if (!group.numbers.has(n)) gaps.push(`${group.prefix}${String(n).padStart(group.width, '0')}${group.suffix}`);
    }
  }
  return { gaps, duplicates, groupsChecked };
}
