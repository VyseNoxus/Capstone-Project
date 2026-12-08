import React from 'react';
import { ATTRIBUTE_LABELS, humanizeTag } from './clauseDisplay';

interface ClauseContentProps {
  requirement: {
    requirement_type?: string;
    requirement_statement?: string | null;
    description?: string;
    objective?: string | null;
    purpose?: string | null;
    attributes?: Record<string, string[]> | null;
  };
}

const Block: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <section className="space-y-1.5">
    <h5 className="text-[11px] font-bold uppercase tracking-wide text-grc-400">{label}</h5>
    {children}
  </section>
);

const Prose: React.FC<{ text: string }> = ({ text }) => (
  <div className="rounded-lg bg-grc-900/70 border border-grc-800 p-3 text-xs text-grc-200 leading-relaxed whitespace-pre-line">{text}</div>
);

/**
 * Structured clause content. Each part is stored and shown separately: the requirement statement,
 * the objective, the purpose and the control attributes. Guidance has its own tab.
 */
export const ClauseContent: React.FC<ClauseContentProps> = ({ requirement }) => {
  const isHeading = requirement.requirement_type === 'heading';
  // Older records (custom or uploaded frameworks) only have `description`; show it as the statement.
  const statement = requirement.requirement_statement ?? (isHeading ? null : requirement.description) ?? null;
  const attributes = Object.entries(requirement.attributes || {}).filter(([, values]) => values.length > 0);

  return (
    <div className="space-y-4">
      {statement && (
        <Block label={requirement.requirement_type === 'informational' ? 'Provision text' : requirement.requirement_type === 'reference' ? 'Reference text' : 'Requirement statement'}>
          <Prose text={statement} />
        </Block>
      )}
      {requirement.objective && requirement.objective !== statement && (
        <Block label="Control objective"><Prose text={requirement.objective} /></Block>
      )}
      {requirement.purpose && (
        <Block label={isHeading ? 'Section overview' : 'Purpose'}><Prose text={requirement.purpose} /></Block>
      )}
      {attributes.length > 0 && (
        <Block label="Control attributes">
          <dl className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-2.5 rounded-lg bg-grc-900/70 border border-grc-800 p-3">
            {attributes.map(([key, values]) => (
              <div key={key}>
                <dt className="text-[11px] text-grc-400">{ATTRIBUTE_LABELS[key] || humanizeTag(key)}</dt>
                <dd className="mt-1 flex flex-wrap gap-1.5">
                  {values.map(value => (
                    <span key={value} className="px-2 py-0.5 rounded-md bg-grc-800 border border-grc-700 text-[11px] text-grc-200">{humanizeTag(value)}</span>
                  ))}
                </dd>
              </div>
            ))}
          </dl>
        </Block>
      )}
    </div>
  );
};
