import React, { useEffect, useMemo, useState } from 'react';
import { AlertOctagon, CheckCircle2, Clock, Edit, ListChecks, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { MetricCard } from '../common/MetricCard';
import { DataTable, Column } from '../common/DataTable';
import { StatusBadge } from '../common/StatusBadge';
import { api } from '../../services/api';
import { Risk, RiskAssessmentExercise, RiskItem } from '../../types';
import { useAuth } from '../../contexts/AuthContext';
import { RiskItemFormModal } from './RiskItemFormModal';
import { ITEM_SOURCE_LABELS, canDeleteRecords, canEditItems, dateValue, formatDate, isItemOpen, primaryButtonClass } from './riskProgramme';

type ItemFilter = 'open' | 'overdue' | 'high' | 'closed' | 'all';

const SEVERITY_RANK: Record<string, number> = { critical: 4, high: 3, medium: 2, low: 1 };

export const RiskItemsTab: React.FC<{ risks: Risk[] }> = ({ risks }) => {
  const { user } = useAuth();
  const [items, setItems] = useState<RiskItem[]>([]);
  const [assessments, setAssessments] = useState<RiskAssessmentExercise[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filter, setFilter] = useState<ItemFilter>('open');
  const [assessmentFilter, setAssessmentFilter] = useState('all');
  const [severityFilter, setSeverityFilter] = useState('all');
  const [editing, setEditing] = useState<{ item: RiskItem | null; closeMode?: boolean } | null>(null);

  const load = async () => {
    try {
      setIsLoading(true);
      setLoadError(null);
      const [itemsRes, assessmentsRes] = await Promise.all([api.getRiskItems(), api.getRiskAssessmentExercises()]);
      setItems(itemsRes.items || []);
      setAssessments(assessmentsRes.assessments || []);
    } catch (err) {
      console.error('Failed to load risk items:', err);
      setLoadError('Risk items could not be loaded. Check the API connection and retry.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const metrics = useMemo(() => {
    const open = items.filter(isItemOpen);
    return {
      open: open.length,
      overdue: open.filter(i => i.is_overdue).length,
      high: open.filter(i => i.severity === 'high' || i.severity === 'critical').length,
      closed: items.length - open.length,
    };
  }, [items]);

  const visibleItems = useMemo(() => items.filter(item => {
    if (filter === 'open' && !isItemOpen(item)) return false;
    if (filter === 'overdue' && !item.is_overdue) return false;
    if (filter === 'high' && !(isItemOpen(item) && (item.severity === 'high' || item.severity === 'critical'))) return false;
    if (filter === 'closed' && isItemOpen(item)) return false;
    if (assessmentFilter === 'none' && item.assessment_id) return false;
    if (assessmentFilter !== 'all' && assessmentFilter !== 'none' && item.assessment_id !== assessmentFilter) return false;
    if (severityFilter !== 'all' && item.severity !== severityFilter) return false;
    return true;
  }), [items, filter, assessmentFilter, severityFilter]);

  const toggleFilter = (next: ItemFilter) => setFilter(current => (current === next ? 'all' : next));

  const reopenItem = async (item: RiskItem) => {
    if (!window.confirm(`Reopen risk item ${item.item_code}? Its closure record will be cleared.`)) return;
    try {
      await api.updateRiskItem(item.id, { status: 'open' });
      load();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to reopen risk item');
    }
  };

  const deleteItem = async (item: RiskItem) => {
    if (!window.confirm(`Delete risk item "${item.item_code} - ${item.title}"? This cannot be undone.`)) return;
    try {
      await api.deleteRiskItem(item.id);
      load();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to delete risk item');
    }
  };

  const canEdit = canEditItems(user?.role);
  const canDelete = canDeleteRecords(user?.role);

  const columns: Column<RiskItem>[] = [
    { header: 'Item ID', accessor: i => <span className="font-mono font-bold text-brand-400 whitespace-nowrap">{i.item_code}</span>, sortValue: i => i.item_code },
    {
      header: 'Risk Item',
      accessor: i => (
        <div className="max-w-xs">
          <p className="font-semibold text-white">{i.title}</p>
          {i.action_plan && <p className="text-[11px] text-grc-400 truncate" title={i.action_plan}>{i.action_plan}</p>}
        </div>
      ),
      sortValue: i => i.title,
    },
    { header: 'Severity', accessor: i => <StatusBadge status={i.severity} size="sm" />, sortValue: i => SEVERITY_RANK[i.severity] || 0 },
    { header: 'Owner', accessor: 'owner' },
    {
      header: 'Source',
      accessor: i => (
        <div className="text-xs">
          <p className="text-grc-200">{ITEM_SOURCE_LABELS[i.source] || i.source}</p>
          {i.assessment_code && <p className="font-mono text-[11px] text-grc-400" title={i.assessment_title || ''}>{i.assessment_code}</p>}
        </div>
      ),
      sortValue: i => i.assessment_code || ITEM_SOURCE_LABELS[i.source],
    },
    {
      header: 'Register Risk',
      accessor: i => i.risk_code
        ? <span className="font-mono text-xs text-brand-400" title={i.risk_name || ''}>{i.risk_code}</span>
        : <span className="text-xs text-grc-500">Not linked</span>,
      sortValue: i => i.risk_code,
    },
    {
      header: 'Due / Closed',
      accessor: i => isItemOpen(i)
        ? <span className={`text-xs font-mono ${i.is_overdue ? 'text-rose-400 font-semibold' : 'text-grc-300'}`}>{formatDate(i.due_date)}{i.is_overdue ? ' (overdue)' : ''}</span>
        : <span className="text-xs font-mono text-grc-400">Closed {formatDate(i.closed_date)}</span>,
      sortValue: i => dateValue(isItemOpen(i) ? i.due_date : i.closed_date),
    },
    { header: 'Status', accessor: i => <StatusBadge status={i.status} size="sm" />, sortValue: i => i.status },
    {
      header: 'Actions',
      sortable: false,
      accessor: i => (
        <div className="flex items-center gap-1.5" onClick={e => e.stopPropagation()}>
          {canEdit && isItemOpen(i) && (
            <button onClick={() => setEditing({ item: i, closeMode: true })} className="ui-button ui-button-icon ui-button-secondary" title="Close Item">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            </button>
          )}
          {canEdit && !isItemOpen(i) && (
            <button onClick={() => reopenItem(i)} className="ui-button ui-button-icon ui-button-secondary" title="Reopen Item">
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
          {canEdit && (
            <button onClick={() => setEditing({ item: i })} className="ui-button ui-button-icon ui-button-warning" title="Edit Item">
              <Edit className="w-3.5 h-3.5" />
            </button>
          )}
          {canDelete && (
            <button onClick={() => deleteItem(i)} className="ui-button ui-button-icon ui-button-danger" title="Delete Item">
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ),
    },
  ];

  const filterLabel: Record<ItemFilter, string> = {
    open: 'Open', overdue: 'Overdue', high: 'High & Critical (open)', closed: 'Closed', all: 'All',
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-grc-700/80 pb-4">
        <div>
          <h3 className="font-bold text-base text-white">Risk Items</h3>
          <p className="text-xs text-grc-400">Open and closed risk items raised by risk assessments, audits, incidents and other sources.</p>
        </div>
        {canEdit && (
          <button onClick={() => setEditing({ item: null })} className={primaryButtonClass}>
            <Plus className="w-4 h-4" /> New Risk Item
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
        <MetricCard title="Open Items" value={metrics.open} subtitle="Open or in progress" icon={ListChecks} variant="brand" active={filter === 'open'} onClick={() => toggleFilter('open')} />
        <MetricCard title="Overdue" value={metrics.overdue} subtitle="Open past target closure date" icon={Clock} variant="danger" active={filter === 'overdue'} onClick={() => toggleFilter('overdue')} />
        <MetricCard title="High & Critical" value={metrics.high} subtitle="Open items needing priority action" icon={AlertOctagon} variant="warning" active={filter === 'high'} onClick={() => toggleFilter('high')} />
        <MetricCard title="Closed Items" value={metrics.closed} subtitle="Resolved with closure notes" icon={CheckCircle2} variant="success" active={filter === 'closed'} onClick={() => toggleFilter('closed')} />
      </div>

      {isLoading ? (
        <div className="p-8 rounded-2xl theme-bg-card theme-border border text-sm theme-text-secondary">Loading risk items...</div>
      ) : (
        <DataTable
          columns={columns}
          data={visibleItems}
          searchPlaceholder="Search items by ID, title, owner..."
          searchKeys={['item_code', 'title', 'owner', 'business_unit', 'assessment_code', 'risk_code']}
          onRowClick={canEdit ? (i => setEditing({ item: i })) : undefined}
          emptyMessage={filter === 'all' ? 'No risk items recorded yet.' : `No ${filterLabel[filter].toLowerCase()} risk items match the current filters.`}
          filterComponent={
            <div className="flex gap-2">
              <select value={filter} onChange={e => setFilter(e.target.value as ItemFilter)} aria-label="Filter by status" className="bg-grc-800 border border-grc-700 rounded-lg px-2 py-2 text-xs text-white">
                {(Object.keys(filterLabel) as ItemFilter[]).map(key => <option key={key} value={key}>{filterLabel[key]}</option>)}
              </select>
              <select value={severityFilter} onChange={e => setSeverityFilter(e.target.value)} aria-label="Filter by severity" className="bg-grc-800 border border-grc-700 rounded-lg px-2 py-2 text-xs text-white">
                <option value="all">All severities</option>
                <option value="critical">Critical</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
              <select value={assessmentFilter} onChange={e => setAssessmentFilter(e.target.value)} aria-label="Filter by risk assessment" className="bg-grc-800 border border-grc-700 rounded-lg px-2 py-2 text-xs text-white max-w-[220px]">
                <option value="all">All assessments</option>
                <option value="none">Not from an assessment</option>
                {assessments.map(a => <option key={a.id} value={a.id}>{a.assessment_code} - {a.title}</option>)}
              </select>
            </div>
          }
        />
      )}

      <RiskItemFormModal
        isOpen={!!editing}
        item={editing?.item}
        closeMode={editing?.closeMode}
        assessments={assessments}
        risks={risks}
        onClose={() => setEditing(null)}
        onSaved={load}
      />
    </div>
  );
};
