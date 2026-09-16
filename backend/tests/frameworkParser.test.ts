import { CCOPParser, GenericFrameworkParser, ISOParser, selectFrameworkParser } from '../src/services/frameworkParserService';

describe('Framework parser profiles', () => {
  const source = `CCoP 2.0\nCopyright 2026\nPublication date: 1 January 2026\nPage 1\n1.1 Governance requirements\nThe organisation must maintain a documented governance process for security oversight.\nRevision history\n2.1 Evidence requirements\nThe organisation must retain evidence for the duration of the applicable control period.`;

  test('CCoP parser excludes metadata and keeps structured clauses', () => {
    const clauses = new CCOPParser().parse(source);
    expect(clauses.map(clause => clause.clause_number)).toEqual(['1.1', '2.1']);
    expect(clauses[0].category).toBe('CCoP Controls');
  });

  test('CCoP parser excludes release and revision-history entries', () => {
    const clauses = new CCOPParser().parse(`1.0 20 December 2019 CSA Addendum\n2.0 4 July 2022 CSA First Release\n1.1 Citation and Commencement\nThis Code establishes the cybersecurity practice for critical information infrastructure.`);
    expect(clauses.map(clause => clause.clause_number)).toEqual(['1.1']);
  });

  test('ISO parser is a separate profile', () => {
    const clauses = new ISOParser().parse('5.1 Policies for information security\nThe organisation shall determine and approve policies relevant to information security.');
    expect(clauses).toHaveLength(1);
    expect(clauses[0].category).toBe('ISO Controls');
  });

  test('generic parser rejects isolated numbers and obvious metadata', () => {
    const clauses = new GenericFrameworkParser().parse('Contents\n1\nCopyright notice\n7.2: The control owner must review access rights at least annually.');
    expect(clauses).toHaveLength(1);
    expect(clauses[0].clause_number).toBe('7.2');
  });

  test('ISO parser rejects table-of-contents rows and page artifacts', () => {
    const clauses = new ISOParser().parse(`ISO/IEC 27002:2022\nContents\n5 Organizational controls ........ 12\nPage 4 of 80\n5.1 Policies for information security\nThe organisation shall define and approve policies for information security.\n1\nCopyright ISO`);
    expect(clauses).toHaveLength(1);
    expect(clauses[0].clause_number).toBe('5.1');
    expect(clauses[0].title).toBe('Policies for information security');
  });

  test('ISO parser deduplicates repeated clause references and cleans PDF hash artifacts', () => {
    const clauses = new ISOParser().parse(`5.1 Policies for information security\nThe organisation shall approve policies.\n5.1 Policies for information security\nThe organisation shall review policies #Identify##Governance annually.`);
    expect(clauses).toHaveLength(1);
    expect(clauses[0].description).not.toContain('#');
  });

  test('ISO parser does not promote inline cross-references to headings', () => {
    const clauses = new ISOParser().parse(`5.31 Separation of development, testing and production environments\nThe organisation shall separate environments as described in 5.32 and 5.34);] where applicable.\n5.32 and 5.34);]\nThe remainder of a paragraph should stay with the previous control.`);
    expect(clauses).toHaveLength(1);
    expect(clauses[0].clause_number).toBe('5.31');
    expect(clauses[0].description).toContain('5.32');
  });

  test('ISO parser preserves cross-references and joins split letters after list markers', () => {
    const clauses = new ISOParser().parse(`5.2 Information security roles and responsibilities\nResponsibilities should be allocated in accordance with the information security policy (see 5.1).\na) p rotection of information and other associated assets;\nb) c arrying out specific information security processes;`);
    expect(clauses).toHaveLength(1);
    expect(clauses[0].description).toContain('(see 5.1).');
    expect(clauses[0].description).toContain('a) protection');
    expect(clauses[0].description).toContain('b) carrying');
  });

  test('ISO parser indents second-level numbered list items', () => {
    const clauses = new ISOParser().parse(`7.12 Cabling security\nThe following guidelines should be considered:\nc) for sensitive systems, further controls include: 1) installation of armoured conduit; 2) use of electromagnetic shielding; 3) periodic technical sweeps;`);
    expect(clauses).toHaveLength(1);
    expect(clauses[0].description).toContain('c) for sensitive systems');
    expect(clauses[0].description).toContain('\n    1) installation');
    expect(clauses[0].description).toContain('\n    2) use');
    expect(clauses[0].description).toContain('\n    3) periodic');
  });

  test('auto detection can be overridden', () => {
    expect(selectFrameworkParser('iso', 'CCoP text')).toBeInstanceOf(ISOParser);
    expect(selectFrameworkParser('ccop', 'ISO text')).toBeInstanceOf(CCOPParser);
  });
});
