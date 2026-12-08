import React, { useEffect, useState } from 'react';
import { Modal } from '../common/Modal';
import { api } from '../../services/api';
import { Risk, RiskAssessmentExercise, RiskItem, RiskItemSource, RiskItemStatus, RiskRating } from '../../types';
import { useAuth } from '../../contexts/AuthContext';
import { ITEM_SOURCE_LABELS, dateValue, fieldClass, labelClass, todayKey } from './riskProgramme';

interface RiskItemFormModalProps {
  isOpen: boolean;
  /** Item to edit; omit to create a new one. */
  item?: RiskItem | null;
  /** Pre-selected assessment when raising an item from an assessment. */
  defaultAssessmentId?: string;
  /** Open straight into closing the item (status = closed). */
  closeMode?: boolean;
  assessments: RiskAssessmentExercise[];
  risks: Risk[];
  onClose: () => void;
  onSaved: () => void;
}

const emptyForm = (assessmentId?: string, ownerName?: string) => ({
  title: '',
  description: '',
  assessment_id: assessmentId || '',
  risk_id: '',
  source: (assessmentId ? 'risk_assessment' : 'self_identified') as RiskItemSource,
  severity: 'medium' as RiskRating,
  owner: ownerName || '',
  business_unit: '',
  action_plan: '',
  identified_date: todayKey(),
  due_date: '',
  status: 'open' as RiskItemStatus,
  closed_date: '',
  closure_notes: '',
});

export const RiskItemFormModal: React.FC<RiskItemFormModalProps> = ({
  isOpen, item, defaultAssessmentId, closeMode, assessments, risks, onClose, onSaved,
}) => {
  const { user } = useAuth();
  const [form, setForm] = useState(emptyForm(defaultAssessmentId, user?.full_name));
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    if (item) {
      setForm({
        title: item.title,
        description: item.description || '',
        assessment_id: item.assessment_id || '',
        risk_id: item.risk_id || '',
        source: item.source,
        severity: item.severity,
        owner: item.owner,
        business_unit: item.business_unit || '',
        action_plan: item.action_plan || '',
        identified_date: dateValue(item.identified_date),
        due_date: dateValue(item.due_date),
        status: closeMode ? 'closed' : item.status,
        closed_date: dateValue(item.closed_date) || (closeMode ? todayKey() : ''),
        closure_notes: item.closure_notes || '',
      });
    } else {
      setForm(emptyForm(defaultAssessmentId, user?.full_name));
    }
  }, [isOpen, item, defaultAssessmentId, closeMode, user?.full_name]);

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm(current => ({ ...current, [key]: value }));

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (form.status === 'closed' && !form.closure_notes.trim()) {
      setError('Closure notes are required to close a risk item.');
      return;
    }
    setIsSaving(true);
    setError(null);
    try {
      const payload = { ...form, closed_date: form.status === 'closed' ? (form.closed_date || todayKey()) : '' };
      if (item) await api.updateRiskItem(item.id, payload);
      else await api.createRiskItem(payload);
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save risk item.');
    } finally {
      setIsSaving(false);
    }
  };

  const title = closeMode
    ? `Close Risk Item: ${item?.item_code || ''}`
    : item ? `Edit Risk Item: ${item.item_code}` : 'New Risk Item';

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      subtitle={closeMode ? 'Record how the item was resolved before closing it' : 'Track an open risk item from identification to closure'}
      maxWidth="2xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4 text-xs">
        {error && <div className="theme-feedback-error rounded-xl p-3">{error}</div>}

        {!closeMode && (
          <>
            <div>
              <label className={labelClass}>Risk Item Title</label>
              <input required value={form.title} onChange={e => set('title', e.target.value)} placeholder="e.g. Privileged accounts not reviewed quarterly" className={fieldClass} />
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className={labelClass}>Severity</label>
                <select value={form.severity} onChange={e => set('severity', e.target.value as RiskRating)} className={fieldClass}>
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="critical">Critical</option>
                </select>
              </div>
              <div>
                <label className={labelClass}>Source</label>
                <select value={form.source} onChange={e => set('source', e.target.value as RiskItemSource)} className={fieldClass}>
                  {Object.entries(ITEM_SOURCE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </div>
              <div>
                <label className={labelClass}>Status</label>
                <select value={form.status} onChange={e => set('status', e.target.value as RiskItemStatus)} className={fieldClass}>
                  <option value="open">Open</option>
                  <option value="in_progress">In Progress</option>
                  <option value="closed">Closed</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelClass}>Raised by Risk Assessment</label>
                <select
                  value={form.assessment_id}
                  onChange={e => setForm(current => ({ ...current, assessment_id: e.target.value, source: e.target.value ? 'risk_assessment' : current.source }))}
                  className={fieldClass}
                >
                  <option value="">Not linked to an assessment</option>
                  {assessments.map(a => <option key={a.id} value={a.id}>{a.assessment_code} - {a.title}</option>)}
                </select>
              </div>
              <div>
                <label className={labelClass}>Enterprise Risk Register Entry</label>
                <select value={form.risk_id} onChange={e => set('risk_id', e.target.value)} className={fieldClass}>
                  <option value="">Not linked to a register risk</option>
                  {risks.map(r => <option key={r.id} value={r.id}>{r.risk_code} - {r.risk_name}</option>)}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelClass}>Item Owner</label>
                <input required value={form.owner} onChange={e => set('owner', e.target.value)} className={fieldClass} />
              </div>
              <div>
                <label className={labelClass}>Business Unit</label>
                <input value={form.business_unit} onChange={e => set('business_unit', e.target.value)} placeholder="e.g. Enterprise IT" className={fieldClass} />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelClass}>Identified Date</label>
                <input type="date" required value={form.identified_date} onChange={e => set('identified_date', e.target.value)} className={fieldClass} />
              </div>
              <div>
                <label className={labelClass}>Target Closure Date</label>
                <input type="date" value={form.due_date} min={form.identified_date} onChange={e => set('due_date', e.target.value)} className={fieldClass} />
              </div>
            </div>

            <div>
              <label className={labelClass}>Description</label>
              <textarea rows={3} value={form.description} onChange={e => set('description', e.target.value)} placeholder="What was observed and why it is a risk" className={fieldClass} />
            </div>

            <div>
              <label className={labelClass}>Action Plan</label>
              <textarea rows={2} value={form.action_plan} onChange={e => set('action_plan', e.target.value)} placeholder="Planned remediation steps" className={fieldClass} />
            </div>
          </>
        )}

        {form.status === 'closed' && (
          <div className="space-y-3 rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-3">
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className={labelClass}>Closed Date</label>
                <input type="date" required value={form.closed_date || todayKey()} onChange={e => set('closed_date', e.target.value)} className={fieldClass} />
              </div>
            </div>
            <div>
              <label className={labelClass}>Closure Notes</label>
              <textarea rows={3} required value={form.closure_notes} onChange={e => set('closure_notes', e.target.value)} placeholder="How the item was resolved and the evidence reviewed" className={fieldClass} />
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl bg-grc-800 text-grc-300 border border-grc-700">Cancel</button>
          <button type="submit" disabled={isSaving} className="px-5 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white font-semibold disabled:opacity-60">
            {isSaving ? 'Saving...' : closeMode ? 'Close Risk Item' : item ? 'Save Changes' : 'Create Risk Item'}
          </button>
        </div>
      </form>
    </Modal>
  );
};
