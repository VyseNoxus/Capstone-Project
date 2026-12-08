import React, { useState, useEffect, useMemo } from 'react';
import {
  AlertTriangle,
  Plus,
  TrendingDown,
  TrendingUp,
  Check,
  ChevronRight,
  ShieldAlert,
  Edit,
  Trash2
} from 'lucide-react';
import { MetricCard } from '../components/common/MetricCard';
import { DataTable, Column } from '../components/common/DataTable';
import { StatusBadge } from '../components/common/StatusBadge';
import { Modal } from '../components/common/Modal';
import { RiskHeatMap } from '../components/risk/RiskHeatMap';
import { ScoringMatrixConfiguration } from '../components/risk/ScoringMatrixConfiguration';
import { RiskDetailModal } from '../components/risk/RiskDetailModal';
import { api } from '../services/api';
import { Risk, RiskDeviation, RiskScoringMatrix, RiskScoringFactor, RiskView } from '../types';
import { RiskAssessmentsTab } from '../components/risk/RiskAssessmentsTab';
import { RiskItemsTab } from '../components/risk/RiskItemsTab';
import { useAuth } from '../contexts/AuthContext';


interface RiskPageProps {
  activeTab: RiskView;
  onSelectTab: (tab: RiskView) => void;
}

export const RiskPage: React.FC<RiskPageProps> = ({ activeTab }) => {
  const { user } = useAuth();

  const [dashboardData, setDashboardData] = useState<any>(null);
  const [risks, setRisks] = useState<Risk[]>([]);
  const [deviations, setDeviations] = useState<RiskDeviation[]>([]);
  const [activeMatrix, setActiveMatrix] = useState<RiskScoringMatrix | null>(null);
  const [factors, setFactors] = useState<RiskScoringFactor[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedCell, setSelectedCell] = useState<{ likelihood: number; impact: number } | null>(null);
  const [selectedRisk, setSelectedRisk] = useState<Risk | null>(null);

  const [isNewRiskModalOpen, setIsNewRiskModalOpen] = useState(false);
  const [isNewDeviationModalOpen, setIsNewDeviationModalOpen] = useState(false);

  // New Risk Form
  const [riskForm, setRiskForm] = useState<any>({
    risk_code: '',
    risk_name: '',
    system_name: '',
    gar_number: 'GAR-2026-0910',
    risk_owner: user?.full_name || 'Risk Owner',
    category: 'infrastructure',
    team_department: 'Cloud Operations',
    risk_date: new Date().toISOString().split('T')[0],
    status: 'identified',
    description: '',
    assessment: {
      inherent_likelihood: 3,
      inherent_impact: 4,
      inherent_factors: {
        discoverability: 3,
        exploitability: 3,
        reproducibility: 3,
        confidentiality: 4,
        integrity: 4,
        availability: 4
      },
      existing_measures: '',
      current_likelihood: 2,
      current_impact: 3,
      current_factors: {
        discoverability: 2,
        exploitability: 2,
        reproducibility: 2,
        confidentiality: 3,
        integrity: 3,
        availability: 3
      }
    },
    treatment: {
      treatment_required: true,
      treatment_strategy: 'mitigate',
      treatment_plan: '',
      remediation_date: new Date(Date.now() + 60 * 24 * 3600 * 1000).toISOString().split('T')[0],
      progress_percent: 0,
      status: 'not_started'
    }
  });

  // New Deviation Form
  const [deviationForm, setDeviationForm] = useState<any>({
    system_name: '',
    business_unit: 'Financial Technology',
    description: '',
    justification: '',
    deviated_requirement: '',
    risk_ids: [],
    compensating_measures: '',
    requested_start_date: new Date().toISOString().split('T')[0],
    expiry_date: new Date(Date.now() + 90 * 24 * 3600 * 1000).toISOString().split('T')[0]
  });

  const loadRiskData = async () => {
    try {
      setIsLoading(true);
      setLoadError(null);
      const [dashRes, risksRes, matrixRes, devRes, factorsRes] = await Promise.all([
        api.getRiskDashboard(),
        api.getRisks(),
        api.getActiveMatrix(),
        api.getDeviations(),
        api.listFactors()
      ]);
      setDashboardData(dashRes);
      setRisks(risksRes.risks || []);
      setActiveMatrix(matrixRes);
      setDeviations(devRes.deviations || []);
      setFactors(factorsRes.factors || []);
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

  // Separate likelihood and impact factors for sub-factor scoring
  const likelihoodFactors = useMemo(() => {
    const l = factors.filter(f => f.factor_type === 'likelihood');
    if (l.length > 0) return l;
    return [
      { id: 'f-1', matrix_id: 'default', factor_type: 'likelihood' as const, name: 'Discoverability', code: 'discoverability', weight: 1, sort_order: 1, is_active: true },
      { id: 'f-2', matrix_id: 'default', factor_type: 'likelihood' as const, name: 'Exploitability', code: 'exploitability', weight: 1, sort_order: 2, is_active: true },
      { id: 'f-3', matrix_id: 'default', factor_type: 'likelihood' as const, name: 'Reproducibility', code: 'reproducibility', weight: 1, sort_order: 3, is_active: true }
    ];
  }, [factors]);

  const displayedLikelihoodFactors = useMemo(() => {
    const preferredOrder = ['discoverability', 'reproducibility', 'exploitability'];
    return [...likelihoodFactors].sort((left, right) => {
      const leftIndex = preferredOrder.indexOf(left.code);
      const rightIndex = preferredOrder.indexOf(right.code);
      return (leftIndex === -1 ? preferredOrder.length : leftIndex) - (rightIndex === -1 ? preferredOrder.length : rightIndex);
    });
  }, [likelihoodFactors]);

  const impactFactors = useMemo(() => {
    const imp = factors.filter(f => f.factor_type === 'impact');
    if (imp.length > 0) return imp;
    return [
      { id: 'f-4', matrix_id: 'default', factor_type: 'impact' as const, name: 'Confidentiality', code: 'confidentiality', weight: 1, sort_order: 1, is_active: true },
      { id: 'f-5', matrix_id: 'default', factor_type: 'impact' as const, name: 'Integrity', code: 'integrity', weight: 1, sort_order: 2, is_active: true },
      { id: 'f-6', matrix_id: 'default', factor_type: 'impact' as const, name: 'Availability', code: 'availability', weight: 1, sort_order: 3, is_active: true }
    ];
  }, [factors]);

  const calcNewRiskAverage = (factorMap: Record<string, number>, defs: RiskScoringFactor[]) => {
    if (defs.length === 0) return 3;
    let sum = 0;
    let totalWeight = 0;
    const isWeighted = activeMatrix?.factor_calculation_method === 'weighted_average';

    defs.forEach(f => {
      const val = factorMap[f.code] !== undefined ? factorMap[f.code] : 3;
      const w = isWeighted ? (f.weight || 1) : 1;
      sum += val * w;
      totalWeight += w;
    });

    const avg = totalWeight > 0 ? sum / totalWeight : 3;
    return parseFloat(avg.toFixed(2));
  };

  const newRiskLikelihoodAvg = useMemo(() => {
    return calcNewRiskAverage(riskForm.assessment?.inherent_factors || {}, likelihoodFactors);
  }, [riskForm.assessment?.inherent_factors, likelihoodFactors, activeMatrix]);

  const newRiskImpactAvg = useMemo(() => {
    return calcNewRiskAverage(riskForm.assessment?.inherent_factors || {}, impactFactors);
  }, [riskForm.assessment?.inherent_factors, impactFactors, activeMatrix]);

  const newRiskInherentScore = useMemo(() => {
    return parseFloat((newRiskLikelihoodAvg * newRiskImpactAvg).toFixed(2));
  }, [newRiskLikelihoodAvg, newRiskImpactAvg]);

  const getRatingForScore = (score: number) => {
    if (!activeMatrix) {
      if (score >= 15) return { label: 'Critical', color: 'bg-rose-500/20 text-rose-400 border-rose-500/40' };
      if (score >= 10) return { label: 'High', color: 'bg-amber-500/20 text-amber-400 border-amber-500/40' };
      if (score >= 5) return { label: 'Medium', color: 'bg-yellow-500/20 text-yellow-400 border-yellow-500/40' };
      return { label: 'Low', color: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40' };
    }
    const t = activeMatrix.score_thresholds;
    if (t.critical && score >= t.critical[0]) return { label: activeMatrix.rating_labels.critical || 'Critical', color: 'bg-rose-500/20 text-rose-400 border-rose-500/40' };
    if (t.high && score >= t.high[0]) return { label: activeMatrix.rating_labels.high || 'High', color: 'bg-amber-500/20 text-amber-400 border-amber-500/40' };
    if (t.medium && score >= t.medium[0]) return { label: activeMatrix.rating_labels.medium || 'Medium', color: 'bg-yellow-500/20 text-yellow-400 border-yellow-500/40' };
    return { label: activeMatrix.rating_labels.low || 'Low', color: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40' };
  };

  const handleOpenRiskDetail = async (risk: Risk) => {
    try {
      const fullRisk = await api.getRisk(risk.id);
      setSelectedRisk(fullRisk);
    } catch (err) {
      console.error('Failed to load full risk detail:', err);
    }
  };

  const handleCreateRisk = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        ...riskForm,
        assessment: {
          ...riskForm.assessment,
          inherent_likelihood: newRiskLikelihoodAvg,
          inherent_impact: newRiskImpactAvg
        }
      };
      await api.createRisk(payload);
      setIsNewRiskModalOpen(false);
      loadRiskData();
    } catch (err) {
      console.error('Failed to create risk:', err);
    }
  };

  const handleCreateDeviation = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createDeviation(deviationForm);
      setIsNewDeviationModalOpen(false);
      loadRiskData();
    } catch (err) {
      console.error('Failed to create deviation:', err);
      alert(err instanceof Error ? err.message : 'Failed to create risk exception');
    }
  };

  const [isEditRiskModalOpen, setIsEditRiskModalOpen] = useState(false);
  const [editingRisk, setEditingRisk] = useState<Risk | null>(null);

  const [isEditDeviationModalOpen, setIsEditDeviationModalOpen] = useState(false);
  const [editingDeviation, setEditingDeviation] = useState<RiskDeviation | null>(null);

  const [editRiskForm, setEditRiskForm] = useState<any>({
    risk_name: '',
    system_name: '',
    gar_number: '',
    risk_owner: '',
    category: 'infrastructure',
    team_department: '',
    risk_date: '',
    status: 'identified',
    description: ''
  });

  const [editDeviationForm, setEditDeviationForm] = useState<any>({
    deviation_code: '',
    system_name: '',
    business_unit: '',
    description: '',
    justification: '',
    deviated_requirement: '',
    risk_ids: [],
    compensating_measures: '',
    requested_start_date: '',
    expiry_date: '',
    approval_status: 'pending',
    status: 'active'
  });

  const handleOpenEditRisk = (risk: Risk) => {
    setEditingRisk(risk);
    setEditRiskForm({
      risk_name: risk.risk_name,
      system_name: risk.system_name,
      gar_number: risk.gar_number,
      risk_owner: risk.risk_owner,
      category: risk.category,
      team_department: risk.team_department,
      risk_date: risk.risk_date ? new Date(risk.risk_date).toISOString().split('T')[0] : '',
      status: risk.status,
      description: risk.description || ''
    });
    setIsEditRiskModalOpen(true);
  };

  const handleUpdateRisk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRisk) return;
    try {
      await api.updateRisk(editingRisk.id, editRiskForm);
      setIsEditRiskModalOpen(false);
      setEditingRisk(null);
      loadRiskData();
      if (selectedRisk && selectedRisk.id === editingRisk.id) {
        handleOpenRiskDetail(editingRisk);
      }
    } catch (err) {
      console.error('Failed to update risk:', err);
    }
  };

  const handleDeleteRisk = async (risk: Risk) => {
    if (!window.confirm(`Are you sure you want to delete risk "${risk.risk_code} - ${risk.risk_name}"?`)) return;
    try {
      await api.deleteRisk(risk.id);
      if (selectedRisk && selectedRisk.id === risk.id) {
        setSelectedRisk(null);
      }
      loadRiskData();
    } catch (err) {
      console.error('Failed to delete risk:', err);
      alert('Failed to delete risk');
    }
  };

  const handleOpenEditDeviation = (dev: RiskDeviation) => {
    setEditingDeviation(dev);
    setEditDeviationForm({
      deviation_code: dev.deviation_code,
      system_name: dev.system_name,
      business_unit: dev.business_unit,
      description: dev.description,
      justification: dev.justification,
      deviated_requirement: dev.deviated_requirement || '',
      risk_ids: dev.related_risks?.map((risk) => risk.id) || (dev.related_risk_id ? [dev.related_risk_id] : []),
      compensating_measures: dev.compensating_measures || '',
      requested_start_date: dev.requested_start_date ? new Date(dev.requested_start_date).toISOString().split('T')[0] : '',
      expiry_date: dev.expiry_date ? new Date(dev.expiry_date).toISOString().split('T')[0] : '',
      approval_status: dev.approval_status,
      status: dev.status
    });
    setIsEditDeviationModalOpen(true);
  };

  const handleUpdateDeviation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDeviation) return;
    try {
      await api.updateDeviation(editingDeviation.id, editDeviationForm);
      setIsEditDeviationModalOpen(false);
      setEditingDeviation(null);
      loadRiskData();
    } catch (err) {
      console.error('Failed to update deviation:', err);
    }
  };

  const handleDeleteDeviation = async (dev: RiskDeviation) => {
    if (!window.confirm(`Are you sure you want to delete risk exception "${dev.deviation_code} - ${dev.system_name}"?`)) return;
    try {
      await api.deleteDeviation(dev.id);
      loadRiskData();
    } catch (err) {
      console.error('Failed to delete deviation:', err);
      alert('Failed to delete risk exception');
    }
  };

  // Filter risks if cell selected on heatmap. Mirrors how RiskService.getDashboard places risks in
  // cells (closed risks excluded, unscored values default to 3, clamped to 1-5) so the rows shown
  // always match the number in the clicked cell.
  const heatmapLevel = (value: unknown) => Math.max(1, Math.min(5, Math.round(Number(value) || 3)));
  const filteredRisks = selectedCell
    ? risks.filter(r =>
        r.status !== 'closed' &&
        heatmapLevel(r.assessment?.current_likelihood) === selectedCell.likelihood &&
        heatmapLevel(r.assessment?.current_impact) === selectedCell.impact)
    : risks;

  const riskColumns: Column<Risk>[] = [
    { header: 'Risk ID', accessor: (r) => <span className="font-mono font-bold text-brand-400">{r.risk_code}</span>, sortable: true },
    { header: 'Risk Scenario', accessor: 'risk_name', sortable: true },
    { header: 'System / Asset', accessor: 'system_name', sortable: true },
    { header: 'GAR #', accessor: (r) => <span className="font-mono text-xs text-grc-400">{r.gar_number}</span>, sortable: true },
    { header: 'Owner', accessor: 'risk_owner', sortable: true },
    { header: 'Category', accessor: (r) => <span className="capitalize text-xs text-grc-300">{r.category}</span>, sortable: true },
    {
      header: 'Score & Rating',
      accessor: (r) => (
        <div className="flex items-center gap-2">
          <StatusBadge status={r.assessment?.current_rating || 'medium'} size="sm" />
          <span className="font-mono text-xs text-grc-400">({r.assessment?.current_score ?? '-'})</span>
        </div>
      ),
      sortable: true
    },
    { header: 'Status', accessor: (r) => <StatusBadge status={r.status} size="sm" />, sortable: true },
    {
      header: 'Actions',
      accessor: (r) => (
        <div className="flex items-center gap-1.5">
          <button
            onClick={(e) => {
              e.stopPropagation();
              handleOpenRiskDetail(r);
            }}
            className="px-2 py-1 rounded bg-grc-800 hover:bg-brand-600/30 text-brand-300 text-xs font-semibold flex items-center gap-1 border border-grc-700 hover:border-brand-500/50"
            title="View Details"
          >
            Detail <ChevronRight className="w-3 h-3" />
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              handleOpenEditRisk(r);
            }}
            className="ui-button ui-button-icon ui-button-warning"
            title="Edit Risk"
          >
            <Edit className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              handleDeleteRisk(r);
            }}
            className="ui-button ui-button-icon ui-button-danger"
            title="Delete Risk"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      )
    }
  ];

  const deviationColumns: Column<RiskDeviation>[] = [
    { header: 'Exception Code', accessor: (r) => <span className="font-mono font-bold text-brand-400">{r.deviation_code}</span>, sortable: true },
    { header: 'System', accessor: 'system_name', sortable: true },
    { header: 'Business Unit', accessor: 'business_unit', sortable: true },
    { header: 'Requestor', accessor: 'requestor_name', sortable: true },
    { header: 'Related Risks', accessor: (r) => <span className="text-xs text-grc-300">{r.related_risks?.length || 0} Risk{(r.related_risks?.length || 0) === 1 ? '' : 's'}</span>, sortable: true },
    { header: 'Highest Current Rating', accessor: (r) => r.highest_current_risk_rating ? <StatusBadge status={r.highest_current_risk_rating} size="sm" /> : <span className="text-xs text-grc-400">Not linked</span>, sortable: true },
    { header: 'Expiry Date', accessor: (r) => new Date(r.expiry_date).toLocaleDateString(), sortable: true },
    { header: 'Approval', accessor: (r) => <StatusBadge status={r.approval_status} size="sm" />, sortable: true },
    { header: 'Status', accessor: (r) => <StatusBadge status={r.status} size="sm" />, sortable: true },
    {
      header: 'Actions',
      accessor: (r) => (
        <div className="flex items-center gap-1.5">
          <button
            onClick={(e) => {
              e.stopPropagation();
              handleOpenEditDeviation(r);
            }}
            className="p-1.5 rounded bg-grc-800 hover:bg-amber-600/30 text-amber-300 text-xs border border-grc-700"
            title="Edit Exception"
          >
            <Edit className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              handleDeleteDeviation(r);
            }}
            className="p-1.5 rounded bg-grc-800 hover:bg-rose-600/30 text-rose-300 text-xs border border-grc-700"
            title="Delete Exception"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      )
    }
  ];

  return (
    <div className="p-8 space-y-8 max-w-[1600px] mx-auto animate-in fade-in duration-200">
      {/* Page actions */}
      {(activeTab === 'dashboard' || activeTab === 'register' || activeTab === 'exceptions') && <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-grc-700/80 pb-4">
        <div>
          <h3 className="font-bold text-base text-white">
            {activeTab === 'exceptions' ? 'Risk Exceptions' : activeTab === 'register' ? 'Enterprise Risk Register' : 'Risk Dashboard'}
          </h3>
          <p className="text-xs text-grc-400">
            {activeTab === 'exceptions'
              ? 'Approved, time-bound exceptions to policy or control requirements, with compensating measures.'
              : activeTab === 'register'
              ? 'All enterprise risk scenarios with inherent and current ratings, owners and treatment.'
              : 'Heat map and rating breakdown of active enterprise risks.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {activeTab === 'exceptions' ? (
            <button
              onClick={() => setIsNewDeviationModalOpen(true)}
              className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-md shadow-brand-600/25 transition-all"
            >
              <Plus className="w-4 h-4" /> Raise Risk Exception
            </button>
          ) : (
            <button
              onClick={() => setIsNewRiskModalOpen(true)}
              className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-md shadow-brand-600/25 transition-all"
            >
              <Plus className="w-4 h-4" /> New Risk Scenario
            </button>
          )}
        </div>
      </div>}

      {/* 1. Risk Dashboard */}
      {isLoading && activeTab !== 'scoring' && (
        <div className="p-8 rounded-2xl theme-bg-card theme-border border text-sm theme-text-secondary">Loading risk management data...</div>
      )}
      {loadError && !isLoading && activeTab !== 'scoring' && (
        <div className="p-5 rounded-2xl bg-rose-950/40 border border-rose-800/60 text-rose-300 text-sm flex items-center justify-between gap-4">
          <span>{loadError}</span>
          <button onClick={loadRiskData} className="px-3 py-1.5 rounded-lg bg-rose-900/50 border border-rose-700 text-xs font-semibold">Retry</button>
        </div>
      )}

      {activeTab === 'dashboard' && dashboardData && !loadError && (
        <div className="space-y-8">
          {/* Top KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricCard
              title="Critical Risks"
              value={dashboardData.by_rating?.critical || 0}
              subtitle="Score >= 20 on active matrix"
              icon={ShieldAlert}
              variant="danger"
            />
            <MetricCard
              title="High Risks"
              value={dashboardData.by_rating?.high || 0}
              subtitle="Score 10 - 19 on active matrix"
              icon={AlertTriangle}
              variant="warning"
            />
            <MetricCard
              title="Medium & Low"
              value={(dashboardData.by_rating?.medium || 0) + (dashboardData.by_rating?.low || 0)}
              subtitle="Managed within risk tolerance"
              icon={Check}
              variant="success"
            />
            <MetricCard
              title="Risk Posture Trend"
              value={dashboardData.trend?.posture.toUpperCase() || 'STABLE'}
              subtitle={dashboardData.trend?.description || 'Posture steady'}
              icon={dashboardData.trend?.posture === 'decreasing' ? TrendingDown : TrendingUp}
              variant={dashboardData.trend?.posture === 'decreasing' ? 'success' : 'brand'}
            />
          </div>

          {/* Interactive 5x5 Heatmap & Category Breakdown */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8">
              <RiskHeatMap
                heatmapData={dashboardData.heatmap || []}
                matrix={dashboardData.active_matrix}
                selectedCell={selectedCell}
                onSelectCell={setSelectedCell}
              />
            </div>

            <div className="lg:col-span-4 space-y-6">
              {/* Category Breakdown Card */}
              <div className="p-6 rounded-2xl bg-grc-900/60 border border-grc-700/80 backdrop-blur-sm space-y-4">
                <h3 className="font-bold text-base text-white">Risks by Category</h3>
                <div className="space-y-3">
                  {dashboardData.by_category?.map((cat: any) => (
                    <div key={cat.category} className="flex items-center justify-between text-xs">
                      <span className="text-grc-300 capitalize">{cat.category.replace(/_/g, ' ')}</span>
                      <span className="px-2.5 py-0.5 rounded-full bg-grc-800 text-white font-mono font-bold">
                        {cat.count}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Status Breakdown Card */}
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

          {/* Filtered Risk Scenarios Table */}
          <div className="space-y-4 pt-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base text-white">
                {selectedCell ? `Filtered Risks for Likelihood ${selectedCell.likelihood} × Impact ${selectedCell.impact}` : 'Enterprise Risk Register Overview'}
              </h3>
              {selectedCell && (
                <button
                  onClick={() => setSelectedCell(null)}
                  className="text-xs text-brand-400 hover:text-brand-300 font-semibold"
                >
                  Clear Heatmap Filter
                </button>
              )}
            </div>

            <DataTable
              columns={riskColumns}
              data={filteredRisks}
              searchPlaceholder="Search risks by name, asset, owner, GAR #..."
              searchKeys={['risk_name', 'system_name', 'risk_code', 'gar_number', 'risk_owner']}
              onRowClick={handleOpenRiskDetail}
            />
          </div>
        </div>
      )}

      {activeTab === 'assessments' && <RiskAssessmentsTab risks={risks} />}
      {activeTab === 'items' && <RiskItemsTab risks={risks} />}

      {/* Enterprise Risk Register */}
      {activeTab === 'register' && (
        <div className="space-y-4">
          <DataTable
            columns={riskColumns}
            data={risks}
            searchPlaceholder="Search risk register..."
            searchKeys={['risk_name', 'system_name', 'risk_code', 'gar_number', 'risk_owner', 'category']}
            onRowClick={handleOpenRiskDetail}
          />
        </div>
      )}

      {/* Risk Exceptions (stored as risk_deviations) */}
      {activeTab === 'exceptions' && (
        <div className="space-y-4">
          <DataTable
            columns={deviationColumns}
            data={deviations}
            searchPlaceholder="Search exceptions by code, system, BU, requestor..."
            searchKeys={['deviation_code', 'system_name', 'business_unit', 'requestor_name', 'description']}
          />
        </div>
      )}

      {activeTab === 'scoring' && isLoading && (
        <div className="p-8 rounded-xl theme-bg-card theme-border border text-sm theme-text-secondary">Loading scoring configuration...</div>
      )}
      {activeTab === 'scoring' && loadError && !isLoading && (
        <div className="p-5 rounded-xl bg-rose-950/40 border border-rose-800/60 text-rose-300 text-sm flex items-center justify-between gap-4">
          <span>Unable to load scoring configuration.</span>
          <button onClick={loadRiskData} className="px-3 py-1.5 rounded-lg bg-rose-900/50 border border-rose-700 text-xs font-semibold">Retry</button>
        </div>
      )}
      {activeTab === 'scoring' && !isLoading && !loadError && (
        <ScoringMatrixConfiguration
          matrix={activeMatrix}
          onSave={async (data) => {
            await api.saveScoringMatrix(data);
            await loadRiskData();
          }}
        />
      )}

      {/* Section-Based Risk Detail Modal (Assessment with 1-5 factors, Treatment, Remarks) */}
      {selectedRisk && (
        <RiskDetailModal
          isOpen={!!selectedRisk}
          risk={selectedRisk}
          matrix={activeMatrix}
          factors={factors}
          onClose={() => setSelectedRisk(null)}
          onRiskUpdated={async () => {
            if (selectedRisk) {
              const updated = await api.getRisk(selectedRisk.id);
              setSelectedRisk(updated);
            }
            loadRiskData();
          }}
          onEditFullRisk={(r) => handleOpenEditRisk(r)}
          onDeleteRisk={(r) => handleDeleteRisk(r)}
        />
      )}

      {/* New Risk Scenario Modal */}
      <Modal
        isOpen={isNewRiskModalOpen}
        onClose={() => setIsNewRiskModalOpen(false)}
        title="Create New Risk Scenario"
        subtitle="Log risk scenario, inherent likelihood & impact, and treatment strategy"
        maxWidth="2xl"
      >
        <form onSubmit={handleCreateRisk} className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Risk ID</label>
              <div className="w-full p-2.5 bg-grc-800/60 border border-grc-700 rounded-xl text-grc-400 font-mono">Auto-generated</div>
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">GAR Ref #</label>
              <input
                type="text"
                required
                value={riskForm.gar_number}
                onChange={(e) => setRiskForm({ ...riskForm, gar_number: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Risk Scenario Name</label>
            <input
              type="text"
              required
              value={riskForm.risk_name}
              onChange={(e) => setRiskForm({ ...riskForm, risk_name: e.target.value })}
              placeholder="e.g. Ransomware Infection via Phishing Vector"
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">System / Asset</label>
              <input
                type="text"
                required
                value={riskForm.system_name}
                onChange={(e) => setRiskForm({ ...riskForm, system_name: e.target.value })}
                placeholder="e.g. AWS Core Banking API"
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Category</label>
              <select
                value={riskForm.category}
                onChange={(e) => setRiskForm({ ...riskForm, category: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              >
                <option value="infrastructure">Infrastructure</option>
                <option value="application">Application</option>
                <option value="data_privacy">Data Privacy</option>
                <option value="third_party">Third Party</option>
                <option value="compliance">Compliance</option>
                <option value="operational">Operational</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Risk Owner</label>
              <input
                type="text"
                required
                value={riskForm.risk_owner}
                onChange={(e) => setRiskForm({ ...riskForm, risk_owner: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Team / Department</label>
              <input
                type="text"
                required
                value={riskForm.team_department}
                onChange={(e) => setRiskForm({ ...riskForm, team_department: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
          </div>

          {/* Flexible Sub-factor Scoring Architecture (1-5 Scale) */}
          <div className="p-4 rounded-xl bg-grc-950 border border-grc-800 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-grc-800">
              <span className="text-xs font-semibold uppercase tracking-wider text-grc-300">
                Inherent Risk Scoring (Sub-Factors 1-5)
              </span>
              <span className="text-[11px] text-grc-400">
                Method: <strong className="text-grc-200">{activeMatrix?.factor_calculation_method === 'weighted_average' ? 'Weighted Average' : 'Equal Average'}</strong>
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Likelihood Sub-Factors */}
              <div className="space-y-2">
                <span className="block text-[11px] font-bold text-sky-400 uppercase tracking-wide">
                  Likelihood Factors (1 - 5)
                </span>
                {displayedLikelihoodFactors.map(f => {
                  const currentVal = riskForm.assessment?.inherent_factors?.[f.code] ?? 3;
                  return (
                    <div key={f.code} className="flex items-center justify-between p-2 rounded-lg bg-grc-900 border border-grc-800">
                      <div>
                        <div className="font-medium text-white text-xs">{f.name}</div>
                        {activeMatrix?.factor_calculation_method === 'weighted_average' && (
                          <span className="text-[10px] text-grc-400">Weight: {f.weight}x</span>
                        )}
                      </div>
                      <div className="flex gap-1">
                        {[1, 2, 3, 4, 5].map(val => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => setRiskForm((prev: any) => ({
                              ...prev,
                              assessment: {
                                ...prev.assessment,
                                inherent_factors: {
                                  ...(prev.assessment?.inherent_factors || {}),
                                  [f.code]: val
                                }
                              }
                            }))}
                            className={`w-7 h-7 rounded text-xs font-bold transition-all ${
                              currentVal === val
                                ? 'bg-sky-500 text-white shadow-lg shadow-sky-500/25 scale-105'
                                : 'bg-grc-800 text-grc-400 hover:bg-grc-700 hover:text-white'
                            }`}
                          >
                            {val}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Impact Sub-Factors */}
              <div className="space-y-2">
                <span className="block text-[11px] font-bold text-rose-400 uppercase tracking-wide">
                  Impact Factors (1 - 5)
                </span>
                {impactFactors.map(f => {
                  const currentVal = riskForm.assessment?.inherent_factors?.[f.code] ?? 4;
                  return (
                    <div key={f.code} className="flex items-center justify-between p-2 rounded-lg bg-grc-900 border border-grc-800">
                      <div>
                        <div className="font-medium text-white text-xs">{f.name}</div>
                        {activeMatrix?.factor_calculation_method === 'weighted_average' && (
                          <span className="text-[10px] text-grc-400">Weight: {f.weight}x</span>
                        )}
                      </div>
                      <div className="flex gap-1">
                        {[1, 2, 3, 4, 5].map(val => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => setRiskForm((prev: any) => ({
                              ...prev,
                              assessment: {
                                ...prev.assessment,
                                inherent_factors: {
                                  ...(prev.assessment?.inherent_factors || {}),
                                  [f.code]: val
                                }
                              }
                            }))}
                            className={`w-7 h-7 rounded text-xs font-bold transition-all ${
                              currentVal === val
                                ? 'bg-rose-500 text-white shadow-lg shadow-rose-500/25 scale-105'
                                : 'bg-grc-800 text-grc-400 hover:bg-grc-700 hover:text-white'
                            }`}
                          >
                            {val}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Read-Only Live Calculation Bar */}
            <div className="grid grid-cols-4 gap-2 pt-2 border-t border-grc-800 text-center">
              <div className="p-2 rounded-lg bg-grc-900/80 border border-grc-800">
                <span className="block text-[10px] uppercase text-grc-400">Calculated Likelihood</span>
                <span className="text-sm font-bold text-sky-400 font-mono">{newRiskLikelihoodAvg}</span>
                <span className="block text-[9px] text-grc-500">Read-only avg</span>
              </div>
              <div className="p-2 rounded-lg bg-grc-900/80 border border-grc-800">
                <span className="block text-[10px] uppercase text-grc-400">Calculated Impact</span>
                <span className="text-sm font-bold text-rose-400 font-mono">{newRiskImpactAvg}</span>
                <span className="block text-[9px] text-grc-500">Read-only avg</span>
              </div>
              <div className="p-2 rounded-lg bg-grc-900/80 border border-grc-800">
                <span className="block text-[10px] uppercase text-grc-400">Inherent Score</span>
                <span className="text-sm font-bold text-amber-400 font-mono">{newRiskInherentScore}</span>
                <span className="block text-[9px] text-grc-500">L × I</span>
              </div>
              <div className="p-2 rounded-lg bg-grc-900/80 border border-grc-800 flex flex-col justify-center items-center">
                <span className="block text-[10px] uppercase text-grc-400 mb-0.5">Rating Rating</span>
                {(() => {
                  const r = getRatingForScore(newRiskInherentScore);
                  return (
                    <span className={`px-2 py-0.5 rounded text-[11px] font-bold border ${r.color}`}>
                      {r.label}
                    </span>
                  );
                })()}
              </div>
            </div>
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Description</label>
            <textarea
              rows={3}
              required
              value={riskForm.description}
              onChange={(e) => setRiskForm({ ...riskForm, description: e.target.value })}
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setIsNewRiskModalOpen(false)}
              className="px-4 py-2 rounded-xl bg-grc-800 text-grc-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white font-semibold"
            >
              Create Risk Scenario
            </button>
          </div>
        </form>
      </Modal>

      {/* New Risk Exception Modal */}
      <Modal
        isOpen={isNewDeviationModalOpen}
        onClose={() => setIsNewDeviationModalOpen(false)}
        title="Raise Risk Exception Request"
        subtitle="Submit technical exemption request with compensating measures"
        maxWidth="2xl"
      >
        <form onSubmit={handleCreateDeviation} className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Exception Code</label>
              <input
                type="text"
                readOnly
                value="Generated when the exception is submitted"
                className="w-full p-2.5 bg-grc-900/70 border border-grc-700 rounded-xl text-grc-400 font-mono cursor-not-allowed"
              />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Business Unit</label>
              <input
                type="text"
                required
                value={deviationForm.business_unit}
                onChange={(e) => setDeviationForm({ ...deviationForm, business_unit: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Target System</label>
            <input
              type="text"
              required
              value={deviationForm.system_name}
              onChange={(e) => setDeviationForm({ ...deviationForm, system_name: e.target.value })}
              placeholder="e.g. Legacy Batch Settlement Oracle DB"
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Description of Non-Compliance</label>
            <textarea
              rows={2}
              required
              value={deviationForm.description}
              onChange={(e) => setDeviationForm({ ...deviationForm, description: e.target.value })}
              placeholder="Detail policy or technical control exemption sought..."
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Business Justification</label>
            <textarea
              rows={2}
              required
              value={deviationForm.justification}
              onChange={(e) => setDeviationForm({ ...deviationForm, justification: e.target.value })}
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Deviated Requirement / Control</label>
            <textarea
              rows={2}
              required
              value={deviationForm.deviated_requirement}
              onChange={(e) => setDeviationForm({ ...deviationForm, deviated_requirement: e.target.value })}
              placeholder="e.g. Privileged administrative access must use MFA."
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Compensating Controls & Measures</label>
            <textarea
              rows={2}
              required
              value={deviationForm.compensating_measures}
              onChange={(e) => setDeviationForm({ ...deviationForm, compensating_measures: e.target.value })}
              placeholder="Dedicated isolated subnet, hardware token, jumpbox..."
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Related Risk Scenarios</label>
            <div className="max-h-36 overflow-y-auto space-y-1.5 p-2.5 bg-grc-800 border border-grc-700 rounded-xl">
              {risks.map((risk) => (
                <label key={risk.id} className="flex items-center justify-between gap-3 text-xs text-grc-200 cursor-pointer">
                  <span><span className="font-mono text-brand-300">{risk.risk_code}</span> {risk.risk_name}</span>
                  <input type="checkbox" checked={deviationForm.risk_ids.includes(risk.id)} onChange={() => setDeviationForm({ ...deviationForm, risk_ids: deviationForm.risk_ids.includes(risk.id) ? deviationForm.risk_ids.filter((id: string) => id !== risk.id) : [...deviationForm.risk_ids, risk.id] })} />
                </label>
              ))}
            </div>
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Expiration Date</label>
            <input type="date" required value={deviationForm.expiry_date} onChange={(e) => setDeviationForm({ ...deviationForm, expiry_date: e.target.value })} className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white" />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setIsNewDeviationModalOpen(false)}
              className="px-4 py-2 rounded-xl bg-grc-800 text-grc-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white font-semibold"
            >
              Submit Deviation Request
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit Risk Modal */}
      <Modal
        isOpen={isEditRiskModalOpen && !!editingRisk}
        onClose={() => {
          setIsEditRiskModalOpen(false);
          setEditingRisk(null);
        }}
        title={`Edit Risk Scenario: ${editingRisk?.risk_code || ''}`}
        subtitle="Update scenario name, asset, category, owner, and lifecycle status"
        maxWidth="2xl"
      >
        <form onSubmit={handleUpdateRisk} className="space-y-4 text-xs">
          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Risk Scenario Title</label>
            <input
              type="text"
              required
              value={editRiskForm.risk_name}
              onChange={(e) => setEditRiskForm({ ...editRiskForm, risk_name: e.target.value })}
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Impacted Asset / System</label>
              <input
                type="text"
                required
                value={editRiskForm.system_name}
                onChange={(e) => setEditRiskForm({ ...editRiskForm, system_name: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">GAR Number</label>
              <input
                type="text"
                required
                value={editRiskForm.gar_number}
                onChange={(e) => setEditRiskForm({ ...editRiskForm, gar_number: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Risk Owner</label>
              <input
                type="text"
                required
                value={editRiskForm.risk_owner}
                onChange={(e) => setEditRiskForm({ ...editRiskForm, risk_owner: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Team / Department</label>
              <input
                type="text"
                required
                value={editRiskForm.team_department}
                onChange={(e) => setEditRiskForm({ ...editRiskForm, team_department: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Category</label>
              <select
                value={editRiskForm.category}
                onChange={(e) => setEditRiskForm({ ...editRiskForm, category: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              >
                <option value="infrastructure">Infrastructure</option>
                <option value="application">Application</option>
                <option value="data_privacy">Data Privacy</option>
                <option value="vendor">Vendor / Third Party</option>
                <option value="compliance">Compliance</option>
                <option value="operational">Operational</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Identification Date</label>
              <input
                type="date"
                required
                value={editRiskForm.risk_date}
                onChange={(e) => setEditRiskForm({ ...editRiskForm, risk_date: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Status</label>
              <select
                value={editRiskForm.status}
                onChange={(e) => setEditRiskForm({ ...editRiskForm, status: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              >
                <option value="identified">Identified</option>
                <option value="assessed">Assessed</option>
                <option value="mitigated">Mitigated</option>
                <option value="accepted">Accepted</option>
                <option value="closed">Closed</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Risk Description & Threat Event</label>
            <textarea
              rows={3}
              value={editRiskForm.description}
              onChange={(e) => setEditRiskForm({ ...editRiskForm, description: e.target.value })}
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setIsEditRiskModalOpen(false);
                setEditingRisk(null);
              }}
              className="px-4 py-2 rounded-xl bg-grc-800 text-grc-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white font-semibold"
            >
              Save Risk Changes
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit Risk Exception Modal */}
      <Modal
        isOpen={isEditDeviationModalOpen && !!editingDeviation}
        onClose={() => {
          setIsEditDeviationModalOpen(false);
          setEditingDeviation(null);
        }}
        title={`Edit Risk Exception: ${editingDeviation?.deviation_code || ''}`}
        subtitle="Update justification, approval status, compensating measures, and expiration"
        maxWidth="2xl"
      >
        <form onSubmit={handleUpdateDeviation} className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Impacted System / Asset</label>
              <input
                type="text"
                required
                value={editDeviationForm.system_name}
                onChange={(e) => setEditDeviationForm({ ...editDeviationForm, system_name: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Business Unit</label>
              <input
                type="text"
                required
                value={editDeviationForm.business_unit}
                onChange={(e) => setEditDeviationForm({ ...editDeviationForm, business_unit: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Exception Reason / Policy Requirement Not Met</label>
            <textarea
              rows={2}
              required
              value={editDeviationForm.description}
              onChange={(e) => setEditDeviationForm({ ...editDeviationForm, description: e.target.value })}
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Technical / Operational Justification</label>
            <textarea
              rows={2}
              required
              value={editDeviationForm.justification}
              onChange={(e) => setEditDeviationForm({ ...editDeviationForm, justification: e.target.value })}
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Deviated Requirement / Control</label>
            <textarea rows={2} required value={editDeviationForm.deviated_requirement} onChange={(e) => setEditDeviationForm({ ...editDeviationForm, deviated_requirement: e.target.value })} className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white" />
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Compensating Security Controls</label>
            <textarea
              rows={2}
              required
              value={editDeviationForm.compensating_measures}
              onChange={(e) => setEditDeviationForm({ ...editDeviationForm, compensating_measures: e.target.value })}
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Related Risk Scenarios</label>
            <div className="max-h-36 overflow-y-auto space-y-1.5 p-2.5 bg-grc-800 border border-grc-700 rounded-xl">
              {risks.map((risk) => (
                <label key={risk.id} className="flex items-center justify-between gap-3 text-xs text-grc-200 cursor-pointer">
                  <span><span className="font-mono text-brand-300">{risk.risk_code}</span> {risk.risk_name}</span>
                  <input type="checkbox" checked={editDeviationForm.risk_ids.includes(risk.id)} onChange={() => setEditDeviationForm({ ...editDeviationForm, risk_ids: editDeviationForm.risk_ids.includes(risk.id) ? editDeviationForm.risk_ids.filter((id: string) => id !== risk.id) : [...editDeviationForm.risk_ids, risk.id] })} />
                </label>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Approval Status</label>
              <select
                value={editDeviationForm.approval_status}
                onChange={(e) => setEditDeviationForm({ ...editDeviationForm, approval_status: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              >
                <option value="pending">Pending</option>
                <option value="approved">Approved</option>
                <option value="rejected">Rejected</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Expiration Date</label>
              <input
                type="date"
                required
                value={editDeviationForm.expiry_date}
                onChange={(e) => setEditDeviationForm({ ...editDeviationForm, expiry_date: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setIsEditDeviationModalOpen(false);
                setEditingDeviation(null);
              }}
              className="px-4 py-2 rounded-xl bg-grc-800 text-grc-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white font-semibold"
            >
              Save Deviation Changes
            </button>
          </div>
        </form>
      </Modal>

    </div>
  );
};
