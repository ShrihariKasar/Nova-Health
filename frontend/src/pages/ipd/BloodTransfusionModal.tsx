import React, { useState, useEffect } from 'react';
import {
  X,
  Droplet,
  ShieldAlert,
  AlertTriangle,
  CheckCircle2,
  Users,
  Activity,
  Clock,
  Sparkles,
  Send,
  HeartPulse,
  Ban,
  FileCheck2,
} from 'lucide-react';
import {
  InpatientAdmissionRecord,
  InpatientBloodTransfusionRecord,
  ipdService,
} from '../../services/ipdService';

interface BloodTransfusionModalProps {
  isOpen: boolean;
  onClose: () => void;
  admission: InpatientAdmissionRecord | null;
  onUpdated?: () => void;
}

export const BloodTransfusionModal: React.FC<BloodTransfusionModalProps> = ({
  isOpen,
  onClose,
  admission,
  onUpdated,
}) => {
  const [activeTab, setActiveTab] = useState<'REQUISITION' | 'VERIFY_START' | 'MONITORING' | 'LOGS'>('REQUISITION');
  const [transfusions, setTransfusions] = useState<InpatientBloodTransfusionRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string>('');

  // Requisition Form state
  const [bloodComponent, setBloodComponent] = useState<'PRBC' | 'FFP' | 'PLATELETS' | 'CRYOPRECIPITATE' | 'WHOLE_BLOOD'>('PRBC');
  const [unitsRequested, setUnitsRequested] = useState<number>(1);
  const [clinicalIndication, setClinicalIndication] = useState<string>('');

  // Two-Nurse Verification & Start Infusion state
  const [selectedVerifyTransfusion, setSelectedVerifyTransfusion] = useState<InpatientBloodTransfusionRecord | null>(null);
  const [bagSerialNumber, setBagSerialNumber] = useState<string>('');
  const [donorBloodGroup, setDonorBloodGroup] = useState<string>('');
  const [crossMatchReference, setCrossMatchReference] = useState<string>('');
  // the second nurse is chosen from the IPD ward's nurses; the server records exactly that nurse
  const [witnessNurseId, setWitnessNurseId] = useState<string>('');
  const [wardNurses, setWardNurses] = useState<Array<{ id: string; name: string }>>([]);
  const [dualConfirmed, setDualConfirmed] = useState<boolean>(false);
  // readings start blank: the nurse enters what was measured (gap §30.6 follow-up, 9 Dec 2026)
  const [baseVitals, setBaseVitals] = useState({ temp: '', pulse: '', bp: '', rr: '', spo2: '' });

  // Vitals Logging state
  const [selectedMonitorTransfusion, setSelectedMonitorTransfusion] = useState<InpatientBloodTransfusionRecord | null>(null);
  const [vitalsType, setVitalsType] = useState<'15MIN' | 'HOURLY'>('15MIN');
  const NO_MONITOR = { temp: '', pulse: '', bp: '', rr: '', spo2: '', reactionSigns: '' };
  const [monitorVitals, setMonitorVitals] = useState(NO_MONITOR);

  // Adverse Reaction Emergency Stop state
  const [showStopReactionModal, setShowStopReactionModal] = useState<boolean>(false);
  const [reactionType, setReactionType] = useState<string>('FEBRILE_NON_HEMOLYTIC');
  const [reactionSymptoms, setReactionSymptoms] = useState<string>('');
  const [emergencyInterventions, setEmergencyInterventions] = useState<string>('');
  const [bloodBankNotified, setBloodBankNotified] = useState<boolean>(false);
  const [unitReturned, setUnitReturned] = useState<boolean>(false);

  // Post Transfusion Vitals completion state
  const [postVitals, setPostVitals] = useState({ temp: '', pulse: '', bp: '', rr: '', spo2: '' });

  useEffect(() => {
    if (isOpen && admission) {
      loadTransfusions();
      ipdService.getIpdNurses().then(setWardNurses).catch(() => setWardNurses([]));
    }
  }, [isOpen, admission]);

  const loadTransfusions = async () => {
    if (!admission) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const data = await ipdService.getBloodTransfusions(admission.id);
      setTransfusions(data);
      // If there's an ongoing transfusion, pre-select it for monitoring
      const inProgress = data.find((t) => t.status === 'IN_TRANSFUSION');
      if (inProgress) {
        setSelectedMonitorTransfusion(inProgress);
      }
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || err.message || 'Failed to load transfusion records.');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateRequisition = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!admission) return;

    setSubmitting(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      await ipdService.createBloodTransfusion(admission.id, {
        bloodComponent,
        unitsRequested,
        clinicalIndication,
      });
      setSuccessMsg(`Requisition for ${unitsRequested} unit(s) of ${bloodComponent} placed successfully.`);
      await loadTransfusions();
      if (onUpdated) onUpdated();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || err.message || 'Failed to place blood requisition.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyAndStart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVerifyTransfusion) return;
    if (!bagSerialNumber.trim()) {
      setErrorMsg('Blood Bag Serial Number is mandatory.');
      return;
    }
    if (!dualConfirmed) {
      setErrorMsg('NABH COP.6 Mandate: Independent two-nurse bedside verification checklist must be confirmed.');
      return;
    }
    if (!witnessNurseId) {
      setErrorMsg('Choose the second nurse who checked the bag and the patient with you.');
      return;
    }

    setSubmitting(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      await ipdService.verifyAndStartBloodTransfusion(selectedVerifyTransfusion.id, {
        bagSerialNumber: bagSerialNumber.trim(),
        donorBloodGroup: donorBloodGroup.trim() || admission?.patientBloodGroup || '',
        patientBloodGroup: admission?.patientBloodGroup || '',
        crossMatchReference: crossMatchReference.trim(),
        dualVerificationConfirmed: true,
        nurseWitnessId: witnessNurseId,
        baselineVitalsJson: {
          ...baseVitals,
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      });
      setSuccessMsg('Bedside dual-nurse verification complete. Transfusion commenced.');
      setSelectedVerifyTransfusion(null);
      setDualConfirmed(false);
      setBagSerialNumber('');
      setWitnessNurseId('');
      await loadTransfusions();
      setActiveTab('MONITORING');
      if (onUpdated) onUpdated();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || err.message || 'Failed to verify and start transfusion.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogVitals = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMonitorTransfusion) return;

    setSubmitting(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      await ipdService.logBloodTransfusionVitals(selectedMonitorTransfusion.id, {
        vitalsType,
        vitals: {
          ...monitorVitals,
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      });
      setSuccessMsg(`${vitalsType === '15MIN' ? '15-Minute' : 'Hourly'} transfusion vitals recorded.`);
      setMonitorVitals(NO_MONITOR);
      await loadTransfusions();
      if (onUpdated) onUpdated();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || err.message || 'Failed to log transfusion vitals.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEmergencyStop = async () => {
    if (!selectedMonitorTransfusion) return;

    setSubmitting(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      await ipdService.stopBloodTransfusionReaction(selectedMonitorTransfusion.id, {
        reactionType,
        reactionSymptoms,
        emergencyInterventions,
        bloodBankNotified,
        unitReturned,
      });
      setSuccessMsg('Transfusion stopped and the reaction recorded.');
      setShowStopReactionModal(false);
      await loadTransfusions();
      if (onUpdated) onUpdated();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || err.message || 'Failed to stop transfusion.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCompleteTransfusion = async () => {
    if (!selectedMonitorTransfusion) return;

    setSubmitting(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      await ipdService.completeBloodTransfusion(selectedMonitorTransfusion.id, {
        postVitals: {
          ...postVitals,
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      });
      setSuccessMsg('Transfusion marked completed with post-transfusion vitals documented.');
      await loadTransfusions();
      if (onUpdated) onUpdated();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || err.message || 'Failed to complete transfusion.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen || !admission) return null;

  const activeTransfusions = transfusions.filter((t) => t.status === 'IN_TRANSFUSION');
  const orderedTransfusions = transfusions.filter((t) => t.status === 'ORDERED' || t.status === 'CROSS_MATCHED');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="relative w-full max-w-5xl max-h-[92vh] flex flex-col bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl overflow-hidden text-slate-100">
        
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-700/80 bg-slate-800/80">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-rose-500/20 text-rose-400 border border-rose-500/30">
              <Droplet className="w-6 h-6 fill-rose-500/30" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xl font-bold tracking-tight text-white">Blood Bank & Bedside Transfusion Monitoring</h2>
                <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-rose-950 text-rose-300 border border-rose-700/50">
                  NABH COP.6 Hemovigilance
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Two-Nurse Pre-Transfusion Verification • 15-Minute Reaction Window • Emergency Stop Protocol
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700/50 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Patient Demographics & Blood Group Badge */}
        <div className="px-6 py-2.5 bg-slate-800/40 border-b border-slate-700/60 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-4">
            <div>
              <span className="text-slate-400">Patient: </span>
              <span className="font-semibold text-slate-100">{admission.patientName}</span>
              <span className="text-slate-400 ml-1">({admission.patientGender}, {admission.patientAge ?? 'N/A'}y)</span>
            </div>
            <div>
              <span className="text-slate-400">UHID: </span>
              <span className="font-mono font-medium text-cyan-300">{admission.uhid}</span>
            </div>
            <div>
              <span className="text-slate-400">Ward & Bed: </span>
              <span className="font-medium text-amber-300">{admission.wardName} • Bed {admission.bedNumber}</span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-slate-400">Patient Blood Group:</span>
            <span className="px-2.5 py-1 rounded-md bg-rose-600 text-white font-bold text-xs flex items-center gap-1 shadow">
              <Droplet className="w-3.5 h-3.5 fill-white" />
              {admission.patientBloodGroup || 'O POSITIVE'}
            </span>
          </div>
        </div>

        {/* Active Transfusion Banner */}
        {activeTransfusions.length > 0 && (
          <div className="px-6 py-3 bg-rose-950/80 border-b border-rose-600/60 flex items-center justify-between text-rose-200">
            <div className="flex items-center gap-3">
              <HeartPulse className="w-6 h-6 text-rose-400 animate-pulse flex-shrink-0" />
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-rose-300">
                  Active Transfusion In Progress: {activeTransfusions[0].bloodComponent} ({activeTransfusions[0].unitsRequested} Unit)
                </p>
                <p className="text-xs text-rose-100 mt-0.5">
                  Bag Serial: <span className="font-mono font-semibold">{activeTransfusions[0].bagSerialNumber}</span> • Verified By: {activeTransfusions[0].nursePrimaryName || 'Primary Nurse'} & {activeTransfusions[0].nurseWitnessName || 'Witness Nurse'}
                </p>
              </div>
            </div>
            <button
              onClick={() => {
                setSelectedMonitorTransfusion(activeTransfusions[0]);
                setShowStopReactionModal(true);
              }}
              className="px-3 py-1.5 text-xs font-bold rounded-lg bg-red-600 hover:bg-red-500 text-white shadow-lg transition-colors flex items-center gap-1.5 animate-bounce"
            >
              <Ban className="w-4 h-4" />
              EMERGENCY STOP - REACTION
            </button>
          </div>
        )}

        {/* Global Notifications */}
        {errorMsg && (
          <div className="mx-6 mt-3 px-4 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 flex-shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
        {successMsg && (
          <div className="mx-6 mt-3 px-4 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="flex border-b border-slate-700/80 px-6 bg-slate-900/50">
          <button
            onClick={() => setActiveTab('REQUISITION')}
            className={`py-3 px-4 text-xs font-semibold border-b-2 transition-all flex items-center gap-2 ${
              activeTab === 'REQUISITION'
                ? 'border-rose-400 text-rose-400 bg-rose-950/30'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Sparkles className="w-4 h-4" />
            Component Requisition ({transfusions.length})
          </button>
          <button
            onClick={() => setActiveTab('VERIFY_START')}
            className={`py-3 px-4 text-xs font-semibold border-b-2 transition-all flex items-center gap-2 ${
              activeTab === 'VERIFY_START'
                ? 'border-rose-400 text-rose-400 bg-rose-950/30'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Users className="w-4 h-4" />
            Two-Nurse Bedside Verification ({orderedTransfusions.length} Ready)
          </button>
          <button
            onClick={() => setActiveTab('MONITORING')}
            className={`py-3 px-4 text-xs font-semibold border-b-2 transition-all flex items-center gap-2 ${
              activeTab === 'MONITORING'
                ? 'border-rose-400 text-rose-400 bg-rose-950/30'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Activity className="w-4 h-4" />
            Transfusion Vitals & Reaction Watch
          </button>
          <button
            onClick={() => setActiveTab('LOGS')}
            className={`py-3 px-4 text-xs font-semibold border-b-2 transition-all flex items-center gap-2 ${
              activeTab === 'LOGS'
                ? 'border-rose-400 text-rose-400 bg-rose-950/30'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <FileCheck2 className="w-4 h-4" />
            Hemovigilance & Reaction Log
          </button>
        </div>

        {/* Tab Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          
          {/* TAB 1: REQUISITION */}
          {activeTab === 'REQUISITION' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              
              {/* Left Column: Requisition Form */}
              <div className="lg:col-span-5 bg-slate-800/50 p-5 rounded-xl border border-slate-700/60 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-700 pb-3">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <Droplet className="w-4 h-4 text-rose-400" />
                    Requisition Blood Component
                  </h3>
                </div>

                <form onSubmit={handleCreateRequisition} className="space-y-4 text-xs">
                  {/* Blood Component Selector */}
                  <div>
                    <label className="block text-slate-300 font-medium mb-1.5">Blood Component</label>
                    <select
                      value={bloodComponent}
                      onChange={(e) => setBloodComponent(e.target.value as any)}
                      className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-slate-200 focus:border-rose-400 focus:outline-none"
                    >
                      <option value="PRBC">Packed Red Blood Cells (PRBC)</option>
                      <option value="FFP">Fresh Frozen Plasma (FFP)</option>
                      <option value="PLATELETS">Random / Single Donor Platelets (RDP/SDP)</option>
                      <option value="CRYOPRECIPITATE">Cryoprecipitate</option>
                      <option value="WHOLE_BLOOD">Whole Blood</option>
                    </select>
                  </div>

                  {/* Units Requested */}
                  <div>
                    <label className="block text-slate-300 font-medium mb-1.5">Units Prescribed</label>
                    <div className="flex items-center gap-3">
                      {[1, 2, 3, 4].map((u) => (
                        <button
                          key={u}
                          type="button"
                          onClick={() => setUnitsRequested(u)}
                          className={`flex-1 py-2 rounded-lg border text-center font-bold transition-all ${
                            unitsRequested === u
                              ? 'bg-rose-500/20 border-rose-500 text-rose-300'
                              : 'bg-slate-800 border-slate-700 text-slate-400 hover:border-slate-600'
                          }`}
                        >
                          {u} {u === 1 ? 'Unit' : 'Units'}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Clinical Indication */}
                  <div>
                    <label className="block text-slate-300 font-medium mb-1">Clinical Indication / Transfusion Trigger</label>
                    <textarea
                      rows={3}
                      value={clinicalIndication}
                      onChange={(e) => setClinicalIndication(e.target.value)}
                      placeholder="e.g. Acute hemorrhagic shock, Hemoglobin < 7 g/dL, severe coagulopathy..."
                      className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-slate-200 placeholder-slate-500 focus:border-rose-400 focus:outline-none"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-2.5 px-4 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold text-xs shadow-lg transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    <Send className="w-4 h-4" />
                    {submitting ? 'Submitting...' : 'Requisition from Blood Bank'}
                  </button>
                </form>
              </div>

              {/* Right Column: Active Transfusion Requests */}
              <div className="lg:col-span-7 bg-slate-800/30 p-5 rounded-xl border border-slate-700/60 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-700 pb-3">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <Activity className="w-4 h-4 text-rose-400" />
                    Requisitioned Blood Components
                  </h3>
                  <span className="text-xs text-slate-400">{transfusions.length} Total</span>
                </div>

                {loading ? (
                  <div className="py-12 text-center text-slate-400 text-xs">Loading requisitions...</div>
                ) : transfusions.length === 0 ? (
                  <div className="py-12 text-center text-slate-500 text-xs">
                    No blood component requisitions recorded for this patient.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {transfusions.map((t) => (
                      <div
                        key={t.id}
                        className={`p-3.5 rounded-xl border transition-all ${
                          t.status === 'IN_TRANSFUSION'
                            ? 'bg-rose-950/30 border-rose-500/60'
                            : t.status === 'STOPPED_REACTION'
                            ? 'bg-red-950/40 border-red-500/80'
                            : 'bg-slate-800/70 border-slate-700/60'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono text-xs text-rose-400 font-semibold">{t.transfusionNumber}</span>
                              <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-rose-950 text-rose-300 border border-rose-800">
                                {t.bloodComponent} ({t.unitsRequested} Unit)
                              </span>
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                t.status === 'IN_TRANSFUSION'
                                  ? 'bg-amber-950 text-amber-300 border border-amber-800 animate-pulse'
                                  : t.status === 'STOPPED_REACTION'
                                  ? 'bg-red-600 text-white'
                                  : t.status === 'COMPLETED'
                                  ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                                  : 'bg-slate-700 text-slate-300'
                              }`}>
                                {t.status.replace('_', ' ')}
                              </span>
                            </div>
                            <p className="text-xs text-slate-200 mt-1">{t.clinicalIndication}</p>
                            {t.bagSerialNumber && (
                              <p className="text-[11px] font-mono text-cyan-300">Bag Serial: {t.bagSerialNumber}</p>
                            )}
                          </div>

                          <div className="flex flex-col items-end gap-2">
                            {(t.status === 'ORDERED' || t.status === 'CROSS_MATCHED') && (
                              <button
                                onClick={() => {
                                  setSelectedVerifyTransfusion(t);
                                  setDonorBloodGroup(admission.patientBloodGroup || '');
                                  setActiveTab('VERIFY_START');
                                }}
                                className="px-3 py-1 text-xs rounded bg-rose-600 hover:bg-rose-500 text-white font-medium flex items-center gap-1 transition-colors"
                              >
                                Two-Nurse Verification
                              </button>
                            )}

                            {t.status === 'IN_TRANSFUSION' && (
                              <button
                                onClick={() => {
                                  setSelectedMonitorTransfusion(t);
                                  setActiveTab('MONITORING');
                                }}
                                className="px-3 py-1 text-xs rounded bg-amber-600 hover:bg-amber-500 text-white font-medium flex items-center gap-1 transition-colors"
                              >
                                Monitor Vitals
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: TWO-NURSE BEDSIDE VERIFICATION */}
          {activeTab === 'VERIFY_START' && (
            <div className="space-y-6">
              <div className="bg-slate-800/40 p-4 rounded-xl border border-slate-700/60 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <Users className="w-4 h-4 text-rose-400" />
                    Two-Nurse Bedside Pre-Transfusion Verification Checklist (NABH COP.6)
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Both the primary administering nurse and witness registered nurse must independently inspect patient wristband, blood bag serial, and cross-match slip.
                  </p>
                </div>
              </div>

              {selectedVerifyTransfusion ? (
                <form onSubmit={handleVerifyAndStart} className="bg-slate-800/60 p-5 rounded-xl border border-rose-500/40 space-y-5">
                  <div className="flex items-center justify-between border-b border-slate-700 pb-3">
                    <h4 className="text-sm font-bold text-rose-300">
                      Spike & Infusion Protocol for {selectedVerifyTransfusion.bloodComponent} ({selectedVerifyTransfusion.transfusionNumber})
                    </h4>
                    <button
                      type="button"
                      onClick={() => setSelectedVerifyTransfusion(null)}
                      className="text-xs text-slate-400 hover:text-white"
                    >
                      Cancel
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                    <div>
                      <label className="block text-slate-300 font-medium mb-1">Donor Blood Bag Serial Number *</label>
                      <input
                        type="text"
                        value={bagSerialNumber}
                        onChange={(e) => setBagSerialNumber(e.target.value)}
                        placeholder="e.g. BB-PRBC-2026-90412"
                        className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded text-slate-200 font-mono focus:border-rose-400 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-slate-300 font-medium mb-1">Cross-Match Compatibility Reference</label>
                      <input
                        type="text"
                        value={crossMatchReference}
                        onChange={(e) => setCrossMatchReference(e.target.value)}
                        placeholder="e.g. XM-COMPATIBLE-7712"
                        className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded text-slate-200 font-mono focus:border-rose-400 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-slate-300 font-medium mb-1">Donor Blood Group Verified</label>
                      <input
                        type="text"
                        value={donorBloodGroup}
                        onChange={(e) => setDonorBloodGroup(e.target.value)}
                        placeholder="e.g. O POSITIVE"
                        className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded text-slate-200 font-semibold focus:border-rose-400 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-slate-300 font-medium mb-1">Second nurse (checked with you) *</label>
                      <select
                        value={witnessNurseId}
                        onChange={(e) => setWitnessNurseId(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded text-slate-200 focus:border-rose-400 focus:outline-none"
                      >
                        <option value="">{wardNurses.length ? 'Choose the second nurse' : 'No other IPD nurse found'}</option>
                        {wardNurses.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
                      </select>
                    </div>
                  </div>

                  {/* Baseline Vitals Check */}
                  <div className="p-4 bg-slate-900/60 rounded-xl border border-slate-700/80 space-y-3">
                    <h5 className="text-xs font-bold text-slate-200 uppercase tracking-wider flex items-center gap-2">
                      <HeartPulse className="w-4 h-4 text-rose-400" />
                      Baseline Pre-Transfusion Vitals (T0 Minutes)
                    </h5>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                      <div>
                        <label className="block text-slate-400 mb-1">Temp (°F)</label>
                        <input
                          type="text"
                          value={baseVitals.temp}
                          onChange={(e) => setBaseVitals({ ...baseVitals, temp: e.target.value })}
                          className="w-full px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded text-slate-200 text-center font-mono focus:border-rose-400 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-400 mb-1">Pulse (bpm)</label>
                        <input
                          type="text"
                          value={baseVitals.pulse}
                          onChange={(e) => setBaseVitals({ ...baseVitals, pulse: e.target.value })}
                          className="w-full px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded text-slate-200 text-center font-mono focus:border-rose-400 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-400 mb-1">BP (mmHg)</label>
                        <input
                          type="text"
                          value={baseVitals.bp}
                          onChange={(e) => setBaseVitals({ ...baseVitals, bp: e.target.value })}
                          className="w-full px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded text-slate-200 text-center font-mono focus:border-rose-400 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-400 mb-1">RR (/min)</label>
                        <input
                          type="text"
                          value={baseVitals.rr}
                          onChange={(e) => setBaseVitals({ ...baseVitals, rr: e.target.value })}
                          className="w-full px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded text-slate-200 text-center font-mono focus:border-rose-400 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-400 mb-1">SpO2 (%)</label>
                        <input
                          type="text"
                          value={baseVitals.spo2}
                          onChange={(e) => setBaseVitals({ ...baseVitals, spo2: e.target.value })}
                          className="w-full px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded text-slate-200 text-center font-mono focus:border-rose-400 focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Dual Verification Checkbox */}
                  <div className="p-4 rounded-lg bg-rose-950/20 border border-rose-500/50">
                    <label className="flex items-start gap-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={dualConfirmed}
                        onChange={(e) => setDualConfirmed(e.target.checked)}
                        className="mt-0.5 w-4 h-4 rounded border-rose-500 text-rose-600 focus:ring-rose-500"
                      />
                      <div className="text-xs">
                        <span className="font-semibold text-rose-200">
                          Two-Nurse Independent Verification Confirmed (Mandatory)
                        </span>
                        <p className="text-[11px] text-slate-300 mt-0.5">
                          We, two registered nurses at bedside, certify that we independently checked: (1) Patient Name & UHID on wristband, (2) Unit donor blood group against patient group, (3) Blood unit serial number against compatibility report, and (4) Expiry date and visual inspection of bag for clots/hemolysis.
                        </p>
                      </div>
                    </label>
                  </div>

                  <div className="flex justify-end gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setSelectedVerifyTransfusion(null)}
                      className="px-4 py-2 text-xs rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800"
                    >
                      Dismiss
                    </button>
                    <button
                      type="submit"
                      disabled={submitting || !bagSerialNumber.trim() || !dualConfirmed}
                      className="px-5 py-2 text-xs font-bold rounded-lg bg-rose-600 hover:bg-rose-500 text-white shadow-lg transition-colors flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      {submitting ? 'Verifying...' : 'Verify & Start Infusion'}
                    </button>
                  </div>
                </form>
              ) : (
                <div className="space-y-4">
                  {orderedTransfusions.length === 0 ? (
                    <div className="py-12 text-center text-slate-500 text-xs">
                      No blood component requisitions awaiting bedside verification.
                    </div>
                  ) : (
                    orderedTransfusions.map((t) => (
                      <div
                        key={t.id}
                        className="p-4 rounded-xl bg-slate-800/60 border border-slate-700/80 flex items-center justify-between"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-bold text-rose-400">{t.transfusionNumber}</span>
                            <span className="text-sm font-bold text-white">{t.bloodComponent} ({t.unitsRequested} Unit)</span>
                          </div>
                          <p className="text-xs text-slate-400 mt-0.5">{t.clinicalIndication}</p>
                        </div>
                        <button
                          onClick={() => {
                            setSelectedVerifyTransfusion(t);
                            setDonorBloodGroup(admission.patientBloodGroup || '');
                          }}
                          className="px-4 py-2 text-xs font-bold rounded-lg bg-rose-600 hover:bg-rose-500 text-white shadow transition-colors flex items-center gap-1.5"
                        >
                          <Users className="w-4 h-4" />
                          Perform Bedside Verification
                        </button>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: VITALS MONITORING & ADVERSE REACTION WATCH */}
          {activeTab === 'MONITORING' && (
            <div className="space-y-6">
              {selectedMonitorTransfusion ? (
                <div className="space-y-6">
                  {/* Active Unit Header */}
                  <div className="p-4 bg-slate-800/60 rounded-xl border border-slate-700/80 flex items-center justify-between flex-wrap gap-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-rose-400">{selectedMonitorTransfusion.transfusionNumber}</span>
                        <span className="text-sm font-bold text-white">
                          Infusing {selectedMonitorTransfusion.bloodComponent} • Bag: {selectedMonitorTransfusion.bagSerialNumber}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 mt-0.5">
                        Started: {selectedMonitorTransfusion.startedAt ? new Date(selectedMonitorTransfusion.startedAt).toLocaleTimeString() : 'In Progress'}
                      </p>
                    </div>

                    <div className="flex items-center gap-3">
                      <button
                        onClick={() => setShowStopReactionModal(true)}
                        className="px-4 py-2 text-xs font-bold rounded-lg bg-red-600 hover:bg-red-500 text-white shadow-lg transition-colors flex items-center gap-1.5"
                      >
                        <Ban className="w-4 h-4" />
                        STOP TRANSFUSION - ADVERSE REACTION
                      </button>
                      <button
                        onClick={handleCompleteTransfusion}
                        className="px-4 py-2 text-xs font-bold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg transition-colors flex items-center gap-1.5"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        Complete Infusion
                      </button>
                    </div>
                  </div>

                  {/* Vitals Recording Section */}
                  <div className="bg-slate-800/40 p-5 rounded-xl border border-slate-700/60 space-y-4">
                    <div className="flex items-center justify-between border-b border-slate-700 pb-3">
                      <h4 className="text-sm font-bold text-white flex items-center gap-2">
                        <Activity className="w-4 h-4 text-cyan-400" />
                        Document Transfusion Observation Vitals
                      </h4>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setVitalsType('15MIN')}
                          className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors ${
                            vitalsType === '15MIN'
                              ? 'bg-rose-500/20 text-rose-300 border border-rose-500'
                              : 'bg-slate-800 text-slate-400 border border-slate-700'
                          }`}
                        >
                          15-Minute Reaction Window
                        </button>
                        <button
                          type="button"
                          onClick={() => setVitalsType('HOURLY')}
                          className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors ${
                            vitalsType === 'HOURLY'
                              ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500'
                              : 'bg-slate-800 text-slate-400 border border-slate-700'
                          }`}
                        >
                          Hourly Check
                        </button>
                      </div>
                    </div>

                    <form onSubmit={handleLogVitals} className="space-y-4 text-xs">
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                        <div>
                          <label className="block text-slate-400 mb-1">Temp (°F)</label>
                          <input
                            type="text"
                            value={monitorVitals.temp}
                            onChange={(e) => setMonitorVitals({ ...monitorVitals, temp: e.target.value })}
                            className="w-full px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded text-slate-200 text-center font-mono focus:border-rose-400 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-slate-400 mb-1">Pulse (bpm)</label>
                          <input
                            type="text"
                            value={monitorVitals.pulse}
                            onChange={(e) => setMonitorVitals({ ...monitorVitals, pulse: e.target.value })}
                            className="w-full px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded text-slate-200 text-center font-mono focus:border-rose-400 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-slate-400 mb-1">BP (mmHg)</label>
                          <input
                            type="text"
                            value={monitorVitals.bp}
                            onChange={(e) => setMonitorVitals({ ...monitorVitals, bp: e.target.value })}
                            className="w-full px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded text-slate-200 text-center font-mono focus:border-rose-400 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-slate-400 mb-1">RR (/min)</label>
                          <input
                            type="text"
                            value={monitorVitals.rr}
                            onChange={(e) => setMonitorVitals({ ...monitorVitals, rr: e.target.value })}
                            className="w-full px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded text-slate-200 text-center font-mono focus:border-rose-400 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-slate-400 mb-1">SpO2 (%)</label>
                          <input
                            type="text"
                            value={monitorVitals.spo2}
                            onChange={(e) => setMonitorVitals({ ...monitorVitals, spo2: e.target.value })}
                            className="w-full px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded text-slate-200 text-center font-mono focus:border-rose-400 focus:outline-none"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-slate-400 mb-1">Adverse Signs / Patient Symptoms</label>
                        <input
                          type="text"
                          value={monitorVitals.reactionSigns}
                          onChange={(e) => setMonitorVitals({ ...monitorVitals, reactionSigns: e.target.value })}
                          placeholder="Check for rigors, chills, flushing, dyspnea, lumbar pain..."
                          className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded text-slate-200 focus:border-rose-400 focus:outline-none"
                        />
                      </div>

                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={submitting}
                          className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold shadow transition-colors flex items-center gap-1.5 disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          Save Observation Vitals
                        </button>
                      </div>
                    </form>
                  </div>
                </div>
              ) : (
                <div className="py-12 text-center text-slate-500 text-xs">
                  No active blood transfusion currently running. Verify a blood bag in the "Two-Nurse Bedside Verification" tab to commence infusion.
                </div>
              )}
            </div>
          )}

          {/* TAB 4: HEMOVIGILANCE & REACTION LOG */}
          {activeTab === 'LOGS' && (
            <div className="space-y-4">
              <div className="bg-slate-800/40 p-4 rounded-xl border border-slate-700/60 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 text-rose-400" />
                    Transfusion Hemovigilance & Adverse Event Records
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Complete institutional audit trail of all blood component administrations, dual nurse sign-offs, and reaction alerts.
                  </p>
                </div>
              </div>

              {transfusions.length === 0 ? (
                <div className="py-12 text-center text-slate-500 text-xs">
                  No hemovigilance records logged for this admission.
                </div>
              ) : (
                <div className="space-y-3">
                  {transfusions.map((t) => (
                    <div
                      key={t.id}
                      className={`p-4 rounded-xl border ${
                        t.reactionObserved
                          ? 'bg-red-950/40 border-red-500'
                          : 'bg-slate-800/60 border-slate-700/80'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-bold text-rose-400">{t.transfusionNumber}</span>
                            <span className="text-sm font-bold text-white">{t.bloodComponent} ({t.unitsRequested} Unit)</span>
                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              t.reactionObserved ? 'bg-red-600 text-white' : 'bg-slate-700 text-slate-300'
                            }`}>
                              {t.status}
                            </span>
                          </div>
                          {t.bagSerialNumber && (
                            <p className="text-xs text-cyan-300 font-mono">Bag Serial: {t.bagSerialNumber} • Group: {t.donorBloodGroup || t.patientBloodGroup}</p>
                          )}
                          {t.reactionObserved && (
                            <div className="p-3 bg-red-900/40 rounded-lg border border-red-600/40 text-xs text-red-200 space-y-1 mt-2">
                              <span className="font-bold uppercase tracking-wider text-red-300">Reaction: {t.reactionType}</span>
                              <p>Symptoms: {t.reactionSymptoms}</p>
                              <p>Interventions: {t.emergencyInterventions}</p>
                              {t.bloodBankNotified && <p className="text-[11px] text-red-300 font-medium">Blood bank told about the reaction.</p>}
                              {t.unitReturnedForInvestigation && <p className="text-[11px] text-red-300 font-medium">Bag and line sent back to the blood bank for testing.</p>}
                            </div>
                          )}
                        </div>

                        <div className="text-right text-[11px] text-slate-400">
                          <p>Created: {new Date(t.createdAt).toLocaleDateString()}</p>
                          {t.completedAt && <p>Completed: {new Date(t.completedAt).toLocaleTimeString()}</p>}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-700/80 bg-slate-800/80 flex items-center justify-between">
          <div className="text-xs text-slate-400 flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-rose-500"></span>
            <span>Hemovigilance Safety Protocol • Zero-ABO Incompatibility Tolerance</span>
          </div>
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-white font-medium text-xs transition-colors"
          >
            Close
          </button>
        </div>

        {/* MODAL: EMERGENCY STOP TRANSFUSION - ADVERSE REACTION */}
        {showStopReactionModal && (
          <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in">
            <div className="w-full max-w-lg bg-red-950 border-2 border-red-500 rounded-2xl p-6 shadow-2xl text-red-100 space-y-4">
              <div className="flex items-center gap-3 border-b border-red-500/40 pb-3">
                <Ban className="w-7 h-7 text-white bg-red-600 p-1.5 rounded-full" />
                <div>
                  <h3 className="text-base font-bold text-white">EMERGENCY TRANSFUSION STOP PROTOCOL</h3>
                  <p className="text-xs text-red-200">Execute immediate clamp and document adverse hemovigilance event.</p>
                </div>
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <label className="block text-red-200 font-bold mb-1">Adverse Reaction Classification</label>
                  <select
                    value={reactionType}
                    onChange={(e) => setReactionType(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-900 border border-red-400 rounded-lg text-white font-medium focus:outline-none"
                  >
                    <option value="FEBRILE_NON_HEMOLYTIC">Febrile Non-Hemolytic Reaction (Fever & Rigors)</option>
                    <option value="ALLERGIC_URTICARIAL">Allergic / Urticarial Reaction (Hives / Rash)</option>
                    <option value="ACUTE_HEMOLYTIC">Acute Hemolytic Reaction (Lumbar pain, dark urine, hypotension)</option>
                    <option value="ANAPHYLACTIC">Anaphylactic Shock (Bronchospasm, stridor, collapse)</option>
                    <option value="TRALI">TRALI (Transfusion-Related Acute Lung Injury)</option>
                    <option value="TACO">TACO (Transfusion-Associated Circulatory Overload)</option>
                    <option value="SEPTIC_BACTERIAL">Bacterial Contamination / Sepsis</option>
                  </select>
                </div>

                <div>
                  <label className="block text-red-200 font-bold mb-1">Patient Symptoms Observed *</label>
                  <textarea
                    rows={2}
                    value={reactionSymptoms}
                    onChange={(e) => setReactionSymptoms(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-900 border border-red-400 rounded-lg text-white placeholder-red-300 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-red-200 font-bold mb-1">Emergency Interventions Performed *</label>
                  <textarea
                    rows={2}
                    value={emergencyInterventions}
                    onChange={(e) => setEmergencyInterventions(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-900 border border-red-400 rounded-lg text-white placeholder-red-300 focus:outline-none"
                  />
                </div>

                <div className="p-3 bg-red-900/60 rounded-lg border border-red-400/50 text-[11px] space-y-1">
                  <p className="font-bold text-white">Clamp the line now and keep the IV open with 0.9% saline. Tick what was done:</p>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={bloodBankNotified} onChange={(e) => setBloodBankNotified(e.target.checked)} />
                    <span>Blood bank told about the reaction</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={unitReturned} onChange={(e) => setUnitReturned(e.target.checked)} />
                    <span>Bag and line sent back to the blood bank for testing</span>
                  </label>
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowStopReactionModal(false)}
                  className="px-4 py-2 text-xs rounded-lg border border-red-400 text-red-200 hover:bg-red-900"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleEmergencyStop}
                  className="px-5 py-2 text-xs font-bold rounded-lg bg-red-600 hover:bg-red-500 text-white shadow-xl transition-colors flex items-center gap-1.5"
                >
                  <Ban className="w-4 h-4" />
                  {submitting ? 'Executing Stop...' : 'Confirm Emergency Transfusion Stop'}
                </button>
              </div>
            </div>
          </div>
        )}

      </div>
    </div>
  );
};
