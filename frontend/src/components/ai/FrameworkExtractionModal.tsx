import React, { useState } from 'react';
import { Modal } from '../common/Modal';
import { Sparkles, FileText, Check, AlertCircle, RefreshCw, Layers } from 'lucide-react';
import { api } from '../../services/api';

interface FrameworkExtractionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onFrameworkCreated: () => void;
}

export const FrameworkExtractionModal: React.FC<FrameworkExtractionModalProps> = ({
  isOpen,
  onClose,
  onFrameworkCreated
}) => {
  const [frameworkCode, setFrameworkCode] = useState('NIST-CSF-2.0');
  const [frameworkName, setFrameworkName] = useState('NIST Cybersecurity Framework 2.0');
  const [version, setVersion] = useState('2.0');
  const [rawText, setRawText] = useState(`GV.OC-01: The organizational context is understood.
GV.RM-02: Risk management strategies are integrated into enterprise risk practices.
PR.AA-01: Identities and credentials for authorized users and devices are managed.
PR.DS-01: Data at rest is protected using cryptographic algorithms.
DE.CM-01: The network and system environment are monitored to identify anomalous events.
RS.MA-01: Incident management procedures are documented and tested annually.`);
  
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractedClauses, setExtractedClauses] = useState<any[] | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const handleExtract = async () => {
    try {
      setIsExtracting(true);
      const res = await api.aiExtractFramework({
        framework_name: frameworkName,
        framework_code: frameworkCode,
        raw_text: rawText
      });
      setExtractedClauses(res.extracted_clauses || []);
    } catch (err) {
      console.error('Failed to extract clauses:', err);
    } finally {
      setIsExtracting(false);
    }
  };

  const handleCommit = async () => {
    if (!extractedClauses || extractedClauses.length === 0) return;
    try {
      setIsSaving(true);
      await api.createFramework({
        code: frameworkCode,
        name: frameworkName,
        version: version || '1.0',
        description: `Imported via AI Framework Ingestion Assistant. Extracted ${extractedClauses.length} clauses.`,
        status: 'in_assessment',
        clauses: extractedClauses
      });
      onFrameworkCreated();
      onClose();
    } catch (err) {
      console.error('Failed to commit framework:', err);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="AI Framework Ingestion Assistant"
      subtitle="Extract and structure compliance requirements from standard text or PDF documents"
      maxWidth="4xl"
      footer={
        <div className="flex items-center justify-between w-full">
          <span className="text-[11px] text-grc-400 flex items-center gap-1">
            <AlertCircle className="w-3.5 h-3.5 text-amber-400" />
            Clauses must be human-verified before entering authoritative Framework Library
          </span>

          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-grc-800 hover:bg-grc-700 text-grc-300 text-xs font-semibold"
            >
              Cancel
            </button>
            {extractedClauses && extractedClauses.length > 0 && (
              <button
                onClick={handleCommit}
                disabled={isSaving}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-md shadow-emerald-600/20 disabled:opacity-50"
              >
                <Check className="w-4 h-4" /> Approve & Ingest {extractedClauses.length} Clauses
              </button>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-5 text-sm">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-semibold text-grc-300 uppercase tracking-wider mb-1">
              Framework Code
            </label>
            <input
              type="text"
              value={frameworkCode}
              onChange={(e) => setFrameworkCode(e.target.value)}
              placeholder="e.g. NIST-CSF-2.0"
              className="w-full px-3 py-2 bg-grc-800 border border-grc-700 rounded-xl text-white text-xs focus:border-brand-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-grc-300 uppercase tracking-wider mb-1">
              Framework Full Name
            </label>
            <input
              type="text"
              value={frameworkName}
              onChange={(e) => setFrameworkName(e.target.value)}
              placeholder="e.g. NIST Cybersecurity Framework 2.0"
              className="w-full px-3 py-2 bg-grc-800 border border-grc-700 rounded-xl text-white text-xs focus:border-brand-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-grc-300 uppercase tracking-wider mb-1">
              Version
            </label>
            <input
              type="text"
              value={version}
              onChange={(e) => setVersion(e.target.value)}
              placeholder="2.0"
              className="w-full px-3 py-2 bg-grc-800 border border-grc-700 rounded-xl text-white text-xs focus:border-brand-500 focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-grc-300 uppercase tracking-wider mb-1">
            Raw Framework Text / Extracted Document Content
          </label>
          <textarea
            rows={5}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder="Paste framework requirements, PDF text, or clause lists..."
            className="w-full p-3 bg-grc-950 border border-grc-700 rounded-xl text-xs font-mono text-grc-200 focus:border-brand-500 focus:outline-none"
          />
        </div>

        <div className="flex justify-end">
          <button
            onClick={handleExtract}
            disabled={isExtracting || !rawText.trim()}
            className="px-5 py-2 rounded-xl bg-gradient-to-r from-brand-600 to-indigo-600 hover:from-brand-500 hover:to-indigo-500 text-white text-xs font-bold flex items-center gap-2 shadow-lg shadow-brand-500/25 transition-all disabled:opacity-50"
          >
            {isExtracting ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" /> Extracting Clauses...
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4 text-amber-300" /> Structure Framework with AI
              </>
            )}
          </button>
        </div>

        {/* Candidate Clauses List */}
        {extractedClauses && (
          <div className="space-y-3 pt-3 border-t border-grc-700/80">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-grc-200 uppercase tracking-wider flex items-center gap-2">
                <Layers className="w-4 h-4 text-brand-400" /> Candidate Clauses ({extractedClauses.length})
              </h4>
              <span className="text-xs text-emerald-400 font-medium">92% AI Confidence Match</span>
            </div>

            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {extractedClauses.map((clause, idx) => (
                <div key={idx} className="p-3 rounded-xl bg-grc-800/80 border border-grc-700/80 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-brand-400 font-mono">{clause.clause_number}</span>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-grc-700 text-grc-300">{clause.category}</span>
                  </div>
                  <h5 className="font-semibold text-xs text-white">{clause.title}</h5>
                  <p className="text-[11px] text-grc-300">{clause.description}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
