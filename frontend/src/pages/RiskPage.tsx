import React, { useState, useEffect } from 'react';
import { 
  AlertTriangle, 
  Plus, 
  Settings, 
  TrendingDown, 
  TrendingUp, 
  Minus, 
  MessageSquare, 
  FileCheck, 
  Check, 
  X, 
  ExternalLink,
  ChevronRight,
  ShieldAlert,
  Send,
  Edit,
  Trash2
} from 'lucide-react';
import { MetricCard } from '../components/common/MetricCard';
import { DataTable, Column } from '../components/common/DataTable';
import { StatusBadge } from '../components/common/StatusBadge';
import { Modal } from '../components/common/Modal';
import { RiskHeatMap } from '../components/risk/RiskHeatMap';
import { MatrixEditorModal } from '../components/risk/MatrixEditorModal';
import { api } from '../services/api';
import { Risk, RiskDeviation, RiskScoringMatrix } from '../types';
import { useAuth } from '../contexts/AuthContext';

export const RiskPage: React.FC = () => {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<'dashboard' | 'register' | 'deviations'>('dashboard');

  const [dashboardData, setDashboardData] = useState<any>(null);
  const [risks, setRisks] = useState<Risk[]>([]);
  const [deviations, setDeviations] = useState<RiskDeviation[]>([]);
  const [activeMatrix, setActiveMatrix] = useState<RiskScoringMatrix | null>(null);

  const [selectedCell, setSelectedCell] = useState<{ likelihood: number; impact: number } | null>(null);
  const [selectedRisk, setSelectedRisk] = useState<Risk | null>(null);
  const [riskDetailTab, setRiskDetailTab] = useState<'assessment' | 'treatment' | 'remarks'>('assessment');

  const [isNewRiskModalOpen, setIsNewRiskModalOpen] = useState(false);
  const [isMatrixEditorOpen, setIsMatrixEditorOpen] = useState(false);
  const [isNewDeviationModalOpen, setIsNewDeviationModalOpen] = useState(false);

  // New Risk Form
  const [riskForm, setRiskForm] = useState<any>({
    risk_code: 'RSK-2026-004',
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
      existing_measures: '',
      current_likelihood: 2,
      current_impact: 3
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

  // Remarks Form
  const [newRemarkText, setNewRemarkText] = useState('');
  const [newRemarkType, setNewRemarkType] = useState<'c_and_g' | 'bu'>('c_and_g');

  // New Deviation Form
  const [deviationForm, setDeviationForm] = useState<any>({
    deviation_code: 'DEV-2026-003',
    system_name: '',
    business_unit: 'Financial Technology',
    description: '',
    justification: '',
    risk_rating: 'medium',
    compensating_measures: '',
    requested_start_date: new Date().toISOString().split('T')[0],
    expiry_date: new Date(Date.now() + 90 * 24 * 3600 * 1000).toISOString().split('T')[0]
  });

  const loadRiskData = async () => {
    try {
      const [dashRes, risksRes, matrixRes, devRes] = await Promise.all([
        api.getRiskDashboard(),
        api.getRisks(),
        api.getActiveMatrix(),
        api.getDeviations()
      ]);
      setDashboardData(dashRes);
      setRisks(risksRes.risks || []);
      setActiveMatrix(matrixRes);
      setDeviations(devRes.deviations || []);
    } catch (err) {
      console.error('Failed to load risk data:', err);
    }
  };

  useEffect(() => {
    loadRiskData();
  }, []);

  const handleOpenRiskDetail = async (risk: Risk) => {
    try {
      const fullRisk = await api.getRisk(risk.id);
      setSelectedRisk(fullRisk);
      setRiskDetailTab('assessment');
    } catch (err) {
      console.error('Failed to load full risk detail:', err);
    }
  };

  const handleCreateRisk = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createRisk(riskForm);
      setIsNewRiskModalOpen(false);
      loadRiskData();
    } catch (err) {
      console.error('Failed to create risk:', err);
    }
  };

  const handleAddRemark = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRisk || !newRemarkText.trim()) return;
    try {
      await api.addRiskRemark(selectedRisk.id, newRemarkType, newRemarkText);
      setNewRemarkText('');
      const updated = await api.getRisk(selectedRisk.id);
      setSelectedRisk(updated);
    } catch (err) {
      console.error('Failed to add remark:', err);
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
    risk_rating: 'medium',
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
      risk_rating: dev.risk_rating,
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
    if (!window.confirm(`Are you sure you want to delete deviation "${dev.deviation_code} - ${dev.system_name}"?`)) return;
    try {
      await api.deleteDeviation(dev.id);
      loadRiskData();
    } catch (err) {
      console.error('Failed to delete deviation:', err);
      alert('Failed to delete deviation');
    }
  };

  // Filter risks if cell selected on heatmap
  const filteredRisks = selectedCell
    ? risks.filter(r => r.assessment?.current_likelihood === selectedCell.likelihood && r.assessment?.current_impact === selectedCell.impact)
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
            className="p-1.5 rounded bg-grc-800 hover:bg-amber-600/30 text-amber-300 text-xs border border-grc-700"
            title="Edit Risk"
          >
            <Edit className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              handleDeleteRisk(r);
            }}
            className="p-1.5 rounded bg-grc-800 hover:bg-rose-600/30 text-rose-300 text-xs border border-grc-700"
            title="Delete Risk"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      )
    }
  ];

  const deviationColumns: Column<RiskDeviation>[] = [
    { header: 'Deviation Code', accessor: (r) => <span className="font-mono font-bold text-brand-400">{r.deviation_code}</span>, sortable: true },
    { header: 'System', accessor: 'system_name', sortable: true },
    { header: 'Business Unit', accessor: 'business_unit', sortable: true },
    { header: 'Requestor', accessor: 'requestor_name', sortable: true },
    { header: 'Risk Rating', accessor: (r) => <StatusBadge status={r.risk_rating} size="sm" />, sortable: true },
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
            title="Edit Deviation"
          >
            <Edit className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              handleDeleteDeviation(r);
            }}
            className="p-1.5 rounded bg-grc-800 hover:bg-rose-600/30 text-rose-300 text-xs border border-grc-700"
            title="Delete Deviation"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      )
    }
  ];

  return (
    <div className="p-8 space-y-8 max-w-[1600px] mx-auto animate-in fade-in duration-200">
      {/* Header Actions & Sub-Navigation */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-grc-700/80 pb-4">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setActiveTab('dashboard')}
            className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all ${
              activeTab === 'dashboard'
                ? 'bg-brand-600 text-white shadow-md shadow-brand-600/25'
                : 'text-grc-400 hover:text-white hover:bg-grc-800'
            }`}
          >
            Risk Dashboard & 5x5 Heatmap
          </button>
          <button
            onClick={() => setActiveTab('register')}
            className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all ${
              activeTab === 'register'
                ? 'bg-brand-600 text-white shadow-md shadow-brand-600/25'
                : 'text-grc-400 hover:text-white hover:bg-grc-800'
            }`}
          >
            Risk Register ({risks.length})
          </button>
          <button
            onClick={() => setActiveTab('deviations')}
            className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all ${
              activeTab === 'deviations'
                ? 'bg-brand-600 text-white shadow-md shadow-brand-600/25'
                : 'text-grc-400 hover:text-white hover:bg-grc-800'
            }`}
          >
            Risk Deviations ({deviations.length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setIsMatrixEditorOpen(true)}
            className="px-3.5 py-2 rounded-xl bg-grc-800 hover:bg-grc-700 text-grc-200 text-xs font-semibold flex items-center gap-1.5 border border-grc-700 transition-colors"
          >
            <Settings className="w-4 h-4 text-brand-400" /> Scoring Matrix
          </button>

          {activeTab === 'deviations' ? (
            <button
              onClick={() => setIsNewDeviationModalOpen(true)}
              className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-md shadow-brand-600/25 transition-all"
            >
              <Plus className="w-4 h-4" /> Raise Risk Deviation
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
      </div>

      {/* 1. Risk Dashboard */}
      {activeTab === 'dashboard' && dashboardData && (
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
                {selectedCell ? `Filtered Risks for Likelihood ${selectedCell.likelihood} × Impact ${selectedCell.impact}` : 'Active Risk Register Overview'}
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

      {/* 2. Full Risk Register */}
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

      {/* 3. Risk Deviations */}
      {activeTab === 'deviations' && (
        <div className="space-y-4">
          <DataTable
            columns={deviationColumns}
            data={deviations}
            searchPlaceholder="Search deviations by code, system, BU, requestor..."
            searchKeys={['deviation_code', 'system_name', 'business_unit', 'requestor_name', 'description']}
          />
        </div>
      )}

      {/* Risk Detail Modal with 3 Tabs: Assessment, Treatment, Remarks */}
      {selectedRisk && (
        <Modal
          isOpen={!!selectedRisk}
          onClose={() => setSelectedRisk(null)}
          title={`Risk Detail: ${selectedRisk.risk_code} - ${selectedRisk.risk_name}`}
          subtitle={`System: ${selectedRisk.system_name} • Owner: ${selectedRisk.risk_owner} • GAR Ref: ${selectedRisk.gar_number}`}
          maxWidth="4xl"
          footer={
            <div className="flex items-center justify-between w-full">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    const risk = selectedRisk;
                    handleOpenEditRisk(risk);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 border border-amber-500/40 text-xs font-semibold flex items-center gap-1.5"
                >
                  <Edit className="w-3.5 h-3.5" /> Edit Risk
                </button>
                <button
                  onClick={() => {
                    const risk = selectedRisk;
                    handleDeleteRisk(risk);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 border border-rose-500/40 text-xs font-semibold flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete Risk
                </button>
              </div>
              <button
                onClick={() => setSelectedRisk(null)}
                className="px-4 py-2 rounded-xl bg-grc-800 hover:bg-grc-700 text-grc-200 text-xs font-semibold"
              >
                Close Detail
              </button>
            </div>
          }
        >
          <div className="space-y-6 text-sm">
            {/* Compact Header Summary Card */}
            <div className="p-4 rounded-xl bg-grc-950 border border-grc-800 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <span className="text-grc-400 block mb-1">Current Risk Rating</span>
                <StatusBadge status={selectedRisk.assessment?.current_rating || 'medium'} size="sm" />
              </div>
              <div>
                <span className="text-grc-400 block mb-1">GAR Number</span>
                <span className="font-mono font-bold text-white">{selectedRisk.gar_number}</span>
              </div>
              <div>
                <span className="text-grc-400 block mb-1">Category & Team</span>
                <span className="text-white capitalize">{selectedRisk.category} ({selectedRisk.team_department})</span>
              </div>
              <div>
                <span className="text-grc-400 block mb-1">Status</span>
                <StatusBadge status={selectedRisk.status} size="sm" />
              </div>
            </div>

            {/* Sub-tabs: Assessment, Treatment, Remarks */}
            <div className="flex items-center gap-2 border-b border-grc-700 pb-2">
              <button
                onClick={() => setRiskDetailTab('assessment')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  riskDetailTab === 'assessment'
                    ? 'bg-brand-600 text-white'
                    : 'text-grc-400 hover:text-white'
                }`}
              >
                1. Assessment (Matrix Scores)
              </button>
              <button
                onClick={() => setRiskDetailTab('treatment')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  riskDetailTab === 'treatment'
                    ? 'bg-brand-600 text-white'
                    : 'text-grc-400 hover:text-white'
                }`}
              >
                2. Treatment & Remediation
              </button>
              <button
                onClick={() => setRiskDetailTab('remarks')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  riskDetailTab === 'remarks'
                    ? 'bg-brand-600 text-white'
                    : 'text-grc-400 hover:text-white'
                }`}
              >
                3. Remarks History ({selectedRisk.comments?.length || 0})
              </button>
            </div>

            {/* Tab 1: Assessment */}
            {riskDetailTab === 'assessment' && (
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Inherent Score Card */}
                  <div className="p-4 rounded-xl bg-grc-800/60 border border-grc-700 space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="font-bold text-white text-xs uppercase tracking-wider">Inherent Risk (Uncontrolled)</h4>
                      <StatusBadge status={selectedRisk.assessment?.inherent_rating || 'high'} size="sm" />
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="p-2 rounded bg-grc-900 border border-grc-800">
                        <span className="text-[10px] text-grc-400 block">Likelihood</span>
                        <span className="text-base font-bold text-white">{selectedRisk.assessment?.inherent_likelihood || 3}</span>
                      </div>
                      <div className="p-2 rounded bg-grc-900 border border-grc-800">
                        <span className="text-[10px] text-grc-400 block">Impact</span>
                        <span className="text-base font-bold text-white">{selectedRisk.assessment?.inherent_impact || 4}</span>
                      </div>
                      <div className="p-2 rounded bg-grc-900 border border-grc-800">
                        <span className="text-[10px] text-grc-400 block">Inherent Score</span>
                        <span className="text-base font-bold text-brand-400">{selectedRisk.assessment?.inherent_score || 12}</span>
                      </div>
                    </div>
                  </div>

                  {/* Current Residual Score Card */}
                  <div className="p-4 rounded-xl bg-grc-800/60 border border-grc-700 space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="font-bold text-white text-xs uppercase tracking-wider">Current Posture (With Controls)</h4>
                      <StatusBadge status={selectedRisk.assessment?.current_rating || 'medium'} size="sm" />
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="p-2 rounded bg-grc-900 border border-grc-800">
                        <span className="text-[10px] text-grc-400 block">Likelihood</span>
                        <span className="text-base font-bold text-white">{selectedRisk.assessment?.current_likelihood || 2}</span>
                      </div>
                      <div className="p-2 rounded bg-grc-900 border border-grc-800">
                        <span className="text-[10px] text-grc-400 block">Impact</span>
                        <span className="text-base font-bold text-white">{selectedRisk.assessment?.current_impact || 3}</span>
                      </div>
                      <div className="p-2 rounded bg-grc-900 border border-grc-800">
                        <span className="text-[10px] text-grc-400 block">Current Score</span>
                        <span className="text-base font-bold text-brand-400">{selectedRisk.assessment?.current_score || 6}</span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-grc-950 border border-grc-800 space-y-1">
                  <span className="font-semibold text-grc-300 block">Existing Compensating & Protective Measures:</span>
                  <p className="text-grc-200 leading-relaxed">
                    {selectedRisk.assessment?.existing_measures || 'Standard corporate endpoint protection and perimeter firewalls active.'}
                  </p>
                </div>
              </div>
            )}

            {/* Tab 2: Treatment */}
            {riskDetailTab === 'treatment' && (
              <div className="space-y-4 text-xs">
                <div className="p-4 rounded-xl bg-grc-800/60 border border-grc-700 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white uppercase tracking-wider">Treatment Strategy</span>
                    <span className="px-3 py-1 rounded-full bg-brand-500/20 text-brand-300 border border-brand-500/30 uppercase font-mono font-semibold">
                      {selectedRisk.treatment?.treatment_strategy || 'Mitigate'}
                    </span>
                  </div>

                  <div className="space-y-1">
                    <span className="font-semibold text-grc-300 block">Detailed Treatment Plan:</span>
                    <p className="text-grc-200 leading-relaxed bg-grc-900 p-3 rounded-lg border border-grc-800">
                      {selectedRisk.treatment?.treatment_plan || 'No detailed treatment plan entered yet.'}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-3 pt-2">
                    <div className="p-2.5 rounded-lg bg-grc-900 border border-grc-800">
                      <span className="text-grc-400 block mb-0.5">Target Remediation Date</span>
                      <span className="font-semibold text-white font-mono">
                        {selectedRisk.treatment?.remediation_date ? new Date(selectedRisk.treatment.remediation_date).toLocaleDateString() : 'Unassigned'}
                      </span>
                    </div>
                    <div className="p-2.5 rounded-lg bg-grc-900 border border-grc-800">
                      <span className="text-grc-400 block mb-0.5">Treatment Execution Progress</span>
                      <div className="flex items-center gap-2 mt-1">
                        <div className="flex-1 bg-grc-800 rounded-full h-2 overflow-hidden">
                          <div
                            className="bg-brand-500 h-full rounded-full"
                            style={{ width: `${selectedRisk.treatment?.progress_percent || 0}%` }}
                          />
                        </div>
                        <span className="font-mono font-bold text-white">{selectedRisk.treatment?.progress_percent || 0}%</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Tab 3: Remarks (C&G vs BU History) */}
            {riskDetailTab === 'remarks' && (
              <div className="space-y-4 text-xs">
                {/* Remarks Timeline */}
                <div className="space-y-3 max-h-60 overflow-y-auto pr-1">
                  {(!selectedRisk.comments || selectedRisk.comments.length === 0) ? (
                    <div className="py-8 text-center text-grc-400">No remarks or discussions logged yet.</div>
                  ) : (
                    selectedRisk.comments.map((c) => (
                      <div
                        key={c.id}
                        className={`p-3 rounded-xl border ${
                          c.comment_type === 'c_and_g'
                            ? 'bg-blue-950/20 border-blue-800/40 text-blue-200'
                            : 'bg-emerald-950/20 border-emerald-800/40 text-emerald-200'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <span className="font-bold text-white flex items-center gap-1.5">
                            {c.comment_type === 'c_and_g' ? '🛡️ C&G Governance' : '💻 Business Unit'} — {c.user_name}
                          </span>
                          <span className="text-[10px] text-grc-400 font-mono">
                            {new Date(c.created_at).toLocaleString()}
                          </span>
                        </div>
                        <p className="text-grc-300 leading-relaxed">{c.comment_text}</p>
                      </div>
                    ))
                  )}
                </div>

                {/* Add Remark Form */}
                <form onSubmit={handleAddRemark} className="p-3 rounded-xl bg-grc-950 border border-grc-800 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-grc-300">Add Remark / Discussion Note</span>
                    <div className="flex items-center gap-2">
                      <label className="flex items-center gap-1 cursor-pointer">
                        <input
                          type="radio"
                          name="remType"
                          checked={newRemarkType === 'c_and_g'}
                          onChange={() => setNewRemarkType('c_and_g')}
                          className="text-brand-600"
                        />
                        <span className="text-[11px] text-blue-300 font-semibold">C&G Governance</span>
                      </label>
                      <label className="flex items-center gap-1 cursor-pointer">
                        <input
                          type="radio"
                          name="remType"
                          checked={newRemarkType === 'bu'}
                          onChange={() => setNewRemarkType('bu')}
                          className="text-emerald-600"
                        />
                        <span className="text-[11px] text-emerald-300 font-semibold">Business Unit</span>
                      </label>
                    </div>
                  </div>

                  <div className="flex gap-2">
                    <input
                      type="text"
                      required
                      value={newRemarkText}
                      onChange={(e) => setNewRemarkText(e.target.value)}
                      placeholder="Type remark, observation, or BU feedback..."
                      className="flex-1 px-3 py-2 bg-grc-800 border border-grc-700 rounded-xl text-white text-xs focus:border-brand-500 focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="px-4 py-2 bg-brand-600 hover:bg-brand-500 text-white rounded-xl font-semibold flex items-center gap-1.5 shadow-sm"
                    >
                      <Send className="w-3.5 h-3.5" /> Submit
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>
        </Modal>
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
              <input
                type="text"
                required
                value={riskForm.risk_code}
                onChange={(e) => setRiskForm({ ...riskForm, risk_code: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white font-mono"
              />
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

          <div className="grid grid-cols-2 gap-3 p-3 rounded-xl bg-grc-950 border border-grc-800">
            <div>
              <label className="block font-semibold text-amber-400 mb-1">Inherent Likelihood (1-5)</label>
              <input
                type="number"
                min={1}
                max={5}
                required
                value={riskForm.assessment.inherent_likelihood}
                onChange={(e) => setRiskForm({
                  ...riskForm,
                  assessment: { ...riskForm.assessment, inherent_likelihood: parseInt(e.target.value, 10) }
                })}
                className="w-full p-2 bg-grc-800 border border-grc-700 rounded text-white text-center font-bold"
              />
            </div>
            <div>
              <label className="block font-semibold text-amber-400 mb-1">Inherent Impact (1-5)</label>
              <input
                type="number"
                min={1}
                max={5}
                required
                value={riskForm.assessment.inherent_impact}
                onChange={(e) => setRiskForm({
                  ...riskForm,
                  assessment: { ...riskForm.assessment, inherent_impact: parseInt(e.target.value, 10) }
                })}
                className="w-full p-2 bg-grc-800 border border-grc-700 rounded text-white text-center font-bold"
              />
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

      {/* New Risk Deviation Modal */}
      <Modal
        isOpen={isNewDeviationModalOpen}
        onClose={() => setIsNewDeviationModalOpen(false)}
        title="Raise Risk Deviation Request"
        subtitle="Submit technical exemption request with compensating measures"
        maxWidth="2xl"
      >
        <form onSubmit={handleCreateDeviation} className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Deviation Code</label>
              <input
                type="text"
                required
                value={deviationForm.deviation_code}
                onChange={(e) => setDeviationForm({ ...deviationForm, deviation_code: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white font-mono"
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

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Risk Rating</label>
              <select
                value={deviationForm.risk_rating}
                onChange={(e) => setDeviationForm({ ...deviationForm, risk_rating: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Expiration Date</label>
              <input
                type="date"
                required
                value={deviationForm.expiry_date}
                onChange={(e) => setDeviationForm({ ...deviationForm, expiry_date: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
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

      {/* Edit Deviation Modal */}
      <Modal
        isOpen={isEditDeviationModalOpen && !!editingDeviation}
        onClose={() => {
          setIsEditDeviationModalOpen(false);
          setEditingDeviation(null);
        }}
        title={`Edit Risk Deviation: ${editingDeviation?.deviation_code || ''}`}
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
            <label className="block font-semibold text-grc-300 uppercase mb-1">Deviation Reason / Policy Exception</label>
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
            <label className="block font-semibold text-grc-300 uppercase mb-1">Compensating Security Controls</label>
            <textarea
              rows={2}
              required
              value={editDeviationForm.compensating_measures}
              onChange={(e) => setEditDeviationForm({ ...editDeviationForm, compensating_measures: e.target.value })}
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Risk Rating</label>
              <select
                value={editDeviationForm.risk_rating}
                onChange={(e) => setEditDeviationForm({ ...editDeviationForm, risk_rating: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
            </div>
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
                <option value="expired">Expired</option>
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

      {/* Scoring Matrix Config Editor Modal */}
      <MatrixEditorModal
        isOpen={isMatrixEditorOpen}
        onClose={() => setIsMatrixEditorOpen(false)}
        matrix={activeMatrix}
        onSave={async (data) => {
          await api.saveScoringMatrix(data);
          loadRiskData();
        }}
      />
    </div>
  );
};
