import React from 'react';
import { GUIDANCE_TYPE_LABELS, GUIDANCE_TYPE_ORDER } from './clauseDisplay';

export interface GuidanceRow {
  id: string;
  source_standard: string;
  guidance_reference: string;
  guidance_type?: string;
  guidance_text: string;
}

/**
 * Guidance grouped by source and type (purpose, implementation guidance, other information, notes).
 * `openTypes` lists the section types that start expanded.
 */
export const GuidanceSections: React.FC<{ guidance: GuidanceRow[]; openTypes?: string[] }> = ({ guidance, openTypes = ['purpose'] }) => {
  if (guidance.length === 0) {
    return <div className="p-8 text-center text-grc-400 border border-dashed border-grc-700 rounded-xl">No verified guidance is available for this record.</div>;
  }

  const sources = Array.from(new Set(guidance.map(row => row.source_standard)));
  const rank = (type?: string) => { const index = GUIDANCE_TYPE_ORDER.indexOf(type || 'implementation_guidance'); return index < 0 ? 99 : index; };

  return (
    <div className="space-y-5 text-xs">
      {sources.map(source => (
        <div key={source} className="space-y-2">
          <h5 className="text-[11px] font-bold uppercase tracking-wide text-grc-400">
            {source} <span className="font-mono text-brand-300 normal-case">{guidance.find(row => row.source_standard === source)?.guidance_reference}</span>
          </h5>
          {guidance
            .filter(row => row.source_standard === source)
            .sort((a, b) => rank(a.guidance_type) - rank(b.guidance_type))
            .map(row => (
              <details key={row.id} open={openTypes.includes(row.guidance_type || 'implementation_guidance')} className="rounded-xl bg-grc-800/70 border border-grc-700 group">
                <summary className="cursor-pointer list-none p-3 flex items-center justify-between gap-3">
                  <span className="font-semibold text-white">{GUIDANCE_TYPE_LABELS[row.guidance_type || 'implementation_guidance'] || 'Guidance'}</span>
                  <span className="text-grc-400 group-open:hidden">Expand</span>
                  <span className="text-grc-400 hidden group-open:inline">Collapse</span>
                </summary>
                <div className="border-t border-grc-700 p-3 text-grc-300 leading-relaxed whitespace-pre-line">{row.guidance_text}</div>
              </details>
            ))}
        </div>
      ))}
    </div>
  );
};
