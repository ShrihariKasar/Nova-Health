import React, { useState, useEffect } from 'react';
import {
  ShieldAlert,
  AlertTriangle,
  CheckCircle,
  X,
  FileCheck,
  Bed,
  Layers,
  ArrowRight,
  Sparkles,
} from 'lucide-react';
import { ipdService, InpatientAdmissionRecord, InpatientRiskAssessmentRecord } from '../../services/ipdService';

interface PatientRiskAssessmentModalProps {
  isOpen: boolean;
  onClose: () => void;
  admission: InpatientAdmissionRecord | null;
  onAssessmentCompleted: () => void;
}

export const PatientRiskAssessmentModal: React.FC<PatientRiskAssessmentModalProps> = ({
  isOpen,
  onClose,
  admission,
  onAssessmentCompleted,
}) => {
  const [activeTab, setActiveTab] = useState<'MORSE_FALL' | 'BRADEN_PRESSURE_ULCER'>('MORSE_FALL');
  const [submitting, setSubmitting] = useState(false);
  const [history, setHistory] = useState<InpatientRiskAssessmentRecord[]>([]);

  // Morse Fall State
  const [fallHistory, setFallHistory] = useState<number>(0);
  const [secondaryDiagnosis, setSecondaryDiagnosis] = useState<number>(0);
  const [ambulatoryAid, setAmbulatoryAid] = useState<number>(0);
  const [ivTherapy, setIvTherapy] = useState<number>(0);
  const [gait, setGait] = useState<number>(0);
  const [mentalStatus, setMentalStatus] = useState<number>(0);

  // Braden Scale State
  const [sensoryPerception, setSensoryPerception] = useState<number>(4);
  const [moisture, setMoisture] = useState<number>(4);
  const [activity, setActivity] = useState<number>(4);
  const [mobility, setMobility] = useState<number>(4);
  const [nutrition, setNutrition] = useState<number>(3);
  const [frictionShear, setFrictionShear] = useState<number>(3);

  useEffect(() => {
    if (!isOpen || !admission) return;
    loadHistory();
  }, [isOpen, admission, activeTab]);

  const loadHistory = async () => {
    if (!admission) return;
    try {
      const records = await ipdService.getRiskAssessments(admission.id, activeTab);
      setHistory(records);
    } catch (e) {
      console.error('Failed to load risk history', e);
    }
  };

  // Morse Fall Calculation
  const totalMorseScore = fallHistory + secondaryDiagnosis + ambulatoryAid + ivTherapy + gait + mentalStatus;
  const isMorseHighRisk = totalMorseScore >= 51;
  const isMorseModerateRisk = totalMorseScore >= 25 && totalMorseScore < 51;

  // Braden Scale Calculation (Score <= 12 is High Risk)
  const totalBradenScore = sensoryPerception + moisture + activity + mobility + nutrition + frictionShear;
  const isBradenHighRisk = totalBradenScore <= 12;
  const isBradenModerateRisk = totalBradenScore > 12 && totalBradenScore <= 14;

  const handleSubmitMorse = async () => {
    if (!admission) return;
    setSubmitting(true);
    try {
      const breakdown = {
        history_of_falling: fallHistory,
        secondary_diagnosis: secondaryDiagnosis,
        ambulatory_aid: ambulatoryAid,
        iv_therapy: ivTherapy,
        gait,
        mental_status: mentalStatus,
      };

      const interventions = isMorseHighRisk
        ? [
            'Bed side-rails locked in elevated position',
            'Yellow fall risk identification wristband applied',
            'Electric bed adjusted to lowest height setting',
            'Call bell placed within immediate reach',
            'Staff-assisted ambulation only',
          ]
        : isMorseModerateRisk
        ? ['Standard fall precautions', 'Non-skid footwear required', 'Bed brakes verified']
        : ['Routine observation'];

      await ipdService.recordRiskAssessment(admission.id, {
        assessmentType: 'MORSE_FALL',
        score: totalMorseScore,
        riskLevel: isMorseHighRisk ? 'HIGH' : isMorseModerateRisk ? 'MODERATE' : 'LOW',
        scoringBreakdownJson: breakdown,
        actionPlanInterventionsJson: interventions,
      });

      await loadHistory();
      onAssessmentCompleted();
    } catch (e) {
      console.error('Failed to save Morse Fall score', e);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitBraden = async () => {
    if (!admission) return;
    setSubmitting(true);
    try {
      const breakdown = {
        sensory_perception: sensoryPerception,
        moisture,
        activity,
        mobility,
        nutrition,
        friction_shear: frictionShear,
      };

      const interventions = isBradenHighRisk
        ? [
            '2-Hourly turning & repositioning chart activated on nursing kardex',
            'Alpha alternating pressure air mattress requisition submitted',
            'Zinc oxide barrier cream applied to pressure points',
            'Heel protectors applied',
            'Clinical dietitian consult for high-protein wound healing diet',
          ]
        : isBradenModerateRisk
        ? ['Skin barrier moisturizer applied', 'Frequent posture adjustment', 'Adequate hydration encouragement']
        : ['Daily skin inspection during bath'];

      await ipdService.recordRiskAssessment(admission.id, {
        assessmentType: 'BRADEN_PRESSURE_ULCER',
        score: totalBradenScore,
        riskLevel: isBradenHighRisk ? 'HIGH' : isBradenModerateRisk ? 'MODERATE' : 'LOW',
        scoringBreakdownJson: breakdown,
        actionPlanInterventionsJson: interventions,
      });

      await loadHistory();
      onAssessmentCompleted();
    } catch (e) {
      console.error('Failed to save Braden score', e);
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen || !admission) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="relative w-full max-w-4xl max-h-[90vh] bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-900/90">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-amber-500/10 border border-amber-500/20 rounded-xl text-amber-400">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-lg font-bold text-white">Patient Safety & Risk Assessments (NABH Standards)</h3>
                <span className="px-2 py-0.5 text-xs font-mono font-medium bg-slate-800 text-slate-300 rounded border border-slate-700">
                  {admission.bedNumber}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Patient: <span className="text-slate-200 font-semibold">{admission.patientName}</span> ({admission.uhid})
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Switcher */}
        <div className="px-6 py-3 bg-slate-800/50 border-b border-slate-800 flex gap-3">
          <button
            onClick={() => setActiveTab('MORSE_FALL')}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all ${
              activeTab === 'MORSE_FALL'
                ? 'bg-amber-500/20 text-amber-400 border border-amber-500/40 shadow-sm'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
            }`}
          >
            <AlertTriangle className="w-4 h-4" />
            Morse Fall Risk Assessment
          </button>
          <button
            onClick={() => setActiveTab('BRADEN_PRESSURE_ULCER')}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all ${
              activeTab === 'BRADEN_PRESSURE_ULCER'
                ? 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/40 shadow-sm'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
            }`}
          >
            <Layers className="w-4 h-4" />
            Braden Pressure Ulcer Scale
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {activeTab === 'MORSE_FALL' ? (
            <div className="space-y-6">
              {/* Score Gauge */}
              <div className="p-4 bg-slate-800/70 rounded-xl border border-slate-700/60 flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                    Total Morse Fall Score
                  </p>
                  <div className="flex items-center gap-3 mt-1">
                    <span className="text-3xl font-black font-mono text-white">{totalMorseScore}</span>
                    <span className="text-xs text-slate-400">/ 125 pts</span>
                    {isMorseHighRisk ? (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black bg-red-500/20 text-red-400 border border-red-500/50">
                        <ShieldAlert className="w-4 h-4" />
                        HIGH FALL RISK (≥ 51)
                      </span>
                    ) : isMorseModerateRisk ? (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-amber-500/20 text-amber-400 border border-amber-500/50">
                        MODERATE RISK (25-50)
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/20 text-emerald-400 border border-emerald-500/50">
                        LOW RISK (0-24)
                      </span>
                    )}
                  </div>
                </div>

                {isMorseHighRisk && (
                  <div className="text-xs text-amber-300 max-w-sm bg-amber-500/10 p-2.5 rounded-lg border border-amber-500/20">
                    Triggers: Yellow Fall Risk badge on bed card, bed side-rails raised, low bed height adjustment.
                  </div>
                )}
              </div>

              {/* Morse Questionnaire */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-3 bg-slate-800/40 rounded-lg border border-slate-700/50">
                  <label className="block text-xs font-medium text-slate-200 mb-1">
                    1. History of Falling (past 3 months)
                  </label>
                  <select
                    value={fallHistory}
                    onChange={(e) => setFallHistory(Number(e.target.value))}
                    className="w-full px-3 py-1.5 bg-slate-800 border border-slate-700 rounded text-xs text-slate-100"
                  >
                    <option value={0}>No (0 pts)</option>
                    <option value={25}>Yes (25 pts)</option>
                  </select>
                </div>

                <div className="p-3 bg-slate-800/40 rounded-lg border border-slate-700/50">
                  <label className="block text-xs font-medium text-slate-200 mb-1">
                    2. Secondary Medical Diagnosis
                  </label>
                  <select
                    value={secondaryDiagnosis}
                    onChange={(e) => setSecondaryDiagnosis(Number(e.target.value))}
                    className="w-full px-3 py-1.5 bg-slate-800 border border-slate-700 rounded text-xs text-slate-100"
                  >
                    <option value={0}>No (0 pts)</option>
                    <option value={15}>Yes (15 pts)</option>
                  </select>
                </div>

                <div className="p-3 bg-slate-800/40 rounded-lg border border-slate-700/50">
                  <label className="block text-xs font-medium text-slate-200 mb-1">
                    3. Ambulatory Aid
                  </label>
                  <select
                    value={ambulatoryAid}
                    onChange={(e) => setAmbulatoryAid(Number(e.target.value))}
                    className="w-full px-3 py-1.5 bg-slate-800 border border-slate-700 rounded text-xs text-slate-100"
                  >
                    <option value={0}>None / Bed Rest / Nurse Assist (0 pts)</option>
                    <option value={15}>Crutches / Cane / Walker (15 pts)</option>
                    <option value={30}>Furniture Holding (30 pts)</option>
                  </select>
                </div>

                <div className="p-3 bg-slate-800/40 rounded-lg border border-slate-700/50">
                  <label className="block text-xs font-medium text-slate-200 mb-1">
                    4. Intravenous Therapy / Heparin Lock
                  </label>
                  <select
                    value={ivTherapy}
                    onChange={(e) => setIvTherapy(Number(e.target.value))}
                    className="w-full px-3 py-1.5 bg-slate-800 border border-slate-700 rounded text-xs text-slate-100"
                  >
                    <option value={0}>No (0 pts)</option>
                    <option value={20}>Yes (20 pts)</option>
                  </select>
                </div>

                <div className="p-3 bg-slate-800/40 rounded-lg border border-slate-700/50">
                  <label className="block text-xs font-medium text-slate-200 mb-1">
                    5. Gait / Transferring Ability
                  </label>
                  <select
                    value={gait}
                    onChange={(e) => setGait(Number(e.target.value))}
                    className="w-full px-3 py-1.5 bg-slate-800 border border-slate-700 rounded text-xs text-slate-100"
                  >
                    <option value={0}>Normal / Bed rest / Immobile (0 pts)</option>
                    <option value={10}>Weak (short strides, balance issues) (10 pts)</option>
                    <option value={20}>Impaired (needs assist, difficulty rising) (20 pts)</option>
                  </select>
                </div>

                <div className="p-3 bg-slate-800/40 rounded-lg border border-slate-700/50">
                  <label className="block text-xs font-medium text-slate-200 mb-1">
                    6. Mental Status
                  </label>
                  <select
                    value={mentalStatus}
                    onChange={(e) => setMentalStatus(Number(e.target.value))}
                    className="w-full px-3 py-1.5 bg-slate-800 border border-slate-700 rounded text-xs text-slate-100"
                  >
                    <option value={0}>Oriented to own ability (0 pts)</option>
                    <option value={15}>Overestimates or forgets limitations (15 pts)</option>
                  </select>
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  onClick={handleSubmitMorse}
                  disabled={submitting}
                  className="px-5 py-2.5 bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs uppercase tracking-wider rounded-lg shadow-lg shadow-amber-900/30 flex items-center gap-2"
                >
                  <FileCheck className="w-4 h-4" />
                  {submitting ? 'Saving Assessment...' : 'Commit Morse Fall Assessment'}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Braden Scale Gauge */}
              <div className="p-4 bg-slate-800/70 rounded-xl border border-slate-700/60 flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                    Total Braden Pressure Ulcer Score
                  </p>
                  <div className="flex items-center gap-3 mt-1">
                    <span className="text-3xl font-black font-mono text-white">{totalBradenScore}</span>
                    <span className="text-xs text-slate-400">/ 23 pts</span>
                    {isBradenHighRisk ? (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black bg-rose-500/20 text-rose-400 border border-rose-500/50">
                        <ShieldAlert className="w-4 h-4" />
                        HIGH PRESSURE ULCER RISK (≤ 12)
                      </span>
                    ) : isBradenModerateRisk ? (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-amber-500/20 text-amber-400 border border-amber-500/50">
                        MODERATE RISK (13-14)
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/20 text-emerald-400 border border-emerald-500/50">
                        LOW / NO RISK (15-23)
                      </span>
                    )}
                  </div>
                </div>

                {isBradenHighRisk && (
                  <div className="text-xs text-cyan-300 max-w-sm bg-cyan-500/10 p-2.5 rounded-lg border border-cyan-500/20">
                    Triggers: 2-Hourly turning schedule, Alpha Alternating Air Mattress requisition, barrier cream.
                  </div>
                )}
              </div>

              {/* Braden Questionnaire */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-3 bg-slate-800/40 rounded-lg border border-slate-700/50">
                  <label className="block text-xs font-medium text-slate-200 mb-1">
                    1. Sensory Perception (Response to pressure discomfort)
                  </label>
                  <select
                    value={sensoryPerception}
                    onChange={(e) => setSensoryPerception(Number(e.target.value))}
                    className="w-full px-3 py-1.5 bg-slate-800 border border-slate-700 rounded text-xs text-slate-100"
                  >
                    <option value={1}>1 - Completely Limited</option>
                    <option value={2}>2 - Very Limited</option>
                    <option value={3}>3 - Slightly Limited</option>
                    <option value={4}>4 - No Impairment</option>
                  </select>
                </div>

                <div className="p-3 bg-slate-800/40 rounded-lg border border-slate-700/50">
                  <label className="block text-xs font-medium text-slate-200 mb-1">
                    2. Moisture (Degree to which skin is exposed to moisture)
                  </label>
                  <select
                    value={moisture}
                    onChange={(e) => setMoisture(Number(e.target.value))}
                    className="w-full px-3 py-1.5 bg-slate-800 border border-slate-700 rounded text-xs text-slate-100"
                  >
                    <option value={1}>1 - Constantly Moist</option>
                    <option value={2}>2 - Very Moist</option>
                    <option value={3}>3 - Occasionally Moist</option>
                    <option value={4}>4 - Rarely Moist</option>
                  </select>
                </div>

                <div className="p-3 bg-slate-800/40 rounded-lg border border-slate-700/50">
                  <label className="block text-xs font-medium text-slate-200 mb-1">
                    3. Physical Activity (Degree of bodily movement)
                  </label>
                  <select
                    value={activity}
                    onChange={(e) => setActivity(Number(e.target.value))}
                    className="w-full px-3 py-1.5 bg-slate-800 border border-slate-700 rounded text-xs text-slate-100"
                  >
                    <option value={1}>1 - Bedfast</option>
                    <option value={2}>2 - Chairfast</option>
                    <option value={3}>3 - Walks Occasionally</option>
                    <option value={4}>4 - Walks Frequently</option>
                  </select>
                </div>

                <div className="p-3 bg-slate-800/40 rounded-lg border border-slate-700/50">
                  <label className="block text-xs font-medium text-slate-200 mb-1">
                    4. Mobility (Ability to change and control body position)
                  </label>
                  <select
                    value={mobility}
                    onChange={(e) => setMobility(Number(e.target.value))}
                    className="w-full px-3 py-1.5 bg-slate-800 border border-slate-700 rounded text-xs text-slate-100"
                  >
                    <option value={1}>1 - Completely Immobile</option>
                    <option value={2}>2 - Very Limited</option>
                    <option value={3}>3 - Slightly Limited</option>
                    <option value={4}>4 - No Limitations</option>
                  </select>
                </div>

                <div className="p-3 bg-slate-800/40 rounded-lg border border-slate-700/50">
                  <label className="block text-xs font-medium text-slate-200 mb-1">
                    5. Nutrition (Usual food intake pattern)
                  </label>
                  <select
                    value={nutrition}
                    onChange={(e) => setNutrition(Number(e.target.value))}
                    className="w-full px-3 py-1.5 bg-slate-800 border border-slate-700 rounded text-xs text-slate-100"
                  >
                    <option value={1}>1 - Very Poor</option>
                    <option value={2}>2 - Probably Inadequate</option>
                    <option value={3}>3 - Adequate</option>
                    <option value={4}>4 - Excellent</option>
                  </select>
                </div>

                <div className="p-3 bg-slate-800/40 rounded-lg border border-slate-700/50">
                  <label className="block text-xs font-medium text-slate-200 mb-1">
                    6. Friction & Shear
                  </label>
                  <select
                    value={frictionShear}
                    onChange={(e) => setFrictionShear(Number(e.target.value))}
                    className="w-full px-3 py-1.5 bg-slate-800 border border-slate-700 rounded text-xs text-slate-100"
                  >
                    <option value={1}>1 - Problem (requires assist, frequent sliding)</option>
                    <option value={2}>2 - Potential Problem (moves feebly)</option>
                    <option value={3}>3 - No Apparent Problem (moves independently)</option>
                  </select>
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  onClick={handleSubmitBraden}
                  disabled={submitting}
                  className="px-5 py-2.5 bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-xs uppercase tracking-wider rounded-lg shadow-lg shadow-cyan-900/30 flex items-center gap-2"
                >
                  <FileCheck className="w-4 h-4" />
                  {submitting ? 'Saving Assessment...' : 'Commit Braden Ulcer Assessment'}
                </button>
              </div>
            </div>
          )}

          {/* Assessment History Table */}
          <div className="space-y-3 pt-4 border-t border-slate-800">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Previous Assessments History ({history.length})
            </h4>

            {history.length === 0 ? (
              <p className="text-xs text-slate-500 py-2">No previous assessments on record for this patient.</p>
            ) : (
              <div className="space-y-2">
                {history.map((rec) => (
                  <div
                    key={rec.id}
                    className="p-3 bg-slate-800/40 rounded-xl border border-slate-800 flex items-center justify-between text-xs"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-white">
                          Score: {rec.score} ({rec.riskLevel})
                        </span>
                        <span className="text-[11px] text-slate-400">
                          {new Date(rec.assessedAt).toLocaleString()} by {rec.assessedBy}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-1">
                        Interventions: {rec.actionPlanInterventionsJson?.join('; ') || 'None'}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
