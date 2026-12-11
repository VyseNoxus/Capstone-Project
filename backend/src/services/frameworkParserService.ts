export interface ParsedFrameworkClause {
  clause_number: string;
  title: string;
  description: string;
  category?: string;
  subcategory?: string;
}

export interface FrameworkParser {
  readonly name: string;
  parse(rawText: string): ParsedFrameworkClause[];
}

abstract class StructuredFrameworkParser implements FrameworkParser {
  abstract readonly name: string;
  protected abstract readonly clausePattern: RegExp;
  protected abstract readonly category: string;

  protected normalizeDescription(description: string): string {
    return description
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\s+((?:\([a-z]\)|\([ivx]+\)|[a-z]\)|[•●]))\s*/gi, '\n$1 ')
      .replace(/\s+(\d+\))\s*/g, '\n    $1 ')
      .replace(/((?:^|\n)\s*(?:[a-z]|\d+)\)\s*)([a-z])\s+(?=[a-z]{2,}\b)/gim, '$1$2')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  protected isPlausibleClause(clauseNumber: string, title: string): boolean {
    return title.length >= 5 && !/^\d+(?:\.\d+)*$/.test(title) && !/^page\b/i.test(title);
  }

  parse(rawText: string): ParsedFrameworkClause[] {
    const lines = this.cleanLines(rawText);
    const clauses: ParsedFrameworkClause[] = [];
    let current: ParsedFrameworkClause | null = null;

    const flush = () => {
      if (!current) return;
      const description = this.normalizeDescription(current.description);
      if (this.isPlausibleClause(current.clause_number, current.title) && description.length >= 20) {
        const existing = clauses.find(clause => clause.clause_number.toLowerCase() === current!.clause_number.toLowerCase());
        if (!existing) {
          clauses.push({ ...current, description: description.substring(0, 10000) });
        } else if (description.length > existing.description.length) {
          existing.description = description.substring(0, 10000);
        }
      }
      current = null;
    };

    for (const line of lines) {
      const match = line.match(this.clausePattern);
      if (match) {
        flush();
        current = {
          clause_number: match[1],
          title: match[2].trim().substring(0, 255),
          description: match[2].trim(),
          category: this.category
        };
      } else if (current) {
        current.description = `${current.description} ${line}`.trim();
      }
    }
    flush();
    return clauses;
  }

  private cleanLines(rawText: string): string[] {
    const normalized = rawText
      .replace(/[\u00a0\ufeff\u00ad]/g, ' ')
      .replace(/[\u2010-\u2015]/g, '-')
      .replace(/#/g, ' ')
      .replace(/\r/g, '');
    const sourceLines = normalized.split('\n').map(line => stripBullet(line.replace(/\s+/g, ' ').trim())).filter(Boolean);
    const frequencies = new Map<string, number>();
    sourceLines.forEach(line => frequencies.set(line.toLowerCase(), (frequencies.get(line.toLowerCase()) || 0) + 1));

    return sourceLines.filter(line => {
      const lower = line.toLowerCase();
      if (frequencies.get(lower)! > 2 && line.length < 120) return false;
      if (/^page\s+\d+(?:\s+of\s+\d+)?$/i.test(line)) return false;
      if (/^(table of contents|contents|revision history|copyright|contact information|publication date|date of publication|foreword|introduction|bibliography|references)/i.test(line)) return false;
      if (/^(iso\/iec\s+)?27002(?::|\s|$)|^iso\/iec\s+27002/i.test(line)) return false;
      if (/^\(?[a-z]|^\(?[ivx]+\)/i.test(line)) return true;
      if (/^(?:[-*•]\s*)?\d+(?:\s+of\s+\d+)?$/i.test(line)) return false;
      if (/\.{3,}\s*\d+$/.test(line) || /\s\d{1,4}$/.test(line) && line.length < 90) return false;
      return line.length >= 5;
    });
  }
}

export class CCOPParser extends StructuredFrameworkParser {
  readonly name = 'ccop' as const;
  protected readonly category = 'CCoP Controls';
  protected readonly clausePattern = /^(?:ccop\s*)?(\d+(?:\.\d+){1,3})(?:\s*[:.-]\s*|\s+)(.+)$/i;

  protected isPlausibleClause(clauseNumber: string, title: string): boolean {
    if (!super.isPlausibleClause(clauseNumber, title)) return false;
    if (/\.0$/.test(clauseNumber)) return false;
    if (/\b(revision|release|publication|addendum|change(?:s)? to|version history|history)\b/i.test(title)) return false;
    return true;
  }
}

export class ISOParser extends StructuredFrameworkParser {
  readonly name = 'iso' as const;
  protected readonly category = 'ISO Controls';
  protected readonly clausePattern = /^(?:control\s+|clause\s+|section\s+)?([5-8](?:\.\d+){1,2})(?:\s*[:.-]\s+|\s+)(.+)$/i;

  protected isPlausibleClause(clauseNumber: string, title: string): boolean {
    if (!super.isPlausibleClause(clauseNumber, title)) return false;
    if (/^(?:table|contents|control\s+objective|guidance|references?)\b/i.test(title)) return false;
    if (/^(?:and|or|including|such as|for example)\b/i.test(title)) return false;
    if (!/^[A-Z][A-Za-z0-9]/.test(title)) return false;
    if (/\b[5-8](?:\.\d+){1,2}\b/.test(title)) return false;
    if (/[\[\]{}]|\);|;\s*$/.test(title)) return false;
    if ((title.match(/\d/g) || []).length > 5) return false;
    return true;
  }
}

export class GenericFrameworkParser extends StructuredFrameworkParser {
  readonly name = 'generic' as const;
  protected readonly category = 'Framework Controls';
  protected readonly clausePattern = /^(?:clause\s+|section\s+|article\s+)?(\d+(?:\.\d+){1,3}|[A-Z]\.?\d+(?:\.\d+)*)(?:\s*[:.-]\s+)(.+)$/i;
}

/**
 * Removes a list bullet in front of a clause ID ("o GV.OC-01: ...", "• 5.1 ..."), so bulleted
 * outlines are read like numbered ones. A lone "o" only counts when a capital or digit follows.
 */
export const stripBullet = (line: string) => line.replace(/^(?:[•●▪◦■□‣∙*]\s*|o\s+(?=[A-Z0-9]))/, '');

/**
 * Numbering styles for frameworks without a dedicated profile. Each style is a line pattern:
 * group 1 = clause ID, group 2 = the heading text that follows it on the same line.
 */
export const NUMBERING_STYLES = {
  dotted: { label: 'Dotted numbers (1.2, 5.1.3)', example: '5.1.3', pattern: /^(?:clause\s+|section\s+|article\s+)?(\d{1,2}(?:\.\d{1,3}){1,3})\.?(?:\s*[:\-–]\s*|\s+)(.+)$/i },
  annex: { label: 'Letter prefix (A.5.15, B.2)', example: 'A.5.15', pattern: /^(?:annex\s+|control\s+)?([A-Z]\.\d{1,2}(?:\.\d{1,3}){0,2})\.?(?:\s*[:\-–]\s*|\s+)(.+)$/ },
  nist_csf: { label: 'NIST CSF IDs (GV.OC-01)', example: 'GV.OC-01', pattern: /^([A-Z]{2}\.[A-Z]{2,3}-\d{2})(?:\s*[:\-–]\s*|\s+)(.+)$/ },
  nist_ai_rmf: { label: 'NIST AI RMF IDs (GOVERN 1.1)', example: 'GOVERN 1.1', pattern: /^((?:GOVERN|MAP|MEASURE|MANAGE)\s\d{1,2}(?:\.\d{1,2})?):\s*(.+)$/ },
  nist_80053: { label: 'NIST 800-53 IDs (AC-2, AC-2(1))', example: 'AC-2(1)', pattern: /^([A-Z]{2}-\d{1,2}(?:\s?\(\d{1,2}\))?)(?:\s*[:\-–]\s*|\s+)(.+)$/ },
} as const;
export type NumberingStyle = keyof typeof NUMBERING_STYLES;

export class PatternFrameworkParser extends StructuredFrameworkParser {
  protected readonly category = 'Framework Controls';
  constructor(readonly name: string, protected readonly clausePattern: RegExp) { super(); }
}

/**
 * Builds a safe line pattern from an example clause ID typed by the user, e.g. "SEC-01.2":
 * letter runs, digit runs and punctuation become [A-Z]+, \d+ and literals (no user regex is run).
 */
export function patternFromExample(example: string): RegExp {
  const sample = example.trim();
  if (!sample || sample.length > 30 || !/\d/.test(sample)) {
    throw Object.assign(new Error('Give an example clause ID of up to 30 characters that contains a number, e.g. SEC-01.2'), { statusCode: 400 });
  }
  const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\\-]/g, '\\$&');
  const tokens = sample.match(/[A-Z]+|[a-z]+|\d+|\s+|[^A-Za-z\d\s]/g) || [];
  const body = tokens.map(token => {
    if (/^[A-Z]+$/.test(token)) return `[A-Z]{1,${Math.max(token.length + 2, 4)}}`;
    if (/^[a-z]+$/.test(token)) return escape(token);
    if (/^\d+$/.test(token)) return '\\d{1,4}';
    if (/^\s+$/.test(token)) return '\\s?';
    return escape(token);
  }).join('');
  return new RegExp(`^(${body})\\.?(?:\\s*[:\\-\\u2013]\\s*|\\s+)(.+)$`);
}

/** Lines of the text that look like a clause heading in the given style. */
const countMatches = (rawText: string, pattern: RegExp) =>
  rawText.split('\n').reduce((n, line) => n + (pattern.test(stripBullet(line.replace(/\s+/g, ' ').trim())) ? 1 : 0), 0);

/** Picks the numbering style with the most heading-like lines, for "Auto detect". */
export function detectNumberingStyle(rawText: string): NumberingStyle {
  let best: NumberingStyle = 'dotted';
  let bestCount = -1;
  (Object.keys(NUMBERING_STYLES) as NumberingStyle[]).forEach(style => {
    const count = countMatches(rawText, NUMBERING_STYLES[style].pattern);
    if (count > bestCount) { best = style; bestCount = count; }
  });
  return best;
}

export function selectFrameworkParser(choice: string | undefined, rawText: string, customExample?: string): FrameworkParser {
  if (choice === 'custom') return new PatternFrameworkParser('custom', patternFromExample(customExample || ''));
  if (choice && choice in NUMBERING_STYLES) {
    return new PatternFrameworkParser(choice, NUMBERING_STYLES[choice as NumberingStyle].pattern);
  }
  const lower = rawText.toLowerCase();
  let selected = choice;
  if (!choice || choice === 'auto') {
    // "Code of practice" alone is not enough: ISO/IEC 27002 calls itself a code of practice too.
    if (lower.includes('ccop') || lower.includes('cybersecurity code of practice')) selected = 'ccop';
    else if (lower.includes('iso/iec') || lower.includes('iso 27001')) selected = 'iso';
    else {
      const style = detectNumberingStyle(rawText);
      return new PatternFrameworkParser(style, NUMBERING_STYLES[style].pattern);
    }
  }
  if (selected === 'ccop') return new CCOPParser();
  if (selected === 'iso') return new ISOParser();
  return new GenericFrameworkParser();
}
