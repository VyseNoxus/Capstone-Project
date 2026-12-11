import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, FileText, Inbox, Paperclip, Search, X } from 'lucide-react';
import { FrameworkRequirement } from '../../types';
import { StatusBadge } from '../common/StatusBadge';
import { humanizeTag, requirementTypeLabel } from './clauseDisplay';

interface ClauseRegisterProps {
  /** Used to remember this framework's filters and open sections between visits. */
  frameworkId: string;
  requirements: FrameworkRequirement[];
  onOpen: (requirement: FrameworkRequirement) => void;
}

interface Section {
  key: string;
  title: string;
  /** Heading record that names the section; shown as the header, not as a row. */
  header?: FrameworkRequirement;
  rows: FrameworkRequirement[];
  /** Chapter the section belongs to (CCoP "5" for section "5.1"), when the framework has chapters. */
  chapterKey?: string;
  chapterTitle?: string;
}

type VisibleSection = Section & { visibleRows: FrameworkRequirement[] };

interface SavedView {
  search: string;
  typeFilter: string;
  statusFilter: string;
  capabilityFilter: string;
  expanded: string[];
}

const STATUS_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'not_assessed', label: 'Not assessed' },
  { value: 'compliant', label: 'Compliant' },
  { value: 'partially_compliant', label: 'Partially compliant' },
  { value: 'non_compliant', label: 'Non-compliant' },
  { value: 'not_applicable', label: 'Not applicable' }
];

/** Above this many sections the register opens collapsed, so the outline is readable first. */
const COLLAPSE_ABOVE = 12;
const STORAGE_PREFIX = 'grc.clauseRegister.v1.';
/** Chapter keys share the expanded set with section keys, so they carry a prefix. */
const chapterId = (key: string) => `chapter:${key}`;

const loadView = (frameworkId: string): SavedView | null => {
  try {
    const raw = window.localStorage.getItem(STORAGE_PREFIX + frameworkId);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && Array.isArray(parsed.expanded) ? parsed as SavedView : null;
  } catch {
    return null;
  }
};

const statusOf = (r: FrameworkRequirement) => r.assessment?.compliance_status || 'not_assessed';
const sectionKeyOf = (r: FrameworkRequirement) => r.section_reference || r.clause_number.split(/[.-]/).slice(0, 2).join('.') || 'Other';
const capabilitiesOf = (r: FrameworkRequirement) => r.attributes?.operational_capabilities || [];
/** First words of the clause text, so clauses that share a title (e.g. CCoP 5.1.1-5.1.4) can be told apart. */
const previewOf = (r: FrameworkRequirement) => {
  const text = (r.requirement_statement || r.description || '').replace(/\s+/g, ' ').trim();
  return text && text.toLowerCase() !== r.title.trim().toLowerCase() ? text : '';
};

function buildSections(requirements: FrameworkRequirement[]): Section[] {
  const sections = new Map<string, Section>();
  // A heading that other rows name as their section heads that section, whatever its own section
  // reference says (some imports filed category headings under their function).
  const referenced = new Set(requirements.map(r => r.section_reference).filter(Boolean) as string[]);
  requirements.forEach((r) => {
    const key = r.requirement_type === 'heading' && referenced.has(r.clause_number) ? r.clause_number : sectionKeyOf(r);
    const section = sections.get(key) || { key, title: r.section_title || '', rows: [] };
    if (!section.title && r.section_title) section.title = r.section_title;
    if (r.requirement_type === 'heading' && r.clause_number === key && !section.header) {
      section.header = r;
      // The heading's own title names its section (an imported NIST category may carry its function as section title).
      section.title = r.title || section.title;
    } else {
      section.rows.push(r);
    }
    sections.set(key, section);
  });
  // Level-1 headings are chapters: the parent of a section's heading (NIST "GOVERN" over "GOVERN 1"),
  // or, without one, the parent of the section number (CCoP "5" over "5.1").
  const level1 = requirements.filter(r => r.requirement_type === 'heading' && r.requirement_level === 1);
  const chapters = new Map(level1.map(r => [r.clause_number, r.title] as const));
  const chapterById = new Map(level1.map(r => [r.id, r.clause_number] as const));
  return [...sections.values()].map(section => {
    const parentId = section.header?.parent_requirement_id;
    const parent = (parentId && chapterById.get(parentId)) || section.key.split('.').slice(0, -1).join('.');
    return chapters.has(parent) && parent !== section.key
      ? { ...section, chapterKey: parent, chapterTitle: chapters.get(parent) }
      : section;
  });
}

const summarise = (rows: FrameworkRequirement[]) => {
  const assessable = rows.filter(r => r.is_assessable !== false);
  return {
    assessable: assessable.length,
    compliant: assessable.filter(r => statusOf(r) === 'compliant').length,
    partial: assessable.filter(r => statusOf(r) === 'partially_compliant').length,
    nonCompliant: assessable.filter(r => statusOf(r) === 'non_compliant').length,
    gaps: rows.reduce((n, r) => n + (r.gaps_count || 0), 0)
  };
};

const selectClass = 'bg-grc-800 border border-grc-700 rounded-lg px-2.5 py-2 text-xs text-white focus:outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500';

/** Clause register grouped under section headers, with type / status / capability filters. */
export const ClauseRegister: React.FC<ClauseRegisterProps> = ({ frameworkId, requirements, onOpen }) => {
  const sections = useMemo(() => buildSections(requirements).filter(s => s.rows.length > 0), [requirements]);
  const allRows = useMemo(() => sections.flatMap(s => s.rows), [sections]);
  const hasChapters = sections.some(s => s.chapterKey);
  const allGroupIds = useMemo(
    () => [...new Set(sections.flatMap(s => (s.chapterKey ? [chapterId(s.chapterKey), s.key] : [s.key])))],
    [sections]
  );

  // The last view of this framework (filters and open sections) is restored on return.
  const [saved] = useState(() => loadView(frameworkId));
  const [search, setSearch] = useState(saved?.search ?? '');
  const [typeFilter, setTypeFilter] = useState(saved?.typeFilter ?? 'all');
  const [statusFilter, setStatusFilter] = useState(saved?.statusFilter ?? 'all');
  const [capabilityFilter, setCapabilityFilter] = useState(saved?.capabilityFilter ?? 'all');
  const [expanded, setExpanded] = useState<Set<string>>(() => {
    if (saved) return new Set(saved.expanded);
    // Chapters open collapsed (a short outline); small frameworks open fully expanded.
    return new Set(hasChapters || sections.length > COLLAPSE_ABOVE ? [] : sections.map(s => s.key));
  });

  useEffect(() => {
    try {
      const view: SavedView = { search, typeFilter, statusFilter, capabilityFilter, expanded: [...expanded] };
      window.localStorage.setItem(STORAGE_PREFIX + frameworkId, JSON.stringify(view));
    } catch {
      // Storage full or blocked: the view simply is not remembered.
    }
  }, [frameworkId, search, typeFilter, statusFilter, capabilityFilter, expanded]);

  // A remembered filter value that no longer exists (e.g. a type removed from the framework) falls back to "all".
  useEffect(() => {
    if (typeFilter !== 'all' && !allRows.some(r => (r.requirement_type || '') === typeFilter)) setTypeFilter('all');
    if (capabilityFilter !== 'all' && !allRows.some(r => capabilitiesOf(r).includes(capabilityFilter))) setCapabilityFilter('all');
  }, [allRows, typeFilter, capabilityFilter]);

  const typeOptions = useMemo(() => {
    const counts = new Map<string, number>();
    allRows.forEach(r => counts.set(r.requirement_type || '', (counts.get(r.requirement_type || '') || 0) + 1));
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [allRows]);

  const statusCounts = useMemo(() => {
    const counts = new Map<string, number>();
    allRows.filter(r => r.is_assessable !== false).forEach(r => counts.set(statusOf(r), (counts.get(statusOf(r)) || 0) + 1));
    return counts;
  }, [allRows]);

  const capabilityOptions = useMemo(() => {
    const counts = new Map<string, number>();
    allRows.forEach(r => capabilitiesOf(r).forEach(c => counts.set(c, (counts.get(c) || 0) + 1)));
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [allRows]);

  const term = search.trim().toLowerCase();
  const filtering = Boolean(term) || typeFilter !== 'all' || statusFilter !== 'all' || capabilityFilter !== 'all';

  const matches = (r: FrameworkRequirement, section: Section) => {
    if (typeFilter !== 'all' && (r.requirement_type || '') !== typeFilter) return false;
    if (statusFilter !== 'all' && (r.is_assessable === false || statusOf(r) !== statusFilter)) return false;
    if (capabilityFilter !== 'all' && !capabilitiesOf(r).includes(capabilityFilter)) return false;
    if (!term) return true;
    return [r.clause_number, r.title, r.description, r.requirement_statement, section.key, section.title, section.chapterTitle]
      .some(v => v && String(v).toLowerCase().includes(term));
  };

  const visibleSections: VisibleSection[] = useMemo(
    () => sections
      .map(section => ({ ...section, visibleRows: section.rows.filter(r => matches(r, section)) }))
      .filter(section => section.visibleRows.length > 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sections, term, typeFilter, statusFilter, capabilityFilter]
  );
  const visibleCount = visibleSections.reduce((n, s) => n + s.visibleRows.length, 0);

  // Consecutive sections of the same chapter render as one block under the chapter header.
  const blocks = useMemo(() => {
    const result: Array<{ chapterKey?: string; chapterTitle?: string; sections: VisibleSection[] }> = [];
    visibleSections.forEach(section => {
      const last = result[result.length - 1];
      if (section.chapterKey && last?.chapterKey === section.chapterKey) last.sections.push(section);
      else result.push({ chapterKey: section.chapterKey, chapterTitle: section.chapterTitle, sections: [section] });
    });
    return result;
  }, [visibleSections]);
  const chapterTotals = useMemo(() => {
    const totals = new Map<string, { sections: number; rows: FrameworkRequirement[] }>();
    sections.forEach(s => {
      if (!s.chapterKey) return;
      const entry = totals.get(s.chapterKey) || { sections: 0, rows: [] };
      entry.sections += 1;
      entry.rows.push(...s.rows);
      totals.set(s.chapterKey, entry);
    });
    return totals;
  }, [sections]);

  // While filtering, groups with matches open automatically, but each can still be collapsed.
  // Those collapses are kept separately so they don't overwrite the unfiltered (remembered) view,
  // and they reset whenever the filters change.
  const [collapsedWhileFiltering, setCollapsedWhileFiltering] = useState<Set<string>>(new Set());
  useEffect(() => { setCollapsedWhileFiltering(new Set()); }, [term, typeFilter, statusFilter, capabilityFilter]);

  const isOpen = (key: string) => (filtering ? !collapsedWhileFiltering.has(key) : expanded.has(key));
  const flip = (prev: Set<string>, key: string) => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  };
  const toggle = (key: string) => (filtering
    ? setCollapsedWhileFiltering(prev => flip(prev, key))
    : setExpanded(prev => flip(prev, key)));
  const expandAll = () => (filtering ? setCollapsedWhileFiltering(new Set()) : setExpanded(new Set(allGroupIds)));
  const collapseAll = () => (filtering ? setCollapsedWhileFiltering(new Set(allGroupIds)) : setExpanded(new Set()));
  const clearFilters = () => { setSearch(''); setTypeFilter('all'); setStatusFilter('all'); setCapabilityFilter('all'); };

  const renderSection = (section: VisibleSection, nested: boolean) => {
    const open = isOpen(section.key);
    const panelId = `clause-section-${section.key.replace(/[^a-zA-Z0-9]/g, '-')}`;

    return (
      <section key={section.key} aria-labelledby={`${panelId}-heading`}>
        <GroupHeader
          level={nested ? 4 : 3}
          id={`${panelId}-heading`}
          panelId={panelId}
          open={open}
          onToggle={() => toggle(section.key)}
          number={section.key}
          title={section.title || 'Untitled section'}
          countLabel={`${filtering && section.visibleRows.length !== section.rows.length ? `${section.visibleRows.length} of ${section.rows.length}` : section.rows.length} ${section.rows.length === 1 ? 'record' : 'records'}`}
          summary={summarise(section.rows)}
          nested={nested}
        />

        {open && (
          <div id={panelId} className="overflow-x-auto bg-grc-950/30">
            <table className="w-full table-fixed text-left text-sm">
              <caption className="sr-only">Clauses in section {section.key} {section.title}</caption>
              <colgroup>
                <col className="w-[110px]" />
                <col />
                <col className="w-[130px]" />
                <col className="w-[170px]" />
                <col className="w-[130px]" />
                <col className="w-[190px]" />
              </colgroup>
              <thead className="text-[11px] font-semibold text-grc-400 uppercase tracking-wider border-y border-grc-800">
                <tr>
                  <th scope="col" className="pl-11 pr-3 py-2">Clause</th>
                  <th scope="col" className="px-3 py-2">Title</th>
                  <th scope="col" className="px-3 py-2">Type</th>
                  <th scope="col" className="px-3 py-2">Status</th>
                  <th scope="col" className="px-3 py-2">Artifacts</th>
                  <th scope="col" className="px-3 py-2"><span className="sr-only">Action</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-grc-800/70">
                {section.visibleRows.map(r => r.requirement_type === 'heading' ? (
                  <tr key={r.id} className="bg-grc-900/70">
                    <th scope="rowgroup" colSpan={6} className="pl-11 pr-3 py-2 text-xs font-semibold text-grc-200">
                      <span className="font-mono text-brand-300 mr-2">{r.clause_number}</span>{r.title}
                    </th>
                  </tr>
                ) : (
                  <tr
                    key={r.id}
                    onClick={() => onOpen(r)}
                    className="cursor-pointer hover:bg-grc-800/60 transition-colors align-top"
                  >
                    <td className="pl-11 pr-3 py-2.5 font-mono font-bold text-brand-400 break-words">{r.clause_number}</td>
                    <td className="px-3 py-2.5 leading-snug">
                      <span className="text-grc-100">{r.title}</span>
                      {previewOf(r) && <span className="mt-0.5 text-xs text-grc-400 line-clamp-2" title={previewOf(r)}>{previewOf(r)}</span>}
                    </td>
                    <td className="px-3 py-2.5">
                      <span className={`inline-block px-2 py-0.5 rounded-md border text-[11px] font-semibold ${
                        r.is_assessable === false ? 'bg-grc-800 border-grc-700 text-grc-400' : 'bg-brand-600/10 border-brand-500/30 text-brand-300'
                      }`}>
                        {requirementTypeLabel(r.requirement_type)}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      {r.is_assessable === false
                        ? <span className="text-xs text-grc-500">Not assessed on its own</span>
                        : <StatusBadge status={statusOf(r)} size="sm" />}
                    </td>
                    <td className="px-3 py-2.5">
                      {r.is_assessable === false ? <span className="text-xs text-grc-600" aria-label="None">-</span> : (
                        <span className="flex items-center gap-3 text-xs font-mono text-grc-400">
                          <span className="flex items-center gap-1 text-purple-300" title="Linked documents">
                            <FileText className="w-3.5 h-3.5" aria-hidden="true" />{r.linked_docs_count || 0}
                            <span className="sr-only"> linked documents</span>
                          </span>
                          <span className="flex items-center gap-1 text-emerald-300" title="Evidence">
                            <Paperclip className="w-3.5 h-3.5" aria-hidden="true" />{r.evidence_count || 0}
                            <span className="sr-only"> evidence items</span>
                          </span>
                          <span className="flex items-center gap-1 text-rose-300" title="Open gaps">
                            <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />{r.gaps_count || 0}
                            <span className="sr-only"> open gaps</span>
                          </span>
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); onOpen(r); }}
                        aria-label={`${r.is_assessable === false ? 'View detail' : 'Assess'} clause ${r.clause_number} ${r.title}`}
                        className="px-2.5 py-1 rounded-lg bg-grc-800 hover:bg-brand-600/30 text-brand-300 text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap border border-grc-700 hover:border-brand-500/50 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                      >
                        {r.is_assessable === false ? 'View detail' : 'Assess & Evidence'} <ChevronRight className="w-3 h-3" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    );
  };

  return (
    <div className="bg-grc-900/60 border border-grc-700/80 rounded-xl backdrop-blur-sm shadow-sm">
      {/* Toolbar */}
      <div className="p-4 border-b border-grc-700/80 bg-grc-950/40 rounded-t-xl space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[240px] max-w-md">
            <Search className="w-4 h-4 text-grc-400 absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search clause number, title, text or section..."
              aria-label="Search clauses"
              className="w-full pl-10 pr-4 py-2 bg-grc-800/80 border border-grc-700 rounded-xl text-sm text-white placeholder-grc-400 focus:outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500"
            />
          </div>
          <select value={typeFilter} onChange={e => setTypeFilter(e.target.value)} aria-label="Filter by type" className={selectClass}>
            <option value="all">All types ({allRows.length})</option>
            {typeOptions.map(([type, count]) => (
              <option key={type} value={type}>{requirementTypeLabel(type)} ({count})</option>
            ))}
          </select>
          <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} aria-label="Filter by compliance status" className={selectClass}>
            <option value="all">All statuses</option>
            {STATUS_OPTIONS.map(o => (
              <option key={o.value} value={o.value}>{o.label} ({statusCounts.get(o.value) || 0})</option>
            ))}
          </select>
          {capabilityOptions.length > 0 && (
            <select value={capabilityFilter} onChange={e => setCapabilityFilter(e.target.value)} aria-label="Filter by operational capability" className={`${selectClass} max-w-[240px]`}>
              <option value="all">All capabilities</option>
              {capabilityOptions.map(([cap, count]) => (
                <option key={cap} value={cap}>{humanizeTag(cap)} ({count})</option>
              ))}
            </select>
          )}
          {filtering && (
            <button type="button" onClick={clearFilters} className="ui-button ui-button-secondary text-xs px-2.5 py-2 flex items-center gap-1">
              <X className="w-3.5 h-3.5" aria-hidden="true" /> Clear filters
            </button>
          )}
          <div className="flex items-center gap-1 ml-auto">
            <button
              type="button"
              onClick={expandAll}
              className="ui-button ui-button-secondary text-xs px-2.5 py-2 flex items-center gap-1"
              title={filtering ? 'Expand every section with matches' : 'Expand every section'}
            >
              <ChevronsUpDown className="w-3.5 h-3.5" aria-hidden="true" /> Expand all
            </button>
            <button
              type="button"
              onClick={collapseAll}
              className="ui-button ui-button-secondary text-xs px-2.5 py-2 flex items-center gap-1"
              title={filtering ? 'Collapse every section with matches' : 'Collapse every section'}
            >
              <ChevronsDownUp className="w-3.5 h-3.5" aria-hidden="true" /> Collapse all
            </button>
          </div>
        </div>
        <p className="text-xs text-grc-400" aria-live="polite">
          Showing <span className="font-semibold text-white">{visibleCount}</span> of {allRows.length} records in{' '}
          <span className="font-semibold text-white">{visibleSections.length}</span> of {sections.length} sections
          {filtering && ' (sections with matches open automatically)'}
        </p>
      </div>

      {/* Sections */}
      {visibleSections.length === 0 ? (
        <div className="px-6 py-14 text-center text-grc-400">
          <Inbox className="w-8 h-8 text-grc-500 mx-auto mb-2 opacity-60" aria-hidden="true" />
          <p className="text-sm">No clauses match these filters.</p>
          {filtering && <button type="button" onClick={clearFilters} className="mt-3 text-xs text-brand-400 hover:text-brand-300 font-semibold">Clear filters</button>}
        </div>
      ) : (
        <div className="divide-y divide-grc-800">
          {blocks.map(block => {
            if (!block.chapterKey) return block.sections.map(section => renderSection(section, false));
            const id = chapterId(block.chapterKey);
            const open = isOpen(id);
            const panelId = `clause-chapter-${block.chapterKey.replace(/[^a-zA-Z0-9]/g, '-')}`;
            const totals = chapterTotals.get(block.chapterKey);
            const shown = block.sections.length;
            const total = totals?.sections || shown;
            return (
              <section key={id} aria-labelledby={`${panelId}-heading`}>
                <GroupHeader
                  level={3}
                  id={`${panelId}-heading`}
                  panelId={panelId}
                  open={open}
                  onToggle={() => toggle(id)}
                  number={block.chapterKey}
                  title={block.chapterTitle || `Chapter ${block.chapterKey}`}
                  countLabel={`${filtering && shown !== total ? `${shown} of ${total}` : total} ${total === 1 ? 'section' : 'sections'}`}
                  summary={summarise(totals?.rows || [])}
                  chapter
                />
                {open && (
                  <div id={panelId} className="divide-y divide-grc-800 border-t border-grc-800">
                    {block.sections.map(section => renderSection(section, true))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
};

interface GroupHeaderProps {
  level: 3 | 4;
  id: string;
  panelId: string;
  open: boolean;
  onToggle: () => void;
  number: string;
  title: string;
  countLabel: string;
  summary: ReturnType<typeof summarise>;
  /** Chapter headers are larger; nested section headers are indented under their chapter. */
  chapter?: boolean;
  nested?: boolean;
}

/** Collapsible header for a chapter or section, with its record count, compliance bar and open gaps. */
const GroupHeader: React.FC<GroupHeaderProps> = ({ level, id, panelId, open, onToggle, number, title, countLabel, summary, chapter, nested }) => {
  const Heading = level === 3 ? 'h3' : 'h4';
  const { assessable, compliant, partial, nonCompliant, gaps } = summary;
  const pct = (n: number) => `${assessable ? (n / assessable) * 100 : 0}%`;
  return (
    <Heading id={id} className={`m-0 ${chapter ? 'bg-grc-950/70' : 'bg-grc-900'}`}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={panelId}
        className={`w-full flex items-center gap-3 pr-4 text-left hover:bg-grc-800/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500 ${
          chapter ? 'pl-4 py-3.5' : nested ? 'pl-10 py-2.5' : 'pl-4 py-3'
        }`}
      >
        {open
          ? <ChevronDown className="w-4 h-4 text-grc-400 shrink-0" aria-hidden="true" />
          : <ChevronRight className="w-4 h-4 text-grc-400 shrink-0" aria-hidden="true" />}
        <span className={`font-mono font-bold shrink-0 min-w-[3rem] ${chapter ? 'text-base text-brand-300' : 'text-sm text-brand-400'}`}>
          {chapter ? `Ch. ${number}` : number}
        </span>
        <span className={`font-semibold truncate ${chapter ? 'text-base text-white uppercase tracking-wide' : 'text-sm text-white'}`}>{title}</span>
        <span className="ml-auto flex items-center gap-3 shrink-0 text-xs text-grc-400">
          <span>{countLabel}</span>
          {assessable > 0 && (
            <span className="hidden md:flex items-center gap-2" title={`${compliant} compliant, ${partial} partial, ${nonCompliant} non-compliant of ${assessable} assessable`}>
              <span className="flex w-20 h-1.5 rounded-full overflow-hidden bg-grc-800 border border-grc-700" aria-hidden="true">
                <span className="bg-emerald-500 h-full" style={{ width: pct(compliant) }} />
                <span className="bg-amber-500 h-full" style={{ width: pct(partial) }} />
                <span className="bg-rose-500 h-full" style={{ width: pct(nonCompliant) }} />
              </span>
              <span className="min-w-[6.5rem] text-right">{compliant}/{assessable} compliant</span>
            </span>
          )}
          {gaps > 0 && (
            <span className="flex items-center gap-1 text-rose-300">
              <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" /> {gaps} {gaps === 1 ? 'gap' : 'gaps'}
            </span>
          )}
        </span>
      </button>
    </Heading>
  );
};
