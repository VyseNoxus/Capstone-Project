import React, { useMemo, useState } from 'react';
import { CalendarClock, CheckCircle2, Clock3, Download, Edit, ExternalLink, FileText, History, Link2, Plus, RotateCcw, Send, ShieldAlert, Trash2, Upload } from 'lucide-react';
import { api, downloadAuthenticatedFile } from '../../services/api';
import { DataTable, Column } from '../common/DataTable';
import { MetricCard } from '../common/MetricCard';
import { Modal } from '../common/Modal';
import { StatusBadge } from '../common/StatusBadge';
import { ClausePicker } from '../compliance/ClausePicker';
import { READ_ONLY_MESSAGE, lockUnless } from '../../utils/access';

/**
 * Evidence Register: each entry is a standing evidence requirement (for example "Firewall logs,
 * yearly, IT Ops"). Each period it must cover is submitted in turn; submitted periods stay as history
 * so next year's owner can see exactly what was handed over last time.
 */

interface EvidenceRegisterProps {
  evidence: any[];
  metrics: Record<string, number>;
  users: any[];
  documents: any[];
  controls: any[];
  canEdit: boolean;
  isAdmin: boolean;
  onChanged: () => void;
}

export const FREQUENCY_OPTIONS: Array<[string, string]> = [
  ['', 'One-off'], ['monthly', 'Monthly'], ['quarterly', 'Quarterly'], ['semi_annually', 'Every 6 months'], ['annually', 'Yearly']
];
const FREQUENCY_MONTHS: Record<string, number> = { monthly: 1, quarterly: 3, semi_annually: 6, annually: 12 };
export const frequencyLabel = (value?: string | null) =>
  value === 'ad_hoc' ? 'Ad hoc' : (FREQUENCY_OPTIONS.find(([key]) => key === (value || ''))?.[1] || value || 'One-off');

const STATUS_LABELS: Record<string, string> = {
  up_to_date: 'Up to date', due_soon: 'Due soon', overdue: 'Overdue', awaiting: 'Not yet submitted', archived: 'Archived'
};

// Dates arrive as ISO strings; read the calendar date only, so time zones never shift the day.
const dayOf = (value: any) => (value ? String(value).slice(0, 10) : '');
const asLocalDate = (value: any) => new Date(`${dayOf(value)}T00:00:00`);
const formatDate = (value: any) => (value ? asLocalDate(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const monthYear = (value: any) => asLocalDate(value).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
export const periodLabel = (start: any, end: any) => {
  if (!end) return start ? `From ${formatDate(start)}` : '—';
  if (!start || dayOf(start) === dayOf(end)) return formatDate(end);
  return monthYear(start) === monthYear(end) ? monthYear(end) : `${monthYear(start)} – ${monthYear(end)}`;
};
const daysUntil = (value: any) => Math.round((asLocalDate(value).getTime() - asLocalDate(new Date().toISOString()).getTime()) / 86400000);
const dueText = (value: any) => {
  if (!value) return '';
  const days = daysUntil(value);
  if (days < 0) return `${-days} day${days === -1 ? '' : 's'} overdue`;
  if (days === 0) return 'due today';
  return `due in ${days} day${days === 1 ? '' : 's'}`;
};
/** End of a period that starts on `start` and lasts the frequency's number of months. */
const periodEndFor = (start: string, frequency: string) => {
  const months = FREQUENCY_MONTHS[frequency];
  if (!start || !months) return '';
  const date = asLocalDate(start);
  date.setMonth(date.getMonth() + months);
  date.setDate(date.getDate() - 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

const emptyRequirement = () => ({
  name: '', evidence_type: '', owner_id: '', refresh_frequency: 'annually', document_id: '', description: '',
  period_start: '', period_end: '', due_date: '', control_ids: [] as string[], requirement_ids: [] as string[]
});
const emptySubmission = () => ({ external_link: '', document_id: '', notes: '' });

const Field: React.FC<{ label: string; hint?: string; children: React.ReactNode; wide?: boolean }> = ({ label, hint, children, wide }) => (
  <label className={`block text-grc-300 ${wide ? 'sm:col-span-2' : ''}`}>
    <span className="text-xs font-medium">{label}</span>
    <div className="mt-1">{children}</div>
    {hint && <span className="mt-1 block text-[11px] text-grc-500">{hint}</span>}
  </label>
);
/** Tick the controls this evidence proves; searchable because a library can hold hundreds. */
const ControlChecklist: React.FC<{ controls: any[]; value: string[]; onChange: (ids: string[]) => void }> = ({ controls, value, onChange }) => {
  const [search, setSearch] = useState('');
  const term = search.trim().toLowerCase();
  const shown = controls.filter(control => !term || `${control.control_code} ${control.control_name} ${control.control_category || ''}`.toLowerCase().includes(term));
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter(item => item !== id) : [...value, id]);
  return (
    <div className="space-y-2 text-xs">
      <input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search controls" className="input w-full" aria-label="Search controls" />
      <div className="max-h-40 overflow-y-auto rounded-lg border border-grc-700" role="group" aria-label="Controls">
        {shown.length === 0 && <p className="p-2.5 text-grc-400">{controls.length ? 'No controls match.' : 'No controls in the library yet.'}</p>}
        {shown.map(control => (
          <label key={control.id} className={`flex cursor-pointer items-start gap-2 border-b border-grc-800 px-2.5 py-1.5 last:border-b-0 hover:bg-grc-800/60 ${value.includes(control.id) ? 'bg-brand-500/10' : ''}`}>
            <input type="checkbox" className="mt-0.5" checked={value.includes(control.id)} onChange={() => toggle(control.id)} />
            <span className="min-w-0"><span className="font-mono font-semibold text-grc-100">{control.control_code}</span> <span className="text-grc-200">{control.control_name}</span>
              {control.frameworks?.length > 0 && <span className="text-grc-500"> · {control.frameworks.join(', ')}</span>}</span>
          </label>
        ))}
      </div>
      <p className="text-grc-400">{value.length} control{value.length === 1 ? '' : 's'} selected. The evidence also counts for every clause these controls are mapped to.</p>
    </div>
  );
};

const ErrorBanner: React.FC<{ message: string }> = ({ message }) =>
  message ? <p className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-300" role="alert">{message}</p> : null;

export const EvidenceRegister: React.FC<EvidenceRegisterProps> = ({ evidence, metrics, users, documents, controls, canEdit, isAdmin, onChanged }) => {
  const [statusFilter, setStatusFilter] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<any>(emptyRequirement());
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const [detail, setDetail] = useState<any>(null);
  const [detailError, setDetailError] = useState('');
  const [submission, setSubmission] = useState<any>(emptySubmission());
  const [submissionFile, setSubmissionFile] = useState<File | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [periodForm, setPeriodForm] = useState<any>(null); // editing or opening a period
  const [confirmReopen, setConfirmReopen] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<any>(null);

  const locked = lockUnless(canEdit, READ_ONLY_MESSAGE);
  const rows = useMemo(() => (statusFilter ? evidence.filter(item => item.status === statusFilter) : evidence), [evidence, statusFilter]);

  // ---- requirement create / edit ----
  const openCreate = () => { setEditingId(null); setForm(emptyRequirement()); setUploadClause({}); setFormError(''); setFormOpen(true); };
  const [uploadClause, setUploadClause] = useState<Record<string, string>>({});
  const openEdit = async (item: any) => {
    // Links come with the full record, not the list row.
    let full = item;
    if (!item.controls) { try { full = await api.getEvidenceItem(item.id); } catch { full = { ...item, controls: [], clauses: [] }; } }
    setEditingId(item.id);
    setForm({
      name: full.name || '', evidence_type: full.evidence_type || '', owner_id: full.owner_id || '',
      refresh_frequency: full.refresh_frequency || '', document_id: full.document_id || '', description: full.description || '',
      control_ids: (full.controls || []).map((control: any) => control.id),
      requirement_ids: [...new Set<string>((full.clauses || []).filter((clause: any) => clause.is_direct).map((clause: any) => clause.id))]
    });
    setUploadClause(full.requirement_id ? { [full.requirement_id]: 'The evidence was uploaded on this clause, so it stays linked' } : {});
    setFormError(''); setFormOpen(true);
  };
  const updateForm = (changes: any) => {
    const next = { ...form, ...changes };
    // Fill in the period end from the start and frequency until the user sets it themselves.
    if (!editingId && ('period_start' in changes || 'refresh_frequency' in changes)) {
      const suggested = periodEndFor(next.period_start, next.refresh_frequency);
      const previousSuggestion = periodEndFor(form.period_start, form.refresh_frequency);
      if (suggested && (!form.period_end || form.period_end === previousSuggestion)) next.period_end = suggested;
    }
    setForm(next);
  };
  const saveForm = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true); setFormError('');
    try {
      if (editingId) {
        await api.updateReusableEvidence(editingId, {
          name: form.name, evidence_type: form.evidence_type, owner_id: form.owner_id, refresh_frequency: form.refresh_frequency,
          document_id: form.document_id, description: form.description, control_ids: form.control_ids, requirement_ids: form.requirement_ids
        });
        if (detail?.id === editingId) setDetail(await api.getEvidenceItem(editingId));
      } else {
        const created = await api.createReusableEvidence(form);
        setDetail(created);
      }
      setFormOpen(false);
      onChanged();
    } catch (error: any) {
      setFormError(error?.message || 'Could not save the evidence.');
    } finally { setSaving(false); }
  };

  // ---- detail ----
  const openDetail = async (item: any) => {
    setDetailError(''); setSubmission(emptySubmission()); setSubmissionFile(null); setPeriodForm(null); setConfirmReopen(null);
    try { setDetail(await api.getEvidenceItem(item.id)); } catch (error: any) { setDetailError(error?.message || 'Could not open the evidence.'); setDetail({ ...item, periods: [], controls: [], clauses: [] }); }
  };
  const refreshDetail = async (fresh?: any) => {
    setDetail(fresh || await api.getEvidenceItem(detail.id));
    onChanged();
  };
  const run = async (action: () => Promise<any>) => {
    setSaving(true); setDetailError('');
    try { await refreshDetail(await action()); return true; }
    catch (error: any) { setDetailError(error?.message || 'Something went wrong.'); return false; }
    finally { setSaving(false); }
  };

  const openPeriod = detail?.periods?.find((period: any) => period.status === 'pending');
  const history = (detail?.periods || []).filter((period: any) => period.status === 'submitted');
  const lastSubmission = history[0];

  const submitPeriod = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!openPeriod) return;
    const data = new FormData();
    if (submissionFile) data.append('file', submissionFile);
    Object.entries(submission).forEach(([key, value]) => { if (value) data.append(key, String(value)); });
    const ok = await run(() => api.submitEvidencePeriod(detail.id, openPeriod.id, data));
    if (ok) { setSubmission(emptySubmission()); setSubmissionFile(null); setFileInputKey(key => key + 1); }
  };
  const savePeriod = async (event: React.FormEvent) => {
    event.preventDefault();
    const ok = await run(() => periodForm.id
      ? api.updateEvidencePeriod(detail.id, periodForm.id, periodForm)
      : api.openEvidencePeriod(detail.id, periodForm));
    if (ok) setPeriodForm(null);
  };
  // Clauses of the open record grouped by framework; a clause reached several ways is listed once.
  const clauseGroups = useMemo(() => {
    const groups = new Map<string, Map<string, any>>();
    (detail?.clauses || []).forEach((clause: any) => {
      const key = `${clause.framework_code} - ${clause.framework_name || ''}`.replace(/ - $/, '');
      const group = groups.get(key) || new Map<string, any>();
      const existing = group.get(clause.id);
      const routes = [...(existing?.routes || []), clause.via_control_code ? `via ${clause.via_control_code}` : clause.is_upload_clause ? 'uploaded on clause' : 'linked directly'];
      group.set(clause.id, { ...clause, routes: [...new Set(routes)] });
      groups.set(key, group);
    });
    return [...groups.entries()].map(([framework, clauses]) => [framework, [...clauses.values()]] as [string, any[]]);
  }, [detail]);
  const download = (period: any) =>
    downloadAuthenticatedFile(api.getEvidencePeriodDownloadUrl(detail.id, period.id), period.file_name || 'evidence')
      .catch((error: any) => setDetailError(error?.message || 'Download failed.'));

  const confirmDelete = async () => {
    setSaving(true);
    try {
      await api.deleteEvidence(pendingDelete.id);
      if (detail?.id === pendingDelete.id) setDetail(null);
      setPendingDelete(null);
      onChanged();
    } catch (error: any) {
      setPendingDelete({ ...pendingDelete, error: error?.message || 'Delete failed.' });
    } finally { setSaving(false); }
  };

  const columns: Column<any>[] = [
    {
      header: 'Evidence', accessor: item => (
        <div>
          <p className="font-medium text-white">{item.name}</p>
          <p className="text-xs text-grc-400">
            {item.evidence_type || 'General evidence'}
            {item.requirement_clause && <> · uploaded on {item.requirement_framework} {item.requirement_clause}</>}
          </p>
        </div>
      ), sortValue: item => item.name
    },
    { header: 'Owner', accessor: item => item.owner_name || item.owner || '—' },
    { header: 'Repeats', accessor: item => frequencyLabel(item.refresh_frequency) },
    {
      header: 'Next due', accessor: item => item.open_due_date ? (
        <div>
          <p className="text-grc-200">{formatDate(item.open_due_date)}</p>
          <p className={`text-xs ${item.status === 'overdue' ? 'text-rose-400' : 'text-grc-400'}`}>
            {periodLabel(item.open_period_start, item.open_period_end)} · {dueText(item.open_due_date)}
          </p>
        </div>
      ) : <span className="text-grc-500">Nothing open</span>, sortValue: item => dayOf(item.open_due_date) || '9999'
    },
    {
      header: 'Last submitted', accessor: item => item.last_submitted_at ? (
        <div>
          <p className="text-grc-200">{formatDate(item.last_submitted_at)}</p>
          <p className="text-xs text-grc-400">covers {periodLabel(item.last_period_start, item.last_period_end)}</p>
        </div>
      ) : <span className="text-grc-500">Never</span>, sortValue: item => dayOf(item.last_submitted_at)
    },
    { header: 'Status', accessor: item => <StatusBadge status={item.status} size="sm" />, sortValue: item => item.status },
    {
      header: 'Supports', accessor: item => (
        <div className="text-xs">
          <p className="text-grc-300">{item.linked_controls || 0} control{item.linked_controls === 1 ? '' : 's'} · {item.linked_clauses || 0} clause{item.linked_clauses === 1 ? '' : 's'}</p>
          {item.frameworks?.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-1">
              {item.frameworks.map((code: string) => <span key={code} className="rounded border border-grc-600 px-1.5 py-0.5 text-[10px] font-mono text-grc-300">{code}</span>)}
            </div>
          )}
        </div>
      ), sortable: false
    },
    {
      header: 'Actions', sortable: false, accessor: (item: any) => (
        <div className="flex items-center justify-end gap-1.5">
          <button type="button" onClick={event => { event.stopPropagation(); openEdit(item); }} className="ui-button ui-button-icon ui-button-warning" title="Edit evidence" aria-label="Edit evidence" {...locked}><Edit className="w-3.5 h-3.5" /></button>
          <button type="button" onClick={event => { event.stopPropagation(); setPendingDelete(item); }} className="ui-button ui-button-icon ui-button-danger" title="Delete evidence" aria-label="Delete evidence" {...locked}><Trash2 className="w-3.5 h-3.5" /></button>
        </div>
      )
    }
  ];

  const metricCard = (key: string, title: string, icon: any, variant: any) => (
    <button type="button" onClick={() => setStatusFilter(statusFilter === key ? '' : key)} aria-pressed={statusFilter === key}
      className={`text-left rounded-xl transition ${statusFilter === key ? 'ring-2 ring-brand-500' : ''}`}>
      <MetricCard title={title} value={metrics[key] || 0} icon={icon} variant={variant} />
    </button>
  );

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {metricCard('up_to_date', 'Up to date', CheckCircle2, 'success')}
        {metricCard('due_soon', 'Due in 30 days', Clock3, 'warning')}
        {metricCard('overdue', 'Overdue', ShieldAlert, 'danger')}
        {metricCard('awaiting', 'Not yet submitted', CalendarClock, 'brand')}
      </div>

      <DataTable
        columns={columns}
        data={rows}
        onRowClick={openDetail}
        searchPlaceholder="Search evidence..."
        searchKeys={['name', 'evidence_type', 'owner_name']}
        actions={<>
          <select aria-label="Filter by status" value={statusFilter} onChange={event => setStatusFilter(event.target.value)} className="input text-xs py-2">
            <option value="">All statuses</option>
            {Object.entries(STATUS_LABELS).filter(([key]) => key !== 'archived').map(([key, text]) => <option key={key} value={key}>{text}</option>)}
          </select>
          <button onClick={openCreate} className="px-3 py-2 rounded-lg bg-brand-600 text-white text-xs font-semibold flex items-center gap-1 disabled:cursor-not-allowed disabled:opacity-45" {...locked}><Plus className="w-4 h-4" /> Add Evidence</button>
        </>}
        emptyMessage={statusFilter ? 'No evidence with this status.' : 'No evidence requirements yet. Add one for each piece of proof you hand to auditors, such as firewall logs or access review sign-offs.'}
      />

      {/* Create / edit requirement */}
      <Modal isOpen={formOpen} onClose={() => setFormOpen(false)} title={editingId ? 'Edit Evidence' : 'Add Evidence'} maxWidth="4xl"
        subtitle={editingId ? 'Period dates and submissions are managed from the evidence itself.' : 'Describe what must be produced and for which period. You submit the proof afterwards.'}>
        <form onSubmit={saveForm} className="space-y-4 text-sm">
          <ErrorBanner message={formError} />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Evidence name *" wide>
              <input required value={form.name} placeholder="e.g. Firewall logs" onChange={event => updateForm({ name: event.target.value })} className="w-full input" />
            </Field>
            <Field label="Evidence type">
              <input value={form.evidence_type} placeholder="e.g. Log export, Sign-off, Report" onChange={event => updateForm({ evidence_type: event.target.value })} className="w-full input" />
            </Field>
            <Field label="Owner">
              <select value={form.owner_id} onChange={event => updateForm({ owner_id: event.target.value })} className="w-full input">
                <option value="">{editingId ? 'Unassigned' : 'Me (default)'}</option>
                {users.map(person => <option key={person.id} value={person.id}>{person.full_name}</option>)}
              </select>
            </Field>
            <Field label="Repeats" hint="When a period is submitted, the next one opens automatically.">
              <select value={form.refresh_frequency} onChange={event => updateForm({ refresh_frequency: event.target.value })} className="w-full input">
                {FREQUENCY_OPTIONS.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
                {form.refresh_frequency === 'ad_hoc' && <option value="ad_hoc">Ad hoc</option>}
              </select>
            </Field>
            <Field label="Reference document" hint="The policy or procedure that requires this evidence (optional).">
              <select value={form.document_id} onChange={event => updateForm({ document_id: event.target.value })} className="w-full input">
                <option value="">None</option>
                {documents.map(document => <option key={document.id} value={document.id}>{document.document_number} - {document.title}</option>)}
              </select>
            </Field>
          </div>

          {!editingId && (
            <fieldset className="rounded-xl border border-grc-700 p-3 space-y-3">
              <legend className="px-1 text-xs font-semibold text-grc-200">First period to cover</legend>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Field label="Period start"><input type="date" value={form.period_start} onChange={event => updateForm({ period_start: event.target.value })} className="w-full input" /></Field>
                <Field label="Period end *"><input type="date" required value={form.period_end} onChange={event => updateForm({ period_end: event.target.value })} className="w-full input" /></Field>
                <Field label="Due date" hint="Blank = 30 days after the period ends."><input type="date" value={form.due_date} onChange={event => updateForm({ due_date: event.target.value })} className="w-full input" /></Field>
              </div>
            </fieldset>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <fieldset className="min-w-0 space-y-1">
              <legend className="text-xs font-semibold text-grc-200">Proves controls</legend>
              <ControlChecklist controls={controls} value={form.control_ids} onChange={ids => updateForm({ control_ids: ids })} />
            </fieldset>
            <fieldset className="min-w-0 space-y-1">
              <legend className="text-xs font-semibold text-grc-200">Supports clauses directly</legend>
              <ClausePicker value={form.requirement_ids} onChange={ids => updateForm({ requirement_ids: ids })} locked={uploadClause}
                hint="Clauses in any framework that this evidence proves on its own, in addition to those of its controls." />
            </fieldset>
          </div>

          <Field label="Description" wide>
            <textarea rows={3} value={form.description} placeholder="What exactly must be produced, and from which system" onChange={event => updateForm({ description: event.target.value })} className="w-full input" />
          </Field>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setFormOpen(false)} className="ui-button ui-button-secondary">Cancel</button>
            <button type="submit" disabled={saving} className="ui-button ui-button-primary">{saving ? 'Saving...' : editingId ? 'Save Changes' : 'Add Evidence'}</button>
          </div>
        </form>
      </Modal>

      {/* Detail: open period, submit, history */}
      <Modal isOpen={!!detail && !formOpen && !pendingDelete} onClose={() => setDetail(null)} title={detail?.name || ''} maxWidth="4xl"
        subtitle={detail ? `${detail.evidence_type || 'General evidence'} · Repeats: ${frequencyLabel(detail.refresh_frequency)} · Owner: ${detail.owner_name || detail.owner || 'Unassigned'}` : ''}>
        {detail && (
          <div className="space-y-5 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={detail.status} size="sm" />
              <span className="text-grc-400">{detail.submitted_count || 0} submission{detail.submitted_count === 1 ? '' : 's'} on record</span>
              {detail.document_title && <span className="text-grc-400">· Reference: {detail.document_number} {detail.document_title}</span>}
              <div className="ml-auto flex gap-2">
                <button type="button" onClick={() => openEdit(detail)} className="ui-button ui-button-warning" {...locked}><Edit className="w-3.5 h-3.5" /> Edit</button>
                <button type="button" onClick={() => setPendingDelete(detail)} className="ui-button ui-button-danger" {...locked}><Trash2 className="w-3.5 h-3.5" /> Delete</button>
              </div>
            </div>
            {detail.description && <p className="text-grc-300">{detail.description}</p>}
            <ErrorBanner message={detailError} />

            {/* Open period */}
            <section className="rounded-xl border border-grc-700 bg-grc-900/40 p-4 space-y-3" aria-labelledby="open-period-heading">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h4 id="open-period-heading" className="font-semibold text-white">
                    {openPeriod ? `Current period: ${periodLabel(openPeriod.period_start, openPeriod.period_end)}` : 'No period open'}
                  </h4>
                  {openPeriod && (
                    <p className={`text-xs mt-0.5 ${daysUntil(openPeriod.due_date) < 0 ? 'text-rose-400' : 'text-grc-400'}`}>
                      Due {formatDate(openPeriod.due_date)} ({dueText(openPeriod.due_date)})
                    </p>
                  )}
                </div>
                {!periodForm && (
                  openPeriod
                    ? <button type="button" onClick={() => setPeriodForm({ id: openPeriod.id, period_start: dayOf(openPeriod.period_start), period_end: dayOf(openPeriod.period_end), due_date: dayOf(openPeriod.due_date) })} className="ui-button ui-button-secondary text-xs" {...locked}><CalendarClock className="w-3.5 h-3.5" /> Change dates</button>
                    : <button type="button" onClick={() => setPeriodForm({ period_start: '', period_end: '', due_date: '' })} className="ui-button ui-button-secondary text-xs" {...locked}><Plus className="w-3.5 h-3.5" /> Open a new period</button>
                )}
              </div>

              {periodForm && (
                <form onSubmit={savePeriod} className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
                  <Field label="Period start"><input type="date" value={periodForm.period_start} onChange={event => setPeriodForm({ ...periodForm, period_start: event.target.value })} className="w-full input" /></Field>
                  <Field label="Period end *"><input type="date" required value={periodForm.period_end} onChange={event => setPeriodForm({ ...periodForm, period_end: event.target.value })} className="w-full input" /></Field>
                  <Field label="Due date"><input type="date" value={periodForm.due_date} onChange={event => setPeriodForm({ ...periodForm, due_date: event.target.value })} className="w-full input" /></Field>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => setPeriodForm(null)} className="ui-button ui-button-secondary">Cancel</button>
                    <button type="submit" disabled={saving} className="ui-button ui-button-primary">Save</button>
                  </div>
                </form>
              )}

              {openPeriod && lastSubmission && (
                <div className="rounded-lg border border-grc-700/70 bg-grc-950/40 px-3 py-2 text-xs text-grc-300">
                  <span className="font-semibold text-grc-200">Last time ({periodLabel(lastSubmission.period_start, lastSubmission.period_end)}):</span>{' '}
                  {lastSubmission.file_name && <button type="button" onClick={() => download(lastSubmission)} className="text-brand-400 hover:underline">{lastSubmission.file_name}</button>}
                  {lastSubmission.external_link && <> {lastSubmission.file_name && '· '}<a href={lastSubmission.external_link} target="_blank" rel="noreferrer" className="text-brand-400 hover:underline">link</a></>}
                  {lastSubmission.document_title && <> · {lastSubmission.document_number} {lastSubmission.document_title}</>}
                  {' '}— submitted {formatDate(lastSubmission.submitted_at)} by {lastSubmission.submitted_by_name || 'unknown'}
                  {lastSubmission.notes && <span className="block text-grc-400 mt-0.5">“{lastSubmission.notes}”</span>}
                </div>
              )}

              {openPeriod && (
                <form onSubmit={submitPeriod} className="space-y-2">
                  <fieldset disabled={!canEdit} className="space-y-2 disabled:opacity-60" title={canEdit ? undefined : READ_ONLY_MESSAGE}>
                  <p className="text-xs text-grc-400">Attach at least one: a file, a link, or a document from Document Tracking.</p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <Field label="File">
                      <input key={fileInputKey} type="file" onChange={event => setSubmissionFile(event.target.files?.[0] || null)} className="w-full text-xs text-grc-300 file:mr-2 file:rounded-md file:border-0 file:bg-grc-700 file:px-2 file:py-1.5 file:text-grc-100" />
                    </Field>
                    <Field label="Link">
                      <input type="url" placeholder="https://..." value={submission.external_link} onChange={event => setSubmission({ ...submission, external_link: event.target.value })} className="w-full input" />
                    </Field>
                    <Field label="Document">
                      <select value={submission.document_id} onChange={event => setSubmission({ ...submission, document_id: event.target.value })} className="w-full input">
                        <option value="">None</option>
                        {documents.map(document => <option key={document.id} value={document.id}>{document.document_number} - {document.title}</option>)}
                      </select>
                    </Field>
                  </div>
                  <Field label="Notes">
                    <input value={submission.notes} placeholder="e.g. Exported from FortiAnalyzer, covers both data centres" onChange={event => setSubmission({ ...submission, notes: event.target.value })} className="w-full input" />
                  </Field>
                  <div className="flex justify-end">
                    <button type="submit" disabled={saving || !canEdit} className="ui-button ui-button-primary"><Send className="w-3.5 h-3.5" /> {saving ? 'Submitting...' : `Submit for ${periodLabel(openPeriod.period_start, openPeriod.period_end)}`}</button>
                  </div>
                  </fieldset>
                </form>
              )}
              {!openPeriod && !periodForm && (
                <p className="text-xs text-grc-400">This evidence is one-off, so no further period opens automatically. Open a new period if it is needed again.</p>
              )}
            </section>

            {/* Supports */}
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="font-semibold text-white">What this evidence supports</h4>
                <button type="button" onClick={() => openEdit(detail)} className="ui-button ui-button-secondary text-xs" {...locked}><Link2 className="w-3.5 h-3.5" /> Edit links</button>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-wide text-grc-400">Proves controls ({detail.controls?.length || 0})</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {detail.controls?.length ? detail.controls.map((control: any) => (
                      <span key={control.id} className="rounded-md border border-grc-700 bg-grc-800/60 px-2 py-1 text-xs text-grc-200" title={control.control_name}>{control.control_code} · {control.control_name}</span>
                    )) : <p className="text-grc-400 text-xs">Not linked to a control yet.</p>}
                  </div>
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-wide text-grc-400">
                    Supports clauses ({clauseGroups.reduce((total, [, clauses]) => total + clauses.length, 0)} in {clauseGroups.length} framework{clauseGroups.length === 1 ? '' : 's'})
                  </p>
                  <div className="mt-2 space-y-2 max-h-48 overflow-y-auto">
                    {clauseGroups.length ? clauseGroups.map(([framework, clauses]) => (
                      <div key={framework}>
                        <p className="text-xs font-semibold text-grc-200">{framework}</p>
                        {clauses.map((clause: any) => (
                          <p key={clause.id} className="text-xs text-grc-300">
                            <span className="font-mono text-grc-200">{clause.clause_number}</span> {clause.title}
                            <span className="text-grc-500"> · {clause.routes.join(', ')}</span>
                          </p>
                        ))}
                      </div>
                    )) : <p className="text-grc-400 text-xs">No clauses yet. Link clauses directly, or link a control that is mapped to clauses.</p>}
                  </div>
                </div>
              </div>
            </section>

            {/* History */}
            <section aria-labelledby="history-heading">
              <h4 id="history-heading" className="font-semibold text-white flex items-center gap-1.5"><History className="w-4 h-4" /> Submission history</h4>
              {history.length === 0 ? <p className="text-grc-400 text-xs mt-2">Nothing submitted yet.</p> : (
                <ol className="mt-2 space-y-2">
                  {history.map((period: any, index: number) => (
                    <li key={period.id} className="rounded-lg border border-grc-700/70 px-3 py-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-grc-100">{periodLabel(period.period_start, period.period_end)}</span>
                        <StatusBadge status="submitted" size="sm" />
                        <span className="text-xs text-grc-400">{formatDate(period.submitted_at)} by {period.submitted_by_name || 'unknown'}</span>
                        <div className="ml-auto flex flex-wrap items-center gap-2">
                          {period.has_file && <button type="button" onClick={() => download(period)} className="ui-button ui-button-secondary text-xs"><Download className="w-3.5 h-3.5" /> {period.file_name}</button>}
                          {period.external_link && <a href={period.external_link} target="_blank" rel="noreferrer" className="ui-button ui-button-secondary text-xs"><ExternalLink className="w-3.5 h-3.5" /> Open link</a>}
                          {period.document_title && <span className="text-xs text-grc-300 flex items-center gap-1"><FileText className="w-3.5 h-3.5" /> {period.document_number} {period.document_title}</span>}
                          {index === 0 && confirmReopen !== period.id && (
                            <button type="button" onClick={() => setConfirmReopen(period.id)} className="ui-button ui-button-ghost text-xs" title="Admin only: undo this submission" {...lockUnless(isAdmin, 'Only an Admin can reopen a submission')}><RotateCcw className="w-3.5 h-3.5" /> Reopen</button>
                          )}
                        </div>
                      </div>
                      {period.notes && <p className="text-xs text-grc-400 mt-1">{period.notes}</p>}
                      {confirmReopen === period.id && (
                        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                          Reopen this period? Its file is deleted and the period becomes open again; the automatically opened next period is removed.
                          <div className="ml-auto flex gap-2">
                            <button type="button" onClick={() => setConfirmReopen(null)} className="ui-button ui-button-secondary text-xs">Cancel</button>
                            <button type="button" disabled={saving} onClick={async () => { if (await run(() => api.reopenEvidencePeriod(detail.id, period.id))) setConfirmReopen(null); }} className="ui-button ui-button-warning text-xs"><RotateCcw className="w-3.5 h-3.5" /> Reopen</button>
                          </div>
                        </div>
                      )}
                    </li>
                  ))}
                </ol>
              )}
              <p className="text-[11px] text-grc-500 mt-2 flex items-center gap-1"><Upload className="w-3 h-3" /> Submitted periods are kept as history and cannot be edited.</p>
            </section>
          </div>
        )}
      </Modal>

      {/* Delete */}
      <Modal isOpen={!!pendingDelete} onClose={() => !saving && setPendingDelete(null)} title="Delete evidence" maxWidth="md">
        {pendingDelete && (
          <div className="space-y-4 text-sm">
            <p className="text-grc-200">Delete <span className="font-semibold text-white">{pendingDelete.name}</span>? This cannot be undone. It also removes:</p>
            <ul className="list-disc pl-5 text-grc-300 space-y-1">
              <li>its whole submission history{pendingDelete.submitted_count ? ` (${pendingDelete.submitted_count} submitted period${pendingDelete.submitted_count === 1 ? '' : 's'})` : ''} and uploaded files</li>
              <li>{(pendingDelete.linked_controls ?? pendingDelete.controls?.length) || 0} control link(s) and its direct clause links</li>
            </ul>
            <p className="text-xs text-grc-400">The deleted record is kept in the Application Audit Trail.</p>
            <ErrorBanner message={pendingDelete.error || ''} />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPendingDelete(null)} disabled={saving} className="ui-button ui-button-secondary">Cancel</button>
              <button type="button" onClick={confirmDelete} disabled={saving} className="ui-button ui-button-danger"><Trash2 className="w-3.5 h-3.5" /> {saving ? 'Deleting...' : 'Delete'}</button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
