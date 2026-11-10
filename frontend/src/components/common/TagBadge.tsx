import React from 'react';

interface TagBadgeProps {
  value: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export const TagBadge: React.FC<TagBadgeProps> = ({ value, size = 'sm', className = '' }) => {
  if (!value) return null;
  const sizeClasses = { sm: 'text-[11px] px-2.5 py-0.5', md: 'text-xs px-3 py-1', lg: 'text-sm px-3.5 py-1.5' };
  return <span className={`semantic-badge badge-neutral inline-flex items-center rounded-full border font-semibold ${sizeClasses[size]} ${className}`}>{value.replace(/_/g, ' ').replace(/\b\w/g, character => character.toUpperCase())}</span>;
};