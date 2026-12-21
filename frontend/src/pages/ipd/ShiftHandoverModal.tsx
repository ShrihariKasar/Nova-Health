import React, { useState, useEffect } from 'react';
import {
  FileText,
  Clock,
  UserCheck,
  CheckCircle,
  Plus,
  X,
  AlertCircle,
  ArrowRight,
  Shield,
  Layers,
} from 'lucide-react';
import { ipdService, InpatientAdmissionRecord, InpatientShiftHandoverRecord } from '../../services/ipdService';

interface ShiftHandoverModalProps {
  isOpen: boolean;
  onClose: () => void;
  admission: InpatientAdmissionRecord | null;
}

export const ShiftHandoverModal: React.FC<ShiftHandoverModalProps> = ({
  isOpen,
  onClose,
  admission,
}) => {
  const [handovers, setHandovers] = useState<InpatientShiftHandoverRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Form State
  const [shiftCode, setShiftCode] = useState<'MORNING' | 'EVENING' | 'NIGHT'>('MORNING');
  const [situation, setSituation] = useState('');
  const [background, setBackground] = useState('');
  const [assessment, setAssessment] = useState('');
  const [recommendation, setRecommendation] = useState('');

  useEffect(() => {
    if (!isOpen || !admission) return;
    loadHandovers();
    // Pre-populate situation and background based on admission data
    setSituation(
      `Patient ${admission.patientName}, Bed ${admission.bedNumber}. Admitted for ${admission.admittingDiagnosis}.`
    );
    setBackground(
      `Admitting Consultant: ${admission.doctor}. Allergies: ${admission.patientAllergies?.join(', ') || 'NKDA'}. Diet: ${admission.dietCategory}.`
    );
  }, [isOpen, admission]);

  const loadHandovers = async () => {
    if (!admission) return;
    setLoading(true);
    try {
      const data = await ipdService.getShiftHandovers({ admission_id: admission.id });
      setHandovers(data);
    } catch (e) {
      console.error('Failed to load shift handovers', e);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!admission) return;
    setSubmitting(true);
    try {
      await ipdService.createShiftHandover({
        admissionId: admission.id,
        shiftCode,
        situation,
        background,
        assessment,
        recommendation,
      });

      setAssessment('');
      setRecommendation('');
      await loadHandovers();
    } catch (e) {
      console.error('Failed to save shift handover', e);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAcknowledge = async (handoverId: string) => {
    try {
      await ipdService.acknowledgeShiftHandover(handoverId);
      await loadHandovers();
    } catch (e) {
      console.error('Failed to acknowledge handover', e);
    }
  };

  if (!isOpen || !admission) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="relative w-full max-w-4xl max-h-[90vh] bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-900/90">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-indigo-500/10 border border-indigo-500/20 rounded-xl text-indigo-400">
              <FileText className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-lg font-bold text-white">SBAR Nursing Shift Handover Protocol</h3>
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

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* New SBAR Entry */}
          <form onSubmit={handleSubmit} className="p-4 bg-slate-800/60 rounded-xl border border-slate-700/60 space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                Draft SBAR Handover Note
              </h4>

              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-400">Target Shift:</span>
                <select
                  value={shiftCode}
                  onChange={(e) => setShiftCode(e.target.value as any)}
                  className="px-3 py-1 bg-slate-800 border border-slate-700 rounded text-xs text-slate-100 font-semibold"
                >
                  <option value="MORNING">Morning Shift (07:00 - 15:00)</option>
                  <option value="EVENING">Evening Shift (15:00 - 23:00)</option>
                  <option value="NIGHT">Night Shift (23:00 - 07:00)</option>
                </select>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-indigo-400 uppercase tracking-wide mb-1">
                  S - Situation (Current patient state, diagnosis, acute concerns)
                </label>
                <textarea
                  value={situation}
                  onChange={(e) => setSituation(e.target.value)}
                  rows={2}
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-xs text-slate-100 placeholder-slate-500 focus:ring-2 focus:ring-indigo-500/40"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-cyan-400 uppercase tracking-wide mb-1">
                  B - Background (History, surgical interventions, allergies, baseline)
                </label>
                <textarea
                  value={background}
                  onChange={(e) => setBackground(e.target.value)}
                  rows={2}
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-xs text-slate-100 placeholder-slate-500 focus:ring-2 focus:ring-cyan-500/40"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-amber-400 uppercase tracking-wide mb-1">
                  A - Assessment (Vital stability, MEWS trend, IV lines, drains, fall risk)
                </label>
                <textarea
                  value={assessment}
                  onChange={(e) => setAssessment(e.target.value)}
                  rows={2}
                  placeholder="e.g. Afebrile, surgical dressing intact, IV Normal Saline running, MEWS 1, Morse Fall Moderate..."
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-xs text-slate-100 placeholder-slate-500 focus:ring-2 focus:ring-amber-500/40"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-emerald-400 uppercase tracking-wide mb-1">
                  R - Recommendation (Pending investigations, planned consults, priority tasks)
                </label>
                <textarea
                  value={recommendation}
                  onChange={(e) => setRecommendation(e.target.value)}
                  rows={2}
                  placeholder="e.g. Repeat electrolytes at 20:00, ensure incentive spirometry, doctor review scheduled..."
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-xs text-slate-100 placeholder-slate-500 focus:ring-2 focus:ring-emerald-500/40"
                  required
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs uppercase tracking-wider flex items-center gap-2 shadow-lg shadow-indigo-900/40 transition-all"
              >
                <Plus className="w-4 h-4" />
                {submitting ? 'Submitting Handover...' : 'Commit SBAR Handover'}
              </button>
            </div>
          </form>

          {/* Past Handovers */}
          <div className="space-y-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Shift Handover Log ({handovers.length})
            </h4>

            {loading ? (
              <p className="text-xs text-slate-400 text-center py-4">Loading handovers...</p>
            ) : handovers.length === 0 ? (
              <p className="text-xs text-slate-500 text-center py-4">No shift handovers recorded for this patient.</p>
            ) : (
              <div className="space-y-3">
                {handovers.map((h) => (
                  <div
                    key={h.id}
                    className="p-4 bg-slate-800/40 border border-slate-700/60 rounded-xl space-y-3 text-xs"
                  >
                    <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded font-mono font-bold bg-indigo-500/20 text-indigo-300">
                          {h.shiftCode} SHIFT
                        </span>
                        <span className="text-slate-400">{h.shiftDate}</span>
                        <span className="text-slate-400">• Outgoing: <strong>{h.outgoingNurseName}</strong></span>
                      </div>

                      {h.acknowledgedAt ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/20 text-emerald-400 border border-emerald-500/40">
                          <CheckCircle className="w-3.5 h-3.5" />
                          Acknowledged by {h.incomingNurseName} at{' '}
                          {new Date(h.acknowledgedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      ) : (
                        <button
                          onClick={() => handleAcknowledge(h.id)}
                          className="px-3 py-1 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-lg text-[11px] flex items-center gap-1 shadow-sm transition-all"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          Digitally Acknowledge Receipt
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-slate-300">
                      <div>
                        <strong className="text-indigo-400 block mb-0.5">Situation:</strong>
                        <p className="text-slate-300">{h.situation}</p>
                      </div>
                      <div>
                        <strong className="text-cyan-400 block mb-0.5">Background:</strong>
                        <p className="text-slate-300">{h.background}</p>
                      </div>
                      <div>
                        <strong className="text-amber-400 block mb-0.5">Assessment:</strong>
                        <p className="text-slate-300">{h.assessment}</p>
                      </div>
                      <div>
                        <strong className="text-emerald-400 block mb-0.5">Recommendation:</strong>
                        <p className="text-slate-300">{h.recommendation}</p>
                      </div>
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
