import React, { useRef, useState } from 'react';
import { AlertTriangle, Download, FileSpreadsheet, Upload } from 'lucide-react';
import { Modal } from '../common/Modal';
import { api, AuditExcelImportGroup, AuditExcelImportResult, AuditExcelImportStage, downloadAuthenticatedFile } from '../../services/api';

const ROW_TAG: Record<AuditExcelImportGroup['rows'][number]['action'], { label: string; className: string }> = {
  create: { label: 'New', className: 'text-emerald-300 border-emerald-500/40' },
  update: { label: 'Update', className: 'text-sky-300 border-sky-500/40' },
  audit: { label: 'Audit only', className: 'text-grc-300 border-grc-600' },
  error: { label: 'Error', className: 'text-rose-300 border-rose-500/40' },
};

const importableRows = (group: AuditExcelImportGroup) => group.rows.filter(row => row.action !== 'error');

/**
 * Export / template / import for the audit workbook, matching the risk workbook controls
 * (RiskExcelControls): upload, preview what each row will do, choose the audits, import in one go.
 */
export const AuditExcelControls: React.FC<{ canImport: boolean; onImported: () => void }> = ({ canImport, onImported }) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [stage, setStage] = useState<AuditExcelImportStage | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [result, setResult] = useState<AuditExcelImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const download = async (kind: 'export' | 'template') => {
    setBusy(kind);
    try {
      const stamp = new Date().toISOString().slice(0, 10);
      if (kind === 'export') await downloadAuthenticatedFile(api.getAuditExcelExportUrl(), `Audit Register ${stamp}.xlsx`);
      else await downloadAuthenticatedFile(api.getAuditExcelImportTemplateUrl(), 'Audit Template.xlsx');
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Download failed');
    } finally {
      setBusy(null);
    }
  };

  const pickFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy('stage');
    setError(null);
    setResult(null);
    try {
      const staged = await api.stageAuditExcelImport(file);
      setStage(staged);
      setSelected(staged.groups.filter(group => importableRows(group).length > 0).map(group => group.key));
    } catch (err) {
      alert(err instanceof Error ? err.message : 'The workbook could not be read');
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const confirm = async () => {
    if (!stage || selected.length === 0) return;
    setBusy('confirm');
    setError(null);
    try {
      setResult(await api.confirmAuditExcelImport(stage.token, selected));
      onImported();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed; nothing was saved.');
    } finally {
      setBusy(null);
    }
  };

  const close = () => { setStage(null); setResult(null); setError(null); };
  const toggle = (key: string) => setSelected(current => (current.includes(key) ? current.filter(k => k !== key) : [...current, key]));

  return (
    <>
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => download('export')} disabled={!!busy} className="ui-button ui-button-secondary" title="Download all audits and findings as an Excel workbook">
          <Download className="w-3.5 h-3.5" /> {busy === 'export' ? 'Exporting...' : 'Export'}
        </button>
        {canImport && (
          <>
            <button type="button" onClick={() => download('template')} disabled={!!busy} className="ui-button ui-button-ghost" title="Download a blank workbook with the expected columns">
              <FileSpreadsheet className="w-3.5 h-3.5" /> Template
            </button>
            <button type="button" onClick={() => fileRef.current?.click()} disabled={!!busy} className="ui-button ui-button-secondary">
              <Upload className="w-3.5 h-3.5" /> {busy === 'stage' ? 'Reading...' : 'Import'}
            </button>
            <input ref={fileRef} type="file" accept=".xlsx" className="hidden" onChange={e => pickFile(e.target.files?.[0])} />
          </>
        )}
      </div>

      {stage && (
        <Modal
          isOpen
          onClose={close}
          title={result ? 'Import Complete' : 'Import Audit Workbook'}
          subtitle={result ? 'Records were saved in one transaction' : `Sheet "${stage.sheetName}": check the rows below, then choose the audits to import`}
          maxWidth="4xl"
          footer={
            <div className="flex justify-end gap-2 w-full">
              <button type="button" onClick={close} className="ui-button ui-button-secondary">{result ? 'Close' : 'Cancel'}</button>
              {!result && (
                <button type="button" onClick={confirm} disabled={busy === 'confirm' || selected.length === 0} className="ui-button ui-button-primary">
                  {busy === 'confirm' ? 'Importing...' : `Import ${selected.length} audit${selected.length === 1 ? '' : 's'}`}
                </button>
              )}
            </div>
          }
        >
          <div className="space-y-4 text-xs">
            {error && <div className="theme-feedback-error rounded-xl p-3">{error}</div>}
            {result ? (
              <div className="space-y-2">
                {result.groups.map(group => (
                  <div key={group.key} className="rounded-xl bg-grc-950 border border-grc-800 p-3">
                    <p className="font-semibold text-white">
                      <span className="font-mono text-brand-400">{group.auditCode || 'Not created'}</span> {group.auditName}
                      {group.auditCreated && <span className="ml-2 text-emerald-300 font-normal">new audit</span>}
                    </p>
                    <p className="text-grc-300 mt-1">
                      {group.created.length} finding{group.created.length === 1 ? '' : 's'} created, {group.updated.length} updated
                      {group.skipped ? `, ${group.skipped} skipped (errors)` : ''}
                    </p>
                    {group.created.length > 0 && <p className="text-grc-400 font-mono mt-1 break-words">New: {group.created.join(', ')}</p>}
                  </div>
                ))}
              </div>
            ) : (
              <>
                <p className="text-grc-400">
                  Rows are grouped into audits by Audit Name and Year, or by Audit ID. A finding is updated when its Finding ID
                  matches, or when its audit already has the same issue description; otherwise it is created. Rows with errors are skipped.
                </p>
                {stage.unknownHeaders.length > 0 && (
                  <p className="text-amber-300">Ignored columns: {stage.unknownHeaders.join(', ')}</p>
                )}
                {stage.groups.map(group => {
                  const counts = {
                    create: group.rows.filter(r => r.action === 'create').length,
                    update: group.rows.filter(r => r.action === 'update').length,
                    error: group.rows.filter(r => r.action === 'error').length,
                  };
                  const canSelect = importableRows(group).length > 0;
                  return (
                    <div key={group.key} className="rounded-xl border border-grc-700 p-3 space-y-2">
                      <label className={`flex flex-wrap items-center gap-2 ${canSelect ? 'cursor-pointer' : ''}`}>
                        <input type="checkbox" disabled={!canSelect} checked={selected.includes(group.key)} onChange={() => toggle(group.key)} />
                        <span className="font-semibold text-white">
                          {group.auditName || 'Unnamed audit'}{group.auditYear ? ` (${group.auditYear})` : ''}
                        </span>
                        <span className={group.action === 'existing' ? 'text-sky-300' : 'text-emerald-300'}>
                          {group.action === 'existing' ? `existing ${group.auditCode}` : `new audit${group.auditCode ? ` ${group.auditCode}` : ''}`}
                        </span>
                        <span className="text-grc-400">
                          {counts.create} new, {counts.update} update{counts.error ? `, ${counts.error} with errors` : ''}
                        </span>
                      </label>
                      {group.warnings.map(message => (
                        <p key={message} className="text-amber-300 flex items-start gap-1"><AlertTriangle className="w-3 h-3 mt-0.5 shrink-0" />{message}</p>
                      ))}
                      <div className="max-h-56 overflow-y-auto space-y-1">
                        {group.rows.map(row => (
                          <div key={row.rowNumber} className="rounded-lg bg-grc-950 border border-grc-800 p-2">
                            <p className="text-grc-200 flex items-start gap-2">
                              <span className={`shrink-0 rounded border px-1.5 py-px text-[10px] font-semibold ${ROW_TAG[row.action].className}`}>{ROW_TAG[row.action].label}</span>
                              <span className="min-w-0 break-words">
                                Row {row.rowNumber}{row.code ? ` · ${row.code}` : ''}{row.title ? ` · ${row.title}` : ''}
                              </span>
                            </p>
                            {row.errors.map(message => <p key={message} className="text-rose-300 mt-1">{message}</p>)}
                            {row.warnings.map(message => (
                              <p key={message} className="text-amber-300 mt-1 flex items-start gap-1"><AlertTriangle className="w-3 h-3 mt-0.5 shrink-0" />{message}</p>
                            ))}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </>
            )}
          </div>
        </Modal>
      )}
    </>
  );
};
