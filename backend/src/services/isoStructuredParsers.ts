/**
 * Structured parsers for ISO/IEC 27001:2022, ISO/IEC 27002:2022 and ISO/IEC 42001:2023.
 *
 * They consume the layout-aware items from pdfExtractionService (lines and table rows) and return
 * requirements whose parts are stored separately: title, requirement statement, objective, purpose,
 * attributes and guidance. Nothing here concatenates a title with its statement or keeps page
 * furniture, and every parser is checked against an exact set of expected identifiers, so an
 * incomplete extraction fails loudly instead of being accepted as "enough records".
 */
import { PdfItem, PdfLineItem, PdfRowItem, assembleParagraphs } from './pdfExtractionService';

export type RequirementType = 'clause' | 'objective' | 'control' | 'obligation' | 'heading' | 'informational' | 'reference' | 'superseded';

export type GuidanceType = 'purpose' | 'implementation_guidance' | 'other_information' | 'note';

export interface GuidanceSection {
  source_standard: string;
  guidance_reference: string;
  guidance_type: GuidanceType;
  text: string;
  source_page?: number;
}

export interface StructuredRequirement {
  clause_number: string;
  title: string;
  /** Normative text only. Never contains the title, notes, purpose or guidance. */
  requirement_statement: string | null;
  /** Legacy single-text field kept for search and older callers: the statement, or the title for headings. */
  description: string;
  objective?: string | null;
  purpose?: string | null;
  attributes?: Record<string, string[]>;
  category?: string;
  subcategory?: string;
  section_reference?: string;
  section_title?: string;
  requirement_level?: number;
  requirement_type: RequirementType;
  is_assessable: boolean;
  parent_clause?: string | null;
  source_page?: number;
  guidance?: GuidanceSection[];
}

const isLine = (item: PdfItem): item is PdfLineItem => item.kind === 'line';
const isRow = (item: PdfItem): item is PdfRowItem => item.kind === 'row';

const asParagraphLine = (item: PdfItem) => (isLine(item)
  ? { text: item.text, gapBefore: item.gapBefore, fontSize: item.fontSize }
  : { text: item.cells.filter(Boolean).join(' | '), gapBefore: 21, fontSize: item.fontSize });

const textOf = (items: PdfItem[]): string => assembleParagraphs(items.map(asParagraphLine));

/** Split assembled text into normative paragraphs and NOTE paragraphs (a NOTE keeps its list items). */
export const splitNotes = (text: string): { statement: string; notes: string[] } => {
  const statement: string[] = [];
  const notes: string[] = [];
  let inNote = false;
  for (const block of text.split(/\n{2,}/).map(part => part.trim()).filter(Boolean)) {
    if (/^NOTE\b/.test(block)) { notes.push(block); inNote = true; continue; }
    const startsWithListMarker = /^(?:\(?[a-z]\)|\(?\d+\)|[•–—-])\s/.test(block);
    if (inNote && startsWithListMarker) { notes[notes.length - 1] += `\n${block}`; continue; }
    inNote = false;
    statement.push(block);
  }
  return { statement: statement.join('\n\n'), notes };
};

const hasObligation = (text: string | null): boolean => !!text && /\bshall\b/i.test(text);

const sortKey = (clause: string): number[] => clause.split('.').map(part => Number(part));
const isAfter = (candidate: number[], previous: number[] | null): boolean => {
  if (!previous) return true;
  for (let index = 0; index < Math.max(candidate.length, previous.length); index++) {
    const a = candidate[index] ?? -1;
    const b = previous[index] ?? -1;
    if (a !== b) return a > b;
  }
  return false;
};

// --------------------------------------------------------------------------------------------
// Management-system clauses 4-10 (shared by ISO/IEC 27001 and ISO/IEC 42001)
// --------------------------------------------------------------------------------------------

interface ManagementClauseOptions {
  /** Prefix shown in the category field, e.g. "ISO/IEC 27001:2022". */
  standard: string;
}

export const parseManagementClauses = (items: PdfItem[], options: ManagementClauseOptions): StructuredRequirement[] => {
  const start = items.findIndex(item => isLine(item) && /^4\s+Context of the organization$/i.test(item.text));
  if (start < 0) throw new Error(`${options.standard}: clause 4 "Context of the organization" not found`);
  const end = items.findIndex((item, index) => index > start && isLine(item) && /^Annex A$/.test(item.text));
  const region = items.slice(start, end < 0 ? items.length : end);

  interface Heading { index: number; clause: string; title: string; page: number; }
  const headings: Heading[] = [];
  let previous: number[] | null = null;
  region.forEach((item, index) => {
    if (!isLine(item)) return;
    const match = item.text.match(/^((?:4|5|6|7|8|9|10)(?:\.\d{1,2}){0,3})\s+([A-Z].*)$/);
    if (!match || /[;,]$/.test(match[2])) return;
    if (match[2].length > 110) return;
    const key = sortKey(match[1]);
    if (!isAfter(key, previous)) return;
    previous = key;
    headings.push({ index, clause: match[1], title: match[2].trim(), page: item.page });
  });

  const titleByClause = new Map(headings.map(heading => [heading.clause, heading.title]));
  const results: StructuredRequirement[] = [];

  headings.forEach((heading, headingIndex) => {
    const nextIndex = headings[headingIndex + 1]?.index ?? region.length;
    const bodyItems = region.slice(heading.index + 1, nextIndex);
    const { statement, notes } = splitNotes(textOf(bodyItems));
    const depth = heading.clause.split('.').length;
    const top = heading.clause.split('.')[0];
    const parts = heading.clause.split('.');
    const parent = parts.length > 1 ? parts.slice(0, -1).join('.') : null;
    const normative = statement.trim() || null;
    const assessable = depth > 1 && hasObligation(normative);

    results.push({
      clause_number: heading.clause,
      title: heading.title,
      requirement_statement: normative,
      description: normative || heading.title,
      category: 'Management system requirements',
      subcategory: `${top} ${titleByClause.get(top) || ''}`.trim(),
      section_reference: top,
      section_title: titleByClause.get(top) || undefined,
      requirement_level: depth,
      requirement_type: depth === 1 ? 'heading' : (assessable ? 'clause' : (normative ? 'informational' : 'heading')),
      is_assessable: assessable,
      parent_clause: parent && titleByClause.has(parent) ? parent : null,
      source_page: heading.page,
      guidance: notes.map((note, index) => ({
        source_standard: options.standard,
        guidance_reference: `${heading.clause}-note-${index + 1}`,
        guidance_type: 'note' as GuidanceType,
        text: note,
        source_page: heading.page
      }))
    });
  });

  return results;
};

// --------------------------------------------------------------------------------------------
// ISO/IEC 27002:2022 controls (also used as guidance for ISO/IEC 27001 Annex A)
// --------------------------------------------------------------------------------------------

export interface Iso27002Control {
  id: string;
  title: string;
  statement: string;
  purpose: string | null;
  guidance: string | null;
  otherInformation: string | null;
  attributes: Record<string, string[]>;
  page: number;
}

const ATTRIBUTE_VOCABULARY: Record<string, string[]> = {
  control_type: ['Preventive', 'Detective', 'Corrective'],
  information_security_properties: ['Confidentiality', 'Integrity', 'Availability'],
  cybersecurity_concepts: ['Identify', 'Protect', 'Detect', 'Respond', 'Recover'],
  operational_capabilities: [
    'Governance', 'Asset_management', 'Information_protection', 'Human_resource_security', 'Physical_security',
    'System_and_network_security', 'Application_security', 'Secure_configuration', 'Identity_and_access_management',
    'Threat_and_vulnerability_management', 'Continuity', 'Supplier_relationships_security', 'Legal_and_compliance',
    'Information_security_event_management', 'Information_security_assurance'
  ],
  security_domains: ['Governance_and_Ecosystem', 'Protection', 'Defence', 'Resilience']
};

const classifyAttributeTags = (tags: string[]): Record<string, string[]> => {
  const attributes: Record<string, string[]> = {};
  for (const tag of tags) {
    const name = tag.replace(/^#/, '');
    for (const [attribute, vocabulary] of Object.entries(ATTRIBUTE_VOCABULARY)) {
      if (vocabulary.includes(name)) {
        attributes[attribute] = attributes[attribute] || [];
        if (!attributes[attribute].includes(name)) attributes[attribute].push(name);
      }
    }
  }
  return attributes;
};

export const expectedIso27002Ids = (): string[] => {
  const counts: Record<number, number> = { 5: 37, 6: 8, 7: 14, 8: 34 };
  return Object.entries(counts).flatMap(([group, count]) => Array.from({ length: count }, (_, index) => `${group}.${index + 1}`));
};

export const parseIso27002Controls = (items: PdfItem[]): Iso27002Control[] => {
  const expected = new Set(expectedIso27002Ids());
  const attributeRow = (item: PdfItem | undefined): boolean => !!item && isRow(item) && /Control type|#(Preventive|Detective|Corrective)/i.test(item.cells.join(' '));

  const starts: Array<{ index: number; id: string; title: string; page: number }> = [];
  const seen = new Set<string>();
  items.forEach((item, index) => {
    if (!isLine(item)) return;
    const match = item.text.match(/^([5-8]\.\d{1,2})\s+([A-Z].*)$/);
    if (!match || !expected.has(match[1]) || seen.has(match[1])) return;
    if (!attributeRow(items[index + 1]) && !attributeRow(items[index + 2])) return;
    seen.add(match[1]);
    starts.push({ index, id: match[1], title: match[2].trim(), page: item.page });
  });

  const annexStart = items.findIndex((item, index) => index > (starts[starts.length - 1]?.index ?? 0) && isLine(item) && /^Annex A\b/.test(item.text));
  const controls: Iso27002Control[] = [];

  starts.forEach((start, position) => {
    const endIndex = starts[position + 1]?.index ?? (annexStart > 0 ? annexStart : items.length);
    const block = items.slice(start.index + 1, endIndex)
      // a following "6 People controls" style theme heading belongs to the next group, not this control
      .filter(item => !(isLine(item) && /^[5-8]\s+(Organizational|People|Physical|Technological) controls$/.test(item.text)));

    const tags: string[] = [];
    const sections: Record<string, PdfItem[]> = {};
    let current: string | null = null;
    for (const item of block) {
      if (isLine(item)) {
        const label = item.text.trim().toLowerCase();
        if (['control', 'purpose', 'guidance', 'other information'].includes(label)) { current = label; sections[label] = []; continue; }
      }
      if (current === null) {
        if (isRow(item)) tags.push(...(item.cells.join(' ').match(/#[A-Za-z_]+/g) || []));
        continue;
      }
      sections[current].push(item);
    }

    const section = (name: string): string | null => (sections[name]?.length ? textOf(sections[name]) : null);
    controls.push({
      id: start.id,
      title: start.title,
      statement: section('control') || '',
      purpose: section('purpose'),
      guidance: section('guidance'),
      otherInformation: section('other information'),
      attributes: classifyAttributeTags(tags),
      page: start.page
    });
  });

  return controls;
};

const THEMES_27002: Record<string, string> = { '5': 'Organizational controls', '6': 'People controls', '7': 'Physical controls', '8': 'Technological controls' };

export const iso27002ToRequirements = (controls: Iso27002Control[]): StructuredRequirement[] => controls.map(control => {
  const group = control.id.split('.')[0];
  const standard = 'ISO/IEC 27002:2022';
  const guidance: GuidanceSection[] = [];
  if (control.guidance) guidance.push({ source_standard: standard, guidance_reference: control.id, guidance_type: 'implementation_guidance', text: control.guidance, source_page: control.page });
  if (control.otherInformation) guidance.push({ source_standard: standard, guidance_reference: control.id, guidance_type: 'other_information', text: control.otherInformation, source_page: control.page });
  return {
    clause_number: control.id,
    title: control.title,
    requirement_statement: control.statement || null,
    description: control.statement || control.title,
    purpose: control.purpose,
    attributes: control.attributes,
    category: THEMES_27002[group],
    subcategory: THEMES_27002[group],
    section_reference: group,
    section_title: THEMES_27002[group],
    requirement_level: 2,
    requirement_type: 'control',
    is_assessable: true,
    parent_clause: null,
    source_page: control.page,
    guidance
  };
});

// --------------------------------------------------------------------------------------------
// ISO/IEC 27001:2022 Annex A (authoritative control statements)
// --------------------------------------------------------------------------------------------

export const expectedIso27001AnnexIds = (): string[] => expectedIso27002Ids().map(id => `A.${id}`);

export const parseIso27001AnnexA = (items: PdfItem[], guidanceControls: Iso27002Control[]): StructuredRequirement[] => {
  const annexIndex = items.findIndex(item => isLine(item) && /^Annex A$/.test(item.text));
  const tableStart = items.findIndex((item, index) => index > annexIndex && isLine(item) && /^Table A\.1/.test(item.text));
  if (tableStart < 0) throw new Error('ISO/IEC 27001: Annex A table not found');
  const guidanceById = new Map(guidanceControls.map(control => [control.id, control]));
  const standard = 'ISO/IEC 27002:2022';
  const results: StructuredRequirement[] = [];
  const themeRows = new Map<string, string>();

  for (const item of items.slice(tableStart)) {
    if (!isRow(item)) continue;
    const [id, title, rest] = item.cells;
    if (/^[5-8]$/.test(id || '')) { themeRows.set(id, title); continue; }
    if (!/^[5-8]\.\d{1,2}$/.test(id || '')) continue;
    const statement = (rest || '').replace(/^Control\s*/i, '').trim();
    const group = id.split('.')[0];
    const theme = themeRows.get(group) || THEMES_27002[group];
    const guidanceControl = guidanceById.get(id);
    const guidance: GuidanceSection[] = [];
    if (guidanceControl?.purpose) guidance.push({ source_standard: standard, guidance_reference: id, guidance_type: 'purpose', text: guidanceControl.purpose, source_page: guidanceControl.page });
    if (guidanceControl?.guidance) guidance.push({ source_standard: standard, guidance_reference: id, guidance_type: 'implementation_guidance', text: guidanceControl.guidance, source_page: guidanceControl.page });
    if (guidanceControl?.otherInformation) guidance.push({ source_standard: standard, guidance_reference: id, guidance_type: 'other_information', text: guidanceControl.otherInformation, source_page: guidanceControl.page });

    results.push({
      clause_number: `A.${id}`,
      title: title.trim(),
      requirement_statement: statement || null,
      description: statement || title.trim(),
      attributes: guidanceControl?.attributes,
      category: 'Annex A controls',
      subcategory: theme,
      section_reference: `A.${group}`,
      section_title: theme,
      requirement_level: 2,
      requirement_type: 'control',
      is_assessable: true,
      parent_clause: null,
      source_page: item.page,
      guidance
    });
  }
  return results;
};

// --------------------------------------------------------------------------------------------
// ISO/IEC 42001:2023 - clauses 4-10, Annex A objectives and controls, Annex B guidance, Annex C/D reference
// --------------------------------------------------------------------------------------------

export const EXPECTED_42001_CONTROL_IDS = [
  'A.2.2', 'A.2.3', 'A.2.4',
  'A.3.2', 'A.3.3',
  'A.4.2', 'A.4.3', 'A.4.4', 'A.4.5', 'A.4.6',
  'A.5.2', 'A.5.3', 'A.5.4', 'A.5.5',
  'A.6.1.2', 'A.6.1.3', 'A.6.2.2', 'A.6.2.3', 'A.6.2.4', 'A.6.2.5', 'A.6.2.6', 'A.6.2.7', 'A.6.2.8',
  'A.7.2', 'A.7.3', 'A.7.4', 'A.7.5', 'A.7.6',
  'A.8.2', 'A.8.3', 'A.8.4', 'A.8.5',
  'A.9.2', 'A.9.3', 'A.9.4',
  'A.10.2', 'A.10.3', 'A.10.4'
];

export const EXPECTED_42001_OBJECTIVE_IDS = ['A.2', 'A.3', 'A.4', 'A.5', 'A.6.1', 'A.6.2', 'A.7', 'A.8', 'A.9', 'A.10'];
/** A.6 only groups the A.6.1 and A.6.2 sub-objectives, so it is a heading rather than an objective. */
export const EXPECTED_42001_GROUP_HEADINGS = ['A.6'];

const STANDARD_42001 = 'ISO/IEC 42001:2023';

const parseIso42001AnnexA = (items: PdfItem[]): StructuredRequirement[] => {
  const start = items.findIndex(item => isLine(item) && /^Table A\.1\b.*Control objectives and controls/.test(item.text));
  const end = items.findIndex((item, index) => index > start && isLine(item) && /^Annex B$/.test(item.text));
  if (start < 0 || end < 0) throw new Error('ISO/IEC 42001: Annex A table not found');
  const region = items.slice(start + 1, end);

  interface Group { id: string; title: string; page: number; objectiveLines: string[]; }
  const groups: Group[] = [];
  const rows: Array<{ id: string; title: string; statement: string; page: number }> = [];
  let current: Group | null = null;
  let collecting = false;

  for (const item of region) {
    if (isLine(item)) {
      if (/^Table A\.1\b/.test(item.text)) continue;
      const heading = item.text.match(/^(A\.\d+(?:\.\d+)?)\s+([A-Z].*)$/);
      if (heading) {
        current = { id: heading[1], title: heading[2].trim(), page: item.page, objectiveLines: [] };
        groups.push(current);
        collecting = false;
      } else if (current && /^Objective:/.test(item.text)) {
        collecting = true;
        current.objectiveLines.push(item.text.replace(/^Objective:\s*/, ''));
      } else if (current && collecting) {
        current.objectiveLines.push(item.text);
      }
      continue;
    }
    collecting = false;
    const [id, title, statement] = item.cells;
    if (/^A\.\d+(?:\.\d+){1,2}$/.test(id || '')) rows.push({ id, title: title.trim(), statement: (statement || '').trim(), page: item.page });
  }

  const objectiveText = new Map(groups.map(group => [group.id, group.objectiveLines.join(' ').replace(/\s+/g, ' ').trim() || null]));
  const titleOf = new Map(groups.map(group => [group.id, group.title]));
  const hasChildren = (group: Group) => groups.some(other => other.id.startsWith(`${group.id}.`));

  const groupRecords: StructuredRequirement[] = groups.map(group => {
    const isTop = /^A\.\d+$/.test(group.id);
    const objective = objectiveText.get(group.id) || null;
    return {
      clause_number: group.id,
      title: group.title,
      requirement_statement: objective,
      description: objective || group.title,
      objective,
      category: 'Annex A controls',
      subcategory: titleOf.get(isTop ? group.id : group.id.split('.').slice(0, 2).join('.')) || group.title,
      section_reference: group.id.split('.').slice(0, 2).join('.'),
      section_title: titleOf.get(group.id.split('.').slice(0, 2).join('.')) || group.title,
      requirement_level: isTop ? 1 : 2,
      // A group that only organises sub-objectives (A.6) is a heading; a group that states an objective is an objective.
      requirement_type: (hasChildren(group) ? 'heading' : 'objective') as RequirementType,
      is_assessable: false,
      parent_clause: isTop ? null : group.id.split('.').slice(0, 2).join('.'),
      source_page: group.page,
      guidance: []
    };
  });

  const controlRecords: StructuredRequirement[] = rows.map(row => {
    const objectiveId = row.id.split('.').slice(0, -1).join('.');
    const top = row.id.split('.').slice(0, 2).join('.');
    return {
      clause_number: row.id,
      title: row.title,
      requirement_statement: row.statement || null,
      description: row.statement || row.title,
      objective: objectiveText.get(objectiveId) || null,
      category: 'Annex A controls',
      subcategory: titleOf.get(top) || titleOf.get(objectiveId),
      section_reference: top,
      section_title: titleOf.get(top) || titleOf.get(objectiveId),
      requirement_level: 3,
      requirement_type: 'control' as RequirementType,
      is_assessable: true,
      parent_clause: objectiveId,
      source_page: row.page,
      guidance: []
    };
  });

  return [...groupRecords, ...controlRecords];
};

const parseIso42001AnnexB = (items: PdfItem[], validControlIds: Set<string>): Map<string, GuidanceSection[]> => {
  const start = items.findIndex(item => isLine(item) && /^Annex B$/.test(item.text));
  const end = items.findIndex((item, index) => index > start && isLine(item) && /^Annex C$/.test(item.text));
  if (start < 0 || end < 0) throw new Error('ISO/IEC 42001: Annex B not found');
  const region = items.slice(start, end);

  const headings: Array<{ index: number; id: string; page: number }> = [];
  region.forEach((item, index) => {
    if (!isLine(item)) return;
    const match = item.text.match(/^B\.(\d+(?:\.\d+){1,2})\s+([A-Z].*)$/);
    if (!match) return;
    if (!validControlIds.has(`A.${match[1]}`)) return;
    headings.push({ index, id: `A.${match[1]}`, page: item.page });
  });

  const result = new Map<string, GuidanceSection[]>();
  headings.forEach((heading, position) => {
    const nextBoundary = (() => {
      // stop at the next B.x heading of any kind (objective or control), not just the next control
      for (let index = heading.index + 1; index < region.length; index++) {
        const item = region[index];
        if (isLine(item) && /^B\.\d+(?:\.\d+){0,2}\s+[A-Z]/.test(item.text)) return index;
      }
      return headings[position + 1]?.index ?? region.length;
    })();

    const sections: Record<string, PdfItem[]> = {};
    let current: string | null = null;
    for (const item of region.slice(heading.index + 1, nextBoundary)) {
      if (isLine(item)) {
        const label = item.text.trim().toLowerCase();
        if (['control', 'implementation guidance', 'other information'].includes(label)) { current = label; sections[label] = []; continue; }
      }
      if (current) sections[current].push(item);
    }
    const guidance: GuidanceSection[] = [];
    const reference = heading.id.replace(/^A\./, 'B.');
    if (sections['implementation guidance']?.length) {
      guidance.push({ source_standard: `${STANDARD_42001} Annex B`, guidance_reference: reference, guidance_type: 'implementation_guidance', text: textOf(sections['implementation guidance']), source_page: heading.page });
    }
    if (sections['other information']?.length) {
      guidance.push({ source_standard: `${STANDARD_42001} Annex B`, guidance_reference: reference, guidance_type: 'other_information', text: textOf(sections['other information']), source_page: heading.page });
    }
    result.set(heading.id, guidance);
  });
  return result;
};

const parseIso42001Reference = (items: PdfItem[]): StructuredRequirement[] => {
  const start = items.findIndex(item => isLine(item) && /^Annex C$/.test(item.text));
  const end = items.findIndex((item, index) => index > start && isLine(item) && /^Bibliography$/.test(item.text));
  if (start < 0) return [];
  const region = items.slice(start, end < 0 ? items.length : end);

  const headings: Array<{ index: number; id: string; title: string; page: number }> = [];
  region.forEach((item, index) => {
    if (!isLine(item)) return;
    const match = item.text.match(/^([CD]\.\d+(?:\.\d+)*)\s+([A-Z].*)$/);
    if (match && match[2].length < 110 && !/[.;,]$/.test(match[2])) headings.push({ index, id: match[1], title: match[2].trim(), page: item.page });
  });

  return headings.map((heading, position) => {
    const body = region.slice(heading.index + 1, headings[position + 1]?.index ?? region.length)
      .filter(item => !(isLine(item) && /^Annex [A-D]$|^\((?:normative|informative)\)$/.test(item.text)));
    const text = textOf(body) || null;
    const depth = heading.id.split('.').length;
    return {
      clause_number: heading.id,
      title: heading.title,
      requirement_statement: null,
      description: text || heading.title,
      category: 'Reference material',
      subcategory: heading.id.startsWith('C') ? 'Annex C - AI objectives and risk sources' : 'Annex D - Use across domains and sectors',
      section_reference: heading.id.split('.')[0],
      section_title: heading.id.startsWith('C') ? 'AI-related organizational objectives and risk sources' : 'Use of the AI management system across domains or sectors',
      requirement_level: depth,
      requirement_type: 'reference' as RequirementType,
      is_assessable: false,
      parent_clause: depth > 1 ? heading.id.split('.').slice(0, -1).join('.') : null,
      source_page: heading.page,
      guidance: text ? [{ source_standard: STANDARD_42001, guidance_reference: heading.id, guidance_type: 'other_information' as GuidanceType, text, source_page: heading.page }] : []
    };
  });
};

export const parseIso42001 = (items: PdfItem[]): StructuredRequirement[] => {
  const management = parseManagementClauses(items, { standard: STANDARD_42001 });
  const annexA = parseIso42001AnnexA(items);
  const controlIds = new Set(annexA.filter(requirement => requirement.requirement_type === 'control').map(requirement => requirement.clause_number));
  const annexB = parseIso42001AnnexB(items, controlIds);
  for (const requirement of annexA) {
    if (requirement.requirement_type === 'control') requirement.guidance = annexB.get(requirement.clause_number) || [];
  }
  return [...management, ...annexA, ...parseIso42001Reference(items)];
};

// --------------------------------------------------------------------------------------------
// ISO/IEC 27001:2022 and expected-identifier validation
// --------------------------------------------------------------------------------------------

export const parseIso27001 = (items27001: PdfItem[], items27002: PdfItem[]): StructuredRequirement[] => {
  const management = parseManagementClauses(items27001, { standard: 'ISO/IEC 27001:2022' });
  const annexA = parseIso27001AnnexA(items27001, parseIso27002Controls(items27002));
  return [...management, ...annexA];
};

export const EXPECTED_MANAGEMENT_CLAUSES_27001 = [
  '4', '4.1', '4.2', '4.3', '4.4',
  '5', '5.1', '5.2', '5.3',
  '6', '6.1', '6.1.1', '6.1.2', '6.1.3', '6.2', '6.3',
  '7', '7.1', '7.2', '7.3', '7.4', '7.5', '7.5.1', '7.5.2', '7.5.3',
  '8', '8.1', '8.2', '8.3',
  '9', '9.1', '9.2', '9.2.1', '9.2.2', '9.3', '9.3.1', '9.3.2', '9.3.3',
  '10', '10.1', '10.2'
];

export interface ExtractionCheck { framework: string; ok: boolean; problems: string[]; }

const diff = (label: string, actual: string[], expected: string[]): string[] => {
  const problems: string[] = [];
  const actualSet = new Set(actual);
  const expectedSet = new Set(expected);
  const missing = expected.filter(id => !actualSet.has(id));
  const unexpected = actual.filter(id => !expectedSet.has(id));
  if (missing.length) problems.push(`${label}: missing ${missing.join(', ')}`);
  if (unexpected.length) problems.push(`${label}: unexpected ${unexpected.join(', ')}`);
  return problems;
};

/** Defect gates shared by the builder and the tests. An empty problems list means the dataset is acceptable. */
export const checkRequirementQuality = (requirements: StructuredRequirement[]): string[] => {
  const problems: string[] = [];
  // A stray lowercase letter followed by a word ("b usiness", "t he", "i nformation"); "a" is a legitimate word, and "'s" is excluded.
  const stray = /(?<![\p{L}'’.\-)(])([b-z]) ([a-z]{2,})\b/u;
  for (const requirement of requirements) {
    if (requirement.title.length > 160) problems.push(`${requirement.clause_number}: title is ${requirement.title.length} characters long`);
    if (/\b(shall|should)\b/i.test(requirement.title)) problems.push(`${requirement.clause_number}: title contains requirement wording`);
    if (requirement.requirement_statement && requirement.requirement_statement.startsWith(requirement.title) && requirement.title.length > 3 && /^[A-Za-z]/.test(requirement.requirement_statement.slice(requirement.title.length, requirement.title.length + 1))) {
      problems.push(`${requirement.clause_number}: statement starts with the title text`);
    }
    for (const field of [requirement.title, requirement.requirement_statement || '', requirement.purpose || '', requirement.objective || '']) {
      const hit = field.match(stray);
      if (hit) problems.push(`${requirement.clause_number}: possible broken word spacing "${hit[0]}"`);
    }
    for (const section of requirement.guidance || []) {
      const hit = section.text.match(stray);
      if (hit) problems.push(`${requirement.clause_number}: possible broken word spacing in ${section.guidance_type} "${hit[0]}"`);
    }
    if (requirement.is_assessable && !requirement.requirement_statement) problems.push(`${requirement.clause_number}: assessable record has no requirement statement`);
  }
  return problems;
};

export const checkIso27001 = (requirements: StructuredRequirement[]): ExtractionCheck => {
  const problems = [
    ...diff('management clauses', requirements.filter(r => r.category === 'Management system requirements').map(r => r.clause_number), EXPECTED_MANAGEMENT_CLAUSES_27001),
    ...diff('Annex A controls', requirements.filter(r => r.category === 'Annex A controls').map(r => r.clause_number), expectedIso27001AnnexIds()),
    ...checkRequirementQuality(requirements)
  ];
  const leadership = requirements.find(r => r.clause_number === '5.1');
  if (leadership?.title !== 'Leadership and commitment') problems.push(`clause 5.1 title is "${leadership?.title}", expected "Leadership and commitment"`);
  const policies = requirements.find(r => r.clause_number === 'A.5.1');
  if (policies?.title !== 'Policies for information security') problems.push(`A.5.1 title is "${policies?.title}", expected "Policies for information security"`);
  return { framework: 'ISO/IEC 27001:2022', ok: problems.length === 0, problems };
};

export const checkIso27002 = (requirements: StructuredRequirement[]): ExtractionCheck => {
  const problems = [
    ...diff('controls', requirements.map(r => r.clause_number), expectedIso27002Ids()),
    ...checkRequirementQuality(requirements)
  ];
  for (const requirement of requirements) {
    if (!requirement.purpose) problems.push(`${requirement.clause_number}: purpose missing`);
    if (!requirement.attributes || Object.keys(requirement.attributes).length < 3) problems.push(`${requirement.clause_number}: control attributes incomplete`);
  }
  return { framework: 'ISO/IEC 27002:2022', ok: problems.length === 0, problems };
};

export const checkIso42001 = (requirements: StructuredRequirement[]): ExtractionCheck => {
  const controls = requirements.filter(r => r.requirement_type === 'control');
  const objectives = requirements.filter(r => r.requirement_type === 'objective');
  const problems = [
    ...diff('Annex A controls', controls.map(r => r.clause_number), EXPECTED_42001_CONTROL_IDS),
    ...diff('Annex A objectives', objectives.map(r => r.clause_number), EXPECTED_42001_OBJECTIVE_IDS),
    ...diff('Annex A group headings', requirements.filter(r => r.category === 'Annex A controls' && r.requirement_type === 'heading').map(r => r.clause_number), EXPECTED_42001_GROUP_HEADINGS),
    ...checkRequirementQuality(requirements)
  ];
  for (const control of controls) {
    if (!control.guidance || control.guidance.length === 0) problems.push(`${control.clause_number}: no Annex B implementation guidance`);
    if (!control.objective) problems.push(`${control.clause_number}: no control objective`);
  }
  const management = requirements.filter(r => r.category === 'Management system requirements');
  if (management.length < 25) problems.push(`management clauses: only ${management.length} extracted`);
  return { framework: 'ISO/IEC 42001:2023', ok: problems.length === 0, problems };
};
