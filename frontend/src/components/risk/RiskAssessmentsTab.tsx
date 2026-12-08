import React, { useEffect, useMemo, useState } from 'react';
import { CalendarClock, CheckCircle2, ClipboardList, Edit, ListChecks, Plus, Trash2 } from 'lucide-react';
import { MetricCard } from '../common/MetricCard';
import { DataTable, Column } from '../common/DataTable';
import { StatusBadge } from '../common/StatusBadge';
import { Modal } from '../common/Modal';
import { api } from '../../services/api';
import { Risk, RiskAssessmentExercise, RiskAssessmentExerciseStatus, RiskAssessmentType, RiskItem } from '../../types';
import { useAuth } from '../../contexts/AuthContext';
import { RiskItemFormModal } from './RiskItemFormModal';
import {
  ASSESSMENT_TYPE_LABELS, ONGOING_ASSESSMENT_STATUSES, canDeleteRecords, canEditItems, canManageAssessments,
  dateValue, fieldClass, formatDate, isAssessmentOverdue, isItemOpen, labelClass, primaryButtonClass, todayKey,
} from './riskProgramme';

type AssessmentFilter = 'ongoing' | 'overdue' | 'completed' | 'all';

const emptyForm = (leadAssessor = '') => ({
  title: '',
  assessment_type: 'periodic' as RiskAssessmentType,
  business_unit: '',
  lead_assessor: leadAssessor,
  start_date: todayKey(),
  target_end_date: '',
  completed_date: '',
  status: 'planned' as RiskAssessmentExerciseStatus,
  scope: '',
  methodology: '',
  summary: '',
});

export const RiskAssessmentsTab: React.FC<{ risks: Risk[] }> = ({ risks }) => {
  const { user } = useAuth();
  const [assessments, setAssessments] = useState<RiskAssessmentExercise[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filter, setFilter] = useState<AssessmentFilter>('all');

  const [formTarget, setFormTarget] = useState<RiskAssessmentExercise | 'new' | null>(null);
  const [form, setForm] = useState(emptyForm());
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const [detail, setDetail] = useState<RiskAssessmentExercise | null>(null);
  const [itemEditor, setItemEditor] = useState<{ item: RiskItem | null } | null>(null);

  const canManage = canManageAssessments(user?.role);
  const canRaiseItems = canEditItems(user?.role);
  const canDelete = canDeleteRecords(user?.role);

  const load = async () => {
    try {
      setIsLoading(true);
      setLoadError(null);
      const res = await api.getRiskAssessmentExercises();
      setAssessments(res.assessments || []);
    } catch (err) {
      console.error('Failed to load risk assessments:', err);
      setLoadError('Risk assessments could not be loaded. Check the API connection and retry.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const refreshDetail = async (id: string) => setDetail(await api.getRiskAssessmentExercise(id));

  const metrics = useMemo(() => ({
    ongoing: assessments.filter(a => ONGOING_ASSESSMENT_STATUSES.includes(a.status)).length,
    overdue: assessments.filter(isAssessmentOverdue).length,
    completed: assessments.filter(a => a.status === 'completed').length,
    openItems: assessments.reduce((sum, a) => sum + (a.open_item_count || 0), 0),
  }), [assessments]);

  const visible = useMemo(() => assessments.filter(a => {
    if (filter === 'ongoing') return ONGOING_ASSESSMENT_STATUSES.includes(a.status);
    if (filter === 'overdue') return isAssessmentOverdue(a);
    if (filter === 'completed') return a.status === 'completed';
    return true;
  }), [assessments, filter]);

  const toggleFilter = (next: AssessmentFilter) => setFilter(current => (current === next ? 'all' : next));

  const openForm = (target: RiskAssessmentExercise | 'new') => {
    setFormError(null);
    setForm(target === 'new' ? emptyForm(user?.full_name) : {
      title: target.title,
      assessment_type: target.assessment_type,
      business_unit: target.business_unit || '',
      lead_assessor: target.lead_assessor,
      start_date: dateValue(target.start_date),
      target_end_date: dateValue(target.target_end_date),
      completed_date: dateValue(target.completed_date),
      status: target.status,
      scope: target.scope || '',
      methodology: target.methodology || '',
      summary: target.summary || '',
    });
    setFormTarget(target);
  };

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm(current => ({ ...current, [key]: value }));

  const saveForm = async (event: React.FormEvent) => {
    event.preventDefault();
    if (form.target_end_date && form.target_end_date < form.start_date) {
      setFormError('Target end date cannot be before the start date.');
      return;
    }
    setIsSaving(true);
    setFormError(null);
    try {
      const payload = { ...form, completed_date: form.status === 'completed' ? (form.completed_date || todayKey()) : '' };
      if (formTarget === 'new') {
        await api.createRiskAssessmentExercise(payload);
      } else if (formTarget) {
        await api.updateRiskAssessmentExercise(formTarget.id, payload);
        if (detail?.id === formTarget.id) await refreshDetail(formTarget.id);
      }
      setFormTarget(null);
      load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save risk assessment.');
    } finally {
      setIsSaving(false);
    }
  };

  const deleteAssessment = async (assessment: RiskAssessmentExercise) => {
    const itemNote = assessment.item_count ? ` Its ${assessment.item_count} risk item(s) will be kept but unlinked.` : '';
    if (!window.confirm(`Delete risk assessment "${assessment.assessment_code} - ${assessment.title}"?${itemNote}`)) return;
    try {
      await api.deleteRiskAssessmentExercise(assessment.id);
      if (detail?.id === assessment.id) setDetail(null);
      load();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to delete risk assessment');
    }
  };

  const openDetail = async (assessment: RiskAssessmentExercise) => {
    try {
      await refreshDetail(assessment.id);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to load risk assessment');
    }
  };

  const columns: Column<RiskAssessmentExercise>[] = [
    { header: 'Assessment ID', accessor: a => <span className="font-mono font-bold text-brand-400 whitespace-nowrap">{a.assessment_code}</span>, sortValue: a => a.assessment_code },
    {
      header: 'Risk Assessment',
      accessor: a => (
        <div className="max-w-xs">
          <p className="font-semibold text-white">{a.title}</p>
          <p className="text-[11px] text-grc-400">{ASSESSMENT_TYPE_LABELS[a.assessment_type] || a.assessment_type}</p>
        </div>
      ),
      sortValue: a => a.title,
    },
    { header: 'Business Unit', accessor: a => a.business_unit || '-', sortValue: a => a.business_unit },
    { header: 'Lead Assessor', accessor: 'lead_assessor' },
    {
      header: 'Period',
      accessor: a => (
        <div className="text-xs font-mono">
          <p className="text-grc-200">{formatDate(a.start_date)}</p>
          <p className={isAssessmentOverdue(a) ? 'text-rose-400 font-semibold' : 'text-grc-400'}>
            {a.status === 'completed' ? `Completed ${formatDate(a.completed_date)}` : `Target ${formatDate(a.target_end_date)}${isAssessmentOverdue(a) ? ' (overdue)' : ''}`}
          </p>
        </div>
      ),
      sortValue: a => dateValue(a.start_date),
    },
    {
      header: 'Risk Items',
      accessor: a => (
        <span className="text-xs font-mono text-grc-200">
          <span className={a.open_item_count ? 'text-amber-400 font-semibold' : ''}>{a.open_item_count || 0} open</span> / {a.item_count || 0}
        </span>
      ),
      sortValue: a => a.open_item_count || 0,
    },
    { header: 'Status', accessor: a => <StatusBadge status={a.status} size="sm" />, sortValue: a => a.status },
    {
      header: 'Actions',
      sortable: false,
      accessor: a => (
        <div className="flex items-center gap-1.5" onClick={e => e.stopPropagation()}>
          {canManage && (
            <button onClick={() => openForm(a)} className="ui-button ui-button-icon ui-button-warning" title="Edit Assessment">
              <Edit className="w-3.5 h-3.5" />
            </button>
          )}
          {canDelete && (
            <button onClick={() => deleteAssessment(a)} className="ui-button ui-button-icon ui-button-danger" title="Delete Assessment">
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ),
    },
  ];

  const filterLabels: Record<AssessmentFilter, string> = { ongoing: 'ongoing', overdue: 'overdue', completed: 'completed', all: '' };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-grc-700/80 pb-4">
        <div>
          <h3 className="font-bold text-base text-white">Risk Assessments</h3>
          <p className="text-xs text-grc-400">Past and ongoing risk assessments conducted in the organisation, and the risk items each one raised.</p>
        </div>
        {canManage && (
          <button onClick={() => openForm('new')} className={primaryButtonClass}>
            <Plus className="w-4 h-4" /> New Risk Assessment
          </button>
        )}
      </div>

      {loadError && (
        <div className="p-5 rounded-2xl bg-rose-950/40 border border-rose-800/60 text-rose-300 text-sm flex items-center justify-between gap-4">
          <span>{loadError}</span>
          <button onClick={load} className="px-3 py-1.5 rounded-lg bg-rose-900/50 border border-rose-700 text-xs font-semibold">Retry</button>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard title="Ongoing" value={metrics.ongoing} subtitle="Planned, in progress or under review" icon={ClipboardList} variant="brand" active={filter === 'ongoing'} onClick={() => toggleFilter('ongoing')} />
        <MetricCard title="Past Target Date" value={metrics.overdue} subtitle="Ongoing beyond target end date" icon={CalendarClock} variant="danger" active={filter === 'overdue'} onClick={() => toggleFilter('overdue')} />
        <MetricCard title="Completed" value={metrics.completed} subtitle="Concluded assessments" icon={CheckCircle2} variant="success" active={filter === 'completed'} onClick={() => toggleFilter('completed')} />
        <MetricCard title="Open Risk Items" value={metrics.openItems} subtitle="Raised by assessments, not yet closed" icon={ListChecks} variant="warning" />
      </div>

      {isLoading ? (
        <div className="p-8 rounded-2xl theme-bg-card theme-border border text-sm theme-text-secondary">Loading risk assessments...</div>
      ) : (
        <DataTable
          columns={columns}
          data={visible}
          searchPlaceholder="Search assessments by ID, title, assessor, BU..."
          searchKeys={['assessment_code', 'title', 'lead_assessor', 'business_unit', 'assessment_type']}
          onRowClick={openDetail}
          emptyMessage={filter === 'all' ? 'No risk assessments recorded yet.' : `No ${filterLabels[filter]} risk assessments.`}
          filterComponent={
            <select value={filter} onChange={e => setFilter(e.target.value as AssessmentFilter)} aria-label="Filter by status" className="bg-grc-800 border border-grc-700 rounded-lg px-2 py-2 text-xs text-white">
              <option value="all">All assessments</option>
              <option value="ongoing">Ongoing</option>
              <option value="overdue">Past target date</option>
              <option value="completed">Completed</option>
            </select>
          }
        />
      )}

      {/* Assessment detail with the risk items it raised */}
      {detail && (
        <Modal
          isOpen
          onClose={() => setDetail(null)}
          title={`${detail.assessment_code}: ${detail.title}`}
          subtitle={`${ASSESSMENT_TYPE_LABELS[detail.assessment_type] || detail.assessment_type} • Lead assessor: ${detail.lead_assessor}`}
          maxWidth="4xl"
        >
          <div className="space-y-5 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={detail.status} size="md" />
              {isAssessmentOverdue(detail) && <StatusBadge status="overdue" size="md" />}
              {canManage && (
                <button onClick={() => openForm(detail)} className="ml-auto ui-button ui-button-secondary"><Edit className="w-3.5 h-3.5" /> Edit Assessment</button>
              )}
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
              {[
                ['Business Unit', detail.business_unit || '-'],
                ['Start Date', formatDate(detail.start_date)],
                ['Target End Date', formatDate(detail.target_end_date)],
                ['Completed Date', formatDate(detail.completed_date)],
              ].map(([label, value]) => (
                <div key={label} className="rounded-xl bg-grc-950 border border-grc-800 p-3">
                  <p className="text-grc-400 uppercase text-[10px] font-semibold tracking-wide">{label}</p>
                  <p className="text-white font-semibold mt-0.5">{value}</p>
                </div>
              ))}
            </div>
            {[['Scope', detail.scope], ['Methodology', detail.methodology], ['Summary / Conclusion', detail.summary]].map(([label, value]) => value ? (
              <div key={label as string}>
                <p className="text-xs font-semibold uppercase text-grc-300 mb-1">{label}</p>
                <p className="text-grc-200 text-xs leading-relaxed whitespace-pre-line rounded-xl bg-grc-950 border border-grc-800 p-3">{value}</p>
              </div>
            ) : null)}

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold uppercase text-grc-300">
                  Risk Items Raised ({detail.items?.filter(isItemOpen).length || 0} open / {detail.items?.length || 0})
                </p>
                {canRaiseItems && (
                  <button onClick={() => setItemEditor({ item: null })} className={primaryButtonClass}><Plus className="w-3.5 h-3.5" /> Raise Risk Item</button>
                )}
              </div>
              {detail.items?.length ? (
                <div className="space-y-2">
                  {detail.items.map(item => (
                    <button
                      key={item.id}
                      type="button"
                      disabled={!canRaiseItems}
                      onClick={() => setItemEditor({ item })}
                      className="w-full text-left p-3 rounded-xl border border-grc-700 bg-grc-800/50 hover:bg-grc-800 flex items-center justify-between gap-3 disabled:cursor-default"
                    >
                      <div className="min-w-0">
                        <p className="text-xs"><span className="font-mono text-brand-400 font-bold">{item.item_code}</span> <span className="text-white font-semibold">{item.title}</span></p>
                        <p className="text-[11px] text-grc-400">
                          Owner: {item.owner} • {isItemOpen(item) ? `Due ${formatDate(item.due_date)}` : `Closed ${formatDate(item.closed_date)}`}
                          {item.risk_code ? ` • Register risk ${item.risk_code}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <StatusBadge status={item.severity} size="sm" />
                        <StatusBadge status={item.is_overdue ? 'overdue' : item.status} size="sm" />
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-grc-400 p-4 rounded-xl border border-dashed border-grc-700 text-center">No risk items have been raised from this assessment yet.</p>
              )}
            </div>
          </div>
        </Modal>
      )}

      {/* Create / edit assessment */}
      <Modal
        isOpen={formTarget !== null}
        onClose={() => setFormTarget(null)}
        title={formTarget === 'new' ? 'New Risk Assessment' : `Edit Risk Assessment: ${formTarget?.assessment_code || ''}`}
        subtitle="Record the scope, timeline and outcome of a risk assessment exercise"
        maxWidth="2xl"
      >
        <form onSubmit={saveForm} className="space-y-4 text-xs">
          {formError && <div className="theme-feedback-error rounded-xl p-3">{formError}</div>}
          <div>
            <label className={labelClass}>Assessment Title</label>
            <input required value={form.title} onChange={e => set('title', e.target.value)} placeholder="e.g. FY2026 Annual IT Risk Assessment" className={fieldClass} />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className={labelClass}>Assessment Type</label>
              <select value={form.assessment_type} onChange={e => set('assessment_type', e.target.value as RiskAssessmentType)} className={fieldClass}>
                {Object.entries(ASSESSMENT_TYPE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
            <div>
              <label className={labelClass}>Lead Assessor</label>
              <input required value={form.lead_assessor} onChange={e => set('lead_assessor', e.target.value)} className={fieldClass} />
            </div>
            <div>
              <label className={labelClass}>Business Unit</label>
              <input value={form.business_unit} onChange={e => set('business_unit', e.target.value)} placeholder="e.g. Enterprise IT" className={fieldClass} />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className={labelClass}>Start Date</label>
              <input type="date" required value={form.start_date} onChange={e => set('start_date', e.target.value)} className={fieldClass} />
            </div>
            <div>
              <label className={labelClass}>Target End Date</label>
              <input type="date" value={form.target_end_date} min={form.start_date} onChange={e => set('target_end_date', e.target.value)} className={fieldClass} />
            </div>
            <div>
              <label className={labelClass}>Status</label>
              <select value={form.status} onChange={e => set('status', e.target.value as RiskAssessmentExerciseStatus)} className={fieldClass}>
                <option value="planned">Planned</option>
                <option value="in_progress">In Progress</option>
                <option value="under_review">Under Review</option>
                <option value="completed">Completed</option>
                <option value="cancelled">Cancelled</option>
              </select>
            </div>
          </div>
          {form.status === 'completed' && (
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className={labelClass}>Completed Date</label>
                <input type="date" required value={form.completed_date || todayKey()} min={form.start_date} onChange={e => set('completed_date', e.target.value)} className={fieldClass} />
              </div>
            </div>
          )}
          <div>
            <label className={labelClass}>Scope</label>
            <textarea rows={2} value={form.scope} onChange={e => set('scope', e.target.value)} placeholder="Systems, processes and locations in scope" className={fieldClass} />
          </div>
          <div>
            <label className={labelClass}>Methodology</label>
            <textarea rows={2} value={form.methodology} onChange={e => set('methodology', e.target.value)} placeholder="e.g. Interviews, control walkthroughs, ISO 27005 risk scoring" className={fieldClass} />
          </div>
          <div>
            <label className={labelClass}>Summary / Conclusion</label>
            <textarea rows={3} value={form.summary} onChange={e => set('summary', e.target.value)} placeholder="Key findings and overall conclusion" className={fieldClass} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setFormTarget(null)} className="px-4 py-2 rounded-xl bg-grc-800 text-grc-300 border border-grc-700">Cancel</button>
            <button type="submit" disabled={isSaving} className="px-5 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white font-semibold disabled:opacity-60">
              {isSaving ? 'Saving...' : formTarget === 'new' ? 'Create Risk Assessment' : 'Save Changes'}
            </button>
          </div>
        </form>
      </Modal>

      <RiskItemFormModal
        isOpen={!!itemEditor}
        item={itemEditor?.item}
        defaultAssessmentId={detail?.id}
        assessments={assessments}
        risks={risks}
        onClose={() => setItemEditor(null)}
        onSaved={() => { if (detail) refreshDetail(detail.id); load(); }}
      />
    </div>
  );
};
