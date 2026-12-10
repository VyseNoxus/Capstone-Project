import React, { useEffect, useState } from 'react';
import {
  History,
  Home,
  PresentationIcon,
  ShieldCheck,
  AlertTriangle,
  ClipboardCheck,
  FileText,
  LogOut,
  ChevronRight,
  ChevronDown,
  Sparkles
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { UserRole, RiskView } from '../../types';
import { api } from '../../services/api';

interface SidebarProps {
  currentTab: 'home' | 'executive' | 'governance' | 'risk' | 'compliance' | 'documents' | 'audit_trail';
  governanceView: 'dashboard' | 'activities' | 'audits' | 'drafting';
  riskView: RiskView;
  complianceView: 'dashboard' | 'library' | 'controls' | 'evidence';
  onSelectTab: (tab: 'home' | 'executive' | 'governance' | 'risk' | 'compliance' | 'documents' | 'audit_trail') => void;
  onSelectGovernanceView: (view: 'dashboard' | 'activities' | 'audits' | 'drafting') => void;
  onSelectRiskView: (view: RiskView) => void;
  onSelectComplianceView: (view: 'dashboard' | 'library' | 'controls' | 'evidence') => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentTab,
  governanceView,
  riskView,
  complianceView,
  onSelectTab,
  onSelectGovernanceView,
  onSelectRiskView,
  onSelectComplianceView
}) => {
  const { user, logout, switchRoleForDemo } = useAuth();
  const [expandedModule, setExpandedModule] = useState<'governance' | 'risk' | 'compliance' | null>(null);
  const [counts, setCounts] = useState({ audits: 0, activities: 0, policies: 0, risks: 0, deviations: 0, riskAssessments: 0, riskItems: 0, frameworks: 0 });

  useEffect(() => {
    const loadCounts = async () => {
      try {
        const [auditsRes, activitiesRes, policiesRes, risksRes, deviationsRes, frameworksRes, riskAssessmentsRes, riskItemsRes] = await Promise.all([
          api.getAudits(),
          api.getActivities(),
          api.getPolicyDrafts(),
          api.getRisks(),
          api.getDeviations(),
          api.getFrameworks(),
          api.getRiskAssessmentExercises(),
          api.getRiskItems({ status: 'open_all' })
        ]);
        setCounts({
          audits: auditsRes.audits?.length || 0,
          activities: activitiesRes.activities?.length || 0,
          policies: policiesRes.drafts?.length || 0,
          risks: risksRes.risks?.length || 0,
          deviations: deviationsRes.deviations?.length || 0,
          riskAssessments: riskAssessmentsRes.assessments?.length || 0,
          riskItems: riskItemsRes.items?.length || 0,
          frameworks: frameworksRes.frameworks?.length || 0
        });
      } catch (error) {
        console.error('Failed to load sidebar navigation counts:', error);
      }
    };

    loadCounts();
  }, []);

  useEffect(() => {
    setExpandedModule(currentTab === 'governance' || currentTab === 'risk' || currentTab === 'compliance' ? currentTab : null);
  }, [currentTab]);

  const modules = [
    {
      id: 'governance' as const,
      label: 'Governance',
      icon: ShieldCheck,
      children: [
        { id: 'dashboard' as const, label: 'Dashboard' },
        { id: 'audits' as const, label: 'Audit Register', count: counts.audits },
        { id: 'activities' as const, label: 'Governance Activities', count: counts.activities },
        { id: 'drafting' as const, label: 'Document Governance', count: counts.policies }
      ],
      activeView: governanceView,
      onSelectView: (view: string) => onSelectGovernanceView(view as 'dashboard' | 'activities' | 'audits' | 'drafting')
    },
    {
      id: 'risk' as const,
      label: 'Risk Management',
      icon: AlertTriangle,
      children: [
        { id: 'dashboard' as const, label: 'Dashboard' },
        { id: 'register' as const, label: 'Enterprise Risk Register', count: counts.risks },
        { id: 'assessments' as const, label: 'Risk Assessments', count: counts.riskAssessments },
        { id: 'items' as const, label: 'Risk Items', count: counts.riskItems },
        { id: 'exceptions' as const, label: 'Risk Exceptions', count: counts.deviations },
        { id: 'scoring' as const, label: 'Scoring Matrix' }
      ],
      activeView: riskView,
      onSelectView: (view: string) => onSelectRiskView(view as RiskView)
    },
    {
      id: 'compliance' as const,
      label: 'Compliance',
      icon: ClipboardCheck,
      children: [
        { id: 'dashboard' as const, label: 'Dashboard' },
        { id: 'library' as const, label: 'Framework Library', count: counts.frameworks },
        { id: 'controls' as const, label: 'Control Library' },
        { id: 'evidence' as const, label: 'Evidence Register' }
      ],
      activeView: complianceView,
      onSelectView: (view: string) => onSelectComplianceView(view as 'dashboard' | 'library' | 'controls' | 'evidence')
    }
  ];

  const roleLabels: Record<UserRole, { label: string; color: string }> = {
    admin: { label: 'Administrator', color: 'bg-rose-500/20 text-rose-300 border-rose-500/30' },
    grc_user: { label: 'GRC Manager', color: 'bg-blue-500/20 text-blue-300 border-blue-500/30' },
    bu_user: { label: 'Business Unit Lead', color: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' },
    viewer: { label: 'Internal Auditor (Viewer)', color: 'bg-purple-500/20 text-purple-300 border-purple-500/30' }
  };

  const userRole = (user?.role || 'viewer') as UserRole;
  const currentRoleConfig = roleLabels[userRole] || roleLabels.viewer;

  return (
    <aside className="w-72 print:hidden theme-sidebar flex flex-col justify-between shrink-0 h-screen sticky top-0 select-none z-30">
      {/* Brand Header */}
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="px-6 py-5 border-b theme-border flex items-center gap-3">
          <div className="sidebar-brand-tile w-10 h-10 rounded-xl bg-gradient-to-br from-brand-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-brand-500/20 ring-1 ring-white/20">
            <ShieldCheck className="sidebar-brand-icon w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="font-bold text-lg text-white tracking-tight flex items-center gap-1.5">
              GRC Platform <span className="text-xs px-1.5 py-0.5 rounded bg-brand-500/20 text-brand-400 font-mono border border-brand-500/30">GRC</span>
            </h1>
            <p className="text-xs text-grc-400">Enterprise Cybersecurity Platform</p>
          </div>
        </div>

        {/* Navigation Menu */}
        <nav className="min-h-0 flex-1 overflow-y-auto p-4 space-y-1.5">
          <div className="px-3 py-1.5 text-[11px] font-semibold text-grc-400 uppercase tracking-wider">
            GRC Modules
          </div>
          <button
            onClick={() => {
              setExpandedModule(null);
              onSelectTab('home');
            }}
            aria-current={currentTab === 'home' ? 'page' : undefined}
            className={`sidebar-parent w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
              currentTab === 'home' ? 'sidebar-parent-active bg-brand-600 text-white shadow-md shadow-brand-600/30' : 'text-grc-300 hover:text-white hover:bg-grc-800/80'
            }`}
          >
            <Home className={`w-5 h-5 ${currentTab === 'home' ? 'text-white' : 'text-grc-400'}`} />
            Home
          </button>
          <button
            onClick={() => {
              setExpandedModule(null);
              onSelectTab('executive');
            }}
            aria-current={currentTab === 'executive' ? 'page' : undefined}
            className={`sidebar-parent w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
              currentTab === 'executive' ? 'sidebar-parent-active bg-brand-600 text-white shadow-md shadow-brand-600/30' : 'text-grc-300 hover:text-white hover:bg-grc-800/80'
            }`}
          >
            <PresentationIcon className={`w-5 h-5 ${currentTab === 'executive' ? 'text-white' : 'text-grc-400'}`} />
            Executive Overview
          </button>
          {modules.map((item) => {
            const Icon = item.icon;
            const isActive = currentTab === item.id;
            const isExpanded = expandedModule === item.id;
            return (
              <div key={item.id}>
              <button
                key={item.id}
                onClick={() => {
                  const willExpand = !isExpanded;
                  setExpandedModule(willExpand ? item.id : null);
                  if (willExpand) item.onSelectView('dashboard');
                }}
                aria-expanded={isExpanded}
                aria-controls={`${item.id}-submenu`}
                className={`sidebar-parent w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all group ${isActive ? 'sidebar-parent-active ' : ''}${
                  isActive
                    ? 'bg-brand-600/20 text-brand-300 border border-brand-500/30'
                    : 'text-grc-300 hover:text-white hover:bg-grc-800/80'
                }`}
              >
                <div className="flex items-center gap-3">
                  <Icon className={`w-5 h-5 transition-transform group-hover:scale-110 ${isActive ? 'text-white' : 'text-grc-400 group-hover:text-brand-400'}`} />
                  <span className="text-left">{item.label}</span>
                </div>
                {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
              </button>
              {isExpanded && (
                <div id={`${item.id}-submenu`} className="ml-6 mt-1 space-y-0.5 border-l border-grc-700/80 pl-2">
                  {item.children.map((child) => {
                    const isChildActive = isActive && item.activeView === child.id;
                    return (
                      <button
                        key={child.id}
                        onClick={() => item.onSelectView(child.id)}
                        aria-current={isChildActive ? 'page' : undefined}
                        className={`sidebar-child w-full border-l-2 px-3 py-2 text-left text-xs font-medium transition-colors ${isChildActive ? 'sidebar-child-active ' : ''}${
                          isChildActive
                            ? 'border-brand-400 bg-brand-500/20 text-white'
                            : 'border-transparent text-grc-400 hover:bg-grc-800/70 hover:text-white'
                        }`}
                      >
                        <span className="flex items-center justify-between gap-2">
                          {child.label}
                          {child.count ? <span className="min-w-5 rounded-full bg-grc-700/80 px-1.5 py-0.5 text-center text-[10px] font-mono text-grc-200">{child.count}</span> : null}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
              </div>
            );
          })}
          <button
            onClick={() => {
              setExpandedModule(null);
              onSelectTab('documents');
            }}
            aria-current={currentTab === 'documents' ? 'page' : undefined}
            className={`sidebar-parent w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
              currentTab === 'documents' ? 'sidebar-parent-active bg-brand-600 text-white shadow-md shadow-brand-600/30' : 'text-grc-300 hover:text-white hover:bg-grc-800/80'
            }`}
          >
            <FileText className={`w-5 h-5 ${currentTab === 'documents' ? 'text-white' : 'text-grc-400'}`} />
            Document Tracking
          </button>
          <button
            onClick={() => {
              setExpandedModule(null);
              onSelectTab('audit_trail');
            }}
            aria-current={currentTab === 'audit_trail' ? 'page' : undefined}
            className={`sidebar-parent w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
              currentTab === 'audit_trail' ? 'sidebar-parent-active bg-brand-600 text-white shadow-md shadow-brand-600/30' : 'text-grc-300 hover:text-white hover:bg-grc-800/80'
            }`}
          >
            <History className={`w-5 h-5 ${currentTab === 'audit_trail' ? 'text-white' : 'text-grc-400'}`} />
            Application Audit Trail
          </button>
        </nav>
      </div>

      {/* User & Role Switcher Footer */}
      <div className="p-4 border-t border-grc-700/80 bg-grc-950/40 space-y-3">
        {/* Active User Card */}
        <div className="p-3 rounded-xl bg-grc-800/60 border border-grc-700/60">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-grc-700 flex items-center justify-center text-grc-200 shrink-0 font-semibold text-sm ring-1 ring-white/10">
              {user?.full_name?.charAt(0) || 'U'}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-white truncate">{user?.full_name || 'Demo User'}</p>
              <p className="text-xs text-grc-400 truncate">{user?.email || 'admin@grc.local'}</p>
            </div>
          </div>

          <div className="mt-2.5 flex items-center justify-between">
            <span className={`text-[10px] px-2 py-0.5 rounded-full border font-medium uppercase tracking-wider ${currentRoleConfig.color}`}>
              {currentRoleConfig.label}
            </span>
            <button
              onClick={logout}
              title="Log out"
              className="text-grc-400 hover:text-rose-400 p-1 rounded-md hover:bg-grc-700/50 transition-colors"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Demo Fast Role Switcher */}
        <div>
          <label className="text-[11px] font-semibold text-grc-400 uppercase tracking-wider flex items-center gap-1 mb-1.5 px-1">
            <Sparkles className="w-3 h-3 text-amber-400" />
            Quick Switch Persona
          </label>
          <div className="grid grid-cols-2 gap-1.5 text-xs">
            <button
              onClick={() => switchRoleForDemo('admin')}
              className={`px-2 py-1.5 rounded-lg border text-left truncate transition-colors ${
                userRole === 'admin'
                  ? 'bg-rose-500/20 border-rose-500 text-rose-300 font-medium'
                  : 'bg-grc-800/40 border-grc-700 text-grc-400 hover:text-white hover:bg-grc-800'
              }`}
            >
              👑 Admin (CISO)
            </button>
            <button
              onClick={() => switchRoleForDemo('grc_user')}
              className={`px-2 py-1.5 rounded-lg border text-left truncate transition-colors ${
                userRole === 'grc_user'
                  ? 'bg-blue-500/20 border-blue-500 text-blue-300 font-medium'
                  : 'bg-grc-800/40 border-grc-700 text-grc-400 hover:text-white hover:bg-grc-800'
              }`}
            >
              🛡️ GRC Lead
            </button>
            <button
              onClick={() => switchRoleForDemo('bu_user')}
              className={`px-2 py-1.5 rounded-lg border text-left truncate transition-colors ${
                userRole === 'bu_user'
                  ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300 font-medium'
                  : 'bg-grc-800/40 border-grc-700 text-grc-400 hover:text-white hover:bg-grc-800'
              }`}
            >
              💻 BU Lead (Dev)
            </button>
            <button
              onClick={() => switchRoleForDemo('viewer')}
              className={`px-2 py-1.5 rounded-lg border text-left truncate transition-colors ${
                userRole === 'viewer'
                  ? 'bg-purple-500/20 border-purple-500 text-purple-300 font-medium'
                  : 'bg-grc-800/40 border-grc-700 text-grc-400 hover:text-white hover:bg-grc-800'
              }`}
            >
              🔍 Auditor (Read)
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
};
