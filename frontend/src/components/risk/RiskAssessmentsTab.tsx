import React, { useEffect, useMemo, useState } from 'react';
import { lockUnless } from '../../utils/access';
import { CalendarClock, CheckCircle2, ClipboardList, Edit, ListChecks, Plus, ShieldOff, Trash2 } from 'lucide-react';
import { MetricCard } from '../common/MetricCard';
import { DataTable, Column } from '../common/DataTable';
import { StatusBadge } from '../common/StatusBadge';
import { Modal } from '../common/Modal';
import { api } from '../../services/api';
import {
  Risk, RiskAssessmentExercise, RiskAssessmentExerciseStatus, RiskDeviation, RiskItem, RiskRating, RiskScoringFactor, RiskScoringMatrix,
} from '../../types';
import { useAuth } from '../../contexts/AuthContext';
import { activeRatings, ratingLabel } from '../../utils/riskScoring';
import { RiskRecordModal, RiskRecordKind } from './RiskRecordModal';
import { RiskExcelControls } from './RiskExcelControls';
import { InlineTitle, RiskRatingBadge } from './riskUi';
import {
  ASSESSMENT_TYPE_LABELS, ONGOING_ASSESSMENT_STATUSES, canDeleteRecords, canEditItems, canManageAssessments,
  dateValue, fieldClass, formatDate, isAssessmentOverdue, isItemOpen, labelClass, primaryButtonClass, todayKey,
} from './riskProgramme';

type AssessmentFilter = 'ongoing' | 'overdue' | 'completed' | 'all';

const STATUS_LABELS: Record<RiskAssessmentExerciseStatus, string> = {
  planned: 'Planned', in_progress: 'In Progress', under_review: 'Under Review', completed: 'Completed', cancelled: 'Cancelled',
};

const typeLabel = (type?: string | null) => (type ? ASSESSMENT_TYPE_LABELS[type] || type : '-');

const emptyForm = (leadAssessor = '') => ({
  title: '',
  assessment_type: '',
  system_name: '',
  business_owner: '',
  business_unit: '',
  lead_assessor: leadAssessor,
  start_date: todayKey(),
  target_end_date: '',
  completed_date: '',
  next_review_date: '',
  status: 'planned' as RiskAssessmentExerciseStatus,
  overall_rating: '',
  scenario_count: '',
  issue_count: '',
  exception_count: '',
  linked_issues: '',
  scope: '',
  methodology: '',
  summary: '',
});

const countText = (value?: number | null) => (value === null || value === undefined ? '' : String(value));

/** A count kept by hand, shown next to the count of linked records. */
const CountPair: React.FC<{ label: string; recorded?: number | null; linked?: number }> = ({ label, recorded, linked }) => (
  <div className="rounded-xl bg-grc-950 border border-grc-800 p-3">
    <p className="text-grc-400 uppercase text-[10px] font-semibold tracking-wide">{label}</p>
    <p className="text-white font-semibold mt-0.5">
      {recorded ?? '-'} <span className="text-grc-400 font-normal">recorded</span>
      {linked !== undefined && <> · {linked} <span className="text-grc-400 font-normal">linked</span></>}
    </p>
  </div>
);

export const RiskAssessmentsTab: React.FC<{
  risks: Risk[];
  matrix: RiskScoringMatrix | null;
  factors: RiskScoringFactor[];
  onDataChanged: () => void;
}> = ({ risks, matrix, factors, onDataChanged }) => {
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
  const [recordEditor, setRecordEditor] = useState<{ kind: RiskRecordKind; record: RiskItem | RiskDeviation | null; mode: 'view' | 'edit' } | null>(null);

  const canManage = canManageAssessments(user?.role);
  const canRaise = canEditItems(user?.role);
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

  const typeOptions = useMemo(
    () => [...new Set([...Object.values(ASSESSMENT_TYPE_LABELS), ...assessments.map(a => typeLabel(a.assessment_type))])].filter(t => t !== '-').sort(),
    [assessments]
  );

  const toggleFilter = (next: AssessmentFilter) => setFilter(current => (current === next ? 'all' : next));

  const openForm = (target: RiskAssessmentExercise | 'new') => {
    setFormError(null);
    setForm(target === 'new' ? emptyForm(user?.full_name) : {
      title: target.title,
      assessment_type: target.assessment_type ? typeLabel(target.assessment_type) : '',
      system_name: target.system_name || '',
      business_owner: target.business_owner || '',
      business_unit: target.business_unit || '',
      lead_assessor: target.lead_assessor,
      start_date: dateValue(target.start_date),
      target_end_date: dateValue(target.target_end_date),
      completed_date: dateValue(target.completed_date),
      next_review_date: dateValue(target.next_review_date),
      status: target.status,
      overall_rating: target.overall_rating || '',
      scenario_count: countText(target.scenario_count),
      issue_count: countText(target.issue_count),
      exception_count: countText(target.exception_count),
      linked_issues: target.linked_issues || '',
      scope: target.scope || '',
      methodology: target.methodology || '',
      summary: target.summary || '',
    });
    setFormTarget(target);
  };

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm(current => ({ ...current, [key]: value }));

  const saveForm = async (event: React.FormEvent) => {
    event.preventDefault();
    if (form.target_end_date && form.start_date && form.target_end_date < form.start_date) {
      setFormError('Target end date cannot be before the assessment date.');
      return;
    }
    setIsSaving(true);
    setFormError(null);
    try {
      // Friendly type labels are saved as the legacy keys they stand for; anything else as typed.
      const typeKey = Object.entries(ASSESSMENT_TYPE_LABELS).find(([, label]) => label === form.assessment_type)?.[0];
      const payload = {
        ...form,
        assessment_type: typeKey || form.assessment_type,
        completed_date: form.status === 'completed' ? (form.completed_date || todayKey()) : '',
      };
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
    const linked = (assessment.item_count || 0) + (assessment.linked_exception_count || 0);
    const note = linked ? ` Its ${linked} linked risk item(s) and exception(s) will be kept but unlinked.` : '';
    if (!window.confirm(`Delete risk assessment "${assessment.assessment_code} - ${assessment.title}"?${note}`)) return;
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

  const fetchRecord = async (kind: RiskRecordKind, id: string): Promise<RiskItem | RiskDeviation | undefined> => (
    kind === 'item'
      ? (await api.getRiskItems()).items.find((i: RiskItem) => i.id === id)
      : (await api.getDeviations()).deviations.find((d: RiskDeviation) => d.id === id)
  );

  /** The assessment detail lists exceptions in summary; open the full record. */
  const openException = async (id: string) => {
    try {
      const record = await fetchRecord('exception', id);
      if (record) setRecordEditor({ kind: 'exception', record, mode: 'view' });
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to load risk exception');
    }
  };

  const columns: Column<RiskAssessmentExercise>[] = ([
    { header: 'Assessment ID', accessor: a => <span className="font-mono font-bold text-brand-400 whitespace-nowrap">{a.assessment_code}</span>, sortValue: a => a.assessment_code },
    {
      header: 'Assessment Name',
      className: 'min-w-[180px] max-w-[280px]',
      accessor: a => (
        <div>
          <InlineTitle
            value={a.title}
            canEdit={canManage}
            onSave={async title => { await api.updateRiskAssessmentExercise(a.id, { title }); await load(); }}
          />
          <p className="text-[11px] text-grc-400">{typeLabel(a.assessment_type)}</p>
        </div>
      ),
      sortValue: a => a.title,
    },
    { header: 'System / Asset', accessor: a => a.system_name || <span className="text-grc-500">-</span>, sortValue: a => a.system_name || '' },
    { header: 'Business Owner', accessor: a => a.business_owner || <span className="text-grc-500">-</span>, sortValue: a => a.business_owner || '' },
    { header: 'Assessor', accessor: 'lead_assessor' },
    {
      header: 'Overall Rating',
      accessor: a => <RiskRatingBadge rating={a.overall_rating} matrix={matrix} />,
      sortValue: a => activeRatings(matrix).indexOf(a.overall_rating as RiskRating),
    },
    {
      header: 'Issues / Exceptions',
      accessor: a => (
        <div className="text-xs leading-snug whitespace-nowrap" title="Recorded count, with the number of linked records in brackets">
          <p><span className="font-mono font-semibold text-white">{a.issue_count ?? '-'}</span> <span className="text-grc-400">issues</span> <span className="text-grc-500">({a.item_count || 0} linked)</span></p>
          <p><span className="font-mono font-semibold text-white">{a.exception_count ?? '-'}</span> <span className="text-grc-400">exceptions</span> <span className="text-grc-500">({a.linked_exception_count || 0} linked)</span></p>
        </div>
      ),
      sortValue: a => a.issue_count ?? a.item_count ?? 0,
    },
    {
      header: 'Status',
      accessor: a => (
        <div className="flex flex-col items-start gap-1">
          <StatusBadge status={a.status} size="sm" />
          {isAssessmentOverdue(a) && <StatusBadge status="overdue" size="sm" />}
        </div>
      ),
      sortValue: a => a.status,
    },
    {
      header: 'Actions',
      className: 'whitespace-nowrap',
      sortable: false,
      accessor: a => (
        <div className="flex items-center gap-1.5" onClick={e => e.stopPropagation()}>
          <button onClick={() => openForm(a)} className="ui-button ui-button-icon ui-button-warning" title="Edit" {...lockUnless(canManage, 'Only Admin and GRC users can do this')}>
            <Edit className="w-3.5 h-3.5" />
          </button>
          <button onClick={() => deleteAssessment(a)} className="ui-button ui-button-icon ui-button-danger" title="Delete" {...lockUnless(canDelete, 'Only Admin and GRC users can do this')}>
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      ),
    },
  ] as Column<RiskAssessmentExercise>[]).map(column => ({ ...column, className: `!px-3 ${column.className || ''}` }));

  const filterLabels: Record<AssessmentFilter, string> = { ongoing: 'ongoing', overdue: 'overdue', completed: 'completed', all: '' };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-grc-700/80 pb-4">
        <div>
          <h3 className="font-bold text-base text-white">Risk Assessments</h3>
          <p className="text-xs text-grc-400">Risk assessments conducted in the organisation, and the risk items and exceptions each one raised.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <RiskExcelControls onImported={() => { load(); onDataChanged(); }} />
          <button onClick={() => openForm('new')} className={primaryButtonClass} {...lockUnless(canManage, 'Only Admin and GRC users can do this')}>
            <Plus className="w-4 h-4" /> New Risk Assessment
          </button>
        </div>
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
          searchPlaceholder="Search assessments by ID, name, system, owner, assessor..."
          searchKeys={['assessment_code', 'title', 'system_name', 'business_owner', 'lead_assessor', 'business_unit', 'assessment_type']}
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

      {/* Assessment detail with the risk items and exceptions it raised */}
      {detail && (
        <Modal
          isOpen
          onClose={() => setDetail(null)}
          title={`${detail.assessment_code}: ${detail.title}`}
          subtitle={`${typeLabel(detail.assessment_type)} • Assessor: ${detail.lead_assessor}`}
          maxWidth="5xl"
        >
          <div className="space-y-5 text-sm">
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <RiskRatingBadge rating={detail.overall_rating} matrix={matrix} size="md" />
              <StatusBadge status={detail.status} size="md" />
              {isAssessmentOverdue(detail) && <StatusBadge status="overdue" size="md" />}
              <button onClick={() => openForm(detail)} className="ml-auto ui-button ui-button-secondary" {...lockUnless(canManage, 'Only Admin and GRC users can do this')}><Edit className="w-3.5 h-3.5" /> Edit Assessment</button>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
              {[
                ['System / Asset', detail.system_name || '-'],
                ['Business Owner', detail.business_owner || '-'],
                ['Business Unit', detail.business_unit || '-'],
                ['Assessment Date', formatDate(detail.start_date)],
                ['Target End Date', formatDate(detail.target_end_date)],
                ['Completed Date', formatDate(detail.completed_date)],
                ['Next Review Date', formatDate(detail.next_review_date)],
                ['Overall Risk Rating', detail.overall_rating ? ratingLabel(detail.overall_rating, matrix) : '-'],
              ].map(([label, value]) => (
                <div key={label} className="rounded-xl bg-grc-950 border border-grc-800 p-3">
                  <p className="text-grc-400 uppercase text-[10px] font-semibold tracking-wide">{label}</p>
                  <p className="text-white font-semibold mt-0.5">{value}</p>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <CountPair label="No. of Scenarios" recorded={detail.scenario_count} />
              <CountPair label="No. of Issues Raised" recorded={detail.issue_count} linked={detail.items?.length || 0} />
              <CountPair label="No. of Exceptions" recorded={detail.exception_count} linked={detail.exceptions?.length || 0} />
            </div>
            {[['Linked Issues', detail.linked_issues], ['Scope', detail.scope], ['Methodology', detail.methodology], ['Summary / Conclusion', detail.summary]].map(([label, value]) => value ? (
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
                {canRaise && (
                  <button onClick={() => setRecordEditor({ kind: 'item', record: null, mode: 'edit' })} className={primaryButtonClass}><Plus className="w-3.5 h-3.5" /> Raise Risk Item</button>
                )}
              </div>
              {detail.items?.length ? (
                <div className="space-y-2">
                  {detail.items.map(item => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setRecordEditor({ kind: 'item', record: item, mode: 'view' })}
                      className="w-full text-left p-3 rounded-xl border border-grc-700 bg-grc-800/50 hover:bg-grc-800 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-xs"><span className="font-mono text-brand-400 font-bold">{item.item_code}</span> <span className="text-white font-semibold">{item.title}</span></p>
                        <p className="text-[11px] text-grc-400">
                          Owner: {item.owner}{item.system_name ? ` • ${item.system_name}` : ''} • {isItemOpen(item) ? `Remediation ${formatDate(item.remediation_date || item.due_date)}` : `Closed ${formatDate(item.closed_date)}`}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <RiskRatingBadge rating={item.current_rating || item.severity} score={item.current_score} matrix={matrix} />
                        <StatusBadge status={item.is_overdue ? 'overdue' : item.status} size="sm" />
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-grc-400 p-4 rounded-xl border border-dashed border-grc-700 text-center">No risk items are linked to this assessment yet.</p>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold uppercase text-grc-300">Risk Exceptions Raised ({detail.exceptions?.length || 0})</p>
                {canRaise && (
                  <button onClick={() => setRecordEditor({ kind: 'exception', record: null, mode: 'edit' })} className="ui-button ui-button-secondary"><ShieldOff className="w-3.5 h-3.5" /> Raise Risk Exception</button>
                )}
              </div>
              {detail.exceptions?.length ? (
                <div className="space-y-2">
                  {detail.exceptions.map(exception => (
                    <button
                      key={exception.id}
                      type="button"
                      onClick={() => openException(exception.id)}
                      className="w-full text-left p-3 rounded-xl border border-grc-700 bg-grc-800/50 hover:bg-grc-800 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-xs"><span className="font-mono text-brand-400 font-bold">{exception.deviation_code}</span> <span className="text-white font-semibold">{exception.title || exception.system_name}</span></p>
                        <p className="text-[11px] text-grc-400">Owner: {exception.risk_owner || '-'}{exception.system_name ? ` • ${exception.system_name}` : ''}</p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <RiskRatingBadge rating={exception.current_rating} score={exception.current_score} matrix={matrix} />
                        <StatusBadge status={exception.status} size="sm" />
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-grc-400 p-4 rounded-xl border border-dashed border-grc-700 text-center">No risk exceptions are linked to this assessment yet.</p>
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
        subtitle="The assessment record as kept in the Risk Assessment sheet"
        maxWidth="4xl"
      >
        <form onSubmit={saveForm} className="space-y-4 text-xs">
          {formError && <div className="theme-feedback-error rounded-xl p-3">{formError}</div>}
          <div>
            <label className={labelClass}>Assessment Name</label>
            <input required value={form.title} onChange={e => set('title', e.target.value)} placeholder="e.g. FY2026 Annual IT Risk Assessment" className={fieldClass} />
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div>
              <label className={labelClass}>System / Asset</label>
              <input value={form.system_name} onChange={e => set('system_name', e.target.value)} className={fieldClass} />
            </div>
            <div>
              <label className={labelClass}>Business Owner</label>
              <input value={form.business_owner} onChange={e => set('business_owner', e.target.value)} className={fieldClass} />
            </div>
            <div>
              <label className={labelClass}>Assessment Type</label>
              <input list="assessment-types" value={form.assessment_type} onChange={e => set('assessment_type', e.target.value)} className={fieldClass} />
              <datalist id="assessment-types">{typeOptions.map(t => <option key={t} value={t} />)}</datalist>
            </div>
            <div>
              <label className={labelClass}>Assessor</label>
              <input required value={form.lead_assessor} onChange={e => set('lead_assessor', e.target.value)} className={fieldClass} />
            </div>
            <div>
              <label className={labelClass}>Assessment Date</label>
              <input type="date" value={form.start_date} onChange={e => set('start_date', e.target.value)} className={fieldClass} />
            </div>
            <div>
              <label className={labelClass}>Target End Date</label>
              <input type="date" value={form.target_end_date} min={form.start_date || undefined} onChange={e => set('target_end_date', e.target.value)} className={fieldClass} />
            </div>
            <div>
              <label className={labelClass}>Next Review Date</label>
              <input type="date" value={form.next_review_date} onChange={e => set('next_review_date', e.target.value)} className={fieldClass} />
            </div>
            <div>
              <label className={labelClass}>Business Unit</label>
              <input value={form.business_unit} onChange={e => set('business_unit', e.target.value)} className={fieldClass} />
            </div>
            <div>
              <label className={labelClass}>Status</label>
              <select value={form.status} onChange={e => set('status', e.target.value as RiskAssessmentExerciseStatus)} className={fieldClass}>
                {(Object.keys(STATUS_LABELS) as RiskAssessmentExerciseStatus[]).map(key => <option key={key} value={key}>{STATUS_LABELS[key]}</option>)}
              </select>
            </div>
            {form.status === 'completed' && (
              <div>
                <label className={labelClass}>Completed Date</label>
                <input type="date" value={form.completed_date || todayKey()} onChange={e => set('completed_date', e.target.value)} className={fieldClass} />
              </div>
            )}
            <div>
              <label className={labelClass}>Overall Risk Rating</label>
              <select value={form.overall_rating} onChange={e => set('overall_rating', e.target.value)} className={fieldClass}>
                <option value="">-</option>
                {activeRatings(matrix).map(r => <option key={r} value={r}>{ratingLabel(r, matrix)}</option>)}
              </select>
            </div>
          </div>
          <div className="rounded-xl border border-grc-700 p-3 space-y-2">
            <p className="text-[11px] text-grc-400">
              Counts recorded for the assessment. They are kept as entered, next to the number of risk items and exceptions linked in the app,
              because not every issue raised may be recorded as a risk item.
            </p>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className={labelClass}>No. of Scenarios</label>
                <input type="number" min={0} value={form.scenario_count} onChange={e => set('scenario_count', e.target.value)} className={fieldClass} />
              </div>
              <div>
                <label className={labelClass}>No. of Issues Raised</label>
                <input type="number" min={0} value={form.issue_count} onChange={e => set('issue_count', e.target.value)} className={fieldClass} />
              </div>
              <div>
                <label className={labelClass}>No. of Exceptions</label>
                <input type="number" min={0} value={form.exception_count} onChange={e => set('exception_count', e.target.value)} className={fieldClass} />
              </div>
            </div>
            <div>
              <label className={labelClass}>Linked Issues</label>
              <textarea rows={2} value={form.linked_issues} onChange={e => set('linked_issues', e.target.value)} placeholder="References to issues not recorded as risk items" className={fieldClass} />
            </div>
          </div>
          <div>
            <label className={labelClass}>Scope</label>
            <textarea rows={2} value={form.scope} onChange={e => set('scope', e.target.value)} className={fieldClass} />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>Methodology</label>
              <textarea rows={2} value={form.methodology} onChange={e => set('methodology', e.target.value)} className={fieldClass} />
            </div>
            <div>
              <label className={labelClass}>Summary / Conclusion</label>
              <textarea rows={2} value={form.summary} onChange={e => set('summary', e.target.value)} className={fieldClass} />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setFormTarget(null)} className="ui-button ui-button-secondary">Cancel</button>
            <button type="submit" disabled={isSaving} className="ui-button ui-button-primary">
              {isSaving ? 'Saving...' : formTarget === 'new' ? 'Create Risk Assessment' : 'Save Changes'}
            </button>
          </div>
        </form>
      </Modal>

      {recordEditor && (
        <RiskRecordModal
          kind={recordEditor.kind}
          record={recordEditor.record}
          initialMode={recordEditor.mode}
          matrix={matrix}
          factors={factors}
          risks={risks}
          assessments={assessments}
          defaultAssessmentId={detail?.id}
          onClose={() => setRecordEditor(null)}
          onSaved={async id => {
            if (detail) await refreshDetail(detail.id);
            load();
            onDataChanged();
            if (id && recordEditor.record) {
              const fresh = await fetchRecord(recordEditor.kind, id);
              if (fresh) setRecordEditor(current => (current ? { ...current, record: fresh } : current));
            }
          }}
        />
      )}
    </div>
  );
};
