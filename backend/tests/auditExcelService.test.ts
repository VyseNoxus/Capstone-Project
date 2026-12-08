import ExcelJS from 'exceljs';
import fs from 'fs';
import path from 'path';

jest.mock('../src/db', () => ({
  query: jest.fn().mockResolvedValue({ rows: [] }),
  withTransaction: jest.fn()
}));

import { query } from '../src/db';
import {
  AuditExcelService,
  deriveFindingTitle,
  normalizeFindingStatus,
  normalizeSeverity,
  parseActionPartyAndDue,
  parseDateText
} from '../src/services/auditExcelService';

/** stageWorkbook queries audits first, then findings. */
const mockExisting = (audits: any[], findings: any[]) => {
  (query as jest.Mock).mockReset();
  (query as jest.Mock).mockResolvedValueOnce({ rows: audits }).mockResolvedValueOnce({ rows: findings });
};

const workbookBuffer = async (rows: unknown[][], sheetName = 'Sheet1') => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(sheetName);
  rows.forEach(row => sheet.addRow(row));
  return Buffer.from(await workbook.xlsx.writeBuffer());
};

const TEMPLATE_HEADERS = ['Audit Name', 'Year', 'Issue Description', 'Audit Risk Level', 'BU responsible', 'Current Status\n(Open/Close)',
  'Actions Done', 'Planned Actions', 'Action party, Due Date for Planned Actions', 'Document Location', 'Governance Remarks'];

describe('audit Excel value parsing', () => {
  test('risk levels, including NA, and unknown values', () => {
    expect(normalizeSeverity(' HIGH ')).toBe('high');
    expect(normalizeSeverity('NA')).toBe('na');
    expect(normalizeSeverity('N/A')).toBe('na');
    expect(normalizeSeverity('')).toBeNull();
    expect(normalizeSeverity('urgent')).toBeUndefined();
  });

  test('statuses from the Open/Close column and the detailed values', () => {
    expect(normalizeFindingStatus('Close')).toBe('closed');
    expect(normalizeFindingStatus('Open')).toBe('open');
    expect(normalizeFindingStatus('Remediation In Progress')).toBe('remediation_in_progress');
    expect(normalizeFindingStatus('pending_verification')).toBe('pending_verification');
    expect(normalizeFindingStatus('Deferred')).toBeUndefined();
  });

  test('titles come from the numbered heading line, not its first sentence', () => {
    expect(deriveFindingTitle('1. Timely review of privileged accounts \n\nThe Policy states...')).toBe('Timely review of privileged accounts');
    expect(deriveFindingTitle('Batch Job management')).toBe('Batch Job management');
    expect(deriveFindingTitle('(a) Access reviews')).toBe('Access reviews');
  });

  test('dates in the formats used in the workbook', () => {
    expect(parseDateText('August 2025')).toBe('2025-08-31');
    expect(parseDateText('Feb 2024')).toBe('2024-02-29');
    expect(parseDateText('31 Aug 2025')).toBe('2025-08-31');
    expect(parseDateText('05/07/2025')).toBe('2025-07-05');
    expect(parseDateText('2025-07-05')).toBe('2025-07-05');
    expect(parseDateText('Senior Manager')).toBeNull();
  });

  test('splits the combined action party and due date cell', () => {
    expect(parseActionPartyAndDue('People B, August 2025')).toEqual({ owner: 'People B', dueDate: '2025-08-31' });
    expect(parseActionPartyAndDue('People A (Senior Manager, HR)')).toEqual({ owner: 'People A (Senior Manager, HR)', dueDate: null });
    expect(parseActionPartyAndDue('IT Ops (30 Sep 2025)')).toEqual({ owner: 'IT Ops', dueDate: '2025-09-30' });
    expect(parseActionPartyAndDue('')).toEqual({ owner: null, dueDate: null });
  });
});

describe('audit Excel staging', () => {
  test("stages the organisation's template: audits grouped by name and year", async () => {
    mockExisting([], []);
    const file = path.resolve(__dirname, '../../docs/templates/test excel.xlsx');
    if (!fs.existsSync(file)) return;
    const staged = await AuditExcelService.stageWorkbook(fs.readFileSync(file));

    expect(staged.unknownHeaders).toEqual([]);
    expect(staged.groups.map(group => [group.auditName, group.auditYear, group.rows.length])).toEqual([
      ['JP IT Financial Audit', 2025, 3],
      ['JP IT EUC Audit', 2025, 1],
      ['JP IT EUC Audit', 2024, 1],
    ]);
    const [first, second] = staged.groups[0].rows;
    expect(first).toMatchObject({ action: 'create', title: 'Timely review of activities performed by privileged user accounts', errors: [] });
    expect(second.title).toBe('Batch Job management');
    expect(staged.groups.every(group => group.action === 'create')).toBe(true);
  });

  test('matches existing audits by name and year, and findings by issue description', async () => {
    mockExisting(
      [{ id: 'a1', audit_code: 'AUD-2025-002', name: 'JP IT Financial Audit', audit_year: 2025 }],
      [{ id: 'f1', audit_id: 'a1', finding_code: 'AUD-2025-002-FND-001', title: '1.', description: '1. Batch Job  management Batch job status...', status: 'remediation_in_progress' }]
    );
    const buffer = await workbookBuffer([
      TEMPLATE_HEADERS,
      ['JP IT Financial Audit', 2025, '1. Batch Job management\n\nBatch job status...', 'NA', 'People B', 'Open', null, 'Plan', 'People B, August 2025', null, 'Yes'],
      ['jp it financial audit ', 2025, '2. New issue', 'High', 'People C', 'Open', null, null, 'People C, July 2025', null, null],
      ['JP IT Financial Audit', 2024, '3. Older issue', 'Low', null, 'Closed', null, null, null, null, null],
    ]);
    const staged = await AuditExcelService.stageWorkbook(buffer);

    expect(staged.groups).toHaveLength(2);
    const existing = staged.groups.find(group => group.action === 'existing')!;
    expect(existing.auditCode).toBe('AUD-2025-002');
    expect(existing.rows.map(row => [row.action, row.code])).toEqual([['update', 'AUD-2025-002-FND-001'], ['create', null]]);
    const created = staged.groups.find(group => group.action === 'create')!;
    expect(created).toMatchObject({ auditName: 'JP IT Financial Audit', auditYear: 2024 });
    expect(created.warnings).toEqual([]); // different year: not flagged as similar
  });

  test('flags required fields, bad values and duplicate IDs as row errors', async () => {
    mockExisting([], []);
    const buffer = await workbookBuffer([
      [...TEMPLATE_HEADERS, 'Finding ID'],
      [null, 2025, 'Issue without an audit', 'High', null, 'Open', null, null, null, null, null, 'X-1'],
      ['Audit A', 'last year', 'Issue', 'Urgent', null, 'Deferred', null, null, null, null, null, 'X-1'],
      ['Audit A', 2025, null, null, null, null, null, null, null, null, null, null],
    ]);
    const staged = await AuditExcelService.stageWorkbook(buffer);
    const rows = staged.groups.flatMap(group => group.rows);

    expect(rows.find(row => row.rowNumber === 2)?.errors).toContain('Audit Name is required.');
    const bad = rows.find(row => row.rowNumber === 3)!;
    expect(bad.action).toBe('error');
    expect(bad.errors.join(' ')).toMatch(/four-digit year/);
    expect(bad.errors.join(' ')).toMatch(/not a risk level/);
    expect(bad.errors.join(' ')).toMatch(/not a status/);
    expect(bad.errors).toContain('Finding ID X-1 appears more than once in this sheet.');
    expect(rows.find(row => row.rowNumber === 4)?.action).toBe('audit');
  });

  test('rejects a workbook without the audit columns', async () => {
    mockExisting([], []);
    const buffer = await workbookBuffer([['Risk Id', 'Risk Scenario'], ['RR-1', 'Something']]);
    await expect(AuditExcelService.stageWorkbook(buffer)).rejects.toThrow(/No audit sheet found/);
  });

  test('export columns read back without unknown headers', async () => {
    (query as jest.Mock).mockReset();
    const exported = await AuditExcelService.exportWorkbook({ empty: true });
    mockExisting([], []);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(exported as any);
    const sheet = workbook.getWorksheet('Audit Register')!;
    sheet.addRow(['Audit X', 2026, 'An issue']);
    const staged = await AuditExcelService.stageWorkbook(Buffer.from(await workbook.xlsx.writeBuffer()));
    expect(staged.sheetName).toBe('Audit Register');
    expect(staged.unknownHeaders).toEqual([]);
    expect(staged.groups[0].rows[0]).toMatchObject({ action: 'create', title: 'An issue' });
  });
});
