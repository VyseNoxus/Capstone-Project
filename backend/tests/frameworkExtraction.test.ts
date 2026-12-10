/**
 * Acceptance tests for the six framework-extraction defects, run against the real source PDFs in
 * docs/standards. They are slower than the unit tests (each PDF is parsed once, in beforeAll).
 */
import fs from 'fs';
import path from 'path';
import { extractPdf } from '../src/services/pdfExtractionService';
import {
  checkIso27001, checkIso27002, checkIso42001, checkRequirementQuality, EXPECTED_42001_CONTROL_IDS,
  iso27002ToRequirements, parseIso27001, parseIso27002Controls, parseIso42001, StructuredRequirement
} from '../src/services/isoStructuredParsers';
import { findSequenceGaps, parseCcop } from '../src/services/ccopStructuredParser';

const root = path.resolve(__dirname, '../..');
const standards = path.join(root, 'docs/standards');
const load = (file: string) => extractPdf(fs.readFileSync(path.join(standards, file)));
const find = (list: StructuredRequirement[], clause: string): StructuredRequirement => {
  const match = list.find(item => item.clause_number === clause);
  if (!match) throw new Error(`clause ${clause} not found`);
  return match;
};

let iso27001: StructuredRequirement[];
let iso27002: StructuredRequirement[];
let iso42001: StructuredRequirement[];
let ccop: ReturnType<typeof parseCcop>;

beforeAll(async () => {
  const [p27001, p27002, p42001, pCcop] = await Promise.all([
    load('ISO27001.pdf'), load('ISO27002.pdf'), load('ISOIEC 420012023.pdf'), load('CCoP_Updated.pdf')
  ]);
  iso27002 = iso27002ToRequirements(parseIso27002Controls(p27002.items));
  iso27001 = parseIso27001(p27001.items, p27002.items);
  iso42001 = parseIso42001(p42001.items);
  const overrides = JSON.parse(fs.readFileSync(path.join(root, 'database/frameworks/classification/ccop-assessability.json'), 'utf8')).overrides;
  ccop = parseCcop(pCcop.items, overrides);
}, 240000);

describe('Defect 1 - ISO 27001 must not carry ISO 27002 content', () => {
  test('clause 5.1 is Leadership and commitment; Annex A control A.5.1 is Policies for information security', () => {
    expect(find(iso27001, '5.1').title).toBe('Leadership and commitment');
    expect(find(iso27001, 'A.5.1').title).toBe('Policies for information security');
  });

  test('the A.5.1 statement is the ISO 27001 control text, not 27002 guidance', () => {
    const statement = find(iso27001, 'A.5.1').requirement_statement || '';
    expect(statement).toMatch(/^Information security policy and topic-specific policies shall be defined/);
    expect(statement).not.toMatch(/Purpose|Control type|Copyright|ISO\/IEC 27002/);
  });

  test('27001 has management clauses 4-10 plus the 93 Annex A controls, and is not a copy of 27002', () => {
    expect(iso27001.filter(r => r.category === 'Annex A controls')).toHaveLength(93);
    expect(iso27001.some(r => r.clause_number === '9.3.1')).toBe(true);
    expect(find(iso27001, 'A.5.1').requirement_statement).not.toBe(find(iso27002, '5.1').requirement_statement);
    expect(checkIso27001(iso27001).problems).toEqual([]);
  });

  test('27002 guidance is attached to the 27001 control as separate, labelled sections', () => {
    const guidance = find(iso27001, 'A.5.1').guidance || [];
    expect(guidance.map(g => g.guidance_type).sort()).toEqual(['implementation_guidance', 'other_information', 'purpose']);
    expect(guidance.every(g => g.source_standard === 'ISO/IEC 27002:2022')).toBe(true);
  });
});

describe('Defect 2 - ISO 42001 extraction is complete', () => {
  test('all 38 Annex A controls are extracted, including A.6.1.x, A.6.2.x and A.10.x', () => {
    const controls = iso42001.filter(r => r.requirement_type === 'control').map(r => r.clause_number);
    expect(controls).toHaveLength(38);
    expect(controls.slice().sort()).toEqual(EXPECTED_42001_CONTROL_IDS.slice().sort());
    for (const id of ['A.6.1.2', 'A.6.1.3', 'A.6.2.8', 'A.10.2', 'A.10.3', 'A.10.4']) expect(controls).toContain(id);
  });

  test('management-system requirements from clauses 4-10 are present', () => {
    const management = iso42001.filter(r => r.category === 'Management system requirements').map(r => r.clause_number);
    for (const clause of ['4.1', '5.2', '6.1.2', '7.5.3', '8.4', '9.3.3', '10.2']) expect(management).toContain(clause);
  });

  test('control objectives, Annex B guidance and reference material are extracted', () => {
    expect(iso42001.filter(r => r.requirement_type === 'objective').map(r => r.clause_number)).toEqual(
      expect.arrayContaining(['A.2', 'A.3', 'A.4', 'A.5', 'A.6.1', 'A.6.2', 'A.7', 'A.8', 'A.9', 'A.10'])
    );
    for (const control of iso42001.filter(r => r.requirement_type === 'control')) {
      expect(control.objective).toBeTruthy();
      expect((control.guidance || []).some(g => g.guidance_type === 'implementation_guidance')).toBe(true);
    }
    expect(iso42001.filter(r => r.requirement_type === 'reference').length).toBeGreaterThan(0);
    expect(checkIso42001(iso42001).problems).toEqual([]);
  });
});

describe('Defect 3 - titles and requirement statements are separate fields', () => {
  test('A.3.2 has the title and the statement in their own fields', () => {
    const control = find(iso42001, 'A.3.2');
    expect(control.title).toBe('AI roles and responsibilities');
    expect(control.requirement_statement).toBe('Roles and responsibilities for AI shall be defined and allocated according to the needs of the organization.');
  });

  test('A.2.2 title is "AI policy" and does not run into the statement', () => {
    expect(find(iso42001, 'A.2.2').title).toBe('AI policy');
  });

  test('no title anywhere contains requirement wording or exceeds a sensible length', () => {
    for (const list of [iso27001, iso27002, iso42001, ccop.requirements]) {
      for (const record of list) {
        expect(record.title.length).toBeLessThanOrEqual(160);
        expect(record.title).not.toMatch(/\b(shall|should)\b/i);
      }
    }
  });
});

describe('Defect 4 - words are not split', () => {
  test('no record has stray-letter word breaks (e.g. "b usiness", "i nformation") in any field', () => {
    for (const list of [iso27001, iso27002, iso42001, ccop.requirements]) {
      expect(checkRequirementQuality(list)).toEqual([]);
    }
  });

  test('hyphenated line wraps are rejoined ("development", not "develop ment")', () => {
    const text = JSON.stringify([iso27001, iso27002, iso42001, ccop.requirements]);
    expect(text).not.toMatch(/develop ment|informa tion|organiza tion/);
  });
});

describe('Defect 5 - informational and structural CCoP records are not assessable', () => {
  test('headings and informational provisions in Section 1 are not assessable', () => {
    for (const clause of ['1.1', '1.1.1', '1.2', '1.2.1']) {
      expect(find(ccop.requirements, clause).is_assessable).toBe(false);
    }
    expect(find(ccop.requirements, '1.1').requirement_type).toBe('heading');
    expect(find(ccop.requirements, '1.1.1').requirement_type).toBe('informational');
  });

  test('Section 1 is not excluded wholesale: genuine obligations remain assessable', () => {
    const assessable = ccop.requirements.filter(r => r.clause_number.startsWith('1.') && r.is_assessable).map(r => r.clause_number);
    expect(assessable).toEqual(expect.arrayContaining(['1.4.3', '1.4.4']));
  });

  test('every heading is non-assessable and every other section keeps its obligations assessable', () => {
    expect(ccop.requirements.filter(r => r.requirement_type === 'heading').every(r => !r.is_assessable)).toBe(true);
    const outside = ccop.requirements.filter(r => !r.clause_number.startsWith('1.') && r.requirement_type !== 'heading');
    expect(outside.filter(r => r.is_assessable).length).toBeGreaterThan(outside.length * 0.95);
  });

  test('no clause is silently dropped (the old parser lost 1.4.3, 1.6, 12.1, 12.2, 12.5, 12.6)', () => {
    const ids = ccop.requirements.map(r => r.clause_number);
    for (const clause of ['1.4.3', '1.6', '12.1', '12.2', '12.5', '12.6', '3.2.1']) expect(ids).toContain(clause);
    expect(findSequenceGaps(ids)).toEqual([]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test('CCoP chapters 1-12 are level-1 headings that their sections point to', () => {
    const chapters = ccop.requirements.filter(r => r.requirement_level === 1);
    expect(chapters.map(r => r.clause_number)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12']);
    expect(chapters.every(r => r.requirement_type === 'heading' && !r.is_assessable)).toBe(true);
    expect(find(ccop.requirements, '5').title).toBe('Protection Requirements');
    expect(find(ccop.requirements, '10').title).toBe('Operational Technology (OT) Security Requirements');
    expect(find(ccop.requirements, '12').title).toBe('Securing CII Interconnected Systems');
    expect(find(ccop.requirements, '5.1').parent_clause).toBe('5');
    const ids = ccop.requirements.map(r => r.clause_number);
    expect(ids.indexOf('5')).toBe(ids.indexOf('5.1') - 1);
  });

  test('CCoP provisions take their section heading as title and keep their text as the statement', () => {
    const provision = find(ccop.requirements, '8.1.2');
    expect(provision.title).toBe('Backup and Restoration Plan');
    expect(provision.requirement_statement).toMatch(/^The CIIO shall/);
  });
});

describe('Defect 6 - clause content is structured, not one text block', () => {
  test('a 27002 control keeps statement, purpose, attributes and guidance in separate fields', () => {
    const control = find(iso27002, '5.1');
    expect(control.requirement_statement).toBeTruthy();
    expect(control.purpose).toBeTruthy();
    expect(Object.keys(control.attributes || {})).toEqual(expect.arrayContaining(['control_type', 'information_security_properties', 'cybersecurity_concepts', 'operational_capabilities', 'security_domains']));
    expect((control.guidance || []).map(g => g.guidance_type)).toContain('implementation_guidance');
    expect(control.requirement_statement).not.toMatch(/Purpose|Guidance|Control type|#Preventive/);
    expect(checkIso27002(iso27002).problems).toEqual([]);
  });

  test('page headers, licence watermarks and copyright footers never reach the stored text', () => {
    const text = JSON.stringify([iso27001, iso27002, iso42001, ccop.requirements]);
    expect(text).not.toMatch(/ISO\/IEC 27001:2022\(E\)|ISO\/IEC 27002:2022\(E\)|ISO\/IEC 42001:2023\(E\)/);
    expect(text).not.toMatch(/--``|,`,`|All rights reserved/);
  });

  test('list items survive as separate lines inside a statement', () => {
    const statement = find(iso42001, '6.1.2').requirement_statement || '';
    expect(statement).toMatch(/\n[a-z]\) /);
  });
});
