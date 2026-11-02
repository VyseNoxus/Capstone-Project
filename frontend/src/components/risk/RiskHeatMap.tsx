import React from 'react';
import { RiskScoringMatrix } from '../../types';

interface RiskHeatMapProps {
  heatmapData: Array<{
    likelihood: number;
    impact: number;
    count: number;
    risks: Array<{ id: string; risk_code: string; risk_name: string; rating: string }>;
  }>;
  matrix?: RiskScoringMatrix | null;
  selectedCell?: { likelihood: number; impact: number } | null;
  onSelectCell?: (cell: { likelihood: number; impact: number } | null) => void;
}

export const RiskHeatMap: React.FC<RiskHeatMapProps> = ({
  heatmapData,
  matrix,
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

  // Default color matrix helper
  const getCellRating = (l: number, i: number): 'low' | 'medium' | 'high' | 'critical' => {
    if (matrix?.matrix_grid && matrix.matrix_grid[l - 1]?.[i - 1]) {
      return matrix.matrix_grid[l - 1][i - 1].toLowerCase() as any;
    }
    const score = l * i;
    if (score >= 20) return 'critical';
    if (score >= 10) return 'high';
    if (score >= 5) return 'medium';
    return 'low';
  };

  const getCellData = (l: number, i: number) => {
    return heatmapData.find(d => d.likelihood === l && d.impact === i) || { count: 0, risks: [] };
  };

  const colorStyles: Record<string, string> = {
    low: 'risk-cell-low bg-emerald-950/40 border-emerald-800/50 text-emerald-400 hover:bg-emerald-900/50',
    medium: 'risk-cell-medium bg-amber-950/40 border-amber-800/50 text-amber-400 hover:bg-amber-900/50',
    high: 'risk-cell-high bg-orange-950/40 border-orange-800/50 text-orange-400 hover:bg-orange-900/50',
    critical: 'risk-cell-critical bg-rose-950/50 border-rose-800/60 text-rose-300 hover:bg-rose-900/60',
  };

  const selectedRingStyles: Record<string, string> = {
    low: 'ring-2 ring-emerald-400 shadow-lg shadow-emerald-500/30 scale-105 z-10',
    medium: 'ring-2 ring-amber-400 shadow-lg shadow-amber-500/30 scale-105 z-10',
    high: 'ring-2 ring-orange-400 shadow-lg shadow-orange-500/30 scale-105 z-10',
    critical: 'ring-2 ring-rose-400 shadow-lg shadow-rose-500/30 scale-105 z-10',
  };

  return (
    <div className="risk-heatmap p-6 rounded-xl bg-grc-900/60 border border-grc-700/80 backdrop-blur-sm shadow-sm flex flex-col">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="font-bold text-base text-white tracking-tight">5x5 Risk Heat Matrix</h3>
          <p className="text-xs text-grc-400">Click any matrix cell to filter risk register scenarios</p>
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

        {/* 5x5 Grid */}
        <div className="flex-1 space-y-2">
          {[5, 4, 3, 2, 1].map((l) => {
            const lObj = likelihoodLevels.find(item => item.level === l) || { label: `Level ${l}` };
            return (
              <div key={l} className="flex items-center gap-2">
                <div className="w-24 text-right text-[11px] font-medium text-grc-400 truncate" title={lObj.label}>
                  {l} - {lObj.label}
                </div>
                <div className="grid grid-cols-5 gap-2 flex-1">
                  {[1, 2, 3, 4, 5].map((i) => {
                    const rating = getCellRating(l, i);
                    const cellData = getCellData(l, i);
                    const isSelected = selectedCell?.likelihood === l && selectedCell?.impact === i;

                    return (
                      <button
                        key={`${l}-${i}`}
                        onClick={() => onSelectCell && onSelectCell(isSelected ? null : { likelihood: l, impact: i })}
                        className={`h-14 rounded-xl border flex flex-col items-center justify-center p-1 transition-all duration-150 ${colorStyles[rating]} ${
                          isSelected ? selectedRingStyles[rating] : 'hover:scale-[1.02]'
                        }`}
                      >
                        <span className="text-lg font-bold leading-none">{cellData.count}</span>
                        <span className="text-[10px] uppercase font-semibold opacity-70 mt-0.5">{rating}</span>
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
            <div className="grid grid-cols-5 gap-2 flex-1 text-center text-[11px] font-medium text-grc-400">
              {[1, 2, 3, 4, 5].map((i) => {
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
      <div className="mt-4 pt-4 border-t border-grc-700/60 flex items-center justify-center gap-6 text-xs">
        <div className="flex items-center gap-2">
          <span className="w-3 h-3 rounded-full bg-emerald-500" />
          <span className="text-grc-300">Low (1-4)</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="w-3 h-3 rounded-full bg-amber-500" />
          <span className="text-grc-300">Medium (5-9)</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="w-3 h-3 rounded-full bg-orange-500" />
          <span className="text-grc-300">High (10-19)</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="w-3 h-3 rounded-full bg-rose-500" />
          <span className="text-grc-300">Critical (20-25)</span>
        </div>
      </div>
    </div>
  );
};
