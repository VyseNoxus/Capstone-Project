import React, { useState, useMemo } from 'react';
import { toLocalDateKey, apiDateKey } from '../../utils/dateKey';
import { CalendarEvent } from '../../types';
import { ChevronLeft, ChevronRight, Calendar as CalendarIcon, ExternalLink, Filter, ShieldCheck, AlertTriangle, ClipboardCheck, FileText } from 'lucide-react';
import { Modal } from '../common/Modal';

interface GrcCalendarProps {
  events: CalendarEvent[];
  onNavigateToRecord?: (url: string) => void;
}

export const GrcCalendar: React.FC<GrcCalendarProps> = ({ events, onNavigateToRecord }) => {
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedModule, setSelectedModule] = useState<string>('all');
  const [activeEvent, setActiveEvent] = useState<CalendarEvent | null>(null);

  // Month navigation
  const currentYear = currentDate.getFullYear();
  const currentMonth = currentDate.getMonth();

  const handlePrevMonth = () => {
    setCurrentDate(new Date(currentYear, currentMonth - 1, 1));
  };

  const handleNextMonth = () => {
    setCurrentDate(new Date(currentYear, currentMonth + 1, 1));
  };

  const handleToday = () => {
    setCurrentDate(new Date());
  };

  // Filtered Events
  const filteredEvents = useMemo(() => {
    if (selectedModule === 'all') return events;
    return events.filter(e => e.module === selectedModule);
  }, [events, selectedModule]);

  // Calendar Grid Math
  const calendarDays = useMemo(() => {
    const firstDayOfMonth = new Date(currentYear, currentMonth, 1).getDay(); // 0 is Sunday
    const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
    const daysInPrevMonth = new Date(currentYear, currentMonth, 0).getDate();

    const days: Array<{
      dateStr: string;
      dayNumber: number;
      isCurrentMonth: boolean;
      isToday: boolean;
      events: CalendarEvent[];
    }> = [];

    const todayStr = toLocalDateKey(new Date());

    // Previous month padding
    for (let i = firstDayOfMonth - 1; i >= 0; i--) {
      const dayNum = daysInPrevMonth - i;
      const d = new Date(currentYear, currentMonth - 1, dayNum);
      const dateStr = toLocalDateKey(d);
      days.push({
        dateStr,
        dayNumber: dayNum,
        isCurrentMonth: false,
        isToday: dateStr === todayStr,
        events: filteredEvents.filter(e => apiDateKey(e.date) === dateStr)
      });
    }

    // Current month days
    for (let i = 1; i <= daysInMonth; i++) {
      const d = new Date(currentYear, currentMonth, i);
      const dateStr = toLocalDateKey(d);
      days.push({
        dateStr,
        dayNumber: i,
        isCurrentMonth: true,
        isToday: dateStr === todayStr,
        events: filteredEvents.filter(e => apiDateKey(e.date) === dateStr)
      });
    }

    // Next month padding to fill complete weeks (up to 35 or 42 cells)
    const remaining = (7 - (days.length % 7)) % 7;
    for (let i = 1; i <= remaining; i++) {
      const d = new Date(currentYear, currentMonth + 1, i);
      const dateStr = toLocalDateKey(d);
      days.push({
        dateStr,
        dayNumber: i,
        isCurrentMonth: false,
        isToday: dateStr === todayStr,
        events: filteredEvents.filter(e => apiDateKey(e.date) === dateStr)
      });
    }

    return days;
  }, [currentYear, currentMonth, filteredEvents]);

  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  const moduleColors: Record<string, { bg: string; text: string; border: string; dot: string }> = {
    governance: { bg: 'bg-blue-950/70', text: 'text-blue-300', border: 'border-blue-700/60', dot: 'bg-blue-400' },
    risk: { bg: 'bg-amber-950/70', text: 'text-amber-300', border: 'border-amber-700/60', dot: 'bg-amber-400' },
    compliance: { bg: 'bg-emerald-950/70', text: 'text-emerald-300', border: 'border-emerald-700/60', dot: 'bg-emerald-400' },
    documents: { bg: 'bg-purple-950/70', text: 'text-purple-300', border: 'border-purple-700/60', dot: 'bg-purple-400' },
  };

  return (
    <div className="bg-grc-900/60 border border-grc-700/80 rounded-2xl overflow-hidden backdrop-blur-sm shadow-sm flex flex-col">
      {/* Calendar Header Controls */}
      <div className="p-4 border-b border-grc-700/80 bg-grc-950/40 flex flex-col md:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1 bg-grc-800 rounded-xl p-1 border border-grc-700">
            <button
              onClick={handlePrevMonth}
              className="p-1.5 rounded-lg hover:bg-grc-700 text-grc-300 hover:text-white transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-3 text-sm font-bold text-white min-w-[140px] text-center">
              {monthNames[currentMonth]} {currentYear}
            </span>
            <button
              onClick={handleNextMonth}
              className="p-1.5 rounded-lg hover:bg-grc-700 text-grc-300 hover:text-white transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <button
            onClick={handleToday}
            className="px-3 py-1.5 rounded-xl border border-grc-700 bg-grc-800/80 hover:bg-grc-700 text-xs font-semibold text-grc-200 transition-colors"
          >
            Today
          </button>
        </div>

        {/* Module Filters */}
        <div className="flex items-center gap-1.5 text-xs overflow-x-auto max-w-full pb-1 md:pb-0">
          <span className="text-grc-400 font-medium mr-1 flex items-center gap-1">
            <Filter className="w-3 h-3" /> Module:
          </span>
          <button
            onClick={() => setSelectedModule('all')}
            className={`px-3 py-1 rounded-lg border transition-all ${
              selectedModule === 'all'
                ? 'bg-brand-600 border-brand-500 text-white font-semibold'
                : 'bg-grc-800 border-grc-700 text-grc-400 hover:text-white'
            }`}
          >
            All Events ({events.length})
          </button>
          <button
            onClick={() => setSelectedModule('governance')}
            className={`px-3 py-1 rounded-lg border flex items-center gap-1.5 transition-all ${
              selectedModule === 'governance'
                ? 'bg-blue-600 border-blue-500 text-white font-semibold'
                : 'bg-grc-800 border-grc-700 text-blue-400 hover:text-white'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" /> Governance
          </button>
          <button
            onClick={() => setSelectedModule('risk')}
            className={`px-3 py-1 rounded-lg border flex items-center gap-1.5 transition-all ${
              selectedModule === 'risk'
                ? 'bg-amber-600 border-amber-500 text-white font-semibold'
                : 'bg-grc-800 border-grc-700 text-amber-400 hover:text-white'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5" /> Risk
          </button>
          <button
            onClick={() => setSelectedModule('compliance')}
            className={`px-3 py-1 rounded-lg border flex items-center gap-1.5 transition-all ${
              selectedModule === 'compliance'
                ? 'bg-emerald-600 border-emerald-500 text-white font-semibold'
                : 'bg-grc-800 border-grc-700 text-emerald-400 hover:text-white'
            }`}
          >
            <ClipboardCheck className="w-3.5 h-3.5" /> Compliance
          </button>
          <button
            onClick={() => setSelectedModule('documents')}
            className={`px-3 py-1 rounded-lg border flex items-center gap-1.5 transition-all ${
              selectedModule === 'documents'
                ? 'bg-purple-600 border-purple-500 text-white font-semibold'
                : 'bg-grc-800 border-grc-700 text-purple-400 hover:text-white'
            }`}
          >
            <FileText className="w-3.5 h-3.5" /> Documents
          </button>
        </div>
      </div>

      {/* Weekday Headers */}
      <div className="grid grid-cols-7 border-b border-grc-700/80 bg-grc-950/60 text-center text-xs font-semibold text-grc-400 py-2.5 uppercase tracking-wider">
        <div>Sun</div>
        <div>Mon</div>
        <div>Tue</div>
        <div>Wed</div>
        <div>Thu</div>
        <div>Fri</div>
        <div>Sat</div>
      </div>

      {/* Calendar Grid */}
      <div className="grid grid-cols-7 auto-rows-fr divide-x divide-y divide-grc-800 bg-grc-950/30 min-h-[500px]">
        {calendarDays.map((day, idx) => (
          <div
            key={idx}
            className={`p-2 flex flex-col min-h-[96px] transition-colors ${
              day.isCurrentMonth ? 'bg-transparent' : 'bg-grc-950/60 text-grc-600'
            } ${day.isToday ? 'ring-1 ring-inset ring-brand-500/50 bg-brand-950/10' : ''}`}
          >
            <div className="flex items-center justify-between mb-1">
              <span
                className={`text-xs font-semibold rounded-full w-6 h-6 flex items-center justify-center ${
                  day.isToday
                    ? 'bg-brand-500 text-white shadow-md shadow-brand-500/40'
                    : day.isCurrentMonth
                    ? 'text-grc-300'
                    : 'text-grc-600'
                }`}
              >
                {day.dayNumber}
              </span>
              {day.events.length > 0 && (
                <span className="text-[10px] font-mono text-grc-400 font-bold">
                  {day.events.length}
                </span>
              )}
            </div>

            <div className="space-y-1 overflow-y-auto max-h-24 pr-0.5">
              {day.events.map((event) => {
                const colors = moduleColors[event.module] || moduleColors.governance;
                return (
                  <button
                    key={event.id}
                    onClick={() => setActiveEvent(event)}
                    className={`w-full text-left px-1.5 py-1 rounded-md text-[11px] border leading-tight truncate flex items-center gap-1.5 transition-all hover:scale-[1.02] shadow-sm ${colors.bg} ${colors.text} ${colors.border}`}
                    title={event.title}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${colors.dot}`} />
                    <span className="truncate">{event.title}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* Event Detail Modal */}
      {activeEvent && (
        <Modal
          isOpen={!!activeEvent}
          onClose={() => setActiveEvent(null)}
          title="GRC Event Detail"
          subtitle={`Module: ${activeEvent.module.toUpperCase()}`}
          maxWidth="md"
          footer={
            <div className="flex items-center justify-between w-full">
              <span className="text-xs text-grc-400 font-mono">Date: {activeEvent.date}</span>
              <div className="flex items-center gap-2">
                {onNavigateToRecord && (
                  <button
                    onClick={() => {
                      const url = activeEvent.link_url;
                      setActiveEvent(null);
                      onNavigateToRecord(url);
                    }}
                    className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-sm"
                  >
                    Go to Source Record <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  onClick={() => setActiveEvent(null)}
                  className="px-4 py-2 rounded-xl bg-grc-800 hover:bg-grc-700 text-grc-300 text-xs font-semibold"
                >
                  Close
                </button>
              </div>
            </div>
          }
        >
          <div className="space-y-4 text-sm">
            <div className="p-4 rounded-xl bg-grc-950 border border-grc-800 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-brand-400 uppercase tracking-wider">
                  {activeEvent.category.replace(/_/g, ' ')}
                </span>
                <span className="text-xs px-2 py-0.5 rounded-full bg-grc-800 text-grc-300 font-mono uppercase">
                  {activeEvent.module}
                </span>
              </div>
              <h4 className="font-bold text-base text-white">{activeEvent.title}</h4>
              {activeEvent.description && (
                <p className="text-xs text-grc-300 leading-relaxed">{activeEvent.description}</p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-grc-800/60 border border-grc-700/60">
                <span className="text-grc-400 block mb-1">Target Date</span>
                <span className="font-semibold text-white">{activeEvent.date}</span>
              </div>
              <div className="p-3 rounded-xl bg-grc-800/60 border border-grc-700/60">
                <span className="text-grc-400 block mb-1">Status / Urgency</span>
                <span className="font-semibold text-white uppercase">{activeEvent.status || 'Active'}</span>
              </div>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
