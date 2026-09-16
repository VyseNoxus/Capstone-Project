export interface ParsedFrameworkClause {
  clause_number: string;
  title: string;
  description: string;
  category?: string;
  subcategory?: string;
}

export interface FrameworkParser {
  readonly name: 'ccop' | 'iso' | 'generic';
  parse(rawText: string): ParsedFrameworkClause[];
}

abstract class StructuredFrameworkParser implements FrameworkParser {
  abstract readonly name: 'ccop' | 'iso' | 'generic';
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
    const sourceLines = normalized.split('\n').map(line => line.replace(/\s+/g, ' ').trim()).filter(Boolean);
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

export function selectFrameworkParser(choice: string | undefined, rawText: string): FrameworkParser {
  const lower = rawText.toLowerCase();
  const selected = choice === 'auto'
    ? (lower.includes('ccop') || lower.includes('code of practice') ? 'ccop' : lower.includes('iso/iec') || lower.includes('iso 27001') ? 'iso' : 'generic')
    : choice;
  if (selected === 'ccop') return new CCOPParser();
  if (selected === 'iso') return new ISOParser();
  return new GenericFrameworkParser();
}
