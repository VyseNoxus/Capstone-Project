import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, FileSpreadsheet, Loader2, Upload } from 'lucide-react';
import { Modal } from '../common/Modal';
import {
  api,
  AuditExcelImportAction,
  AuditExcelImportConfirmResult,
  AuditExcelImportGroup
} from '../../services/api';

interface GroupDecisionState {
  action: AuditExcelImportAction;
  auditId: string;
  includedRows: Record<number, boolean>;
}

interface AuditExcelImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImported: () => void;
}

const initialDecision = (group: AuditExcelImportGroup): GroupDecisionState => ({
  action: group.exactAudit ? 'append' : 'create',
  auditId: group.exactAudit?.id || '',
  includedRows: Object.fromEntries(group.findings.map((finding) => [finding.rowNumber, true]))
});

export const AuditExcelImportModal: React.FC<AuditExcelImportModalProps> = ({ isOpen, onClose, onImported }) => {
  const [file, setFile] = useState<File | null>(null);
  const [worksheets, setWorksheets] = useState<string[]>([]);
  const [selectedSheet, setSelectedSheet] = useState('');
  const [token, setToken] = useState('');
  const [groups, setGroups] = useState<AuditExcelImportGroup[]>([]);
  const [decisions, setDecisions] = useState<Record<string, GroupDecisionState>>({});
  const [summary, setSummary] = useState<AuditExcelImportConfirmResult | null>(null);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const reset = () => {
    setFile(null);
    setWorksheets([]);
    setSelectedSheet('');
    setToken('');
    setGroups([]);
    setDecisions({});
    setSummary(null);
    setError('');
  };

  const close = () => {
    if (!isLoading) {
      reset();
      onClose();
    }
  };

  const stageFile = async () => {
    if (!file) return;
    setError('');
    setIsLoading(true);
    try {
      const staged = await api.stageAuditExcelImport(file);
      const sheets = staged.worksheets || [];
      if (!sheets.length) throw new Error('The workbook contains no worksheets.');
      setWorksheets(sheets);
      setSelectedSheet('');
    } catch (stageError: any) {
      setError(stageError.message || 'The workbook could not be staged.');
    } finally {
      setIsLoading(false);
    }
  };

  const previewSheet = async () => {
    if (!file || !selectedSheet) return;
    setError('');
    setIsLoading(true);
    try {
      const staged = await api.stageAuditExcelImport(file, selectedSheet);
      if (!staged.token || !staged.groups) throw new Error('The workbook preview was not returned.');
      setToken(staged.token);
      setGroups(staged.groups);
      setDecisions(Object.fromEntries(staged.groups.map((group) => [group.key, initialDecision(group)])));
    } catch (stageError: any) {
      setError(stageError.message || 'The selected worksheet could not be previewed.');
    } finally {
      setIsLoading(false);
    }
  };

  const updateDecision = (key: string, updates: Partial<GroupDecisionState>) => {
    setDecisions((current) => ({ ...current, [key]: { ...current[key], ...updates } }));
  };

  const confirmImport = async () => {
    if (!token) return;
    const invalidAppend = groups.find((group) => decisions[group.key]?.action === 'append' && !decisions[group.key]?.auditId);
    if (invalidAppend) {
      setError(`Select an existing audit before appending findings for ${invalidAppend.auditName}.`);
      return;
    }
    setError('');
    setIsLoading(true);
    try {
      const result = await api.confirmAuditExcelImport(token, groups.map((group) => {
        const decision = decisions[group.key];
        return {
          key: group.key,
          action: decision.action,
          auditId: decision.auditId || undefined,
          findingRows: group.findings.map((finding) => ({ rowNumber: finding.rowNumber, import: decision.includedRows[finding.rowNumber] !== false }))
        };
      }));
      setSummary(result);
      onImported();
    } catch (confirmError: any) {
      setError(confirmError.message || 'The import could not be confirmed.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={close} title="Import Audit Register Excel" subtitle="Stage a workbook, review its mapped findings, then confirm the import." maxWidth="6xl">
      <div className="space-y-5 text-xs">
        {error && <div className="theme-feedback-error flex gap-2 rounded-xl p-3"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}

        {!worksheets.length && !summary && (
          <div className="space-y-4 rounded-xl border border-grc-700 bg-grc-900/50 p-5">
            <label className="block font-semibold text-grc-200">Workbook (.xlsx only)</label>
            <input
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(event) => {
                const selectedFile = event.target.files?.[0] || null;
                if (selectedFile && !selectedFile.name.toLowerCase().endsWith('.xlsx')) {
                  setFile(null);
                  setError('Choose an .xlsx workbook.');
                  return;
                }
                setError('');
                setFile(selectedFile);
              }}
              className="block w-full text-grc-300 file:mr-3 file:rounded-lg file:border-0 file:bg-grc-800 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-grc-100 hover:file:bg-grc-700"
            />
            <button type="button" disabled={!file || isLoading} onClick={stageFile} className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">
              {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />} Stage Workbook
            </button>
          </div>
        )}

        {worksheets.length > 0 && !token && !summary && (
          <div className="space-y-4 rounded-xl border border-grc-700 bg-grc-900/50 p-5">
            <div className="flex items-center gap-2 text-grc-200"><FileSpreadsheet className="h-4 w-4 text-brand-400" /><span className="font-semibold">Select a worksheet to preview</span></div>
            <select value={selectedSheet} onChange={(event) => setSelectedSheet(event.target.value)} className="w-full rounded-xl border border-grc-700 bg-grc-800 p-2.5 text-white">
              <option value="">Select worksheet</option>
              {worksheets.map((sheet) => <option key={sheet} value={sheet}>{sheet}</option>)}
            </select>
            <div className="flex gap-2">
              <button type="button" onClick={reset} className="rounded-xl bg-grc-800 px-4 py-2 text-grc-300">Choose another file</button>
              <button type="button" disabled={!selectedSheet || isLoading} onClick={previewSheet} className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">
                {isLoading && <Loader2 className="h-4 w-4 animate-spin" />} Preview Worksheet
              </button>
            </div>
          </div>
        )}

        {token && !summary && (
          <>
            <div className="rounded-xl border border-grc-700 bg-grc-900/50 p-4 text-grc-300">
              <span className="font-semibold text-white">Column mapping:</span> Audit Name, Year, Issue Description, Audit Risk Level, Current Status, BU Responsible, Actions Done, Planned Actions, Action Party, Due Date, Governance Remarks, and Document Location are imported. Related to IT is ignored when present.
            </div>
            {groups.map((group) => {
              const decision = decisions[group.key];
              const candidates = [group.exactAudit, ...group.possibleAudits].filter(Boolean) as Array<{ id: string; audit_code: string; name: string }>;
              return (
                <section key={group.key} className="space-y-4 rounded-xl border border-grc-700 bg-grc-900/50 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div><h4 className="font-semibold text-white">{group.auditName || 'Unnamed audit'} {group.auditYear ? `(${group.auditYear})` : ''}</h4><p className="mt-1 text-grc-400">{group.findings.length} staged finding{group.findings.length === 1 ? '' : 's'}</p></div>
                    <select value={decision.action} onChange={(event) => updateDecision(group.key, { action: event.target.value as AuditExcelImportAction, auditId: event.target.value === 'append' ? decision.auditId : '' })} className="rounded-lg border border-grc-700 bg-grc-800 p-2 text-white">
                      <option value="create">Create audit</option>
                      <option value="append">Append to audit</option>
                      <option value="skip">Skip group</option>
                    </select>
                  </div>
                  {group.exactAudit && <p className="text-emerald-300">Existing exact audit: {group.exactAudit.audit_code} - {group.exactAudit.name}</p>}
                  {group.possibleAudits.length > 0 && <p className="text-amber-300">Possible matches: {group.possibleAudits.map((audit) => `${audit.audit_code} - ${audit.name}`).join('; ')}</p>}
                  {decision.action === 'append' && (
                    <select value={decision.auditId} onChange={(event) => updateDecision(group.key, { auditId: event.target.value })} className="w-full rounded-lg border border-grc-700 bg-grc-800 p-2 text-white">
                      <option value="">Select existing audit</option>
                      {candidates.map((audit) => <option key={audit.id} value={audit.id}>{audit.audit_code} - {audit.name}</option>)}
                    </select>
                  )}
                  <div className="space-y-2">
                    {group.findings.map((finding) => (
                      <label key={finding.rowNumber} className="flex gap-3 rounded-lg border border-grc-800 bg-grc-950/50 p-3 text-grc-200">
                        <input type="checkbox" checked={decision.includedRows[finding.rowNumber] !== false} disabled={decision.action === 'skip'} onChange={(event) => updateDecision(group.key, { includedRows: { ...decision.includedRows, [finding.rowNumber]: event.target.checked } })} className="mt-0.5" />
                        <span className="min-w-0 space-y-1"><span className="block font-semibold text-white">Row {finding.rowNumber}: {finding.title}</span><span className="block whitespace-pre-wrap text-grc-300">{finding.issueDescription}</span><span className="block text-grc-400">Severity: {finding.severity || 'Unspecified'} | Status: {finding.status || 'Unspecified'} | Owner: {finding.actionParty || 'Unassigned'} | Due: {finding.dueDate || 'Not set'}</span>{finding.actionsDone && <span className="block text-grc-400">Actions done: {finding.actionsDone}</span>}{finding.plannedActions && <span className="block text-grc-400">Planned actions: {finding.plannedActions}</span>}{finding.governanceRemarks && <span className="block text-grc-400">Governance remarks: {finding.governanceRemarks}</span>}{finding.documentReference && <span className="block text-grc-400">Document reference: {finding.documentReference}</span>}{finding.duplicateFindingIds.length > 0 && <span className="block text-amber-300">Possible duplicate finding detected.</span>}{finding.warnings.map((warning) => <span key={warning} className="block text-amber-300">Warning: {warning}</span>)}</span>
                      </label>
                    ))}
                  </div>
                </section>
              );
            })}
            <div className="flex justify-end gap-2"><button type="button" onClick={reset} className="rounded-xl bg-grc-800 px-4 py-2 text-grc-300">Start over</button><button type="button" disabled={isLoading} onClick={confirmImport} className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2 font-semibold text-white disabled:opacity-50">{isLoading && <Loader2 className="h-4 w-4 animate-spin" />} Confirm Import</button></div>
          </>
        )}

        {summary && (
          <div className="theme-feedback-success space-y-4 rounded-xl p-5">
            <div className="flex items-center gap-2 font-semibold text-emerald-300"><CheckCircle2 className="h-5 w-5" /> Import complete</div>
            {summary.groups.map((group) => <p key={group.key} className="text-grc-300">{group.action}: {group.imported} finding{group.imported === 1 ? '' : 's'} imported, {group.skipped} skipped.</p>)}
            <div className="flex justify-end"><button type="button" onClick={close} className="rounded-xl bg-brand-600 px-4 py-2 font-semibold text-white">Close</button></div>
          </div>
        )}
      </div>
    </Modal>
  );
};