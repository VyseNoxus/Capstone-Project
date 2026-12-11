import React, { useEffect, useMemo, useRef, useState } from 'react';
import { lockUnless } from '../../utils/access';
import { CheckCircle2, Edit, MessageSquare, Send, Trash2, XCircle } from 'lucide-react';
import { Modal } from '../common/Modal';
import { StatusBadge } from '../common/StatusBadge';
import { api } from '../../services/api';
import {
  RISK_RESPONSES, Risk, RiskAssessmentExercise, RiskDeviation, RiskItem, RiskRating, RiskScoringFactor, RiskScoringMatrix,
} from '../../types';
import { useAuth } from '../../contexts/AuthContext';
import { activeRatings, ratingLabel, scoreFactors } from '../../utils/riskScoring';
import { FactorScoringInput, RiskRatingBadge, ScoringSummary, factorRatingsFrom, hasFactorRatings, unratedFactors } from './riskUi';
import { ITEM_SOURCE_LABELS, canDeleteRecords, canEditItems, canManageAssessments, dateValue, fieldClass, formatDate, labelClass, todayKey } from './riskProgramme';

export type RiskRecordKind = 'register' | 'item' | 'exception';
export type RiskRecord = Risk | RiskItem | RiskDeviation;

const KIND_LABELS: Record<RiskRecordKind, string> = { register: 'Register Risk', item: 'Risk Item', exception: 'Risk Exception' };

export const STATUS_OPTIONS: Record<RiskRecordKind, Array<[string, string]>> = {
  register: [['identified', 'Identified'], ['assessed', 'Assessed'], ['treating', 'Treating'], ['monitoring', 'Monitoring'], ['accepted', 'Accepted'], ['closed', 'Closed']],
  item: [['open', 'Open'], ['in_progress', 'In Progress'], ['closed', 'Closed']],
  exception: [['pending', 'Pending'], ['active', 'Active'], ['expired', 'Expired'], ['revoked', 'Revoked'], ['closed', 'Closed']],
};

const RESPONSE_LABELS: Record<string, string> = { accept: 'Accept', mitigate: 'Mitigate', avoid: 'Avoid', transfer: 'Transfer' };

/** One flat form for the three record types; payloadFor maps it back to each API's field names. */
interface ProfileForm {
  title: string;
  system_name: string;
  gar_number: string;
  owner: string;
  category: string;
  business_unit: string;
  identified_date: string;
  record_year: string;
  status: string;
  description: string;
  existing_measures: string;
  identification_source: string;
  additional_details: string;
  inherent_factors: Record<string, number> | null;
  current_factors: Record<string, number> | null;
  treatment_plan: string;
  residual_rating: string;
  risk_response: string;
  progress_status: string;
  remediation_date: string;
  reevaluation_date: string;
  remarks: string;
  last_reviewed_email_date: string;
  last_review_date: string;
  follow_up_actions: string;
  person_in_charge: string;
  cg_remarks: string;
  bu_remarks: string;
  assessment_id: string;
  risk_id: string;
  risk_ids: string[];
  source: string;
  closed_date: string;
  closure_notes: string;
  justification: string;
  deviated_requirement: string;
  requested_start_date: string;
  expiry_date: string;
  requestor_name: string;
}

const s = (value: unknown) => (value === null || value === undefined ? '' : String(value));

const formFrom = (kind: RiskRecordKind, record: RiskRecord | null, factors: RiskScoringFactor[], ownerName: string, assessmentId?: string): ProfileForm => {
  const base: ProfileForm = {
    title: '', system_name: '', gar_number: '', owner: ownerName, category: '', business_unit: '',
    identified_date: todayKey(), record_year: String(new Date().getFullYear()), status: STATUS_OPTIONS[kind][0][0],
    description: '', existing_measures: '', identification_source: '', additional_details: '',
    inherent_factors: null, current_factors: {},
    treatment_plan: '', residual_rating: '', risk_response: '', progress_status: '', remediation_date: '', reevaluation_date: '',
    remarks: '', last_reviewed_email_date: '', last_review_date: '', follow_up_actions: '', person_in_charge: '', cg_remarks: '', bu_remarks: '',
    assessment_id: assessmentId || '', risk_id: '', risk_ids: [], source: assessmentId ? 'risk_assessment' : 'self_identified',
    closed_date: '', closure_notes: '', justification: '', deviated_requirement: '',
    requested_start_date: todayKey(), expiry_date: '', requestor_name: ownerName,
  };
  if (!record) return base;

  if (kind === 'register') {
    const r = record as Risk;
    const a = r.assessment;
    const t = r.treatment;
    return {
      ...base,
      title: r.risk_name, system_name: s(r.system_name), gar_number: s(r.gar_number), owner: s(r.risk_owner),
      category: s(r.category), business_unit: s(r.team_department), identified_date: dateValue(r.risk_date), record_year: '',
      status: r.status, description: s(r.description), existing_measures: s(a?.existing_measures),
      identification_source: s(r.identification_source), additional_details: s(r.additional_details),
      inherent_factors: factorRatingsFrom(factors, a?.inherent_factors, a?.inherent_likelihood, a?.inherent_impact),
      current_factors: factorRatingsFrom(factors, a?.current_factors, a?.current_likelihood, a?.current_impact) || {},
      treatment_plan: s(t?.treatment_plan), residual_rating: s(t?.residual_rating), risk_response: s(t?.risk_response || t?.treatment_strategy),
      progress_status: s(t?.progress_status), remediation_date: dateValue(t?.remediation_date), reevaluation_date: dateValue(r.reevaluation_date),
      follow_up_actions: s(t?.follow_up_actions),
    };
  }

  const p = record as RiskItem | RiskDeviation;
  const profile = {
    ...base,
    system_name: s(p.system_name), gar_number: s(p.gar_number), category: s(p.category), business_unit: s(p.business_unit),
    record_year: s(p.record_year), status: p.status, description: s(p.description),
    inherent_factors: factorRatingsFrom(factors, p.inherent_factors, p.inherent_likelihood, p.inherent_impact),
    current_factors: factorRatingsFrom(factors, p.current_factors, p.current_likelihood, p.current_impact),
    residual_rating: s(p.residual_rating), risk_response: s(p.risk_response), progress_status: s(p.progress_status),
    remediation_date: dateValue(p.remediation_date), reevaluation_date: dateValue(p.reevaluation_date), remarks: s(p.remarks),
    last_reviewed_email_date: dateValue(p.last_reviewed_email_date), last_review_date: dateValue(p.last_review_date),
    follow_up_actions: s(p.follow_up_actions), person_in_charge: s(p.person_in_charge), cg_remarks: s(p.cg_remarks), bu_remarks: s(p.bu_remarks),
    assessment_id: s(p.assessment_id),
  };
  if (kind === 'item') {
    const i = record as RiskItem;
    return {
      ...profile, title: i.title, owner: i.owner, identified_date: dateValue(i.identified_date),
      existing_measures: s(i.existing_measures), treatment_plan: s(i.action_plan),
      remediation_date: dateValue(i.remediation_date) || dateValue(i.due_date),
      risk_id: s(i.risk_id), source: i.source, closed_date: dateValue(i.closed_date), closure_notes: s(i.closure_notes),
    };
  }
  const d = record as RiskDeviation;
  return {
    ...profile, title: s(d.title || d.system_name), owner: s(d.risk_owner || d.requestor_name),
    identified_date: dateValue(d.identification_date), existing_measures: s(d.compensating_measures), treatment_plan: s(d.treatment_plan),
    risk_ids: d.related_risks?.map(r => r.id) || (d.related_risk_id ? [d.related_risk_id] : []),
    justification: s(d.justification), deviated_requirement: s(d.deviated_requirement),
    requested_start_date: dateValue(d.requested_start_date), expiry_date: dateValue(d.expiry_date), requestor_name: s(d.requestor_name),
  };
};

const blank = (value: string) => (value.trim() === '' ? null : value.trim());

const profilePayload = (f: ProfileForm) => ({
  system_name: f.system_name.trim(), gar_number: blank(f.gar_number), category: blank(f.category), business_unit: f.business_unit.trim(),
  record_year: blank(f.record_year), status: f.status, description: f.description.trim(),
  inherent_factors: hasFactorRatings(f.inherent_factors) ? f.inherent_factors : null, current_factors: f.current_factors,
  residual_rating: blank(f.residual_rating), risk_response: blank(f.risk_response), progress_status: blank(f.progress_status),
  remediation_date: blank(f.remediation_date), reevaluation_date: blank(f.reevaluation_date), remarks: blank(f.remarks),
  last_reviewed_email_date: blank(f.last_reviewed_email_date), last_review_date: blank(f.last_review_date),
  follow_up_actions: blank(f.follow_up_actions), person_in_charge: blank(f.person_in_charge), cg_remarks: blank(f.cg_remarks), bu_remarks: blank(f.bu_remarks),
  assessment_id: blank(f.assessment_id),
});

interface RiskRecordModalProps {
  kind: RiskRecordKind;
  /** The record to show; null to create a new one. */
  record: RiskRecord | null;
  initialMode: 'view' | 'edit';
  matrix: RiskScoringMatrix | null;
  factors: RiskScoringFactor[];
  risks: Risk[];
  assessments: RiskAssessmentExercise[];
  /** Pre-selected assessment when raising a record from an assessment. */
  defaultAssessmentId?: string;
  onClose: () => void;
  /** Called after any save; returns the record to keep showing (re-fetched by the parent). */
  onSaved: (id?: string) => void | Promise<void>;
  onDelete?: (record: RiskRecord) => void;
}

export const RiskRecordModal: React.FC<RiskRecordModalProps> = ({
  kind, record, initialMode, matrix, factors, risks, assessments, defaultAssessmentId, onClose, onSaved, onDelete,
}) => {
  const { user } = useAuth();
  const [mode, setMode] = useState<'view' | 'edit'>(record ? initialMode : 'edit');
  const [form, setForm] = useState<ProfileForm>(() => formFrom(kind, record, factors, user?.full_name || '', defaultAssessmentId));
  const [error, setError] = useState<string | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  // The form is long and Save sits at the bottom: bring a new error message into view.
  useEffect(() => { if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, [error]);
  const [isSaving, setIsSaving] = useState(false);
  const [remarkType, setRemarkType] = useState<'c_and_g' | 'bu'>('c_and_g');
  const [remarkText, setRemarkText] = useState('');
  const [decisionComment, setDecisionComment] = useState('');

  useEffect(() => {
    setForm(formFrom(kind, record, factors, user?.full_name || '', defaultAssessmentId));
    setError(null);
  }, [kind, record, factors, user?.full_name, defaultAssessmentId]);

  const isManager = canManageAssessments(user?.role);
  const canEdit = canEditItems(user?.role);
  // Register scoring is saved through an admin / GRC-only endpoint.
  const canScore = kind !== 'register' || isManager;
  const canDelete = canDeleteRecords(user?.role);
  const set = <K extends keyof ProfileForm>(key: K, value: ProfileForm[K]) => setForm(current => ({ ...current, [key]: value }));

  const ratings = activeRatings(matrix);
  const categories = useMemo(
    () => [...new Set(risks.map(r => r.category).filter(Boolean))].sort(),
    [risks]
  );

  const code = !record ? '' : kind === 'register' ? (record as Risk).risk_code : kind === 'item' ? (record as RiskItem).item_code : (record as RiskDeviation).deviation_code;

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.title.trim()) { setError('Risk title is required.'); return; }
    if (!form.owner.trim()) { setError('Risk owner is required.'); return; }
    const names = (list: { name: string }[]) => list.map(f => f.name).join(', ');
    const missingCurrent = unratedFactors(factors, form.current_factors);
    if (missingCurrent.length > 0) {
      setError(`Rate every current risk factor before saving. Not rated yet: ${names(missingCurrent)}.`);
      return;
    }
    const missingInherent = unratedFactors(factors, form.inherent_factors);
    if (hasFactorRatings(form.inherent_factors) && missingInherent.length > 0) {
      setError(`Finish the inherent risk scoring or remove it. Not rated yet: ${names(missingInherent)}.`);
      return;
    }
    if (kind === 'item' && form.status === 'closed' && !form.closure_notes.trim()) { setError('Closure notes are required to close a risk item.'); return; }
    setIsSaving(true);
    setError(null);
    try {
      let savedId = record ? (record as { id: string }).id : undefined;
      if (kind === 'register') {
        const header = {
          risk_name: form.title.trim(), system_name: form.system_name.trim(), gar_number: form.gar_number.trim(), risk_owner: form.owner.trim(),
          category: form.category.trim() || 'Uncategorised', team_department: form.business_unit.trim(), risk_date: form.identified_date || todayKey(),
          status: form.status, description: form.description.trim(), identification_source: form.identification_source,
          reevaluation_date: form.reevaluation_date, additional_details: form.additional_details,
        };
        const assessment = { inherent_factors: hasFactorRatings(form.inherent_factors) ? form.inherent_factors : null, current_factors: form.current_factors, existing_measures: form.existing_measures };
        const treatment = {
          treatment_plan: form.treatment_plan, residual_rating: form.residual_rating, risk_response: form.risk_response,
          treatment_strategy: form.risk_response || undefined, remediation_date: form.remediation_date,
          follow_up_actions: form.follow_up_actions, progress_status: form.progress_status,
        };
        if (!record) {
          const created = await api.createRisk({ ...header, assessment, treatment: { ...treatment, treatment_strategy: form.risk_response || 'mitigate' } });
          savedId = created?.id;
        } else {
          await api.updateRisk(savedId!, header);
          if (canScore) await api.updateRiskAssessment(savedId!, assessment);
          await api.updateRiskTreatment(savedId!, treatment);
        }
      } else if (kind === 'item') {
        const payload = {
          ...profilePayload(form), title: form.title.trim(), owner: form.owner.trim(), identified_date: form.identified_date || todayKey(),
          existing_measures: blank(form.existing_measures), action_plan: blank(form.treatment_plan),
          due_date: blank(form.remediation_date), risk_id: blank(form.risk_id), source: form.source,
          closed_date: form.status === 'closed' ? (form.closed_date || todayKey()) : null,
          closure_notes: form.status === 'closed' ? form.closure_notes : null,
        };
        if (record) await api.updateRiskItem(savedId!, payload);
        else savedId = (await api.createRiskItem(payload))?.id;
      } else {
        const payload = {
          ...profilePayload(form), title: form.title.trim(), risk_owner: form.owner.trim(), identification_date: blank(form.identified_date),
          compensating_measures: blank(form.existing_measures), treatment_plan: blank(form.treatment_plan), risk_ids: form.risk_ids,
          justification: blank(form.justification), deviated_requirement: blank(form.deviated_requirement),
          requested_start_date: blank(form.requested_start_date), expiry_date: blank(form.expiry_date), requestor_name: blank(form.requestor_name),
        };
        if (record) await api.updateDeviation(savedId!, payload);
        else savedId = (await api.createDeviation(payload))?.id;
      }
      await onSaved(savedId);
      if (record) setMode('view');
      else onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to save ${KIND_LABELS[kind].toLowerCase()}.`);
    } finally {
      setIsSaving(false);
    }
  };

  const decideException = async (decision: 'approved' | 'rejected') => {
    if (!record) return;
    if (decision === 'rejected' && !decisionComment.trim()) {
      setError('Add a comment explaining why the exception is rejected.');
      return;
    }
    setIsSaving(true);
    setError(null);
    try {
      await api.updateDeviation((record as RiskDeviation).id, { approval_status: decision, review_status: 'reviewed', approval_comments: decisionComment || undefined });
      setDecisionComment('');
      await onSaved((record as RiskDeviation).id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record the decision.');
    } finally {
      setIsSaving(false);
    }
  };

  const addRemark = async () => {
    if (!record || !remarkText.trim()) return;
    setIsSaving(true);
    try {
      await api.addRiskRemark((record as Risk).id, remarkType, remarkText.trim());
      setRemarkText('');
      await onSaved((record as Risk).id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add remark.');
    } finally {
      setIsSaving(false);
    }
  };

  const title = !record ? `New ${KIND_LABELS[kind]}` : `${code}: ${form.title || 'Untitled'}`;
  const currentScore = scoreFactors(form.current_factors, factors, matrix);

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={mode === 'edit' && record ? `Edit ${title}` : title}
      subtitle={KIND_LABELS[kind]}
      maxWidth="5xl"
      footer={mode === 'view' && record ? (
        <div className="flex items-center justify-end gap-2 w-full">
          {onDelete && (
            <button type="button" onClick={() => onDelete(record)} className="ui-button ui-button-danger" {...lockUnless(canDelete, 'Only Admin and GRC users can do this')}><Trash2 className="w-3.5 h-3.5" /> Delete</button>
          )}
          <button type="button" onClick={() => setMode('edit')} className="ui-button ui-button-warning" {...lockUnless(canEdit)}><Edit className="w-3.5 h-3.5" /> Edit</button>
          <button type="button" onClick={onClose} className="ui-button ui-button-secondary">Close</button>
        </div>
      ) : undefined}
    >
      {error && <div ref={errorRef} role="alert" className="theme-feedback-error rounded-xl p-3 text-xs mb-4">{error}</div>}
      {mode === 'view' && record ? (
        <RecordView
          kind={kind} record={record} form={form} matrix={matrix} factors={factors} risks={risks} assessments={assessments}
          isManager={isManager} isSaving={isSaving} decisionComment={decisionComment} setDecisionComment={setDecisionComment}
          onDecide={decideException} remarkType={remarkType} setRemarkType={setRemarkType} remarkText={remarkText}
          setRemarkText={setRemarkText} onAddRemark={addRemark}
        />
      ) : (
        <form onSubmit={save} className="space-y-5 text-xs">
          <Section title="Overview">
            <div>
              <label className={labelClass}>Risk Title</label>
              <input required value={form.title} onChange={e => set('title', e.target.value)} className={fieldClass} placeholder="Short name for the risk" />
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <TextField label="System / Asset" value={form.system_name} onChange={v => set('system_name', v)} />
              <TextField label="GAR Number" value={form.gar_number} onChange={v => set('gar_number', v)} />
              <TextField label="Risk Owner" value={form.owner} onChange={v => set('owner', v)} required />
              <div>
                <label className={labelClass}>Category</label>
                <input list="risk-categories" value={form.category} onChange={e => set('category', e.target.value)} className={fieldClass} />
                <datalist id="risk-categories">{categories.map(c => <option key={c} value={c} />)}</datalist>
              </div>
              <TextField label={kind === 'register' ? 'Team / Department' : 'Business Unit'} value={form.business_unit} onChange={v => set('business_unit', v)} />
              <TextField label="Identification Date" type="date" value={form.identified_date} onChange={v => set('identified_date', v)} />
              {kind === 'register'
                ? <TextField label="Identification Source" value={form.identification_source} onChange={v => set('identification_source', v)} />
                : <TextField label="Year" type="number" value={form.record_year} onChange={v => set('record_year', v)} />}
              <div>
                <label className={labelClass}>Status</label>
                <select value={form.status} onChange={e => set('status', e.target.value)} className={fieldClass}>
                  {STATUS_OPTIONS[kind].map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {kind !== 'register' && (
                <div>
                  <label className={labelClass}>Risk Assessment</label>
                  <select
                    value={form.assessment_id}
                    onChange={e => setForm(current => ({ ...current, assessment_id: e.target.value, source: e.target.value && kind === 'item' ? 'risk_assessment' : current.source }))}
                    className={fieldClass}
                  >
                    <option value="">Not linked to an assessment</option>
                    {assessments.map(a => <option key={a.id} value={a.id}>{a.assessment_code} - {a.title}</option>)}
                  </select>
                </div>
              )}
              {kind === 'item' && (
                <>
                  <div>
                    <label className={labelClass}>Enterprise Risk Register Entry</label>
                    <select value={form.risk_id} onChange={e => set('risk_id', e.target.value)} className={fieldClass}>
                      <option value="">Not linked to a register risk</option>
                      {risks.map(r => <option key={r.id} value={r.id}>{r.risk_code} - {r.risk_name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className={labelClass}>Source</label>
                    <select value={form.source} onChange={e => set('source', e.target.value)} className={fieldClass}>
                      {Object.entries(ITEM_SOURCE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                  </div>
                </>
              )}
              {kind === 'exception' && (
                <div>
                  <label className={labelClass}>Related Register Risks</label>
                  <select
                    multiple
                    value={form.risk_ids}
                    onChange={e => set('risk_ids', Array.from(e.target.selectedOptions).map(o => o.value))}
                    className={`${fieldClass} h-24`}
                  >
                    {risks.map(r => <option key={r.id} value={r.id}>{r.risk_code} - {r.risk_name}</option>)}
                  </select>
                  <p className="text-[10px] text-grc-500 mt-1">Ctrl/Cmd-click to select several. Needed before approval.</p>
                </div>
              )}
            </div>
          </Section>

          <Section title="Risk Scenario">
            <TextArea label="Risk Scenario" rows={4} value={form.description} onChange={v => set('description', v)} />
            <TextArea label={kind === 'exception' ? 'Existing / Compensating Measures' : 'Existing Measures'} rows={3} value={form.existing_measures} onChange={v => set('existing_measures', v)} />
          </Section>

          <Section title="Risk Scoring" aside={currentScore ? <RiskRatingBadge rating={currentScore.rating} score={currentScore.score} matrix={matrix} size="md" /> : null}>
            {!canScore && <p className="text-[11px] text-grc-400">Only admin and GRC users can change register scoring.</p>}
            <div className={`grid grid-cols-1 lg:grid-cols-2 gap-3 ${canScore ? '' : 'pointer-events-none opacity-70'}`}>
              <FactorScoringInput
                title="Inherent Risk" tone="inherent" factors={factors} matrix={matrix} optional
                value={form.inherent_factors} onChange={v => set('inherent_factors', v)}
                hint="Risk before existing measures. Optional: the register template records current risk only."
              />
              <FactorScoringInput
                title="Current Risk" tone="current" factors={factors} matrix={matrix}
                value={form.current_factors} onChange={v => set('current_factors', v || {})}
              />
            </div>
          </Section>

          <Section title="Risk Treatment">
            <TextArea label="Risk Treatment Plan" rows={3} value={form.treatment_plan} onChange={v => set('treatment_plan', v)} />
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div>
                <label className={labelClass}>Residual Risk</label>
                <select value={form.residual_rating} onChange={e => set('residual_rating', e.target.value)} className={fieldClass}>
                  <option value="">-</option>
                  {ratings.map(r => <option key={r} value={r}>{ratingLabel(r, matrix)}</option>)}
                </select>
              </div>
              <div>
                <label className={labelClass}>Risk Response</label>
                <select value={form.risk_response} onChange={e => set('risk_response', e.target.value)} className={fieldClass}>
                  <option value="">-</option>
                  {RISK_RESPONSES.map(r => <option key={r} value={r}>{RESPONSE_LABELS[r]}</option>)}
                </select>
              </div>
              <TextField label="Progress Status" value={form.progress_status} onChange={v => set('progress_status', v)} />
              <TextField label="Remediation Date" type="date" value={form.remediation_date} onChange={v => set('remediation_date', v)} />
              <TextField label="Re-evaluation Date" type="date" value={form.reevaluation_date} onChange={v => set('reevaluation_date', v)} />
            </div>
            <TextArea label="Follow Up Actions" rows={2} value={form.follow_up_actions} onChange={v => set('follow_up_actions', v)} />
          </Section>

          {kind === 'register' ? (
            <Section title="Additional Details">
              <TextArea label="Additional Details" rows={2} value={form.additional_details} onChange={v => set('additional_details', v)} />
            </Section>
          ) : (
            <Section title="Review">
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                <TextField label="Last Reviewed (email sent)" type="date" value={form.last_reviewed_email_date} onChange={v => set('last_reviewed_email_date', v)} />
                <TextField label="Last Review Date" type="date" value={form.last_review_date} onChange={v => set('last_review_date', v)} />
                <TextField label="Person-In-Charge" value={form.person_in_charge} onChange={v => set('person_in_charge', v)} />
              </div>
              <TextArea label="Remarks" rows={2} value={form.remarks} onChange={v => set('remarks', v)} />
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <TextArea label="C&G Remarks" rows={2} value={form.cg_remarks} onChange={v => set('cg_remarks', v)} />
                <TextArea label="BU Remarks" rows={2} value={form.bu_remarks} onChange={v => set('bu_remarks', v)} />
              </div>
            </Section>
          )}

          {kind === 'exception' && (
            <Section title="Exception Details">
              <TextArea label="Business Justification" rows={2} value={form.justification} onChange={v => set('justification', v)} />
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <TextField label="Requirement Deviated From" value={form.deviated_requirement} onChange={v => set('deviated_requirement', v)} />
                <TextField label="Requestor" value={form.requestor_name} onChange={v => set('requestor_name', v)} />
                <TextField label="Start Date" type="date" value={form.requested_start_date} onChange={v => set('requested_start_date', v)} />
                <TextField label="Expiry Date" type="date" value={form.expiry_date} onChange={v => set('expiry_date', v)} />
              </div>
            </Section>
          )}

          {kind === 'item' && form.status === 'closed' && (
            <Section title="Closure">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <TextField label="Closed Date" type="date" value={form.closed_date || todayKey()} onChange={v => set('closed_date', v)} />
              </div>
              <TextArea label="Closure Notes" rows={3} value={form.closure_notes} onChange={v => set('closure_notes', v)} />
            </Section>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => (record ? (setMode('view'), setForm(formFrom(kind, record, factors, user?.full_name || ''))) : onClose())} className="ui-button ui-button-secondary">
              Cancel
            </button>
            <button type="submit" disabled={isSaving} className="ui-button ui-button-primary">
              {isSaving ? 'Saving...' : record ? 'Save Changes' : `Create ${KIND_LABELS[kind]}`}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
};

const RecordView: React.FC<{
  kind: RiskRecordKind;
  record: RiskRecord;
  form: ProfileForm;
  matrix: RiskScoringMatrix | null;
  factors: RiskScoringFactor[];
  risks: Risk[];
  assessments: RiskAssessmentExercise[];
  isManager: boolean;
  isSaving: boolean;
  decisionComment: string;
  setDecisionComment: (value: string) => void;
  onDecide: (decision: 'approved' | 'rejected') => void;
  remarkType: 'c_and_g' | 'bu';
  setRemarkType: (value: 'c_and_g' | 'bu') => void;
  remarkText: string;
  setRemarkText: (value: string) => void;
  onAddRemark: () => void;
}> = props => {
  const { kind, record, form, matrix, factors } = props;
  const scoring = kind === 'register' ? (record as Risk).assessment : (record as RiskItem | RiskDeviation);
  const assessment = props.assessments.find(a => a.id === form.assessment_id);
  const item = kind === 'item' ? (record as RiskItem) : null;
  const exception = kind === 'exception' ? (record as RiskDeviation) : null;
  const risk = kind === 'register' ? (record as Risk) : null;
  const linkedRisk = item?.risk_id ? props.risks.find(r => r.id === item.risk_id) : null;

  return (
    <div className="space-y-5 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <RiskRatingBadge rating={scoring?.current_rating} score={scoring?.current_score} matrix={matrix} size="md" />
        <StatusBadge status={form.status} size="md" />
        {item?.is_overdue && <StatusBadge status="overdue" size="md" />}
        {exception && <StatusBadge status={exception.approval_status === 'pending' ? 'pending_approval' : exception.approval_status} size="md" />}
      </div>

      <Section title="Overview">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Info label="System / Asset" value={form.system_name} />
          <Info label="GAR Number" value={form.gar_number} mono />
          <Info label="Risk Owner" value={form.owner} />
          <Info label="Category" value={form.category} />
          <Info label={kind === 'register' ? 'Team / Department' : 'Business Unit'} value={form.business_unit} />
          <Info label="Identification Date" value={formatDate(form.identified_date)} />
          {kind === 'register' ? <Info label="Identification Source" value={form.identification_source} /> : <Info label="Year" value={form.record_year} />}
          {item && <Info label="Source" value={ITEM_SOURCE_LABELS[item.source] || item.source} />}
          {kind !== 'register' && <Info label="Risk Assessment" value={assessment ? `${assessment.assessment_code} - ${assessment.title}` : (item?.assessment_code || exception?.assessment_code || '')} />}
          {item && <Info label="Register Risk" value={linkedRisk ? `${linkedRisk.risk_code} - ${linkedRisk.risk_name}` : (item.risk_code || '')} />}
          {exception && <Info label="Related Register Risks" value={exception.related_risks?.map(r => r.risk_code).join(', ') || ''} />}
        </div>
      </Section>

      <Section title="Risk Scenario">
        <Paragraph label="Risk Scenario" value={form.description} />
        <Paragraph label={kind === 'exception' ? 'Existing / Compensating Measures' : 'Existing Measures'} value={form.existing_measures} />
      </Section>

      <Section title="Risk Scoring">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <ScoringSummary
            title="Inherent Risk" tone="inherent" factors={factors} matrix={matrix} values={scoring?.inherent_factors}
            likelihood={scoring?.inherent_likelihood} impact={scoring?.inherent_impact} score={scoring?.inherent_score} rating={scoring?.inherent_rating as RiskRating | null}
          />
          <ScoringSummary
            title="Current Risk" tone="current" factors={factors} matrix={matrix} values={scoring?.current_factors}
            likelihood={scoring?.current_likelihood} impact={scoring?.current_impact} score={scoring?.current_score} rating={scoring?.current_rating as RiskRating | null}
          />
        </div>
      </Section>

      <Section title="Risk Treatment">
        <Paragraph label="Risk Treatment Plan" value={form.treatment_plan} />
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <div className="rounded-xl bg-grc-950 border border-grc-800 p-3">
            <p className="text-grc-400 uppercase text-[10px] font-semibold tracking-wide">Residual Risk</p>
            <div className="mt-1">{form.residual_rating ? <RiskRatingBadge rating={form.residual_rating} matrix={matrix} /> : <span className="text-grc-500">-</span>}</div>
          </div>
          <Info label="Risk Response" value={RESPONSE_LABELS[form.risk_response] || form.risk_response} />
          <Info label="Progress Status" value={form.progress_status} />
          <Info label="Remediation Date" value={formatDate(form.remediation_date)} />
          <Info label="Re-evaluation Date" value={formatDate(form.reevaluation_date)} />
        </div>
        <Paragraph label="Follow Up Actions" value={form.follow_up_actions} />
      </Section>

      {kind !== 'register' && (
        <Section title="Review">
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            <Info label="Last Reviewed (email sent)" value={formatDate(form.last_reviewed_email_date)} />
            <Info label="Last Review Date" value={formatDate(form.last_review_date)} />
            <Info label="Person-In-Charge" value={form.person_in_charge} />
          </div>
          <Paragraph label="Remarks" value={form.remarks} />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Paragraph label="C&G Remarks" value={form.cg_remarks} />
            <Paragraph label="BU Remarks" value={form.bu_remarks} />
          </div>
        </Section>
      )}

      {item && item.status === 'closed' && (
        <Section title="Closure">
          <Info label="Closed Date" value={formatDate(item.closed_date)} />
          <Paragraph label="Closure Notes" value={item.closure_notes || ''} />
        </Section>
      )}

      {exception && (
        <Section title="Exception Details & Approval">
          <Paragraph label="Business Justification" value={form.justification} />
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Info label="Requirement Deviated From" value={form.deviated_requirement} />
            <Info label="Requestor" value={form.requestor_name} />
            <Info label="Start Date" value={formatDate(form.requested_start_date)} />
            <Info label="Expiry Date" value={formatDate(form.expiry_date)} />
            <Info label="Approval" value={exception.approval_status.charAt(0).toUpperCase() + exception.approval_status.slice(1)} />
            <Info label="Approver" value={exception.approver_name || ''} />
          </div>
          {exception.approval_comments && <Paragraph label="Decision Comments" value={exception.approval_comments} />}
          {props.isManager && exception.approval_status === 'pending' && (
            <div className="rounded-xl border border-grc-700 p-3 space-y-2">
              <label className={labelClass}>Decision comments</label>
              <textarea rows={2} value={props.decisionComment} onChange={e => props.setDecisionComment(e.target.value)} className={fieldClass} />
              <div className="flex justify-end gap-2">
                <button type="button" disabled={props.isSaving} onClick={() => props.onDecide('rejected')} className="ui-button ui-button-danger">
                  <XCircle className="w-3.5 h-3.5" /> Reject
                </button>
                <button type="button" disabled={props.isSaving} onClick={() => props.onDecide('approved')} className="ui-button ui-button-primary">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                </button>
              </div>
            </div>
          )}
        </Section>
      )}

      {risk && (
        <>
          {form.additional_details && <Section title="Additional Details"><Paragraph label="Additional Details" value={form.additional_details} /></Section>}
          <Section title={`Remarks History (${risk.comments?.length || 0})`}>
            <div className="space-y-2">
              {risk.comments?.length ? risk.comments.map(comment => (
                <div key={comment.id} className="rounded-xl bg-grc-950 border border-grc-800 p-3">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-grc-400">
                    <span><span className="font-semibold text-grc-200">{comment.user_name}</span> · {comment.comment_type === 'c_and_g' ? 'C&G' : 'BU'}</span>
                    <span>{new Date(comment.created_at).toLocaleString()}</span>
                  </div>
                  <p className="text-grc-200 mt-1 whitespace-pre-line">{comment.comment_text}</p>
                </div>
              )) : <p className="text-grc-500">No remarks yet.</p>}
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <select value={props.remarkType} onChange={e => props.setRemarkType(e.target.value as 'c_and_g' | 'bu')} className={`${fieldClass} sm:w-32`} aria-label="Remark type">
                <option value="c_and_g">C&G</option>
                <option value="bu">BU</option>
              </select>
              <input value={props.remarkText} onChange={e => props.setRemarkText(e.target.value)} placeholder="Add a remark" className={fieldClass} aria-label="Remark" />
              <button type="button" disabled={props.isSaving || !props.remarkText.trim()} onClick={props.onAddRemark} className="ui-button ui-button-primary shrink-0">
                <Send className="w-3.5 h-3.5" /> Add
              </button>
            </div>
          </Section>
        </>
      )}
    </div>
  );
};

const Section: React.FC<{ title: string; aside?: React.ReactNode; children: React.ReactNode }> = ({ title, aside, children }) => (
  <section className="space-y-3">
    <div className="flex items-center justify-between gap-2 border-b border-grc-800 pb-1.5">
      <h4 className="text-xs font-bold uppercase tracking-wide text-grc-200 flex items-center gap-1.5">
        {title.startsWith('Remarks') && <MessageSquare className="w-3.5 h-3.5" />}{title}
      </h4>
      {aside}
    </div>
    {children}
  </section>
);

const Info: React.FC<{ label: string; value?: string | null; mono?: boolean }> = ({ label, value, mono }) => (
  <div className="rounded-xl bg-grc-950 border border-grc-800 p-3 min-w-0">
    <p className="text-grc-400 uppercase text-[10px] font-semibold tracking-wide">{label}</p>
    <p className={`text-white font-semibold mt-0.5 break-words ${mono ? 'font-mono' : ''}`}>{value && value !== '-' ? value : <span className="text-grc-500 font-normal">-</span>}</p>
  </div>
);

const Paragraph: React.FC<{ label: string; value?: string | null }> = ({ label, value }) => (
  <div>
    <p className="text-[10px] font-semibold uppercase tracking-wide text-grc-400 mb-1">{label}</p>
    <p className="text-grc-200 leading-relaxed whitespace-pre-line rounded-xl bg-grc-950 border border-grc-800 p-3">{value?.trim() ? value : <span className="text-grc-500">-</span>}</p>
  </div>
);

const TextField: React.FC<{ label: string; value: string; onChange: (value: string) => void; type?: string; required?: boolean }> = ({ label, value, onChange, type = 'text', required }) => (
  <div>
    <label className={labelClass}>{label}</label>
    <input type={type} required={required} value={value} onChange={e => onChange(e.target.value)} className={fieldClass} />
  </div>
);

const TextArea: React.FC<{ label: string; value: string; onChange: (value: string) => void; rows?: number }> = ({ label, value, onChange, rows = 3 }) => (
  <div>
    <label className={labelClass}>{label}</label>
    <textarea rows={rows} value={value} onChange={e => onChange(e.target.value)} className={fieldClass} />
  </div>
);
