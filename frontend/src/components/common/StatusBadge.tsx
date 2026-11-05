import React from 'react';

interface StatusBadgeProps {
  status: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status, size = 'sm', className = '' }) => {
  if (!status) return null;

  const normalized = status.toLowerCase().replace(/[\s-]/g, '_');

  const sizeClasses = {
    sm: 'text-[11px] px-2.5 py-0.5',
    md: 'text-xs px-3 py-1',
    lg: 'text-sm px-3.5 py-1.5'
  };

  let colorClasses = 'bg-slate-500/20 text-slate-300 border-slate-500/30';

  switch (normalized) {
    // Compliance Statuses
    case 'compliant':
      colorClasses = 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30';
      break;
    case 'partially_compliant':
      colorClasses = 'bg-amber-500/20 text-amber-300 border-amber-500/30';
      break;
    case 'non_compliant':
      colorClasses = 'bg-rose-500/20 text-rose-300 border-rose-500/30';
      break;
    case 'not_applicable':
      colorClasses = 'bg-slate-500/20 text-slate-400 border-slate-500/30';
      break;
    case 'not_assessed':
      colorClasses = 'bg-indigo-500/10 text-indigo-300 border-indigo-500/20';
      break;

    // Document Statuses
    case 'active':
    case 'accepted':
    case 'implemented':
    case 'effective':
    case 'resolved':
    case 'current':
      colorClasses = 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30';
      break;
    case 'due_soon':
      colorClasses = 'bg-amber-500/20 text-amber-300 border-amber-500/30 animate-pulse';
      break;
    case 'overdue':
      colorClasses = 'bg-rose-500/20 text-rose-300 border-rose-500/30 font-semibold';
      break;
    case 'archived':
      colorClasses = 'bg-slate-600/20 text-slate-400 border-slate-600/30';
      break;

    // Risk Ratings
    case 'low':
      colorClasses = 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30';
      break;
    case 'medium':
      colorClasses = 'bg-amber-500/20 text-amber-300 border-amber-500/30';
      break;
    case 'high':
      colorClasses = 'bg-orange-500/20 text-orange-300 border-orange-500/30';
      break;
    case 'critical':
      colorClasses = 'bg-rose-500/20 text-rose-300 border-rose-500/30 font-semibold';
      break;
    case 'na':
      colorClasses = 'bg-slate-500/20 text-slate-300 border-slate-500/30';
      break;

    // Workflow Statuses
    case 'planned':
    case 'upcoming':
    case 'identified':
      colorClasses = 'bg-sky-500/20 text-sky-300 border-sky-500/30';
      break;
    case 'in_progress':
    case 'in_remediation':
    case 'remediation_in_progress':
    case 'treating':
    case 'in_assessment':
      colorClasses = 'bg-amber-500/20 text-amber-300 border-amber-500/30';
      break;
    case 'pending':
    case 'pending_approval':
    case 'pending_review':
    case 'awaiting_review':
    case 'awaiting_approval':
    case 'expiring':
      colorClasses = 'bg-amber-500/20 text-amber-300 border-amber-500/30';
      break;
    case 'under_review':
    case 'pending_verification':
      colorClasses = 'bg-amber-500/20 text-amber-300 border-amber-500/30';
      break;
    case 'completed':
    case 'closed':
    case 'approved':
    case 'remediated':
      colorClasses = 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30';
      break;
    case 'delayed':
    case 'revoked':
    case 'rejected':
      colorClasses = 'bg-rose-500/20 text-rose-300 border-rose-500/30';
      break;
    case 'draft':
    case 'not_started':
    case 'inactive':
    case 'cancelled':
    case 'unknown':
    case 'not_linked':
      colorClasses = 'bg-purple-500/20 text-purple-300 border-purple-500/30';
      break;
    default:
      colorClasses = 'bg-slate-500/20 text-slate-300 border-slate-500/30';
  }

  const formatLabel = (txt: string) => {
    return txt.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  };

  return (
    <span className={`status-badge status-${normalized} inline-flex items-center rounded-full border font-medium tracking-wide capitalize ${sizeClasses[size]} ${colorClasses} ${className}`}>
      {formatLabel(status)}
    </span>
  );
};
