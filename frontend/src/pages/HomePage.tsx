import React, { useState, useEffect, useMemo } from 'react';
import {
  Calendar as CalendarIcon,
  Bell,
  History,
  ClipboardCheck,
  AlertCircle,
  Clock,
  ExternalLink,
  Search,
  Eye,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  CalendarDays,
  User
} from 'lucide-react';
import { MetricCard } from '../components/common/MetricCard';
import { GrcCalendar } from '../components/calendar/GrcCalendar';
import { DataTable, Column } from '../components/common/DataTable';
import { StatusBadge } from '../components/common/StatusBadge';
import { TagBadge } from '../components/common/TagBadge';
import { Modal } from '../components/common/Modal';
import { DiffViewer } from '../components/common/DiffViewer';
import { api } from '../services/api';
import { CalendarEvent, AuditTrailLog } from '../types';
import { toLocalDateKey, apiDateKey } from '../utils/dateKey';

type TimingFilter = 'all' | 'overdue' | 'due_soon' | 'open';

const CLOSED_STATUSES = ['closed', 'completed', 'archived'];
const isOpenEvent = (event: CalendarEvent) => !CLOSED_STATUSES.includes((event.status || '').toLowerCase());

/** Whole days from today (local) to the event's due date; negative when past due. */
const daysUntil = (event: CalendarEvent) => {
  const [y, m, d] = apiDateKey(event.due_date || event.date).split('-').map(Number);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((new Date(y, m - 1, d).getTime() - today.getTime()) / 86400000);
};

const TIMING_LABELS: Record<Exclude<TimingFilter, 'all'>, string> = {
  overdue: 'Overdue',
  due_soon: 'Due in 90 days',
  open: 'Open actions',
};

interface HomePageProps {
  onNavigateTab: (tab: string) => void;
}

export const HomePage: React.FC<HomePageProps> = ({ onNavigateTab }) => {
  const [activeSection, setActiveSection] = useState<'overview' | 'calendar_full' | 'notifications' | 'audit_trail'>('overview');
  const [calendarEvents, setCalendarEvents] = useState<CalendarEvent[]>([]);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [notificationSummary, setNotificationSummary] = useState<any>({ total: 0, critical: 0, warning: 0, overdue_items: 0, due_soon_items: 0 });
  const [auditLogs, setAuditLogs] = useState<AuditTrailLog[]>([]);
  const [selectedAuditLog, setSelectedAuditLog] = useState<AuditTrailLog | null>(null);
  const [isFullCalendarModalOpen, setIsFullCalendarModalOpen] = useState(false);

  // Filters for Upcoming Activities
  const [activitySearch, setActivitySearch] = useState('');
  const [selectedModuleFilter, setSelectedModuleFilter] = useState<string>('all');
  const [selectedDateFilter, setSelectedDateFilter] = useState<string | null>(null);
  const [selectedTimingFilter, setSelectedTimingFilter] = useState<TimingFilter>('all');

  // Summary cards filter the Upcoming Activities list; clicking the active card again clears it.
  const applyTimingFilter = (timing: TimingFilter) => {
    setActiveSection('overview');
    setSelectedModuleFilter('all');
    setSelectedDateFilter(null);
    setActivitySearch('');
    setSelectedTimingFilter(current => (current === timing ? 'all' : timing));
  };

  // Minimized Calendar state
  const [miniCalDate, setMiniCalDate] = useState<Date>(new Date());
  const [isLoading, setIsLoading] = useState(true);

  const loadHomeData = async () => {
    try {
      setIsLoading(true);
      const [calRes, notifRes, auditRes] = await Promise.all([
        api.getCalendarEvents(),
        api.getNotifications(),
        api.getAuditTrail({ limit: 100 })
      ]);

      setCalendarEvents(calRes.events || []);
      setNotifications(notifRes.notifications || []);
      setNotificationSummary(notifRes.summary || {});
      setAuditLogs(auditRes.logs || []);
    } catch (err) {
      console.error('Failed to load Home module data:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadHomeData();
  }, []);

  // Open Actions / Remediations Count
  const openActionsCount = useMemo(() => {
    return calendarEvents.filter(isOpenEvent).length;
  }, [calendarEvents]);

  // Chronological Upcoming Activities (sorted by nearest due date ascending)
  const upcomingActivities = useMemo(() => {
    const sorted = [...calendarEvents].sort((a, b) => {
      const dateA = new Date(a.due_date || a.date).getTime();
      const dateB = new Date(b.due_date || b.date).getTime();
      return dateA - dateB;
    });

    return sorted.filter(event => {
      if (selectedModuleFilter !== 'all' && event.module !== selectedModuleFilter) return false;
      if (selectedTimingFilter !== 'all') {
        if (!isOpenEvent(event)) return false;
        const days = daysUntil(event);
        if (selectedTimingFilter === 'overdue' && days >= 0) return false;
        if (selectedTimingFilter === 'due_soon' && (days < 0 || days > 90)) return false;
      }
      if (selectedDateFilter) {
        if (apiDateKey(event.due_date || event.date) !== selectedDateFilter) return false;
      }
      if (activitySearch.trim()) {
        const q = activitySearch.toLowerCase();
        const matchTitle = event.title.toLowerCase().includes(q);
        const matchDesc = (event.description || '').toLowerCase().includes(q);
        const matchOwner = (event.owner || '').toLowerCase().includes(q);
        const matchModule = event.module.toLowerCase().includes(q);
        if (!matchTitle && !matchDesc && !matchOwner && !matchModule) return false;
      }
      return true;
    });
  }, [calendarEvents, selectedModuleFilter, selectedTimingFilter, selectedDateFilter, activitySearch]);

  // Module color coding for mini calendar dots
  const MODULE_COLORS: Record<string, string> = {
    governance: '#3b82f6',  // blue
    risk:       '#f59e0b',  // amber
    compliance: '#10b981',  // emerald
    documents:  '#a855f7',  // purple
  };

  // Dates with events map for mini calendar dots (per-module)
  const datesWithEvents = useMemo(() => {
    const map: Record<string, { count: number; hasCritical: boolean; modules: string[]; titles: string[] }> = {};
    calendarEvents.forEach(e => {
      const d = apiDateKey(e.due_date || e.date);
      if (!d) return;
      if (!map[d]) {
        map[d] = { count: 0, hasCritical: false, modules: [], titles: [] };
      }
      map[d].count += 1;
      if (e.severity === 'critical' || (e.status || '').toLowerCase() === 'overdue') {
        map[d].hasCritical = true;
      }
      const mod = (e.module || '').toLowerCase();
      if (mod && !map[d].modules.includes(mod)) {
        map[d].modules.push(mod);
      }
      if (e.title) {
        map[d].titles.push(e.title);
      }
    });
    return map;
  }, [calendarEvents]);

  // Minimized Calendar Month Navigation & Days Grid
  const miniCalYear = miniCalDate.getFullYear();
  const miniCalMonth = miniCalDate.getMonth();
  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  const miniCalendarDays = useMemo(() => {
    const firstDay = new Date(miniCalYear, miniCalMonth, 1).getDay();
    const daysInMonth = new Date(miniCalYear, miniCalMonth + 1, 0).getDate();
    const daysInPrevMonth = new Date(miniCalYear, miniCalMonth, 0).getDate();
    const todayStr = toLocalDateKey(new Date());

    const days: Array<{
      dateStr: string;
      dayNum: number;
      isCurrentMonth: boolean;
      isToday: boolean;
      hasEvents: boolean;
      hasCritical: boolean;
      modules: string[];
      titles: string[];
      count: number;
    }> = [];

    const makeDay = (d: Date, isCurrentMonth: boolean) => {
      const dateStr = toLocalDateKey(d);
      const ev = datesWithEvents[dateStr];
      return {
        dateStr,
        dayNum: d.getDate(),
        isCurrentMonth,
        isToday: dateStr === todayStr,
        hasEvents: !!ev,
        hasCritical: !!ev?.hasCritical,
        modules: ev?.modules || [],
        titles: ev?.titles || [],
        count: ev?.count || 0
      };
    };

    // Prev month padding
    for (let i = firstDay - 1; i >= 0; i--) {
      days.push(makeDay(new Date(miniCalYear, miniCalMonth - 1, daysInPrevMonth - i), false));
    }
    // Current month days
    for (let i = 1; i <= daysInMonth; i++) {
      days.push(makeDay(new Date(miniCalYear, miniCalMonth, i), true));
    }
    // Next month padding to reach 35 or 42 cells
    const remaining = (7 - (days.length % 7)) % 7;
    for (let i = 1; i <= remaining; i++) {
      days.push(makeDay(new Date(miniCalYear, miniCalMonth + 1, i), false));
    }

    return days;
  }, [miniCalYear, miniCalMonth, datesWithEvents]);

  const auditLogColumns: Column<AuditTrailLog>[] = [
    {
      header: 'Timestamp',
      accessor: (row) => new Date(row.created_at).toLocaleString(),
      sortValue: (row) => row.created_at,
      sortable: true,
      className: 'font-mono text-xs text-grc-400'
    },
    {
      header: 'User',
      accessor: (row) => (
        <div>
          <div className="font-semibold text-white">{row.user_name}</div>
          <div className="text-[11px] text-grc-400 font-mono uppercase">{row.user_role}</div>
        </div>
      ),
      sortable: true
    },
    {
      header: 'Action',
      accessor: (row) => (
        <span className="px-2 py-0.5 rounded-md bg-grc-800 border border-grc-700 text-xs font-mono font-semibold text-brand-300">
          {row.action}
        </span>
      ),
      sortable: true
    },
    {
      header: 'Module',
      accessor: (row) => <TagBadge value={row.module} size="sm" />,
      sortable: true
    },
    {
      header: 'Affected Record',
      accessor: (row) => (
        <div className="max-w-xs truncate font-medium text-white" title={row.record_name || row.record_id}>
          {row.record_name || row.record_id || '-'}
        </div>
      )
    },
    {
      header: 'Inspection',
      accessor: (row) => (
        <button
          onClick={(e) => {
            e.stopPropagation();
            setSelectedAuditLog(row);
          }}
          className="px-2.5 py-1 rounded-lg bg-grc-800 hover:bg-brand-600/30 text-brand-400 text-xs font-semibold flex items-center gap-1 transition-colors border border-grc-700 hover:border-brand-500/50"
        >
          <Eye className="w-3.5 h-3.5" /> View Diff
        </button>
      )
    }
  ];

  const getDaysDiffText = (dateString: string) => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const target = new Date(dateString);
    target.setHours(0, 0, 0, 0);
    const diffTime = target.getTime() - today.getTime();
    const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));

    if (diffDays < 0) {
      return { text: `${Math.abs(diffDays)}d overdue`, isOverdue: true };
    } else if (diffDays === 0) {
      return { text: 'Due today', isDueSoon: true };
    } else if (diffDays === 1) {
      return { text: 'Due tomorrow', isDueSoon: true };
    } else if (diffDays <= 7) {
      return { text: `Due in ${diffDays}d`, isDueSoon: true };
    } else {
      return { text: `In ${diffDays}d`, isNormal: true };
    }
  };

  return (
    <div className="p-8 space-y-8 max-w-[1600px] mx-auto animate-in fade-in duration-200">
      {/* 1. TOP 4 SUMMARY CARDS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          title="Critical Overdue"
          value={notificationSummary.overdue_items || 0}
          subtitle="Requires immediate remediation"
          icon={AlertCircle}
          variant="danger"
          active={selectedTimingFilter === 'overdue'}
          onClick={() => applyTimingFilter('overdue')}
        />
        <MetricCard
          title="Due Soon (90d)"
          value={notificationSummary.due_soon_items || 0}
          subtitle="Forecasted upcoming window"
          icon={Clock}
          variant="warning"
          active={selectedTimingFilter === 'due_soon'}
          onClick={() => applyTimingFilter('due_soon')}
        />
        <MetricCard
          title="Open Actions & Remediations"
          value={openActionsCount}
          subtitle="Active findings & treatment tasks"
          icon={ClipboardCheck}
          variant="brand"
          active={selectedTimingFilter === 'open'}
          onClick={() => applyTimingFilter('open')}
        />
        <MetricCard
          title="Notifications & Alerts"
          value={notifications.length}
          subtitle="Automated GRC reminders"
          icon={Bell}
          variant="purple"
          onClick={() => setActiveSection('notifications')}
        />
      </div>

      {/* 2. NAVIGATION TABS */}
      <div className="flex items-center gap-2 border-b border-grc-700/80 pb-3">
        <button
          onClick={() => setActiveSection('overview')}
          className={`px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 transition-all ${
            activeSection === 'overview'
              ? 'bg-brand-600 text-white shadow-md shadow-brand-600/25'
              : 'text-grc-400 hover:text-white hover:bg-grc-800'
          }`}
        >
          <CalendarDays className="w-4 h-4" /> Overview & Activities
        </button>
        <button
          onClick={() => setActiveSection('calendar_full')}
          className={`px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 transition-all ${
            activeSection === 'calendar_full'
              ? 'bg-brand-600 text-white shadow-md shadow-brand-600/25'
              : 'text-grc-400 hover:text-white hover:bg-grc-800'
          }`}
        >
          <CalendarIcon className="w-4 h-4" /> Shared GRC Calendar
        </button>
        <button
          onClick={() => setActiveSection('notifications')}
          className={`px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 transition-all ${
            activeSection === 'notifications'
              ? 'bg-brand-600 text-white shadow-md shadow-brand-600/25'
              : 'text-grc-400 hover:text-white hover:bg-grc-800'
          }`}
        >
          <Bell className="w-4 h-4" /> Notifications ({notifications.length})
        </button>
        <button
          onClick={() => setActiveSection('audit_trail')}
          className={`px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 transition-all ${
            activeSection === 'audit_trail'
              ? 'bg-brand-600 text-white shadow-md shadow-brand-600/25'
              : 'text-grc-400 hover:text-white hover:bg-grc-800'
          }`}
        >
          <History className="w-4 h-4" /> Application Audit Trail
        </button>
      </div>

      {/* SECTION 1: OVERVIEW & ACTIVITIES (Split 2-Pane: Left Upcoming Activities, Right Minimized Calendar) */}
      {activeSection === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT PANE: Upcoming GRC Activities (8 cols) */}
          <div className="lg:col-span-8 space-y-4">
            <div className="p-5 rounded-2xl bg-grc-900/70 border border-grc-700/80 space-y-4 backdrop-blur-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-white flex items-center gap-2">
                    <CalendarDays className="w-4 h-4 text-brand-400" /> Upcoming GRC Activities
                  </h3>
                  <p className="text-xs text-grc-400">
                    Chronologically prioritized schedule ordered by nearest due date
                  </p>
                </div>

                {/* Filter and clear date filter */}
                <div className="flex items-center gap-2">
                  {selectedTimingFilter !== 'all' && (
                    <button
                      onClick={() => setSelectedTimingFilter('all')}
                      className="px-2.5 py-1 rounded-lg bg-brand-500/20 text-brand-300 border border-brand-500/30 text-xs font-semibold hover:bg-brand-500/30 transition-colors"
                    >
                      {TIMING_LABELS[selectedTimingFilter]} ✕
                    </button>
                  )}
                  {selectedDateFilter && (
                    <button
                      onClick={() => setSelectedDateFilter(null)}
                      className="px-2.5 py-1 rounded-lg bg-amber-500/20 text-amber-300 border border-amber-500/30 text-xs font-semibold hover:bg-amber-500/30 transition-colors"
                    >
                      Filtered by Date: {selectedDateFilter} ✕
                    </button>
                  )}
                  <span className="text-xs font-mono text-grc-400">
                    {upcomingActivities.length} items
                  </span>
                </div>
              </div>

              {/* Search & Module Filters */}
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-grc-400" />
                  <input
                    type="text"
                    value={activitySearch}
                    onChange={(e) => setActivitySearch(e.target.value)}
                    placeholder="Search by activity name, owner, or module..."
                    className="w-full pl-8 pr-3 py-1.5 bg-grc-800 border border-grc-700 rounded-xl text-xs text-white placeholder-grc-400 focus:outline-none focus:border-brand-500"
                  />
                </div>

                <div className="flex items-center gap-1 overflow-x-auto pb-1 sm:pb-0">
                  {['all', 'governance', 'risk', 'compliance', 'documents'].map((mod) => (
                    <button
                      key={mod}
                      onClick={() => setSelectedModuleFilter(mod)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold capitalize whitespace-nowrap transition-all ${
                        selectedModuleFilter === mod
                          ? 'bg-brand-600 text-white shadow-sm'
                          : 'bg-grc-800 text-grc-300 hover:text-white hover:bg-grc-700'
                      }`}
                    >
                      {mod}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Activities List */}
            <div className="space-y-3">
              {isLoading ? (
                <div className="p-12 text-center text-grc-400 text-xs border border-dashed border-grc-700 rounded-2xl">
                  Loading GRC activities...
                </div>
              ) : upcomingActivities.length === 0 ? (
                <div className="p-12 text-center text-grc-400 text-xs border border-dashed border-grc-700 rounded-2xl">
                  No upcoming activities match your current filter.
                </div>
              ) : (
                upcomingActivities.map((event) => {
                  const dueDateStr = event.due_date || event.date;
                  const diff = getDaysDiffText(dueDateStr);

                  return (
                    <div
                      key={event.id}
                      onClick={() => {
                        if (event.module) onNavigateTab(event.module);
                      }}
                      className="p-4 rounded-2xl bg-grc-900/60 hover:bg-grc-800/80 border border-grc-700/80 hover:border-grc-600 transition-all cursor-pointer group space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-2.5 flex-wrap">
                          <TagBadge value={event.module} size="sm" />
                          <span className="text-xs px-2 py-0.5 rounded-md bg-grc-800 border border-grc-700 font-mono text-grc-300 uppercase">
                            {event.category || 'Milestone'}
                          </span>
                          <h4 className="font-bold text-sm text-white group-hover:text-brand-300 transition-colors">
                            {event.title}
                          </h4>
                        </div>

                        <div className="flex items-center gap-2">
                          {event.status && <StatusBadge status={event.status} size="sm" />}
                          <span className="text-grc-500 group-hover:text-brand-400 transition-colors">
                            <ExternalLink className="w-3.5 h-3.5" />
                          </span>
                        </div>
                      </div>

                      {event.description && (
                        <p className="text-xs text-grc-300 line-clamp-2 leading-relaxed">
                          {event.description}
                        </p>
                      )}

                      <div className="pt-2 border-t border-grc-800/80 flex flex-wrap items-center justify-between text-xs text-grc-400 gap-2">
                        <div className="flex items-center gap-2">
                          <User className="w-3.5 h-3.5 text-grc-500" />
                          <span>Owner: <strong className="text-white font-medium">{event.owner || 'GRC Team'}</strong></span>
                        </div>

                        <div className="flex items-center gap-3 font-mono">
                          <span className="flex items-center gap-1.5">
                            <Clock className="w-3.5 h-3.5 text-amber-400" />
                            Due: {new Date(dueDateStr).toLocaleDateString()}
                          </span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            diff.isOverdue 
                              ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30' 
                              : diff.isDueSoon 
                                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30' 
                                : 'bg-grc-800 text-grc-400'
                          }`}>
                            {diff.text}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* RIGHT PANE: Minimized GRC Calendar (4 cols) */}
          <div className="lg:col-span-4 space-y-4">
            <div className="p-5 rounded-2xl bg-grc-900/80 border border-grc-700/80 backdrop-blur-sm space-y-4">
              {/* Mini Calendar Header */}
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="font-bold text-sm text-white">Calendar Navigator</h4>
                  <span className="text-xs text-grc-400">
                    {monthNames[miniCalMonth]} {miniCalYear}
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => setMiniCalDate(new Date(miniCalYear, miniCalMonth - 1, 1))}
                    className="p-1.5 rounded-lg bg-grc-800 hover:bg-grc-700 text-grc-300 hover:text-white transition-colors"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => setMiniCalDate(new Date())}
                    className="px-2 py-1 rounded-lg bg-grc-800 hover:bg-grc-700 text-[11px] font-semibold text-grc-300 hover:text-white transition-colors"
                  >
                    Today
                  </button>
                  <button
                    onClick={() => setMiniCalDate(new Date(miniCalYear, miniCalMonth + 1, 1))}
                    className="p-1.5 rounded-lg bg-grc-800 hover:bg-grc-700 text-grc-300 hover:text-white transition-colors"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Day of Week Headers */}
              <div className="grid grid-cols-7 gap-1 text-center font-mono text-[11px] text-grc-400 font-semibold">
                <span>Su</span><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span>
              </div>

              {/* Calendar Days Grid */}
              <div className="grid grid-cols-7 gap-1 text-xs">
                {miniCalendarDays.map((d, idx) => {
                  const isSelected = selectedDateFilter === d.dateStr;
                  const tooltip = d.titles.slice(0, 3).join('\n') + (d.count > 3 ? `\n+${d.count - 3} more` : '');

                  return (
                    <button
                      key={idx}
                      onClick={() => {
                        setSelectedDateFilter(prev => prev === d.dateStr ? null : d.dateStr);
                      }}
                      title={d.hasEvents ? tooltip : undefined}
                      className={`h-9 rounded-xl flex flex-col items-center justify-center relative transition-all group ${
                        isSelected
                          ? 'bg-brand-600 text-white font-bold shadow-md shadow-brand-600/30'
                          : d.isToday
                            ? 'bg-brand-500/20 text-brand-300 font-bold border border-brand-500/40'
                            : d.isCurrentMonth
                              ? 'theme-text-primary hover:theme-bg-hover'
                              : 'theme-text-muted hover:theme-bg-hover opacity-50'
                      }`}
                    >
                      <span>{d.dayNum}</span>
                      {/* Module-coded colored dots */}
                      {d.hasEvents && (
                        <span className="flex items-center gap-0.5 absolute bottom-0.5">
                          {d.hasCritical ? (
                            <span className="w-1.5 h-1.5 rounded-full bg-rose-400" style={{ boxShadow: isSelected ? 'none' : '0 0 4px #f87171' }} />
                          ) : (
                            d.modules.slice(0, 3).map((mod, mi) => (
                              <span
                                key={mi}
                                className="w-1.5 h-1.5 rounded-full"
                                style={{ backgroundColor: MODULE_COLORS[mod] || '#94a3b8' }}
                              />
                            ))
                          )}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Legend */}
              <div className="pt-2 border-t theme-border flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] theme-text-muted">
                {Object.entries(MODULE_COLORS).map(([mod, color]) => (
                  <div key={mod} className="flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: color }} />
                    <span className="capitalize">{mod}</span>
                  </div>
                ))}
                <div className="flex items-center gap-1 ml-auto">
                  <span className="w-2 h-2 rounded-full bg-rose-400" />
                  <span>Critical</span>
                </div>
              </div>

              {/* Active date filter clear button */}
              {selectedDateFilter && (
                <button
                  onClick={() => setSelectedDateFilter(null)}
                  className="w-full py-1.5 text-xs text-grc-400 hover:text-white border border-grc-700 rounded-lg transition-colors"
                >
                  ✕ Clear date filter: {selectedDateFilter}
                </button>
              )}

              {/* Expand to Full GRC Calendar Button */}
              <button
                onClick={() => setIsFullCalendarModalOpen(true)}
                className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-brand-600 to-indigo-600 hover:from-brand-500 hover:to-indigo-500 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-md shadow-brand-600/25 transition-all group"
              >
                <Maximize2 className="w-3.5 h-3.5 group-hover:scale-110 transition-transform" />
                <span>View Full GRC Calendar</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 2: FULL GRC CALENDAR VIEW */}
      {activeSection === 'calendar_full' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-lg font-bold text-white tracking-tight">Enterprise GRC Calendar</h3>
              <p className="text-xs text-grc-400">
                Aggregated timeline combining Audits, Governance Activities, Risk Remediations, Deviations, Compliance Gaps, and Document Reviews.
              </p>
            </div>
          </div>
          <GrcCalendar
            events={calendarEvents}
            onNavigateToRecord={(url) => {
              if (url.startsWith('/governance')) onNavigateTab('governance');
              else if (url.startsWith('/risk')) onNavigateTab('risk');
              else if (url.startsWith('/compliance')) onNavigateTab('compliance');
              else if (url.startsWith('/documents')) onNavigateTab('documents');
            }}
          />
        </div>
      )}

      {/* SECTION 3: NOTIFICATIONS PANEL */}
      {activeSection === 'notifications' && (
        <div className="space-y-4">
          <div>
            <h3 className="text-lg font-bold text-white tracking-tight">Active GRC Notifications & Alerts</h3>
            <p className="text-xs text-grc-400">
              Live alerts calculated deterministically from audit deadlines, risk treatments, compliance gap remediation dates, and document review schedules.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {notifications.map((notif) => (
              <div
                key={notif.id}
                className={`p-5 rounded-2xl border backdrop-blur-sm transition-all ${
                  notif.severity === 'critical'
                    ? 'bg-rose-950/30 border-rose-800/60'
                    : 'bg-amber-950/20 border-amber-800/50'
                }`}
              >
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-2">
                    <AlertCircle className={`w-4 h-4 ${notif.severity === 'critical' ? 'text-rose-400' : 'text-amber-400'}`} />
                    <span className="font-bold text-sm text-white">{notif.title}</span>
                  </div>
                  <span className={`text-[10px] px-2 py-0.5 rounded-full font-mono uppercase font-semibold ${
                    notif.severity === 'critical' ? 'bg-rose-500/20 text-rose-300' : 'bg-amber-500/20 text-amber-300'
                  }`}>
                    {notif.module}
                  </span>
                </div>

                <p className="text-xs text-grc-300 mt-2 leading-relaxed">{notif.message}</p>

                <div className="mt-4 pt-3 border-t border-grc-700/50 flex items-center justify-between text-xs">
                  <span className="text-grc-400 flex items-center gap-1 font-mono">
                    <Clock className="w-3.5 h-3.5" /> Target Date: {notif.date ? new Date(notif.date).toLocaleDateString() : 'Immediate'}
                  </span>
                  <button
                    onClick={() => onNavigateTab(notif.module)}
                    className="text-brand-400 hover:text-brand-300 font-semibold flex items-center gap-1 text-xs"
                  >
                    Open {notif.module.toUpperCase()} Record <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SECTION 4: AUDIT TRAIL */}
      {activeSection === 'audit_trail' && (
        <div className="space-y-4">
          <div>
            <h3 className="text-lg font-bold text-white tracking-tight">Application-wide Audit Trail & Historical Ledger</h3>
            <p className="text-xs text-grc-400">
              Complete, searchable, tamper-evident log capturing user mutations, previous states, and updated states across all modules.
            </p>
          </div>

          <DataTable
            columns={auditLogColumns}
            data={auditLogs}
            searchPlaceholder="Search audit trail by user, action, module, or record..."
            searchKeys={['user_name', 'action', 'module', 'record_name', 'record_id']}
            pageSize={15}
          />
        </div>
      )}

      {/* Full GRC Calendar Modal (Triggered by "View Full GRC Calendar") */}
      {isFullCalendarModalOpen && (
        <Modal
          isOpen={isFullCalendarModalOpen}
          onClose={() => setIsFullCalendarModalOpen(false)}
          title="Enterprise GRC Calendar"
          subtitle="Consolidated schedule of all compliance milestones, audit cycles, and risk reviews"
          maxWidth="6xl"
        >
          <div className="space-y-4">
            <GrcCalendar
              events={calendarEvents}
              onNavigateToRecord={(url) => {
                setIsFullCalendarModalOpen(false);
                if (url.startsWith('/governance')) onNavigateTab('governance');
                else if (url.startsWith('/risk')) onNavigateTab('risk');
                else if (url.startsWith('/compliance')) onNavigateTab('compliance');
                else if (url.startsWith('/documents')) onNavigateTab('documents');
              }}
            />
          </div>
        </Modal>
      )}

      {/* Audit Log Diff Modal */}
      {selectedAuditLog && (
        <Modal
          isOpen={!!selectedAuditLog}
          onClose={() => setSelectedAuditLog(null)}
          title={`Audit Log Entry: ${selectedAuditLog.action} (${selectedAuditLog.module.toUpperCase()})`}
          subtitle={`User: ${selectedAuditLog.user_name} • Recorded: ${new Date(selectedAuditLog.created_at).toLocaleString()}`}
          maxWidth="4xl"
          footer={
            <button
              onClick={() => setSelectedAuditLog(null)}
              className="px-4 py-2 rounded-xl bg-grc-800 hover:bg-grc-700 text-grc-200 text-xs font-semibold"
            >
              Close
            </button>
          }
        >
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-grc-800/60 border border-grc-700/60">
                <span className="text-grc-400 block mb-1">Action Type</span>
                <span className="font-mono font-bold text-brand-300">{selectedAuditLog.action}</span>
              </div>
              <div className="p-3 rounded-xl bg-grc-800/60 border border-grc-700/60">
                <span className="text-grc-400 block mb-1">Module</span>
                <span className="font-semibold text-white uppercase">{selectedAuditLog.module}</span>
              </div>
              <div className="p-3 rounded-xl bg-grc-800/60 border border-grc-700/60">
                <span className="text-grc-400 block mb-1">User & Role</span>
                <span className="font-semibold text-white">{selectedAuditLog.user_name} ({selectedAuditLog.user_role})</span>
              </div>
              <div className="p-3 rounded-xl bg-grc-800/60 border border-grc-700/60">
                <span className="text-grc-400 block mb-1">Affected Record</span>
                <span className="font-semibold text-white break-words">{selectedAuditLog.record_name || selectedAuditLog.record_id || '-'}</span>
              </div>
            </div>

            <div>
              <h4 className="text-xs font-bold text-grc-300 uppercase tracking-wider mb-2">
                State Mutation Comparison (Before vs After)
              </h4>
              <DiffViewer
                previousValue={selectedAuditLog.previous_value}
                newValue={selectedAuditLog.new_value}
              />
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
