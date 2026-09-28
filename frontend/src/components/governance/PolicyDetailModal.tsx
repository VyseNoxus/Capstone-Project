import React, { useState, useEffect } from 'react';
import { Modal } from '../common/Modal';
import { FilePreviewModal } from '../common/FilePreviewModal';
import { StatusBadge } from '../common/StatusBadge';
import { 
  FileText, 
  CheckCircle2, 
  Clock, 
  User, 
  Calendar, 
  Download, 
  Edit3, 
  Save, 
  Send, 
  Check, 
  X, 
  Sparkles, 
  RotateCcw, 
  Layers, 
  History, 
  GitCommit, 
  AlertTriangle, 
  Plus, 
  Trash2,
  GitCompare,
  Wand2,
  ExternalLink,
  MessageSquare
} from 'lucide-react';
import { api, downloadAuthenticatedFile } from '../../services/api';
import { Policy, PolicyVersion, PolicyMapping, PolicyActivity } from '../../types';
import { useAuth } from '../../contexts/AuthContext';

interface PolicyDetailModalProps {
  policyId: string | null;
  isOpen: boolean;
  onClose: () => void;
  onPolicyUpdated: () => void;
  onDeletePolicy?: (policy: Policy) => void;
}

export const PolicyDetailModal: React.FC<PolicyDetailModalProps> = ({
  policyId,
  isOpen,
  onClose,
  onPolicyUpdated,
  onDeletePolicy
}) => {
  const { user } = useAuth();

  const [policy, setPolicy] = useState<Policy | null>(null);
  const [activeTab, setActiveTab] = useState<'content' | 'review' | 'mapping' | 'versions' | 'activity'>('content');
  const [isLoading, setIsLoading] = useState(false);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);

  // Content edit state
  const [isEditingContent, setIsEditingContent] = useState(false);
  const [editableContent, setEditableContent] = useState('');
  const [isSavingContent, setIsSavingContent] = useState(false);

  // Review & Approval action state
  const [reviewComments, setReviewComments] = useState('');
  const [isActionLoading, setIsActionLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Revision modal state
  const [isRevisionModalOpen, setIsRevisionModalOpen] = useState(false);
  const [revisionSummary, setRevisionSummary] = useState('');

  // Framework Mapping state
  const [frameworks, setFrameworks] = useState<any[]>([]);
  const [selectedFrameworkId, setSelectedFrameworkId] = useState<string>('');
  const [availableRequirements, setAvailableRequirements] = useState<any[]>([]);
  const [selectedRequirementId, setSelectedRequirementId] = useState<string>('');
  const [mappingNotes, setMappingNotes] = useState('');
  const [isSuggestingMappings, setIsSuggestingMappings] = useState(false);
  const [suggestedMappings, setSuggestedMappings] = useState<any[]>([]);

  // Version compare state
  const [compareVersionA, setCompareVersionA] = useState<string | null>(null);
  const [compareVersionB, setCompareVersionB] = useState<string | null>(null);
  const [versionDiffSummary, setVersionDiffSummary] = useState<string | null>(null);
  const [isSummarizingDiff, setIsSummarizingDiff] = useState(false);

  const loadPolicyDetails = async () => {
    if (!policyId) return;
    try {
      setIsLoading(true);
      const data = await api.getPolicy(policyId);
      setPolicy(data);
      setEditableContent(data.reviewed_content || data.generated_content || '');
    } catch (err) {
      console.error('Failed to load policy details:', err);
    } finally {
      setIsLoading(false);
    }
  };

  const loadFrameworks = async () => {
    try {
      const res = await api.getFrameworks();
      setFrameworks(res.frameworks || []);
      if (res.frameworks && res.frameworks.length > 0) {
        setSelectedFrameworkId(res.frameworks[0].id);
      }
    } catch (err) {
      console.error('Failed to load frameworks:', err);
    }
  };

  useEffect(() => {
    if (isOpen && policyId) {
      loadPolicyDetails();
      loadFrameworks();
    } else {
      setPolicy(null);
      setIsEditingContent(false);
      setReviewComments('');
      setActionError(null);
    }
  }, [isOpen, policyId]);

  useEffect(() => {
    if (selectedFrameworkId) {
      setSelectedRequirementId('');
      api.getFramework(selectedFrameworkId)
        .then(res => setAvailableRequirements(res.requirements || []))
        .catch(err => console.error('Failed to load framework requirements:', err));
    }
  }, [selectedFrameworkId]);

  if (!policy && isLoading) {
    return (
      <Modal isOpen={isOpen} onClose={onClose} title="Loading Policy Details...">
        <div className="py-12 text-center text-xs text-grc-400">Loading governance records...</div>
      </Modal>
    );
  }

  if (!policy) return null;

  const isPublished = policy.status === 'approved';
  const canEdit = !isPublished;

  // Actions: Review Workflow
  const handleSubmitForReview = async () => {
    try {
      setIsActionLoading(true);
      await api.submitPolicyForReview(policy.id);
      await loadPolicyDetails();
      onPolicyUpdated();
    } catch (err: any) {
      setActionError(err.message || 'Failed to submit policy for review');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleRequestChanges = async () => {
    if (!reviewComments.trim()) {
      setActionError('Please provide review comments detailing required changes.');
      return;
    }
    try {
      setIsActionLoading(true);
      await api.requestPolicyChanges(policy.id, reviewComments);
      setReviewComments('');
      await loadPolicyDetails();
      onPolicyUpdated();
    } catch (err: any) {
      setActionError(err.message || 'Failed to request changes');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleApprove = async () => {
    try {
      setIsActionLoading(true);
      await api.approvePolicy(policy.id, reviewComments || 'Policy formally approved');
      setReviewComments('');
      await loadPolicyDetails();
      onPolicyUpdated();
    } catch (err: any) {
      setActionError(err.message || 'Failed to approve policy');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleReject = async () => {
    if (!reviewComments.trim()) {
      setActionError('Please provide a reason for rejecting this policy.');
      return;
    }
    try {
      setIsActionLoading(true);
      await api.rejectPolicy(policy.id, reviewComments);
      setReviewComments('');
      await loadPolicyDetails();
      onPolicyUpdated();
    } catch (err: any) {
      setActionError(err.message || 'Failed to reject policy');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleStartRevision = async () => {
    try {
      setIsActionLoading(true);
      await api.startNewPolicyRevision(policy.id, revisionSummary);
      setIsRevisionModalOpen(false);
      setRevisionSummary('');
      await loadPolicyDetails();
      onPolicyUpdated();
    } catch (err: any) {
      setActionError(err.message || 'Failed to start revision');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleSaveContent = async () => {
    try {
      setIsSavingContent(true);
      await api.updatePolicy(policy.id, {
        reviewed_content: editableContent
      });
      setIsEditingContent(false);
      await loadPolicyDetails();
      onPolicyUpdated();
    } catch (err: any) {
      alert('Failed to save content: ' + err.message);
    } finally {
      setIsSavingContent(false);
    }
  };

  // Mappings Handlers
  const handleAddManualMapping = async () => {
    if (!selectedRequirementId) return;
    try {
      await api.addPolicyMapping(policy.id, selectedRequirementId, false, mappingNotes);
      setMappingNotes('');
      await loadPolicyDetails();
      onPolicyUpdated();
    } catch (err: any) {
      alert('Failed to add mapping: ' + err.message);
    }
  };

  const handleRequestAiMappingSuggestions = async () => {
    try {
      setIsSuggestingMappings(true);
      const res = await api.aiSuggestMappings(
        policy.title,
        policy.reviewed_content || policy.generated_content || ''
      );
      setSuggestedMappings(res.suggestions || []);
    } catch (err: any) {
      console.error('Failed to get AI mapping suggestions:', err);
    } finally {
      setIsSuggestingMappings(false);
    }
  };

  const handleAcceptAiSuggestion = async (sug: any) => {
    try {
      await api.addPolicyMapping(policy.id, sug.requirement_id, true, sug.reason);
      setSuggestedMappings(suggestedMappings.filter(s => s.requirement_id !== sug.requirement_id));
      await loadPolicyDetails();
      onPolicyUpdated();
    } catch (err: any) {
      alert('Failed to accept suggestion: ' + err.message);
    }
  };

  const handleUpdateMappingStatus = async (mappingId: string, status: 'approved' | 'rejected') => {
    try {
      await api.updatePolicyMapping(mappingId, status);
      await loadPolicyDetails();
      onPolicyUpdated();
    } catch (err: any) {
      alert('Failed to update mapping: ' + err.message);
    }
  };

  const handleDeleteMapping = async (mappingId: string) => {
    try {
      await api.deletePolicyMapping(mappingId);
      await loadPolicyDetails();
      onPolicyUpdated();
    } catch (err: any) {
      alert('Failed to delete mapping: ' + err.message);
    }
  };

  // AI Diff Summarizer
  const handleSummarizeDiff = async () => {
    const versionA = policy.versions?.find(v => v.id === compareVersionA);
    const versionB = policy.versions?.find(v => v.id === compareVersionB);
    if (!versionA || !versionB) return;

    try {
      setIsSummarizingDiff(true);
      const res = await api.aiSummarizeDiff(versionA.content, versionB.content);
      setVersionDiffSummary(res.summary);
    } catch (err: any) {
      console.error('Failed to summarize diff:', err);
    } finally {
      setIsSummarizingDiff(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Policy Detail: ${policy.document_number || 'POL-DRAFT'} — ${policy.title}`}
      subtitle={`Document Type: ${policy.policy_type.toUpperCase()} • Version: v${policy.version}`}
      maxWidth="6xl"
      footer={
        <div className="flex items-center justify-between w-full">
          <div className="flex items-center gap-2">
            {onDeletePolicy && (
              <button
                onClick={() => {
                  if (window.confirm(`Permanently delete policy "${policy.document_number} - ${policy.title}"? This will also clean up linked document tracking records.`)) {
                    onDeletePolicy(policy);
                    onClose();
                  }
                }}
                className="px-3.5 py-2 rounded-xl bg-rose-950/40 hover:bg-rose-900/40 text-rose-300 border border-rose-800/60 text-xs font-semibold flex items-center gap-1.5 transition-all"
              >
                <Trash2 className="w-3.5 h-3.5" /> Delete Policy
              </button>
            )}
            {isPublished && (
              <button
                onClick={() => setIsRevisionModalOpen(true)}
                className="px-3.5 py-2 rounded-xl bg-amber-950/40 hover:bg-amber-900/40 text-amber-300 border border-amber-800/60 text-xs font-semibold flex items-center gap-1.5 transition-all"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Start New Revision
              </button>
            )}
          </div>
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-grc-800 hover:bg-grc-700 text-grc-200 text-xs font-semibold"
          >
            Close Detail View
          </button>
        </div>
      }
    >
      <div className="space-y-5 text-xs">
        {actionError && (
          <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-800 text-rose-300 flex items-center justify-between">
            <span className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              {actionError}
            </span>
            <button onClick={() => setActionError(null)} className="text-rose-400 hover:text-white">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Compact Summary Panel at Top */}
        <div className="p-4 rounded-2xl bg-grc-950 border border-grc-800 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-grc-800/80 pb-3">
            <div>
              <span className="font-mono text-xs font-bold text-brand-400 mr-2">
                {policy.document_number || 'POL-DRAFT'}
              </span>
              <span className="font-bold text-base text-white">{policy.title}</span>
            </div>
            <div className="flex items-center gap-2">
              <StatusBadge status={policy.status} size="sm" />
              <span className="font-mono px-2 py-0.5 rounded bg-grc-800 text-grc-300 font-bold text-xs">
                v{policy.version}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3 pt-1 text-[11px]">
            <div>
              <span className="text-grc-400 block mb-0.5">Accountable Owner</span>
              <span className="font-semibold text-white flex items-center gap-1">
                <User className="w-3 h-3 text-brand-400" />
                {policy.author_name || 'GRC Lead'}
              </span>
            </div>
            <div>
              <span className="text-grc-400 block mb-0.5">Assigned Reviewer</span>
              <span className="font-semibold text-grc-200">
                {policy.reviewer_name || 'Sarah Jenkins'}
              </span>
            </div>
            <div>
              <span className="text-grc-400 block mb-0.5">Assigned Approver</span>
              <span className="font-semibold text-grc-200">
                {policy.approver_name || 'Alex Chen'}
              </span>
            </div>
            <div>
              <span className="text-grc-400 block mb-0.5">Effective Date</span>
              <span className="font-semibold text-white">
                {policy.effective_date ? new Date(policy.effective_date).toLocaleDateString() : 'Immediate'}
              </span>
            </div>
            <div>
              <span className="text-grc-400 block mb-0.5">Next Review Date</span>
              <span className="font-semibold text-amber-400 flex items-center gap-1">
                <Calendar className="w-3 h-3" />
                {policy.next_review_date ? new Date(policy.next_review_date).toLocaleDateString() : 'In 1 Year'}
              </span>
            </div>
            <div>
              <span className="text-grc-400 block mb-0.5">Frequency</span>
              <span className="font-semibold text-grc-200 capitalize">
                {policy.review_frequency?.replace('_', ' ') || 'Annual'}
              </span>
            </div>
          </div>
        </div>

        {/* Sub-Tabs Header */}
        <div className="flex items-center gap-2 border-b border-grc-800 pb-2">
          <button
            onClick={() => setActiveTab('content')}
            className={`px-3 py-1.5 rounded-xl font-semibold transition-all flex items-center gap-1.5 ${
              activeTab === 'content'
                ? 'bg-brand-600 text-white shadow-sm shadow-brand-600/25'
                : 'text-grc-400 hover:text-white hover:bg-grc-900'
            }`}
          >
            <FileText className="w-3.5 h-3.5" /> 5.1 Content
          </button>
          <button
            onClick={() => setActiveTab('review')}
            className={`px-3 py-1.5 rounded-xl font-semibold transition-all flex items-center gap-1.5 ${
              activeTab === 'review'
                ? 'bg-brand-600 text-white shadow-sm shadow-brand-600/25'
                : 'text-grc-400 hover:text-white hover:bg-grc-900'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" /> 5.2 Review & Approval
          </button>
          <button
            onClick={() => setActiveTab('mapping')}
            className={`px-3 py-1.5 rounded-xl font-semibold transition-all flex items-center gap-1.5 ${
              activeTab === 'mapping'
                ? 'bg-brand-600 text-white shadow-sm shadow-brand-600/25'
                : 'text-grc-400 hover:text-white hover:bg-grc-900'
            }`}
          >
            <Layers className="w-3.5 h-3.5" /> 5.3 Framework / Control Mapping ({policy.mappings?.length || 0})
          </button>
          <button
            onClick={() => setActiveTab('versions')}
            className={`px-3 py-1.5 rounded-xl font-semibold transition-all flex items-center gap-1.5 ${
              activeTab === 'versions'
                ? 'bg-brand-600 text-white shadow-sm shadow-brand-600/25'
                : 'text-grc-400 hover:text-white hover:bg-grc-900'
            }`}
          >
            <History className="w-3.5 h-3.5" /> 5.4 Version History ({policy.versions?.length || 1})
          </button>
          <button
            onClick={() => setActiveTab('activity')}
            className={`px-3 py-1.5 rounded-xl font-semibold transition-all flex items-center gap-1.5 ${
              activeTab === 'activity'
                ? 'bg-brand-600 text-white shadow-sm shadow-brand-600/25'
                : 'text-grc-400 hover:text-white hover:bg-grc-900'
            }`}
          >
            <GitCommit className="w-3.5 h-3.5" /> 5.5 Activity Log ({policy.activities?.length || 0})
          </button>
        </div>

        {/* ========================================================================= */}
        {/* Tab 5.1: Content Tab */}
        {/* ========================================================================= */}
        {activeTab === 'content' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="font-bold text-white">Policy Documentation Content</span>
                {isPublished ? (
                  <span className="px-2 py-0.5 rounded bg-emerald-950/60 border border-emerald-800/60 text-emerald-300 font-semibold text-[10px]">
                    Formally Published (Read-Only)
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded bg-amber-950/60 border border-amber-800/60 text-amber-300 font-semibold text-[10px]">
                    Draft / Review Mode (Editable)
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {policy.file_path && (
                  <button
                    onClick={() => setIsPreviewOpen(true)}
                    className="px-3 py-1.5 rounded-xl bg-brand-600 hover:bg-brand-500 text-white font-semibold text-xs flex items-center gap-1.5 transition-all"
                  >
                    <FileText className="w-3.5 h-3.5" /> Read / Preview
                  </button>
                )}
                {policy.file_path && (
                  <button
                    onClick={() => downloadAuthenticatedFile(`/api/governance/policy-drafts/${policy.id}/download`, policy.file_name || 'policy-document').catch((err: Error) => alert(err.message))}
                    className="px-3 py-1.5 rounded-xl bg-indigo-950/60 border border-indigo-800/60 hover:bg-indigo-900/60 text-indigo-300 font-semibold text-xs flex items-center gap-1.5 transition-all"
                  >
                    <Download className="w-3.5 h-3.5" /> Download Attached Document ({policy.file_name || 'File'})
                  </button>
                )}

                {canEdit && !isEditingContent && (
                  <button
                    onClick={() => setIsEditingContent(true)}
                    className="px-3 py-1.5 rounded-xl bg-brand-600 hover:bg-brand-500 text-white font-semibold text-xs flex items-center gap-1.5 transition-all shadow-sm"
                  >
                    <Edit3 className="w-3.5 h-3.5" /> Edit Content
                  </button>
                )}

                {canEdit && isEditingContent && (
                  <>
                    <button
                      onClick={() => setIsEditingContent(false)}
                      className="px-3 py-1.5 rounded-xl bg-grc-800 hover:bg-grc-700 text-grc-300 font-semibold text-xs"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handleSaveContent}
                      disabled={isSavingContent}
                      className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-1.5 transition-all shadow-sm"
                    >
                      <Save className="w-3.5 h-3.5" /> Save Changes
                    </button>
                  </>
                )}
              </div>
            </div>

            {isEditingContent ? (
              <div className="space-y-2">
                <textarea
                  rows={18}
                  value={editableContent}
                  onChange={(e) => setEditableContent(e.target.value)}
                  className="w-full p-4 bg-grc-950 border border-brand-500/80 rounded-2xl text-grc-100 font-mono text-xs leading-relaxed outline-none shadow-inner"
                />
              </div>
            ) : (
              <div className="p-6 rounded-2xl bg-grc-950 border border-grc-800/80 min-h-[300px] overflow-auto">
                <div className="prose prose-invert max-w-none text-xs text-grc-200 leading-relaxed font-sans whitespace-pre-wrap">
                  {policy.reviewed_content || policy.generated_content || 'No text content provided.'}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ========================================================================= */}
        {/* Tab 5.2: Review & Approval Tab */}
        {/* ========================================================================= */}
        {activeTab === 'review' && (
          <div className="space-y-6">
            {/* Visual Workflow Stage Stepper */}
            <div className="p-4 rounded-2xl bg-grc-950 border border-grc-800 space-y-2">
              <h4 className="font-bold text-grc-300 uppercase text-[11px] tracking-wider">
                Current Governance Workflow Stage
              </h4>
              <div className="flex items-center justify-between pt-2">
                {[
                  { stage: 'draft', label: '1. Draft' },
                  { stage: 'under_review', label: '2. Under Review' },
                  { stage: 'pending_approval', label: '3. Pending Approval' },
                  { stage: 'approved', label: '4. Approved & Published' }
                ].map((s, idx, arr) => {
                  const stages = ['draft', 'under_review', 'pending_approval', 'approved'];
                  const currentIdx = stages.indexOf(policy.status);
                  const isCurrent = policy.status === s.stage;
                  const isPassed = currentIdx >= idx;

                  return (
                    <React.Fragment key={s.stage}>
                      <div className="flex flex-col items-center gap-1.5 text-center">
                        <div
                          className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs transition-all ${
                            isPassed
                              ? 'bg-brand-500 text-white shadow-md shadow-brand-500/25'
                              : 'bg-grc-800 text-grc-500 border border-grc-700'
                          }`}
                        >
                          {isPassed ? <Check className="w-4 h-4" /> : idx + 1}
                        </div>
                        <span className={`text-[11px] font-semibold ${isCurrent ? 'text-brand-400' : isPassed ? 'text-white' : 'text-grc-500'}`}>
                          {s.label}
                        </span>
                      </div>
                      {idx < arr.length - 1 && (
                        <div className={`flex-1 h-0.5 mx-2 rounded ${currentIdx > idx ? 'bg-brand-500' : 'bg-grc-800'}`} />
                      )}
                    </React.Fragment>
                  );
                })}
              </div>
            </div>

            {/* Reviewer & Approver Decision Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl bg-grc-900/60 border border-grc-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-white text-xs">Reviewer Evaluation</span>
                  <span className="text-grc-400 font-mono text-[10px]">{policy.reviewer_name || 'Assigned Reviewer'}</span>
                </div>
                <div className="p-3 rounded-lg bg-grc-950 border border-grc-800/80 space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-grc-400">Review Decision:</span>
                    <span className="font-semibold text-white capitalize">{policy.reviewer_decision || 'Pending Review'}</span>
                  </div>
                  {policy.reviewer_comments && (
                    <p className="text-grc-300 italic text-[11px] pt-1 border-t border-grc-800">
                      "{policy.reviewer_comments}"
                    </p>
                  )}
                </div>
              </div>

              <div className="p-4 rounded-xl bg-grc-900/60 border border-grc-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-white text-xs">Approver Authorization</span>
                  <span className="text-grc-400 font-mono text-[10px]">{policy.approver_name || 'Alex Chen (CISO)'}</span>
                </div>
                <div className="p-3 rounded-lg bg-grc-950 border border-grc-800/80 space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-grc-400">Approver Decision:</span>
                    <span className="font-semibold text-white capitalize">{policy.approver_decision || (isPublished ? 'Approved' : 'Pending Approval')}</span>
                  </div>
                  {policy.approver_comments && (
                    <p className="text-grc-300 italic text-[11px] pt-1 border-t border-grc-800">
                      "{policy.approver_comments}"
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* Workflow Action Panel */}
            <div className="p-4 rounded-2xl bg-grc-950 border border-grc-800 space-y-3">
              <h4 className="font-bold text-white uppercase text-[11px] tracking-wider">
                Workflow Actions & Decisions
              </h4>

              <div className="space-y-2">
                <label className="block text-grc-400">Review / Approval Comments & Notes</label>
                <textarea
                  rows={2}
                  value={reviewComments}
                  onChange={(e) => setReviewComments(e.target.value)}
                  placeholder="Enter comments, remediation recommendations, or approval rationale..."
                  className="w-full p-2.5 bg-grc-900 border border-grc-700 rounded-xl text-white outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {policy.status === 'draft' && (
                  <button
                    onClick={handleSubmitForReview}
                    disabled={isActionLoading}
                    className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white font-bold flex items-center gap-1.5 shadow-md shadow-brand-600/25 transition-all"
                  >
                    <Send className="w-3.5 h-3.5" /> Submit for Review
                  </button>
                )}

                {policy.status === 'under_review' && (
                  <>
                    <button
                      onClick={handleRequestChanges}
                      disabled={isActionLoading}
                      className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold flex items-center gap-1.5 transition-all"
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> Request Changes
                    </button>
                    <button
                      onClick={handleApprove}
                      disabled={isActionLoading}
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center gap-1.5 shadow-md shadow-emerald-600/25 transition-all"
                    >
                      <Check className="w-3.5 h-3.5" /> Approve & Publish Policy
                    </button>
                    <button
                      onClick={handleReject}
                      disabled={isActionLoading}
                      className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold flex items-center gap-1.5 transition-all"
                    >
                      <X className="w-3.5 h-3.5" /> Reject Policy
                    </button>
                  </>
                )}

                {isPublished && (
                  <div className="text-emerald-400 font-semibold flex items-center gap-1.5 py-1">
                    <CheckCircle2 className="w-4 h-4" /> Policy is formally approved and registered in Document Tracking.
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* Tab 5.3: Framework / Control Mapping Tab */}
        {/* ========================================================================= */}
        {activeTab === 'mapping' && (
          <div className="space-y-5">
            {/* Header & Primary Workflow Action */}
            <div className="p-4 rounded-2xl bg-grc-950 border border-grc-800 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="font-bold text-white text-sm">Policy Control & Framework Mapping</h4>
                <p className="text-grc-400 text-xs">
                  Map policy mandates to stored framework requirements manually. AI/RAG suggestions are planned for a future phase.
                </p>
              </div>
              <button
                onClick={handleRequestAiMappingSuggestions}
                disabled
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-brand-600 to-indigo-600 hover:from-brand-500 hover:to-indigo-500 text-white font-bold text-xs flex items-center gap-2 shadow-lg shadow-brand-500/25 transition-all disabled:opacity-50"
              >
                <Sparkles className="w-4 h-4 text-amber-300" />
                {isSuggestingMappings ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    Analyzing Framework Controls...
                  </>
                ) : (
                    'Analyse & Suggest Mappings (Coming in AI/RAG phase)'
                )}
              </button>
            </div>

            {/* Structured RAG Suggestion Review Table (Human-in-the-Loop Required) */}
            {suggestedMappings.length > 0 && (
              <div className="p-4 rounded-2xl bg-indigo-950/40 border border-indigo-800/80 space-y-3 animate-in fade-in duration-200">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="font-bold text-indigo-200 flex items-center gap-2 text-sm">
                      <Wand2 className="w-4 h-4 text-amber-400" />
                      RAG-Assisted Mapping Suggestions ({suggestedMappings.length})
                    </span>
                    <p className="text-xs text-indigo-300/80 mt-0.5">
                      Human review required: verify semantic similarity and accept or reject each clause.
                    </p>
                  </div>
                  <button 
                    onClick={() => setSuggestedMappings([])} 
                    className="text-xs text-indigo-400 hover:text-white px-2 py-1 rounded bg-indigo-900/60 border border-indigo-700/60"
                  >
                    Clear Suggestions
                  </button>
                </div>

                <div className="rounded-xl border border-indigo-800/80 overflow-x-auto bg-grc-950/80">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-indigo-950/90 text-indigo-200 font-semibold uppercase text-[10px] border-b border-indigo-800">
                      <tr>
                        <th className="p-3">Target Framework</th>
                        <th className="p-3">Clause #</th>
                        <th className="p-3">Clause Title</th>
                        <th className="p-3">Match Confidence</th>
                        <th className="p-3">Rationale / Reason</th>
                        <th className="p-3">Status</th>
                        <th className="p-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-indigo-900/40">
                      {suggestedMappings.map((sug, i) => (
                        <tr key={i} className="hover:bg-indigo-900/20 transition-colors">
                          <td className="p-3 font-semibold text-white whitespace-nowrap">
                            {sug.framework_name || 'Cybersecurity Standard'}
                          </td>
                          <td className="p-3 font-mono font-bold text-brand-400 whitespace-nowrap">
                            {sug.clause_number}
                          </td>
                          <td className="p-3 font-medium text-grc-200 max-w-xs">
                            {sug.title}
                          </td>
                          <td className="p-3 whitespace-nowrap">
                            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold font-mono bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                              {sug.confidence ? `${sug.confidence}%` : '85%'}
                            </span>
                          </td>
                          <td className="p-3 text-grc-300 text-xs leading-relaxed max-w-sm">
                            {sug.reason}
                          </td>
                          <td className="p-3 whitespace-nowrap">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase font-mono bg-amber-500/20 text-amber-300 border border-amber-500/30">
                              {sug.status || 'Suggested'}
                            </span>
                          </td>
                          <td className="p-3 text-right whitespace-nowrap">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                onClick={() => handleAcceptAiSuggestion(sug)}
                                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-1 shadow-sm transition-all"
                              >
                                <Check className="w-3.5 h-3.5" /> Accept
                              </button>
                              <button
                                onClick={() => setSuggestedMappings(suggestedMappings.filter((_, idx) => idx !== i))}
                                className="px-2.5 py-1.5 rounded-lg bg-grc-800 hover:bg-rose-950 text-grc-300 hover:text-rose-300 border border-grc-700 text-xs font-semibold transition-all"
                              >
                                Reject
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Secondary / Fallback Action: Manual Mapping Linker */}
            <div className="p-4 rounded-2xl bg-grc-950 border border-grc-800 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-bold text-grc-300 uppercase text-[11px] tracking-wider flex items-center gap-1.5">
                  <Plus className="w-3.5 h-3.5 text-brand-400" /> Add Manual Mapping (Secondary / Fallback)
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
                <div>
                  <label className="block text-grc-400 uppercase text-[10px] font-bold mb-1">Target Framework</label>
                  <select
                    value={selectedFrameworkId}
                    onChange={(e) => setSelectedFrameworkId(e.target.value)}
                    className="w-full p-2 bg-grc-900 border border-grc-700 rounded-xl text-white text-xs"
                  >
                    {frameworks.map(f => (
                      <option key={f.id} value={f.id}>{f.code} - {f.name}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-grc-400 uppercase text-[10px] font-bold mb-1">Clause / Requirement</label>
                  <select
                    value={selectedRequirementId}
                    onChange={(e) => setSelectedRequirementId(e.target.value)}
                    className="w-full p-2 bg-grc-900 border border-grc-700 rounded-xl text-white text-xs"
                  >
                    <option value="">Select Clause / Control...</option>
                    {availableRequirements.map(r => (
                      <option key={r.id} value={r.id}>{r.clause_number} - {r.title.substring(0, 40)}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-grc-400 uppercase text-[10px] font-bold mb-1">Mapping Notes</label>
                  <input
                    type="text"
                    value={mappingNotes}
                    onChange={(e) => setMappingNotes(e.target.value)}
                    placeholder="e.g. Enforces cryptographic standards"
                    className="w-full p-2 bg-grc-900 border border-grc-700 rounded-xl text-white text-xs"
                  />
                </div>

                <button
                  onClick={handleAddManualMapping}
                  disabled={!selectedRequirementId}
                  className="py-2 px-3 bg-brand-600 hover:bg-brand-500 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-sm disabled:opacity-50 transition-all"
                >
                  <Plus className="w-3.5 h-3.5" /> Link Manual Mapping
                </button>
              </div>
            </div>

            {/* Mappings Table */}
            <div className="rounded-xl border border-grc-800 overflow-hidden">
              <table className="w-full text-left text-xs text-grc-300">
                <thead className="bg-grc-950 text-grc-400 uppercase text-[10px] font-bold">
                  <tr>
                    <th className="p-3">Clause #</th>
                    <th className="p-3">Framework</th>
                    <th className="p-3">Requirement Title</th>
                    <th className="p-3">Source</th>
                    <th className="p-3">Status</th>
                    <th className="p-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-grc-800 bg-grc-900/40">
                  {policy.mappings && policy.mappings.length > 0 ? (
                    policy.mappings.map(m => (
                      <tr key={m.id} className="hover:bg-grc-800/40 transition-colors">
                        <td className="p-3 font-mono font-bold text-brand-400">{m.clause_number}</td>
                        <td className="p-3 text-white">{m.framework_name || m.framework_code}</td>
                        <td className="p-3 text-grc-200">{m.requirement_title}</td>
                        <td className="p-3">
                          {m.is_ai_suggested ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-950 border border-indigo-800 text-indigo-300 text-[10px] font-semibold">
                              <Sparkles className="w-3 h-3" /> AI Suggested
                            </span>
                          ) : (
                            <span className="text-grc-400 text-[10px]">Manual</span>
                          )}
                        </td>
                        <td className="p-3">
                          <StatusBadge status={m.mapping_status} size="sm" />
                        </td>
                        <td className="p-3 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {m.mapping_status === 'suggested' && (
                              <button
                                onClick={() => handleUpdateMappingStatus(m.id, 'approved')}
                                className="p-1 rounded hover:bg-emerald-950/60 text-emerald-400"
                                title="Approve Mapping"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              onClick={() => handleDeleteMapping(m.id)}
                              className="p-1 rounded hover:bg-rose-950/60 text-rose-400"
                              title="Delete Mapping"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-grc-400">
                        No framework mappings configured yet. Link requirements manually or use AI Mapping Suggestions above.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* Tab 5.4: Version History Tab */}
        {/* ========================================================================= */}
        {activeTab === 'versions' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="font-bold text-white text-xs">Version History & Revisions</h4>
                <p className="text-grc-400 text-[11px]">Compare historical versions and inspect governance changes.</p>
              </div>

              {compareVersionA && compareVersionB && compareVersionA !== compareVersionB && (
                <button
                  onClick={handleSummarizeDiff}
                  disabled={isSummarizingDiff}
                  className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-brand-600 to-indigo-600 hover:from-brand-500 hover:to-indigo-500 text-white font-bold text-xs flex items-center gap-1.5 shadow-md shadow-brand-500/25 transition-all"
                >
                  <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                  {isSummarizingDiff ? 'Analyzing Differences...' : 'AI Summarize Changes'}
                </button>
              )}
            </div>

            {/* AI Version Diff Summary */}
            {versionDiffSummary && (
              <div className="p-4 rounded-2xl bg-grc-950 border border-brand-600/60 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-brand-300 flex items-center gap-1.5 text-xs">
                    <Wand2 className="w-4 h-4 text-amber-400" /> AI Version Change Analysis
                  </span>
                  <button onClick={() => setVersionDiffSummary(null)} className="text-grc-400 hover:text-white">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="text-xs text-grc-200 leading-relaxed whitespace-pre-wrap font-sans">
                  {versionDiffSummary}
                </div>
              </div>
            )}

            {/* Versions Table */}
            <div className="rounded-xl border border-grc-800 overflow-hidden">
              <table className="w-full text-left text-xs text-grc-300">
                <thead className="bg-grc-950 text-grc-400 uppercase text-[10px] font-bold">
                  <tr>
                    <th className="p-3">Compare</th>
                    <th className="p-3">Version</th>
                    <th className="p-3">Release Date</th>
                    <th className="p-3">Author</th>
                    <th className="p-3">Change Summary</th>
                    <th className="p-3">Status</th>
                    <th className="p-3">Approver</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-grc-800 bg-grc-900/40">
                  {policy.versions && policy.versions.length > 0 ? (
                    policy.versions.map(v => (
                      <tr key={v.id} className="hover:bg-grc-800/40 transition-colors">
                        <td className="p-3">
                          <input
                            type="checkbox"
                            checked={compareVersionA === v.id || compareVersionB === v.id}
                            onChange={(e) => {
                              if (e.target.checked) {
                                if (!compareVersionA) setCompareVersionA(v.id);
                                else if (!compareVersionB) setCompareVersionB(v.id);
                                else {
                                  setCompareVersionA(compareVersionB);
                                  setCompareVersionB(v.id);
                                }
                              } else {
                                if (compareVersionA === v.id) setCompareVersionA(null);
                                if (compareVersionB === v.id) setCompareVersionB(null);
                              }
                            }}
                            className="rounded border-grc-700 text-brand-600 focus:ring-0 cursor-pointer"
                          />
                        </td>
                        <td className="p-3 font-mono font-bold text-white">v{v.version}</td>
                        <td className="p-3">{new Date(v.created_at).toLocaleDateString()}</td>
                        <td className="p-3 text-grc-200">{v.author_name}</td>
                        <td className="p-3 text-grc-300">{v.change_summary || 'Standard revision'}</td>
                        <td className="p-3">
                          <StatusBadge status={v.status} size="sm" />
                        </td>
                        <td className="p-3 text-grc-300">{v.approver_name || '—'}</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={7} className="p-4 text-center text-grc-400">
                        Initial version v{policy.version} active.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* Tab 5.5: Activity / History Tab */}
        {/* ========================================================================= */}
        {activeTab === 'activity' && (
          <div className="space-y-4">
            <h4 className="font-bold text-white text-xs">Chronological Activity & Governance Ledger</h4>
            <div className="p-4 rounded-2xl bg-grc-950 border border-grc-800 space-y-3">
              {policy.activities && policy.activities.length > 0 ? (
                policy.activities.map((act, i) => (
                  <div key={act.id || i} className="flex items-start gap-3 p-2.5 rounded-xl bg-grc-900/60 border border-grc-800/80">
                    <div className="w-7 h-7 rounded-full bg-brand-950 border border-brand-800 flex items-center justify-center font-bold text-brand-400 text-xs shrink-0 mt-0.5">
                      {act.user_name?.slice(0, 2).toUpperCase() || 'SYS'}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-white text-xs">{act.action?.replace(/_/g, ' ')}</span>
                        <span className="text-[10px] text-grc-400 font-mono">
                          {new Date(act.created_at).toLocaleString()}
                        </span>
                      </div>
                      <p className="text-grc-300 text-[11px] mt-0.5">{act.details}</p>
                      <span className="text-[10px] text-grc-500 block mt-1">Performed by {act.user_name}</span>
                    </div>
                  </div>
                ))
              ) : (
                <div className="py-8 text-center text-grc-400 text-xs">No activity records logged yet.</div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Start New Revision Sub-Modal */}
      {isRevisionModalOpen && (
        <Modal
          isOpen={isRevisionModalOpen}
          onClose={() => setIsRevisionModalOpen(false)}
          title="Start New Policy Revision"
          subtitle="Locks current version into history and creates next editable revision draft"
          maxWidth="md"
          footer={
            <div className="flex items-center justify-end gap-2 w-full">
              <button
                onClick={() => setIsRevisionModalOpen(false)}
                className="px-3 py-1.5 rounded-xl bg-grc-800 hover:bg-grc-700 text-grc-300 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                onClick={handleStartRevision}
                disabled={isActionLoading}
                className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white font-bold text-xs flex items-center gap-1.5 shadow-md shadow-brand-600/25 transition-all"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Start Revision
              </button>
            </div>
          }
        >
          <div className="space-y-3 text-xs">
            <div>
              <label className="block text-grc-300 font-semibold mb-1 uppercase text-[10px]">
                Revision Change Summary *
              </label>
              <textarea
                rows={3}
                value={revisionSummary}
                onChange={(e) => setRevisionSummary(e.target.value)}
                placeholder="Detail changes, updated statutory requirements, or revised technical controls..."
                className="w-full p-2.5 bg-grc-950 border border-grc-700 rounded-xl text-white outline-none"
              />
            </div>
            <p className="text-grc-400 text-[11px]">
              This will snapshot version v{policy.version} into immutable version history and unlock version v{parseFloat(policy.version) + 0.1 || '2.0'} for drafting.
            </p>
          </div>
        </Modal>
      )}

        <FilePreviewModal
          isOpen={isPreviewOpen}
          onClose={() => setIsPreviewOpen(false)}
          title={policy.title}
          documentNumber={policy.document_number}
          fileName={policy.file_name}
          contentText={!policy.file_path ? (policy.reviewed_content || policy.generated_content) : undefined}
          previewApiUrl={policy.file_path ? `/api/governance/policy-drafts/${policy.id}/preview` : undefined}
          downloadUrl={policy.file_path ? `/api/governance/policy-drafts/${policy.id}/download` : undefined}
        />
    </Modal>
  );
};
