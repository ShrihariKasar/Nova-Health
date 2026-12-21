import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Calendar,
  CheckCircle,
  Plus,
  RefreshCw,
  FileText,
  Search,
  ShieldAlert,
  Building2,
  Check,
  X
} from 'lucide-react';
import {
  PANEL,
  HmsButton,
  HmsCountChips,
  HmsDetailBody,
  HmsDetailFooter,
  HmsDetailHeader,
  HmsEmpty,
  HmsField,
  HmsMasterDetail,
  HmsModal,
  HmsNotice,
  HmsRow,
  HmsSection,
  HmsStatusPill,
  HmsTable,
  INPUT,
  TEXTAREA,
  resolveActiveKey
} from '../../components/hms';
import type { HmsColumn, HmsListRow } from '../../components/hms';
import { useUiPrefs } from '../../styles/useUiPrefs';
import { T } from '../../styles/tokens';
import { HrTag } from './hrUi';
import api from '../../services/api';
import {
  hrService,
  serverMessage,
  EscalatedLeaveRequest,
  HospitalHoliday,
  LeaveBalancesLedger,
  LeaveType
} from '../../services/hrService';

type Notify = (m: string, tone?: 'success' | 'error') => void;
/** New look: "5 Dec 2026" from "2026-12-05" (or an ISO time). */
/** New look: the short form of a leave type for a column header: "EL" from "Earned / Privilege Leave (EL)", else its code. */
const shortOf = (t: { code: string; name: string }) => /\(([A-Z]{1,4})\)$/.exec(t.name || '')?.[1] || t.code;
const dayLabel = (d: string) => new Date(`${d.slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

interface LeaveHolidaysViewProps {
  notify: Notify;
  /** holds hr.manage_leave: only then is the escalated queue loaded (the server refuses it to everyone else) */
  canDecide?: boolean;
}

export const LeaveHolidaysView: React.FC<LeaveHolidaysViewProps> = ({ notify, canDecide = false }) => {
  const v2 = useUiPrefs().theme === 'v2';
  const [subTab, setSubTab] = useState<'escalations' | 'holidays' | 'balances'>(canDecide ? 'escalations' : 'balances');
  const [loading, setLoading] = useState(false);

  // Escalations state
  const [escalations, setEscalations] = useState<EscalatedLeaveRequest[]>([]);
  const [selectedEscalation, setSelectedEscalation] = useState<EscalatedLeaveRequest | null>(null);
  const [decisionAction, setDecisionAction] = useState<'APPROVE' | 'REJECT' | null>(null);
  const [decisionNotes, setDecisionNotes] = useState('');
  const [deciding, setDeciding] = useState(false);
  const [decisionError, setDecisionError] = useState('');

  // Holidays state
  const [holidays, setHolidays] = useState<HospitalHoliday[]>([]);
  const [holidayYear, setHolidayYear] = useState<number>(new Date().getFullYear());
  const [isNewHolidayOpen, setIsNewHolidayOpen] = useState(false);
  const [newHolidayName, setNewHolidayName] = useState('');
  const [newHolidayDate, setNewHolidayDate] = useState('');
  const [newHolidayRestricted, setNewHolidayRestricted] = useState(false);
  const [newHolidayDescription, setNewHolidayDescription] = useState('');
  const [savingHoliday, setSavingHoliday] = useState(false);
  const [holidayError, setHolidayError] = useState('');

  // Balances directory state
  const [balancesLedger, setBalancesLedger] = useState<LeaveBalancesLedger | null>(null);
  const [departments, setDepartments] = useState<{ code: string; name: string }[]>([]);
  const [leaveTypes, setLeaveTypes] = useState<LeaveType[]>([]);
  const [filterDept, setFilterDept] = useState('');
  const [searchWorker, setSearchWorker] = useState('');
  // new look: the escalation open in the side panel, its search and pill
  const [picked, setPicked] = useState<string | null>(null);
  const [escSearch, setEscSearch] = useState('');
  const [escPill, setEscPill] = useState('all');

  // Fetch departments
  useEffect(() => {
    api.get<{ code: string; name: string }[]>('/organization/departments')
      .then((r) => setDepartments(r.data))
      .catch(() => setDepartments([]));
  }, []);

  // Fetch leave types
  useEffect(() => {
    hrService.leaveTypes().then(setLeaveTypes).catch(() => setLeaveTypes([]));
  }, []);

  // Load escalations
  const loadEscalations = useCallback(async () => {
    if (!canDecide) return;
    try {
      const data = await hrService.escalatedLeaves();
      setEscalations(data);
    } catch (err) {
      notify(serverMessage(err, 'Failed to load escalated leave requests.'), 'error');
    }
  }, [notify, canDecide]);

  // Load holidays
  const loadHolidays = useCallback(async () => {
    try {
      const data = await hrService.holidays(holidayYear);
      setHolidays(data);
    } catch (err) {
      notify(serverMessage(err, 'Failed to load hospital holidays.'), 'error');
    }
  }, [holidayYear, notify]);

  // Load balances directory
  const loadBalances = useCallback(async () => {
    try {
      const data = await hrService.leaveBalancesLedger({
        department: filterDept || undefined,
        year: holidayYear,
      });
      setBalancesLedger(data);
    } catch (err) {
      notify(serverMessage(err, 'Failed to load leave balances directory.'), 'error');
    }
  }, [filterDept, holidayYear, notify]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    await Promise.all([loadEscalations(), loadHolidays(), loadBalances()]);
    setLoading(false);
  }, [loadEscalations, loadHolidays, loadBalances]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Handle Decision
  const handleDecide = async () => {
    if (!selectedEscalation || !decisionAction) return;
    if (decisionAction === 'REJECT' && !decisionNotes.trim()) {
      setDecisionError('Please provide a reason when rejecting an escalated request.');
      return;
    }

    setDeciding(true);
    setDecisionError('');
    try {
      const res = await hrService.decideEscalatedLeave(
        selectedEscalation.id,
        decisionAction === 'APPROVE',
        decisionNotes.trim()
      );
      notify(`Leave request #${selectedEscalation.id} has been ${res.status.toLowerCase()} by HR.`, 'success');
      setSelectedEscalation(null);
      setDecisionAction(null);
      setDecisionNotes('');
      await Promise.all([loadEscalations(), loadBalances()]);
    } catch (err) {
      setDecisionError(serverMessage(err, 'Failed to register decision.'));
    } finally {
      setDeciding(false);
    }
  };

  // Handle Create Holiday
  const handleCreateHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newHolidayName.trim() || !newHolidayDate) {
      setHolidayError('Holiday name and date are required.');
      return;
    }
    setSavingHoliday(true);
    setHolidayError('');
    try {
      await hrService.createHoliday({
        name: newHolidayName.trim(),
        date: newHolidayDate,
        isRestricted: newHolidayRestricted,
        description: newHolidayDescription.trim(),
      });
      notify('Hospital holiday added to official calendar.', 'success');
      setIsNewHolidayOpen(false);
      setNewHolidayName('');
      setNewHolidayDate('');
      setNewHolidayRestricted(false);
      setNewHolidayDescription('');
      await loadHolidays();
    } catch (err) {
      setHolidayError(serverMessage(err, 'Failed to save holiday.'));
    } finally {
      setSavingHoliday(false);
    }
  };

  const pendingExceptionsCount = useMemo(() => escalations.filter((e) => e.isPolicyException).length, [escalations]);

  // Filtered rows in directory
  const filteredRows = useMemo(() => {
    if (!balancesLedger?.rows) return [];
    if (!searchWorker.trim()) return balancesLedger.rows;
    const q = searchWorker.toLowerCase();
    return balancesLedger.rows.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.workerCode.toLowerCase().includes(q) ||
        (r.employeeCode && r.employeeCode.toLowerCase().includes(q))
    );
  }, [balancesLedger, searchWorker]);

  // the decision and new-holiday dialogs, shared by both looks
  const dialogs = (
    <>
      {/* ============================================================== */}
      {/* MODAL: Decide Escalated Leave Request                          */}
      {/* ============================================================== */}
      {selectedEscalation && decisionAction && (
        <HmsModal
          title={`HR Decision · Request #${selectedEscalation.id}`}
          onClose={() => {
            setSelectedEscalation(null);
            setDecisionAction(null);
          }}
          busy={deciding}
          width={520}
          footer={
            <>
              <HmsButton
                onClick={() => {
                  setSelectedEscalation(null);
                  setDecisionAction(null);
                }}
                disabled={deciding}
              >
                Cancel
              </HmsButton>
              <button
                onClick={handleDecide}
                disabled={deciding || (decisionAction === 'REJECT' && !decisionNotes.trim())}
                style={{
                  padding: '8px 18px',
                  backgroundColor: decisionAction === 'APPROVE' ? '#16a34a' : '#dc2626',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '8px',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: deciding ? 'not-allowed' : 'pointer',
                }}
              >
                {deciding ? 'Submitting…' : `Confirm ${decisionAction === 'APPROVE' ? 'Approval' : 'Rejection'}`}
              </button>
            </>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div
              style={{
                padding: '12px 16px',
                backgroundColor: decisionAction === 'APPROVE' ? '#f0fdf4' : '#fef2f2',
                border: `1px solid ${decisionAction === 'APPROVE' ? '#bbf7d0' : '#fecaca'}`,
                borderRadius: '8px',
                fontSize: '13px',
                color: decisionAction === 'APPROVE' ? '#166534' : '#991b1b',
              }}
            >
              You are about to <strong>{decisionAction.toLowerCase()}</strong> the leave request for{' '}
              <strong>{selectedEscalation.workerName}</strong> ({selectedEscalation.daysCount} working days of {selectedEscalation.leaveTypeName || selectedEscalation.leaveTypeCode}).
            </div>

            {selectedEscalation.isPolicyException && (
              <HmsNotice tone="amber">
                This request was flagged as a <strong>Policy Exception</strong> because it exceeds the standard remaining leave balance. Approving will register the days as an authorized hospital exception.
              </HmsNotice>
            )}

            <HmsField
              label="HR Administrative Notes"
              htmlFor="dec-notes"
              required={decisionAction === 'REJECT'}
              hint="Required for rejection; recorded permanently in the staff audit trail."
            >
              <textarea
                id="dec-notes"
                style={TEXTAREA}
                rows={3}
                value={decisionNotes}
                onChange={(e) => setDecisionNotes(e.target.value)}
                placeholder={decisionAction === 'APPROVE' ? 'Optional clearance or policy note…' : 'State the reason for rejecting this leave request…'}
              />
            </HmsField>

            {decisionError && <div style={{ color: '#dc2626', fontSize: '13px' }}>{decisionError}</div>}
          </div>
        </HmsModal>
      )}

      {/* ============================================================== */}
      {/* MODAL: Add Hospital Holiday                                    */}
      {/* ============================================================== */}
      {isNewHolidayOpen && (
        <HmsModal
          title="Add Observed Hospital Holiday"
          onClose={() => setIsNewHolidayOpen(false)}
          busy={savingHoliday}
          width={500}
          footer={
            <>
              <HmsButton onClick={() => setIsNewHolidayOpen(false)} disabled={savingHoliday}>
                Cancel
              </HmsButton>
              <HmsButton
                variant="primary"
                disabled={savingHoliday || !newHolidayName.trim() || !newHolidayDate}
                onClick={handleCreateHoliday}
              >
                {savingHoliday ? 'Saving…' : 'Add Holiday'}
              </HmsButton>
            </>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <HmsField label="Holiday Name" htmlFor="h-name" required>
              <input
                id="h-name"
                style={INPUT}
                placeholder="e.g. Independence Day, Diwali, Eid"
                value={newHolidayName}
                onChange={(e) => setNewHolidayName(e.target.value)}
              />
            </HmsField>

            <HmsField label="Observed Date" htmlFor="h-date" required>
              <input
                id="h-date"
                type="date"
                style={INPUT}
                value={newHolidayDate}
                onChange={(e) => setNewHolidayDate(e.target.value)}
              />
            </HmsField>

            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={newHolidayRestricted}
                onChange={(e) => setNewHolidayRestricted(e.target.checked)}
              />
              <span>Restricted / Optional Holiday (applies only to eligible staff)</span>
            </label>

            <HmsField label="Description / Notes" htmlFor="h-desc">
              <input
                id="h-desc"
                style={INPUT}
                placeholder="e.g. Official national holiday; OPD closed, emergency on duty"
                value={newHolidayDescription}
                onChange={(e) => setNewHolidayDescription(e.target.value)}
              />
            </HmsField>

            {holidayError && <div style={{ color: '#dc2626', fontSize: '13px' }}>{holidayError}</div>}
          </div>
        </HmsModal>
      )}
    </>
  );

  if (v2) {
    const tabs = canDecide ? (['escalations', 'holidays', 'balances'] as const) : (['holidays', 'balances'] as const);
    const yearSelect = (
      <select aria-label="Year" value={holidayYear} onChange={(e) => setHolidayYear(Number(e.target.value))} style={{ ...INPUT, width: 'auto' }}>
        {[2025, 2026, 2027].map((y) => <option key={y} value={y}>{y}</option>)}
      </select>
    );
    const escTag = (e: EscalatedLeaveRequest) => (e.isPolicyException ? <HrTag tone="red">Policy exception</HrTag> : <HrTag tone="amber">Escalated</HrTag>);
    const decide = (e: EscalatedLeaveRequest, action: 'APPROVE' | 'REJECT') => {
      setSelectedEscalation(e); setDecisionAction(action); setDecisionError('');
      setDecisionNotes(action === 'APPROVE' ? 'Approved under HR administrative clearance.' : '');
    };

    let body: React.ReactNode;
    if (subTab === 'escalations' && canDecide) {
      const q = escSearch.toLowerCase();
      const sets: Record<string, EscalatedLeaveRequest[]> = {
        all: escalations, exception: escalations.filter((e) => e.isPolicyException), escalated: escalations.filter((e) => !e.isPolicyException),
      };
      const shown = (sets[escPill] || escalations).filter((e) => !q || `${e.workerName} ${e.department?.name || ''} ${e.leaveTypeName || ''} ${e.raisedBy}`.toLowerCase().includes(q));
      const list: HmsListRow[] = shown.map((e) => ({
        key: e.id, title: e.workerName, sub: `Raised by ${e.raisedBy}`,
        metaLeft: `${e.department?.name || e.department?.code || '—'} · ${e.leaveTypeName || e.leaveTypeCode || 'Leave'}`,
        metaRight: `${dayLabel(e.start)} – ${dayLabel(e.end)} · ${e.daysCount} d`,
        badge: escTag(e),
      }));
      const activeKey = resolveActiveKey(list, picked);
      const e = escalations.find((x) => x.id === activeKey);
      body = (
        <HmsMasterDetail listId="hr-leave-escalations" title="Escalated leave" total={escalations.length} rows={list}
          search={escSearch} onSearch={setEscSearch} searchPlaceholder="Search staff, department, leave type or who raised it"
          description="Requests over the yearly quota, from department heads, or left more than 48 hours without a department decision."
          pills={[
            { key: 'all', label: 'All', count: escalations.length },
            { key: 'exception', label: 'Policy exceptions', count: sets.exception.length, tone: sets.exception.length ? 'red' : undefined },
            { key: 'escalated', label: 'Escalated', count: sets.escalated.length, tone: sets.escalated.length ? 'amber' : undefined },
          ]}
          activePill={escPill} onPill={(k) => { setEscPill(k); setPicked(null); }} selectedKey={activeKey} onSelect={setPicked}
          layout="table" tableHeaders={{ title: 'Staff member', metaLeft: 'Department · leave type', metaRight: 'Dates · working days', badge: 'Status' }}
          primaryLabel="open" detailLabel="Escalated leave request"
          emptyText={loading ? 'Loading…' : q ? 'No requests match this search.' : 'No escalated leave is waiting. All leave is within quota or already decided.'}
          renderDetail={() => {
            if (!e) return <HmsEmpty>{list.length ? 'Select a request.' : 'Nothing to show.'}</HmsEmpty>;
            return (
              <>
                <HmsDetailHeader icon={ShieldAlert} title={e.workerName} badge={escTag(e)} subtitle={e.department?.name || e.department?.code} />
                <HmsDetailBody>
                  <HmsNotice tone={e.isPolicyException ? 'red' : 'amber'}>
                    {e.escalationReason || (e.isPolicyException ? 'More than the leave still available.' : 'From a department head, or waiting more than 48 hours.')}
                  </HmsNotice>
                  <HmsSection title={e.kind === 'SWAP' ? 'Shift swap' : 'Leave'}>
                    <HmsRow label="Leave type" value={e.leaveTypeName || e.leaveTypeCode || 'Leave'} />
                    <HmsRow label="Dates" value={`${dayLabel(e.start)} – ${dayLabel(e.end)}`} />
                    <HmsRow label="Working days" value={`${e.daysCount}`} />
                    <HmsRow label="Raised by" hint={e.raisedAt ? dayLabel(e.raisedAt) : undefined} value={e.raisedBy} />
                    <HmsRow label="Reason" hint={e.reason} value="" last={!e.documentRef} />
                    {e.documentRef && (
                      <HmsRow label="Proof" last value={
                        <a href={`/api/documents/files/${e.documentRef}/download/`} target="_blank" rel="noopener noreferrer"
                          style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontWeight: 600, color: T['primary-strong'] }}>
                          <FileText size={14} aria-hidden /> View attached proof
                        </a>
                      } />
                    )}
                  </HmsSection>
                </HmsDetailBody>
                <HmsDetailFooter>
                  <HmsButton variant="primary" icon={Check} onClick={() => decide(e, 'APPROVE')}>Approve</HmsButton>
                  <HmsButton variant="danger" icon={X} onClick={() => decide(e, 'REJECT')}>Reject</HmsButton>
                </HmsDetailFooter>
              </>
            );
          }}
        />
      );
    } else if (subTab === 'holidays') {
      const cols: HmsColumn<HospitalHoliday>[] = [
        { key: 'date', header: 'Date', render: (h) => <span style={{ whiteSpace: 'nowrap' }}>{dayLabel(h.date)}</span> },
        { key: 'day', header: 'Day', render: (h) => new Date(`${h.date.slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'long' }) },
        { key: 'name', header: 'Holiday', render: (h) => <span style={{ fontWeight: 600 }}>{h.name}</span> },
        { key: 'desc', header: 'Description', render: (h) => h.description || '—' },
        { key: 'type', header: 'Type', render: (h) => (h.isRestricted ? <HmsStatusPill state="waiting" label="Restricted / optional" /> : <HmsStatusPill state="neutral" label="Hospital holiday" />) },
      ];
      body = (
        <HmsTable<HospitalHoliday> caption={`Hospital holidays ${holidayYear} (${holidays.length})`} showCaption columns={cols} rows={holidays} rowKey={(h) => h.id}
          loading={loading}
          empty={`No holidays recorded for ${holidayYear}.${canDecide ? ' Use "Add holiday" to set the hospital\'s non-working days.' : ''}`} />
      );
    } else {
      const types = balancesLedger?.types || [];
      const cols: HmsColumn<LeaveBalancesLedger['rows'][number]>[] = [
        { key: 'name', header: 'Staff member', render: (r) => (
          <div><div style={{ fontWeight: 600 }}>{r.name}</div><div style={{ fontSize: '12px', color: T['text-secondary'] }}>{r.workerCode}{r.employeeCode && r.employeeCode !== r.workerCode ? ` · ${r.employeeCode}` : ''}</div></div>
        ) },
        { key: 'dept', header: 'Department', render: (r) => r.department || r.departmentCode || '—' },
        { key: 'designation', header: 'Designation', render: (r) => r.designation || '—' },
        ...types.map((t): HmsColumn<LeaveBalancesLedger['rows'][number]> => ({
          key: `bal-${t.code}`, header: shortOf(t), align: 'right', mono: true,
          render: (r) => {
            const b = r.balances[t.code];
            if (!b) return <span style={{ color: T['text-muted'] }}>—</span>;
            return <span><span style={{ fontWeight: 700, color: b.available <= 1 ? T['st-danger-text'] : undefined }}>{b.available}</span> / {b.allocated}</span>;
          },
        })),
      ];
      body = (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', minWidth: 0 }}>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <input type="search" aria-label="Search staff" placeholder="Search staff name or code" value={searchWorker} onChange={(e) => setSearchWorker(e.target.value)} style={{ ...INPUT, width: '260px' }} />
            <select aria-label="Department" value={filterDept} onChange={(e) => setFilterDept(e.target.value)} style={{ ...INPUT, width: 'auto', minWidth: '200px' }}>
              <option value="">All departments</option>
              {departments.map((d) => <option key={d.code} value={d.code}>{d.name}</option>)}
            </select>
          </div>
          <HmsTable<LeaveBalancesLedger['rows'][number]> caption={`Leave balances ${balancesLedger?.year || holidayYear} (${filteredRows.length})`} showCaption
            columns={cols} rows={filteredRows} rowKey={(r) => r.workerId} loading={loading && !balancesLedger}
            empty={searchWorker.trim() || filterDept ? 'No balances match this search or department.' : 'No leave balances recorded.'} />
          {types.length > 0 && (
            <div style={{ fontSize: '12px', color: T['text-secondary'] }}>
              {types.map((t) => `${shortOf(t)}: ${(t.name || t.code).replace(/\s*\([A-Z]+\)$/, '')}${t.isPaid ? '' : ' (unpaid)'}`).join(' · ')}. Each cell: days left / days given; red: one day or less left.
            </div>
          )}
        </div>
      );
    }

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
          <HmsCountChips label="Leave lists" value={subTab} onChange={(t) => { setSubTab(t as typeof subTab); setPicked(null); }} items={tabs.map((t) => (
            t === 'escalations'
              ? { key: t, label: 'Escalated leave', count: escalations.length, state: escalations.length ? 'waiting' as const : undefined }
              : t === 'holidays'
                ? { key: t, label: `Holidays ${holidayYear}`, count: holidays.length }
                : { key: t, label: 'Leave balances', count: balancesLedger ? balancesLedger.rows.length : null }
          ))} />
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            {subTab !== 'escalations' && yearSelect}
            <HmsButton variant="ghost" icon={RefreshCw} onClick={() => void loadAll().then(() => notify('Refreshed leave data'))} disabled={loading}>
              {loading ? 'Refreshing…' : 'Refresh'}
            </HmsButton>
            {subTab === 'holidays' && canDecide && <HmsButton icon={Plus} onClick={() => setIsNewHolidayOpen(true)}>Add holiday</HmsButton>}
          </div>
        </div>
        {body}
        {dialogs}
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Top Metric Strip */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '16px' }}>
        <div
          style={{
            ...PANEL,
            padding: '18px 20px',
            borderLeft: escalations.length > 0 ? '4px solid #f59e0b' : '4px solid #10b981',
            cursor: 'pointer',
          }}
          onClick={() => setSubTab('escalations')}
        >
          <div style={{ fontSize: '12px', fontWeight: 600, color: '#64748b', textTransform: 'uppercase' }}>
            Escalated Queue
          </div>
          <div style={{ fontSize: '24px', fontWeight: 700, color: '#0f172a', marginTop: '4px' }}>
            {escalations.length}
          </div>
          <div style={{ fontSize: '12px', color: escalations.length > 0 ? '#d97706' : '#64748b', marginTop: '2px' }}>
            {escalations.length > 0 ? 'Awaiting HR Admin decision' : 'All clear · 0 pending'}
          </div>
        </div>

        <div
          style={{
            ...PANEL,
            padding: '18px 20px',
            borderLeft: pendingExceptionsCount > 0 ? '4px solid #ef4444' : '4px solid #94a3b8',
            cursor: 'pointer',
          }}
          onClick={() => setSubTab('escalations')}
        >
          <div style={{ fontSize: '12px', fontWeight: 600, color: '#64748b', textTransform: 'uppercase' }}>
            Policy Exceptions
          </div>
          <div style={{ fontSize: '24px', fontWeight: 700, color: '#0f172a', marginTop: '4px' }}>
            {pendingExceptionsCount}
          </div>
          <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
            Exceed standard quota limits
          </div>
        </div>

        <div
          style={{
            ...PANEL,
            padding: '18px 20px',
            borderLeft: '4px solid #2563eb',
            cursor: 'pointer',
          }}
          onClick={() => setSubTab('holidays')}
        >
          <div style={{ fontSize: '12px', fontWeight: 600, color: '#64748b', textTransform: 'uppercase' }}>
            Observed Holidays
          </div>
          <div style={{ fontSize: '24px', fontWeight: 700, color: '#0f172a', marginTop: '4px' }}>
            {holidays.length}
          </div>
          <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
            Calendar year {holidayYear}
          </div>
        </div>

        <div
          style={{
            ...PANEL,
            padding: '18px 20px',
            borderLeft: '4px solid #8b5cf6',
            cursor: 'pointer',
          }}
          onClick={() => setSubTab('balances')}
        >
          <div style={{ fontSize: '12px', fontWeight: 600, color: '#64748b', textTransform: 'uppercase' }}>
            Active Leave Types
          </div>
          <div style={{ fontSize: '24px', fontWeight: 700, color: '#0f172a', marginTop: '4px' }}>
            {leaveTypes.length || 7}
          </div>
          <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
            CL, SL, EL, Maternity, LOP
          </div>
        </div>
      </div>

      {/* Subtab Navigation */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          borderBottom: '1px solid #e2e8f0',
          paddingBottom: '8px',
        }}
      >
        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            onClick={() => setSubTab('escalations')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 16px',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: subTab === 'escalations' ? '#eff6ff' : 'transparent',
              color: subTab === 'escalations' ? '#2563eb' : '#64748b',
              fontSize: '13px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <ShieldAlert size={16} />
            <span>Escalated & Exception Requests</span>
            {escalations.length > 0 && (
              <span
                style={{
                  fontSize: '11px',
                  backgroundColor: '#f59e0b',
                  color: '#ffffff',
                  padding: '1px 6px',
                  borderRadius: '999px',
                  fontWeight: 700,
                }}
              >
                {escalations.length}
              </span>
            )}
          </button>

          <button
            onClick={() => setSubTab('holidays')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 16px',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: subTab === 'holidays' ? '#eff6ff' : 'transparent',
              color: subTab === 'holidays' ? '#2563eb' : '#64748b',
              fontSize: '13px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <Calendar size={16} />
            <span>Hospital Holiday Calendar</span>
          </button>

          <button
            onClick={() => setSubTab('balances')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 16px',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: subTab === 'balances' ? '#eff6ff' : 'transparent',
              color: subTab === 'balances' ? '#2563eb' : '#64748b',
              fontSize: '13px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <Building2 size={16} />
            <span>Hospital Leave Balances Directory</span>
          </button>
        </div>

        <HmsButton
          size="sm"
          icon={RefreshCw}
          onClick={() => void loadAll().then(() => notify('Refreshed leave data'))}
          disabled={loading}
        >
          {loading ? 'Refreshing…' : 'Refresh'}
        </HmsButton>
      </div>

      {/* ============================================================== */}
      {/* SUBTAB 1: ESCALATED & POLICY EXCEPTION REQUESTS                */}
      {/* ============================================================== */}
      {subTab === 'escalations' && !canDecide && (
        <div style={{ ...PANEL, padding: '20px', fontSize: '14px', color: '#6b7280' }}>
          Escalated leave and policy exceptions are decided by the HR Admin. Your department's leave is decided in your department workspace.
        </div>
      )}
      {subTab === 'escalations' && canDecide && (
        <div style={{ ...PANEL, padding: '24px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
            <div>
              <h3 style={{ fontSize: '16px', fontWeight: 700, color: '#0f172a', margin: '0 0 4px 0' }}>
                Escalated Leave & Policy Exception Decisions
              </h3>
              <p style={{ fontSize: '12px', color: '#64748b', margin: 0 }}>
                Requests that exceed standard annual quota, involve department heads, or were delayed over 48 hours without department action.
              </p>
            </div>
          </div>

          {escalations.length === 0 ? (
            <div style={{ padding: '40px 20px', textAlign: 'center', color: '#64748b', backgroundColor: '#f8fafc', borderRadius: '12px' }}>
              <CheckCircle size={32} style={{ color: '#16a34a', margin: '0 auto 8px' }} />
              <div style={{ fontSize: '15px', fontWeight: 600, color: '#1e293b' }}>
                No escalated leave requests waiting
              </div>
              <div style={{ fontSize: '12px', color: '#64748b', marginTop: '4px' }}>
                All hospital leave requests are within quota or have already been decided.
              </div>
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid #e2e8f0', color: '#64748b', fontSize: '11px', textTransform: 'uppercase' }}>
                    <th style={{ padding: '10px 12px', fontWeight: 600 }}>Employee</th>
                    <th style={{ padding: '10px 12px', fontWeight: 600 }}>Department</th>
                    <th style={{ padding: '10px 12px', fontWeight: 600 }}>Leave Type & Dates</th>
                    <th style={{ padding: '10px 12px', fontWeight: 600 }}>Working Days</th>
                    <th style={{ padding: '10px 12px', fontWeight: 600 }}>Escalation Reason</th>
                    <th style={{ padding: '10px 12px', fontWeight: 600 }}>Reason / Proof</th>
                    <th style={{ padding: '10px 12px', fontWeight: 600, textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {escalations.map((req) => (
                    <tr key={req.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '12px', fontWeight: 600, color: '#0f172a' }}>
                        <div>{req.workerName}</div>
                        <div style={{ fontSize: '11px', color: '#64748b' }}>Raised by: {req.raisedBy}</div>
                      </td>
                      <td style={{ padding: '12px', color: '#334155' }}>
                        {req.department?.name || req.department?.code || '—'}
                      </td>
                      <td style={{ padding: '12px' }}>
                        <div style={{ fontWeight: 600, color: '#0f172a' }}>{req.leaveTypeName || req.leaveTypeCode || 'Leave'}</div>
                        <div style={{ fontSize: '11px', color: '#64748b' }}>
                          {req.start} to {req.end}
                        </div>
                      </td>
                      <td style={{ padding: '12px', fontWeight: 700, color: '#0f172a' }}>
                        {req.daysCount} d
                      </td>
                      <td style={{ padding: '12px' }}>
                        {req.isPolicyException ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                            <span
                              style={{
                                fontSize: '10px',
                                fontWeight: 700,
                                backgroundColor: '#fee2e2',
                                color: '#b91c1c',
                                padding: '2px 6px',
                                borderRadius: '4px',
                                width: 'fit-content',
                              }}
                            >
                              POLICY EXCEPTION
                            </span>
                            <span style={{ fontSize: '11px', color: '#b91c1c' }}>
                              {req.escalationReason || 'Exceeds available quota'}
                            </span>
                          </div>
                        ) : (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                            <span
                              style={{
                                fontSize: '10px',
                                fontWeight: 700,
                                backgroundColor: '#fef3c7',
                                color: '#92400e',
                                padding: '2px 6px',
                                borderRadius: '4px',
                                width: 'fit-content',
                              }}
                            >
                              ESCALATED
                            </span>
                            <span style={{ fontSize: '11px', color: '#92400e' }}>
                              {req.escalationReason || 'Department head or >48h delay'}
                            </span>
                          </div>
                        )}
                      </td>
                      <td style={{ padding: '12px', maxWidth: '200px' }}>
                        <div style={{ fontSize: '12px', color: '#334155', fontStyle: 'italic' }}>
                          "{req.reason}"
                        </div>
                        {req.documentRef && (
                          <a
                            href={`/api/documents/files/${req.documentRef}/download/`}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              fontSize: '11px',
                              color: '#2563eb',
                              marginTop: '4px',
                              textDecoration: 'none',
                              fontWeight: 600,
                            }}
                          >
                            <FileText size={12} />
                            <span>View Attached Proof</span>
                          </a>
                        )}
                      </td>
                      <td style={{ padding: '12px', textAlign: 'right' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '8px' }}>
                          <button
                            onClick={() => {
                              setSelectedEscalation(req);
                              setDecisionAction('APPROVE');
                              setDecisionNotes('Approved under HR administrative clearance.');
                            }}
                            style={{
                              padding: '5px 12px',
                              backgroundColor: '#16a34a',
                              color: '#ffffff',
                              border: 'none',
                              borderRadius: '6px',
                              fontSize: '12px',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            Approve
                          </button>
                          <button
                            onClick={() => {
                              setSelectedEscalation(req);
                              setDecisionAction('REJECT');
                              setDecisionNotes('');
                            }}
                            style={{
                              padding: '5px 12px',
                              backgroundColor: '#ffffff',
                              color: '#dc2626',
                              border: '1px solid #fca5a5',
                              borderRadius: '6px',
                              fontSize: '12px',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            Reject
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ============================================================== */}
      {/* SUBTAB 2: HOSPITAL HOLIDAY CALENDAR                            */}
      {/* ============================================================== */}
      {subTab === 'holidays' && (
        <div style={{ ...PANEL, padding: '24px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px' }}>
            <div>
              <h3 style={{ fontSize: '16px', fontWeight: 700, color: '#0f172a', margin: '0 0 4px 0' }}>
                Observed Hospital Holidays
              </h3>
              <p style={{ fontSize: '12px', color: '#64748b', margin: 0 }}>
                Holidays automatically deducted from working day calculations for staff leave entitlement.
              </p>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <select
                value={holidayYear}
                onChange={(e) => setHolidayYear(Number(e.target.value))}
                style={{
                  height: '34px',
                  padding: '0 12px',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  fontSize: '13px',
                  fontWeight: 600,
                  color: '#0f172a',
                }}
              >
                {[2025, 2026, 2027].map((y) => (
                  <option key={y} value={y}>{y} Calendar</option>
                ))}
              </select>

              <button
                onClick={() => setIsNewHolidayOpen(true)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  height: '34px',
                  padding: '0 14px',
                  backgroundColor: '#2563eb',
                  border: 'none',
                  borderRadius: '8px',
                  color: '#ffffff',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <Plus size={15} />
                <span>Add Holiday</span>
              </button>
            </div>
          </div>

          {holidays.length === 0 ? (
            <div style={{ padding: '36px', textAlign: 'center', color: '#64748b', backgroundColor: '#f8fafc', borderRadius: '12px' }}>
              <Calendar size={28} style={{ color: '#94a3b8', margin: '0 auto 8px' }} />
              <div style={{ fontSize: '14px', fontWeight: 600, color: '#334155' }}>
                No holidays recorded for {holidayYear}
              </div>
              <div style={{ fontSize: '12px', color: '#64748b', marginTop: '4px' }}>
                Click "+ Add Holiday" to configure official hospital non-working dates.
              </div>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '16px' }}>
              {holidays.map((h) => {
                const d = new Date(h.date);
                const month = d.toLocaleDateString('en-IN', { month: 'short' });
                const day = d.getDate();
                const weekday = d.toLocaleDateString('en-IN', { weekday: 'long' });

                return (
                  <div
                    key={h.id}
                    style={{
                      padding: '16px',
                      backgroundColor: '#f8fafc',
                      border: '1px solid #e2e8f0',
                      borderRadius: '12px',
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '14px',
                    }}
                  >
                    <div
                      style={{
                        width: '48px',
                        height: '48px',
                        borderRadius: '10px',
                        backgroundColor: '#ffffff',
                        border: '1px solid #cbd5e1',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <span style={{ fontSize: '10px', fontWeight: 700, color: '#dc2626', textTransform: 'uppercase' }}>
                        {month}
                      </span>
                      <span style={{ fontSize: '18px', fontWeight: 800, color: '#0f172a', lineHeight: 1 }}>
                        {day}
                      </span>
                    </div>

                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: '14px', fontWeight: 700, color: '#0f172a' }}>
                        {h.name}
                      </div>
                      <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                        {weekday} · {h.date}
                      </div>
                      {h.description && (
                        <div style={{ fontSize: '11px', color: '#475569', marginTop: '4px' }}>
                          {h.description}
                        </div>
                      )}
                      {h.isRestricted && (
                        <span
                          style={{
                            display: 'inline-block',
                            marginTop: '6px',
                            fontSize: '10px',
                            fontWeight: 700,
                            backgroundColor: '#fffbeb',
                            color: '#b45309',
                            border: '1px solid #fde68a',
                            borderRadius: '4px',
                            padding: '1px 6px',
                          }}
                        >
                          Restricted / Optional
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ============================================================== */}
      {/* SUBTAB 3: HOSPITAL LEAVE BALANCES DIRECTORY                    */}
      {/* ============================================================== */}
      {subTab === 'balances' && (
        <div style={{ ...PANEL, padding: '24px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px', flexWrap: 'wrap', gap: '16px' }}>
            <div>
              <h3 style={{ fontSize: '16px', fontWeight: 700, color: '#0f172a', margin: '0 0 4px 0' }}>
                Hospital Leave Balances Directory ({balancesLedger?.year || new Date().getFullYear()})
              </h3>
              <p style={{ fontSize: '12px', color: '#64748b', margin: 0 }}>
                Authoritative balance ledger for all active employees across clinical and administrative units.
              </p>
            </div>

            {/* Filter controls */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <div style={{ position: 'relative' }}>
                <Search size={14} style={{ position: 'absolute', left: '10px', top: '10px', color: '#94a3b8' }} />
                <input
                  type="text"
                  placeholder="Search staff name or code…"
                  value={searchWorker}
                  onChange={(e) => setSearchWorker(e.target.value)}
                  style={{
                    height: '34px',
                    paddingLeft: '32px',
                    paddingRight: '12px',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    fontSize: '13px',
                    width: '220px',
                  }}
                />
              </div>

              <select
                value={filterDept}
                onChange={(e) => setFilterDept(e.target.value)}
                style={{
                  height: '34px',
                  padding: '0 10px',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  fontSize: '13px',
                  color: '#334155',
                }}
              >
                <option value="">All Departments</option>
                {departments.map((d) => (
                  <option key={d.code} value={d.code}>{d.name}</option>
                ))}
              </select>

              <HmsButton size="sm" onClick={() => void loadBalances()}>Filter</HmsButton>
            </div>
          </div>

          {!balancesLedger || filteredRows.length === 0 ? (
            <div style={{ padding: '36px', textAlign: 'center', color: '#64748b', backgroundColor: '#f8fafc', borderRadius: '12px' }}>
              <Building2 size={28} style={{ color: '#94a3b8', margin: '0 auto 8px' }} />
              <div style={{ fontSize: '14px', fontWeight: 600, color: '#334155' }}>
                No balance records found matching your filters
              </div>
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid #e2e8f0', color: '#64748b', fontSize: '11px', textTransform: 'uppercase' }}>
                    <th style={{ padding: '10px 12px', fontWeight: 600 }}>Staff Member</th>
                    <th style={{ padding: '10px 12px', fontWeight: 600 }}>Department</th>
                    <th style={{ padding: '10px 12px', fontWeight: 600 }}>Designation</th>
                    {balancesLedger.types.map((t) => (
                      <th key={t.code} style={{ padding: '10px 12px', fontWeight: 600, textAlign: 'center' }}>
                        {t.code} (Avail/Alloc)
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.map((row) => (
                    <tr key={row.workerId} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '12px', fontWeight: 600, color: '#0f172a' }}>
                        <div>{row.name}</div>
                        <div style={{ fontSize: '11px', color: '#64748b' }}>
                          {row.workerCode} {row.employeeCode ? `· ${row.employeeCode}` : ''}
                        </div>
                      </td>
                      <td style={{ padding: '12px', color: '#334155' }}>
                        {row.department || row.departmentCode || '—'}
                      </td>
                      <td style={{ padding: '12px', color: '#64748b', fontSize: '12px' }}>
                        {row.designation || '—'}
                      </td>
                      {balancesLedger.types.map((t) => {
                        const bal = row.balances[t.code];
                        if (!bal) {
                          return (
                            <td key={t.code} style={{ padding: '12px', textAlign: 'center', color: '#94a3b8' }}>
                              —
                            </td>
                          );
                        }
                        const isLow = bal.available <= 1;
                        return (
                          <td key={t.code} style={{ padding: '12px', textAlign: 'center' }}>
                            <span
                              style={{
                                fontWeight: 700,
                                color: isLow ? '#dc2626' : '#16a34a',
                              }}
                            >
                              {bal.available}
                            </span>
                            <span style={{ fontSize: '11px', color: '#64748b' }}>
                              {' / '}{bal.allocated}
                            </span>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {dialogs}
    </div>
  );
};
