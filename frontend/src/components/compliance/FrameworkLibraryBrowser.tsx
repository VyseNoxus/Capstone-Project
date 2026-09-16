import React, { useMemo, useState } from 'react';
import { Archive, ChevronDown, ChevronRight, FileText, FolderTree, Search, ShieldCheck } from 'lucide-react';
import { Framework, FrameworkRequirement } from '../../types';
import { StatusBadge } from '../common/StatusBadge';

interface Props {
  frameworks: Framework[];
  selectedFramework: Framework | null;
  onSelectFramework: (framework: Framework) => void;
  onSelectRequirement: (requirement: FrameworkRequirement) => void;
  onImport: () => void;
  onVerify: (framework: Framework) => void;
}

const sourceLabel: Record<string, string> = { builtin: 'Built-in', organisation: 'Organisation', imported: 'Imported' };
const groupOrder = ['builtin', 'organisation', 'imported'];

export const FrameworkLibraryBrowser: React.FC<Props> = ({ frameworks, selectedFramework, onSelectFramework, onSelectRequirement, onImport, onVerify }) => {
  const [query, setQuery] = useState('');
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({ builtin: true, organisation: true, imported: true });
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({});
  const normalizedQuery = query.trim().toLowerCase();
  const grouped = useMemo(() => groupOrder.map(source => ({ source, frameworks: frameworks.filter(framework => (framework.source_type || 'imported') === source && (!normalizedQuery || [framework.name, framework.code, framework.description || ''].join(' ').toLowerCase().includes(normalizedQuery))) })), [frameworks, normalizedQuery]);
  const requirements = selectedFramework?.requirements || [];
  const sections = useMemo(() => {
    const groups = new Map<string, FrameworkRequirement[]>();
    requirements.forEach(requirement => {
      const reference = requirement.section_reference || requirement.clause_number.split(/[.-]/).slice(0, 2).join('.') || 'Other';
      groups.set(reference, [...(groups.get(reference) || []), requirement]);
    });
    return [...groups.entries()];
  }, [requirements]);

  return <div className="grid grid-cols-1 lg:grid-cols-[300px_minmax(0,1fr)] gap-5 min-h-[650px]">
    <aside className="rounded-xl border border-grc-700 bg-grc-900/70 p-3 lg:sticky lg:top-4 lg:self-start">
      <div className="flex items-center justify-between gap-2 mb-3"><h3 className="text-sm font-bold text-white">Framework Library</h3><button onClick={onImport} className="text-xs text-brand-300 hover:text-brand-200 font-semibold">Import Custom</button></div>
      <div className="relative mb-3"><Search className="absolute left-3 top-2.5 w-3.5 h-3.5 text-grc-400"/><input aria-label="Search framework library" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search frameworks" className="w-full pl-8 p-2 bg-grc-800 border border-grc-700 rounded-lg text-xs text-white"/></div>
      <div className="space-y-2">{grouped.map(group => <div key={group.source}><button onClick={() => setExpandedGroups(value => ({ ...value, [group.source]: !value[group.source] }))} className="w-full flex items-center gap-2 px-2 py-2 text-left text-xs font-bold text-grc-300"><ChevronRight className={`w-3.5 h-3.5 transition-transform ${expandedGroups[group.source] ? 'rotate-90' : ''}`}/>{sourceLabel[group.source]} <span className="ml-auto text-grc-500">{group.frameworks.length}</span></button>{expandedGroups[group.source] && group.frameworks.map(framework => <button key={framework.id} onClick={() => onSelectFramework(framework)} className={`w-full px-3 py-2 rounded-lg text-left mb-1 border-l-2 ${selectedFramework?.id === framework.id ? 'bg-brand-500/15 border-brand-400 text-white' : 'border-transparent text-grc-300 hover:bg-grc-800'}`}><span className="block text-xs font-semibold truncate">{framework.name}</span><span className="block text-[10px] font-mono text-grc-500">{framework.code} · v{framework.version}</span></button>)}</div>)}</div>
    </aside>
    <section className="min-w-0 rounded-xl border border-grc-700 bg-grc-900/50 p-5">
      {!selectedFramework ? <div className="h-full min-h-72 flex flex-col items-center justify-center text-center"><FolderTree className="w-10 h-10 text-brand-400 mb-3"/><h3 className="text-base font-bold text-white">Select a framework</h3><p className="text-xs text-grc-400 mt-1">Browse a maintained framework or review an imported draft.</p></div> : <>
        <div className="border-b border-grc-700 pb-4 mb-4"><div className="text-xs text-grc-400 mb-2">Compliance <span className="mx-1">›</span> Framework Library <span className="mx-1">›</span> {selectedFramework.code}</div><div className="flex flex-wrap justify-between gap-3"><div><h2 className="text-xl font-bold text-white">{selectedFramework.name}</h2><p className="text-xs text-grc-400 mt-1">{selectedFramework.code} · Version {selectedFramework.version}</p></div><div className="flex gap-2 items-start"><span className="px-2 py-1 rounded-md bg-grc-800 text-xs text-grc-200">{sourceLabel[selectedFramework.source_type || 'imported']}</span><span className="px-2 py-1 rounded-md bg-grc-800 text-xs text-grc-200">{selectedFramework.lifecycle_status || 'draft'}</span>{selectedFramework.is_verified && <span className="px-2 py-1 rounded-md bg-emerald-500/15 text-emerald-300 text-xs">Verified</span>}</div></div>{selectedFramework.description && <p className="text-xs leading-relaxed text-grc-300 mt-3">{selectedFramework.description}</p>}</div>
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 mb-5"><Metric label="Requirements" value={selectedFramework.stats?.total_clauses || requirements.length}/><Metric label="Compliant" value={selectedFramework.stats?.compliant_count || 0}/><Metric label="Open gaps" value={selectedFramework.stats?.open_gaps || 0}/><Metric label="Evidence" value={requirements.reduce((total, requirement) => total + (requirement.evidence_count || 0), 0)}/></div>
        {selectedFramework.source_type === 'imported' && !selectedFramework.is_verified && <button onClick={() => onVerify(selectedFramework)} className="mb-4 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white flex gap-2 items-center"><ShieldCheck className="w-4 h-4"/>Verify & Add to Organisation Library</button>}
        <div className="space-y-2">{sections.map(([reference, sectionRequirements]) => { const expanded = expandedSections[reference] !== false; return <div key={reference} className="border border-grc-700 rounded-lg overflow-hidden"><button onClick={() => setExpandedSections(value => ({ ...value, [reference]: !expanded }))} className="w-full flex gap-2 items-center text-left p-3 bg-grc-800/50"><ChevronDown className={`w-4 h-4 text-brand-300 ${expanded ? '' : '-rotate-90'}`}/><span className="font-mono text-xs font-bold text-brand-300">{reference}</span><span className="text-xs font-semibold text-white">{sectionRequirements[0].section_title || sectionRequirements[0].title}</span><span className="ml-auto text-xs text-grc-400">{sectionRequirements.length}</span></button>{expanded && <div>{sectionRequirements.map(requirement => <button key={requirement.id} onClick={() => onSelectRequirement(requirement)} className="w-full flex gap-3 items-center p-3 text-left border-t border-grc-800 hover:bg-grc-800/60"><span className="font-mono text-xs text-brand-300 min-w-20">{requirement.clause_number}</span><span className="text-xs text-grc-200 flex-1">{requirement.title}</span><StatusBadge status={requirement.assessment?.compliance_status || 'not_assessed'} size="sm"/></button>)}</div>}</div> })}</div>
      </>}</section>
  </div>;
};
const Metric: React.FC<{ label: string; value: number }> = ({ label, value }) => <div className="border border-grc-700 bg-grc-800/50 rounded-lg p-3"><span className="block text-[10px] uppercase font-bold text-grc-400">{label}</span><span className="text-lg font-bold text-white font-mono">{value}</span></div>;
