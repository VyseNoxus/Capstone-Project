import React, { useState } from 'react';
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
import { ShieldCheck } from 'lucide-react';

type ModuleTab = 'home' | 'governance' | 'risk' | 'compliance' | 'documents';
type GovernanceView = 'dashboard' | 'audits' | 'activities' | 'drafting';
type RiskView = 'dashboard' | 'register' | 'deviations' | 'scoring';
type ComplianceView = 'dashboard' | 'library';

const MainApp: React.FC = () => {
  const { user, token, isLoading } = useAuth();
  const { theme } = useTheme();
  const [currentTab, setCurrentTab] = useState<ModuleTab>('home');
  const [governanceView, setGovernanceView] = useState<GovernanceView>('dashboard');
  const [riskView, setRiskView] = useState<RiskView>('dashboard');
  const [complianceView, setComplianceView] = useState<ComplianceView>('dashboard');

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

  const pageHeaders: Record<string, { title: string; subtitle: string }> = {
    home: {
      title: 'Executive GRC Overview',
      subtitle: 'Aggregated GRC calendar, real-time alert notifications, and historical audit ledger'
    },
    governance: {
      title: 'Cybersecurity Governance',
      subtitle: 'Audit register, findings parent-child management, governance activities, and AI policy drafting'
    },
    risk: {
      title: 'Enterprise Risk Management',
      subtitle: '5x5 risk heat map, configurable scoring matrix, treatment workflows, remarks history, and risk deviations'
    },
    compliance: {
      title: 'Regulatory & Framework Compliance',
      subtitle: 'Singapore CCoP 2.0, ISO/IEC 27001:2022, clause assessments, evidence vault, and gap remediations'
    },
    documents: {
      title: 'Document Lifecycle & Tracking',
      subtitle: 'Master register of policies, procedures, standards, and playbooks with automated 3-month forecast alerts'
    }
  };

  const currentHeader = pageHeaders[currentTab] || pageHeaders.home;

  return (
    <div className={`flex min-h-screen theme-bg-primary theme-text-primary selection:bg-brand-500 selection:text-white ${theme}`}>
      {/* Persistent Left Navigation Sidebar */}
      <Sidebar
        currentTab={currentTab}
        governanceView={governanceView}
        riskView={riskView}
        complianceView={complianceView}
        onSelectTab={setCurrentTab}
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
          onNavigate={(module) => {
            if (module === 'governance') setCurrentTab('governance');
            else if (module === 'risk') setCurrentTab('risk');
            else if (module === 'compliance') setCurrentTab('compliance');
            else if (module === 'documents') setCurrentTab('documents');
          }}
        />

        <main className="flex-1 overflow-y-auto">
          {currentTab === 'home' && <HomePage onNavigateTab={(tab) => setCurrentTab(tab as ModuleTab)} />}
          {currentTab === 'governance' && <GovernancePage activeTab={governanceView} onSelectTab={setGovernanceView} />}
          {currentTab === 'risk' && <RiskPage activeTab={riskView} onSelectTab={setRiskView} />}
          {currentTab === 'compliance' && <CompliancePage activeTab={complianceView} onSelectTab={setComplianceView} />}
          {currentTab === 'documents' && <DocumentTrackingPage />}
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
