import React, { useEffect, useState } from 'react';
import { CheckSquare, ClipboardCheck, Edit, FilePlus2, Link2, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { api } from '../services/api';
import { DataTable, Column } from '../components/common/DataTable';
import { MetricCard } from '../components/common/MetricCard';
import { Modal } from '../components/common/Modal';
import { StatusBadge } from '../components/common/StatusBadge';
import { ControlExcelControls } from '../components/controls/ControlExcelControls';
import { EvidenceRegister } from '../components/controls/EvidenceRegister';
import { ClausePicker } from '../components/compliance/ClausePicker';
import { useAuth } from '../contexts/AuthContext';
import { READ_ONLY_MESSAGE, canEditModule, canViewModule, lockUnless } from '../utils/access';

type ControlsView = 'controls' | 'evidence';
interface ControlsPageProps { activeView: ControlsView; }

const today = () => new Date().toISOString().slice(0, 10);
/** Dates arrive as ISO strings; date inputs need YYYY-MM-DD. */
const toDateInput = (value: any) => (value ? String(value).slice(0, 10) : '');
const formatDate = (value: any) => (value ? new Date(value).toLocaleDateString() : 'Not scheduled');

const emptyControl = {
  control_name: '', control_category: '', control_type: 'preventive', implementation_status: 'not_implemented',
  control_owner_id: '', test_frequency: '', next_test_date: '', description: '', control_objective: '',
  requirement_ids: [] as string[]
};
const emptyTest = () => ({
  overall_result: 'not_tested', design_effectiveness: 'not_assessed', operating_effectiveness: 'not_assessed',
  test_date: today(), next_test_date: '', notes: ''
});

const CONTROL_TYPES = ['preventive', 'detective', 'corrective', 'directive', 'compensating'];
const IMPLEMENTATION_STATUSES = [
  ['not_implemented', 'Not implemented'], ['partially_implemented', 'Partially implemented'],
  ['implemented', 'Implemented'], ['not_applicable', 'Not applicable']
];
const FREQUENCIES = ['monthly', 'quarterly', 'semi-annually', 'annually', 'ad hoc'];

const label = (value: string) => value.charAt(0).toUpperCase() + value.slice(1).replace(/_/g, ' ');
const primaryButton = 'px-3 py-2 rounded-lg bg-brand-600 text-white text-xs font-semibold flex items-center gap-1';

const Field: React.FC<{ label: string; children: React.ReactNode; wide?: boolean }> = ({ label: text, children, wide }) => (
  <label className={`block text-grc-300 ${wide ? 'sm:col-span-2' : ''}`}>
    <span className="text-xs font-medium">{text}</span>
    <div className="mt-1">{children}</div>
  </label>
);

export const ControlsPage: React.FC<ControlsPageProps> = ({ activeView }) => {
  const { user } = useAuth();
  // Admin and GRC manage controls and evidence; the Auditor sees everything read-only.
  const canManageControls = canEditModule(user?.role, 'compliance');
  const canEditEvidence = canManageControls;
  const locked = lockUnless(canManageControls, READ_ONLY_MESSAGE);

  const [controls, setControls] = useState<any[]>([]);
  const [metrics, setMetrics] = useState<any>({});
  const [evidence, setEvidence] = useState<any[]>([]);
  const [evidenceMetrics, setEvidenceMetrics] = useState<any>({});
  const [users, setUsers] = useState<any[]>([]);
  const [documents, setDocuments] = useState<any[]>([]);
  const [risks, setRisks] = useState<any[]>([]);

  const [selected, setSelected] = useState<any>(null);
  // Control form: editingControlId is null when creating.
  const [isControlOpen, setIsControlOpen] = useState(false);
  const [editingControlId, setEditingControlId] = useState<string | null>(null);
  const [controlForm, setControlForm] = useState<any>(emptyControl);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  // Delete confirmation for either a control or an evidence item.
  const [pendingDelete, setPendingDelete] = useState<null | { kind: 'control' | 'evidence'; record: any; impact: string[] }>(null);
  const [deleteError, setDeleteError] = useState('');

  // Editing the clause mappings in the control detail (null when not editing).
  const [mappingDraft, setMappingDraft] = useState<string[] | null>(null);
  const [mappingError, setMappingError] = useState('');
  const [riskId, setRiskId] = useState('');
  const [linkedEvidenceId, setLinkedEvidenceId] = useState('');
  const [testForm, setTestForm] = useState<any>(emptyTest());

  const load = async () => {
    try {
      // Documents and risks belong to modules not every role can open (the Auditor sees Compliance only).
      const [controlData, evidenceData, documentData, riskData, userData] = await Promise.all([
        api.getControls(), api.getEvidenceRegister(),
        canViewModule(user?.role, 'documents') ? api.getDocuments().catch(() => ({ documents: [] })) : Promise.resolve({ documents: [] }),
        canViewModule(user?.role, 'risk') ? api.getRisks().catch(() => ({ risks: [] })) : Promise.resolve({ risks: [] }),
        api.getUsers().catch(() => ({ users: [] }))
      ]);
      setControls(controlData.controls || []);
      setMetrics(controlData.metrics || {});
      setEvidence(evidenceData.evidence || []);
      setEvidenceMetrics(evidenceData.metrics || {});
      setDocuments(documentData.documents || []);
      setRisks(riskData.risks || []);
      setUsers(userData.users || []);
    } catch (error) {
      console.error('Failed to load control library:', error);
    }
  };
  useEffect(() => { load(); }, []);

  const openControl = async (control: any) => { setMappingDraft(null); setMappingError(''); setSelected(await api.getControl(control.id)); };
  const refreshSelected = async () => selected && setSelected(await api.getControl(selected.id));

  // ---- Control create / edit / delete ----
  const openCreateControl = () => {
    setEditingControlId(null); setControlForm(emptyControl); setFormError(''); setIsControlOpen(true);
  };
  const openEditControl = async (control: any) => {
    // The list row has no mappings; the detail does.
    let detail = control;
    if (!control.mappings) { try { detail = await api.getControl(control.id); } catch { /* keep the row */ } }
    setEditingControlId(control.id);
    setControlForm({
      control_name: control.control_name || '', control_category: control.control_category || '',
      control_type: control.control_type || 'preventive', implementation_status: control.implementation_status || 'not_implemented',
      control_owner_id: control.control_owner_id || '', test_frequency: control.test_frequency || '',
      next_test_date: toDateInput(control.next_test_date), description: control.description || '',
      control_objective: control.control_objective || '',
      requirement_ids: (detail.mappings || []).filter((mapping: any) => mapping.mapping_status !== 'rejected').map((mapping: any) => mapping.framework_requirement_id)
    });
    setFormError(''); setIsControlOpen(true);
  };
  const saveControl = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true); setFormError('');
    try {
      if (editingControlId) {
        await api.updateControl(editingControlId, controlForm);
      } else {
        await api.createControl(controlForm);
      }
      setIsControlOpen(false); setControlForm(emptyControl); setEditingControlId(null);
      load();
    } catch (error: any) {
      setFormError(error?.message || 'Could not save the control.');
    } finally { setSaving(false); }
  };
  const askDeleteControl = async (control: any) => {
    setDeleteError('');
    let detail = control;
    try { detail = await api.getControl(control.id); } catch { /* fall back to the list row */ }
    const impact = [
      `${detail.mappings?.length ?? 0} framework mapping(s)`,
      `${detail.evidence?.length ?? 0} evidence link(s) (the evidence itself stays in the register)`,
      `${detail.risks?.length ?? 0} risk link(s)`,
      `${detail.tests?.length ?? 0} test record(s)`
    ];
    setPendingDelete({ kind: 'control', record: control, impact });
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    setSaving(true); setDeleteError('');
    try {
      if (pendingDelete.kind === 'control') {
        await api.deleteControl(pendingDelete.record.id);
        if (selected?.id === pendingDelete.record.id) setSelected(null);
      } else {
        await api.deleteEvidence(pendingDelete.record.id);
        if (selected) refreshSelected();
      }
      setPendingDelete(null);
      load();
    } catch (error: any) {
      setDeleteError(error?.message || 'Delete failed.');
    } finally { setSaving(false); }
  };

  // ---- Control detail actions ----
  const saveMappings = async () => {
    if (!selected || !mappingDraft) return;
    setSaving(true); setMappingError('');
    try {
      await api.setControlRequirements(selected.id, mappingDraft);
      setMappingDraft(null);
      await refreshSelected(); load();
    } catch (error: any) {
      setMappingError(error?.message || 'Could not save the mappings.');
    } finally { setSaving(false); }
  };
  const addRisk = async () => {
    if (!riskId || !selected) return;
    await api.addControlRisk(selected.id, { risk_id: riskId });
    setRiskId(''); refreshSelected();
  };
  const addEvidence = async () => {
    if (!linkedEvidenceId || !selected) return;
    await api.linkControlEvidence(selected.id, { evidence_id: linkedEvidenceId });
    setLinkedEvidenceId(''); refreshSelected(); load();
  };
  const performTest = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selected) return;
    await api.createControlTest(selected.id, testForm);
    setTestForm(emptyTest()); refreshSelected(); load();
  };

  // Mappings of the open control, grouped by framework.
  const mappingGroups = Object.entries((selected?.mappings || []).reduce((groups: Record<string, any[]>, mapping: any) => {
    const key = `${mapping.framework_code} - ${mapping.framework_name}`;
    (groups[key] = groups[key] || []).push(mapping);
    return groups;
  }, {})) as Array<[string, any[]]>;

  const rowActions = (onEdit: () => void, onDelete: () => void, noun: string) => (
    <div className="flex items-center justify-end gap-1.5">
      <button type="button" onClick={event => { event.stopPropagation(); onEdit(); }} className="ui-button ui-button-icon ui-button-warning" title={`Edit ${noun}`} aria-label={`Edit ${noun}`} {...locked}>
        <Edit className="w-3.5 h-3.5" />
      </button>
      <button type="button" onClick={event => { event.stopPropagation(); onDelete(); }} className="ui-button ui-button-icon ui-button-danger" title={`Delete ${noun}`} aria-label={`Delete ${noun}`} {...locked}>
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </div>
  );

  const controlColumns: Column<any>[] = [
    { header: 'Control ID', accessor: 'control_code' },
    { header: 'Control Name', accessor: control => <div><p className="font-medium text-white">{control.control_name}</p><p className="text-xs text-grc-400">{control.control_category || 'Uncategorised'}</p></div> },
    { header: 'Implementation', accessor: control => <StatusBadge status={control.implementation_status} size="sm" /> },
    { header: 'Framework Coverage', accessor: control => (
      <div className="flex flex-wrap items-center gap-1">
        <span className="text-grc-200">{control.framework_coverage} clause{control.framework_coverage === 1 ? '' : 's'}</span>
        {(control.frameworks || []).map((code: string) => <span key={code} className="rounded border border-grc-600 px-1.5 py-0.5 text-[10px] font-mono text-grc-300">{code}</span>)}
      </div>
    ) },
    { header: 'Evidence', accessor: 'evidence_count' },
    { header: 'Next Test', accessor: control => formatDate(control.next_test_date) },
    { header: 'Actions', sortable: false, accessor: (control: any) => rowActions(() => openEditControl(control), () => askDeleteControl(control), 'control') }
  ];

  const formErrorBanner = formError && (
    <p className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-rose-300">{formError}</p>
  );

  const deleteModal = (
    <Modal
      isOpen={!!pendingDelete}
      onClose={() => !saving && setPendingDelete(null)}
      title={pendingDelete?.kind === 'control' ? 'Delete control' : 'Delete evidence'}
      maxWidth="md"
    >
      {pendingDelete && (
        <div className="space-y-4 text-sm">
          <p className="text-grc-200">
            Delete <span className="font-semibold text-white">
              {pendingDelete.kind === 'control' ? `${pendingDelete.record.control_code} - ${pendingDelete.record.control_name}` : pendingDelete.record.name}
            </span>? This cannot be undone. It will also remove:
          </p>
          <ul className="list-disc pl-5 text-grc-300 space-y-1">
            {pendingDelete.impact.map(line => <li key={line}>{line}</li>)}
          </ul>
          <p className="text-xs text-grc-400">The deleted record is kept in the Application Audit Trail.</p>
          {deleteError && <p className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-rose-300">{deleteError}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setPendingDelete(null)} disabled={saving} className="ui-button ui-button-secondary">Cancel</button>
            <button type="button" onClick={confirmDelete} disabled={saving} className="ui-button ui-button-danger">
              <Trash2 className="w-3.5 h-3.5" /> {saving ? 'Deleting...' : 'Delete'}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );

  if (activeView === 'evidence') {
    return (
      <div className="p-6 lg:p-8">
        <EvidenceRegister evidence={evidence} metrics={evidenceMetrics} users={users} documents={documents} controls={controls}
          canEdit={canEditEvidence} isAdmin={user?.role === 'admin'} onChanged={load} />
      </div>
    );
  }

  return (
    <div className="p-6 lg:p-8 space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <MetricCard title="Total Controls" value={metrics.total || 0} icon={ShieldCheck} variant="brand" />
        <MetricCard title="Implemented" value={metrics.implemented || 0} icon={CheckSquare} variant="success" />
        <MetricCard title="Partially Implemented" value={metrics.partially_implemented || 0} icon={ClipboardCheck} variant="warning" />
        <MetricCard title="Not Implemented" value={metrics.not_implemented || 0} icon={FilePlus2} variant="danger" />
        <MetricCard title="Due for Testing" value={metrics.due_for_testing || 0} icon={ClipboardCheck} variant="purple" />
      </div>
      <DataTable
        columns={controlColumns}
        data={controls}
        searchPlaceholder="Search controls..."
        searchKeys={['control_code', 'control_name', 'control_category']}
        onRowClick={openControl}
        actions={<>
          <ControlExcelControls canImport={canManageControls} onImported={load} />
          <button onClick={openCreateControl} className={`${primaryButton} disabled:cursor-not-allowed disabled:opacity-45`} {...locked}><Plus className="w-4 h-4" /> New Control</button>
        </>}
        emptyMessage="Create a reusable control to map implementation, evidence, and testing."
      />

      <Modal isOpen={isControlOpen} onClose={() => setIsControlOpen(false)} title={editingControlId ? 'Edit Control' : 'Create Control'} maxWidth="4xl">
        <form onSubmit={saveControl} className="space-y-3 text-sm">
          {formErrorBanner}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Control name *" wide>
              <input required value={controlForm.control_name} onChange={event => setControlForm({ ...controlForm, control_name: event.target.value })} className="w-full input" />
            </Field>
            <Field label="Category">
              <input placeholder="e.g. Access Control" value={controlForm.control_category} onChange={event => setControlForm({ ...controlForm, control_category: event.target.value })} className="w-full input" />
            </Field>
            <Field label="Control type">
              <select value={controlForm.control_type} onChange={event => setControlForm({ ...controlForm, control_type: event.target.value })} className="w-full input">
                {CONTROL_TYPES.map(type => <option key={type} value={type}>{label(type)}</option>)}
                {controlForm.control_type && !CONTROL_TYPES.includes(controlForm.control_type) && <option value={controlForm.control_type}>{label(controlForm.control_type)}</option>}
              </select>
            </Field>
            <Field label="Implementation status">
              <select value={controlForm.implementation_status} onChange={event => setControlForm({ ...controlForm, implementation_status: event.target.value })} className="w-full input">
                {IMPLEMENTATION_STATUSES.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
              </select>
            </Field>
            <Field label="Control owner">
              <select value={controlForm.control_owner_id} onChange={event => setControlForm({ ...controlForm, control_owner_id: event.target.value })} className="w-full input">
                <option value="">Unassigned</option>
                {users.map(person => <option key={person.id} value={person.id}>{person.full_name}</option>)}
              </select>
            </Field>
            <Field label="Test frequency">
              <select value={controlForm.test_frequency} onChange={event => setControlForm({ ...controlForm, test_frequency: event.target.value })} className="w-full input">
                <option value="">Not set</option>
                {FREQUENCIES.map(frequency => <option key={frequency} value={frequency}>{label(frequency)}</option>)}
                {controlForm.test_frequency && !FREQUENCIES.includes(controlForm.test_frequency) && <option value={controlForm.test_frequency}>{controlForm.test_frequency}</option>}
              </select>
            </Field>
            <Field label="Next test date">
              <input type="date" value={controlForm.next_test_date} onChange={event => setControlForm({ ...controlForm, next_test_date: event.target.value })} className="w-full input" />
            </Field>
            <Field label="Control objective" wide>
              <textarea rows={2} value={controlForm.control_objective} onChange={event => setControlForm({ ...controlForm, control_objective: event.target.value })} className="w-full input" />
            </Field>
            <Field label="Description" wide>
              <textarea rows={3} value={controlForm.description} onChange={event => setControlForm({ ...controlForm, description: event.target.value })} className="w-full input" />
            </Field>
          </div>
          <fieldset className="space-y-1">
            <legend className="text-xs font-medium text-grc-300">Mapped clauses</legend>
            <ClausePicker
              value={controlForm.requirement_ids}
              onChange={ids => setControlForm({ ...controlForm, requirement_ids: ids })}
              hint="Pick every clause this control helps meet, from as many frameworks as apply. Evidence linked to the control then counts for all of them."
            />
          </fieldset>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setIsControlOpen(false)} className="ui-button ui-button-secondary">Cancel</button>
            <button type="submit" disabled={saving} className="ui-button ui-button-primary">{saving ? 'Saving...' : editingControlId ? 'Save Changes' : 'Create Control'}</button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={!!selected} onClose={() => setSelected(null)} title={selected ? `${selected.control_code} - ${selected.control_name}` : ''}>
        <div className="space-y-5 text-sm max-h-[70vh] overflow-y-auto">
          {selected && (
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => { const control = selected; setSelected(null); openEditControl(control); }} className="ui-button ui-button-warning" {...locked}><Edit className="w-3.5 h-3.5" /> Edit Control</button>
              <button type="button" onClick={() => askDeleteControl(selected)} className="ui-button ui-button-danger" {...locked}><Trash2 className="w-3.5 h-3.5" /> Delete</button>
            </div>
          )}
          <section>
            <h4 className="font-semibold text-white">Overview</h4>
            <p className="text-grc-300 mt-1">{selected?.control_objective || selected?.description || 'No control objective documented.'}</p>
            <div className="flex flex-wrap items-center gap-2 mt-2">
              <StatusBadge status={selected?.implementation_status || ''} size="sm" />
              <span className="text-grc-400">Next test: {formatDate(selected?.next_test_date)}</span>
              {selected?.control_owner_name && <span className="text-grc-400">· Owner: {selected.control_owner_name}</span>}
            </div>
          </section>

          <section>
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-semibold text-white">
                Framework Mappings
                <span className="ml-2 text-xs font-normal text-grc-400">
                  {selected?.mappings?.length || 0} clause{selected?.mappings?.length === 1 ? '' : 's'} in {mappingGroups.length} framework{mappingGroups.length === 1 ? '' : 's'}
                </span>
              </h4>
              {mappingDraft === null && (
                <button type="button" className="ui-button ui-button-secondary text-xs" {...locked}
                  onClick={() => { setMappingError(''); setMappingDraft((selected?.mappings || []).map((mapping: any) => mapping.framework_requirement_id)); }}>
                  <Link2 className="w-3.5 h-3.5" /> Edit mappings
                </button>
              )}
            </div>
            {mappingDraft === null ? (
              <div className="mt-2 space-y-2">
                {mappingGroups.length ? mappingGroups.map(([framework, mappings]) => (
                  <div key={framework}>
                    <p className="text-xs font-semibold text-grc-200">{framework}</p>
                    <ul className="mt-0.5 space-y-0.5">
                      {mappings.map((mapping: any) => (
                        <li key={mapping.id} className="text-grc-300">
                          <span className="font-mono">{mapping.clause_number}</span> {mapping.requirement_title}
                          {mapping.mapping_status !== 'approved' && <span className="ml-2"><StatusBadge status={mapping.mapping_status} size="sm" /></span>}
                        </li>
                      ))}
                    </ul>
                  </div>
                )) : <p className="text-grc-400">Not mapped to any clause yet.</p>}
              </div>
            ) : (
              <div className="mt-2 space-y-2">
                <ClausePicker value={mappingDraft} onChange={setMappingDraft} />
                {mappingError && <p className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-rose-300">{mappingError}</p>}
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setMappingDraft(null)} disabled={saving} className="ui-button ui-button-secondary">Cancel</button>
                  <button type="button" onClick={saveMappings} disabled={saving} className="ui-button ui-button-primary">{saving ? 'Saving...' : 'Save mappings'}</button>
                </div>
              </div>
            )}
          </section>

          <section>
            <h4 className="font-semibold text-white">Evidence</h4>
            <div className="mt-2 space-y-1">
              {selected?.evidence?.length
                ? selected.evidence.map((item: any) => <p key={item.id} className="text-grc-300">{item.name} <StatusBadge status={item.status} size="sm" /></p>)
                : <p className="text-grc-400">No evidence linked.</p>}
            </div>
            <div className="flex gap-2 mt-2">
              <select value={linkedEvidenceId} onChange={event => setLinkedEvidenceId(event.target.value)} className="flex-1 min-w-0 input" disabled={!canManageControls}>
                <option value="">Link reusable evidence</option>
                {evidence.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
              <button onClick={addEvidence} className="p-2 bg-grc-700 rounded" title="Link evidence" {...locked}><Link2 className="w-4 h-4" /></button>
            </div>
          </section>

          <section>
            <h4 className="font-semibold text-white">Related Risks</h4>
            {selected?.risks?.length > 0 && (
              <div className="mt-2 space-y-1">
                {selected.risks.map((risk: any) => <p key={risk.id} className="text-grc-300">{risk.risk_code} - {risk.risk_name}</p>)}
              </div>
            )}
            <div className="flex gap-2 mt-2">
              <select value={riskId} onChange={event => setRiskId(event.target.value)} className="flex-1 min-w-0 input" disabled={!canManageControls}>
                <option value="">Link a risk</option>
                {risks.map(risk => <option key={risk.id} value={risk.id}>{risk.risk_code} - {risk.risk_name}</option>)}
              </select>
              <button onClick={addRisk} className="p-2 bg-grc-700 rounded" title="Link risk" {...locked}><Link2 className="w-4 h-4" /></button>
            </div>
          </section>

          <section>
            <h4 className="font-semibold text-white">Testing</h4>
            <form onSubmit={performTest} className="grid grid-cols-2 gap-2 mt-2">
              <fieldset disabled={!canManageControls} className="contents">
              <select value={testForm.overall_result} onChange={event => setTestForm({ ...testForm, overall_result: event.target.value })} className="input">
                <option value="not_tested">Not tested</option>
                <option value="effective">Effective</option>
                <option value="partially_effective">Partially effective</option>
                <option value="ineffective">Ineffective</option>
              </select>
              <input type="date" value={testForm.next_test_date} onChange={event => setTestForm({ ...testForm, next_test_date: event.target.value })} className="input" />
              <textarea placeholder="Test notes" value={testForm.notes} onChange={event => setTestForm({ ...testForm, notes: event.target.value })} className="input col-span-2" />
              <button type="submit" className="col-span-2 px-3 py-2 bg-brand-600 rounded-lg text-white" {...locked}>Perform Test</button>
              </fieldset>
            </form>
            <div className="mt-3 space-y-1">
              {selected?.tests?.map((test: any) => <p key={test.id} className="text-grc-300">{new Date(test.test_date).toLocaleDateString()} - <StatusBadge status={test.overall_result} size="sm" /></p>)}
            </div>
          </section>
        </div>
      </Modal>
      {deleteModal}
    </div>
  );
};
