import ExcelJS from 'exceljs';

jest.mock('../src/db', () => ({
  query: jest.fn().mockResolvedValue({ rows: [] }),
  withTransaction: jest.fn()
}));

import { query } from '../src/db';
import { AuditExcelService, deriveFindingTitle, normalizeFindingStatus, normalizeSeverity } from '../src/services/auditExcelService';

describe('audit Excel import helpers', () => {
  beforeEach(() => {
    (query as jest.Mock).mockResolvedValue({ rows: [] });
  });

  test('accepts NA severity values and warns for genuinely unspecified values', () => {
    expect(normalizeSeverity(' HIGH ')).toEqual({ value: 'high' });
    expect(normalizeSeverity('NA')).toEqual({ value: 'na' });
    expect(normalizeSeverity('N/A')).toEqual({ value: 'na' });
    expect(normalizeSeverity('urgent')).toEqual({ value: null, warning: 'Unknown severity "urgent".' });
  });

  test('normalizes clear status equivalents and warns for unknown statuses', () => {
    expect(normalizeFindingStatus('Resolved')).toEqual({ value: 'closed' });
    expect(normalizeFindingStatus('Open')).toEqual({ value: 'open' });
    expect(normalizeFindingStatus('Deferred')).toEqual({ value: null, warning: 'Unknown status "Deferred".' });
  });

  test('derives a deterministic first-sentence title', () => {
    expect(deriveFindingTitle('First issue sentence. Additional implementation detail.')).toBe('First issue sentence.');
  });

  test('stages rows under normalized audit name and year while tolerating header whitespace', async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Register');
    sheet.addRow([' Audit\nName ', 'YEAR', 'Issue Description', 'Severity', 'Status', 'Related to IT']);
    sheet.addRow(['  Access Review ', '2026', 'Access reviews are not evidenced.', 'NA', 'Open', 'Yes']);
    const buffer = Buffer.from(await workbook.xlsx.writeBuffer());

    const staged = await AuditExcelService.stageWorkbook(buffer, 'Register');

    expect(staged.token).toBeDefined();
    expect(staged.groups).toHaveLength(1);
    expect(staged.groups?.[0].key).toBe('access review|2026');
    expect(staged.groups?.[0].findings[0]).toMatchObject({
      severity: 'na',
      status: 'open',
      title: 'Access reviews are not evidenced.'
    });
    expect(staged.groups?.[0].findings[0].warnings).not.toContain('Severity is unspecified.');
  });
});