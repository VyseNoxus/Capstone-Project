import React, { useState, useEffect } from 'react';
import { 
  Calendar as CalendarIcon, 
  Bell, 
  History, 
  ShieldCheck, 
  AlertTriangle, 
  ClipboardCheck, 
  FileText,
  AlertCircle,
  Clock,
  ExternalLink,
  Search,
  Filter,
  Eye
} from 'lucide-react';
import { MetricCard } from '../components/common/MetricCard';
import { GrcCalendar } from '../components/calendar/GrcCalendar';
import { DataTable, Column } from '../components/common/DataTable';
import { StatusBadge } from '../components/common/StatusBadge';
import { Modal } from '../components/common/Modal';
import { DiffViewer } from '../components/common/DiffViewer';
import { api } from '../services/api';
import { CalendarEvent, AuditTrailLog } from '../types';

interface HomePageProps {
  onNavigateTab: (tab: string) => void;
}

export const HomePage: React.FC<HomePageProps> = ({ onNavigateTab }) => {
  const [activeSection, setActiveSection] = useState<'calendar' | 'notifications' | 'audit_trail'>('calendar');
  const [calendarEvents, setCalendarEvents] = useState<CalendarEvent[]>([]);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [notificationSummary, setNotificationSummary] = useState<any>({ total: 0, critical: 0, warning: 0, overdue_items: 0, due_soon_items: 0 });
  const [auditLogs, setAuditLogs] = useState<AuditTrailLog[]>([]);
  const [selectedAuditLog, setSelectedAuditLog] = useState<AuditTrailLog | null>(null);
  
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

  const auditLogColumns: Column<AuditTrailLog>[] = [
    {
      header: 'Timestamp',
      accessor: (row) => new Date(row.created_at).toLocaleString(),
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
      accessor: (row) => <StatusBadge status={row.module} size="sm" />,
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

  return (
    <div className="p-8 space-y-8 max-w-[1600px] mx-auto animate-in fade-in duration-200">
      {/* Top Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          title="Consolidated Calendar"
          value={calendarEvents.length}
          subtitle="Aggregated governance milestones"
          icon={CalendarIcon}
          variant="brand"
          onClick={() => setActiveSection('calendar')}
        />
        <MetricCard
          title="Critical Overdue"
          value={notificationSummary.overdue_items || 0}
          subtitle="Requires immediate remediation"
          icon={AlertCircle}
          variant="danger"
          onClick={() => setActiveSection('notifications')}
        />
        <MetricCard
          title="Forecasted Due Soon"
          value={notificationSummary.due_soon_items || 0}
          subtitle="Deadlines within 90 days"
          icon={Clock}
          variant="warning"
          onClick={() => setActiveSection('notifications')}
        />
        <MetricCard
          title="Audit Trail Logs"
          value={auditLogs.length}
          subtitle="Immutable application history"
          icon={History}
          variant="purple"
          onClick={() => setActiveSection('audit_trail')}
        />
      </div>

      {/* Navigation Tabs */}
      <div className="flex items-center gap-2 border-b border-grc-700/80 pb-3">
        <button
          onClick={() => setActiveSection('calendar')}
          className={`px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 transition-all ${
            activeSection === 'calendar'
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
          <Bell className="w-4 h-4" /> Notification Panel ({notifications.length})
        </button>
        <button
          onClick={() => setActiveSection('audit_trail')}
          className={`px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 transition-all ${
            activeSection === 'audit_trail'
              ? 'bg-brand-600 text-white shadow-md shadow-brand-600/25'
              : 'text-grc-400 hover:text-white hover:bg-grc-800'
          }`}
        >
          <History className="w-4 h-4" /> Application-wide Audit Trail
        </button>
      </div>

      {/* Section 1: GRC Calendar */}
      {activeSection === 'calendar' && (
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

      {/* Section 2: Notifications Panel */}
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

      {/* Section 3: Audit Trail */}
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
                <span className="text-grc-400 block mb-1">IP Address</span>
                <span className="font-mono text-grc-300">{selectedAuditLog.ip_address || '127.0.0.1'}</span>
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
