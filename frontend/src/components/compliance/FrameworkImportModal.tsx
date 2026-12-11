import React, { useState, useMemo } from 'react';
import { Modal } from '../common/Modal';
import { api, downloadAuthenticatedFile } from '../../services/api';
import { applyColumnMapping, checkNumbering, ColumnMapping, ImportField, ImportTable } from '../../utils/frameworkImport';
import {
  Upload,
  FileText,
  AlertTriangle,
  CheckCircle2,
  Trash2,
  Plus,
  Search,
  ArrowLeft,
  Layers,
  Database,
  ChevronDown,
  ChevronRight,
  Download,
  Table2
} from 'lucide-react';

type ParserChoice = 'auto' | 'ccop' | 'iso' | 'dotted' | 'annex' | 'nist_csf' | 'nist_ai_rmf' | 'nist_80053' | 'custom';
const PARSER_OPTIONS: Array<[ParserChoice, string]> = [
  ['auto', 'Auto detect'],
  ['ccop', 'CCoP (Singapore CSA)'],
  ['iso', 'ISO/IEC 27001, 27002 or 42001'],
  ['dotted', 'Dotted numbers (1.2, 5.1.3)'],
  ['annex', 'Letter prefix (A.5.15, B.2)'],
  ['nist_csf', 'NIST CSF 2.0 (GV.OC-01)'],
  ['nist_ai_rmf', 'NIST AI RMF (GOVERN 1.1)'],
  ['nist_80053', 'NIST 800-53 IDs (AC-2, AC-2(1))'],
  ['custom', 'Custom: from an example ID'],
];
const FIELD_LABELS: Array<[ImportField, string, boolean]> = [
  ['clause_number', 'Clause ID', true],
  ['title', 'Title', false],
  ['description', 'Description', false],
  ['category', 'Category', false],
  ['subcategory', 'Subcategory', false],
];
const columnName = (index: number) => {
  let name = '';
  let n = index + 1;
  while (n > 0) { const r = (n - 1) % 26; name = String.fromCharCode(65 + r) + name; n = Math.floor((n - 1) / 26); }
  return name;
};

interface ExtractedClause {
  clause_number: string;
  title: string;
  description: string;
  category?: string;
  subcategory?: string;
  sort_order?: number;
  // Set by the structured CCoP parser; passed through unchanged so the saved framework keeps its
  // chapters, sections and which provisions are assessable.
  requirement_statement?: string | null;
  purpose?: string | null;
  section_reference?: string;
  section_title?: string;
  requirement_level?: number;
  requirement_type?: string;
  is_assessable?: boolean;
  parent_clause?: string | null;
  source_page?: number;
  source_file_name?: string;
  parser_used?: string;
}

interface ClauseSection {
  key: string;
  number: string;
  title: string;
  clauses: Array<{ clause: ExtractedClause; index: number }>;
}

interface FrameworkImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onFrameworkCreated: () => void;
}

export const FrameworkImportModal: React.FC<FrameworkImportModalProps> = ({
  isOpen,
  onClose,
  onFrameworkCreated
}) => {
  const [step, setStep] = useState<'upload' | 'map' | 'review'>('upload');
  const [tables, setTables] = useState<ImportTable[]>([]);
  const [mapping, setMapping] = useState<ColumnMapping>({ sheet: 0, header_row: 0, columns: {}, carryCategory: true });
  const [customExample, setCustomExample] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [isExtracting, setIsExtracting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [parser, setParser] = useState<ParserChoice>('auto');
  const isPdf = !!file && /\.pdf$/i.test(file.name);

  // Framework metadata
  const [metadata, setMetadata] = useState({
    code: '',
    name: '',
    version: '1.0',
    description: '',
    category: 'Cybersecurity',
    authority_body: 'Standard Body'
  });

  // Extracted clauses
  const [clauses, setClauses] = useState<ExtractedClause[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({});

  // Handle file drop / select
  const handleFileChange = (selectedFile: File) => {
    setFile(selectedFile);
    setError(null);

    // Derive initial name and code from filename if empty
    if (!metadata.code || !metadata.name) {
      const baseName = selectedFile.name.replace(/\.[^/.]+$/, '');
      const cleanCode = baseName.toUpperCase().replace(/[^A-Z0-9_-]/g, '-').slice(0, 20);
      setMetadata(prev => ({
        ...prev,
        code: prev.code || cleanCode,
        name: prev.name || baseName.replace(/[-_]/g, ' ')
      }));
    }
  };

  // Perform extraction via backend
  const handleExtract = async () => {
    if (!file) {
      setError('Please select a CSV, XLSX, or PDF file.');
      return;
    }

    if (!metadata.name.trim()) {
      setError('Please provide a Framework Name.');
      return;
    }

    setIsExtracting(true);
    setError(null);

    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('parser', parser);
      if (parser === 'custom') formData.append('custom_example', customExample);

      const res: any = await api.extractFrameworkFile(formData);
      if (res.kind === 'table' && res.tables?.length) {
        // Spreadsheet: let the person confirm which column is which before reviewing clauses.
        setTables(res.tables);
        setMapping({ sheet: res.suggestion?.sheet ?? 0, header_row: res.suggestion?.header_row ?? 0, columns: res.suggestion?.columns || {}, carryCategory: true });
        setStep('map');
        return;
      }
      if (!res.clauses || res.clauses.length === 0) {
        throw new Error('No clauses could be extracted from this file. Please ensure it contains structured clause text or table rows.');
      }

      setClauses(res.clauses);
      setStep('review');
    } catch (err: any) {
      console.error('File extraction failed:', err);
      setError(err.message || 'Failed to parse file. Please verify the file format.');
    } finally {
      setIsExtracting(false);
    }
  };

  // Validation warnings calculation
  const validationWarnings = useMemo(() => {
    const warnings: string[] = [];
    let missingNumber = 0;
    let missingTitle = 0;
    let missingDesc = 0;

    clauses.forEach((c) => {
      if (!c.clause_number?.trim()) missingNumber++;
      if (!c.title?.trim()) missingTitle++;
      if (!c.description?.trim()) missingDesc++;
    });

    if (missingNumber > 0) warnings.push(`${missingNumber} clauses have missing clause numbers.`);
    if (missingTitle > 0) warnings.push(`${missingTitle} clauses have missing titles.`);
    if (missingDesc > 0) warnings.push(`${missingDesc} clauses have missing descriptions.`);

    return warnings;
  }, [clauses]);

  const mapped = useMemo(() => (step === 'map' ? applyColumnMapping(tables, mapping) : { clauses: [], skipped: 0 }), [step, tables, mapping]);
  const numbering = useMemo(() => checkNumbering(clauses.map(c => c.clause_number).filter(Boolean)), [clauses]);
  const activeTable = tables[mapping.sheet];
  const headerCells = activeTable?.rows[mapping.header_row] || [];
  const columnOptions = headerCells.map((header, index) => ({ index, label: `${columnName(index)}${header ? `: ${header.slice(0, 40)}` : ''}` }));
  const setColumn = (field: ImportField, value: string) => setMapping(prev => {
    const columns = { ...prev.columns };
    if (value === '') delete columns[field]; else columns[field] = Number(value);
    return { ...prev, columns };
  });
  const continueToReview = () => {
    if (mapping.columns.clause_number === undefined) { setError('Choose which column holds the clause ID.'); return; }
    if (mapped.clauses.length === 0) { setError('No rows have a clause ID in the chosen column. Check the sheet, header row and columns.'); return; }
    setError(null);
    setClauses(mapped.clauses.map((clause, i) => ({ ...clause, sort_order: i + 1 })));
    setStep('review');
  };
  const downloadTemplate = async () => {
    try { await downloadAuthenticatedFile(api.getFrameworkTemplateUrl(), 'Framework Import Template.xlsx'); }
    catch (err: any) { setError(err.message || 'The template could not be downloaded.'); }
  };

  // Clause editing
  const handleUpdateClause = (index: number, field: keyof ExtractedClause, value: string) => {
    setClauses(prev => {
      const updated = [...prev];
      updated[index] = { ...updated[index], [field]: value };
      return updated;
    });
  };

  const handleDeleteClause = (index: number) => {
    setClauses(prev => prev.filter((_, i) => i !== index));
  };

  const handleAddClause = () => {
    const nextNum = `C-${(clauses.length + 1).toString().padStart(2, '0')}`;
    setClauses(prev => [
      {
        clause_number: nextNum,
        title: 'New Requirement Clause',
        description: 'Detail specification of the security control...',
        category: metadata.category,
        sort_order: prev.length + 1
      },
      ...prev
    ]);
  };

  // Save to PostgreSQL & Index in RAG
  const handleSaveFramework = async () => {
    if (clauses.length === 0) {
      setError('Framework must contain at least one clause.');
      return;
    }

    setIsSaving(true);
    setError(null);

    try {
      await api.createFramework({
        name: metadata.name.trim(),
        version: metadata.version.trim(),
        description: metadata.description.trim(),
        category: metadata.category.trim(),
        authority_body: metadata.authority_body.trim(),
        requirements: clauses.map((c, idx) => ({
          ...c,
          clause_number: c.clause_number.trim() || `REQ-${idx + 1}`,
          title: c.title.trim() || `Clause ${c.clause_number}`,
          description: c.description.trim() || 'No description provided',
          // A provision's statement is its description, so a correction made in review is kept.
          ...(c.requirement_statement !== undefined ? { requirement_statement: c.requirement_type === 'heading' ? null : c.description.trim() } : {}),
          category: c.category?.trim() || metadata.category,
          subcategory: c.subcategory?.trim() || '',
          sort_order: idx + 1
        }))
      });

      onFrameworkCreated();
      handleClose();
    } catch (err: any) {
      console.error('Failed to save framework:', err);
      setError(err.message || 'Failed to save framework to database.');
    } finally {
      setIsSaving(false);
    }
  };

  // Filtered clauses for review search
  const filteredClauses = useMemo(() => {
    if (!searchQuery.trim()) return clauses;
    const q = searchQuery.toLowerCase();
    return clauses.filter(c => 
      c.clause_number.toLowerCase().includes(q) ||
      c.title.toLowerCase().includes(q) ||
      c.description.toLowerCase().includes(q) ||
      (c.category && c.category.toLowerCase().includes(q))
    );
  }, [clauses, searchQuery]);

  const clauseSections = useMemo<ClauseSection[]>(() => {
    const sections = new Map<string, ClauseSection>();

    filteredClauses.forEach((clause) => {
      const index = clauses.indexOf(clause);
      const parts = clause.clause_number.trim().split('.');
      const isNumericHierarchy = parts.length >= 3 && parts.every(part => /^\d+$/.test(part));
      const key = isNumericHierarchy ? parts.slice(0, 2).join('.') : clause.clause_number.trim();
      const sectionNumber = isNumericHierarchy ? key : clause.clause_number.trim();
      const existing = sections.get(key);

      if (existing) {
        existing.clauses.push({ clause, index });
        if (clause.clause_number.trim() === sectionNumber) existing.title = clause.title;
      } else {
        sections.set(key, {
          key,
          number: sectionNumber,
          title: clause.title,
          clauses: [{ clause, index }]
        });
      }
    });

    return Array.from(sections.values());
  }, [clauses, filteredClauses]);

  const toggleSection = (key: string) => {
    setExpandedSections(prev => ({ ...prev, [key]: prev[key] === false }));
  };

  const handleClose = () => {
    setStep('upload');
    setFile(null);
    setTables([]);
    setCustomExample('');
    setClauses([]);
    setExpandedSections({});
    setError(null);
    setParser('auto');
    setMetadata({ code: '', name: '', version: '1.0', description: '', category: 'Cybersecurity', authority_body: 'Standard Body' });
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title={step === 'upload' ? 'Import Framework' : step === 'map' ? 'Match the spreadsheet columns' : `Review framework: ${metadata.name}`}
      subtitle={
        step === 'upload'
          ? 'A spreadsheet (XLSX or CSV) works for any framework. A PDF is read by its clause numbering and needs a careful review.'
          : step === 'map'
            ? 'Choose the sheet, the header row and which column holds each field. The preview updates as you change them.'
            : `Check the ${clauses.length} clauses and edit anything that is wrong before saving`
      }
      maxWidth={step === 'upload' ? '2xl' : '6xl'}
      footer={
        <div className="flex items-center justify-between w-full">
          {step !== 'upload' ? (
            <button
              onClick={() => { setError(null); setStep(step === 'review' && tables.length ? 'map' : 'upload'); }}
              disabled={isSaving}
              className="px-4 py-2 rounded-xl bg-grc-800 hover:bg-grc-700 text-grc-300 text-xs font-semibold flex items-center gap-1.5 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> {step === 'review' && tables.length ? 'Back to columns' : 'Back to upload'}
            </button>
          ) : (
            <button type="button" onClick={downloadTemplate} className="px-3 py-2 rounded-xl text-grc-300 hover:text-white text-xs font-semibold flex items-center gap-1.5" title="Download a blank framework spreadsheet with instructions">
              <Download className="w-3.5 h-3.5" /> Download template
            </button>
          )}

          <div className="flex items-center gap-2">
            <button
              onClick={handleClose}
              disabled={isExtracting || isSaving}
              className="px-4 py-2 rounded-xl bg-grc-800 hover:bg-grc-700 text-grc-300 text-xs font-semibold"
            >
              Cancel
            </button>

            {step === 'map' ? (
              <button
                onClick={continueToReview}
                className="px-5 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold flex items-center gap-2 shadow-md shadow-brand-600/25 transition-all"
              >
                <Table2 className="w-3.5 h-3.5" /> Review {mapped.clauses.length} clauses
              </button>
            ) : step === 'upload' ? (
              <button
                onClick={handleExtract}
                disabled={!file || isExtracting}
                className="px-5 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-2 shadow-md shadow-brand-600/25 transition-all"
              >
                {isExtracting ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    Reading file...
                  </>
                ) : (
                  <>
                    <FileText className="w-3.5 h-3.5 text-amber-300" />
                    Continue
                  </>
                )}
              </button>
            ) : (
              <button
                onClick={handleSaveFramework}
                disabled={isSaving || clauses.length === 0}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-2 shadow-md shadow-emerald-600/25 transition-all"
              >
                {isSaving ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    Saving Framework...
                  </>
                ) : (
                  <>
                    <Database className="w-3.5 h-3.5" />
                    Confirm & Save Framework ({clauses.length} Clauses)
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-5 text-sm">
        {error && (
          <div className="p-3.5 rounded-xl bg-rose-950/40 border border-rose-800/60 text-rose-300 text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* STEP 1: FILE UPLOAD & METADATA */}
        {step === 'upload' && (
          <div className="space-y-4">
            {/* File Dropzone */}
            <div className="p-6 rounded-2xl border-2 border-dashed border-grc-700 hover:border-brand-500/60 bg-grc-900/50 transition-colors text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-brand-500/10 border border-brand-500/20 text-brand-400 flex items-center justify-center mx-auto">
                <Upload className="w-6 h-6" />
              </div>
              <div>
                <h4 className="font-bold text-sm text-white">Select Framework File to Import</h4>
                <p className="text-xs text-grc-400 mt-0.5">
                  Supported file extensions: <strong className="text-brand-300">.csv</strong>, <strong className="text-emerald-300">.xlsx</strong>, <strong className="text-rose-300">.pdf</strong>
                </p>
              </div>

              <input
                type="file"
                id="framework-file-input"
                accept=".csv, .xlsx, .pdf"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleFileChange(f);
                }}
                className="hidden"
              />

              <label
                htmlFor="framework-file-input"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-grc-800 hover:bg-grc-700 text-white text-xs font-semibold cursor-pointer border border-grc-600 transition-colors shadow-sm"
              >
                <FileText className="w-3.5 h-3.5" />
                {file ? file.name : 'Choose File from Computer'}
              </label>

              {file && (
                <div className="text-xs text-emerald-400 font-mono flex items-center justify-center gap-1.5 pt-1">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Selected: {file.name} ({(file.size / 1024).toFixed(1)} KB)
                </div>
              )}
            </div>

            {/* Framework Metadata Fields */}
            <div className="p-5 rounded-2xl bg-grc-900/70 border border-grc-700/80 space-y-4">
              <h4 className="font-bold text-xs text-grc-300 uppercase tracking-wider flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-brand-400" /> Framework Metadata
              </h4>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-semibold text-grc-300 uppercase mb-1">Framework Code</label>
                  <div className="w-full p-2.5 bg-grc-800/60 border border-grc-700 rounded-xl text-grc-400 font-mono">Auto-generated by server</div>
                </div>

              <div className="text-xs">
                <label className="block font-semibold text-grc-300 uppercase mb-1">Clause numbering (PDF only)</label>
                <select value={parser} onChange={(e) => setParser(e.target.value as ParserChoice)} disabled={!isPdf} title={isPdf ? undefined : 'Spreadsheets are matched by column instead'} className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white disabled:opacity-50">
                  {PARSER_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
                {isPdf && parser === 'custom' && (
                  <input
                    type="text"
                    value={customExample}
                    onChange={(e) => setCustomExample(e.target.value)}
                    placeholder="Example clause ID, e.g. SEC-01.2"
                    maxLength={30}
                    className="mt-2 w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white font-mono"
                  />
                )}
              </div>
                <div>
                  <label className="block font-semibold text-grc-300 uppercase mb-1">Version</label>
                  <input
                    type="text"
                    value={metadata.version}
                    onChange={(e) => setMetadata({ ...metadata, version: e.target.value })}
                    placeholder="e.g. 2022 or 2.0"
                    className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white font-mono"
                  />
                </div>
              </div>

              <div className="text-xs">
                <label className="block font-semibold text-grc-300 uppercase mb-1">Framework Name *</label>
                <input
                  type="text"
                  required
                  value={metadata.name}
                  onChange={(e) => setMetadata({ ...metadata, name: e.target.value })}
                  placeholder="e.g. ISO/IEC 27001:2022 Information Security Management"
                  className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-semibold text-grc-300 uppercase mb-1">Category / Domain</label>
                  <input
                    type="text"
                    value={metadata.category}
                    onChange={(e) => setMetadata({ ...metadata, category: e.target.value })}
                    placeholder="e.g. Cybersecurity & Privacy"
                    className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-grc-300 uppercase mb-1">Issuing Authority Body</label>
                  <input
                    type="text"
                    value={metadata.authority_body}
                    onChange={(e) => setMetadata({ ...metadata, authority_body: e.target.value })}
                    placeholder="e.g. ISO / IEC / NIST"
                    className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* STEP 2 (spreadsheets): COLUMN MAPPING */}
        {step === 'map' && activeTable && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-grc-300 uppercase mb-1">Sheet</label>
                <select value={mapping.sheet} onChange={(e) => setMapping(prev => ({ ...prev, sheet: Number(e.target.value), header_row: 0, columns: {} }))} className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white">
                  {tables.map((table, i) => <option key={table.name + i} value={i}>{table.name} ({table.rows.length} rows)</option>)}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-grc-300 uppercase mb-1">Header row</label>
                <select value={mapping.header_row} onChange={(e) => setMapping(prev => ({ ...prev, header_row: Number(e.target.value) }))} className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white">
                  {activeTable.rows.slice(0, 10).map((row, i) => <option key={i} value={i}>Row {i + 1}: {row.filter(Boolean).join(' | ').slice(0, 70) || '(empty)'}</option>)}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
              {FIELD_LABELS.map(([field, label, required]) => (
                <div key={field}>
                  <label className="block font-semibold text-grc-300 uppercase mb-1">{label}{required && ' *'}</label>
                  <select value={mapping.columns[field] ?? ''} onChange={(e) => setColumn(field, e.target.value)} className={`w-full p-2 bg-grc-800 border rounded-xl text-white ${required && mapping.columns[field] === undefined ? 'border-rose-500/70' : 'border-grc-700'}`}>
                    <option value="">{required ? 'Choose a column' : 'Not in this file'}</option>
                    {columnOptions.map(option => <option key={option.index} value={option.index}>{option.label}</option>)}
                  </select>
                </div>
              ))}
            </div>
            <label className="flex items-center gap-2 text-grc-300">
              <input type="checkbox" checked={mapping.carryCategory} onChange={(e) => setMapping(prev => ({ ...prev, carryCategory: e.target.checked }))} />
              Carry the category down to the rows below it when their category cell is blank
            </label>
            <p className="text-grc-400">
              If the clause ID and the title are in the same cell (e.g. "GV.OC-01: The mission is understood"), choose that column for both and the ID is split off.
            </p>

            <div className="flex items-center gap-3 text-grc-300">
              <span><strong className="text-white font-mono">{mapped.clauses.length}</strong> clauses found</span>
              {mapped.skipped > 0 && <span className="text-amber-300">{mapped.skipped} rows skipped because the clause ID cell is blank</span>}
            </div>
            <div className="max-h-[320px] overflow-auto rounded-2xl border border-grc-700/80">
              <table className="w-full text-left border-collapse">
                <thead className="bg-grc-800/90 sticky top-0 text-grc-300 uppercase text-[10px]">
                  <tr><th className="p-2 w-28">Clause ID</th><th className="p-2 w-56">Title</th><th className="p-2">Description</th><th className="p-2 w-40">Category</th></tr>
                </thead>
                <tbody className="divide-y divide-grc-800">
                  {mapped.clauses.slice(0, 12).map((clause, i) => (
                    <tr key={i} className="align-top">
                      <td className="p-2 font-mono text-white">{clause.clause_number}</td>
                      <td className="p-2 text-white">{clause.title}</td>
                      <td className="p-2 text-grc-300"><span className="line-clamp-2">{clause.description}</span></td>
                      <td className="p-2 text-grc-300">{[clause.category, clause.subcategory].filter(Boolean).join(' / ') || '-'}</td>
                    </tr>
                  ))}
                  {mapped.clauses.length === 0 && <tr><td colSpan={4} className="p-4 text-center text-grc-400">No rows have a value in the Clause ID column yet.</td></tr>}
                </tbody>
              </table>
            </div>
            {mapped.clauses.length > 12 && <p className="text-grc-400">Showing the first 12 of {mapped.clauses.length}. You can check and edit all of them in the next step.</p>}
          </div>
        )}

        {/* STEP 3: STRUCTURED CLAUSE REVIEW SCREEN */}
        {step === 'review' && (
          <div className="space-y-4">
            {/* Validation Warnings Box */}
            {validationWarnings.length > 0 && (
              <div className="p-4 rounded-xl bg-amber-950/30 border border-amber-800/60 space-y-1.5">
                <div className="flex items-center gap-2 text-amber-300 font-bold text-xs">
                  <AlertTriangle className="w-4 h-4 text-amber-400" />
                  <span>Validation Warnings ({validationWarnings.length})</span>
                </div>
                <ul className="text-xs text-amber-200 list-disc list-inside space-y-0.5">
                  {validationWarnings.map((w, i) => (
                    <li key={i}>{w} You can edit the values directly in the review table below before committing.</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Numbering check: gaps and duplicates in the clause IDs */}
            {(numbering.gaps.length > 0 || numbering.duplicates.length > 0) ? (
              <div className="p-4 rounded-xl bg-amber-950/30 border border-amber-800/60 space-y-2 text-xs">
                <div className="flex items-center gap-2 text-amber-300 font-bold">
                  <AlertTriangle className="w-4 h-4 text-amber-400" />
                  <span>Numbering check</span>
                </div>
                {numbering.duplicates.length > 0 && (
                  <p className="text-amber-200">Duplicate clause IDs (must be fixed before saving): <span className="font-mono">{numbering.duplicates.join(', ')}</span></p>
                )}
                {numbering.gaps.length > 0 && (
                  <p className="text-amber-200">
                    Possibly missing between existing numbers: <span className="font-mono">{numbering.gaps.join(', ')}{numbering.gaps.length >= 60 ? ', ...' : ''}</span>.
                    {' '}Check the source: some frameworks skip numbers on purpose (for example withdrawn controls).
                  </p>
                )}
              </div>
            ) : clauses.length > 1 && (
              <div className="p-3 rounded-xl bg-emerald-950/20 border border-emerald-800/50 text-emerald-300 text-xs flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4" /> Numbering check: no gaps or duplicates found{numbering.groupsChecked ? ` across ${numbering.groupsChecked} numbered sequences` : ''}.
              </div>
            )}

            {/* Review Controls Header */}
            <div className="p-4 rounded-2xl bg-grc-900/80 border border-grc-700/80 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="text-xs font-bold text-white">
                  Extracted Clauses: <strong className="text-brand-400 font-mono">{clauses.length}</strong>
                </span>
                <span className="text-xs text-grc-400">•</span>
                <span className="text-xs text-grc-400">
                  Source: <span className="font-mono text-grc-300">{file?.name}</span>
                </span>
              </div>

              <div className="flex items-center gap-2">
                <div className="relative min-w-[220px]">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-grc-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search clauses..."
                    className="w-full pl-8 pr-3 py-1.5 bg-grc-800 border border-grc-700 rounded-xl text-xs text-white placeholder-grc-400"
                  />
                </div>

                <button
                  onClick={handleAddClause}
                  className="px-3 py-1.5 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold flex items-center gap-1 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Clause
                </button>
              </div>
            </div>

            {/* Interactive Review Table */}
            <div className="max-h-[500px] overflow-y-auto rounded-2xl border border-grc-700/80 bg-grc-900/50">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-grc-800/90 sticky top-0 z-10 border-b border-grc-700 text-grc-300 font-semibold uppercase text-[10px]">
                  <tr>
                    <th className="p-3 w-28">Clause #</th>
                    <th className="p-3 w-56">Title</th>
                    <th className="p-3">Requirement Description</th>
                    <th className="p-3 w-36">Category</th>
                    <th className="p-3 w-16 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-grc-800">
                  {clauseSections.map((section) => {
                    const isExpanded = section.clauses.length === 1 || expandedSections[section.key] !== false;

                    return (
                      <React.Fragment key={section.key}>
                        <tr className="bg-brand-950/20 border-y border-brand-900/50">
                          <td colSpan={5} className="p-2.5">
                            <button
                              type="button"
                              onClick={() => toggleSection(section.key)}
                              className="flex w-full items-center gap-2 text-left"
                            >
                              {isExpanded ? <ChevronDown className="w-4 h-4 text-brand-400" /> : <ChevronRight className="w-4 h-4 text-brand-400" />}
                              <span className="font-mono font-bold text-brand-300">{section.number}</span>
                              <span className="font-semibold text-white">{section.title}</span>
                              <span className="ml-auto text-[10px] text-grc-400">{section.clauses.length} clause{section.clauses.length === 1 ? '' : 's'}</span>
                            </button>
                          </td>
                        </tr>
                        {isExpanded && section.clauses.map(({ clause, index }) => {
                          const isMissingNum = !clause.clause_number?.trim();
                          const isMissingTitle = !clause.title?.trim();

                          return (
                            <tr key={`${section.key}-${index}`} className="hover:bg-grc-800/40 transition-colors">
                              <td className="p-2.5 align-top">
                                <input
                                  type="text"
                                  value={clause.clause_number}
                                  onChange={(e) => handleUpdateClause(index, 'clause_number', e.target.value)}
                                  placeholder="Req #"
                                  className={`w-full p-1.5 rounded-lg font-mono text-xs text-white bg-grc-800 border ${
                                    isMissingNum ? 'border-rose-500/80 bg-rose-950/20' : 'border-grc-700'
                                  }`}
                                />
                              </td>
                              <td className="p-2.5 align-top">
                                <input
                                  type="text"
                                  value={clause.title}
                                  onChange={(e) => handleUpdateClause(index, 'title', e.target.value)}
                                  placeholder="Clause Title"
                                  className={`w-full p-1.5 rounded-lg text-xs text-white bg-grc-800 border ${
                                    isMissingTitle ? 'border-amber-500/80 bg-amber-950/20' : 'border-grc-700'
                                  }`}
                                />
                              </td>
                              <td className="p-2.5 align-top">
                                <textarea
                                  rows={4}
                                  value={clause.description}
                                  onChange={(e) => handleUpdateClause(index, 'description', e.target.value)}
                                  placeholder="Requirement specification text..."
                                  className="w-full min-h-24 p-2 rounded-lg text-xs leading-relaxed text-grc-200 bg-grc-800 border border-grc-700 resize-y"
                                />
                              </td>
                              <td className="p-2.5 align-top">
                                <input
                                  type="text"
                                  value={clause.category || ''}
                                  onChange={(e) => handleUpdateClause(index, 'category', e.target.value)}
                                  placeholder="Category"
                                  className="w-full p-1.5 rounded-lg text-xs text-grc-300 bg-grc-800 border border-grc-700"
                                />
                              </td>
                              <td className="p-2.5 align-top text-center">
                                <button
                                  onClick={() => handleDeleteClause(index)}
                                  className="p-1.5 rounded-lg bg-grc-800 hover:bg-rose-600/30 text-rose-300 border border-grc-700 hover:border-rose-500/40 transition-colors"
                                  title="Discard clause"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
