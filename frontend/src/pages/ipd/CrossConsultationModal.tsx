import React, { useState, useEffect } from 'react';
import {
  GitPullRequest,
  X,
  AlertTriangle,
  Clock,
  CheckCircle,
  Stethoscope,
  Send,
  UserCheck,
  ChevronRight,
  Filter,
  DollarSign,
  Calendar,
  Sparkles,
} from 'lucide-react';
import {
  ipdService,
  InpatientAdmissionRecord,
  InpatientCrossConsultationRecord,
} from '../../services/ipdService';

interface CrossConsultationModalProps {
  isOpen: boolean;
  onClose: () => void;
  admission: InpatientAdmissionRecord | null;
  onConsultationUpdated?: () => void;
}

const SPECIALTIES = [
  'Internal Medicine',
  'Cardiology',
  'Pulmonology',
  'Nephrology',
  'Neurology',
  'Gastroenterology',
  'General Surgery',
  'Orthopedics',
  'Critical Care / ICU',
  'Infectious Disease',
  'Endocrinology',
  'Oncology',
  'Psychiatry',
  'ENT',
  'Ophthalmology',
];

export const CrossConsultationModal: React.FC<CrossConsultationModalProps> = ({
  isOpen,
  onClose,
  admission,
  onConsultationUpdated,
}) => {
  const [activeTab, setActiveTab] = useState<'REQUEST' | 'QUEUE'>('REQUEST');
  const [consultations, setConsultations] = useState<InpatientCrossConsultationRecord[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Request Form
  const [targetSpecialty, setTargetSpecialty] = useState('Cardiology');
  const [priority, setPriority] = useState<'ROUTINE' | 'URGENT' | 'STAT_EMERGENCY'>('ROUTINE');
  const [clinicalQuestion, setClinicalQuestion] = useState('');
  const [consultFee, setConsultFee] = useState('');

  // Review & Complete Form
  const [selectedConsult, setSelectedConsult] = useState<InpatientCrossConsultationRecord | null>(null);
  const [findings, setFindings] = useState('');
  const [recommendations, setRecommendations] = useState('');
  const [actionLoading, setActionLoading] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    loadConsultations();
  }, [isOpen, admission]);

  const loadConsultations = async () => {
    try {
      setLoadingList(true);
      const data = await ipdService.getCrossConsultations(
        admission ? { admissionId: admission.id } : undefined
      );
      setConsultations(data);
      if (data.length > 0 && !selectedConsult) {
        setSelectedConsult(data[0]);
        setFindings(data[0].specialistFindings || '');
        setRecommendations(data[0].specialistRecommendations || '');
      }
    } catch (err) {
      console.error('Failed to load cross-consultations:', err);
    } finally {
      setLoadingList(false);
    }
  };

  const handleCreateRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!admission) return;

    if (!clinicalQuestion.trim()) {
      alert('Please specify the clinical question or purpose of consultation.');
      return;
    }

    try {
      setSubmitting(true);
      await ipdService.createCrossConsultation({
        admissionId: admission.id,
        targetSpecialty,
        priority,
        clinicalQuestion,
        consultationFee: consultFee,
      });

      alert(`Cross-consultation referral to ${targetSpecialty} dispatched!`);
      setClinicalQuestion('');
      setActiveTab('QUEUE');
      loadConsultations();
      if (onConsultationUpdated) onConsultationUpdated();
    } catch (err: any) {
      console.error('Failed to create cross consultation:', err);
      alert(err.response?.data?.error || 'Failed to dispatch cross-consultation request.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAcknowledge = async (consult: InpatientCrossConsultationRecord) => {
    try {
      setActionLoading(true);
      await ipdService.updateCrossConsultation(consult.id, {
        status: 'ACKNOWLEDGED',
      });
      loadConsultations();
      if (onConsultationUpdated) onConsultationUpdated();
    } catch (err: any) {
      console.error('Failed to acknowledge consult:', err);
      alert('Failed to acknowledge consult');
    } finally {
      setActionLoading(false);
    }
  };

  const handleCompleteConsult = async () => {
    if (!selectedConsult) return;
    if (!findings.trim() && !recommendations.trim()) {
      alert('Please provide specialist clinical findings and recommendations.');
      return;
    }

    try {
      setActionLoading(true);
      await ipdService.updateCrossConsultation(selectedConsult.id, {
        status: 'SEEN_COMPLETED',
        specialistFindings: findings,
        specialistRecommendations: recommendations,
      });

      alert('Cross-consultation marked as seen and completed!');
      loadConsultations();
      if (onConsultationUpdated) onConsultationUpdated();
    } catch (err: any) {
      console.error('Failed to complete consult:', err);
      alert('Failed to complete consultation');
    } finally {
      setActionLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in overflow-y-auto">
      <div className="relative w-full max-w-4xl max-h-[92vh] flex flex-col bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden my-auto">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-purple-500/10 dark:bg-purple-500/20 text-purple-600 dark:text-purple-400 flex items-center justify-center font-bold">
              <GitPullRequest className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-bold text-slate-800 dark:text-slate-100">
                  Specialist Cross-Consultation Referral
                </h2>
                {admission && (
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-purple-100 dark:bg-purple-900/40 text-purple-700 dark:text-purple-300">
                    Bed {admission.bedNumber || 'Unassigned'}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {admission ? (
                  <>
                    Patient: <span className="font-semibold text-slate-700 dark:text-slate-200">{admission.patientName}</span> ({admission.uhid}) • Ward: {admission.wardName}
                  </>
                ) : (
                  'Hospital Inpatient Department Roster'
                )}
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
          {admission && (
            <button
              type="button"
              onClick={() => setActiveTab('REQUEST')}
              className={`py-3 px-4 font-semibold text-sm border-b-2 flex items-center gap-2 transition-colors ${
                activeTab === 'REQUEST'
                  ? 'border-purple-500 text-purple-600 dark:text-purple-400'
                  : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400'
              }`}
            >
              <Send className="w-4 h-4" />
              Request New Consult
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveTab('QUEUE')}
            className={`py-3 px-4 font-semibold text-sm border-b-2 flex items-center gap-2 transition-colors ${
              activeTab === 'QUEUE'
                ? 'border-purple-500 text-purple-600 dark:text-purple-400'
                : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400'
            }`}
          >
            <Clock className="w-4 h-4" />
            Consultation Queue ({consultations.length})
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {activeTab === 'REQUEST' && admission ? (
            <form onSubmit={handleCreateRequest} className="space-y-6">
              {/* Target Specialty & Priority */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5 uppercase tracking-wider">
                    Target Specialty Needed
                  </label>
                  <select
                    value={targetSpecialty}
                    onChange={(e) => setTargetSpecialty(e.target.value)}
                    className="w-full text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-purple-500"
                  >
                    {SPECIALTIES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5 uppercase tracking-wider">
                    Triage Urgency Priority
                  </label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setPriority('ROUTINE')}
                      className={`flex-1 py-2 px-2 rounded-lg text-xs font-bold border transition-all ${
                        priority === 'ROUTINE'
                          ? 'bg-slate-800 text-white dark:bg-slate-100 dark:text-slate-900 border-slate-800 shadow-sm'
                          : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      Routine (24h)
                    </button>
                    <button
                      type="button"
                      onClick={() => setPriority('URGENT')}
                      className={`flex-1 py-2 px-2 rounded-lg text-xs font-bold border transition-all ${
                        priority === 'URGENT'
                          ? 'bg-amber-600 text-white border-amber-700 shadow-sm'
                          : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      Urgent (2-4h)
                    </button>
                    <button
                      type="button"
                      onClick={() => setPriority('STAT_EMERGENCY')}
                      className={`flex-1 py-2 px-2 rounded-lg text-xs font-bold border transition-all ${
                        priority === 'STAT_EMERGENCY'
                          ? 'bg-rose-600 text-white border-rose-700 shadow-sm animate-pulse'
                          : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      STAT (&lt;30m)
                    </button>
                  </div>
                </div>
              </div>

              {/* Priority Alert Banner if STAT */}
              {priority === 'STAT_EMERGENCY' && (
                <div className="flex items-center gap-3 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 text-rose-800 dark:text-rose-200 text-xs">
                  <AlertTriangle className="w-5 h-5 flex-shrink-0 text-rose-600 animate-bounce" />
                  <div>
                    <span className="font-bold">STAT Emergency Escalation:</span> On-call {targetSpecialty} specialist will receive instant bedside pager notification. Immediate attendance mandatory.
                  </div>
                </div>
              )}

              {/* Clinical Question */}
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5 uppercase tracking-wider">
                  Clinical Question & Reason for Consultation
                </label>
                <textarea
                  rows={4}
                  value={clinicalQuestion}
                  onChange={(e) => setClinicalQuestion(e.target.value)}
                  placeholder="Describe patient's current clinical issue, relevant lab/imaging findings, and specific questions for the specialist..."
                  className="w-full text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-850 px-3 py-2.5 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-purple-500"
                />
              </div>

              {/* Financial Compensation */}
              <div className="flex items-center justify-between p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-850">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                    <DollarSign className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      Cross-Consultation Honorarium Fee
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Charged to patient bill and credited to visiting consultant ledger upon completion.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-500 font-medium">Tariff (₹):</span>
                  <input
                    type="text"
                    value={consultFee}
                    placeholder="Doctor's fee"
                    onChange={(e) => setConsultFee(e.target.value)}
                    className="w-24 text-right text-xs font-bold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-slate-800 dark:text-slate-100"
                  />
                </div>
              </div>

              {/* Actions */}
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
                  className="px-6 py-2 rounded-xl text-xs font-bold bg-purple-600 hover:bg-purple-700 text-white flex items-center gap-2 shadow-lg shadow-purple-600/20 disabled:opacity-50 transition-all"
                >
                  <Send className="w-3.5 h-3.5" />
                  {submitting ? 'Dispatching...' : 'Dispatch Referral Request'}
                </button>
              </div>
            </form>
          ) : (
            /* Queue & Action Tab */
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
              {/* Consultations List */}
              <div className="md:col-span-5 space-y-3">
                <div className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">
                  Consultation Requests ({consultations.length})
                </div>

                {loadingList ? (
                  <div className="text-center py-8 text-xs text-slate-400">Loading requests...</div>
                ) : consultations.length === 0 ? (
                  <div className="text-center py-8 text-xs text-slate-400">No requests found.</div>
                ) : (
                  <div className="space-y-2 max-h-[500px] overflow-y-auto pr-1">
                    {consultations.map((c) => {
                      const isSelected = selectedConsult?.id === c.id;
                      return (
                        <div
                          key={c.id}
                          onClick={() => {
                            setSelectedConsult(c);
                            setFindings(c.specialistFindings || '');
                            setRecommendations(c.specialistRecommendations || '');
                          }}
                          className={`p-3 rounded-xl border text-xs cursor-pointer transition-all ${
                            isSelected
                              ? 'border-purple-500 bg-purple-50/50 dark:bg-purple-950/20 shadow-sm'
                              : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-slate-850'
                          }`}
                        >
                          <div className="flex items-center justify-between mb-1.5">
                            <span className="font-bold text-slate-800 dark:text-slate-100">
                              {c.targetSpecialty}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                c.priority === 'STAT_EMERGENCY'
                                  ? 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300 animate-pulse'
                                  : c.priority === 'URGENT'
                                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                                  : 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-300'
                              }`}
                            >
                              {c.priority.replace(/_/g, ' ')}
                            </span>
                          </div>

                          <p className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-2 mb-2">
                            "{c.clinicalQuestion}"
                          </p>

                          <div className="flex items-center justify-between text-[10px] text-slate-400 pt-1 border-t border-slate-100 dark:border-slate-800">
                            <span>Bed {c.bedNumber} ({c.patientName})</span>
                            <span
                              className={`font-semibold ${
                                c.status === 'SEEN_COMPLETED'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : c.status === 'ACKNOWLEDGED'
                                  ? 'text-blue-600 dark:text-blue-400'
                                  : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {c.status.replace(/_/g, ' ')}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Consultation Details & Specialist Completion Console */}
              <div className="md:col-span-7">
                {selectedConsult ? (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-5 bg-white dark:bg-slate-850 space-y-4">
                    <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
                      <div>
                        <h3 className="font-bold text-sm text-slate-800 dark:text-slate-100">
                          {selectedConsult.targetSpecialty} Consultation
                        </h3>
                        <p className="text-xs text-slate-500">
                          Requested by Dr. {selectedConsult.requestingDoctorName || 'Attending'} • Requested at: {new Date(selectedConsult.requestedAt).toLocaleString()}
                        </p>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded text-xs font-bold ${
                          selectedConsult.status === 'SEEN_COMPLETED'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                        }`}
                      >
                        {selectedConsult.status.replace(/_/g, ' ')}
                      </span>
                    </div>

                    {/* Question */}
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 text-xs">
                      <span className="font-bold text-purple-600 block mb-1">Clinical Question:</span>
                      <p className="text-slate-700 dark:text-slate-300">{selectedConsult.clinicalQuestion}</p>
                    </div>

                    {/* Quick Acknowledge Button if status is REQUESTED */}
                    {selectedConsult.status === 'REQUESTED' && (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => handleAcknowledge(selectedConsult)}
                          disabled={actionLoading}
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white flex items-center gap-1.5 transition-colors"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          Acknowledge & Accept Request
                        </button>
                      </div>
                    )}

                    {/* Specialist Bedside Findings & Orders */}
                    <div className="space-y-3 pt-2">
                      <div className="text-xs font-bold text-slate-800 dark:text-slate-100 uppercase tracking-wider flex items-center gap-1.5">
                        <Stethoscope className="w-4 h-4 text-purple-600" />
                        Specialist Evaluation & Recommendations
                      </div>

                      <div>
                        <label className="text-[11px] font-semibold text-slate-500 block mb-1">
                          Specialist Bedside Findings & Impression
                        </label>
                        <textarea
                          rows={3}
                          value={findings}
                          disabled={selectedConsult.status === 'SEEN_COMPLETED'}
                          onChange={(e) => setFindings(e.target.value)}
                          placeholder="Diagnostic impression, physical signs evaluated..."
                          className="w-full text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-800 dark:text-slate-100 disabled:opacity-75 resize-none"
                        />
                      </div>

                      <div>
                        <label className="text-[11px] font-semibold text-slate-500 block mb-1">
                          Specialist Directives & Recommendations
                        </label>
                        <textarea
                          rows={3}
                          value={recommendations}
                          disabled={selectedConsult.status === 'SEEN_COMPLETED'}
                          onChange={(e) => setRecommendations(e.target.value)}
                          placeholder="Recommended medications, follow-up tests, procedural intervention..."
                          className="w-full text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-800 dark:text-slate-100 disabled:opacity-75 resize-none"
                        />
                      </div>

                      {selectedConsult.status !== 'SEEN_COMPLETED' ? (
                        <div className="flex justify-end pt-2">
                          <button
                            type="button"
                            onClick={handleCompleteConsult}
                            disabled={actionLoading}
                            className="px-5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-2 shadow-lg shadow-emerald-600/20 transition-all"
                          >
                            <CheckCircle className="w-4 h-4" />
                            {actionLoading ? 'Saving...' : 'Sign Bedside Evaluation & Complete'}
                          </button>
                        </div>
                      ) : (
                        <div className="p-2.5 rounded bg-emerald-50 dark:bg-emerald-950/20 text-xs text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900 flex items-center gap-2">
                          <CheckCircle className="w-4 h-4 flex-shrink-0" />
                          <span>
                            Consultation completed on {selectedConsult.seenAt ? new Date(selectedConsult.seenAt).toLocaleString() : 'N/A'}. Doctor honorarium ₹{selectedConsult.consultationFee} logged.
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="text-center py-16 text-slate-400 text-xs">
                    Select a consultation request from the roster to review or complete.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
