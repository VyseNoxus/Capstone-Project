import React, { useState, useMemo } from 'react';
import {
  Audit,
  AuditFinding
} from '../../types';
import { Modal } from '../common/Modal';
import { StatusBadge } from '../common/StatusBadge';
import { TagBadge } from '../common/TagBadge';
import { api, getAuthHeaders } from '../../services/api';
import {
  AlertCircle,
  Plus,
  Edit,
  Trash2,
  FileText,
  Upload,
  History as HistoryIcon,
  Search,
  Download,
  ShieldCheck,
  User,
  Layers,
  Paperclip
} from 'lucide-react';

interface AuditDetailModalProps {
  isOpen: boolean;
  audit: Audit;
  onClose: () => void;
  onEditAudit: (audit: Audit) => void;
  onDeleteAudit: (audit: Audit) => void;
  onAddFinding: () => void;
  onEditFinding: (finding: AuditFinding) => void;
  onDeleteFinding: (finding: AuditFinding) => void;
}

interface AuditEvidenceDoc {
  id: string;
  name: string;
  size: string;
  uploaded_by: string;
  uploaded_at: string;
  type: string;
  download_url?: string; // Real backend URL if available
}

// Helper: download a file using authenticated fetch (sends Bearer token)
const downloadAuthenticated = async (url: string, filename: string) => {
  try {
    const res = await fetch(url, { headers: getAuthHeaders() });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objUrl;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(objUrl);
  } catch (err: any) {
    alert(`Download failed: ${err.message}`);
  }
};

export const AuditDetailModal: React.FC<AuditDetailModalProps> = ({
  isOpen,
  audit,
  onClose,
  onEditAudit,
  onDeleteAudit,
  onAddFinding,
  onEditFinding,
  onDeleteFinding
}) => {
  const [activeTab, setActiveTab] = useState<'overview' | 'findings' | 'documents' | 'history'>('overview');

  // Findings filtering
  const [severityFilter, setSeverityFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Evidence files state
  const [evidenceDocs, setEvidenceDocs] = useState<AuditEvidenceDoc[]>([
    {
      id: 'doc-1',
      name: `${audit.audit_code}_Audit_Charter_and_Scope.pdf`,
      size: '1.4 MB',
      uploaded_by: audit.auditor || 'Lead Auditor',
      uploaded_at: audit.start_date ? new Date(audit.start_date).toLocaleDateString() : '2026-03-01',
      type: 'PDF'
    },
    {
      id: 'doc-2',
      name: `${audit.audit_code}_Sample_Testing_Workpapers.xlsx`,
      size: '2.8 MB',
      uploaded_by: audit.audit_owner || 'GRC Team',
      uploaded_at: new Date().toLocaleDateString(),
      type: 'XLSX'
    }
  ]);
  const [isUploading, setIsUploading] = useState(false);

  // Dynamic audit progress calculation (closed findings / total findings * 100)
  const findings = audit.findings || [];
  const totalFindings = findings.length;
  const closedFindings = findings.filter(f => f.status === 'closed').length;
  const dynamicProgress = totalFindings > 0 ? Math.round((closedFindings / totalFindings) * 100) : (audit.status === 'completed' ? 100 : 0);

  // Combine uploaded demo docs with any real evidence files attached to findings
  const allDocs = useMemo(() => {
    const findingDocs: AuditEvidenceDoc[] = findings
      .filter(f => Boolean(f.evidence_file_name || f.evidence_file_path))
      .map(f => ({
        id: `finding-doc-${f.id}`,
        name: f.evidence_file_name || `${f.finding_code}_Evidence`,
        size: 'Attached File',
        uploaded_by: f.responsible_owner || 'Finding Owner',
        uploaded_at: f.due_date ? new Date(f.due_date).toLocaleDateString() : 'N/A',
        type: (f.evidence_file_name?.split('.').pop() || 'FILE').toUpperCase(),
        download_url: api.getFindingEvidenceDownloadUrl(f.id)
      }));
    return [...findingDocs, ...evidenceDocs];
  }, [findings, evidenceDocs]);

  // Filtered findings
  const filteredFindings = useMemo(() => {
    return findings.filter(f => {
      if (severityFilter !== 'all' && f.severity !== severityFilter) return false;
      if (statusFilter !== 'all' && f.status !== statusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchCode = f.finding_code?.toLowerCase().includes(q);
        const matchTitle = f.title?.toLowerCase().includes(q);
        const matchDesc = f.description?.toLowerCase().includes(q);
        const matchOwner = f.responsible_owner?.toLowerCase().includes(q);
        if (!matchCode && !matchTitle && !matchDesc && !matchOwner) return false;
      }
      return true;
    });
  }, [findings, severityFilter, statusFilter, searchQuery]);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploading(true);
    setTimeout(() => {
      const newDoc: AuditEvidenceDoc = {
        id: `doc-${Date.now()}`,
        name: file.name,
        size: `${(file.size / (1024 * 1024)).toFixed(2)} MB`,
        uploaded_by: audit.audit_owner || 'GRC Officer',
        uploaded_at: new Date().toLocaleDateString(),
        type: file.name.split('.').pop()?.toUpperCase() || 'FILE'
      };
      setEvidenceDocs(prev => [newDoc, ...prev]);
      setIsUploading(false);
      e.target.value = '';
    }, 600);
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Audit Detail: ${audit.audit_code} - ${audit.name}`}
      subtitle={`Auditor: ${audit.auditor} • Owner: ${audit.audit_owner}`}
      maxWidth="6xl"
      footer={
        <div className="flex items-center justify-between w-full">
          <div className="flex items-center gap-3 text-xs text-grc-400 font-mono">
            <span>Target: {audit.target_completion_date ? new Date(audit.target_completion_date).toLocaleDateString() : 'Not specified'}</span>
            <span>•</span>
            <span className="text-brand-400 font-bold">Progress: {dynamicProgress}%</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => onEditAudit(audit)}
              className="px-3.5 py-2 rounded-xl bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 border border-amber-500/40 text-xs font-semibold flex items-center gap-1.5 transition-colors"
            >
              <Edit className="w-3.5 h-3.5" /> Edit Audit
            </button>
            <button
              onClick={() => onDeleteAudit(audit)}
              className="px-3.5 py-2 rounded-xl bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 border border-rose-500/40 text-xs font-semibold flex items-center gap-1.5 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" /> Delete Audit
            </button>
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-grc-800 hover:bg-grc-700 text-grc-200 text-xs font-semibold transition-colors"
            >
              Close
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-5 text-sm">
        {/* Navigation Tabs */}
        <div className="flex items-center gap-1 border-b border-grc-700/80 pb-2">
          <button
            onClick={() => setActiveTab('overview')}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all ${
              activeTab === 'overview'
                ? 'bg-brand-600 text-white shadow-md shadow-brand-600/25'
                : 'text-grc-400 hover:text-white hover:bg-grc-800'
            }`}
          >
            <Layers className="w-3.5 h-3.5" /> Overview
          </button>
          <button
            onClick={() => setActiveTab('findings')}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all ${
              activeTab === 'findings'
                ? 'bg-brand-600 text-white shadow-md shadow-brand-600/25'
                : 'text-grc-400 hover:text-white hover:bg-grc-800'
            }`}
          >
            <AlertCircle className="w-3.5 h-3.5" /> Findings ({findings.length})
          </button>
          <button
            onClick={() => setActiveTab('documents')}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all ${
              activeTab === 'documents'
                ? 'bg-brand-600 text-white shadow-md shadow-brand-600/25'
                : 'text-grc-400 hover:text-white hover:bg-grc-800'
            }`}
          >
            <FileText className="w-3.5 h-3.5" /> Documents / Evidence ({evidenceDocs.length})
          </button>
          <button
            onClick={() => setActiveTab('history')}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all ${
              activeTab === 'history'
                ? 'bg-brand-600 text-white shadow-md shadow-brand-600/25'
                : 'text-grc-400 hover:text-white hover:bg-grc-800'
            }`}
          >
            <HistoryIcon className="w-3.5 h-3.5" /> History
          </button>
        </div>

        {/* Tab 1: OVERVIEW */}
        {activeTab === 'overview' && (
          <div className="space-y-5 animate-in fade-in duration-150">
            {/* Metadata Summary Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3.5 rounded-xl bg-grc-800/60 border border-grc-700/60">
                <span className="text-grc-400 block mb-1 font-medium">Audit Type</span>
                <TagBadge value={audit.audit_type} size="sm" />
              </div>
              <div className="p-3.5 rounded-xl bg-grc-800/60 border border-grc-700/60">
                <span className="text-grc-400 block mb-1 font-medium">Audit Status</span>
                <StatusBadge status={audit.status} size="sm" />
              </div>
              <div className="p-3.5 rounded-xl bg-grc-800/60 border border-grc-700/60">
                <span className="text-grc-400 block mb-1 font-medium">Year / Start Date</span>
                <span className="font-semibold text-white">{audit.audit_year ?? '-'} · {audit.start_date ? new Date(audit.start_date).toLocaleDateString() : 'Not specified'}</span>
              </div>
              <div className="p-3.5 rounded-xl bg-grc-800/60 border border-grc-700/60">
                <span className="text-grc-400 block mb-1 font-medium">Target Completion</span>
                <span className="font-semibold text-white">{audit.target_completion_date ? new Date(audit.target_completion_date).toLocaleDateString() : 'Not specified'}</span>
              </div>
            </div>

            {/* Progress & Findings Statistics */}
            <div className="p-5 rounded-2xl bg-grc-900/80 border border-grc-700/80 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="font-bold text-sm text-white flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-brand-400" /> Audit Progress & Finding Remediation
                  </h4>
                  <p className="text-xs text-grc-400">
                    Dynamically calculated based on closed findings ({closedFindings} of {totalFindings} closed)
                  </p>
                </div>
                <span className="text-2xl font-bold font-mono text-brand-400">{dynamicProgress}%</span>
              </div>

              {/* Dynamic Progress Bar */}
              <div className="w-full bg-grc-950 rounded-full h-3.5 overflow-hidden p-0.5 border border-grc-700">
                <div 
                  className="bg-gradient-to-r from-brand-600 to-emerald-500 h-full rounded-full transition-all duration-500 shadow-sm"
                  style={{ width: `${dynamicProgress}%` }}
                />
              </div>

              {/* Severity breakdown pills */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                <div className="p-3 rounded-xl bg-rose-950/20 border border-rose-800/40 flex items-center justify-between">
                  <span className="text-xs text-rose-300 font-semibold">Critical</span>
                  <span className="font-bold font-mono text-white text-base">
                    {findings.filter(f => f.severity === 'critical').length}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-orange-950/20 border border-orange-800/40 flex items-center justify-between">
                  <span className="text-xs text-orange-300 font-semibold">High</span>
                  <span className="font-bold font-mono text-white text-base">
                    {findings.filter(f => f.severity === 'high').length}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-amber-950/20 border border-amber-800/40 flex items-center justify-between">
                  <span className="text-xs text-amber-300 font-semibold">Medium</span>
                  <span className="font-bold font-mono text-white text-base">
                    {findings.filter(f => f.severity === 'medium').length}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-emerald-950/20 border border-emerald-800/40 flex items-center justify-between">
                  <span className="text-xs text-emerald-300 font-semibold">Low</span>
                  <span className="font-bold font-mono text-white text-base">
                    {findings.filter(f => f.severity === 'low').length}
                  </span>
                </div>
              </div>
            </div>

            {/* Scope & Objectives */}
            <div className="p-5 rounded-2xl bg-grc-900/60 border border-grc-700/80 space-y-2">
              <h4 className="text-xs font-bold text-grc-300 uppercase tracking-wider">Audit Scope & Methodology</h4>
              <p className="text-xs text-grc-200 leading-relaxed whitespace-pre-wrap">{audit.scope || 'No scope defined.'}</p>
              
              {audit.executive_summary && (
                <div className="pt-3 mt-3 border-t border-grc-800">
                  <h4 className="text-xs font-bold text-grc-300 uppercase tracking-wider">Executive Summary</h4>
                  <p className="text-xs text-grc-300 leading-relaxed mt-1 whitespace-pre-wrap">{audit.executive_summary}</p>
                </div>
              )}
            </div>

            {/* Ownership & Stakeholders */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl bg-grc-800/40 border border-grc-700/60 flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-brand-500/20 flex items-center justify-center text-brand-400">
                  <User className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-[11px] text-grc-400 font-medium">Assigned Lead Auditor</div>
                  <div className="text-sm font-semibold text-white">{audit.auditor}</div>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-grc-800/40 border border-grc-700/60 flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-emerald-500/20 flex items-center justify-center text-emerald-400">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-[11px] text-grc-400 font-medium">Internal Audit Owner</div>
                  <div className="text-sm font-semibold text-white">{audit.audit_owner}</div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Tab 2: FINDINGS */}
        {activeTab === 'findings' && (
          <div className="space-y-4 animate-in fade-in duration-150">
            {/* Findings Toolbar: Search & Filters */}
            <div className="p-4 rounded-2xl bg-grc-900/70 border border-grc-700/80 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[280px]">
                {/* Search */}
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-grc-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search findings by code, title, owner..."
                    className="w-full pl-8 pr-3 py-1.5 bg-grc-800 border border-grc-700 rounded-xl text-xs text-white placeholder-grc-400 focus:outline-none focus:border-brand-500"
                  />
                </div>

                {/* Severity Filter */}
                <select
                  value={severityFilter}
                  onChange={(e) => setSeverityFilter(e.target.value)}
                  className="px-3 py-1.5 bg-grc-800 border border-grc-700 rounded-xl text-xs text-grc-200"
                >
                  <option value="all">All Severities</option>
                  <option value="critical">Critical</option>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>

                {/* Status Filter */}
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="px-3 py-1.5 bg-grc-800 border border-grc-700 rounded-xl text-xs text-grc-200"
                >
                  <option value="all">All Statuses</option>
                  <option value="open">Open</option>
                  <option value="remediation_in_progress">Remediation in Progress</option>
                  <option value="pending_verification">Pending Verification</option>
                  <option value="closed">Closed</option>
                </select>
              </div>

              <button
                onClick={onAddFinding}
                className="px-3.5 py-1.5 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm transition-all"
              >
                <Plus className="w-3.5 h-3.5" /> Add Finding
              </button>
            </div>

            {/* Findings List */}
            <div className="space-y-3">
              {filteredFindings.length === 0 ? (
                <div className="p-8 text-center text-grc-400 text-xs border border-dashed border-grc-700/80 rounded-2xl">
                  No findings match the selected filters.
                </div>
              ) : (
                filteredFindings.map((f) => (
                  <div key={f.id} className="p-4 rounded-xl bg-grc-800/80 border border-grc-700 space-y-2 hover:border-grc-600 transition-colors">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-bold text-xs text-brand-400">{f.finding_code}</span>
                        <StatusBadge status={f.severity} size="sm" />
                        <h5 className="font-bold text-xs text-white">{f.title}</h5>
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusBadge status={f.status} size="sm" />
                        <button
                          onClick={() => onEditFinding(f)}
                          className="p-1 rounded bg-grc-900 hover:bg-amber-600/30 text-amber-300 text-xs border border-grc-700"
                          title="Edit Finding"
                        >
                          <Edit className="w-3 h-3" />
                        </button>
                        <button
                          onClick={() => onDeleteFinding(f)}
                          className="p-1 rounded bg-grc-900 hover:bg-rose-600/30 text-rose-300 text-xs border border-grc-700"
                          title="Delete Finding"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    <p className="text-xs text-grc-300 leading-relaxed whitespace-pre-wrap">{f.description}</p>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 text-xs">
                      <div className="p-2.5 rounded-lg bg-grc-900 border border-grc-800">
                        <span className="text-grc-400 font-semibold block mb-0.5">Auditor Recommendation:</span>
                        <p className="text-grc-200">{f.recommendation || '-'}</p>
                      </div>
                      <div className="p-2.5 rounded-lg bg-grc-900 border border-grc-800">
                        <span className="text-grc-400 font-semibold block mb-0.5">Planned Actions & Owner:</span>
                        <p className="text-grc-200 whitespace-pre-wrap">{f.remediation_plan || 'Pending remediation plan'}</p>
                        <p className="text-grc-400 mt-1">Action party: <span className="text-grc-200">{f.responsible_owner}</span>{f.responsible_bu ? <> · BU: <span className="text-grc-200">{f.responsible_bu}</span></> : null}</p>
                      </div>
                      <div className="p-2.5 rounded-lg bg-grc-900 border border-grc-800">
                        <span className="text-grc-400 font-semibold block mb-0.5">Actions Done:</span>
                        <p className="text-grc-200 whitespace-pre-wrap">{f.actions_done || '-'}</p>
                      </div>
                    </div>

                    {(f.governance_remarks || f.document_reference) && (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                        <div className="p-2.5 rounded-lg bg-grc-900 border border-grc-800">
                          <span className="text-grc-400 font-semibold block mb-0.5">Governance Remarks:</span>
                          <p className="text-grc-200 whitespace-pre-wrap">{f.governance_remarks || '-'}</p>
                        </div>
                        <div className="p-2.5 rounded-lg bg-grc-900 border border-grc-800">
                          <span className="text-grc-400 font-semibold block mb-0.5">Document Reference:</span>
                          <p className="text-grc-200 whitespace-pre-wrap">{f.document_reference || '-'}</p>
                        </div>
                      </div>
                    )}

                    {/* Finding Evidence Attachment */}
                    {f.evidence_file_name && (
                      <div className="flex items-center justify-between p-2 rounded-lg bg-grc-900/80 border border-grc-700/60 mt-1">
                        <span className="text-[11px] font-mono text-grc-300 flex items-center gap-1.5 truncate max-w-[70%]">
                          <Paperclip className="w-3.5 h-3.5 text-brand-400 flex-shrink-0" />
                          <span className="truncate">{f.evidence_file_name}</span>
                        </span>
                        <button
                          onClick={() => downloadAuthenticated(api.getFindingEvidenceDownloadUrl(f.id), f.evidence_file_name || 'finding_evidence')}
                          className="px-2.5 py-1 rounded-lg bg-brand-600/20 hover:bg-brand-600/30 text-brand-300 border border-brand-500/30 text-xs font-semibold flex items-center gap-1 transition-colors"
                        >
                          <Download className="w-3 h-3" /> Evidence
                        </button>
                      </div>
                    )}

                    <div className="flex items-center justify-between text-[11px] text-grc-400 pt-1 font-mono">
                      <span>Due Date: {new Date(f.due_date).toLocaleDateString()}</span>
                      {f.closure_date && <span className="text-emerald-400">Closed on: {new Date(f.closure_date).toLocaleDateString()}</span>}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* Tab 3: DOCUMENTS / EVIDENCE */}
        {activeTab === 'documents' && (
          <div className="space-y-4 animate-in fade-in duration-150">
            {/* Header & Upload Action */}
            <div className="p-4 rounded-2xl bg-grc-900/60 border border-grc-700/80 flex items-center justify-between">
              <div>
                <h4 className="font-bold text-sm text-white">Associated Audit Documents & Evidence</h4>
                <p className="text-xs text-grc-400">Supporting workpapers, test results, interviews, and remediation artifacts</p>
              </div>
              <label className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer shadow-sm transition-all">
                <Upload className="w-3.5 h-3.5" />
                <span>{isUploading ? 'Uploading...' : 'Upload Document'}</span>
                <input
                  type="file"
                  onChange={handleFileUpload}
                  className="hidden"
                  disabled={isUploading}
                />
              </label>
            </div>

            {/* Documents List */}
            <div className="space-y-3">
              {allDocs.map((doc) => (
                <div
                  key={doc.id}
                  className="p-4 rounded-xl bg-grc-800/70 border border-grc-700 flex items-center justify-between hover:bg-grc-800 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-brand-500/10 border border-brand-500/20 flex items-center justify-center text-brand-400 font-mono text-xs font-bold">
                      {doc.type}
                    </div>
                    <div>
                      <div className="font-semibold text-xs text-white">{doc.name}</div>
                      <div className="text-[11px] text-grc-400 flex items-center gap-2 mt-0.5">
                        <span>{doc.size}</span>
                        <span>•</span>
                        <span>Uploaded by {doc.uploaded_by}</span>
                        <span>•</span>
                        <span>{doc.uploaded_at}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => {
                        if (doc.download_url) {
                          downloadAuthenticated(doc.download_url, doc.name);
                        } else {
                          // No backend URL — show informative message instead of alert
                          const msg = `'${doc.name}' is a demonstration file.\nReal uploaded documents will have a working Download button.`;
                          console.info(msg);
                          alert(msg);
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-grc-900 hover:bg-grc-700 text-grc-200 text-xs font-semibold flex items-center gap-1.5 border border-grc-700"
                    >
                      <Download className="w-3.5 h-3.5" /> Download
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Tab 4: HISTORY */}
        {activeTab === 'history' && (
          <div className="space-y-4 animate-in fade-in duration-150">
            <div className="p-4 rounded-2xl bg-grc-900/60 border border-grc-700/80">
              <h4 className="font-bold text-sm text-white">Audit Chronological History & Ledger</h4>
              <p className="text-xs text-grc-400">Milestone timeline and status transitions recorded for this audit</p>
            </div>

            <div className="relative pl-6 space-y-6 before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-grc-700">
              {/* Event 1 */}
              <div className="relative">
                <div className="absolute -left-6 top-1 w-3.5 h-3.5 rounded-full bg-brand-500 border-2 border-grc-900" />
                <div>
                  <span className="text-[10px] font-mono text-grc-400 uppercase">{new Date(audit.start_date).toLocaleDateString()}</span>
                  <h5 className="font-bold text-xs text-white mt-0.5">Audit Initialized</h5>
                  <p className="text-xs text-grc-300 mt-0.5">
                    Audit chartered by {audit.audit_owner} with scope: {audit.scope.slice(0, 100)}...
                  </p>
                </div>
              </div>

              {/* Event 2 */}
              <div className="relative">
                <div className="absolute -left-6 top-1 w-3.5 h-3.5 rounded-full bg-amber-500 border-2 border-grc-900" />
                <div>
                  <span className="text-[10px] font-mono text-grc-400 uppercase">Fieldwork Phase</span>
                  <h5 className="font-bold text-xs text-white mt-0.5">Findings Logged</h5>
                  <p className="text-xs text-grc-300 mt-0.5">
                    {totalFindings} findings identified and assigned to relevant operational owners.
                  </p>
                </div>
              </div>

              {/* Event 3 */}
              <div className="relative">
                <div className="absolute -left-6 top-1 w-3.5 h-3.5 rounded-full bg-emerald-500 border-2 border-grc-900" />
                <div>
                  <span className="text-[10px] font-mono text-grc-400 uppercase">Remediation Status</span>
                  <h5 className="font-bold text-xs text-white mt-0.5">Dynamic Progress Updated: {dynamicProgress}%</h5>
                  <p className="text-xs text-grc-300 mt-0.5">
                    {closedFindings} findings verified as closed. Target audit completion date is {new Date(audit.target_completion_date).toLocaleDateString()}.
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
