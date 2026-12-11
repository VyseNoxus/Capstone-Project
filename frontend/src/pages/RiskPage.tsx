import React, { useState, useEffect, useMemo } from 'react';
import { AlertTriangle, Check, Plus, ShieldCheck, ShieldOff } from 'lucide-react';
import { MetricCard } from '../components/common/MetricCard';
import { DataTable } from '../components/common/DataTable';
import { StatusBadge } from '../components/common/StatusBadge';
import { ScoringMatrixConfiguration } from '../components/risk/ScoringMatrixConfiguration';
import { RiskRecordModal } from '../components/risk/RiskRecordModal';
import { RiskExcelControls } from '../components/risk/RiskExcelControls';
import { riskRecordColumns } from '../components/risk/riskUi';
import { canDeleteRecords, canEditItems, primaryButtonClass } from '../components/risk/riskProgramme';
import { lockUnless } from '../utils/access';
import { api } from '../services/api';
import { Risk, RiskAssessmentExercise, RiskDeviation, RiskItem, RiskScoringMatrix, RiskScoringFactor, RiskView } from '../types';
import { RiskAssessmentsTab } from '../components/risk/RiskAssessmentsTab';
import { RiskItemsTab } from '../components/risk/RiskItemsTab';
import { RiskDashboard, ItemsPreset } from '../components/risk/RiskDashboard';
import { useAuth } from '../contexts/AuthContext';
import { DEFAULT_THRESHOLDS } from '../utils/riskScoring';

interface RiskPageProps {
  activeTab: RiskView;
  onSelectTab: (tab: RiskView) => void;
}


export const RiskPage: React.FC<RiskPageProps> = ({ activeTab, onSelectTab }) => {
  const { user } = useAuth();

  const [dashboardData, setDashboardData] = useState<any>(null);
  const [risks, setRisks] = useState<Risk[]>([]);
  const [deviations, setDeviations] = useState<RiskDeviation[]>([]);
  const [assessments, setAssessments] = useState<RiskAssessmentExercise[]>([]);
  const [activeMatrix, setActiveMatrix] = useState<RiskScoringMatrix | null>(null);
  const [factors, setFactors] = useState<RiskScoringFactor[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Rating or heat-map cell picked on the dashboard; opens Risk Items pre-filtered to it.
  const [itemsPreset, setItemsPreset] = useState<ItemsPreset | null>(null);
  const [riskItems, setRiskItems] = useState<RiskItem[]>([]);
  /** Open register risk (full record, with remarks) or a new one. */
  const [riskModal, setRiskModal] = useState<{ record: Risk | null; mode: 'view' | 'edit' } | null>(null);
  const [exceptionModal, setExceptionModal] = useState<{ id: string | null; mode: 'view' | 'edit' } | null>(null);

  const loadRiskData = async () => {
    try {
      setIsLoading(true);
      setLoadError(null);
      const [dashRes, risksRes, matrixRes, devRes, factorsRes, assessmentsRes, itemsRes] = await Promise.all([
        api.getRiskDashboard(),
        api.getRisks(),
        api.getActiveMatrix(),
        api.getDeviations(),
        api.listFactors(),
        api.getRiskAssessmentExercises(),
        api.getRiskItems(),
      ]);
      setDashboardData(dashRes);
      setRiskItems(itemsRes.items || []);
      setRisks(risksRes.risks || []);
      setActiveMatrix(matrixRes);
      setDeviations(devRes.deviations || []);
      setFactors(factorsRes.factors || []);
      setAssessments(assessmentsRes.assessments || []);
    } catch (err) {
      console.error('Failed to load risk data:', err);
      setLoadError('Risk data could not be loaded. Check the API connection and retry.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadRiskData();
  }, []);
  useEffect(() => { if (activeTab !== 'items') setItemsPreset(null); }, [activeTab]);
  const openItemsFiltered = (preset: ItemsPreset) => {
    setItemsPreset(preset);
    onSelectTab('items');
  };

  const hasLoaded = dashboardData !== null;
  const canEdit = canEditItems(user?.role);
  const canDelete = canDeleteRecords(user?.role);

  const openRisk = async (risk: Risk, mode: 'view' | 'edit') => {
    try {
      setRiskModal({ record: await api.getRisk(risk.id), mode });
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to load the risk');
    }
  };

  const deleteRisk = async (risk: Risk) => {
    if (!window.confirm(`Delete risk "${risk.risk_code} - ${risk.risk_name}"? This cannot be undone.`)) return;
    try {
      await api.deleteRisk(risk.id);
      setRiskModal(null);
      loadRiskData();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to delete risk');
    }
  };

  const deleteException = async (dev: RiskDeviation) => {
    if (!window.confirm(`Delete risk exception "${dev.deviation_code} - ${dev.title || dev.system_name}"? This cannot be undone.`)) return;
    try {
      await api.deleteDeviation(dev.id);
      setExceptionModal(null);
      loadRiskData();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to delete risk exception');
    }
  };

  const riskColumns = riskRecordColumns<Risk>({
    toRow: r => ({
      code: r.risk_code, title: r.risk_name, system_name: r.system_name, gar_number: r.gar_number, owner: r.risk_owner, category: r.category,
      score: r.assessment?.current_score, rating: r.assessment?.current_rating, likelihood: r.assessment?.current_likelihood,
      impact: r.assessment?.current_impact, status: r.status,
    }),
    matrix: activeMatrix,
    canEdit: () => canEdit,
    canDelete,
    onRename: async (r, title) => { await api.updateRisk(r.id, { risk_name: title }); await loadRiskData(); },
    onEdit: r => openRisk(r, 'edit'),
    onDelete: deleteRisk,
  });

  const exceptionColumns = riskRecordColumns<RiskDeviation>({
    toRow: d => ({
      code: d.deviation_code, title: d.title || d.system_name || '', system_name: d.system_name, gar_number: d.gar_number,
      owner: d.risk_owner || d.requestor_name, category: d.category, score: d.current_score, rating: d.current_rating || d.risk_rating,
      likelihood: d.current_likelihood, impact: d.current_impact, status: d.status,
    }),
    matrix: activeMatrix,
    canEdit: () => canEdit,
    canDelete,
    onRename: async (d, title) => { await api.updateDeviation(d.id, { title }); await loadRiskData(); },
    onEdit: d => setExceptionModal({ id: d.id, mode: 'edit' }),
    onDelete: deleteException,
    // Approval is only worth a second badge when the status does not already say it.
    statusExtra: d => (d.approval_status === 'pending' && d.status !== 'pending'
      ? <StatusBadge status="pending_approval" size="sm" />
      : null),
  });

  const exceptionMetrics = useMemo(() => ({
    active: deviations.filter(d => d.status === 'active').length,
    pending: deviations.filter(d => d.approval_status === 'pending').length,
    expiring: deviations.filter(d => {
      if (d.status !== 'active' || !d.expiry_date) return false;
      const days = (new Date(d.expiry_date).getTime() - Date.now()) / 86400000;
      return days <= 30;
    }).length,
    closed: deviations.filter(d => ['closed', 'expired', 'revoked'].includes(d.status)).length,
  }), [deviations]);

  const thresholds = activeMatrix?.score_thresholds && Object.keys(activeMatrix.score_thresholds).length ? activeMatrix.score_thresholds : DEFAULT_THRESHOLDS;
  const openException = exceptionModal?.id ? deviations.find(d => d.id === exceptionModal.id) || null : null;

  const header = (title: string, description: string, action?: React.ReactNode, withActions = true) => (
    <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-grc-700/80 pb-4">
      <div className="min-w-0">
        <h3 className="font-bold text-base text-white">{title}</h3>
        <p className="text-xs text-grc-400">{description}</p>
      </div>
      {withActions && (
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <RiskExcelControls onImported={loadRiskData} />
          {action}
        </div>
      )}
    </div>
  );

  const newRiskButton = (
    <button onClick={() => setRiskModal({ record: null, mode: 'edit' })} className={primaryButtonClass} {...lockUnless(canEdit)}>
      <Plus className="w-4 h-4" /> New Risk
    </button>
  );

  return (
    <div className="p-8 space-y-8 max-w-[1600px] mx-auto animate-in fade-in duration-200">
      {activeTab === 'dashboard' && header('Risk Dashboard', 'Where open risk items sit, what needs attention first, and the risk exceptions in force. Click any figure to see the items behind it.', undefined, false)}
      {activeTab === 'register' && header('Enterprise Risk Register', 'Enterprise risk scenarios with their current rating. Open a risk for its scenario, inherent and current scoring and treatment.', newRiskButton)}
      {activeTab === 'exceptions' && header(
        'Risk Exceptions',
        'Approved, time-bound exceptions to policy or control requirements, with their risk profile and compensating measures.',
        (
          <button onClick={() => setExceptionModal({ id: null, mode: 'edit' })} className={primaryButtonClass} {...lockUnless(canEdit)}>
            <Plus className="w-4 h-4" /> Raise Risk Exception
          </button>
        )
      )}

      {isLoading && !hasLoaded && activeTab !== 'assessments' && activeTab !== 'items' && (
        <div className="p-8 rounded-2xl theme-bg-card theme-border border text-sm theme-text-secondary">Loading risk management data...</div>
      )}
      {loadError && !isLoading && (
        <div className="p-5 rounded-2xl bg-rose-950/40 border border-rose-800/60 text-rose-300 text-sm flex items-center justify-between gap-4">
          <span>{loadError}</span>
          <button onClick={loadRiskData} className="px-3 py-1.5 rounded-lg bg-rose-900/50 border border-rose-700 text-xs font-semibold">Retry</button>
        </div>
      )}

      {activeTab === 'dashboard' && hasLoaded && !loadError && (
        <RiskDashboard
          items={riskItems}
          deviations={deviations}
          matrix={activeMatrix || dashboardData.active_matrix}
          thresholds={thresholds}
          onOpenItems={openItemsFiltered}
          onOpenExceptions={() => onSelectTab('exceptions')}
        />
      )}

      {activeTab === 'assessments' && <RiskAssessmentsTab risks={risks} matrix={activeMatrix} factors={factors} onDataChanged={loadRiskData} />}
      {activeTab === 'items' && <RiskItemsTab initialRating={itemsPreset?.rating} initialCell={itemsPreset?.cell} initialFilter={itemsPreset?.filter} risks={risks} matrix={activeMatrix} factors={factors} onDataChanged={loadRiskData} />}

      {activeTab === 'register' && hasLoaded && !loadError && (
        <DataTable
          columns={riskColumns}
          data={risks}
          searchPlaceholder="Search the risk register by ID, title, system, GAR, owner..."
          searchKeys={['risk_name', 'system_name', 'risk_code', 'gar_number', 'risk_owner', 'category']}
          onRowClick={r => openRisk(r, 'view')}
          emptyMessage="No risks recorded yet."
        />
      )}

      {activeTab === 'exceptions' && hasLoaded && !loadError && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricCard title="Active Exceptions" value={exceptionMetrics.active} subtitle="Approved and in force" icon={ShieldCheck} variant="brand" />
            <MetricCard title="Pending Approval" value={exceptionMetrics.pending} subtitle="Awaiting a decision" icon={ShieldOff} variant="warning" />
            <MetricCard title="Expiring in 30 Days" value={exceptionMetrics.expiring} subtitle="Active, nearing expiry" icon={AlertTriangle} variant="danger" />
            <MetricCard title="Closed / Expired" value={exceptionMetrics.closed} subtitle="Closed, expired or revoked" icon={Check} variant="success" />
          </div>
          <DataTable
            columns={exceptionColumns}
            data={deviations}
            searchPlaceholder="Search exceptions by ID, title, system, GAR, owner..."
            searchKeys={['deviation_code', 'title', 'system_name', 'gar_number', 'risk_owner', 'category', 'business_unit', 'requestor_name']}
            onRowClick={d => setExceptionModal({ id: d.id, mode: 'view' })}
            emptyMessage="No risk exceptions recorded yet."
          />
        </div>
      )}

      {activeTab === 'scoring' && hasLoaded && !loadError && (
        <ScoringMatrixConfiguration matrix={activeMatrix} factors={factors} onChanged={loadRiskData} />
      )}

      {riskModal && (
        <RiskRecordModal
          kind="register"
          record={riskModal.record}
          initialMode={riskModal.mode}
          matrix={activeMatrix}
          factors={factors}
          risks={risks}
          assessments={assessments}
          onClose={() => setRiskModal(null)}
          onSaved={async id => {
            await loadRiskData();
            if (id && riskModal.record) {
              const fresh = await api.getRisk(id);
              setRiskModal(current => (current ? { ...current, record: fresh } : current));
            }
          }}
          onDelete={record => deleteRisk(record as Risk)}
        />
      )}

      {exceptionModal && (exceptionModal.id === null || openException) && (
        <RiskRecordModal
          kind="exception"
          record={openException}
          initialMode={exceptionModal.mode}
          matrix={activeMatrix}
          factors={factors}
          risks={risks}
          assessments={assessments}
          onClose={() => setExceptionModal(null)}
          onSaved={async () => { await loadRiskData(); }}
          onDelete={record => deleteException(record as RiskDeviation)}
        />
      )}
    </div>
  );
};
