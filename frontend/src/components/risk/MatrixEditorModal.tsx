import React, { useState } from 'react';
import { Modal } from '../common/Modal';
import { RiskScoringMatrix } from '../../types';
import { Settings, Plus, Trash2, Check } from 'lucide-react';

interface MatrixEditorModalProps {
  isOpen: boolean;
  onClose: () => void;
  matrix: RiskScoringMatrix | null;
  onSave: (data: any) => Promise<void>;
}

export const MatrixEditorModal: React.FC<MatrixEditorModalProps> = ({
  isOpen,
  onClose,
  matrix,
  onSave
}) => {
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
  const [isSaving, setIsSaving] = useState(false);

  const handleSave = async () => {
    try {
      setIsSaving(true);
      await onSave({
        id: matrix?.id,
        name,
        is_active: true,
        calculation_method: method,
        score_thresholds: thresholds,
        rating_labels: { low: 'Low', medium: 'Medium', high: 'High', critical: 'Critical' },
        likelihood_levels: likelihoodLevels,
        impact_levels: impactLevels
      });
      onClose();
    } catch (err) {
      console.error('Failed to save scoring matrix:', err);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Custom Risk Scoring Matrix Configuration"
      subtitle="Define likelihood, impact levels, calculation methods, and rating intervals"
      maxWidth="4xl"
      footer={
        <div className="flex items-center gap-3">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-grc-800 hover:bg-grc-700 text-grc-300 text-xs font-semibold"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={isSaving}
            className="px-5 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-md shadow-brand-500/20 disabled:opacity-50"
          >
            <Check className="w-4 h-4" /> Save & Activate Matrix
          </button>
        </div>
      }
    >
      <div className="space-y-6 text-sm">
        {/* Matrix Name & Method */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-grc-300 uppercase tracking-wider mb-1.5">
              Matrix Profile Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3.5 py-2 bg-grc-800 border border-grc-700 rounded-xl text-white text-sm focus:border-brand-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-grc-300 uppercase tracking-wider mb-1.5">
              Score Calculation Formula
            </label>
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value as any)}
              className="w-full px-3.5 py-2 bg-grc-800 border border-grc-700 rounded-xl text-white text-sm focus:border-brand-500 focus:outline-none"
            >
              <option value="multiplication">Multiplication (Likelihood × Impact) [Standard 1-25]</option>
              <option value="addition">Addition (Likelihood + Impact) [Linear 2-10]</option>
            </select>
          </div>
        </div>

        {/* Score Thresholds */}
        <div>
          <h4 className="text-xs font-bold text-grc-300 uppercase tracking-wider mb-3">
            Score Thresholds & Rating Mapping
          </h4>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="p-3 rounded-xl bg-emerald-950/20 border border-emerald-800/40">
              <span className="text-xs font-semibold text-emerald-400">Low Risk Rating</span>
              <div className="flex items-center gap-2 mt-2">
                <input
                  type="number"
                  value={thresholds.low[0]}
                  onChange={(e) => setThresholds({ ...thresholds, low: [parseInt(e.target.value, 10), thresholds.low[1]] })}
                  className="w-14 px-2 py-1 bg-grc-900 border border-grc-700 rounded text-center text-xs text-white"
                />
                <span className="text-grc-400 text-xs">to</span>
                <input
                  type="number"
                  value={thresholds.low[1]}
                  onChange={(e) => setThresholds({ ...thresholds, low: [thresholds.low[0], parseInt(e.target.value, 10)] })}
                  className="w-14 px-2 py-1 bg-grc-900 border border-grc-700 rounded text-center text-xs text-white"
                />
              </div>
            </div>

            <div className="p-3 rounded-xl bg-amber-950/20 border border-amber-800/40">
              <span className="text-xs font-semibold text-amber-400">Medium Risk Rating</span>
              <div className="flex items-center gap-2 mt-2">
                <input
                  type="number"
                  value={thresholds.medium[0]}
                  onChange={(e) => setThresholds({ ...thresholds, medium: [parseInt(e.target.value, 10), thresholds.medium[1]] })}
                  className="w-14 px-2 py-1 bg-grc-900 border border-grc-700 rounded text-center text-xs text-white"
                />
                <span className="text-grc-400 text-xs">to</span>
                <input
                  type="number"
                  value={thresholds.medium[1]}
                  onChange={(e) => setThresholds({ ...thresholds, medium: [thresholds.medium[0], parseInt(e.target.value, 10)] })}
                  className="w-14 px-2 py-1 bg-grc-900 border border-grc-700 rounded text-center text-xs text-white"
                />
              </div>
            </div>

            <div className="p-3 rounded-xl bg-orange-950/20 border border-orange-800/40">
              <span className="text-xs font-semibold text-orange-400">High Risk Rating</span>
              <div className="flex items-center gap-2 mt-2">
                <input
                  type="number"
                  value={thresholds.high[0]}
                  onChange={(e) => setThresholds({ ...thresholds, high: [parseInt(e.target.value, 10), thresholds.high[1]] })}
                  className="w-14 px-2 py-1 bg-grc-900 border border-grc-700 rounded text-center text-xs text-white"
                />
                <span className="text-grc-400 text-xs">to</span>
                <input
                  type="number"
                  value={thresholds.high[1]}
                  onChange={(e) => setThresholds({ ...thresholds, high: [thresholds.high[0], parseInt(e.target.value, 10)] })}
                  className="w-14 px-2 py-1 bg-grc-900 border border-grc-700 rounded text-center text-xs text-white"
                />
              </div>
            </div>

            <div className="p-3 rounded-xl bg-rose-950/20 border border-rose-800/40">
              <span className="text-xs font-semibold text-rose-400">Critical Risk Rating</span>
              <div className="flex items-center gap-2 mt-2">
                <input
                  type="number"
                  value={thresholds.critical[0]}
                  onChange={(e) => setThresholds({ ...thresholds, critical: [parseInt(e.target.value, 10), thresholds.critical[1]] })}
                  className="w-14 px-2 py-1 bg-grc-900 border border-grc-700 rounded text-center text-xs text-white"
                />
                <span className="text-grc-400 text-xs">to</span>
                <input
                  type="number"
                  value={thresholds.critical[1]}
                  onChange={(e) => setThresholds({ ...thresholds, critical: [thresholds.critical[0], parseInt(e.target.value, 10)] })}
                  className="w-14 px-2 py-1 bg-grc-900 border border-grc-700 rounded text-center text-xs text-white"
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
              <div key={lvl.level} className="flex items-center gap-3 p-2.5 rounded-xl bg-grc-800/60 border border-grc-700/60">
                <span className="w-8 h-8 rounded-lg bg-grc-700 text-white font-bold flex items-center justify-center text-xs">
                  L{lvl.level}
                </span>
                <input
                  type="text"
                  value={lvl.label}
                  onChange={(e) => {
                    const next = [...likelihoodLevels];
                    next[index].label = e.target.value;
                    setLikelihoodLevels(next);
                  }}
                  placeholder="Level Label"
                  className="w-36 px-2.5 py-1 bg-grc-900 border border-grc-700 rounded text-xs text-white"
                />
                <input
                  type="text"
                  value={lvl.description}
                  onChange={(e) => {
                    const next = [...likelihoodLevels];
                    next[index].description = e.target.value;
                    setLikelihoodLevels(next);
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
              <div key={lvl.level} className="flex items-center gap-3 p-2.5 rounded-xl bg-grc-800/60 border border-grc-700/60">
                <span className="w-8 h-8 rounded-lg bg-grc-700 text-white font-bold flex items-center justify-center text-xs">
                  I{lvl.level}
                </span>
                <input
                  type="text"
                  value={lvl.label}
                  onChange={(e) => {
                    const next = [...impactLevels];
                    next[index].label = e.target.value;
                    setImpactLevels(next);
                  }}
                  placeholder="Level Label"
                  className="w-36 px-2.5 py-1 bg-grc-900 border border-grc-700 rounded text-xs text-white"
                />
                <input
                  type="text"
                  value={lvl.description}
                  onChange={(e) => {
                    const next = [...impactLevels];
                    next[index].description = e.target.value;
                    setImpactLevels(next);
                  }}
                  placeholder="Financial / Reputational / Operational Impact"
                  className="flex-1 px-2.5 py-1 bg-grc-900 border border-grc-700 rounded text-xs text-grc-200"
                />
              </div>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
};
