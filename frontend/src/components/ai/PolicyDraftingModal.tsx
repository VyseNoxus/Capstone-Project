import React, { useState } from 'react';
import { Modal } from '../common/Modal';
import { Sparkles, Check, AlertCircle, FileCheck, RefreshCw } from 'lucide-react';
import { api } from '../../services/api';

interface PolicyDraftingModalProps {
  isOpen: boolean;
  onClose: () => void;
  onDraftCreated: () => void;
}

export const PolicyDraftingModal: React.FC<PolicyDraftingModalProps> = ({
  isOpen,
  onClose,
  onDraftCreated
}) => {
  const [title, setTitle] = useState('');
  const [policyType, setPolicyType] = useState('policy');
  const [category, setCategory] = useState('Cloud & Infrastructure Security');
  const [targetAudience, setTargetAudience] = useState('All corporate employees, IT administrators, and cloud engineers');
  const [contextPrompt, setContextPrompt] = useState('Mandatory encryption in transit (TLS 1.3) and rest (AES-256), multi-region backup replication, and quarterly access certification.');
  const [documentNumber, setDocumentNumber] = useState('POL-CYBER-005');
  
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedContent, setGeneratedContent] = useState<string | null>(null);
  const [isPublishing, setIsPublishing] = useState(false);

  const handleGenerate = async () => {
    try {
      setIsGenerating(true);
      const res = await api.aiDraftPolicy({
        title: title || `Enterprise ${category} ${policyType.toUpperCase()}`,
        policy_type: policyType,
        category,
        target_audience: targetAudience,
        context_prompt: contextPrompt
      });
      setGeneratedContent(res.generated_content);
      if (!title) {
        setTitle(res.title);
      }
    } catch (err) {
      console.error('Failed to generate policy draft:', err);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSaveDraftOnly = async () => {
    if (!generatedContent) return;
    try {
      setIsPublishing(true);
      await api.createPolicyDraft({
        title: title || `Enterprise ${category} ${policyType}`,
        policy_type: policyType,
        category,
        context_prompt: contextPrompt,
        generated_content: generatedContent,
        reviewed_content: generatedContent,
        version: '0.1',
        status: 'draft'
      });
      onDraftCreated();
      onClose();
    } catch (err) {
      console.error('Failed to save draft:', err);
    } finally {
      setIsPublishing(false);
    }
  };

  const handleApproveAndPublish = async () => {
    if (!generatedContent || !documentNumber) return;
    try {
      setIsPublishing(true);
      // 1. Create draft
      const draft = await api.createPolicyDraft({
        title: title || `Enterprise ${category} ${policyType}`,
        policy_type: policyType,
        category,
        context_prompt: contextPrompt,
        generated_content: generatedContent,
        reviewed_content: generatedContent,
        version: '1.0',
        status: 'under_review'
      });

      // 2. Publish to Document Tracking
      await api.publishPolicyDraft(draft.id, documentNumber);
      onDraftCreated();
      onClose();
    } catch (err) {
      console.error('Failed to approve and publish policy:', err);
    } finally {
      setIsPublishing(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="AI Policy Drafting Assistant"
      subtitle="Generate structured cybersecurity governance documents with mandatory human review"
      maxWidth="4xl"
      footer={
        <div className="flex items-center justify-between w-full">
          <span className="text-[11px] text-grc-400 flex items-center gap-1">
            <AlertCircle className="w-3.5 h-3.5 text-amber-400" />
            Human review & approval required before formal publication
          </span>

          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-grc-800 hover:bg-grc-700 text-grc-300 text-xs font-semibold"
            >
              Cancel
            </button>
            {generatedContent && (
              <>
                <button
                  onClick={handleSaveDraftOnly}
                  disabled={isPublishing}
                  className="px-4 py-2 rounded-xl bg-grc-700 hover:bg-grc-600 text-white text-xs font-semibold"
                >
                  Save as Draft
                </button>
                <button
                  onClick={handleApproveAndPublish}
                  disabled={isPublishing || !documentNumber}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-md shadow-emerald-600/20"
                >
                  <FileCheck className="w-4 h-4" /> Approve & Publish to Documents
                </button>
              </>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-5 text-sm">
        {/* Drafting Form Parameters */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-semibold text-grc-300 uppercase tracking-wider mb-1">
              Document Type
            </label>
            <select
              value={policyType}
              onChange={(e) => setPolicyType(e.target.value)}
              className="w-full px-3 py-2 bg-grc-800 border border-grc-700 rounded-xl text-white text-xs focus:border-brand-500 focus:outline-none"
            >
              <option value="policy">Policy (Mandatory Principle)</option>
              <option value="standard">Standard (Baseline Specification)</option>
              <option value="procedure">Procedure (Operational Steps)</option>
              <option value="playbook">Playbook (Incident Workflow)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-grc-300 uppercase tracking-wider mb-1">
              Security Category / Domain
            </label>
            <input
              type="text"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="e.g. AI Governance, Zero Trust, IAM"
              className="w-full px-3 py-2 bg-grc-800 border border-grc-700 rounded-xl text-white text-xs focus:border-brand-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-grc-300 uppercase tracking-wider mb-1">
              Document Number
            </label>
            <input
              type="text"
              value={documentNumber}
              onChange={(e) => setDocumentNumber(e.target.value)}
              placeholder="e.g. POL-CYBER-005"
              className="w-full px-3 py-2 bg-grc-800 border border-grc-700 rounded-xl text-white text-xs focus:border-brand-500 focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-grc-300 uppercase tracking-wider mb-1">
            Policy Title
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Generative AI & Large Language Model Security Policy"
            className="w-full px-3 py-2 bg-grc-800 border border-grc-700 rounded-xl text-white text-xs focus:border-brand-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-grc-300 uppercase tracking-wider mb-1">
            Specific Organizational Context & Mandatory Controls
          </label>
          <textarea
            rows={2}
            value={contextPrompt}
            onChange={(e) => setContextPrompt(e.target.value)}
            placeholder="Outline specific systems, regulations, or constraints to include..."
            className="w-full px-3 py-2 bg-grc-800 border border-grc-700 rounded-xl text-white text-xs focus:border-brand-500 focus:outline-none"
          />
        </div>

        <div className="flex justify-end">
          <button
            onClick={handleGenerate}
            disabled={isGenerating}
            className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-brand-600 to-indigo-600 hover:from-brand-500 hover:to-indigo-500 text-white text-xs font-bold flex items-center gap-2 shadow-lg shadow-brand-500/25 transition-all disabled:opacity-50"
          >
            {isGenerating ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" /> Generating Policy Draft...
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4 text-amber-300" /> Generate Policy Draft with AI
              </>
            )}
          </button>
        </div>

        {/* Generated Policy Content & Human Editor */}
        {generatedContent && (
          <div className="space-y-2 pt-2 border-t border-grc-700/80">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-grc-200 uppercase tracking-wider flex items-center gap-1.5">
                <FileCheck className="w-4 h-4 text-emerald-400" />
                Human Review & Editorial Workspace (Markdown)
              </label>
              <span className="text-[11px] text-grc-400">Directly editable before saving</span>
            </div>
            <textarea
              rows={12}
              value={generatedContent}
              onChange={(e) => setGeneratedContent(e.target.value)}
              className="w-full p-4 bg-grc-950 border border-grc-700 rounded-xl text-xs font-mono text-grc-200 leading-relaxed focus:border-brand-500 focus:outline-none"
            />
          </div>
        )}
      </div>
    </Modal>
  );
};
