import React from 'react';
import { ArrowLeft } from 'lucide-react';

/**
 * Back link for drill-in views. It stays pinned just below the page header, so the way
 * back is always in reach on long pages, and it can show where the user is (e.g. the framework code).
 */
export const BackBar: React.FC<{ label: string; onBack: () => void; context?: React.ReactNode; actions?: React.ReactNode }> = ({ label, onBack, context, actions }) => (
  <div className="back-bar sticky top-20 z-10 -mx-8 px-8 py-2.5 theme-bg-primary shadow-sm border-b theme-border flex items-center justify-between gap-3 print:hidden">
    <div className="flex items-center gap-3 min-w-0">
      <button
        type="button"
        onClick={onBack}
        title={`${label} (or press your browser's Back button)`}
        className="ui-button ui-button-secondary !py-1.5 !px-3 text-xs flex items-center gap-1.5 shrink-0"
      >
        <ArrowLeft className="w-3.5 h-3.5" aria-hidden /> {label}
      </button>
      {context && <div className="text-xs theme-text-secondary truncate min-w-0">{context}</div>}
    </div>
    {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
  </div>
);
