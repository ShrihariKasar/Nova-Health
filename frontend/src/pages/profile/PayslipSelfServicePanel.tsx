import React, { useEffect, useState } from 'react';
import {
  Banknote, Calendar, CheckCircle2, ChevronRight, DollarSign, Download, Eye, FileText,
  Lock, Printer, RefreshCw, ShieldCheck, Wallet, X
} from 'lucide-react';
import { hrService } from '../../services/hrService';
import type { WorkerPayslip } from '../../services/hrService';
import { brandName } from '../../components/onboarding/useHospitalBrand';

interface PayslipSelfServicePanelProps {
  onShowToast: (message: string) => void;
}

const fmtINR = (val: string | number) =>
  `₹${Number(val || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const PayslipSelfServicePanel: React.FC<PayslipSelfServicePanelProps> = ({ onShowToast }) => {
  const [loading, setLoading] = useState(true);
  const [payslips, setPayslips] = useState<WorkerPayslip[]>([]);
  const [selectedSlip, setSelectedSlip] = useState<WorkerPayslip | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchPayslips = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await hrService.myPayslips();
      setPayslips(data);
    } catch (err: unknown) {
      setError('Unable to load payslips.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPayslips();
  }, []);

  const totalNet = payslips.reduce((sum, p) => sum + Number(p.netSalary || 0), 0);
  const totalEPF = payslips.reduce((sum, p) => sum + Number(p.deductionsBreakdown?.epf || 0), 0);
  const latestSlip = payslips[0];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Overview Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px' }}>
        <div style={{ backgroundColor: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '16px' }}>
          <div style={{ fontSize: '12px', fontWeight: 600, color: '#64748b' }}>TOTAL TAKE-HOME CREDITED</div>
          <div style={{ fontSize: '20px', fontWeight: 700, color: '#059669', marginTop: '6px' }}>
            {fmtINR(totalNet)}
          </div>
          <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>Across {payslips.length} payroll cycles</div>
        </div>

        <div style={{ backgroundColor: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '16px' }}>
          <div style={{ fontSize: '12px', fontWeight: 600, color: '#64748b' }}>LATEST MONTH NET</div>
          <div style={{ fontSize: '20px', fontWeight: 700, color: '#2563eb', marginTop: '6px' }}>
            {latestSlip ? fmtINR(latestSlip.netSalary) : '—'}
          </div>
          <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
            {latestSlip ? `Period: ${latestSlip.period}` : 'No slips issued'}
          </div>
        </div>

        <div style={{ backgroundColor: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '16px' }}>
          <div style={{ fontSize: '12px', fontWeight: 600, color: '#64748b' }}>EPF RETIREMENT SAVINGS</div>
          <div style={{ fontSize: '20px', fontWeight: 700, color: '#7c3aed', marginTop: '6px' }}>
            {fmtINR(totalEPF)}
          </div>
          <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>Employee 12% contribution ledger</div>
        </div>
      </div>

      {/* Main List */}
      <div style={{ backgroundColor: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '20px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 600, color: '#1e293b' }}>
              Monthly Salary Slips &amp; Tax Statements
            </h3>
            <p style={{ margin: '2px 0 0 0', fontSize: '13px', color: '#64748b' }}>
              Itemized statements issued and disbursed by {brandName('North Hospital')} Accounts
            </p>
          </div>
          <button
            onClick={fetchPayslips}
            disabled={loading}
            style={{
              display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 12px',
              backgroundColor: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '6px',
              fontSize: '13px', cursor: 'pointer', color: '#475569'
            }}
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>
        </div>

        {error && (
          <div style={{ padding: '12px', backgroundColor: '#fef2f2', border: '1px solid #fecaca', borderRadius: '8px', color: '#dc2626', fontSize: '13px' }}>
            {error}
          </div>
        )}

        {loading ? (
          <div style={{ textAlign: 'center', padding: '40px', color: '#94a3b8' }}>Loading your payslips...</div>
        ) : payslips.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '40px', color: '#94a3b8' }}>
            <FileText size={40} style={{ margin: '0 auto 12px', color: '#cbd5e1' }} />
            <div style={{ fontWeight: 600, color: '#475569' }}>No payslips published yet</div>
            <div style={{ fontSize: '13px', marginTop: '4px' }}>
              Your itemized monthly statements will appear here once the accounting cycle is finalized and posted.
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {payslips.map(ps => (
              <div
                key={ps.id}
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                  padding: '14px 18px', border: '1px solid #f1f5f9', borderRadius: '8px',
                  backgroundColor: '#f8fafc', flexWrap: 'wrap', gap: '12px'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                  <div style={{
                    width: '40px', height: '40px', borderRadius: '8px', backgroundColor: '#eff6ff',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#2563eb'
                  }}>
                    <FileText size={20} />
                  </div>
                  <div>
                    <div style={{ fontWeight: 600, color: '#1e293b' }}>
                      {ps.period} Statement ({ps.payslipNumber})
                    </div>
                    <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                      Attended: {ps.attendedDays} / {ps.workingDays}d
                      {Number(ps.lopDays) > 0 && <span style={{ color: '#dc2626', marginLeft: '6px' }}>• LOP: {ps.lopDays}d</span>}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '20px' }}>
                  <div>
                    <div style={{ fontSize: '11px', color: '#64748b', textTransform: 'uppercase' }}>Gross Earned</div>
                    <div style={{ fontSize: '14px', fontWeight: 600, color: '#1e293b' }}>{fmtINR(ps.grossEarnings)}</div>
                  </div>

                  <div>
                    <div style={{ fontSize: '11px', color: '#64748b', textTransform: 'uppercase' }}>Deductions</div>
                    <div style={{ fontSize: '14px', fontWeight: 600, color: '#dc2626' }}>{fmtINR(ps.totalDeductions)}</div>
                  </div>

                  <div>
                    <div style={{ fontSize: '11px', color: '#047857', textTransform: 'uppercase' }}>Net Take-Home</div>
                    <div style={{ fontSize: '15px', fontWeight: 700, color: '#059669' }}>{fmtINR(ps.netSalary)}</div>
                  </div>

                  <button
                    onClick={() => setSelectedSlip(ps)}
                    style={{
                      display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 14px',
                      backgroundColor: '#2563eb', border: 'none', borderRadius: '6px',
                      color: '#ffffff', fontSize: '12px', fontWeight: 600, cursor: 'pointer'
                    }}
                  >
                    <Eye size={13} />
                    <span>View Slip</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Slip Details Modal */}
      {selectedSlip && (
        <div style={{
          position: 'fixed', inset: 0, backgroundColor: 'rgba(0, 0, 0, 0.5)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '20px'
        }}>
          <div style={{
            backgroundColor: '#ffffff', borderRadius: '14px', width: '100%', maxWidth: '640px',
            maxHeight: '90vh', overflowY: 'auto', padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid #e2e8f0', paddingBottom: '12px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: '#1e293b' }}>
                  {brandName('North Hospital')} Payslip: {selectedSlip.period}
                </h3>
                <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                  Voucher No: {selectedSlip.payslipNumber} | Employee: {selectedSlip.workerName} ({selectedSlip.workerCode})
                </div>
              </div>
              <button
                onClick={() => setSelectedSlip(null)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b' }}
              >
                <X size={20} />
              </button>
            </div>

            {/* Attendance Strip */}
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 14px', backgroundColor: '#f8fafc', borderRadius: '8px', fontSize: '13px' }}>
              <span>Working Days: <strong>{selectedSlip.workingDays}</strong></span>
              <span>Attended: <strong>{selectedSlip.attendedDays}d</strong></span>
              <span>Paid Leaves: <strong>{selectedSlip.paidLeaveDays}d</strong></span>
              <span>LOP: <strong style={{ color: Number(selectedSlip.lopDays) > 0 ? '#dc2626' : 'inherit' }}>{selectedSlip.lopDays}d</strong></span>
            </div>

            {/* Itemized Grid */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '16px' }}>
              {/* Earnings */}
              <div style={{ border: '1px solid #e2e8f0', borderRadius: '8px', padding: '14px' }}>
                <h4 style={{ margin: '0 0 10px 0', fontSize: '13px', fontWeight: 700, color: '#059669', textTransform: 'uppercase' }}>
                  Earnings (₹)
                </h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '13px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Basic Pay:</span> <span>{fmtINR(selectedSlip.earningsBreakdown?.basicPay || 0)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>House Rent Allowance:</span> <span>{fmtINR(selectedSlip.earningsBreakdown?.hra || 0)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Special Allowance:</span> <span>{fmtINR(selectedSlip.earningsBreakdown?.specialAllowance || 0)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Conveyance Allowance:</span> <span>{fmtINR(selectedSlip.earningsBreakdown?.conveyanceAllowance || 0)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Medical Allowance:</span> <span>{fmtINR(selectedSlip.earningsBreakdown?.medicalAllowance || 0)}</span>
                  </div>
                  {Number(selectedSlip.earningsBreakdown?.lopDeduction) > 0 && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', color: '#dc2626', fontWeight: 600 }}>
                      <span>LOP Absence Adj:</span> <span>-{fmtINR(selectedSlip.earningsBreakdown.lopDeduction)}</span>
                    </div>
                  )}
                  <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: '6px', marginTop: '4px', fontWeight: 700, display: 'flex', justifyContent: 'space-between' }}>
                    <span>Total Gross:</span> <span style={{ color: '#059669' }}>{fmtINR(selectedSlip.grossEarnings)}</span>
                  </div>
                </div>
              </div>

              {/* Deductions */}
              <div style={{ border: '1px solid #e2e8f0', borderRadius: '8px', padding: '14px' }}>
                <h4 style={{ margin: '0 0 10px 0', fontSize: '13px', fontWeight: 700, color: '#dc2626', textTransform: 'uppercase' }}>
                  Deductions (₹)
                </h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '13px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Provident Fund (EPF):</span> <span>{fmtINR(selectedSlip.deductionsBreakdown?.epf || 0)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>State Insurance (ESI):</span> <span>{fmtINR(selectedSlip.deductionsBreakdown?.esi || 0)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Professional Tax (PT):</span> <span>{fmtINR(selectedSlip.deductionsBreakdown?.professionalTax || 0)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>TDS Withholding:</span> <span>{fmtINR(selectedSlip.deductionsBreakdown?.tds || 0)}</span>
                  </div>
                  {Number(selectedSlip.deductionsBreakdown?.clearanceDuesRecovery) > 0 && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', color: '#dc2626', fontWeight: 600 }}>
                      <span>Clearance Dues:</span> <span>{fmtINR(selectedSlip.deductionsBreakdown.clearanceDuesRecovery)}</span>
                    </div>
                  )}
                  <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: '6px', marginTop: '4px', fontWeight: 700, display: 'flex', justifyContent: 'space-between' }}>
                    <span>Total Deductions:</span> <span style={{ color: '#dc2626' }}>{fmtINR(selectedSlip.totalDeductions)}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Net Take-Home Highlight */}
            <div style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              backgroundColor: '#ecfdf5', border: '1px solid #a7f3d0', padding: '16px', borderRadius: '8px'
            }}>
              <div>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#065f46', textTransform: 'uppercase' }}>Net Salary Credited</div>
                <div style={{ fontSize: '11px', color: '#047857' }}>Payment Status: {selectedSlip.paymentStatus}</div>
              </div>
              <div style={{ fontSize: '24px', fontWeight: 800, color: '#047857' }}>
                {fmtINR(selectedSlip.netSalary)}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button
                onClick={() => {
                  window.print();
                }}
                style={{
                  display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 16px',
                  backgroundColor: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '6px',
                  fontSize: '13px', fontWeight: 600, color: '#475569', cursor: 'pointer'
                }}
              >
                <Printer size={14} />
                <span>Print Statement</span>
              </button>
              <button
                onClick={() => setSelectedSlip(null)}
                style={{
                  padding: '8px 16px', backgroundColor: '#2563eb', border: 'none',
                  borderRadius: '6px', fontSize: '13px', fontWeight: 600, color: '#ffffff', cursor: 'pointer'
                }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
