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
  Filter
} from 'lucide-react';
import { MetricCard } from '../components/common/MetricCard';
import { DataTable, Column } from '../components/common/DataTable';
import { StatusBadge } from '../components/common/StatusBadge';
import { Modal } from '../components/common/Modal';
import { PolicyDraftingModal } from '../components/ai/PolicyDraftingModal';
import { NewPolicyModal } from '../components/governance/NewPolicyModal';
import { PolicyDetailModal } from '../components/governance/PolicyDetailModal';
import { api } from '../services/api';
import { Audit, AuditFinding, GovernanceActivity, PolicyDraft } from '../types';
import { useAuth } from '../contexts/AuthContext';

export const GovernancePage: React.FC = () => {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<'dashboard' | 'audits' | 'activities' | 'drafting'>('dashboard');
  
  const [dashboardData, setDashboardData] = useState<any>(null);
  const [audits, setAudits] = useState<Audit[]>([]);
  const [activities, setActivities] = useState<GovernanceActivity[]>([]);
  const [policyDrafts, setPolicyDrafts] = useState<PolicyDraft[]>([]);
  
  const [selectedAudit, setSelectedAudit] = useState<Audit | null>(null);
  const [isAuditModalOpen, setIsAuditModalOpen] = useState(false);
  const [isEditAuditModalOpen, setIsEditAuditModalOpen] = useState(false);
  const [editingAudit, setEditingAudit] = useState<Audit | null>(null);

  const [isFindingModalOpen, setIsFindingModalOpen] = useState(false);
  const [isEditFindingModalOpen, setIsEditFindingModalOpen] = useState(false);
  const [editingFinding, setEditingFinding] = useState<AuditFinding | null>(null);

  const [isActivityModalOpen, setIsActivityModalOpen] = useState(false);
  const [isEditActivityModalOpen, setIsEditActivityModalOpen] = useState(false);
  const [editingActivity, setEditingActivity] = useState<GovernanceActivity | null>(null);

  const [isAiDraftModalOpen, setIsAiDraftModalOpen] = useState(false);
  const [isNewPolicyModalOpen, setIsNewPolicyModalOpen] = useState(false);
  const [selectedPolicyId, setSelectedPolicyId] = useState<string | null>(null);
  const [isPolicyDetailOpen, setIsPolicyDetailOpen] = useState(false);

  // Form states
  const [auditForm, setAuditForm] = useState<any>({
    audit_code: 'AUD-2026-003',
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
    finding_code: 'FND-001',
    title: '',
    description: '',
    severity: 'medium',
    recommendation: '',
    remediation_plan: '',
    responsible_owner: 'IT Operations',
    due_date: new Date(Date.now() + 14 * 24 * 3600 * 1000).toISOString().split('T')[0],
    status: 'open'
  });

  const [activityForm, setActivityForm] = useState<any>({
    name: '',
    activity_type: 'user_access_review',
    description: '',
    owner: user?.full_name || 'GRC Team',
    start_date: new Date().toISOString().split('T')[0],
    due_date: new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString().split('T')[0],
    frequency: 'quarterly',
    status: 'upcoming'
  });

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
      responsible_owner: finding.responsible_owner,
      due_date: finding.due_date ? new Date(finding.due_date).toISOString().split('T')[0] : '',
      status: finding.status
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
      await api.createActivity(activityForm);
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
      status: act.status
    });
    setIsEditActivityModalOpen(true);
  };

  const handleUpdateActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingActivity) return;
    try {
      await api.updateActivity(editingActivity.id, activityForm);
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

  const auditColumns: Column<Audit>[] = [
    { header: 'Audit Code', accessor: (r) => <span className="font-mono font-bold text-brand-400">{r.audit_code}</span>, sortable: true },
    { header: 'Audit Name', accessor: 'name', sortable: true },
    { header: 'Type', accessor: (r) => <StatusBadge status={r.audit_type} size="sm" />, sortable: true },
    { header: 'Auditor', accessor: 'auditor', sortable: true },
    { header: 'Audit Owner', accessor: 'audit_owner', sortable: true },
    { header: 'Target Completion', accessor: (r) => new Date(r.target_completion_date).toLocaleDateString(), sortable: true },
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
              handleOpenAuditDetail(r);
            }}
            className="px-2 py-1 rounded bg-grc-800 hover:bg-brand-600/30 text-brand-300 text-xs font-semibold flex items-center gap-1 border border-grc-700 hover:border-brand-500/50"
            title="View Findings"
          >
            Findings ({r.findings_count?.total || 0}) <ChevronRight className="w-3 h-3" />
          </button>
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

  const activityColumns: Column<GovernanceActivity>[] = [
    { header: 'Activity Name', accessor: 'name', sortable: true },
    { header: 'Type', accessor: (r) => <span className="text-xs text-grc-300 capitalize">{r.activity_type.replace(/_/g, ' ')}</span>, sortable: true },
    { header: 'Owner', accessor: 'owner', sortable: true },
    { header: 'Frequency', accessor: (r) => <span className="uppercase text-[11px] font-mono font-semibold text-grc-400">{r.frequency}</span>, sortable: true },
    { header: 'Due Date', accessor: (r) => new Date(r.due_date).toLocaleDateString(), sortable: true },
    { header: 'Status', accessor: (r) => <StatusBadge status={r.status} size="sm" />, sortable: true },
    {
      header: 'Related Document',
      accessor: (r) => r.related_document_title ? (
        <span className="text-xs text-brand-300 flex items-center gap-1">
          <FileText className="w-3 h-3" /> {r.related_document_title}
        </span>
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
      {/* Header Actions & Sub-Navigation */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-grc-700/80 pb-4">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setActiveTab('dashboard')}
            className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all ${
              activeTab === 'dashboard'
                ? 'bg-brand-600 text-white shadow-md shadow-brand-600/25'
                : 'text-grc-400 hover:text-white hover:bg-grc-800'
            }`}
          >
            Governance Dashboard
          </button>
          <button
            onClick={() => setActiveTab('audits')}
            className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all ${
              activeTab === 'audits'
                ? 'bg-brand-600 text-white shadow-md shadow-brand-600/25'
                : 'text-grc-400 hover:text-white hover:bg-grc-800'
            }`}
          >
            Audit Register ({audits.length})
          </button>
          <button
            onClick={() => setActiveTab('activities')}
            className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all ${
              activeTab === 'activities'
                ? 'bg-brand-600 text-white shadow-md shadow-brand-600/25'
                : 'text-grc-400 hover:text-white hover:bg-grc-800'
            }`}
          >
            Governance Activities ({activities.length})
          </button>
          <button
            onClick={() => setActiveTab('drafting')}
            className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all ${
              activeTab === 'drafting'
                ? 'bg-brand-600 text-white shadow-md shadow-brand-600/25'
                : 'text-grc-400 hover:text-white hover:bg-grc-800'
            }`}
          >
            Policy Governance ({policyDrafts.length})
          </button>
        </div>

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
              onClick={() => setActiveTab('audits')}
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
              onClick={() => setActiveTab('activities')}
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
                  onClick={() => setActiveTab('audits')}
                  className="text-xs text-brand-400 hover:text-brand-300 font-semibold flex items-center gap-1"
                >
                  View All <ChevronRight className="w-3 h-3" />
                </button>
              </div>

              <div className="space-y-3">
                {dashboardData.ongoing_audits?.length === 0 ? (
                  <div className="py-8 text-center text-grc-400 text-xs">No active ongoing audits.</div>
                ) : (
                  dashboardData.ongoing_audits.map((a: Audit) => (
                    <div
                      key={a.id}
                      onClick={() => handleOpenAuditDetail(a)}
                      className="p-4 rounded-xl bg-grc-800/60 border border-grc-700/60 hover:bg-grc-800 transition-colors cursor-pointer space-y-2"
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

            {/* Findings Severity Breakdown & Policy Review Alerts */}
            <div className="space-y-6">
              {/* Findings Severity Breakdown */}
              <div className="p-6 rounded-2xl bg-grc-900/60 border border-grc-700/80 backdrop-blur-sm space-y-4">
                <h3 className="font-bold text-base text-white">Audit Findings by Severity</h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 rounded-xl bg-rose-950/30 border border-rose-800/60 text-center">
                    <span className="text-[10px] font-bold uppercase text-rose-400 tracking-wider">Critical</span>
                    <p className="text-2xl font-bold text-white mt-1">{dashboardData.findings_metrics?.by_severity?.critical || 0}</p>
                  </div>
                  <div className="p-3 rounded-xl bg-orange-950/30 border border-orange-800/60 text-center">
                    <span className="text-[10px] font-bold uppercase text-orange-400 tracking-wider">High</span>
                    <p className="text-2xl font-bold text-white mt-1">{dashboardData.findings_metrics?.by_severity?.high || 0}</p>
                  </div>
                  <div className="p-3 rounded-xl bg-amber-950/30 border border-amber-800/60 text-center">
                    <span className="text-[10px] font-bold uppercase text-amber-400 tracking-wider">Medium</span>
                    <p className="text-2xl font-bold text-white mt-1">{dashboardData.findings_metrics?.by_severity?.medium || 0}</p>
                  </div>
                  <div className="p-3 rounded-xl bg-emerald-950/30 border border-emerald-800/60 text-center">
                    <span className="text-[10px] font-bold uppercase text-emerald-400 tracking-wider">Low</span>
                    <p className="text-2xl font-bold text-white mt-1">{dashboardData.findings_metrics?.by_severity?.low || 0}</p>
                  </div>
                </div>
              </div>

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
          <DataTable
            columns={auditColumns}
            data={audits}
            searchPlaceholder="Search audits by code, name, auditor, or owner..."
            searchKeys={['audit_code', 'name', 'auditor', 'audit_owner', 'scope']}
            onRowClick={handleOpenAuditDetail}
          />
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
        <div className="space-y-4">
          <div className="p-4 rounded-2xl bg-grc-900/60 border border-grc-700/80 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="font-bold text-base text-white">Policy Governance Register</h3>
              <p className="text-xs text-grc-400">Central register of organizational policies, review workflows, framework mappings, and version history.</p>
            </div>
            <div className="flex items-center gap-2">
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
            </div>
          </div>

          <DataTable
            columns={policyDraftColumns}
            data={policyDrafts}
            searchPlaceholder="Search policies by title, document number, owner, reviewer, or category..."
            searchKeys={['title', 'document_number', 'author_name', 'reviewer_name', 'approver_name', 'category', 'policy_type']}
            onRowClick={(r) => {
              setSelectedPolicyId(r.id);
              setIsPolicyDetailOpen(true);
            }}
          />
        </div>
      )}

      {/* Audit Detail Modal with Parent-Child Findings Tab */}
      {selectedAudit && (
        <Modal
          isOpen={!!selectedAudit}
          onClose={() => setSelectedAudit(null)}
          title={`Audit Detail: ${selectedAudit.audit_code} - ${selectedAudit.name}`}
          subtitle={`Auditor: ${selectedAudit.auditor} • Owner: ${selectedAudit.audit_owner}`}
          maxWidth="6xl"
          footer={
            <div className="flex items-center justify-between w-full">
              <span className="text-xs font-mono text-grc-400">
                Target Date: {new Date(selectedAudit.target_completion_date).toLocaleDateString()}
              </span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    const audit = selectedAudit;
                    handleOpenEditAudit(audit);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 border border-amber-500/40 text-xs font-semibold flex items-center gap-1.5"
                >
                  <Edit className="w-3.5 h-3.5" /> Edit Audit
                </button>
                <button
                  onClick={() => {
                    const audit = selectedAudit;
                    handleDeleteAudit(audit);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 border border-rose-500/40 text-xs font-semibold flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete Audit
                </button>
                <button
                  onClick={() => setSelectedAudit(null)}
                  className="px-4 py-2 rounded-xl bg-grc-800 hover:bg-grc-700 text-grc-200 text-xs font-semibold"
                >
                  Close Audit Page
                </button>
              </div>
            </div>
          }
        >
          <div className="space-y-6 text-sm">
            {/* Top Overview Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-grc-800/60 border border-grc-700/60">
                <span className="text-grc-400 block mb-1">Audit Type</span>
                <StatusBadge status={selectedAudit.audit_type} size="sm" />
              </div>
              <div className="p-3 rounded-xl bg-grc-800/60 border border-grc-700/60">
                <span className="text-grc-400 block mb-1">Audit Status</span>
                <StatusBadge status={selectedAudit.status} size="sm" />
              </div>
              <div className="p-3 rounded-xl bg-grc-800/60 border border-grc-700/60">
                <span className="text-grc-400 block mb-1">Start Date</span>
                <span className="font-semibold text-white">{new Date(selectedAudit.start_date).toLocaleDateString()}</span>
              </div>
              <div className="p-3 rounded-xl bg-grc-800/60 border border-grc-700/60">
                <span className="text-grc-400 block mb-1">Audit Completion Progress</span>
                <span className="font-bold text-brand-400 text-sm">{selectedAudit.progress}%</span>
              </div>
            </div>

            {/* Scope & Executive Summary */}
            <div className="p-4 rounded-xl bg-grc-950 border border-grc-800 space-y-2">
              <h4 className="text-xs font-bold text-grc-300 uppercase tracking-wider">Audit Scope & Objective</h4>
              <p className="text-xs text-grc-200 leading-relaxed">{selectedAudit.scope}</p>
              {selectedAudit.executive_summary && (
                <div className="pt-2 border-t border-grc-800">
                  <h4 className="text-xs font-bold text-grc-300 uppercase tracking-wider">Executive Summary</h4>
                  <p className="text-xs text-grc-300 leading-relaxed mt-1">{selectedAudit.executive_summary}</p>
                </div>
              )}
            </div>

            {/* Parent-Child Relationship: Findings Tab */}
            <div className="space-y-4 pt-2 border-t border-grc-700/80">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-sm font-bold text-white flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 text-brand-400" /> Audit Findings ({selectedAudit.findings?.length || 0})
                  </h4>
                  <p className="text-xs text-grc-400">Parent-child relational findings belonging to this specific audit</p>
                </div>
                <button
                  onClick={() => setIsFindingModalOpen(true)}
                  className="px-3 py-1.5 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold flex items-center gap-1 shadow-sm"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Finding to Audit
                </button>
              </div>

              {/* Findings List */}
              <div className="space-y-3">
                {(!selectedAudit.findings || selectedAudit.findings.length === 0) ? (
                  <div className="p-8 text-center text-grc-400 text-xs border border-dashed border-grc-700 rounded-xl">
                    No findings recorded for this audit.
                  </div>
                ) : (
                  selectedAudit.findings.map((f) => (
                    <div key={f.id} className="p-4 rounded-xl bg-grc-800/80 border border-grc-700 space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-xs text-brand-400">{f.finding_code}</span>
                          <StatusBadge status={f.severity} size="sm" />
                          <h5 className="font-bold text-xs text-white">{f.title}</h5>
                        </div>
                        <div className="flex items-center gap-2">
                          <StatusBadge status={f.status} size="sm" />
                          <button
                            onClick={() => handleOpenEditFinding(f)}
                            className="p-1 rounded bg-grc-900 hover:bg-amber-600/30 text-amber-300 text-xs border border-grc-700"
                            title="Edit Finding"
                          >
                            <Edit className="w-3 h-3" />
                          </button>
                          <button
                            onClick={() => handleDeleteFinding(f)}
                            className="p-1 rounded bg-grc-900 hover:bg-rose-600/30 text-rose-300 text-xs border border-grc-700"
                            title="Delete Finding"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      <p className="text-xs text-grc-300 leading-relaxed">{f.description}</p>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 text-xs">
                        <div className="p-2.5 rounded-lg bg-grc-900 border border-grc-800">
                          <span className="text-grc-400 font-semibold block mb-0.5">Auditor Recommendation:</span>
                          <p className="text-grc-200">{f.recommendation}</p>
                        </div>
                        <div className="p-2.5 rounded-lg bg-grc-900 border border-grc-800">
                          <span className="text-grc-400 font-semibold block mb-0.5">Remediation Plan & Owner:</span>
                          <p className="text-grc-200">{f.remediation_plan || 'Pending remediation plan submission'} ({f.responsible_owner})</p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-grc-400 pt-1 font-mono">
                        <span>Due: {new Date(f.due_date).toLocaleDateString()}</span>
                        {f.closure_date && <span className="text-emerald-400">Closed on: {new Date(f.closure_date).toLocaleDateString()}</span>}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </Modal>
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
              <label className="block font-semibold text-grc-300 uppercase mb-1">Finding ID</label>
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
              <label className="block font-semibold text-grc-300 uppercase mb-1">Activity Type</label>
              <select
                value={activityForm.activity_type}
                onChange={(e) => setActivityForm({ ...activityForm, activity_type: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              >
                <option value="user_access_review">User Access Review (UAR)</option>
                <option value="management_cybersecurity_review">Management Cyber Review</option>
                <option value="periodic_governance_review">Periodic Governance Review</option>
                <option value="cybersecurity_exercise">Cybersecurity Drill / Exercise</option>
                <option value="control_review">Control Review</option>
                <option value="third_party_review">Third Party Review</option>
              </select>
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
              <input
                type="number"
                min={0}
                max={100}
                value={auditForm.progress}
                onChange={(e) => setAuditForm({ ...auditForm, progress: parseInt(e.target.value, 10) || 0 })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white font-mono text-center"
              />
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

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Status</label>
              <select
                value={findingForm.status}
                onChange={(e) => setFindingForm({ ...findingForm, status: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              >
                <option value="open">Open</option>
                <option value="in_remediation">In Remediation</option>
                <option value="under_review">Under Review</option>
                <option value="closed">Closed / Remediated</option>
                <option value="risk_accepted">Risk Accepted</option>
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
              <label className="block font-semibold text-grc-300 uppercase mb-1">Activity Type</label>
              <select
                value={activityForm.activity_type}
                onChange={(e) => setActivityForm({ ...activityForm, activity_type: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              >
                <option value="user_access_review">User Access Review</option>
                <option value="vulnerability_scan">Vulnerability Scan</option>
                <option value="bcp_dr_drill">BCP / DR Drill</option>
                <option value="security_awareness">Security Awareness</option>
                <option value="vendor_assessment">Vendor Assessment</option>
                <option value="penetration_test">Penetration Test</option>
              </select>
            </div>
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
          </div>

          <div className="grid grid-cols-2 gap-3">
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
