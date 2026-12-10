import { applyMapping, parseCsv, suggestMapping } from '../src/services/frameworkImportService';
import { PatternFrameworkParser, detectNumberingStyle, patternFromExample, selectFrameworkParser } from '../src/services/frameworkParserService';

describe('Framework spreadsheet import', () => {
  test('CSV reader keeps quoted commas, quotes and line breaks', () => {
    const rows = parseCsv('Clause ID,Title,Description\n1.1,"Policy, approval","Line one\nLine ""two"""\n');
    expect(rows).toEqual([
      ['Clause ID', 'Title', 'Description'],
      ['1.1', 'Policy, approval', 'Line one\nLine "two"'],
    ]);
  });

  test('suggests columns from template headers', () => {
    const tables = [{ name: 'Framework', rows: [['Clause ID', 'Title', 'Description', 'Category', 'Subcategory'], ['1.1', 'Policy', 'Text', 'Gov', '']] }];
    expect(suggestMapping(tables)).toEqual({ sheet: 0, header_row: 0, columns: { clause_number: 0, title: 1, description: 2, category: 3, subcategory: 4 } });
  });

  test('"Control Name" is a title, not the clause ID, and the header row can be below a banner', () => {
    const tables = [{ name: 'Controls', rows: [['Vendor control catalogue', '', ''], ['Control ID', 'Control Name', 'Control Statement'], ['AC-2', 'Account Management', 'Manage accounts.']] }];
    const suggestion = suggestMapping(tables);
    expect(suggestion.header_row).toBe(1);
    expect(suggestion.columns).toMatchObject({ clause_number: 0, title: 1, description: 2 });
  });

  test('picks the sheet with recognisable headers and carries the category down', () => {
    const tables = [
      { name: 'Cover', rows: [['NIST Cybersecurity Framework 2.0']] },
      { name: 'CSF', rows: [['Function', 'Subcategory ID', 'Title', 'Description'], ['GOVERN', 'GV.OC-01', 'Mission', 'Mission is understood.'], ['', 'GV.OC-02', 'Stakeholders', 'Stakeholders are understood.'], ['', '', '', '']] },
    ];
    const suggestion = suggestMapping(tables);
    expect(suggestion.sheet).toBe(1);
    const clauses = applyMapping(tables, suggestion);
    expect(clauses.map(c => [c.clause_number, c.category])).toEqual([['GV.OC-01', 'GOVERN'], ['GV.OC-02', 'GOVERN']]);
  });
});

describe('Framework PDF numbering styles', () => {
  test('NIST CSF IDs', () => {
    const text = 'GV.OC-01: The organizational mission is understood\nand informs cybersecurity risk management decisions.\nGV.OC-02: Internal and external stakeholders are understood\nand their needs are considered.';
    expect(detectNumberingStyle(text)).toBe('nist_csf');
    const clauses = selectFrameworkParser('auto', text).parse(text);
    expect(clauses.map(c => c.clause_number)).toEqual(['GV.OC-01', 'GV.OC-02']);
  });

  test('NIST 800-53 IDs including enhancements', () => {
    const text = 'AC-2 ACCOUNT MANAGEMENT\nDefine and document the types of accounts allowed for use within the system.\nAC-2(1) AUTOMATED SYSTEM ACCOUNT MANAGEMENT\nSupport the management of system accounts using automated mechanisms.';
    const clauses = selectFrameworkParser('nist_80053', text).parse(text);
    expect(clauses.map(c => c.clause_number)).toEqual(['AC-2', 'AC-2(1)']);
  });

  test('custom style from an example ID', () => {
    const pattern = patternFromExample('SEC-01.2');
    expect(pattern.test('SEC-01.2 Asset inventory')).toBe(true);
    expect(pattern.test('OPS-12.10: Backup testing')).toBe(true);
    expect(pattern.test('1.2 Something else')).toBe(false);
    const parser = selectFrameworkParser('custom', '', 'SEC-01.2');
    expect(parser).toBeInstanceOf(PatternFrameworkParser);
    const clauses = parser.parse('SEC-01.1 Asset inventory\nMaintain an inventory of all information assets and their owners.');
    expect(clauses.map(c => c.clause_number)).toEqual(['SEC-01.1']);
  });

  test('custom example must contain a number', () => {
    expect(() => patternFromExample('ABC')).toThrow(/contains a number/);
  });
});
