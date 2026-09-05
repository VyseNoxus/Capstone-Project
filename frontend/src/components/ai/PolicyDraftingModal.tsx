import React, { useState } from 'react';
import { Modal } from '../common/Modal';
import { Sparkles, Check, AlertCircle, RefreshCw, Send, Wand2, BookOpen, FileText } from 'lucide-react';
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
  const [documentType, setDocumentType] = useState('policy');
  const [documentNumber, setDocumentNumber] = useState('POL-CYBER-005');
  const [title, setTitle] = useState('');
  const [owner, setOwner] = useState('Cybersecurity Governance Lead');
  const [relevantFramework, setRelevantFramework] = useState('ISO/IEC 27001:2022 / CCoP 2.0');
  const [orgContext, setOrgContext] = useState('Enterprise hybrid cloud environment, processing financial & PII customer transactions across AWS and on-premise data centers.');
  const [mandatoryRequirements, setMandatoryRequirements] = useState('Mandatory TLS 1.3 in transit, AES-256 at rest, strict zero-trust MFA, 12-month immutable SIEM logging, and semi-annual access certifications.');

  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedContent, setGeneratedContent] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [activeAiTool, setActiveAiTool] = useState<string | null>(null);
  const [aiInstruction, setAiInstruction] = useState('');
  const [aiSuggestions, setAiSuggestions] = useState<{ heading: string; suggestion: string }[]>([]);

  const handleGenerate = async () => {
    try {
      setIsGenerating(true);
      const res = await api.aiDraftPolicy({
        title: title || `Enterprise Information Security ${documentType.toUpperCase()}`,
        policy_type: documentType,
        category: 'Information Security & Cloud Infrastructure',
        target_audience: 'All corporate personnel, engineers, and third-party vendors',
        context_prompt: `Frameworks: ${relevantFramework}. Context: ${orgContext}. Mandatory Controls: ${mandatoryRequirements}.`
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

  const handleRewrite = async (mode: 'clearer' | 'formal' | 'custom') => {
    if (!generatedContent) return;
    try {
      setActiveAiTool('rewrite');
      const instruction = mode === 'clearer' 
        ? 'Suggest clearer policy wording, simplify complex sentences, and remove passive voice.'
        : mode === 'formal'
        ? 'Make text more authoritative, compliant, and legally structured.'
        : aiInstruction;

      const res = await api.aiRewriteText(generatedContent, instruction);
      if (res.result) {
        setGeneratedContent(res.result);
      }
    } catch (err) {
      console.error('Failed to rewrite text:', err);
    } finally {
      setActiveAiTool(null);
    }
  };

  const handleSuggestMissing = async () => {
    if (!generatedContent) return;
    try {
      setActiveAiTool('missing');
      const res = await api.aiSuggestMissingSections(title || 'Policy', generatedContent);
      setAiSuggestions(res.suggestions || []);
    } catch (err) {
      console.error('Failed to suggest missing sections:', err);
    } finally {
      setActiveAiTool(null);
    }
  };

  const handleAddSection = (section: { heading: string; suggestion: string }) => {
    if (!generatedContent) return;
    const addition = `\n\n### ${section.heading}\n${section.suggestion}\n`;
    setGeneratedContent(generatedContent + addition);
    setAiSuggestions(aiSuggestions.filter(s => s.heading !== section.heading));
  };

  const handleSave = async (submitForReview: boolean) => {
    if (!generatedContent) return;
    try {
      setIsSaving(true);
      await api.createPolicyDraft({
        document_number: documentNumber.trim() || undefined,
        title: title || `Enterprise Information Security ${documentType.toUpperCase()}`,
        policy_type: documentType,
        category: 'Information Security & Governance',
        context_prompt: `Frameworks: ${relevantFramework}. Context: ${orgContext}. Requirements: ${mandatoryRequirements}`,
        generated_content: generatedContent,
        reviewed_content: generatedContent,
        author_name: owner,
        version: '1.0',
        status: submitForReview ? 'under_review' : 'draft',
        creation_mode: 'ai_assisted'
      });
      onDraftCreated();
      onClose();
    } catch (err) {
      console.error('Failed to save policy:', err);
      alert('Failed to save policy: ' + (err as Error).message);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Draft Policy with AI"
      subtitle="AI-assisted drafting with contextual compliance controls & human review workflow"
      maxWidth="4xl"
      footer={
        <div className="flex items-center justify-between w-full">
          <div className="flex items-center gap-2 text-xs text-grc-400">
            <AlertCircle className="w-4 h-4 text-amber-400" />
            <span>AI drafts require human review before publishing. Direct publication is restricted.</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              disabled={isSaving}
              className="px-4 py-2 rounded-xl bg-grc-800 hover:bg-grc-700 text-grc-300 text-xs font-semibold"
            >
              Cancel
            </button>
            {generatedContent && (
              <>
                <button
                  onClick={() => handleSave(false)}
                  disabled={isSaving}
                  className="px-4 py-2 rounded-xl bg-grc-700 hover:bg-grc-600 text-white text-xs font-semibold transition-all"
                >
                  Save as Draft
                </button>
                <button
                  onClick={() => handleSave(true)}
                  disabled={isSaving}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-brand-600 to-indigo-600 hover:from-brand-500 hover:to-indigo-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-lg shadow-brand-500/25 transition-all"
                >
                  <Send className="w-3.5 h-3.5" /> Submit for Review
                </button>
              </>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-5 text-xs">
        {!generatedContent ? (
          /* Step 1: Context & Metadata Inputs */
          <div className="space-y-4">
            <div className="p-3.5 rounded-xl bg-brand-950/40 border border-brand-800/60 text-brand-300 flex items-start gap-2.5">
              <Sparkles className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold text-white">AI Policy Drafting Assistant:</span> Provide your organizational context and controls. The AI engine will generate an initial structured draft into an editable workspace for your review.
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block font-semibold text-grc-300 uppercase mb-1">Document Type</label>
                <select
                  value={documentType}
                  onChange={(e) => setDocumentType(e.target.value)}
                  className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
                >
                  <option value="policy">Policy</option>
                  <option value="procedure">Procedure</option>
                  <option value="standard">Standard</option>
                  <option value="guideline">Guideline</option>
                  <option value="playbook">Playbook</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-grc-300 uppercase mb-1">Document Number</label>
                <input
                  type="text"
                  value={documentNumber}
                  onChange={(e) => setDocumentNumber(e.target.value)}
                  placeholder="e.g. POL-CYBER-005"
                  className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block font-semibold text-grc-300 uppercase mb-1">Policy Title</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Enterprise Cloud Security & Data Protection Policy"
                  className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-grc-300 uppercase mb-1">Accountable Owner</label>
                <input
                  type="text"
                  value={owner}
                  onChange={(e) => setOwner(e.target.value)}
                  placeholder="e.g. Head of Cybersecurity Governance"
                  className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Relevant Framework / Standards</label>
              <input
                type="text"
                value={relevantFramework}
                onChange={(e) => setRelevantFramework(e.target.value)}
                placeholder="e.g. ISO/IEC 27001:2022, NIST CSF 2.0, CCoP 2.0"
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>

            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Organizational Context</label>
              <textarea
                rows={2}
                value={orgContext}
                onChange={(e) => setOrgContext(e.target.value)}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white leading-relaxed"
              />
            </div>

            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Mandatory Requirements / Controls</label>
              <textarea
                rows={3}
                value={mandatoryRequirements}
                onChange={(e) => setMandatoryRequirements(e.target.value)}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white leading-relaxed"
              />
            </div>

            <div className="pt-2">
              <button
                onClick={handleGenerate}
                disabled={isGenerating}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-brand-600 to-indigo-600 hover:from-brand-500 hover:to-indigo-500 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg shadow-brand-500/25 transition-all disabled:opacity-50"
              >
                {isGenerating ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin text-amber-300" />
                    Generating Governance Policy Draft...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4 text-amber-300" />
                    Generate Policy Draft into Editable Workspace
                  </>
                )}
              </button>
            </div>
          </div>
        ) : (
          /* Step 2: Editable Policy Workspace with AI Functions */
          <div className="space-y-3">
            {/* AI Assistant Toolbar */}
            <div className="p-2.5 rounded-xl bg-grc-950 border border-grc-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-white flex items-center gap-1">
                  <Wand2 className="w-3.5 h-3.5 text-amber-400" /> AI Helper Tools:
                </span>
                <button
                  onClick={() => handleRewrite('clearer')}
                  disabled={!!activeAiTool}
                  className="px-2.5 py-1 rounded-lg bg-grc-800 hover:bg-grc-700 text-grc-200 text-[11px] font-medium transition-all"
                  title="Simplify wording and remove ambiguity"
                >
                  Suggest Clearer Wording
                </button>
                <button
                  onClick={() => handleRewrite('formal')}
                  disabled={!!activeAiTool}
                  className="px-2.5 py-1 rounded-lg bg-grc-800 hover:bg-grc-700 text-grc-200 text-[11px] font-medium transition-all"
                  title="Formal compliance language"
                >
                  Make More Authoritative
                </button>
                <button
                  onClick={handleSuggestMissing}
                  disabled={!!activeAiTool}
                  className="px-2.5 py-1 rounded-lg bg-indigo-950/60 border border-indigo-700/60 hover:bg-indigo-900/60 text-indigo-300 text-[11px] font-medium flex items-center gap-1 transition-all"
                >
                  <BookOpen className="w-3 h-3 text-amber-300" /> Suggest Missing Sections
                </button>
              </div>

              <button
                onClick={handleGenerate}
                disabled={isGenerating}
                className="px-2.5 py-1 rounded-lg bg-rose-950/40 border border-rose-800/40 hover:bg-rose-900/40 text-rose-300 text-[11px] font-medium flex items-center gap-1 transition-all"
              >
                <RefreshCw className="w-3 h-3" /> Regenerate Draft
              </button>
            </div>

            {/* AI Missing Section Suggestions */}
            {aiSuggestions.length > 0 && (
              <div className="p-3 rounded-xl bg-amber-950/30 border border-amber-800/60 space-y-2">
                <div className="font-semibold text-amber-300 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                  Suggested Missing Sections for ISO / CCoP Completeness:
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {aiSuggestions.map((s, i) => (
                    <div key={i} className="p-2.5 rounded-lg bg-grc-900/80 border border-grc-700 flex flex-col justify-between gap-1.5">
                      <div>
                        <div className="font-bold text-white">{s.heading}</div>
                        <p className="text-[11px] text-grc-300 line-clamp-2 mt-0.5">{s.suggestion}</p>
                      </div>
                      <button
                        onClick={() => handleAddSection(s)}
                        className="self-end px-2 py-0.5 rounded bg-brand-600 hover:bg-brand-500 text-white font-semibold text-[10px]"
                      >
                        + Insert Section
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Editable Content Workspace */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="font-semibold text-grc-300 uppercase">
                  Editable Policy Draft Content (Markdown Supported)
                </label>
                <span className="text-[11px] text-grc-400 font-mono">
                  {generatedContent.length} characters
                </span>
              </div>
              <textarea
                rows={16}
                value={generatedContent}
                onChange={(e) => setGeneratedContent(e.target.value)}
                className="w-full p-4 bg-grc-950 border border-grc-800 rounded-xl text-grc-100 font-mono text-xs leading-relaxed focus:border-brand-500 transition-all outline-none"
              />
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
