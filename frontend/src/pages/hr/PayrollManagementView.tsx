import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle, ArrowRight, Award, Banknote, BookOpen, Calendar, CheckCircle2, ChevronRight,
  Clock, DollarSign, Download, Eye, FileCheck, FileSpreadsheet, FileText, Layers, Lock,
  Plus, RefreshCw, Send, ShieldAlert, ShieldCheck, TrendingUp, Users, Wallet, X
} from 'lucide-react';
import {
  PANEL, HmsBadge, HmsButton, HmsCountChips, HmsDetailBody, HmsDetailFooter, HmsDetailHeader, HmsEmpty, HmsField,
  HmsMasterDetail, HmsModal, HmsNotice, HmsRow, HmsSection, HmsStatStrip, INPUT, TEXTAREA, resolveActiveKey
} from '../../components/hms';
import type { HmsListRow, HmsTone } from '../../components/hms';
import { useAuth } from '../../context/AuthContext';
import { useUiPrefs } from '../../styles/useUiPrefs';
import { T } from '../../styles/tokens';
import { HR_PAYROLL_STATUSES, hrPayrollActions, hrPayrollPill, hrPayrollStage, hrToday } from './hrRules';

type StructureForm = {
  workerId: string; effectiveFrom: string; basicPay: string; hra: string; specialAllowance: string; conveyanceAllowance: string;
  medicalAllowance: string; consultantFeeSharePct: string; pfApplicable: boolean | null; esiApplicable: boolean | null;
  ptApplicable: boolean | null; tdsMonthlyAmount: string;
};
const yesNo = (v: boolean | null) => (v === null ? '' : v ? 'yes' : 'no');
const fromYesNo = (v: string): boolean | null => (v === 'yes' ? true : v === 'no' ? false : null);
import { HrTag } from './hrUi';
import {
  hrService, PAYROLL_RUN_STATUS_META, serverMessage
} from '../../services/hrService';
import type {
  PayrollOverview, PayrollPeriod, PayrollRun, PayrollRunStatus, Worker,
  WorkerPayslip, WorkerSalaryListItem, WorkerSalaryStructure
} from '../../services/hrService';

type Notify = (m: string, tone?: 'success' | 'error') => void;
const ERR: React.CSSProperties = { color: '#dc2626', fontSize: '13px' };
const COL: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: '14px' };
const GRID2: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px' };
const GRID3: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '12px' };
/** New look: "5 Dec 2026". */
const fmtDay = (s: string) => new Date(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const fmtINR = (val: string | number) => `₹${Number(val || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const PayrollManagementView: React.FC<{
  notify: Notify;
  /** new look: ?f=REVIEWED (from "Payroll approvals" / Today's HR work) opens the runs waiting for approval */
  filter?: string;
  /** new look: the person's HR capabilities (Run payroll: hr.run_payroll; approve: hr.approve_payroll; salaries: hr.manage_compensation) */
  caps?: string[];
  /** new look: the header's main button is Run payroll (?f=run opens the run dialog), so no second Run payroll button here */
  runInHeader?: boolean;
  /** new look: called when the run dialog opened by ?f=run closes (the workspace drops ?f=run so the header button works again) */
  onRunDone?: () => void;
}> = ({ notify, filter, caps, runInHeader, onRunDone }) => {
  const v2 = useUiPrefs().theme === 'v2';
  const { user } = useAuth();
  // new look: run stage chip, search, salary chip and the row open in the side panel
  const [runPill, setRunPill] = useState(hrPayrollPill(filter));
  const [runSearch, setRunSearch] = useState('');
  const [structPill, setStructPill] = useState('all');
  const [picked, setPicked] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'runs' | 'structures'>('runs');
  const [overview, setOverview] = useState<PayrollOverview | null>(null);
  const [runs, setRuns] = useState<PayrollRun[]>([]);
  const [structures, setStructures] = useState<WorkerSalaryListItem[]>([]);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [selectedRun, setSelectedRun] = useState<PayrollRun | null>(null);
  const [selectedPayslip, setSelectedPayslip] = useState<WorkerPayslip | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [searchWorker, setSearchWorker] = useState('');

  // Modals
  const [showStructureModal, setShowStructureModal] = useState(false);
  const [showGenerateModal, setShowGenerateModal] = useState(v2 && filter === 'run');
  const closeGenerate = () => { setShowGenerateModal(false); if (v2 && filter === 'run') onRunDone?.(); };
  const [showReviewModal, setShowReviewModal] = useState<PayrollRun | null>(null);
  const [showApproveModal, setShowApproveModal] = useState<PayrollRun | null>(null);

  // Form states
  // A new salary starts blank: amounts and each statutory choice are HR's decision, never assumed (gap §30.10 H4)
  const blankStructure = (workerId: string): StructureForm => ({
    workerId, effectiveFrom: hrToday(), basicPay: '', hra: '', specialAllowance: '', conveyanceAllowance: '', medicalAllowance: '',
    consultantFeeSharePct: '', pfApplicable: null, esiApplicable: null, ptApplicable: null, tdsMonthlyAmount: '',
  });
  const [structureForm, setStructureForm] = useState<StructureForm>(() => blankStructure(''));

  const [genForm, setGenForm] = useState({
    year: new Date().getFullYear(),
    month: new Date().getMonth() + 1,
    workingDays: 30,
  });

  const [reviewNotes, setReviewNotes] = useState('');
  const [approvalNotes, setApprovalNotes] = useState('');

  // Live computed gross & CTC in structure form
  const computedGross = (
    Number(structureForm.basicPay || 0) +
    Number(structureForm.hra || 0) +
    Number(structureForm.specialAllowance || 0) +
    Number(structureForm.conveyanceAllowance || 0) +
    Number(structureForm.medicalAllowance || 0)
  );
  const computedEmployerPF = structureForm.pfApplicable ? Number(structureForm.basicPay || 0) * 0.12 : 0;
  const computedEmployerESI = structureForm.esiApplicable ? computedGross * 0.0325 : 0;
  const computedCTC = (computedGross + computedEmployerPF + computedEmployerESI) * 12;

  // the worker list is for people who set up salaries (H-m2): Finance Controller / CFO only approve runs
  const canSeeWorkers = !caps || caps.includes('hr.view_general');
  const loadData = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      const [ovData, runsData, structsData, workersData] = await Promise.all([
        hrService.payrollOverview().catch(() => null),
        hrService.payrollRuns().catch(() => []),
        hrService.salaryStructures().catch(() => []),
        canSeeWorkers ? hrService.workers({ status: 'ACTIVE' }).catch(() => []) : Promise.resolve([]),
      ]);
      setOverview(ovData);
      setRuns(runsData);
      setStructures(structsData);
      setWorkers(workersData);
    } catch (err: unknown) {
      setError(serverMessage(err, 'Failed to load payroll data.'));
    } finally {
      setBusy(false);
    }
  }, [canSeeWorkers]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleEditStructure = (workerId: string, current?: WorkerSalaryStructure | null) => {
    if (current) {
      setStructureForm({
        workerId: current.workerId,
        effectiveFrom: current.effectiveFrom || hrToday(),
        basicPay: current.basicPay,
        hra: current.hra,
        specialAllowance: current.specialAllowance,
        conveyanceAllowance: current.conveyanceAllowance,
        medicalAllowance: current.medicalAllowance,
        consultantFeeSharePct: current.consultantFeeSharePct,
        pfApplicable: current.pfApplicable,
        esiApplicable: current.esiApplicable,
        ptApplicable: current.ptApplicable,
        tdsMonthlyAmount: current.tdsMonthlyAmount,
      });
    } else {
      setStructureForm(blankStructure(workerId));
    }
    setShowStructureModal(true);
  };

  const handleSaveStructure = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!structureForm.workerId) {
      notify('Select a worker.', 'error');
      return;
    }
    if (!(Number(structureForm.basicPay) > 0)) {
      notify('Enter the basic pay.', 'error');
      return;
    }
    if (structureForm.pfApplicable === null || structureForm.esiApplicable === null || structureForm.ptApplicable === null) {
      notify('Choose yes or no for provident fund, ESI and professional tax.', 'error');
      return;
    }
    setBusy(true);
    try {
      const f = structureForm, zero = (v: string) => v.trim() || '0';   // an allowance left blank is none
      await hrService.saveSalaryStructure(f.workerId, { ...f, hra: zero(f.hra), specialAllowance: zero(f.specialAllowance),
        conveyanceAllowance: zero(f.conveyanceAllowance), medicalAllowance: zero(f.medicalAllowance),
        consultantFeeSharePct: zero(f.consultantFeeSharePct), tdsMonthlyAmount: zero(f.tdsMonthlyAmount) });
      notify('Salary structure configured successfully.', 'success');
      setShowStructureModal(false);
      await loadData();
    } catch (err: unknown) {
      notify(serverMessage(err, 'Failed to save salary structure.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateRun = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const run = await hrService.generatePayrollRun(genForm);
      notify(`Draft Payroll Run ${run.runCode} generated with ${run.payslipsCount} payslips.`, 'success');
      closeGenerate();
      await loadData();
    } catch (err: unknown) {
      notify(serverMessage(err, 'Failed to generate payroll run.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleReviewRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!showReviewModal) return;
    setBusy(true);
    try {
      await hrService.reviewPayrollRun(showReviewModal.id, { notes: reviewNotes });
      notify(`Payroll Run ${showReviewModal.runCode} marked as Audited & Reviewed.`, 'success');
      setShowReviewModal(null);
      setReviewNotes('');
      await loadData();
    } catch (err: unknown) {
      notify(serverMessage(err, 'Review submission failed.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleApproveAndPost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!showApproveModal) return;
    setBusy(true);
    try {
      const res = await hrService.approveAndPostPayroll(showApproveModal.id, { notes: approvalNotes });
      notify(`Payroll Run ${res.runCode} authorized and sent to Accounts for approval (Voucher ${res.postedJournalRef}).`, 'success');
      setShowApproveModal(null);
      setApprovalNotes('');
      await loadData();
    } catch (err: unknown) {
      notify(serverMessage(err, v2 ? 'It could not be approved. The person who prepared a run cannot approve it.' : 'GL posting failed. Check maker-checker separation.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleViewRunDetail = async (runId: string) => {
    setBusy(true);
    try {
      const detail = await hrService.payrollRunDetail(runId);
      setSelectedRun(detail);
    } catch (err: unknown) {
      notify(serverMessage(err, 'Failed to load run details.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const filteredStructures = structures.filter(s =>
    !searchWorker ||
    s.workerName.toLowerCase().includes(searchWorker.toLowerCase()) ||
    s.workerCode.toLowerCase().includes(searchWorker.toLowerCase()) ||
    s.department.toLowerCase().includes(searchWorker.toLowerCase())
  );

  // the payslip, salary, run, check and approve dialogs, shared by both looks
  const dialogs = (
    <>
      {/* Itemized Payslip Modal */}
      {selectedPayslip && (
        <HmsModal title={`Itemized Salary Statement: ${selectedPayslip.payslipNumber}`} onClose={() => setSelectedPayslip(null)}>
          <div style={COL}>
            <div style={{ borderBottom: '1px solid var(--border-color)', paddingBottom: '10px' }}>
              <div style={{ fontSize: '16px', fontWeight: 600 }}>{selectedPayslip.workerName}</div>
              <div style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
                Employee Code: {selectedPayslip.workerCode} | Department: {selectedPayslip.department} | Cycle: {selectedPayslip.period}
              </div>
            </div>

            {/* Attendance & Loss of Pay Strip */}
            <div style={{ backgroundColor: 'var(--surface-subtle, #f8fafc)', padding: '10px 14px', borderRadius: '6px', fontSize: '13px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Working Days: <strong>{selectedPayslip.workingDays}</strong></span>
                <span>Present: <strong>{selectedPayslip.attendedDays}d</strong></span>
                <span>Paid Leaves: <strong>{selectedPayslip.paidLeaveDays}d</strong></span>
                <span style={{ color: Number(selectedPayslip.lopDays) > 0 ? '#dc2626' : 'inherit' }}>
                  LOP / Absences: <strong>{selectedPayslip.lopDays}d</strong>
                </span>
              </div>
            </div>

            {/* 2-Column Earnings & Deductions Table */}
            <div style={GRID2}>
              {/* Earnings */}
              <div style={{ border: '1px solid var(--border-color)', borderRadius: '6px', padding: '12px' }}>
                <h4 style={{ margin: '0 0 10px 0', fontSize: '14px', color: '#059669', borderBottom: '1px solid var(--border-color)', paddingBottom: '6px' }}>
                  Earnings (Gross)
                </h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '13px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Basic Pay:</span> <span>{fmtINR(selectedPayslip.earningsBreakdown?.basicPay || 0)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>House Rent Allowance (HRA):</span> <span>{fmtINR(selectedPayslip.earningsBreakdown?.hra || 0)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Special Allowance:</span> <span>{fmtINR(selectedPayslip.earningsBreakdown?.specialAllowance || 0)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Conveyance Allowance:</span> <span>{fmtINR(selectedPayslip.earningsBreakdown?.conveyanceAllowance || 0)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Medical Allowance:</span> <span>{fmtINR(selectedPayslip.earningsBreakdown?.medicalAllowance || 0)}</span>
                  </div>
                  {Number(selectedPayslip.earningsBreakdown?.lopDeduction) > 0 && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', color: '#dc2626', fontWeight: 600 }}>
                      <span>Loss of Pay (LOP) Adj:</span> <span>-{fmtINR(selectedPayslip.earningsBreakdown.lopDeduction)}</span>
                    </div>
                  )}
                  <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '6px', fontWeight: 600, display: 'flex', justifyContent: 'space-between' }}>
                    <span>Gross Earnings:</span> <span style={{ color: '#059669' }}>{fmtINR(selectedPayslip.grossEarnings)}</span>
                  </div>
                </div>
              </div>

              {/* Deductions */}
              <div style={{ border: '1px solid var(--border-color)', borderRadius: '6px', padding: '12px' }}>
                <h4 style={{ margin: '0 0 10px 0', fontSize: '14px', color: '#dc2626', borderBottom: '1px solid var(--border-color)', paddingBottom: '6px' }}>
                  Withholdings & Deductions
                </h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '13px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Employee EPF (12%):</span> <span>{fmtINR(selectedPayslip.deductionsBreakdown?.epf || 0)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Employee ESI (0.75%):</span> <span>{fmtINR(selectedPayslip.deductionsBreakdown?.esi || 0)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Professional Tax (PT):</span> <span>{fmtINR(selectedPayslip.deductionsBreakdown?.professionalTax || 0)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>TDS Withholding (IT):</span> <span>{fmtINR(selectedPayslip.deductionsBreakdown?.tds || 0)}</span>
                  </div>
                  {Number(selectedPayslip.deductionsBreakdown?.clearanceDuesRecovery) > 0 && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', color: '#dc2626', fontWeight: 600 }}>
                      <span>Exit Clearance Dues Recovery:</span> <span>{fmtINR(selectedPayslip.deductionsBreakdown.clearanceDuesRecovery)}</span>
                    </div>
                  )}
                  <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '6px', fontWeight: 600, display: 'flex', justifyContent: 'space-between' }}>
                    <span>Total Deductions:</span> <span style={{ color: '#dc2626' }}>{fmtINR(selectedPayslip.totalDeductions)}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Net Salary Banner */}
            <div style={{
              backgroundColor: '#ecfdf5', border: '1px solid #a7f3d0', padding: '14px',
              borderRadius: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center'
            }}>
              <div>
                <div style={{ fontSize: '12px', color: '#065f46', textTransform: 'uppercase', fontWeight: 600 }}>Net Take-Home Pay</div>
                <div style={{ fontSize: '11px', color: '#047857' }}>Credited to primary employee salary bank account</div>
              </div>
              <div style={{ fontSize: '22px', fontWeight: 700, color: '#047857' }}>
                {fmtINR(selectedPayslip.netSalary)}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <HmsButton variant="secondary" size="sm" onClick={() => setSelectedPayslip(null)}>
                Close
              </HmsButton>
            </div>
          </div>
        </HmsModal>
      )}

      {/* Salary Structure Configuration Modal */}
      {showStructureModal && (
        <HmsModal title={v2 ? 'Salary structure' : 'Configure Worker Salary Structure'} onClose={() => setShowStructureModal(false)}>
          <form onSubmit={handleSaveStructure} style={COL}>
            <HmsField label="Hospital Worker *">
              <select
                style={INPUT}
                value={structureForm.workerId}
                onChange={e => setStructureForm({ ...structureForm, workerId: e.target.value })}
                required
              >
                <option value="">Select an active worker...</option>
                {workers.map(w => (
                  <option key={w.id} value={w.id}>
                    {w.workerCode} - {w.fullName} ({w.department?.name || 'General'})
                  </option>
                ))}
              </select>
            </HmsField>

            <div style={GRID2}>
              <HmsField label="Effective From Date">
                <input
                  type="date"
                  style={INPUT}
                  value={structureForm.effectiveFrom}
                  onChange={e => setStructureForm({ ...structureForm, effectiveFrom: e.target.value })}
                  required
                />
              </HmsField>
              <HmsField label="Basic Pay (₹/mo) *">
                <input
                  type="number"
                  step="0.01"
                  style={INPUT}
                  value={structureForm.basicPay}
                  onChange={e => setStructureForm({ ...structureForm, basicPay: e.target.value })}
                  required
                />
              </HmsField>
            </div>

            <div style={GRID3}>
              <HmsField label="HRA (₹/mo)">
                <input
                  type="number"
                  step="0.01"
                  style={INPUT}
                  value={structureForm.hra}
                  onChange={e => setStructureForm({ ...structureForm, hra: e.target.value })}
                />
              </HmsField>
              <HmsField label="Special Allowance (₹/mo)">
                <input
                  type="number"
                  step="0.01"
                  style={INPUT}
                  value={structureForm.specialAllowance}
                  onChange={e => setStructureForm({ ...structureForm, specialAllowance: e.target.value })}
                />
              </HmsField>
              <HmsField label="Conveyance (₹/mo)">
                <input
                  type="number"
                  step="0.01"
                  style={INPUT}
                  value={structureForm.conveyanceAllowance}
                  onChange={e => setStructureForm({ ...structureForm, conveyanceAllowance: e.target.value })}
                />
              </HmsField>
            </div>

            <div style={GRID2}>
              <HmsField label="Medical Allowance (₹/mo)">
                <input
                  type="number"
                  step="0.01"
                  style={INPUT}
                  value={structureForm.medicalAllowance}
                  onChange={e => setStructureForm({ ...structureForm, medicalAllowance: e.target.value })}
                />
              </HmsField>
              <HmsField label="TDS Monthly Deduction (₹/mo)">
                <input
                  type="number"
                  step="0.01"
                  style={INPUT}
                  value={structureForm.tdsMonthlyAmount}
                  onChange={e => setStructureForm({ ...structureForm, tdsMonthlyAmount: e.target.value })}
                />
              </HmsField>
            </div>

            <div style={{ display: 'flex', gap: '20px', padding: '10px 0' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px' }}>
                EPF Applicable (12%)
                <select aria-label="EPF Applicable (12%)" value={yesNo(structureForm.pfApplicable)} onChange={e => setStructureForm({ ...structureForm, pfApplicable: fromYesNo(e.target.value) })}
                  style={{ padding: '4px 8px', borderRadius: '6px', border: '1px solid var(--border-color, #cbd5e1)', fontSize: '13px' }}>
                  <option value="" disabled>Choose…</option>
                  <option value="yes">Yes</option>
                  <option value="no">No</option>
                </select>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px' }}>
                ESI Applicable (0.75%)
                <select aria-label="ESI Applicable (0.75%)" value={yesNo(structureForm.esiApplicable)} onChange={e => setStructureForm({ ...structureForm, esiApplicable: fromYesNo(e.target.value) })}
                  style={{ padding: '4px 8px', borderRadius: '6px', border: '1px solid var(--border-color, #cbd5e1)', fontSize: '13px' }}>
                  <option value="" disabled>Choose…</option>
                  <option value="yes">Yes</option>
                  <option value="no">No</option>
                </select>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px' }}>
                Professional Tax (PT)
                <select aria-label="Professional Tax (PT)" value={yesNo(structureForm.ptApplicable)} onChange={e => setStructureForm({ ...structureForm, ptApplicable: fromYesNo(e.target.value) })}
                  style={{ padding: '4px 8px', borderRadius: '6px', border: '1px solid var(--border-color, #cbd5e1)', fontSize: '13px' }}>
                  <option value="" disabled>Choose…</option>
                  <option value="yes">Yes</option>
                  <option value="no">No</option>
                </select>
              </label>
            </div>

            {/* Live Computed Summary */}
            <div style={{ backgroundColor: 'var(--surface-subtle, #f8fafc)', padding: '12px', borderRadius: '6px', border: '1px solid var(--border-color)', fontSize: '13px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                <span>Calculated Gross Monthly:</span>
                <strong style={{ color: '#059669' }}>{fmtINR(computedGross)}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Estimated Annual CTC (incl. Benefits):</span>
                <strong style={{ color: 'var(--primary, #2563eb)' }}>{fmtINR(computedCTC)}</strong>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <HmsButton variant="secondary" size="sm" onClick={() => setShowStructureModal(false)}>
                Cancel
              </HmsButton>
              <HmsButton variant="primary" size="sm" submit disabled={busy}>
                Save Salary Structure
              </HmsButton>
            </div>
          </form>
        </HmsModal>
      )}

      {/* Generate Payroll Run Modal (Maker) */}
      {showGenerateModal && (
        <HmsModal title={v2 ? 'Run payroll for a month' : 'Generate Draft Monthly Payroll Run (Maker)'} onClose={closeGenerate}>
          <form onSubmit={handleGenerateRun} style={COL}>
            <div style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
              {v2 ? (
                <>Calculates the month's pay for every active worker with a salary set up. Absences and unapproved leave from attendance and leave are deducted as loss of pay (LOP).</>
              ) : (
                <>This operation automatically calculates monthly earnings for all active workers with configured salary structures.
              Absences and unapproved leaves from Phase 4 Attendance and Phase 3 Leave Engine are pro-rata deducted as Loss of Pay (LOP).</>
              )}
            </div>

            <div style={GRID3}>
              <HmsField label="Accounting Year">
                <input
                  type="number"
                  style={INPUT}
                  value={genForm.year}
                  onChange={e => setGenForm({ ...genForm, year: parseInt(e.target.value) || 2026 })}
                  required
                />
              </HmsField>
              <HmsField label="Month (1-12)">
                <input
                  type="number"
                  min="1"
                  max="12"
                  style={INPUT}
                  value={genForm.month}
                  onChange={e => setGenForm({ ...genForm, month: parseInt(e.target.value) || 1 })}
                  required
                />
              </HmsField>
              <HmsField label="Working Days in Cycle">
                <input
                  type="number"
                  min="20"
                  max="31"
                  style={INPUT}
                  value={genForm.workingDays}
                  onChange={e => setGenForm({ ...genForm, workingDays: parseInt(e.target.value) || 30 })}
                  required
                />
              </HmsField>
            </div>

            <div style={{ backgroundColor: '#eff6ff', border: '1px solid #bfdbfe', padding: '12px', borderRadius: '6px', fontSize: '12px', color: '#1e40af' }}>
              <ShieldAlert size={14} style={{ display: 'inline', marginRight: '6px', verticalAlign: 'text-bottom' }} />
              {v2 ? (
                <><strong>Two people sign off:</strong> you prepare this run; someone else (the finance controller or CFO) must approve it, and Accounts then approves and posts its journal.</>
              ) : (
                <><strong>Segregation of Duties:</strong> You are submitting this run as the <em>Maker</em>.
              Hospital accounting controls require a separate authorized user (Finance Controller or CFO) to authorize this run; Accounts then approves and posts its journal.</>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <HmsButton variant="secondary" size="sm" onClick={closeGenerate}>
                Cancel
              </HmsButton>
              <HmsButton variant="primary" size="sm" submit disabled={busy}>
                {v2 ? 'Calculate the draft run' : 'Calculate Draft Run'}
              </HmsButton>
            </div>
          </form>
        </HmsModal>
      )}

      {/* Review Payroll Modal */}
      {showReviewModal && (
        <HmsModal title={v2 ? `Mark ${showReviewModal.runCode} as checked` : `Audit Review: Payroll Run ${showReviewModal.runCode}`} onClose={() => setShowReviewModal(null)}>
          <form onSubmit={handleReviewRun} style={COL}>
            <div style={{ fontSize: '13px' }}>
              <div>Period: <strong>{showReviewModal.period.label}</strong> ({showReviewModal.payslipsCount} payslips)</div>
              <div>Gross Wage: <strong>{fmtINR(showReviewModal.totalGross)}</strong> | Net Payable: <strong>{fmtINR(showReviewModal.totalNetPayable)}</strong></div>
            </div>

            <HmsField label={v2 ? 'Check notes' : 'Audit & Review Notes'}>
              <textarea
                style={TEXTAREA}
                rows={3}
                placeholder="Confirm verification of attendance deductions, LOP calculations, and EPF ceilings..."
                value={reviewNotes}
                onChange={e => setReviewNotes(e.target.value)}
              />
            </HmsField>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <HmsButton variant="secondary" size="sm" onClick={() => setShowReviewModal(null)}>
                Cancel
              </HmsButton>
              <HmsButton variant="primary" size="sm" submit disabled={busy}>
                {v2 ? 'Mark as checked' : 'Confirm Audit Review'}
              </HmsButton>
            </div>
          </form>
        </HmsModal>
      )}

      {/* Authorize & send to Accounts modal (Checker) */}
      {showApproveModal && (
        <HmsModal title={v2 ? `Approve ${showApproveModal.runCode} and send to Accounts` : `Authorize & Send to Accounts (Checker): ${showApproveModal.runCode}`} onClose={() => setShowApproveModal(null)}>
          <form onSubmit={handleApproveAndPost} style={COL}>
            <div style={{ backgroundColor: '#f0fdf4', border: '1px solid #bbf7d0', padding: '12px', borderRadius: '6px', fontSize: '12px', color: '#166534' }}>
              <ShieldCheck size={14} style={{ display: 'inline', marginRight: '6px', verticalAlign: 'text-bottom' }} />
              {v2 ? (
                <><strong>Sent to Accounts:</strong> approving this run sends its salary voucher to Accounts. Nothing reaches the accounts until Accounts approves it; payslips are marked paid only then.</>
              ) : (
                <><strong>Sent to Accounts:</strong> Authorizing this run prepares a balanced double-entry voucher and sends it to Accounts for approval. Nothing reaches the General Ledger until Accounts approves it; payslips are marked paid only then.</>
              )}
            </div>

            {/* Posting Leg Preview */}
            <div style={{ border: '1px solid var(--border-color)', borderRadius: '6px', padding: '10px', fontSize: '12px' }}>
              <div style={{ fontWeight: 600, marginBottom: '6px' }}>Journal Posting Schedule Preview:</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#059669' }}>
                  <span>Dr 5000 Staff Salaries Gross Expense</span> <span>{fmtINR(showApproveModal.totalGross)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#059669' }}>
                  <span>Dr 5010 Employer Statutory Benefits (EPF/ESI)</span> <span>{fmtINR(Number(showApproveModal.totalEmployerCost) - Number(showApproveModal.totalGross))}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#dc2626' }}>
                  <span>Cr 2050 Salaries & Wages Payable Control</span> <span>{fmtINR(showApproveModal.totalNetPayable)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#dc2626' }}>
                  <span>Cr 2210/2220/2230/2200 Statutory Liabilities</span> <span>{fmtINR(showApproveModal.totalDeductions)}</span>
                </div>
              </div>
            </div>

            <HmsField label={v2 ? 'Approval notes' : 'Finance Authorization Notes'}>
              <textarea
                style={TEXTAREA}
                rows={2}
                placeholder="Sign-off notes for disbursement and General Ledger entry..."
                value={approvalNotes}
                onChange={e => setApprovalNotes(e.target.value)}
              />
            </HmsField>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <HmsButton variant="secondary" size="sm" onClick={() => setShowApproveModal(null)}>
                Cancel
              </HmsButton>
              <HmsButton variant="primary" size="sm" submit disabled={busy}>
                <CheckCircle2 size={14} /> {v2 ? 'Approve and send to Accounts' : 'Authorize & Send to Accounts'}
              </HmsButton>
            </div>
          </form>
        </HmsModal>
      )}
    </>
  );

  if (v2) {
    const my = caps || [];
    const canRun = my.includes('hr.run_payroll');
    const canEditPay = my.includes('hr.manage_compensation');
    const stageTag = (s: string) => { const st = hrPayrollStage(s); return <HrTag tone={st.tone}>{st.label}</HrTag>; };
    const countOf = (s: string) => runs.filter((r) => r.status === s).length;
    const waiting = countOf('REVIEWED');
    const setUp = structures.filter((s) => s.hasStructure).length;

    let body: React.ReactNode;
    if (activeTab === 'runs') {
      const q = runSearch.trim().toLowerCase();
      const list: HmsListRow[] = runs
        .filter((r) => runPill === 'all' || r.status === runPill)
        .filter((r) => !q || `${r.runCode} ${r.period.label} ${r.preparedBy || ''} ${r.approvedBy || ''}`.toLowerCase().includes(q))
        .map((r) => ({
          key: r.id, title: r.period.label, sub: `${r.runCode} · ${r.payslipsCount} payslips`,
          metaLeft: r.preparedBy ? `Prepared by ${r.preparedBy}` : '—',
          metaRight: fmtINR(r.totalNetPayable),
          badge: stageTag(r.status),
        }));
      const activeKey = resolveActiveKey(list, picked);
      const r = runs.find((x) => x.id === activeKey);
      const slips = r && selectedRun?.id === r.id ? selectedRun.payslips || [] : null;
      body = (
        <HmsMasterDetail listId="hr-payroll-runs" title="Payroll runs" total={runs.length} rows={list}
          search={runSearch} onSearch={setRunSearch} searchPlaceholder="Search month, run code or who prepared it"
          description="Each month's pay: prepared by payroll, checked, approved by the finance controller or CFO, then approved and posted by Accounts."
          pills={[
            { key: 'all', label: 'All', count: runs.length },
            ...HR_PAYROLL_STATUSES.filter((s) => countOf(s) > 0 || s === runPill).map((s) => ({
              key: s, label: hrPayrollStage(s).label, count: countOf(s), tone: s === 'REVIEWED' && countOf(s) ? 'amber' as const : undefined,
            })),
          ]}
          activePill={runPill} onPill={(k) => { setRunPill(k); setPicked(null); }} selectedKey={activeKey} onSelect={setPicked}
          leftExtra={overview ? <div style={{ fontSize: '13px', color: T['text-secondary'] }}>
            Paid this year: {fmtINR(overview.kpis.totalDisbursedYtd)}{overview.kpis.latestPeriod ? ` · latest month ${overview.kpis.latestPeriod}` : ''}
          </div> : undefined}
          layout="table" tableHeaders={{ title: 'Month', metaLeft: 'Prepared by', metaRight: 'Net pay', badge: 'Stage' }}
          primaryLabel="open" detailLabel="Payroll run"
          emptyText={busy && runs.length === 0 ? 'Loading…' : q || runPill !== 'all' ? 'No runs match this search or filter.' : `No payroll runs yet.${canRun ? ' Use "Run payroll" to calculate the first month.' : ''}`}
          renderDetail={() => {
            if (!r) return <HmsEmpty>{list.length ? 'Select a run.' : 'Nothing to show.'}</HmsEmpty>;
            const act = hrPayrollActions(r, my, user?.id);
            const employer = Number(r.totalEmployerCost || 0) - Number(r.totalGross || 0);
            return (
              <>
                <HmsDetailHeader icon={Wallet} title={`${r.period.label} · ${r.runCode}`} badge={stageTag(r.status)} subtitle={`${r.payslipsCount} payslips · ${r.period.workingDaysCount} working days`} />
                <HmsDetailBody>
                  {act.approveBlocked && <HmsNotice tone="amber">{act.approveBlocked}</HmsNotice>}
                  <HmsSection title="Totals">
                    <HmsRow label="Gross pay" value={fmtINR(r.totalGross)} />
                    <HmsRow label="Deductions" hint="PF, ESI, professional tax, TDS and dues" value={fmtINR(r.totalDeductions)} />
                    <HmsRow label="Net pay" value={<strong>{fmtINR(r.totalNetPayable)}</strong>} />
                    <HmsRow label="Hospital's PF / ESI share" value={fmtINR(employer)} last />
                  </HmsSection>
                  <HmsSection title="Sign-off">
                    <HmsRow label="Prepared by" hint={r.createdAt ? fmtDay(r.createdAt) : undefined} value={r.preparedBy || '—'} />
                    <HmsRow label="Checked by" hint={[r.reviewedAt ? fmtDay(r.reviewedAt) : '', r.reviewNotes].filter(Boolean).join(' · ') || undefined} value={r.reviewedBy || 'Not yet'} />
                    <HmsRow label="Approved by" hint={[r.approvedAt ? fmtDay(r.approvedAt) : '', r.approvalNotes].filter(Boolean).join(' · ') || undefined} value={r.approvedBy || 'Not yet'} last={!r.postedJournalRef} />
                    {r.postedJournalRef && <HmsRow label="Accounts voucher" value={r.postedJournalRef} last />}
                  </HmsSection>
                  <HmsSection title={slips ? `Payslips (${slips.length})` : 'Payslips'}
                    right={!slips ? <HmsButton size="sm" variant="ghost" icon={Eye} onClick={() => void handleViewRunDetail(r.id)} disabled={busy}>Show payslips</HmsButton> : undefined}>
                    {!slips ? <HmsEmpty>{r.payslipsCount} payslips. Choose "Show payslips" to list them.</HmsEmpty>
                      : slips.length === 0 ? <HmsEmpty>No payslips.</HmsEmpty>
                      : slips.map((ps, i) => (
                        <HmsRow key={ps.id} last={i === slips.length - 1} label={ps.workerName}
                          hint={`${ps.payslipNumber} · ${ps.attendedDays} of ${ps.workingDays} days${Number(ps.lopDays) > 0 ? ` · ${ps.lopDays} days loss of pay` : ''}`}
                          value={<span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                            <span>{fmtINR(ps.netSalary)}</span>
                            <HmsButton size="sm" variant="ghost" onClick={() => setSelectedPayslip(ps)}>View</HmsButton>
                          </span>} />
                      ))}
                  </HmsSection>
                </HmsDetailBody>
                {(act.check || act.approve) && (
                  <HmsDetailFooter>
                    {act.approve && (
                      <HmsButton variant="primary" icon={ShieldCheck} disabled={!!act.approveBlocked} title={act.approveBlocked || undefined}
                        onClick={() => { setApprovalNotes(''); setShowApproveModal(r); }}>Approve and send to Accounts</HmsButton>
                    )}
                    {act.check && <HmsButton icon={CheckCircle2} onClick={() => { setReviewNotes(''); setShowReviewModal(r); }}>Mark as checked</HmsButton>}
                  </HmsDetailFooter>
                )}
              </>
            );
          }}
        />
      );
    } else {
      const q = searchWorker.trim().toLowerCase();
      const list: HmsListRow[] = structures
        .filter((s) => structPill === 'all' || (structPill === 'missing' ? !s.hasStructure : s.hasStructure))
        .filter((s) => !q || `${s.workerName} ${s.workerCode} ${s.department}`.toLowerCase().includes(q))
        .map((s) => ({
          key: s.workerId, title: s.workerName, sub: [s.workerCode, s.designation].filter(Boolean).join(' · '),
          metaLeft: s.department || '—',
          metaRight: s.structure ? `${fmtINR(s.structure.grossSalary)} a month` : 'Not set up',
          badge: s.hasStructure ? <HrTag tone="green">Set up</HrTag> : <HrTag tone="amber">Not set up</HrTag>,
        }));
      const activeKey = resolveActiveKey(list, picked);
      const s = structures.find((x) => x.workerId === activeKey);
      body = (
        <HmsMasterDetail listId="hr-payroll-salaries" title="Salary structures" total={structures.length} rows={list}
          search={searchWorker} onSearch={setSearchWorker} searchPlaceholder="Search staff, code or department"
          description="Each worker's monthly pay. Only staff with a salary structure are paid in a payroll run."
          pills={[
            { key: 'all', label: 'All', count: structures.length },
            { key: 'missing', label: 'Not set up', count: structures.length - setUp, tone: structures.length - setUp ? 'amber' : undefined },
            { key: 'set', label: 'Set up', count: setUp },
          ]}
          activePill={structPill} onPill={(k) => { setStructPill(k); setPicked(null); }} selectedKey={activeKey} onSelect={setPicked}
          layout="table" tableHeaders={{ title: 'Staff member', metaLeft: 'Department', metaRight: 'Gross a month', badge: 'Salary' }}
          primaryLabel="open" detailLabel="Salary structure"
          emptyText={busy && structures.length === 0 ? 'Loading…' : q || structPill !== 'all' ? 'No staff match this search or filter.' : 'No staff to show.'}
          renderDetail={() => {
            if (!s) return <HmsEmpty>{list.length ? 'Select a staff member.' : 'Nothing to show.'}</HmsEmpty>;
            const st = s.structure;
            return (
              <>
                <HmsDetailHeader icon={Banknote} title={s.workerName} badge={s.hasStructure ? <HrTag tone="green">Set up</HrTag> : <HrTag tone="amber">Not set up</HrTag>}
                  subtitle={[s.workerCode, s.designation, s.department].filter(Boolean).join(' · ')} />
                <HmsDetailBody>
                  {!st ? <HmsNotice tone="amber">No salary structure yet, so this person is left out of payroll runs.</HmsNotice> : (
                    <>
                      <HmsSection title="Monthly earnings">
                        <HmsRow label="Basic pay" value={fmtINR(st.basicPay)} />
                        <HmsRow label="House rent allowance" value={fmtINR(st.hra)} />
                        <HmsRow label="Special allowance" value={fmtINR(st.specialAllowance)} />
                        <HmsRow label="Conveyance" value={fmtINR(st.conveyanceAllowance)} />
                        <HmsRow label="Medical allowance" value={fmtINR(st.medicalAllowance)} />
                        <HmsRow label="Gross a month" value={<strong>{fmtINR(st.grossSalary)}</strong>} />
                        <HmsRow label="Cost to the hospital a year" value={fmtINR(st.ctcAnnual)} last />
                      </HmsSection>
                      <HmsSection title="Deductions and rules">
                        <HmsRow label="Provident fund" value={st.pfApplicable ? 'Yes' : 'No'} />
                        <HmsRow label="ESI" value={st.esiApplicable ? 'Yes' : 'No'} />
                        <HmsRow label="Professional tax" value={st.ptApplicable ? 'Yes' : 'No'} />
                        <HmsRow label="TDS a month" value={fmtINR(st.tdsMonthlyAmount)} />
                        {Number(st.consultantFeeSharePct) > 0 && <HmsRow label="Consultant fee share" value={`${st.consultantFeeSharePct}%`} />}
                        <HmsRow label="Effective from" value={st.effectiveFrom ? fmtDay(st.effectiveFrom) : '—'} last />
                      </HmsSection>
                    </>
                  )}
                </HmsDetailBody>
                {canEditPay && (
                  <HmsDetailFooter>
                    <HmsButton variant="primary" icon={st ? Wallet : Plus} onClick={() => handleEditStructure(s.workerId, st)}>{st ? 'Change salary' : 'Set up salary'}</HmsButton>
                  </HmsDetailFooter>
                )}
              </>
            );
          }}
        />
      );
    }

    return (
      <div style={COL}>
        {error && <HmsNotice tone="red">{error}</HmsNotice>}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
          <HmsCountChips label="Payroll lists" value={activeTab} onChange={(t) => { setActiveTab(t as typeof activeTab); setPicked(null); }} items={[
            { key: 'runs', label: 'Payroll runs', count: runs.length, state: waiting && my.includes('hr.approve_payroll') ? 'waiting' : undefined },
            { key: 'structures', label: 'Salary structures', count: structures.length },
          ]} />
          <div style={{ display: 'flex', gap: '8px' }}>
            <HmsButton variant="ghost" icon={RefreshCw} onClick={() => void loadData()} disabled={busy}>Refresh</HmsButton>
            {canEditPay && activeTab === 'structures' && (
              <HmsButton icon={Plus} onClick={() => handleEditStructure(workers[0]?.id || '', null)}>Salary structure</HmsButton>
            )}
            {canRun && !runInHeader && activeTab === 'runs' && <HmsButton variant="primary" icon={Send} onClick={() => setShowGenerateModal(true)}>Run payroll</HmsButton>}
          </div>
        </div>
        {body}
        {dialogs}
      </div>
    );
  }

  return (
    <div style={COL}>
      {/* View Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 600, color: 'var(--text-primary)' }}>
            Payroll & Accounts Integration
          </h2>
          <div style={{ fontSize: '13px', color: 'var(--text-secondary)', marginTop: '2px' }}>
            Phase 8: Salary structures, attendance-driven LOP pro-rata, Maker-Checker segregation, and GL sync
          </div>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <HmsButton variant="secondary" size="sm" onClick={loadData} disabled={busy}>
            <RefreshCw size={14} className={busy ? 'animate-spin' : ''} /> Refresh
          </HmsButton>
          <HmsButton variant="secondary" size="sm" onClick={() => {
            setStructureForm(blankStructure(''));
            setShowStructureModal(true);
          }}>
            <Plus size={14} /> Structure
          </HmsButton>
          <HmsButton variant="primary" size="sm" onClick={() => setShowGenerateModal(true)}>
            <Send size={14} /> Run Payroll (Maker)
          </HmsButton>
        </div>
      </div>

      {error && <HmsNotice tone="red">{error}</HmsNotice>}

      {/* KPI Stat Strip */}
      <HmsStatStrip
        items={[
          {
            label: 'Configured Staff',
            value: overview?.kpis.activeStructures ?? structures.filter(s => s.hasStructure).length,
            note: 'Workers with active salary structure',
            tone: 'default',
          },
          {
            label: 'Draft Runs (Maker)',
            value: overview?.kpis.draftRuns ?? runs.filter(r => r.status === 'DRAFT').length,
            note: 'Pending audit review',
            tone: 'default',
          },
          {
            label: 'Reviewed (Ready)',
            value: overview?.kpis.reviewedRuns ?? runs.filter(r => r.status === 'REVIEWED').length,
            note: 'Awaiting Finance Authorization',
            tone: (overview?.kpis.reviewedRuns ?? 0) > 0 ? 'amber' : 'default',
          },
          {
            label: 'Posted to GL (Checker)',
            value: overview?.kpis.postedRuns ?? runs.filter(r => r.status === 'POSTED_TO_GL').length,
            note: 'Double-entry journals synchronized',
            tone: 'green',
          },
          {
            label: 'Total Disbursed (YTD)',
            value: fmtINR(overview?.kpis.totalDisbursedYtd ?? '0.00'),
            note: 'Net salaries credited',
            tone: 'green',
          },
        ]}
      />

      {/* Navigation Tabs */}
      <div style={{ display: 'flex', gap: '8px', borderBottom: '1px solid var(--border-color)', paddingBottom: '8px' }}>
        <button
          onClick={() => setActiveTab('runs')}
          style={{
            background: 'none', border: 'none', padding: '8px 16px', borderRadius: '6px',
            fontSize: '13px', fontWeight: 600, cursor: 'pointer',
            backgroundColor: activeTab === 'runs' ? 'var(--primary-subtle, #eff6ff)' : 'transparent',
            color: activeTab === 'runs' ? 'var(--primary, #2563eb)' : 'var(--text-secondary)',
            display: 'flex', alignItems: 'center', gap: '6px'
          }}
        >
          <FileSpreadsheet size={15} /> Payroll Cycles & GL Vouchers ({runs.length})
        </button>
        <button
          onClick={() => setActiveTab('structures')}
          style={{
            background: 'none', border: 'none', padding: '8px 16px', borderRadius: '6px',
            fontSize: '13px', fontWeight: 600, cursor: 'pointer',
            backgroundColor: activeTab === 'structures' ? 'var(--primary-subtle, #eff6ff)' : 'transparent',
            color: activeTab === 'structures' ? 'var(--primary, #2563eb)' : 'var(--text-secondary)',
            display: 'flex', alignItems: 'center', gap: '6px'
          }}
        >
          <Wallet size={15} /> Compensation Master ({structures.length})
        </button>
      </div>

      {/* Tab 1: Runs & GL Vouchers */}
      {activeTab === 'runs' && (
        <div style={PANEL}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
            <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 600, color: 'var(--text-primary)' }}>
              Payroll Runs & Double-Entry Ledger Posting
            </h3>
            <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
              Segregation of Duties Enforced: Maker (HR / Payroll) vs Checker (Finance / CFO)
            </span>
          </div>

          {runs.length === 0 ? (
            <HmsEmpty>
              <div style={{ textAlign: 'center', padding: '24px' }}>
                <div style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: '4px' }}>No payroll runs executed yet</div>
                <div style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '14px' }}>
                  Click 'Run Payroll (Maker)' to calculate period wages, pro-rata LOP deductions, and statutory withholdings.
                </div>
                <HmsButton size="sm" variant="primary" onClick={() => setShowGenerateModal(true)}>
                  <Send size={14} /> Calculate First Run
                </HmsButton>
              </div>
            </HmsEmpty>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--border-color)', color: 'var(--text-secondary)', textAlign: 'left' }}>
                    <th style={{ padding: '10px 12px' }}>Run Code</th>
                    <th style={{ padding: '10px 12px' }}>Cycle</th>
                    <th style={{ padding: '10px 12px' }}>Staff</th>
                    <th style={{ padding: '10px 12px' }}>Gross Wage</th>
                    <th style={{ padding: '10px 12px' }}>Deductions</th>
                    <th style={{ padding: '10px 12px' }}>Net Payable</th>
                    <th style={{ padding: '10px 12px' }}>Status</th>
                    <th style={{ padding: '10px 12px' }}>Maker / Checker</th>
                    <th style={{ padding: '10px 12px', textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {runs.map(r => {
                    const meta = PAYROLL_RUN_STATUS_META[r.status] || PAYROLL_RUN_STATUS_META.DRAFT;
                    return (
                      <tr key={r.id} style={{ borderBottom: '1px solid var(--border-color)' }}>
                        <td style={{ padding: '10px 12px', fontWeight: 600, color: 'var(--text-primary)' }}>
                          {r.runCode}
                          {r.postedJournalRef && (
                            <div style={{ fontSize: '11px', color: '#059669', display: 'flex', alignItems: 'center', gap: '3px' }}>
                              <CheckCircle2 size={11} /> {r.postedJournalRef}
                            </div>
                          )}
                        </td>
                        <td style={{ padding: '10px 12px' }}>{r.period.label} ({r.period.workingDaysCount}d)</td>
                        <td style={{ padding: '10px 12px' }}>{r.payslipsCount} slips</td>
                        <td style={{ padding: '10px 12px' }}>{fmtINR(r.totalGross)}</td>
                        <td style={{ padding: '10px 12px', color: '#dc2626' }}>{fmtINR(r.totalDeductions)}</td>
                        <td style={{ padding: '10px 12px', fontWeight: 600, color: '#059669' }}>{fmtINR(r.totalNetPayable)}</td>
                        <td style={{ padding: '10px 12px' }}>
                          <HmsBadge tone={meta.tone as HmsTone}>{meta.label}</HmsBadge>
                        </td>
                        <td style={{ padding: '10px 12px', fontSize: '12px', color: 'var(--text-secondary)' }}>
                          <div><span style={{ fontWeight: 500 }}>Maker:</span> {r.preparedBy || '—'}</div>
                          {r.approvedBy && <div style={{ color: '#059669' }}><span style={{ fontWeight: 500 }}>Checker:</span> {r.approvedBy}</div>}
                        </td>
                        <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '6px' }}>
                            <HmsButton variant="secondary" size="sm" onClick={() => handleViewRunDetail(r.id)}>
                              <Eye size={13} /> View Payslips
                            </HmsButton>
                            {r.status === 'DRAFT' && (
                              <HmsButton variant="secondary" size="sm" onClick={() => setShowReviewModal(r)}>
                                Audit Review
                              </HmsButton>
                            )}
                            {(r.status === 'DRAFT' || r.status === 'REVIEWED') && (
                              <HmsButton variant="primary" size="sm" onClick={() => setShowApproveModal(r)}>
                                <ShieldCheck size={13} /> Authorize &amp; Send to Accounts
                              </HmsButton>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Salary Structures */}
      {activeTab === 'structures' && (
        <div style={PANEL}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px', flexWrap: 'wrap', gap: '8px' }}>
            <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 600, color: 'var(--text-primary)' }}>
              Hospital Compensation Structure Master
            </h3>
            <div style={{ width: '260px' }}>
              <input
                style={INPUT}
                placeholder="Search staff, code, department..."
                value={searchWorker}
                onChange={e => setSearchWorker(e.target.value)}
              />
            </div>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-color)', color: 'var(--text-secondary)', textAlign: 'left' }}>
                  <th style={{ padding: '10px 12px' }}>Worker Code</th>
                  <th style={{ padding: '10px 12px' }}>Staff Name</th>
                  <th style={{ padding: '10px 12px' }}>Department</th>
                  <th style={{ padding: '10px 12px' }}>Basic Pay</th>
                  <th style={{ padding: '10px 12px' }}>HRA</th>
                  <th style={{ padding: '10px 12px' }}>Gross Monthly</th>
                  <th style={{ padding: '10px 12px' }}>Annual CTC</th>
                  <th style={{ padding: '10px 12px' }}>Statutory</th>
                  <th style={{ padding: '10px 12px', textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredStructures.map(s => {
                  const st = s.structure;
                  return (
                    <tr key={s.workerId} style={{ borderBottom: '1px solid var(--border-color)' }}>
                      <td style={{ padding: '10px 12px', fontWeight: 600 }}>{s.workerCode}</td>
                      <td style={{ padding: '10px 12px' }}>
                        <div>{s.workerName}</div>
                        <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>{s.designation || 'Staff'}</div>
                      </td>
                      <td style={{ padding: '10px 12px' }}>{s.department || '—'}</td>
                      <td style={{ padding: '10px 12px' }}>{st ? fmtINR(st.basicPay) : '—'}</td>
                      <td style={{ padding: '10px 12px' }}>{st ? fmtINR(st.hra) : '—'}</td>
                      <td style={{ padding: '10px 12px', fontWeight: 600, color: 'var(--text-primary)' }}>
                        {st ? fmtINR(st.grossSalary) : <span style={{ color: '#d97706' }}>Not Configured</span>}
                      </td>
                      <td style={{ padding: '10px 12px', color: '#059669' }}>{st ? fmtINR(st.ctcAnnual) : '—'}</td>
                      <td style={{ padding: '10px 12px', fontSize: '11px' }}>
                        {st ? (
                          <div style={{ display: 'flex', gap: '4px' }}>
                            {st.pfApplicable && <HmsBadge tone="blue">PF</HmsBadge>}
                            {st.esiApplicable && <HmsBadge tone="green">ESI</HmsBadge>}
                            {st.ptApplicable && <HmsBadge tone="amber">PT</HmsBadge>}
                          </div>
                        ) : '—'}
                      </td>
                      <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                        <HmsButton size="sm" variant="secondary" onClick={() => handleEditStructure(s.workerId, st)}>
                          {st ? 'Edit' : 'Configure'}
                        </HmsButton>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Selected Run Itemized Payslip Drawer / Details */}
      {selectedRun && (
        <div style={PANEL}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 600, color: 'var(--text-primary)' }}>
                  Run Details: {selectedRun.runCode}
                </h3>
                <HmsBadge tone={PAYROLL_RUN_STATUS_META[selectedRun.status]?.tone as HmsTone}>
                  {PAYROLL_RUN_STATUS_META[selectedRun.status]?.label}
                </HmsBadge>
              </div>
              <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                Period: {selectedRun.period.label} | Total Gross: {fmtINR(selectedRun.totalGross)} | Net Disbursed: {fmtINR(selectedRun.totalNetPayable)}
              </div>
            </div>
            <HmsButton size="sm" variant="secondary" onClick={() => setSelectedRun(null)}>
              <X size={14} /> Close View
            </HmsButton>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-color)', color: 'var(--text-secondary)', textAlign: 'left' }}>
                  <th style={{ padding: '8px 10px' }}>Payslip #</th>
                  <th style={{ padding: '8px 10px' }}>Staff</th>
                  <th style={{ padding: '8px 10px' }}>Attendance / LOP</th>
                  <th style={{ padding: '8px 10px' }}>Gross Earned</th>
                  <th style={{ padding: '8px 10px' }}>Statutory Deductions</th>
                  <th style={{ padding: '8px 10px' }}>Net Salary</th>
                  <th style={{ padding: '8px 10px' }}>Disbursement</th>
                  <th style={{ padding: '8px 10px', textAlign: 'right' }}>Slip</th>
                </tr>
              </thead>
              <tbody>
                {selectedRun.payslips?.map(ps => (
                  <tr key={ps.id} style={{ borderBottom: '1px solid var(--border-color)' }}>
                    <td style={{ padding: '8px 10px', fontWeight: 600 }}>{ps.payslipNumber}</td>
                    <td style={{ padding: '8px 10px' }}>
                      <div>{ps.workerName}</div>
                      <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>{ps.workerCode} • {ps.department}</div>
                    </td>
                    <td style={{ padding: '8px 10px', fontSize: '12px' }}>
                      <div>Attended: {ps.attendedDays} / {ps.workingDays}d</div>
                      {Number(ps.lopDays) > 0 && (
                        <span style={{ color: '#dc2626', fontWeight: 600 }}>
                          LOP: {ps.lopDays}d (-{fmtINR(ps.earningsBreakdown?.lopDeduction || 0)})
                        </span>
                      )}
                    </td>
                    <td style={{ padding: '8px 10px' }}>{fmtINR(ps.grossEarnings)}</td>
                    <td style={{ padding: '8px 10px', color: '#dc2626', fontSize: '12px' }}>
                      <div>EPF: {fmtINR(ps.deductionsBreakdown?.epf || 0)}</div>
                      {Number(ps.deductionsBreakdown?.professionalTax || 0) > 0 && <div>PT: {fmtINR(ps.deductionsBreakdown.professionalTax)}</div>}
                    </td>
                    <td style={{ padding: '8px 10px', fontWeight: 600, color: '#059669' }}>
                      {fmtINR(ps.netSalary)}
                    </td>
                    <td style={{ padding: '8px 10px' }}>
                      <HmsBadge tone={ps.paymentStatus === 'DISBURSED' ? 'green' : 'amber'}>
                        {ps.paymentStatus}
                      </HmsBadge>
                    </td>
                    <td style={{ padding: '8px 10px', textAlign: 'right' }}>
                      <HmsButton size="sm" variant="secondary" onClick={() => setSelectedPayslip(ps)}>
                        <FileText size={13} /> View Slip
                      </HmsButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {dialogs}
    </div>
  );
};
