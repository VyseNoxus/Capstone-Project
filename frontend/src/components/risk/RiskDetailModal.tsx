import React, { useState, useMemo, useEffect } from 'react';
import { Modal } from '../common/Modal';
import { StatusBadge } from '../common/StatusBadge';
import { Risk, RiskScoringFactor, RiskScoringMatrix } from '../../types';
import { api } from '../../services/api';
import { 
  ShieldAlert, 
  Edit, 
  Send, 
  Plus, 
  Sliders, 
  CheckCircle2, 
  Clock, 
  MessageSquare, 
  Check, 
  Layers, 
  AlertTriangle,
  Info
} from 'lucide-react';

interface RiskDetailModalProps {
  isOpen: boolean;
  risk: Risk;
  matrix: RiskScoringMatrix | null;
  factors: RiskScoringFactor[];
  onClose: () => void;
  onRiskUpdated: () => void;
  onEditFullRisk?: (risk: Risk) => void;
  onDeleteRisk?: (risk: Risk) => void;
}

export const RiskDetailModal: React.FC<RiskDetailModalProps> = ({
  isOpen,
  risk,
  matrix,
  factors,
  onClose,
  onRiskUpdated,
  onEditFullRisk,
  onDeleteRisk
}) => {
  const [activeTab, setActiveTab] = useState<'assessment' | 'treatment' | 'remarks'>('assessment');

  // Modal states for section-based editing
  const [isEditAssessmentOpen, setIsEditAssessmentOpen] = useState(false);
  const [isEditTreatmentOpen, setIsEditTreatmentOpen] = useState(false);
  const [isAddRemarkOpen, setIsAddRemarkOpen] = useState(false);

  // Edit Assessment Form State
  const [inherentFactors, setInherentFactors] = useState<Record<string, number>>({});
  const [currentFactors, setCurrentFactors] = useState<Record<string, number>>({});
  const [existingMeasures, setExistingMeasures] = useState('');
  const [isSavingAssessment, setIsSavingAssessment] = useState(false);

  // Edit Treatment Form State
  const [treatmentForm, setTreatmentForm] = useState({
    treatment_required: true,
    treatment_strategy: 'mitigate' as 'mitigate' | 'transfer' | 'avoid' | 'accept',
    treatment_plan: '',
    remediation_date: '',
    progress_percent: 0,
    status: 'not_started' as 'not_started' | 'in_progress' | 'completed' | 'delayed'
  });
  const [isSavingTreatment, setIsSavingTreatment] = useState(false);

  // Add Remark Form State
  const [remarkType, setRemarkType] = useState<'c_and_g' | 'bu'>('c_and_g');
  const [remarkText, setRemarkText] = useState('');
  const [isSavingRemark, setIsSavingRemark] = useState(false);

  // Separate likelihood and impact factors
  const likelihoodFactors = useMemo(() => {
    const l = factors.filter(f => f.factor_type === 'likelihood');
    if (l.length > 0) return l;
    return [
      { id: 'f-1', matrix_id: 'default', factor_type: 'likelihood' as const, name: 'Discoverability', code: 'discoverability', weight: 1, sort_order: 1, is_active: true },
      { id: 'f-2', matrix_id: 'default', factor_type: 'likelihood' as const, name: 'Exploitability', code: 'exploitability', weight: 1, sort_order: 2, is_active: true },
      { id: 'f-3', matrix_id: 'default', factor_type: 'likelihood' as const, name: 'Reproducibility', code: 'reproducibility', weight: 1, sort_order: 3, is_active: true }
    ];
  }, [factors]);

  const impactFactors = useMemo(() => {
    const imp = factors.filter(f => f.factor_type === 'impact');
    if (imp.length > 0) return imp;
    return [
      { id: 'f-4', matrix_id: 'default', factor_type: 'impact' as const, name: 'Confidentiality', code: 'confidentiality', weight: 1, sort_order: 1, is_active: true },
      { id: 'f-5', matrix_id: 'default', factor_type: 'impact' as const, name: 'Integrity', code: 'integrity', weight: 1, sort_order: 2, is_active: true },
      { id: 'f-6', matrix_id: 'default', factor_type: 'impact' as const, name: 'Availability', code: 'availability', weight: 1, sort_order: 3, is_active: true }
    ];
  }, [factors]);

  // Sync state with active risk on load
  useEffect(() => {
    if (risk) {
      const inhF = risk.assessment?.inherent_factors || {};
      const curF = risk.assessment?.current_factors || {};

      // Defaults if not set
      const defaultInh: Record<string, number> = {};
      const defaultCur: Record<string, number> = {};

      likelihoodFactors.forEach(f => {
        defaultInh[f.code] = inhF[f.code] || risk.assessment?.inherent_likelihood || 3;
        defaultCur[f.code] = curF[f.code] || risk.assessment?.current_likelihood || 2;
      });
      impactFactors.forEach(f => {
        defaultInh[f.code] = inhF[f.code] || risk.assessment?.inherent_impact || 4;
        defaultCur[f.code] = curF[f.code] || risk.assessment?.current_impact || 3;
      });

      setInherentFactors(defaultInh);
      setCurrentFactors(defaultCur);
      setExistingMeasures(risk.assessment?.existing_measures || '');

      setTreatmentForm({
        treatment_required: risk.treatment?.treatment_required ?? true,
        treatment_strategy: risk.treatment?.treatment_strategy || 'mitigate',
        treatment_plan: risk.treatment?.treatment_plan || '',
        remediation_date: risk.treatment?.remediation_date ? new Date(risk.treatment.remediation_date).toISOString().split('T')[0] : '',
        progress_percent: risk.treatment?.progress_percent || 0,
        status: risk.treatment?.status || 'not_started'
      });
    }
  }, [risk, likelihoodFactors, impactFactors]);

  // Dynamic Live Calculation of Averages
  const calcAverage = (factorMap: Record<string, number>, defs: RiskScoringFactor[]) => {
    if (defs.length === 0) return 3;
    let sum = 0;
    let totalWeight = 0;
    const isWeighted = matrix?.factor_calculation_method === 'weighted_average';

    defs.forEach(f => {
      const val = factorMap[f.code] !== undefined ? factorMap[f.code] : 3;
      const w = isWeighted ? (f.weight || 1) : 1;
      sum += val * w;
      totalWeight += w;
    });

    const avg = totalWeight > 0 ? sum / totalWeight : 3;
    return parseFloat(avg.toFixed(2));
  };

  const inherentLikelihoodAvg = useMemo(() => calcAverage(inherentFactors, likelihoodFactors), [inherentFactors, likelihoodFactors]);
  const inherentImpactAvg = useMemo(() => calcAverage(inherentFactors, impactFactors), [inherentFactors, impactFactors]);
  const inherentScoreCalc = useMemo(() => {
    return parseFloat((inherentLikelihoodAvg * inherentImpactAvg).toFixed(2));
  }, [inherentLikelihoodAvg, inherentImpactAvg]);

  const currentLikelihoodAvg = useMemo(() => calcAverage(currentFactors, likelihoodFactors), [currentFactors, likelihoodFactors]);
  const currentImpactAvg = useMemo(() => calcAverage(currentFactors, impactFactors), [currentFactors, impactFactors]);
  const currentScoreCalc = useMemo(() => {
    return parseFloat((currentLikelihoodAvg * currentImpactAvg).toFixed(2));
  }, [currentLikelihoodAvg, currentImpactAvg]);

  // Handler: Save Assessment
  const handleSaveAssessment = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingAssessment(true);
    try {
      await api.updateRiskAssessment(risk.id, {
        inherent_factors: inherentFactors,
        current_factors: currentFactors,
        existing_measures: existingMeasures
      });
      setIsEditAssessmentOpen(false);
      onRiskUpdated();
    } catch (err: any) {
      alert('Failed to update assessment: ' + err.message);
    } finally {
      setIsSavingAssessment(false);
    }
  };

  // Handler: Save Treatment
  const handleSaveTreatment = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingTreatment(true);
    try {
      await api.updateRiskTreatment(risk.id, treatmentForm);
      setIsEditTreatmentOpen(false);
      onRiskUpdated();
    } catch (err: any) {
      alert('Failed to update treatment: ' + err.message);
    } finally {
      setIsSavingTreatment(false);
    }
  };

  // Handler: Save Remark
  const handleSaveRemark = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!remarkText.trim()) return;
    setIsSavingRemark(true);
    try {
      await api.addRiskRemark(risk.id, remarkType, remarkText);
      setRemarkText('');
      setIsAddRemarkOpen(false);
      onRiskUpdated();
    } catch (err: any) {
      alert('Failed to add remark: ' + err.message);
    } finally {
      setIsSavingRemark(false);
    }
  };

  return (
    <>
      {/* Main Risk Detail Modal */}
      <Modal
        isOpen={isOpen}
        onClose={onClose}
        title={`Risk Detail: ${risk.risk_code} - ${risk.risk_name}`}
        subtitle={`Owner: ${risk.risk_owner} • System: ${risk.system_name} • Department: ${risk.team_department}`}
        maxWidth="6xl"
        footer={
          <div className="flex items-center justify-between w-full">
            <span className="text-xs font-mono text-grc-400">
              GAR: {risk.gar_number} • Identified: {new Date(risk.risk_date).toLocaleDateString()}
            </span>
            <div className="flex items-center gap-2">
              {onEditFullRisk && (
                <button
                  onClick={() => onEditFullRisk(risk)}
                  className="px-3.5 py-2 rounded-xl bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 border border-amber-500/40 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                >
                  <Edit className="w-3.5 h-3.5" /> Edit Header
                </button>
              )}
              {onDeleteRisk && (
                <button
                  onClick={() => onDeleteRisk(risk)}
                  className="px-3.5 py-2 rounded-xl bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 border border-rose-500/40 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                >
                  Delete Risk
                </button>
              )}
              <button
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-grc-800 hover:bg-grc-700 text-grc-200 text-xs font-semibold transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        }
      >
        <div className="space-y-6 text-sm">
          {/* Section Navigation Tabs */}
          <div className="flex items-center gap-2 border-b border-grc-700 pb-2.5">
            <button
              onClick={() => setActiveTab('assessment')}
              className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all ${
                activeTab === 'assessment'
                  ? 'bg-brand-600 text-white shadow-md shadow-brand-600/25'
                  : 'text-grc-400 hover:text-white hover:bg-grc-800'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" /> 1. Assessment & Sub-Factors
            </button>
            <button
              onClick={() => setActiveTab('treatment')}
              className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all ${
                activeTab === 'treatment'
                  ? 'bg-brand-600 text-white shadow-md shadow-brand-600/25'
                  : 'text-grc-400 hover:text-white hover:bg-grc-800'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" /> 2. Treatment & Remediation
            </button>
            <button
              onClick={() => setActiveTab('remarks')}
              className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all ${
                activeTab === 'remarks'
                  ? 'bg-brand-600 text-white shadow-md shadow-brand-600/25'
                  : 'text-grc-400 hover:text-white hover:bg-grc-800'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" /> 3. Remarks History ({risk.comments?.length || 0})
            </button>
          </div>

          {/* ========================================================================= */}
          {/* SECTION 1: ASSESSMENT */}
          {/* ========================================================================= */}
          {activeTab === 'assessment' && (
            <div className="space-y-5 animate-in fade-in duration-150">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="font-bold text-white text-sm">Risk Assessment & Sub-Factor Scoring</h4>
                  <p className="text-xs text-grc-400">
                    Averaged likelihood & impact calculated dynamically from 1-to-5 sub-factor ratings
                  </p>
                </div>
                <button
                  onClick={() => setIsEditAssessmentOpen(true)}
                  className="px-3.5 py-1.5 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm transition-all"
                >
                  <Edit className="w-3.5 h-3.5" /> Edit Assessment
                </button>
              </div>

              {/* Inherent & Current Score Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Inherent Risk Card */}
                <div className="p-4 rounded-2xl bg-grc-900/80 border border-grc-700/80 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-rose-400">Before Controls</span>
                      <h5 className="font-bold text-xs text-white">Inherent Risk Posture</h5>
                    </div>
                    <StatusBadge status={risk.assessment?.inherent_rating || 'high'} size="sm" />
                  </div>

                  {/* Totals Summary */}
                  <div className="grid grid-cols-3 gap-2 text-center p-2.5 rounded-xl bg-grc-950 border border-grc-800">
                    <div>
                      <span className="text-[10px] text-grc-400 block">Avg Likelihood</span>
                      <span className="text-sm font-mono font-bold text-white">
                        {risk.assessment?.inherent_likelihood || inherentLikelihoodAvg}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-grc-400 block">Avg Impact</span>
                      <span className="text-sm font-mono font-bold text-white">
                        {risk.assessment?.inherent_impact || inherentImpactAvg}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-grc-400 block">Inherent Score</span>
                      <span className="text-base font-mono font-bold text-rose-400">
                        {risk.assessment?.inherent_score || inherentScoreCalc}
                      </span>
                    </div>
                  </div>

                  {/* Sub-factor Breakdown */}
                  <div className="space-y-2 pt-1">
                    <span className="text-[11px] font-semibold text-grc-300 block">Sub-Factor Breakdown (1-5):</span>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      {likelihoodFactors.map(f => (
                        <div key={f.code} className="p-2 rounded-lg bg-grc-800/60 border border-grc-700/60 flex items-center justify-between">
                          <span className="text-grc-300">{f.name}:</span>
                          <span className="font-mono font-bold text-white">
                            {(risk.assessment?.inherent_factors && risk.assessment.inherent_factors[f.code]) || inherentFactors[f.code] || 3} / 5
                          </span>
                        </div>
                      ))}
                      {impactFactors.map(f => (
                        <div key={f.code} className="p-2 rounded-lg bg-grc-800/60 border border-grc-700/60 flex items-center justify-between">
                          <span className="text-grc-300">{f.name}:</span>
                          <span className="font-mono font-bold text-white">
                            {(risk.assessment?.inherent_factors && risk.assessment.inherent_factors[f.code]) || inherentFactors[f.code] || 4} / 5
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Current Posture Card */}
                <div className="p-4 rounded-2xl bg-grc-900/80 border border-grc-700/80 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">With Controls</span>
                      <h5 className="font-bold text-xs text-white">Current Risk Posture</h5>
                    </div>
                    <StatusBadge status={risk.assessment?.current_rating || 'medium'} size="sm" />
                  </div>

                  {/* Totals Summary */}
                  <div className="grid grid-cols-3 gap-2 text-center p-2.5 rounded-xl bg-grc-950 border border-grc-800">
                    <div>
                      <span className="text-[10px] text-grc-400 block">Avg Likelihood</span>
                      <span className="text-sm font-mono font-bold text-white">
                        {risk.assessment?.current_likelihood || currentLikelihoodAvg}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-grc-400 block">Avg Impact</span>
                      <span className="text-sm font-mono font-bold text-white">
                        {risk.assessment?.current_impact || currentImpactAvg}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-grc-400 block">Current Score</span>
                      <span className="text-base font-mono font-bold text-emerald-400">
                        {risk.assessment?.current_score || currentScoreCalc}
                      </span>
                    </div>
                  </div>

                  {/* Sub-factor Breakdown */}
                  <div className="space-y-2 pt-1">
                    <span className="text-[11px] font-semibold text-grc-300 block">Sub-Factor Breakdown (1-5):</span>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      {likelihoodFactors.map(f => (
                        <div key={f.code} className="p-2 rounded-lg bg-grc-800/60 border border-grc-700/60 flex items-center justify-between">
                          <span className="text-grc-300">{f.name}:</span>
                          <span className="font-mono font-bold text-white">
                            {(risk.assessment?.current_factors && risk.assessment.current_factors[f.code]) || currentFactors[f.code] || 2} / 5
                          </span>
                        </div>
                      ))}
                      {impactFactors.map(f => (
                        <div key={f.code} className="p-2 rounded-lg bg-grc-800/60 border border-grc-700/60 flex items-center justify-between">
                          <span className="text-grc-300">{f.name}:</span>
                          <span className="font-mono font-bold text-white">
                            {(risk.assessment?.current_factors && risk.assessment.current_factors[f.code]) || currentFactors[f.code] || 3} / 5
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Existing Compensating Measures */}
              <div className="p-4 rounded-2xl bg-grc-950 border border-grc-800 space-y-1.5">
                <span className="font-bold text-xs text-grc-300 uppercase tracking-wider">
                  Existing Protective & Compensating Measures:
                </span>
                <p className="text-xs text-grc-200 leading-relaxed whitespace-pre-wrap">
                  {risk.assessment?.existing_measures || 'No existing measures recorded.'}
                </p>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* SECTION 2: TREATMENT & REMEDIATION */}
          {/* ========================================================================= */}
          {activeTab === 'treatment' && (
            <div className="space-y-5 animate-in fade-in duration-150">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="font-bold text-white text-sm">Risk Treatment Strategy & Remediation Execution</h4>
                  <p className="text-xs text-grc-400">Action plan, target milestones, and completion progress</p>
                </div>
                <button
                  onClick={() => setIsEditTreatmentOpen(true)}
                  className="px-3.5 py-1.5 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm transition-all"
                >
                  <Edit className="w-3.5 h-3.5" /> Edit Treatment
                </button>
              </div>

              <div className="p-5 rounded-2xl bg-grc-900/80 border border-grc-700/80 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-grc-400">Treatment Strategy:</span>
                    <span className="px-3 py-1 rounded-full bg-brand-500/20 text-brand-300 border border-brand-500/30 uppercase font-mono font-bold text-xs">
                      {risk.treatment?.treatment_strategy || 'Mitigate'}
                    </span>
                  </div>
                  <StatusBadge status={risk.treatment?.status || 'not_started'} size="sm" />
                </div>

                <div className="space-y-1.5">
                  <span className="font-semibold text-xs text-grc-300 block">Detailed Treatment Plan:</span>
                  <p className="text-xs text-grc-200 leading-relaxed bg-grc-950 p-4 rounded-xl border border-grc-800 whitespace-pre-wrap">
                    {risk.treatment?.treatment_plan || 'No detailed treatment plan recorded.'}
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                  <div className="p-3.5 rounded-xl bg-grc-950 border border-grc-800 flex items-center justify-between">
                    <div>
                      <span className="text-[11px] text-grc-400 block mb-0.5">Target Remediation Date</span>
                      <span className="font-semibold text-xs text-white font-mono flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-amber-400" />
                        {risk.treatment?.remediation_date ? new Date(risk.treatment.remediation_date).toLocaleDateString() : 'Unscheduled'}
                      </span>
                    </div>
                  </div>

                  <div className="p-3.5 rounded-xl bg-grc-950 border border-grc-800 space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-grc-400">Execution Progress</span>
                      <span className="font-mono font-bold text-brand-400">{risk.treatment?.progress_percent || 0}%</span>
                    </div>
                    <div className="w-full bg-grc-800 rounded-full h-2 overflow-hidden">
                      <div
                        className="bg-brand-500 h-full rounded-full transition-all duration-300"
                        style={{ width: `${risk.treatment?.progress_percent || 0}%` }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* SECTION 3: REMARKS HISTORY */}
          {/* ========================================================================= */}
          {activeTab === 'remarks' && (
            <div className="space-y-4 animate-in fade-in duration-150">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="font-bold text-white text-sm">Historical Remarks Ledger</h4>
                  <p className="text-xs text-grc-400">Audit trail of discussions between C&G Governance and Business Unit teams</p>
                </div>
                <button
                  onClick={() => setIsAddRemarkOpen(true)}
                  className="px-3.5 py-1.5 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm transition-all"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Remark
                </button>
              </div>

              {/* Remarks List */}
              <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
                {(!risk.comments || risk.comments.length === 0) ? (
                  <div className="p-8 text-center text-grc-400 text-xs border border-dashed border-grc-700/80 rounded-2xl">
                    No remarks recorded yet. Click "Add Remark" to record feedback or notes.
                  </div>
                ) : (
                  risk.comments.map((c) => (
                    <div
                      key={c.id}
                      className={`p-3.5 rounded-2xl border transition-all ${
                        c.comment_type === 'c_and_g'
                          ? 'bg-blue-950/25 border-blue-800/50'
                          : 'bg-emerald-950/25 border-emerald-800/50'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="font-bold text-xs text-white flex items-center gap-2">
                          <span className={`w-2 h-2 rounded-full ${c.comment_type === 'c_and_g' ? 'bg-blue-400' : 'bg-emerald-400'}`} />
                          {c.comment_type === 'c_and_g' ? 'Cybersecurity & Governance (C&G)' : 'Business Unit (BU)'}
                          <span className="text-grc-400 font-normal">by {c.user_name}</span>
                        </span>
                        <span className="text-[10px] text-grc-400 font-mono">
                          {new Date(c.created_at).toLocaleString()}
                        </span>
                      </div>
                      <p className="text-xs text-grc-200 leading-relaxed whitespace-pre-wrap">{c.comment_text}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </Modal>

      {/* MODAL 1: EDIT ASSESSMENT (Sub-factor scoring & read-only averages) */}
      {isEditAssessmentOpen && (
        <Modal
          isOpen={isEditAssessmentOpen}
          onClose={() => setIsEditAssessmentOpen(false)}
          title={`Edit Assessment: ${risk.risk_code}`}
          subtitle="Rate likelihood and impact sub-factors (1 to 5). Totals and ratings calculate automatically."
          maxWidth="4xl"
        >
          <form onSubmit={handleSaveAssessment} className="space-y-5 text-xs">
            {/* Live Read-Only Preview Header */}
            <div className="p-4 rounded-2xl bg-grc-950 border border-grc-800 grid grid-cols-2 gap-4 text-center">
              <div className="p-2.5 rounded-xl bg-grc-900 border border-grc-800">
                <span className="text-[10px] uppercase font-bold text-rose-400 block mb-1">Calculated Inherent Posture</span>
                <div className="flex items-center justify-center gap-3">
                  <div>
                    <span className="text-grc-400 text-[10px] block">Likelihood</span>
                    <strong className="text-white font-mono text-sm">{inherentLikelihoodAvg}</strong>
                  </div>
                  <span className="text-grc-500 font-bold">×</span>
                  <div>
                    <span className="text-grc-400 text-[10px] block">Impact</span>
                    <strong className="text-white font-mono text-sm">{inherentImpactAvg}</strong>
                  </div>
                  <span className="text-grc-500 font-bold">=</span>
                  <div>
                    <span className="text-grc-400 text-[10px] block">Score</span>
                    <strong className="text-rose-400 font-mono text-base">{inherentScoreCalc}</strong>
                  </div>
                </div>
              </div>

              <div className="p-2.5 rounded-xl bg-grc-900 border border-grc-800">
                <span className="text-[10px] uppercase font-bold text-emerald-400 block mb-1">Calculated Current Posture</span>
                <div className="flex items-center justify-center gap-3">
                  <div>
                    <span className="text-grc-400 text-[10px] block">Likelihood</span>
                    <strong className="text-white font-mono text-sm">{currentLikelihoodAvg}</strong>
                  </div>
                  <span className="text-grc-500 font-bold">×</span>
                  <div>
                    <span className="text-grc-400 text-[10px] block">Impact</span>
                    <strong className="text-white font-mono text-sm">{currentImpactAvg}</strong>
                  </div>
                  <span className="text-grc-500 font-bold">=</span>
                  <div>
                    <span className="text-grc-400 text-[10px] block">Score</span>
                    <strong className="text-emerald-400 font-mono text-base">{currentScoreCalc}</strong>
                  </div>
                </div>
              </div>
            </div>

            {/* Inherent Risk Sub-Factors */}
            <div className="p-4 rounded-2xl bg-grc-900/60 border border-grc-700/80 space-y-3">
              <h5 className="font-bold text-xs text-white uppercase tracking-wider text-rose-300">
                Inherent Risk Sub-Factors (1 = Low, 5 = Critical)
              </h5>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {likelihoodFactors.map(f => (
                  <div key={f.code} className="p-2.5 rounded-xl bg-grc-800/80 border border-grc-700 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-grc-200">{f.name}</span>
                      <span className="font-mono font-bold text-brand-400">{inherentFactors[f.code] || 3}</span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={5}
                      step={1}
                      value={inherentFactors[f.code] || 3}
                      onChange={(e) => setInherentFactors({ ...inherentFactors, [f.code]: parseInt(e.target.value, 10) })}
                      className="w-full accent-brand-500"
                    />
                  </div>
                ))}
                {impactFactors.map(f => (
                  <div key={f.code} className="p-2.5 rounded-xl bg-grc-800/80 border border-grc-700 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-grc-200">{f.name}</span>
                      <span className="font-mono font-bold text-brand-400">{inherentFactors[f.code] || 4}</span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={5}
                      step={1}
                      value={inherentFactors[f.code] || 4}
                      onChange={(e) => setInherentFactors({ ...inherentFactors, [f.code]: parseInt(e.target.value, 10) })}
                      className="w-full accent-brand-500"
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Current Risk Sub-Factors */}
            <div className="p-4 rounded-2xl bg-grc-900/60 border border-grc-700/80 space-y-3">
              <h5 className="font-bold text-xs text-white uppercase tracking-wider text-emerald-300">
                Current Risk Sub-Factors (With Existing Controls)
              </h5>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {likelihoodFactors.map(f => (
                  <div key={f.code} className="p-2.5 rounded-xl bg-grc-800/80 border border-grc-700 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-grc-200">{f.name}</span>
                      <span className="font-mono font-bold text-emerald-400">{currentFactors[f.code] || 2}</span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={5}
                      step={1}
                      value={currentFactors[f.code] || 2}
                      onChange={(e) => setCurrentFactors({ ...currentFactors, [f.code]: parseInt(e.target.value, 10) })}
                      className="w-full accent-emerald-500"
                    />
                  </div>
                ))}
                {impactFactors.map(f => (
                  <div key={f.code} className="p-2.5 rounded-xl bg-grc-800/80 border border-grc-700 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-grc-200">{f.name}</span>
                      <span className="font-mono font-bold text-emerald-400">{currentFactors[f.code] || 3}</span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={5}
                      step={1}
                      value={currentFactors[f.code] || 3}
                      onChange={(e) => setCurrentFactors({ ...currentFactors, [f.code]: parseInt(e.target.value, 10) })}
                      className="w-full accent-emerald-500"
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Existing Measures */}
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">
                Existing Protective & Compensating Measures
              </label>
              <textarea
                rows={3}
                value={existingMeasures}
                onChange={(e) => setExistingMeasures(e.target.value)}
                placeholder="Describe current security controls, endpoint guards, firewalls..."
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white resize-y"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsEditAssessmentOpen(false)}
                className="px-4 py-2 rounded-xl bg-grc-800 text-grc-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingAssessment}
                className="px-5 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white font-semibold flex items-center gap-1.5 shadow-sm"
              >
                <Check className="w-4 h-4" /> Save Assessment
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* MODAL 2: EDIT TREATMENT */}
      {isEditTreatmentOpen && (
        <Modal
          isOpen={isEditTreatmentOpen}
          onClose={() => setIsEditTreatmentOpen(false)}
          title={`Edit Treatment: ${risk.risk_code}`}
          subtitle="Update mitigation strategy, action plan, remediation target date, and progress"
          maxWidth="2xl"
        >
          <form onSubmit={handleSaveTreatment} className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-grc-300 uppercase mb-1">Treatment Strategy</label>
                <select
                  value={treatmentForm.treatment_strategy}
                  onChange={(e: any) => setTreatmentForm({ ...treatmentForm, treatment_strategy: e.target.value })}
                  className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white font-semibold"
                >
                  <option value="mitigate">Mitigate (Reduce Risk)</option>
                  <option value="transfer">Transfer (Insurance / 3rd Party)</option>
                  <option value="avoid">Avoid (Decommission / Halt)</option>
                  <option value="accept">Accept (Within Tolerance)</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-grc-300 uppercase mb-1">Status</label>
                <select
                  value={treatmentForm.status}
                  onChange={(e: any) => setTreatmentForm({ ...treatmentForm, status: e.target.value })}
                  className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white font-semibold"
                >
                  <option value="not_started">Not Started</option>
                  <option value="in_progress">In Progress</option>
                  <option value="completed">Completed</option>
                  <option value="delayed">Delayed</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Detailed Treatment Plan</label>
              <textarea
                rows={3}
                required
                value={treatmentForm.treatment_plan}
                onChange={(e) => setTreatmentForm({ ...treatmentForm, treatment_plan: e.target.value })}
                placeholder="Specify technological or procedural remediation milestones..."
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-grc-300 uppercase mb-1">Target Remediation Date</label>
                <input
                  type="date"
                  required
                  value={treatmentForm.remediation_date}
                  onChange={(e) => setTreatmentForm({ ...treatmentForm, remediation_date: e.target.value })}
                  className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-grc-300 uppercase mb-1">
                  Progress Percentage ({treatmentForm.progress_percent}%)
                </label>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={treatmentForm.progress_percent}
                  onChange={(e) => setTreatmentForm({ ...treatmentForm, progress_percent: parseInt(e.target.value, 10) || 0 })}
                  className="w-full accent-brand-500 mt-2"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsEditTreatmentOpen(false)}
                className="px-4 py-2 rounded-xl bg-grc-800 text-grc-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingTreatment}
                className="px-5 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white font-semibold flex items-center gap-1.5 shadow-sm"
              >
                <Check className="w-4 h-4" /> Save Treatment Changes
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* MODAL 3: ADD REMARK */}
      {isAddRemarkOpen && (
        <Modal
          isOpen={isAddRemarkOpen}
          onClose={() => setIsAddRemarkOpen(false)}
          title={`Add Remark: ${risk.risk_code}`}
          subtitle="Record governance discussion note or business unit feedback"
          maxWidth="lg"
        >
          <form onSubmit={handleSaveRemark} className="space-y-4 text-xs">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1.5">Stakeholder Perspective</label>
              <div className="grid grid-cols-2 gap-2">
                <label className={`p-2.5 rounded-xl border flex items-center gap-2 cursor-pointer transition-all ${
                  remarkType === 'c_and_g' ? 'bg-blue-950/40 border-blue-600 text-white' : 'bg-grc-800 border-grc-700 text-grc-400'
                }`}>
                  <input
                    type="radio"
                    name="modalRemType"
                    checked={remarkType === 'c_and_g'}
                    onChange={() => setRemarkType('c_and_g')}
                    className="text-brand-600"
                  />
                  <span className="font-semibold">C&G Governance</span>
                </label>

                <label className={`p-2.5 rounded-xl border flex items-center gap-2 cursor-pointer transition-all ${
                  remarkType === 'bu' ? 'bg-emerald-950/40 border-emerald-600 text-white' : 'bg-grc-800 border-grc-700 text-grc-400'
                }`}>
                  <input
                    type="radio"
                    name="modalRemType"
                    checked={remarkType === 'bu'}
                    onChange={() => setRemarkType('bu')}
                    className="text-emerald-600"
                  />
                  <span className="font-semibold">Business Unit</span>
                </label>
              </div>
            </div>

            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Discussion Note / Remark Text</label>
              <textarea
                rows={3}
                required
                value={remarkText}
                onChange={(e) => setRemarkText(e.target.value)}
                placeholder="Enter feedback, technical blockers, or governance recommendations..."
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white resize-y"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsAddRemarkOpen(false)}
                className="px-4 py-2 rounded-xl bg-grc-800 text-grc-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingRemark || !remarkText.trim()}
                className="px-5 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white font-semibold flex items-center gap-1.5 shadow-sm"
              >
                <Send className="w-3.5 h-3.5" /> Submit Remark
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
};
