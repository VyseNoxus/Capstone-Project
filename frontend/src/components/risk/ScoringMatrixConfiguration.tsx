import React, { useState, useEffect } from 'react';
import { RiskScoringMatrix, RiskScoringFactor } from '../../types';
import { api } from '../../services/api';
import { Plus, Trash2, Check, Sliders, Scale } from 'lucide-react';

interface ScoringMatrixConfigurationProps {
  matrix: RiskScoringMatrix | null;
  onSave: (data: any) => Promise<void>;
}

export const ScoringMatrixConfiguration: React.FC<ScoringMatrixConfigurationProps> = ({
  matrix,
  onSave
}) => {
  const [activeTab, setActiveTab] = useState<'matrix' | 'factors'>('matrix');

  // Matrix Configuration State
  const [name, setName] = useState(matrix?.name || 'Standard Enterprise 5x5 Matrix');
  const [method, setMethod] = useState<'multiplication' | 'addition' | 'matrix_lookup'>(matrix?.calculation_method || 'multiplication');
  const [thresholds, setThresholds] = useState(matrix?.score_thresholds || {
    low: [1, 4],
    medium: [5, 9],
    high: [10, 19],
    critical: [20, 25]
  });
  const [likelihoodLevels, setLikelihoodLevels] = useState(matrix?.likelihood_levels || [
    { level: 1, label: 'Rare', description: 'Once in 5+ years (< 5%)' },
    { level: 2, label: 'Unlikely', description: 'Every 2-5 years (5% - 20%)' },
    { level: 3, label: 'Possible', description: 'Every 1-2 years (20% - 50%)' },
    { level: 4, label: 'Likely', description: 'Multiple times per year (50% - 80%)' },
    { level: 5, label: 'Almost Certain', description: 'Frequent / active threat (> 80%)' }
  ]);
  const [impactLevels, setImpactLevels] = useState(matrix?.impact_levels || [
    { level: 1, label: 'Insignificant', description: '< $10k loss, no data exposure' },
    { level: 2, label: 'Minor', description: '$10k-$50k loss, internal data leakage' },
    { level: 3, label: 'Moderate', description: '$50k-$250k loss, regulatory reportable' },
    { level: 4, label: 'Major', description: '$250k-$1M loss, major breach of PII' },
    { level: 5, label: 'Catastrophic', description: '> $1M loss, severe regulatory sanctions' }
  ]);

  // Sub-Factor Configuration State
  const [factorMethod, setFactorMethod] = useState<'equal_average' | 'weighted_average'>(
    matrix?.factor_calculation_method || 'equal_average'
  );
  const [factorsList, setFactorsList] = useState<RiskScoringFactor[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [isDirty, setIsDirty] = useState(false);

  useEffect(() => {
    setName(matrix?.name || 'Standard Enterprise 5x5 Matrix');
    setMethod(matrix?.calculation_method || 'multiplication');
    setThresholds(matrix?.score_thresholds || { low: [1, 4], medium: [5, 9], high: [10, 19], critical: [20, 25] });
    setLikelihoodLevels(matrix?.likelihood_levels || likelihoodLevels);
    setImpactLevels(matrix?.impact_levels || impactLevels);
    setFactorMethod(matrix?.factor_calculation_method || 'equal_average');
    setIsDirty(false);
  }, [matrix]);

  useEffect(() => {
    api.listFactors(matrix?.id)
      .then(res => {
        if (res.factors && res.factors.length > 0) {
          setFactorsList(res.factors);
        } else {
          setFactorsList([
            { id: 'f-1', matrix_id: matrix?.id || 'default', factor_type: 'likelihood', name: 'Discoverability', code: 'discoverability', weight: 1, category: 'Threat Landscape', sort_order: 1, is_active: true },
            { id: 'f-2', matrix_id: matrix?.id || 'default', factor_type: 'likelihood', name: 'Exploitability', code: 'exploitability', weight: 1, category: 'Vulnerability', sort_order: 2, is_active: true },
            { id: 'f-3', matrix_id: matrix?.id || 'default', factor_type: 'likelihood', name: 'Reproducibility', code: 'reproducibility', weight: 1, category: 'Technical Complexity', sort_order: 3, is_active: true },
            { id: 'f-4', matrix_id: matrix?.id || 'default', factor_type: 'impact', name: 'Confidentiality', code: 'confidentiality', weight: 1, category: 'Information Security', sort_order: 1, is_active: true },
            { id: 'f-5', matrix_id: matrix?.id || 'default', factor_type: 'impact', name: 'Integrity', code: 'integrity', weight: 1, category: 'Data & System Trust', sort_order: 2, is_active: true },
            { id: 'f-6', matrix_id: matrix?.id || 'default', factor_type: 'impact', name: 'Availability', code: 'availability', weight: 1, category: 'Business Continuity', sort_order: 3, is_active: true }
          ]);
        }
        if (res.factor_calculation_method) {
          setFactorMethod(res.factor_calculation_method as any);
        }
      })
      .catch(err => console.error('Failed to load matrix factors:', err));
  }, [matrix?.id]);

  const handleAddFactor = (type: 'likelihood' | 'impact') => {
    const nextIdx = factorsList.filter(f => f.factor_type === type).length + 1;
    const newFactor: RiskScoringFactor = {
      id: `new-${Date.now()}`,
      matrix_id: matrix?.id || 'default',
      factor_type: type,
      name: `Custom ${type === 'likelihood' ? 'Likelihood' : 'Impact'} Factor ${nextIdx}`,
      code: `custom_${type}_${Date.now()}`,
      weight: 1.0,
      category: type === 'likelihood' ? 'Threat Environment' : 'Operational Consequence',
      sort_order: nextIdx,
      is_active: true
    };
    setFactorsList(prev => [...prev, newFactor]);
    setIsDirty(true);
  };

  const handleUpdateFactorField = (index: number, field: keyof RiskScoringFactor, val: any) => {
    setFactorsList(prev => {
      const copy = [...prev];
      copy[index] = { ...copy[index], [field]: val };
      return copy;
    });
    setIsDirty(true);
  };

  const handleDeleteFactor = (id: string) => {
    setFactorsList(prev => prev.filter(f => f.id !== id));
    setIsDirty(true);
  };

  const orderedFactorEntries = (type: 'likelihood' | 'impact') => {
    const preferredOrder = type === 'likelihood'
      ? ['discoverability', 'reproducibility', 'exploitability']
      : ['confidentiality', 'integrity', 'availability'];

    return factorsList
      .map((factor, index) => ({ factor, index }))
      .filter(({ factor }) => factor.factor_type === type)
      .sort((left, right) => {
        const leftIndex = preferredOrder.indexOf(left.factor.code);
        const rightIndex = preferredOrder.indexOf(right.factor.code);
        return (leftIndex === -1 ? preferredOrder.length + left.factor.sort_order : leftIndex)
          - (rightIndex === -1 ? preferredOrder.length + right.factor.sort_order : rightIndex);
      });
  };

  const handleSave = async () => {
    try {
      setIsSaving(true);
      await onSave({
        id: matrix?.id,
        name,
        is_active: true,
        calculation_method: method,
        factor_calculation_method: factorMethod,
        score_thresholds: thresholds,
        rating_labels: { low: 'Low', medium: 'Medium', high: 'High', critical: 'Critical' },
        likelihood_levels: likelihoodLevels,
        impact_levels: impactLevels
      });

      // Update factor calculation method on backend if matrix exists
      if (matrix?.id) {
        await api.updateCalculationMethod(matrix.id, factorMethod);
      }

      setIsDirty(false);
    } catch (err) {
      console.error('Failed to save scoring matrix:', err);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <section className="theme-bg-card border theme-border rounded-xl p-5 sm:p-6 space-y-6 text-sm">
      <div className="flex flex-col gap-4 border-b theme-border pb-5 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h2 className="text-lg font-bold theme-text-primary">Custom Risk Scoring Matrix &amp; Sub-Factor Configuration</h2>
          <p className="mt-1 text-xs theme-text-secondary">Configure calculation engines, 5x5 rating intervals, and sub-factor weighting</p>
        </div>
        <div className="flex items-center gap-3">
          {isDirty && <span className="text-xs font-medium text-amber-400">Unsaved changes</span>}
          <button
            type="button"
            onClick={handleSave}
            disabled={isSaving}
            className="px-5 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-md shadow-brand-500/20 disabled:opacity-50"
          >
            <Check className="w-4 h-4" /> {isSaving ? 'Saving...' : 'Save & Activate Configuration'}
          </button>
        </div>
      </div>
      <div className="space-y-6">
        {/* Navigation Tabs */}
        <div className="flex flex-wrap items-center gap-2 border-b border-grc-700 pb-2" role="tablist" aria-label="Scoring matrix configuration areas">
          <button
            type="button"
            onClick={() => setActiveTab('matrix')}
            role="tab"
            aria-selected={activeTab === 'matrix'}
            aria-controls="matrix-scale-panel"
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all ${
              activeTab === 'matrix'
                ? 'bg-brand-600 text-white shadow-md shadow-brand-600/25'
                : 'text-grc-400 hover:text-white hover:bg-grc-800'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" /> Matrix Scale & Thresholds
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('factors')}
            role="tab"
            aria-selected={activeTab === 'factors'}
            aria-controls="sub-factor-panel"
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all ${
              activeTab === 'factors'
                ? 'bg-brand-600 text-white shadow-md shadow-brand-600/25'
                : 'text-grc-400 hover:text-white hover:bg-grc-800'
            }`}
          >
            <Scale className="w-3.5 h-3.5" /> Sub-Factor Scoring Architecture
          </button>
        </div>

        {/* TAB 1: MATRIX SCALE & THRESHOLDS */}
        {activeTab === 'matrix' && (
          <div id="matrix-scale-panel" role="tabpanel" className="space-y-6 animate-in fade-in duration-150">
            {/* Matrix Name & Method */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-grc-300 uppercase tracking-wider mb-1.5">
                  Matrix Profile Name
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => { setName(e.target.value); setIsDirty(true); }}
                  className="w-full px-3.5 py-2 bg-grc-800 border border-grc-700 rounded-xl text-white text-sm focus:border-brand-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-grc-300 uppercase tracking-wider mb-1.5">
                  Overall Score Calculation Formula
                </label>
                <select
                  value={method}
                  onChange={(e: any) => { setMethod(e.target.value); setIsDirty(true); }}
                  className="w-full px-3.5 py-2 bg-grc-800 border border-grc-700 rounded-xl text-white text-sm focus:border-brand-500 focus:outline-none"
                >
                  <option value="multiplication">Likelihood × Impact (Multiplication)</option>
                  <option value="addition">Likelihood + Impact (Addition)</option>
                </select>
              </div>
            </div>

            {/* Threshold Configuration */}
            <div>
              <h4 className="text-xs font-bold text-grc-300 uppercase tracking-wider mb-2">
                Rating Interval Thresholds
              </h4>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-emerald-950/20 border border-emerald-800/40 space-y-1">
                  <span className="text-[11px] font-bold text-emerald-400 uppercase">Low Risk</span>
                  <div className="flex items-center gap-1.5 text-xs text-grc-300">
                    <span>{thresholds.low[0]} to</span>
                    <input
                      type="number"
                      value={thresholds.low[1]}
                      onChange={(e) => { setThresholds({ ...thresholds, low: [thresholds.low[0], parseInt(e.target.value, 10)] }); setIsDirty(true); }}
                      className="w-14 px-2 py-1 bg-grc-900 border border-grc-700 rounded text-center text-white"
                    />
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-amber-950/20 border border-amber-800/40 space-y-1">
                  <span className="text-[11px] font-bold text-amber-400 uppercase">Medium Risk</span>
                  <div className="flex items-center gap-1.5 text-xs text-grc-300">
                    <span>{thresholds.medium[0]} to</span>
                    <input
                      type="number"
                      value={thresholds.medium[1]}
                      onChange={(e) => { setThresholds({ ...thresholds, medium: [thresholds.medium[0], parseInt(e.target.value, 10)] }); setIsDirty(true); }}
                      className="w-14 px-2 py-1 bg-grc-900 border border-grc-700 rounded text-center text-white"
                    />
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-orange-950/20 border border-orange-800/40 space-y-1">
                  <span className="text-[11px] font-bold text-orange-400 uppercase">High Risk</span>
                  <div className="flex items-center gap-1.5 text-xs text-grc-300">
                    <span>{thresholds.high[0]} to</span>
                    <input
                      type="number"
                      value={thresholds.high[1]}
                      onChange={(e) => { setThresholds({ ...thresholds, high: [thresholds.high[0], parseInt(e.target.value, 10)] }); setIsDirty(true); }}
                      className="w-14 px-2 py-1 bg-grc-900 border border-grc-700 rounded text-center text-white"
                    />
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-rose-950/20 border border-rose-800/40 space-y-1">
                  <span className="text-[11px] font-bold text-rose-400 uppercase">Critical Risk</span>
                  <div className="flex items-center gap-1.5 text-xs text-grc-300">
                    <span>{thresholds.critical[0]} to</span>
                    <input
                      type="number"
                      value={thresholds.critical[1]}
                      onChange={(e) => { setThresholds({ ...thresholds, critical: [thresholds.critical[0], parseInt(e.target.value, 10)] }); setIsDirty(true); }}
                      className="w-14 px-2 py-1 bg-grc-900 border border-grc-700 rounded text-center text-white"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Likelihood Levels */}
            <div>
              <h4 className="text-xs font-bold text-grc-300 uppercase tracking-wider mb-2">
                Likelihood Scale (1 to 5)
              </h4>
              <div className="space-y-2">
                {likelihoodLevels.map((lvl, index) => (
                  <div key={lvl.level} className="flex flex-col sm:flex-row sm:items-center gap-3 p-2.5 rounded-xl bg-grc-800/60 border border-grc-700/60">
                    <span className="w-8 h-8 rounded-lg bg-grc-700 text-white font-bold flex items-center justify-center text-xs">
                      L{lvl.level}
                    </span>
                    <input
                      type="text"
                      value={lvl.label}
                      onChange={(e) => {
                        const next = [...likelihoodLevels];
                        next[index].label = e.target.value;
                        setLikelihoodLevels(next); setIsDirty(true);
                      }}
                      placeholder="Level Label"
                      className="w-full sm:w-36 px-2.5 py-1 bg-grc-900 border border-grc-700 rounded text-xs text-white"
                    />
                    <input
                      type="text"
                      value={lvl.description}
                      onChange={(e) => {
                        const next = [...likelihoodLevels];
                        next[index].description = e.target.value;
                        setLikelihoodLevels(next); setIsDirty(true);
                      }}
                      placeholder="Operational Criteria / Frequency"
                      className="flex-1 px-2.5 py-1 bg-grc-900 border border-grc-700 rounded text-xs text-grc-200"
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Impact Levels */}
            <div>
              <h4 className="text-xs font-bold text-grc-300 uppercase tracking-wider mb-2">
                Impact Scale (1 to 5)
              </h4>
              <div className="space-y-2">
                {impactLevels.map((lvl, index) => (
                  <div key={lvl.level} className="flex flex-col sm:flex-row sm:items-center gap-3 p-2.5 rounded-xl bg-grc-800/60 border border-grc-700/60">
                    <span className="w-8 h-8 rounded-lg bg-grc-700 text-white font-bold flex items-center justify-center text-xs">
                      I{lvl.level}
                    </span>
                    <input
                      type="text"
                      value={lvl.label}
                      onChange={(e) => {
                        const next = [...impactLevels];
                        next[index].label = e.target.value;
                        setImpactLevels(next); setIsDirty(true);
                      }}
                      placeholder="Level Label"
                      className="w-full sm:w-36 px-2.5 py-1 bg-grc-900 border border-grc-700 rounded text-xs text-white"
                    />
                    <input
                      type="text"
                      value={lvl.description}
                      onChange={(e) => {
                        const next = [...impactLevels];
                        next[index].description = e.target.value;
                        setImpactLevels(next); setIsDirty(true);
                      }}
                      placeholder="Financial / Reputational / Operational Impact"
                      className="flex-1 px-2.5 py-1 bg-grc-900 border border-grc-700 rounded text-xs text-grc-200"
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: SUB-FACTOR SCORING ARCHITECTURE */}
        {activeTab === 'factors' && (
          <div id="sub-factor-panel" role="tabpanel" className="space-y-6 animate-in fade-in duration-150">
            {/* Calculation Method Selection */}
            <div className="p-4 rounded-2xl bg-grc-900/80 border border-grc-700/80 space-y-3">
              <span className="text-xs font-bold text-grc-300 uppercase tracking-wider block">
                Sub-Factor Calculation Method
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className={`p-3 rounded-xl border flex items-start gap-3 cursor-pointer transition-all ${
                  factorMethod === 'equal_average'
                    ? 'bg-brand-950/30 border-brand-500 text-white'
                    : 'bg-grc-800/60 border-grc-700 text-grc-400'
                }`}>
                  <input
                    type="radio"
                    name="factMethod"
                    checked={factorMethod === 'equal_average'}
                    onChange={() => { setFactorMethod('equal_average'); setIsDirty(true); }}
                    className="mt-0.5 text-brand-600"
                  />
                  <div>
                    <strong className="block text-xs text-white font-semibold">Equal Average (Default)</strong>
                    <span className="text-[11px] text-grc-400 leading-snug block mt-0.5">
                      Likelihood & Impact are the simple arithmetic mean of active sub-factors: Σ(Factor) / N.
                    </span>
                  </div>
                </label>

                <label className={`p-3 rounded-xl border flex items-start gap-3 cursor-pointer transition-all ${
                  factorMethod === 'weighted_average'
                    ? 'bg-brand-950/30 border-brand-500 text-white'
                    : 'bg-grc-800/60 border-grc-700 text-grc-400'
                }`}>
                  <input
                    type="radio"
                    name="factMethod"
                    checked={factorMethod === 'weighted_average'}
                    onChange={() => { setFactorMethod('weighted_average'); setIsDirty(true); }}
                    className="mt-0.5 text-brand-600"
                  />
                  <div>
                    <strong className="block text-xs text-white font-semibold">Weighted Average</strong>
                    <span className="text-[11px] text-grc-400 leading-snug block mt-0.5">
                      Sub-factors contribute according to custom assigned weights: Σ(Factor × Weight) / Σ(Weights).
                    </span>
                  </div>
                </label>
              </div>
            </div>

            {/* Likelihood Sub-Factors Section */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-bold text-white uppercase tracking-wider">
                    Likelihood Sub-Factors (Discoverability, Reproducibility, Exploitability)
                  </h4>
                  <p className="text-[11px] text-grc-400">Determines the probability component of inherent & current risk</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleAddFactor('likelihood')}
                  className="px-3 py-1.5 rounded-xl bg-grc-800 hover:bg-grc-700 text-brand-300 text-xs font-semibold flex items-center gap-1 border border-grc-700"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Likelihood Factor
                </button>
              </div>

              <div className="space-y-2">
                {orderedFactorEntries('likelihood').map(({ factor: f, index: idx }) => {
                  return (
                    <div key={f.id} className="p-3 rounded-xl bg-grc-800/60 border border-grc-700 flex flex-wrap items-center gap-3">
                      <div className="flex-1 min-w-[160px]">
                        <label className="text-[10px] text-grc-400 block mb-0.5">Factor Name</label>
                        <input
                          type="text"
                          value={f.name}
                          onChange={(e) => handleUpdateFactorField(idx, 'name', e.target.value)}
                          className="w-full px-2.5 py-1 bg-grc-900 border border-grc-700 rounded text-xs text-white"
                        />
                      </div>
                      <div className="w-36">
                        <label className="text-[10px] text-grc-400 block mb-0.5">Category</label>
                        <input
                          type="text"
                          value={f.category || ''}
                          onChange={(e) => handleUpdateFactorField(idx, 'category', e.target.value)}
                          placeholder="Category"
                          className="w-full px-2.5 py-1 bg-grc-900 border border-grc-700 rounded text-xs text-grc-200"
                        />
                      </div>
                      {factorMethod === 'weighted_average' && (
                        <div className="w-24">
                          <label className="text-[10px] text-grc-400 block mb-0.5">Weight</label>
                          <input
                            type="number"
                            step="0.1"
                            min="0.1"
                            value={f.weight || 1}
                            onChange={(e) => handleUpdateFactorField(idx, 'weight', parseFloat(e.target.value) || 1)}
                            className="w-full px-2.5 py-1 bg-grc-900 border border-grc-700 rounded text-xs text-white font-mono text-center"
                          />
                        </div>
                      )}
                      <div className="pt-4">
                        <button
                          type="button"
                          onClick={() => handleDeleteFactor(f.id)}
                          className="p-1.5 rounded-lg bg-grc-900 hover:bg-rose-600/30 text-rose-300 border border-grc-700"
                          title="Remove Factor"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Impact Sub-Factors Section */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-bold text-white uppercase tracking-wider">
                    Impact Sub-Factors (Confidentiality, Integrity, Availability)
                  </h4>
                  <p className="text-[11px] text-grc-400">Determines the consequence component of inherent & current risk</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleAddFactor('impact')}
                  className="px-3 py-1.5 rounded-xl bg-grc-800 hover:bg-grc-700 text-brand-300 text-xs font-semibold flex items-center gap-1 border border-grc-700"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Impact Factor
                </button>
              </div>

              <div className="space-y-2">
                {orderedFactorEntries('impact').map(({ factor: f, index: idx }) => {
                  return (
                    <div key={f.id} className="p-3 rounded-xl bg-grc-800/60 border border-grc-700 flex flex-wrap items-center gap-3">
                      <div className="flex-1 min-w-[160px]">
                        <label className="text-[10px] text-grc-400 block mb-0.5">Factor Name</label>
                        <input
                          type="text"
                          value={f.name}
                          onChange={(e) => handleUpdateFactorField(idx, 'name', e.target.value)}
                          className="w-full px-2.5 py-1 bg-grc-900 border border-grc-700 rounded text-xs text-white"
                        />
                      </div>
                      <div className="w-36">
                        <label className="text-[10px] text-grc-400 block mb-0.5">Category</label>
                        <input
                          type="text"
                          value={f.category || ''}
                          onChange={(e) => handleUpdateFactorField(idx, 'category', e.target.value)}
                          placeholder="Category"
                          className="w-full px-2.5 py-1 bg-grc-900 border border-grc-700 rounded text-xs text-grc-200"
                        />
                      </div>
                      {factorMethod === 'weighted_average' && (
                        <div className="w-24">
                          <label className="text-[10px] text-grc-400 block mb-0.5">Weight</label>
                          <input
                            type="number"
                            step="0.1"
                            min="0.1"
                            value={f.weight || 1}
                            onChange={(e) => handleUpdateFactorField(idx, 'weight', parseFloat(e.target.value) || 1)}
                            className="w-full px-2.5 py-1 bg-grc-900 border border-grc-700 rounded text-xs text-white font-mono text-center"
                          />
                        </div>
                      )}
                      <div className="pt-4">
                        <button
                          type="button"
                          onClick={() => handleDeleteFactor(f.id)}
                          className="p-1.5 rounded-lg bg-grc-900 hover:bg-rose-600/30 text-rose-300 border border-grc-700"
                          title="Remove Factor"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
