import React from 'react';

interface StatusBadgeProps {
  status: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const variants: Record<string, 'success' | 'warning' | 'danger'> = {};
const groups: Array<['success' | 'warning' | 'danger', string[]]> = [
  ['success', ['approved', 'active', 'accepted', 'completed', 'implemented', 'effective', 'resolved', 'current', 'up_to_date', 'submitted', 'compliant', 'low', 'closed', 'remediated']],
  ['warning', ['pending', 'awaiting', 'pending_review', 'pending_approval', 'pending_verification', 'awaiting_review', 'awaiting_approval', 'under_review', 'due_soon', 'due_for_review', 'expiring', 'medium', 'medium_high', 'partially_compliant', 'partially_implemented', 'in_progress', 'in_remediation', 'remediation_in_progress', 'treating', 'in_assessment', 'delayed']],
  ['danger', ['overdue', 'rejected', 'revoked', 'expired', 'ineffective', 'non_compliant', 'not_implemented', 'high', 'critical']],
];
groups.forEach(([variant, statuses]) => statuses.forEach(status => { variants[status] = variant; }));

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status, size = 'sm', className = '' }) => {
  if (!status) return null;

  const normalized = status.toLowerCase().replace(/[\s-]/g, '_');

  const sizeClasses = {
    sm: 'text-[11px] px-2.5 py-0.5',
    md: 'text-xs px-3 py-1',
    lg: 'text-sm px-3.5 py-1.5'
  };

  const formatLabel = (txt: string) => {
    return normalized === 'na' || normalized === 'n/a' ? 'N/A' : txt.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  };

  return (
    <span className={`semantic-badge badge-${variants[normalized] || 'neutral'} inline-flex items-center whitespace-nowrap rounded-full border font-semibold ${sizeClasses[size]} ${className}`}>
      {formatLabel(status)}
    </span>
  );
};
