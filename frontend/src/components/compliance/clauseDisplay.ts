/** Shared labels for the structured clause fields (no rendering logic). */
export const REQUIREMENT_TYPE_LABELS: Record<string, string> = {
  clause: 'Clause',
  control: 'Control',
  obligation: 'Obligation',
  objective: 'Objective',
  heading: 'Heading',
  informational: 'Informational',
  reference: 'Reference',
  superseded: 'Superseded'
};

export const requirementTypeLabel = (type?: string | null): string =>
  REQUIREMENT_TYPE_LABELS[type || ''] || 'Requirement';

/** Why a record is not assessed on its own, shown in the detail view. */
export const NON_ASSESSABLE_EXPLANATION: Record<string, string> = {
  heading: 'This is a section heading. It is not assessed on its own; assess the provisions beneath it.',
  objective: 'This is a control objective. It is not assessed on its own; assess the controls that implement it.',
  informational: 'This provision describes the document itself (citation, interpretation, scope or legal effect). It is not assessed on its own.',
  reference: 'This is reference material. It supports interpretation but is not assessed on its own.',
  superseded: 'This record was retired when the framework dataset was corrected. It is kept for history and is not assessed.'
};

export const ATTRIBUTE_LABELS: Record<string, string> = {
  control_type: 'Control type',
  information_security_properties: 'Information security properties',
  cybersecurity_concepts: 'Cybersecurity concepts',
  operational_capabilities: 'Operational capabilities',
  security_domains: 'Security domains'
};

export const GUIDANCE_TYPE_LABELS: Record<string, string> = {
  purpose: 'Purpose',
  implementation_guidance: 'Implementation guidance',
  other_information: 'Other information',
  note: 'Notes'
};

export const GUIDANCE_TYPE_ORDER = ['purpose', 'implementation_guidance', 'other_information', 'note'];

/** "Governance_and_Ecosystem" -> "Governance and Ecosystem" */
export const humanizeTag = (tag: string): string => tag.replace(/_/g, ' ');
