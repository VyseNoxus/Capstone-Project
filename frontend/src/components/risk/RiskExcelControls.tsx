import React, { useRef, useState } from 'react';
import { AlertTriangle, Download, FileSpreadsheet, Upload } from 'lucide-react';
import { Modal } from '../common/Modal';
import { api, downloadAuthenticatedFile, RiskExcelImportResult, RiskExcelImportStage, RiskExcelSheetKey } from '../../services/api';
import { useAuth } from '../../contexts/AuthContext';
import { canManageAssessments } from './riskProgramme';

const SHEET_LABELS: Record<RiskExcelSheetKey, string> = {
  assessments: 'Risk Assessment',
  register: 'Enterprise Risk Register',
  items: 'Risk Items',
  exceptions: 'Risk Exceptions',
};

/**
 * Export / template / import for the risk workbook. One workbook carries all four sheets, so the
 * same controls appear on every risk tab; the import preview lets the user choose which sheets to load.
 */
export const RiskExcelControls: React.FC<{ onImported: () => void }> = ({ onImported }) => {
  const { user } = useAuth();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [stage, setStage] = useState<RiskExcelImportStage | null>(null);
  const [selected, setSelected] = useState<RiskExcelSheetKey[]>([]);
  const [result, setResult] = useState<RiskExcelImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const canImport = canManageAssessments(user?.role);

  const download = async (kind: 'export' | 'template') => {
    setBusy(kind);
    try {
      const stamp = new Date().toISOString().slice(0, 10);
      if (kind === 'export') await downloadAuthenticatedFile(api.getRiskExcelExportUrl(), `Risk Workbook ${stamp}.xlsx`);
      else await downloadAuthenticatedFile(api.getRiskExcelTemplateUrl(), 'Risk Template.xlsx');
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
      const staged = await api.stageRiskExcelImport(file);
      setStage(staged);
      setSelected(staged.sheets.filter(s => s.found && s.rows.some(r => r.action !== 'error')).map(s => s.key));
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
      const res = await api.confirmRiskExcelImport(stage.token, selected);
      setResult(res);
      onImported();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed; nothing was saved.');
    } finally {
      setBusy(null);
    }
  };

  const close = () => { setStage(null); setResult(null); setError(null); };
  const toggle = (key: RiskExcelSheetKey) => setSelected(current => (current.includes(key) ? current.filter(k => k !== key) : [...current, key]));

  return (
    <>
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => download('export')} disabled={!!busy} className="ui-button ui-button-secondary" title="Download all risk records as an Excel workbook">
          <Download className="w-3.5 h-3.5" /> {busy === 'export' ? 'Exporting...' : 'Export'}
        </button>
        {(
          <>
            <button type="button" onClick={() => download('template')} disabled={!!busy || !canImport} className="ui-button ui-button-ghost" title="Download a blank workbook with the expected columns">
              <FileSpreadsheet className="w-3.5 h-3.5" /> Template
            </button>
            <button type="button" onClick={() => fileRef.current?.click()} disabled={!!busy || !canImport} className="ui-button ui-button-secondary" title={canImport ? undefined : 'Only Admin and GRC users can do this'}>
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
          title={result ? 'Import Complete' : 'Import Risk Workbook'}
          subtitle={result ? 'Records were saved in one transaction' : 'Check the rows below, then choose the sheets to import'}
          maxWidth="4xl"
          footer={
            <div className="flex justify-end gap-2 w-full">
              <button type="button" onClick={close} className="ui-button ui-button-secondary">{result ? 'Close' : 'Cancel'}</button>
              {!result && (
                <button type="button" onClick={confirm} disabled={busy === 'confirm' || selected.length === 0} className="ui-button ui-button-primary">
                  {busy === 'confirm' ? 'Importing...' : `Import ${selected.length} sheet${selected.length === 1 ? '' : 's'}`}
                </button>
              )}
            </div>
          }
        >
          <div className="space-y-4 text-xs">
            {error && <div className="theme-feedback-error rounded-xl p-3">{error}</div>}
            {result ? (
              <div className="space-y-2">
                {(Object.keys(result.sheets) as RiskExcelSheetKey[]).map(key => {
                  const sheet = result.sheets[key]!;
                  return (
                    <div key={key} className="rounded-xl bg-grc-950 border border-grc-800 p-3">
                      <p className="font-semibold text-white">{SHEET_LABELS[key]}</p>
                      <p className="text-grc-300 mt-1">
                        {sheet.created.length} created, {sheet.updated.length} updated{sheet.skipped ? `, ${sheet.skipped} skipped (errors)` : ''}
                      </p>
                      {sheet.created.length > 0 && <p className="text-grc-400 font-mono mt-1 break-words">New: {sheet.created.join(', ')}</p>}
                    </div>
                  );
                })}
              </div>
            ) : (
              <>
                <p className="text-grc-400">
                  Rows are matched on Risk Id / Assessment ID: a known ID updates that record, a blank or new ID creates one.
                  Scores are recalculated from the factor ratings with the active scoring matrix. Rows with errors are skipped.
                </p>
                {stage.sheets.map(sheet => {
                  const counts = {
                    create: sheet.rows.filter(r => r.action === 'create').length,
                    update: sheet.rows.filter(r => r.action === 'update').length,
                    error: sheet.rows.filter(r => r.action === 'error').length,
                  };
                  const flagged = sheet.rows.filter(r => r.errors.length || r.warnings.length);
                  return (
                    <div key={sheet.key} className="rounded-xl border border-grc-700 p-3 space-y-2">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={!sheet.found || counts.create + counts.update === 0}
                          checked={selected.includes(sheet.key)}
                          onChange={() => toggle(sheet.key)}
                        />
                        <span className="font-semibold text-white">{SHEET_LABELS[sheet.key]}</span>
                        <span className="text-grc-400">
                          {sheet.found
                            ? `${counts.create} new, ${counts.update} update${counts.error ? `, ${counts.error} with errors` : ''}`
                            : 'sheet not found in the workbook'}
                        </span>
                      </label>
                      {sheet.unknownHeaders.length > 0 && (
                        <p className="text-amber-300">Ignored columns: {sheet.unknownHeaders.join(', ')}</p>
                      )}
                      {flagged.length > 0 && (
                        <div className="max-h-48 overflow-y-auto space-y-1">
                          {flagged.map(row => (
                            <div key={row.rowNumber} className="rounded-lg bg-grc-950 border border-grc-800 p-2">
                              <p className="text-grc-200">
                                Row {row.rowNumber}{row.code ? ` · ${row.code}` : ''}{row.title ? ` · ${row.title}` : ''}
                              </p>
                              {row.errors.map(message => <p key={message} className="text-rose-300">{message}</p>)}
                              {row.warnings.map(message => (
                                <p key={message} className="text-amber-300 flex items-start gap-1"><AlertTriangle className="w-3 h-3 mt-0.5 shrink-0" />{message}</p>
                              ))}
                            </div>
                          ))}
                        </div>
                      )}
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
