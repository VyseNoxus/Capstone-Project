import { PdfItem, PdfLineItem } from './pdfExtractionService';
import { StructuredRequirement } from './isoStructuredParsers';

/**
 * NIST Cybersecurity Framework 2.0 (NIST CSWP 29), Appendix A "CSF Core".
 *
 * The core is laid out as an outline:
 *   GOVERN (GV): <function description>
 *   • Organizational Context (GV.OC): <category description>
 *   o GV.OC-01: <subcategory outcome>
 * with wrapped lines continuing the entry above them. Functions and categories become headings;
 * subcategories are the assessable outcomes, each under its category.
 */
const FUNCTION_RE = /^(GOVERN|IDENTIFY|PROTECT|DETECT|RESPOND|RECOVER)\s*\(([A-Z]{2})\):\s*(.*)$/;
const CATEGORY_RE = /^[•●▪◦]\s*(.+?)\s*\(([A-Z]{2}\.[A-Z]{2,3})\):\s*(.*)$/;
const SUBCATEGORY_RE = /^(?:[o•●▪◦-]\s+)?([A-Z]{2}\.[A-Z]{2,3}-\d{2}):\s*(.*)$/;
const END_RE = /^Appendix\s+[B-Z]\b/i;

const titleCase = (value: string) => value.charAt(0) + value.slice(1).toLowerCase();
/** The title column holds 255 characters; longer outcomes are cut at a word. */
const titleFrom = (statement: string) => (statement.length <= 255 ? statement : `${statement.slice(0, 254).replace(/\s+\S*$/, '')}…`);
const tidy = (value: string) => value.replace(/\s+/g, ' ').replace(/\s+([,.;:])/g, '$1').trim();

export const parseNistCsf = (items: PdfItem[]): StructuredRequirement[] => {
  const lines = items.filter((item): item is PdfLineItem => item.kind === 'line');
  const start = lines.findIndex(line => FUNCTION_RE.test(line.text.trim()));
  if (start < 0) return [];

  const requirements: StructuredRequirement[] = [];
  let current: StructuredRequirement | null = null;
  let currentFunction: StructuredRequirement | null = null;
  let currentCategory: StructuredRequirement | null = null;
  const seen = new Set<string>();

  const push = (requirement: StructuredRequirement) => {
    if (seen.has(requirement.clause_number)) { current = null; return; }
    seen.add(requirement.clause_number);
    requirements.push(requirement);
    current = requirement;
  };

  for (const line of lines.slice(start)) {
    const text = line.text.trim();
    if (!text) continue;
    if (END_RE.test(text)) break;

    let match = text.match(FUNCTION_RE);
    if (match) {
      const name = titleCase(match[1]);
      currentFunction = {
        clause_number: match[2], title: `${name} (${match[2]})`, requirement_statement: null,
        description: match[3], objective: match[3] || null, category: name,
        section_reference: match[2], section_title: name, requirement_level: 1,
        requirement_type: 'heading', is_assessable: false, parent_clause: null, source_page: line.page
      };
      currentCategory = null;
      push(currentFunction);
      continue;
    }

    match = text.match(CATEGORY_RE);
    if (match && currentFunction) {
      currentCategory = {
        clause_number: match[2], title: tidy(match[1]), requirement_statement: null,
        description: match[3], objective: match[3] || null,
        category: currentFunction.category, subcategory: tidy(match[1]),
        // A category heads its own section (like ISO clause "4" over 4.1 to 4.4).
        section_reference: match[2], section_title: tidy(match[1]),
        requirement_level: 2, requirement_type: 'heading', is_assessable: false,
        parent_clause: currentFunction.clause_number, source_page: line.page
      };
      push(currentCategory);
      continue;
    }

    match = text.match(SUBCATEGORY_RE);
    if (match && currentCategory) {
      push({
        clause_number: match[1], title: match[1], requirement_statement: match[2],
        description: match[2], category: currentCategory.category, subcategory: currentCategory.title,
        section_reference: currentCategory.clause_number, section_title: currentCategory.title,
        requirement_level: 3, requirement_type: 'control', is_assessable: true,
        parent_clause: currentCategory.clause_number, source_page: line.page
      });
      continue;
    }

    // A wrapped line continues whatever entry came before it.
    const entry = current as StructuredRequirement | null;
    if (!entry) continue;
    if (entry.is_assessable) {
      entry.requirement_statement = `${entry.requirement_statement || ''} ${text}`;
      entry.description = entry.requirement_statement;
    } else {
      entry.objective = `${entry.objective || ''} ${text}`;
      entry.description = entry.objective;
    }
  }

  for (const requirement of requirements) {
    if (requirement.requirement_statement) requirement.requirement_statement = tidy(requirement.requirement_statement);
    if (requirement.objective) requirement.objective = tidy(requirement.objective);
    requirement.description = tidy(requirement.requirement_statement || requirement.objective || requirement.title);
    // NIST outcomes have no title of their own, so the outcome is the title.
    if (requirement.is_assessable && requirement.requirement_statement) requirement.title = titleFrom(requirement.requirement_statement);
  }
  return requirements;
};

/**
 * NIST AI Risk Management Framework 1.0 (NIST AI 100-1), Tables 1 to 4: GOVERN, MAP, MEASURE and
 * MANAGE categories ("GOVERN 1") with their subcategories ("GOVERN 1.1: ...").
 *
 * The tables have two columns (category on the left, subcategories on the right). Table rows keep
 * their cells apart, so the left cell is dropped; where the PDF merges both columns into one line,
 * a few left-column words can remain in a statement, which is why the import asks for review.
 */
const RMF_FUNCTIONS = ['GOVERN', 'MAP', 'MEASURE', 'MANAGE'] as const;
const RMF_SUB_RE = /\b(GOVERN|MAP|MEASURE|MANAGE)\s(\d{1,2})\.(\d{1,2}):\s*/g;
const RMF_CATEGORY_LABEL_RE = /\b(?:GOVERN|MAP|MEASURE|MANAGE)\s\d{1,2}:(?!\d)/g;

export const parseNistAiRmf = (items: PdfItem[]): StructuredRequirement[] => {
  const first = items.findIndex(item => (item.kind === 'line' ? item.text : item.cells.join(' ')).includes('GOVERN 1.1:'));
  if (first < 0) return [];

  // Gather the table text, keeping only the subcategory column of table rows.
  const chunks: Array<{ text: string; page: number }> = [];
  let seenManage = false;
  for (const item of items.slice(first)) {
    const text = item.kind === 'line'
      ? item.text
      : item.cells.filter((cell, index) => index > 0 || RMF_SUB_RE.test(cell)).filter(Boolean).join(' ');
    RMF_SUB_RE.lastIndex = 0;
    if (/MANAGE\s\d/.test(text)) seenManage = true;
    // The core ends at the next numbered part or appendix after the MANAGE table.
    if (seenManage && item.kind === 'line' && /^(?:\d{1,2}\.\s+[A-Z]|Appendix\s+[A-Z])/.test(text.trim())) break;
    if (/^Table\s+\d+:/i.test(text.trim())) continue;
    chunks.push({ text, page: item.page });
  }

  // Split the joined text at each subcategory ID, remembering which page each ID was on.
  let joined = '';
  const pageAt: Array<{ offset: number; page: number }> = [];
  for (const chunk of chunks) {
    pageAt.push({ offset: joined.length, page: chunk.page });
    joined += `${chunk.text.replace(/-\s*$/, '-')} `;
  }
  const pageOf = (offset: number) => [...pageAt].reverse().find(entry => entry.offset <= offset)?.page;

  const matches = [...joined.matchAll(RMF_SUB_RE)];
  const requirements: StructuredRequirement[] = [];
  const seen = new Set<string>();
  const categories = new Set<string>();
  matches.forEach((match, index) => {
    const fn = match[1];
    const category = `${fn} ${match[2]}`;
    const id = `${category}.${match[3]}`;
    if (seen.has(id)) return;
    const end = index + 1 < matches.length ? matches[index + 1].index! : joined.length;
    const statement = tidy(joined.slice(match.index! + match[0].length, end)
      .replace(RMF_CATEGORY_LABEL_RE, ' ')
      .replace(/Continued on next page|\bPage \d+\b|\bCategories Subcategories\b/g, ' ')
      .replace(/(\w)-\s+(\w)/g, '$1$2'));
    if (!statement) return;
    const name = titleCase(fn);
    if (!categories.has(fn)) {
      categories.add(fn);
      requirements.push({
        clause_number: fn, title: name, requirement_statement: null, description: name, category: name,
        section_reference: fn, section_title: name, requirement_level: 1, requirement_type: 'heading',
        is_assessable: false, parent_clause: null, source_page: pageOf(match.index!)
      });
    }
    if (!categories.has(category)) {
      categories.add(category);
      requirements.push({
        clause_number: category, title: `${name} ${match[2]}`, requirement_statement: null, description: `${name} ${match[2]}`,
        category: name, section_reference: category, section_title: `${name} ${match[2]}`, requirement_level: 2, requirement_type: 'heading',
        is_assessable: false, parent_clause: fn, source_page: pageOf(match.index!)
      });
    }
    seen.add(id);
    requirements.push({
      clause_number: id, title: titleFrom(statement),
      requirement_statement: statement, description: statement, category: name, subcategory: `${name} ${match[2]}`,
      section_reference: category, section_title: `${name} ${match[2]}`, requirement_level: 3, requirement_type: 'control',
      is_assessable: true, parent_clause: category, source_page: pageOf(match.index!)
    });
  });
  // Only a document with all four functions is the AI RMF core.
  return RMF_FUNCTIONS.every(fn => categories.has(fn)) ? requirements : [];
};
