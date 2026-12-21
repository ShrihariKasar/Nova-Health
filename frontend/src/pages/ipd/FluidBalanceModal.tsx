import React, { useState, useEffect } from 'react';
import {
  Droplets,
  Plus,
  X,
  TrendingDown,
  TrendingUp,
  Activity,
  Calendar,
  Clock,
  ArrowRight,
} from 'lucide-react';
import { ipdService, InpatientAdmissionRecord, InpatientFluidBalanceRecord } from '../../services/ipdService';

interface FluidBalanceModalProps {
  isOpen: boolean;
  onClose: () => void;
  admission: InpatientAdmissionRecord | null;
}

export const FluidBalanceModal: React.FC<FluidBalanceModalProps> = ({
  isOpen,
  onClose,
  admission,
}) => {
  const [records, setRecords] = useState<InpatientFluidBalanceRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Intake State
  const [oralIntake, setOralIntake] = useState<number>(0);
  const [ivIntake, setIvIntake] = useState<number>(0);
  const [tubeIntake, setTubeIntake] = useState<number>(0);
  const [bloodIntake, setBloodIntake] = useState<number>(0);

  // Output State
  const [urineOutput, setUrineOutput] = useState<number>(0);
  const [drainOutput, setDrainOutput] = useState<number>(0);
  const [vomitusOutput, setVomitusOutput] = useState<number>(0);
  const [stoolOutput, setStoolOutput] = useState<number>(0);
  const [aspirateOutput, setAspirateOutput] = useState<number>(0);
  const [remarks, setRemarks] = useState<string>('');

  useEffect(() => {
    if (!isOpen || !admission) return;
    loadFluidRecords();
  }, [isOpen, admission]);

  const loadFluidRecords = async () => {
    if (!admission) return;
    setLoading(true);
    try {
      const data = await ipdService.getFluidBalance(admission.id);
      setRecords(data);
    } catch (e) {
      console.error('Failed to load fluid balance records', e);
    } finally {
      setLoading(false);
    }
  };

  const totalCurrentIntake = oralIntake + ivIntake + tubeIntake + bloodIntake;
  const totalCurrentOutput = urineOutput + drainOutput + vomitusOutput + stoolOutput + aspirateOutput;
  const currentNetBalance = totalCurrentIntake - totalCurrentOutput;

  // Cumulative 24-hr totals from records
  const cumulativeIntake = records.reduce((acc, r) => acc + parseFloat(r.totalIntakeMl || '0'), 0);
  const cumulativeOutput = records.reduce((acc, r) => acc + parseFloat(r.totalOutputMl || '0'), 0);
  const cumulativeNet = cumulativeIntake - cumulativeOutput;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!admission) return;
    setSubmitting(true);
    try {
      await ipdService.recordFluidBalance(admission.id, {
        intakeOralMl: oralIntake.toFixed(2),
        intakeIvMl: ivIntake.toFixed(2),
        intakeTubeMl: tubeIntake.toFixed(2),
        intakeBloodMl: bloodIntake.toFixed(2),
        outputUrineMl: urineOutput.toFixed(2),
        outputDrainMl: drainOutput.toFixed(2),
        outputVomitusMl: vomitusOutput.toFixed(2),
        outputStoolMl: stoolOutput.toFixed(2),
        outputAspirateMl: aspirateOutput.toFixed(2),
        remarks,
      });

      // Reset form
      setOralIntake(0);
      setIvIntake(0);
      setTubeIntake(0);
      setBloodIntake(0);
      setUrineOutput(0);
      setDrainOutput(0);
      setVomitusOutput(0);
      setStoolOutput(0);
      setAspirateOutput(0);
      setRemarks('');

      await loadFluidRecords();
    } catch (e) {
      console.error('Failed to log fluid balance', e);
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
            <div className="p-2.5 bg-blue-500/10 border border-blue-500/20 rounded-xl text-blue-400">
              <Droplets className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-lg font-bold text-white">24-Hour Fluid Balance (Intake & Output)</h3>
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
          {/* Cumulative Ledger Cards */}
          <div className="grid grid-cols-3 gap-4">
            <div className="p-4 bg-emerald-950/20 border border-emerald-800/40 rounded-xl">
              <p className="text-xs uppercase font-semibold text-emerald-400 tracking-wider">Total Intake</p>
              <p className="text-2xl font-black font-mono text-emerald-300 mt-1">
                {cumulativeIntake.toFixed(0)} <span className="text-xs font-sans font-normal text-slate-400">mL</span>
              </p>
              <p className="text-[11px] text-slate-400 mt-0.5">Oral, IV Infusions & Feeds</p>
            </div>

            <div className="p-4 bg-amber-950/20 border border-amber-800/40 rounded-xl">
              <p className="text-xs uppercase font-semibold text-amber-400 tracking-wider">Total Output</p>
              <p className="text-2xl font-black font-mono text-amber-300 mt-1">
                {cumulativeOutput.toFixed(0)} <span className="text-xs font-sans font-normal text-slate-400">mL</span>
              </p>
              <p className="text-[11px] text-slate-400 mt-0.5">Urine, Drains & Losses</p>
            </div>

            <div className={`p-4 rounded-xl border ${
              cumulativeNet >= 0
                ? 'bg-blue-950/20 border-blue-800/40'
                : 'bg-rose-950/20 border-rose-800/40'
            }`}>
              <p className="text-xs uppercase font-semibold text-slate-300 tracking-wider">Net Fluid Balance</p>
              <div className="flex items-center gap-2 mt-1">
                {cumulativeNet >= 0 ? (
                  <TrendingUp className="w-5 h-5 text-blue-400" />
                ) : (
                  <TrendingDown className="w-5 h-5 text-rose-400" />
                )}
                <span className={`text-2xl font-black font-mono ${cumulativeNet >= 0 ? 'text-blue-300' : 'text-rose-300'}`}>
                  {cumulativeNet > 0 ? `+${cumulativeNet.toFixed(0)}` : cumulativeNet.toFixed(0)}{' '}
                  <span className="text-xs font-sans font-normal text-slate-400">mL</span>
                </span>
              </div>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {cumulativeNet >= 0 ? 'Positive balance (fluid retention)' : 'Negative balance (fluid deficit)'}
              </p>
            </div>
          </div>

          {/* Quick Entry Form */}
          <form onSubmit={handleSubmit} className="p-4 bg-slate-800/60 rounded-xl border border-slate-700/60 space-y-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center justify-between">
              <span>Log Fluid Observation</span>
              <span className="text-xs font-mono font-normal text-slate-400">
                This Entry Net: <strong className={currentNetBalance >= 0 ? 'text-blue-400' : 'text-rose-400'}>
                  {currentNetBalance >= 0 ? `+${currentNetBalance}` : currentNetBalance} mL
                </strong>
              </span>
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
              {/* Intake Column */}
              <div className="space-y-3 p-3 bg-slate-900/50 rounded-lg border border-slate-800">
                <p className="text-xs font-bold text-emerald-400 uppercase tracking-wide">Intake (mL)</p>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Oral Fluids</label>
                    <input
                      type="number"
                      min="0"
                      value={oralIntake || ''}
                      onChange={(e) => setOralIntake(Number(e.target.value))}
                      placeholder="0"
                      className="w-full px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded text-xs text-white font-mono text-center"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">IV Infusions</label>
                    <input
                      type="number"
                      min="0"
                      value={ivIntake || ''}
                      onChange={(e) => setIvIntake(Number(e.target.value))}
                      placeholder="0"
                      className="w-full px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded text-xs text-white font-mono text-center"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Ryle's / Tube Feed</label>
                    <input
                      type="number"
                      min="0"
                      value={tubeIntake || ''}
                      onChange={(e) => setTubeIntake(Number(e.target.value))}
                      placeholder="0"
                      className="w-full px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded text-xs text-white font-mono text-center"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Blood / PRBC</label>
                    <input
                      type="number"
                      min="0"
                      value={bloodIntake || ''}
                      onChange={(e) => setBloodIntake(Number(e.target.value))}
                      placeholder="0"
                      className="w-full px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded text-xs text-white font-mono text-center"
                    />
                  </div>
                </div>
              </div>

              {/* Output Column */}
              <div className="space-y-3 p-3 bg-slate-900/50 rounded-lg border border-slate-800">
                <p className="text-xs font-bold text-amber-400 uppercase tracking-wide">Output (mL)</p>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Urine Output</label>
                    <input
                      type="number"
                      min="0"
                      value={urineOutput || ''}
                      onChange={(e) => setUrineOutput(Number(e.target.value))}
                      placeholder="0"
                      className="w-full px-2 py-1.5 bg-slate-800 border border-slate-700 rounded text-xs text-white font-mono text-center"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Surgical Drain</label>
                    <input
                      type="number"
                      min="0"
                      value={drainOutput || ''}
                      onChange={(e) => setDrainOutput(Number(e.target.value))}
                      placeholder="0"
                      className="w-full px-2 py-1.5 bg-slate-800 border border-slate-700 rounded text-xs text-white font-mono text-center"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Vomitus</label>
                    <input
                      type="number"
                      min="0"
                      value={vomitusOutput || ''}
                      onChange={(e) => setVomitusOutput(Number(e.target.value))}
                      placeholder="0"
                      className="w-full px-2 py-1.5 bg-slate-800 border border-slate-700 rounded text-xs text-white font-mono text-center"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Stool / Liquid</label>
                    <input
                      type="number"
                      min="0"
                      value={stoolOutput || ''}
                      onChange={(e) => setStoolOutput(Number(e.target.value))}
                      placeholder="0"
                      className="w-full px-2 py-1.5 bg-slate-800 border border-slate-700 rounded text-xs text-white font-mono text-center"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-[11px] text-slate-400 mb-1">Gastric Aspirate</label>
                    <input
                      type="number"
                      min="0"
                      value={aspirateOutput || ''}
                      onChange={(e) => setAspirateOutput(Number(e.target.value))}
                      placeholder="0"
                      className="w-full px-2 py-1.5 bg-slate-800 border border-slate-700 rounded text-xs text-white font-mono text-center"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <input
                type="text"
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Remarks (e.g. Normal saline 500mL started, urine clear amber)..."
                className="flex-1 px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-xs text-slate-200 placeholder-slate-500"
              />
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs uppercase tracking-wider flex items-center gap-2 shadow-lg shadow-blue-900/40"
              >
                <Plus className="w-4 h-4" />
                {submitting ? 'Saving...' : 'Commit Record'}
              </button>
            </div>
          </form>

          {/* Historical Log */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Shift Records History ({records.length})
            </h4>

            {records.length === 0 ? (
              <p className="text-xs text-slate-500 py-3 text-center">No fluid balance records logged today.</p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-800">
                <table className="w-full text-left text-xs font-mono">
                  <thead className="bg-slate-800/80 text-slate-400 uppercase font-sans font-semibold">
                    <tr>
                      <th className="py-2.5 px-3">Time</th>
                      <th className="py-2.5 px-3">Nurse</th>
                      <th className="py-2.5 px-3">Oral</th>
                      <th className="py-2.5 px-3">IV</th>
                      <th className="py-2.5 px-3 text-emerald-400">Total In</th>
                      <th className="py-2.5 px-3">Urine</th>
                      <th className="py-2.5 px-3">Drain</th>
                      <th className="py-2.5 px-3 text-amber-400">Total Out</th>
                      <th className="py-2.5 px-3 text-cyan-400">Net</th>
                      <th className="py-2.5 px-3 font-sans">Remarks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800 text-slate-200">
                    {records.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-800/40">
                        <td className="py-2 px-3 text-slate-400">
                          {new Date(r.recordedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </td>
                        <td className="py-2 px-3 font-sans text-slate-300">{r.nurseName}</td>
                        <td className="py-2 px-3">{parseFloat(r.intakeOralMl).toFixed(0)}</td>
                        <td className="py-2 px-3">{parseFloat(r.intakeIvMl).toFixed(0)}</td>
                        <td className="py-2 px-3 font-bold text-emerald-400">{parseFloat(r.totalIntakeMl).toFixed(0)}</td>
                        <td className="py-2 px-3">{parseFloat(r.outputUrineMl).toFixed(0)}</td>
                        <td className="py-2 px-3">{parseFloat(r.outputDrainMl).toFixed(0)}</td>
                        <td className="py-2 px-3 font-bold text-amber-400">{parseFloat(r.totalOutputMl).toFixed(0)}</td>
                        <td className="py-2 px-3 font-bold">
                          <span className={parseFloat(r.netBalanceMl) >= 0 ? 'text-blue-400' : 'text-rose-400'}>
                            {parseFloat(r.netBalanceMl) >= 0 ? `+${parseFloat(r.netBalanceMl).toFixed(0)}` : parseFloat(r.netBalanceMl).toFixed(0)}
                          </span>
                        </td>
                        <td className="py-2 px-3 font-sans text-slate-400 max-w-xs truncate">{r.remarks || '-'}</td>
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
