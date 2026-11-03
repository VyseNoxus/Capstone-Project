import React, { useState, useEffect } from 'react';
import { 
  Bell, 
  Sun, 
  Moon, 
  ShieldCheck, 
  AlertCircle, 
  Clock, 
  X, 
  ExternalLink,
  CheckCircle2,
  Database
} from 'lucide-react';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { api } from '../../services/api';

interface HeaderProps {
  title: string;
  subtitle?: string;
  onNavigate?: (tab: string) => void;
}

export const Header: React.FC<HeaderProps> = ({ title, subtitle, onNavigate }) => {
  const { theme, toggleTheme } = useTheme();
  const { user } = useAuth();
  
  const [notifications, setNotifications] = useState<any[]>([]);
  const [summary, setSummary] = useState<any>({ total: 0, critical: 0, warning: 0, overdue_items: 0, due_soon_items: 0 });
  const [showNotifPopover, setShowNotifPopover] = useState<boolean>(false);
  const [dbHealthy, setDbHealthy] = useState<boolean>(true);

  useEffect(() => {
    const fetchNotifications = async () => {
      try {
        const data = await api.getNotifications();
        setNotifications(data.notifications || []);
        setSummary(data.summary || {});
        setDbHealthy(true);
      } catch (err) {
        console.error('Failed to load notifications:', err);
        setDbHealthy(false);
      }
    };

    fetchNotifications();
    const interval = setInterval(fetchNotifications, 30000); // 30s auto-refresh
    return () => clearInterval(interval);
  }, []);

  return (
    <header className="h-20 border-b theme-border theme-header backdrop-blur-md px-8 flex items-center justify-between sticky top-0 z-20">
      {/* Title & Context */}
      <div>
        <div className="flex items-center gap-2 text-xs font-mono theme-text-muted">
          <span className="flex items-center gap-1">
            <span className={`w-2 h-2 rounded-full ${dbHealthy ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'}`} />
            PostgreSQL Active
          </span>
          <span>/</span>
          <span className="text-brand-400 capitalize">{title}</span>
        </div>
        <h2 className="text-xl font-bold theme-text-primary tracking-tight">{title}</h2>
        {subtitle && <p className="text-xs theme-text-secondary mt-0.5">{subtitle}</p>}
      </div>

      {/* Action Controls */}
      <div className="flex items-center gap-3">
        {/* Notifications Button & Popover */}
        <div className="relative">
          <button
            onClick={() => setShowNotifPopover(!showNotifPopover)}
            className={`relative p-2.5 rounded-xl border transition-all ${
              showNotifPopover 
                ? 'bg-brand-600 text-white border-brand-500 shadow-md shadow-brand-500/20' 
                : 'theme-bg-card theme-border theme-text-secondary hover:theme-text-primary hover:theme-bg-hover'
            }`}
            title="Notifications & Due Date Alerts"
          >
            <Bell className="w-5 h-5" />
            {summary.critical > 0 ? (
              <span className="notification-count absolute -top-1 -right-1 bg-rose-500 text-white text-[10px] font-bold w-5 h-5 rounded-full flex items-center justify-center border-2 border-grc-900">
                {summary.critical}
              </span>
            ) : summary.total > 0 ? (
              <span className="notification-count absolute -top-1 -right-1 bg-amber-500 text-white text-[10px] font-bold w-5 h-5 rounded-full flex items-center justify-center border-2 border-grc-900">
                {summary.total}
              </span>
            ) : null}
          </button>

          {/* Notifications Drawer / Popover */}
          {showNotifPopover && (
            <div className="absolute right-0 mt-3 w-96 max-h-[520px] rounded-2xl theme-bg-card border theme-border shadow-2xl overflow-hidden flex flex-col z-50 animate-in fade-in slide-in-from-top-2 duration-150">
              <div className="p-4 border-b theme-border flex items-center justify-between theme-bg-secondary">
                <div className="flex items-center gap-2">
                  <Bell className="w-4 h-4 text-brand-400" />
                  <h3 className="font-semibold text-sm text-white">Live Action Alerts</h3>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/30">
                    {summary.overdue_items} Overdue
                  </span>
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
                    {summary.due_soon_items} Due Soon
                  </span>
                  <button
                    onClick={() => setShowNotifPopover(false)}
                    className="text-grc-400 hover:text-white p-1 rounded-md"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="p-3 overflow-y-auto space-y-2.5 flex-1 divide-y divide-grc-800">
                {notifications.length === 0 ? (
                  <div className="py-8 text-center text-grc-400 text-sm">
                    <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto mb-2 opacity-80" />
                    All governance deadlines & reviews are in good standing.
                  </div>
                ) : (
                  notifications.map((notif) => (
                    <div
                      key={notif.id}
                      className={`p-3 rounded-xl border transition-all ${
                        notif.severity === 'critical'
                          ? 'bg-rose-950/30 border-rose-800/60 text-rose-200'
                          : 'bg-amber-950/20 border-amber-800/40 text-amber-200'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5 font-semibold text-xs text-white">
                          <AlertCircle className={`w-3.5 h-3.5 ${notif.severity === 'critical' ? 'text-rose-400' : 'text-amber-400'}`} />
                          <span>{notif.title}</span>
                        </div>
                        <span className="text-[10px] font-mono opacity-70 uppercase tracking-wider">{notif.module}</span>
                      </div>
                      <p className="text-xs text-grc-300 mt-1 leading-relaxed">{notif.message}</p>
                      <div className="mt-2 flex items-center justify-between text-[11px] text-grc-400">
                        <span className="flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          Target: {notif.date ? new Date(notif.date).toLocaleDateString() : 'Immediate'}
                        </span>
                        {onNavigate && (
                          <button
                            onClick={() => {
                              setShowNotifPopover(false);
                              onNavigate(notif.module);
                            }}
                            className="text-brand-400 hover:text-brand-300 font-medium flex items-center gap-1"
                          >
                            View Record <ExternalLink className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Dark/Light Mode Toggle */}
        <button
          onClick={toggleTheme}
          className="p-2.5 rounded-xl theme-bg-card border theme-border theme-text-secondary hover:theme-text-primary hover:theme-bg-hover transition-colors"
          title={`Switch to ${theme === 'dark' ? 'Light' : 'Dark'} Mode`}
        >
          {theme === 'dark' ? <Sun className="w-5 h-5 text-amber-400" /> : <Moon className="w-5 h-5 text-indigo-400" />}
        </button>
      </div>
    </header>
  );
};
