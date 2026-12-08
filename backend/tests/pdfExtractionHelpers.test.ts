import { assembleParagraphs, buildVocabulary, joinWrappedLines, normalizeExtractedText } from '../src/services/pdfExtractionService';
import { checkRequirementQuality, splitNotes, StructuredRequirement } from '../src/services/isoStructuredParsers';
import { classifyCcopProvision, findSequenceGaps } from '../src/services/ccopStructuredParser';

describe('PDF extraction helpers', () => {
  test('hyphenated line wraps are closed when the joined word exists elsewhere in the document', () => {
    const vocabulary = buildVocabulary(['the development of controls', 'individuals shall comply']);
    expect(joinWrappedLines(['a policy for the develop-', 'ment or use of controls'], vocabulary)).toEqual(['a policy for the development or use of controls']);
  });

  test('a genuine compound keeps its hyphen when the hyphenated form appears elsewhere', () => {
    const vocabulary = buildVocabulary(['topic-specific policies apply']);
    expect(joinWrappedLines(['topic-', 'specific policies'], vocabulary)).toEqual(['topic-specific policies']);
  });

  test('lines that do not end in a hyphen are never merged', () => {
    expect(joinWrappedLines(['first line', 'second line'], new Set())).toEqual(['first line', 'second line']);
  });

  test('normalisation removes licence watermarks, zero-width characters and ligatures', () => {
    expect(normalizeExtractedText('--``,,,,``,`,`,`,`,,`,-`-`,,`---9.3.1 \u200bGeneral')).toBe('9.3.1 General');
    expect(normalizeExtractedText('\ufb01nal')).toBe('final');
  });

  test('list items stay on their own lines and wrapped lines join their item', () => {
    const lines = [
      { text: 'The organization shall:', gapBefore: 999, fontSize: 11 },
      { text: 'a) establish an AI policy;', gapBefore: 20, fontSize: 11 },
      { text: 'b) review it at planned', gapBefore: 20, fontSize: 11 },
      { text: 'intervals.', gapBefore: 12, fontSize: 11 }
    ];
    expect(assembleParagraphs(lines)).toBe('The organization shall:\na) establish an AI policy;\nb) review it at planned intervals.');
  });

  test('an unfinished sentence continues across a page break; a finished one starts a new paragraph', () => {
    expect(assembleParagraphs([
      { text: 'The policy shall be', gapBefore: 999, fontSize: 11 },
      { text: 'approved by management.', gapBefore: 999, fontSize: 11 }
    ])).toBe('The policy shall be approved by management.');
    expect(assembleParagraphs([
      { text: 'First paragraph.', gapBefore: 999, fontSize: 11 },
      { text: 'Second paragraph.', gapBefore: 999, fontSize: 11 }
    ])).toBe('First paragraph.\n\nSecond paragraph.');
  });

  test('NOTE paragraphs, including their list items, are separated from the normative statement', () => {
    const { statement, notes } = splitNotes('The organization shall define roles.\n\nNOTE 1 Roles can include:\n— providers;\n— users.\n\nThe organization shall keep records.');
    expect(statement).toBe('The organization shall define roles.\n\nThe organization shall keep records.');
    expect(notes).toEqual(['NOTE 1 Roles can include:\n— providers;\n— users.']);
  });
});

describe('Extraction quality gate', () => {
  const record = (overrides: Partial<StructuredRequirement>): StructuredRequirement => ({
    clause_number: 'X.1', title: 'AI policy', requirement_statement: 'The organization shall document an AI policy.',
    description: 'The organization shall document an AI policy.', requirement_type: 'control', is_assessable: true, ...overrides
  });

  test('accepts a clean record', () => {
    expect(checkRequirementQuality([record({})])).toEqual([]);
  });

  test('rejects the broken word spacing reported in the defect list', () => {
    for (const broken of ['b usiness strategy', 'r egulations apply', 't he current state', 'd efinition of terms', 'i nformation security']) {
      expect(checkRequirementQuality([record({ requirement_statement: `The ${broken} shall be reviewed.` })]).length).toBeGreaterThan(0);
    }
  });

  test('does not flag legitimate single letters ("a policy", "Annex B provides", possessive s)', () => {
    expect(checkRequirementQuality([record({ requirement_statement: "Annex B provides a policy for the CIIO's enterprise network." })])).toEqual([]);
  });

  test('rejects a title that carries requirement wording or is far too long', () => {
    expect(checkRequirementQuality([record({ title: 'AI policy The organization shall document an AI policy' })]).length).toBeGreaterThan(0);
    expect(checkRequirementQuality([record({ title: 'x'.repeat(200) })]).length).toBeGreaterThan(0);
  });

  test('rejects an assessable record with no statement', () => {
    expect(checkRequirementQuality([record({ requirement_statement: null })]).length).toBeGreaterThan(0);
  });
});

describe('CCoP assessability rules', () => {
  test('Section 1 provisions about the Code itself are informational', () => {
    expect(classifyCcopProvision('1.2.2', 'A reference in this Code to a "clause" shall, unless otherwise stated, mean a clause.', {}).is_assessable).toBe(false);
    expect(classifyCcopProvision('1.6.3', 'Any waiver, if granted by the Commissioner, shall be subject to terms.', {}).is_assessable).toBe(false);
  });

  test('a Section 1 obligation on the CIIO stays assessable', () => {
    const result = classifyCcopProvision('1.4.3', 'As this Code may be updated periodically, the CIIO shall ensure compliance with each release.', {});
    expect(result.is_assessable).toBe(true);
    expect(result.requirement_type).toBe('obligation');
  });

  test('text without obligation wording is informational', () => {
    expect(classifyCcopProvision('2.1.3', 'The Commissioner may require the CIIO to submit a report.', {}).is_assessable).toBe(false);
  });

  test('outside Section 1 the structural-subject rule does not apply', () => {
    expect(classifyCcopProvision('5.2.1', 'Security provisions of the CII shall be reviewed annually.', {}).is_assessable).toBe(true);
  });

  test('a reviewed override wins over the rules and records its reason', () => {
    const result = classifyCcopProvision('1.4.1', 'The CIIO must comply with this Code.', { '1.4.1': { requirement_type: 'informational', is_assessable: false, reason: 'Legal-effect statement.' } });
    expect(result).toMatchObject({ is_assessable: false, basis: 'override', reason: 'Legal-effect statement.' });
  });

  test('a hole in a clause sequence is reported, so a dropped clause cannot go unnoticed', () => {
    expect(findSequenceGaps(['1.4.1', '1.4.2', '1.4.4', '1.5.1'])).toEqual(['1.4.3']);
    expect(findSequenceGaps(['3.2.1', '3.2.2', '3.2.3'])).toEqual([]);
  });
});
