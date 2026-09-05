import React, { useState } from 'react';
import { Modal } from '../common/Modal';
import { FilePlus2, UploadCloud, FileText, Send, Save, AlertCircle } from 'lucide-react';
import { api } from '../../services/api';
import { useAuth } from '../../contexts/AuthContext';

interface NewPolicyModalProps {
  isOpen: boolean;
  onClose: () => void;
  onPolicyCreated: () => void;
}

export const NewPolicyModal: React.FC<NewPolicyModalProps> = ({
  isOpen,
  onClose,
  onPolicyCreated
}) => {
  const { user } = useAuth();

  const [mode, setMode] = useState<'blank' | 'upload'>('blank');
  const [documentType, setDocumentType] = useState('policy');
  const [documentNumber, setDocumentNumber] = useState('');
  const [title, setTitle] = useState('');
  const [owner, setOwner] = useState(user?.full_name || 'GRC Manager');
  const [reviewer, setReviewer] = useState('Sarah Jenkins (Senior GRC Manager)');
  const [approver, setApprover] = useState('Alex Chen (Chief Information Security Officer)');
  const [version, setVersion] = useState('1.0');
  const [reviewFrequency, setReviewFrequency] = useState('annual');
  const [effectiveDate, setEffectiveDate] = useState(new Date().toISOString().split('T')[0]);
  const [nextReviewDate, setNextReviewDate] = useState(
    new Date(Date.now() + 365 * 24 * 3600 * 1000).toISOString().split('T')[0]
  );
  const [category, setCategory] = useState('Cybersecurity Governance');
  const [content, setContent] = useState(
    '# Policy Title\n\n## 1. Purpose & Objective\nDefine the purpose and objective of this policy.\n\n## 2. Scope & Applicability\nIdentify affected systems, personnel, and data classifications.\n\n## 3. Mandatory Policy Statements & Controls\n- Control 3.1: Specific operational mandate.\n- Control 3.2: Technical configuration requirement.\n\n## 4. Compliance & Disciplinary Actions\nNon-compliance escalation and reporting path.'
  );
  const [file, setFile] = useState<File | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = async (submitForReview: boolean) => {
    if (!title.trim()) {
      setErrorMessage('Policy Title is required.');
      return;
    }

    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const status = submitForReview ? 'under_review' : 'draft';

      if (mode === 'upload' && file) {
        const formData = new FormData();
        formData.append('document_type', documentType);
        formData.append('document_number', documentNumber.trim() || `POL-CYBER-${Date.now().toString().slice(-4)}`);
        formData.append('title', title);
        formData.append('category', category);
        formData.append('author_name', owner);
        formData.append('reviewer_name', reviewer);
        formData.append('approver_name', approver);
        formData.append('version', version);
        formData.append('review_frequency', reviewFrequency);
        formData.append('effective_date', effectiveDate);
        formData.append('next_review_date', nextReviewDate);
        formData.append('status', status);
        formData.append('reviewed_content', `Uploaded policy document: ${file.name}`);
        formData.append('file', file);

        await api.createPolicy(formData);
      } else {
        await api.createPolicy({
          document_type: documentType,
          document_number: documentNumber.trim() || undefined,
          title,
          category,
          author_name: owner,
          reviewer_name: reviewer,
          approver_name: approver,
          version,
          review_frequency: reviewFrequency,
          effective_date: effectiveDate,
          next_review_date: nextReviewDate,
          status,
          reviewed_content: content,
          creation_mode: 'blank'
        });
      }

      onPolicyCreated();
      onClose();
    } catch (err: any) {
      console.error('Failed to create policy:', err);
      setErrorMessage(err.message || 'Failed to create policy');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Create New Policy Record"
      subtitle="Define governance metadata and choose blank workspace authoring or document upload"
      maxWidth="4xl"
      footer={
        <div className="flex items-center justify-between w-full">
          <div className="text-xs text-grc-400">
            Lifecycle: <span className="font-mono text-brand-400">Draft → Under Review → Pending Approval → Approved</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2 rounded-xl bg-grc-800 hover:bg-grc-700 text-grc-300 text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              onClick={() => handleSubmit(false)}
              disabled={isSubmitting}
              className="px-4 py-2 rounded-xl bg-grc-700 hover:bg-grc-600 text-white text-xs font-semibold flex items-center gap-1.5 transition-all"
            >
              <Save className="w-3.5 h-3.5" /> Save as Draft
            </button>
            <button
              onClick={() => handleSubmit(true)}
              disabled={isSubmitting}
              className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-md shadow-brand-600/25 transition-all"
            >
              <Send className="w-3.5 h-3.5" /> Submit for Review
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-4 text-xs">
        {errorMessage && (
          <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-800 text-rose-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Mode Selector: Blank Workspace vs Upload */}
        <div className="grid grid-cols-2 gap-3 p-1 bg-grc-950 rounded-xl border border-grc-800">
          <button
            type="button"
            onClick={() => setMode('blank')}
            className={`py-2.5 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-2 transition-all ${
              mode === 'blank'
                ? 'bg-brand-600 text-white shadow-md shadow-brand-600/25'
                : 'text-grc-400 hover:text-white hover:bg-grc-900'
            }`}
          >
            <FilePlus2 className="w-4 h-4" /> Create Blank Policy (In-Line Editor)
          </button>
          <button
            type="button"
            onClick={() => setMode('upload')}
            className={`py-2.5 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-2 transition-all ${
              mode === 'upload'
                ? 'bg-brand-600 text-white shadow-md shadow-brand-600/25'
                : 'text-grc-400 hover:text-white hover:bg-grc-900'
            }`}
          >
            <UploadCloud className="w-4 h-4" /> Upload Existing Policy Document
          </button>
        </div>

        {/* Section 1: Metadata Fields */}
        <div className="p-4 rounded-xl bg-grc-900/60 border border-grc-800 space-y-3">
          <h4 className="font-bold text-white uppercase text-[11px] tracking-wider text-grc-300">
            Document Metadata
          </h4>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Document Type *</label>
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
                placeholder="Auto-assigned if left blank (e.g. POL-CYBER-006)"
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Version</label>
              <input
                type="text"
                value={version}
                onChange={(e) => setVersion(e.target.value)}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Policy Title *</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Remote Access & Telecommuting Security Policy"
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Category / Domain</label>
              <input
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Accountable Owner</label>
              <input
                type="text"
                value={owner}
                onChange={(e) => setOwner(e.target.value)}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Assigned Reviewer</label>
              <input
                type="text"
                value={reviewer}
                onChange={(e) => setReviewer(e.target.value)}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Assigned Approver</label>
              <input
                type="text"
                value={approver}
                onChange={(e) => setApprover(e.target.value)}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Review Frequency</label>
              <select
                value={reviewFrequency}
                onChange={(e) => setReviewFrequency(e.target.value)}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              >
                <option value="annual">Annual (12 Months)</option>
                <option value="semi_annual">Semi-Annual (6 Months)</option>
                <option value="quarterly">Quarterly (3 Months)</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Effective Date</label>
              <input
                type="date"
                value={effectiveDate}
                onChange={(e) => setEffectiveDate(e.target.value)}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Next Review Date</label>
              <input
                type="date"
                value={nextReviewDate}
                onChange={(e) => setNextReviewDate(e.target.value)}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
          </div>
        </div>

        {/* Section 2: Content Workspace (Blank vs Upload) */}
        {mode === 'blank' ? (
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="font-semibold text-grc-300 uppercase">
                Editable Policy Workspace (Markdown / Text)
              </label>
              <span className="text-[11px] text-grc-400 font-mono">
                {content.length} characters
              </span>
            </div>
            <textarea
              rows={10}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              className="w-full p-4 bg-grc-950 border border-grc-800 rounded-xl text-grc-100 font-mono text-xs leading-relaxed focus:border-brand-500 outline-none"
            />
          </div>
        ) : (
          <div className="p-6 border-2 border-dashed border-grc-700 rounded-2xl text-center space-y-3 bg-grc-950/40">
            <UploadCloud className="w-10 h-10 text-brand-400 mx-auto" />
            <div>
              <h4 className="font-bold text-white text-sm">Upload Existing Policy Document</h4>
              <p className="text-grc-400 text-xs mt-1">
                Upload formal PDF, DOCX, or TXT file. The document will be stored and mapped directly to Document Tracking.
              </p>
            </div>
            <input
              type="file"
              accept=".pdf,.docx,.doc,.txt,.md"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="block w-full max-w-sm mx-auto text-xs text-grc-300 file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-brand-600 file:text-white hover:file:bg-brand-500 cursor-pointer"
            />
            {file && (
              <div className="text-xs text-emerald-400 font-mono flex items-center justify-center gap-1.5">
                <FileText className="w-4 h-4" /> Selected: {file.name} ({(file.size / 1024).toFixed(1)} KB)
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
};
