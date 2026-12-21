import React, { useState, useEffect } from 'react';
import {
  X,
  CreditCard,
  DollarSign,
  AlertTriangle,
  AlertCircle,
  Clock,
  Printer,
  PlusCircle,
  Cpu,
  Bed,
  Utensils,
  ShieldCheck,
  TrendingUp,
  FileText,
  RefreshCw,
  Building2,
  CheckCircle2,
} from 'lucide-react';
import {
  InpatientAdmissionRecord,
  IPDRunningBillSummaryRecord,
  IPDRunningLedgerEntryRecord,
  InterimBillDocumentRecord,
  TpaClaimDetailRecord,
  ipdService,
} from '../../services/ipdService';
import { brandName } from '../../components/onboarding/useHospitalBrand';

interface RunningLedgerModalProps {
  isOpen: boolean;
  onClose: () => void;
  admission: InpatientAdmissionRecord | null;
  onUpdated?: () => void;
}

export const RunningLedgerModal: React.FC<RunningLedgerModalProps> = ({
  isOpen,
  onClose,
  admission,
  onUpdated,
}) => {
  const [activeTab, setActiveTab] = useState<'OVERVIEW' | 'STREAM' | 'BED_EQUIPMENT' | 'ATTENDANT' | 'TPA' | 'PRINT_INTERIM'>('OVERVIEW');
  const [summary, setSummary] = useState<IPDRunningBillSummaryRecord | null>(null);
  const [interimDoc, setInterimDoc] = useState<InterimBillDocumentRecord | null>(null);
  const [tpaData, setTpaData] = useState<{ hasTpa: boolean; claim: TpaClaimDetailRecord | null }>({ hasTpa: false, claim: null });
  const [loading, setLoading] = useState<boolean>(false);
  const [actionLoading, setActionLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string>('');

  // Manual Charge State
  const [chargeItemType, setChargeItemType] = useState<string>('OT_PROCEDURE');
  const [chargeDescription, setChargeDescription] = useState<string>('');
  const [chargeAmount, setChargeAmount] = useState<string>('');
  const [chargeQuantity, setChargeQuantity] = useState<number>(1);
  const [chargeServiceCode, setChargeServiceCode] = useState<string>('');

  // Attendant Charge State
  const [attendantType, setAttendantType] = useState<'EXTRA_BED' | 'MEAL_DIET' | 'VISITOR_PASS'>('EXTRA_BED');
  const [attendantDesc, setAttendantDesc] = useState<string>('Attendant Extra Folding Cot');
  const [attendantAmount, setAttendantAmount] = useState<string>('500');
  const [attendantQty, setAttendantQty] = useState<number>(1);

  // TPA Enhancement State
  const [enhancementAmount, setEnhancementAmount] = useState<string>('');
  const [enhancementReason, setEnhancementReason] = useState<string>('');
  const [doctorJustification, setDoctorJustification] = useState<string>('');
  const [autoApproveEnhancement, setAutoApproveEnhancement] = useState<boolean>(true);

  // Filter for Ledger stream
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');

  useEffect(() => {
    if (isOpen && admission) {
      loadData();
    }
  }, [isOpen, admission]);

  const loadData = async () => {
    if (!admission) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const [sumRes, tpaRes, docRes] = await Promise.all([
        ipdService.getRunningLedger(admission.id),
        ipdService.getTpaClaim(admission.id),
        ipdService.getInterimBillDocument(admission.id),
      ]);
      setSummary(sumRes);
      setTpaData({ hasTpa: tpaRes.has_tpa, claim: tpaRes.claim });
      setInterimDoc(docRes);
    } catch (err: any) {
      setErrorMsg(err.response?.data?.error || err.message || 'Failed to load running ledger');
    } finally {
      setLoading(false);
    }
  };

  const handleAccrueBedCycles = async () => {
    if (!admission) return;
    setActionLoading(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await ipdService.accrueBedCycles(admission.id);
      const newlyCount = res.results?.[0]?.newly_accrued_cycles?.length || 0;
      setSuccessMsg(`24-Hour Bed Accrual evaluated: ${newlyCount} new cycle(s) posted to ledger.`);
      await loadData();
      if (onUpdated) onUpdated();
    } catch (err: any) {
      setErrorMsg(err.response?.data?.error || err.message || 'Failed to run bed accrual');
    } finally {
      setActionLoading(false);
    }
  };

  const handleAccrueEquipment = async () => {
    if (!admission) return;
    setActionLoading(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await ipdService.accrueBiomedicalEquipment(admission.id);
      setSuccessMsg(`Biomedical Machinery Accrual evaluated: ${res.devices_accrued_count || 0} device(s) accrued (₹${res.total_accrued_amount || 0}).`);
      await loadData();
      if (onUpdated) onUpdated();
    } catch (err: any) {
      setErrorMsg(err.response?.data?.error || err.message || 'Failed to run equipment accrual');
    } finally {
      setActionLoading(false);
    }
  };

  const handleAddManualCharge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!admission || !chargeAmount) return;
    setActionLoading(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      await ipdService.addRunningCharge(admission.id, {
        itemType: chargeItemType,
        description: chargeDescription || `${chargeItemType.replace('_', ' ')} charge`,
        amount: parseFloat(chargeAmount),
        serviceCode: chargeServiceCode,
        quantity: chargeQuantity,
      });
      setSuccessMsg('Charge successfully posted to patient running ledger.');
      setChargeDescription('');
      setChargeAmount('');
      setChargeServiceCode('');
      await loadData();
      if (onUpdated) onUpdated();
    } catch (err: any) {
      setErrorMsg(err.response?.data?.error || err.message || 'Failed to add charge');
    } finally {
      setActionLoading(false);
    }
  };

  const handlePostAttendantCharge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!admission || !attendantAmount) return;
    setActionLoading(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      await ipdService.postAttendantCharge(admission.id, {
        chargeType: attendantType,
        description: attendantDesc,
        amount: parseFloat(attendantAmount),
        quantity: attendantQty,
      });
      setSuccessMsg('Attendant amenity charge posted to inpatient ledger.');
      await loadData();
      if (onUpdated) onUpdated();
    } catch (err: any) {
      setErrorMsg(err.response?.data?.error || err.message || 'Failed to post attendant charge');
    } finally {
      setActionLoading(false);
    }
  };

  const handleTpaEnhancement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!admission || !enhancementAmount) return;
    setActionLoading(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await ipdService.requestTpaEnhancement(admission.id, {
        requestedAmount: parseFloat(enhancementAmount),
        reason: enhancementReason,
        doctorJustification,
        autoApprove: autoApproveEnhancement,
      });
      setSuccessMsg(`TPA Enhancement Request logged: Approved Pre-Auth cover is now ₹${res.total_preauth_approved || 0}.`);
      await loadData();
      if (onUpdated) onUpdated();
    } catch (err: any) {
      setErrorMsg(err.response?.data?.error || err.message || 'Failed to request TPA enhancement');
    } finally {
      setActionLoading(false);
    }
  };

  const handleSyncGl = async () => {
    if (!admission) return;
    setActionLoading(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await ipdService.syncGl(admission.id);
      setSuccessMsg(`General Ledger sync complete: ₹${res.gross_accrued || 0} posted to Accounts event inbox.`);
    } catch (err: any) {
      setErrorMsg(err.response?.data?.error || err.message || 'Failed to sync with Accounts GL');
    } finally {
      setActionLoading(false);
    }
  };

  if (!isOpen || !admission) return null;

  const entries = summary?.entries || [];
  const filteredEntries = categoryFilter === 'ALL'
    ? entries
    : entries.filter((e) => e.item_type === categoryFilter);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="relative w-full max-w-6xl bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl flex flex-col max-h-[92vh] overflow-hidden text-slate-100">
        
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 bg-gradient-to-r from-slate-900 via-indigo-950/60 to-slate-900 border-b border-slate-700/70">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-500/20 border border-indigo-500/40 flex items-center justify-center text-indigo-400">
              <CreditCard className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xl font-bold tracking-tight text-white">Inpatient Running Ledger & Financial Hub</h2>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-500/10 text-indigo-300 border border-indigo-500/30">
                  {admission.admissionNumber}
                </span>
                {summary?.alert_level === 'DEPLETED_100' && (
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-500/20 text-rose-300 border border-rose-500/40 animate-pulse flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5" /> DEPOSIT DEPLETED
                  </span>
                )}
                {summary?.alert_level === 'WARNING_80' && (
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/40 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5" /> 80%+ SPEND ALERT
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Patient: <span className="text-slate-200 font-medium">{admission.patientName}</span> ({admission.uhid}) · Ward: <span className="text-slate-200 font-medium">{admission.wardName}</span> (Bed: {admission.bedNumber || 'Unassigned'}) · Consultant: <span className="text-slate-200 font-medium">{admission.doctor || 'Treating Consultant'}</span>
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleSyncGl}
              disabled={actionLoading}
              title="Sync Departmental Ledger to Accounts GL"
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium border border-slate-700 flex items-center gap-1.5 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${actionLoading ? 'animate-spin' : ''}`} /> Sync GL
            </button>
            <button
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* High-Cost Depleted Alert Banner */}
        {summary && summary.alert_level === 'DEPLETED_100' && (
          <div className="px-6 py-3 bg-rose-950/70 border-b border-rose-500/40 flex items-center justify-between text-rose-200 text-sm">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-rose-400 flex-shrink-0" />
              <div>
                <span className="font-bold text-white">Deposit & TPA Pre-Auth Fully Depleted: </span>
                Running exposure (₹{summary.bill_total.toLocaleString()}) exceeds total available cover by{' '}
                <span className="font-bold text-white underline">₹{summary.shortfall_amount.toLocaleString()}</span>. Immediate replenishment demand required.
              </div>
            </div>
            <span className="px-3 py-1 rounded bg-rose-600 text-white font-semibold text-xs tracking-wide">
              TOP-UP REC: ₹{summary.topup_recommended.toLocaleString()}
            </span>
          </div>
        )}
        {summary && summary.alert_level === 'WARNING_80' && (
          <div className="px-6 py-2.5 bg-amber-950/60 border-b border-amber-500/40 flex items-center justify-between text-amber-200 text-sm">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-amber-400 flex-shrink-0" />
              <div>
                <span className="font-semibold text-white">High-Cost Spend Alert: </span>
                Patient charges have utilized <span className="font-bold text-white">{summary.utilization_percent}%</span> of deposits & approved pre-auth cover. Recommended top-up buffer: ₹{summary.topup_recommended.toLocaleString()}.
              </div>
            </div>
            <span className="px-2.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-semibold text-xs border border-amber-500/30">
              Spend ≥ 80%
            </span>
          </div>
        )}

        {/* KPI Strip */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 px-6 py-3 bg-slate-900/90 border-b border-slate-800 text-xs">
          <div className="p-2.5 rounded-xl bg-slate-800/60 border border-slate-700/60">
            <span className="text-slate-400 block text-[11px] font-medium">Gross Running Charges</span>
            <span className="text-lg font-bold text-white mt-0.5 block">
              ₹{(summary?.bill_total || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            <span className="text-[10px] text-slate-400">Bed, meds, labs & equipment</span>
          </div>
          <div className="p-2.5 rounded-xl bg-emerald-950/30 border border-emerald-500/30">
            <span className="text-emerald-400 block text-[11px] font-medium">Advance Deposits Held</span>
            <span className="text-lg font-bold text-emerald-300 mt-0.5 block">
              ₹{(summary?.total_deposit_balance || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            <span className="text-[10px] text-emerald-500/80">Available cash balance</span>
          </div>
          <div className="p-2.5 rounded-xl bg-cyan-950/30 border border-cyan-500/30">
            <span className="text-cyan-400 block text-[11px] font-medium">TPA Cashless Cover</span>
            <span className="text-lg font-bold text-cyan-300 mt-0.5 block">
              ₹{(summary?.tpa_preauth_amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            <span className="text-[10px] text-cyan-500/80">{summary?.tpa_provider || 'General (No TPA)'}</span>
          </div>
          <div className={`p-2.5 rounded-xl border ${
            (summary?.net_balance || 0) > 0
              ? 'bg-amber-950/30 border-amber-500/40'
              : 'bg-slate-800/60 border-slate-700/60'
          }`}>
            <span className="text-slate-400 block text-[11px] font-medium">Net Amount Due / Excess</span>
            <span className={`text-lg font-bold mt-0.5 block ${
              (summary?.net_balance || 0) > 0 ? 'text-amber-300' : 'text-emerald-300'
            }`}>
              ₹{Math.abs(summary?.net_balance || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              {(summary?.net_balance || 0) < 0 ? ' (Credit)' : ''}
            </span>
            <span className="text-[10px] text-slate-400">
              Cover utilization: {summary?.utilization_percent || 0}%
            </span>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-1 px-6 bg-slate-900 border-b border-slate-800 overflow-x-auto text-sm">
          <button
            onClick={() => setActiveTab('OVERVIEW')}
            className={`px-4 py-3 font-medium border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap ${
              activeTab === 'OVERVIEW'
                ? 'border-indigo-500 text-indigo-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <TrendingUp className="w-4 h-4" /> Category Overview
          </button>
          <button
            onClick={() => setActiveTab('STREAM')}
            className={`px-4 py-3 font-medium border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap ${
              activeTab === 'STREAM'
                ? 'border-indigo-500 text-indigo-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <FileText className="w-4 h-4" /> Itemized Ledger ({entries.length})
          </button>
          <button
            onClick={() => setActiveTab('BED_EQUIPMENT')}
            className={`px-4 py-3 font-medium border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap ${
              activeTab === 'BED_EQUIPMENT'
                ? 'border-indigo-500 text-indigo-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Cpu className="w-4 h-4" /> 24-Hr Bed & Machinery Meter
          </button>
          <button
            onClick={() => setActiveTab('ATTENDANT')}
            className={`px-4 py-3 font-medium border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap ${
              activeTab === 'ATTENDANT'
                ? 'border-indigo-500 text-indigo-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Utensils className="w-4 h-4" /> Attendant Extra Cot & Meals
          </button>
          <button
            onClick={() => setActiveTab('TPA')}
            className={`px-4 py-3 font-medium border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap ${
              activeTab === 'TPA'
                ? 'border-indigo-500 text-indigo-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <ShieldCheck className="w-4 h-4" /> TPA & Cashless Pre-Auth
          </button>
          <button
            onClick={() => setActiveTab('PRINT_INTERIM')}
            className={`px-4 py-3 font-medium border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap ${
              activeTab === 'PRINT_INTERIM'
                ? 'border-indigo-500 text-indigo-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Printer className="w-4 h-4" /> Printable Interim Bill
          </button>
        </div>

        {/* Alerts & Messages */}
        {errorMsg && (
          <div className="mx-6 mt-3 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 flex-shrink-0" /> {errorMsg}
          </div>
        )}
        {successMsg && (
          <div className="mx-6 mt-3 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 flex-shrink-0" /> {successMsg}
          </div>
        )}

        {/* Tab Contents */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-16 text-slate-400">
              <RefreshCw className="w-8 h-8 animate-spin text-indigo-400 mb-3" />
              <p className="text-sm">Calculating running charges, bed accruals, and insurance cover...</p>
            </div>
          ) : (
            <>
              {/* TAB 1: OVERVIEW */}
              {activeTab === 'OVERVIEW' && (
                <div className="space-y-6">
                  {/* Category Progress & Cards */}
                  <div>
                    <h3 className="text-sm font-semibold text-slate-300 mb-3 flex items-center gap-2">
                      <TrendingUp className="w-4 h-4 text-indigo-400" /> Departmental Revenue Distribution
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                      {(summary?.category_split || []).map((cat, idx) => (
                        <div key={idx} className="p-3.5 rounded-xl bg-slate-800/50 border border-slate-700/60 flex items-center justify-between">
                          <div>
                            <span className="text-xs text-slate-400 font-medium block">{cat.label}</span>
                            <span className="text-base font-bold text-white mt-0.5 block">
                              ₹{cat.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                            </span>
                          </div>
                          <span className="text-xs font-semibold px-2 py-1 rounded bg-slate-700/60 text-slate-300">
                            {summary?.bill_total ? Math.round((cat.amount / summary.bill_total) * 100) : 0}%
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Stay Duration & Accrual Metrics */}
                  <div className="p-4 rounded-xl bg-slate-800/40 border border-slate-700/60 flex flex-col md:flex-row items-center justify-between gap-4 text-xs">
                    <div>
                      <span className="text-slate-400 font-medium block">Stay Clock & Bed Assignment</span>
                      <p className="text-slate-200 mt-1">
                        Admitted on <span className="font-semibold text-white">{new Date(admission.admissionDate).toLocaleString()}</span> ({interimDoc?.stay_details?.elapsed_hours || 0} elapsed hours, {summary?.days_admitted || 1} calendar day(s)).
                      </p>
                      <p className="text-slate-400 mt-0.5">
                        24-Hour Cycle Model: Charges accrue strictly in 24-hr elapsed windows from assignment timestamp.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={handleAccrueBedCycles}
                        disabled={actionLoading}
                        className="px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs flex items-center gap-1.5 transition-colors"
                      >
                        <Clock className="w-3.5 h-3.5" /> Accrue 24-Hr Cycle Now
                      </button>
                      <button
                        onClick={handleAccrueEquipment}
                        disabled={actionLoading}
                        className="px-3.5 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-white font-medium text-xs flex items-center gap-1.5 transition-colors"
                      >
                        <Cpu className="w-3.5 h-3.5" /> Meter Machinery
                      </button>
                    </div>
                  </div>

                  {/* Fast Action Forms Grid */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {/* Add Manual IPD Charge */}
                    <form onSubmit={handleAddManualCharge} className="p-4 rounded-xl bg-slate-800/30 border border-slate-700/60 space-y-3">
                      <h4 className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                        <PlusCircle className="w-3.5 h-3.5 text-indigo-400" /> Post Department / Procedure Line
                      </h4>
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div>
                          <label className="text-slate-400 block mb-1">Item Category</label>
                          <select
                            value={chargeItemType}
                            onChange={(e) => setChargeItemType(e.target.value)}
                            className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-200"
                          >
                            <option value="OT_PROCEDURE">OT & Procedure</option>
                            <option value="LAB_TEST">Diagnostic Lab / Scan</option>
                            <option value="PHARMACY_ISSUE">Ward Pharmacy Dispense</option>
                            <option value="CONSULTATION_VISIT">Specialist Round Visit</option>
                            <option value="EQUIPMENT_RENTAL">Biomedical Machine Rental</option>
                            <option value="ATTENDANT_SERVICE">Attendant Amenity</option>
                          </select>
                        </div>
                        <div>
                          <label className="text-slate-400 block mb-1">Amount (₹)</label>
                          <input
                            type="number"
                            step="0.01"
                            value={chargeAmount}
                            onChange={(e) => setChargeAmount(e.target.value)}
                            placeholder="e.g. 2500"
                            required
                            className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-200"
                          />
                        </div>
                      </div>
                      <div className="text-xs">
                        <label className="text-slate-400 block mb-1">Description</label>
                        <input
                          type="text"
                          value={chargeDescription}
                          onChange={(e) => setChargeDescription(e.target.value)}
                          placeholder="e.g. Minor wound dressing / cannula tray"
                          className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-200"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={actionLoading}
                        className="w-full py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs transition-colors"
                      >
                        {actionLoading ? 'Posting...' : 'Post Charge to Running Bill'}
                      </button>
                    </form>

                    {/* Quick Attendant Add */}
                    <form onSubmit={handlePostAttendantCharge} className="p-4 rounded-xl bg-slate-800/30 border border-slate-700/60 space-y-3">
                      <h4 className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                        <Utensils className="w-3.5 h-3.5 text-amber-400" /> Post Attendant Bed & Diet Charges
                      </h4>
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div>
                          <label className="text-slate-400 block mb-1">Amenity Type</label>
                          <select
                            value={attendantType}
                            onChange={(e) => {
                              const t = e.target.value as any;
                              setAttendantType(t);
                              if (t === 'EXTRA_BED') {
                                setAttendantDesc('Attendant Extra Folding Cot');
                                setAttendantAmount('500');
                              } else if (t === 'MEAL_DIET') {
                                setAttendantDesc('Attendant Meal Tray (Lunch/Dinner)');
                                setAttendantAmount('250');
                              } else {
                                setAttendantDesc('Extra Visitor Gate Pass');
                                setAttendantAmount('100');
                              }
                            }}
                            className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-200"
                          >
                            <option value="EXTRA_BED">Extra Cot / Bed (₹500)</option>
                            <option value="MEAL_DIET">Attendant Meal Tray (₹250)</option>
                            <option value="VISITOR_PASS">Extra Visitor Pass (₹100)</option>
                          </select>
                        </div>
                        <div>
                          <label className="text-slate-400 block mb-1">Amount (₹)</label>
                          <input
                            type="number"
                            value={attendantAmount}
                            onChange={(e) => setAttendantAmount(e.target.value)}
                            required
                            className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-200"
                          />
                        </div>
                      </div>
                      <div className="text-xs">
                        <label className="text-slate-400 block mb-1">Details</label>
                        <input
                          type="text"
                          value={attendantDesc}
                          onChange={(e) => setAttendantDesc(e.target.value)}
                          className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-200"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={actionLoading}
                        className="w-full py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-medium text-xs transition-colors"
                      >
                        {actionLoading ? 'Posting...' : 'Post Attendant Amenity'}
                      </button>
                    </form>
                  </div>
                </div>
              )}

              {/* TAB 2: ITEM STREAM */}
              {activeTab === 'STREAM' && (
                <div className="space-y-4">
                  {/* Category Filter Pills */}
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-2 text-xs">
                    {['ALL', 'BED_TARIFF', 'NURSING_CARE', 'RESIDENT_ROUNDS', 'EQUIPMENT_RENTAL', 'PHARMACY_ISSUE', 'LAB_TEST', 'ATTENDANT_SERVICE', 'OT_PROCEDURE'].map((cat) => (
                      <button
                        key={cat}
                        onClick={() => setCategoryFilter(cat)}
                        className={`px-3 py-1.5 rounded-lg border font-medium transition-colors ${
                          categoryFilter === cat
                            ? 'bg-indigo-600 border-indigo-500 text-white'
                            : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:bg-slate-700'
                        }`}
                      >
                        {cat.replace('_', ' ')}
                      </button>
                    ))}
                  </div>

                  {/* Table */}
                  <div className="overflow-x-auto rounded-xl border border-slate-700/70">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-800/80 text-slate-400 border-b border-slate-700 font-semibold uppercase tracking-wider">
                        <tr>
                          <th className="py-2.5 px-3">Date</th>
                          <th className="py-2.5 px-3">Category</th>
                          <th className="py-2.5 px-3">Description</th>
                          <th className="py-2.5 px-3 text-center">Cycle / Ref</th>
                          <th className="py-2.5 px-3 text-right">Qty</th>
                          <th className="py-2.5 px-3 text-right">Unit Price</th>
                          <th className="py-2.5 px-3 text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800 text-slate-200">
                        {filteredEntries.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="py-8 text-center text-slate-500">
                              No ledger items match the selected category filter.
                            </td>
                          </tr>
                        ) : (
                          filteredEntries.map((e) => (
                            <tr key={e.id} className="hover:bg-slate-800/40 transition-colors">
                              <td className="py-2.5 px-3 whitespace-nowrap text-slate-400">{e.date}</td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-slate-700/60 text-slate-300">
                                  {e.item_type_display || e.item_type}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 font-medium text-white">{e.description}</td>
                              <td className="py-2.5 px-3 text-center text-slate-400 text-[11px]">
                                {e.cycle_number ? `Cycle ${e.cycle_number}` : (e.reference_id || '—')}
                              </td>
                              <td className="py-2.5 px-3 text-right text-slate-300">{e.quantity}</td>
                              <td className="py-2.5 px-3 text-right text-slate-400">₹{parseFloat(String(e.unit_price)).toFixed(2)}</td>
                              <td className="py-2.5 px-3 text-right font-bold text-white">₹{parseFloat(String(e.amount)).toFixed(2)}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* TAB 3: BED ACCRUAL & MACHINERY METER */}
              {activeTab === 'BED_EQUIPMENT' && (
                <div className="space-y-6">
                  {/* 24-Hr Cycle Accrual Detail */}
                  <div className="p-4 rounded-xl bg-slate-800/40 border border-slate-700/60 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Bed className="w-5 h-5 text-indigo-400" />
                        <h4 className="text-sm font-bold text-white">24-Hour Bed Charge Accrual Schedule</h4>
                      </div>
                      <button
                        onClick={handleAccrueBedCycles}
                        disabled={actionLoading}
                        className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs flex items-center gap-1.5 transition-colors"
                      >
                        <Clock className="w-3.5 h-3.5" /> Execute 24h Accrual
                      </button>
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                      <div className="p-3 rounded-lg bg-slate-900/60 border border-slate-800">
                        <span className="text-slate-400 block text-[11px]">Assignment Time</span>
                        <span className="font-semibold text-slate-200 mt-0.5 block">
                          {new Date(admission.admissionDate).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                        <span className="text-[10px] text-slate-500">{new Date(admission.admissionDate).toLocaleDateString()}</span>
                      </div>
                      <div className="p-3 rounded-lg bg-slate-900/60 border border-slate-800">
                        <span className="text-slate-400 block text-[11px]">Elapsed Hours</span>
                        <span className="font-semibold text-white mt-0.5 block text-base">
                          {interimDoc?.cycle_metrics?.elapsed_hours || 0} hrs
                        </span>
                        <span className="text-[10px] text-indigo-400 font-medium">Continuous stay</span>
                      </div>
                      <div className="p-3 rounded-lg bg-slate-900/60 border border-slate-800">
                        <span className="text-slate-400 block text-[11px]">Cycles Accrued</span>
                        <span className="font-semibold text-white mt-0.5 block text-base">
                          {interimDoc?.cycle_metrics?.completed_cycles || 0} cycle(s)
                        </span>
                        <span className="text-[10px] text-slate-500">24-hour blocks billed</span>
                      </div>
                      <div className="p-3 rounded-lg bg-slate-900/60 border border-slate-800">
                        <span className="text-slate-400 block text-[11px]">Next Cycle Due At</span>
                        <span className="font-semibold text-amber-300 mt-0.5 block">
                          {interimDoc?.cycle_metrics?.next_cycle_due_at ? new Date(interimDoc.cycle_metrics.next_cycle_due_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Discharged'}
                        </span>
                        <span className="text-[10px] text-slate-500">
                          {interimDoc?.cycle_metrics?.next_cycle_due_at ? new Date(interimDoc.cycle_metrics.next_cycle_due_at).toLocaleDateString() : 'Stay ended'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Bedside Biomedical Machinery Meter */}
                  <div className="p-4 rounded-xl bg-slate-800/40 border border-slate-700/60 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Cpu className="w-5 h-5 text-cyan-400" />
                        <h4 className="text-sm font-bold text-white">Bedside Biomedical Machinery & Device Meter</h4>
                      </div>
                      <button
                        onClick={handleAccrueEquipment}
                        disabled={actionLoading}
                        className="px-3.5 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-medium text-xs flex items-center gap-1.5 transition-colors"
                      >
                        <RefreshCw className="w-3.5 h-3.5" /> Accrue Device Meter
                      </button>
                    </div>

                    <div className="overflow-x-auto rounded-lg border border-slate-700/60">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-800/80 text-slate-400 uppercase font-semibold">
                          <tr>
                            <th className="py-2 px-3">Device Name</th>
                            <th className="py-2 px-3">Asset Code</th>
                            <th className="py-2 px-3">Type</th>
                            <th className="py-2 px-3">Status</th>
                            <th className="py-2 px-3 text-right">Tariff Rate</th>
                            <th className="py-2 px-3 text-right">Accrued Charges</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800 text-slate-200">
                          {(interimDoc?.devices || []).length === 0 ? (
                            <tr>
                              <td colSpan={6} className="py-6 text-center text-slate-500">
                                No specialized biomedical machinery currently linked to this patient's bed.
                              </td>
                            </tr>
                          ) : (
                            interimDoc!.devices.map((d: any) => (
                              <tr key={d.id} className="hover:bg-slate-800/40">
                                <td className="py-2.5 px-3 font-medium text-white">{d.name}</td>
                                <td className="py-2.5 px-3 font-mono text-slate-400">{d.asset_code || 'UNTAGGED'}</td>
                                <td className="py-2.5 px-3 text-slate-300">{d.type}</td>
                                <td className="py-2.5 px-3">
                                  <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                                    d.status === 'ACTIVE'
                                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                      : 'bg-slate-700 text-slate-300'
                                  }`}>
                                    {d.status}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3 text-right text-slate-300">
                                  {d.hourly_tariff > 0 ? `₹${d.hourly_tariff}/hr` : `₹${d.daily_tariff}/day`}
                                </td>
                                <td className="py-2.5 px-3 text-right font-bold text-white">
                                  ₹{d.total_accrued.toFixed(2)}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 4: ATTENDANT EXTRA COT & MEALS */}
              {activeTab === 'ATTENDANT' && (
                <div className="space-y-6">
                  <form onSubmit={handlePostAttendantCharge} className="p-4 rounded-xl bg-slate-800/40 border border-slate-700/60 space-y-4">
                    <div className="flex items-center gap-2">
                      <Utensils className="w-5 h-5 text-amber-400" />
                      <h4 className="text-sm font-bold text-white">Post Attendant Cots, Extra Mattresses & Canteen Meals</h4>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                      <div>
                        <label className="text-slate-400 block mb-1">Service Amenity</label>
                        <select
                          value={attendantType}
                          onChange={(e) => {
                            const val = e.target.value as any;
                            setAttendantType(val);
                            if (val === 'EXTRA_BED') {
                              setAttendantDesc('Attendant Extra Folding Cot');
                              setAttendantAmount('500');
                            } else if (val === 'MEAL_DIET') {
                              setAttendantDesc('Attendant Meal Tray (Lunch/Dinner)');
                              setAttendantAmount('250');
                            } else {
                              setAttendantDesc('Extra Visitor Pass');
                              setAttendantAmount('100');
                            }
                          }}
                          className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-slate-200"
                        >
                          <option value="EXTRA_BED">Extra Cot / Bed (₹500.00)</option>
                          <option value="MEAL_DIET">Attendant Meal Tray (₹250.00)</option>
                          <option value="VISITOR_PASS">Extra Visitor Pass (₹100.00)</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-slate-400 block mb-1">Quantity</label>
                        <input
                          type="number"
                          min="1"
                          value={attendantQty}
                          onChange={(e) => {
                            const q = parseInt(e.target.value) || 1;
                            setAttendantQty(q);
                            const unit = attendantType === 'EXTRA_BED' ? 500 : (attendantType === 'MEAL_DIET' ? 250 : 100);
                            setAttendantAmount(String(q * unit));
                          }}
                          className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-slate-200"
                        />
                      </div>
                      <div>
                        <label className="text-slate-400 block mb-1">Total Charge Amount (₹)</label>
                        <input
                          type="number"
                          step="0.01"
                          value={attendantAmount}
                          onChange={(e) => setAttendantAmount(e.target.value)}
                          required
                          className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-slate-200 font-semibold text-white"
                        />
                      </div>
                    </div>
                    <div className="text-xs">
                      <label className="text-slate-400 block mb-1">Description / Ward Reference</label>
                      <input
                        type="text"
                        value={attendantDesc}
                        onChange={(e) => setAttendantDesc(e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-slate-200"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={actionLoading}
                      className="px-5 py-2.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold text-xs transition-colors flex items-center gap-1.5"
                    >
                      <PlusCircle className="w-4 h-4" /> Post Attendant Charge
                    </button>
                  </form>

                  {/* List of Attendant Charges already accrued */}
                  <div className="p-4 rounded-xl bg-slate-800/30 border border-slate-700/60">
                    <h5 className="text-xs font-semibold text-slate-300 uppercase tracking-wider mb-3">
                      Attendant Charges Posted on this Admission
                    </h5>
                    <div className="overflow-x-auto rounded-lg border border-slate-700/60">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-800/80 text-slate-400 uppercase">
                          <tr>
                            <th className="py-2 px-3">Date</th>
                            <th className="py-2 px-3">Description</th>
                            <th className="py-2 px-3 text-right">Qty</th>
                            <th className="py-2 px-3 text-right">Amount</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800 text-slate-200">
                          {entries.filter(e => e.item_type === 'ATTENDANT_SERVICE').length === 0 ? (
                            <tr>
                              <td colSpan={4} className="py-6 text-center text-slate-500">
                                No attendant services billed to date.
                              </td>
                            </tr>
                          ) : (
                            entries.filter(e => e.item_type === 'ATTENDANT_SERVICE').map(e => (
                              <tr key={e.id}>
                                <td className="py-2 px-3 text-slate-400">{e.date}</td>
                                <td className="py-2 px-3 font-medium text-white">{e.description}</td>
                                <td className="py-2 px-3 text-right text-slate-300">{e.quantity}</td>
                                <td className="py-2 px-3 text-right font-bold text-white">₹{parseFloat(String(e.amount)).toFixed(2)}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 5: TPA & CASHLESS PRE-AUTH */}
              {activeTab === 'TPA' && (
                <div className="space-y-6">
                  {/* Current TPA Claim Overview */}
                  <div className="p-4 rounded-xl bg-slate-800/40 border border-slate-700/60 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <ShieldCheck className="w-5 h-5 text-indigo-400" />
                        <h4 className="text-sm font-bold text-white">TPA Cashless Pre-Authorization Record</h4>
                      </div>
                      <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                        tpaData.claim?.pre_auth_status === 'APPROVED'
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                          : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                      }`}>
                        {tpaData.claim?.pre_auth_status || 'NO CASHLESS CLAIM'}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                      <div className="p-3 rounded-lg bg-slate-900/60 border border-slate-800">
                        <span className="text-slate-400 block text-[11px]">Insurance / TPA Payer</span>
                        <span className="font-semibold text-white mt-0.5 block truncate">
                          {tpaData.claim?.corporate_name || 'Direct Private Pay'}
                        </span>
                        <span className="text-[10px] text-slate-500">Policy: {tpaData.claim?.policy_number || 'N/A'}</span>
                      </div>
                      <div className="p-3 rounded-lg bg-slate-900/60 border border-slate-800">
                        <span className="text-slate-400 block text-[11px]">Approved Pre-Auth</span>
                        <span className="font-semibold text-emerald-300 mt-0.5 block text-base">
                          ₹{(tpaData.claim?.total_preauth_approved || 0).toLocaleString()}
                        </span>
                        <span className="text-[10px] text-slate-500">
                          Base: ₹{(tpaData.claim?.base_preauth_amount || 0).toLocaleString()} + Enh: ₹{(tpaData.claim?.enhancement_amount || 0).toLocaleString()}
                        </span>
                      </div>
                      <div className="p-3 rounded-lg bg-slate-900/60 border border-slate-800">
                        <span className="text-slate-400 block text-[11px]">Patient Co-Pay ({tpaData.claim?.copay_percent || 0}%)</span>
                        <span className="font-semibold text-amber-300 mt-0.5 block text-base">
                          ₹{(tpaData.claim?.patient_copay_responsibility || 0).toLocaleString()}
                        </span>
                        <span className="text-[10px] text-slate-500">Patient responsibility</span>
                      </div>
                      <div className="p-3 rounded-lg bg-slate-900/60 border border-slate-800">
                        <span className="text-slate-400 block text-[11px]">Insurer Payable Estimate</span>
                        <span className="font-semibold text-cyan-300 mt-0.5 block text-base">
                          ₹{(tpaData.claim?.insurer_payable_estimate || 0).toLocaleString()}
                        </span>
                        <span className="text-[10px] text-slate-500">Receivable from TPA</span>
                      </div>
                    </div>
                  </div>

                  {/* Mid-Stay Pre-Auth Enhancement Form */}
                  <form onSubmit={handleTpaEnhancement} className="p-4 rounded-xl bg-slate-800/30 border border-slate-700/60 space-y-4">
                    <div className="flex items-center gap-2">
                      <TrendingUp className="w-4 h-4 text-indigo-400" />
                      <h5 className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                        Submit Mid-Stay Pre-Auth Enhancement Request
                      </h5>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                      <div>
                        <label className="text-slate-400 block mb-1">Requested Enhancement Amount (₹)</label>
                        <input
                          type="number"
                          step="1000"
                          value={enhancementAmount}
                          onChange={(e) => setEnhancementAmount(e.target.value)}
                          required
                          placeholder="e.g. 25000"
                          className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-slate-200 font-semibold text-white"
                        />
                      </div>
                      <div>
                        <label className="text-slate-400 block mb-1">Clinical Necessity Reason</label>
                        <select
                          value={enhancementReason}
                          onChange={(e) => setEnhancementReason(e.target.value)}
                          className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-slate-200"
                        >
                          <option value="ICU Escalation / Invasive Ventilation">ICU Escalation / Invasive Ventilation</option>
                          <option value="Additional Surgical Exploration / Revision">Additional Surgical Exploration / Revision</option>
                          <option value="High-Alert Antimicrobial / Chemotherapy Therapy">High-Alert Antimicrobial / Chemotherapy Therapy</option>
                          <option value="Extended Length of Stay (Clinical Deterioration)">Extended Length of Stay (Clinical Deterioration)</option>
                          <option value="Blood Bank Multiple Components Transfusion">Blood Bank Multiple Components Transfusion</option>
                        </select>
                      </div>
                    </div>
                    <div className="text-xs">
                      <label className="text-slate-400 block mb-1">Attending Consultant Justification</label>
                      <textarea
                        rows={2}
                        value={doctorJustification}
                        onChange={(e) => setDoctorJustification(e.target.value)}
                        placeholder="Document specific clinical rationale for insurer review (e.g., patient developed acute ARDS requiring Hamilton ventilator and meropenem)..."
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2.5 text-slate-200"
                      />
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <label className="flex items-center gap-2 cursor-pointer text-slate-300">
                        <input
                          type="checkbox"
                          checked={autoApproveEnhancement}
                          onChange={(e) => setAutoApproveEnhancement(e.target.checked)}
                          className="w-4 h-4 rounded text-indigo-600 bg-slate-900 border-slate-700"
                        />
                        Immediate pre-auth enhancement approval (TPA approval letter on file)
                      </label>
                      <button
                        type="submit"
                        disabled={actionLoading}
                        className="px-5 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold transition-colors flex items-center gap-1.5"
                      >
                        <ShieldCheck className="w-4 h-4" /> Submit Enhancement
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {/* TAB 6: PRINTABLE INTERIM BILL */}
              {activeTab === 'PRINT_INTERIM' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-end">
                    <button
                      onClick={() => window.print()}
                      className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-2 shadow-lg shadow-indigo-600/30 transition-all"
                    >
                      <Printer className="w-4 h-4" /> Print Interim Statement
                    </button>
                  </div>

                  {/* Printable Hospital Letterhead Statement */}
                  <div className="bg-white text-slate-900 p-8 rounded-xl shadow-2xl border border-slate-200 space-y-6 print:shadow-none print:border-none print:p-0">
                    
                    {/* Hospital Letterhead */}
                    <div className="flex items-center justify-between border-b-2 border-slate-900 pb-4">
                      <div>
                        <div className="flex items-center gap-2">
                          <Building2 className="w-7 h-7 text-indigo-700" />
                          <h1 className="text-xl font-extrabold tracking-tight text-slate-950">
                            {brandName('North Hospital & Research Centre').toUpperCase()}
                          </h1>
                        </div>
                        <p className="text-xs text-slate-600 font-medium mt-0.5">
                          Inpatient Department
                        </p>
                      </div>
                      <div className="text-right">
                        <span className="px-3 py-1 rounded bg-slate-100 border border-slate-300 text-slate-800 text-xs font-bold uppercase tracking-wider block">
                          INTERIM STATEMENT
                        </span>
                        <span className="text-[11px] text-slate-500 mt-1 block">
                          Date: {new Date().toLocaleString()}
                        </span>
                      </div>
                    </div>

                    {/* Patient & Admission Demographics */}
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4 p-4 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                      <div>
                        <span className="text-slate-500 block">Patient Name</span>
                        <span className="font-bold text-slate-900 text-sm mt-0.5 block">{interimDoc?.patient?.name}</span>
                        <span className="text-slate-600">UHID: {interimDoc?.patient?.uhid}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Admission Number</span>
                        <span className="font-bold text-slate-900 text-sm mt-0.5 block">{interimDoc?.admission_number}</span>
                        <span className="text-slate-600">Admitted: {interimDoc?.stay_details?.admission_date ? new Date(interimDoc.stay_details.admission_date).toLocaleDateString() : ''}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Ward & Bed</span>
                        <span className="font-bold text-slate-900 text-sm mt-0.5 block">{interimDoc?.stay_details?.ward}</span>
                        <span className="text-slate-600">Bed: {interimDoc?.stay_details?.bed}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Treating Consultant</span>
                        <span className="font-bold text-slate-900 text-sm mt-0.5 block">{interimDoc?.stay_details?.consultant}</span>
                        <span className="text-slate-600">{interimDoc?.stay_details?.primary_specialty}</span>
                      </div>
                    </div>

                    {/* Itemized Categories Summary Table */}
                    <div>
                      <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider mb-2">
                        Summary of Charges by Department
                      </h4>
                      <table className="w-full text-left text-xs border border-slate-200">
                        <thead className="bg-slate-100 text-slate-700 font-semibold border-b border-slate-200">
                          <tr>
                            <th className="py-2 px-3">Service Category</th>
                            <th className="py-2 px-3 text-right">Amount (₹)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 text-slate-800">
                          {(interimDoc?.category_split || []).map((cat, idx) => (
                            <tr key={idx}>
                              <td className="py-2 px-3 font-medium">{cat.label}</td>
                              <td className="py-2 px-3 text-right font-semibold">₹{cat.amount.toFixed(2)}</td>
                            </tr>
                          ))}
                          <tr className="bg-slate-100 font-bold text-slate-950 text-sm">
                            <td className="py-2.5 px-3">GROSS RUNNING TOTAL</td>
                            <td className="py-2.5 px-3 text-right">
                              ₹{(interimDoc?.summary?.gross_ledger_total || 0).toFixed(2)}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>

                    {/* Financial Settlements / Deposits / TPA Deductions */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                      {/* Deposits Held */}
                      <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50 space-y-2">
                        <h5 className="font-bold text-slate-900 uppercase tracking-wider text-[11px]">
                          Advance Deposits Received
                        </h5>
                        {(interimDoc?.deposits || []).length === 0 ? (
                          <p className="text-slate-500 text-[11px]">No advance cash deposits on record.</p>
                        ) : (
                          <ul className="space-y-1">
                            {interimDoc!.deposits.map((d: any, idx: number) => (
                              <li key={idx} className="flex justify-between text-slate-700">
                                <span>{d.receipt_number} ({d.payment_mode})</span>
                                <span className="font-semibold text-emerald-700">₹{d.total_amount.toFixed(2)}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                        <div className="pt-2 border-t border-slate-200 flex justify-between font-bold text-slate-900">
                          <span>Total Deposits Held:</span>
                          <span className="text-emerald-700">₹{(interimDoc?.summary?.total_deposits_held || 0).toFixed(2)}</span>
                        </div>
                      </div>

                      {/* TPA Cover */}
                      <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50 space-y-2">
                        <h5 className="font-bold text-slate-900 uppercase tracking-wider text-[11px]">
                          Insurance / TPA Coverage
                        </h5>
                        <div className="space-y-1 text-slate-700">
                          <div className="flex justify-between">
                            <span>Insurer:</span>
                            <span className="font-medium">{tpaData.claim?.corporate_name || 'Direct Private Pay'}</span>
                          </div>
                          <div className="flex justify-between">
                            <span>Pre-Auth Status:</span>
                            <span className="font-semibold text-indigo-700">{tpaData.claim?.pre_auth_status || 'N/A'}</span>
                          </div>
                          <div className="flex justify-between">
                            <span>Pre-Auth Approved Cover:</span>
                            <span className="font-semibold text-indigo-700">₹{(interimDoc?.summary?.tpa_approved_cover || 0).toFixed(2)}</span>
                          </div>
                        </div>
                        <div className="pt-2 border-t border-slate-200 flex justify-between font-bold text-slate-900">
                          <span>Net Balance Payable:</span>
                          <span className="text-rose-700 text-sm font-extrabold">
                            ₹{(interimDoc?.summary?.net_balance_due || 0).toFixed(2)}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Disclaimer & Signatures */}
                    <div className="pt-4 border-t border-slate-200 text-[11px] text-slate-500 space-y-4">
                      <p className="italic">
                        {interimDoc?.disclaimer}
                      </p>
                      <div className="grid grid-cols-2 pt-8 text-center text-xs text-slate-700">
                        <div>
                          <div className="w-48 border-b border-slate-400 mx-auto mb-1"></div>
                          <span>Attendant / Patient Sign-Off</span>
                        </div>
                        <div>
                          <div className="w-48 border-b border-slate-400 mx-auto mb-1"></div>
                          <span>Authorized Cashier / IPD Desk</span>
                        </div>
                      </div>
                    </div>

                  </div>
                </div>
              )}
            </>
          )}
        </div>

      </div>
    </div>
  );
};
