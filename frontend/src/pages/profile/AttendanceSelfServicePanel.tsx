import React, { useEffect, useState, useMemo, useCallback } from 'react';
import {
  Clock,
  LogIn,
  LogOut,
  CheckCircle2,
  AlertTriangle,
  Timer,
  Calendar,
  AlertCircle,
  Plus,
  RefreshCw,
  X,
  FileCheck,
  Building2,
  ChevronLeft,
  ChevronRight,
  Info,
  ShieldCheck
} from 'lucide-react';
import {
  hrService,
  serverMessage,
  SelfServiceAttendanceSummary,
  AttendanceRecord,
  AttendanceCorrectionRequest,
  ATTENDANCE_STATUS_META,
  CORRECTION_REASONS,
  CorrectionReasonCode
} from '../../services/hrService';

interface AttendanceSelfServicePanelProps {
  onShowToast: (message: string) => void;
}

export const AttendanceSelfServicePanel: React.FC<AttendanceSelfServicePanelProps> = ({ onShowToast }) => {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [data, setData] = useState<SelfServiceAttendanceSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Month & Year state
  const today = new Date();
  const [selectedMonth, setSelectedMonth] = useState<number>(today.getMonth() + 1);
  const [selectedYear, setSelectedYear] = useState<number>(today.getFullYear());

  // Current live clock state
  const [currentTime, setCurrentTime] = useState<Date>(new Date());

  // Punch actions state
  const [punchSubmitting, setPunchSubmitting] = useState(false);

  // Regularization Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [regDate, setRegDate] = useState<string>(today.toLocaleDateString('en-CA'));   // local date (toISOString is UTC)
  const [regShift, setRegShift] = useState<string>('');   // shift and reason are chosen, not assumed (gap §30.10)
  const [regInTime, setRegInTime] = useState<string>('09:00');
  const [regOutTime, setRegOutTime] = useState<string>('17:00');
  const [regReason, setRegReason] = useState<CorrectionReasonCode | ''>('');
  const [regExplanation, setRegExplanation] = useState<string>('');
  const [regSubmitting, setRegSubmitting] = useState(false);
  const [regError, setRegError] = useState<string | null>(null);

  // Update clock every second
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Fetch attendance data
  const fetchData = useCallback(async (showLoading = true) => {
    if (showLoading) setLoading(true);
    setError(null);
    try {
      const res = await hrService.myAttendance(selectedMonth, selectedYear);
      setData(res);
    } catch (err) {
      setError(serverMessage(err, 'Failed to load attendance records.'));
    } finally {
      if (showLoading) setLoading(false);
      setRefreshing(false);
    }
  }, [selectedMonth, selectedYear]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleRefresh = () => {
    setRefreshing(true);
    fetchData(false);
  };

  // Check In handler
  const handleCheckIn = async () => {
    setPunchSubmitting(true);
    try {
      const rec = await hrService.checkIn();
      onShowToast(`Checked in successfully at ${rec.checkIn ? new Date(rec.checkIn).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'now'}. Status: ${rec.status}`);
      fetchData(false);
    } catch (err) {
      onShowToast(serverMessage(err, 'Check-in failed.'));
    } finally {
      setPunchSubmitting(false);
    }
  };

  // Check Out handler
  const handleCheckOut = async () => {
    setPunchSubmitting(true);
    try {
      const rec = await hrService.checkOut();
      onShowToast(`Checked out successfully! Total worked: ${rec.workedHours} hours${rec.overtimeHours > 0 ? ` (+${rec.overtimeHours}h OT)` : ''}.`);
      fetchData(false);
    } catch (err) {
      onShowToast(serverMessage(err, 'Check-out failed.'));
    } finally {
      setPunchSubmitting(false);
    }
  };

  // Submit regularization request
  const handleSubmitRegularization = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!regShift || !regReason) {
      setRegError('Choose the shift and the reason.');
      return;
    }
    if (!regExplanation.trim()) {
      setRegError('Please provide a detailed explanation for this request.');
      return;
    }
    setRegSubmitting(true);
    setRegError(null);
    try {
      const inIso = regInTime ? `${regDate}T${regInTime}:00` : undefined;
      const outIso = regOutTime ? `${regDate}T${regOutTime}:00` : undefined;

      const res = await hrService.requestCorrection({
        date: regDate,
        requestedShift: regShift,
        requestedCheckIn: inIso,
        requestedCheckOut: outIso,
        reasonCategory: regReason,
        explanation: regExplanation,
      });

      onShowToast(res.message || 'Regularization request submitted successfully.');
      setIsModalOpen(false);
      setRegExplanation('');
      fetchData(false);
    } catch (err) {
      setRegError(serverMessage(err, 'Failed to submit regularization request.'));
    } finally {
      setRegSubmitting(false);
    }
  };

  // Elapsed duty calculation if currently checked in
  const elapsedDuty = useMemo(() => {
    const todayRec = data?.today;
    if (!todayRec?.checkIn || todayRec.checkOut) return null;
    const inTime = new Date(todayRec.checkIn).getTime();
    const nowTime = currentTime.getTime();
    const diffSecs = Math.max(0, Math.floor((nowTime - inTime) / 1000));
    const hours = Math.floor(diffSecs / 3600);
    const mins = Math.floor((diffSecs % 3600) / 60);
    const secs = diffSecs % 60;
    return `${hours.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }, [data?.today, currentTime]);

  // Monthly stats
  const monthStats = useMemo(() => {
    if (!data?.history) return { present: 0, late: 0, halfDay: 0, absent: 0, leave: 0, overtime: 0 };
    let present = 0, late = 0, halfDay = 0, absent = 0, leave = 0, overtime = 0;
    data.history.forEach((r) => {
      if (r.status === 'PRESENT') present++;
      else if (r.status === 'LATE') late++;
      else if (r.status === 'HALF_DAY') halfDay++;
      else if (r.status === 'ABSENT') absent++;
      else if (r.status === 'ON_LEAVE') leave++;
      overtime += Number(r.overtimeHours || 0);
    });
    return { present, late, halfDay, absent, leave, overtime: Math.round(overtime * 100) / 100 };
  }, [data?.history]);

  if (loading) {
    return (
      <div style={{ padding: '60px 20px', textAlign: 'center', color: '#64748b' }}>
        <Clock size={32} style={{ animation: 'spin 2s linear infinite', marginBottom: '12px', color: '#2563eb' }} />
        <div>Loading attendance and shift logs...</div>
      </div>
    );
  }

  if (error) {
    return (
      <div style={{ padding: '40px 20px', textAlign: 'center', color: '#dc2626', backgroundColor: '#fef2f2', borderRadius: '12px' }}>
        <AlertTriangle size={32} style={{ margin: '0 auto 12px auto' }} />
        <div style={{ fontWeight: 600 }}>{error}</div>
        <button
          onClick={() => fetchData()}
          style={{ marginTop: '14px', padding: '8px 16px', borderRadius: '8px', border: 'none', backgroundColor: '#dc2626', color: '#ffffff', cursor: 'pointer', fontWeight: 600 }}
        >
          Retry
        </button>
      </div>
    );
  }

  const todayRec = data?.today;
  const isCheckedIn = !!todayRec?.checkIn;
  const isCheckedOut = !!todayRec?.checkOut;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* Top Punch & Shift Widget */}
      <div
        style={{
          backgroundColor: '#ffffff',
          borderRadius: '16px',
          border: '1px solid #e2e8f0',
          padding: '24px 28px',
          boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.05), 0 2px 4px -2px rgba(0, 0, 0, 0.05)',
          display: 'grid',
          gridTemplateColumns: 'minmax(280px, 1.2fr) minmax(280px, 1fr)',
          gap: '24px',
          alignItems: 'center',
        }}
      >
        {/* Left: Live Punch Control */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <div style={{
                width: '10px',
                height: '10px',
                borderRadius: '50%',
                backgroundColor: isCheckedOut ? '#64748b' : isCheckedIn ? '#16a34a' : '#2563eb',
                boxShadow: isCheckedIn && !isCheckedOut ? '0 0 0 3px rgba(22, 163, 74, 0.2)' : 'none',
              }} />
              <span style={{ fontSize: '13px', fontWeight: 700, color: '#334155', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Shift Terminal · {currentTime.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' })}
              </span>
            </div>

            <div style={{
              fontFamily: 'monospace',
              fontSize: '15px',
              fontWeight: 700,
              color: '#0f172a',
              backgroundColor: '#f1f5f9',
              padding: '4px 10px',
              borderRadius: '6px',
            }}>
              {currentTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            {!isCheckedIn ? (
              <button
                disabled={punchSubmitting}
                onClick={handleCheckIn}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  padding: '14px 26px',
                  backgroundColor: '#16a34a',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '12px',
                  fontSize: '15px',
                  fontWeight: 700,
                  cursor: punchSubmitting ? 'not-allowed' : 'pointer',
                  boxShadow: '0 4px 12px rgba(22, 163, 74, 0.25)',
                  transition: 'all 0.15s ease',
                }}
              >
                <LogIn size={20} />
                <span>{punchSubmitting ? 'Recording...' : 'Punch In (Check-In)'}</span>
              </button>
            ) : !isCheckedOut ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                <button
                  disabled={punchSubmitting}
                  onClick={handleCheckOut}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '14px 26px',
                    backgroundColor: '#dc2626',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '12px',
                    fontSize: '15px',
                    fontWeight: 700,
                    cursor: punchSubmitting ? 'not-allowed' : 'pointer',
                    boxShadow: '0 4px 12px rgba(220, 38, 38, 0.25)',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <LogOut size={20} />
                  <span>{punchSubmitting ? 'Recording...' : 'Punch Out (Check-Out)'}</span>
                </button>

                <div style={{
                  display: 'flex',
                  flexDirection: 'column',
                  backgroundColor: '#ecfdf5',
                  padding: '10px 14px',
                  borderRadius: '10px',
                  border: '1px solid #a7f3d0',
                }}>
                  <span style={{ fontSize: '11px', fontWeight: 600, color: '#047857' }}>Elapsed Duty</span>
                  <span style={{ fontFamily: 'monospace', fontSize: '16px', fontWeight: 700, color: '#065f46' }}>
                    {elapsedDuty}
                  </span>
                </div>
              </div>
            ) : (
              <div style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                padding: '12px 20px',
                borderRadius: '10px',
                backgroundColor: '#f8fafc',
                border: '1px solid #cbd5e1',
                color: '#475569',
                fontWeight: 600,
                fontSize: '14px',
              }}>
                <CheckCircle2 size={18} color="#16a34a" />
                <span>Today's Shift Completed ({todayRec?.workedHours}h logged)</span>
              </div>
            )}

            <button
              onClick={() => {
                setRegDate(today.toLocaleDateString('en-CA'));
                setIsModalOpen(true);
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '10px 16px',
                backgroundColor: '#ffffff',
                border: '1px solid #cbd5e1',
                borderRadius: '10px',
                fontSize: '13px',
                fontWeight: 600,
                color: '#334155',
                cursor: 'pointer',
              }}
            >
              <Plus size={15} color="#475569" />
              <span>Regularize Punch</span>
            </button>
          </div>

          <div style={{ fontSize: '12px', color: '#64748b', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Info size={14} color="#94a3b8" />
            <span>15-minute grace period applies to scheduled duty. Check-ins after grace are flagged LATE.</span>
          </div>
        </div>

        {/* Right: Today's Shift Status Card */}
        <div style={{
          backgroundColor: '#f8fafc',
          borderRadius: '12px',
          border: '1px solid #e2e8f0',
          padding: '16px 20px',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: '12px', fontWeight: 700, color: '#475569', textTransform: 'uppercase' }}>
              Today's Duty Status
            </span>
            {todayRec?.status && (
              <span style={{
                padding: '2px 8px',
                borderRadius: '999px',
                fontSize: '11px',
                fontWeight: 700,
                backgroundColor: ATTENDANCE_STATUS_META[todayRec.status]?.bg || '#f1f5f9',
                color: ATTENDANCE_STATUS_META[todayRec.status]?.color || '#475569',
                border: `1px solid ${ATTENDANCE_STATUS_META[todayRec.status]?.border || '#cbd5e1'}`,
              }}>
                {ATTENDANCE_STATUS_META[todayRec.status]?.label || todayRec.status}
              </span>
            )}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '10px', fontSize: '12px' }}>
            <div>
              <div style={{ color: '#64748b' }}>Assigned Shift</div>
              <div style={{ fontWeight: 700, color: '#0f172a', marginTop: '2px' }}>
                Shift [{todayRec?.shiftCode || 'G'}]
              </div>
            </div>
            <div>
              <div style={{ color: '#64748b' }}>Check-In Punch</div>
              <div style={{ fontWeight: 700, color: '#0f172a', marginTop: '2px' }}>
                {todayRec?.checkIn ? (
                  <>
                    {new Date(todayRec.checkIn).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    {todayRec.lateMinutes > 0 && <span style={{ color: '#d97706', marginLeft: '4px' }}>(+{todayRec.lateMinutes}m)</span>}
                  </>
                ) : 'Not punched'}
              </div>
            </div>
            <div>
              <div style={{ color: '#64748b' }}>Check-Out Punch</div>
              <div style={{ fontWeight: 700, color: '#0f172a', marginTop: '2px' }}>
                {todayRec?.checkOut ? new Date(todayRec.checkOut).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Active on duty'}
              </div>
            </div>
            <div>
              <div style={{ color: '#64748b' }}>Total Hours Worked</div>
              <div style={{ fontWeight: 700, color: '#0f172a', marginTop: '2px' }}>
                {todayRec?.workedHours || 0} hrs {todayRec?.overtimeHours ? `(+${todayRec.overtimeHours}h OT)` : ''}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Monthly Attendance Overview & Calendar Grid */}
      <div style={{
        backgroundColor: '#ffffff',
        borderRadius: '16px',
        border: '1px solid #e2e8f0',
        padding: '24px',
        boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
      }}>
        {/* Month Selector & Action Row */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '16px',
          marginBottom: '20px',
        }}>
          <div>
            <h3 style={{ margin: '0 0 4px 0', fontSize: '16px', fontWeight: 700, color: '#0f172a' }}>
              Monthly Attendance Ledger
            </h3>
            <p style={{ margin: 0, fontSize: '12px', color: '#64748b' }}>
              Shift check-in/out records, grace compliance, and worked hour allocations
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <select
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(Number(e.target.value))}
                style={{
                  padding: '6px 12px',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  backgroundColor: '#ffffff',
                  fontSize: '13px',
                  color: '#334155',
                  outline: 'none',
                  fontWeight: 600,
                }}
              >
                {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                  <option key={m} value={m}>
                    {new Date(2026, m - 1, 1).toLocaleString('default', { month: 'long' })}
                  </option>
                ))}
              </select>

              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
                style={{
                  padding: '6px 12px',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  backgroundColor: '#ffffff',
                  fontSize: '13px',
                  color: '#334155',
                  outline: 'none',
                  fontWeight: 600,
                }}
              >
                {[2025, 2026, 2027].map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </div>

            <button
              onClick={handleRefresh}
              disabled={refreshing}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                padding: '7px 12px',
                borderRadius: '8px',
                border: '1px solid #e2e8f0',
                backgroundColor: '#f8fafc',
                fontSize: '12px',
                fontWeight: 600,
                color: '#475569',
                cursor: refreshing ? 'not-allowed' : 'pointer',
              }}
            >
              <RefreshCw size={13} style={{ animation: refreshing ? 'spin 1s linear infinite' : 'none' }} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Month Summary KPI Badges */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
          gap: '12px',
          marginBottom: '20px',
        }}>
          <div style={{ backgroundColor: '#f0fdf4', border: '1px solid #bbf7d0', padding: '10px 14px', borderRadius: '10px' }}>
            <div style={{ fontSize: '11px', fontWeight: 600, color: '#16a34a' }}>Present Days</div>
            <div style={{ fontSize: '18px', fontWeight: 700, color: '#15803d', marginTop: '2px' }}>{monthStats.present}</div>
          </div>
          <div style={{ backgroundColor: '#fffbeb', border: '1px solid #fde68a', padding: '10px 14px', borderRadius: '10px' }}>
            <div style={{ fontSize: '11px', fontWeight: 600, color: '#d97706' }}>Late Arrivals</div>
            <div style={{ fontSize: '18px', fontWeight: 700, color: '#b45309', marginTop: '2px' }}>{monthStats.late}</div>
          </div>
          <div style={{ backgroundColor: '#fefce8', border: '1px solid #fef08a', padding: '10px 14px', borderRadius: '10px' }}>
            <div style={{ fontSize: '11px', fontWeight: 600, color: '#ca8a04' }}>Half Days</div>
            <div style={{ fontSize: '18px', fontWeight: 700, color: '#a16207', marginTop: '2px' }}>{monthStats.halfDay}</div>
          </div>
          <div style={{ backgroundColor: '#eff6ff', border: '1px solid #bfdbfe', padding: '10px 14px', borderRadius: '10px' }}>
            <div style={{ fontSize: '11px', fontWeight: 600, color: '#2563eb' }}>Approved Leave</div>
            <div style={{ fontSize: '18px', fontWeight: 700, color: '#1d4ed8', marginTop: '2px' }}>{monthStats.leave}</div>
          </div>
          <div style={{ backgroundColor: '#faf5ff', border: '1px solid #e9d5ff', padding: '10px 14px', borderRadius: '10px' }}>
            <div style={{ fontSize: '11px', fontWeight: 600, color: '#7c3aed' }}>Overtime Hours</div>
            <div style={{ fontSize: '18px', fontWeight: 700, color: '#6d28d9', marginTop: '2px' }}>{monthStats.overtime}h</div>
          </div>
        </div>

        {/* History Table */}
        {!data?.history || data.history.length === 0 ? (
          <div style={{ padding: '36px', textAlign: 'center', color: '#64748b', backgroundColor: '#f8fafc', borderRadius: '10px' }}>
            No attendance records found for {new Date(selectedYear, selectedMonth - 1, 1).toLocaleString('default', { month: 'long' })} {selectedYear}.
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
              <thead>
                <tr style={{ backgroundColor: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#64748b', fontSize: '11px', textTransform: 'uppercase' }}>
                  <th style={{ padding: '10px 14px' }}>Date</th>
                  <th style={{ padding: '10px 14px' }}>Shift</th>
                  <th style={{ padding: '10px 14px' }}>Check In</th>
                  <th style={{ padding: '10px 14px' }}>Check Out</th>
                  <th style={{ padding: '10px 14px' }}>Hours Worked</th>
                  <th style={{ padding: '10px 14px' }}>Status</th>
                  <th style={{ padding: '10px 14px' }}>Source</th>
                  <th style={{ padding: '10px 14px', textAlign: 'right' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {data.history.map((row) => {
                  const meta = ATTENDANCE_STATUS_META[row.status] || { label: row.status, color: '#475569', bg: '#f1f5f9', border: '#cbd5e1' };
                  const rowDate = new Date(row.date);
                  const weekday = rowDate.toLocaleDateString([], { weekday: 'short' });
                  return (
                    <tr key={row.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '10px 14px' }}>
                        <div style={{ fontWeight: 600, color: '#0f172a' }}>{row.date}</div>
                        <div style={{ fontSize: '11px', color: '#64748b' }}>{weekday}</div>
                      </td>
                      <td style={{ padding: '10px 14px' }}>
                        <span style={{ padding: '2px 6px', borderRadius: '4px', backgroundColor: '#f1f5f9', fontWeight: 600, fontSize: '11px' }}>
                          [{row.shiftCode}]
                        </span>
                      </td>
                      <td style={{ padding: '10px 14px' }}>
                        {row.checkIn ? (
                          <div>
                            <span style={{ fontWeight: 600, color: '#0f172a' }}>
                              {new Date(row.checkIn).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </span>
                            {row.lateMinutes > 0 && (
                              <span style={{ marginLeft: '4px', fontSize: '11px', color: '#d97706', fontWeight: 600 }}>
                                +{row.lateMinutes}m
                              </span>
                            )}
                          </div>
                        ) : '—'}
                      </td>
                      <td style={{ padding: '10px 14px' }}>
                        {row.checkOut ? (
                          <span style={{ fontWeight: 600, color: '#0f172a' }}>
                            {new Date(row.checkOut).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        ) : '—'}
                      </td>
                      <td style={{ padding: '10px 14px' }}>
                        <span style={{ fontWeight: 600, color: '#334155' }}>{row.workedHours}h</span>
                        {row.overtimeHours > 0 && (
                          <span style={{ marginLeft: '6px', fontSize: '11px', color: '#7c3aed', fontWeight: 600 }}>
                            +{row.overtimeHours}h OT
                          </span>
                        )}
                      </td>
                      <td style={{ padding: '10px 14px' }}>
                        <span style={{
                          display: 'inline-block',
                          padding: '2px 8px',
                          borderRadius: '999px',
                          fontSize: '11px',
                          fontWeight: 600,
                          backgroundColor: meta.bg,
                          color: meta.color,
                          border: `1px solid ${meta.border}`,
                        }}>
                          {meta.label}
                        </span>
                      </td>
                      <td style={{ padding: '10px 14px', fontSize: '11px', color: '#64748b' }}>
                        {row.source.replace('_', ' ')}
                      </td>
                      <td style={{ padding: '10px 14px', textAlign: 'right' }}>
                        <button
                          onClick={() => {
                            setRegDate(row.date);
                            setRegShift(row.shiftCode || 'G');
                            setIsModalOpen(true);
                          }}
                          style={{
                            padding: '4px 10px',
                            borderRadius: '6px',
                            border: '1px solid #cbd5e1',
                            backgroundColor: '#ffffff',
                            fontSize: '11px',
                            fontWeight: 600,
                            color: '#334155',
                            cursor: 'pointer',
                          }}
                        >
                          Regularize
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

      {/* Regularizations History Section */}
      <div style={{
        backgroundColor: '#ffffff',
        borderRadius: '16px',
        border: '1px solid #e2e8f0',
        padding: '24px',
        boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
      }}>
        <div style={{ marginBottom: '16px' }}>
          <h3 style={{ margin: '0 0 4px 0', fontSize: '16px', fontWeight: 700, color: '#0f172a' }}>
            My Regularization Requests
          </h3>
          <p style={{ margin: 0, fontSize: '12px', color: '#64748b' }}>
            Audit trail of requested corrections for forgotten punches or emergency off-roster duties
          </p>
        </div>

        {(!data?.corrections || data.corrections.length === 0) ? (
          <div style={{ padding: '30px', textAlign: 'center', color: '#64748b', backgroundColor: '#f8fafc', borderRadius: '10px' }}>
            No regularization requests submitted.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {data.corrections.map((c) => {
              const reasonLabel = CORRECTION_REASONS.find(([code]) => code === c.reasonCategory)?.[1] || c.reasonCategory;
              return (
                <div
                  key={c.id}
                  style={{
                    border: '1px solid #e2e8f0',
                    borderRadius: '10px',
                    padding: '14px 16px',
                    backgroundColor: '#fafafa',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '12px',
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{ fontWeight: 700, fontSize: '13px', color: '#0f172a' }}>{c.date}</span>
                      <span style={{ fontSize: '12px', color: '#475569' }}>· Reason: <strong>{reasonLabel}</strong></span>
                      <span style={{
                        padding: '1px 8px',
                        borderRadius: '999px',
                        fontSize: '11px',
                        fontWeight: 700,
                        backgroundColor: c.status === 'APPROVED' ? '#dcfce7' : c.status === 'REJECTED' ? '#fee2e2' : '#fef3c7',
                        color: c.status === 'APPROVED' ? '#166534' : c.status === 'REJECTED' ? '#991b1b' : '#92400e',
                      }}>
                        {c.status}
                      </span>
                      {c.hrEscalated && (
                        <span style={{
                          backgroundColor: '#ffedd5',
                          color: '#c2410c',
                          padding: '1px 6px',
                          borderRadius: '4px',
                          fontSize: '10px',
                          fontWeight: 700,
                        }}>
                          HR Escalated
                        </span>
                      )}
                    </div>

                    <div style={{ fontSize: '12px', color: '#64748b' }}>
                      Shift: [{c.requestedShift}] {c.requestedCheckIn ? `· In: ${new Date(c.requestedCheckIn).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''} {c.requestedCheckOut ? `· Out: ${new Date(c.requestedCheckOut).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}
                    </div>

                    <div style={{ fontSize: '12px', color: '#334155', fontStyle: 'italic' }}>
                      &ldquo;{c.explanation}&rdquo;
                    </div>

                    {c.decisionNote && (
                      <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>
                        <strong>Decision note:</strong> {c.decisionNote} {c.decidedBy ? `(by ${c.decidedBy})` : ''}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal: Request Regularization */}
      {isModalOpen && (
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
                  Request Attendance Regularization
                </h3>
                <p style={{ margin: '2px 0 0 0', fontSize: '12px', color: '#64748b' }}>
                  Submit missed punch or duty correction for supervisor review
                </p>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#94a3b8' }}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSubmitRegularization} style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {regError && (
                <div style={{ padding: '10px 14px', borderRadius: '8px', backgroundColor: '#fef2f2', color: '#b91c1c', fontSize: '12px' }}>
                  {regError}
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#334155', marginBottom: '4px' }}>
                    Date
                  </label>
                  <input
                    type="date"
                    value={regDate}
                    max={today.toLocaleDateString('en-CA')}
                    onChange={(e) => setRegDate(e.target.value)}
                    required
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '8px',
                      border: '1px solid #cbd5e1',
                      fontSize: '13px',
                      outline: 'none',
                      boxSizing: 'border-box',
                    }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#334155', marginBottom: '4px' }}>
                    Shift Code
                  </label>
                  <select
                    value={regShift}
                    onChange={(e) => setRegShift(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '8px',
                      border: '1px solid #cbd5e1',
                      fontSize: '13px',
                      outline: 'none',
                      boxSizing: 'border-box',
                    }}
                  >
                    <option value="" disabled>Choose…</option>
                    <option value="G">G - General (09:00 - 17:00)</option>
                    <option value="M">M - Morning (08:00 - 16:00)</option>
                    <option value="E">E - Evening (14:00 - 22:00)</option>
                    <option value="N">N - Night (22:00 - 06:00)</option>
                  </select>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#334155', marginBottom: '4px' }}>
                    Requested In Time
                  </label>
                  <input
                    type="time"
                    value={regInTime}
                    onChange={(e) => setRegInTime(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '8px',
                      border: '1px solid #cbd5e1',
                      fontSize: '13px',
                      outline: 'none',
                      boxSizing: 'border-box',
                    }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#334155', marginBottom: '4px' }}>
                    Requested Out Time
                  </label>
                  <input
                    type="time"
                    value={regOutTime}
                    onChange={(e) => setRegOutTime(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '8px',
                      border: '1px solid #cbd5e1',
                      fontSize: '13px',
                      outline: 'none',
                      boxSizing: 'border-box',
                    }}
                  />
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#334155', marginBottom: '4px' }}>
                  Reason Category
                </label>
                <select
                  value={regReason}
                  onChange={(e) => setRegReason(e.target.value as CorrectionReasonCode)}
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    fontSize: '13px',
                    outline: 'none',
                    boxSizing: 'border-box',
                  }}
                >
                  <option value="" disabled>Choose…</option>
                  {CORRECTION_REASONS.map(([code, label]) => (
                    <option key={code} value={code}>{label}</option>
                  ))}
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#334155', marginBottom: '4px' }}>
                  Detailed Explanation / Duty Context
                </label>
                <textarea
                  value={regExplanation}
                  onChange={(e) => setRegExplanation(e.target.value)}
                  placeholder="Explain why the punch was missed or specify the emergency department duty..."
                  rows={3}
                  required
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    fontSize: '13px',
                    outline: 'none',
                    boxSizing: 'border-box',
                  }}
                />
              </div>

              <div style={{
                paddingTop: '10px',
                borderTop: '1px solid #f1f5f9',
                display: 'flex',
                justifyContent: 'flex-end',
                gap: '10px',
              }}>
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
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
                  type="submit"
                  disabled={regSubmitting}
                  style={{
                    padding: '8px 20px',
                    borderRadius: '8px',
                    border: 'none',
                    backgroundColor: '#2563eb',
                    fontSize: '13px',
                    fontWeight: 600,
                    color: '#ffffff',
                    cursor: regSubmitting ? 'not-allowed' : 'pointer',
                  }}
                >
                  {regSubmitting ? 'Submitting...' : 'Submit Request'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
