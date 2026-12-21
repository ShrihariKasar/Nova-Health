import React, { useEffect, useState, useMemo } from 'react';
import {
  Calendar,
  Clock,
  FileText,
  Upload,
  Plus,
  AlertTriangle,
  FileCheck,
  Download,
  AlertCircle,
  CalendarDays,
  RefreshCw,
  Info,
  Award,
  Banknote,
  LogOut,
  Sparkles,
  X
} from 'lucide-react';
import { AttendanceSelfServicePanel } from './AttendanceSelfServicePanel';
import { CredentialsSelfServicePanel } from './CredentialsSelfServicePanel';
import { ResignationSelfServicePanel } from './ResignationSelfServicePanel';
import { PayslipSelfServicePanel } from './PayslipSelfServicePanel';
import { AppraisalTrainingSelfServicePanel } from './AppraisalTrainingSelfServicePanel';
import {
  hrService,
  serverMessage,
  DOCUMENT_KINDS,
  SelfServiceSummary,
  LeaveBalance,
  SelfServiceLeaveRequest,
  HospitalHoliday,
  WorkerDocument
} from '../../services/hrService';

interface SelfServicePortalProps {
  onShowToast: (message: string) => void;
}

const LEAVE_TYPE_COLORS: Record<string, { bg: string; text: string; border: string; bar: string }> = {
  CASUAL: { bg: '#eff6ff', text: '#1d4ed8', border: '#bfdbfe', bar: '#2563eb' },
  SICK: { bg: '#f5f3ff', text: '#6d28d9', border: '#ddd6fe', bar: '#7c3aed' },
  EARNED: { bg: '#ecfdf5', text: '#047857', border: '#a7f3d0', bar: '#10b981' },
  MATERNITY: { bg: '#fff1f2', text: '#be123c', border: '#fecdd3', bar: '#f43f5e' },
  PATERNITY: { bg: '#f0fdfa', text: '#0f766e', border: '#99f6e4', bar: '#14b8a6' },
  COMPENSATORY: { bg: '#eef2ff', text: '#4338ca', border: '#c7d2fe', bar: '#4f46e5' },
  UNPAID: { bg: '#fffbeb', text: '#b45309', border: '#fde68a', bar: '#f59e0b' },
};

export const SelfServicePortal: React.FC<SelfServicePortalProps> = ({ onShowToast }) => {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [summary, setSummary] = useState<SelfServiceSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [portalTab, setPortalTab] = useState<'LEAVE' | 'ATTENDANCE' | 'CREDENTIALS' | 'PAYSLIPS' | 'RESIGNATION' | 'APPRAISALS_TRAINING'>('LEAVE');

  // Modals state
  const [isApplyModalOpen, setIsApplyModalOpen] = useState(false);
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [withdrawingId, setWithdrawingId] = useState<string | null>(null);

  // Apply form state
  const [selectedTypeCode, setSelectedTypeCode] = useState<string>('CASUAL');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [reason, setReason] = useState<string>('');
  const [isPolicyException, setIsPolicyException] = useState<boolean>(false);
  const [applyDocument, setApplyDocument] = useState<File | null>(null);
  const [applySubmitting, setApplySubmitting] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);

  // Upload document form state
  const [uploadKind, setUploadKind] = useState<string>('IDENTITY_PROOF');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadNotes, setUploadNotes] = useState<string>('');
  const [uploadSubmitting, setUploadSubmitting] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const fetchSummary = async (showLoading = true) => {
    if (showLoading) setLoading(true);
    setError(null);
    try {
      const data = await hrService.mySummary();
      setSummary(data);
    } catch (err) {
      setError(serverMessage(err, 'Failed to load self-service profile and leave balances.'));
    } finally {
      if (showLoading) setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchSummary();
  }, []);

  const handleRefresh = () => {
    setRefreshing(true);
    fetchSummary(false);
  };

  // Selected leave balance
  const currentBalance = useMemo(() => {
    if (!summary?.balances) return null;
    return summary.balances.find((b) => b.code === selectedTypeCode) || null;
  }, [summary, selectedTypeCode]);

  // Live working days calculation
  const calculatedWorkingDays = useMemo(() => {
    if (!fromDate || !toDate) return 0;
    const start = new Date(fromDate);
    const end = new Date(toDate);
    if (end < start) return 0;

    const holidayDates = new Set(summary?.holidays.map((h) => h.date) || []);
    let count = 0;
    const cur = new Date(start);
    while (cur <= end) {
      const dayOfWeek = cur.getDay(); // 0 is Sunday
      const dateStr = cur.toISOString().split('T')[0];
      if (dayOfWeek !== 0 && !holidayDates.has(dateStr)) {
        count += 1;
      }
      cur.setDate(cur.getDate() + 1);
    }
    return count;
  }, [fromDate, toDate, summary?.holidays]);

  // Exceeds balance check
  const exceedsBalance = useMemo(() => {
    if (!currentBalance) return false;
    if (currentBalance.code === 'UNPAID') return false;
    return calculatedWorkingDays > currentBalance.available;
  }, [currentBalance, calculatedWorkingDays]);

  // Auto-sync policy exception flag when days exceed balance
  useEffect(() => {
    if (exceedsBalance) {
      setIsPolicyException(true);
    }
  }, [exceedsBalance]);

  // Handle Apply Submission
  const handleApplySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fromDate || !toDate) {
      setApplyError('Please choose both start and end dates.');
      return;
    }
    if (new Date(toDate) < new Date(fromDate)) {
      setApplyError('End date cannot precede start date.');
      return;
    }
    if (calculatedWorkingDays <= 0) {
      setApplyError('The selected dates contain no working days (e.g. falling entirely on Sundays/holidays).');
      return;
    }
    if (!reason.trim()) {
      setApplyError('Please provide a reason for the leave application.');
      return;
    }

    setApplySubmitting(true);
    setApplyError(null);
    try {
      await hrService.applyLeave({
        leaveTypeCode: selectedTypeCode,
        start: fromDate,
        end: toDate,
        reason: reason.trim(),
        isException: isPolicyException,
        document: applyDocument || undefined,
      });
      onShowToast('Leave request submitted successfully.');
      setIsApplyModalOpen(false);
      setFromDate('');
      setToDate('');
      setReason('');
      setIsPolicyException(false);
      setApplyDocument(null);
      await fetchSummary(false);
    } catch (err) {
      setApplyError(serverMessage(err, 'Failed to submit leave application.'));
    } finally {
      setApplySubmitting(false);
    }
  };

  // Handle Leave Withdrawal
  const handleWithdraw = async (requestId: string) => {
    if (!window.confirm('Are you sure you want to withdraw this leave request? Any reserved quota will be returned to your balance.')) {
      return;
    }
    setWithdrawingId(requestId);
    try {
      const res = await hrService.withdrawLeave(requestId);
      onShowToast(res.message || 'Leave request withdrawn.');
      await fetchSummary(false);
    } catch (err) {
      onShowToast(serverMessage(err, 'Could not withdraw leave request.'));
    } finally {
      setWithdrawingId(null);
    }
  };

  // Handle Document Upload
  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadFile) {
      setUploadError('Please select a file to upload.');
      return;
    }
    setUploadSubmitting(true);
    setUploadError(null);
    try {
      await hrService.uploadMyDocument(uploadFile, uploadKind, uploadNotes);
      onShowToast('Document uploaded to your employee vault.');
      setIsUploadModalOpen(false);
      setUploadFile(null);
      setUploadNotes('');
      await fetchSummary(false);
    } catch (err) {
      setUploadError(serverMessage(err, 'Failed to upload document.'));
    } finally {
      setUploadSubmitting(false);
    }
  };

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  if (loading) {
    return (
      <div style={{ padding: '60px 0', textAlign: 'center', color: '#64748b' }}>
        <RefreshCw size={32} style={{ margin: '0 auto 12px', animation: 'spin 1s linear infinite' }} />
        <div style={{ fontSize: '15px', fontWeight: 500 }}>Loading your self-service record and leave ledger…</div>
      </div>
    );
  }

  if (error) {
    return (
      <div
        style={{
          padding: '24px',
          backgroundColor: '#fef2f2',
          border: '1px solid #fecaca',
          borderRadius: '12px',
          color: '#b91c1c',
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
        }}
      >
        <AlertTriangle size={24} style={{ flexShrink: 0 }} />
        <div style={{ flex: 1 }}>{error}</div>
        <button
          onClick={() => fetchSummary()}
          style={{
            padding: '8px 16px',
            backgroundColor: '#ffffff',
            border: '1px solid #f87171',
            borderRadius: '6px',
            color: '#b91c1c',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '28px' }}>
      {/* Top Banner & Action Row */}
      <div
        style={{
          backgroundColor: '#ffffff',
          border: '1px solid #e5e7eb',
          borderRadius: '16px',
          padding: '24px 28px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '20px',
          flexWrap: 'wrap',
          boxShadow: '0 1px 3px rgba(0, 0, 0, 0.05)',
        }}
      >
        <div>
          <h2 style={{ fontSize: '20px', fontWeight: 700, color: '#0f172a', margin: '0 0 6px 0' }}>
            Leave & Employee Self-Service
          </h2>
          <p style={{ fontSize: '13px', color: '#64748b', margin: 0 }}>
            Authoritative balances, leave application routing, hospital holiday schedule, and permitted proof vault.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <button
            onClick={handleRefresh}
            disabled={refreshing}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 14px',
              backgroundColor: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: '8px',
              fontSize: '13px',
              fontWeight: 600,
              color: '#334155',
              cursor: refreshing ? 'not-allowed' : 'pointer',
            }}
            title="Refresh balances & requests"
          >
            <RefreshCw size={15} style={{ animation: refreshing ? 'spin 1s linear infinite' : 'none' }} />
            <span>Refresh</span>
          </button>

          <button
            onClick={() => setIsUploadModalOpen(true)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 16px',
              backgroundColor: '#ffffff',
              border: '1px solid #cbd5e1',
              borderRadius: '8px',
              fontSize: '13px',
              fontWeight: 600,
              color: '#334155',
              cursor: 'pointer',
            }}
          >
            <Upload size={15} color="#475569" />
            <span>Upload Document</span>
          </button>

          <button
            onClick={() => setIsApplyModalOpen(true)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 18px',
              backgroundColor: '#2563eb',
              border: 'none',
              borderRadius: '8px',
              fontSize: '13px',
              fontWeight: 600,
              color: '#ffffff',
              cursor: 'pointer',
              boxShadow: '0 2px 4px rgba(37, 99, 235, 0.2)',
            }}
          >
            <Plus size={16} />
            <span>Apply for Leave</span>
          </button>
        </div>
      </div>

      {/* Subtab Navigation Bar */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <button
          onClick={() => setPortalTab('LEAVE')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '9px 18px',
            borderRadius: '10px',
            fontSize: '13px',
            fontWeight: 700,
            border: portalTab === 'LEAVE' ? '1px solid #2563eb' : '1px solid #e2e8f0',
            backgroundColor: portalTab === 'LEAVE' ? '#eff6ff' : '#ffffff',
            color: portalTab === 'LEAVE' ? '#1d4ed8' : '#64748b',
            cursor: 'pointer',
            transition: 'all 0.15s ease',
          }}
        >
          <Calendar size={16} />
          <span>Leave & Entitlements</span>
        </button>

        <button
          onClick={() => setPortalTab('ATTENDANCE')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '9px 18px',
            borderRadius: '10px',
            fontSize: '13px',
            fontWeight: 700,
            border: portalTab === 'ATTENDANCE' ? '1px solid #2563eb' : '1px solid #e2e8f0',
            backgroundColor: portalTab === 'ATTENDANCE' ? '#eff6ff' : '#ffffff',
            color: portalTab === 'ATTENDANCE' ? '#1d4ed8' : '#64748b',
            cursor: 'pointer',
            transition: 'all 0.15s ease',
          }}
        >
          <Clock size={16} />
          <span>Attendance & Shift Terminal</span>
        </button>

        <button
          onClick={() => setPortalTab('CREDENTIALS')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '9px 18px',
            borderRadius: '10px',
            fontSize: '13px',
            fontWeight: 700,
            border: portalTab === 'CREDENTIALS' ? '1px solid #2563eb' : '1px solid #e2e8f0',
            backgroundColor: portalTab === 'CREDENTIALS' ? '#eff6ff' : '#ffffff',
            color: portalTab === 'CREDENTIALS' ? '#1d4ed8' : '#64748b',
            cursor: 'pointer',
            transition: 'all 0.15s ease',
          }}
        >
          <Award size={16} />
          <span>Licences &amp; Credentials</span>
        </button>

        <button
          onClick={() => setPortalTab('PAYSLIPS')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '9px 18px',
            borderRadius: '10px',
            fontSize: '13px',
            fontWeight: 700,
            border: portalTab === 'PAYSLIPS' ? '1px solid #059669' : '1px solid #e2e8f0',
            backgroundColor: portalTab === 'PAYSLIPS' ? '#ecfdf5' : '#ffffff',
            color: portalTab === 'PAYSLIPS' ? '#047857' : '#64748b',
            cursor: 'pointer',
            transition: 'all 0.15s ease',
          }}
        >
          <Banknote size={16} />
          <span>Salary Slips &amp; Tax</span>
        </button>

        <button
          onClick={() => setPortalTab('RESIGNATION')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '9px 18px',
            borderRadius: '10px',
            fontSize: '13px',
            fontWeight: 700,
            border: portalTab === 'RESIGNATION' ? '1px solid #dc2626' : '1px solid #e2e8f0',
            backgroundColor: portalTab === 'RESIGNATION' ? '#fef2f2' : '#ffffff',
            color: portalTab === 'RESIGNATION' ? '#b91c1c' : '#64748b',
            cursor: 'pointer',
            transition: 'all 0.15s ease',
          }}
        >
          <LogOut size={16} />
          <span>Resignation &amp; Clearance</span>
        </button>

        <button
          onClick={() => setPortalTab('APPRAISALS_TRAINING')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '9px 18px',
            borderRadius: '10px',
            fontSize: '13px',
            fontWeight: 700,
            border: portalTab === 'APPRAISALS_TRAINING' ? '1px solid #7c3aed' : '1px solid #e2e8f0',
            backgroundColor: portalTab === 'APPRAISALS_TRAINING' ? '#faf5ff' : '#ffffff',
            color: portalTab === 'APPRAISALS_TRAINING' ? '#6d28d9' : '#64748b',
            cursor: 'pointer',
            transition: 'all 0.15s ease',
          }}
        >
          <Sparkles size={16} />
          <span>Appraisals &amp; CME Training</span>
        </button>
      </div>

      {portalTab === 'ATTENDANCE' && (
        <AttendanceSelfServicePanel onShowToast={onShowToast} />
      )}

      {portalTab === 'CREDENTIALS' && (
        <CredentialsSelfServicePanel onShowToast={onShowToast} />
      )}

      {portalTab === 'PAYSLIPS' && (
        <PayslipSelfServicePanel onShowToast={onShowToast} />
      )}

      {portalTab === 'RESIGNATION' && (
        <ResignationSelfServicePanel workerId={summary?.worker?.id} onShowToast={onShowToast} />
      )}

      {portalTab === 'APPRAISALS_TRAINING' && (
        <AppraisalTrainingSelfServicePanel onShowToast={onShowToast} />
      )}

      {portalTab === 'LEAVE' && (
        <>
          {/* Leave Balance Gauges Cards */}
          <div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
          <div style={{ fontSize: '15px', fontWeight: 700, color: '#1e293b' }}>
            Leave Quota & Balance Ledger ({new Date().getFullYear()})
          </div>
          <div style={{ fontSize: '12px', color: '#64748b' }}>
            Reset Cycle: Annual (Jan 1) · Working days exclude Sundays & Observed Holidays
          </div>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
            gap: '16px',
          }}
        >
          {summary?.balances.map((b) => {
            const theme = LEAVE_TYPE_COLORS[b.code] || {
              bg: '#f8fafc',
              text: '#334155',
              border: '#e2e8f0',
              bar: '#64748b',
            };
            const totalAllocated = b.allocated + b.carryForward;
            const pctUsed = totalAllocated > 0 ? Math.min(100, Math.round(((b.used + b.pending) / totalAllocated) * 100)) : 0;

            return (
              <div
                key={b.code}
                style={{
                  backgroundColor: '#ffffff',
                  border: `1px solid ${theme.border}`,
                  borderRadius: '14px',
                  padding: '18px 20px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                  boxShadow: '0 1px 2px rgba(0, 0, 0, 0.04)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
                  <div>
                    <span
                      style={{
                        fontSize: '11px',
                        fontWeight: 700,
                        backgroundColor: theme.bg,
                        color: theme.text,
                        padding: '2px 8px',
                        borderRadius: '6px',
                        letterSpacing: '0.04em',
                      }}
                    >
                      {b.code}
                    </span>
                    <div style={{ fontSize: '14px', fontWeight: 700, color: '#0f172a', marginTop: '6px' }}>
                      {b.name}
                    </div>
                  </div>
                  <span style={{ fontSize: '11px', color: '#64748b', textAlign: 'right' }}>
                    {b.code === 'EARNED' ? '1.25 d/mo' : 'Upfront'}
                  </span>
                </div>

                <div>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
                    <span style={{ fontSize: '28px', fontWeight: 800, color: '#0f172a', letterSpacing: '-0.02em' }}>
                      {b.available}
                    </span>
                    <span style={{ fontSize: '13px', fontWeight: 500, color: '#64748b' }}>days available</span>
                  </div>

                  {/* Progress bar */}
                  <div
                    style={{
                      width: '100%',
                      height: '6px',
                      backgroundColor: '#f1f5f9',
                      borderRadius: '999px',
                      marginTop: '8px',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        width: `${pctUsed}%`,
                        height: '100%',
                        backgroundColor: theme.bar,
                        borderRadius: '999px',
                        transition: 'width 0.3s ease',
                      }}
                    />
                  </div>
                </div>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    fontSize: '11px',
                    color: '#64748b',
                    borderTop: '1px solid #f1f5f9',
                    paddingTop: '10px',
                  }}
                >
                  <span>Allocated: <strong>{b.allocated}</strong></span>
                  {b.pending > 0 && <span style={{ color: '#d97706' }}>Pending: <strong>{b.pending}</strong></span>}
                  <span>Used: <strong>{b.used}</strong></span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Main Grid: My Requests + Documents & Holidays */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 340px', gap: '24px' }}>
        {/* Left Column: Requests & Documents */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          {/* Section: My Leave Applications */}
          <div
            style={{
              backgroundColor: '#ffffff',
              border: '1px solid #e5e7eb',
              borderRadius: '16px',
              padding: '24px',
              boxShadow: '0 1px 3px rgba(0, 0, 0, 0.05)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '18px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '8px',
                    backgroundColor: '#eff6ff',
                    color: '#2563eb',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <CalendarDays size={18} />
                </div>
                <div>
                  <h3 style={{ fontSize: '16px', fontWeight: 700, color: '#0f172a', margin: 0 }}>
                    My Leave Requests
                  </h3>
                  <p style={{ fontSize: '12px', color: '#64748b', margin: '2px 0 0 0' }}>
                    Track approval status, policy escalations, and withdraw pending requests
                  </p>
                </div>
              </div>
            </div>

            {(!summary?.leaveRequests || summary.leaveRequests.length === 0) ? (
              <div style={{ padding: '36px 20px', textAlign: 'center', color: '#64748b', backgroundColor: '#f8fafc', borderRadius: '12px' }}>
                <Calendar size={28} style={{ color: '#94a3b8', margin: '0 auto 8px' }} />
                <div style={{ fontSize: '14px', fontWeight: 600, color: '#334155' }}>No leave applications yet</div>
                <div style={{ fontSize: '12px', marginTop: '4px' }}>
                  Click "+ Apply for Leave" above to request time off.
                </div>
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid #e2e8f0', color: '#64748b', fontSize: '11px', textTransform: 'uppercase' }}>
                      <th style={{ padding: '10px 12px', fontWeight: 600 }}>Type</th>
                      <th style={{ padding: '10px 12px', fontWeight: 600 }}>Dates</th>
                      <th style={{ padding: '10px 12px', fontWeight: 600 }}>Days</th>
                      <th style={{ padding: '10px 12px', fontWeight: 600 }}>Status</th>
                      <th style={{ padding: '10px 12px', fontWeight: 600 }}>Reason & Decision</th>
                      <th style={{ padding: '10px 12px', fontWeight: 600, textAlign: 'right' }}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.leaveRequests.map((r) => {
                      const isPending = r.status === 'PENDING';
                      const isApproved = r.status === 'APPROVED';
                      const isRejected = r.status === 'REJECTED';

                      const statusBadge = isApproved
                        ? { bg: '#f0fdf4', text: '#16a34a', border: '#bbf7d0', label: 'APPROVED' }
                        : isRejected
                        ? { bg: '#fef2f2', text: '#dc2626', border: '#fecaca', label: 'REJECTED' }
                        : isPending
                        ? { bg: '#fffbeb', text: '#d97706', border: '#fde68a', label: 'PENDING' }
                        : { bg: '#f1f5f9', text: '#64748b', border: '#cbd5e1', label: r.status };

                      return (
                        <tr key={r.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                          <td style={{ padding: '12px', fontWeight: 600, color: '#0f172a' }}>
                            <div>{r.leaveTypeName || 'Leave'}</div>
                            <div style={{ fontSize: '11px', color: '#64748b' }}>{r.leaveTypeCode}</div>
                          </td>
                          <td style={{ padding: '12px', color: '#334155', whiteSpace: 'nowrap' }}>
                            <div>{r.start}</div>
                            <div style={{ fontSize: '11px', color: '#64748b' }}>to {r.end}</div>
                          </td>
                          <td style={{ padding: '12px', fontWeight: 700, color: '#0f172a' }}>
                            {r.daysCount} d
                          </td>
                          <td style={{ padding: '12px' }}>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' }}>
                              <span
                                style={{
                                  fontSize: '11px',
                                  fontWeight: 700,
                                  backgroundColor: statusBadge.bg,
                                  color: statusBadge.text,
                                  border: `1px solid ${statusBadge.border}`,
                                  borderRadius: '6px',
                                  padding: '2px 8px',
                                }}
                              >
                                {statusBadge.label}
                              </span>

                              {r.isPolicyException && (
                                <span
                                  style={{
                                    fontSize: '10px',
                                    fontWeight: 700,
                                    backgroundColor: '#fff1f2',
                                    color: '#be123c',
                                    border: '1px solid #fecdd3',
                                    borderRadius: '4px',
                                    padding: '1px 6px',
                                  }}
                                  title="Requested beyond standard quota; reviewed by HR Admin"
                                >
                                  POLICY EXCEPTION
                                </span>
                              )}

                              {r.hrEscalated && !r.isPolicyException && (
                                <span
                                  style={{
                                    fontSize: '10px',
                                    fontWeight: 700,
                                    backgroundColor: '#fef3c7',
                                    color: '#92400e',
                                    borderRadius: '4px',
                                    padding: '1px 6px',
                                  }}
                                  title="Escalated to HR Admin"
                                >
                                  ESCALATED TO HR
                                </span>
                              )}
                            </div>
                          </td>
                          <td style={{ padding: '12px', maxWidth: '240px' }}>
                            <div style={{ color: '#334155', fontSize: '12px', lineHeight: 1.4 }}>
                              "{r.reason}"
                            </div>
                            {r.decisionNote && (
                              <div style={{ fontSize: '11px', color: '#047857', marginTop: '4px', fontStyle: 'italic' }}>
                                Decision note: {r.decisionNote}
                              </div>
                            )}
                          </td>
                          <td style={{ padding: '12px', textAlign: 'right' }}>
                            {isPending && (
                              <button
                                onClick={() => handleWithdraw(r.id)}
                                disabled={withdrawingId === r.id}
                                style={{
                                  padding: '4px 10px',
                                  backgroundColor: '#ffffff',
                                  border: '1px solid #fca5a5',
                                  borderRadius: '6px',
                                  fontSize: '12px',
                                  fontWeight: 600,
                                  color: '#dc2626',
                                  cursor: withdrawingId === r.id ? 'not-allowed' : 'pointer',
                                }}
                              >
                                {withdrawingId === r.id ? 'Withdrawing…' : 'Withdraw'}
                              </button>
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

          {/* Section: My Documents Vault */}
          <div
            style={{
              backgroundColor: '#ffffff',
              border: '1px solid #e5e7eb',
              borderRadius: '16px',
              padding: '24px',
              boxShadow: '0 1px 3px rgba(0, 0, 0, 0.05)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '18px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '8px',
                    backgroundColor: '#ecfdf5',
                    color: '#059669',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <FileCheck size={18} />
                </div>
                <div>
                  <h3 style={{ fontSize: '16px', fontWeight: 700, color: '#0f172a', margin: 0 }}>
                    My Permitted Proofs & Certificates
                  </h3>
                  <p style={{ fontSize: '12px', color: '#64748b', margin: '2px 0 0 0' }}>
                    Uploaded certificates, proofs, and medical fitness records stored securely
                  </p>
                </div>
              </div>

              <button
                onClick={() => setIsUploadModalOpen(true)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '6px 12px',
                  backgroundColor: '#f8fafc',
                  border: '1px solid #cbd5e1',
                  borderRadius: '6px',
                  fontSize: '12px',
                  fontWeight: 600,
                  color: '#334155',
                  cursor: 'pointer',
                }}
              >
                <Plus size={14} />
                <span>Upload Proof</span>
              </button>
            </div>

            {(!summary?.documents || summary.documents.length === 0) ? (
              <div style={{ padding: '30px 20px', textAlign: 'center', color: '#64748b', backgroundColor: '#f8fafc', borderRadius: '12px' }}>
                <FileText size={28} style={{ color: '#94a3b8', margin: '0 auto 8px' }} />
                <div style={{ fontSize: '14px', fontWeight: 600, color: '#334155' }}>No personal proofs uploaded yet</div>
                <div style={{ fontSize: '12px', marginTop: '4px' }}>
                  Upload your Aadhaar, degree certificates, or medical fitness proofs for HR record.
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {summary.documents.map((doc: WorkerDocument) => {
                  const kindMatch = DOCUMENT_KINDS.find(([k]) => k === doc.kind);
                  const kindLabel = kindMatch ? kindMatch[1].split(' (')[0] : doc.kind;

                  return (
                    <div
                      key={doc.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '12px 16px',
                        backgroundColor: '#f8fafc',
                        border: '1px solid #e2e8f0',
                        borderRadius: '10px',
                        gap: '12px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                        <FileText size={20} color="#2563eb" style={{ flexShrink: 0 }} />
                        <div style={{ minWidth: 0 }}>
                          <div
                            style={{
                              fontSize: '13px',
                              fontWeight: 600,
                              color: '#0f172a',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              maxWidth: '320px',
                            }}
                            title={doc.name}
                          >
                            {doc.name}
                          </div>
                          <div style={{ fontSize: '11px', color: '#64748b', display: 'flex', gap: '8px', marginTop: '2px' }}>
                            <span style={{ fontWeight: 600, color: '#2563eb' }}>{kindLabel}</span>
                            <span>·</span>
                            <span>{formatFileSize(doc.size)}</span>
                            <span>·</span>
                            <span>{new Date(doc.uploadedAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</span>
                          </div>
                        </div>
                      </div>

                      <a
                        href={`/api/documents/files/${doc.id}/download/`}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          padding: '6px 12px',
                          backgroundColor: '#ffffff',
                          border: '1px solid #cbd5e1',
                          borderRadius: '6px',
                          fontSize: '12px',
                          fontWeight: 600,
                          color: '#2563eb',
                          textDecoration: 'none',
                          cursor: 'pointer',
                          flexShrink: 0,
                        }}
                      >
                        <Download size={13} />
                        <span>Download</span>
                      </a>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Holidays & Policy Quick-Guide */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          {/* Hospital Observed Holidays Card */}
          <div
            style={{
              backgroundColor: '#ffffff',
              border: '1px solid #e5e7eb',
              borderRadius: '16px',
              padding: '22px',
              boxShadow: '0 1px 3px rgba(0, 0, 0, 0.05)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px' }}>
              <div
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '8px',
                  backgroundColor: '#eff6ff',
                  color: '#2563eb',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Calendar size={18} />
              </div>
              <div>
                <h3 style={{ fontSize: '15px', fontWeight: 700, color: '#0f172a', margin: 0 }}>
                  Hospital Holidays ({new Date().getFullYear()})
                </h3>
                <p style={{ fontSize: '11px', color: '#64748b', margin: '2px 0 0 0' }}>
                  Observed non-working hospital calendar
                </p>
              </div>
            </div>

            {(!summary?.holidays || summary.holidays.length === 0) ? (
              <div style={{ padding: '20px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>
                No holidays recorded for this calendar year.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {summary.holidays.map((h) => {
                  const d = new Date(h.date);
                  const month = d.toLocaleDateString('en-IN', { month: 'short' });
                  const day = d.getDate();
                  const weekday = d.toLocaleDateString('en-IN', { weekday: 'short' });

                  return (
                    <div
                      key={h.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '12px',
                        padding: '10px 12px',
                        backgroundColor: '#f8fafc',
                        border: '1px solid #e2e8f0',
                        borderRadius: '10px',
                      }}
                    >
                      <div
                        style={{
                          width: '42px',
                          height: '42px',
                          borderRadius: '8px',
                          backgroundColor: '#ffffff',
                          border: '1px solid #cbd5e1',
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        <span style={{ fontSize: '9px', fontWeight: 700, color: '#dc2626', textTransform: 'uppercase' }}>
                          {month}
                        </span>
                        <span style={{ fontSize: '16px', fontWeight: 800, color: '#0f172a', lineHeight: 1 }}>
                          {day}
                        </span>
                      </div>

                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: '13px', fontWeight: 600, color: '#0f172a' }}>
                          {h.name}
                        </div>
                        <div style={{ fontSize: '11px', color: '#64748b', display: 'flex', gap: '6px', alignItems: 'center' }}>
                          <span>{weekday}</span>
                          {h.isRestricted && (
                            <span
                              style={{
                                fontSize: '10px',
                                color: '#d97706',
                                backgroundColor: '#fffbeb',
                                padding: '1px 5px',
                                borderRadius: '4px',
                              }}
                            >
                              Restricted
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Leave Policies & Guidelines */}
          <div
            style={{
              backgroundColor: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: '16px',
              padding: '22px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
              <Info size={18} color="#2563eb" />
              <h4 style={{ fontSize: '14px', fontWeight: 700, color: '#0f172a', margin: 0 }}>
                Leave Policy Guidelines
              </h4>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '12px', color: '#475569', lineHeight: 1.5 }}>
              <div>
                <strong style={{ color: '#0f172a' }}>• Working Days Calculation:</strong> Sundays and observed hospital holidays are automatically deducted when calculating working days.
              </div>
              <div>
                <strong style={{ color: '#0f172a' }}>• Policy Exceptions:</strong> If you request more days than your available quota, your application routes directly to HR Admin as an exception.
              </div>
              <div>
                <strong style={{ color: '#0f172a' }}>• Medical Proof:</strong> Sick leave requests exceeding 2 consecutive days require a medical fitness certificate attachment.
              </div>
              <div>
                <strong style={{ color: '#0f172a' }}>• Carry Forward:</strong> Earned leave carries forward up to 30 days into the subsequent calendar year.
              </div>
            </div>
          </div>
        </div>
      </div>
      </>
      )}

      {/* ============================================================== */}
      {/* MODAL: Apply for Leave                                         */}
      {/* ============================================================== */}
      {isApplyModalOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.6)',
            backdropFilter: 'blur(2px)',
            zIndex: 1000,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
          }}
        >
          <div
            style={{
              backgroundColor: '#ffffff',
              borderRadius: '16px',
              maxWidth: '560px',
              width: '100%',
              boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1)',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              maxHeight: '90vh',
            }}
          >
            {/* Modal Header */}
            <div
              style={{
                padding: '20px 24px',
                borderBottom: '1px solid #e2e8f0',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <CalendarDays size={20} color="#2563eb" />
                <h3 style={{ fontSize: '17px', fontWeight: 700, color: '#0f172a', margin: 0 }}>
                  Apply for Leave
                </h3>
              </div>
              <button
                onClick={() => setIsApplyModalOpen(false)}
                style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#64748b' }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body */}
            <form onSubmit={handleApplySubmit} style={{ padding: '24px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '18px' }}>
              {applyError && (
                <div
                  style={{
                    padding: '10px 14px',
                    backgroundColor: '#fef2f2',
                    border: '1px solid #fecaca',
                    borderRadius: '8px',
                    color: '#b91c1c',
                    fontSize: '13px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <AlertCircle size={16} style={{ flexShrink: 0 }} />
                  <span>{applyError}</span>
                </div>
              )}

              {/* Leave Type Select */}
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>
                  Leave Category *
                </label>
                <select
                  value={selectedTypeCode}
                  onChange={(e) => setSelectedTypeCode(e.target.value)}
                  style={{
                    width: '100%',
                    height: '40px',
                    padding: '0 12px',
                    backgroundColor: '#ffffff',
                    border: '1px solid #cbd5e1',
                    borderRadius: '8px',
                    fontSize: '13px',
                    color: '#0f172a',
                  }}
                  required
                >
                  {summary?.balances.map((b) => (
                    <option key={b.code} value={b.code}>
                      {b.name} ({b.code}) — {b.available} days available
                    </option>
                  ))}
                </select>
              </div>

              {/* Dates */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>
                    From Date *
                  </label>
                  <input
                    type="date"
                    value={fromDate}
                    onChange={(e) => setFromDate(e.target.value)}
                    style={{
                      width: '100%',
                      height: '40px',
                      padding: '0 12px',
                      backgroundColor: '#ffffff',
                      border: '1px solid #cbd5e1',
                      borderRadius: '8px',
                      fontSize: '13px',
                      color: '#0f172a',
                    }}
                    required
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>
                    To Date *
                  </label>
                  <input
                    type="date"
                    value={toDate}
                    onChange={(e) => setToDate(e.target.value)}
                    style={{
                      width: '100%',
                      height: '40px',
                      padding: '0 12px',
                      backgroundColor: '#ffffff',
                      border: '1px solid #cbd5e1',
                      borderRadius: '8px',
                      fontSize: '13px',
                      color: '#0f172a',
                    }}
                    required
                  />
                </div>
              </div>

              {/* Calculated Days & Balance Comparison */}
              {fromDate && toDate && (
                <div
                  style={{
                    padding: '12px 16px',
                    backgroundColor: '#f8fafc',
                    border: '1px solid #e2e8f0',
                    borderRadius: '8px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <div>
                    <span style={{ fontSize: '12px', color: '#64748b' }}>Working Days (excl. Sundays & Holidays):</span>
                    <div style={{ fontSize: '16px', fontWeight: 800, color: '#0f172a' }}>
                      {calculatedWorkingDays} day{calculatedWorkingDays !== 1 ? 's' : ''}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <span style={{ fontSize: '12px', color: '#64748b' }}>Remaining Quota:</span>
                    <div style={{ fontSize: '14px', fontWeight: 700, color: exceedsBalance ? '#dc2626' : '#16a34a' }}>
                      {currentBalance?.available} days
                    </div>
                  </div>
                </div>
              )}

              {/* Policy Exception Warning */}
              {exceedsBalance && (
                <div
                  style={{
                    padding: '12px 16px',
                    backgroundColor: '#fffbeb',
                    border: '1px solid #fde68a',
                    borderRadius: '8px',
                    color: '#92400e',
                    fontSize: '12px',
                    lineHeight: 1.4,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 700 }}>
                    <AlertTriangle size={15} color="#d97706" />
                    <span>Policy Exception Required</span>
                  </div>
                  <div>
                    Requested days ({calculatedWorkingDays}) exceed your remaining balance ({currentBalance?.available}).
                    This will be routed directly to the <strong>HR Admin</strong> for policy exception approval.
                  </div>
                </div>
              )}

              {/* Reason */}
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>
                  Reason for Leave *
                </label>
                <textarea
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  rows={3}
                  placeholder="State the purpose of your leave (required for departmental roster planning)..."
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    backgroundColor: '#ffffff',
                    border: '1px solid #cbd5e1',
                    borderRadius: '8px',
                    fontSize: '13px',
                    color: '#0f172a',
                    resize: 'vertical',
                  }}
                  required
                />
              </div>

              {/* Optional Document Attachment */}
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>
                  Supporting Document {currentBalance?.requiresDocument ? '(Required for Sick/Special Leave)' : '(Optional)'}
                </label>
                <input
                  type="file"
                  onChange={(e) => setApplyDocument(e.target.files?.[0] || null)}
                  accept=".pdf,.png,.jpg,.jpeg"
                  style={{
                    width: '100%',
                    fontSize: '12px',
                    color: '#475569',
                  }}
                />
                <span style={{ fontSize: '11px', color: '#94a3b8', display: 'block', marginTop: '4px' }}>
                  PDF, PNG, or JPG up to 10MB (e.g. Doctor's Certificate)
                </span>
              </div>

              {/* Modal Footer */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '10px', marginTop: '10px' }}>
                <button
                  type="button"
                  onClick={() => setIsApplyModalOpen(false)}
                  disabled={applySubmitting}
                  style={{
                    padding: '8px 16px',
                    backgroundColor: '#ffffff',
                    border: '1px solid #cbd5e1',
                    borderRadius: '8px',
                    fontSize: '13px',
                    fontWeight: 600,
                    color: '#475569',
                    cursor: 'pointer',
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={applySubmitting || calculatedWorkingDays <= 0}
                  style={{
                    padding: '8px 20px',
                    backgroundColor: '#2563eb',
                    border: 'none',
                    borderRadius: '8px',
                    fontSize: '13px',
                    fontWeight: 600,
                    color: '#ffffff',
                    cursor: applySubmitting || calculatedWorkingDays <= 0 ? 'not-allowed' : 'pointer',
                  }}
                >
                  {applySubmitting ? 'Submitting…' : exceedsBalance ? 'Submit Exception Request' : 'Submit Application'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* MODAL: Upload Permitted Document                               */}
      {/* ============================================================== */}
      {isUploadModalOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.6)',
            backdropFilter: 'blur(2px)',
            zIndex: 1000,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
          }}
        >
          <div
            style={{
              backgroundColor: '#ffffff',
              borderRadius: '16px',
              maxWidth: '500px',
              width: '100%',
              boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1)',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            {/* Header */}
            <div
              style={{
                padding: '18px 22px',
                borderBottom: '1px solid #e2e8f0',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <Upload size={18} color="#2563eb" />
                <h3 style={{ fontSize: '16px', fontWeight: 700, color: '#0f172a', margin: 0 }}>
                  Upload Employee Proof
                </h3>
              </div>
              <button
                onClick={() => setIsUploadModalOpen(false)}
                style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#64748b' }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Body */}
            <form onSubmit={handleUploadSubmit} style={{ padding: '22px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {uploadError && (
                <div
                  style={{
                    padding: '10px 14px',
                    backgroundColor: '#fef2f2',
                    border: '1px solid #fecaca',
                    borderRadius: '8px',
                    color: '#b91c1c',
                    fontSize: '13px',
                  }}
                >
                  {uploadError}
                </div>
              )}

              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>
                  Document Kind *
                </label>
                <select
                  value={uploadKind}
                  onChange={(e) => setUploadKind(e.target.value)}
                  style={{
                    width: '100%',
                    height: '40px',
                    padding: '0 12px',
                    backgroundColor: '#ffffff',
                    border: '1px solid #cbd5e1',
                    borderRadius: '8px',
                    fontSize: '13px',
                    color: '#0f172a',
                  }}
                  required
                >
                  {DOCUMENT_KINDS.map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>
                  Select File *
                </label>
                <input
                  type="file"
                  onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                  accept=".pdf,.png,.jpg,.jpeg"
                  style={{ width: '100%', fontSize: '13px' }}
                  required
                />
                <span style={{ fontSize: '11px', color: '#94a3b8', display: 'block', marginTop: '4px' }}>
                  Accepts PDF, PNG, JPG (maximum 10MB)
                </span>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>
                  Notes / Identifier (Optional)
                </label>
                <input
                  type="text"
                  value={uploadNotes}
                  onChange={(e) => setUploadNotes(e.target.value)}
                  placeholder="e.g. MBBS Degree Certificate from AIIMS"
                  style={{
                    width: '100%',
                    height: '38px',
                    padding: '0 12px',
                    backgroundColor: '#ffffff',
                    border: '1px solid #cbd5e1',
                    borderRadius: '8px',
                    fontSize: '13px',
                    color: '#0f172a',
                  }}
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '10px', marginTop: '8px' }}>
                <button
                  type="button"
                  onClick={() => setIsUploadModalOpen(false)}
                  disabled={uploadSubmitting}
                  style={{
                    padding: '8px 16px',
                    backgroundColor: '#ffffff',
                    border: '1px solid #cbd5e1',
                    borderRadius: '8px',
                    fontSize: '13px',
                    fontWeight: 600,
                    color: '#475569',
                    cursor: 'pointer',
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={uploadSubmitting || !uploadFile}
                  style={{
                    padding: '8px 18px',
                    backgroundColor: '#2563eb',
                    border: 'none',
                    borderRadius: '8px',
                    fontSize: '13px',
                    fontWeight: 600,
                    color: '#ffffff',
                    cursor: uploadSubmitting || !uploadFile ? 'not-allowed' : 'pointer',
                  }}
                >
                  {uploadSubmitting ? 'Uploading…' : 'Upload to Vault'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
