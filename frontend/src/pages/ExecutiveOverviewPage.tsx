import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronRight, CircleAlert, Pencil, Printer, RefreshCw, Table2 } from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../contexts/AuthContext';

/**
 * Executive Overview: one printable page summarising the four modules for senior management.
 * Charts are plain HTML so they follow the app theme and print cleanly. Colours are status colours
 * (validated for colour-vision deficiency in adjacent pairs); identity never relies on colour alone:
 * every bar row is labelled, stacked charts carry a legend, and every chart has a "Show data" table.
 */

type ModuleTab = 'governance' | 'risk' | 'compliance' | 'documents';
type Rating = 'low' | 'medium' | 'medium_high' | 'high' | 'critical';

interface Overview {
  generated_at: string;
  risk: {
    open_total: number;
    tracking: { min_rating: Rating; label?: string; ratings: Rating[]; open: number };
    items: { total: number; open: number; in_progress: number; closed: number; overdue: number };
    by_rating: Record<Rating, number>;
    unrated: number;
    rating_labels: Partial<Record<Rating, string>>;
    score_thresholds: Partial<Record<Rating, [number, number]>>;
    matrix_size?: number;
    max_score?: number;
    top_risks: Array<{ id: string; code: string; name: string; category: string; owner: string; current_score: number; current_rating: Rating; inherent_score: number | null; treatment_due: string | null; treatment_status: string | null }>;
    reduction: { risks_with_both_scores: number; avg_inherent: number | null; avg_current: number | null };
    exceptions: { active: number; expiring_30d: number };
  };
  compliance: {
    overall_percentage: number;
    target_percentage: number;
    frameworks: Array<StatusCounts & { id: string; code: string; name: string; version: string; total: number; applicable: number; compliance_percentage: number; domains: Array<StatusCounts & { key: string; title: string | null; total: number; compliance_percentage: number }> }>;
    gaps: { open: number; overdue: number };
  };
  governance: {
    open_findings: number;
    overdue_findings: number;
    critical_high_open: number;
    closed_last_90d: number;
    ageing: Array<{ key: string; label: string; critical: number; high: number; medium: number; low: number; not_rated: number; total: number }>;
    overdue_by_unit: Array<{ unit: string; count: number }>;
  };
  documents: {
    total: number;
    current: number;
    due_soon: number;
    overdue: number;
    no_review_date: number;
    current_percentage: number;
    upcoming: Array<{ id: string; number: string; title: string; owner: string; review_date: string; days: number; status: 'overdue' | 'due_soon' }>;
  };
}

interface StatusCounts { compliant: number; partially_compliant: number; non_compliant: number; not_applicable: number; not_assessed: number }

const RATING_ORDER: Rating[] = ['critical', 'high', 'medium_high', 'medium', 'low'];
const RATING_DEFAULT_LABEL: Record<Rating, string> = { critical: 'Critical', high: 'High', medium_high: 'Medium High', medium: 'Medium', low: 'Low' };
const COMPLIANCE_PARTS: Array<{ key: keyof StatusCounts; label: string; color: string }> = [
  { key: 'compliant', label: 'Compliant', color: 'var(--ex-good)' },
  { key: 'partially_compliant', label: 'Partially compliant', color: 'var(--ex-warn)' },
  { key: 'non_compliant', label: 'Non-compliant', color: 'var(--ex-crit)' },
  { key: 'not_assessed', label: 'Not assessed', color: 'var(--ex-neutral)' },
];
const SEVERITY_PARTS = [
  { key: 'critical' as const, label: 'Critical', color: 'var(--ex-r-critical)' },
  { key: 'high' as const, label: 'High', color: 'var(--ex-r-high)' },
  { key: 'medium' as const, label: 'Medium', color: 'var(--ex-r-medium)' },
  { key: 'low' as const, label: 'Low', color: 'var(--ex-r-low)' },
  { key: 'not_rated' as const, label: 'Not rated', color: 'var(--ex-neutral)' },
];
const COMMENTARY_KEY = 'grc.executive.commentary.v1';

const formatDate = (iso: string | null | undefined) =>
  iso ? new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

// ---------------------------------------------------------------------------
// Hover tooltip shared by every chart
// ---------------------------------------------------------------------------
interface Tip { x: number; y: number; lines: string[] }
const TipContext = React.createContext<(tip: Tip | null) => void>(() => undefined);
const useTip = (lines: string[]) => {
  const setTip = React.useContext(TipContext);
  return {
    onMouseMove: (event: React.MouseEvent) => setTip({ x: event.clientX, y: event.clientY, lines }),
    onMouseLeave: () => setTip(null),
    onFocus: (event: React.FocusEvent) => {
      const box = (event.target as HTMLElement).getBoundingClientRect();
      setTip({ x: box.left + box.width / 2, y: box.top, lines });
    },
    onBlur: () => setTip(null),
    tabIndex: 0,
    'aria-label': lines.join(', '),
  };
};

// ---------------------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------------------
type Tone = 'good' | 'warn' | 'crit' | 'neutral';
const TONE_META: Record<Tone, { label: string; icon: React.ElementType }> = {
  good: { label: 'On track', icon: CheckCircle2 },
  warn: { label: 'Needs attention', icon: AlertTriangle },
  crit: { label: 'Action required', icon: CircleAlert },
  neutral: { label: 'No data', icon: CircleAlert },
};

const StatusPill: React.FC<{ tone: Tone; label?: string }> = ({ tone, label }) => {
  const Icon = TONE_META[tone].icon;
  return (
    <span className={`ex-pill ex-pill-${tone}`}>
      <Icon className="w-3.5 h-3.5" aria-hidden /> {label || TONE_META[tone].label}
    </span>
  );
};

const KpiTile: React.FC<{ module: string; value: string; caption: string; detail: string; tone: Tone; onOpen: () => void }> = ({ module, value, caption, detail, tone, onOpen }) => (
  <button type="button" onClick={onOpen} className="ex-card ex-kpi text-left group" aria-label={`${module}: ${value} ${caption}. ${detail}. Open ${module}`}>
    <div className="flex items-center justify-between gap-2">
      <span className="ex-eyebrow">{module}</span>
      <ChevronRight className="w-4 h-4 ex-muted group-hover:translate-x-0.5 transition-transform print:hidden" aria-hidden />
    </div>
    <p className="ex-kpi-value">{value}</p>
    <p className="ex-strong text-sm font-semibold">{caption}</p>
    <p className="ex-muted text-xs mt-1 min-h-[2rem]">{detail}</p>
    <div className="mt-3"><StatusPill tone={tone} /></div>
  </button>
);

const Card: React.FC<{ title: string; subtitle?: string; actions?: React.ReactNode; className?: string; table?: { head: string[]; rows: Array<Array<string | number>> }; children: React.ReactNode }> = ({ title, subtitle, actions, className = '', table, children }) => {
  const [showTable, setShowTable] = useState(false);
  return (
    <section className={`ex-card ${className}`} aria-label={title}>
      <header className="flex items-start justify-between gap-3 mb-4">
        <div className="min-w-0">
          <h3 className="ex-strong font-bold text-base">{title}</h3>
          {subtitle && <p className="ex-muted text-xs mt-0.5">{subtitle}</p>}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {actions}
          {table && (
            <button type="button" onClick={() => setShowTable(v => !v)} aria-pressed={showTable} className="ex-link print:hidden" title="Show the values as a table">
              <Table2 className="w-3.5 h-3.5" aria-hidden /> {showTable ? 'Chart' : 'Data'}
            </button>
          )}
        </div>
      </header>
      {showTable && table ? (
        <div className="overflow-x-auto">
          <table className="ex-table">
            <thead><tr>{table.head.map(cell => <th key={cell}>{cell}</th>)}</tr></thead>
            <tbody>{table.rows.map((row, index) => <tr key={index}>{row.map((cell, i) => <td key={i}>{cell}</td>)}</tr>)}</tbody>
          </table>
        </div>
      ) : children}
    </section>
  );
};

const Legend: React.FC<{ items: Array<{ label: string; color: string }> }> = ({ items }) => (
  <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs ex-muted" aria-label="Legend">
    {items.map(item => (
      <li key={item.label} className="flex items-center gap-1.5">
        <span className="ex-swatch" style={{ background: item.color }} aria-hidden />{item.label}
      </li>
    ))}
  </ul>
);

/** One whole split into parts: thin, rounded, 2px surface gaps; zero parts draw nothing. */
const SegmentedBar: React.FC<{ parts: Array<{ label: string; value: number; color: string }>; height?: number; context: string }> = ({ parts, height = 10, context }) => {
  const total = parts.reduce((sum, part) => sum + part.value, 0);
  const visible = parts.filter(part => part.value > 0);
  if (!total) return <div className="ex-track rounded-full" style={{ height }} aria-label={`${context}: no data`} />;
  return (
    <div className="flex w-full gap-[2px]" style={{ height }} role="img" aria-label={`${context}: ${visible.map(p => `${p.label} ${p.value}`).join(', ')}`}>
      {visible.map(part => <Segment key={part.label} part={part} total={total} context={context} />)}
    </div>
  );
};
const Segment: React.FC<{ part: { label: string; value: number; color: string }; total: number; context: string }> = ({ part, total, context }) => {
  const tip = useTip([context, `${part.label}: ${part.value} (${Math.round((part.value / total) * 100)}%)`]);
  return <div {...tip} className="ex-seg rounded-full outline-none" style={{ flexGrow: part.value, flexBasis: 0, background: part.color, minWidth: 4 }} />;
};

/** A labelled horizontal bar: grows from the left baseline, 4px rounded data-end, value at the tip. */
const BarRow: React.FC<{ label: React.ReactNode; value: number; max: number; color: string; valueLabel?: string; tipLines: string[]; labelWidth?: string }> = ({ label, value, max, color, valueLabel, tipLines, labelWidth = 'w-28' }) => {
  const tip = useTip(tipLines);
  const width = max > 0 ? (value / max) * 100 : 0;
  return (
    <div className="flex items-center gap-3 text-xs" {...tip}>
      <div className={`${labelWidth} shrink-0 ex-text truncate`}>{label}</div>
      <div className="flex-1 flex items-center gap-2 min-w-0">
        <div className="flex-1 h-[14px] relative">
          {value > 0 && <div className="ex-bar h-full" style={{ width: `${Math.max(width, 1.5)}%`, background: color }} />}
        </div>
        <span className="w-14 shrink-0 ex-strong font-semibold tabular-nums text-right">{valueLabel ?? value}</span>
      </div>
    </div>
  );
};

/** Compliance % against the target: blue-on-blue meter with a target tick. */
const Meter: React.FC<{ value: number; target: number; label: string }> = ({ value, target, label }) => (
  <div className="relative h-[10px] ex-meter-track rounded-full" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} aria-label={`${label}: ${value}% against a ${target}% target`}>
    <div className="h-full rounded-full ex-meter-fill" style={{ width: `${Math.min(100, value)}%` }} />
    <div className="absolute -top-1 -bottom-1 w-[2px] ex-target" style={{ left: `${target}%` }} title={`Target ${target}%`} />
  </div>
);

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------
export const ExecutiveOverviewPage: React.FC<{ onNavigate: (tab: ModuleTab) => void }> = ({ onNavigate }) => {
  const { user } = useAuth();
  const canEditTarget = user?.role === 'admin' || user?.role === 'grc_user';
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tip, setTip] = useState<Tip | null>(null);
  const [frameworkId, setFrameworkId] = useState<string | null>(null);
  const [commentary, setCommentary] = useState(() => localStorage.getItem(COMMENTARY_KEY) || '');

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const overview: Overview = await api.getExecutiveOverview();
      setData(overview);
      setFrameworkId(current => current && overview.compliance.frameworks.some(f => f.id === current)
        ? current
        : (overview.compliance.frameworks.find(f => f.code.startsWith('CCOP')) || overview.compliance.frameworks[0])?.id || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The overview could not be loaded.');
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); }, []);
  useEffect(() => { localStorage.setItem(COMMENTARY_KEY, commentary); }, [commentary]);

  const framework = useMemo(() => data?.compliance.frameworks.find(f => f.id === frameworkId) || null, [data, frameworkId]);

  if (loading && !data) return <div className="p-8"><div className="ex-root ex-card text-sm ex-muted">Loading executive overview...</div></div>;
  if (error || !data) {
    return (
      <div className="p-8">
        <div className="ex-root ex-card flex items-center justify-between gap-4 text-sm" role="alert">
          <span>{error || 'No data.'}</span>
          <button type="button" onClick={load} className="ui-button ui-button-secondary">Retry</button>
        </div>
      </div>
    );
  }

  const { risk, compliance, governance, documents } = data;
  // Bars are scaled to the active matrix: 25 on a 5x5, 9 on a 3x3.
  const maxScore = risk.max_score || 25;
  const tickStep = risk.matrix_size && maxScore === risk.matrix_size * risk.matrix_size ? risk.matrix_size : 2;
  const scoreTicks = Array.from({ length: Math.floor(maxScore / tickStep) + 1 }, (_, index) => index * tickStep);
  const ratingLabel = (rating: Rating) => risk.rating_labels[rating] || RATING_DEFAULT_LABEL[rating];
  const tracked = risk.tracking.ratings; // highest first
  const trackedLabel = autoTrackedLabel(tracked, ratingLabel);
  const items = risk.items;
  const ratingMax = Math.max(1, ...RATING_ORDER.map(rating => risk.by_rating[rating]));
  const ageingMax = Math.max(1, ...governance.ageing.map(bucket => bucket.total));
  const unitMax = Math.max(1, ...governance.overdue_by_unit.map(unit => unit.count));
  const assessed = compliance.frameworks.reduce((sum, f) => sum + f.total - f.not_assessed, 0);
  const assessable = compliance.frameworks.reduce((sum, f) => sum + f.total, 0);

  const riskTone: Tone = risk.open_total === 0 ? 'neutral'
    : risk.tracking.open === 0 ? 'good'
    : tracked.includes('critical') && risk.by_rating.critical > 0 ? 'crit' : 'warn';
  const complianceTone: Tone = assessed === 0 ? 'neutral' : compliance.overall_percentage >= compliance.target_percentage ? 'good' : compliance.overall_percentage >= compliance.target_percentage - 20 ? 'warn' : 'crit';
  const auditTone: Tone = governance.open_findings === 0 ? 'good' : governance.overdue_findings > 0 ? 'crit' : 'warn';
  const documentTone: Tone = documents.total === 0 ? 'neutral' : documents.overdue > 0 ? 'crit' : documents.due_soon > 0 ? 'warn' : 'good';

  return (
    <TipContext.Provider value={setTip}>
      <div className="ex-root p-6 lg:p-8 space-y-6 max-w-[1600px] mx-auto">
        {/* Title bar */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h2 className="ex-strong text-xl font-bold tracking-tight">GRC posture at a glance</h2>
            <p className="ex-muted text-xs mt-1">
              As of {new Date(data.generated_at).toLocaleString(undefined, { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })}.
              {' '}Figures use the same rules as each module's own pages.
            </p>
          </div>
          <div className="flex items-center gap-2 print:hidden">
            <button type="button" onClick={load} disabled={loading} className="ui-button ui-button-secondary"><RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh</button>
            <button type="button" onClick={() => window.print()} className="ui-button ui-button-primary"><Printer className="w-3.5 h-3.5" /> Print / Save as PDF</button>
          </div>
        </div>

        {/* Headline figures */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 ex-avoid-break">
          <KpiTile
            module="Risk"
            value={String(risk.tracking.open)}
            caption={risk.tracking.label || `${trackedLabel} risk items open`}
            detail={`${tracked.map(rating => `${risk.by_rating[rating]} ${ratingLabel(rating)}`).join(', ')} of ${plural(risk.open_total, 'open risk item')}${risk.exceptions.active ? ` · ${plural(risk.exceptions.active, 'active exception')}` : ''}`}
            tone={riskTone}
            onOpen={() => onNavigate('risk')}
          />
          <KpiTile
            module="Compliance"
            value={`${compliance.overall_percentage}%`}
            caption={`overall compliance (target ${compliance.target_percentage}%)`}
            detail={`${assessed} of ${assessable} clauses assessed across ${plural(compliance.frameworks.length, 'framework')}${compliance.gaps.open ? ` · ${plural(compliance.gaps.open, 'open gap')}` : ''}`}
            tone={complianceTone}
            onOpen={() => onNavigate('compliance')}
          />
          <KpiTile
            module="Audit"
            value={String(governance.open_findings)}
            caption="open audit findings"
            detail={`${governance.overdue_findings} overdue · ${governance.critical_high_open} Critical / High · ${governance.closed_last_90d} closed in the last 90 days`}
            tone={auditTone}
            onOpen={() => onNavigate('governance')}
          />
          <KpiTile
            module="Documents"
            value={`${documents.current_percentage}%`}
            caption="of documents within review date"
            detail={`${documents.overdue} overdue · ${documents.due_soon} due in 90 days · ${documents.total} tracked${documents.no_review_date ? ` (${documents.no_review_date} without a review date)` : ''}`}
            tone={documentTone}
            onOpen={() => onNavigate('documents')}
          />
        </div>

        {/* Risk */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <Card
            className="xl:col-span-4 ex-avoid-break"
            title="Risk items overview"
            subtitle="Status of all risk items; bars show the current rating of open items"
            table={{ head: ['Rating', 'Score range', 'Open risk items'], rows: [
              ...RATING_ORDER.map(rating => [ratingLabel(rating), risk.score_thresholds[rating]?.join(' - ') || '', risk.by_rating[rating]]),
              ...(risk.unrated ? [['Not rated', '', risk.unrated]] : []),
              ['Open (incl. in progress)', '', items.open],
              ['In progress', '', items.in_progress],
              ['Closed', '', items.closed],
              ['Total risk items', '', items.total],
            ] }}
          >
            <div className="mb-5 pb-4 ex-divider-b grid grid-cols-3 gap-3 text-xs">
              <div><p className="ex-muted">Total risk items</p><p className="ex-strong text-lg font-bold">{items.total}</p></div>
              <div><p className="ex-muted">Open</p><p className="ex-strong text-lg font-bold">{items.open}</p>{items.in_progress > 0 && <p className="ex-muted">{items.in_progress} in progress</p>}</div>
              <div><p className="ex-muted">Closed</p><p className="ex-strong text-lg font-bold">{items.closed}</p></div>
            </div>
            <RiskTrackingEditor value={risk.tracking.min_rating} label={risk.tracking.label || ''} ratingLabel={ratingLabel} canEdit={canEditTarget} onSaved={load} />
            <div className="space-y-2.5">
              {RATING_ORDER.map(rating => (
                <BarRow
                  key={rating}
                  label={<span className="flex items-center gap-2"><span className="ex-swatch" style={{ background: `var(--ex-r-${rating})` }} aria-hidden />{ratingLabel(rating)}</span>}
                  value={risk.by_rating[rating]}
                  max={ratingMax}
                  color={`var(--ex-r-${rating})`}
                  tipLines={[`${ratingLabel(rating)} (score ${risk.score_thresholds[rating]?.join('-') || '-'})`, plural(risk.by_rating[rating], 'open risk item')]}
                />
              ))}
            </div>
            <div className="mt-5 pt-4 ex-divider grid grid-cols-2 gap-3 text-xs">
              <div><p className="ex-muted">Risk items overdue</p><p className="ex-strong text-lg font-bold">{items.overdue}</p></div>
              <div><p className="ex-muted">Exceptions expiring in 30 days</p><p className="ex-strong text-lg font-bold">{risk.exceptions.expiring_30d}</p></div>
            </div>
          </Card>

          <Card
            className="xl:col-span-8 ex-avoid-break"
            title="Top risk items"
            subtitle={`Open risk items with the highest current score (out of ${maxScore}). A ring marks the inherent score before controls, where it has been recorded.`}
            table={{
              head: ['Risk item', 'Owner', 'Current score', 'Rating', 'Inherent score', 'Remediation due'],
              rows: risk.top_risks.map(r => [`${r.code} ${r.name}`, r.owner, r.current_score, ratingLabel(r.current_rating), r.inherent_score ?? 'Not recorded', formatDate(r.treatment_due)]),
            }}
          >
            {risk.top_risks.length === 0 ? <p className="ex-muted text-sm">No scored open risk items.</p> : (
              <div className="space-y-3">
                {risk.top_risks.map(r => <TopRiskRow key={r.id} risk={r} ratingLabel={ratingLabel} maxScore={maxScore} />)}
                {/* Score axis: same columns as the rows, ticks placed at the gridline positions. */}
                <div className="flex items-center gap-3 text-[11px] ex-muted tabular-nums" aria-hidden>
                  <div className="w-[40%] shrink-0" />
                  <div className="flex-1 flex items-center gap-2 min-w-0">
                    <div className="flex-1 relative h-4">
                      {scoreTicks.map(tick => (
                        <span key={tick} className="absolute top-0" style={{ left: `${(tick / maxScore) * 100}%`, transform: tick === 0 ? 'none' : tick === maxScore ? 'translateX(-100%)' : 'translateX(-50%)' }}>{tick}</span>
                      ))}
                    </div>
                    <span className="w-12 shrink-0" />
                  </div>
                </div>
              </div>
            )}
            <p className="ex-muted text-xs mt-4 pt-3 ex-divider">
              {risk.reduction.risks_with_both_scores > 0
                ? <>Controls reduce the average score from <strong className="ex-strong">{risk.reduction.avg_inherent}</strong> to <strong className="ex-strong">{risk.reduction.avg_current}</strong> across {plural(risk.reduction.risks_with_both_scores, 'risk item')} with both scores recorded.</>
                : <>Inherent scores are not recorded yet, so the reduction achieved by controls cannot be shown. Rate the inherent factors on each risk item to add it.</>}
            </p>
          </Card>
        </div>

        {/* Compliance */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <Card
            className="xl:col-span-5 ex-avoid-break"
            title="Compliance by framework"
            subtitle={`(Compliant + half of partially compliant) / applicable clauses. Tick = ${compliance.target_percentage}% target.`}
            actions={canEditTarget ? <TargetEditor value={compliance.target_percentage} onSaved={load} /> : undefined}
            table={{
              head: ['Framework', 'Compliance %', 'Compliant', 'Partial', 'Non-compliant', 'Not assessed', 'Not applicable'],
              rows: compliance.frameworks.map(f => [f.name, `${f.compliance_percentage}%`, f.compliant, f.partially_compliant, f.non_compliant, f.not_assessed, f.not_applicable]),
            }}
          >
            <div className="space-y-5">
              {compliance.frameworks.map(f => (
                <div key={f.id}>
                  <div className="flex items-baseline justify-between gap-2 mb-1.5">
                    <span className="ex-text text-sm font-medium truncate">{f.name}</span>
                    <span className="ex-strong text-sm font-bold tabular-nums">{f.compliance_percentage}%</span>
                  </div>
                  <Meter value={f.compliance_percentage} target={compliance.target_percentage} label={f.name} />
                  <div className="mt-2">
                    <SegmentedBar context={`${f.name} clause status`} height={6} parts={COMPLIANCE_PARTS.map(part => ({ label: part.label, value: f[part.key], color: part.color }))} />
                  </div>
                  <p className="ex-muted text-[11px] mt-1">{f.total - f.not_assessed} of {f.total} clauses assessed</p>
                </div>
              ))}
            </div>
            <div className="mt-4 pt-3 ex-divider"><Legend items={COMPLIANCE_PARTS.map(({ label, color }) => ({ label, color }))} /></div>
          </Card>

          <Card
            className="xl:col-span-7 ex-avoid-break"
            title={framework ? `${framework.name}: status by ${framework.code.startsWith('CCOP') ? 'chapter' : 'clause group'}` : 'Status by chapter'}
            subtitle="Where the gaps are. Bars show the status mix of each chapter's assessable clauses."
            actions={
              <div className="flex flex-wrap gap-1 print:hidden" role="group" aria-label="Framework">
                {compliance.frameworks.map(f => (
                  <button key={f.id} type="button" onClick={() => setFrameworkId(f.id)} aria-pressed={f.id === frameworkId} className={`ex-chip ${f.id === frameworkId ? 'ex-chip-on' : ''}`}>
                    {f.code.replace(/-20\d\d$/, '').replace('ISO-IEC-', 'ISO ')}
                  </button>
                ))}
              </div>
            }
            table={framework ? {
              head: ['Chapter', 'Compliance %', 'Compliant', 'Partial', 'Non-compliant', 'Not assessed', 'Clauses'],
              rows: framework.domains.map(d => [`${d.key} ${d.title || ''}`.trim(), `${d.compliance_percentage}%`, d.compliant, d.partially_compliant, d.non_compliant, d.not_assessed, d.total]),
            } : undefined}
          >
            {framework && (
              <>
                <div className="mb-3"><Legend items={COMPLIANCE_PARTS.map(({ label, color }) => ({ label, color }))} /></div>
                <div className="space-y-2">
                  {framework.domains.map(d => (
                    <div key={d.key} className="grid grid-cols-[minmax(0,15rem)_1fr_3.25rem] items-center gap-3 text-xs">
                      <span className="ex-text truncate" title={`${d.key} ${d.title || ''}`}>
                        <span className="ex-muted tabular-nums inline-block w-8">{d.key}</span>{d.title || 'Clauses'}
                      </span>
                      <SegmentedBar context={`${d.key} ${d.title || ''} (${d.total} clauses)`} height={12} parts={COMPLIANCE_PARTS.map(part => ({ label: part.label, value: d[part.key], color: part.color }))} />
                      <span className="ex-strong font-semibold tabular-nums text-right" title="Compliance %">{d.total - d.not_assessed === 0 ? '—' : `${d.compliance_percentage}%`}</span>
                    </div>
                  ))}
                </div>
                <p className="ex-muted text-[11px] mt-3">— = no clause in the chapter assessed yet.</p>
              </>
            )}
          </Card>
        </div>

        {/* Audit and documents */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <Card
            className="xl:col-span-5 ex-avoid-break"
            title="Open audit findings by age"
            subtitle="Days past the agreed due date, by severity"
            table={{
              head: ['Age', ...SEVERITY_PARTS.map(part => part.label), 'Total'],
              rows: governance.ageing.map(b => [b.label, ...SEVERITY_PARTS.map(part => b[part.key]), b.total]),
            }}
          >
            <div className="mb-3"><Legend items={SEVERITY_PARTS.map(({ label, color }) => ({ label, color }))} /></div>
            <div className="space-y-3">
              {governance.ageing.map(bucket => (
                <div key={bucket.key} className="flex items-center gap-3 text-xs">
                  <span className="w-36 shrink-0 ex-text">{bucket.label}</span>
                  <div className="flex-1 flex items-center gap-2 min-w-0">
                    <div className="flex-1 h-[14px] flex">
                      <div className="flex gap-[2px] h-full" style={{ width: `${(bucket.total / ageingMax) * 100}%` }}>
                        {SEVERITY_PARTS.filter(part => bucket[part.key] > 0).map((part, index, shown) => (
                          <StackPart key={part.key} value={bucket[part.key]} color={part.color} last={index === shown.length - 1} lines={[bucket.label, `${part.label}: ${bucket[part.key]}`]} />
                        ))}
                      </div>
                    </div>
                    <span className="w-8 shrink-0 ex-strong font-semibold tabular-nums text-right">{bucket.total}</span>
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <Card
            className="xl:col-span-3 ex-avoid-break"
            title="Overdue findings by owner"
            subtitle="Business unit or action party"
            table={{ head: ['Owner', 'Overdue findings'], rows: governance.overdue_by_unit.map(u => [u.unit, u.count]) }}
          >
            {governance.overdue_by_unit.length === 0 ? <p className="ex-muted text-sm">No overdue findings.</p> : (
              <div className="space-y-2.5">
                {governance.overdue_by_unit.map(unit => (
                  <BarRow key={unit.unit} label={unit.unit} value={unit.count} max={unitMax} color="var(--ex-series)" tipLines={[unit.unit, plural(unit.count, 'overdue finding')]} labelWidth="w-24" />
                ))}
              </div>
            )}
          </Card>

          <Card
            className="xl:col-span-4 ex-avoid-break"
            title="Document reviews"
            subtitle={`${documents.total} tracked documents`}
            table={{
              head: ['Status', 'Documents'],
              rows: [['Current', documents.current], ['Due within 90 days', documents.due_soon], ['Overdue', documents.overdue], ['No review date', documents.no_review_date]],
            }}
          >
            <SegmentedBar
              context="Document review status"
              height={12}
              parts={[
                { label: 'Current', value: documents.current, color: 'var(--ex-good)' },
                { label: 'Due within 90 days', value: documents.due_soon, color: 'var(--ex-warn)' },
                { label: 'Overdue', value: documents.overdue, color: 'var(--ex-crit)' },
                { label: 'No review date', value: documents.no_review_date, color: 'var(--ex-neutral)' },
              ]}
            />
            <div className="mt-3">
              <Legend items={[
                { label: `Current ${documents.current}`, color: 'var(--ex-good)' },
                { label: `Due in 90 days ${documents.due_soon}`, color: 'var(--ex-warn)' },
                { label: `Overdue ${documents.overdue}`, color: 'var(--ex-crit)' },
                { label: `No review date ${documents.no_review_date}`, color: 'var(--ex-neutral)' },
              ]} />
            </div>
            <h4 className="ex-strong text-xs font-semibold mt-5 mb-2">Overdue and upcoming reviews</h4>
            {documents.upcoming.length === 0 ? <p className="ex-muted text-xs">Nothing due in the next 90 days.</p> : (
              <ul className="space-y-2">
                {documents.upcoming.map(doc => (
                  <li key={doc.id} className="flex items-start justify-between gap-3 text-xs">
                    <span className="min-w-0">
                      <span className="ex-text block truncate" title={doc.title}>{doc.title}</span>
                      <span className="ex-muted">{doc.number}{doc.owner ? ` · ${doc.owner}` : ''}</span>
                    </span>
                    <StatusPill tone={doc.status === 'overdue' ? 'crit' : 'warn'} label={doc.status === 'overdue' ? `${Math.abs(doc.days)} days overdue` : `Due ${formatDate(doc.review_date)}`} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        {/* Commentary */}
        <section className="ex-card ex-avoid-break" aria-label="Management commentary">
          <h3 className="ex-strong font-bold text-base">Management commentary</h3>
          <p className="ex-muted text-xs mt-0.5 mb-3 print:hidden">Optional narrative for the reader, e.g. what the Critical risks relate to and when they will be treated. Saved in this browser and included when printed.</p>
          <textarea
            value={commentary}
            onChange={event => setCommentary(event.target.value)}
            rows={4}
            placeholder="Add commentary for management..."
            className="w-full input print:hidden"
            aria-label="Management commentary"
          />
          <p className="hidden print:block ex-text text-sm whitespace-pre-wrap">{commentary || 'No commentary.'}</p>
        </section>

        {tip && (
          <div className="ex-tooltip print:hidden" style={{ left: tip.x + 12, top: tip.y + 12 }} role="tooltip">
            {tip.lines.map((line, index) => <div key={index} className={index === 0 ? 'font-semibold' : ''}>{line}</div>)}
          </div>
        )}
      </div>
    </TipContext.Provider>
  );
};

/** The Risk headline's automatic wording, built from the tracked ratings' labels ("Critical / High"). */
const autoTrackedLabel = (tracked: Rating[], ratingLabel: (rating: Rating) => string) => (
  tracked.length === 1 ? ratingLabel(tracked[0])
    : tracked.length === 2 ? `${ratingLabel(tracked[0])} / ${ratingLabel(tracked[1])}`
    : `${ratingLabel(tracked[tracked.length - 1])} to ${ratingLabel(tracked[0])}`
);
/** Ratings tracked from a given lowest rating, highest first. */
const trackedFrom = (min: Rating) => RATING_ORDER.slice(0, RATING_ORDER.indexOf(min) + 1);

/**
 * Inline editor for the Risk headline: the lowest rating it tracks (setting executive_risk_min_rating)
 * and, optionally, the organisation's own wording for it (setting executive_risk_headline_label).
 */
const RiskTrackingEditor: React.FC<{ value: Rating; label: string; ratingLabel: (rating: Rating) => string; canEdit: boolean; onSaved: () => void }> = ({ value, label, ratingLabel, canEdit, onSaved }) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Rating>(value);
  const [draftLabel, setDraftLabel] = useState(label);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const describe = (rating: Rating) => (rating === 'critical' ? `${ratingLabel(rating)} only` : `${ratingLabel(rating)} and above`);
  const automatic = `${autoTrackedLabel(trackedFrom(draft), ratingLabel)} risk items open`;
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      if (draft !== value) await api.updateSetting('executive_risk_min_rating', draft);
      if (draftLabel.trim() !== label) await api.updateSetting('executive_risk_headline_label', draftLabel.trim());
      setEditing(false);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The setting could not be saved.');
    } finally {
      setSaving(false);
    }
  };
  if (!editing) {
    return (
      <div className="-mt-1 mb-4 flex items-center justify-between gap-2 text-xs">
        <p className="ex-muted">
          Risk headline tracks <strong className="ex-strong">{describe(value)}</strong>
          {label && <> · shown as <strong className="ex-strong">“{label}”</strong></>}
        </p>
        {canEdit && (
          <button type="button" onClick={() => { setDraft(value); setDraftLabel(label); setEditing(true); }} className="ex-link print:hidden" title="Choose which risk ratings the Risk headline counts and how it is worded">
            <Pencil className="w-3.5 h-3.5" aria-hidden /> Change
          </button>
        )}
      </div>
    );
  }
  return (
    <form onSubmit={save} className="-mt-1 mb-4 space-y-2 print:hidden">
      <div className="flex flex-wrap items-center gap-1.5">
        <label className="ex-muted text-xs w-28" htmlFor="ex-track-select">Tracks</label>
        <select id="ex-track-select" value={draft} onChange={event => setDraft(event.target.value as Rating)} className="input !py-1 text-xs" autoFocus>
          {RATING_ORDER.map(rating => <option key={rating} value={rating}>{describe(rating)}</option>)}
        </select>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <label className="ex-muted text-xs w-28" htmlFor="ex-track-label">Headline wording</label>
        <input
          id="ex-track-label"
          type="text"
          value={draftLabel}
          onChange={event => setDraftLabel(event.target.value)}
          maxLength={60}
          placeholder={automatic}
          className="input !py-1 text-xs min-w-0 flex-1"
        />
      </div>
      <p className="ex-muted text-xs">Leave the wording empty to use “{automatic}”, which follows the rating labels in the Scoring Matrix.</p>
      <div className="flex items-center gap-1.5">
        <button type="submit" disabled={saving} className="ui-button ui-button-primary !py-1 !px-2 text-xs">{saving ? 'Saving...' : 'Save'}</button>
        <button type="button" onClick={() => { setEditing(false); setError(null); }} className="ui-button ui-button-secondary !py-1 !px-2 text-xs">Cancel</button>
      </div>
      {error && <p className="text-xs text-rose-400" role="alert">{error}</p>}
    </form>
  );
};

/** Inline editor for the organisation's compliance target (setting compliance_target_percentage). */
const TargetEditor: React.FC<{ value: number; onSaved: () => void }> = ({ value, onSaved }) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(value));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api.updateSetting('compliance_target_percentage', Number(draft));
      setEditing(false);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The target could not be saved.');
    } finally {
      setSaving(false);
    }
  };
  if (!editing) {
    return (
      <button type="button" onClick={() => { setDraft(String(value)); setEditing(true); }} className="ex-link print:hidden" title="Change the organisation's compliance target">
        <Pencil className="w-3.5 h-3.5" aria-hidden /> Target {value}%
      </button>
    );
  }
  return (
    <form onSubmit={save} className="flex flex-col items-end gap-1 print:hidden">
      <div className="flex items-center gap-1.5">
        <label className="ex-muted text-xs" htmlFor="ex-target-input">Target</label>
        <input id="ex-target-input" type="number" min={1} max={100} step={1} required value={draft} onChange={event => setDraft(event.target.value)} className="input w-16 !py-1 text-xs" autoFocus />
        <span className="ex-muted text-xs">%</span>
        <button type="submit" disabled={saving} className="ui-button ui-button-primary !py-1 !px-2 text-xs">{saving ? 'Saving...' : 'Save'}</button>
        <button type="button" onClick={() => { setEditing(false); setError(null); }} className="ui-button ui-button-secondary !py-1 !px-2 text-xs">Cancel</button>
      </div>
      {error && <p className="text-xs text-rose-400" role="alert">{error}</p>}
    </form>
  );
};

const StackPart: React.FC<{ value: number; color: string; last: boolean; lines: string[] }> = ({ value, color, last, lines }) => {
  const tip = useTip(lines);
  return <div {...tip} className={`h-full outline-none ${last ? 'ex-bar' : ''}`} style={{ flexGrow: value, flexBasis: 0, background: color, minWidth: 4 }} />;
};

const TopRiskRow: React.FC<{ risk: Overview['risk']['top_risks'][number]; ratingLabel: (rating: Rating) => string; maxScore: number }> = ({ risk, ratingLabel, maxScore }) => {
  const tip = useTip([
    `${risk.code} ${risk.name}`,
    `Current score ${risk.current_score} (${ratingLabel(risk.current_rating)})`,
    risk.inherent_score !== null ? `Inherent score ${risk.inherent_score}` : 'Inherent score not recorded',
    `Owner: ${risk.owner || 'Unassigned'}`,
    `Remediation due: ${formatDate(risk.treatment_due)}`,
  ]);
  return (
    <div className="flex items-center gap-3 text-xs" {...tip}>
      <div className="w-[40%] shrink-0 min-w-0">
        <p className="ex-text font-medium truncate" title={risk.name}><span className="ex-muted font-mono mr-1.5">{risk.code}</span>{risk.name}</p>
        <p className="ex-muted truncate">{risk.owner || 'Unassigned'} · remediation due {formatDate(risk.treatment_due)}</p>
      </div>
      <div className="flex-1 flex items-center gap-2 min-w-0">
        <div className="flex-1 h-[14px] relative ex-grid-25">
          <div className="ex-bar h-full" style={{ width: `${(risk.current_score / maxScore) * 100}%`, background: `var(--ex-r-${risk.current_rating})` }} />
          {risk.inherent_score !== null && (
            <span className="ex-ring absolute top-1/2" style={{ left: `${(risk.inherent_score / maxScore) * 100}%` }} aria-hidden />
          )}
        </div>
        <span className="w-12 shrink-0 text-right">
          <span className="ex-strong font-semibold tabular-nums">{risk.current_score}</span>
          <span className="ex-muted block text-[10px] leading-tight">{ratingLabel(risk.current_rating)}</span>
        </span>
      </div>
    </div>
  );
};
