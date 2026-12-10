import React, { useEffect, useMemo, useState } from 'react';
import { ExternalLink, FileText, Layers, Plus, RefreshCw } from 'lucide-react';
import { DataTable, Column } from '../common/DataTable';
import { MetricCard } from '../common/MetricCard';
import { Modal } from '../common/Modal';
import { StatusBadge } from '../common/StatusBadge';
import { TagBadge } from '../common/TagBadge';
import { api } from '../../services/api';
import { DocumentGovernanceStatus, GovernedDocument } from '../../types';

const statuses: DocumentGovernanceStatus[] = ['draft', 'under_review', 'pending_approval', 'approved', 'rejected', 'superseded', 'archived'];
type SummaryFilter = 'all' | 'pending_review' | 'pending_approval' | 'approved' | 'unmapped';

export const DocumentGovernanceRegister: React.FC<{ actions?: React.ReactNode }> = ({ actions }) => {
  const [documents, setDocuments] = useState<GovernedDocument[]>([]);
  const [type, setType] = useState('all');
  const [status, setStatus] = useState('all');
  const [summaryFilter, setSummaryFilter] = useState<SummaryFilter>('all');
  const [selected, setSelected] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [workflowError, setWorkflowError] = useState<string | null>(null);
  const [frameworks, setFrameworks] = useState<any[]>([]);
  const [frameworkId, setFrameworkId] = useState('');
  const [requirements, setRequirements] = useState<any[]>([]);
  const [requirementId, setRequirementId] = useState('');
  const [mappingReason, setMappingReason] = useState('');
  const [isSavingMapping, setIsSavingMapping] = useState(false);

  const loadDocuments = async () => {
    setLoading(true);
    try {
      const response = await api.getDocumentGovernance();
      setDocuments(response.documents || []);
    } catch (error) {
      console.error('Failed to load document governance register:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadDocuments(); }, []);

  useEffect(() => {
    api.getFrameworks()
      .then(response => {
        const availableFrameworks = response.frameworks || [];
        setFrameworks(availableFrameworks);
        setFrameworkId(availableFrameworks[0]?.id || '');
      })
      .catch(error => console.error('Failed to load frameworks for document mapping:', error));
  }, []);

  useEffect(() => {
    if (!frameworkId) {
      setRequirements([]);
      return;
    }
    setRequirementId('');
    api.getFramework(frameworkId)
      .then(response => setRequirements(response.requirements || []))
      .catch(error => console.error('Failed to load framework requirements for document mapping:', error));
  }, [frameworkId]);

  const openDocument = async (document: GovernedDocument) => {
    try {
      setWorkflowError(null);
      setSelected(await api.getDocumentGovernanceDetail(document.id));
    } catch (error) {
      console.error('Failed to load document governance detail:', error);
      setWorkflowError(error instanceof Error ? error.message : 'Failed to load document governance detail.');
    }
  };

  const updateStatus = async (governanceStatus: DocumentGovernanceStatus, comments?: string) => {
    if (!selected) return;
    try {
      const updated = await api.updateDocumentGovernance(selected.id, governanceStatus, comments);
      setWorkflowError(null);
      setSelected((current: any) => current ? {
        ...current,
        governance_status: updated.governance_status,
        reviewer_id: updated.reviewer_id,
        approver_id: updated.approver_id,
        review_started_at: updated.review_started_at,
        submitted_for_approval_at: updated.submitted_for_approval_at,
        approved_at: updated.approved_at,
        rejected_at: updated.rejected_at,
        approval_comments: updated.approval_comments,
      } : current);
      loadDocuments();
    } catch (error) {
      console.error('Failed to update document governance status:', error);
      setWorkflowError(error instanceof Error ? error.message : 'Failed to update governance status.');
    }
  };

  const rejectDocument = () => {
    const comments = window.prompt('Provide the reason for rejection:');
    if (comments?.trim()) void updateStatus('rejected', comments.trim());
  };

  const addMapping = async () => {
    if (!selected || !requirementId) return;
    try {
      setIsSavingMapping(true);
      setWorkflowError(null);
      await api.addDocumentGovernanceMapping(selected.id, { requirement_id: requirementId, reason: mappingReason || undefined });
      setRequirementId('');
      setMappingReason('');
      setSelected(await api.getDocumentGovernanceDetail(selected.id));
      loadDocuments();
    } catch (error) {
      console.error('Failed to add document framework mapping:', error);
      setWorkflowError(error instanceof Error ? error.message : 'Failed to add framework mapping.');
    } finally {
      setIsSavingMapping(false);
    }
  };

  const metrics = useMemo(() => ({
    total: documents.length,
    pendingReview: documents.filter(document => document.governance_status === 'under_review').length,
    pendingApproval: documents.filter(document => document.governance_status === 'pending_approval').length,
    approved: documents.filter(document => document.governance_status === 'approved').length,
    unmapped: documents.filter(document => Number(document.mapping_count || 0) === 0).length,
  }), [documents]);

  const filteredDocuments = useMemo(() => documents.filter(document => {
    if (type !== 'all' && document.document_type !== type) return false;
    if (status !== 'all' && document.governance_status !== status) return false;
    if (summaryFilter === 'pending_review') return document.governance_status === 'under_review';
    if (summaryFilter === 'pending_approval') return document.governance_status === 'pending_approval';
    if (summaryFilter === 'approved') return document.governance_status === 'approved';
    if (summaryFilter === 'unmapped') return Number(document.mapping_count || 0) === 0;
    return true;
  }), [documents, type, status, summaryFilter]);

  // Summary cards drive the status dropdown so the two never contradict each other
  // (previously a stale dropdown value could hide every row after switching cards).
  const SUMMARY_STATUS: Partial<Record<SummaryFilter, DocumentGovernanceStatus>> = {
    pending_review: 'under_review',
    pending_approval: 'pending_approval',
    approved: 'approved',
  };

  const selectSummaryFilter = (nextFilter: SummaryFilter) => {
    const resolved = summaryFilter === nextFilter ? 'all' : nextFilter;
    setSummaryFilter(resolved);
    setStatus(SUMMARY_STATUS[resolved] || 'all');
    if (resolved === 'all') setType('all');
  };

  const selectStatus = (nextStatus: string) => {
    setStatus(nextStatus);
    const matchingCard = (Object.keys(SUMMARY_STATUS) as SummaryFilter[]).find(key => SUMMARY_STATUS[key] === nextStatus);
    // Keep "Unmapped" combinable with a status; otherwise follow the dropdown.
    if (summaryFilter !== 'unmapped') setSummaryFilter(matchingCard || 'all');
  };

  const emptyMessage = summaryFilter === 'pending_approval'
    ? 'No documents are currently pending approval.'
    : summaryFilter === 'unmapped'
    ? 'All governed documents currently have framework mappings.'
    : summaryFilter === 'pending_review'
    ? 'No documents are currently pending review.'
    : summaryFilter === 'approved'
    ? 'No governed documents are currently approved.'
    : 'No controlled documents match the current governance filters.';

  const columns: Column<GovernedDocument>[] = [
    { header: 'Document', accessor: document => <div><p className="font-semibold text-white">{document.title}</p><p className="font-mono text-[10px] text-grc-400">{document.document_number || document.file_name}</p></div>, sortable: true },
    { header: 'Type', accessor: document => <TagBadge value={document.document_type} size="sm" />, sortable: true },
    { header: 'Owner', accessor: document => document.owner_name || 'Unassigned', sortable: true },
    { header: 'Version', accessor: document => <span className="font-mono text-xs">v{document.version || '1.0'}</span>, sortable: true },
    { header: 'Governance Status', accessor: document => <StatusBadge status={document.governance_status} size="sm" />, sortable: true },
    { header: 'Mappings', accessor: document => <span className="font-mono text-xs">{document.mapping_count || 0}{document.framework_code ? ` | ${document.framework_code}` : ''}</span>, sortValue: document => Number(document.mapping_count || 0), sortable: true },
    { header: 'Next Review', accessor: document => document.end_date ? new Date(document.end_date).toLocaleDateString() : '-', sortValue: document => document.end_date, sortable: true },
    { header: 'Actions', sortable: false, accessor: document => <div className="flex gap-2" onClick={event => event.stopPropagation()}>
      {document.repository_web_url && <a href={document.repository_web_url} target="_blank" rel="noreferrer" className="p-1.5 rounded border border-grc-700 text-brand-300 hover:bg-brand-600/20" title="Open document"><ExternalLink className="w-3.5 h-3.5" /></a>}
      <button onClick={() => openDocument(document)} className="p-1.5 rounded border border-grc-700 text-grc-200 hover:bg-grc-800" title="Open governance detail"><FileText className="w-3.5 h-3.5" /></button>
    </div> },
  ];

  return <div className="space-y-5">
    <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-grc-700/80 pb-4">
      <div className="min-w-0"><h3 className="font-bold text-base text-white">Document Governance Register</h3><p className="text-xs text-grc-400">Controlled documents from Document Tracking. Governance adds workflow and framework mappings without copying files.</p></div>
      <div className="flex flex-wrap items-center gap-2 shrink-0">
        <button onClick={loadDocuments} className="p-2 rounded-lg border border-grc-700 text-grc-300 hover:bg-grc-800" title="Refresh register" aria-label="Refresh register"><RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /></button>
        {actions}
      </div>
    </div>
    <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
      <MetricCard title="Total Governed" value={metrics.total} icon={FileText} variant="brand" active={summaryFilter === 'all'} onClick={() => selectSummaryFilter('all')} />
      <MetricCard title="Pending Review" value={metrics.pendingReview} icon={RefreshCw} variant="warning" active={summaryFilter === 'pending_review'} onClick={() => selectSummaryFilter('pending_review')} />
      <MetricCard title="Pending Approval" value={metrics.pendingApproval} icon={Layers} variant="purple" active={summaryFilter === 'pending_approval'} onClick={() => selectSummaryFilter('pending_approval')} />
      <MetricCard title="Approved" value={metrics.approved} icon={FileText} variant="success" active={summaryFilter === 'approved'} onClick={() => selectSummaryFilter('approved')} />
      <MetricCard title="Unmapped" value={metrics.unmapped} icon={Layers} variant="warning" active={summaryFilter === 'unmapped'} onClick={() => selectSummaryFilter('unmapped')} />
    </div>
    <DataTable columns={columns} data={filteredDocuments} searchPlaceholder="Search controlled documents..." searchKeys={['title', 'document_number', 'owner_name', 'document_type', 'governance_status']} onRowClick={openDocument}
      filterComponent={<div className="flex gap-2"><select value={type} onChange={event => setType(event.target.value)} className="bg-grc-800 border border-grc-700 rounded-lg px-2 py-2 text-xs text-white"><option value="all">All types</option>{['policy', 'procedure', 'standard', 'guideline', 'playbook'].map(value => <option key={value} value={value}>{value}</option>)}</select><select value={status} onChange={event => selectStatus(event.target.value)} className="bg-grc-800 border border-grc-700 rounded-lg px-2 py-2 text-xs text-white"><option value="all">All statuses</option>{statuses.map(value => <option key={value} value={value}>{value.replace(/_/g, ' ')}</option>)}</select></div>}
      emptyMessage={emptyMessage} />
    {selected && <Modal isOpen onClose={() => setSelected(null)} title={selected.title}>
      <div className="space-y-5 text-sm">
        {workflowError && <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">{workflowError}</div>}
        <div className="flex flex-wrap gap-2"><TagBadge value={selected.document_type} size="sm" /><StatusBadge status={selected.governance_status} size="sm" />{selected.repository_web_url && <a href={selected.repository_web_url} target="_blank" rel="noreferrer" className="text-brand-300 text-xs flex items-center gap-1"><ExternalLink className="w-3.5 h-3.5" />Open document</a>}</div>
        <div className="grid grid-cols-2 gap-3 text-xs"><div><span className="text-grc-400">Owner</span><p className="text-white">{selected.owner_name || 'Unassigned'}</p></div><div><span className="text-grc-400">Next review</span><p className="text-white">{selected.end_date ? new Date(selected.end_date).toLocaleDateString() : 'Not set'}</p></div></div>
        <div><p className="mb-2 text-xs font-semibold text-grc-300 uppercase">Governance workflow</p><div className="flex flex-wrap gap-2">{selected.governance_status === 'draft' && <button onClick={() => updateStatus('under_review')} className="rounded-lg bg-brand-600 px-3 py-2 text-xs font-semibold text-white hover:bg-brand-500">Start Review</button>}{selected.governance_status === 'under_review' && <button onClick={() => updateStatus('pending_approval')} className="rounded-lg bg-brand-600 px-3 py-2 text-xs font-semibold text-white hover:bg-brand-500">Submit for Approval</button>}{selected.governance_status === 'pending_approval' && <><button onClick={() => updateStatus('approved')} className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500">Approve</button><button onClick={rejectDocument} className="rounded-lg bg-rose-600 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-500">Reject</button></>}{selected.governance_status === 'rejected' && <button onClick={() => updateStatus('under_review')} className="rounded-lg bg-brand-600 px-3 py-2 text-xs font-semibold text-white hover:bg-brand-500">Resume Review</button>}{selected.governance_status === 'approved' && <button onClick={() => updateStatus('archived')} className="rounded-lg border border-grc-700 px-3 py-2 text-xs font-semibold text-grc-200 hover:bg-grc-800">Archive</button>}{['archived', 'superseded'].includes(selected.governance_status) && <span className="text-xs text-grc-400">This governed document is read-only.</span>}</div></div>
        <div className="space-y-3"><p className="text-xs font-semibold text-grc-300 uppercase">Framework mappings</p><div className="grid gap-2 rounded-lg border border-grc-700 bg-grc-800/40 p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto]"><select value={frameworkId} onChange={event => setFrameworkId(event.target.value)} className="min-w-0 rounded-lg border border-grc-700 bg-grc-900 px-2 py-2 text-xs text-white"><option value="">Select framework</option>{frameworks.map(framework => <option key={framework.id} value={framework.id}>{framework.code} - {framework.name}</option>)}</select><select value={requirementId} onChange={event => setRequirementId(event.target.value)} disabled={!frameworkId} className="min-w-0 rounded-lg border border-grc-700 bg-grc-900 px-2 py-2 text-xs text-white disabled:opacity-50"><option value="">Select requirement</option>{requirements.map(requirement => <option key={requirement.id} value={requirement.id}>{requirement.clause_number} - {requirement.title}</option>)}</select><input value={mappingReason} onChange={event => setMappingReason(event.target.value)} placeholder="Mapping rationale (optional)" className="min-w-0 rounded-lg border border-grc-700 bg-grc-900 px-2 py-2 text-xs text-white placeholder:text-grc-500" /><button onClick={addMapping} disabled={!requirementId || isSavingMapping} className="inline-flex items-center justify-center gap-1 rounded-lg bg-brand-600 px-3 py-2 text-xs font-semibold text-white hover:bg-brand-500 disabled:opacity-50"><Plus className="h-3.5 w-3.5" />{isSavingMapping ? 'Linking' : 'Link'}</button></div>{selected.mappings?.length ? <div className="space-y-2">{selected.mappings.map((mapping: any) => <div key={mapping.id} className="p-3 rounded-lg border border-grc-700 bg-grc-800/50 flex justify-between gap-3"><div><p className="text-white">{mapping.framework_code} {mapping.clause_number}</p><p className="text-xs text-grc-400">{mapping.requirement_title}</p></div><StatusBadge status={mapping.mapping_status} size="sm" /></div>)}</div> : <p className="text-xs text-grc-400">No requirement mappings yet.</p>}</div>
      </div>
    </Modal>}
  </div>;
};