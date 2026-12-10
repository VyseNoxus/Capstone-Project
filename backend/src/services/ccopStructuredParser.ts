/**
 * Structured parser for the Cybersecurity Code of Practice (CCoP).
 *
 * CCoP is organised as numbered chapters ("5 PROTECTION REQUIREMENTS"), numbered level-2 headings ("8.1 Backup and Restoration Plan", often with a
 * short preamble) and numbered level-3 provisions ("8.1.1 The CIIO shall ..."). The provisions have
 * no title of their own, so they take their heading as the title and keep their text as the
 * requirement statement; the two are never mixed.
 *
 * Whether a provision can be assessed on its own is decided here:
 *   - headings are structural and not assessable;
 *   - provisions without obligation wording are informational;
 *   - in Section 1 (where the Code defines its own citation, interpretation, scope and legal
 *     effect) provisions whose subject is the Code itself or the regulator are informational;
 *   - a reviewed override file can correct any individual call and must state its reason.
 * Obligations that sit inside Section 1 (for example "the CIIO shall ensure compliance with each
 * release") stay assessable, so Section 1 is never excluded wholesale.
 */
import { PdfItem, PdfLineItem, assembleParagraphs } from './pdfExtractionService';
import { RequirementType, StructuredRequirement } from './isoStructuredParsers';

export interface CcopOverride {
  requirement_type: RequirementType;
  is_assessable: boolean;
  reason: string;
}

export interface CcopClassification {
  clause_number: string;
  title: string;
  requirement_type: RequirementType;
  is_assessable: boolean;
  basis: 'structure' | 'rule' | 'override';
  reason: string;
}

const OBLIGATION_WORDING = /\b(shall|must|is required to|are required to|should)\b/i;

/** Section 1 provisions whose grammatical subject is the Code itself or the regulator describe the Code; they do not impose a duty on the CIIO. */
const STRUCTURAL_SUBJECT = new RegExp(
  '^(?:For [A-Za-z ]+,\\s*)?(?:Unless otherwise stated,\\s*)?(?:'
  + 'This Code|In this Code|A reference in this Code|Clauses in this Code|The provisions of this Code|'
  + 'Use of the singular|The Previous Version|If any provision of this Code|Where the provisions specified|'
  + 'The Commissioner|Any waiver|A CIIO can request|The CIIO[’\']s obligations'
  + ')\\b',
  'i'
);

/** Words kept upper case when a chapter title is converted from the PDF's all-caps form. */
const CHAPTER_ACRONYMS = new Set(['CII', 'OT', 'IT', 'DNS', 'DNSSEC']);
const SMALL_WORDS = new Set(['and', 'of', 'the', 'for', 'in', 'to', 'or']);

/** "OPERATIONAL TECHNOLOGY (OT) SECURITY REQUIREMENTS" -> "Operational Technology (OT) Security Requirements" */
export const chapterTitleCase = (text: string): string => text.trim().split(/\s+/).map((word, index) => word.split('-').map(part => {
  const bare = part.replace(/[^A-Za-z]/g, '');
  if (CHAPTER_ACRONYMS.has(bare)) return part;
  const lower = part.toLowerCase();
  if (index > 0 && SMALL_WORDS.has(lower)) return lower;
  return lower.replace(/[a-z]/, letter => letter.toUpperCase());
}).join('-')).join(' ');

const clauseKey = (clause: string): number[] => clause.split('.').map(Number);
const isAfter = (candidate: number[], previous: number[] | null): boolean => {
  if (!previous) return true;
  for (let index = 0; index < Math.max(candidate.length, previous.length); index++) {
    const a = candidate[index] ?? -1;
    const b = previous[index] ?? -1;
    if (a !== b) return a > b;
  }
  return false;
};

export const classifyCcopProvision = (
  clause: string,
  statement: string,
  overrides: Record<string, CcopOverride>
): { requirement_type: RequirementType; is_assessable: boolean; basis: CcopClassification['basis']; reason: string } => {
  const override = overrides[clause];
  if (override) return { requirement_type: override.requirement_type, is_assessable: override.is_assessable, basis: 'override', reason: override.reason };

  const inSectionOne = clause.startsWith('1.');
  if (!OBLIGATION_WORDING.test(statement)) {
    return { requirement_type: 'informational', is_assessable: false, basis: 'rule', reason: 'No obligation wording (shall / must / is required to).' };
  }
  if (inSectionOne && STRUCTURAL_SUBJECT.test(statement.trim())) {
    return { requirement_type: 'informational', is_assessable: false, basis: 'rule', reason: 'Section 1 provision whose subject is the Code or the regulator: citation, interpretation, scope or legal effect.' };
  }
  return { requirement_type: 'obligation', is_assessable: true, basis: 'rule', reason: 'States an obligation.' };
};

export const parseCcop = (
  items: PdfItem[],
  overrides: Record<string, CcopOverride> = {}
): { requirements: StructuredRequirement[]; classification: CcopClassification[] } => {
  const start = items.findIndex(item => item.kind === 'line' && /^1\.1\s+Citation and Commencement/i.test(item.text));
  if (start < 0) throw new Error('CCoP: clause 1.1 "Citation and Commencement" not found');

  interface Heading { index: number; clause: string; rest: string; page: number; fontSize: number; }
  const headings: Heading[] = [];
  let previous: number[] | null = null;
  items.slice(start).forEach((item, offset) => {
    if (item.kind !== 'line') return;
    const match = item.text.match(/^(\d{1,2}(?:\.\d{1,2}){1,2})\.?\s+(\S.*)$/);
    if (!match || /\.0$/.test(match[1])) return;
    const key = clauseKey(match[1]);
    if (!isAfter(key, previous)) return;
    previous = key;
    headings.push({ index: start + offset, clause: match[1], rest: match[2].trim(), page: item.page, fontSize: item.fontSize });
  });

  // Chapter titles ("5 PROTECTION REQUIREMENTS") are all-caps lines that come before the chapter's
  // first numbered heading. The last such line before x.1 is the body heading, not a contents entry.
  const chapterTitle = new Map<string, { title: string; page: number }>();
  headings.filter(heading => heading.clause.split('.').length === 2 && heading.clause.endsWith('.1')).forEach(first => {
    const chapter = first.clause.split('.')[0];
    for (let index = first.index - 1; index >= 0; index--) {
      const item = items[index];
      if (item.kind !== 'line') continue;
      const match = item.text.trim().match(/^(\d{1,2})\s+([A-Z][A-Z0-9 &(),'’-]{2,})$/);
      if (match && match[1] === chapter) { chapterTitle.set(chapter, { title: chapterTitleCase(match[2]), page: item.page }); break; }
    }
  });

  const titleOfHeading = new Map<string, string>();
  headings.filter(heading => heading.clause.split('.').length === 2).forEach(heading => titleOfHeading.set(heading.clause, heading.rest));

  const requirements: StructuredRequirement[] = [];
  const classification: CcopClassification[] = [];

  headings.forEach((heading, position) => {
    const endIndex = headings[position + 1]?.index ?? items.length;
    const body = items.slice(heading.index + 1, endIndex).map(item => (item.kind === 'line'
      ? { text: item.text, gapBefore: item.gapBefore, fontSize: item.fontSize }
      : { text: item.cells.filter(Boolean).join(' | '), gapBefore: 21, fontSize: item.fontSize }));
    const depth = heading.clause.split('.').length;
    const section = heading.clause.split('.')[0];
    const parent = heading.clause.split('.').slice(0, -1).join('.');

    if (depth === 2 && chapterTitle.has(section) && !requirements.some(r => r.clause_number === section)) {
      const chapter = chapterTitle.get(section)!;
      requirements.push({
        clause_number: section,
        title: chapter.title,
        requirement_statement: null,
        description: chapter.title,
        category: 'CCoP Controls',
        subcategory: `Section ${section}`,
        section_reference: section,
        section_title: chapter.title,
        requirement_level: 1,
        requirement_type: 'heading',
        is_assessable: false,
        parent_clause: null,
        source_page: chapter.page,
        guidance: []
      });
      classification.push({ clause_number: section, title: chapter.title, requirement_type: 'heading', is_assessable: false, basis: 'structure', reason: 'Chapter heading; its sections are assessed individually.' });
    }

    if (depth === 2) {
      const preamble = body.length ? assembleParagraphs(body) : '';
      requirements.push({
        clause_number: heading.clause,
        title: heading.rest,
        requirement_statement: null,
        description: preamble || heading.rest,
        purpose: preamble || null,
        category: 'CCoP Controls',
        subcategory: `Section ${section}`,
        section_reference: heading.clause,
        section_title: heading.rest,
        requirement_level: 2,
        requirement_type: 'heading',
        is_assessable: false,
        parent_clause: chapterTitle.has(section) ? section : null,
        source_page: heading.page,
        guidance: []
      });
      classification.push({ clause_number: heading.clause, title: heading.rest, requirement_type: 'heading', is_assessable: false, basis: 'structure', reason: 'Section heading; its provisions are assessed individually.' });
      return;
    }

    const statement = assembleParagraphs([{ text: heading.rest, gapBefore: 0, fontSize: heading.fontSize }, ...body]);
    const title = titleOfHeading.get(parent) || heading.rest.slice(0, 80);
    const decision = classifyCcopProvision(heading.clause, statement, overrides);
    requirements.push({
      clause_number: heading.clause,
      title,
      requirement_statement: statement,
      description: statement,
      category: 'CCoP Controls',
      subcategory: `Section ${section}`,
      section_reference: parent,
      section_title: titleOfHeading.get(parent),
      requirement_level: depth,
      requirement_type: decision.requirement_type,
      is_assessable: decision.is_assessable,
      parent_clause: titleOfHeading.has(parent) ? parent : null,
      source_page: heading.page,
      guidance: []
    });
    classification.push({ clause_number: heading.clause, title, requirement_type: decision.requirement_type, is_assessable: decision.is_assessable, basis: decision.basis, reason: decision.reason });
  });

  return { requirements, classification };
};

/** Children of each parent should be numbered 1..n without holes; a hole means a clause was dropped. */
export const findSequenceGaps = (clauseNumbers: string[]): string[] => {
  const children = new Map<string, number[]>();
  for (const clause of clauseNumbers) {
    const parts = clause.split('.');
    if (parts.length < 2) continue;
    const parent = parts.slice(0, -1).join('.');
    children.set(parent, [...(children.get(parent) || []), Number(parts[parts.length - 1])]);
  }
  const gaps: string[] = [];
  children.forEach((numbers, parent) => {
    const present = new Set(numbers);
    for (let expected = 1; expected <= Math.max(...numbers); expected++) {
      if (!present.has(expected)) gaps.push(`${parent}.${expected}`);
    }
  });
  return gaps.sort((a, b) => clauseKey(a).join('.').localeCompare(clauseKey(b).join('.'), undefined, { numeric: true }));
};

export type { PdfLineItem };
