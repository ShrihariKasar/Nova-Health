import React, { useEffect, useState } from 'react';
import {
  AlertCircle, AlertTriangle, CheckCircle2, Clock, FileCheck, FileText,
  KeyRound, Lock, LogOut, RefreshCw, Send, ShieldCheck, XCircle
} from 'lucide-react';
import {
  CLEARANCE_CATEGORY_LABELS, CLEARANCE_STATUS_META, EXIT_INITIATION_LABELS, EXIT_STATUS_META,
  hrService, serverMessage
} from '../../services/hrService';
import type { DepartmentClearanceItem, WorkerExitRecord } from '../../services/hrService';

interface ResignationSelfServicePanelProps {
  workerId?: string;
  onShowToast: (message: string) => void;
}

const when = (s?: string | null) => (s ? new Date(s).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');

export const ResignationSelfServicePanel: React.FC<ResignationSelfServicePanelProps> = ({ workerId, onShowToast }) => {
  const [loading, setLoading] = useState(true);
  const [myExits, setMyExits] = useState<WorkerExitRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [showWithdrawModal, setShowWithdrawModal] = useState(false);

  // Form
  const [resigDate, setResigDate] = useState(new Date().toISOString().split('T')[0]);
  const [noticeDays, setNoticeDays] = useState(30);
  const [proposedLwd, setProposedLwd] = useState('');
  const [exitReason, setExitReason] = useState('Career Growth');
  const [reasonDetail, setReasonDetail] = useState('');
  const [withdrawReason, setWithdrawReason] = useState('');

  const loadExits = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await hrService.exits();
      setMyExits(data);
    } catch (e) {
      setError(serverMessage(e, 'Failed to load your departure / exit record.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadExits();
  }, []);

  const activeExit = myExits.find((x) => x.status !== 'WITHDRAWN');

  const handleSubmitResignation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workerId && !activeExit?.workerId) {
      setError('Your worker record could not be identified. Please contact HR.');
      return;
    }
    const targetWorkerId = workerId || activeExit?.workerId;
    setSubmitting(true);
    setError(null);
    try {
      await hrService.initiateExit({
        workerId: targetWorkerId!,
        initiationType: 'RESIGNATION',
        resignationDate: resigDate,
        noticePeriodDays: noticeDays,
        proposedLastWorkingDay: proposedLwd || undefined,
        exitReason,
        reasonDetail,
      });
      onShowToast('Resignation submitted successfully. Departmental clearance checklist initiated.');
      setShowSubmitModal(false);
      void loadExits();
    } catch (err) {
      setError(serverMessage(err, 'Failed to submit resignation.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeExit) return;
    setSubmitting(true);
    setError(null);
    try {
      await hrService.withdrawExit(activeExit.id, { reason: withdrawReason });
      onShowToast('Resignation withdrawn successfully. Your active working status has been restored.');
      setShowWithdrawModal(false);
      void loadExits();
    } catch (err) {
      setError(serverMessage(err, 'Failed to withdraw resignation.'));
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div style={{ padding: '36px', textAlign: 'center', color: '#64748b' }}>
        Loading exit and clearance status…
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {error && (
        <div style={{ padding: '14px 18px', backgroundColor: '#fef2f2', border: '1px solid #fecaca', borderRadius: '10px', color: '#b91c1c', display: 'flex', gap: '10px', alignItems: 'center' }}>
          <AlertCircle size={18} />
          <span>{error}</span>
        </div>
      )}

      {/* When employee already has an active departure / exit */}
      {activeExit ? (
        <div style={{ backgroundColor: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '24px', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px', borderBottom: '1px solid #e2e8f0', paddingBottom: '16px', marginBottom: '18px' }}>
            <div>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <span style={{ fontSize: '18px', fontWeight: 700, color: '#0f172a' }}>Departure &amp; Clearance Ledger</span>
                <span style={{
                  padding: '3px 9px', borderRadius: '12px', fontSize: '12px', fontWeight: 700,
                  backgroundColor: EXIT_STATUS_META[activeExit.status]?.bg || '#f1f5f9',
                  color: EXIT_STATUS_META[activeExit.status]?.color || '#475569',
                  border: `1px solid ${EXIT_STATUS_META[activeExit.status]?.border || '#cbd5e1'}`
                }}>
                  {EXIT_STATUS_META[activeExit.status]?.label || activeExit.statusLabel}
                </span>
              </div>
              <div style={{ fontSize: '13px', color: '#64748b', marginTop: '6px' }}>
                Resignation submitted on <strong>{when(activeExit.resignationDate)}</strong> · Notice period: <strong>{activeExit.noticePeriodDays} days</strong> · Proposed last working day: <strong>{when(activeExit.proposedLastWorkingDay)}</strong>
              </div>
            </div>

            {activeExit.status !== 'REVOKED_AND_CLOSED' && (
              <button
                onClick={() => setShowWithdrawModal(true)}
                style={{
                  padding: '8px 14px', backgroundColor: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '8px',
                  color: '#dc2626', fontSize: '13px', fontWeight: 600, cursor: 'pointer'
                }}
              >
                Withdraw Resignation
              </button>
            )}
          </div>

          {/* Department Clearance Progress Bar */}
          <div style={{ marginBottom: '20px' }}>
            {(() => {
              const cleared = activeExit.clearances.filter((c) => c.status === 'CLEARED' || c.status === 'WAIVED').length;
              const total = activeExit.clearances.length;
              const pct = total ? Math.round((cleared / total) * 100) : 0;
              return (
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', color: '#475569', marginBottom: '6px' }}>
                    <span>Department Handover &amp; Clearance: <strong>{cleared} of {total} cleared ({pct}%)</strong></span>
                    {activeExit.status === 'CLEARANCE_COMPLETED' && <span style={{ color: '#16a34a', fontWeight: 600 }}>All Clearances Obtained</span>}
                  </div>
                  <div style={{ width: '100%', height: '8px', backgroundColor: '#e2e8f0', borderRadius: '4px', overflow: 'hidden' }}>
                    <div style={{ width: `${pct}%`, height: '100%', backgroundColor: pct === 100 ? '#16a34a' : '#2563eb', transition: 'width 0.3s ease' }} />
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Clearance Checklist Cards */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '12px' }}>
            {activeExit.clearances.map((c) => {
              const meta = CLEARANCE_STATUS_META[c.status] || { label: c.statusLabel, color: '#64748b', bg: '#f8fafc', border: '#e2e8f0' };
              const dueAmount = Number(c.dueAmount || 0);

              return (
                <div
                  key={c.id}
                  style={{
                    backgroundColor: meta.bg,
                    border: `1px solid ${meta.border}`,
                    borderRadius: '10px',
                    padding: '14px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: '8px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div style={{ fontWeight: 600, fontSize: '13px', color: '#0f172a' }}>
                      {CLEARANCE_CATEGORY_LABELS[c.category] || c.category}
                    </div>
                    <span style={{ fontSize: '11px', fontWeight: 700, padding: '2px 8px', borderRadius: '10px', backgroundColor: '#ffffff', color: meta.color, border: `1px solid ${meta.border}` }}>
                      {meta.label}
                    </span>
                  </div>

                  <div style={{ fontSize: '12px', color: '#475569' }}>
                    {c.title}
                  </div>

                  {dueAmount > 0 && (
                    <div style={{ fontSize: '12px', color: '#dc2626', fontWeight: 600 }}>
                      Flagged Due: ₹{dueAmount.toLocaleString('en-IN')}
                    </div>
                  )}

                  {c.remarks && (
                    <div style={{ fontSize: '11px', color: '#334155', fontStyle: 'italic', backgroundColor: 'rgba(255,255,255,0.7)', padding: '4px 6px', borderRadius: '4px' }}>
                      "{c.remarks}"
                    </div>
                  )}

                  <div style={{ fontSize: '11px', color: '#64748b', borderTop: '1px solid rgba(0,0,0,0.06)', paddingTop: '6px' }}>
                    {c.clearedBy ? `Signed off by ${c.clearedBy} (${when(c.clearedAt)})` : 'Sign-off pending by department'}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* When employee has no active exit — policy overview & submit option */
        <div style={{ backgroundColor: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '28px', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
          <div style={{ display: 'flex', gap: '16px', alignItems: 'flex-start' }}>
            <div style={{ padding: '12px', backgroundColor: '#eff6ff', borderRadius: '12px', color: '#2563eb' }}>
              <LogOut size={28} />
            </div>
            <div style={{ flex: 1 }}>
              <h3 style={{ fontSize: '18px', fontWeight: 700, color: '#0f172a', margin: '0 0 6px 0' }}>
                Hospital Separation &amp; Resignation Policy
              </h3>
              <p style={{ fontSize: '14px', color: '#475569', lineHeight: '1.6', margin: '0 0 16px 0' }}>
                All hospital employees (clinical and administrative) are required to provide standard written notice of resignation per their contract of engagement (typically 30 days). Upon resignation initiation:
              </p>
              <ul style={{ fontSize: '13px', color: '#334155', lineHeight: '1.8', margin: '0 0 20px 20px', padding: 0 }}>
                <li>Your shift supervisor and Department Admin will coordinate your duty and patient handover.</li>
                <li>Clearance items will be automatically initiated with Central Inventory, Pharmacy, Billing Cashier, IT Security, and Facilities.</li>
                <li>Any unreturned equipment, keys, or drawer advances will be adjusted prior to Full &amp; Final settlement.</li>
                <li>Access to clinical EHR systems and login accounts will be safely scheduled for deactivation on your confirmed last working day.</li>
              </ul>

              <button
                onClick={() => setShowSubmitModal(true)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '10px 20px',
                  backgroundColor: '#dc2626',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '8px',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  boxShadow: '0 2px 4px rgba(220, 38, 38, 0.2)',
                }}
              >
                <LogOut size={16} />
                <span>Submit Notice of Resignation</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- MODAL: Submit Resignation */}
      {showSubmitModal && (
        <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.4)', zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
          <div style={{ backgroundColor: '#ffffff', borderRadius: '14px', width: '100%', maxWidth: '540px', padding: '24px', boxShadow: '0 10px 25px rgba(0,0,0,0.1)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 style={{ fontSize: '17px', fontWeight: 700, margin: 0, color: '#0f172a' }}>Submit Notice of Resignation</h3>
              <button onClick={() => setShowSubmitModal(false)} style={{ background: 'none', border: 'none', color: '#64748b', cursor: 'pointer' }}>×</button>
            </div>

            <form onSubmit={handleSubmitResignation} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '4px' }}>Resignation Date</label>
                <input
                  type="date"
                  style={{ width: '100%', padding: '8px 12px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '13px', boxSizing: 'border-box' }}
                  value={resigDate}
                  onChange={(e) => setResigDate(e.target.value)}
                  required
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '4px' }}>Notice Period (Days)</label>
                  <input
                    type="number"
                    min="0"
                    style={{ width: '100%', padding: '8px 12px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '13px', boxSizing: 'border-box' }}
                    value={noticeDays}
                    onChange={(e) => setNoticeDays(parseInt(e.target.value, 10) || 0)}
                    required
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '4px' }}>Proposed Last Day</label>
                  <input
                    type="date"
                    style={{ width: '100%', padding: '8px 12px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '13px', boxSizing: 'border-box' }}
                    value={proposedLwd}
                    onChange={(e) => setProposedLwd(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '4px' }}>Reason Classification</label>
                <select
                  style={{ width: '100%', padding: '8px 12px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '13px', boxSizing: 'border-box' }}
                  value={exitReason}
                  onChange={(e) => setExitReason(e.target.value)}
                >
                  <option value="Career Growth">Career Growth &amp; Opportunity</option>
                  <option value="Higher Studies">Higher Studies / Specialization</option>
                  <option value="Relocation">Relocation / Family</option>
                  <option value="Personal Reasons">Personal / Health</option>
                  <option value="Compensation">Compensation &amp; Benefits</option>
                  <option value="Other">Other</option>
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '4px' }}>Detailed Explanation</label>
                <textarea
                  style={{ width: '100%', padding: '8px 12px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '13px', minHeight: '80px', boxSizing: 'border-box' }}
                  placeholder="Please state details regarding your resignation..."
                  value={reasonDetail}
                  onChange={(e) => setReasonDetail(e.target.value)}
                  required
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '10px' }}>
                <button
                  type="button"
                  onClick={() => setShowSubmitModal(false)}
                  disabled={submitting}
                  style={{ padding: '8px 16px', border: '1px solid #cbd5e1', borderRadius: '6px', backgroundColor: '#ffffff', color: '#475569', cursor: 'pointer' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  style={{ padding: '8px 18px', border: 'none', borderRadius: '6px', backgroundColor: '#dc2626', color: '#ffffff', fontWeight: 600, cursor: 'pointer' }}
                >
                  {submitting ? 'Submitting…' : 'Submit Resignation'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- MODAL: Withdraw Resignation */}
      {showWithdrawModal && (
        <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.4)', zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
          <div style={{ backgroundColor: '#ffffff', borderRadius: '14px', width: '100%', maxWidth: '480px', padding: '24px', boxShadow: '0 10px 25px rgba(0,0,0,0.1)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
              <h3 style={{ fontSize: '17px', fontWeight: 700, margin: 0, color: '#0f172a' }}>Withdraw Resignation</h3>
              <button onClick={() => setShowWithdrawModal(false)} style={{ background: 'none', border: 'none', color: '#64748b', cursor: 'pointer' }}>×</button>
            </div>

            <p style={{ fontSize: '13px', color: '#475569', margin: '0 0 14px 0', lineHeight: '1.5' }}>
              If you have reached an agreement with your department head or management to stay, withdrawing your resignation will cancel the exit process and restore your active status.
            </p>

            <form onSubmit={handleWithdraw} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '4px' }}>Reason for Withdrawal</label>
                <textarea
                  style={{ width: '100%', padding: '8px 12px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '13px', minHeight: '70px', boxSizing: 'border-box' }}
                  placeholder="e.g. Discussed with Department Head and accepted revised schedule"
                  value={withdrawReason}
                  onChange={(e) => setWithdrawReason(e.target.value)}
                  required
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '10px' }}>
                <button
                  type="button"
                  onClick={() => setShowWithdrawModal(false)}
                  disabled={submitting}
                  style={{ padding: '8px 16px', border: '1px solid #cbd5e1', borderRadius: '6px', backgroundColor: '#ffffff', color: '#475569', cursor: 'pointer' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  style={{ padding: '8px 18px', border: 'none', borderRadius: '6px', backgroundColor: '#2563eb', color: '#ffffff', fontWeight: 600, cursor: 'pointer' }}
                >
                  {submitting ? 'Processing…' : 'Confirm Withdrawal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
