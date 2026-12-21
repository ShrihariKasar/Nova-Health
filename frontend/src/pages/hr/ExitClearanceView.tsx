import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle, AlertTriangle, ArrowRight, CheckCircle2, ChevronDown, ChevronRight,
  Clock, DollarSign, FileCheck, FileText, KeyRound, Lock, LogOut, MessageSquare,
  MinusCircle, Plus, RefreshCw, ShieldAlert, ShieldCheck, UserMinus, Users, X, XCircle
} from 'lucide-react';
import {
  PANEL, HmsBadge, HmsButton, HmsDetailBody, HmsDetailFooter, HmsDetailHeader, HmsEmpty, HmsField, HmsMasterDetail,
  HmsModal, HmsNotice, HmsRow, HmsSection, HmsStatStrip, INPUT, TEXTAREA, resolveActiveKey
} from '../../components/hms';
import type { HmsListRow, HmsTone } from '../../components/hms';
import { useUiPrefs } from '../../styles/useUiPrefs';
import { T } from '../../styles/tokens';
import { HR_EXIT_STATUSES, hrExitStage, hrSentence } from './hrRules';
import { HrTag } from './hrUi';
import api from '../../services/api';
import {
  CLEARANCE_CATEGORY_LABELS, CLEARANCE_STATUS_META, EXIT_INITIATION_LABELS, EXIT_STATUS_META,
  hrService, serverMessage
} from '../../services/hrService';
import type {
  ClearanceCategory, ClearanceStatus, DepartmentClearanceItem, ExitInitiationType,
  ExitOverview, ExitStatus, Worker, WorkerExitRecord
} from '../../services/hrService';

type Notify = (m: string, tone?: 'success' | 'error') => void;
const ERR: React.CSSProperties = { color: '#dc2626', fontSize: '13px' };
const COL: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: '14px' };
const GRID2: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px' };
const when = (s?: string | null) => (s ? new Date(s).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');

export const ExitClearanceView: React.FC<{
  notify: Notify;
  /** new look: the person's HR capabilities (Start / Withdraw: hr.manage_exits or hr.approve_exit; interview: hr.manage_exits;
   * revoke: hr.approve_exit; sign a clearance: also hr.sign_clearance) */
  caps?: string[];
}> = ({ notify, caps }) => {
  const v2 = useUiPrefs().theme === 'v2';
  // new look: stage chip, search, and the exit open in the side panel
  const [exitPill, setExitPill] = useState('all');
  const [exitSearch, setExitSearch] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const [overview, setOverview] = useState<ExitOverview | null>(null);
  const [exits, setExits] = useState<WorkerExitRecord[]>([]);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [departments, setDepartments] = useState<{ code: string; name: string }[]>([]);
  const [selectedExit, setSelectedExit] = useState<WorkerExitRecord | null>(null);
  const [filterDept, setFilterDept] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Modals
  const [showInitiateModal, setShowInitiateModal] = useState(false);
  const [showClearanceModal, setShowClearanceModal] = useState<DepartmentClearanceItem | null>(null);
  const [showInterviewModal, setShowInterviewModal] = useState<WorkerExitRecord | null>(null);
  const [showRevokeModal, setShowRevokeModal] = useState<WorkerExitRecord | null>(null);
  const [showWithdrawModal, setShowWithdrawModal] = useState<WorkerExitRecord | null>(null);

  // Form states
  const [initForm, setInitForm] = useState({
    workerId: '',
    initiationType: '' as ExitInitiationType | '',   // type and date are chosen, not assumed (gap §30.10 H8)
    resignationDate: '',
    noticePeriodDays: 30,
    proposedLastWorkingDay: '',
    exitReason: '',
    reasonDetail: '',
  });

  const [clearanceForm, setClearanceForm] = useState({
    status: '' as ClearanceStatus | '',   // the sign-off is chosen, never pre-set to Cleared (gap §30.10 H8)
    dueAmount: '0.00',
    remarks: '',
  });

  const [interviewForm, setInterviewForm] = useState({
    feedback: '',
    exitReason: '',
  });

  const [revokeForm, setRevokeForm] = useState({
    actualLastWorkingDay: '',
  });

  const [withdrawForm, setWithdrawForm] = useState({
    reason: '',
  });

  const loadData = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      const [ovData, exitsData] = await Promise.all([
        hrService.exitOverview(),
        hrService.exits({ department: filterDept || undefined, status: filterStatus || undefined }),
      ]);
      setOverview(ovData);
      setExits(exitsData);
      if (selectedExit) {
        const updated = exitsData.find((x) => x.id === selectedExit.id);
        if (updated) setSelectedExit(updated);
      }
    } catch (e) {
      setError(serverMessage(e, 'Failed to load exit records.'));
    } finally {
      setBusy(false);
    }
  }, [filterDept, filterStatus, selectedExit]);

  useEffect(() => {
    void loadData();
  }, [filterDept, filterStatus]);

  useEffect(() => {
    api.get<{ code: string; name: string }[]>('/organization/departments')
      .then((r) => setDepartments(r.data))
      .catch(() => setDepartments([]));
    if (caps && !caps.includes('hr.manage_exits')) return;   // only those who start an exit pick a worker
    hrService.workers({ page_size: '200' })
      .then((r) => setWorkers(r.filter((w) => w.employmentStatus === 'ACTIVE' || w.employmentStatus === 'ON_NOTICE')))
      .catch(() => setWorkers([]));
  }, [caps]);

  const handleInitiate = async () => {
    if (!initForm.workerId) return;
    if (!initForm.initiationType || !initForm.resignationDate) { setError('Choose the exit type and enter the date.'); return; }
    setBusy(true);
    setError('');
    try {
      const created = await hrService.initiateExit(initForm);
      notify(`Exit process initiated for ${created.fullName} (${created.workerCode}).`, 'success');
      setShowInitiateModal(false);
      setInitForm({
        workerId: '',
        initiationType: '',
        resignationDate: '',
        noticePeriodDays: 30,
        proposedLastWorkingDay: '',
        exitReason: '',
        reasonDetail: '',
      });
      void loadData();
    } catch (e) {
      setError(serverMessage(e, 'Failed to initiate worker exit.'));
    } finally {
      setBusy(false);
    }
  };

  const handleClearanceSign = async () => {
    if (!showClearanceModal) return;
    if (!clearanceForm.status) { setError('Choose the clearance decision.'); return; }
    setBusy(true);
    setError('');
    try {
      await hrService.signClearance(showClearanceModal.id, clearanceForm);
      notify(`${showClearanceModal.title} clearance updated.`, 'success');
      setShowClearanceModal(null);
      void loadData();
    } catch (e) {
      setError(serverMessage(e, 'Failed to sign department clearance.'));
    } finally {
      setBusy(false);
    }
  };

  const handleRecordInterview = async () => {
    if (!showInterviewModal) return;
    setBusy(true);
    setError('');
    try {
      await hrService.recordExitInterview(showInterviewModal.id, interviewForm);
      notify('Exit interview feedback notes securely saved.', 'success');
      setShowInterviewModal(null);
      void loadData();
    } catch (e) {
      setError(serverMessage(e, 'Failed to record exit interview notes.'));
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeGate = async () => {
    if (!showRevokeModal) return;
    if (!revokeForm.actualLastWorkingDay) { setError('Enter the last working day.'); return; }
    setBusy(true);
    setError('');
    try {
      const revoked = await hrService.revokeAndCloseExit(showRevokeModal.id, revokeForm);
      notify(`Access revoked and exit finalized for ${revoked.fullName}. Record archived.`, 'success');
      setShowRevokeModal(null);
      void loadData();
    } catch (e) {
      setError(serverMessage(e, 'Failed to revoke access and close exit.'));
    } finally {
      setBusy(false);
    }
  };

  const handleWithdraw = async () => {
    if (!showWithdrawModal) return;
    setBusy(true);
    setError('');
    try {
      await hrService.withdrawExit(showWithdrawModal.id, withdrawForm);
      notify(`Resignation withdrawn for ${showWithdrawModal.fullName}. Status restored to Active.`, 'success');
      setShowWithdrawModal(null);
      void loadData();
    } catch (e) {
      setError(serverMessage(e, 'Failed to withdraw resignation.'));
    } finally {
      setBusy(false);
    }
  };

  const kpis = overview?.kpis || {
    totalInitiated: 0,
    activeNotice: 0,
    clearancePending: 0,
    readyForRevocation: 0,
    revokedAndClosed: 0,
    totalDues: '0.00',
  };

  // the five dialogs, shared by both looks
  const dialogs = (
    <>
      {/* ------------------------------------------------------------- MODAL: Initiate Exit */}
      {showInitiateModal && (
        <HmsModal
          title="Initiate Worker Departure / Resignation"
          onClose={() => setShowInitiateModal(false)}
          busy={busy}
          width={640}
          description="Initiates the departure lifecycle, places worker on notice, and generates the 7-department custodial clearance checklist."
          footer={
            <>
              <HmsButton onClick={() => setShowInitiateModal(false)} disabled={busy}>Cancel</HmsButton>
              <HmsButton variant="primary" disabled={busy || !initForm.workerId} onClick={handleInitiate}>
                {busy ? 'Initiating…' : 'Initiate Exit'}
              </HmsButton>
            </>
          }
        >
          <div style={COL}>
            <HmsField label="Employee" htmlFor="ie-w" required>
              <select
                id="ie-w"
                style={INPUT}
                value={initForm.workerId}
                onChange={(e) => setInitForm({ ...initForm, workerId: e.target.value })}
              >
                <option value="">— Select departing worker —</option>
                {workers.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.fullName} ({w.workerCode}) · {w.designation || 'Staff'} [{w.department?.name || 'No Dept'}]
                  </option>
                ))}
              </select>
            </HmsField>

            <div style={GRID2}>
              <HmsField label="Initiation Type" htmlFor="ie-t" required>
                <select
                  id="ie-t"
                  style={INPUT}
                  value={initForm.initiationType}
                  onChange={(e) => setInitForm({ ...initForm, initiationType: e.target.value as ExitInitiationType })}
                >
                  <option value="" disabled>Choose…</option>
                  <option value="RESIGNATION">Employee Resignation</option>
                  <option value="TERMINATION">Administrative Termination</option>
                  <option value="CONTRACT_END">Contract Completion</option>
                  <option value="RETIREMENT">Superannuation / Retirement</option>
                  <option value="MUTUAL_SEPARATION">Mutual Separation</option>
                </select>
              </HmsField>

              <HmsField label="Resignation Date" htmlFor="ie-rd" required>
                <input
                  id="ie-rd"
                  type="date"
                  style={INPUT}
                  value={initForm.resignationDate}
                  onChange={(e) => setInitForm({ ...initForm, resignationDate: e.target.value })}
                />
              </HmsField>
            </div>

            <div style={GRID2}>
              <HmsField label="Notice Period (Days)" htmlFor="ie-np" required>
                <input
                  id="ie-np"
                  type="number"
                  min="0"
                  style={INPUT}
                  value={initForm.noticePeriodDays}
                  onChange={(e) => setInitForm({ ...initForm, noticePeriodDays: parseInt(e.target.value, 10) || 0 })}
                />
              </HmsField>

              <HmsField label="Proposed Last Working Day" htmlFor="ie-lwd" hint="Optional (defaults to Notice Days)">
                <input
                  id="ie-lwd"
                  type="date"
                  style={INPUT}
                  value={initForm.proposedLastWorkingDay}
                  onChange={(e) => setInitForm({ ...initForm, proposedLastWorkingDay: e.target.value })}
                />
              </HmsField>
            </div>

            <HmsField label="General Exit Reason" htmlFor="ie-r" hint="e.g. Higher Studies, Relocation, Career Growth">
              <input
                id="ie-r"
                style={INPUT}
                placeholder="Brief reason classification"
                value={initForm.exitReason}
                onChange={(e) => setInitForm({ ...initForm, exitReason: e.target.value })}
              />
            </HmsField>

            <HmsField label="Confidential Details" htmlFor="ie-rdt" hint="Restricted: visible only to HR Admin and Hospital Admin">
              <textarea
                id="ie-rdt"
                style={TEXTAREA}
                placeholder="Confidential circumstances or context"
                value={initForm.reasonDetail}
                onChange={(e) => setInitForm({ ...initForm, reasonDetail: e.target.value })}
              />
            </HmsField>

            {error && <div role="alert" style={ERR}>{error}</div>}
          </div>
        </HmsModal>
      )}

      {/* ------------------------------------------------------------- MODAL: Sign Clearance */}
      {showClearanceModal && (
        <HmsModal
          title={`Sign Department Clearance: ${showClearanceModal.title}`}
          onClose={() => setShowClearanceModal(null)}
          busy={busy}
          width={580}
          description={`Domain: ${CLEARANCE_CATEGORY_LABELS[showClearanceModal.category] || showClearanceModal.category}`}
          footer={
            <>
              <HmsButton onClick={() => setShowClearanceModal(null)} disabled={busy}>Cancel</HmsButton>
              <HmsButton variant="primary" disabled={busy} onClick={handleClearanceSign}>
                {busy ? 'Saving…' : 'Sign Off Clearance'}
              </HmsButton>
            </>
          }
        >
          <div style={COL}>
            <HmsField label="Clearance Decision" htmlFor="sc-st" required>
              <select
                id="sc-st"
                style={INPUT}
                value={clearanceForm.status}
                onChange={(e) => setClearanceForm({ ...clearanceForm, status: e.target.value as ClearanceStatus })}
              >
                <option value="" disabled>Choose…</option>
                <option value="CLEARED">Cleared (All items / handovers verified)</option>
                <option value="REJECTED">Flag Dues / Block Clearance (Pending return or payment)</option>
                <option value="WAIVED">Waive Requirement (Authorized exception)</option>
                <option value="PENDING">Keep Pending</option>
              </select>
            </HmsField>

            <HmsField label="Outstanding Financial Due (₹)" htmlFor="sc-due" hint="Amount to be adjusted from Full & Final settlement (e.g. unreturned property penalty)">
              <input
                id="sc-due"
                type="number"
                step="0.01"
                min="0"
                style={INPUT}
                value={clearanceForm.dueAmount}
                onChange={(e) => setClearanceForm({ ...clearanceForm, dueAmount: e.target.value })}
              />
            </HmsField>

            <HmsField label="Handover Remarks / Notes" htmlFor="sc-rem" hint="Detail equipment serial numbers, keys received, or register sign-off">
              <textarea
                id="sc-rem"
                style={TEXTAREA}
                placeholder="e.g. Returned laptop, charger and emergency room keys. Cleaned locker."
                value={clearanceForm.remarks}
                onChange={(e) => setClearanceForm({ ...clearanceForm, remarks: e.target.value })}
              />
            </HmsField>

            {error && <div role="alert" style={ERR}>{error}</div>}
          </div>
        </HmsModal>
      )}

      {/* ------------------------------------------------------------- MODAL: Exit Interview */}
      {showInterviewModal && (
        <HmsModal
          title={`Record Exit Interview: ${showInterviewModal.fullName}`}
          onClose={() => setShowInterviewModal(null)}
          busy={busy}
          width={600}
          description="Confidential feedback ledger. Visible only to HR Admin and Hospital Admin."
          footer={
            <>
              <HmsButton onClick={() => setShowInterviewModal(null)} disabled={busy}>Cancel</HmsButton>
              <HmsButton variant="primary" disabled={busy || !interviewForm.feedback.trim()} onClick={handleRecordInterview}>
                {busy ? 'Saving…' : 'Save Confidential Notes'}
              </HmsButton>
            </>
          }
        >
          <div style={COL}>
            <HmsField label="Primary Reason for Leaving" htmlFor="ei-r">
              <input
                id="ei-r"
                style={INPUT}
                value={interviewForm.exitReason}
                onChange={(e) => setInterviewForm({ ...interviewForm, exitReason: e.target.value })}
              />
            </HmsField>

            <HmsField label="Interview Feedback & Notes" htmlFor="ei-fb" required hint="Include candid staff feedback regarding hospital operations, workload, culture, management, or suggestions">
              <textarea
                id="ei-fb"
                style={{ ...TEXTAREA, minHeight: '120px' }}
                value={interviewForm.feedback}
                onChange={(e) => setInterviewForm({ ...interviewForm, feedback: e.target.value })}
                placeholder="Enter exit interview discussion summary..."
              />
            </HmsField>

            {error && <div role="alert" style={ERR}>{error}</div>}
          </div>
        </HmsModal>
      )}

      {/* ------------------------------------------------------------- MODAL: Revocation Gate */}
      {showRevokeModal && (
        <HmsModal
          title={`Execute Revocation Gate: ${showRevokeModal.fullName}`}
          onClose={() => setShowRevokeModal(null)}
          busy={busy}
          width={580}
          footer={
            <>
              <HmsButton onClick={() => setShowRevokeModal(null)} disabled={busy}>Cancel</HmsButton>
              <HmsButton variant="primary" disabled={busy} onClick={handleRevokeGate}>
                {busy ? 'Revoking Access…' : 'Confirm Revocation & Archive Worker'}
              </HmsButton>
            </>
          }
        >
          <div style={COL}>
            {v2 ? (
              <HmsNotice tone="amber">
                <strong>This cannot be undone.</strong> Every clearance is signed. Closing the exit will at once:
                <ul style={{ margin: '8px 0 0 16px', padding: 0 }}>
                  <li>Turn off the staff member's login.</li>
                  <li>Mark the worker record as exited.</li>
                  <li>Cancel their shifts after the last working day.</li>
                  <li>Make the record ready for the full and final settlement.</li>
                </ul>
              </HmsNotice>
            ) : (
            <HmsNotice tone="amber">
              <strong>Warning — Authoritative Access Revocation:</strong> All 7 departmental clearances are verified. Executing this step will immediately:
              <ul style={{ margin: '8px 0 0 16px', padding: 0 }}>
                <li>Deactivate user login credentials (`is_active = False`).</li>
                <li>Archive worker record and update status to `EXITED`.</li>
                <li>Cancel all future shift roster assignments beyond the last working day.</li>
                <li>Stage the record for Phase 8 Full & Final settlement (`READY_FOR_SETTLEMENT`).</li>
              </ul>
            </HmsNotice>
            )}

            <HmsField label="Actual Last Working Day" htmlFor="rg-lwd" required>
              <input
                id="rg-lwd"
                type="date"
                style={INPUT}
                value={revokeForm.actualLastWorkingDay}
                onChange={(e) => setRevokeForm({ actualLastWorkingDay: e.target.value })}
              />
            </HmsField>

            {error && <div role="alert" style={ERR}>{error}</div>}
          </div>
        </HmsModal>
      )}

      {/* ------------------------------------------------------------- MODAL: Withdraw Resignation */}
      {showWithdrawModal && (
        <HmsModal
          title={`Withdraw Resignation: ${showWithdrawModal.fullName}`}
          onClose={() => setShowWithdrawModal(null)}
          busy={busy}
          width={540}
          footer={
            <>
              <HmsButton onClick={() => setShowWithdrawModal(null)} disabled={busy}>Cancel</HmsButton>
              <HmsButton variant="danger" disabled={busy} onClick={handleWithdraw}>
                {busy ? 'Processing…' : 'Withdraw & Restore Active'}
              </HmsButton>
            </>
          }
        >
          <div style={COL}>
            <HmsNotice tone="blue">
              Withdrawing this resignation will cancel the exit process and restore the worker's status to <strong>Working / Active</strong>.
            </HmsNotice>

            <HmsField label="Retention / Withdrawal Reason" htmlFor="wm-r">
              <textarea
                id="wm-r"
                style={TEXTAREA}
                placeholder="e.g. Counter-offer accepted or personal circumstances resolved"
                value={withdrawForm.reason}
                onChange={(e) => setWithdrawForm({ reason: e.target.value })}
              />
            </HmsField>

            {error && <div role="alert" style={ERR}>{error}</div>}
          </div>
        </HmsModal>
      )}
    </>
  );

  if (v2) {
    const has = (c: string) => !!caps?.includes(c);
    const canManage = has('hr.manage_exits') || has('hr.approve_exit');
    const canSign = canManage || has('hr.sign_clearance');
    const q = exitSearch.trim().toLowerCase();
    const countOf = (s: string) => exits.filter((x) => x.status === s).length;
    const shown = exits
      .filter((x) => exitPill === 'all' || x.status === exitPill)
      .filter((x) => !q || `${x.fullName} ${x.workerCode} ${x.departmentName} ${x.designation} ${x.exitReason}`.toLowerCase().includes(q));
    const cleared = (x: WorkerExitRecord) => x.clearances.filter((c) => c.status === 'CLEARED' || c.status === 'WAIVED').length;
    const stageTag = (x: WorkerExitRecord) => { const st = hrExitStage(x.status); return <HrTag tone={st.tone}>{st.label}</HrTag>; };
    const list: HmsListRow[] = shown.map((x) => ({
      key: x.id, title: x.fullName, sub: [x.workerCode, x.designation].filter(Boolean).join(' · '),
      metaLeft: `${x.departmentName || '—'} · ${hrSentence(EXIT_INITIATION_LABELS[x.initiationType] || x.initiationTypeLabel)}`,
      metaRight: `Last day ${when(x.actualLastWorkingDay || x.proposedLastWorkingDay)} · ${cleared(x)} of ${x.clearances.length} cleared`,
      badge: stageTag(x),
    }));
    const activeKey = resolveActiveKey(list, picked);
    const x = exits.find((e) => e.id === activeKey);
    const dues = Number(kpis.totalDues || 0);
    return (
      <div style={COL}>
        {error && !showInitiateModal && !showClearanceModal && !showInterviewModal && !showRevokeModal && !showWithdrawModal && <HmsNotice tone="red">{error}</HmsNotice>}
        <HmsMasterDetail listId="hr-exits" title="Exits and clearances" total={exits.length} rows={list}
          search={exitSearch} onSearch={setExitSearch} searchPlaceholder="Search staff, code, department or reason"
          description="Staff leaving the hospital: notice period, the department clearances, then access revoked and the record closed."
          pills={[
            { key: 'all', label: 'All', count: exits.length },
            ...HR_EXIT_STATUSES.filter((s) => countOf(s) > 0 || s === exitPill).map((s) => {
              const n = countOf(s);
              return { key: s, label: hrExitStage(s).label, count: n, tone: n && (s === 'CLEARANCE_PENDING' || s === 'CLEARANCE_COMPLETED') ? 'amber' as const : undefined };
            }),
          ]}
          activePill={exitPill} onPill={(k) => { setExitPill(k); setPicked(null); }} selectedKey={activeKey} onSelect={setPicked}
          headerAction={<div style={{ display: 'flex', gap: '8px' }}>
            <HmsButton variant="ghost" icon={RefreshCw} onClick={() => void loadData()} disabled={busy}>Refresh</HmsButton>
            {canManage && <HmsButton icon={UserMinus} onClick={() => setShowInitiateModal(true)}>Start an exit</HmsButton>}
          </div>}
          leftExtra={<div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ display: 'flex' }}>
              <select aria-label="Department" value={filterDept} onChange={(e) => { setFilterDept(e.target.value); setPicked(null); }} style={{ ...INPUT, width: 'auto', minWidth: '200px' }}>
                <option value="">All departments</option>
                {departments.map((d) => <option key={d.code} value={d.code}>{d.name}</option>)}
              </select>
            </div>
            {dues > 0 && <div style={{ fontSize: '13px', color: T['st-danger-text'], fontWeight: 600 }}>Outstanding dues flagged: ₹{dues.toLocaleString('en-IN')}</div>}
          </div>}
          layout="table" tableHeaders={{ title: 'Staff member', metaLeft: 'Department · type', metaRight: 'Last day · clearances', badge: 'Stage' }}
          primaryLabel="open" detailLabel="Exit"
          emptyText={busy && !overview ? 'Loading…' : q || exitPill !== 'all' ? 'No exits match this search or filter.' : 'No staff are leaving.'}
          renderDetail={() => {
            if (!x) return <HmsEmpty>{list.length ? 'Select an exit.' : 'Nothing to show.'}</HmsEmpty>;
            const open = x.status !== 'REVOKED_AND_CLOSED' && x.status !== 'WITHDRAWN';
            const ready = x.status === 'CLEARANCE_COMPLETED';
            const xDues = x.clearances.reduce((n, c) => n + Number(c.dueAmount || 0), 0);
            return (
              <>
                <HmsDetailHeader icon={UserMinus} title={x.fullName} badge={stageTag(x)} subtitle={[x.workerCode, x.designation, x.departmentName].filter(Boolean).join(' · ')} />
                <HmsDetailBody>
                  {xDues > 0 && <HmsNotice tone="red">Dues flagged: ₹{xDues.toLocaleString('en-IN')}, to be adjusted in the full and final settlement.</HmsNotice>}
                  {open && !ready && <HmsNotice tone="blue">Access can be revoked once every clearance is cleared or waived ({cleared(x)} of {x.clearances.length} so far).</HmsNotice>}
                  <HmsSection title="Exit">
                    <HmsRow label="Type" value={hrSentence(EXIT_INITIATION_LABELS[x.initiationType] || x.initiationTypeLabel)} />
                    <HmsRow label="Resignation date" value={when(x.resignationDate)} />
                    <HmsRow label="Notice period" value={`${x.noticePeriodDays} days`} />
                    <HmsRow label="Proposed last day" value={when(x.proposedLastWorkingDay)} />
                    {x.actualLastWorkingDay && <HmsRow label="Actual last day" value={when(x.actualLastWorkingDay)} />}
                    {x.initiatedBy && <HmsRow label="Started by" hint={when(x.initiatedAt)} value={x.initiatedBy} />}
                    {x.revokedAt && <HmsRow label="Access revoked" hint={x.revokedBy ? `by ${x.revokedBy}` : undefined} value={when(x.revokedAt)} />}
                    {x.withdrawalReason && <HmsRow label="Withdrawn" hint={x.withdrawalReason} value="" />}
                    <HmsRow label="Reason" hint={x.exitReason || '—'} value="" last />
                  </HmsSection>
                  <HmsSection title={`Clearances (${cleared(x)} of ${x.clearances.length})`}>
                    {x.clearances.length === 0 ? <HmsEmpty>No clearances.</HmsEmpty> : x.clearances.map((c, i) => {
                      const m = CLEARANCE_STATUS_META[c.status];
                      const due = Number(c.dueAmount || 0);
                      return (
                        <HmsRow key={c.id} last={i === x.clearances.length - 1}
                          label={CLEARANCE_CATEGORY_LABELS[c.category] || c.categoryLabel || c.category}
                          hint={<>
                            {c.clearedBy ? `${c.clearedBy} · ${when(c.clearedAt)}` : 'Waiting for sign-off'}
                            {due > 0 ? ` · dues ₹${due.toLocaleString('en-IN')}` : ''}
                            {c.remarks ? <><br />{c.remarks}</> : null}
                          </>}
                          value={<span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                            <HrTag tone={m?.tone || 'gray'}>{hrSentence(m?.label || c.statusLabel)}</HrTag>
                            {open && canSign && (
                              <HmsButton size="sm" variant="ghost" onClick={() => {
                                setClearanceForm({ status: c.status === 'PENDING' ? '' : c.status, dueAmount: c.dueAmount || '0.00', remarks: c.remarks || '' });
                                setShowClearanceModal(c);
                              }}>Sign / update</HmsButton>
                            )}
                          </span>} />
                      );
                    })}
                  </HmsSection>
                  {x.exitInterviewFeedback && (
                    <HmsSection title="Exit interview (confidential)">
                      <div style={{ fontSize: '14px', lineHeight: 1.5 }}>{x.exitInterviewFeedback}</div>
                    </HmsSection>
                  )}
                </HmsDetailBody>
                {open && (has('hr.manage_exits') || has('hr.approve_exit')) && (
                  <HmsDetailFooter>
                    {has('hr.approve_exit') && (
                      <HmsButton variant="primary" icon={Lock} disabled={!ready} title={ready ? undefined : 'Every clearance must be cleared or waived first.'} onClick={() => {
                        setRevokeForm({ actualLastWorkingDay: x.proposedLastWorkingDay || '' });
                        setShowRevokeModal(x);
                      }}>Revoke access & close</HmsButton>
                    )}
                    {has('hr.manage_exits') && (
                      <HmsButton icon={MessageSquare} onClick={() => { setInterviewForm({ feedback: x.exitInterviewFeedback || '', exitReason: x.exitReason || '' }); setShowInterviewModal(x); }}>
                        Exit interview
                      </HmsButton>
                    )}
                    <HmsButton variant="danger" onClick={() => { setWithdrawForm({ reason: '' }); setShowWithdrawModal(x); }}>Withdraw</HmsButton>
                  </HmsDetailFooter>
                )}
              </>
            );
          }}
        />
        {dialogs}
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* KPI Stat Strip */}
      <HmsStatStrip
        items={[
          { label: 'Active Notice', value: `${kpis.activeNotice} staff`, tone: 'amber' },
          { label: 'In Clearance', value: `${kpis.clearancePending} departures`, tone: 'default' },
          { label: 'Ready for Revocation', value: `${kpis.readyForRevocation} verified`, tone: 'green' },
          { label: 'Access Revoked & Closed', value: `${kpis.revokedAndClosed} exits`, tone: 'default' },
          { label: 'Flagged Outstanding Dues', value: `₹${Number(kpis.totalDues || 0).toLocaleString('en-IN')}`, tone: Number(kpis.totalDues || 0) > 0 ? 'red' : 'green' },
        ]}
      />

      {error && <HmsNotice tone="red">{error}</HmsNotice>}

      {/* Main Container */}
      <div style={{ ...PANEL, padding: '20px' }}>
        {/* Controls Bar */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px', flexWrap: 'wrap', gap: '12px' }}>
          <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
            <select
              style={{ ...INPUT, width: '220px' }}
              value={filterDept}
              onChange={(e) => setFilterDept(e.target.value)}
              aria-label="Filter by department"
            >
              <option value="">All Departments</option>
              {departments.map((d) => (
                <option key={d.code} value={d.code}>{d.name}</option>
              ))}
            </select>

            <select
              style={{ ...INPUT, width: '200px' }}
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              aria-label="Filter by status"
            >
              <option value="">All Exit Statuses</option>
              <option value="NOTICE_PERIOD">Active Notice Period</option>
              <option value="CLEARANCE_PENDING">Clearances In Progress</option>
              <option value="CLEARANCE_COMPLETED">Ready for Revocation Gate</option>
              <option value="REVOKED_AND_CLOSED">Access Revoked & Closed</option>
              <option value="WITHDRAWN">Withdrawn</option>
            </select>

            <HmsButton icon={RefreshCw} onClick={() => void loadData()} disabled={busy}>
              Refresh
            </HmsButton>
          </div>

          <HmsButton variant="primary" icon={UserMinus} onClick={() => setShowInitiateModal(true)}>
            Initiate Departure / Exit
          </HmsButton>
        </div>

        {/* Exits Ledger List */}
        {exits.length === 0 ? (
          <HmsEmpty>No staff departure records match your selection.</HmsEmpty>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {exits.map((ex) => {
              const meta = EXIT_STATUS_META[ex.status] || { label: ex.statusLabel, tone: 'gray', color: '#64748b', bg: '#f8fafc', border: '#e2e8f0' };
              const isSelected = selectedExit?.id === ex.id;
              const clearedCount = ex.clearances.filter((c) => c.status === 'CLEARED' || c.status === 'WAIVED').length;
              const totalCount = ex.clearances.length;
              const hasFlaggedDues = ex.clearances.some((c) => Number(c.dueAmount || 0) > 0);
              const isReadyForRevocation = ex.status === 'CLEARANCE_COMPLETED';
              const isClosed = ex.status === 'REVOKED_AND_CLOSED';
              const isWithdrawn = ex.status === 'WITHDRAWN';

              return (
                <div
                  key={ex.id}
                  style={{
                    border: isSelected ? '2px solid #2563eb' : '1px solid #e2e8f0',
                    borderRadius: '10px',
                    padding: '16px 18px',
                    background: isSelected ? '#f8fafc' : '#ffffff',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '10px' }}>
                    <div>
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                        <span style={{ fontWeight: 600, fontSize: '16px', color: '#0f172a' }}>{ex.fullName}</span>
                        <span style={{ fontSize: '13px', color: '#64748b' }}>({ex.workerCode})</span>
                        <HmsBadge tone={meta.tone}>{meta.label.toUpperCase()}</HmsBadge>
                        <HmsBadge tone="gray">{EXIT_INITIATION_LABELS[ex.initiationType]}</HmsBadge>
                      </div>
                      <div style={{ fontSize: '13px', color: '#475569', marginTop: '4px' }}>
                        {ex.designation} · {ex.departmentName} · Resignation: {when(ex.resignationDate)} · Proposed LWD: <strong>{when(ex.proposedLastWorkingDay)}</strong>
                        {ex.actualLastWorkingDay && <span> · Actual Exit: <strong>{when(ex.actualLastWorkingDay)}</strong></span>}
                      </div>
                      {ex.exitReason && (
                        <div style={{ fontSize: '12px', color: '#64748b', marginTop: '4px' }}>
                          Reason: <em>{ex.exitReason}</em>
                        </div>
                      )}
                    </div>

                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                      <HmsButton
                        size="sm"
                        onClick={() => setSelectedExit(isSelected ? null : ex)}
                      >
                        {isSelected ? 'Hide Clearances' : `Clearance Checklist (${clearedCount}/${totalCount})`}
                      </HmsButton>

                      {!isClosed && !isWithdrawn && (
                        <>
                          <HmsButton
                            size="sm"
                            icon={MessageSquare}
                            onClick={() => {
                              setInterviewForm({ feedback: ex.exitInterviewFeedback || '', exitReason: ex.exitReason || '' });
                              setShowInterviewModal(ex);
                            }}
                          >
                            Exit Interview
                          </HmsButton>

                          {isReadyForRevocation ? (
                            <HmsButton
                              size="sm"
                              variant="primary"
                              icon={Lock}
                              onClick={() => {
                                setRevokeForm({ actualLastWorkingDay: ex.proposedLastWorkingDay || '' });
                                setShowRevokeModal(ex);
                              }}
                            >
                              Revoke & Finalize
                            </HmsButton>
                          ) : (
                            <HmsButton
                              size="sm"
                              disabled
                              title="All 7 departmental clearances must be cleared or waived before final access revocation."
                            >
                              Revocation Locked
                            </HmsButton>
                          )}

                          <HmsButton
                            size="sm"
                            variant="danger"
                            onClick={() => {
                              setWithdrawForm({ reason: '' });
                              setShowWithdrawModal(ex);
                            }}
                          >
                            Withdraw
                          </HmsButton>
                        </>
                      )}

                      {isClosed && (
                        <HmsBadge tone="gray">ACCESS REVOKED ({when(ex.revokedAt)})</HmsBadge>
                      )}
                    </div>
                  </div>

                  {/* Clearance Progress Bar */}
                  <div style={{ marginTop: '12px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: '#64748b', marginBottom: '4px' }}>
                      <span>Departmental Clearance Progress: <strong>{clearedCount} of {totalCount} signed off</strong></span>
                      {hasFlaggedDues && <span style={{ color: '#dc2626', fontWeight: 600 }}>Outstanding Dues Flagged</span>}
                    </div>
                    <div style={{ width: '100%', height: '7px', background: '#e2e8f0', borderRadius: '4px', overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${totalCount ? Math.round((clearedCount / totalCount) * 100) : 0}%`,
                          height: '100%',
                          background: isReadyForRevocation || isClosed ? '#16a34a' : '#2563eb',
                          transition: 'width 0.3s ease',
                        }}
                      />
                    </div>
                  </div>

                  {/* Expanded Clearance Checklist & Detail */}
                  {isSelected && (
                    <div style={{ marginTop: '16px', paddingTop: '16px', borderTop: '1px solid #e2e8f0' }}>
                      <div style={{ fontWeight: 600, fontSize: '14px', marginBottom: '10px', color: '#1e293b' }}>
                        Custodial & Departmental Clearances
                      </div>

                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '10px' }}>
                        {ex.clearances.map((c) => {
                          const cMeta = CLEARANCE_STATUS_META[c.status] || { label: c.statusLabel, tone: 'gray', color: '#64748b', bg: '#f8fafc', border: '#e2e8f0' };
                          const dueNum = Number(c.dueAmount || 0);

                          return (
                            <div
                              key={c.id}
                              style={{
                                border: `1px solid ${cMeta.border}`,
                                background: cMeta.bg,
                                borderRadius: '8px',
                                padding: '12px 14px',
                                display: 'flex',
                                flexDirection: 'column',
                                justifyContent: 'space-between',
                                gap: '6px',
                              }}
                            >
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                                <div>
                                  <div style={{ fontWeight: 600, fontSize: '13px', color: '#0f172a' }}>
                                    {CLEARANCE_CATEGORY_LABELS[c.category] || c.category}
                                  </div>
                                  <div style={{ fontSize: '12px', color: '#475569' }}>
                                    {c.title}
                                  </div>
                                </div>
                                <HmsBadge tone={cMeta.tone}>{cMeta.label}</HmsBadge>
                              </div>

                              <div style={{ fontSize: '12px', color: '#64748b' }}>
                                {c.description}
                              </div>

                              {dueNum > 0 && (
                                <div style={{ fontSize: '12px', color: '#dc2626', fontWeight: 600 }}>
                                  Flagged Dues: ₹{dueNum.toLocaleString('en-IN')}
                                </div>
                              )}

                              {c.remarks && (
                                <div style={{ fontSize: '12px', color: '#334155', fontStyle: 'italic', background: '#ffffff', padding: '4px 8px', borderRadius: '4px' }}>
                                  "{c.remarks}"
                                </div>
                              )}

                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '6px', paddingTop: '6px', borderTop: '1px solid rgba(0,0,0,0.06)' }}>
                                <span style={{ fontSize: '11px', color: '#64748b' }}>
                                  {c.clearedBy ? `By ${c.clearedBy} on ${when(c.clearedAt)}` : 'Awaiting sign-off'}
                                </span>
                                {!isClosed && !isWithdrawn && (
                                  <HmsButton
                                    size="sm"
                                    onClick={() => {
                                      setClearanceForm({
                                        status: c.status === 'PENDING' ? '' : c.status,
                                        dueAmount: c.dueAmount || '0.00',
                                        remarks: c.remarks || '',
                                      });
                                      setShowClearanceModal(c);
                                    }}
                                  >
                                    Sign / Update
                                  </HmsButton>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Restricted Exit Interview feedback */}
                      {ex.exitInterviewFeedback && (
                        <div style={{ marginTop: '14px', padding: '12px 14px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                          <div style={{ display: 'flex', gap: '6px', alignItems: 'center', fontWeight: 600, fontSize: '13px', color: '#334155', marginBottom: '4px' }}>
                            <ShieldAlert size={15} color="#d97706" />
                            Confidential Exit Interview Notes (Restricted)
                          </div>
                          <div style={{ fontSize: '13px', color: '#1e293b' }}>
                            {ex.exitInterviewFeedback}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {dialogs}
    </div>
  );
};
