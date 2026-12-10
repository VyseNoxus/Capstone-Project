import ExcelJS from 'exceljs';
import fs from 'fs';
import path from 'path';

jest.mock('../src/db', () => ({
  query: jest.fn().mockResolvedValue({ rows: [] }),
  withTransaction: jest.fn()
}));

import { query } from '../src/db';
import {
  ControlExcelService,
  deriveControlName,
  normalizeImplementationStatus,
  parseMappingList,
} from '../src/services/controlExcelService';

const TEMPLATE = path.resolve(__dirname, '../../docs/templates/Risk Template.xlsx');

/** controls, users, framework requirements: the three lookups stageWorkbook makes. */
const mockExisting = (controls: any[] = [], users: any[] = [], requirements: any[] = []) => {
  (query as jest.Mock).mockReset();
  (query as jest.Mock)
    .mockResolvedValueOnce({ rows: controls })
    .mockResolvedValueOnce({ rows: users })
    .mockResolvedValueOnce({ rows: requirements });
};

const workbookWith = async (headers: string[], rows: unknown[][], sheetName = 'Existing Controls') => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(sheetName);
  sheet.addRow(headers);
  rows.forEach(row => sheet.addRow(row));
  return Buffer.from(await workbook.xlsx.writeBuffer());
};

describe('control Excel value parsing', () => {
  it('reads implementation statuses', () => {
    expect(normalizeImplementationStatus('Implemented')).toBe('implemented');
    expect(normalizeImplementationStatus('Partially Implemented')).toBe('partially_implemented');
    expect(normalizeImplementationStatus('not_implemented')).toBe('not_implemented');
    expect(normalizeImplementationStatus('N/A')).toBe('not_applicable');
    expect(normalizeImplementationStatus('')).toBeNull();
    expect(normalizeImplementationStatus('maybe')).toBeUndefined();
  });

  it('names a control from the first sentence of its measure', () => {
    expect(deriveControlName('a) Web servers are behind 2 tiers of firewalls. More detail follows.')).toBe('Web servers are behind 2 tiers of firewalls.');
    expect(deriveControlName('Additional standby Internet Pipe (M1).')).toBe('Additional standby Internet Pipe (M1).');
    expect(deriveControlName('CDN has session management (e.g. Session timeout). Other text.')).toBe('CDN has session management (e.g. Session timeout).');
    const long = deriveControlName(`Established ${'very '.repeat(40)}long measure.`);
    expect(long.length).toBeLessThanOrEqual(150);
    expect(long).toMatch(/very\.\.\.$/);
  });

  it('splits mapped clauses into framework and clause', () => {
    expect(parseMappingList('CCOP-2026 5.1.1; ISO-IEC-27001-2022 A.5.15\n5.2')).toEqual([
      { framework: 'CCOP-2026', clause: '5.1.1', raw: 'CCOP-2026 5.1.1' },
      { framework: 'ISO-IEC-27001-2022', clause: 'A.5.15', raw: 'ISO-IEC-27001-2022 A.5.15' },
      { framework: '', clause: '5.2', raw: '5.2' },
    ]);
  });
});

describe('control Excel staging', () => {
  it('reads the Existing Controls sheet of the risk template and ignores the risk sheets', async () => {
    mockExisting();
    const staged = await ControlExcelService.stageWorkbook(fs.readFileSync(TEMPLATE));
    expect(staged.sheetName).toBe('Existing Controls');
    expect(staged.rows.length).toBe(121);
    expect(staged.rows.every(row => row.action === 'create')).toBe(true);
    expect(staged.rows.some(row => row.action === 'error' || row.warnings.length)).toBe(false);
    expect(staged.unknownHeaders).toEqual([]);
    expect(staged.rows[0]).toMatchObject({ rowNumber: 2, no: '1' });
    expect(staged.rows[0].title).toMatch(/^Internet-facing web servers are protected/);
  });

  it('matches an existing control by Control ID, then by the same measure text', async () => {
    mockExisting([
      { id: 'c1', control_code: 'CTL-001', control_name: 'MFA', description: 'All AD accounts use MFA.', is_active: true },
      { id: 'c2', control_code: 'CTL-002', control_name: 'Backups', description: 'Backups   are automated.', is_active: true },
    ]);
    const buffer = await workbookWith(['No', 'Existing Measures', 'Control ID'], [
      [1, 'All AD accounts use MFA and conditional access.', 'CTL-001'],
      [2, 'backups are automated.'],
      [3, 'A new measure.'],
    ]);
    const staged = await ControlExcelService.stageWorkbook(buffer);
    expect(staged.rows.map(row => [row.action, row.code])).toEqual([['update', 'CTL-001'], ['update', 'CTL-002'], ['create', null]]);
  });

  it('flags duplicate measures, unknown statuses, owners and clauses', async () => {
    mockExisting([], [{ id: 'u1', full_name: 'Jane Tan', email: 'jane@example.com' }], [
      { id: 'r1', framework_code: 'CCOP-2026', framework_name: 'Cybersecurity Code of Practice', clause_number: '5.1.1' },
    ]);
    const buffer = await workbookWith(['No', 'Existing Measures', 'Implementation Status', 'Control Owner', 'Mapped Clauses'], [
      [1, 'Measure one.', 'Implemented', 'jane@example.com', 'CCOP-2026 5.1.1; CCOP-2026 99.9'],
      [2, 'Measure one.'],
      [3, 'Measure three.', 'Sometimes', 'Nobody'],
    ]);
    const staged = await ControlExcelService.stageWorkbook(buffer);
    expect(staged.rows[0].action).toBe('create');
    expect(staged.rows[0].warnings.join(' ')).toMatch(/"CCOP-2026 99.9" was not found/);
    expect(staged.rows[1]).toMatchObject({ action: 'duplicate', duplicateOf: 2, errors: [] });
    expect(staged.rows[2].errors.join(' ')).toMatch(/"Sometimes" is not a status/);
    expect(staged.rows[2].warnings.join(' ')).toMatch(/Control Owner "Nobody"/);
  });

  it('rejects a workbook without a controls sheet', async () => {
    mockExisting();
    const buffer = await workbookWith(['Risk Id', 'Risk Scenario', 'Existing Measures'], [['RR-1', 'x', 'y']], 'Enterprise Risk Register');
    await expect(ControlExcelService.stageWorkbook(buffer)).rejects.toThrow(/No controls sheet found/);
  });
});
