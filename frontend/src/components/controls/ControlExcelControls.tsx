import React, { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Download, FileSpreadsheet, Upload } from 'lucide-react';
import { Modal } from '../common/Modal';
import { api, ControlExcelImportResult, ControlExcelImportRow, ControlExcelImportStage, downloadAuthenticatedFile } from '../../services/api';

const ROW_TAG: Record<ControlExcelImportRow['action'], { label: string; className: string }> = {
  create: { label: 'New', className: 'text-emerald-300 border-emerald-500/40' },
  update: { label: 'Update', className: 'text-sky-300 border-sky-500/40' },
  duplicate: { label: 'Duplicate', className: 'text-grc-300 border-grc-600' },
  error: { label: 'Error', className: 'text-rose-300 border-rose-500/40' },
};

type RowFilter = 'all' | 'create' | 'update' | 'duplicate' | 'error' | 'warning';

/**
 * Export / template / import for the control library's "Existing Controls" sheet, matching the
 * audit and risk workbook controls: upload, preview what each row will do, import in one go.
 */
export const ControlExcelControls: React.FC<{ canImport: boolean; onImported: () => void }> = ({ canImport, onImported }) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [stage, setStage] = useState<ControlExcelImportStage | null>(null);
  const [result, setResult] = useState<ControlExcelImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<RowFilter>('all');

  const download = async (kind: 'export' | 'template') => {
    setBusy(kind);
    try {
      const stamp = new Date().toISOString().slice(0, 10);
      if (kind === 'export') await downloadAuthenticatedFile(api.getControlExcelExportUrl(), `Existing Controls ${stamp}.xlsx`);
      else await downloadAuthenticatedFile(api.getControlExcelTemplateUrl(), 'Existing Controls Template.xlsx');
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
    setFilter('all');
    try {
      setStage(await api.stageControlExcelImport(file));
    } catch (err) {
      alert(err instanceof Error ? err.message : 'The workbook could not be read');
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const counts = useMemo(() => {
    const rows = stage?.rows || [];
    return {
      all: rows.length,
      create: rows.filter(row => row.action === 'create').length,
      update: rows.filter(row => row.action === 'update').length,
      duplicate: rows.filter(row => row.action === 'duplicate').length,
      error: rows.filter(row => row.action === 'error').length,
      warning: rows.filter(row => row.warnings.length > 0).length,
    };
  }, [stage]);
  const importable = counts.create + counts.update;
  const visibleRows = (stage?.rows || []).filter(row =>
    filter === 'all' ? true : filter === 'warning' ? row.warnings.length > 0 : row.action === filter);

  const confirm = async () => {
    if (!stage || importable === 0) return;
    setBusy('confirm');
    setError(null);
    try {
      setResult(await api.confirmControlExcelImport(stage.token));
      onImported();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed; nothing was saved.');
    } finally {
      setBusy(null);
    }
  };

  const close = () => { setStage(null); setResult(null); setError(null); };
  const filters: Array<[RowFilter, string]> = [['all', 'All'], ['create', 'New'], ['update', 'Update'], ['duplicate', 'Duplicates'], ['warning', 'Warnings'], ['error', 'Errors']];

  return (
    <>
      <button type="button" onClick={() => download('export')} disabled={!!busy} className="ui-button ui-button-secondary" title="Download the control library as the Existing Controls sheet">
        <Download className="w-3.5 h-3.5" /> {busy === 'export' ? 'Exporting...' : 'Export'}
      </button>
      {(
        <>
          <button type="button" onClick={() => download('template')} disabled={!!busy || !canImport} className="ui-button ui-button-ghost" title="Download a blank Existing Controls sheet with the expected columns">
            <FileSpreadsheet className="w-3.5 h-3.5" /> Template
          </button>
          <button type="button" onClick={() => fileRef.current?.click()} disabled={!!busy || !canImport} className="ui-button ui-button-secondary" title={canImport ? 'Import the Existing Controls sheet, e.g. from the risk workbook' : 'Your role has read-only access'}>
            <Upload className="w-3.5 h-3.5" /> {busy === 'stage' ? 'Reading...' : 'Import'}
          </button>
          <input ref={fileRef} type="file" accept=".xlsx" className="hidden" aria-label="Choose a controls workbook to import" onChange={e => pickFile(e.target.files?.[0])} />
        </>
      )}

      {/* Portalled: the buttons sit in the DataTable toolbar, whose card would otherwise contain the fixed modal. */}
      {stage && createPortal(
        <Modal
          isOpen
          onClose={close}
          title={result ? 'Import Complete' : 'Import Existing Controls'}
          subtitle={result ? 'Controls were saved in one transaction' : `Sheet "${stage.sheetName}": check the rows below, then import`}
          maxWidth="4xl"
          footer={
            <div className="flex justify-end gap-2 w-full">
              <button type="button" onClick={close} className="ui-button ui-button-secondary">{result ? 'Close' : 'Cancel'}</button>
              {!result && (
                <button type="button" onClick={confirm} disabled={busy === 'confirm' || importable === 0} className="ui-button ui-button-primary">
                  {busy === 'confirm' ? 'Importing...' : `Import ${importable} control${importable === 1 ? '' : 's'}`}
                </button>
              )}
            </div>
          }
        >
          <div className="space-y-4 text-xs">
            {error && <div className="theme-feedback-error rounded-xl p-3" role="alert">{error}</div>}
            {result ? (
              <div className="rounded-xl bg-grc-950 border border-grc-800 p-3 space-y-1">
                <p className="text-grc-200">
                  {result.created.length} control{result.created.length === 1 ? '' : 's'} created, {result.updated.length} updated
                  {result.mappingsAdded ? `, ${result.mappingsAdded} framework mapping${result.mappingsAdded === 1 ? '' : 's'} added` : ''}
                  {result.duplicates ? `, ${result.duplicates} duplicate row${result.duplicates === 1 ? '' : 's'} merged` : ''}
                  {result.skipped ? `, ${result.skipped} row${result.skipped === 1 ? '' : 's'} skipped (errors)` : ''}.
                </p>
                {result.created.length > 0 && (
                  <p className="text-grc-400 font-mono break-words">
                    New: {result.created.length > 6 ? `${result.created[0]} to ${result.created[result.created.length - 1]}` : result.created.join(', ')}
                  </p>
                )}
              </div>
            ) : (
              <>
                <p className="text-grc-400">
                  Each row is one control: Existing Measures becomes its description, and its first sentence its name unless Control Name is
                  filled in. A row updates a control when its Control ID matches or a control has the same measure text; otherwise a new control
                  is created as Implemented. A measure repeated on several rows is imported once; rows with errors are skipped.
                </p>
                {stage.unknownHeaders.length > 0 && <p className="text-amber-300">Ignored columns: {stage.unknownHeaders.join(', ')}</p>}
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Show rows">
                  {filters.map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setFilter(key)}
                      aria-pressed={filter === key}
                      disabled={counts[key] === 0 && key !== 'all'}
                      className={`rounded-full border px-2.5 py-1 font-semibold disabled:opacity-40 ${filter === key ? 'border-brand-500 bg-brand-600/20 text-white' : 'border-grc-700 text-grc-300 hover:text-white'}`}
                    >
                      {label} {counts[key]}
                    </button>
                  ))}
                </div>
                <div className="max-h-[50vh] overflow-y-auto space-y-1 pr-1">
                  {visibleRows.map(row => (
                    <div key={row.rowNumber} className="rounded-lg bg-grc-950 border border-grc-800 p-2">
                      <p className="text-grc-200 flex items-start gap-2">
                        <span className={`shrink-0 rounded border px-1.5 py-px text-[10px] font-semibold ${ROW_TAG[row.action].className}`}>{ROW_TAG[row.action].label}</span>
                        <span className="min-w-0 break-words">
                          Row {row.rowNumber}{row.no ? ` (No ${row.no})` : ''}{row.code ? ` · ${row.code}` : ''}{row.title ? ` · ${row.title}` : ''}
                        </span>
                      </p>
                      {row.duplicateOf && <p className="text-grc-400 mt-1">Same measure as row {row.duplicateOf}: imported once.</p>}
                      {row.errors.map(message => <p key={message} className="text-rose-300 mt-1">{message}</p>)}
                      {row.warnings.map(message => (
                        <p key={message} className="text-amber-300 mt-1 flex items-start gap-1"><AlertTriangle className="w-3 h-3 mt-0.5 shrink-0" />{message}</p>
                      ))}
                    </div>
                  ))}
                  {visibleRows.length === 0 && <p className="text-grc-400">No rows in this view.</p>}
                </div>
              </>
            )}
          </div>
        </Modal>,
        document.body,
      )}
    </>
  );
};
