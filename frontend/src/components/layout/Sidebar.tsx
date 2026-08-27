import React from 'react';
import { 
  Home, 
  ShieldCheck, 
  AlertTriangle, 
  ClipboardCheck, 
  FileText, 
  LogOut, 
  User as UserIcon,
  Layers,
  ChevronRight,
  Sparkles
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { UserRole } from '../../types';

interface SidebarProps {
  currentTab: string;
  onSelectTab: (tab: string) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ currentTab, onSelectTab }) => {
  const { user, logout, switchRoleForDemo } = useAuth();

  const navItems = [
    { id: 'home', label: 'Home', icon: Home, badge: 'Overview' },
    { id: 'governance', label: 'Governance', icon: ShieldCheck, sub: 'Audits & Policies' },
    { id: 'risk', label: 'Risk Management', icon: AlertTriangle, sub: '5x5 Matrix & Scenarios' },
    { id: 'compliance', label: 'Compliance', icon: ClipboardCheck, sub: 'CCoP & ISO 27001' },
    { id: 'documents', label: 'Document Tracking', icon: FileText, sub: '3-Month Forecast' },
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
    <aside className="w-72 bg-grc-900 border-r border-grc-700/80 flex flex-col justify-between shrink-0 h-screen sticky top-0 select-none z-30">
      {/* Brand Header */}
      <div>
        <div className="px-6 py-5 border-b border-grc-700/80 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-brand-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-brand-500/20 ring-1 ring-white/20">
            <ShieldCheck className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="font-bold text-lg text-white tracking-tight flex items-center gap-1.5">
              Antigravity <span className="text-xs px-1.5 py-0.5 rounded bg-brand-500/20 text-brand-400 font-mono border border-brand-500/30">GRC</span>
            </h1>
            <p className="text-xs text-grc-400">Enterprise Cybersecurity Platform</p>
          </div>
        </div>

        {/* Navigation Menu */}
        <nav className="p-4 space-y-1.5">
          <div className="px-3 py-1.5 text-[11px] font-semibold text-grc-400 uppercase tracking-wider">
            GRC Modules
          </div>
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = currentTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onSelectTab(item.id)}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all group ${
                  isActive
                    ? 'bg-brand-600 text-white shadow-md shadow-brand-600/30'
                    : 'text-grc-300 hover:text-white hover:bg-grc-800/80'
                }`}
              >
                <div className="flex items-center gap-3">
                  <Icon className={`w-5 h-5 transition-transform group-hover:scale-110 ${isActive ? 'text-white' : 'text-grc-400 group-hover:text-brand-400'}`} />
                  <div className="text-left">
                    <div>{item.label}</div>
                    {item.sub && <div className={`text-[11px] font-normal leading-none mt-0.5 ${isActive ? 'text-white/80' : 'text-grc-500'}`}>{item.sub}</div>}
                  </div>
                </div>
                {isActive && <ChevronRight className="w-4 h-4 text-white/80" />}
              </button>
            );
          })}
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
