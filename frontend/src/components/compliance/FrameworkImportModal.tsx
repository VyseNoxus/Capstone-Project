import React, { useState, useMemo } from 'react';
import { Modal } from '../common/Modal';
import { api } from '../../services/api';
import { 
  Upload, 
  FileText, 
  AlertTriangle, 
  CheckCircle2, 
  Trash2, 
  Plus, 
  Edit, 
  Search, 
  ArrowLeft, 
  Sparkles,
  Layers,
  Database,
  Info,
  ChevronDown,
  ChevronRight
} from 'lucide-react';

interface ExtractedClause {
  clause_number: string;
  title: string;
  description: string;
  category?: string;
  subcategory?: string;
  sort_order?: number;
}

interface ClauseSection {
  key: string;
  number: string;
  title: string;
  parentIndex?: number;
  clauses: Array<{ clause: ExtractedClause; index: number }>;
}

const getSectionNumber = (clauseNumber: string): string => {
  const parts = clauseNumber.trim().split('.');
  return parts.length >= 2 && parts.every(part => /^\d+$/.test(part))
    ? parts.slice(0, 2).join('.')
    : clauseNumber.trim();
};

const formatRequirementText = (text: string): string => text
  .replace(/[ \t]{2,}/g, ' ')
  .replace(/\s+((?:\([a-z]\)|\([ivx]+\)|[a-z]\)|[•●]))\s*/gi, '\n$1 ')
  .replace(/\s+(\d+\))\s*/g, '\n    $1 ')
  .replace(/((?:^|\n)\s*(?:[a-z]|\d+)\)\s*)([a-z])\s+(?=[a-z]{2,}\b)/gim, '$1$2')
  .replace(/\n{3,}/g, '\n\n')
  .trim();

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
  const [step, setStep] = useState<'upload' | 'review'>('upload');
  const [file, setFile] = useState<File | null>(null);
  const [isExtracting, setIsExtracting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [parser, setParser] = useState<'auto' | 'ccop' | 'iso' | 'generic'>('auto');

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
  const [editingDescriptions, setEditingDescriptions] = useState<Record<number, boolean>>({});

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

      const res = await api.extractFrameworkFile(formData);
      if (!res.clauses || res.clauses.length === 0) {
        throw new Error('No clauses could be extracted from this file. Please ensure it contains structured clause text or table rows.');
      }

      setClauses(res.clauses);
      setEditingDescriptions({});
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
          clause_number: c.clause_number.trim() || `REQ-${idx + 1}`,
          title: c.title.trim() || `Clause ${c.clause_number}`,
          description: c.description.trim() || 'No description provided',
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
    const parentTitles = new Map<string, { title: string; index: number }>();

    clauses.forEach((clause, index) => {
      const sectionNumber = getSectionNumber(clause.clause_number);
      if (clause.clause_number.trim() === sectionNumber && clause.title.trim()) {
        parentTitles.set(sectionNumber, { title: clause.title.trim(), index });
      }
    });

    filteredClauses.forEach((clause) => {
      const index = clauses.indexOf(clause);
      const sectionNumber = getSectionNumber(clause.clause_number);
      const key = sectionNumber;
      const existing = sections.get(key);
      const parent = parentTitles.get(sectionNumber);

      if (existing) {
        existing.clauses.push({ clause, index });
      } else {
        sections.set(key, {
          key,
          number: sectionNumber,
          title: parent?.title || clause.title,
          parentIndex: parent?.index,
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
    setClauses([]);
    setExpandedSections({});
    setEditingDescriptions({});
    setError(null);
    setParser('auto');
    setMetadata({ code: '', name: '', version: '1.0', description: '', category: 'Cybersecurity', authority_body: 'Standard Body' });
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title={step === 'upload' ? 'Import Compliance Framework (CSV / XLSX / PDF)' : `Review & Finalize Framework: ${metadata.name}`}
      subtitle={
        step === 'upload' 
          ? 'Upload compliance standards in CSV, XLSX spreadsheets, or PDF format for deterministic clause parsing'
          : `Review ${clauses.length} parsed clauses, correct errors, and commit to PostgreSQL database`
      }
      maxWidth={step === 'upload' ? '2xl' : '6xl'}
      footer={
        <div className="flex items-center justify-between w-full">
          {step === 'review' ? (
            <button
              onClick={() => setStep('upload')}
              disabled={isSaving}
              className="px-4 py-2 rounded-xl bg-grc-800 hover:bg-grc-700 text-grc-300 text-xs font-semibold flex items-center gap-1.5 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back to Upload
            </button>
          ) : <div />}

          <div className="flex items-center gap-2">
            <button
              onClick={handleClose}
              disabled={isExtracting || isSaving}
              className="px-4 py-2 rounded-xl bg-grc-800 hover:bg-grc-700 text-grc-300 text-xs font-semibold"
            >
              Cancel
            </button>

            {step === 'upload' ? (
              <button
                onClick={handleExtract}
                disabled={!file || isExtracting}
                className="px-5 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-2 shadow-md shadow-brand-600/25 transition-all"
              >
                {isExtracting ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    Extracting Clauses...
                  </>
                ) : (
                  <>
                    <FileText className="w-3.5 h-3.5 text-amber-300" />
                    Extract & Review Clauses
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
                accept=".csv, .xlsx, .xls, .pdf"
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
                <label className="block font-semibold text-grc-300 uppercase mb-1">Parser Profile</label>
                <select value={parser} onChange={(e) => setParser(e.target.value as typeof parser)} className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white">
                  <option value="auto">Auto Detect</option>
                  <option value="ccop">CCoP</option>
                  <option value="iso">ISO</option>
                  <option value="generic">Generic</option>
                </select>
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

        {/* STEP 2: STRUCTURED CLAUSE REVIEW SCREEN */}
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
                          <td colSpan={4} className="p-2.5">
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
                                {editingDescriptions[index] ? (
                                  <div className="space-y-1.5">
                                    <textarea
                                      rows={5}
                                      value={clause.description}
                                      onChange={(e) => handleUpdateClause(index, 'description', e.target.value)}
                                      placeholder="Requirement specification text..."
                                      className="w-full min-h-28 p-2 rounded-lg text-xs leading-relaxed text-grc-200 bg-grc-800 border border-grc-700 resize-y"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => setEditingDescriptions(prev => ({ ...prev, [index]: false }))}
                                      className="text-[10px] text-brand-300 hover:text-brand-200 font-semibold"
                                    >
                                      Done editing
                                    </button>
                                  </div>
                                ) : (
                                  <div className="space-y-1.5">
                                    <div className="max-h-28 overflow-y-auto rounded-lg bg-grc-800 border border-grc-700 p-2 text-xs leading-relaxed text-grc-200 whitespace-pre-wrap">
                                      {formatRequirementText(clause.description || 'No description provided')}
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => setEditingDescriptions(prev => ({ ...prev, [index]: true }))}
                                      className="text-[10px] text-brand-300 hover:text-brand-200 font-semibold flex items-center gap-1"
                                    >
                                      <Edit className="w-3 h-3" /> Edit description
                                    </button>
                                  </div>
                                )}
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
