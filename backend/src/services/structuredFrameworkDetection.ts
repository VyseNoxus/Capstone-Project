import fs from 'fs';
import path from 'path';
import { PdfItem } from './pdfExtractionService';
import { CcopOverride, parseCcop } from './ccopStructuredParser';
import {
  StructuredRequirement, checkIso27001, checkIso27002, checkIso42001,
  iso27002ToRequirements, parseIso27001, parseIso27002Controls, parseIso42001
} from './isoStructuredParsers';
import { parseNistAiRmf, parseNistCsf } from './nistStructuredParsers';

/**
 * Recognises a framework PDF the platform has a dedicated parser for, by its content rather than
 * by keywords: every structured parser is run, and a parser only counts if its own validation passes
 * (for example, ISO/IEC 27002 must yield exactly the 93 controls 5.1 to 8.34, each with a purpose
 * and attributes). A keyword test is not enough: ISO/IEC 27002 calls itself a "code of practice",
 * which once sent it to the CCoP parser.
 *
 * These are the same parsers that build the built-in frameworks, so an imported copy of a standard
 * gets the same clauses, titles, headings, assessability and guidance.
 */
export interface StructuredDetection {
  parser: string;
  label: string;
  requirements: StructuredRequirement[];
}

/** The reviewed assessability decisions used for the built-in CCoP, applied to imported copies too. */
const readCcopOverrides = (): Record<string, CcopOverride> => {
  const candidates = [
    path.resolve(__dirname, '../../../database/frameworks/classification/ccop-assessability.json'),
    path.resolve(__dirname, '../../database/frameworks/classification/ccop-assessability.json'),
    path.resolve(process.cwd(), 'database/frameworks/classification/ccop-assessability.json')
  ];
  const file = candidates.find(candidate => fs.existsSync(candidate));
  if (!file) return {};
  try {
    return (JSON.parse(fs.readFileSync(file, 'utf8')) as { overrides?: Record<string, CcopOverride> }).overrides || {};
  } catch {
    return {};
  }
};

interface StructuredParser {
  parser: string;
  label: string;
  /** Parser choices in the import window that may use this parser. */
  choices: string[];
  run: (items: PdfItem[]) => StructuredRequirement[];
  valid: (requirements: StructuredRequirement[]) => boolean;
}

const STRUCTURED_PARSERS: StructuredParser[] = [
  {
    parser: 'ccop_structured', label: 'Cybersecurity Code of Practice (CCoP)', choices: ['auto', 'ccop'],
    run: items => parseCcop(items, readCcopOverrides()).requirements,
    valid: requirements => requirements.filter(r => r.is_assessable).length >= 20
  },
  {
    parser: 'iso27001_structured', label: 'ISO/IEC 27001:2022', choices: ['auto', 'iso'],
    run: items => parseIso27001(items, []),
    valid: requirements => checkIso27001(requirements).ok
  },
  {
    parser: 'iso27002_structured', label: 'ISO/IEC 27002:2022', choices: ['auto', 'iso'],
    run: items => iso27002ToRequirements(parseIso27002Controls(items)),
    valid: requirements => checkIso27002(requirements).ok
  },
  {
    parser: 'iso42001_structured', label: 'ISO/IEC 42001:2023', choices: ['auto', 'iso'],
    run: items => parseIso42001(items),
    valid: requirements => checkIso42001(requirements).ok
  },
  {
    parser: 'nist_csf_structured', label: 'NIST Cybersecurity Framework 2.0', choices: ['auto', 'nist_csf'],
    run: items => parseNistCsf(items),
    valid: requirements => requirements.filter(r => r.is_assessable).length >= 50
  },
  {
    parser: 'nist_ai_rmf_structured', label: 'NIST AI Risk Management Framework 1.0', choices: ['auto', 'nist_ai_rmf'],
    run: items => parseNistAiRmf(items),
    valid: requirements => requirements.filter(r => r.is_assessable).length >= 40
  }
];

/** The first structured parser that recognises the document, or null to fall back to the line parsers. */
export const detectStructuredFramework = (items: PdfItem[], choice = 'auto'): StructuredDetection | null => {
  for (const candidate of STRUCTURED_PARSERS) {
    if (!candidate.choices.includes(choice || 'auto')) continue;
    try {
      const requirements = candidate.run(items);
      if (requirements.length > 0 && candidate.valid(requirements)) {
        return { parser: candidate.parser, label: candidate.label, requirements };
      }
    } catch {
      // Not this framework's layout; try the next parser.
    }
  }
  return null;
};
