import React, { useMemo } from 'react';
import { ChevronRight } from 'lucide-react';
import { RiskDeviation, RiskItem, RiskRating, RiskScoringMatrix } from '../../types';
import { RiskHeatMap } from './RiskHeatMap';
import { activeRatings, matrixSize, maxMatrixScore, ratingLabel } from '../../utils/riskScoring';

/**
 * Risk Management dashboard. Every figure comes from the Risk Items working list (plus Risk
 * Exceptions); the Enterprise Risk Register is the repository and has its own tab. Colours use
 * the Executive Overview tokens (.ex-root), so ratings look the same on both pages.
 */
export type ItemsPreset = {
  rating?: RiskRating;
  cell?: { likelihood: number; impact: number };
  filter?: 'open' | 'overdue' | 'high' | 'closed';
};

const ALL_RATINGS: RiskRating[] = ['critical', 'high', 'medium_high', 'medium', 'low'];
const SOURCE_LABELS: Record<string, string> = {
  risk_assessment: 'Risk assessment',
  audit: 'Audit',
  incident: 'Incident',
  vulnerability: 'Vulnerability',
  third_party: 'Third party',
  self_identified: 'Self-identified',
};
const DAY = 86400000;

const itemRating = (item: RiskItem) => (item.current_rating || item.severity) as RiskRating;
const dueDate = (item: RiskItem) => item.remediation_date || item.due_date || null;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const formatDate = (value: string | null) => (value ? new Date(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : 'No date');

const Panel: React.FC<{ title: string; subtitle?: string; action?: React.ReactNode; className?: string; children: React.ReactNode }> = ({ title, subtitle, action, className = '', children }) => (
  <section className={`ex-card ${className}`} aria-label={title}>
    <header className="flex items-start justify-between gap-3 mb-4">
      <div className="min-w-0">
        <h3 className="ex-strong font-bold text-base">{title}</h3>
        {subtitle && <p className="ex-muted text-xs mt-0.5">{subtitle}</p>}
      </div>
      {action}
    </header>
    {children}
  </section>
);

const Tile: React.FC<{ label: string; value: number; caption: string; detail: string; accent?: string; onOpen: () => void }> = ({ label, value, caption, detail, accent, onOpen }) => (
  <button type="button" onClick={onOpen} className="ex-card ex-kpi text-left group relative overflow-hidden" aria-label={`${label}: ${value} ${caption}. ${detail}`}>
    {accent && <span className="absolute left-0 top-0 bottom-0 w-1" style={{ background: accent }} aria-hidden />}
    <div className="flex items-center justify-between gap-2">
      <span className="ex-eyebrow">{label}</span>
      <ChevronRight className="w-4 h-4 ex-muted group-hover:translate-x-0.5 transition-transform" aria-hidden />
    </div>
    <p className="ex-kpi-value">{value}</p>
    <p className="ex-strong text-sm font-semibold">{caption}</p>
    <p className="ex-muted text-xs mt-1">{detail}</p>
  </button>
);

/** Labelled horizontal bar; the whole row is a button when onClick is given. */
const Bar: React.FC<{ label: React.ReactNode; value: number; max: number; color: string; title: string; onClick?: () => void; labelWidth?: string }> = ({ label, value, max, color, title, onClick, labelWidth = 'w-32' }) => {
  const body = (
    <>
      <span className={`${labelWidth} shrink-0 ex-text truncate text-left`}>{label}</span>
      <span className="flex-1 h-[14px] relative min-w-0">
        {value > 0 && <span className="ex-bar block h-full" style={{ width: `${Math.max((value / Math.max(max, 1)) * 100, 2)}%`, background: color }} />}
      </span>
      <span className="w-8 shrink-0 ex-strong font-semibold tabular-nums text-right">{value}</span>
    </>
  );
  return onClick
    ? <button type="button" onClick={onClick} title={title} className="w-full flex items-center gap-3 text-xs rounded-md -mx-1 px-1 py-0.5 hover:bg-[var(--focus-ring)]">{body}</button>
    : <div title={title} className="flex items-center gap-3 text-xs py-0.5">{body}</div>;
};

export const RiskDashboard: React.FC<{
  items: RiskItem[];
  deviations: RiskDeviation[];
  matrix: RiskScoringMatrix | null;
  thresholds: Partial<Record<RiskRating, [number, number]>>;
  onOpenItems: (preset: ItemsPreset) => void;
  onOpenExceptions: () => void;
}> = ({ items, deviations, matrix, thresholds, onOpenItems, onOpenExceptions }) => {
  const label = (rating: RiskRating) => ratingLabel(rating, matrix);
  // Bands the active matrix uses, highest first (a matrix may switch off Medium High).
  const RATINGS = useMemo(() => [...activeRatings(matrix)].reverse() as RiskRating[], [matrix]);
  const maxScore = maxMatrixScore(matrix);

  const d = useMemo(() => {
    const today = new Date(new Date().toDateString()).getTime();
    const open = items.filter(item => item.status !== 'closed');
    const byRating = Object.fromEntries(ALL_RATINGS.map(r => [r, 0])) as Record<RiskRating, number>;
    open.forEach(item => { if (item.current_rating || item.severity) byRating[itemRating(item)] = (byRating[itemRating(item)] || 0) + 1; });

    // Heat map cells: open items with a current likelihood and impact.
    const cells = new Map<string, { likelihood: number; impact: number; count: number; risks: Array<{ id: string; risk_code: string; risk_name: string; rating: string }> }>();
    const size = matrixSize(matrix);
    for (let l = 1; l <= size; l++) for (let i = 1; i <= size; i++) cells.set(`${l}-${i}`, { likelihood: l, impact: i, count: 0, risks: [] });
    let unscored = 0;
    open.forEach(item => {
      const cell = cells.get(`${Math.round(Number(item.current_likelihood))}-${Math.round(Number(item.current_impact))}`);
      if (!cell) { unscored += 1; return; }
      cell.count += 1;
      cell.risks.push({ id: item.id, risk_code: item.item_code, risk_name: item.title, rating: itemRating(item) });
    });

    // Remediation timeline for open items.
    const buckets = [
      { key: 'overdue', label: 'Overdue', count: 0, color: 'var(--ex-crit)' },
      { key: 'd30', label: 'Due in 30 days', count: 0, color: 'var(--ex-warn)' },
      { key: 'd90', label: 'Due in 31-90 days', count: 0, color: 'var(--ex-series)' },
      { key: 'later', label: 'Due after 90 days', count: 0, color: 'var(--ex-series)' },
      { key: 'none', label: 'No remediation date', count: 0, color: 'var(--ex-neutral)' },
    ];
    open.forEach(item => {
      const due = dueDate(item);
      if (!due) { buckets[4].count += 1; return; }
      const days = Math.round((new Date(due).getTime() - today) / DAY);
      if (item.is_overdue || days < 0) buckets[0].count += 1;
      else if (days <= 30) buckets[1].count += 1;
      else if (days <= 90) buckets[2].count += 1;
      else buckets[3].count += 1;
    });

    const tally = (key: (item: RiskItem) => string) => {
      const map = new Map<string, number>();
      open.forEach(item => map.set(key(item), (map.get(key(item)) || 0) + 1));
      return [...map.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    };

    const scored = open.filter(item => item.current_score !== null && item.current_score !== undefined);
    const both = scored.filter(item => item.inherent_score !== null && item.inherent_score !== undefined);
    const avg = (values: number[]) => (values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10 : null);

    const activeExceptions = deviations.filter(dev => dev.status === 'active');
    const exceptionRatings = Object.fromEntries(ALL_RATINGS.map(r => [r, 0])) as Record<RiskRating, number>;
    activeExceptions.forEach(dev => {
      const rating = (dev.current_rating || dev.risk_rating) as RiskRating | undefined;
      if (rating && rating in exceptionRatings) exceptionRatings[rating] += 1;
    });

    return {
      open,
      inProgress: open.filter(item => item.status === 'in_progress').length,
      closed: items.length - open.length,
      byRating,
      heatmap: [...cells.values()],
      unscored,
      buckets,
      overdue: buckets[0].count,
      byCategory: tally(item => item.category || 'Uncategorised'),
      bySource: tally(item => SOURCE_LABELS[item.source] || item.source || 'Other'),
      top: [...scored].sort((a, b) => Number(b.current_score) - Number(a.current_score) || a.item_code.localeCompare(b.item_code, undefined, { numeric: true })).slice(0, 6),
      reduction: { count: both.length, inherent: avg(both.map(i => Number(i.inherent_score))), current: avg(both.map(i => Number(i.current_score))) },
      exceptions: {
        active: activeExceptions.length,
        pending: deviations.filter(dev => dev.approval_status === 'pending').length,
        expiring: activeExceptions.filter(dev => dev.expiry_date && (new Date(dev.expiry_date).getTime() - today) / DAY <= 30).length,
        byRating: exceptionRatings,
      },
    };
  }, [items, deviations, matrix]);

  const severe = d.byRating.critical + d.byRating.high;
  const ratingMax = Math.max(1, ...RATINGS.map(r => d.byRating[r]));
  const bucketMax = Math.max(1, ...d.buckets.map(b => b.count));
  const categoryMax = Math.max(1, ...d.byCategory.map(c => c.count));
  const sourceMax = Math.max(1, ...d.bySource.map(c => c.count));
  const exceptionMax = Math.max(1, ...RATINGS.map(r => d.exceptions.byRating[r]));
  const range = (rating: RiskRating) => (thresholds[rating] ? `score ${thresholds[rating]![0]}-${thresholds[rating]![1]}` : '');

  return (
    <div className="ex-root space-y-6">
      {/* Headline figures */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Tile label="Open risk items" value={d.open.length} caption="being tracked" detail={`${d.inProgress} in progress · ${d.closed} closed`} onOpen={() => onOpenItems({ filter: 'open' })} />
        <Tile
          label={`${label('critical')} / ${label('high')}`}
          value={severe}
          caption="open items need priority treatment"
          detail={`${d.byRating.critical} ${label('critical')} · ${d.byRating.high} ${label('high')}`}
          accent={severe ? 'var(--ex-r-high)' : undefined}
          onOpen={() => onOpenItems({ filter: 'high' })}
        />
        <Tile
          label="Overdue remediation"
          value={d.overdue}
          caption="open items past their date"
          detail={`${d.buckets[1].count} more due in the next 30 days`}
          accent={d.overdue ? 'var(--ex-crit)' : undefined}
          onOpen={() => onOpenItems({ filter: 'overdue' })}
        />
        <Tile
          label="Risk exceptions"
          value={d.exceptions.active}
          caption="active exceptions"
          detail={`${d.exceptions.expiring} expiring in 30 days · ${d.exceptions.pending} pending approval`}
          accent={d.exceptions.expiring ? 'var(--ex-warn)' : undefined}
          onOpen={onOpenExceptions}
        />
      </div>

      {/* Where the risk sits */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-7">
          <RiskHeatMap
            heatmapData={d.heatmap}
            matrix={matrix}
            subtitle={`Open risk items by current likelihood and impact. Click a cell to list its items.${d.unscored ? ` ${plural(d.unscored, 'unscored item')} not plotted.` : ''}`}
            onSelectCell={cell => cell && onOpenItems({ cell })}
          />
        </div>
        <div className="xl:col-span-5 space-y-6">
          <Panel title="Open items by rating" subtitle="Current rating; click a rating to list its items">
            <div className="space-y-1.5">
              {RATINGS.map(rating => (
                <Bar
                  key={rating}
                  label={<span className="flex items-center gap-2"><span className="ex-swatch" style={{ background: `var(--ex-r-${rating})` }} aria-hidden />{label(rating)} <span className="ex-muted">{range(rating)}</span></span>}
                  labelWidth="w-44"
                  value={d.byRating[rating]}
                  max={ratingMax}
                  color={`var(--ex-r-${rating})`}
                  title={`${plural(d.byRating[rating], 'open item')} rated ${label(rating)}`}
                  onClick={() => onOpenItems({ rating })}
                />
              ))}
            </div>
          </Panel>
          <Panel title="Effect of existing controls" subtitle="Average score of open items with both scores recorded">
            {d.reduction.count === 0 ? (
              <p className="ex-muted text-xs">No open item has both an inherent and a current score yet.</p>
            ) : (
              <div className="space-y-3 text-xs">
                {([['Inherent (before controls)', d.reduction.inherent!, 'var(--ex-neutral)'], ['Current (after controls)', d.reduction.current!, 'var(--ex-series)']] as const).map(([name, value, color]) => (
                  <div key={name} className="flex items-center gap-3" title={`${name}: average ${value} out of ${maxScore}`}>
                    <span className="w-40 shrink-0 ex-text">{name}</span>
                    <span className="flex-1 h-[14px] ex-grid-25"><span className="ex-bar block h-full" style={{ width: `${(value / maxScore) * 100}%`, background: color }} /></span>
                    <span className="w-10 shrink-0 text-right ex-strong font-semibold tabular-nums">{value}</span>
                  </div>
                ))}
                <p className="ex-muted">
                  {d.reduction.inherent! > d.reduction.current!
                    ? <>Controls lower the average score by <strong className="ex-strong">{Math.round((d.reduction.inherent! - d.reduction.current!) * 10) / 10}</strong> points across {plural(d.reduction.count, 'item')}.</>
                    : <>Controls have not yet lowered the average score across {plural(d.reduction.count, 'item')}.</>}
                </p>
              </div>
            )}
          </Panel>
        </div>
      </div>

      {/* What needs attention */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <Panel className="xl:col-span-7" title="Top open risk items" subtitle={`Highest current score (out of ${maxScore}). A ring marks the inherent score where recorded.`}>
          {d.top.length === 0 ? <p className="ex-muted text-xs">No scored open risk items.</p> : (
            <div className="space-y-3">
              {d.top.map(item => {
                const rating = itemRating(item);
                const due = dueDate(item);
                return (
                  <div key={item.id} className="flex items-center gap-3 text-xs" title={`${item.item_code} ${item.title}: current ${item.current_score}${item.inherent_score != null ? `, inherent ${item.inherent_score}` : ''}`}>
                    <div className="w-[42%] shrink-0 min-w-0">
                      <p className="ex-text font-medium truncate"><span className="ex-muted font-mono mr-1.5">{item.item_code}</span>{item.title}</p>
                      <p className={`truncate ${item.is_overdue ? 'text-[color:var(--ex-crit)] font-semibold' : 'ex-muted'}`}>
                        {item.person_in_charge || item.owner || 'Unassigned'} · {!due ? 'no remediation date' : `${item.is_overdue ? 'overdue since' : 'due'} ${formatDate(due)}`}
                      </p>
                    </div>
                    <div className="flex-1 h-[14px] relative ex-grid-25">
                      <div className="ex-bar h-full" style={{ width: `${(Number(item.current_score) / maxScore) * 100}%`, background: `var(--ex-r-${rating})` }} />
                      {item.inherent_score != null && <span className="ex-ring absolute top-1/2" style={{ left: `${(Number(item.inherent_score) / maxScore) * 100}%` }} aria-hidden />}
                    </div>
                    <span className="w-16 shrink-0 text-right">
                      <span className="ex-strong font-semibold tabular-nums">{Number(item.current_score)}</span>
                      <span className="ex-muted block text-[10px] leading-tight">{label(rating)}</span>
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </Panel>
        <Panel className="xl:col-span-5" title="Remediation timeline" subtitle="Open items by remediation date">
          <div className="space-y-1.5">
            {d.buckets.map(bucket => (
              <Bar
                key={bucket.key}
                label={bucket.label}
                value={bucket.count}
                max={bucketMax}
                color={bucket.color}
                title={`${plural(bucket.count, 'open item')}: ${bucket.label.toLowerCase()}`}
                onClick={bucket.key === 'overdue' ? () => onOpenItems({ filter: 'overdue' }) : undefined}
              />
            ))}
          </div>
        </Panel>
      </div>

      {/* Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Panel title="By category" subtitle="Open risk items">
          {d.byCategory.length === 0 ? <p className="ex-muted text-xs">No open risk items.</p> : (
            <div className="space-y-1.5">
              {d.byCategory.slice(0, 8).map(c => <Bar key={c.name} label={c.name.replace(/_/g, ' ')} value={c.count} max={categoryMax} color="var(--ex-series)" title={`${c.name}: ${plural(c.count, 'open item')}`} />)}
            </div>
          )}
        </Panel>
        <Panel title="By source" subtitle="Where open risk items were raised">
          {d.bySource.length === 0 ? <p className="ex-muted text-xs">No open risk items.</p> : (
            <div className="space-y-1.5">
              {d.bySource.map(c => <Bar key={c.name} label={c.name} value={c.count} max={sourceMax} color="var(--ex-series)" title={`${c.name}: ${plural(c.count, 'open item')}`} />)}
            </div>
          )}
        </Panel>
        <Panel
          title="Active exceptions by rating"
          subtitle="Approved, time-bound exceptions"
          action={<button type="button" onClick={onOpenExceptions} className="ex-link shrink-0">View all <ChevronRight className="w-3.5 h-3.5" aria-hidden /></button>}
        >
          {d.exceptions.active === 0 ? <p className="ex-muted text-xs">No active risk exceptions.</p> : (
            <div className="space-y-1.5">
              {RATINGS.map(rating => (
                <Bar
                  key={rating}
                  label={<span className="flex items-center gap-2"><span className="ex-swatch" style={{ background: `var(--ex-r-${rating})` }} aria-hidden />{label(rating)}</span>}
                  value={d.exceptions.byRating[rating]}
                  max={exceptionMax}
                  color={`var(--ex-r-${rating})`}
                  title={`${plural(d.exceptions.byRating[rating], 'active exception')} rated ${label(rating)}`}
                />
              ))}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
};
