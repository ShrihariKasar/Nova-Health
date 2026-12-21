import React, { useState, useEffect } from 'react';
import {
  Activity,
  X,
  Wind,
  Coffee,
  Bed,
  Plus,
  Trash2,
  CheckCircle,
  AlertCircle,
  Clock,
  User,
  ShieldCheck,
  ChevronRight,
} from 'lucide-react';
import {
  ipdService,
  InpatientAdmissionRecord,
  InpatientCpoeDirectiveRecord,
} from '../../services/ipdService';

interface CpoeDirectivesModalProps {
  isOpen: boolean;
  onClose: () => void;
  admission: InpatientAdmissionRecord | null;
  onDirectiveChanged?: () => void;
}

export const CpoeDirectivesModal: React.FC<CpoeDirectivesModalProps> = ({
  isOpen,
  onClose,
  admission,
  onDirectiveChanged,
}) => {
  const [directives, setDirectives] = useState<InpatientCpoeDirectiveRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [filterActiveOnly, setFilterActiveOnly] = useState(true);
  const [discontinuingId, setDiscontinuingId] = useState<string | null>(null);
  const [discontinueReason, setDiscontinueReason] = useState('');
  const [savingDiscontinue, setSavingDiscontinue] = useState(false);

  useEffect(() => {
    if (!isOpen || !admission) return;
    loadDirectives();
  }, [isOpen, admission, filterActiveOnly]);

  const loadDirectives = async () => {
    if (!admission) return;
    try {
      setLoading(true);
      const data = await ipdService.getCpoeDirectives(admission.id, {
        active_only: filterActiveOnly,
      });
      setDirectives(data);
    } catch (err) {
      console.error('Failed to load directives:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleDiscontinue = async (id: string) => {
    if (!discontinueReason.trim()) {
      alert('Please specify a clinical justification for discontinuing this directive.');
      return;
    }

    try {
      setSavingDiscontinue(true);
      await ipdService.discontinueCpoeDirective(id, discontinueReason);
      setDiscontinuingId(null);
      setDiscontinueReason('');
      loadDirectives();
      if (onDirectiveChanged) onDirectiveChanged();
    } catch (err: any) {
      console.error('Failed to discontinue directive:', err);
      alert('Failed to discontinue directive');
    } finally {
      setSavingDiscontinue(false);
    }
  };

  if (!isOpen || !admission) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in overflow-y-auto">
      <div className="relative w-full max-w-3xl max-h-[90vh] flex flex-col bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden my-auto">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-500/10 dark:bg-blue-500/20 text-blue-600 dark:text-blue-400 flex items-center justify-center font-bold">
              <Activity className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-bold text-slate-800 dark:text-slate-100">
                  Inpatient CPOE Directives & Nursing Kardex
                </h2>
                <span className="px-2 py-0.5 rounded text-xs font-semibold bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300">
                  Bed {admission.bedNumber}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Patient: <span className="font-semibold text-slate-700 dark:text-slate-200">{admission.patientName}</span> ({admission.uhid}) • Ward: {admission.wardName}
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

        {/* Filter Toolbar */}
        <div className="flex items-center justify-between px-6 py-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={filterActiveOnly}
                onChange={(e) => setFilterActiveOnly(e.target.checked)}
                className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500"
              />
              Show Active Directives Only
            </label>
          </div>
          <span className="text-xs text-slate-400">
            {directives.length} directive(s) on file
          </span>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-3">
          {loading ? (
            <div className="text-center py-12 text-slate-400 text-xs">Loading CPOE directives...</div>
          ) : directives.length === 0 ? (
            <div className="text-center py-12 text-slate-400 text-xs">
              No directives found for this patient.
            </div>
          ) : (
            directives.map((dir) => {
              const isDiscontinuing = discontinuingId === dir.id;
              return (
                <div
                  key={dir.id}
                  className={`p-4 rounded-xl border text-xs transition-all ${
                    dir.isActive
                      ? 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-850 shadow-sm'
                      : 'border-slate-100 dark:border-slate-800/60 bg-slate-50/50 dark:bg-slate-900/30 opacity-70'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${
                          dir.orderType === 'DIET'
                            ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'
                            : dir.orderType === 'OXYGEN_THERAPY'
                            ? 'bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300'
                            : dir.orderType === 'ACTIVITY'
                            ? 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300'
                            : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                        }`}
                      >
                        {dir.orderType === 'DIET' ? (
                          <Coffee className="w-4 h-4" />
                        ) : dir.orderType === 'OXYGEN_THERAPY' ? (
                          <Wind className="w-4 h-4" />
                        ) : dir.orderType === 'ACTIVITY' ? (
                          <Bed className="w-4 h-4" />
                        ) : (
                          <Activity className="w-4 h-4" />
                        )}
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-slate-800 dark:text-slate-100">
                            {dir.orderType.replace(/_/g, ' ')}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              dir.isActive
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                                : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-400'
                            }`}
                          >
                            {dir.isActive ? 'Active Protocol' : 'Discontinued'}
                          </span>
                        </div>
                        <p className="text-slate-700 dark:text-slate-200 font-medium text-xs mt-1">
                          {dir.directiveText}
                        </p>
                        <p className="text-[11px] text-slate-400 mt-1 flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          Ordered by Dr. {dir.orderedByName || 'Attending'} on {new Date(dir.createdAt).toLocaleString()}
                        </p>

                        {!dir.isActive && dir.discontinuedAt && (
                          <p className="text-[11px] text-rose-600 dark:text-rose-400 mt-1">
                            Discontinued on {new Date(dir.discontinuedAt).toLocaleString()} • Reason: {dir.discontinuationReason}
                          </p>
                        )}
                      </div>
                    </div>

                    {dir.isActive && (
                      <div>
                        {isDiscontinuing ? (
                          <div className="flex flex-col items-end gap-1.5 min-w-[240px]">
                            <input
                              type="text"
                              value={discontinueReason}
                              onChange={(e) => setDiscontinueReason(e.target.value)}
                              placeholder="Clinical reason to discontinue..."
                              className="w-full text-xs rounded border border-rose-300 dark:border-rose-800 bg-white dark:bg-slate-900 px-2 py-1 text-slate-800 dark:text-slate-100"
                            />
                            <div className="flex gap-1.5">
                              <button
                                type="button"
                                onClick={() => setDiscontinuingId(null)}
                                className="px-2 py-1 rounded text-[11px] text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDiscontinue(dir.id)}
                                disabled={savingDiscontinue}
                                className="px-2.5 py-1 rounded text-[11px] font-bold bg-rose-600 text-white hover:bg-rose-700 transition-colors"
                              >
                                {savingDiscontinue ? 'Stopping...' : 'Confirm Discontinue'}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setDiscontinuingId(dir.id);
                              setDiscontinueReason('');
                            }}
                            className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 border border-rose-200 dark:border-rose-900 transition-colors"
                          >
                            Discontinue Order
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
