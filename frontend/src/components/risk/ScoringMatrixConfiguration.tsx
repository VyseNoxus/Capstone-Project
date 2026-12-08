import React, { useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react';
import { FactorCalculationMethod, RISK_RATINGS, RiskRating, RiskScoringFactor, RiskScoringLevel, RiskScoringMatrix } from '../../types';
import { api } from '../../services/api';
import { useAuth } from '../../contexts/AuthContext';
import { DEFAULT_FACTORS, DEFAULT_RATING_LABELS, DEFAULT_THRESHOLDS, METHOD_LABELS, ratingForScore } from '../../utils/riskScoring';
import { canManageAssessments, fieldClass, labelClass } from './riskProgramme';

interface Props {
  matrix: RiskScoringMatrix | null;
  factors: RiskScoringFactor[];
  onChanged: () => Promise<void> | void;
}

type Band = { enabled: boolean; label: string; min: string; max: string };

const DEFAULT_LIKELIHOOD: RiskScoringLevel[] = ['Rare', 'Unlikely', 'Possible', 'Likely', 'Highly Likely'].map((label, i) => ({ level: i + 1, label, description: '' }));
const DEFAULT_IMPACT: RiskScoringLevel[] = ['Insignificant', 'Minor', 'Moderate', 'Major', 'Severe'].map((label, i) => ({ level: i + 1, label, description: '' }));

const bandsFrom = (matrix: RiskScoringMatrix | null): Record<RiskRating, Band> => {
  const thresholds = matrix?.score_thresholds && Object.keys(matrix.score_thresholds).length ? matrix.score_thresholds : DEFAULT_THRESHOLDS;
  const result = {} as Record<RiskRating, Band>;
  RISK_RATINGS.forEach(rating => {
    const range = thresholds[rating];
    result[rating] = {
      enabled: Array.isArray(range),
      label: matrix?.rating_labels?.[rating] || DEFAULT_RATING_LABELS[rating],
      min: range ? String(range[0]) : '',
      max: range ? String(range[1]) : '',
    };
  });
  return result;
};

const levelsFrom = (levels: RiskScoringLevel[] | undefined, fallback: RiskScoringLevel[]) =>
  fallback.map(def => {
    const found = levels?.find(l => l.level === def.level);
    return { level: def.level, label: found?.label || def.label, description: found?.description || '' };
  });

const sortFactors = (list: RiskScoringFactor[]) => [...list].sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));

export const ScoringMatrixConfiguration: React.FC<Props> = ({ matrix, factors, onChanged }) => {
  const { user } = useAuth();
  const canManage = canManageAssessments(user?.role);

  const [name, setName] = useState('');
  const [method, setMethod] = useState<RiskScoringMatrix['calculation_method']>('multiplication');
  const [likelihoodMethod, setLikelihoodMethod] = useState<FactorCalculationMethod>('equal_average');
  const [impactMethod, setImpactMethod] = useState<FactorCalculationMethod>('maximum');
  const [bands, setBands] = useState<Record<RiskRating, Band>>(bandsFrom(null));
  const [likelihoodLevels, setLikelihoodLevels] = useState<RiskScoringLevel[]>(DEFAULT_LIKELIHOOD);
  const [impactLevels, setImpactLevels] = useState<RiskScoringLevel[]>(DEFAULT_IMPACT);
  const [factorList, setFactorList] = useState<RiskScoringFactor[]>([]);
  const [removedFactorIds, setRemovedFactorIds] = useState<string[]>([]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [isDirty, setIsDirty] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const reset = () => {
    setName(matrix?.name || 'Enterprise Cyber Risk Matrix (5x5)');
    setMethod(matrix?.calculation_method === 'addition' ? 'addition' : 'multiplication');
    setLikelihoodMethod(matrix?.factor_calculation_method || 'equal_average');
    setImpactMethod(matrix?.impact_factor_method || 'maximum');
    setBands(bandsFrom(matrix));
    setLikelihoodLevels(levelsFrom(matrix?.likelihood_levels, DEFAULT_LIKELIHOOD));
    setImpactLevels(levelsFrom(matrix?.impact_levels, DEFAULT_IMPACT));
    setFactorList(sortFactors(factors.length ? factors : DEFAULT_FACTORS.map(f => ({ ...f, id: `new-${f.code}` }))));
    setRemovedFactorIds([]);
    setIsDirty(false);
    setError(null);
  };

  useEffect(reset, [matrix, factors]);

  const touch = () => { setIsDirty(true); setSaved(false); };

  const enabledBands = RISK_RATINGS.filter(r => bands[r].enabled);
  const thresholds = useMemo(() => {
    const result: Partial<Record<RiskRating, [number, number]>> = {};
    enabledBands.forEach(r => { result[r] = [Number(bands[r].min), Number(bands[r].max)]; });
    return result;
  }, [bands]);

  const validationError = useMemo(() => {
    if (!name.trim()) return 'Enter a matrix name.';
    if (enabledBands.length === 0) return 'Turn on at least one rating band.';
    for (const r of enabledBands) {
      const { min, max, label } = bands[r];
      if (min === '' || max === '' || Number.isNaN(Number(min)) || Number.isNaN(Number(max))) return `Enter a score range for ${label}.`;
      if (Number(min) > Number(max)) return `${label}: the minimum is above the maximum.`;
    }
    for (let i = 1; i < enabledBands.length; i++) {
      if (Number(bands[enabledBands[i]].min) <= Number(bands[enabledBands[i - 1]].max)) {
        return `${bands[enabledBands[i - 1]].label} and ${bands[enabledBands[i]].label} overlap.`;
      }
    }
    for (const f of factorList) if (!f.name.trim()) return 'Every factor needs a name.';
    return null;
  }, [name, bands, factorList]);

  const previewMatrix = { score_thresholds: thresholds } as RiskScoringMatrix;
  const maxScore = method === 'addition' ? 10 : 25;
  const gaps = useMemo(() => {
    const missing: number[] = [];
    for (let score = method === 'addition' ? 2 : 1; score <= maxScore; score++) {
      if (!enabledBands.some(r => score >= Number(bands[r].min) && score <= Number(bands[r].max))) missing.push(score);
    }
    return missing;
  }, [bands, method]);

  const setBand = (rating: RiskRating, patch: Partial<Band>) => { setBands(current => ({ ...current, [rating]: { ...current[rating], ...patch } })); touch(); };
  const setFactor = (id: string, patch: Partial<RiskScoringFactor>) => { setFactorList(current => current.map(f => (f.id === id ? { ...f, ...patch } : f))); touch(); };

  const addFactor = (type: 'likelihood' | 'impact') => {
    const id = `new-${Date.now()}`;
    const order = Math.max(0, ...factorList.filter(f => f.factor_type === type).map(f => f.sort_order)) + 1;
    setFactorList(current => [...current, {
      id, matrix_id: matrix?.id || '', factor_type: type, name: '', code: '', weight: 1, sort_order: order, is_active: true, level_criteria: {},
    }]);
    setExpanded(id);
    touch();
  };

  const removeFactor = (factor: RiskScoringFactor) => {
    if (!window.confirm(`Remove the "${factor.name || 'new'}" factor? Records are re-scored without it when you save.`)) return;
    setFactorList(current => current.filter(f => f.id !== factor.id));
    if (!factor.id.startsWith('new-')) setRemovedFactorIds(current => [...current, factor.id]);
    touch();
  };

  const save = async () => {
    if (validationError) { setError(validationError); return; }
    setIsSaving(true);
    setError(null);
    try {
      const rating_labels: Partial<Record<RiskRating, string>> = {};
      enabledBands.forEach(r => { rating_labels[r] = bands[r].label.trim() || DEFAULT_RATING_LABELS[r]; });
      const savedMatrix = await api.saveScoringMatrix({
        id: matrix?.id,
        name: name.trim(),
        is_active: true,
        calculation_method: method,
        factor_calculation_method: likelihoodMethod,
        impact_factor_method: impactMethod,
        score_thresholds: thresholds,
        rating_labels,
        likelihood_levels: likelihoodLevels,
        impact_levels: impactLevels,
      });
      const matrixId = matrix?.id || savedMatrix?.id;
      for (const id of removedFactorIds) await api.deleteFactor(id);
      for (const factor of factorList) {
        const original = factors.find(f => f.id === factor.id);
        if (factor.id.startsWith('new-')) {
          await api.createFactor(matrixId, factor);
        } else if (original && JSON.stringify(original) !== JSON.stringify(factor)) {
          await api.updateFactor(factor.id, factor);
        }
      }
      await onChanged();
      setSaved(true);
      setIsDirty(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save the scoring matrix.');
    } finally {
      setIsSaving(false);
    }
  };

  const disabled = !canManage;

  const factorGroup = (type: 'likelihood' | 'impact') => {
    const levels = type === 'likelihood' ? likelihoodLevels : impactLevels;
    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-bold uppercase tracking-wide text-grc-300">{type === 'likelihood' ? 'Likelihood' : 'Impact'} factors</h4>
          {canManage && (
            <button type="button" onClick={() => addFactor(type)} className="ui-button ui-button-ghost text-xs"><Plus className="w-3.5 h-3.5" /> Add factor</button>
          )}
        </div>
        {factorList.filter(f => f.factor_type === type).map(factor => (
          <div key={factor.id} className={`rounded-xl border border-grc-700 bg-grc-900/40 ${factor.is_active ? '' : 'opacity-60'}`}>
            <div className="flex items-center gap-2 p-2.5">
              <button type="button" onClick={() => setExpanded(expanded === factor.id ? null : factor.id)} className="text-grc-400 hover:text-white" aria-label="Show level criteria">
                {expanded === factor.id ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
              </button>
              <input
                value={factor.name}
                disabled={disabled}
                onChange={e => setFactor(factor.id, { name: e.target.value })}
                placeholder="Factor name"
                aria-label="Factor name"
                className="flex-1 px-2 py-1.5 rounded-lg bg-grc-800 border border-grc-700 text-xs text-white"
              />
              {(type === 'likelihood' ? likelihoodMethod : impactMethod) === 'weighted_average' && (
                <label className="flex items-center gap-1 text-[11px] text-grc-400">
                  Weight
                  <input
                    type="number" min={0} step={0.1} value={factor.weight} disabled={disabled}
                    onChange={e => setFactor(factor.id, { weight: Number(e.target.value) || 0 })}
                    className="w-16 px-2 py-1 rounded-lg bg-grc-800 border border-grc-700 text-xs text-white"
                  />
                </label>
              )}
              <label className="flex items-center gap-1 text-[11px] text-grc-400">
                <input type="checkbox" checked={factor.is_active} disabled={disabled} onChange={e => setFactor(factor.id, { is_active: e.target.checked })} />
                Active
              </label>
              {canManage && (
                <button type="button" onClick={() => removeFactor(factor)} className="ui-button ui-button-icon ui-button-danger" title="Remove factor">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            {expanded === factor.id && (
              <div className="border-t border-grc-800 p-3 space-y-2">
                <p className="text-[11px] text-grc-400">What each level means for this factor. Shown as hints when rating a risk.</p>
                {levels.map(level => (
                  <div key={level.level} className="grid grid-cols-[110px_1fr] gap-2 items-start">
                    <span className="text-[11px] text-grc-300 pt-1.5">{level.level} - {level.label}</span>
                    <textarea
                      rows={2}
                      disabled={disabled}
                      value={factor.level_criteria?.[String(level.level)] || ''}
                      onChange={e => setFactor(factor.id, { level_criteria: { ...(factor.level_criteria || {}), [String(level.level)]: e.target.value } })}
                      className="px-2 py-1.5 rounded-lg bg-grc-800 border border-grc-700 text-xs text-white"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    );
  };

  const levelEditor = (title: string, levels: RiskScoringLevel[], setLevels: (levels: RiskScoringLevel[]) => void) => (
    <div className="space-y-2">
      <h4 className="text-xs font-bold uppercase tracking-wide text-grc-300">{title}</h4>
      {levels.map((level, index) => (
        <div key={level.level} className="grid grid-cols-[28px_140px_1fr] gap-2 items-center">
          <span className="text-xs font-mono font-bold text-grc-300 text-center">{level.level}</span>
          <input
            value={level.label} disabled={disabled} aria-label={`${title} level ${level.level} label`}
            onChange={e => { const next = [...levels]; next[index] = { ...level, label: e.target.value }; setLevels(next); touch(); }}
            className="px-2 py-1.5 rounded-lg bg-grc-800 border border-grc-700 text-xs text-white"
          />
          <input
            value={level.description} disabled={disabled} placeholder="Description (optional)" aria-label={`${title} level ${level.level} description`}
            onChange={e => { const next = [...levels]; next[index] = { ...level, description: e.target.value }; setLevels(next); touch(); }}
            className="px-2 py-1.5 rounded-lg bg-grc-800 border border-grc-700 text-xs text-white"
          />
        </div>
      ))}
    </div>
  );

  return (
    <section className="theme-bg-card border theme-border rounded-xl p-5 sm:p-6 space-y-6 text-sm">
      <div className="flex flex-col gap-4 border-b theme-border pb-5 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h2 className="text-lg font-bold theme-text-primary">Risk Scoring Matrix</h2>
          <p className="mt-1 text-xs theme-text-secondary">
            Likelihood = {METHOD_LABELS[likelihoodMethod].toLowerCase()} of the likelihood factors; Impact = {METHOD_LABELS[impactMethod].toLowerCase()} of the impact factors;
            Score = Likelihood {method === 'addition' ? '+' : 'x'} Impact. Saving re-scores every risk record.
          </p>
        </div>
        {canManage && (
          <div className="flex items-center gap-3">
            {isDirty && <span className="text-xs font-medium text-amber-400">Unsaved changes</span>}
            {saved && !isDirty && <span className="text-xs font-medium text-emerald-400">Saved</span>}
            {isDirty && <button type="button" onClick={reset} className="ui-button ui-button-ghost">Discard</button>}
            <button type="button" onClick={save} disabled={isSaving || !isDirty} className="ui-button ui-button-primary whitespace-nowrap">
              <Check className="w-4 h-4" /> {isSaving ? 'Saving...' : 'Save Matrix'}
            </button>
          </div>
        )}
      </div>

      {(error || (isDirty && validationError)) && <div className="theme-feedback-error rounded-xl p-3 text-xs">{error || validationError}</div>}

      <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
        <div className="md:col-span-1">
          <label className={labelClass}>Matrix Name</label>
          <input value={name} disabled={disabled} onChange={e => { setName(e.target.value); touch(); }} className={fieldClass} />
        </div>
        <div>
          <label className={labelClass}>Risk Score</label>
          <select value={method} disabled={disabled} onChange={e => { setMethod(e.target.value as 'multiplication' | 'addition'); touch(); }} className={fieldClass}>
            <option value="multiplication">Likelihood x Impact</option>
            <option value="addition">Likelihood + Impact</option>
          </select>
        </div>
        <div>
          <label className={labelClass}>Likelihood from factors</label>
          <select value={likelihoodMethod} disabled={disabled} onChange={e => { setLikelihoodMethod(e.target.value as FactorCalculationMethod); touch(); }} className={fieldClass}>
            {(Object.keys(METHOD_LABELS) as FactorCalculationMethod[]).map(m => <option key={m} value={m}>{METHOD_LABELS[m]}</option>)}
          </select>
        </div>
        <div>
          <label className={labelClass}>Impact from factors</label>
          <select value={impactMethod} disabled={disabled} onChange={e => { setImpactMethod(e.target.value as FactorCalculationMethod); touch(); }} className={fieldClass}>
            {(Object.keys(METHOD_LABELS) as FactorCalculationMethod[]).map(m => <option key={m} value={m}>{METHOD_LABELS[m]}</option>)}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[1fr_auto] gap-6">
        <div className="space-y-2">
          <h4 className="text-xs font-bold uppercase tracking-wide text-grc-300">Rating bands</h4>
          <div className="space-y-2">
            {RISK_RATINGS.map(rating => (
              <div key={rating} className={`grid grid-cols-[24px_150px_1fr] items-center gap-3 rounded-xl border border-grc-700 p-2 ${bands[rating].enabled ? '' : 'opacity-50'}`}>
                <input
                  type="checkbox" checked={bands[rating].enabled} disabled={disabled} aria-label={`Use the ${bands[rating].label} band`}
                  onChange={e => setBand(rating, { enabled: e.target.checked })}
                />
                <span className={`risk-rating-badge rating-${rating} px-2 py-0.5 text-[11px] justify-center`}>
                  <input
                    value={bands[rating].label} disabled={disabled || !bands[rating].enabled} aria-label="Band label"
                    onChange={e => setBand(rating, { label: e.target.value })}
                    className="bg-transparent text-center w-full outline-none"
                  />
                </span>
                <div className="flex items-center gap-2 text-xs text-grc-300">
                  Score
                  <input
                    type="number" value={bands[rating].min} disabled={disabled || !bands[rating].enabled} aria-label="Minimum score"
                    onChange={e => setBand(rating, { min: e.target.value })}
                    className="w-16 px-2 py-1 rounded-lg bg-grc-800 border border-grc-700 text-center text-white"
                  />
                  to
                  <input
                    type="number" value={bands[rating].max} disabled={disabled || !bands[rating].enabled} aria-label="Maximum score"
                    onChange={e => setBand(rating, { max: e.target.value })}
                    className="w-16 px-2 py-1 rounded-lg bg-grc-800 border border-grc-700 text-center text-white"
                  />
                </div>
              </div>
            ))}
          </div>
          {gaps.length > 0 && !validationError && (
            <p className="text-[11px] text-amber-300">Scores {gaps.join(', ')} fall outside every band and are rated with the band below them.</p>
          )}
        </div>

        <div className="space-y-2">
          <h4 className="text-xs font-bold uppercase tracking-wide text-grc-300">Preview</h4>
          <div className="inline-grid grid-cols-[auto_repeat(5,2.75rem)] gap-1 text-[11px]">
            {[5, 4, 3, 2, 1].map(l => (
              <React.Fragment key={l}>
                <span className="pr-1 text-right text-grc-400 self-center" title={likelihoodLevels[l - 1]?.label}>L{l}</span>
                {[1, 2, 3, 4, 5].map(i => {
                  const score = method === 'addition' ? l + i : l * i;
                  const rating = validationError ? null : ratingForScore(score, previewMatrix);
                  return (
                    <span key={i} className={`risk-rating-badge ${rating ? `rating-${rating}` : 'rating-none'} h-9 justify-center rounded-md font-mono`} title={rating ? bands[rating].label : ''}>
                      {score}
                    </span>
                  );
                })}
              </React.Fragment>
            ))}
            <span />
            {[1, 2, 3, 4, 5].map(i => <span key={i} className="text-center text-grc-400" title={impactLevels[i - 1]?.label}>I{i}</span>)}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {levelEditor('Likelihood levels', likelihoodLevels, setLikelihoodLevels)}
        {levelEditor('Impact levels', impactLevels, setImpactLevels)}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {factorGroup('likelihood')}
        {factorGroup('impact')}
      </div>
    </section>
  );
};
