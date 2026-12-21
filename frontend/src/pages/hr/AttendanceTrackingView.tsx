import { ShiftManager } from '../setup/ShiftManager';
import { instanceInfo } from '../../services/signInService';
import React, { useEffect, useState, useCallback } from 'react';
import {
  Clock,
  Calendar,
  CheckCircle,
  AlertTriangle,
  XCircle,
  FileCheck,
  UserCheck,
  Users,
  Search,
  Filter,
  Check,
  X,
  AlertCircle,
  TrendingUp,
  RotateCcw,
  Sparkles,
  Info,
  CalendarDays,
  ShieldCheck,
  Building2,
  ChevronRight,
  Sun,
  Moon,
  Sunset
} from 'lucide-react';
import {
  hrService,
  serverMessage,
  DailyAttendanceSheet,
  AttendanceRecord,
  AttendanceCorrectionRequest,
  ShiftTiming,
  ATTENDANCE_STATUS_META,
  CORRECTION_REASONS,
  AttendanceStatusCode
} from '../../services/hrService';
import api from '../../services/api';
import {
  HmsButton, HmsCountChips, HmsDetailBody, HmsDetailFooter, HmsDetailHeader, HmsEmpty, HmsMasterDetail, HmsNotice, HmsRow, HmsSection,
  HmsStatusPill, HmsTable, INPUT, resolveActiveKey, stateOfTone,
} from '../../components/hms';
import type { HmsColumn, HmsListRow } from '../../components/hms';
import { useUiPrefs } from '../../styles/useUiPrefs';
import { HR_ATTENDANCE_STATUSES, hrAttendanceTone, hrCanActIn, hrSentence, hrToday } from './hrRules';
import { HrTag } from './hrUi';
import { T } from '../../styles/tokens';

/** New look: "09:05" from an ISO time, "—" when missing. */
const hm = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—');
/** New look: "System sync" from "SYSTEM_SYNC". */
const sentenceOf = (code: string) => { const t = code.replace(/_/g, ' ').toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };
/** New look: "5 Dec 2026" from "2026-12-05". */
const dayLabel = (d: string) => new Date(`${d.slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

interface AttendanceTrackingViewProps {
  notify: (msg: string, tone?: 'success' | 'error') => void;
  /** new look: 'corrections' opens the regularisations queue (from "Today's HR work") */
  filter?: string;
  /** new look: the person's HR capabilities (Mark / edit needs hr.manage_attendance) */
  caps?: string[];
  /** a Department Admin's own departments (server overview): they mark and decide there too */
  myDepartments?: string[];
}

export const AttendanceTrackingView: React.FC<AttendanceTrackingViewProps> = ({ notify, filter, caps, myDepartments }) => {
  const v2 = useUiPrefs().theme === 'v2';
  const [activeTab, setActiveTab] = useState<'sheet' | 'corrections' | 'shifts'>(filter === 'corrections' ? 'corrections' : 'sheet');
  const [loading, setLoading] = useState(true);
  const [departments, setDepartments] = useState<{ code: string; name: string }[]>([]);
  const [selectedDept, setSelectedDept] = useState<string>('');
  const [selectedDate, setSelectedDate] = useState<string>(hrToday());

  // Daily sheet state
  const [sheet, setSheet] = useState<DailyAttendanceSheet | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  // Corrections state
  const [corrections, setCorrections] = useState<AttendanceCorrectionRequest[]>([]);
  const [decidingReq, setDecidingReq] = useState<AttendanceCorrectionRequest | null>(null);
  const [decisionApprove, setDecisionApprove] = useState<boolean>(true);
  const [decisionNote, setDecisionNote] = useState<string>('');
  const [decisionSubmitting, setDecisionSubmitting] = useState(false);

  // Shift timings state
  const [shifts, setShifts] = useState<ShiftTiming[]>([]);
  // client onboarding (17 Nov 2026): on a client copy, Shifts is the hospital's one shift list, which HR changes here
  const [clientCopy, setClientCopy] = useState(false);
  useEffect(() => { instanceInfo().then((i) => setClientCopy(i.instance === 'client')).catch(() => setClientCopy(false)); }, []);

  // Supervisor Mark Modal state
  const [editRecord, setEditRecord] = useState<AttendanceRecord | null>(null);
  // '' until chosen: an unmarked day opens with no status picked (gap §30.10)
  const [editStatus, setEditStatus] = useState<AttendanceStatusCode | ''>('');
  const [editNotes, setEditNotes] = useState<string>('');
  const [editSubmitting, setEditSubmitting] = useState(false);
  // new look: the row open in the side panel; search on the regularisations list
  const [picked, setPicked] = useState<string | null>(null);
  const [corrSearch, setCorrSearch] = useState('');

  // Load departments
  useEffect(() => {
    api.get<{ code: string; name: string }[]>('/organization/departments')
      .then(res => setDepartments(res.data))
      .catch(() => setDepartments([]));
  }, []);

  // Fetch daily attendance sheet
  const fetchSheet = useCallback(async () => {
    setLoading(true);
    try {
      const data = await hrService.dailyAttendanceSheet({
        date: selectedDate,
        department: selectedDept || undefined,
      });
      setSheet(data);
    } catch (err) {
      notify(serverMessage(err, 'Failed to load daily attendance sheet.'), 'error');
    } finally {
      setLoading(false);
    }
  }, [selectedDate, selectedDept, notify]);

  // Fetch pending corrections
  const fetchCorrections = useCallback(async () => {
    try {
      const data = await hrService.attendanceCorrections({
        department: selectedDept || undefined,
      });
      setCorrections(data);
    } catch (err) {
      notify(serverMessage(err, 'Failed to load attendance corrections.'), 'error');
    }
  }, [selectedDept, notify]);

  // Fetch shifts
  const fetchShifts = useCallback(async () => {
    try {
      const data = await hrService.shiftTimings();
      setShifts(data);
    } catch (err) {
      notify(serverMessage(err, 'Failed to load shift timings.'), 'error');
    }
  }, [notify]);

  useEffect(() => {
    if (activeTab === 'sheet') {
      fetchSheet();
    } else if (activeTab === 'corrections') {
      fetchCorrections();
    } else if (activeTab === 'shifts') {
      fetchShifts();
    }
  }, [activeTab, fetchSheet, fetchCorrections, fetchShifts]);

  // Supervisor Save Marking
  const handleSaveSupervisorMark = async () => {
    if (!editRecord || !sheet || !editStatus) return;
    setEditSubmitting(true);
    try {
      await hrService.markDepartmentAttendance({
        department: editRecord.departmentCode || selectedDept,
        date: editRecord.date,
        records: [
          {
            workerId: editRecord.workerId,
            status: editStatus,
            shiftCode: editRecord.shiftCode,
            notes: editNotes,
          }
        ]
      });
      notify(`Attendance updated for ${editRecord.workerName}.`, 'success');
      setEditRecord(null);
      fetchSheet();
    } catch (err) {
      notify(serverMessage(err, 'Failed to update attendance record.'), 'error');
    } finally {
      setEditSubmitting(false);
    }
  };

  // Submit correction decision
  const handleDecideCorrection = async () => {
    if (!decidingReq) return;
    setDecisionSubmitting(true);
    try {
      const res = await hrService.decideAttendanceCorrection(
        decidingReq.id,
        decisionApprove,
        decisionNote
      );
      notify(`Correction ${res.status.toLowerCase()} for ${decidingReq.workerName}.`, 'success');
      setDecidingReq(null);
      setDecisionNote('');
      fetchCorrections();
      if (sheet) fetchSheet();
    } catch (err) {
      notify(serverMessage(err, 'Failed to decide attendance correction.'), 'error');
    } finally {
      setDecisionSubmitting(false);
    }
  };

  // Filtered rows
  const filteredRows = sheet?.rows.filter((r) => {
    const matchesSearch = searchQuery === '' ||
      r.workerName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      r.workerCode.toLowerCase().includes(searchQuery.toLowerCase()) ||
      r.designation.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesStatus = statusFilter === 'ALL' || r.status === statusFilter;
    return matchesSearch && matchesStatus;
  }) || [];

  // the Mark / edit and decision dialogs, shared by both looks
  const dialogs = (
    <>
      {/* Supervisor Mark / Edit Record Modal */}
      {editRecord && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.45)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '20px',
        }}>
          <div style={{
            backgroundColor: '#ffffff',
            borderRadius: '16px',
            width: '100%',
            maxWidth: '460px',
            boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1)',
            overflow: 'hidden',
          }}>
            <div style={{ padding: '20px', borderBottom: '1px solid #f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#0f172a' }}>
                  Mark / Verify Attendance
                </h3>
                <p style={{ margin: '2px 0 0 0', fontSize: '12px', color: '#64748b' }}>
                  {editRecord.workerName} ({editRecord.workerCode}) · {editRecord.date}
                </p>
              </div>
              <button
                onClick={() => setEditRecord(null)}
                style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#94a3b8' }}
              >
                <X size={18} />
              </button>
            </div>

            <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                  Attendance Status
                </label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value as AttendanceStatusCode)}
                  aria-label="Attendance status"
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    fontSize: '13px',
                    outline: 'none',
                  }}
                >
                  <option value="" disabled>Choose…</option>
                  <option value="PRESENT">Present (Regular Duty)</option>
                  <option value="LATE">Late Arrival</option>
                  <option value="HALF_DAY">Half Day</option>
                  <option value="ABSENT">Absent (Unreported)</option>
                  <option value="ON_LEAVE">On Leave</option>
                  <option value="OFF">Scheduled Off</option>
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                  Supervisor / Auditor Notes
                </label>
                <textarea
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder="e.g. Verified by Department In-Charge / Shift handover"
                  rows={3}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    fontSize: '13px',
                    outline: 'none',
                    boxSizing: 'border-box',
                  }}
                />
              </div>
            </div>

            <div style={{
              padding: '16px 20px',
              backgroundColor: '#f8fafc',
              borderTop: '1px solid #f1f5f9',
              display: 'flex',
              justifyContent: 'flex-end',
              gap: '10px',
            }}>
              <button
                onClick={() => setEditRecord(null)}
                style={{
                  padding: '8px 16px',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  backgroundColor: '#ffffff',
                  fontSize: '13px',
                  fontWeight: 600,
                  color: '#475569',
                  cursor: 'pointer',
                }}
              >
                Cancel
              </button>
              <button
                disabled={editSubmitting || !editStatus}
                onClick={handleSaveSupervisorMark}
                style={{
                  padding: '8px 20px',
                  borderRadius: '8px',
                  border: 'none',
                  backgroundColor: '#2563eb',
                  fontSize: '13px',
                  fontWeight: 600,
                  color: '#ffffff',
                  cursor: editSubmitting ? 'not-allowed' : 'pointer',
                }}
              >
                {editSubmitting ? 'Saving...' : 'Save Marking'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Decision Modal for Regularization */}
      {decidingReq && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.45)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '20px',
        }}>
          <div style={{
            backgroundColor: '#ffffff',
            borderRadius: '16px',
            width: '100%',
            maxWidth: '480px',
            boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1)',
            overflow: 'hidden',
          }}>
            <div style={{ padding: '20px', borderBottom: '1px solid #f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#0f172a' }}>
                  {decisionApprove ? 'Approve Regularization' : 'Reject Regularization'}
                </h3>
                <p style={{ margin: '2px 0 0 0', fontSize: '12px', color: '#64748b' }}>
                  {decidingReq.workerName} · {decidingReq.date}
                </p>
              </div>
              <button
                onClick={() => setDecidingReq(null)}
                style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#94a3b8' }}
              >
                <X size={18} />
              </button>
            </div>

            <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ backgroundColor: '#f8fafc', padding: '12px', borderRadius: '8px', fontSize: '12px', color: '#475569' }}>
                <div><strong>Reason:</strong> {decidingReq.reasonCategory}</div>
                <div style={{ marginTop: '4px' }}><strong>Explanation:</strong> {decidingReq.explanation}</div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                  {decisionApprove ? 'Approval Note (Optional)' : 'Rejection Reason (Required)'}
                </label>
                <textarea
                  value={decisionNote}
                  onChange={(e) => setDecisionNote(e.target.value)}
                  placeholder={decisionApprove ? 'e.g. Verified with shift in-charge' : 'Provide explanation for rejection...'}
                  rows={3}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    fontSize: '13px',
                    outline: 'none',
                    boxSizing: 'border-box',
                  }}
                />
              </div>
            </div>

            <div style={{
              padding: '16px 20px',
              backgroundColor: '#f8fafc',
              borderTop: '1px solid #f1f5f9',
              display: 'flex',
              justifyContent: 'flex-end',
              gap: '10px',
            }}>
              <button
                onClick={() => setDecidingReq(null)}
                style={{
                  padding: '8px 16px',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  backgroundColor: '#ffffff',
                  fontSize: '13px',
                  fontWeight: 600,
                  color: '#475569',
                  cursor: 'pointer',
                }}
              >
                Cancel
              </button>
              <button
                disabled={decisionSubmitting || (!decisionApprove && !decisionNote.trim())}
                onClick={handleDecideCorrection}
                style={{
                  padding: '8px 20px',
                  borderRadius: '8px',
                  border: 'none',
                  backgroundColor: decisionApprove ? '#16a34a' : '#dc2626',
                  fontSize: '13px',
                  fontWeight: 600,
                  color: '#ffffff',
                  cursor: decisionSubmitting ? 'not-allowed' : 'pointer',
                }}
              >
                {decisionSubmitting ? 'Submitting...' : decisionApprove ? 'Confirm Approval' : 'Confirm Rejection'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );

  if (v2) {
    const k = sheet?.kpis;
    const all = sheet?.rows || [];
    const countOf = (s: string) => all.filter((r) => r.status === s).length;
    const pendingCount = activeTab === 'corrections' ? corrections.length : (k ? k.pendingCorrections : null);
    const canMark = (dept?: string) => hrCanActIn(caps, 'hr.manage_attendance', myDepartments, dept);
    const deptSelect = (
      <select aria-label="Department" value={selectedDept} onChange={(e) => { setSelectedDept(e.target.value); setPicked(null); }} style={{ ...INPUT, width: 'auto', minWidth: '200px' }}>
        <option value="">All departments</option>
        {departments.map((d) => <option key={d.code} value={d.code}>{d.name}</option>)}
      </select>
    );
    const statusPill = (s: string) => (
      <HmsStatusPill state={stateOfTone(hrAttendanceTone(s))} label={hrSentence(ATTENDANCE_STATUS_META[s as AttendanceStatusCode]?.label || s)} />
    );

    let body: React.ReactNode;
    if (activeTab === 'sheet') {
      const q = searchQuery.toLowerCase();
      const list: HmsListRow[] = filteredRows.map((r) => ({
        key: r.workerId, title: r.workerName, sub: `${r.workerCode}${r.designation ? ` · ${r.designation}` : ''}`,
        metaLeft: `${r.department || '—'} · ${r.shiftCode} shift`,
        metaRight: `${hm(r.checkIn)}${r.lateMinutes > 0 ? ` (+${r.lateMinutes}m)` : ''} – ${hm(r.checkOut)} · ${r.workedHours}h${r.overtimeHours > 0 ? ` +${r.overtimeHours}h OT` : ''}`,
        badge: statusPill(r.status),
      }));
      const activeKey = resolveActiveKey(list, picked);
      const r = all.find((x) => x.workerId === activeKey);
      body = (
        <HmsMasterDetail listId="hr-attendance-sheet" title={`Daily sheet · ${dayLabel(selectedDate)}`} total={all.length} rows={list}
          search={searchQuery} onSearch={setSearchQuery} searchPlaceholder="Search staff by name, code or designation"
          description={k
            ? `${k.totalScheduled} rostered staff; ${k.holiday} on hospital holiday; ${k.totalOvertimeHours}h overtime logged. Late means checked in after the shift's grace minutes.`
            : 'Rostered staff, their check-in and check-out, and the day\'s status.'}
          pills={[
            { key: 'ALL', label: 'All', count: all.length },
            ...HR_ATTENDANCE_STATUSES.filter((s) => countOf(s) > 0 || s === statusFilter).map((s) => {
              const n = countOf(s);
              return { key: s, label: hrSentence(ATTENDANCE_STATUS_META[s as AttendanceStatusCode].label), count: n,
                tone: n && s === 'ABSENT' ? 'red' as const : n && (s === 'LATE' || s === 'HALF_DAY') ? 'amber' as const : undefined };
            }),
          ]}
          activePill={statusFilter} onPill={(p) => { setStatusFilter(p); setPicked(null); }} selectedKey={activeKey} onSelect={setPicked}
          leftExtra={<div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {deptSelect}
              <input type="date" aria-label="Date" value={selectedDate} onChange={(e) => { setSelectedDate(e.target.value); setPicked(null); }} style={{ ...INPUT, width: 'auto' }} />
            </div>
            {k && <div style={{ fontSize: '13px', color: T['text-secondary'] }}>
              {k.totalScheduled} rostered · {k.holiday} on hospital holiday · {k.totalOvertimeHours}h overtime logged
            </div>}
          </div>}
          layout="table" tableHeaders={{ title: 'Staff member', metaLeft: 'Department · shift', metaRight: 'In – out · hours', badge: 'Status' }}
          primaryLabel="open" detailLabel="Attendance record"
          emptyText={loading ? 'Loading attendance records…' : q || statusFilter !== 'ALL' ? 'No attendance records match this search or filter.' : 'No attendance records for this day.'}
          renderDetail={() => {
            if (!r) return <HmsEmpty>{list.length ? 'Select a staff member.' : 'Nothing to show.'}</HmsEmpty>;
            return (
              <>
                <HmsDetailHeader icon={Clock} title={r.workerName} badge={statusPill(r.status)} subtitle={`${r.workerCode}${r.designation ? ` · ${r.designation}` : ''}`} />
                <HmsDetailBody>
                  <HmsSection title={`Attendance · ${dayLabel(r.date)}`}>
                    <HmsRow label="Department" value={r.department || '—'} />
                    <HmsRow label="Shift" value={r.shiftCode} />
                    <HmsRow label="Check in" hint={r.lateMinutes > 0 ? `${r.lateMinutes} minutes late` : undefined} value={hm(r.checkIn)} />
                    <HmsRow label="Check out" value={hm(r.checkOut)} />
                    <HmsRow label="Hours worked" hint={r.overtimeHours > 0 ? `+${r.overtimeHours}h overtime${r.isOvertimeApproved ? ' (approved)' : ''}` : undefined} value={`${r.workedHours}h`} />
                    <HmsRow label="Source" value={r.source ? sentenceOf(r.source) : 'Not recorded'} last={!r.notes} />
                    {r.notes && <HmsRow label="Notes" hint={r.notes} value="" last />}
                  </HmsSection>
                </HmsDetailBody>
                {canMark(r.departmentCode) && (
                  <HmsDetailFooter>
                    <HmsButton variant="primary" icon={UserCheck} onClick={() => { setEditRecord(r); setEditStatus(r.status === 'NOT_MARKED' ? '' : r.status); setEditNotes(r.notes || ''); }}>Mark / edit</HmsButton>
                  </HmsDetailFooter>
                )}
              </>
            );
          }}
        />
      );
    } else if (activeTab === 'corrections') {
      const q = corrSearch.toLowerCase();
      const reasonOf = (c: AttendanceCorrectionRequest) => CORRECTION_REASONS.find(([code]) => code === c.reasonCategory)?.[1] || c.reasonCategory;
      const shown = corrections.filter((c) => !q || `${c.workerName || ''} ${c.workerCode || ''} ${c.department || ''} ${reasonOf(c)}`.toLowerCase().includes(q));
      const corrTag = (c: AttendanceCorrectionRequest) => c.hrEscalated && c.status === 'PENDING'
        ? <HrTag tone="red">Escalated to HR admin</HrTag>
        : <HrTag tone={c.status === 'APPROVED' ? 'green' : c.status === 'REJECTED' ? 'red' : c.status === 'PENDING' ? 'amber' : 'gray'}>{c.status}</HrTag>;
      const list: HmsListRow[] = shown.map((c) => ({
        key: c.id, title: c.workerName || 'Staff member', sub: [c.workerCode, c.department].filter(Boolean).join(' · '),
        metaLeft: `${dayLabel(c.date)} · ${reasonOf(c)}`,
        metaRight: `${c.requestedShift} shift${c.requestedCheckIn ? ` · in ${hm(c.requestedCheckIn)}` : ''}${c.requestedCheckOut ? ` · out ${hm(c.requestedCheckOut)}` : ''}`,
        badge: corrTag(c),
      }));
      const activeKey = resolveActiveKey(list, picked);
      const c = corrections.find((x) => x.id === activeKey);
      body = (
        <HmsMasterDetail listId="hr-attendance-corrections" title="Regularisation requests" total={corrections.length} rows={list}
          search={corrSearch} onSearch={setCorrSearch} searchPlaceholder="Search staff, department or reason"
          description="Staff requests for forgotten punches, field duty or emergency overtime. Requests waiting more than 48 hours go to the HR admin."
          selectedKey={activeKey} onSelect={setPicked}
          leftExtra={<div style={{ display: 'flex' }}>{deptSelect}</div>}
          layout="table" tableHeaders={{ title: 'Staff member', metaLeft: 'Date · reason', metaRight: 'Asked for', badge: 'Status' }}
          primaryLabel="open" detailLabel="Regularisation request" emptyText={q ? 'No requests match this search.' : 'No regularisation requests are waiting.'}
          renderDetail={() => {
            if (!c) return <HmsEmpty>{list.length ? 'Select a request.' : 'Nothing to show.'}</HmsEmpty>;
            return (
              <>
                <HmsDetailHeader icon={AlertCircle} title={`${c.workerName || 'Staff member'} · ${dayLabel(c.date)}`} badge={corrTag(c)} subtitle={[c.workerCode, c.department].filter(Boolean).join(' · ')} />
                <HmsDetailBody>
                  {c.hrEscalated && <HmsNotice tone="amber">{c.escalationReason || 'Escalated to the HR admin.'}</HmsNotice>}
                  <HmsSection title="Request">
                    <HmsRow label="Date" value={dayLabel(c.date)} />
                    <HmsRow label="Reason" value={reasonOf(c)} />
                    <HmsRow label="Shift asked for" value={c.requestedShift} />
                    <HmsRow label="Check in asked for" value={hm(c.requestedCheckIn)} />
                    <HmsRow label="Check out asked for" value={hm(c.requestedCheckOut)} />
                    {c.raisedBy && <HmsRow label="Raised by" value={c.raisedBy} />}
                    <HmsRow label="Explanation" hint={c.explanation} value="" last={!c.decisionNote} />
                    {c.decisionNote && <HmsRow label="Decision note" hint={c.decisionNote} value={c.decidedBy || ''} last />}
                  </HmsSection>
                </HmsDetailBody>
                {c.status === 'PENDING' && (!!caps?.includes('hr.manage_attendance') || (!c.hrEscalated && hrCanActIn(undefined, '', myDepartments, c.departmentCode))) && (
                  <HmsDetailFooter>
                    <HmsButton variant="primary" icon={Check} onClick={() => { setDecidingReq(c); setDecisionApprove(true); setDecisionNote(''); }}>Approve</HmsButton>
                    <HmsButton variant="danger" icon={X} onClick={() => { setDecidingReq(c); setDecisionApprove(false); setDecisionNote(''); }}>Reject</HmsButton>
                  </HmsDetailFooter>
                )}
              </>
            );
          }}
        />
      );
    } else if (clientCopy) {
      body = <ShiftManager notify={notify} />;
    } else {
      const shiftCols: HmsColumn<ShiftTiming>[] = [
        { key: 'name', header: 'Shift', render: (s) => <span style={{ fontWeight: 600 }}>{s.name}</span> },
        { key: 'code', header: 'Code', render: (s) => s.code, mono: true },
        { key: 'window', header: 'Window', render: (s) => `${s.startTime.slice(0, 5)} – ${s.endTime.slice(0, 5)}`, mono: true },
        { key: 'grace', header: 'Grace', render: (s) => `${s.gracePeriodMinutes} min`, align: 'right' },
        { key: 'full', header: 'Full day', render: (s) => `${s.fullDayMinHours}h`, align: 'right' },
        { key: 'half', header: 'Half day', render: (s) => `${s.halfDayMinHours}h`, align: 'right' },
        { key: 'ot', header: 'Overtime after', render: () => '8h', align: 'right' },
      ];
      body = (
        <HmsTable<ShiftTiming> caption={`Shift timings (${shifts.length})`} showCaption columns={shiftCols} rows={shifts} rowKey={(s) => s.code}
          empty="No shift timings yet." />
      );
    }

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', minWidth: 0 }}>
        <HmsCountChips label="Attendance lists" value={activeTab} onChange={(t) => { setActiveTab(t as typeof activeTab); setPicked(null); }} items={[
          { key: 'sheet', label: 'Daily sheet', count: sheet ? all.length : null },
          { key: 'corrections', label: 'Regularisations', count: pendingCount, state: pendingCount ? 'waiting' : undefined },
          { key: 'shifts', label: 'Shift profiles', count: activeTab === 'shifts' && !clientCopy ? shifts.length : null },
        ]} />
        {body}
        {dialogs}
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Tab bar header */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '12px',
        backgroundColor: '#ffffff',
        padding: '16px 20px',
        borderRadius: '12px',
        border: '1px solid #e2e8f0',
        boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            onClick={() => setActiveTab('sheet')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 16px',
              borderRadius: '8px',
              fontSize: '13px',
              fontWeight: 600,
              border: activeTab === 'sheet' ? '1px solid #2563eb' : '1px solid #e2e8f0',
              backgroundColor: activeTab === 'sheet' ? '#eff6ff' : '#ffffff',
              color: activeTab === 'sheet' ? '#1d4ed8' : '#475569',
              cursor: 'pointer',
              transition: 'all 0.15s ease',
            }}
          >
            <Clock size={16} />
            <span>Daily Attendance Sheet</span>
          </button>

          <button
            onClick={() => setActiveTab('corrections')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 16px',
              borderRadius: '8px',
              fontSize: '13px',
              fontWeight: 600,
              border: activeTab === 'corrections' ? '1px solid #2563eb' : '1px solid #e2e8f0',
              backgroundColor: activeTab === 'corrections' ? '#eff6ff' : '#ffffff',
              color: activeTab === 'corrections' ? '#1d4ed8' : '#475569',
              cursor: 'pointer',
              transition: 'all 0.15s ease',
            }}
          >
            <AlertCircle size={16} />
            <span>Regularizations Queue</span>
            {sheet?.kpis.pendingCorrections ? (
              <span style={{
                backgroundColor: '#ef4444',
                color: '#ffffff',
                padding: '1px 6px',
                borderRadius: '999px',
                fontSize: '11px',
                fontWeight: 700,
              }}>
                {sheet.kpis.pendingCorrections}
              </span>
            ) : null}
          </button>

          <button
            onClick={() => setActiveTab('shifts')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 16px',
              borderRadius: '8px',
              fontSize: '13px',
              fontWeight: 600,
              border: activeTab === 'shifts' ? '1px solid #2563eb' : '1px solid #e2e8f0',
              backgroundColor: activeTab === 'shifts' ? '#eff6ff' : '#ffffff',
              color: activeTab === 'shifts' ? '#1d4ed8' : '#475569',
              cursor: 'pointer',
              transition: 'all 0.15s ease',
            }}
          >
            <CalendarDays size={16} />
            <span>Shift Profiles & Timings</span>
          </button>
        </div>

        {/* Global Controls: Department & Date */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Building2 size={15} color="#64748b" />
            <select
              value={selectedDept}
              onChange={(e) => setSelectedDept(e.target.value)}
              style={{
                padding: '7px 12px',
                fontSize: '13px',
                borderRadius: '8px',
                border: '1px solid #cbd5e1',
                backgroundColor: '#ffffff',
                color: '#334155',
                outline: 'none',
              }}
            >
              <option value="">All Departments</option>
              {departments.map((d) => (
                <option key={d.code} value={d.code}>{d.name}</option>
              ))}
            </select>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Calendar size={15} color="#64748b" />
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              style={{
                padding: '6px 10px',
                fontSize: '13px',
                borderRadius: '8px',
                border: '1px solid #cbd5e1',
                backgroundColor: '#ffffff',
                color: '#334155',
                outline: 'none',
              }}
            />
          </div>
        </div>
      </div>

      {/* KPI Cards Strip */}
      {sheet && (
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
          gap: '12px',
        }}>
          <div style={{
            backgroundColor: '#ffffff',
            padding: '14px 16px',
            borderRadius: '12px',
            border: '1px solid #e2e8f0',
            boxShadow: '0 1px 2px rgba(0, 0, 0, 0.04)',
          }}>
            <div style={{ fontSize: '11px', fontWeight: 600, color: '#64748b', textTransform: 'uppercase' }}>Scheduled</div>
            <div style={{ fontSize: '22px', fontWeight: 700, color: '#0f172a', marginTop: '4px' }}>{sheet.kpis.totalScheduled}</div>
            <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '2px' }}>Rostered staff</div>
          </div>

          <div style={{
            backgroundColor: '#ffffff',
            padding: '14px 16px',
            borderRadius: '12px',
            border: '1px solid #bbf7d0',
            boxShadow: '0 1px 2px rgba(0, 0, 0, 0.04)',
          }}>
            <div style={{ fontSize: '11px', fontWeight: 600, color: '#16a34a', textTransform: 'uppercase' }}>Present</div>
            <div style={{ fontSize: '22px', fontWeight: 700, color: '#15803d', marginTop: '4px' }}>{sheet.kpis.present}</div>
            <div style={{ fontSize: '11px', color: '#16a34a', marginTop: '2px' }}>Punched in</div>
          </div>

          <div style={{
            backgroundColor: '#ffffff',
            padding: '14px 16px',
            borderRadius: '12px',
            border: '1px solid #fde68a',
            boxShadow: '0 1px 2px rgba(0, 0, 0, 0.04)',
          }}>
            <div style={{ fontSize: '11px', fontWeight: 600, color: '#d97706', textTransform: 'uppercase' }}>Late</div>
            <div style={{ fontSize: '22px', fontWeight: 700, color: '#b45309', marginTop: '4px' }}>{sheet.kpis.late}</div>
            <div style={{ fontSize: '11px', color: '#d97706', marginTop: '2px' }}>&gt;15m past shift</div>
          </div>

          <div style={{
            backgroundColor: '#ffffff',
            padding: '14px 16px',
            borderRadius: '12px',
            border: '1px solid #fef08a',
            boxShadow: '0 1px 2px rgba(0, 0, 0, 0.04)',
          }}>
            <div style={{ fontSize: '11px', fontWeight: 600, color: '#ca8a04', textTransform: 'uppercase' }}>Half Day</div>
            <div style={{ fontSize: '22px', fontWeight: 700, color: '#a16207', marginTop: '4px' }}>{sheet.kpis.halfDay}</div>
            <div style={{ fontSize: '11px', color: '#ca8a04', marginTop: '2px' }}>&lt;7.5h / &gt;4h</div>
          </div>

          <div style={{
            backgroundColor: '#ffffff',
            padding: '14px 16px',
            borderRadius: '12px',
            border: '1px solid #fecaca',
            boxShadow: '0 1px 2px rgba(0, 0, 0, 0.04)',
          }}>
            <div style={{ fontSize: '11px', fontWeight: 600, color: '#dc2626', textTransform: 'uppercase' }}>Absent</div>
            <div style={{ fontSize: '22px', fontWeight: 700, color: '#b91c1c', marginTop: '4px' }}>{sheet.kpis.absent}</div>
            <div style={{ fontSize: '11px', color: '#dc2626', marginTop: '2px' }}>Unreported</div>
          </div>

          <div style={{
            backgroundColor: '#ffffff',
            padding: '14px 16px',
            borderRadius: '12px',
            border: '1px solid #bfdbfe',
            boxShadow: '0 1px 2px rgba(0, 0, 0, 0.04)',
          }}>
            <div style={{ fontSize: '11px', fontWeight: 600, color: '#2563eb', textTransform: 'uppercase' }}>On Leave</div>
            <div style={{ fontSize: '22px', fontWeight: 700, color: '#1d4ed8', marginTop: '4px' }}>{sheet.kpis.onLeave}</div>
            <div style={{ fontSize: '11px', color: '#2563eb', marginTop: '2px' }}>Approved leave</div>
          </div>

          <div style={{
            backgroundColor: '#ffffff',
            padding: '14px 16px',
            borderRadius: '12px',
            border: '1px solid #ddd6fe',
            boxShadow: '0 1px 2px rgba(0, 0, 0, 0.04)',
          }}>
            <div style={{ fontSize: '11px', fontWeight: 600, color: '#7c3aed', textTransform: 'uppercase' }}>Overtime</div>
            <div style={{ fontSize: '22px', fontWeight: 700, color: '#6d28d9', marginTop: '4px' }}>{sheet.kpis.totalOvertimeHours}h</div>
            <div style={{ fontSize: '11px', color: '#7c3aed', marginTop: '2px' }}>Total OT logged</div>
          </div>
        </div>
      )}

      {/* Main Tab Views */}
      {activeTab === 'sheet' && (
        <div style={{
          backgroundColor: '#ffffff',
          borderRadius: '14px',
          border: '1px solid #e2e8f0',
          boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
          overflow: 'hidden',
        }}>
          {/* Filters Bar */}
          <div style={{
            padding: '14px 18px',
            borderBottom: '1px solid #f1f5f9',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px',
            backgroundColor: '#fafafa',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: '260px' }}>
              <Search size={15} color="#94a3b8" />
              <input
                type="text"
                placeholder="Search staff by name, code or designation..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{
                  border: 'none',
                  outline: 'none',
                  backgroundColor: 'transparent',
                  fontSize: '13px',
                  color: '#1e293b',
                  width: '100%',
                }}
              />
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Filter size={14} color="#64748b" />
              <span style={{ fontSize: '12px', color: '#64748b', fontWeight: 500 }}>Status:</span>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                style={{
                  padding: '5px 10px',
                  borderRadius: '6px',
                  border: '1px solid #cbd5e1',
                  backgroundColor: '#ffffff',
                  fontSize: '12px',
                  color: '#334155',
                  outline: 'none',
                }}
              >
                <option value="ALL">All Statuses ({sheet?.rows.length || 0})</option>
                <option value="PRESENT">Present</option>
                <option value="LATE">Late Arrival</option>
                <option value="HALF_DAY">Half Day</option>
                <option value="ABSENT">Absent</option>
                <option value="ON_LEAVE">On Leave</option>
                <option value="OFF">Scheduled Off</option>
                <option value="HOLIDAY">Holiday</option>
              </select>
            </div>
          </div>

          {/* Table */}
          {loading ? (
            <div style={{ padding: '40px', textAlign: 'center', color: '#64748b' }}>Loading attendance records...</div>
          ) : filteredRows.length === 0 ? (
            <div style={{ padding: '40px', textAlign: 'center', color: '#64748b' }}>No attendance records found matching filters.</div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
                <thead>
                  <tr style={{ backgroundColor: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#64748b', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    <th style={{ padding: '12px 16px' }}>Staff Worker</th>
                    <th style={{ padding: '12px 16px' }}>Department</th>
                    <th style={{ padding: '12px 16px' }}>Shift</th>
                    <th style={{ padding: '12px 16px' }}>Check In</th>
                    <th style={{ padding: '12px 16px' }}>Check Out</th>
                    <th style={{ padding: '12px 16px' }}>Hours</th>
                    <th style={{ padding: '12px 16px' }}>Status</th>
                    <th style={{ padding: '12px 16px' }}>Source</th>
                    <th style={{ padding: '12px 16px', textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.map((row) => {
                    const statusMeta = ATTENDANCE_STATUS_META[row.status] || {
                      label: row.status,
                      color: '#475569',
                      bg: '#f1f5f9',
                      border: '#cbd5e1',
                    };
                    return (
                      <tr key={row.workerId} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '12px 16px' }}>
                          <div style={{ fontWeight: 600, color: '#0f172a' }}>{row.workerName}</div>
                          <div style={{ fontSize: '11px', color: '#64748b' }}>
                            {row.workerCode} {row.designation ? `· ${row.designation}` : ''}
                          </div>
                        </td>
                        <td style={{ padding: '12px 16px', color: '#334155' }}>
                          {row.department || '—'}
                        </td>
                        <td style={{ padding: '12px 16px' }}>
                          <span style={{
                            display: 'inline-block',
                            padding: '2px 8px',
                            borderRadius: '4px',
                            backgroundColor: '#f1f5f9',
                            fontWeight: 600,
                            fontSize: '11px',
                            color: '#334155',
                          }}>
                            {row.shiftCode}
                          </span>
                        </td>
                        <td style={{ padding: '12px 16px' }}>
                          {row.checkIn ? (
                            <div>
                              <span style={{ fontWeight: 600, color: '#0f172a' }}>
                                {new Date(row.checkIn).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </span>
                              {row.lateMinutes > 0 && (
                                <span style={{ marginLeft: '6px', fontSize: '11px', color: '#d97706', fontWeight: 600 }}>
                                  +{row.lateMinutes}m
                                </span>
                              )}
                            </div>
                          ) : (
                            <span style={{ color: '#94a3b8' }}>—</span>
                          )}
                        </td>
                        <td style={{ padding: '12px 16px' }}>
                          {row.checkOut ? (
                            <span style={{ fontWeight: 600, color: '#0f172a' }}>
                              {new Date(row.checkOut).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </span>
                          ) : (
                            <span style={{ color: '#94a3b8' }}>—</span>
                          )}
                        </td>
                        <td style={{ padding: '12px 16px' }}>
                          <div style={{ fontWeight: 600, color: '#334155' }}>{row.workedHours}h</div>
                          {row.overtimeHours > 0 && (
                            <div style={{ fontSize: '11px', color: '#7c3aed', fontWeight: 600 }}>+{row.overtimeHours}h OT</div>
                          )}
                        </td>
                        <td style={{ padding: '12px 16px' }}>
                          <span style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '3px 8px',
                            borderRadius: '999px',
                            fontSize: '11px',
                            fontWeight: 600,
                            backgroundColor: statusMeta.bg,
                            color: statusMeta.color,
                            border: `1px solid ${statusMeta.border}`,
                          }}>
                            {statusMeta.label}
                          </span>
                        </td>
                        <td style={{ padding: '12px 16px', fontSize: '11px', color: '#64748b' }}>
                          {row.source ? row.source.replace('_', ' ') : '—'}
                        </td>
                        <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                          <button
                            onClick={() => {
                              setEditRecord(row);
                              setEditStatus(row.status === 'NOT_MARKED' ? '' : row.status);
                              setEditNotes(row.notes || '');
                            }}
                            style={{
                              padding: '5px 10px',
                              borderRadius: '6px',
                              backgroundColor: '#f8fafc',
                              border: '1px solid #cbd5e1',
                              fontSize: '11px',
                              fontWeight: 600,
                              color: '#334155',
                              cursor: 'pointer',
                            }}
                          >
                            Mark / Edit
                          </button>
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

      {/* Regularizations Queue */}
      {activeTab === 'corrections' && (
        <div style={{
          backgroundColor: '#ffffff',
          borderRadius: '14px',
          border: '1px solid #e2e8f0',
          boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
          padding: '20px',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#0f172a' }}>
                Attendance Regularization Requests
              </h3>
              <p style={{ margin: '4px 0 0 0', fontSize: '12px', color: '#64748b' }}>
                Review staff requests for forgotten punches, field duty, or emergency OT. Requests pending &gt; 48 hours escalate to HR Admin.
              </p>
            </div>
          </div>

          {corrections.length === 0 ? (
            <div style={{ padding: '40px', textAlign: 'center', color: '#64748b', backgroundColor: '#f8fafc', borderRadius: '12px' }}>
              No attendance correction requests found.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {corrections.map((req) => {
                const reasonLabel = CORRECTION_REASONS.find(([c]) => c === req.reasonCategory)?.[1] || req.reasonCategory;
                const isPending = req.status === 'PENDING';
                return (
                  <div
                    key={req.id}
                    style={{
                      border: '1px solid #e2e8f0',
                      borderRadius: '10px',
                      padding: '16px',
                      backgroundColor: req.hrEscalated ? '#fffbf5' : '#ffffff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: '14px',
                    }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxWidth: '650px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ fontWeight: 700, fontSize: '14px', color: '#0f172a' }}>
                          {req.workerName || 'Staff Member'}
                        </span>
                        <span style={{ fontSize: '12px', color: '#64748b' }}>
                          ({req.workerCode} · {req.department})
                        </span>
                        {req.hrEscalated && (
                          <span style={{
                            backgroundColor: '#ffedd5',
                            color: '#c2410c',
                            border: '1px solid #fed7aa',
                            padding: '2px 8px',
                            borderRadius: '999px',
                            fontSize: '11px',
                            fontWeight: 700,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                          }}>
                            <AlertTriangle size={12} />
                            Escalated to HR Admin
                          </span>
                        )}
                        <span style={{
                          padding: '2px 8px',
                          borderRadius: '999px',
                          fontSize: '11px',
                          fontWeight: 700,
                          backgroundColor: req.status === 'APPROVED' ? '#dcfce7' : req.status === 'REJECTED' ? '#fee2e2' : '#fef3c7',
                          color: req.status === 'APPROVED' ? '#166534' : req.status === 'REJECTED' ? '#991b1b' : '#92400e',
                        }}>
                          {req.status}
                        </span>
                      </div>

                      <div style={{ fontSize: '12px', color: '#334155' }}>
                        <strong>Date:</strong> {req.date} · <strong>Reason:</strong> {reasonLabel} · <strong>Shift:</strong> {req.requestedShift}
                        {req.requestedCheckIn && ` · In: ${new Date(req.requestedCheckIn).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}
                        {req.requestedCheckOut && ` · Out: ${new Date(req.requestedCheckOut).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}
                      </div>

                      <div style={{ fontSize: '12px', color: '#475569', fontStyle: 'italic', backgroundColor: '#f8fafc', padding: '6px 10px', borderRadius: '6px', borderLeft: '3px solid #cbd5e1' }}>
                        &ldquo;{req.explanation}&rdquo;
                      </div>

                      {req.decisionNote && (
                        <div style={{ fontSize: '11px', color: '#64748b' }}>
                          <strong>Decision Note:</strong> {req.decisionNote} {req.decidedBy ? `(by ${req.decidedBy})` : ''}
                        </div>
                      )}
                    </div>

                    {isPending && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <button
                          onClick={() => {
                            setDecidingReq(req);
                            setDecisionApprove(true);
                            setDecisionNote('');
                          }}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '6px 14px',
                            backgroundColor: '#16a34a',
                            color: '#ffffff',
                            border: 'none',
                            borderRadius: '6px',
                            fontSize: '12px',
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          <Check size={14} />
                          <span>Approve</span>
                        </button>

                        <button
                          onClick={() => {
                            setDecidingReq(req);
                            setDecisionApprove(false);
                            setDecisionNote('');
                          }}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '6px 14px',
                            backgroundColor: '#fee2e2',
                            color: '#b91c1c',
                            border: '1px solid #fecaca',
                            borderRadius: '6px',
                            fontSize: '12px',
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          <X size={14} />
                          <span>Reject</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Shift Profiles & Timings */}
      {activeTab === 'shifts' && clientCopy && <ShiftManager notify={notify} />}
      {activeTab === 'shifts' && !clientCopy && (
        <div style={{
          backgroundColor: '#ffffff',
          borderRadius: '14px',
          border: '1px solid #e2e8f0',
          boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
          padding: '24px',
        }}>
          <div style={{ marginBottom: '20px' }}>
            <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#0f172a' }}>
              Hospital Shift Configurations & Grace Policy
            </h3>
            <p style={{ margin: '4px 0 0 0', fontSize: '12px', color: '#64748b' }}>
              Standard hospital duty rosters adhere to these shift definitions. A 15-minute grace period applies to check-in before flagging late arrivals.
            </p>
          </div>

          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
            gap: '16px',
          }}>
            {shifts.map((s) => {
              const icon = s.code === 'M' ? Sun : s.code === 'E' ? Sunset : s.code === 'N' ? Moon : Clock;
              const IconComp = icon;
              return (
                <div
                  key={s.code}
                  style={{
                    backgroundColor: '#ffffff',
                    border: '1px solid #e2e8f0',
                    borderRadius: '12px',
                    padding: '18px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '12px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <div style={{
                        width: '32px',
                        height: '32px',
                        borderRadius: '8px',
                        backgroundColor: '#eff6ff',
                        color: '#2563eb',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}>
                        <IconComp size={18} />
                      </div>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: '14px', color: '#0f172a' }}>{s.name}</div>
                        <div style={{ fontSize: '11px', color: '#64748b' }}>Shift Code: [{s.code}]</div>
                      </div>
                    </div>
                  </div>

                  <div style={{
                    backgroundColor: '#f8fafc',
                    borderRadius: '8px',
                    padding: '10px 12px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: '12px',
                  }}>
                    <div>
                      <div style={{ color: '#64748b', fontSize: '11px' }}>Shift Window</div>
                      <div style={{ fontWeight: 700, color: '#0f172a', marginTop: '2px' }}>
                        {s.startTime.slice(0, 5)} - {s.endTime.slice(0, 5)}
                      </div>
                    </div>
                    <div>
                      <div style={{ color: '#64748b', fontSize: '11px' }}>Grace Cutoff</div>
                      <div style={{ fontWeight: 700, color: '#d97706', marginTop: '2px' }}>
                        +{s.gracePeriodMinutes} mins
                      </div>
                    </div>
                  </div>

                  <div style={{ fontSize: '11px', color: '#64748b', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <div>• Full Day Requirement: <strong>{s.fullDayMinHours} hours</strong></div>
                    <div>• Half Day Minimum: <strong>{s.halfDayMinHours} hours</strong></div>
                    <div>• Overtime Trigger: <strong>&gt;8.00 hours worked</strong></div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {dialogs}
    </div>
  );
};
