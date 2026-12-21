import React, { useState, useEffect } from 'react';
import {
  ArrowRightLeft,
  BedDouble,
  Building,
  AlertTriangle,
  CheckCircle,
  X,
  Clock,
  Sparkles,
} from 'lucide-react';
import { useCurrency } from '../../config/currency';
import { ipdService, InpatientAdmissionRecord } from '../../services/ipdService';

interface BedTransferModalProps {
  isOpen: boolean;
  onClose: () => void;
  admission: InpatientAdmissionRecord | null;
  onTransferCompleted: () => void;
}

export const BedTransferModal: React.FC<BedTransferModalProps> = ({
  isOpen,
  onClose,
  admission,
  onTransferCompleted,
}) => {
  const { format: formatMoney } = useCurrency();
  const [availableBeds, setAvailableBeds] = useState<any[]>([]);
  const [selectedBedId, setSelectedBedId] = useState<string>('');
  const [transferReason, setTransferReason] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !admission) return;
    loadAvailableBeds();
    setSelectedBedId('');
    setErrorMsg(null);
  }, [isOpen, admission]);

  const loadAvailableBeds = async () => {
    setLoading(true);
    try {
      const beds = await ipdService.getAvailableBeds();
      setAvailableBeds(beds);
      if (beds.length > 0) {
        setSelectedBedId(beds[0].id);
      }
    } catch (e) {
      console.error('Failed to load available beds', e);
    } finally {
      setLoading(false);
    }
  };

  const selectedBed = availableBeds.find((b) => b.id === selectedBedId);

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!admission || !selectedBedId) return;

    setSubmitting(true);
    setErrorMsg(null);
    try {
      await ipdService.transferBed(admission.id, {
        toBedId: selectedBedId,
        transferReason,
      });
      onTransferCompleted();
      onClose();
    } catch (err: any) {
      const msg = err.response?.data?.error || 'Failed to complete bed transfer.';
      setErrorMsg(msg);
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen || !admission) return null;

  // a bed's rate comes from Billing's Tariff master; blank = Billing has not priced that bed type yet
  const rateOf = (v?: string | number | null) => (v === null || v === undefined || v === '' ? null : parseFloat(String(v)));
  const rateText = (r: number | null) => (r === null ? 'No price yet' : `${formatMoney(r)} / day`);
  const currentDailyTariff = rateOf(admission.dailyTariff);
  const targetDailyTariff = selectedBed ? rateOf(selectedBed.daily_tariff ?? selectedBed.dailyTariff) : null;
  const isTariffUpgrade = currentDailyTariff !== null && targetDailyTariff !== null && targetDailyTariff > currentDailyTariff;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="relative w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-900/90">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-cyan-500/10 border border-cyan-500/20 rounded-xl text-cyan-400">
              <ArrowRightLeft className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-white">Bed Transfer & Tariff Proration Workflow</h3>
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

        {/* Form Body */}
        <form onSubmit={handleTransfer} className="p-6 space-y-6">
          {errorMsg && (
            <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-lg text-xs text-red-400 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 flex-shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Transfer Visual Pipeline */}
          <div className="grid grid-cols-2 gap-4 p-4 bg-slate-800/50 rounded-xl border border-slate-700/60">
            {/* From Bed */}
            <div className="p-3 bg-slate-900/60 rounded-lg border border-slate-800">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                Current Bed (Will flip to DIRTY)
              </span>
              <p className="text-base font-bold text-white">{admission.bedNumber}</p>
              <p className="text-xs text-slate-400">{admission.wardName}</p>
              <p className="text-xs font-mono text-cyan-400 mt-2">
                Tariff: {rateText(currentDailyTariff)}
              </p>
            </div>

            {/* To Bed */}
            <div className="p-3 bg-slate-900/60 rounded-lg border border-cyan-500/30">
              <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-400 block mb-1">
                Target Bed (Will flip to OCCUPIED)
              </span>
              {selectedBed ? (
                <>
                  <p className="text-base font-bold text-white">
                    {selectedBed.bed_number || selectedBed.bedNumber}
                  </p>
                  <p className="text-xs text-slate-400">{selectedBed.ward_name || selectedBed.wardName || 'Target Ward'}</p>
                  <p className="text-xs font-mono text-amber-400 mt-2">
                    Tariff: {rateText(targetDailyTariff)}
                  </p>
                </>
              ) : (
                <p className="text-xs text-slate-500 py-3">Select a bed below...</p>
              )}
            </div>
          </div>

          {/* Proration Rule Notice */}
          <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-lg flex items-start gap-2.5 text-xs text-amber-300">
            <Clock className="w-4 h-4 mt-0.5 flex-shrink-0 text-amber-400" />
            <div>
              <p className="font-semibold text-amber-200">NABH IPD Tariff Proration Rule:</p>
              <p className="text-slate-300 mt-0.5">
                {isTariffUpgrade
                  ? 'Tariff upgrade detected. Under hospital policy, if patient spends >4 continuous hours in a higher acuity bed (e.g. ICU), the higher rate applies for that billing cycle.'
                  : 'Tariff step-down detected. Running ledger will prorate elapsed hours at previous rate and apply new rate from transfer timestamp.'}
              </p>
            </div>
          </div>

          {/* Select Target Bed */}
          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-300">
              Select Available Clean Bed ({availableBeds.length} Ready)
            </label>

            {loading ? (
              <p className="text-xs text-slate-400 py-3">Loading available beds...</p>
            ) : availableBeds.length === 0 ? (
              <p className="text-xs text-rose-400 py-3 bg-rose-500/10 p-3 rounded-lg border border-rose-500/20">
                No clean beds available in hospital. Housekeeping sanitization required.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto p-1">
                {availableBeds.map((bed) => {
                  const bTariff = rateOf(bed.daily_tariff ?? bed.dailyTariff);
                  const isSelected = bed.id === selectedBedId;
                  return (
                    <button
                      key={bed.id}
                      type="button"
                      onClick={() => setSelectedBedId(bed.id)}
                      className={`p-3 rounded-xl border text-left transition-all ${
                        isSelected
                          ? 'bg-cyan-500/15 border-cyan-500 text-white shadow-md'
                          : 'bg-slate-800/40 border-slate-700/60 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-sm">{bed.bed_number || bed.bedNumber}</span>
                        <span className="text-[11px] font-mono text-cyan-400">
                          {bTariff === null ? 'No price yet' : `${formatMoney(bTariff)}/d`}
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-400 block truncate">
                        {bed.ward_name || bed.wardName || 'General Ward'}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Transfer Reason */}
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Clinical / Administrative Reason for Transfer
            </label>
            <input
              type="text"
              value={transferReason}
              onChange={(e) => setTransferReason(e.target.value)}
              placeholder="e.g., ICU step-down to General Ward, Post-op recovery transfer, Patient family room upgrade..."
              className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-xs text-slate-200 focus:outline-none focus:ring-2 focus:ring-cyan-500/40"
              required
            />
          </div>

          {/* Actions */}
          <div className="pt-2 border-t border-slate-800 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-300 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !selectedBedId}
              className="px-5 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-xs uppercase tracking-wider flex items-center gap-2 shadow-lg shadow-cyan-900/40 transition-all"
            >
              <ArrowRightLeft className="w-4 h-4" />
              {submitting ? 'Executing Transfer...' : 'Confirm Bed Transfer'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
