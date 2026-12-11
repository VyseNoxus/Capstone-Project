import React, { useEffect, useMemo, useState } from 'react';
import { lockUnless } from '../../utils/access';
import { AlertOctagon, CheckCircle2, Clock, ListChecks, Plus } from 'lucide-react';
import { MetricCard } from '../common/MetricCard';
import { DataTable } from '../common/DataTable';
import { StatusBadge } from '../common/StatusBadge';
import { api } from '../../services/api';
import { Risk, RiskAssessmentExercise, RiskItem, RiskScoringFactor, RiskScoringMatrix } from '../../types';
import { useAuth } from '../../contexts/AuthContext';
import { activeRatings, ratingLabel } from '../../utils/riskScoring';
import { RiskRecordModal } from './RiskRecordModal';
import { RiskExcelControls } from './RiskExcelControls';
import { riskRecordColumns } from './riskUi';
import { canDeleteRecords, canEditItems, isItemOpen, primaryButtonClass } from './riskProgramme';

type ItemFilter = 'open' | 'overdue' | 'high' | 'closed' | 'all';

const HIGH_RATINGS = ['high', 'critical'];
const itemRating = (item: RiskItem) => item.current_rating || item.severity;

export const RiskItemsTab: React.FC<{
  /** Rating to filter by on open, e.g. when arriving from a Risk dashboard rating card. */
  initialRating?: string | null;
  /** Heat-map cell (current likelihood x impact) to filter by on open. */
  initialCell?: { likelihood: number; impact: number } | null;
  /** Status filter to apply on open. */
  initialFilter?: 'open' | 'overdue' | 'high' | 'closed' | null;
  risks: Risk[];
  matrix: RiskScoringMatrix | null;
  factors: RiskScoringFactor[];
  onDataChanged: () => void;
}> = ({ initialRating, initialCell, initialFilter, risks, matrix, factors, onDataChanged }) => {
  const { user } = useAuth();
  const [items, setItems] = useState<RiskItem[]>([]);
  const [assessments, setAssessments] = useState<RiskAssessmentExercise[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filter, setFilter] = useState<ItemFilter>(initialFilter || 'open');
  const [assessmentFilter, setAssessmentFilter] = useState('all');
  const [ratingFilter, setRatingFilter] = useState(initialRating || 'all');
  const [cellFilter, setCellFilter] = useState(initialCell || null);
  useEffect(() => { if (initialRating) { setRatingFilter(initialRating); setFilter('open'); } }, [initialRating]);
  useEffect(() => { if (initialCell) { setCellFilter(initialCell); setFilter('open'); } }, [initialCell]);
  useEffect(() => { if (initialFilter) setFilter(initialFilter); }, [initialFilter]);
  const [open, setOpen] = useState<{ id: string | null; mode: 'view' | 'edit' } | null>(null);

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
    const openItems = items.filter(isItemOpen);
    return {
      open: openItems.length,
      overdue: openItems.filter(i => i.is_overdue).length,
      high: openItems.filter(i => HIGH_RATINGS.includes(itemRating(i))).length,
      closed: items.length - openItems.length,
    };
  }, [items]);

  const visibleItems = useMemo(() => items.filter(item => {
    if (filter === 'open' && !isItemOpen(item)) return false;
    if (filter === 'overdue' && !item.is_overdue) return false;
    if (filter === 'high' && !(isItemOpen(item) && HIGH_RATINGS.includes(itemRating(item)))) return false;
    if (filter === 'closed' && isItemOpen(item)) return false;
    if (cellFilter && !(Math.round(Number(item.current_likelihood)) === cellFilter.likelihood && Math.round(Number(item.current_impact)) === cellFilter.impact)) return false;
    if (assessmentFilter === 'none' && item.assessment_id) return false;
    if (assessmentFilter !== 'all' && assessmentFilter !== 'none' && item.assessment_id !== assessmentFilter) return false;
    if (ratingFilter !== 'all' && itemRating(item) !== ratingFilter) return false;
    return true;
  }), [items, filter, assessmentFilter, ratingFilter, cellFilter]);

  const toggleFilter = (next: ItemFilter) => setFilter(current => (current === next ? 'all' : next));

  const deleteItem = async (item: RiskItem) => {
    if (!window.confirm(`Delete risk item "${item.item_code} - ${item.title}"? This cannot be undone.`)) return;
    try {
      await api.deleteRiskItem(item.id);
      setOpen(null);
      load();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to delete risk item');
    }
  };

  const canEdit = canEditItems(user?.role);
  const columns = riskRecordColumns<RiskItem>({
    toRow: i => ({
      code: i.item_code, title: i.title, system_name: i.system_name, gar_number: i.gar_number, owner: i.owner, category: i.category,
      score: i.current_score, rating: itemRating(i), likelihood: i.current_likelihood, impact: i.current_impact, status: i.status,
    }),
    matrix,
    canEdit: () => canEdit,
    canDelete: canDeleteRecords(user?.role),
    onRename: async (i, title) => { await api.updateRiskItem(i.id, { title }); await load(); },
    onEdit: i => setOpen({ id: i.id, mode: 'edit' }),
    onDelete: deleteItem,
    statusExtra: i => (i.is_overdue ? <StatusBadge status="overdue" size="sm" /> : null),
  });

  const filterLabel: Record<ItemFilter, string> = {
    open: 'Open', overdue: 'Overdue', high: 'High & Critical (open)', closed: 'Closed', all: 'All',
  };
  const openRecord = open?.id ? items.find(i => i.id === open.id) || null : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-grc-700/80 pb-4">
        <div>
          <h3 className="font-bold text-base text-white">Risk Items</h3>
          <p className="text-xs text-grc-400">Risk issues raised by risk assessments, audits, incidents and other sources, from identification to closure.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <RiskExcelControls onImported={() => { load(); onDataChanged(); }} />
          <button onClick={() => setOpen({ id: null, mode: 'edit' })} className={primaryButtonClass} {...lockUnless(canEdit)}>
            <Plus className="w-4 h-4" /> New Risk Item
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
        <MetricCard title="Open Items" value={metrics.open} subtitle="Open or in progress" icon={ListChecks} variant="brand" active={filter === 'open'} onClick={() => toggleFilter('open')} />
        <MetricCard title="Closed Items" value={metrics.closed} subtitle="Resolved with closure notes" icon={CheckCircle2} variant="success" active={filter === 'closed'} onClick={() => toggleFilter('closed')} />
        <MetricCard title="Overdue" value={metrics.overdue} subtitle="Open past remediation date" icon={Clock} variant="danger" active={filter === 'overdue'} onClick={() => toggleFilter('overdue')} />
        <MetricCard title="High Risk" value={metrics.high} subtitle="Open items rated High or above" icon={AlertOctagon} variant="warning" active={filter === 'high'} onClick={() => toggleFilter('high')} />
      </div>

      {isLoading ? (
        <div className="p-8 rounded-2xl theme-bg-card theme-border border text-sm theme-text-secondary">Loading risk items...</div>
      ) : (
        <DataTable
          columns={columns}
          data={visibleItems}
          searchPlaceholder="Search items by ID, title, system, GAR, owner..."
          searchKeys={['item_code', 'title', 'system_name', 'gar_number', 'owner', 'category', 'assessment_code', 'risk_code']}
          onRowClick={i => setOpen({ id: i.id, mode: 'view' })}
          emptyMessage={filter === 'all' ? 'No risk items recorded yet.' : `No ${filterLabel[filter].toLowerCase()} risk items match the current filters.`}
          filterComponent={
            <div className="flex gap-2">
              {cellFilter && (
                <button type="button" onClick={() => setCellFilter(null)} title="Clear the heat-map cell filter" className="px-2.5 py-2 rounded-lg border border-brand-500/40 bg-brand-500/10 text-brand-300 text-xs font-semibold whitespace-nowrap">
                  L{cellFilter.likelihood} x I{cellFilter.impact} ✕
                </button>
              )}
              <select value={filter} onChange={e => setFilter(e.target.value as ItemFilter)} aria-label="Filter by status" className="bg-grc-800 border border-grc-700 rounded-lg px-2 py-2 text-xs text-white">
                {(Object.keys(filterLabel) as ItemFilter[]).map(key => <option key={key} value={key}>{filterLabel[key]}</option>)}
              </select>
              <select value={ratingFilter} onChange={e => setRatingFilter(e.target.value)} aria-label="Filter by rating" className="bg-grc-800 border border-grc-700 rounded-lg px-2 py-2 text-xs text-white">
                <option value="all">All ratings</option>
                {[...activeRatings(matrix)].reverse().map(r => <option key={r} value={r}>{ratingLabel(r, matrix)}</option>)}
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

      {open && (open.id === null || openRecord) && (
        <RiskRecordModal
          kind="item"
          record={openRecord}
          initialMode={open.mode}
          matrix={matrix}
          factors={factors}
          risks={risks}
          assessments={assessments}
          onClose={() => setOpen(null)}
          onSaved={async () => { await load(); }}
          onDelete={record => deleteItem(record as RiskItem)}
        />
      )}
    </div>
  );
};
