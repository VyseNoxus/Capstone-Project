import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Eye, RefreshCw, Search, X } from 'lucide-react';
import { TagBadge } from '../components/common/TagBadge';
import { Modal } from '../components/common/Modal';
import { DiffViewer } from '../components/common/DiffViewer';
import { api } from '../services/api';
import { AuditTrailLog } from '../types';

/**
 * Application Audit Trail: every create, update, delete, import and setting change recorded in
 * audit_logs, across all modules. Filtering and paging run on the server so the whole log is
 * reachable, not just the latest entries.
 */
const PAGE_SIZE = 50;
const EXPORT_LIMIT = 5000;

interface Filters { search: string; module: string; action: string; user_name: string; from: string; to: string }
const EMPTY: Filters = { search: '', module: '', action: '', user_name: '', from: '', to: '' };

const toQuery = (filters: Filters) => ({
  search: filters.search.trim() || undefined,
  module: filters.module || undefined,
  action: filters.action || undefined,
  user_name: filters.user_name || undefined,
  startDate: filters.from ? `${filters.from}T00:00:00` : undefined,
  endDate: filters.to ? `${filters.to}T23:59:59.999` : undefined,
});

const csvCell = (value: unknown) => {
  const text = value === null || value === undefined ? '' : typeof value === 'string' ? value : JSON.stringify(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

const fieldClass = 'bg-grc-800 border border-grc-700 rounded-lg px-2.5 py-2 text-xs text-white';

export const AuditTrailPage: React.FC = () => {
  const [draft, setDraft] = useState<Filters>(EMPTY);
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [page, setPage] = useState(0);
  const [logs, setLogs] = useState<AuditTrailLog[]>([]);
  const [total, setTotal] = useState(0);
  const [facets, setFacets] = useState<{ modules: string[]; actions: string[]; users: string[] }>({ modules: [], actions: [], users: [] });
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<AuditTrailLog | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getAuditTrail({ ...toQuery(filters), limit: PAGE_SIZE, offset: page * PAGE_SIZE });
      setLogs(res.logs || []);
      setTotal(res.total || 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The audit trail could not be loaded.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [filters, page]);
  useEffect(() => { api.getAuditTrailFacets().then(setFacets).catch(() => undefined); }, []);

  // Dropdowns apply at once; the free-text search applies on Enter or the Search button.
  const apply = (next: Filters) => { setDraft(next); setFilters(next); setPage(0); };
  const setDropdown = (key: keyof Filters, value: string) => apply({ ...draft, [key]: value });
  const isFiltered = Object.values(filters).some(Boolean);

  const exportCsv = async () => {
    setExporting(true);
    try {
      const res = await api.getAuditTrail({ ...toQuery(filters), limit: EXPORT_LIMIT, offset: 0 });
      const header = ['Timestamp', 'User', 'Role', 'Action', 'Module', 'Record ID', 'Record', 'Previous value', 'New value'];
      const rows = (res.logs || []).map((log: AuditTrailLog) => [
        new Date(log.created_at).toISOString(), log.user_name, log.user_role, log.action, log.module,
        log.record_id, log.record_name, log.previous_value, log.new_value,
      ].map(csvCell).join(','));
      const blob = new Blob([`﻿${[header.join(','), ...rows].join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const anchor = Object.assign(document.createElement('a'), { href: url, download: `Audit Trail ${new Date().toISOString().slice(0, 10)}.csv` });
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The export failed.');
    } finally {
      setExporting(false);
    }
  };

  const first = total === 0 ? 0 : page * PAGE_SIZE + 1;
  const last = Math.min(total, (page + 1) * PAGE_SIZE);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="p-8 space-y-6 max-w-[1600px] mx-auto animate-in fade-in duration-200">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-grc-700/80 pb-4">
        <div className="min-w-0">
          <h3 className="font-bold text-base text-white">Application Audit Trail</h3>
          <p className="text-xs text-grc-400">Every change made in the application: who did it, when, in which module, and the values before and after.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button type="button" onClick={load} disabled={loading} className="ui-button ui-button-secondary" title="Reload the audit trail">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <button type="button" onClick={exportCsv} disabled={exporting || total === 0} className="ui-button ui-button-secondary" title={`Download the filtered entries as CSV (up to ${EXPORT_LIMIT.toLocaleString()})`}>
            <Download className="w-3.5 h-3.5" /> {exporting ? 'Exporting...' : 'Export CSV'}
          </button>
        </div>
      </div>

      <div className="rounded-2xl theme-bg-card border theme-border overflow-hidden">
        {/* Filters */}
        <div className="p-4 border-b theme-border flex flex-wrap items-end gap-2">
          <form className="relative flex-1 min-w-[240px]" onSubmit={event => { event.preventDefault(); apply(draft); }}>
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-grc-400" />
            <input
              value={draft.search}
              onChange={event => setDraft({ ...draft, search: event.target.value })}
              onBlur={() => draft.search !== filters.search && apply(draft)}
              placeholder="Search record, action, user or record ID, then press Enter"
              aria-label="Search the audit trail"
              className={`${fieldClass} w-full pl-9`}
            />
          </form>
          <select value={draft.module} onChange={event => setDropdown('module', event.target.value)} aria-label="Filter by module" className={fieldClass}>
            <option value="">All modules</option>
            {facets.modules.map(value => <option key={value} value={value}>{value}</option>)}
          </select>
          <select value={draft.action} onChange={event => setDropdown('action', event.target.value)} aria-label="Filter by action" className={`${fieldClass} max-w-[200px]`}>
            <option value="">All actions</option>
            {facets.actions.map(value => <option key={value} value={value}>{value}</option>)}
          </select>
          <select value={draft.user_name} onChange={event => setDropdown('user_name', event.target.value)} aria-label="Filter by user" className={`${fieldClass} max-w-[200px]`}>
            <option value="">All users</option>
            {facets.users.map(value => <option key={value} value={value}>{value}</option>)}
          </select>
          <label className="flex items-center gap-1.5 text-xs text-grc-400">
            From <input type="date" value={draft.from} max={draft.to || undefined} onChange={event => setDropdown('from', event.target.value)} className={fieldClass} />
          </label>
          <label className="flex items-center gap-1.5 text-xs text-grc-400">
            To <input type="date" value={draft.to} min={draft.from || undefined} onChange={event => setDropdown('to', event.target.value)} className={fieldClass} />
          </label>
          {isFiltered && (
            <button type="button" onClick={() => apply(EMPTY)} className="px-2.5 py-2 text-xs font-semibold text-brand-400 hover:text-brand-300 flex items-center gap-1">
              <X className="w-3.5 h-3.5" /> Clear filters
            </button>
          )}
        </div>

        {error && <div className="px-4 py-3 text-xs text-rose-300 bg-rose-950/30 border-b border-rose-800/50" role="alert">{error}</div>}

        {/* Log */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-[11px] uppercase tracking-wider text-grc-400 border-b theme-border">
              <tr>
                <th className="px-4 py-3 font-semibold">Timestamp</th>
                <th className="px-4 py-3 font-semibold">User</th>
                <th className="px-4 py-3 font-semibold">Action</th>
                <th className="px-4 py-3 font-semibold">Module</th>
                <th className="px-4 py-3 font-semibold">Affected record</th>
                <th className="px-4 py-3 font-semibold text-right">Changes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-grc-800">
              {logs.map(log => (
                <tr key={log.id} className="hover:bg-grc-800/40 cursor-pointer" onClick={() => setSelected(log)}>
                  <td className="px-4 py-3 font-mono text-xs text-grc-400 whitespace-nowrap">{new Date(log.created_at).toLocaleString()}</td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-white whitespace-nowrap">{log.user_name}</div>
                    <div className="text-[11px] text-grc-400 font-mono uppercase">{log.user_role}</div>
                  </td>
                  <td className="px-4 py-3">
                    <span className="px-2 py-0.5 rounded-md bg-grc-800 border border-grc-700 text-xs font-mono font-semibold text-brand-300">{log.action}</span>
                  </td>
                  <td className="px-4 py-3"><TagBadge value={log.module} size="sm" /></td>
                  <td className="px-4 py-3">
                    <div className="max-w-sm truncate font-medium text-white" title={log.record_name || log.record_id}>{log.record_name || log.record_id || '-'}</div>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={event => { event.stopPropagation(); setSelected(log); }}
                      className="px-2.5 py-1 rounded-lg bg-grc-800 hover:bg-brand-600/30 text-brand-400 text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap border border-grc-700 hover:border-brand-500/50"
                    >
                      <Eye className="w-3.5 h-3.5" /> View changes
                    </button>
                  </td>
                </tr>
              ))}
              {!loading && logs.length === 0 && (
                <tr><td colSpan={6} className="px-4 py-10 text-center text-sm text-grc-400">{isFiltered ? 'No entries match these filters.' : 'No activity has been recorded yet.'}</td></tr>
              )}
              {loading && logs.length === 0 && (
                <tr><td colSpan={6} className="px-4 py-10 text-center text-sm text-grc-400">Loading the audit trail...</td></tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Paging */}
        <div className="px-4 py-3 border-t theme-border flex items-center justify-between text-xs text-grc-400">
          <span>Showing <strong className="text-white">{first}</strong> to <strong className="text-white">{last}</strong> of <strong className="text-white">{total.toLocaleString()}</strong> entries</span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setPage(p => Math.max(0, p - 1))} disabled={page === 0 || loading} className="ui-button ui-button-secondary !px-2" aria-label="Previous page"><ChevronLeft className="w-4 h-4" /></button>
            <span className="font-semibold text-white">Page {page + 1} of {pages}</span>
            <button type="button" onClick={() => setPage(p => Math.min(pages - 1, p + 1))} disabled={page >= pages - 1 || loading} className="ui-button ui-button-secondary !px-2" aria-label="Next page"><ChevronRight className="w-4 h-4" /></button>
          </div>
        </div>
      </div>

      {selected && (
        <Modal
          isOpen={!!selected}
          onClose={() => setSelected(null)}
          title={`${selected.action} (${selected.module})`}
          subtitle={`${selected.user_name} · ${new Date(selected.created_at).toLocaleString()}`}
          maxWidth="4xl"
          footer={<button onClick={() => setSelected(null)} className="ui-button ui-button-secondary">Close</button>}
        >
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              {[
                ['Action', selected.action],
                ['Module', selected.module],
                ['User and role', `${selected.user_name} (${selected.user_role})`],
                ['Affected record', selected.record_name || selected.record_id || '-'],
              ].map(([label, value]) => (
                <div key={label} className="p-3 rounded-xl bg-grc-800/60 border border-grc-700/60">
                  <span className="text-grc-400 block mb-1">{label}</span>
                  <span className="font-semibold text-white break-words">{value}</span>
                </div>
              ))}
            </div>
            <div>
              <h4 className="text-xs font-bold text-grc-300 uppercase tracking-wider mb-2">Before and after</h4>
              <DiffViewer previousValue={selected.previous_value} newValue={selected.new_value} />
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
