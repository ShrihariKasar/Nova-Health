import React, { useState, useEffect } from 'react';
import {
  Activity,
  Heart,
  Thermometer,
  Wind,
  ShieldAlert,
  Clock,
  Plus,
  X,
  AlertTriangle,
  CheckCircle,
  FileText,
} from 'lucide-react';
import { ipdService, InpatientAdmissionRecord, InpatientVitalsRecord } from '../../services/ipdService';

interface InpatientVitalsModalProps {
  isOpen: boolean;
  onClose: () => void;
  admission: InpatientAdmissionRecord | null;
  onVitalsRecorded: () => void;
}

export const InpatientVitalsModal: React.FC<InpatientVitalsModalProps> = ({
  isOpen,
  onClose,
  admission,
  onVitalsRecorded,
}) => {
  const [vitalsList, setVitalsList] = useState<InpatientVitalsRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Form State
  // every reading starts blank: the nurse enters what was measured (gap §30.6 follow-up, 9 Dec 2026)
  const [systolicBp, setSystolicBp] = useState<number | ''>('');
  const [diastolicBp, setDiastolicBp] = useState<number | ''>('');
  const [pulseBpm, setPulseBpm] = useState<number | ''>('');
  const [respiratoryRate, setRespiratoryRate] = useState<number | ''>('');
  const [temperatureF, setTemperatureF] = useState<string>('');
  const [spo2Percent, setSpo2Percent] = useState<number | ''>('');
  const reading = (v: string): number | '' => (v === '' ? '' : Number(v));
  const scored = systolicBp !== '' && pulseBpm !== '' && respiratoryRate !== '' && temperatureF.trim() !== '';
  const [avpuResponse, setAvpuResponse] = useState<'ALERT' | 'VOICE' | 'PAIN' | 'UNRESPONSIVE'>('ALERT');
  const [painScore, setPainScore] = useState<number>(0);
  const [nurseNotes, setNurseNotes] = useState<string>('');

  useEffect(() => {
    if (!isOpen || !admission) return;
    loadVitals();
  }, [isOpen, admission]);

  const loadVitals = async () => {
    if (!admission) return;
    setLoading(true);
    try {
      const records = await ipdService.getVitals(admission.id);
      setVitalsList(records);
    } catch (e) {
      console.error('Failed to load vitals', e);
    } finally {
      setLoading(false);
    }
  };

  // Live MEWS Score calculation matching clinical standard
  const calculateLiveMews = () => {
    let score = 0;

    // Systolic BP
    if (Number(systolicBp) <= 70) score += 3;
    else if (Number(systolicBp) <= 80) score += 2;
    else if (Number(systolicBp) <= 100) score += 1;
    else if (Number(systolicBp) <= 199) score += 0;
    else score += 2;

    // Heart Rate
    if (Number(pulseBpm) < 40) score += 2;
    else if (Number(pulseBpm) <= 50) score += 1;
    else if (Number(pulseBpm) <= 100) score += 0;
    else if (Number(pulseBpm) <= 110) score += 1;
    else if (Number(pulseBpm) <= 129) score += 2;
    else score += 3;

    // Respiratory Rate
    if (Number(respiratoryRate) < 9) score += 2;
    else if (Number(respiratoryRate) <= 14) score += 0;
    else if (Number(respiratoryRate) <= 20) score += 1;
    else if (Number(respiratoryRate) <= 29) score += 2;
    else score += 3;

    // Temperature F
    const temp = parseFloat(temperatureF) || 98.6;
    if (temp < 95.0) score += 2;
    else if (temp <= 100.4) score += 0;
    else if (temp <= 101.2) score += 1;
    else score += 2;

    // AVPU
    if (avpuResponse === 'VOICE') score += 1;
    else if (avpuResponse === 'PAIN') score += 2;
    else if (avpuResponse === 'UNRESPONSIVE') score += 3;

    let level: 'NORMAL' | 'YELLOW_WATCH' | 'ORANGE_URGENT' | 'RED_CRITICAL' = 'NORMAL';
    if (score >= 6) level = 'RED_CRITICAL';
    else if (score >= 4) level = 'ORANGE_URGENT';
    else if (score >= 2) level = 'YELLOW_WATCH';

    return { score, level };
  };

  const { score: liveScore, level: liveLevel } = calculateLiveMews();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!admission) return;
    setSubmitting(true);
    try {
      await ipdService.recordVitals(admission.id, {
        systolicBp,
        diastolicBp,
        pulseBpm,
        heartRateBpm: pulseBpm,
        respiratoryRate,
        respiratoryRateBpm: respiratoryRate,
        temperatureF,
        spo2Percent,
        avpuResponse,
        painScore,
        nurseNotes,
        clinicalNotes: nurseNotes,
      });
      setNurseNotes('');
      setSystolicBp(''); setDiastolicBp(''); setPulseBpm(''); setRespiratoryRate(''); setTemperatureF(''); setSpo2Percent('');
      await loadVitals();
      onVitalsRecorded();
    } catch (e) {
      console.error('Failed to record vitals', e);
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen || !admission) return null;

  const getAlertBadge = (level: string, score: number) => {
    switch (level) {
      case 'RED_CRITICAL':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black bg-red-500/20 text-red-400 border border-red-500/50 animate-pulse">
            <ShieldAlert className="w-4 h-4" />
            CRITICAL DETERIORATION (MEWS {score})
          </span>
        );
      case 'ORANGE_URGENT':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-amber-500/20 text-amber-400 border border-amber-500/50">
            <AlertTriangle className="w-4 h-4" />
            ORANGE URGENT (MEWS {score})
          </span>
        );
      case 'YELLOW_WATCH':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-yellow-500/20 text-yellow-400 border border-yellow-500/50">
            <Clock className="w-4 h-4" />
            YELLOW WATCH (MEWS {score})
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/20 text-emerald-400 border border-emerald-500/50">
            <CheckCircle className="w-4 h-4" />
            STABLE (MEWS {score})
          </span>
        );
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="relative w-full max-w-4xl max-h-[90vh] bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-900/90">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-rose-500/10 border border-rose-500/20 rounded-xl text-rose-400">
              <Activity className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-lg font-bold text-white">Bedside Vitals & MEWS Monitoring</h3>
                <span className="px-2 py-0.5 text-xs font-mono font-medium bg-slate-800 text-slate-300 rounded border border-slate-700">
                  {admission.bedNumber} - {admission.wardName}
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

        {/* Modal Body: Split Form & Trend Chart */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Live MEWS Preview Bar */}
          <div className="p-4 bg-slate-800/80 rounded-xl border border-slate-700/60 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                Modified Early Warning Score (MEWS)
              </p>
              <div className="flex items-center gap-3 mt-1">
                <span className="text-3xl font-black font-mono text-white">{scored ? liveScore : '—'}</span>
                <span className="text-xs text-slate-400">/ 14 maximum</span>
                {scored && getAlertBadge(liveLevel, liveScore)}
              </div>
            </div>
            <div className="text-right text-xs text-slate-400 max-w-xs">
              {!scored && <span>Enter blood pressure, pulse, breathing rate and temperature to see the score.</span>}
              {scored && liveScore >= 6 && (
                <span className="text-red-400 font-semibold">
                  Immediate Medical Emergency Team (MET) call required. Notify attending consultant now.
                </span>
              )}
              {scored && liveScore >= 4 && liveScore < 6 && (
                <span className="text-amber-400 font-semibold">
                  Increase vitals frequency to hourly. Alert resident doctor on duty.
                </span>
              )}
              {scored && liveScore >= 2 && liveScore < 4 && (
                <span className="text-yellow-400">
                  Patient under watch. Repeat vitals in 4 hours.
                </span>
              )}
              {scored && liveScore < 2 && (
                <span className="text-emerald-400">
                  Parameters within standard acceptable clinical variance.
                </span>
              )}
            </div>
          </div>

          {/* New Vitals Entry Form */}
          <form onSubmit={handleSubmit} className="space-y-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Record Bedside Observation
            </h4>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Blood Pressure (mmHg)
                </label>
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    value={systolicBp}
                    onChange={(e) => setSystolicBp(reading(e.target.value))}
                    placeholder="Sys"
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-slate-100 font-mono text-center focus:ring-2 focus:ring-rose-500/40"
                    required
                  />
                  <span className="text-slate-500">/</span>
                  <input
                    type="number"
                    value={diastolicBp}
                    onChange={(e) => setDiastolicBp(reading(e.target.value))}
                    placeholder="Dia"
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-slate-100 font-mono text-center focus:ring-2 focus:ring-rose-500/40"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Pulse / Heart Rate (BPM)
                </label>
                <input
                  type="number"
                  value={pulseBpm}
                  onChange={(e) => setPulseBpm(reading(e.target.value))}
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-slate-100 font-mono text-center focus:ring-2 focus:ring-rose-500/40"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Respiratory Rate (BPM)
                </label>
                <input
                  type="number"
                  value={respiratoryRate}
                  onChange={(e) => setRespiratoryRate(reading(e.target.value))}
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-slate-100 font-mono text-center focus:ring-2 focus:ring-rose-500/40"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Temperature (°F)
                </label>
                <input
                  type="text"
                  value={temperatureF}
                  onChange={(e) => setTemperatureF(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-slate-100 font-mono text-center focus:ring-2 focus:ring-rose-500/40"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  SpO2 (%)
                </label>
                <input
                  type="number"
                  value={spo2Percent}
                  onChange={(e) => setSpo2Percent(reading(e.target.value))}
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-slate-100 font-mono text-center focus:ring-2 focus:ring-rose-500/40"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  AVPU Consciousness
                </label>
                <select
                  value={avpuResponse}
                  onChange={(e) => setAvpuResponse(e.target.value as any)}
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-slate-100 focus:ring-2 focus:ring-rose-500/40"
                >
                  <option value="ALERT">Alert (A - 0 pts)</option>
                  <option value="VOICE">Voice (V - +1 pt)</option>
                  <option value="PAIN">Pain (P - +2 pts)</option>
                  <option value="UNRESPONSIVE">Unresponsive (U - +3 pts)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Pain Score (0 - 10)
                </label>
                <input
                  type="number"
                  min="0"
                  max="10"
                  value={painScore}
                  onChange={(e) => setPainScore(Number(e.target.value))}
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-slate-100 font-mono text-center focus:ring-2 focus:ring-rose-500/40"
                />
              </div>

              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 px-4 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-rose-900/40 transition-all"
                >
                  <Plus className="w-4 h-4" />
                  {submitting ? 'Saving...' : 'Log Vitals'}
                </button>
              </div>
            </div>

            <div>
              <input
                type="text"
                value={nurseNotes}
                onChange={(e) => setNurseNotes(e.target.value)}
                placeholder="Optional nursing remarks (e.g., patient complains of mild surgical site pain, O2 on nasal cannula at 2L/min)..."
                className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-rose-500/30"
              />
            </div>
          </form>

          {/* Vitals History Table */}
          <div className="space-y-3 pt-4 border-t border-slate-800">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Vitals Observation Ledger ({vitalsList.length} Entries)
            </h4>

            {loading ? (
              <div className="p-8 text-center text-slate-400 text-sm">Loading vitals ledger...</div>
            ) : vitalsList.length === 0 ? (
              <div className="p-8 text-center text-slate-500 text-xs bg-slate-800/30 rounded-xl border border-slate-800">
                No vitals recorded yet. Use the form above to log the baseline observation.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-800">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-800/80 text-slate-400 uppercase font-semibold">
                    <tr>
                      <th className="py-2.5 px-3">Recorded At</th>
                      <th className="py-2.5 px-3">BP (mmHg)</th>
                      <th className="py-2.5 px-3">HR</th>
                      <th className="py-2.5 px-3">RR</th>
                      <th className="py-2.5 px-3">Temp</th>
                      <th className="py-2.5 px-3">SpO2</th>
                      <th className="py-2.5 px-3">AVPU</th>
                      <th className="py-2.5 px-3">MEWS Score</th>
                      <th className="py-2.5 px-3">Logged By</th>
                      <th className="py-2.5 px-3">Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800 text-slate-200 font-mono">
                    {vitalsList.map((v) => (
                      <tr key={v.id} className="hover:bg-slate-800/40">
                        <td className="py-2 px-3 text-slate-400">
                          {new Date(v.recordedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          <span className="text-[10px] block text-slate-500">
                            {new Date(v.recordedAt).toLocaleDateString()}
                          </span>
                        </td>
                        <td className="py-2 px-3 font-semibold text-white">
                          {v.systolicBp}/{v.diastolicBp}
                        </td>
                        <td className="py-2 px-3">{v.pulseBpm || v.heartRateBpm}</td>
                        <td className="py-2 px-3">{v.respiratoryRate || v.respiratoryRateBpm}</td>
                        <td className="py-2 px-3">{v.temperatureF}°F</td>
                        <td className="py-2 px-3">{v.spo2Percent}%</td>
                        <td className="py-2 px-3 uppercase text-slate-300">{v.avpuResponse}</td>
                        <td className="py-2 px-3 font-bold">
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] ${
                              v.alertLevel === 'RED_CRITICAL'
                                ? 'bg-red-500/20 text-red-400 border border-red-500/40'
                                : v.alertLevel === 'ORANGE_URGENT'
                                ? 'bg-amber-500/20 text-amber-400 border border-amber-500/40'
                                : v.alertLevel === 'YELLOW_WATCH'
                                ? 'bg-yellow-500/20 text-yellow-400'
                                : 'bg-emerald-500/20 text-emerald-400'
                            }`}
                          >
                            {v.mewsScore} ({v.alertLevel})
                          </span>
                        </td>
                        <td className="py-2 px-3 font-sans text-slate-300">{v.nurseName}</td>
                        <td className="py-2 px-3 font-sans text-slate-400 max-w-xs truncate">
                          {v.clinicalNotes || v.nurseNotes || '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
