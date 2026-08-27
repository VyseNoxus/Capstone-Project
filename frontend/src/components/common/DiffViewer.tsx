import React from 'react';

interface DiffViewerProps {
  previousValue?: any;
  newValue?: any;
}

export const DiffViewer: React.FC<DiffViewerProps> = ({ previousValue, newValue }) => {
  const prevStr = previousValue ? JSON.stringify(previousValue, null, 2) : 'None';
  const newStr = newValue ? JSON.stringify(newValue, null, 2) : 'None';

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs font-mono">
      {/* Previous Value */}
      <div className="rounded-xl border border-rose-900/50 bg-rose-950/20 p-3.5 overflow-hidden flex flex-col">
        <div className="font-semibold text-rose-400 mb-2 uppercase tracking-wider flex items-center justify-between">
          <span>Previous State</span>
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300">OLD</span>
        </div>
        <pre className="overflow-x-auto text-rose-200/90 whitespace-pre-wrap flex-1 max-h-60">
          {prevStr}
        </pre>
      </div>

      {/* New Value */}
      <div className="rounded-xl border border-emerald-900/50 bg-emerald-950/20 p-3.5 overflow-hidden flex flex-col">
        <div className="font-semibold text-emerald-400 mb-2 uppercase tracking-wider flex items-center justify-between">
          <span>Updated State</span>
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">NEW</span>
        </div>
        <pre className="overflow-x-auto text-emerald-200/90 whitespace-pre-wrap flex-1 max-h-60">
          {newStr}
        </pre>
      </div>
    </div>
  );
};
