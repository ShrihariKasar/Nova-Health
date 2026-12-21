import React, { useState, useEffect } from 'react';
import {
  Stethoscope,
  X,
  Plus,
  Clock,
  UserCheck,
  CheckCircle,
  AlertCircle,
  FileText,
  HeartPulse,
  Activity,
  Wind,
  Coffee,
  ShieldAlert,
  ChevronDown,
  ChevronUp,
  DollarSign,
  Send,
  Trash2,
  Calendar,
} from 'lucide-react';
import {
  ipdService,
  InpatientAdmissionRecord,
  InpatientClinicalRoundRecord,
  InpatientCpoeDirectiveRecord,
} from '../../services/ipdService';

interface ClinicalRoundsModalProps {
  isOpen: boolean;
  onClose: () => void;
  admission: InpatientAdmissionRecord | null;
  onRoundSaved?: () => void;
}

export const ClinicalRoundsModal: React.FC<ClinicalRoundsModalProps> = ({
  isOpen,
  onClose,
  admission,
  onRoundSaved,
}) => {
  const [activeTab, setActiveTab] = useState<'NEW_ROUND' | 'HISTORY'>('NEW_ROUND');
  const [history, setHistory] = useState<InpatientClinicalRoundRecord[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [expandedRoundId, setExpandedRoundId] = useState<string | null>(null);

  // Form State
  const [roundType, setRoundType] = useState<'CHIEF_CONSULTANT' | 'REGULAR_VISIT' | 'EMERGENCY_CALL' | 'CROSS_REFERENCE' | 'RMO_NIGHT_ROUND'>('REGULAR_VISIT');
  const [codeStatus, setCodeStatus] = useState<'FULL_CODE' | 'DNR' | 'DNI'>('FULL_CODE');
  const [codeNotes, setCodeNotes] = useState('');
  const [codeConfirmedWith, setCodeConfirmedWith] = useState('');

  // SOAP fields
  const [subjective, setSubjective] = useState('');
  const [objective, setObjective] = useState('');
  const [assessment, setAssessment] = useState('');
  const [planOfCare, setPlanOfCare] = useState('');

  // Billing
  const [isBillable, setIsBillable] = useState(true);
  const [visitFee, setVisitFee] = useState<string>('800.00');

  // Directives builder
  const [directives, setDirectives] = useState<Array<{
    orderType: string;
    directiveText: string;
    dietCategory?: string;
    oxygenDevice?: string;
    oxygenFlowLpm?: string;
    targetSpo2Percent?: number;
    activityLimit?: string;
  }>>([]);

  // Directives subform
  const [addDirectiveType, setAddDirectiveType] = useState<'DIET' | 'OXYGEN_THERAPY' | 'ACTIVITY' | 'NURSING_CARE'>('DIET');
  const [dirText, setDirText] = useState('');
  const [dirDiet, setDirDiet] = useState('NORMAL_REGULAR');
  const [dirO2Device, setDirO2Device] = useState('NASAL_CANNULA');
  const [dirO2Flow, setDirO2Flow] = useState('2.0');
  const [dirTargetSpo2, setDirTargetSpo2] = useState(95);
  const [dirActivity, setDirActivity] = useState('AMBULATE_AS_TOLERATED');

  useEffect(() => {
    if (!isOpen || !admission) return;
    loadRounds();
  }, [isOpen, admission]);

  const loadRounds = async () => {
    if (!admission) return;
    try {
      setLoadingHistory(true);
      const data = await ipdService.getRounds(admission.id);
      setHistory(data);
      if (data.length > 0) {
        setExpandedRoundId(data[0].id);
      }
    } catch (err) {
      console.error('Failed to load rounds:', err);
    } finally {
      setLoadingHistory(false);
    }
  };

  const handleAddDirective = () => {
    let text = dirText.trim();
    if (!text) {
      if (addDirectiveType === 'DIET') text = `Diet order: ${dirDiet.replace(/_/g, ' ')}`;
      else if (addDirectiveType === 'OXYGEN_THERAPY') text = `${dirO2Device.replace(/_/g, ' ')} at ${dirO2Flow} LPM (Target SpO2 >= ${dirTargetSpo2}%)`;
      else if (addDirectiveType === 'ACTIVITY') text = `Activity protocol: ${dirActivity.replace(/_/g, ' ')}`;
      else text = 'Nursing routine protocol';
    }

    setDirectives([
      ...directives,
      {
        orderType: addDirectiveType,
        directiveText: text,
        dietCategory: addDirectiveType === 'DIET' ? dirDiet : undefined,
        oxygenDevice: addDirectiveType === 'OXYGEN_THERAPY' ? dirO2Device : undefined,
        oxygenFlowLpm: addDirectiveType === 'OXYGEN_THERAPY' ? dirO2Flow : undefined,
        targetSpo2Percent: addDirectiveType === 'OXYGEN_THERAPY' ? dirTargetSpo2 : undefined,
        activityLimit: addDirectiveType === 'ACTIVITY' ? dirActivity : undefined,
      },
    ]);

    setDirText('');
  };

  const handleRemoveDirective = (index: number) => {
    setDirectives(directives.filter((_, i) => i !== index));
  };

  const handleSubmitRound = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!admission) return;

    if (!assessment.trim() && !planOfCare.trim() && !subjective.trim()) {
      alert('Please fill out at least one SOAP section (Subjective, Objective, Assessment, or Plan).');
      return;
    }

    try {
      setSubmitting(true);
      const payload = {
        admissionId: admission.id,
        roundType,
        subjectiveNotes: subjective,
        objectiveFindings: objective,
        assessment,
        planOfCare,
        codeStatus,
        codeStatusDiscussionNotes: codeNotes,
        codeStatusConfirmedWith: codeConfirmedWith,
        isBillable,
        visitFee,
        directives,
      };

      await ipdService.createRound(admission.id, payload);
      alert('Inpatient clinical round & directives successfully recorded!');

      // Reset form
      setSubjective('');
      setObjective('');
      setAssessment('');
      setPlanOfCare('');
      setDirectives([]);
      setCodeNotes('');
      setCodeConfirmedWith('');
      setActiveTab('HISTORY');

      loadRounds();
      if (onRoundSaved) onRoundSaved();
    } catch (err: any) {
      console.error('Failed to save round:', err);
      alert(err.response?.data?.error || 'Failed to record clinical round.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen || !admission) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in overflow-y-auto">
      <div className="relative w-full max-w-4xl max-h-[92vh] flex flex-col bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden my-auto">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-teal-500/10 dark:bg-teal-500/20 text-teal-600 dark:text-teal-400 flex items-center justify-center font-bold">
              <Stethoscope className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-bold text-slate-800 dark:text-slate-100">
                  Doctor Clinical Round & SOAP Note
                </h2>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-teal-100 dark:bg-teal-900/40 text-teal-700 dark:text-teal-300">
                  Bed {admission.bedNumber || 'Unassigned'}
                </span>
                <span className="px-2 py-0.5 rounded text-xs font-medium bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300">
                  {admission.wardName}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Patient: <span className="font-semibold text-slate-700 dark:text-slate-200">{admission.patientName}</span> ({admission.uhid}) • Attending: Dr. {admission.doctor || 'Unassigned'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Controls */}
        <div className="flex border-b border-slate-200 dark:border-slate-800 px-6 bg-white dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setActiveTab('NEW_ROUND')}
            className={`py-3 px-4 font-semibold text-sm border-b-2 flex items-center gap-2 transition-colors ${
              activeTab === 'NEW_ROUND'
                ? 'border-teal-500 text-teal-600 dark:text-teal-400'
                : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400'
            }`}
          >
            <FileText className="w-4 h-4" />
            New Progress Round
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('HISTORY')}
            className={`py-3 px-4 font-semibold text-sm border-b-2 flex items-center gap-2 transition-colors ${
              activeTab === 'HISTORY'
                ? 'border-teal-500 text-teal-600 dark:text-teal-400'
                : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400'
            }`}
          >
            <Clock className="w-4 h-4" />
            Round History ({history.length})
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {activeTab === 'NEW_ROUND' ? (
            <form onSubmit={handleSubmitRound} className="space-y-6">
              {/* Round Type & Code Status Bar */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5 uppercase tracking-wider">
                    Round Type
                  </label>
                  <select
                    value={roundType}
                    onChange={(e: any) => setRoundType(e.target.value)}
                    className="w-full text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
                  >
                    <option value="REGULAR_VISIT">Regular Ward Visit</option>
                    <option value="CHIEF_CONSULTANT">Chief Consultant Round</option>
                    <option value="EMERGENCY_CALL">Emergency Bedside Call</option>
                    <option value="CROSS_REFERENCE">Cross-Reference Review</option>
                    <option value="RMO_NIGHT_ROUND">RMO Night Round</option>
                  </select>
                </div>

                {/* Resuscitation Code Status */}
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5 uppercase tracking-wider flex items-center justify-between">
                    <span>Resuscitation Code Status</span>
                    <span className="text-[10px] text-slate-400">NABH Directive</span>
                  </label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setCodeStatus('FULL_CODE')}
                      className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-bold transition-all border ${
                        codeStatus === 'FULL_CODE'
                          ? 'bg-emerald-500 text-white border-emerald-600 shadow-sm'
                          : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      Full Code
                    </button>
                    <button
                      type="button"
                      onClick={() => setCodeStatus('DNR')}
                      className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-bold transition-all border ${
                        codeStatus === 'DNR'
                          ? 'bg-rose-600 text-white border-rose-700 shadow-sm'
                          : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      DNR
                    </button>
                    <button
                      type="button"
                      onClick={() => setCodeStatus('DNI')}
                      className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-bold transition-all border ${
                        codeStatus === 'DNI'
                          ? 'bg-amber-600 text-white border-amber-700 shadow-sm'
                          : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      DNI
                    </button>
                  </div>
                </div>

                {/* Conditional Code Status Fields */}
                {codeStatus !== 'FULL_CODE' && (
                  <div className="col-span-full bg-rose-50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900/50 p-3 rounded-lg space-y-2">
                    <div className="flex items-center gap-2 text-rose-700 dark:text-rose-400 font-semibold text-xs">
                      <ShieldAlert className="w-4 h-4" />
                      Legal Consent & Family Goals-of-Care Record ({codeStatus})
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      <div>
                        <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300 block mb-1">
                          Confirmed with (Family/Attendant Name)
                        </label>
                        <input
                          type="text"
                          value={codeConfirmedWith}
                          onChange={(e) => setCodeConfirmedWith(e.target.value)}
                          placeholder="e.g. Spouse: Sunita Kumar"
                          className="w-full text-xs rounded border border-rose-300 dark:border-rose-800 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-slate-800 dark:text-slate-100"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300 block mb-1">
                          Discussion & Clinical Justification
                        </label>
                        <input
                          type="text"
                          value={codeNotes}
                          onChange={(e) => setCodeNotes(e.target.value)}
                          placeholder="End-stage palliative goals discussed with relatives"
                          className="w-full text-xs rounded border border-rose-300 dark:border-rose-800 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-slate-800 dark:text-slate-100"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* SOAP Note 4-Quadrant Grid */}
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 uppercase tracking-wider flex items-center gap-2">
                    <FileText className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                    SOAP Clinical Progress Format
                  </h3>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    Subjective • Objective • Assessment • Plan
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* S - Subjective */}
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 bg-white dark:bg-slate-850">
                    <div className="flex items-center gap-2 mb-2 text-teal-700 dark:text-teal-400 font-bold text-xs uppercase tracking-wider">
                      <span className="w-5 h-5 rounded-full bg-teal-100 dark:bg-teal-900/60 text-teal-700 dark:text-teal-300 flex items-center justify-center text-[11px]">
                        S
                      </span>
                      Subjective Complaints
                    </div>
                    <textarea
                      rows={3}
                      value={subjective}
                      onChange={(e) => setSubjective(e.target.value)}
                      placeholder="Patient statements, symptoms (pain score, sleep, nausea, bowel movements)..."
                      className="w-full text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900 px-3 py-2 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-teal-500 resize-none"
                    />
                  </div>

                  {/* O - Objective */}
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 bg-white dark:bg-slate-850">
                    <div className="flex items-center gap-2 mb-2 text-blue-700 dark:text-blue-400 font-bold text-xs uppercase tracking-wider">
                      <span className="w-5 h-5 rounded-full bg-blue-100 dark:bg-blue-900/60 text-blue-700 dark:text-blue-300 flex items-center justify-center text-[11px]">
                        O
                      </span>
                      Objective Findings & Exam
                    </div>
                    <textarea
                      rows={3}
                      value={objective}
                      onChange={(e) => setObjective(e.target.value)}
                      placeholder="Bedside examination: Chest auscultation, abdominal tenderness, incision/drain status, edema..."
                      className="w-full text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900 px-3 py-2 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-500 resize-none"
                    />
                  </div>

                  {/* A - Assessment */}
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 bg-white dark:bg-slate-850">
                    <div className="flex items-center gap-2 mb-2 text-purple-700 dark:text-purple-400 font-bold text-xs uppercase tracking-wider">
                      <span className="w-5 h-5 rounded-full bg-purple-100 dark:bg-purple-900/60 text-purple-700 dark:text-purple-300 flex items-center justify-center text-[11px]">
                        A
                      </span>
                      Clinical Assessment
                    </div>
                    <textarea
                      rows={3}
                      value={assessment}
                      onChange={(e) => setAssessment(e.target.value)}
                      placeholder="Clinical synthesis: Improving / stable / deteriorating, differential diagnostic updates..."
                      className="w-full text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900 px-3 py-2 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-purple-500 resize-none"
                    />
                  </div>

                  {/* P - Plan */}
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 bg-white dark:bg-slate-850">
                    <div className="flex items-center gap-2 mb-2 text-emerald-700 dark:text-emerald-400 font-bold text-xs uppercase tracking-wider">
                      <span className="w-5 h-5 rounded-full bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center text-[11px]">
                        P
                      </span>
                      Plan of Care & Milestones
                    </div>
                    <textarea
                      rows={3}
                      value={planOfCare}
                      onChange={(e) => setPlanOfCare(e.target.value)}
                      placeholder="Action plan: Discharge readiness criteria, lab/imaging workup, medication step-down..."
                      className="w-full text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900 px-3 py-2 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-emerald-500 resize-none"
                    />
                  </div>
                </div>
              </div>

              {/* Embedded Inpatient CPOE Directives */}
              <div className="space-y-3 bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Activity className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                    <h4 className="text-xs font-bold text-slate-800 dark:text-slate-100 uppercase tracking-wider">
                      Inpatient CPOE Clinical Directives
                    </h4>
                  </div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Directives execute immediately on save
                  </span>
                </div>

                {/* Sub-form to add directive */}
                <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
                  <div>
                    <label className="text-[11px] font-semibold text-slate-500 block mb-1">Order Category</label>
                    <select
                      value={addDirectiveType}
                      onChange={(e: any) => setAddDirectiveType(e.target.value)}
                      className="w-full text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1.5 text-slate-800 dark:text-slate-100"
                    >
                      <option value="DIET">Diet Protocol</option>
                      <option value="OXYGEN_THERAPY">Oxygen Flow Therapy</option>
                      <option value="ACTIVITY">Activity & Ambulation</option>
                      <option value="NURSING_CARE">Nursing Directive</option>
                    </select>
                  </div>

                  {/* Category-specific options */}
                  {addDirectiveType === 'DIET' && (
                    <div className="md:col-span-2">
                      <label className="text-[11px] font-semibold text-slate-500 block mb-1">Diet Protocol</label>
                      <select
                        value={dirDiet}
                        onChange={(e) => setDirDiet(e.target.value)}
                        className="w-full text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1.5 text-slate-800 dark:text-slate-100"
                      >
                        <option value="NORMAL_REGULAR">Normal Regular Diet</option>
                        <option value="SOFT">Soft Diet</option>
                        <option value="DIABETIC">Diabetic Protocol</option>
                        <option value="RENAL">Renal Low-Protein Diet</option>
                        <option value="CLEAR_LIQUID">Clear Liquid Only</option>
                        <option value="HIGH_PROTEIN">High Protein Diet</option>
                        <option value="NPO">NPO (Nil Per Os - Fasting)</option>
                      </select>
                    </div>
                  )}

                  {addDirectiveType === 'OXYGEN_THERAPY' && (
                    <div className="md:col-span-2 grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[11px] font-semibold text-slate-500 block mb-1">Delivery Device</label>
                        <select
                          value={dirO2Device}
                          onChange={(e) => setDirO2Device(e.target.value)}
                          className="w-full text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1.5 text-slate-800 dark:text-slate-100"
                        >
                          <option value="ROOM_AIR">Room Air</option>
                          <option value="NASAL_CANNULA">Nasal Cannula</option>
                          <option value="SIMPLE_FACE_MASK">Simple Face Mask</option>
                          <option value="NON_REBREATHER_MASK">NRB Mask</option>
                          <option value="VENTURI_MASK">Venturi Mask</option>
                          <option value="HIGH_FLOW_NASAL_CANNULA">High Flow (HFNC)</option>
                          <option value="BIPAP_NIV">BiPAP NIV</option>
                          <option value="MECHANICAL_VENTILATOR">Invasive Ventilator</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-[11px] font-semibold text-slate-500 block mb-1">Flow / Target SpO2</label>
                        <div className="flex gap-1">
                          <input
                            type="text"
                            value={dirO2Flow}
                            onChange={(e) => setDirO2Flow(e.target.value)}
                            placeholder="Flow LPM"
                            className="w-1/2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1.5 text-slate-800 dark:text-slate-100"
                          />
                          <input
                            type="number"
                            value={dirTargetSpo2}
                            onChange={(e) => setDirTargetSpo2(Number(e.target.value))}
                            placeholder="Target %"
                            className="w-1/2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1.5 text-slate-800 dark:text-slate-100"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {addDirectiveType === 'ACTIVITY' && (
                    <div className="md:col-span-2">
                      <label className="text-[11px] font-semibold text-slate-500 block mb-1">Activity Limits</label>
                      <select
                        value={dirActivity}
                        onChange={(e) => setDirActivity(e.target.value)}
                        className="w-full text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1.5 text-slate-800 dark:text-slate-100"
                      >
                        <option value="STRICT_BED_REST">Strict Bed Rest</option>
                        <option value="BED_REST_WITH_COMMODE">Bed Rest with Commode Privileges</option>
                        <option value="UP_IN_CHAIR">Up in Chair</option>
                        <option value="ASSISTED_AMBULATION">Assisted Ambulation with Nurse</option>
                        <option value="AMBULATE_AS_TOLERATED">Ambulate as Tolerated</option>
                      </select>
                    </div>
                  )}

                  {addDirectiveType === 'NURSING_CARE' && (
                    <div className="md:col-span-2">
                      <label className="text-[11px] font-semibold text-slate-500 block mb-1">Directive Details</label>
                      <input
                        type="text"
                        value={dirText}
                        onChange={(e) => setDirText(e.target.value)}
                        placeholder="e.g. Elevate limb, drain output measurement q4h..."
                        className="w-full text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-slate-800 dark:text-slate-100"
                      />
                    </div>
                  )}

                  <div className="flex items-end">
                    <button
                      type="button"
                      onClick={handleAddDirective}
                      className="w-full py-1.5 px-3 rounded text-xs font-semibold bg-teal-600 hover:bg-teal-700 text-white flex items-center justify-center gap-1 transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Directive
                    </button>
                  </div>
                </div>

                {/* Staged Directives List */}
                {directives.length > 0 && (
                  <div className="space-y-1.5 mt-2">
                    {directives.map((d, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between text-xs p-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                      >
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300">
                            {d.orderType.replace(/_/g, ' ')}
                          </span>
                          <span className="text-slate-700 dark:text-slate-200 font-medium">
                            {d.directiveText}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveDirective(idx)}
                          className="text-slate-400 hover:text-rose-500 p-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Visit Billing & Accounts Compensation */}
              <div className="flex items-center justify-between p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-850">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                    <DollarSign className="w-4 h-4" />
                  </div>
                  <div>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isBillable}
                        onChange={(e) => setIsBillable(e.target.checked)}
                        className="w-4 h-4 text-teal-600 rounded border-slate-300 focus:ring-teal-500"
                      />
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                        Billable Inpatient Clinical Visit
                      </span>
                    </label>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Auto-computes attending doctor visit tariff for patient bill and accounts ledger share.
                    </p>
                  </div>
                </div>

                {isBillable && (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-500 font-medium">Visit Tariff (₹):</span>
                    <input
                      type="text"
                      value={visitFee}
                      onChange={(e) => setVisitFee(e.target.value)}
                      className="w-24 text-right text-xs font-bold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-slate-800 dark:text-slate-100"
                    />
                  </div>
                )}
              </div>

              {/* Submit Buttons */}
              <div className="flex justify-end gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-6 py-2 rounded-xl text-xs font-bold bg-teal-600 hover:bg-teal-700 text-white flex items-center gap-2 shadow-lg shadow-teal-600/20 disabled:opacity-50 transition-all"
                >
                  <Send className="w-3.5 h-3.5" />
                  {submitting ? 'Recording Round...' : 'Sign & Record Clinical Round'}
                </button>
              </div>
            </form>
          ) : (
            /* History & Timeline Tab */
            <div className="space-y-4">
              {loadingHistory ? (
                <div className="text-center py-12 text-slate-400 text-xs">
                  Loading clinical round history...
                </div>
              ) : history.length === 0 ? (
                <div className="text-center py-12 text-slate-400 text-xs">
                  No clinical rounds recorded yet for this admission.
                </div>
              ) : (
                <div className="space-y-3">
                  {history.map((r) => {
                    const isExpanded = expandedRoundId === r.id;
                    return (
                      <div
                        key={r.id}
                        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-850 shadow-sm overflow-hidden"
                      >
                        <div
                          onClick={() => setExpandedRoundId(isExpanded ? null : r.id)}
                          className="flex items-center justify-between p-4 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                        >
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-lg bg-teal-500/10 text-teal-600 flex items-center justify-center font-bold text-xs">
                              <Stethoscope className="w-4 h-4" />
                            </div>
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-xs text-slate-800 dark:text-slate-100">
                                  Dr. {r.doctorName}
                                </span>
                                <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                                  {r.roundType.replace(/_/g, ' ')}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                    r.codeStatus === 'FULL_CODE'
                                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300'
                                      : 'bg-rose-100 text-rose-800 dark:bg-rose-900/30 dark:text-rose-300'
                                  }`}
                                >
                                  {r.codeStatus}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-400 flex items-center gap-1 mt-0.5">
                                <Calendar className="w-3 h-3" />
                                {new Date(r.roundTimestamp).toLocaleString()} • Tariff: ₹{Number(r.visitFee).toLocaleString()}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            {r.directives && r.directives.length > 0 && (
                              <span className="text-[11px] font-semibold text-teal-600 dark:text-teal-400 bg-teal-50 dark:bg-teal-900/30 px-2 py-0.5 rounded">
                                {r.directives.length} directive(s)
                              </span>
                            )}
                            {isExpanded ? (
                              <ChevronUp className="w-4 h-4 text-slate-400" />
                            ) : (
                              <ChevronDown className="w-4 h-4 text-slate-400" />
                            )}
                          </div>
                        </div>

                        {/* Collapsible Content */}
                        {isExpanded && (
                          <div className="p-4 pt-0 border-t border-slate-100 dark:border-slate-800 space-y-3 mt-2">
                            {/* SOAP Details */}
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
                              {r.subjectiveNotes && (
                                <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-xs">
                                  <span className="font-bold text-teal-600 block mb-1">Subjective (S):</span>
                                  <p className="text-slate-700 dark:text-slate-300 whitespace-pre-line">{r.subjectiveNotes}</p>
                                </div>
                              )}
                              {r.objectiveFindings && (
                                <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-xs">
                                  <span className="font-bold text-blue-600 block mb-1">Objective (O):</span>
                                  <p className="text-slate-700 dark:text-slate-300 whitespace-pre-line">{r.objectiveFindings}</p>
                                </div>
                              )}
                              {r.assessment && (
                                <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-xs">
                                  <span className="font-bold text-purple-600 block mb-1">Assessment (A):</span>
                                  <p className="text-slate-700 dark:text-slate-300 whitespace-pre-line">{r.assessment}</p>
                                </div>
                              )}
                              {r.planOfCare && (
                                <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-xs">
                                  <span className="font-bold text-emerald-600 block mb-1">Plan of Care (P):</span>
                                  <p className="text-slate-700 dark:text-slate-300 whitespace-pre-line">{r.planOfCare}</p>
                                </div>
                              )}
                            </div>

                            {/* Directives in this round */}
                            {r.directives && r.directives.length > 0 && (
                              <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block mb-1.5">
                                  Directives Ordered in this Round
                                </span>
                                <div className="space-y-1.5">
                                  {r.directives.map((dir) => (
                                    <div
                                      key={dir.id}
                                      className="flex items-center justify-between text-xs p-2 rounded bg-slate-100 dark:bg-slate-800/80"
                                    >
                                      <div className="flex items-center gap-2">
                                        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-teal-100 dark:bg-teal-900 text-teal-800 dark:text-teal-200">
                                          {dir.orderType}
                                        </span>
                                        <span className="text-slate-700 dark:text-slate-200">{dir.directiveText}</span>
                                      </div>
                                      <span
                                        className={`text-[10px] font-semibold ${
                                          dir.isActive ? 'text-emerald-600' : 'text-slate-400 line-through'
                                        }`}
                                      >
                                        {dir.isActive ? 'Active' : 'Discontinued'}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}

                            {/* Code Status Confirmation if DNR/DNI */}
                            {r.codeStatus !== 'FULL_CODE' && r.codeStatusConfirmedWith && (
                              <div className="p-2 rounded bg-rose-50 dark:bg-rose-950/20 text-xs text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900">
                                <span className="font-bold">Code Status {r.codeStatus}:</span> Confirmed with {r.codeStatusConfirmedWith}. Notes: {r.codeStatusDiscussionNotes || 'N/A'}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
