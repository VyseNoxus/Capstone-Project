import React, { useEffect, useState } from 'react';
import { CheckSquare, ClipboardCheck, Edit, FilePlus2, Link2, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { api } from '../services/api';
import { DataTable, Column } from '../components/common/DataTable';
import { MetricCard } from '../components/common/MetricCard';
import { Modal } from '../components/common/Modal';
import { StatusBadge } from '../components/common/StatusBadge';
import { ControlExcelControls } from '../components/controls/ControlExcelControls';
import { useAuth } from '../contexts/AuthContext';

type ControlsView = 'controls' | 'evidence';
interface ControlsPageProps { activeView: ControlsView; }

const today = () => new Date().toISOString().slice(0, 10);
/** Dates arrive as ISO strings; date inputs need YYYY-MM-DD. */
const toDateInput = (value: any) => (value ? String(value).slice(0, 10) : '');
const formatDate = (value: any) => (value ? new Date(value).toLocaleDateString() : 'Not scheduled');

const emptyControl = {
  control_name: '', control_category: '', control_type: 'preventive', implementation_status: 'not_implemented',
  control_owner_id: '', test_frequency: '', next_test_date: '', description: '', control_objective: ''
};
const emptyEvidence = () => ({
  name: '', evidence_type: '', source_type: 'manual', collection_date: today(), valid_until: '', next_refresh_date: '',
  refresh_frequency: '', external_link: '', owner_id: '', description: '', document_id: ''
});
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
  const canManageControls = user?.role === 'admin' || user?.role === 'grc_user';
  const canEditEvidence = canManageControls || user?.role === 'bu_user';

  const [controls, setControls] = useState<any[]>([]);
  const [metrics, setMetrics] = useState<any>({});
  const [evidence, setEvidence] = useState<any[]>([]);
  const [evidenceMetrics, setEvidenceMetrics] = useState<any>({});
  const [users, setUsers] = useState<any[]>([]);
  const [documents, setDocuments] = useState<any[]>([]);
  const [frameworks, setFrameworks] = useState<any[]>([]);
  const [risks, setRisks] = useState<any[]>([]);

  const [selected, setSelected] = useState<any>(null);
  // Control form: editingControlId is null when creating.
  const [isControlOpen, setIsControlOpen] = useState(false);
  const [editingControlId, setEditingControlId] = useState<string | null>(null);
  const [controlForm, setControlForm] = useState<any>(emptyControl);
  // Evidence form: editingEvidenceId is null when creating.
  const [isEvidenceOpen, setIsEvidenceOpen] = useState(false);
  const [editingEvidenceId, setEditingEvidenceId] = useState<string | null>(null);
  const [evidenceForm, setEvidenceForm] = useState<any>(emptyEvidence());
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  // Delete confirmation for either a control or an evidence item.
  const [pendingDelete, setPendingDelete] = useState<null | { kind: 'control' | 'evidence'; record: any; impact: string[] }>(null);
  const [deleteError, setDeleteError] = useState('');

  const [mappingRequirement, setMappingRequirement] = useState('');
  const [riskId, setRiskId] = useState('');
  const [linkedEvidenceId, setLinkedEvidenceId] = useState('');
  const [testForm, setTestForm] = useState<any>(emptyTest());

  const load = async () => {
    try {
      const [controlData, evidenceData, documentData, frameworkData, riskData, userData] = await Promise.all([
        api.getControls(), api.getEvidenceRegister(), api.getDocuments(), api.getFrameworks(), api.getRisks(), api.getUsers()
      ]);
      const fullFrameworks = await Promise.all((frameworkData.frameworks || []).map((framework: any) => api.getFramework(framework.id)));
      setControls(controlData.controls || []);
      setMetrics(controlData.metrics || {});
      setEvidence(evidenceData.evidence || []);
      setEvidenceMetrics(evidenceData.metrics || {});
      setDocuments(documentData.documents || []);
      setFrameworks(fullFrameworks);
      setRisks(riskData.risks || []);
      setUsers(userData.users || []);
    } catch (error) {
      console.error('Failed to load control library:', error);
    }
  };
  useEffect(() => { load(); }, []);

  const openControl = async (control: any) => { setSelected(await api.getControl(control.id)); };
  const refreshSelected = async () => selected && setSelected(await api.getControl(selected.id));

  // ---- Control create / edit / delete ----
  const openCreateControl = () => {
    setEditingControlId(null); setControlForm(emptyControl); setFormError(''); setIsControlOpen(true);
  };
  const openEditControl = (control: any) => {
    setEditingControlId(control.id);
    setControlForm({
      control_name: control.control_name || '', control_category: control.control_category || '',
      control_type: control.control_type || 'preventive', implementation_status: control.implementation_status || 'not_implemented',
      control_owner_id: control.control_owner_id || '', test_frequency: control.test_frequency || '',
      next_test_date: toDateInput(control.next_test_date), description: control.description || '',
      control_objective: control.control_objective || ''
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

  // ---- Evidence create / edit / delete ----
  const openCreateEvidence = () => {
    setEditingEvidenceId(null); setEvidenceForm(emptyEvidence()); setFormError(''); setIsEvidenceOpen(true);
  };
  const openEditEvidence = (item: any) => {
    setEditingEvidenceId(item.id);
    setEvidenceForm({
      name: item.name || '', evidence_type: item.evidence_type || '', source_type: item.source_type || 'manual',
      collection_date: toDateInput(item.collection_date), valid_until: toDateInput(item.valid_until),
      next_refresh_date: toDateInput(item.next_refresh_date), refresh_frequency: item.refresh_frequency || '',
      external_link: item.external_link || '', owner_id: item.owner_id || '', description: item.description || '',
      document_id: item.document_id || ''
    });
    setFormError(''); setIsEvidenceOpen(true);
  };
  const saveEvidence = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true); setFormError('');
    try {
      if (editingEvidenceId) {
        const { source_type, ...changes } = evidenceForm;
        await api.updateReusableEvidence(editingEvidenceId, changes);
      } else {
        await api.createReusableEvidence({
          ...evidenceForm, document_id: evidenceForm.document_id || null, owner_id: evidenceForm.owner_id || null,
          collection_date: evidenceForm.collection_date || null, valid_until: evidenceForm.valid_until || null,
          next_refresh_date: evidenceForm.next_refresh_date || null
        });
      }
      setIsEvidenceOpen(false); setEvidenceForm(emptyEvidence()); setEditingEvidenceId(null);
      if (selected) refreshSelected();
      load();
    } catch (error: any) {
      setFormError(error?.message || 'Could not save the evidence.');
    } finally { setSaving(false); }
  };
  const askDeleteEvidence = (item: any) => {
    setDeleteError('');
    const linked = Number(item.linked_controls || 0);
    const impact = [`${linked} control link(s)`];
    if (item.file_name) impact.push(`the uploaded file "${item.file_name}"`);
    setPendingDelete({ kind: 'evidence', record: item, impact });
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
  const addMapping = async () => {
    if (!mappingRequirement || !selected) return;
    await api.addControlRequirement(selected.id, { framework_requirement_id: mappingRequirement });
    setMappingRequirement(''); refreshSelected(); load();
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

  const allRequirements = frameworks.flatMap(framework =>
    (framework.requirements || []).map((requirement: any) => ({ ...requirement, framework_code: framework.code })));

  const rowActions = (onEdit: () => void, onDelete: () => void, noun: string) => (
    <div className="flex items-center justify-end gap-1.5">
      <button type="button" onClick={event => { event.stopPropagation(); onEdit(); }} className="ui-button ui-button-icon ui-button-warning" title={`Edit ${noun}`} aria-label={`Edit ${noun}`}>
        <Edit className="w-3.5 h-3.5" />
      </button>
      <button type="button" onClick={event => { event.stopPropagation(); onDelete(); }} className="ui-button ui-button-icon ui-button-danger" title={`Delete ${noun}`} aria-label={`Delete ${noun}`}>
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </div>
  );

  const controlColumns: Column<any>[] = [
    { header: 'Control ID', accessor: 'control_code' },
    { header: 'Control Name', accessor: control => <div><p className="font-medium text-white">{control.control_name}</p><p className="text-xs text-grc-400">{control.control_category || 'Uncategorised'}</p></div> },
    { header: 'Implementation', accessor: control => <StatusBadge status={control.implementation_status} size="sm" /> },
    { header: 'Framework Coverage', accessor: 'framework_coverage' },
    { header: 'Evidence', accessor: 'evidence_count' },
    { header: 'Next Test', accessor: control => formatDate(control.next_test_date) },
    ...(canManageControls ? [{ header: 'Actions', sortable: false, accessor: (control: any) => rowActions(() => openEditControl(control), () => askDeleteControl(control), 'control') }] : [])
  ];
  const evidenceColumns: Column<any>[] = [
    { header: 'Evidence', accessor: item => <div><p className="font-medium text-white">{item.name}</p><p className="text-xs text-grc-400">{item.evidence_type || 'General evidence'}</p></div> },
    { header: 'Owner', accessor: item => item.owner_name || item.owner },
    { header: 'Source', accessor: 'source_type' },
    { header: 'Linked Controls', accessor: 'linked_controls' },
    { header: 'Next Refresh', accessor: item => formatDate(item.next_refresh_date) },
    { header: 'Freshness', accessor: item => <StatusBadge status={item.freshness} size="sm" /> },
    ...(canEditEvidence ? [{ header: 'Actions', sortable: false, accessor: (item: any) => rowActions(() => openEditEvidence(item), () => askDeleteEvidence(item), 'evidence') }] : [])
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
      <div className="p-6 lg:p-8 space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <MetricCard title="Current Evidence" value={evidenceMetrics.current || 0} icon={ShieldCheck} variant="success" />
          <MetricCard title="Expiring Soon" value={evidenceMetrics.expiring || 0} icon={FilePlus2} variant="warning" />
          <MetricCard title="Expired Evidence" value={evidenceMetrics.expired || 0} icon={FilePlus2} variant="danger" />
        </div>
        <DataTable
          columns={evidenceColumns}
          data={evidence}
          searchPlaceholder="Search evidence..."
          searchKeys={['name', 'evidence_type', 'owner_name']}
          actions={<button onClick={openCreateEvidence} className={primaryButton}><Plus className="w-4 h-4" /> Add Evidence</button>}
          emptyMessage="No reusable evidence recorded yet."
        />

        <Modal isOpen={isEvidenceOpen} onClose={() => setIsEvidenceOpen(false)} title={editingEvidenceId ? 'Edit Evidence' : 'Add Evidence'}>
          <form onSubmit={saveEvidence} className="space-y-3 text-sm">
            {formErrorBanner}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Evidence name *" wide>
                <input required value={evidenceForm.name} onChange={event => setEvidenceForm({ ...evidenceForm, name: event.target.value })} className="w-full input" />
              </Field>
              <Field label="Evidence type">
                <input placeholder="e.g. Policy, Screenshot, Report" value={evidenceForm.evidence_type} onChange={event => setEvidenceForm({ ...evidenceForm, evidence_type: event.target.value })} className="w-full input" />
              </Field>
              <Field label="Owner">
                <select value={evidenceForm.owner_id} onChange={event => setEvidenceForm({ ...evidenceForm, owner_id: event.target.value })} className="w-full input">
                  <option value="">{editingEvidenceId ? 'Unassigned' : 'Me (default)'}</option>
                  {users.map(person => <option key={person.id} value={person.id}>{person.full_name}</option>)}
                </select>
              </Field>
              <Field label="Linked document" wide>
                <select value={evidenceForm.document_id} onChange={event => setEvidenceForm({ ...evidenceForm, document_id: event.target.value })} className="w-full input">
                  <option value="">No linked document</option>
                  {documents.map(document => <option key={document.id} value={document.id}>{document.document_number} - {document.title}</option>)}
                </select>
              </Field>
              <Field label="Collection date">
                <input type="date" value={evidenceForm.collection_date} onChange={event => setEvidenceForm({ ...evidenceForm, collection_date: event.target.value })} className="w-full input" />
              </Field>
              <Field label="Valid until">
                <input type="date" value={evidenceForm.valid_until} onChange={event => setEvidenceForm({ ...evidenceForm, valid_until: event.target.value })} className="w-full input" />
              </Field>
              <Field label="Next refresh">
                <input type="date" value={evidenceForm.next_refresh_date} onChange={event => setEvidenceForm({ ...evidenceForm, next_refresh_date: event.target.value })} className="w-full input" />
              </Field>
              <Field label="Refresh frequency">
                <select value={evidenceForm.refresh_frequency} onChange={event => setEvidenceForm({ ...evidenceForm, refresh_frequency: event.target.value })} className="w-full input">
                  <option value="">Not set</option>
                  {FREQUENCIES.map(frequency => <option key={frequency} value={frequency}>{label(frequency)}</option>)}
                  {evidenceForm.refresh_frequency && !FREQUENCIES.includes(evidenceForm.refresh_frequency) && <option value={evidenceForm.refresh_frequency}>{evidenceForm.refresh_frequency}</option>}
                </select>
              </Field>
              <Field label="External link" wide>
                <input type="url" placeholder="https://..." value={evidenceForm.external_link} onChange={event => setEvidenceForm({ ...evidenceForm, external_link: event.target.value })} className="w-full input" />
              </Field>
              <Field label="Description" wide>
                <textarea rows={3} value={evidenceForm.description} onChange={event => setEvidenceForm({ ...evidenceForm, description: event.target.value })} className="w-full input" />
              </Field>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setIsEvidenceOpen(false)} className="ui-button ui-button-secondary">Cancel</button>
              <button type="submit" disabled={saving} className="ui-button ui-button-primary">{saving ? 'Saving...' : editingEvidenceId ? 'Save Changes' : 'Save Evidence'}</button>
            </div>
          </form>
        </Modal>
        {deleteModal}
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
          <button onClick={openCreateControl} className={primaryButton}><Plus className="w-4 h-4" /> New Control</button>
        </>}
        emptyMessage="Create a reusable control to map implementation, evidence, and testing."
      />

      <Modal isOpen={isControlOpen} onClose={() => setIsControlOpen(false)} title={editingControlId ? 'Edit Control' : 'Create Control'}>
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
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setIsControlOpen(false)} className="ui-button ui-button-secondary">Cancel</button>
            <button type="submit" disabled={saving} className="ui-button ui-button-primary">{saving ? 'Saving...' : editingControlId ? 'Save Changes' : 'Create Control'}</button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={!!selected} onClose={() => setSelected(null)} title={selected ? `${selected.control_code} - ${selected.control_name}` : ''}>
        <div className="space-y-5 text-sm max-h-[70vh] overflow-y-auto">
          {canManageControls && selected && (
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => { const control = selected; setSelected(null); openEditControl(control); }}className="ui-button ui-button-warning"><Edit className="w-3.5 h-3.5" /> Edit Control</button>
              <button type="button" onClick={() => askDeleteControl(selected)} className="ui-button ui-button-danger"><Trash2 className="w-3.5 h-3.5" /> Delete</button>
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
            <h4 className="font-semibold text-white">Framework Mappings</h4>
            <div className="mt-2 space-y-1">
              {selected?.mappings?.length
                ? selected.mappings.map((mapping: any) => <p key={mapping.id} className="text-grc-300">{mapping.framework_code} {mapping.clause_number} - {mapping.requirement_title}</p>)
                : <p className="text-grc-400">No mappings.</p>}
            </div>
            <div className="flex gap-2 mt-2">
              <select value={mappingRequirement} onChange={event => setMappingRequirement(event.target.value)} className="flex-1 input">
                <option value="">Map a framework requirement</option>
                {allRequirements.map((requirement: any) => <option key={requirement.id} value={requirement.id}>{requirement.framework_code} {requirement.clause_number} - {requirement.title}</option>)}
              </select>
              <button onClick={addMapping} className="p-2 bg-grc-700 rounded" title="Add mapping"><Link2 className="w-4 h-4" /></button>
            </div>
          </section>

          <section>
            <h4 className="font-semibold text-white">Evidence</h4>
            <div className="mt-2 space-y-1">
              {selected?.evidence?.length
                ? selected.evidence.map((item: any) => <p key={item.id} className="text-grc-300">{item.name} <StatusBadge status={item.freshness} size="sm" /></p>)
                : <p className="text-grc-400">No evidence linked.</p>}
            </div>
            <div className="flex gap-2 mt-2">
              <select value={linkedEvidenceId} onChange={event => setLinkedEvidenceId(event.target.value)} className="flex-1 input">
                <option value="">Link reusable evidence</option>
                {evidence.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
              <button onClick={addEvidence} className="p-2 bg-grc-700 rounded" title="Link evidence"><Link2 className="w-4 h-4" /></button>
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
              <select value={riskId} onChange={event => setRiskId(event.target.value)} className="flex-1 input">
                <option value="">Link a risk</option>
                {risks.map(risk => <option key={risk.id} value={risk.id}>{risk.risk_code} - {risk.risk_name}</option>)}
              </select>
              <button onClick={addRisk} className="p-2 bg-grc-700 rounded" title="Link risk"><Link2 className="w-4 h-4" /></button>
            </div>
          </section>

          <section>
            <h4 className="font-semibold text-white">Testing</h4>
            <form onSubmit={performTest} className="grid grid-cols-2 gap-2 mt-2">
              <select value={testForm.overall_result} onChange={event => setTestForm({ ...testForm, overall_result: event.target.value })} className="input">
                <option value="not_tested">Not tested</option>
                <option value="effective">Effective</option>
                <option value="partially_effective">Partially effective</option>
                <option value="ineffective">Ineffective</option>
              </select>
              <input type="date" value={testForm.next_test_date} onChange={event => setTestForm({ ...testForm, next_test_date: event.target.value })} className="input" />
              <textarea placeholder="Test notes" value={testForm.notes} onChange={event => setTestForm({ ...testForm, notes: event.target.value })} className="input col-span-2" />
              <button type="submit" className="col-span-2 px-3 py-2 bg-brand-600 rounded-lg text-white">Perform Test</button>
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
