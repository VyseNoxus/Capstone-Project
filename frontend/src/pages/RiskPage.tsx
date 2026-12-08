import React, { useState, useEffect, useMemo } from 'react';
import { AlertTriangle, Check, Plus, ShieldAlert, ShieldCheck, ShieldOff, TrendingDown, TrendingUp } from 'lucide-react';
import { MetricCard } from '../components/common/MetricCard';
import { DataTable } from '../components/common/DataTable';
import { StatusBadge } from '../components/common/StatusBadge';
import { RiskHeatMap } from '../components/risk/RiskHeatMap';
import { ScoringMatrixConfiguration } from '../components/risk/ScoringMatrixConfiguration';
import { RiskRecordModal } from '../components/risk/RiskRecordModal';
import { RiskExcelControls } from '../components/risk/RiskExcelControls';
import { riskRecordColumns } from '../components/risk/riskUi';
import { canDeleteRecords, canEditItems, primaryButtonClass } from '../components/risk/riskProgramme';
import { api } from '../services/api';
import { Risk, RiskAssessmentExercise, RiskDeviation, RiskRating, RiskScoringMatrix, RiskScoringFactor, RiskView } from '../types';
import { RiskAssessmentsTab } from '../components/risk/RiskAssessmentsTab';
import { RiskItemsTab } from '../components/risk/RiskItemsTab';
import { useAuth } from '../contexts/AuthContext';
import { DEFAULT_THRESHOLDS, activeRatings, ratingLabel } from '../utils/riskScoring';

interface RiskPageProps {
  activeTab: RiskView;
  onSelectTab: (tab: RiskView) => void;
}

const BAND_CARD: Record<RiskRating, { icon: typeof ShieldAlert; variant: 'danger' | 'warning' | 'brand' | 'success' | 'purple' }> = {
  critical: { icon: ShieldAlert, variant: 'purple' },
  high: { icon: ShieldAlert, variant: 'danger' },
  medium_high: { icon: AlertTriangle, variant: 'warning' },
  medium: { icon: AlertTriangle, variant: 'brand' },
  low: { icon: Check, variant: 'success' },
};

export const RiskPage: React.FC<RiskPageProps> = ({ activeTab }) => {
  const { user } = useAuth();

  const [dashboardData, setDashboardData] = useState<any>(null);
  const [risks, setRisks] = useState<Risk[]>([]);
  const [deviations, setDeviations] = useState<RiskDeviation[]>([]);
  const [assessments, setAssessments] = useState<RiskAssessmentExercise[]>([]);
  const [activeMatrix, setActiveMatrix] = useState<RiskScoringMatrix | null>(null);
  const [factors, setFactors] = useState<RiskScoringFactor[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedCell, setSelectedCell] = useState<{ likelihood: number; impact: number } | null>(null);
  const [ratingFilter, setRatingFilter] = useState<RiskRating | null>(null);
  /** Open register risk (full record, with remarks) or a new one. */
  const [riskModal, setRiskModal] = useState<{ record: Risk | null; mode: 'view' | 'edit' } | null>(null);
  const [exceptionModal, setExceptionModal] = useState<{ id: string | null; mode: 'view' | 'edit' } | null>(null);

  const loadRiskData = async () => {
    try {
      setIsLoading(true);
      setLoadError(null);
      const [dashRes, risksRes, matrixRes, devRes, factorsRes, assessmentsRes] = await Promise.all([
        api.getRiskDashboard(),
        api.getRisks(),
        api.getActiveMatrix(),
        api.getDeviations(),
        api.listFactors(),
        api.getRiskAssessmentExercises(),
      ]);
      setDashboardData(dashRes);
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

  // Mirrors how RiskService.getDashboard places risks in heat map cells (closed risks excluded,
  // unscored values default to 3, clamped to 1-5) so the rows shown match the clicked cell's count.
  const heatmapLevel = (value: unknown) => Math.max(1, Math.min(5, Math.round(Number(value) || 3)));
  const dashboardRisks = useMemo(() => risks.filter(r => {
    if (selectedCell && !(
      r.status !== 'closed' &&
      heatmapLevel(r.assessment?.current_likelihood) === selectedCell.likelihood &&
      heatmapLevel(r.assessment?.current_impact) === selectedCell.impact
    )) return false;
    if (ratingFilter && !(r.status !== 'closed' && r.assessment?.current_rating === ratingFilter)) return false;
    return true;
  }), [risks, selectedCell, ratingFilter]);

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

  const bands = [...activeRatings(activeMatrix)].reverse();
  const thresholds = activeMatrix?.score_thresholds && Object.keys(activeMatrix.score_thresholds).length ? activeMatrix.score_thresholds : DEFAULT_THRESHOLDS;
  const openException = exceptionModal?.id ? deviations.find(d => d.id === exceptionModal.id) || null : null;

  const header = (title: string, description: string, action?: React.ReactNode) => (
    <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-grc-700/80 pb-4">
      <div className="min-w-0">
        <h3 className="font-bold text-base text-white">{title}</h3>
        <p className="text-xs text-grc-400">{description}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2 shrink-0">
        <RiskExcelControls onImported={loadRiskData} />
        {action}
      </div>
    </div>
  );

  const newRiskButton = canEdit && (
    <button onClick={() => setRiskModal({ record: null, mode: 'edit' })} className={primaryButtonClass}>
      <Plus className="w-4 h-4" /> New Risk
    </button>
  );

  return (
    <div className="p-8 space-y-8 max-w-[1600px] mx-auto animate-in fade-in duration-200">
      {activeTab === 'dashboard' && header('Risk Dashboard', 'Heat map and rating breakdown of active enterprise risks, by current likelihood and impact.', newRiskButton)}
      {activeTab === 'register' && header('Enterprise Risk Register', 'Enterprise risk scenarios with their current rating. Open a risk for its scenario, inherent and current scoring and treatment.', newRiskButton)}
      {activeTab === 'exceptions' && header(
        'Risk Exceptions',
        'Approved, time-bound exceptions to policy or control requirements, with their risk profile and compensating measures.',
        canEdit && (
          <button onClick={() => setExceptionModal({ id: null, mode: 'edit' })} className={primaryButtonClass}>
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
        <div className="space-y-8">
          <div className={`grid grid-cols-1 sm:grid-cols-2 gap-4 ${bands.length >= 4 ? 'lg:grid-cols-5' : 'lg:grid-cols-4'}`}>
            {bands.map(band => {
              const range = thresholds[band];
              return (
                <MetricCard
                  key={band}
                  title={`${ratingLabel(band, activeMatrix)} Risks`}
                  value={dashboardData.by_rating?.[band] || 0}
                  subtitle={range ? `Current score ${range[0]} - ${range[1]}` : 'Open risks'}
                  icon={BAND_CARD[band].icon}
                  variant={BAND_CARD[band].variant}
                  active={ratingFilter === band}
                  onClick={() => setRatingFilter(current => (current === band ? null : band))}
                />
              );
            })}
            <MetricCard
              title="Risk Posture Trend"
              value={dashboardData.trend?.posture?.toUpperCase() || 'STABLE'}
              subtitle={dashboardData.trend?.description || 'Posture steady'}
              icon={dashboardData.trend?.posture === 'decreasing' ? TrendingDown : TrendingUp}
              variant={dashboardData.trend?.posture === 'decreasing' ? 'success' : 'default'}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8">
              <RiskHeatMap
                heatmapData={dashboardData.heatmap || []}
                matrix={activeMatrix || dashboardData.active_matrix}
                selectedCell={selectedCell}
                onSelectCell={setSelectedCell}
              />
            </div>

            <div className="lg:col-span-4 space-y-6">
              <div className="p-6 rounded-2xl bg-grc-900/60 border border-grc-700/80 backdrop-blur-sm space-y-4">
                <h3 className="font-bold text-base text-white">Risks by Category</h3>
                <div className="space-y-3">
                  {dashboardData.by_category?.map((cat: any) => (
                    <div key={cat.category} className="flex items-center justify-between text-xs">
                      <span className="text-grc-300">{String(cat.category || 'Uncategorised').replace(/_/g, ' ')}</span>
                      <span className="px-2.5 py-0.5 rounded-full bg-grc-800 text-white font-mono font-bold">{cat.count}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="p-6 rounded-2xl bg-grc-900/60 border border-grc-700/80 backdrop-blur-sm space-y-4">
                <h3 className="font-bold text-base text-white">Risks by Lifecycle Status</h3>
                <div className="space-y-2.5">
                  {dashboardData.by_status?.map((st: any) => (
                    <div key={st.status} className="flex items-center justify-between">
                      <StatusBadge status={st.status} size="sm" />
                      <span className="text-xs font-mono font-bold text-white">{st.count}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-4 pt-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base text-white">
                {selectedCell
                  ? `Risks at Likelihood ${selectedCell.likelihood} x Impact ${selectedCell.impact}`
                  : ratingFilter ? `Open ${ratingLabel(ratingFilter, activeMatrix)} Risks` : 'Enterprise Risk Register Overview'}
              </h3>
              {(selectedCell || ratingFilter) && (
                <button onClick={() => { setSelectedCell(null); setRatingFilter(null); }} className="text-xs text-brand-400 hover:text-brand-300 font-semibold">
                  Clear filter
                </button>
              )}
            </div>

            <DataTable
              columns={riskColumns}
              data={dashboardRisks}
              searchPlaceholder="Search risks by ID, title, system, GAR, owner..."
              searchKeys={['risk_name', 'system_name', 'risk_code', 'gar_number', 'risk_owner', 'category']}
              onRowClick={r => openRisk(r, 'view')}
            />
          </div>
        </div>
      )}

      {activeTab === 'assessments' && <RiskAssessmentsTab risks={risks} matrix={activeMatrix} factors={factors} onDataChanged={loadRiskData} />}
      {activeTab === 'items' && <RiskItemsTab risks={risks} matrix={activeMatrix} factors={factors} onDataChanged={loadRiskData} />}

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
