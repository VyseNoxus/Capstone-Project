import React, { useState, useEffect, useMemo } from 'react';
import { 
  ClipboardCheck, 
  Plus, 
  Upload, 
  Sparkles, 
  FileText, 
  AlertCircle, 
  CheckCircle2, 
  Clock, 
  History, 
  ChevronRight, 
  ChevronDown,
  ExternalLink,
  Layers,
  Paperclip,
  Check,
  Building,
  HelpCircle,
  Download,
  X,
  Edit,
  Trash2
} from 'lucide-react';
import { MetricCard } from '../components/common/MetricCard';
import { DataTable, Column } from '../components/common/DataTable';
import { StatusBadge } from '../components/common/StatusBadge';
import { Modal } from '../components/common/Modal';
import { FrameworkExtractionModal } from '../components/ai/FrameworkExtractionModal';
import { FrameworkImportModal } from '../components/compliance/FrameworkImportModal';
import { FrameworkLibraryBrowser } from '../components/compliance/FrameworkLibraryBrowser';
import { api } from '../services/api';
import { Framework, FrameworkRequirement, ComplianceStatus, GrcDocument } from '../types';
import { useAuth } from '../contexts/AuthContext';

const formatRequirementText = (text: string): string => text
  .replace(/[ \t]{2,}/g, ' ')
  .replace(/\s+((?:\([a-z]\)|\([ivx]+\)|[a-z]\)|[•●]))\s*/gi, '\n$1 ')
  .replace(/\s+(\d+\))\s*/g, '\n    $1 ')
  .replace(/((?:^|\n)\s*(?:[a-z]|\d+)\)\s*)([a-z])\s+(?=[a-z]{2,}\b)/gim, '$1$2')
  .replace(/\n{3,}/g, '\n\n')
  .trim();

export const CompliancePage: React.FC = () => {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<'dashboard' | 'library'>('dashboard');

  const [dashboardData, setDashboardData] = useState<any>(null);
  const [frameworks, setFrameworks] = useState<Framework[]>([]);
  const [selectedFramework, setSelectedFramework] = useState<Framework | null>(null);
  const [selectedRequirement, setSelectedRequirement] = useState<any>(null);
  const [expandedFrameworkSections, setExpandedFrameworkSections] = useState<Record<string, boolean | string>>({});
  const [reqDetailTab, setReqDetailTab] = useState<'assessment' | 'documents' | 'evidence' | 'gaps' | 'history'>('assessment');

  // Documents list for linking
  const [availableDocs, setAvailableDocs] = useState<GrcDocument[]>([]);

  // Modals
  const [isCsvImportOpen, setIsCsvImportOpen] = useState(false);
  const [isAiIngestionOpen, setIsAiIngestionOpen] = useState(false);
  const [isAddEvidenceModalOpen, setIsAddEvidenceModalOpen] = useState(false);
  const [isAddGapModalOpen, setIsAddGapModalOpen] = useState(false);
  const [isLinkDocModalOpen, setIsLinkDocModalOpen] = useState(false);

  // Forms
  const [csvForm, setCsvForm] = useState({
    code: 'NIST-CSF-2.0',
    name: 'NIST Cybersecurity Framework 2.0',
    version: '2.0',
    description: 'National Institute of Standards and Technology CSF v2.0',
    csv_content: `Clause Number,Title,Description,Category\nGV.OC-01,Organizational Context,The organizational context is understood.,Governance\nPR.AA-01,Identity Management,Identities and credentials are managed.,Protection\nDE.CM-01,Security Monitoring,Network and systems are monitored.,Detection`
  });

  const [assessmentForm, setAssessmentForm] = useState<{
    applicability: 'applicable' | 'not_applicable';
    compliance_status: ComplianceStatus;
    business_unit: string;
    comments: string;
  }>({
    applicability: 'applicable',
    compliance_status: 'compliant',
    business_unit: 'Enterprise IT',
    comments: ''
  });

  const [evidenceForm, setEvidenceForm] = useState({
    name: '',
    description: '',
    owner: user?.full_name || 'Evidence Owner',
    evidence_date: new Date().toISOString().split('T')[0],
    external_link: '',
    file: null as File | null
  });

  const [gapForm, setGapForm] = useState({
    gap_description: '',
    severity: 'medium',
    recommended_remediation: '',
    due_date: new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString().split('T')[0],
    remediation_owner: 'Infrastructure Team',
    status: 'open'
  });

  const [linkDocForm, setLinkDocForm] = useState({
    document_id: '',
    relevant_section: '',
    relationship_type: 'mandates_control'
  });

  const loadComplianceData = async () => {
    try {
      const [dashRes, fwRes, docsRes] = await Promise.all([
        api.getComplianceDashboard(),
        api.getFrameworks(),
        api.getDocuments()
      ]);
      setDashboardData(dashRes);
      setFrameworks(fwRes.frameworks || []);
      setAvailableDocs(docsRes.documents || []);
    } catch (err) {
      console.error('Failed to load compliance data:', err);
    }
  };

  useEffect(() => {
    loadComplianceData();
  }, []);

  const handleOpenFramework = async (fw: Framework) => {
    try {
      const full = await api.getFramework(fw.id);
      setSelectedFramework(full);
      setActiveTab('library');
    } catch (err) {
      console.error('Failed to load full framework:', err);
    }
  };

  const handleOpenRequirement = async (req: FrameworkRequirement) => {
    try {
      const fullReq = await api.getRequirement(req.id);
      setSelectedRequirement(fullReq);
      setAssessmentForm({
        applicability: fullReq.assessment?.applicability || 'applicable',
        compliance_status: fullReq.assessment?.compliance_status || 'not_assessed',
        business_unit: fullReq.assessment?.business_unit || 'Enterprise IT',
        comments: fullReq.assessment?.comments || ''
      });
      setReqDetailTab('assessment');
    } catch (err) {
      console.error('Failed to load requirement details:', err);
    }
  };

  const handleVerifyFramework = async (framework: Framework) => {
    if (!window.confirm(`Verify and add ${framework.name} to the Organisation Library?`)) return;
    try {
      await api.verifyFramework(framework.id);
      await loadComplianceData();
      await handleOpenFramework(framework);
    } catch (err) {
      console.error('Failed to verify framework:', err);
      window.alert(err instanceof Error ? err.message : 'Unable to verify framework.');
    }
  };

  const handleUpdateAssessment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRequirement) return;
    try {
      await api.updateComplianceAssessment(selectedRequirement.id, assessmentForm);
      const updated = await api.getRequirement(selectedRequirement.id);
      setSelectedRequirement(updated);
      if (selectedFramework) {
        const fullFw = await api.getFramework(selectedFramework.id);
        setSelectedFramework(fullFw);
      }
      loadComplianceData();
    } catch (err) {
      console.error('Failed to update assessment:', err);
    }
  };

  const handleAddEvidence = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRequirement) return;
    try {
      const formData = new FormData();
      formData.append('name', evidenceForm.name);
      formData.append('description', evidenceForm.description);
      formData.append('owner', evidenceForm.owner);
      formData.append('evidence_date', evidenceForm.evidence_date);
      if (evidenceForm.external_link) formData.append('external_link', evidenceForm.external_link);
      if (evidenceForm.file) formData.append('file', evidenceForm.file);

      await api.addEvidence(selectedRequirement.id, formData);
      setIsAddEvidenceModalOpen(false);
      const updated = await api.getRequirement(selectedRequirement.id);
      setSelectedRequirement(updated);
      loadComplianceData();
    } catch (err) {
      console.error('Failed to add evidence:', err);
    }
  };

  const handleAddGap = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRequirement) return;
    try {
      await api.addGap(selectedRequirement.id, gapForm);
      setIsAddGapModalOpen(false);
      const updated = await api.getRequirement(selectedRequirement.id);
      setSelectedRequirement(updated);
      loadComplianceData();
    } catch (err) {
      console.error('Failed to add gap:', err);
    }
  };

  const handleLinkDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRequirement || !linkDocForm.document_id) return;
    try {
      await api.linkRequirementDocument(selectedRequirement.id, linkDocForm);
      setIsLinkDocModalOpen(false);
      const updated = await api.getRequirement(selectedRequirement.id);
      setSelectedRequirement(updated);
    } catch (err) {
      console.error('Failed to link document:', err);
    }
  };

  const handleUnlinkDocument = async (docId: string) => {
    if (!selectedRequirement) return;
    try {
      await api.unlinkRequirementDocument(selectedRequirement.id, docId);
      const updated = await api.getRequirement(selectedRequirement.id);
      setSelectedRequirement(updated);
    } catch (err) {
      console.error('Failed to unlink document:', err);
    }
  };

  const handleImportCsv = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.importFrameworkCsv(csvForm);
      setIsCsvImportOpen(false);
      loadComplianceData();
    } catch (err) {
      console.error('Failed to import CSV framework:', err);
    }
  };

  const [isEditFrameworkModalOpen, setIsEditFrameworkModalOpen] = useState(false);
  const [editingFramework, setEditingFramework] = useState<Framework | null>(null);
  const [editFrameworkForm, setEditFrameworkForm] = useState<any>({
    code: '',
    name: '',
    version: '1.0',
    description: '',
    category: '',
    authority_body: '',
    status: 'in_assessment'
  });

  const [isEditGapModalOpen, setIsEditGapModalOpen] = useState(false);
  const [editingGap, setEditingGap] = useState<any>(null);
  const [editGapForm, setEditGapForm] = useState<any>({
    gap_description: '',
    severity: 'medium',
    recommended_remediation: '',
    due_date: '',
    remediation_owner: '',
    status: 'open'
  });

  const handleOpenEditFramework = (fw: Framework) => {
    setEditingFramework(fw);
    setEditFrameworkForm({
      code: fw.code,
      name: fw.name,
      version: fw.version || '1.0',
      description: fw.description || '',
      category: fw.category || '',
      authority_body: fw.authority_body || '',
      status: fw.status || 'in_assessment'
    });
    setIsEditFrameworkModalOpen(true);
  };

  const handleUpdateFramework = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingFramework) return;
    try {
      await api.updateFramework(editingFramework.id, editFrameworkForm);
      setIsEditFrameworkModalOpen(false);
      setEditingFramework(null);
      loadComplianceData();
      if (selectedFramework && selectedFramework.id === editingFramework.id) {
        handleOpenFramework(editingFramework);
      }
    } catch (err) {
      console.error('Failed to update framework:', err);
    }
  };

  const handleDeleteFramework = async (fw: Framework) => {
    if (!window.confirm(`Are you sure you want to delete framework "${fw.code} - ${fw.name}" and all its requirements?`)) return;
    try {
      await api.deleteFramework(fw.id);
      if (selectedFramework && selectedFramework.id === fw.id) {
        setSelectedFramework(null);
      }
      loadComplianceData();
    } catch (err) {
      console.error('Failed to delete framework:', err);
      alert('Failed to delete framework');
    }
  };

  const handleOpenEditGap = (gap: any) => {
    setEditingGap(gap);
    setEditGapForm({
      gap_description: gap.gap_description,
      severity: gap.severity,
      recommended_remediation: gap.recommended_remediation,
      due_date: gap.due_date ? new Date(gap.due_date).toISOString().split('T')[0] : '',
      remediation_owner: gap.remediation_owner,
      status: gap.status
    });
    setIsEditGapModalOpen(true);
  };

  const handleUpdateGap = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingGap || !selectedRequirement) return;
    try {
      await api.updateGap(editingGap.id, editGapForm);
      setIsEditGapModalOpen(false);
      setEditingGap(null);
      const updated = await api.getRequirement(selectedRequirement.id);
      setSelectedRequirement(updated);
      loadComplianceData();
    } catch (err) {
      console.error('Failed to update gap:', err);
    }
  };

  const handleDeleteGap = async (gap: any) => {
    if (!window.confirm(`Are you sure you want to delete gap "${gap.gap_description}"?`)) return;
    if (!selectedRequirement) return;
    try {
      await api.deleteGap(gap.id);
      const updated = await api.getRequirement(selectedRequirement.id);
      setSelectedRequirement(updated);
      loadComplianceData();
    } catch (err) {
      console.error('Failed to delete gap:', err);
      alert('Failed to delete gap');
    }
  };

  const handleDeleteEvidence = async (ev: any) => {
    if (!window.confirm(`Are you sure you want to delete evidence "${ev.name}"?`)) return;
    if (!selectedRequirement) return;
    try {
      await api.deleteEvidence(ev.id);
      const updated = await api.getRequirement(selectedRequirement.id);
      setSelectedRequirement(updated);
      loadComplianceData();
    } catch (err) {
      console.error('Failed to delete evidence:', err);
      alert('Failed to delete evidence');
    }
  };

  const frameworkColumns: Column<Framework>[] = [
    { header: 'Framework Code', accessor: (r) => <span className="font-mono font-bold text-brand-400">{r.code}</span>, sortable: true },
    { header: 'Framework Name', accessor: 'name', sortable: true },
    { header: 'Version', accessor: (r) => <span className="font-mono text-xs text-grc-400">v{r.version}</span> },
    { header: 'Applicable Clauses', accessor: (r) => <span className="font-mono text-xs font-bold text-white">{r.stats?.applicable_clauses || 0}</span>, sortable: true },
    {
      header: 'Compliance %',
      accessor: (r) => (
        <div className="flex items-center gap-2">
          <div className="w-24 bg-grc-800 rounded-full h-2 overflow-hidden border border-grc-700">
            <div
              className={`h-full rounded-full transition-all ${
                (r.stats?.compliance_percentage || 0) >= 85
                  ? 'bg-emerald-500'
                  : (r.stats?.compliance_percentage || 0) >= 60
                  ? 'bg-amber-500'
                  : 'bg-rose-500'
              }`}
              style={{ width: `${r.stats?.compliance_percentage || 0}%` }}
            />
          </div>
          <span className="font-mono text-xs font-bold text-white">{r.stats?.compliance_percentage || 0}%</span>
        </div>
      ),
      sortable: true
    },
    {
      header: 'Open Gaps',
      accessor: (r) => (
        <span className={`font-mono text-xs font-bold ${r.stats?.open_gaps ? 'text-rose-400' : 'text-emerald-400'}`}>
          {r.stats?.open_gaps || 0} Gaps
        </span>
      ),
      sortable: true
    },
    {
      header: 'Actions',
      accessor: (r) => (
        <div className="flex items-center gap-1.5">
          <button
            onClick={(e) => {
              e.stopPropagation();
              handleOpenFramework(r);
            }}
            className="px-2 py-1 rounded bg-grc-800 hover:bg-brand-600/30 text-brand-300 text-xs font-semibold flex items-center gap-1 border border-grc-700 hover:border-brand-500/50"
            title="Open Clauses"
          >
            Clauses <ChevronRight className="w-3 h-3" />
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              handleOpenEditFramework(r);
            }}
            className="p-1.5 rounded bg-grc-800 hover:bg-amber-600/30 text-amber-300 text-xs border border-grc-700"
            title="Edit Framework"
          >
            <Edit className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              handleDeleteFramework(r);
            }}
            className="p-1.5 rounded bg-grc-800 hover:bg-rose-600/30 text-rose-300 text-xs border border-grc-700"
            title="Delete Framework"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      )
    }
  ];

  const clauseColumns: Column<FrameworkRequirement>[] = [
    { header: 'Clause #', accessor: (r) => <span className="font-mono font-bold text-brand-400">{r.clause_number}</span>, sortable: true },
    { header: 'Requirement Title', accessor: 'title', sortable: true },
    { header: 'Domain / Category', accessor: (r) => <span className="text-xs text-grc-300">{r.category || 'General'}</span>, sortable: true },
    {
      header: 'Compliance Status',
      accessor: (r) => <StatusBadge status={r.assessment?.compliance_status || 'not_assessed'} size="sm" />,
      sortable: true
    },
    {
      header: 'Artifacts',
      accessor: (r) => (
        <div className="flex items-center gap-3 text-xs text-grc-400 font-mono">
          <span title="Linked Documents" className="flex items-center gap-1 text-purple-300">
            <FileText className="w-3.5 h-3.5" /> {r.linked_docs_count || 0}
          </span>
          <span title="Attached Evidence" className="flex items-center gap-1 text-emerald-300">
            <Paperclip className="w-3.5 h-3.5" /> {r.evidence_count || 0}
          </span>
          <span title="Open Gaps" className="flex items-center gap-1 text-rose-300">
            <AlertCircle className="w-3.5 h-3.5" /> {r.gaps_count || 0}
          </span>
        </div>
      )
    },
    {
      header: 'Actions',
      accessor: (r) => (
        <button
          onClick={(e) => {
            e.stopPropagation();
            handleOpenRequirement(r);
          }}
          className="px-2.5 py-1 rounded-lg bg-grc-800 hover:bg-brand-600/30 text-brand-300 text-xs font-semibold flex items-center gap-1 border border-grc-700 hover:border-brand-500/50 transition-colors"
        >
          Assess & Evidence <ChevronRight className="w-3 h-3" />
        </button>
      )
    }
  ];

  const frameworkClauseSections = useMemo(() => {
    const requirements = selectedFramework?.requirements || [];
    const sections = new Map<string, { number: string; title: string; requirements: FrameworkRequirement[] }>();
    const parentTitles = new Map<string, string>();
    const getSectionNumber = (clauseNumber: string) => {
      const parts = clauseNumber.trim().split('.');
      return parts.length >= 2 && parts.every(part => /^\d+$/.test(part))
        ? parts.slice(0, 2).join('.')
        : clauseNumber.trim();
    };

    requirements.forEach(requirement => {
      const sectionNumber = getSectionNumber(requirement.clause_number);
      if (requirement.clause_number.trim() === sectionNumber) {
        parentTitles.set(sectionNumber, requirement.title);
      }
    });

    requirements.forEach(requirement => {
      const sectionNumber = getSectionNumber(requirement.clause_number);
      const existing = sections.get(sectionNumber);
      if (existing) {
        existing.requirements.push(requirement);
      } else {
        sections.set(sectionNumber, {
          number: sectionNumber,
          title: parentTitles.get(sectionNumber) || requirement.title,
          requirements: [requirement]
        });
      }
    });

    return Array.from(sections.values());
  }, [selectedFramework]);

  const legacyFramework = selectedFramework as Framework;

  return (
    <div className="p-8 space-y-8 max-w-[1600px] mx-auto animate-in fade-in duration-200">
      {/* Header Tabs & Actions */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-grc-700/80 pb-4">
        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              setActiveTab('dashboard');
              setSelectedFramework(null);
            }}
            className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all ${
              activeTab === 'dashboard'
                ? 'bg-brand-600 text-white shadow-md shadow-brand-600/25'
                : 'text-grc-400 hover:text-white hover:bg-grc-800'
            }`}
          >
            Compliance Posture Dashboard
          </button>
          <button
            onClick={() => setActiveTab('library')}
            className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all ${
              activeTab === 'library'
                ? 'bg-brand-600 text-white shadow-md shadow-brand-600/25'
                : 'text-grc-400 hover:text-white hover:bg-grc-800'
            }`}
          >
            Framework Library ({frameworks.length})
          </button>
          {selectedFramework && (
            <span className="text-xs font-mono text-brand-400 px-2 py-1 rounded bg-brand-500/10 border border-brand-500/20">
              Active: {selectedFramework.code}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setIsCsvImportOpen(true)}
            className="px-3.5 py-2 rounded-xl bg-grc-800 hover:bg-grc-700 text-grc-200 text-xs font-semibold flex items-center gap-1.5 border border-grc-700 transition-colors"
          >
            <Upload className="w-4 h-4 text-emerald-400" /> Import Custom Framework
          </button>
        </div>
      </div>

      {/* 1. Compliance Dashboard */}
      {activeTab === 'dashboard' && dashboardData && (
        <div className="space-y-8">
          {/* Top KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricCard
              title="Overall Compliance"
              value={`${dashboardData.overall_compliance_percentage || 0}%`}
              subtitle="Dynamically aggregated across all frameworks"
              icon={ClipboardCheck}
              variant="brand"
            />
            <MetricCard
              title="Open Compliance Gaps"
              value={dashboardData.open_gaps_count || 0}
              subtitle={`${dashboardData.overdue_gaps_count || 0} Overdue gap remediations`}
              icon={AlertCircle}
              variant={dashboardData.overdue_gaps_count > 0 ? 'danger' : 'warning'}
            />
            <MetricCard
              title="Missing Evidence"
              value={dashboardData.missing_evidence_count || 0}
              subtitle="Applicable non-compliant clauses without proof"
              icon={Paperclip}
              variant="warning"
            />
            <MetricCard
              title="Total Requirements"
              value={dashboardData.total_requirements || 0}
              subtitle={`${dashboardData.status_counts?.compliant || 0} Compliant • ${dashboardData.status_counts?.partially_compliant || 0} Partial`}
              icon={Layers}
              variant="success"
            />
          </div>

          {/* Framework Progress Bars & Business Unit Posture */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Framework-by-Framework Posture */}
            <div className="lg:col-span-7 p-6 rounded-2xl bg-grc-900/60 border border-grc-700/80 backdrop-blur-sm space-y-5">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-base text-white">Compliance Percentage by Framework</h3>
                  <p className="text-xs text-grc-400">Calculated deterministically from clause assessment records</p>
                </div>
                <button
                  onClick={() => setActiveTab('library')}
                  className="text-xs text-brand-400 hover:text-brand-300 font-semibold flex items-center gap-1"
                >
                  View Frameworks <ChevronRight className="w-3 h-3" />
                </button>
              </div>

              <div className="space-y-4">
                {dashboardData.framework_metrics?.map((fw: any) => (
                  <div
                    key={fw.id}
                    onClick={() => handleOpenFramework(fw)}
                    className="p-4 rounded-xl bg-grc-800/60 border border-grc-700/60 hover:bg-grc-800 transition-colors cursor-pointer space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="font-mono font-bold text-xs text-brand-400">{fw.code}</span>
                        <h4 className="font-semibold text-sm text-white">{fw.name}</h4>
                      </div>
                      <span className="text-lg font-bold font-mono text-emerald-400">{fw.compliance_percentage}%</span>
                    </div>

                    <div className="w-full bg-grc-900 rounded-full h-2 overflow-hidden border border-grc-700">
                      <div
                        className="bg-emerald-500 h-full rounded-full transition-all"
                        style={{ width: `${fw.compliance_percentage}%` }}
                      />
                    </div>

                    <div className="flex items-center justify-between text-xs text-grc-400 pt-1">
                      <span>{fw.compliant} Compliant • {fw.partially_compliant} Partial • {fw.non_compliant} Non-Compliant</span>
                      <span className="text-rose-400 font-semibold">{fw.non_compliant + fw.partially_compliant} Attention Needed</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Compliance Status by Business Unit */}
            <div className="lg:col-span-5 p-6 rounded-2xl bg-grc-900/60 border border-grc-700/80 backdrop-blur-sm space-y-5">
              <div className="flex items-center gap-2">
                <Building className="w-5 h-5 text-brand-400" />
                <div>
                  <h3 className="font-bold text-base text-white">Compliance by Business Unit</h3>
                  <p className="text-xs text-grc-400">Departmental breakdown of control compliance</p>
                </div>
              </div>

              <div className="space-y-3">
                {dashboardData.by_business_unit?.map((bu: any) => (
                  <div key={bu.business_unit} className="p-3.5 rounded-xl bg-grc-800/60 border border-grc-700/60 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-xs text-white">{bu.business_unit}</span>
                      <span className="font-mono text-xs font-bold text-brand-400">{bu.compliance_percentage}%</span>
                    </div>
                    <div className="w-full bg-grc-900 rounded-full h-1.5 overflow-hidden">
                      <div className="bg-brand-500 h-full rounded-full" style={{ width: `${bu.compliance_percentage}%` }} />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-grc-400">
                      <span>{bu.compliant} Compliant / {bu.total} Requirements</span>
                      <span className="text-rose-400">{bu.non_compliant} Non-Compliant</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 2. Framework Library & Clause Register */}
      {activeTab === 'library' && (
        <>
        <FrameworkLibraryBrowser
          frameworks={frameworks}
          selectedFramework={selectedFramework}
          onSelectFramework={handleOpenFramework}
          onSelectRequirement={handleOpenRequirement}
          onImport={() => setIsCsvImportOpen(true)}
          onVerify={handleVerifyFramework}
        />
        {selectedFramework && false && <div className="space-y-6">
          {!selectedFramework ? (
            <DataTable
              columns={frameworkColumns}
              data={frameworks}
              searchPlaceholder="Search frameworks by code, name, authority..."
              searchKeys={['code', 'name', 'authority_body', 'category']}
              onRowClick={handleOpenFramework}
            />
          ) : (
              <div className="space-y-6">
                <button
                  onClick={() => setSelectedFramework(null)}
                  className="text-xs text-brand-400 hover:text-brand-300 font-semibold"
                >
                  ← Back to Frameworks
                </button>
              {/* Active Framework Header Banner */}
              <div className="p-6 rounded-2xl bg-grc-900/80 border border-grc-700/80 backdrop-blur-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-grc-500">/</span>
                    <span className="text-xs font-mono text-grc-300">{legacyFramework.code}</span>
                  </div>
                  <h3 className="text-xl font-bold text-white">{legacyFramework.name} (v{legacyFramework.version})</h3>
                  <p className="text-xs text-grc-300 mt-1 max-w-3xl leading-relaxed">{legacyFramework.description}</p>
                </div>

                <div className="flex items-center gap-4 bg-grc-950 p-4 rounded-xl border border-grc-800 shrink-0">
                  <div className="text-center">
                    <span className="text-[10px] uppercase font-bold text-grc-400 block">Clauses</span>
                    <span className="text-lg font-bold text-white font-mono">{legacyFramework.requirements?.length || 0}</span>
                  </div>
                  <div className="h-8 w-px bg-grc-800" />
                  <div className="text-center">
                    <span className="text-[10px] uppercase font-bold text-emerald-400 block">Compliance</span>
                    <span className="text-lg font-bold text-emerald-400 font-mono">
                      {legacyFramework.stats?.compliance_percentage || 0}%
                    </span>
                  </div>
                </div>
              </div>

              {/* Grouped Clause Register */}
              <div className="rounded-2xl border border-grc-700/80 bg-grc-900/50 overflow-hidden">
                <div className="p-4 border-b border-grc-700/80">
                  <div className="relative max-w-xl">
                    <input
                      type="search"
                      placeholder="Search clauses by number, title, description, category..."
                      className="w-full p-2.5 pl-4 bg-grc-800 border border-grc-700 rounded-xl text-xs text-white placeholder-grc-400"
                      onChange={(event) => {
                        const query = event.target.value.toLowerCase().trim();
                        setExpandedFrameworkSections(prev => ({ ...prev, __query: query }));
                      }}
                    />
                  </div>
                </div>
                <div className="max-h-[650px] overflow-y-auto">
                  {frameworkClauseSections.map(section => {
                    const query = typeof expandedFrameworkSections.__query === 'string'
                      ? expandedFrameworkSections.__query
                      : '';
                    const visibleRequirements = section.requirements.filter(requirement => !query || [
                      requirement.clause_number,
                      requirement.title,
                      requirement.description,
                      requirement.category || ''
                    ].join(' ').toLowerCase().includes(query));
                    if (visibleRequirements.length === 0) return null;

                    const isExpanded = expandedFrameworkSections[section.number] !== false || Boolean(query);
                    return (
                      <div key={section.number} className="border-b border-grc-800 last:border-b-0">
                        <button
                          type="button"
                          onClick={() => setExpandedFrameworkSections(prev => ({
                            ...prev,
                            [section.number]: !isExpanded
                          }))}
                          className="w-full flex items-center gap-3 p-4 text-left bg-brand-950/20 hover:bg-brand-950/35 transition-colors"
                        >
                          {isExpanded ? <ChevronDown className="w-4 h-4 text-brand-400" /> : <ChevronRight className="w-4 h-4 text-brand-400" />}
                          <span className="font-mono font-bold text-brand-300">{section.number}</span>
                          <span className="font-semibold text-white">{section.title}</span>
                          <span className="ml-auto text-xs text-grc-400">{visibleRequirements.length} clause{visibleRequirements.length === 1 ? '' : 's'}</span>
                        </button>

                        {isExpanded && (
                          <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs">
                              <thead className="bg-grc-950/50 text-grc-400 uppercase text-[10px]">
                                <tr>
                                  <th className="p-3 w-28">Clause #</th>
                                  <th className="p-3 w-40">Domain / Category</th>
                                  <th className="p-3 w-36">Compliance Status</th>
                                  <th className="p-3">Artifacts</th>
                                  <th className="p-3 w-36">Actions</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-grc-800">
                                {visibleRequirements.map(requirement => (
                                  <tr
                                    key={requirement.id}
                                    onClick={() => handleOpenRequirement(requirement)}
                                    className="hover:bg-grc-800/40 cursor-pointer transition-colors"
                                  >
                                    <td className="p-3 align-top font-mono font-bold text-brand-400">{requirement.clause_number}</td>
                                    <td className="p-3 align-top text-grc-300">{requirement.category || 'General'}</td>
                                    <td className="p-3 align-top"><StatusBadge status={requirement.assessment?.compliance_status || 'not_assessed'} size="sm" /></td>
                                    <td className="p-3 align-top">
                                      <div className="flex items-center gap-3 text-xs text-grc-400 font-mono">
                                        <span className="text-purple-300"><FileText className="w-3.5 h-3.5 inline mr-1" />{requirement.linked_docs_count || 0}</span>
                                        <span className="text-emerald-300"><Paperclip className="w-3.5 h-3.5 inline mr-1" />{requirement.evidence_count || 0}</span>
                                        <span className="text-rose-300"><AlertCircle className="w-3.5 h-3.5 inline mr-1" />{requirement.gaps_count || 0}</span>
                                      </div>
                                    </td>
                                    <td className="p-3 align-top">
                                      <button
                                        onClick={(event) => {
                                          event.stopPropagation();
                                          handleOpenRequirement(requirement);
                                        }}
                                        className="px-2.5 py-1 rounded-lg bg-grc-800 hover:bg-brand-600/30 text-brand-300 text-xs font-semibold flex items-center gap-1 border border-grc-700"
                                      >
                                        Assess & Evidence <ChevronRight className="w-3 h-3" />
                                      </button>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>}
        </>
      )}

      {/* Requirement / Clause Detail Modal (5 Tabs) */}
      {selectedRequirement && (
        <Modal
          isOpen={!!selectedRequirement}
          onClose={() => setSelectedRequirement(null)}
          title={`Clause ${selectedRequirement.clause_number}: ${selectedRequirement.title}`}
          subtitle={`Framework: ${selectedRequirement.framework_code} - ${selectedRequirement.framework_name}`}
          maxWidth="6xl"
          footer={
            <button
              onClick={() => setSelectedRequirement(null)}
              className="px-4 py-2 rounded-xl bg-grc-800 hover:bg-grc-700 text-grc-200 text-xs font-semibold"
            >
              Close Clause Detail
            </button>
          }
        >
          <div className="space-y-6 text-sm">
            {/* Clause Statement Header */}
            <div className="p-4 rounded-xl bg-grc-950 border border-grc-800 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-brand-400 font-mono">{selectedRequirement.clause_number}</span>
                <StatusBadge status={selectedRequirement.assessment?.compliance_status || 'not_assessed'} size="sm" />
              </div>
              <h4 className="font-bold text-sm text-white">{selectedRequirement.title}</h4>
              <div className="max-h-72 overflow-y-auto rounded-lg bg-grc-900/70 border border-grc-800 p-3 text-xs text-grc-300 leading-relaxed whitespace-pre-wrap">
                {formatRequirementText(selectedRequirement.description || 'No requirement description available.')}
              </div>
            </div>

            {/* 5 Tabs Navigation */}
            <div className="flex items-center gap-2 border-b border-grc-700 pb-2 overflow-x-auto">
              <button
                onClick={() => setReqDetailTab('assessment')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all ${
                  reqDetailTab === 'assessment' ? 'bg-brand-600 text-white' : 'text-grc-400 hover:text-white'
                }`}
              >
                1. Assessment Tab
              </button>
              <button
                onClick={() => setReqDetailTab('documents')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap flex items-center gap-1.5 transition-all ${
                  reqDetailTab === 'documents' ? 'bg-brand-600 text-white' : 'text-grc-400 hover:text-white'
                }`}
              >
                <FileText className="w-3.5 h-3.5" /> 2. Supporting Documents ({selectedRequirement.linked_documents?.length || 0})
              </button>
              <button
                onClick={() => setReqDetailTab('evidence')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap flex items-center gap-1.5 transition-all ${
                  reqDetailTab === 'evidence' ? 'bg-brand-600 text-white' : 'text-grc-400 hover:text-white'
                }`}
              >
                <Paperclip className="w-3.5 h-3.5" /> 3. Operational Evidence ({selectedRequirement.evidence_list?.length || 0})
              </button>
              <button
                onClick={() => setReqDetailTab('gaps')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap flex items-center gap-1.5 transition-all ${
                  reqDetailTab === 'gaps' ? 'bg-brand-600 text-white' : 'text-grc-400 hover:text-white'
                }`}
              >
                <AlertCircle className="w-3.5 h-3.5" /> 4. Gaps & Remediation ({selectedRequirement.gaps?.length || 0})
              </button>
              <button
                onClick={() => setReqDetailTab('history')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap flex items-center gap-1.5 transition-all ${
                  reqDetailTab === 'history' ? 'bg-brand-600 text-white' : 'text-grc-400 hover:text-white'
                }`}
              >
                <History className="w-3.5 h-3.5" /> 5. Assessment History ({selectedRequirement.history?.length || 0})
              </button>
            </div>

            {/* Tab 1: Assessment Form */}
            {reqDetailTab === 'assessment' && (
              <form onSubmit={handleUpdateAssessment} className="space-y-4 text-xs">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-semibold text-grc-300 uppercase mb-1">Applicability</label>
                    <select
                      value={assessmentForm.applicability}
                      onChange={(e) => setAssessmentForm({ ...assessmentForm, applicability: e.target.value as any })}
                      className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white font-semibold"
                    >
                      <option value="applicable">Applicable (Mandatory)</option>
                      <option value="not_applicable">Not Applicable (N/A)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-grc-300 uppercase mb-1">Compliance Status</label>
                    <select
                      value={assessmentForm.compliance_status}
                      onChange={(e) => setAssessmentForm({ ...assessmentForm, compliance_status: e.target.value as any })}
                      className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white font-semibold"
                    >
                      <option value="compliant">Compliant (100%)</option>
                      <option value="partially_compliant">Partially Compliant (50%)</option>
                      <option value="non_compliant">Non-Compliant (0%)</option>
                      <option value="not_applicable">Not Applicable (N/A)</option>
                      <option value="not_assessed">Not Assessed</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-grc-300 uppercase mb-1">Responsible Business Unit</label>
                    <input
                      type="text"
                      value={assessmentForm.business_unit}
                      onChange={(e) => setAssessmentForm({ ...assessmentForm, business_unit: e.target.value })}
                      placeholder="e.g. Infrastructure, SOC, IAM"
                      className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-grc-300 uppercase mb-1">Assessor Comments & Justification</label>
                  <textarea
                    rows={4}
                    value={assessmentForm.comments}
                    onChange={(e) => setAssessmentForm({ ...assessmentForm, comments: e.target.value })}
                    placeholder="Document assessment rationale, test of design (ToD), and test of operating effectiveness (ToE)..."
                    className="w-full p-3 bg-grc-800 border border-grc-700 rounded-xl text-white leading-relaxed"
                  />
                </div>

                <div className="flex items-center justify-between pt-2">
                  <span className="text-[11px] text-grc-400 font-mono">
                    Last Assessed: {selectedRequirement.assessment?.assessment_date || 'Today'} by {selectedRequirement.assessment?.assessor_name || user?.full_name}
                  </span>
                  <button
                    type="submit"
                    className="px-5 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-500 text-white font-bold flex items-center gap-1.5 shadow-md shadow-brand-600/25"
                  >
                    <Check className="w-4 h-4" /> Save Assessment & Log History
                  </button>
                </div>
              </form>
            )}

            {/* Tab 2: Supporting Policies & Documents (Mapped to Document Tracking) */}
            {reqDetailTab === 'documents' && (
              <div className="space-y-4 text-xs">
                <div className="flex items-center justify-between">
                  <p className="text-grc-400">
                    Documents linked directly to authoritative records in <strong className="text-white">Document Tracking</strong>.
                  </p>
                  <button
                    onClick={() => setIsLinkDocModalOpen(true)}
                    className="px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-semibold flex items-center gap-1 shadow-sm"
                  >
                    <Plus className="w-3.5 h-3.5" /> Map Document
                  </button>
                </div>

                <div className="space-y-2">
                  {(!selectedRequirement.linked_documents || selectedRequirement.linked_documents.length === 0) ? (
                    <div className="p-8 text-center text-grc-400 border border-dashed border-grc-700 rounded-xl">
                      No documents currently mapped to this requirement.
                    </div>
                  ) : (
                    selectedRequirement.linked_documents.map((docLink: any) => (
                      <div key={docLink.link_id} className="p-3.5 rounded-xl bg-grc-800/80 border border-grc-700 flex items-center justify-between">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-purple-400">{docLink.document_number}</span>
                            <StatusBadge status={docLink.document_type} size="sm" />
                            <h5 className="font-bold text-white">{docLink.document_title}</h5>
                          </div>
                          <p className="text-grc-300">{docLink.relevant_section || 'Full Document Mapping'}</p>
                        </div>
                        <div className="flex items-center gap-3">
                          <StatusBadge status={docLink.document_status || 'active'} size="sm" />
                          <button
                            onClick={() => handleUnlinkDocument(docLink.document_id)}
                            className="p-1.5 text-grc-400 hover:text-rose-400 rounded hover:bg-grc-700"
                            title="Unlink document"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* Tab 3: Operational Evidence */}
            {reqDetailTab === 'evidence' && (
              <div className="space-y-4 text-xs">
                <div className="flex items-center justify-between">
                  <p className="text-grc-400">Attach audit artifacts, screenshots, logs, or external links verifying control operation.</p>
                  <button
                    onClick={() => setIsAddEvidenceModalOpen(true)}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center gap-1 shadow-sm"
                  >
                    <Plus className="w-3.5 h-3.5" /> Upload Evidence
                  </button>
                </div>

                <div className="space-y-2">
                  {(!selectedRequirement.evidence_list || selectedRequirement.evidence_list.length === 0) ? (
                    <div className="p-8 text-center text-grc-400 border border-dashed border-grc-700 rounded-xl">
                      No operational evidence attached. Clause may be flagged under Missing Evidence.
                    </div>
                  ) : (
                    selectedRequirement.evidence_list.map((ev: any) => (
                      <div key={ev.id} className="p-3.5 rounded-xl bg-grc-800/80 border border-grc-700 flex items-center justify-between">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <Paperclip className="w-4 h-4 text-emerald-400" />
                            <h5 className="font-bold text-white text-xs">{ev.name}</h5>
                            <span className="text-grc-400 font-mono text-[11px]">({new Date(ev.evidence_date).toLocaleDateString()})</span>
                          </div>
                          {ev.description && <p className="text-grc-300">{ev.description}</p>}
                        </div>
                        <div className="flex items-center gap-2">
                          {ev.file_path && (
                            <span className="text-[11px] px-2 py-0.5 rounded bg-grc-900 border border-grc-800 text-emerald-300 font-mono">
                              File Attached
                            </span>
                          )}
                          {ev.external_link && (
                            <a
                              href={ev.external_link}
                              target="_blank"
                              rel="noreferrer"
                              className="text-brand-400 hover:text-brand-300 flex items-center gap-1"
                            >
                              Link <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                          <button
                            onClick={() => handleDeleteEvidence(ev)}
                            className="p-1 rounded bg-grc-900 hover:bg-rose-600/30 text-rose-300 text-xs border border-grc-700"
                            title="Delete Evidence"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* Tab 4: Gaps & Remediation */}
            {reqDetailTab === 'gaps' && (
              <div className="space-y-4 text-xs">
                <div className="flex items-center justify-between">
                  <p className="text-grc-400">Track deficiencies, remediation action plans, and target completion dates.</p>
                  <button
                    onClick={() => setIsAddGapModalOpen(true)}
                    className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-semibold flex items-center gap-1 shadow-sm"
                  >
                    <Plus className="w-3.5 h-3.5" /> Log Compliance Gap
                  </button>
                </div>

                <div className="space-y-3">
                  {(!selectedRequirement.gaps || selectedRequirement.gaps.length === 0) ? (
                    <div className="p-8 text-center text-grc-400 border border-dashed border-grc-700 rounded-xl">
                      No open gaps or remediation actions for this requirement.
                    </div>
                  ) : (
                    selectedRequirement.gaps.map((g: any) => (
                      <div key={g.id} className="p-4 rounded-xl bg-grc-800/80 border border-grc-700 space-y-2">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <StatusBadge status={g.severity} size="sm" />
                            <h5 className="font-bold text-white text-xs">{g.gap_description}</h5>
                          </div>
                          <div className="flex items-center gap-2">
                            <StatusBadge status={g.status} size="sm" />
                            <button
                              onClick={() => handleOpenEditGap(g)}
                              className="p-1 rounded bg-grc-900 hover:bg-amber-600/30 text-amber-300 text-xs border border-grc-700"
                              title="Edit Gap"
                            >
                              <Edit className="w-3 h-3" />
                            </button>
                            <button
                              onClick={() => handleDeleteGap(g)}
                              className="p-1 rounded bg-grc-900 hover:bg-rose-600/30 text-rose-300 text-xs border border-grc-700"
                              title="Delete Gap"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                        <div className="p-2.5 rounded-lg bg-grc-900 border border-grc-800">
                          <span className="text-grc-400 font-semibold block mb-0.5">Recommended Remediation:</span>
                          <p className="text-grc-200">{g.recommended_remediation}</p>
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-grc-400 font-mono">
                          <span>Owner: {g.remediation_owner}</span>
                          <span className="text-amber-400">Due: {new Date(g.due_date).toLocaleDateString()}</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* Tab 5: Immutable Assessment History */}
            {reqDetailTab === 'history' && (
              <div className="space-y-3 text-xs">
                <p className="text-grc-400">Tamper-evident assessment timeline preserved for historical auditability.</p>
                <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                  {(!selectedRequirement.history || selectedRequirement.history.length === 0) ? (
                    <div className="p-8 text-center text-grc-400">No historical assessment changes recorded.</div>
                  ) : (
                    selectedRequirement.history.map((h: any) => (
                      <div key={h.id} className="p-3 rounded-xl bg-grc-800/60 border border-grc-700 flex items-start justify-between">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-white">{h.updated_by_name}</span>
                            <span className="text-grc-400">changed status to</span>
                            <StatusBadge status={h.new_status} size="sm" />
                          </div>
                          {h.comments && <p className="text-grc-300 italic">"{h.comments}"</p>}
                        </div>
                        <span className="text-[10px] text-grc-400 font-mono">{new Date(h.created_at).toLocaleString()}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </Modal>
      )}

      {/* CSV Import Modal */}
      <Modal
        isOpen={isCsvImportOpen}
        onClose={() => setIsCsvImportOpen(false)}
        title="Import Compliance Framework via CSV"
        subtitle="Parse structured framework clauses directly into PostgreSQL"
        maxWidth="2xl"
      >
        <form onSubmit={handleImportCsv} className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Framework Code</label>
              <input
                type="text"
                required
                value={csvForm.code}
                onChange={(e) => setCsvForm({ ...csvForm, code: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Version</label>
              <input
                type="text"
                required
                value={csvForm.version}
                onChange={(e) => setCsvForm({ ...csvForm, version: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Framework Name</label>
            <input
              type="text"
              required
              value={csvForm.name}
              onChange={(e) => setCsvForm({ ...csvForm, name: e.target.value })}
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">CSV Structured Content</label>
            <textarea
              rows={6}
              required
              value={csvForm.csv_content}
              onChange={(e) => setCsvForm({ ...csvForm, csv_content: e.target.value })}
              className="w-full p-3 bg-grc-950 border border-grc-700 rounded-xl text-xs font-mono text-grc-200"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setIsCsvImportOpen(false)}
              className="px-4 py-2 rounded-xl bg-grc-800 text-grc-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
            >
              Import Framework
            </button>
          </div>
        </form>
      </Modal>

      {/* Map Document Modal */}
      <Modal
        isOpen={isLinkDocModalOpen}
        onClose={() => setIsLinkDocModalOpen(false)}
        title="Map Supporting Policy Document"
        subtitle="Link authoritative Document Tracking record to this clause"
        maxWidth="lg"
      >
        <form onSubmit={handleLinkDocument} className="space-y-4 text-xs">
          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Select Policy / Standard</label>
            <select
              required
              value={linkDocForm.document_id}
              onChange={(e) => setLinkDocForm({ ...linkDocForm, document_id: e.target.value })}
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white font-medium"
            >
              <option value="">-- Choose Document --</option>
              {availableDocs.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.document_number} - {d.title} ({d.document_type.toUpperCase()})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Specific Section / Clause Reference</label>
            <input
              type="text"
              value={linkDocForm.relevant_section}
              onChange={(e) => setLinkDocForm({ ...linkDocForm, relevant_section: e.target.value })}
              placeholder="e.g. Section 3.2 Mandatory MFA"
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setIsLinkDocModalOpen(false)}
              className="px-4 py-2 rounded-xl bg-grc-800 text-grc-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-semibold"
            >
              Link Document
            </button>
          </div>
        </form>
      </Modal>

      {/* Add Evidence Modal */}
      <Modal
        isOpen={isAddEvidenceModalOpen}
        onClose={() => setIsAddEvidenceModalOpen(false)}
        title="Upload Operational Evidence"
        subtitle="Attach proof of control execution"
        maxWidth="lg"
      >
        <form onSubmit={handleAddEvidence} className="space-y-4 text-xs">
          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Evidence Title</label>
            <input
              type="text"
              required
              value={evidenceForm.name}
              onChange={(e) => setEvidenceForm({ ...evidenceForm, name: e.target.value })}
              placeholder="e.g. Okta MFA Admin Enforcement Report Q1"
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Description</label>
            <textarea
              rows={2}
              value={evidenceForm.description}
              onChange={(e) => setEvidenceForm({ ...evidenceForm, description: e.target.value })}
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">External SharePoint / Cloud Link (Optional)</label>
            <input
              type="url"
              value={evidenceForm.external_link}
              onChange={(e) => setEvidenceForm({ ...evidenceForm, external_link: e.target.value })}
              placeholder="https://sharepoint.corp/grc/evidence"
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Attach File</label>
            <input
              type="file"
              onChange={(e) => setEvidenceForm({ ...evidenceForm, file: e.target.files?.[0] || null })}
              className="w-full p-2 bg-grc-800 border border-grc-700 rounded-xl text-grc-300"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setIsAddEvidenceModalOpen(false)}
              className="px-4 py-2 rounded-xl bg-grc-800 text-grc-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
            >
              Save Evidence
            </button>
          </div>
        </form>
      </Modal>

      {/* Add Gap Modal */}
      <Modal
        isOpen={isAddGapModalOpen}
        onClose={() => setIsAddGapModalOpen(false)}
        title="Record Compliance Gap"
        subtitle="Log deficiency and assign remediation owner"
        maxWidth="lg"
      >
        <form onSubmit={handleAddGap} className="space-y-4 text-xs">
          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Gap Description</label>
            <textarea
              rows={3}
              required
              value={gapForm.gap_description}
              onChange={(e) => setGapForm({ ...gapForm, gap_description: e.target.value })}
              placeholder="Describe why control is not fully compliant..."
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Severity</label>
              <select
                value={gapForm.severity}
                onChange={(e) => setGapForm({ ...gapForm, severity: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Remediation Due Date</label>
              <input
                type="date"
                required
                value={gapForm.due_date}
                onChange={(e) => setGapForm({ ...gapForm, due_date: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Recommended Remediation</label>
            <textarea
              rows={2}
              required
              value={gapForm.recommended_remediation}
              onChange={(e) => setGapForm({ ...gapForm, recommended_remediation: e.target.value })}
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Remediation Owner</label>
            <input
              type="text"
              required
              value={gapForm.remediation_owner}
              onChange={(e) => setGapForm({ ...gapForm, remediation_owner: e.target.value })}
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setIsAddGapModalOpen(false)}
              className="px-4 py-2 rounded-xl bg-grc-800 text-grc-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-semibold"
            >
              Log Gap
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit Framework Modal */}
      <Modal
        isOpen={isEditFrameworkModalOpen && !!editingFramework}
        onClose={() => {
          setIsEditFrameworkModalOpen(false);
          setEditingFramework(null);
        }}
        title={`Edit Framework: ${editingFramework?.code || ''}`}
        subtitle="Update framework name, version, description, and status"
        maxWidth="2xl"
      >
        <form onSubmit={handleUpdateFramework} className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Framework Code</label>
              <input
                type="text"
                required
                value={editFrameworkForm.code}
                onChange={(e) => setEditFrameworkForm({ ...editFrameworkForm, code: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Version</label>
              <input
                type="text"
                required
                value={editFrameworkForm.version}
                onChange={(e) => setEditFrameworkForm({ ...editFrameworkForm, version: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Framework Name</label>
            <input
              type="text"
              required
              value={editFrameworkForm.name}
              onChange={(e) => setEditFrameworkForm({ ...editFrameworkForm, name: e.target.value })}
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Category / Domain</label>
              <input
                type="text"
                value={editFrameworkForm.category}
                onChange={(e) => setEditFrameworkForm({ ...editFrameworkForm, category: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Authority Body</label>
              <input
                type="text"
                value={editFrameworkForm.authority_body}
                onChange={(e) => setEditFrameworkForm({ ...editFrameworkForm, authority_body: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Status</label>
            <select
              value={editFrameworkForm.status}
              onChange={(e) => setEditFrameworkForm({ ...editFrameworkForm, status: e.target.value })}
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            >
              <option value="not_started">Not Started</option>
              <option value="in_assessment">In Assessment</option>
              <option value="completed">Completed</option>
            </select>
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Description</label>
            <textarea
              rows={3}
              value={editFrameworkForm.description}
              onChange={(e) => setEditFrameworkForm({ ...editFrameworkForm, description: e.target.value })}
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setIsEditFrameworkModalOpen(false);
                setEditingFramework(null);
              }}
              className="px-4 py-2 rounded-xl bg-grc-800 text-grc-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white font-semibold"
            >
              Save Framework Changes
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit Gap Modal */}
      <Modal
        isOpen={isEditGapModalOpen && !!editingGap}
        onClose={() => {
          setIsEditGapModalOpen(false);
          setEditingGap(null);
        }}
        title="Edit Compliance Gap & Remediation Plan"
        subtitle="Update deficiency details, remediation owner, due date, and status"
        maxWidth="lg"
      >
        <form onSubmit={handleUpdateGap} className="space-y-4 text-xs">
          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Gap / Deficiency Description</label>
            <textarea
              rows={2}
              required
              value={editGapForm.gap_description}
              onChange={(e) => setEditGapForm({ ...editGapForm, gap_description: e.target.value })}
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Severity</label>
              <select
                value={editGapForm.severity}
                onChange={(e) => setEditGapForm({ ...editGapForm, severity: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Status</label>
              <select
                value={editGapForm.status}
                onChange={(e) => setEditGapForm({ ...editGapForm, status: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              >
                <option value="open">Open</option>
                <option value="in_progress">In Progress</option>
                <option value="remediated">Remediated / Closed</option>
                <option value="risk_accepted">Risk Accepted</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Remediation Due Date</label>
              <input
                type="date"
                required
                value={editGapForm.due_date}
                onChange={(e) => setEditGapForm({ ...editGapForm, due_date: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Remediation Owner</label>
              <input
                type="text"
                required
                value={editGapForm.remediation_owner}
                onChange={(e) => setEditGapForm({ ...editGapForm, remediation_owner: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Recommended Remediation Plan</label>
            <textarea
              rows={2}
              required
              value={editGapForm.recommended_remediation}
              onChange={(e) => setEditGapForm({ ...editGapForm, recommended_remediation: e.target.value })}
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setIsEditGapModalOpen(false);
                setEditingGap(null);
              }}
              className="px-4 py-2 rounded-xl bg-grc-800 text-grc-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white font-semibold"
            >
              Save Gap Changes
            </button>
          </div>
        </form>
      </Modal>

      {/* Multi-Format Framework Import Modal (CSV, XLSX, PDF) */}
      <FrameworkImportModal
        isOpen={isCsvImportOpen}
        onClose={() => setIsCsvImportOpen(false)}
        onFrameworkCreated={loadComplianceData}
      />

      {/* AI Framework Ingestion Modal */}
      <FrameworkExtractionModal
        isOpen={isAiIngestionOpen}
        onClose={() => setIsAiIngestionOpen(false)}
        onFrameworkCreated={loadComplianceData}
      />
    </div>
  );
};
