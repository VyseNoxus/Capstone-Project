import fs from 'fs';
import path from 'path';
import pdfParse from 'pdf-parse';
import { CCOPParser } from '../services/frameworkParserService';

interface BuiltInRequirement {
  clause_number: string;
  title: string;
  description: string;
  category: string;
  section_reference: string;
  section_title: string;
  requirement_level: number;
  requirement_type: string;
}

const projectRoot = path.resolve(__dirname, '../../..');
const sourceFile = path.join(projectRoot, 'CCoP_Updated.pdf');
const manifestFile = path.join(projectRoot, 'database/frameworks/builtin-frameworks.json');

interface FrameworkSource {
  fileName: string;
  code: string;
  name: string;
  version: string;
  description: string;
  frameworkType: string;
  minimumRequirements: number;
  clausePattern: RegExp;
  category: (clauseNumber: string) => string;
  isValidClause?: (clauseNumber: string) => boolean;
}

const getSectionReference = (clauseNumber: string): string => clauseNumber.split('.').slice(0, 2).join('.');

const getRequirementLevel = (clauseNumber: string): number => clauseNumber.split('.').length;

const toRequirement = (clause: ReturnType<CCOPParser['parse']>[number]): BuiltInRequirement => ({
  clause_number: clause.clause_number,
  title: clause.title,
  description: clause.description,
  category: clause.category || 'CCoP Controls',
  section_reference: getSectionReference(clause.clause_number),
  section_title: `CCoP ${getSectionReference(clause.clause_number)}`,
  requirement_level: getRequirementLevel(clause.clause_number),
  requirement_type: 'requirement'
});

const normalizeDescription = (description: string): string => description
  .replace(/[ \t]{2,}/g, ' ')
  .replace(/\s+((?:\([a-z]\)|\([ivx]+\)|[a-z]\)|[•●]))\s*/gi, '\n$1 ')
  .replace(/\s+(\d+\))\s*/g, '\n    $1 ')
  .replace(/\n{3,}/g, '\n\n')
  .trim();

const parseIsoSource = async (source: FrameworkSource): Promise<BuiltInRequirement[]> => {
  const sourcePath = path.join(projectRoot, source.fileName);
  if (!fs.existsSync(sourcePath)) {
    throw new Error(`ISO source PDF not found: ${sourcePath}`);
  }

  const pdf = await pdfParse(fs.readFileSync(sourcePath));
  const sourceLines = pdf.text.replace(/\r/g, '').split('\n').map(line => line.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const lines: string[] = [];
  for (const line of sourceLines) {
    if (lines.length > 0 && /[A-Za-z]-$/.test(lines[lines.length - 1]) && /^[a-z]/.test(line)) {
      lines[lines.length - 1] = `${lines[lines.length - 1].slice(0, -1)}${line}`;
    } else {
      lines.push(line);
    }
  }
  const clauses = new Map<string, { title: string; description: string }>();
  let current: { clauseNumber: string; title: string; description: string } | null = null;

  const flush = () => {
    if (!current) return;
    const description = normalizeDescription(current.description);
    if (current.title.length >= 5 && description.length >= 20) {
      const existing = clauses.get(current.clauseNumber);
      if (!existing || description.length > existing.description.length) {
        clauses.set(current.clauseNumber, { title: current.title, description });
      }
    }
    current = null;
  };

  for (const line of lines) {
    const match = line.match(source.clausePattern);
    if (match && (!source.isValidClause || source.isValidClause(match[1]))) {
      flush();
      current = { clauseNumber: match[1], title: match[2].trim(), description: match[2].trim() };
    } else if (current && !/^\d+$/.test(line) && !/^page\s+\d+/i.test(line)) {
      current.description = `${current.description} ${line}`;
    }
  }
  flush();

  const requirements = [...clauses.entries()].map(([clause_number, clause]) => ({
    clause_number,
    title: clause.title.substring(0, 255),
    description: clause.description.substring(0, 10000),
    category: source.category(clause_number),
    section_reference: getSectionReference(clause_number.replace(/^A\./, 'A.')),
    section_title: `${source.code} ${getSectionReference(clause_number)}`,
    requirement_level: getRequirementLevel(clause_number),
    requirement_type: 'requirement'
  }));

  if (requirements.length < source.minimumRequirements) {
    throw new Error(`${source.code} extraction failed validation: expected at least ${source.minimumRequirements} requirements, found ${requirements.length}.`);
  }
  return requirements;
};

const isoSources: FrameworkSource[] = [
  {
    fileName: 'ISO27002.pdf', code: 'ISO-IEC-27002-2022', name: 'ISO/IEC 27002:2022', version: '2022',
    description: 'Information security, cybersecurity and privacy protection - Information security controls.',
    frameworkType: 'control_framework', minimumRequirements: 90,
    clausePattern: /^(?:control\s+)?([5-8]\.\d+)\s+(.{5,})$/i,
    category: clauseNumber => ({ '5': 'Organizational controls', '6': 'People controls', '7': 'Physical controls', '8': 'Technological controls' }[clauseNumber[0]] || 'ISO controls'),
    isValidClause: clauseNumber => {
      const [section, control] = clauseNumber.split('.').map(Number);
      return ({ 5: 37, 6: 8, 7: 14, 8: 34 }[section] || 0) >= control;
    }
  },
  {
    fileName: 'ISOIEC 420012023.pdf', code: 'ISO-IEC-42001-2023', name: 'ISO/IEC 42001:2023', version: '2023',
    description: 'Information technology - Artificial intelligence - Management system.',
    frameworkType: 'standard', minimumRequirements: 28,
    clausePattern: /^(A\.\d+\.\d+)\s*(.{5,})$/,
    category: clauseNumber => `Annex ${clauseNumber.split('.')[1]} controls`
  }
];

export const buildBuiltinFrameworkManifest = async (): Promise<void> => {
  if (!fs.existsSync(sourceFile)) {
    throw new Error(`CCoP source PDF not found: ${sourceFile}`);
  }

  const source = await pdfParse(fs.readFileSync(sourceFile));
  const requirements = new CCOPParser().parse(source.text).map(toRequirement);
  const clauseNumbers = new Set(requirements.map(requirement => requirement.clause_number));

  if (requirements.length < 200 || clauseNumbers.size !== requirements.length) {
    throw new Error(`CCoP extraction failed validation: ${requirements.length} clauses, ${clauseNumbers.size} unique identifiers.`);
  }

  const isoFrameworks = await Promise.all(isoSources.map(async source => ({
    code: source.code,
    name: source.name,
    version: source.version,
    description: source.description,
    category: 'Cybersecurity',
    authority_body: 'International Organization for Standardization (ISO) and International Electrotechnical Commission (IEC)',
    framework_type: source.frameworkType,
    requirements: await parseIsoSource(source)
  })));
  const iso27002 = isoFrameworks.find(framework => framework.code === 'ISO-IEC-27002-2022');
  if (!iso27002 || iso27002.requirements.length !== 93) {
    throw new Error(`ISO/IEC 27002:2022 control catalogue validation failed: expected 93 controls, found ${iso27002?.requirements.length || 0}.`);
  }
  const iso27001 = {
    code: 'ISO-IEC-27001-2022',
    name: 'ISO/IEC 27001:2022',
    version: '2022',
    description: 'Information security, cybersecurity and privacy protection - Information security management systems - Requirements. Annex A references the ISO/IEC 27002:2022 control set.',
    category: 'Cybersecurity',
    authority_body: 'International Organization for Standardization (ISO) and International Electrotechnical Commission (IEC)',
    framework_type: 'standard',
    requirements: iso27002.requirements.map(requirement => ({
      ...requirement,
      category: `Annex ${requirement.clause_number.split('.')[0]} controls`,
      section_title: `ISO-IEC-27001-2022 Annex ${requirement.clause_number.split('.')[0]}`
    }))
  };

  const manifest = {
    frameworks: [{
      code: 'CCOP-2026',
      name: 'Cybersecurity Code of Practice',
      version: '2026',
      description: 'Platform-maintained structured requirements extracted from the repository CCoP 2026 source document.',
      category: 'Cybersecurity',
      authority_body: 'Cybersecurity Code of Practice issuer',
      jurisdiction: 'As published by the source document',
      framework_type: 'regulatory',
      requirements
    }, iso27001, ...isoFrameworks]
  };

  fs.writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`Built ${manifest.frameworks.map(framework => `${framework.code} (${framework.requirements.length})`).join(', ')}.`);
};

if (require.main === module) {
  buildBuiltinFrameworkManifest().catch(error => {
    console.error('Built-in framework manifest generation failed:', error);
    process.exit(1);
  });
}