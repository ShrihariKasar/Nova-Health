import React, { useState, useEffect } from 'react';
import {
  X,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Lock,
  UserCheck,
  Ban,
  Pill,
  ShieldCheck,
  Calendar,
  AlertCircle,
  HelpCircle,
} from 'lucide-react';
import {
  InpatientAdmissionRecord,
  MedicationAdministrationRecord,
  ipdService,
} from '../../services/ipdService';

interface EMarAdministrationModalProps {
  isOpen: boolean;
  onClose: () => void;
  admission: InpatientAdmissionRecord | null;
  onActionComplete?: () => void;
}

export const EMarAdministrationModal: React.FC<EMarAdministrationModalProps> = ({
  isOpen,
  onClose,
  admission,
  onActionComplete,
}) => {
  const [marRecords, setMarRecords] = useState<MedicationAdministrationRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string>('');

  // Administration action modal state
  const [activeRecord, setActiveRecord] = useState<MedicationAdministrationRecord | null>(null);
  const [actionType, setActionType] = useState<'GIVEN' | 'OMIT' | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);

  // Mark Given Fields
  const [siteOfAdministration, setSiteOfAdministration] = useState<string>('Oral with water');
  const [nurseRemarks, setNurseRemarks] = useState<string>('');
  const [dualWitnessNurseName, setDualWitnessNurseName] = useState<string>('');   // the chosen nurse's id
  const [wardNurses, setWardNurses] = useState<Array<{ id: string; name: string }>>([]);

  // Omission Fields
  const [omissionAction, setOmissionAction] = useState<'PATIENT_REFUSED' | 'MISSED' | 'HELD_BY_DOCTOR'>('PATIENT_REFUSED');
  const [omissionReason, setOmissionReason] = useState<string>('');

  useEffect(() => {
    if (isOpen && admission) {
      loadMarRecords();
      resetActionForm();
      ipdService.getIpdNurses().then(setWardNurses).catch(() => setWardNurses([]));
    }
  }, [isOpen, admission]);

  const loadMarRecords = async () => {
    if (!admission) return;
    try {
      setLoading(true);
      const data = await ipdService.getMarRecords(admission.id);
      setMarRecords(data);
    } catch (err: any) {
      console.error('Failed to load e-MAR records:', err);
    } finally {
      setLoading(false);
    }
  };

  const resetActionForm = () => {
    setActiveRecord(null);
    setActionType(null);
    setSiteOfAdministration('Oral with water');
    setNurseRemarks('');
    setDualWitnessNurseName('');
    setOmissionAction('PATIENT_REFUSED');
    setOmissionReason('');
    setErrorMsg('');
  };

  const openGivenModal = (record: MedicationAdministrationRecord) => {
    setActiveRecord(record);
    setActionType('GIVEN');
    // Default site based on route
    if (record.route.includes('IV')) {
      setSiteOfAdministration('Peripheral IV line cannula');
    } else if (record.route === 'IM') {
      setSiteOfAdministration('Right Deltoid IM');
    } else if (record.route === 'SC') {
      setSiteOfAdministration('Abdominal subcutaneous');
    } else {
      setSiteOfAdministration('Oral with water');
    }
    setNurseRemarks('');
    setDualWitnessNurseName('');
    setErrorMsg('');
  };

  const openOmitModal = (record: MedicationAdministrationRecord) => {
    setActiveRecord(record);
    setActionType('OMIT');
    setOmissionAction('PATIENT_REFUSED');
    setOmissionReason('');
    setErrorMsg('');
  };

  const handleConfirmGiven = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRecord) return;

    if ((activeRecord.isHighAlert || activeRecord.isNarcotic) && !dualWitnessNurseName) {
      setErrorMsg('DUAL-WITNESS PROTOCOL: High-alert / Narcotic medications strictly require a witness nurse signature.');
      return;
    }

    try {
      setSubmitting(true);
      setErrorMsg('');
      await ipdService.recordMarAction(activeRecord.id, {
        action: 'GIVEN',
        siteOfAdministration: siteOfAdministration.trim(),
        ...(activeRecord.isHighAlert || activeRecord.isNarcotic ? { dualWitnessNurseId: dualWitnessNurseName } : {}),
        remarks: nurseRemarks.trim(),
      });

      setSuccessMsg(`Dose of ${activeRecord.medicationName} marked as GIVEN.`);
      resetActionForm();
      loadMarRecords();
      if (onActionComplete) onActionComplete();
    } catch (err: any) {
      setErrorMsg(err.response?.data?.error || err.message || 'Failed to record dose administration.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmOmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRecord) return;

    if (!omissionReason.trim()) {
      setErrorMsg('Mandatory omission reason is required.');
      return;
    }

    try {
      setSubmitting(true);
      setErrorMsg('');
      await ipdService.recordMarAction(activeRecord.id, {
        action: omissionAction,
        omissionReason: omissionReason.trim(),
      });

      setSuccessMsg(`Dose of ${activeRecord.medicationName} recorded as ${omissionAction}.`);
      resetActionForm();
      loadMarRecords();
      if (onActionComplete) onActionComplete();
    } catch (err: any) {
      setErrorMsg(err.response?.data?.error || err.message || 'Failed to record dose omission.');
    } finally {
      setSubmitting(false);
    }
  };

  const filteredRecords = marRecords.filter((r) => {
    if (filterStatus === 'ALL') return true;
    if (filterStatus === 'SCHEDULED') return r.status === 'SCHEDULED';
    if (filterStatus === 'GIVEN') return r.status === 'GIVEN';
    if (filterStatus === 'OMITTED') return ['MISSED', 'PATIENT_REFUSED', 'HELD_BY_DOCTOR'].includes(r.status);
    return true;
  });

  if (!isOpen || !admission) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fadeIn">
      <div className="relative w-full max-w-5xl max-h-[92vh] flex flex-col bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-gradient-to-r from-teal-700 to-emerald-800 text-white">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center text-white backdrop-blur-sm">
              <Pill className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-bold">Bedside Electronic MAR (Medication Administration Record)</h2>
              <p className="text-xs text-teal-100">
                Scheduled dose timeslots, bedside administration verification, omission audits & dual witness
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-white/80 hover:text-white hover:bg-white/10 rounded-xl transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Patient Strip */}
        <div className="px-6 py-3 bg-slate-100 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-4">
            <span className="font-bold text-slate-800 dark:text-slate-200 text-sm">{admission.patientName}</span>
            <span className="px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-700 font-mono text-slate-700 dark:text-slate-300">
              {admission.uhid}
            </span>
            <span className="text-slate-500">
              Bed: <strong className="text-slate-700 dark:text-slate-200">{admission.bedNumber || 'Unassigned'}</strong> ({admission.wardName})
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="font-semibold text-slate-600 dark:text-slate-400">Allergies:</span>
            {admission.patientAllergies && admission.patientAllergies.length > 0 ? (
              <div className="flex items-center gap-1">
                {admission.patientAllergies.map((a, i) => (
                  <span key={i} className="px-2 py-0.5 rounded-full font-bold bg-rose-100 dark:bg-rose-950/80 text-rose-700 dark:text-rose-300 text-[11px] border border-rose-300">
                    ⚠️ {a}
                  </span>
                ))}
              </div>
            ) : (
              <span className="text-emerald-600 dark:text-emerald-400 font-medium">NKDA</span>
            )}
          </div>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0 text-rose-600" />
              {errorMsg}
            </div>
          )}

          {successMsg && (
            <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 flex-shrink-0 text-emerald-600" />
              {successMsg}
            </div>
          )}

          {/* Action Sub-Modals (Inline) */}
          {actionType === 'GIVEN' && activeRecord && (
            <div className="p-5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border-2 border-emerald-500 text-emerald-950 dark:text-emerald-100 space-y-4 animate-fadeIn">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-bold text-sm text-emerald-800 dark:text-emerald-300">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                  Mark Dose Given: {activeRecord.medicationName} ({activeRecord.dosage} - {activeRecord.route})
                </div>
                <button
                  type="button"
                  onClick={resetActionForm}
                  className="p-1 rounded-lg text-slate-500 hover:bg-emerald-100 dark:hover:bg-emerald-900/40"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleConfirmGiven} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Site of Administration *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Left forearm IV cannula, Right Deltoid IM, Oral"
                      value={siteOfAdministration}
                      onChange={(e) => setSiteOfAdministration(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Administration Remarks (Optional)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Flushed with normal saline, patient tolerated well"
                      value={nurseRemarks}
                      onChange={(e) => setNurseRemarks(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
                    />
                  </div>
                </div>

                {/* Dual-Witness block for High Alert / Narcotics */}
                {(activeRecord.isHighAlert || activeRecord.isNarcotic) && (
                  <div className="p-4 rounded-xl bg-purple-100 dark:bg-purple-950/60 border border-purple-300 dark:border-purple-800 space-y-2">
                    <div className="flex items-center gap-2 font-bold text-xs text-purple-900 dark:text-purple-200">
                      <Lock className="w-4 h-4 text-purple-600" />
                      MANDATORY DUAL-WITNESS VERIFICATION (High-Alert / Schedule X Drug)
                    </div>
                    <p className="text-[11px] text-purple-800 dark:text-purple-300 leading-relaxed">
                      NABH & Hospital Policy requires an independent co-witness nurse to verify drug name, dosage calculation, vial expiry, and patient identity before administration.
                    </p>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                        Witness Staff Nurse *
                      </label>
                      <select
                        required
                        value={dualWitnessNurseName}
                        onChange={(e) => setDualWitnessNurseName(e.target.value)}
                        className="w-full px-3 py-2 text-xs rounded-xl border border-purple-400 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
                      >
                        <option value="">{wardNurses.length ? 'Choose the nurse who checked with you' : 'No other IPD nurse found'}</option>
                        {wardNurses.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
                      </select>
                    </div>
                  </div>
                )}

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={resetActionForm}
                    className="px-4 py-2 text-xs font-semibold rounded-xl bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-5 py-2 text-xs font-bold rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-900/30 flex items-center gap-1.5"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {submitting ? 'Recording Administration...' : 'Sign & Confirm Dose Given'}
                  </button>
                </div>
              </form>
            </div>
          )}

          {actionType === 'OMIT' && activeRecord && (
            <div className="p-5 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border-2 border-amber-500 text-amber-950 dark:text-amber-100 space-y-4 animate-fadeIn">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-bold text-sm text-amber-800 dark:text-amber-300">
                  <Ban className="w-5 h-5 text-amber-600" />
                  Record Dose Omission: {activeRecord.medicationName} ({activeRecord.scheduledSlot})
                </div>
                <button
                  type="button"
                  onClick={resetActionForm}
                  className="p-1 rounded-lg text-slate-500 hover:bg-amber-100 dark:hover:bg-amber-900/40"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleConfirmOmit} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Omission Action Type *
                    </label>
                    <select
                      value={omissionAction}
                      onChange={(e: any) => setOmissionAction(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
                    >
                      <option value="PATIENT_REFUSED">PATIENT REFUSED (Patient declined medication)</option>
                      <option value="MISSED">MISSED (Patient unavailable / Off ward for diagnostic test)</option>
                      <option value="HELD_BY_DOCTOR">HELD BY DOCTOR (Clinician requested dose hold)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Mandatory Clinical Omission Reason *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Patient experienced nausea and refused oral dose"
                      value={omissionReason}
                      onChange={(e) => setOmissionReason(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={resetActionForm}
                    className="px-4 py-2 text-xs font-semibold rounded-xl bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-5 py-2 text-xs font-bold rounded-xl bg-amber-600 hover:bg-amber-500 text-white shadow-lg shadow-amber-900/30 flex items-center gap-1.5"
                  >
                    <Ban className="w-4 h-4" />
                    {submitting ? 'Recording...' : 'Submit Omission Audit'}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Filter Pills */}
          <div className="flex items-center justify-between flex-wrap gap-2 pt-2">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-bold text-slate-500 mr-1">Filter:</span>
              {[
                { id: 'ALL', label: `All Doses (${marRecords.length})` },
                { id: 'SCHEDULED', label: `Due / Scheduled (${marRecords.filter((r) => r.status === 'SCHEDULED').length})` },
                { id: 'GIVEN', label: `Given (${marRecords.filter((r) => r.status === 'GIVEN').length})` },
                { id: 'OMITTED', label: `Omitted / Held (${marRecords.filter((r) => ['MISSED', 'PATIENT_REFUSED', 'HELD_BY_DOCTOR'].includes(r.status)).length})` },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilterStatus(f.id)}
                  className={`px-3 py-1 text-xs font-semibold rounded-lg transition-colors ${
                    filterStatus === f.id
                      ? 'bg-teal-600 text-white shadow-sm'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={loadMarRecords}
              className="text-xs text-teal-600 dark:text-teal-400 font-semibold hover:underline"
            >
              Refresh e-MAR Chart
            </button>
          </div>

          {/* Timeline Table */}
          {loading ? (
            <div className="p-12 text-center text-xs text-slate-400">Loading live e-MAR schedule...</div>
          ) : filteredRecords.length === 0 ? (
            <div className="p-12 text-center text-xs text-slate-400 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800">
              No e-MAR dose slots matching current filter. Doctors must prescribe orders to generate e-MAR slots.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold border-b border-slate-200 dark:border-slate-700">
                  <tr>
                    <th className="p-3">Time Slot</th>
                    <th className="p-3">Medication & Dose</th>
                    <th className="p-3">Route</th>
                    <th className="p-3">Safety Flags</th>
                    <th className="p-3">Status</th>
                    <th className="p-3">Administration Record</th>
                    <th className="p-3 text-right">Bedside Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredRecords.map((r) => {
                    const isDue = r.status === 'SCHEDULED';
                    const isGiven = r.status === 'GIVEN';
                    const isOmitted = ['MISSED', 'PATIENT_REFUSED', 'HELD_BY_DOCTOR'].includes(r.status);

                    return (
                      <tr
                        key={r.id}
                        className={`transition-colors ${
                          isDue
                            ? 'bg-white dark:bg-slate-900 hover:bg-teal-50/50 dark:hover:bg-teal-950/20'
                            : isGiven
                            ? 'bg-emerald-50/30 dark:bg-emerald-950/10'
                            : 'bg-amber-50/30 dark:bg-amber-950/10'
                        }`}
                      >
                        <td className="p-3 whitespace-nowrap">
                          <div className="font-mono font-bold text-slate-900 dark:text-slate-100 text-xs flex items-center gap-1.5">
                            <Clock className="w-3.5 h-3.5 text-teal-600" />
                            {r.scheduledSlot || r.scheduledTime}
                          </div>
                        </td>

                        <td className="p-3">
                          <div className="font-bold text-slate-900 dark:text-slate-100">{r.medicationName}</div>
                          <div className="text-[11px] text-slate-500">Dose: <strong>{r.dosage}</strong></div>
                          {r.remarks && (
                            <div className="text-[10px] text-slate-400 italic mt-0.5">{r.remarks}</div>
                          )}
                        </td>

                        <td className="p-3 whitespace-nowrap font-mono text-[11px] text-slate-700 dark:text-slate-300 font-semibold">
                          {r.route}
                        </td>

                        <td className="p-3 whitespace-nowrap">
                          <div className="flex flex-col gap-1 items-start">
                            {r.isHighAlert && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-bold">
                                ⚠️ High-Alert
                              </span>
                            )}
                            {r.isNarcotic && (
                              <span className="px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 text-[10px] font-bold">
                                🔒 Narcotic
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="p-3 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                              isGiven
                                ? 'bg-emerald-100 text-emerald-800'
                                : r.status === 'SCHEDULED'
                                ? 'bg-blue-100 text-blue-800 animate-pulse'
                                : r.status === 'PATIENT_REFUSED'
                                ? 'bg-amber-100 text-amber-800'
                                : r.status === 'HELD_BY_DOCTOR'
                                ? 'bg-purple-100 text-purple-800'
                                : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {r.status.replace(/_/g, ' ')}
                          </span>
                        </td>

                        <td className="p-3">
                          {isGiven && (
                            <div className="space-y-0.5">
                              <div className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-1">
                                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                Administered by {r.administeredByName || 'Staff Nurse'}
                              </div>
                              <div className="text-[10px] text-slate-500">
                                Site: {r.siteOfAdministration || 'Oral'} · {r.administeredTime ? new Date(r.administeredTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Logged'}
                              </div>
                              {r.dualWitnessNurse && (
                                <div className="text-[10px] text-purple-700 dark:text-purple-300 font-semibold flex items-center gap-1">
                                  <ShieldCheck className="w-3 h-3 text-purple-600" />
                                  Witnessed by {r.dualWitnessNurse}
                                </div>
                              )}
                            </div>
                          )}

                          {isOmitted && (
                            <div className="space-y-0.5">
                              <div className="text-[11px] font-bold text-amber-700 dark:text-amber-400">
                                Reason: {r.omissionReason}
                              </div>
                              <div className="text-[10px] text-slate-500">
                                Recorded by {r.administeredByName || 'Nurse'}
                              </div>
                            </div>
                          )}

                          {isDue && (
                            <span className="text-slate-400 text-[11px]">Pending administration</span>
                          )}
                        </td>

                        <td className="p-3 text-right whitespace-nowrap">
                          {isDue ? (
                            <div className="flex items-center gap-1.5 justify-end">
                              <button
                                type="button"
                                onClick={() => openGivenModal(r)}
                                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-sm flex items-center gap-1 transition-all"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" /> Mark Given
                              </button>
                              <button
                                type="button"
                                onClick={() => openOmitModal(r)}
                                className="px-2.5 py-1.5 rounded-xl border border-amber-300 dark:border-amber-700 hover:bg-amber-50 dark:hover:bg-amber-950/40 text-amber-700 dark:text-amber-400 font-semibold text-xs transition-all"
                              >
                                Omit / Refused
                              </button>
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400 font-mono">Logged</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50 dark:bg-slate-800/80 border-t border-slate-200 dark:border-slate-800 flex justify-between items-center text-xs text-slate-500">
          <div>
            Dual-witness audit stamps comply with <strong>NABH Standard COP.6 (Safe Medication Administration)</strong>
          </div>
          <button
            onClick={onClose}
            className="px-5 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition-colors"
          >
            Close e-MAR Chart
          </button>
        </div>
      </div>
    </div>
  );
};
