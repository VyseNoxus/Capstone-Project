import React, { useEffect, useRef, useState } from 'react';
import { lockUnless } from '../../utils/access';
import { Check, Edit, Pencil, Trash2, X } from 'lucide-react';
import { Column } from '../common/DataTable';
import { StatusBadge } from '../common/StatusBadge';
import { RiskRating, RiskScoringFactor, RiskScoringMatrix } from '../../types';
import { factorsOf, levelLabel, matrixSize, ratingLabel, scoreFactors } from '../../utils/riskScoring';

/** Shared building blocks for the risk tabs, so the register, items and exceptions look alike. */

export const RiskRatingBadge: React.FC<{
  rating?: RiskRating | string | null;
  score?: number | null;
  matrix?: RiskScoringMatrix | null;
  size?: 'sm' | 'md';
}> = ({ rating, score, matrix, size = 'sm' }) => {
  const sizeClass = size === 'md' ? 'px-3 py-1 text-xs' : 'px-2 py-0.5 text-[11px]';
  if (!rating) return <span className={`risk-rating-badge rating-none ${sizeClass}`}>Not rated</span>;
  return (
    <span className={`risk-rating-badge rating-${rating} ${sizeClass}`} title={score != null ? `Score ${score}` : undefined}>
      {score != null && <span className="font-mono">{Number(score)}</span>}
      {score != null && <span aria-hidden className="opacity-60">·</span>}
      {ratingLabel(rating, matrix)}
    </span>
  );
};

/** Score & Rating table cell: current score/rating plus the current likelihood x impact. */
export const ScoreCell: React.FC<{
  score?: number | null;
  rating?: RiskRating | null;
  likelihood?: number | null;
  impact?: number | null;
  matrix?: RiskScoringMatrix | null;
}> = ({ score, rating, likelihood, impact, matrix }) => (
  <div className="flex flex-col items-start gap-0.5">
    <RiskRatingBadge rating={rating} score={score} matrix={matrix} />
    {likelihood != null && impact != null && (
      <span
        className="text-[10px] font-mono text-grc-400"
        title={`Likelihood ${levelLabel(likelihood, matrix?.likelihood_levels)} x Impact ${levelLabel(impact, matrix?.impact_levels)}`}
      >
        L{Number(likelihood)} x I{Number(impact)}
      </span>
    )}
  </div>
);

/** Active factors that have no rating yet. Every factor must be rated before a scoring is saved. */
export const unratedFactors = (factors: RiskScoringFactor[], ratings: Record<string, number> | null | undefined) =>
  [...factorsOf(factors, 'likelihood'), ...factorsOf(factors, 'impact')]
    .filter(f => ratings?.[f.code] === undefined || ratings?.[f.code] === null);

/** True when at least one factor has a rating. */
export const hasFactorRatings = (ratings: Record<string, number> | null | undefined) =>
  Boolean(ratings && Object.values(ratings).some(v => v !== undefined && v !== null));

/**
 * Factor ratings for an existing record. Records scored before factor ratings were kept fall back
 * to their overall likelihood and impact for each factor.
 */
export const factorRatingsFrom = (
  factors: RiskScoringFactor[],
  stored: Record<string, number> | null | undefined,
  likelihood?: number | null,
  impact?: number | null
): Record<string, number> | null => {
  const hasStored = stored && Object.keys(stored).length > 0;
  if (!hasStored && likelihood == null && impact == null) return null;
  // A factor added to the matrix after the record was scored stays unrated, so it has to be rated
  // on the next edit instead of silently taking a default.
  const ratings: Record<string, number> = {};
  const fill = (f: RiskScoringFactor, fallback: number | null | undefined) => {
    const value = stored?.[f.code] ?? (hasStored ? undefined : fallback);
    if (value !== undefined && value !== null) ratings[f.code] = Number(value);
  };
  factorsOf(factors, 'likelihood').forEach(f => fill(f, likelihood));
  factorsOf(factors, 'impact').forEach(f => fill(f, impact));
  return ratings;
};

const toneClasses = {
  inherent: { active: 'bg-amber-500 text-grc-950 border-amber-400', heading: 'text-amber-300' },
  current: { active: 'bg-brand-500 text-white border-brand-400', heading: 'text-brand-300' },
};

/** 1-5 rating buttons for each factor, with the level criteria as hints, and the live result. */
export const FactorScoringInput: React.FC<{
  title: string;
  tone: 'inherent' | 'current';
  factors: RiskScoringFactor[];
  matrix: RiskScoringMatrix | null;
  value: Record<string, number> | null;
  onChange: (value: Record<string, number> | null) => void;
  /** Allow the scoring to be left out (inherent scoring is optional). */
  optional?: boolean;
  hint?: string;
}> = ({ title, tone, factors, matrix, value, onChange, optional, hint }) => {
  const tones = toneClasses[tone];
  const missing = unratedFactors(factors, value);
  // The result is only shown once every factor is rated; a partial scoring would be misleading.
  const result = missing.length === 0 ? scoreFactors(value, factors, matrix) : null;

  if (!value) {
    return (
      <div className="rounded-xl border border-dashed border-grc-700 p-4 space-y-2">
        <p className={`text-xs font-bold uppercase tracking-wide ${tones.heading}`}>{title}</p>
        <p className="text-xs text-grc-400">{hint || 'Not assessed.'}</p>
        <button type="button" onClick={() => onChange({})} className="ui-button ui-button-secondary text-xs">
          Add {title.toLowerCase()}
        </button>
      </div>
    );
  }

  const group = (type: 'likelihood' | 'impact') => {
    const defs = factorsOf(factors, type);
    const levels = type === 'likelihood' ? matrix?.likelihood_levels : matrix?.impact_levels;
    const scale = Array.from({ length: matrixSize(matrix) }, (_, index) => index + 1);
    return (
      <div className="space-y-2">
        <p className="text-[11px] font-semibold uppercase text-grc-400">{type === 'likelihood' ? 'Likelihood factors' : 'Impact factors'}</p>
        {defs.map(factor => {
          const selected = value[factor.code];
          const criteria = selected ? factor.level_criteria?.[String(selected)] : undefined;
          return (
            <div key={factor.code} className="rounded-lg bg-grc-800/70 border border-grc-700 p-2 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-grc-200">{factor.name}</span>
                <span className={`text-[11px] ${selected ? 'text-grc-400' : 'text-amber-300 font-semibold'}`}>{selected ? `${selected} - ${levelLabel(selected, levels)}` : 'Not rated'}</span>
              </div>
              <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${scale.length}, minmax(0, 1fr))` }} role="group" aria-label={`${title}: ${factor.name}`}>
                {scale.map(level => (
                  <button
                    key={level}
                    type="button"
                    onClick={() => onChange({ ...value, [factor.code]: level })}
                    aria-pressed={selected === level}
                    title={`${level} - ${levelLabel(level, levels)}${factor.level_criteria?.[String(level)] ? `: ${factor.level_criteria[String(level)]}` : ''}`}
                    className={`h-7 rounded-md border text-xs font-bold transition-colors ${
                      selected === level ? tones.active : 'bg-grc-900/60 border-grc-700 text-grc-400 hover:text-white hover:bg-grc-700'
                    }`}
                  >
                    {level}
                  </button>
                ))}
              </div>
              {criteria && <p className="text-[11px] leading-snug text-grc-400 whitespace-pre-line">{criteria}</p>}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="rounded-xl border border-grc-700 bg-grc-900/40 p-3 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className={`text-xs font-bold uppercase tracking-wide ${tones.heading}`}>{title}</p>
        {optional && (
          <button type="button" onClick={() => onChange(null)} className="text-[11px] text-grc-400 hover:text-rose-300">
            Remove
          </button>
        )}
      </div>
      {group('likelihood')}
      {group('impact')}
      {missing.length > 0 && (
        <p className="text-[11px] text-amber-300">
          Rate every factor to calculate the risk: {missing.length} of {unratedFactors(factors, {}).length} not rated yet.
        </p>
      )}
      <ScoringResult result={result} matrix={matrix} />
    </div>
  );
};

const ScoringResult: React.FC<{ result: ReturnType<typeof scoreFactors>; matrix: RiskScoringMatrix | null }> = ({ result, matrix }) => (
  <div className="grid grid-cols-3 gap-2 text-center">
    <div className="rounded-lg bg-grc-950 border border-grc-800 p-2">
      <p className="text-[10px] uppercase text-grc-400">Likelihood</p>
      <p className="text-sm font-bold text-white">{result ? result.likelihood : '-'}</p>
      <p className="text-[10px] text-grc-400">{result ? levelLabel(result.likelihood, matrix?.likelihood_levels) : ''}</p>
    </div>
    <div className="rounded-lg bg-grc-950 border border-grc-800 p-2">
      <p className="text-[10px] uppercase text-grc-400">Impact</p>
      <p className="text-sm font-bold text-white">{result ? result.impact : '-'}</p>
      <p className="text-[10px] text-grc-400">{result ? levelLabel(result.impact, matrix?.impact_levels) : ''}</p>
    </div>
    <div className="rounded-lg bg-grc-950 border border-grc-800 p-2 flex flex-col items-center justify-center gap-1">
      <p className="text-[10px] uppercase text-grc-400">Risk</p>
      <RiskRatingBadge rating={result?.rating} score={result?.score} matrix={matrix} />
    </div>
  </div>
);

/** Read-only scoring: each factor's level, then likelihood, impact, score and rating. */
export const ScoringSummary: React.FC<{
  title: string;
  tone: 'inherent' | 'current';
  factors: RiskScoringFactor[];
  matrix: RiskScoringMatrix | null;
  values?: Record<string, number> | null;
  likelihood?: number | null;
  impact?: number | null;
  score?: number | null;
  rating?: RiskRating | null;
}> = ({ title, tone, factors, matrix, values, likelihood, impact, score, rating }) => {
  const heading = toneClasses[tone].heading;
  if (likelihood == null || impact == null) {
    return (
      <div className="rounded-xl border border-dashed border-grc-700 p-4">
        <p className={`text-xs font-bold uppercase tracking-wide ${heading}`}>{title}</p>
        <p className="text-xs text-grc-400 mt-1">Not assessed.</p>
      </div>
    );
  }
  const rows = (type: 'likelihood' | 'impact') => factorsOf(factors, type).map(f => {
    const level = values?.[f.code];
    const levels = type === 'likelihood' ? matrix?.likelihood_levels : matrix?.impact_levels;
    const scale = Array.from({ length: matrixSize(matrix) }, (_, index) => index + 1);
    return (
      <div key={f.code} className="flex items-center justify-between gap-2 text-xs" title={level ? f.level_criteria?.[String(level)] : undefined}>
        <span className="text-grc-300">{f.name}</span>
        <span className="font-mono text-white">{level ? `${level} - ${levelLabel(level, levels)}` : '-'}</span>
      </div>
    );
  });
  return (
    <div className="rounded-xl border border-grc-700 bg-grc-900/40 p-3 space-y-3">
      <p className={`text-xs font-bold uppercase tracking-wide ${heading}`}>{title}</p>
      {values && Object.keys(values).length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
          <div className="space-y-1">{rows('likelihood')}</div>
          <div className="space-y-1">{rows('impact')}</div>
        </div>
      )}
      <ScoringResult
        result={{ likelihood: Number(likelihood), impact: Number(impact), score: Number(score), rating: (rating || 'low') as RiskRating }}
        matrix={matrix}
      />
    </div>
  );
};

/** A title that can be renamed in place from the table. */
export const InlineTitle: React.FC<{ value: string; canEdit: boolean; onSave: (title: string) => Promise<void> }> = ({ value, canEdit, onSave }) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { if (!editing) setDraft(value); }, [value, editing]);
  useEffect(() => { if (editing) inputRef.current?.select(); }, [editing]);

  const save = async () => {
    const next = draft.trim();
    if (!next || next === value) { setEditing(false); setDraft(value); return; }
    setSaving(true);
    try {
      await onSave(next);
      setEditing(false);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to rename');
    } finally {
      setSaving(false);
    }
  };

  if (editing) {
    return (
      <div className="flex items-center gap-1 min-w-[220px]" onClick={e => e.stopPropagation()}>
        <input
          ref={inputRef}
          value={draft}
          disabled={saving}
          onChange={e => setDraft(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter') { e.preventDefault(); save(); }
            if (e.key === 'Escape') { setEditing(false); setDraft(value); }
          }}
          aria-label="Risk title"
          className="flex-1 px-2 py-1 rounded-md bg-grc-800 border border-brand-500 text-xs text-white"
        />
        <button type="button" onClick={save} disabled={saving} className="ui-button ui-button-icon ui-button-secondary" title="Save title">
          <Check className="w-3.5 h-3.5 text-emerald-400" />
        </button>
        <button type="button" onClick={() => { setEditing(false); setDraft(value); }} className="ui-button ui-button-icon ui-button-ghost" title="Cancel">
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div className="group flex items-start gap-1.5 max-w-sm">
      <span className="font-semibold text-white line-clamp-3 [overflow-wrap:anywhere]" title={value}>{value || <span className="text-grc-500 italic">Untitled</span>}</span>
      {canEdit && (
        <button
          type="button"
          onClick={e => { e.stopPropagation(); setEditing(true); }}
          className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-grc-400 hover:text-brand-300 transition-opacity mt-0.5"
          title="Rename"
          aria-label="Rename"
        >
          <Pencil className="w-3 h-3" />
        </button>
      )}
    </div>
  );
};

/** The fields the aligned risk tables show, taken from a register risk, risk item or exception. */
export interface RiskRecordRow {
  code: string;
  title: string;
  system_name?: string | null;
  gar_number?: string | null;
  owner?: string | null;
  category?: string | null;
  score?: number | null;
  rating?: RiskRating | null;
  likelihood?: number | null;
  impact?: number | null;
  status: string;
}

const RATING_RANK: Record<string, number> = { low: 1, medium: 2, medium_high: 3, high: 4, critical: 5 };

/**
 * Columns shared by the Enterprise Risk Register, Risk Items and Risk Exceptions tables:
 * Risk ID, Risk Title (editable), System / Asset, GAR, Owner, Category, Score & Rating, Status, Actions.
 */
export function riskRecordColumns<T>(options: {
  toRow: (record: T) => RiskRecordRow;
  matrix: RiskScoringMatrix | null;
  canEdit: (record: T) => boolean;
  canDelete: boolean;
  onRename: (record: T, title: string) => Promise<void>;
  onEdit: (record: T) => void;
  onDelete: (record: T) => void;
  /** Extra markup under the status badge (e.g. overdue, approval). */
  statusExtra?: (record: T) => React.ReactNode;
}): Column<T>[] {
  const { toRow, matrix } = options;
  const text = (value?: string | null) => (value ? <span className="[overflow-wrap:anywhere]">{value}</span> : <span className="text-grc-500">-</span>);
  const cell = '!px-3';
  return [
    {
      header: 'Risk ID',
      className: cell,
      accessor: r => <span className="font-mono font-bold text-brand-400 whitespace-nowrap">{toRow(r).code}</span>,
      sortValue: r => toRow(r).code,
    },
    {
      header: 'Risk Title',
      className: `${cell} min-w-[170px] max-w-[240px]`,
      accessor: r => <InlineTitle value={toRow(r).title} canEdit={options.canEdit(r)} onSave={title => options.onRename(r, title)} />,
      sortValue: r => toRow(r).title,
    },
    { header: 'System / Asset', className: `${cell} max-w-[130px]`, accessor: r => text(toRow(r).system_name), sortValue: r => toRow(r).system_name || '' },
    { header: 'GAR', className: `${cell} whitespace-nowrap`, accessor: r => <span className="font-mono text-xs text-grc-300">{text(toRow(r).gar_number)}</span>, sortValue: r => toRow(r).gar_number || '' },
    { header: 'Owner', className: `${cell} max-w-[130px]`, accessor: r => text(toRow(r).owner), sortValue: r => toRow(r).owner || '' },
    { header: 'Category', className: `${cell} max-w-[120px]`, accessor: r => <span className="text-xs text-grc-300">{text(toRow(r).category)}</span>, sortValue: r => toRow(r).category || '' },
    {
      header: 'Score & Rating',
      className: `${cell} whitespace-nowrap`,
      accessor: r => {
        const row = toRow(r);
        return <ScoreCell score={row.score} rating={row.rating} likelihood={row.likelihood} impact={row.impact} matrix={matrix} />;
      },
      sortValue: r => {
        const row = toRow(r);
        return row.score != null ? Number(row.score) : (RATING_RANK[row.rating || ''] || 0) / 10;
      },
    },
    {
      header: 'Status',
      className: cell,
      accessor: r => (
        <div className="flex flex-col items-start gap-1">
          <StatusBadge status={toRow(r).status} size="sm" />
          {options.statusExtra?.(r)}
        </div>
      ),
      sortValue: r => toRow(r).status,
    },
    {
      header: 'Actions',
      className: `${cell} whitespace-nowrap`,
      sortable: false,
      accessor: r => (
        <div className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
          <button type="button" onClick={() => options.onEdit(r)} className="ui-button ui-button-icon ui-button-warning" title="Edit" {...lockUnless(options.canEdit(r))}>
            <Edit className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={() => options.onDelete(r)} className="ui-button ui-button-icon ui-button-danger" title="Delete" {...lockUnless(options.canDelete, 'Only Admin and GRC users can do this')}>
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      ),
    },
  ];
}
