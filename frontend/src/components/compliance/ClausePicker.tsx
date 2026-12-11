import React, { useEffect, useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { api } from '../../services/api';

export interface ClauseOption {
  id: string;
  framework_id: string;
  framework_code: string;
  clause_number: string;
  title: string;
  section_number?: string | null;
  section_title?: string | null;
}
interface FrameworkOption { id: string; code: string; name: string; version?: string }

// One request per page load is enough: every picker on the page shares it.
let cache: Promise<{ frameworks: FrameworkOption[]; requirements: ClauseOption[] }> | null = null;
export const loadClauseOptions = (refresh = false) => {
  if (!cache || refresh) cache = api.getRequirementOptions().catch(error => { cache = null; throw error; });
  return cache;
};

const SHOWN_LIMIT = 150;

interface ClausePickerProps {
  /** IDs of the selected clauses. */
  value: string[];
  onChange: (ids: string[]) => void;
  disabled?: boolean;
  /** Clauses that stay selected and cannot be removed here, with the reason shown on hover. */
  locked?: Record<string, string>;
  /** Text above the list, e.g. what linking means for this record. */
  hint?: string;
}

/**
 * Pick clauses from any number of frameworks: choose a framework (or all), search by number or
 * title, and tick clauses. The selection is listed above, grouped by framework, and each can be
 * removed on its own.
 */
export const ClausePicker: React.FC<ClausePickerProps> = ({ value, onChange, disabled, locked = {}, hint }) => {
  const [frameworks, setFrameworks] = useState<FrameworkOption[]>([]);
  const [requirements, setRequirements] = useState<ClauseOption[]>([]);
  const [loadError, setLoadError] = useState('');
  const [frameworkId, setFrameworkId] = useState('');
  const [search, setSearch] = useState('');

  useEffect(() => {
    let active = true;
    loadClauseOptions()
      .then(data => { if (active) { setFrameworks(data.frameworks || []); setRequirements(data.requirements || []); } })
      .catch(error => { if (active) setLoadError(error?.message || 'Could not load the framework clauses.'); });
    return () => { active = false; };
  }, []);

  const byId = useMemo(() => new Map(requirements.map(requirement => [requirement.id, requirement])), [requirements]);
  const selected = useMemo(() => new Set(value), [value]);

  // Selection grouped by framework, in framework order.
  const groups = useMemo(() => {
    const result = new Map<string, ClauseOption[]>();
    value.forEach(id => {
      const clause = byId.get(id);
      if (!clause) return;
      result.set(clause.framework_code, [...(result.get(clause.framework_code) || []), clause]);
    });
    return [...result.entries()];
  }, [value, byId]);

  const matches = useMemo(() => {
    const term = search.trim().toLowerCase();
    return requirements.filter(requirement =>
      (!frameworkId || requirement.framework_id === frameworkId) &&
      (!term || requirement.clause_number.toLowerCase().startsWith(term) || requirement.title.toLowerCase().includes(term)
        || (requirement.section_title || '').toLowerCase().includes(term)));
  }, [requirements, frameworkId, search]);

  const toggle = (id: string) => {
    if (disabled || locked[id]) return;
    onChange(selected.has(id) ? value.filter(item => item !== id) : [...value, id]);
  };

  return (
    <div className="space-y-2 text-xs">
      {hint && <p className="text-grc-400">{hint}</p>}

      <div className="rounded-lg border border-grc-700 bg-grc-900/40 p-2">
        {groups.length === 0 ? (
          <p className="px-1 py-0.5 text-grc-400">No clauses selected.</p>
        ) : (
          <div className="space-y-1.5">
            {groups.map(([code, clauses]) => (
              <div key={code} className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 font-semibold text-grc-200">{code} <span className="font-normal text-grc-400">({clauses.length})</span></span>
                {clauses.map(clause => (
                  <span key={clause.id} title={locked[clause.id] || `${clause.clause_number} ${clause.title}`}
                    className="inline-flex max-w-[16rem] items-center gap-1 rounded-full border border-brand-500/40 bg-brand-500/10 px-2 py-0.5 text-brand-200">
                    <span className="truncate"><span className="font-mono">{clause.clause_number}</span> {clause.title}</span>
                    {!locked[clause.id] && !disabled && (
                      <button type="button" onClick={() => toggle(clause.id)} className="shrink-0 rounded-full hover:text-white" aria-label={`Remove ${code} ${clause.clause_number}`}>
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </span>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>

      {!disabled && (
        <>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)]">
            <select value={frameworkId} onChange={event => setFrameworkId(event.target.value)} className="input min-w-0" aria-label="Framework">
              <option value="">All frameworks</option>
              {frameworks.map(framework => <option key={framework.id} value={framework.id}>{framework.code} - {framework.name}</option>)}
            </select>
            <label className="relative block min-w-0">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-grc-400" />
              <input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search by clause number or title" className="input w-full !pl-8" aria-label="Search clauses" />
            </label>
          </div>
          <div className="max-h-56 overflow-y-auto rounded-lg border border-grc-700" role="group" aria-label="Clauses">
            {loadError && <p className="p-3 text-rose-300">{loadError}</p>}
            {!loadError && matches.length === 0 && <p className="p-3 text-grc-400">{requirements.length ? 'No clauses match.' : 'Loading clauses...'}</p>}
            {matches.slice(0, SHOWN_LIMIT).map(requirement => (
              <label key={requirement.id} className={`flex cursor-pointer items-start gap-2 border-b border-grc-800 px-2.5 py-1.5 last:border-b-0 hover:bg-grc-800/60 ${selected.has(requirement.id) ? 'bg-brand-500/10' : ''}`}>
                <input type="checkbox" className="mt-0.5" checked={selected.has(requirement.id)} disabled={Boolean(locked[requirement.id])} onChange={() => toggle(requirement.id)} />
                <span className="min-w-0">
                  <span className="font-mono text-grc-400">{requirement.framework_code}</span>{' '}
                  <span className="font-mono font-semibold text-grc-100">{requirement.clause_number}</span>{' '}
                  <span className="text-grc-200">{requirement.title}</span>
                </span>
              </label>
            ))}
            {matches.length > SHOWN_LIMIT && (
              <p className="p-2 text-center text-grc-400">Showing {SHOWN_LIMIT} of {matches.length}. Choose a framework or search to narrow the list.</p>
            )}
          </div>
        </>
      )}
    </div>
  );
};
