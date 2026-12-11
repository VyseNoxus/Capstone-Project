import React, { useEffect, useState } from 'react';
import { BackToTop } from './components/common/BackToTop';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ThemeProvider, useTheme } from './contexts/ThemeContext';
import { Sidebar } from './components/layout/Sidebar';
import { Header } from './components/layout/Header';
import { LoginPage } from './pages/LoginPage';
import { HomePage } from './pages/HomePage';
import { GovernancePage } from './pages/GovernancePage';
import { RiskPage } from './pages/RiskPage';
import { CompliancePage } from './pages/CompliancePage';
import { DocumentTrackingPage } from './pages/DocumentTrackingPage';
import { ControlsPage } from './pages/ControlsPage';
import { AuditTrailPage } from './pages/AuditTrailPage';
import { ExecutiveOverviewPage } from './pages/ExecutiveOverviewPage';
import { EmailNotificationsPage } from './pages/EmailNotificationsPage';
import { RISK_VIEWS, RiskView } from './types';
import { APP_MODULES, canViewModule, homeModuleFor } from './utils/access';
import { ShieldCheck } from 'lucide-react';

type ModuleTab = 'home' | 'executive' | 'governance' | 'risk' | 'compliance' | 'documents' | 'audit_trail' | 'email';
type GovernanceView = 'dashboard' | 'activities' | 'audits' | 'drafting';
type ComplianceView = 'dashboard' | 'library' | 'controls' | 'evidence';

const isOneOf = <T extends string>(value: string | null, allowed: readonly T[], fallback: T): T =>
  value && allowed.includes(value as T) ? value as T : fallback;

const MainApp: React.FC = () => {
  const { user, token, isLoading } = useAuth();
  const { theme } = useTheme();
  // The Executive Overview is the main page; roles without it land on the first module they can open.
  const [currentTab, setCurrentTab] = useState<ModuleTab>(() => isOneOf(sessionStorage.getItem('grc_current_tab'), APP_MODULES, 'executive'));
  const [governanceView, setGovernanceView] = useState<GovernanceView>(() => isOneOf(sessionStorage.getItem('grc_governance_view'), ['dashboard', 'activities', 'audits', 'drafting'], 'dashboard'));
  const [riskView, setRiskView] = useState<RiskView>(() => isOneOf(sessionStorage.getItem('grc_risk_view'), RISK_VIEWS, 'dashboard'));
  const [complianceView, setComplianceView] = useState<ComplianceView>(() => isOneOf(sessionStorage.getItem('grc_compliance_view'), ['dashboard', 'library', 'controls', 'evidence'], 'dashboard'));

  useEffect(() => { sessionStorage.setItem('grc_current_tab', currentTab); }, [currentTab]);
  // A module the signed-in role cannot open (after switching persona, or from a saved tab) is never shown.
  useEffect(() => {
    if (user && !canViewModule(user.role, currentTab)) setCurrentTab(homeModuleFor(user.role));
  }, [user, currentTab]);
  useEffect(() => { sessionStorage.setItem('grc_governance_view', governanceView); }, [governanceView]);
  useEffect(() => { sessionStorage.setItem('grc_risk_view', riskView); }, [riskView]);
  useEffect(() => { sessionStorage.setItem('grc_compliance_view', complianceView); }, [complianceView]);

  // Browser history follows the module and sub-page, so the browser's (or mouse's) Back and Forward
  // buttons move between pages inside the app instead of leaving it.
  useEffect(() => {
    const nav = { tab: currentTab, governance: governanceView, risk: riskView, compliance: complianceView };
    const current = window.history.state?.nav;
    if (current && JSON.stringify(current) === JSON.stringify(nav)) return; // already here (e.g. after Back)
    if (current) window.history.pushState({ nav }, '');
    else window.history.replaceState({ ...(window.history.state || {}), nav }, '');
    window.scrollTo({ top: 0 });
  }, [currentTab, governanceView, riskView, complianceView]);
  useEffect(() => {
    const onPop = (event: PopStateEvent) => {
      const nav = event.state?.nav;
      if (!nav) return;
      setCurrentTab(isOneOf(nav.tab, APP_MODULES, 'executive'));
      setGovernanceView(isOneOf<GovernanceView>(nav.governance, ['dashboard', 'activities', 'audits', 'drafting'], 'dashboard'));
      setRiskView(isOneOf(nav.risk, RISK_VIEWS, 'dashboard'));
      setComplianceView(isOneOf<ComplianceView>(nav.compliance, ['dashboard', 'library', 'controls', 'evidence'], 'dashboard'));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  if (isLoading) {
    return (
      <div className="min-h-screen theme-bg-primary flex flex-col items-center justify-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-brand-600 flex items-center justify-center animate-pulse shadow-xl shadow-brand-600/30">
          <ShieldCheck className="w-7 h-7 text-white" />
        </div>
        <p className="text-xs font-mono theme-text-muted">Loading GRC Platform...</p>
      </div>
    );
  }

  if (!token || !user) {
    return <LoginPage />;
  }

  /** Opens a module only if the role may; links on dashboards and notifications go through here. */
  const navigate = (tab: string) => {
    if ((APP_MODULES as string[]).includes(tab) && canViewModule(user.role, tab as ModuleTab)) setCurrentTab(tab as ModuleTab);
  };

  const pageHeaders: Record<string, { title: string; subtitle: string }> = {
    home: {
      title: 'GRC Overview',
      subtitle: 'Aggregated GRC calendar and real-time alert notifications'
    },
    executive: {
      title: 'Executive Overview',
      subtitle: 'Risk exposure, compliance, audit findings and document reviews in one printable summary for senior management'
    },
    governance: {
      title: 'Cybersecurity Governance',
      subtitle: 'Audit register, governance activities, and controlled document governance'
    },
    risk: {
      title: 'Enterprise Risk Management',
      subtitle: 'Risk heat map, configurable scoring matrix (3x3 to 5x5), treatment workflows, remarks history, risk assessments, risk items, and risk exceptions'
    },
    compliance: {
      title: 'Regulatory & Framework Compliance',
      subtitle: 'Singapore CCoP 2.0, ISO/IEC 27001/2, clause assessments, evidence vault, and gap remediations'
    },
    email: {
      title: 'Email Notifications',
      subtitle: 'Daily reminder emails for items that are due soon or overdue, the mail connection and the delivery log'
    },
    audit_trail: {
      title: 'Application Audit Trail',
      subtitle: 'Who changed what and when, across every module, with the values before and after'
    },
    documents: {
      title: 'Document Lifecycle & Tracking',
      subtitle: 'Master register of policies, procedures, standards, and playbooks with automated 3-month forecast alerts'
    }
  };

  const currentHeader = pageHeaders[currentTab] || pageHeaders.executive;
  const allowed = canViewModule(user.role, currentTab);

  return (
    <div className={`flex min-h-screen theme-bg-primary theme-text-primary selection:bg-brand-500 selection:text-white ${theme}`}>
      {/* Persistent Left Navigation Sidebar */}
      <Sidebar
        currentTab={currentTab}
        governanceView={governanceView}
        riskView={riskView}
        complianceView={complianceView}
        onSelectTab={navigate}
        onSelectGovernanceView={(view) => {
          setCurrentTab('governance');
          setGovernanceView(view);
        }}
        onSelectRiskView={(view) => {
          setCurrentTab('risk');
          setRiskView(view);
        }}
        onSelectComplianceView={(view) => {
          setCurrentTab('compliance');
          setComplianceView(view);
        }}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <Header
          title={currentHeader.title}
          subtitle={currentHeader.subtitle}
          onNavigate={navigate}
        />

        <main id="app-main" className="flex-1 overflow-x-clip print:overflow-visible">
          {!allowed ? null : <>
          {currentTab === 'home' && <HomePage onNavigateTab={navigate} />}
          {currentTab === 'executive' && <ExecutiveOverviewPage onNavigate={navigate} />}
          {currentTab === 'governance' && <GovernancePage activeTab={governanceView} onSelectTab={setGovernanceView} />}
          {currentTab === 'risk' && <RiskPage activeTab={riskView} onSelectTab={setRiskView} />}
          {currentTab === 'compliance' && (complianceView === 'dashboard' || complianceView === 'library') && <CompliancePage activeTab={complianceView} onSelectTab={setComplianceView} />}
          {currentTab === 'compliance' && complianceView === 'controls' && <ControlsPage activeView="controls" />}
          {currentTab === 'compliance' && complianceView === 'evidence' && <ControlsPage activeView="evidence" />}
          {currentTab === 'documents' && <DocumentTrackingPage />}
          {currentTab === 'audit_trail' && <AuditTrailPage />}
          {currentTab === 'email' && <EmailNotificationsPage />}
          </>}
          <BackToTop />
        </main>
      </div>
    </div>
  );
};

export function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <MainApp />
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
