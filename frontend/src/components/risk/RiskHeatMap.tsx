import React from 'react';
import { RiskRating, RiskScoringMatrix } from '../../types';
import { DEFAULT_THRESHOLDS, activeRatings, ratingForScore, ratingLabel } from '../../utils/riskScoring';

interface RiskHeatMapProps {
  heatmapData: Array<{
    likelihood: number;
    impact: number;
    count: number;
    risks: Array<{ id: string; risk_code: string; risk_name: string; rating: string }>;
  }>;
  matrix?: RiskScoringMatrix | null;
  subtitle?: string;
  selectedCell?: { likelihood: number; impact: number } | null;
  onSelectCell?: (cell: { likelihood: number; impact: number } | null) => void;
}

export const RiskHeatMap: React.FC<RiskHeatMapProps> = ({
  heatmapData,
  matrix,
  subtitle = 'Click any matrix cell to filter risk register scenarios',
  selectedCell,
  onSelectCell
}) => {
  const likelihoodLevels = matrix?.likelihood_levels || [
    { level: 5, label: 'Almost Certain', description: '> 80%' },
    { level: 4, label: 'Likely', description: '50% - 80%' },
    { level: 3, label: 'Possible', description: '20% - 50%' },
    { level: 2, label: 'Unlikely', description: '5% - 20%' },
    { level: 1, label: 'Rare', description: '< 5%' },
  ];

  const impactLevels = matrix?.impact_levels || [
    { level: 1, label: 'Insignificant', description: '< $10k' },
    { level: 2, label: 'Minor', description: '$10k-$50k' },
    { level: 3, label: 'Moderate', description: '$50k-$250k' },
    { level: 4, label: 'Major', description: '$250k-$1M' },
    { level: 5, label: 'Catastrophic', description: '> $1M' },
  ];

  // Cells take the band of their score (likelihood x impact) on the active matrix.
  const getCellRating = (l: number, i: number): RiskRating =>
    ratingForScore(matrix?.calculation_method === 'addition' ? l + i : l * i, matrix);

  // The grid follows the active matrix, so a 3x3 matrix shows 3 rows and 3 columns.
  const likelihoodScale = [...likelihoodLevels].map(item => item.level).sort((a, b) => b - a);
  const impactScale = [...impactLevels].map(item => item.level).sort((a, b) => a - b);
  const gridColumns = { gridTemplateColumns: `repeat(${impactScale.length}, minmax(0, 1fr))` };

  const getCellData = (l: number, i: number) => {
    return heatmapData.find(d => d.likelihood === l && d.impact === i) || { count: 0, risks: [] };
  };

  const thresholds = matrix?.score_thresholds && Object.keys(matrix.score_thresholds).length ? matrix.score_thresholds : DEFAULT_THRESHOLDS;
  const legend = activeRatings(matrix);

  return (
    <div className="risk-heatmap p-6 rounded-xl bg-grc-900/60 border border-grc-700/80 backdrop-blur-sm shadow-sm flex flex-col">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="font-bold text-base text-white tracking-tight">{likelihoodScale.length}x{impactScale.length} Risk Heat Matrix</h3>
          <p className="text-xs text-grc-400">{subtitle}</p>
        </div>
        {selectedCell && (
          <button
            onClick={() => onSelectCell && onSelectCell(null)}
            className="text-xs px-2.5 py-1 rounded-lg bg-brand-500/20 text-brand-300 border border-brand-500/30 hover:bg-brand-500/30 transition-colors"
          >
            Clear Matrix Filter (L{selectedCell.likelihood} x I{selectedCell.impact})
          </button>
        )}
      </div>

      <div className="flex gap-4 items-stretch">
        {/* Y-Axis Label (Likelihood) */}
        <div className="flex items-center justify-center -rotate-90 text-xs font-bold text-grc-400 uppercase tracking-widest w-6">
          Likelihood
        </div>

        {/* Grid */}
        <div className="flex-1 space-y-2">
          {likelihoodScale.map((l) => {
            const lObj = likelihoodLevels.find(item => item.level === l) || { label: `Level ${l}` };
            return (
              <div key={l} className="flex items-center gap-2">
                <div className="w-24 text-right text-[11px] font-medium text-grc-400 truncate" title={lObj.label}>
                  {l} - {lObj.label}
                </div>
                <div className="grid gap-2 flex-1" style={gridColumns}>
                  {impactScale.map((i) => {
                    const rating = getCellRating(l, i);
                    const cellData = getCellData(l, i);
                    const isSelected = selectedCell?.likelihood === l && selectedCell?.impact === i;

                    return (
                      <button
                        key={`${l}-${i}`}
                        onClick={() => onSelectCell && onSelectCell(isSelected ? null : { likelihood: l, impact: i })}
                        aria-pressed={isSelected}
                        title={`Likelihood ${l} x Impact ${i}: ${ratingLabel(rating, matrix)}`}
                        className={`risk-heat-cell rating-${rating} h-14 rounded-xl flex flex-col justify-center items-center p-1 transition-transform duration-150 ${
                          isSelected ? 'risk-heat-cell-selected' : 'hover:scale-[1.02]'
                        }`}
                      >
                        <span className="text-lg font-bold leading-none">{cellData.count}</span>
                        <span className="text-[10px] uppercase font-semibold mt-0.5 truncate max-w-full">{ratingLabel(rating, matrix)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {/* X-Axis Header (Impact) */}
          <div className="flex items-center gap-2 pt-2 border-t border-grc-700/50">
            <div className="w-24" />
            <div className="grid gap-2 flex-1 text-center text-[11px] font-medium text-grc-400" style={gridColumns}>
              {impactScale.map((i) => {
                const iObj = impactLevels.find(item => item.level === i) || { label: `Level ${i}` };
                return (
                  <div key={i} className="truncate" title={iObj.label}>
                    {i} - {iObj.label}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="text-center text-xs font-bold text-grc-400 uppercase tracking-widest pt-1">
            Impact
          </div>
        </div>
      </div>

      {/* Legend */}
      <div className="mt-4 pt-4 border-t border-grc-700/60 flex flex-wrap items-center justify-center gap-3 text-xs">
        {legend.map(rating => (
          <span key={rating} className="inline-flex items-center gap-1.5 text-[11px] font-medium text-grc-300">
            <span className={`risk-heat-swatch rating-${rating}`} aria-hidden="true" />
            {ratingLabel(rating, matrix)} ({thresholds[rating]?.[0]}-{thresholds[rating]?.[1]})
          </span>
        ))}
      </div>
    </div>
  );
};
