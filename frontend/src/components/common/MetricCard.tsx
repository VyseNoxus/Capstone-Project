import React from 'react';
import { LucideIcon } from 'lucide-react';

interface MetricCardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  icon?: LucideIcon;
  variant?: 'brand' | 'success' | 'warning' | 'danger' | 'purple' | 'critical' | 'orange' | 'yellow' | 'default';
  trend?: {
    value: string;
    isPositive: boolean;
  };
  onClick?: () => void;
  active?: boolean;
}

export const MetricCard: React.FC<MetricCardProps> = ({
  title,
  value,
  subtitle,
  icon: Icon,
  variant = 'default',
  trend,
  onClick,
  active = false,
}) => {
  const variantStyles = {
    default: 'border-grc-700/80 bg-grc-900/60 hover:border-grc-600',
    brand: 'border-blue-500/30 bg-blue-950/20 hover:border-blue-500/50 text-blue-400',
    success: 'border-emerald-500/30 bg-emerald-950/20 hover:border-emerald-500/50 text-emerald-400',
    warning: 'border-amber-500/30 bg-amber-950/20 hover:border-amber-500/50 text-amber-400',
    danger: 'border-rose-500/30 bg-rose-950/20 hover:border-rose-500/50 text-rose-400',
    purple: 'border-purple-500/30 bg-purple-950/20 hover:border-purple-500/50 text-purple-400',
    critical: 'border-red-800/70 bg-red-950/40 hover:border-red-700 text-red-300',
    orange: 'border-orange-500/30 bg-orange-950/20 hover:border-orange-500/50 text-orange-400',
    yellow: 'border-yellow-400/30 bg-yellow-950/20 hover:border-yellow-400/50 text-yellow-300',
  };

  const iconBgStyles = {
    default: 'bg-grc-800 text-grc-300',
    brand: 'bg-blue-500/20 text-blue-400',
    success: 'bg-emerald-500/20 text-emerald-400',
    warning: 'bg-amber-500/20 text-amber-400',
    danger: 'bg-rose-500/20 text-rose-400',
    purple: 'bg-purple-500/20 text-purple-400',
    critical: 'bg-[#8b1a1a] text-red-50',
    orange: 'bg-orange-500/20 text-orange-400',
    yellow: 'bg-yellow-400/20 text-yellow-300',
  };

  return (
    <div
      onClick={onClick}
      onKeyDown={(event) => {
        if (onClick && (event.key === 'Enter' || event.key === ' ')) {
          event.preventDefault();
          onClick();
        }
      }}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      aria-pressed={onClick ? active : undefined}
      className={`metric-card metric-${variant} ${active ? 'metric-active' : ''} p-5 rounded-xl border backdrop-blur-sm transition-all duration-200 shadow-sm ${variantStyles[variant]} ${active ? 'ring-2 ring-brand-400 border-brand-400/80' : ''} ${onClick ? 'cursor-pointer hover:scale-[1.01]' : ''}`}
    >
      <div className="flex items-start justify-between">
        <div>
          <p className="text-xs font-semibold text-grc-400 uppercase tracking-wider">{title}</p>
          <h3 className="text-2xl font-bold text-white mt-1 tracking-tight">{value}</h3>
          {subtitle && <p className="text-xs text-grc-400 mt-1">{subtitle}</p>}
        </div>
        {Icon && (
          <div className={`metric-icon w-11 h-11 rounded-lg flex items-center justify-center ring-1 ring-white/10 ${iconBgStyles[variant]}`}>
            <Icon className="w-5 h-5" />
          </div>
        )}
      </div>

      {trend && (
        <div className="mt-3 pt-3 border-t border-grc-700/50 flex items-center gap-1.5 text-xs">
          <span className={trend.isPositive ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
            {trend.value}
          </span>
          <span className="text-grc-400">vs last cycle</span>
        </div>
      )}
    </div>
  );
};
