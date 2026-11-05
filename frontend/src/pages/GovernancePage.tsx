import React, { useState, useEffect } from 'react';
import { 
  ShieldCheck, 
  Plus, 
  FileText, 
  Calendar, 
  CheckCircle2, 
  AlertCircle, 
  Clock, 
  ChevronRight, 
  Sparkles,
  ExternalLink,
  Edit,
  Trash2,
  Layers,
  ArrowRight,
  Filter,
  Download,
  Upload
} from 'lucide-react';
import { MetricCard } from '../components/common/MetricCard';
import { DataTable, Column } from '../components/common/DataTable';
import { StatusBadge } from '../components/common/StatusBadge';
import { Modal } from '../components/common/Modal';
import { PolicyDraftingModal } from '../components/ai/PolicyDraftingModal';
import { NewPolicyModal } from '../components/governance/NewPolicyModal';
import { PolicyDetailModal } from '../components/governance/PolicyDetailModal';
import { DocumentGovernanceRegister } from '../components/governance/DocumentGovernanceRegister';
import { AuditDetailModal } from '../components/governance/AuditDetailModal';
import { AuditExcelImportModal } from '../components/governance/AuditExcelImportModal';
import { api, downloadAuthenticatedFile } from '../services/api';
import { Audit, AuditFinding, GovernanceActivity, GovernanceActivityLinkEntityType, PolicyDraft } from '../types';
import { useAuth } from '../contexts/AuthContext';

type GovernanceTab = 'dashboard' | 'activities' | 'audits' | 'drafting';

interface GovernancePageProps {
  activeTab: GovernanceTab;
  onSelectTab: (tab: GovernanceTab) => void;
}

const RELATED_MODULES: Array<{ value: GovernanceActivityLinkEntityType; label: string }> = [
  { value: 'audit', label: 'Audit Register' },
  { value: 'risk', label: 'Risk Register' },
  { value: 'risk_deviation', label: 'Risk Deviations' },
  { value: 'document', label: 'Document Governance' },
  { value: 'framework', label: 'Compliance Frameworks' },
  { value: 'framework_requirement', label: 'Framework Requirements' }
];

const RelatedRecordFields: React.FC<{
  form: any;
  setForm: React.Dispatch<React.SetStateAction<any>>;
  search: string;
  setSearch: React.Dispatch<React.SetStateAction<string>>;
  options: Array<{ id: string; code: string; label: string }>;
}> = ({ form, setForm, search, setSearch, options }) => (
  <div className="space-y-3 rounded-xl border border-grc-700 bg-grc-900/40 p-3">
    <span className="block text-xs font-semibold uppercase text-grc-300">Related GRC Record</span>
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div>
        <label className="mb-1 block text-[11px] font-semibold text-grc-400">Related Module</label>
        <select
          value={form.related_entity_type}
          onChange={(e) => {
            setForm({ ...form, related_entity_type: e.target.value, related_entity_id: '' });
            setSearch('');
          }}
          className="w-full rounded-xl border border-grc-700 bg-grc-800 p-2.5 text-white"
        >
          <option value="">No related record</option>
          {RELATED_MODULES.map((module) => <option key={module.value} value={module.value}>{module.label}</option>)}
        </select>
      </div>
      <div>
        <label className="mb-1 block text-[11px] font-semibold text-grc-400">Search Related Record</label>
        <input
          type="search"
          value={search}
          disabled={!form.related_entity_type}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search ID or name"
          className="w-full rounded-xl border border-grc-700 bg-grc-800 p-2.5 text-white disabled:cursor-not-allowed disabled:opacity-50"
        />
      </div>
    </div>
    {form.related_entity_type && (
      <div>
        <label className="mb-1 block text-[11px] font-semibold text-grc-400">Related Record</label>
        <select
          value={form.related_entity_id}
          onChange={(e) => setForm({ ...form, related_entity_id: e.target.value })}
          className="w-full rounded-xl border border-grc-700 bg-grc-800 p-2.5 text-white"
        >
          <option value="">Select a related record</option>
          {options.map((record) => <option key={record.id} value={record.id}>{record.code} - {record.label}</option>)}
        </select>
      </div>
    )}
  </div>
);

export const GovernancePage: React.FC<GovernancePageProps> = ({ activeTab, onSelectTab }) => {
  const { user } = useAuth();
  
  const [dashboardData, setDashboardData] = useState<any>(null);
  const [audits, setAudits] = useState<Audit[]>([]);
  const [activities, setActivities] = useState<GovernanceActivity[]>([]);
  const [policyDrafts, setPolicyDrafts] = useState<PolicyDraft[]>([]);
  const [selectedSeverity, setSelectedSeverity] = useState<'all' | 'critical' | 'high' | 'medium' | 'low'>('all');
  
  const [selectedAudit, setSelectedAudit] = useState<Audit | null>(null);
  const [isAuditModalOpen, setIsAuditModalOpen] = useState(false);
  const [isEditAuditModalOpen, setIsEditAuditModalOpen] = useState(false);
  const [editingAudit, setEditingAudit] = useState<Audit | null>(null);

  const [isFindingModalOpen, setIsFindingModalOpen] = useState(false);
  const [isEditFindingModalOpen, setIsEditFindingModalOpen] = useState(false);
  const [editingFinding, setEditingFinding] = useState<AuditFinding | null>(null);
  const [isAuditExcelImportOpen, setIsAuditExcelImportOpen] = useState(false);

  const [isActivityModalOpen, setIsActivityModalOpen] = useState(false);
  const [isEditActivityModalOpen, setIsEditActivityModalOpen] = useState(false);
  const [editingActivity, setEditingActivity] = useState<GovernanceActivity | null>(null);

  const [isAiDraftModalOpen, setIsAiDraftModalOpen] = useState(false);
  const [isNewPolicyModalOpen, setIsNewPolicyModalOpen] = useState(false);
  const [selectedPolicyId, setSelectedPolicyId] = useState<string | null>(null);
  const [isPolicyDetailOpen, setIsPolicyDetailOpen] = useState(false);

  // Form states
  const [auditForm, setAuditForm] = useState<any>({
    name: '',
    audit_type: 'internal',
    scope: '',
    auditor: '',
    audit_owner: user?.full_name || 'GRC Manager',
    start_date: new Date().toISOString().split('T')[0],
    target_completion_date: new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString().split('T')[0],
    status: 'planned',
    progress: 0,
    executive_summary: ''
  });

  const [findingForm, setFindingForm] = useState<any>({
    finding_code: '',
    title: '',
    description: '',
    severity: 'medium',
    recommendation: '',
    remediation_plan: '',
    actions_done: '',
    responsible_owner: 'IT Operations',
    due_date: new Date(Date.now() + 14 * 24 * 3600 * 1000).toISOString().split('T')[0],
    status: 'open',
    governance_remarks: '',
    document_reference: ''
  });

  const [activityForm, setActivityForm] = useState<any>({
    name: '',
    description: '',
    owner: user?.full_name || 'GRC Team',
    start_date: new Date().toISOString().split('T')[0],
    due_date: new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString().split('T')[0],
    frequency: 'quarterly',
    status: 'upcoming',
    related_entity_type: '',
    related_entity_id: ''
  });
  const [relatedRecordSearch, setRelatedRecordSearch] = useState('');
  const [relatedRecordOptions, setRelatedRecordOptions] = useState<Array<{ id: string; code: string; label: string }>>([]);

  const loadData = async () => {
    try {
      const [dashRes, auditsRes, actRes, draftsRes] = await Promise.all([
        api.getGovernanceDashboard(),
        api.getAudits(),
        api.getActivities(),
        api.getPolicyDrafts()
      ]);
      setDashboardData(dashRes);
      setAudits(auditsRes.audits || []);
      setActivities(actRes.activities || []);
      setPolicyDrafts(draftsRes.drafts || []);
    } catch (err) {
      console.error('Failed to load governance data:', err);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    const entityType = activityForm.related_entity_type as GovernanceActivityLinkEntityType | '';
    if (!entityType || (!isActivityModalOpen && !isEditActivityModalOpen)) {
      setRelatedRecordOptions([]);
      return;
    }
    api.getActivityLinkableRecords(entityType, relatedRecordSearch)
      .then((response) => setRelatedRecordOptions(response.records || []))
      .catch((err) => console.error('Failed to load related records:', err));
  }, [activityForm.related_entity_type, relatedRecordSearch, isActivityModalOpen, isEditActivityModalOpen]);

  const handleOpenAuditDetail = async (audit: Audit) => {
    try {
      const fullAudit = await api.getAudit(audit.id);
      setSelectedAudit(fullAudit);
    } catch (err) {
      console.error('Failed to load full audit details:', err);
    }
  };

  const handleCreateAudit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createAudit(auditForm);
      setIsAuditModalOpen(false);
      loadData();
    } catch (err) {
      console.error('Failed to create audit:', err);
    }
  };

  const handleOpenEditAudit = (audit: Audit) => {
    setEditingAudit(audit);
    setAuditForm({
      audit_code: audit.audit_code,
      name: audit.name,
      audit_type: audit.audit_type,
      scope: audit.scope,
      auditor: audit.auditor,
      audit_owner: audit.audit_owner,
      start_date: audit.start_date ? new Date(audit.start_date).toISOString().split('T')[0] : '',
      target_completion_date: audit.target_completion_date ? new Date(audit.target_completion_date).toISOString().split('T')[0] : '',
      status: audit.status,
      progress: audit.progress || 0,
      executive_summary: audit.executive_summary || ''
    });
    setIsEditAuditModalOpen(true);
  };

  const handleUpdateAudit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAudit) return;
    try {
      await api.updateAudit(editingAudit.id, auditForm);
      setIsEditAuditModalOpen(false);
      setEditingAudit(null);
      loadData();
      if (selectedAudit && selectedAudit.id === editingAudit.id) {
        handleOpenAuditDetail(editingAudit);
      }
    } catch (err) {
      console.error('Failed to update audit:', err);
    }
  };

  const handleDeleteAudit = async (audit: Audit) => {
    if (!window.confirm(`Are you sure you want to delete audit "${audit.audit_code} - ${audit.name}" and all its findings?`)) return;
    try {
      await api.deleteAudit(audit.id);
      if (selectedAudit && selectedAudit.id === audit.id) {
        setSelectedAudit(null);
      }
      loadData();
    } catch (err) {
      console.error('Failed to delete audit:', err);
      alert('Failed to delete audit');
    }
  };

  const handleCreateFinding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAudit) return;
    try {
      await api.createFinding(selectedAudit.id, findingForm);
      setIsFindingModalOpen(false);
      handleOpenAuditDetail(selectedAudit);
      loadData();
    } catch (err) {
      console.error('Failed to create finding:', err);
    }
  };

  const handleOpenEditFinding = (finding: AuditFinding) => {
    setEditingFinding(finding);
    setFindingForm({
      finding_code: finding.finding_code,
      title: finding.title,
      description: finding.description,
      severity: finding.severity,
      recommendation: finding.recommendation,
      remediation_plan: finding.remediation_plan || '',
      actions_done: finding.actions_done || '',
      responsible_owner: finding.responsible_owner,
      due_date: finding.due_date ? new Date(finding.due_date).toISOString().split('T')[0] : '',
      status: finding.status,
      governance_remarks: finding.governance_remarks || '',
      document_reference: finding.document_reference || ''
    });
    setIsEditFindingModalOpen(true);
  };

  const handleUpdateFinding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingFinding || !selectedAudit) return;
    try {
      await api.updateFinding(editingFinding.id, findingForm);
      setIsEditFindingModalOpen(false);
      setEditingFinding(null);
      handleOpenAuditDetail(selectedAudit);
      loadData();
    } catch (err) {
      console.error('Failed to update finding:', err);
    }
  };

  const handleDeleteFinding = async (finding: AuditFinding) => {
    if (!window.confirm(`Are you sure you want to delete finding "${finding.finding_code} - ${finding.title}"?`)) return;
    if (!selectedAudit) return;
    try {
      await api.deleteFinding(finding.id);
      handleOpenAuditDetail(selectedAudit);
      loadData();
    } catch (err) {
      console.error('Failed to delete finding:', err);
      alert('Failed to delete finding');
    }
  };

  const handleCreateActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const { related_entity_type, related_entity_id, ...activity } = activityForm;
      await api.createActivity({
        ...activity,
        related_links: related_entity_type && related_entity_id
          ? [{ entity_type: related_entity_type, entity_id: related_entity_id, relationship_type: 'primary' }]
          : []
      });
      setIsActivityModalOpen(false);
      loadData();
    } catch (err) {
      console.error('Failed to create activity:', err);
    }
  };

  const handleOpenEditActivity = (act: GovernanceActivity) => {
    setEditingActivity(act);
    setActivityForm({
      name: act.name,
      activity_type: act.activity_type,
      description: act.description || '',
      owner: act.owner,
      start_date: act.start_date ? new Date(act.start_date).toISOString().split('T')[0] : '',
      due_date: act.due_date ? new Date(act.due_date).toISOString().split('T')[0] : '',
      frequency: act.frequency,
      status: act.status,
      related_entity_type: act.primary_link_type || (act.related_audit_id ? 'audit' : ''),
      related_entity_id: act.primary_link_id || act.related_audit_id || ''
    });
    setRelatedRecordSearch('');
    setIsEditActivityModalOpen(true);
  };

  const handleUpdateActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingActivity) return;
    try {
      const { related_entity_type, related_entity_id, ...activity } = activityForm;
      await api.updateActivity(editingActivity.id, {
        ...activity,
        related_links: related_entity_type && related_entity_id
          ? [{ entity_type: related_entity_type, entity_id: related_entity_id, relationship_type: 'primary' }]
          : []
      });
      setIsEditActivityModalOpen(false);
      setEditingActivity(null);
      loadData();
    } catch (err) {
      console.error('Failed to update activity:', err);
    }
  };

  const handleDeleteActivity = async (act: GovernanceActivity) => {
    if (!window.confirm(`Are you sure you want to delete governance activity "${act.name}"?`)) return;
    try {
      await api.deleteActivity(act.id);
      loadData();
    } catch (err) {
      console.error('Failed to delete activity:', err);
      alert('Failed to delete activity');
    }
  };

  const handleDeletePolicyDraft = async (draft: PolicyDraft) => {
    if (!window.confirm(`Are you sure you want to delete draft "${draft.title}"?`)) return;
    try {
      await api.deletePolicyDraft(draft.id);
      loadData();
    } catch (err) {
      console.error('Failed to delete policy draft:', err);
      alert('Failed to delete policy draft');
    }
  };

  const handleAuditExcelDownload = async (kind: 'export' | 'template') => {
    try {
      await downloadAuthenticatedFile(
        kind === 'export' ? api.getAuditExcelExportUrl() : api.getAuditExcelImportTemplateUrl(),
        kind === 'export' ? 'governance-audit-register.xlsx' : 'governance-audit-import-template.xlsx'
      );
    } catch (err: any) {
      console.error(`Failed to download audit ${kind}:`, err);
      alert(err.message || 'Download failed.');
    }
  };

  const canManageAudits = user?.role === 'admin' || user?.role === 'grc_user';

  const auditColumns: Column<Audit>[] = [
    { header: 'Audit Code', accessor: (r) => <span className="font-mono font-bold text-brand-400">{r.audit_code}</span>, sortable: true },
    { header: 'Audit Name', accessor: (r) => <div><p>{r.name}</p><p className="text-xs text-grc-400">{r.findings_count?.total || 0} finding{r.findings_count?.total === 1 ? '' : 's'}</p></div>, sortable: true },
    { header: 'Type', accessor: (r) => <StatusBadge status={r.audit_type} size="sm" />, sortable: true },
    { header: 'Auditor', accessor: 'auditor', sortable: true },
    { header: 'Audit Owner', accessor: 'audit_owner', sortable: true },
    { header: 'Target Completion', accessor: (r) => r.target_completion_date ? new Date(r.target_completion_date).toLocaleDateString() : 'Not specified', sortable: true },
    { header: 'Status', accessor: (r) => <StatusBadge status={r.status} size="sm" />, sortable: true },
    {
      header: 'Progress',
      accessor: (r) => (
        <div className="flex items-center gap-2">
          <div className="w-20 bg-grc-800 rounded-full h-2 overflow-hidden border border-grc-700">
            <div className="bg-brand-500 h-full rounded-full transition-all" style={{ width: `${r.progress}%` }} />
          </div>
          <span className="font-mono text-xs font-semibold text-grc-300">{r.progress}%</span>
        </div>
      )
    },
    {
      header: 'Actions',
      accessor: (r) => (
        <div className="flex items-center gap-1.5">
          <button
            onClick={(e) => {
              e.stopPropagation();
              handleOpenEditAudit(r);
            }}
            className="p-1.5 rounded bg-grc-800 hover:bg-amber-600/30 text-amber-300 text-xs border border-grc-700"
            title="Edit Audit"
          >
            <Edit className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              handleDeleteAudit(r);
            }}
            className="p-1.5 rounded bg-grc-800 hover:bg-rose-600/30 text-rose-300 text-xs border border-grc-700"
            title="Delete Audit"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      )
    }
  ];

  const ongoingAudits = dashboardData?.ongoing_audits || [];
  const visibleOngoingAudits = selectedSeverity === 'all'
    ? ongoingAudits
    : ongoingAudits.filter((audit: Audit) => Number(audit.findings_count?.[selectedSeverity] || 0) > 0);

  const toggleSeverity = (severity: typeof selectedSeverity) => {
    setSelectedSeverity(current => current === severity ? 'all' : severity);
  };

  const activityColumns: Column<GovernanceActivity>[] = [
    { header: 'Activity Name', accessor: 'name', sortable: true },
    { header: 'Type', accessor: (r) => <span className="text-xs text-grc-300 capitalize">{r.activity_type ? r.activity_type.replace(/_/g, ' ') : 'General'}</span>, sortable: true },
    { header: 'Owner', accessor: 'owner', sortable: true },
    { header: 'Frequency', accessor: (r) => <span className="uppercase text-[11px] font-mono font-semibold text-grc-400">{r.frequency}</span>, sortable: true },
    { header: 'Current Due Date', accessor: (r) => new Date(r.due_date).toLocaleDateString(), sortable: true },
    { header: 'Last Completed', accessor: (r) => r.completion_date ? new Date(r.completion_date).toLocaleDateString() : <span className="text-grc-500">-</span> },
    { header: 'Status', accessor: (r) => <StatusBadge status={r.display_status || r.status} size="sm" />, sortable: true },
    { header: 'Occurrence', accessor: (r) => r.is_recurring ? <span className="font-mono text-xs text-grc-300">#{r.occurrence_number || 1}</span> : <span className="text-grc-500 text-xs">One-off</span> },
    {
      header: 'Related Module',
      accessor: (r) => r.primary_link_type ? <span className="text-xs text-grc-300 capitalize">{r.primary_link_type.replace(/_/g, ' ')}</span> : <span className="text-grc-500 text-xs">None</span>
    },
    {
      header: 'Related Record',
      accessor: (r) => r.primary_link_code ? (
        <div className="text-xs">
          <span className="font-mono font-semibold text-brand-300">{r.primary_link_code}</span>
          <span className="block text-grc-400 truncate max-w-36">{r.primary_link_label}</span>
        </div>
      ) : <span className="text-grc-500 text-xs">None</span>
    },
    {
      header: 'Actions',
      accessor: (r) => (
        <div className="flex items-center gap-1.5">
          <button
            onClick={(e) => {
              e.stopPropagation();
              handleOpenEditActivity(r);
            }}
            className="p-1.5 rounded bg-grc-800 hover:bg-amber-600/30 text-amber-300 text-xs border border-grc-700"
            title="Edit Activity"
          >
            <Edit className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              handleDeleteActivity(r);
            }}
            className="p-1.5 rounded bg-grc-800 hover:bg-rose-600/30 text-rose-300 text-xs border border-grc-700"
            title="Delete Activity"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      )
    }
  ];

  const policyDraftColumns: Column<PolicyDraft>[] = [
    { 
      header: 'Policy Title', 
      accessor: (r) => (
        <div className="flex flex-col">
          <span className="font-bold text-white hover:text-brand-400 transition-colors cursor-pointer">{r.title}</span>
          <span className="text-[10px] text-grc-400 font-mono">{r.document_number || 'POL-DRAFT'}</span>
        </div>
      ), 
      sortable: true 
    },
    { header: 'Document Type', accessor: (r) => <StatusBadge status={r.policy_type} size="sm" />, sortable: true },
    { header: 'Owner', accessor: (r) => r.author_name || r.owner_name || 'GRC Lead', sortable: true },
    { header: 'Reviewer', accessor: (r) => r.reviewer_name || 'Sarah Jenkins', sortable: true },
    { header: 'Approver', accessor: (r) => r.approver_name || 'Alex Chen', sortable: true },
    { 
      header: 'Version', 
      accessor: (r) => (
        <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-grc-800 text-grc-300">
          v{r.version}
        </span>
      ), 
      sortable: true 
    },
    { header: 'Status', accessor: (r) => <StatusBadge status={r.status} size="sm" />, sortable: true },
    { 
      header: 'Last Updated', 
      accessor: (r) => new Date(r.updated_at).toLocaleDateString(), 
      sortable: true 
    },
    { 
      header: 'Next Review Date', 
      accessor: (r) => (
        <span className="font-mono text-xs text-amber-400/90">
          {r.next_review_date ? new Date(r.next_review_date).toLocaleDateString() : 'Annual'}
        </span>
      ), 
      sortable: true 
    },
    {
      header: 'Actions',
      accessor: (r) => (
        <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
          <button
            onClick={() => {
              setSelectedPolicyId(r.id);
              setIsPolicyDetailOpen(true);
            }}
            className="px-2 py-1 rounded bg-brand-600/20 hover:bg-brand-600/30 text-brand-300 text-xs font-semibold flex items-center gap-1 border border-brand-500/30 transition-all"
            title="Open Policy Detail View"
          >
            <ExternalLink className="w-3 h-3" /> Open
          </button>
          <button
            onClick={() => {
              handleDeletePolicyDraft(r);
            }}
            className="p-1 rounded bg-grc-800 hover:bg-rose-600/30 text-rose-300 text-xs border border-grc-700 transition-all"
            title="Delete Policy Record"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      )
    }
  ];

  return (
    <div className="p-8 space-y-8 max-w-[1600px] mx-auto animate-in fade-in duration-200">
      {/* Page actions */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-grc-700/80 pb-4">
        <div className="flex items-center gap-2">
          {activeTab === 'audits' && (
            <button
              onClick={() => setIsAuditModalOpen(true)}
              className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-md shadow-brand-600/25 transition-all"
            >
              <Plus className="w-4 h-4" /> New Audit Record
            </button>
          )}
          {activeTab === 'activities' && (
            <button
              onClick={() => setIsActivityModalOpen(true)}
              className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-md shadow-brand-600/25 transition-all"
            >
              <Plus className="w-4 h-4" /> New Governance Activity
            </button>
          )}
          {activeTab === 'drafting' && (
            <>
              <button
                onClick={() => setIsNewPolicyModalOpen(true)}
                className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-md shadow-brand-600/25 transition-all"
              >
                <Plus className="w-4 h-4" /> New Policy
              </button>
              <button
                onClick={() => setIsAiDraftModalOpen(true)}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-brand-600 to-indigo-600 hover:from-brand-500 hover:to-indigo-500 text-white text-xs font-bold flex items-center gap-2 shadow-lg shadow-brand-500/25 transition-all"
              >
                <Sparkles className="w-4 h-4 text-amber-300" /> Draft Policy with AI
              </button>
            </>
          )}
        </div>
      </div>

      {/* 1. Governance Dashboard */}
      {activeTab === 'dashboard' && dashboardData && (
        <div className="space-y-8">
          {/* KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricCard
              title="Active Audits"
              value={dashboardData.ongoing_audits?.length || 0}
              subtitle="Prioritized by completion deadline"
              icon={ShieldCheck}
              variant="brand"
              onClick={() => onSelectTab('audits')}
            />
            <MetricCard
              title="Total Audit Findings"
              value={dashboardData.findings_metrics?.total || 0}
              subtitle={`${dashboardData.findings_metrics?.open || 0} Open • ${dashboardData.findings_metrics?.closed || 0} Closed`}
              icon={AlertCircle}
              variant={dashboardData.findings_metrics?.by_severity?.critical > 0 ? 'danger' : 'warning'}
            />
            <MetricCard
              title="Upcoming Activities"
              value={dashboardData.upcoming_activities?.length || 0}
              subtitle="UAR & Steering Committee Reviews"
              icon={Calendar}
              variant="purple"
              onClick={() => onSelectTab('activities')}
            />
            <MetricCard
              title="Policies Due for Review"
              value={dashboardData.policy_reviews?.total_due_or_overdue || 0}
              subtitle={`${dashboardData.policy_reviews?.overdue?.length || 0} Overdue • ${dashboardData.policy_reviews?.due_soon?.length || 0} Due Soon`}
              icon={FileText}
              variant={dashboardData.policy_reviews?.overdue?.length > 0 ? 'danger' : 'warning'}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Ongoing Audits Table (Prioritized by nearest deadline) */}
            <div className="p-6 rounded-2xl bg-grc-900/60 border border-grc-700/80 backdrop-blur-sm space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-base text-white">Ongoing Audits (Prioritized by Deadline)</h3>
                  <p className="text-xs text-grc-400">Audits nearer to target completion date are shown first</p>
                </div>
                <button
                  onClick={() => onSelectTab('audits')}
                  className="text-xs text-brand-400 hover:text-brand-300 font-semibold flex items-center gap-1"
                >
                  View All <ChevronRight className="w-3 h-3" />
                </button>
              </div>

              <div className="space-y-3">
                <div className="flex flex-wrap gap-2">
                  {([
                    ['all', 'All Findings', dashboardData.findings_metrics?.total || 0, 'border-brand-500/50 text-brand-200'],
                    ['critical', 'Critical', dashboardData.findings_metrics?.by_severity?.critical || 0, 'border-rose-500/50 text-rose-200'],
                    ['high', 'High', dashboardData.findings_metrics?.by_severity?.high || 0, 'border-orange-500/50 text-orange-200'],
                    ['medium', 'Medium', dashboardData.findings_metrics?.by_severity?.medium || 0, 'border-amber-500/50 text-amber-200'],
                    ['low', 'Low', dashboardData.findings_metrics?.by_severity?.low || 0, 'border-emerald-500/50 text-emerald-200'],
                  ] as const).map(([severity, label, count, color]) => <button key={severity} type="button" onClick={() => toggleSeverity(severity)} aria-pressed={selectedSeverity === severity} className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${color} ${selectedSeverity === severity ? 'bg-grc-700 ring-1 ring-white/30' : 'bg-grc-900/50 hover:bg-grc-800'}`}>{label} {count}</button>)}
                </div>
                {ongoingAudits.length === 0 ? (
                  <div className="py-8 text-center text-grc-400 text-xs">No active ongoing audits.</div>
                ) : visibleOngoingAudits.length === 0 ? (
                  <div className="py-8 text-center text-grc-400 text-xs space-y-2"><p>No ongoing audits with {selectedSeverity} findings.</p><button type="button" onClick={() => setSelectedSeverity('all')} className="text-brand-300 hover:text-brand-200 font-semibold">Clear Filter</button></div>
                ) : (
                  visibleOngoingAudits.map((a: Audit) => (
                    <div
                      key={a.id}
                      onClick={() => handleOpenAuditDetail(a)}
                      onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); handleOpenAuditDetail(a); } }}
                      role="button"
                      tabIndex={0}
                      className="p-4 rounded-xl bg-grc-800/60 border border-grc-700/60 hover:bg-grc-800 focus:outline-none focus:ring-2 focus:ring-brand-400 transition-colors cursor-pointer space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold text-xs text-brand-400">{a.audit_code}</span>
                        <StatusBadge status={a.status} size="sm" />
                      </div>
                      <h4 className="font-semibold text-sm text-white">{a.name}</h4>
                      <div className="flex items-center justify-between text-xs text-grc-400 pt-1">
                        <span>Auditor: {a.auditor}</span>
                        <span className="flex items-center gap-1 font-mono">
                          <Clock className="w-3.5 h-3.5 text-amber-400" /> Due: {new Date(a.target_completion_date).toLocaleDateString()}
                        </span>
                      </div>
                      <div className="w-full bg-grc-900 rounded-full h-1.5 overflow-hidden">
                        <div className="bg-brand-500 h-full rounded-full" style={{ width: `${a.progress}%` }} />
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Upcoming Governance Activities */}
            <div className="p-6 rounded-2xl bg-grc-900/60 border border-grc-700/80 backdrop-blur-sm space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-base text-white">Upcoming Governance Activities</h3>
                  <p className="text-xs text-grc-400">Scheduled governance actions ordered by due date</p>
                </div>
                <button
                  onClick={() => onSelectTab('activities')}
                  className="text-xs text-brand-400 hover:text-brand-300 font-semibold flex items-center gap-1"
                >
                  View All <ChevronRight className="w-3 h-3" />
                </button>
              </div>

              <div className="space-y-3">
                {dashboardData.upcoming_activities?.length === 0 ? (
                  <div className="py-8 text-center text-grc-400 text-xs">No upcoming governance activities.</div>
                ) : (
                  dashboardData.upcoming_activities?.slice(0, 4).map((activity: GovernanceActivity) => (
                    <div key={activity.id} className="p-4 rounded-xl bg-grc-800/60 border border-grc-700/60 space-y-2">
                      <div className="flex items-center justify-between gap-3">
                        <span className="font-semibold text-sm text-white truncate">{activity.name}</span>
                        <StatusBadge status={activity.status} size="sm" />
                      </div>
                      <div className="flex items-center justify-between text-xs text-grc-400">
                        <span className="truncate">Owner: {activity.owner}</span>
                        <span className="flex shrink-0 items-center gap-1 font-mono">
                          <Calendar className="w-3.5 h-3.5 text-purple-400" /> Due: {new Date(activity.due_date).toLocaleDateString()}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Policy Review Alerts */}
            <div className="space-y-6">
              {/* Policy Review Alerts (Sourced from Document Tracking) */}
              <div className="p-6 rounded-2xl bg-grc-900/60 border border-grc-700/80 backdrop-blur-sm space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-base text-white">Policy Review Status (From Document Tracking)</h3>
                  <span className="text-xs text-grc-400">3-Month Forecast</span>
                </div>

                <div className="space-y-2">
                  {dashboardData.policy_reviews?.overdue?.map((p: any) => (
                    <div key={p.id} className="p-3 rounded-xl bg-rose-950/20 border border-rose-800/50 flex items-center justify-between">
                      <div>
                        <div className="font-semibold text-xs text-white">{p.document_number}: {p.title}</div>
                        <span className="text-[11px] text-rose-300 font-mono">Review Overdue since {new Date(p.end_date).toLocaleDateString()}</span>
                      </div>
                      <StatusBadge status="overdue" size="sm" />
                    </div>
                  ))}

                  {dashboardData.policy_reviews?.due_soon?.map((p: any) => (
                    <div key={p.id} className="p-3 rounded-xl bg-amber-950/20 border border-amber-800/50 flex items-center justify-between">
                      <div>
                        <div className="font-semibold text-xs text-white">{p.document_number}: {p.title}</div>
                        <span className="text-[11px] text-amber-300 font-mono">Due for review on {new Date(p.end_date).toLocaleDateString()}</span>
                      </div>
                      <StatusBadge status="due_soon" size="sm" />
                    </div>
                  ))}

                  {dashboardData.policy_reviews?.total_due_or_overdue === 0 && (
                    <div className="py-4 text-center text-xs text-emerald-400 flex items-center justify-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4" /> All policies are active and up to date.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 2. Audit Register */}
      {activeTab === 'audits' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-end gap-2">
            {canManageAudits && (
              <button onClick={() => setIsAuditExcelImportOpen(true)} className="inline-flex items-center gap-1.5 rounded-xl border border-brand-500/40 bg-brand-600/20 px-3 py-2 text-xs font-semibold text-brand-200 hover:bg-brand-600/30">
                <Upload className="h-3.5 w-3.5" /> Import Excel
              </button>
            )}
            <button onClick={() => handleAuditExcelDownload('export')} className="inline-flex items-center gap-1.5 rounded-xl border border-grc-700 bg-grc-800 px-3 py-2 text-xs font-semibold text-grc-200 hover:bg-grc-700">
              <Download className="h-3.5 w-3.5" /> Export Excel
            </button>
            <button onClick={() => handleAuditExcelDownload('template')} className="inline-flex items-center gap-1.5 rounded-xl border border-grc-700 bg-grc-800 px-3 py-2 text-xs font-semibold text-grc-200 hover:bg-grc-700">
              <Download className="h-3.5 w-3.5" /> Download Import Template
            </button>
          </div>
          <DataTable
            columns={auditColumns}
            data={audits}
            searchPlaceholder="Search audits by code, name, auditor, or owner..."
            searchKeys={['audit_code', 'name', 'auditor', 'audit_owner', 'scope']}
            onRowClick={handleOpenAuditDetail}
          />
          {canManageAudits && <AuditExcelImportModal isOpen={isAuditExcelImportOpen} onClose={() => setIsAuditExcelImportOpen(false)} onImported={loadData} />}
        </div>
      )}

      {/* 3. Governance Activities Register */}
      {activeTab === 'activities' && (
        <div className="space-y-4">
          <DataTable
            columns={activityColumns}
            data={activities}
            searchPlaceholder="Search governance activities by name, owner, or type..."
            searchKeys={['name', 'owner', 'activity_type', 'description']}
          />
        </div>
      )}

      {/* 4. Policy Governance Register */}
      {activeTab === 'drafting' && (
        <DocumentGovernanceRegister />
      )}

      {/* Audit Detail Modal with 4 Tabs: Overview, Findings, Documents/Evidence, History */}
      {selectedAudit && (
        <AuditDetailModal
          isOpen={!!selectedAudit}
          audit={selectedAudit}
          onClose={() => setSelectedAudit(null)}
          onEditAudit={(a) => handleOpenEditAudit(a)}
          onDeleteAudit={(a) => handleDeleteAudit(a)}
          onAddFinding={() => {
            const nextNum = (selectedAudit.findings?.length || 0) + 1;
            setFindingForm({
              finding_code: `${selectedAudit.audit_code}-FND-${String(nextNum).padStart(3, '0')}`,
              title: '',
              description: '',
              severity: 'medium',
              recommendation: '',
              remediation_plan: '',
              actions_done: '',
              responsible_owner: 'IT Operations',
              due_date: new Date(Date.now() + 14 * 24 * 3600 * 1000).toISOString().split('T')[0],
              status: 'open',
              governance_remarks: '',
              document_reference: ''
            });
            setIsFindingModalOpen(true);
          }}
          onEditFinding={(f) => handleOpenEditFinding(f)}
          onDeleteFinding={(f) => handleDeleteFinding(f)}
        />
      )}

      {/* New Audit Record Modal */}
      <Modal
        isOpen={isAuditModalOpen}
        onClose={() => setIsAuditModalOpen(false)}
        title="Create New Audit Record"
        subtitle="Schedule internal or regulatory cybersecurity audit"
        maxWidth="2xl"
      >
        <form onSubmit={handleCreateAudit} className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Audit Code</label>
              <div className="w-full p-2.5 bg-grc-800/60 border border-grc-700 rounded-xl text-grc-400 font-mono">
                Generated when the audit is created
              </div>
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Audit Type</label>
              <select
                value={auditForm.audit_type}
                onChange={(e) => setAuditForm({ ...auditForm, audit_type: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              >
                <option value="internal">Internal</option>
                <option value="external">External</option>
                <option value="regulatory">Regulatory</option>
                <option value="third_party">Third Party</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Audit Title / Name</label>
            <input
              type="text"
              required
              value={auditForm.name}
              onChange={(e) => setAuditForm({ ...auditForm, name: e.target.value })}
              placeholder="e.g. Q2 2026 Cloud Infrastructure Compliance Audit"
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Auditor / Entity</label>
              <input
                type="text"
                required
                value={auditForm.auditor}
                onChange={(e) => setAuditForm({ ...auditForm, auditor: e.target.value })}
                placeholder="e.g. KPMG / Internal Audit"
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Audit Owner</label>
              <input
                type="text"
                required
                value={auditForm.audit_owner}
                onChange={(e) => setAuditForm({ ...auditForm, audit_owner: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Start Date</label>
              <input
                type="date"
                required
                value={auditForm.start_date}
                onChange={(e) => setAuditForm({ ...auditForm, start_date: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Target Completion Date</label>
              <input
                type="date"
                required
                value={auditForm.target_completion_date}
                onChange={(e) => setAuditForm({ ...auditForm, target_completion_date: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Audit Scope</label>
            <textarea
              rows={3}
              required
              value={auditForm.scope}
              onChange={(e) => setAuditForm({ ...auditForm, scope: e.target.value })}
              placeholder="Detail in-scope systems, controls, and testing methodologies..."
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setIsAuditModalOpen(false)}
              className="px-4 py-2 rounded-xl bg-grc-800 text-grc-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white font-semibold"
            >
              Create Audit
            </button>
          </div>
        </form>
      </Modal>

      {/* New Finding Modal */}
      <Modal
        isOpen={isFindingModalOpen}
        onClose={() => setIsFindingModalOpen(false)}
        title={`Add Finding to ${selectedAudit?.audit_code}`}
        subtitle="Record deficiency or observation identified during audit"
        maxWidth="2xl"
      >
        <form onSubmit={handleCreateFinding} className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">
                Finding ID <span className="text-brand-400 font-normal normal-case">(Auto-generated)</span>
              </label>
              <input
                type="text"
                required
                value={findingForm.finding_code}
                onChange={(e) => setFindingForm({ ...findingForm, finding_code: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Severity</label>
              <select
                value={findingForm.severity}
                onChange={(e) => setFindingForm({ ...findingForm, severity: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white font-semibold"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Finding Title</label>
            <input
              type="text"
              required
              value={findingForm.title}
              onChange={(e) => setFindingForm({ ...findingForm, title: e.target.value })}
              placeholder="e.g. Inadequate Session Timeout on Administrative Console"
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Description & Evidence Summary</label>
            <textarea
              rows={3}
              required
              value={findingForm.description}
              onChange={(e) => setFindingForm({ ...findingForm, description: e.target.value })}
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Auditor Recommendation</label>
            <textarea
              rows={2}
              required
              value={findingForm.recommendation}
              onChange={(e) => setFindingForm({ ...findingForm, recommendation: e.target.value })}
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Actions Done</label>
            <textarea rows={2} value={findingForm.actions_done} onChange={(e) => setFindingForm({ ...findingForm, actions_done: e.target.value })} className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white" />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Responsible Owner</label>
              <input
                type="text"
                required
                value={findingForm.responsible_owner}
                onChange={(e) => setFindingForm({ ...findingForm, responsible_owner: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Remediation Due Date</label>
              <input
                type="date"
                required
                value={findingForm.due_date}
                onChange={(e) => setFindingForm({ ...findingForm, due_date: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Initial Status</label>
              <select
                value={findingForm.status}
                onChange={(e) => setFindingForm({ ...findingForm, status: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              >
                <option value="open">Open</option>
                <option value="remediation_in_progress">Remediation in Progress</option>
                <option value="pending_verification">Pending Verification</option>
                <option value="closed">Closed</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Governance Remarks</label>
              <textarea rows={2} value={findingForm.governance_remarks} onChange={(e) => setFindingForm({ ...findingForm, governance_remarks: e.target.value })} className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white" />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Document Reference</label>
              <textarea rows={2} value={findingForm.document_reference} onChange={(e) => setFindingForm({ ...findingForm, document_reference: e.target.value })} className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white" />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setIsFindingModalOpen(false)}
              className="px-4 py-2 rounded-xl bg-grc-800 text-grc-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white font-semibold"
            >
              Add Finding
            </button>
          </div>
        </form>
      </Modal>

      {/* New Activity Modal */}
      <Modal
        isOpen={isActivityModalOpen}
        onClose={() => setIsActivityModalOpen(false)}
        title="Schedule Governance Activity"
        subtitle="User access review, management meeting, or cybersecurity exercise"
        maxWidth="2xl"
      >
        <form onSubmit={handleCreateActivity} className="space-y-4 text-xs">
          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Activity Name</label>
            <input
              type="text"
              required
              value={activityForm.name}
              onChange={(e) => setActivityForm({ ...activityForm, name: e.target.value })}
              placeholder="e.g. Q2 2026 Privilege Access Certification"
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Owner / Lead</label>
              <input
                type="text"
                required
                value={activityForm.owner}
                onChange={(e) => setActivityForm({ ...activityForm, owner: e.target.value })}
                placeholder="e.g. GRC Team / SecOps"
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Frequency</label>
              <select
                value={activityForm.frequency}
                onChange={(e) => setActivityForm({ ...activityForm, frequency: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              >
                <option value="annual">Annual</option>
                <option value="semi_annual">Semi-Annual</option>
                <option value="quarterly">Quarterly</option>
                <option value="monthly">Monthly</option>
                <option value="ad_hoc">Ad-Hoc</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Start Date</label>
              <input
                type="date"
                required
                value={activityForm.start_date}
                onChange={(e) => setActivityForm({ ...activityForm, start_date: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Due Date</label>
              <input
                type="date"
                required
                value={activityForm.due_date}
                onChange={(e) => setActivityForm({ ...activityForm, due_date: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Status</label>
              <select
                value={activityForm.status}
                onChange={(e) => setActivityForm({ ...activityForm, status: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              >
                <option value="upcoming">Upcoming</option>
                <option value="in_progress">In Progress</option>
                <option value="completed">Completed</option>
                <option value="overdue">Overdue</option>
              </select>
            </div>
          </div>

          <RelatedRecordFields form={activityForm} setForm={setActivityForm} search={relatedRecordSearch} setSearch={setRelatedRecordSearch} options={relatedRecordOptions} />

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Description & Objectives</label>
            <textarea
              rows={3}
              value={activityForm.description}
              onChange={(e) => setActivityForm({ ...activityForm, description: e.target.value })}
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setIsActivityModalOpen(false)}
              className="px-4 py-2 rounded-xl bg-grc-800 text-grc-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white font-semibold"
            >
              Schedule Activity
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit Audit Modal */}
      <Modal
        isOpen={isEditAuditModalOpen && !!editingAudit}
        onClose={() => {
          setIsEditAuditModalOpen(false);
          setEditingAudit(null);
        }}
        title={`Edit Audit: ${editingAudit?.audit_code || ''}`}
        subtitle="Update audit scope, timelines, progress, and status"
        maxWidth="2xl"
      >
        <form onSubmit={handleUpdateAudit} className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Audit Code</label>
              <input
                type="text"
                required
                value={auditForm.audit_code}
                onChange={(e) => setAuditForm({ ...auditForm, audit_code: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Audit Type</label>
              <select
                value={auditForm.audit_type}
                onChange={(e) => setAuditForm({ ...auditForm, audit_type: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              >
                <option value="internal">Internal</option>
                <option value="external">External</option>
                <option value="regulatory">Regulatory</option>
                <option value="third_party">Third Party</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Audit Title / Name</label>
            <input
              type="text"
              required
              value={auditForm.name}
              onChange={(e) => setAuditForm({ ...auditForm, name: e.target.value })}
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Lead Auditor</label>
              <input
                type="text"
                required
                value={auditForm.auditor}
                onChange={(e) => setAuditForm({ ...auditForm, auditor: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Audit Owner</label>
              <input
                type="text"
                required
                value={auditForm.audit_owner}
                onChange={(e) => setAuditForm({ ...auditForm, audit_owner: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Start Date</label>
              <input
                type="date"
                required
                value={auditForm.start_date}
                onChange={(e) => setAuditForm({ ...auditForm, start_date: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Target Completion Date</label>
              <input
                type="date"
                required
                value={auditForm.target_completion_date}
                onChange={(e) => setAuditForm({ ...auditForm, target_completion_date: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Progress (%)</label>
              <div className="w-full p-2.5 bg-grc-900 border border-grc-700 rounded-xl text-brand-400 font-mono text-center font-bold">
                {editingAudit ? (
                  editingAudit.findings && editingAudit.findings.length > 0
                    ? Math.round((editingAudit.findings.filter(f => f.status === 'closed').length / editingAudit.findings.length) * 100)
                    : (editingAudit.status === 'completed' ? 100 : 0)
                ) : auditForm.progress}%
              </div>
              <span className="text-[10px] text-grc-400 text-center block mt-0.5">Calculated from closed findings</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Status</label>
              <select
                value={auditForm.status}
                onChange={(e) => setAuditForm({ ...auditForm, status: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              >
                <option value="planned">Planned</option>
                <option value="in_progress">In Progress</option>
                <option value="fieldwork_complete">Fieldwork Complete</option>
                <option value="report_drafting">Report Drafting</option>
                <option value="completed">Completed</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Audit Scope & Objective</label>
            <textarea
              rows={3}
              required
              value={auditForm.scope}
              onChange={(e) => setAuditForm({ ...auditForm, scope: e.target.value })}
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Executive Summary (Optional)</label>
            <textarea
              rows={2}
              value={auditForm.executive_summary}
              onChange={(e) => setAuditForm({ ...auditForm, executive_summary: e.target.value })}
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setIsEditAuditModalOpen(false);
                setEditingAudit(null);
              }}
              className="px-4 py-2 rounded-xl bg-grc-800 text-grc-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white font-semibold"
            >
              Save Audit Changes
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit Finding Modal */}
      <Modal
        isOpen={isEditFindingModalOpen && !!editingFinding}
        onClose={() => {
          setIsEditFindingModalOpen(false);
          setEditingFinding(null);
        }}
        title={`Edit Finding: ${editingFinding?.finding_code || ''}`}
        subtitle="Update severity, recommendation, remediation plan, owner, or closure status"
        maxWidth="2xl"
      >
        <form onSubmit={handleUpdateFinding} className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Finding Code</label>
              <input
                type="text"
                required
                value={findingForm.finding_code}
                onChange={(e) => setFindingForm({ ...findingForm, finding_code: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Severity Rating</label>
              <select
                value={findingForm.severity}
                onChange={(e) => setFindingForm({ ...findingForm, severity: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              >
                <option value="critical">Critical</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
                <option value="info">Informational</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Finding Title</label>
            <input
              type="text"
              required
              value={findingForm.title}
              onChange={(e) => setFindingForm({ ...findingForm, title: e.target.value })}
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Detailed Observation / Description</label>
            <textarea
              rows={3}
              required
              value={findingForm.description}
              onChange={(e) => setFindingForm({ ...findingForm, description: e.target.value })}
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Auditor Recommendation</label>
            <textarea
              rows={2}
              required
              value={findingForm.recommendation}
              onChange={(e) => setFindingForm({ ...findingForm, recommendation: e.target.value })}
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Responsible Owner / Team</label>
              <input
                type="text"
                required
                value={findingForm.responsible_owner}
                onChange={(e) => setFindingForm({ ...findingForm, responsible_owner: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Remediation Due Date</label>
              <input
                type="date"
                required
                value={findingForm.due_date}
                onChange={(e) => setFindingForm({ ...findingForm, due_date: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
          </div>

          <RelatedRecordFields form={activityForm} setForm={setActivityForm} search={relatedRecordSearch} setSearch={setRelatedRecordSearch} options={relatedRecordOptions} />

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Status</label>
              <select
                value={findingForm.status}
                onChange={(e) => setFindingForm({ ...findingForm, status: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              >
                <option value="open">Open</option>
                <option value="remediation_in_progress">Remediation in Progress</option>
                <option value="pending_verification">Pending Verification</option>
                <option value="closed">Closed</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Remediation Action Plan</label>
            <textarea
              rows={2}
              value={findingForm.remediation_plan}
              onChange={(e) => setFindingForm({ ...findingForm, remediation_plan: e.target.value })}
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Actions Done</label>
            <textarea rows={2} value={findingForm.actions_done} onChange={(e) => setFindingForm({ ...findingForm, actions_done: e.target.value })} className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white" />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Governance Remarks</label>
              <textarea rows={2} value={findingForm.governance_remarks} onChange={(e) => setFindingForm({ ...findingForm, governance_remarks: e.target.value })} className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white" />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Document Reference</label>
              <textarea rows={2} value={findingForm.document_reference} onChange={(e) => setFindingForm({ ...findingForm, document_reference: e.target.value })} className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white" />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setIsEditFindingModalOpen(false);
                setEditingFinding(null);
              }}
              className="px-4 py-2 rounded-xl bg-grc-800 text-grc-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white font-semibold"
            >
              Save Finding Changes
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit Activity Modal */}
      <Modal
        isOpen={isEditActivityModalOpen && !!editingActivity}
        onClose={() => {
          setIsEditActivityModalOpen(false);
          setEditingActivity(null);
        }}
        title={`Edit Activity: ${editingActivity?.name || ''}`}
        subtitle="Update activity schedule, owner, frequency, and status"
        maxWidth="2xl"
      >
        <form onSubmit={handleUpdateActivity} className="space-y-4 text-xs">
          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Activity Name</label>
            <input
              type="text"
              required
              value={activityForm.name}
              onChange={(e) => setActivityForm({ ...activityForm, name: e.target.value })}
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Owner / Lead</label>
              <input
                type="text"
                required
                value={activityForm.owner}
                onChange={(e) => setActivityForm({ ...activityForm, owner: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Frequency</label>
              <select
                value={activityForm.frequency}
                onChange={(e) => setActivityForm({ ...activityForm, frequency: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              >
                <option value="annual">Annual</option>
                <option value="semi_annual">Semi-Annual</option>
                <option value="quarterly">Quarterly</option>
                <option value="monthly">Monthly</option>
                <option value="ad_hoc">Ad-Hoc</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Status</label>
              <select
                value={activityForm.status}
                onChange={(e) => setActivityForm({ ...activityForm, status: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              >
                <option value="upcoming">Upcoming</option>
                <option value="in_progress">In Progress</option>
                <option value="completed">Completed</option>
                <option value="overdue">Overdue</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Start Date</label>
              <input
                type="date"
                required
                value={activityForm.start_date}
                onChange={(e) => setActivityForm({ ...activityForm, start_date: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Due Date</label>
              <input
                type="date"
                required
                value={activityForm.due_date}
                onChange={(e) => setActivityForm({ ...activityForm, due_date: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Description & Objectives</label>
            <textarea
              rows={3}
              value={activityForm.description}
              onChange={(e) => setActivityForm({ ...activityForm, description: e.target.value })}
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setIsEditActivityModalOpen(false);
                setEditingActivity(null);
              }}
              className="px-4 py-2 rounded-xl bg-grc-800 text-grc-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white font-semibold"
            >
              Save Activity Changes
            </button>
          </div>
        </form>
      </Modal>

      {/* New Policy Modal (Blank or Upload) */}
      <NewPolicyModal
        isOpen={isNewPolicyModalOpen}
        onClose={() => setIsNewPolicyModalOpen(false)}
        onPolicyCreated={loadData}
      />

      {/* AI Policy Drafting Assistant Modal */}
      <PolicyDraftingModal
        isOpen={isAiDraftModalOpen}
        onClose={() => setIsAiDraftModalOpen(false)}
        onDraftCreated={loadData}
      />

      {/* Dedicated Policy Detail Page / Modal */}
      <PolicyDetailModal
        policyId={selectedPolicyId}
        isOpen={isPolicyDetailOpen}
        onClose={() => {
          setIsPolicyDetailOpen(false);
          setSelectedPolicyId(null);
        }}
        onPolicyUpdated={loadData}
        onDeletePolicy={handleDeletePolicyDraft}
      />
    </div>
  );
};
