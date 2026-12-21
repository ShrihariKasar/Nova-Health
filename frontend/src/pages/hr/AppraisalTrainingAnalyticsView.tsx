import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle, Award, BarChart3, BookOpen, Calendar, CheckCircle2, ChevronRight,
  Clock, Download, Eye, FileCheck, FileSpreadsheet, FileText, Filter, GraduationCap,
  Layers, Lock, Plus, RefreshCw, Send, ShieldAlert, ShieldCheck, Sparkles, TrendingUp,
  UserCheck, Users, X
} from 'lucide-react';
import {
  PANEL, HmsBadge, HmsButton, HmsCountChips, HmsDetailBody, HmsDetailFooter, HmsDetailHeader, HmsEmpty, HmsField,
  HmsMasterDetail, HmsModal, HmsNotice, HmsRow, HmsSection, HmsStatStrip, HmsTable, INPUT, TEXTAREA, resolveActiveKey
} from '../../components/hms';
import type { HmsColumn, HmsListRow, HmsTone } from '../../components/hms';
import { useUiPrefs } from '../../styles/useUiPrefs';
import { T } from '../../styles/tokens';
import { HR_APPRAISAL_STATUSES, hrAppraisalStage, hrCycleStage, hrGrowthFilter, hrGrowthTabs, hrSentence } from './hrRules';
import type { HrGrowthTab } from './hrRules';
import { HrTag } from './hrUi';
import {
  hrService, APPRAISAL_STATUS_META, TRAINING_CATEGORY_LABELS,
  TRAINING_SESSION_STATUS_META, ENROLLMENT_STATUS_META, serverMessage
} from '../../services/hrService';
import type {
  AppraisalCycle, AppraisalStatus, TrainingCategory, TrainingEnrollment,
  TrainingProgram, TrainingSession, TrainingSessionStatus, Worker,
  WorkerAppraisal, WorkforceAnalytics
} from '../../services/hrService';

type Notify = (m: string, tone?: 'success' | 'error') => void;

const ERR: React.CSSProperties = { color: '#dc2626', fontSize: '13px' };
const COL: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: '14px' };
const GRID2: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '14px' };
const GRID3: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '14px' };
const GRID4: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '14px' };

export const AppraisalTrainingAnalyticsView: React.FC<{
  notify: Notify;
  /** new look: which chip to open (?f=analytics | appraisals | sessions | programmes) */
  filter?: string;
  /** new look: the person's HR capabilities (server), for chips and buttons */
  caps?: string[];
  /** a Department Admin's own departments: they enrol their own staff in sessions (server rule) */
  myDepartments?: string[];
}> = ({ notify, filter, caps, myDepartments }) => {
  const v2 = useUiPrefs().theme === 'v2';
  const tabKey = hrGrowthTabs(caps).join(',');
  /** new look only: reload when the capabilities change what may be loaded (old look: never) */
  const loadKey = v2 ? tabKey : '';
  const [growth, setGrowth] = useState<HrGrowthTab | undefined>(() => hrGrowthFilter(filter, hrGrowthTabs(caps)));
  const [picked, setPicked] = useState<string | null>(null);
  const [pill, setPill] = useState('all');
  const [search, setSearch] = useState('');
  const [enrolLoadedFor, setEnrolLoadedFor] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'analytics' | 'appraisals' | 'trainings'>('analytics');
  const [analytics, setAnalytics] = useState<WorkforceAnalytics | null>(null);
  const [cycles, setCycles] = useState<AppraisalCycle[]>([]);
  const [selectedCycleId, setSelectedCycleId] = useState<string>('');
  const [appraisals, setAppraisals] = useState<WorkerAppraisal[]>([]);
  const [selectedAppraisal, setSelectedAppraisal] = useState<WorkerAppraisal | null>(null);
  const [programs, setPrograms] = useState<TrainingProgram[]>([]);
  const [sessions, setSessions] = useState<TrainingSession[]>([]);
  const [selectedSession, setSelectedSession] = useState<TrainingSession | null>(null);
  const [sessionEnrollments, setSessionEnrollments] = useState<TrainingEnrollment[]>([]);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Modals
  const [showCreateCycleModal, setShowCreateCycleModal] = useState(false);
  const [showCycleStatusModal, setShowCycleStatusModal] = useState<AppraisalCycle | null>(null);
  const [showFinalizeModal, setShowFinalizeModal] = useState<WorkerAppraisal | null>(null);
  const [showCreateProgramModal, setShowCreateProgramModal] = useState(false);
  const [showScheduleSessionModal, setShowScheduleSessionModal] = useState(false);
  const [showEnrollModal, setShowEnrollModal] = useState(false);
  const [showCertifyModal, setShowCertifyModal] = useState<TrainingEnrollment | null>(null);

  // Filter state
  const [selectedDeptFilter, setSelectedDeptFilter] = useState('');
  const [appraisalStatusFilter, setAppraisalStatusFilter] = useState('');

  // Forms state
  const [cycleForm, setCycleForm] = useState({
    code: '',
    title: '',            // nothing assumed (gap §30.10 H10): title, dates and deadlines are HR's
    cycleType: 'ANNUAL',
    startDate: '',
    endDate: '',
    selfAppraisalDeadline: '',
    managerReviewDeadline: '',
    description: '',
    activateImmediately: false,
  });

  const [finalizeForm, setFinalizeForm] = useState({   // no rating or sign-off text assumed (gap §30.10 H5)
    finalRating: '',
    committeeComments: '',
  });

  const [programForm, setProgramForm] = useState({
    code: '',
    title: '',
    category: 'CLINICAL_CME',
    description: '',
    creditHours: '2.0',
    validityMonths: 12,
    passingScore: '70.00',
    isMandatory: false,
    linkedCredentialTypeId: '',
  });

  const [sessionForm, setSessionForm] = useState({
    programId: '',
    sessionCode: '',
    trainerName: '',
    startDatetime: '',    // date, venue, seats and notes are entered, not assumed (gap §30.10 H10)
    endDatetime: '',
    venue: '',
    maxSeats: 0,
    notes: '',
  });

  const [enrollWorkerId, setEnrollWorkerId] = useState('');

  const [certifyForm, setCertifyForm] = useState({   // result and scores are entered, not assumed (gap §30.10 H5)
    status: '',
    preScore: '',
    postScore: '',
    remarks: '',
  });

  const loadAnalytics = useCallback(async () => {
    try {
      const data = await hrService.workforceAnalytics(selectedDeptFilter || undefined);
      setAnalytics(data);
    } catch (e) {
      setError(serverMessage(e, 'Could not load workforce analytics.'));
    }
  }, [selectedDeptFilter]);

  const loadCycles = useCallback(async () => {
    try {
      const list = await hrService.appraisalCycles();
      setCycles(list);
      if (list.length > 0 && !selectedCycleId) {
        setSelectedCycleId(list[0].id);
      }
    } catch (e) {
      setError(serverMessage(e, 'Could not load appraisal cycles.'));
    }
  }, [selectedCycleId]);

  const loadAppraisals = useCallback(async () => {
    if (!selectedCycleId) return;
    try {
      const list = await hrService.workerAppraisals({
        cycleId: selectedCycleId,
        departmentId: selectedDeptFilter || undefined,
        status: appraisalStatusFilter || undefined,
      });
      setAppraisals(list);
    } catch (e) {
      setError(serverMessage(e, 'Could not load worker appraisals.'));
    }
  }, [selectedCycleId, selectedDeptFilter, appraisalStatusFilter]);

  const loadProgramsAndSessions = useCallback(async () => {
    try {
      const [progs, sess] = await Promise.all([
        hrService.trainingPrograms(),
        hrService.trainingSessions(),
      ]);
      setPrograms(progs);
      setSessions(sess);
    } catch (e) {
      setError(serverMessage(e, 'Could not load training catalog.'));
    }
  }, []);

  const loadWorkers = useCallback(async () => {
    try {
      const list = await hrService.workers({});
      setWorkers(list);
    } catch {
      // Non-critical
    }
  }, []);

  useEffect(() => {
    setBusy(true);
    // New look: only the lists this person may see (the server refuses the others).
    const may = (t: HrGrowthTab) => !loadKey || loadKey.split(',').includes(t);
    Promise.all([
      may('analytics') ? loadAnalytics() : undefined,
      may('appraisals') ? loadCycles() : undefined,
      may('sessions') ? loadProgramsAndSessions() : undefined,
      may('sessions') && (caps?.includes('hr.manage_training') || !!myDepartments?.length) ? loadWorkers() : undefined,
    ]).finally(() => setBusy(false));
  }, [loadAnalytics, loadCycles, loadProgramsAndSessions, loadWorkers, loadKey, caps, myDepartments]);

  useEffect(() => {
    if ((v2 ? growth === 'appraisals' : activeTab === 'appraisals') && selectedCycleId) {
      loadAppraisals();
    }
  }, [activeTab, selectedCycleId, loadAppraisals, v2, growth]);

  // New look: the training session open in the side panel, and its attendees.
  const sq = search.trim().toLowerCase();
  const shownSessions = v2 && growth === 'sessions'
    ? sessions
      .filter((x) => pill === 'all' || x.status === pill)
      .filter((x) => !sq || `${x.programTitle} ${x.sessionCode} ${x.trainerName} ${x.venue}`.toLowerCase().includes(sq))
    : [];
  const v2SessionId = v2 && growth === 'sessions' ? resolveActiveKey(shownSessions.map((x) => ({ key: x.id })), picked) : null;
  useEffect(() => {
    if (!v2SessionId) return;
    const sess = sessions.find((x) => x.id === v2SessionId);
    if (!sess) return;
    let live = true;
    hrService.trainingEnrollments({ sessionId: sess.id })
      .then((l) => { if (live) { setSelectedSession(sess); setSessionEnrollments(l); setEnrolLoadedFor(sess.id); } })
      .catch((e) => { if (live) setError(serverMessage(e, 'Could not load the attendees.')); });
    return () => { live = false; };
  }, [v2SessionId, sessions]);

  const handleCreateCycle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cycleForm.title.trim() || !cycleForm.startDate || !cycleForm.endDate || !cycleForm.selfAppraisalDeadline || !cycleForm.managerReviewDeadline) {
      notify('Enter the title, the cycle dates and both deadlines.', 'error');
      return;
    }
    setBusy(true);
    try {
      const created = await hrService.createAppraisalCycle(cycleForm);
      notify(`Appraisal cycle ${created.code} created successfully.`, 'success');
      setShowCreateCycleModal(false);
      await loadCycles();
      setSelectedCycleId(created.id);
    } catch (err) {
      notify(serverMessage(err, 'Could not create appraisal cycle.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleInitializeAppraisals = async (cycleId: string) => {
    if (!window.confirm('Initialize evaluations for all active hospital workers in this cycle?')) return;
    setBusy(true);
    try {
      const res = await hrService.initializeCycleAppraisals(cycleId, selectedDeptFilter || undefined);
      notify(`Initialized ${res.createdCount} new appraisal evaluations (${res.totalCycleAppraisals} total in cycle).`, 'success');
      await loadAppraisals();
      await loadCycles();
    } catch (err) {
      notify(serverMessage(err, 'Could not initialize evaluations.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateCycleStatus = async (status: string) => {
    if (!showCycleStatusModal) return;
    setBusy(true);
    try {
      await hrService.updateAppraisalCycleStatus(showCycleStatusModal.id, status);
      notify(`Appraisal cycle status transitioned to ${status}.`, 'success');
      setShowCycleStatusModal(null);
      await loadCycles();
    } catch (err) {
      notify(serverMessage(err, 'Could not update cycle status.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleFinalizeAppraisal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!showFinalizeModal) return;
    if (!finalizeForm.finalRating) { notify('Enter the final rating.', 'error'); return; }
    setBusy(true);
    try {
      await hrService.finalizeAppraisal(showFinalizeModal.id, finalizeForm);
      notify(`Appraisal for ${showFinalizeModal.workerName} finalized with rating ${finalizeForm.finalRating}.`, 'success');
      setShowFinalizeModal(null);
      await loadAppraisals();
      await loadAnalytics();
    } catch (err) {
      notify(serverMessage(err, 'Could not finalize appraisal.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateProgram = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const prog = await hrService.createTrainingProgram(programForm);
      notify(`Training program ${prog.title} created.`, 'success');
      setShowCreateProgramModal(false);
      await loadProgramsAndSessions();
    } catch (err) {
      notify(serverMessage(err, 'Could not create training program.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleScheduleSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionForm.startDatetime || !sessionForm.endDatetime || !(sessionForm.maxSeats > 0)) {
      notify('Enter the start, the end and the number of seats.', 'error');
      return;
    }
    setBusy(true);
    try {
      const sess = await hrService.scheduleTrainingSession(sessionForm);
      notify(`Session ${sess.sessionCode} scheduled with ${sess.maxSeats} seats.`, 'success');
      setShowScheduleSessionModal(false);
      await loadProgramsAndSessions();
    } catch (err) {
      notify(serverMessage(err, 'Could not schedule session.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenSessionEnrollments = async (s: TrainingSession) => {
    setSelectedSession(s);
    setBusy(true);
    try {
      const list = await hrService.trainingEnrollments({ sessionId: s.id });
      setSessionEnrollments(list);
    } catch (err) {
      notify(serverMessage(err, 'Could not load session enrollments.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleEnrollWorker = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSession || !enrollWorkerId) return;
    setBusy(true);
    try {
      await hrService.enrollWorker(selectedSession.id, enrollWorkerId);
      notify('Worker enrolled successfully.', 'success');
      setShowEnrollModal(false);
      setEnrollWorkerId('');
      await handleOpenSessionEnrollments(selectedSession);
      await loadProgramsAndSessions();
    } catch (err) {
      notify(serverMessage(err, 'Could not enroll worker.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCertifyEnrollment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!showCertifyModal) return;
    if (!certifyForm.status) { notify('Choose the result.', 'error'); return; }
    if ((certifyForm.status === 'PASSED' || certifyForm.status === 'FAILED') && (!certifyForm.preScore || !certifyForm.postScore)) {
      notify('Enter both the pre- and post-assessment scores.', 'error');
      return;
    }
    setBusy(true);
    try {
      const cert = await hrService.certifyTrainingEnrollment(showCertifyModal.id, certifyForm);
      notify(v2 ? `Grade saved (${hrSentence(ENROLLMENT_STATUS_META[cert.status]?.label || cert.status)}).` : `Enrollment certified (${cert.status}). Linked Phase 5 credentials updated.`, 'success');
      setShowCertifyModal(null);
      if (selectedSession) {
        await handleOpenSessionEnrollments(selectedSession);
      }
      await loadAnalytics();
    } catch (err) {
      notify(serverMessage(err, 'Could not certify enrollment.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const dialogs = (
    <>
      {/* ------------------------------------------------------------- MODAL: CREATE APPRAISAL CYCLE */}
      {showCreateCycleModal && (
        <HmsModal
          title={v2 ? 'New appraisal cycle' : 'Create Performance Appraisal Cycle'}
          description={v2 ? 'The cycle dates and the deadlines for self-review and manager review.' : 'Establish milestone dates and evaluation windows for hospital-wide performance reviews.'}
          onClose={() => setShowCreateCycleModal(false)}
          footer={
            <>
              <HmsButton variant="secondary" onClick={() => setShowCreateCycleModal(false)}>Cancel</HmsButton>
              <HmsButton variant="primary" submit form="create-cycle-form" disabled={busy}>
                {busy ? 'Creating...' : 'Create Cycle'}
              </HmsButton>
            </>
          }
        >
          <form id="create-cycle-form" onSubmit={handleCreateCycle} style={COL}>
            <div style={GRID2}>
              <HmsField label="Cycle Title" required>
                <input
                  style={INPUT}
                  value={cycleForm.title}
                  onChange={(e) => setCycleForm({ ...cycleForm, title: e.target.value })}
                  placeholder="e.g. Annual Appraisal 2026"
                  required
                />
              </HmsField>
              <HmsField label="Cycle Code">
                <input
                  style={INPUT}
                  value={cycleForm.code}
                  onChange={(e) => setCycleForm({ ...cycleForm, code: e.target.value })}
                  placeholder="Auto-generated if empty"
                />
              </HmsField>
            </div>

            <div style={GRID2}>
              <HmsField label="Start Date" required>
                <input
                  type="date"
                  style={INPUT}
                  value={cycleForm.startDate}
                  onChange={(e) => setCycleForm({ ...cycleForm, startDate: e.target.value })}
                  required
                />
              </HmsField>
              <HmsField label="End Date" required>
                <input
                  type="date"
                  style={INPUT}
                  value={cycleForm.endDate}
                  onChange={(e) => setCycleForm({ ...cycleForm, endDate: e.target.value })}
                  required
                />
              </HmsField>
            </div>

            <div style={GRID2}>
              <HmsField label="Staff Self-Appraisal Deadline" required>
                <input
                  type="date"
                  style={INPUT}
                  value={cycleForm.selfAppraisalDeadline}
                  onChange={(e) => setCycleForm({ ...cycleForm, selfAppraisalDeadline: e.target.value })}
                  required
                />
              </HmsField>
              <HmsField label="Manager Review Deadline" required>
                <input
                  type="date"
                  style={INPUT}
                  value={cycleForm.managerReviewDeadline}
                  onChange={(e) => setCycleForm({ ...cycleForm, managerReviewDeadline: e.target.value })}
                  required
                />
              </HmsField>
            </div>

            <HmsField label="Cycle Description & Instructions">
              <textarea
                style={TEXTAREA}
                rows={3}
                value={cycleForm.description}
                onChange={(e) => setCycleForm({ ...cycleForm, description: e.target.value })}
              />
            </HmsField>
          </form>
        </HmsModal>
      )}

      {/* ------------------------------------------------------------- MODAL: TRANSITION CYCLE STATUS */}
      {showCycleStatusModal && (
        <HmsModal
          title={v2 ? `Change the stage of ${showCycleStatusModal.title}` : `Transition Cycle Status: ${showCycleStatusModal.code}`}
          description={v2 ? 'Move the cycle to the stage it is in now.' : 'Progress the review cycle through the governance workflow stages.'}
          onClose={() => setShowCycleStatusModal(null)}
          footer={<HmsButton variant="secondary" onClick={() => setShowCycleStatusModal(null)}>Close</HmsButton>}
        >
          <div style={COL}>
            <p style={{ fontSize: '13px', color: '#475569', margin: 0 }}>
              {v2 ? 'Now: ' : 'Current Status: '}<strong>{v2 ? hrCycleStage(showCycleStatusModal.status) : showCycleStatusModal.status}</strong>
            </p>
            <div style={GRID2}>
              <HmsButton variant="secondary" onClick={() => handleUpdateCycleStatus('DRAFT')}>
                {v2 ? 'Back to draft' : 'Set Draft'}
              </HmsButton>
              <HmsButton variant="primary" onClick={() => handleUpdateCycleStatus('ACTIVE')}>
                {v2 ? 'Open self-review' : 'Activate (Open Self-Appraisal)'}
              </HmsButton>
              <HmsButton variant="secondary" onClick={() => handleUpdateCycleStatus('MANAGER_REVIEW')}>
                {v2 ? 'Open manager review' : 'Open Manager Review'}
              </HmsButton>
              <HmsButton variant="secondary" onClick={() => handleUpdateCycleStatus('NORMALIZATION')}>
                {v2 ? 'Committee review' : 'HR Committee Normalization'}
              </HmsButton>
              <HmsButton variant="secondary" onClick={() => handleUpdateCycleStatus('CLOSED')}>
                {v2 ? 'Close the cycle' : 'Close & Archive Cycle'}
              </HmsButton>
            </div>
          </div>
        </HmsModal>
      )}

      {/* ------------------------------------------------------------- MODAL: FINALIZE APPRAISAL */}
      {showFinalizeModal && (
        <HmsModal
          title={v2 ? `Sign off · ${showFinalizeModal.workerName}` : `Finalize Appraisal · ${showFinalizeModal.workerName}`}
          description={v2 ? 'The final rating, used for the annual increment and promotion.' : 'Committee signoff and final normalized rating for annual increment and promotion consideration.'}
          onClose={() => setShowFinalizeModal(null)}
          footer={
            <>
              <HmsButton variant="secondary" onClick={() => setShowFinalizeModal(null)}>Cancel</HmsButton>
              <HmsButton variant="primary" submit form="finalize-appraisal-form" disabled={busy}>
                {busy ? (v2 ? 'Saving…' : 'Finalizing...') : v2 ? 'Sign off' : 'Authorize Signoff'}
              </HmsButton>
            </>
          }
        >
          <form id="finalize-appraisal-form" onSubmit={handleFinalizeAppraisal} style={COL}>
            <div style={GRID3}>
              <div style={{ padding: '10px', backgroundColor: '#f8fafc', borderRadius: '6px' }}>
                <div style={{ fontSize: '11px', color: '#64748b' }}>Staff Self Rating</div>
                <div style={{ fontSize: '18px', fontWeight: 700, color: '#2563eb' }}>
                  {showFinalizeModal.selfRating ? `${showFinalizeModal.selfRating} / 5` : 'N/A'}
                </div>
              </div>
              <div style={{ padding: '10px', backgroundColor: '#f8fafc', borderRadius: '6px' }}>
                <div style={{ fontSize: '11px', color: '#64748b' }}>Manager Rating</div>
                <div style={{ fontSize: '18px', fontWeight: 700, color: '#7c3aed' }}>
                  {showFinalizeModal.managerRating ? `${showFinalizeModal.managerRating} / 5` : 'N/A'}
                </div>
              </div>
              <div style={{ padding: '10px', backgroundColor: '#eff6ff', borderRadius: '6px', border: '1px solid #bfdbfe' }}>
                <div style={{ fontSize: '11px', color: '#1d4ed8' }}>Proposed Final Rating</div>
                <input
                  type="number"
                  step="0.1"
                  min="1.0"
                  max="5.0"
                  style={{ ...INPUT, fontWeight: 700, fontSize: '16px', marginTop: '4px' }}
                  value={finalizeForm.finalRating}
                  onChange={(e) => setFinalizeForm({ ...finalizeForm, finalRating: e.target.value })}
                  required
                />
              </div>
            </div>

            <HmsField label={v2 ? "Committee's comments" : 'Committee Normalization Notes & Signoff Remarks'} required>
              <textarea
                style={TEXTAREA}
                rows={3}
                value={finalizeForm.committeeComments}
                onChange={(e) => setFinalizeForm({ ...finalizeForm, committeeComments: e.target.value })}
                required
              />
            </HmsField>
          </form>
        </HmsModal>
      )}

      {/* ------------------------------------------------------------- MODAL: VIEW APPRAISAL DETAIL */}
      {selectedAppraisal && (
        <HmsModal
          title={`Evaluation Record · ${selectedAppraisal.workerName} (${selectedAppraisal.workerCode})`}
          description={`Cycle: ${selectedAppraisal.cycleTitle} [${selectedAppraisal.cycleCode}]`}
          onClose={() => setSelectedAppraisal(null)}
          footer={<HmsButton variant="secondary" onClick={() => setSelectedAppraisal(null)}>Close</HmsButton>}
          width={720}
        >
          <div style={COL}>
            <div style={GRID3}>
              <div style={{ padding: '10px', backgroundColor: '#eff6ff', borderRadius: '6px' }}>
                <div style={{ fontSize: '11px', color: '#1d4ed8' }}>Self Rating</div>
                <div style={{ fontSize: '18px', fontWeight: 700, color: '#2563eb' }}>
                  {selectedAppraisal.selfRating ? `${selectedAppraisal.selfRating} / 5` : 'Not Submitted'}
                </div>
              </div>
              <div style={{ padding: '10px', backgroundColor: '#faf5ff', borderRadius: '6px' }}>
                <div style={{ fontSize: '11px', color: '#7c3aed' }}>Manager Review Rating</div>
                <div style={{ fontSize: '18px', fontWeight: 700, color: '#6d28d9' }}>
                  {selectedAppraisal.managerRating ? `${selectedAppraisal.managerRating} / 5` : 'Pending'}
                </div>
              </div>
              <div style={{ padding: '10px', backgroundColor: '#ecfdf5', borderRadius: '6px' }}>
                <div style={{ fontSize: '11px', color: '#047857' }}>Committee Final Rating</div>
                <div style={{ fontSize: '18px', fontWeight: 700, color: '#065f46' }}>
                  {selectedAppraisal.finalRating ? `${selectedAppraisal.finalRating} / 5` : 'Pending'}
                </div>
              </div>
            </div>

            {selectedAppraisal.selfComments && (
              <div style={{ padding: '12px', backgroundColor: '#f8fafc', borderRadius: '6px' }}>
                <div style={{ fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>Employee Self Reflections:</div>
                <div style={{ fontSize: '13px', color: '#1e293b' }}>{selectedAppraisal.selfComments}</div>
              </div>
            )}

            {selectedAppraisal.managerComments && (
              <div style={{ padding: '12px', backgroundColor: '#f8fafc', borderRadius: '6px' }}>
                <div style={{ fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>Manager / HOD Comments:</div>
                <div style={{ fontSize: '13px', color: '#1e293b' }}>{selectedAppraisal.managerComments}</div>
              </div>
            )}

            {selectedAppraisal.developmentPlan && (
              <div style={{ padding: '12px', backgroundColor: '#f0fdf4', borderRadius: '6px', border: '1px solid #bbf7d0' }}>
                <div style={{ fontSize: '12px', fontWeight: 600, color: '#15803d', marginBottom: '4px' }}>Professional Development Plan & Recommended CME:</div>
                <div style={{ fontSize: '13px', color: '#166534' }}>{selectedAppraisal.developmentPlan}</div>
              </div>
            )}
          </div>
        </HmsModal>
      )}

      {/* ------------------------------------------------------------- MODAL: CREATE TRAINING PROGRAM */}
      {showCreateProgramModal && (
        <HmsModal
          title={v2 ? 'New training programme' : 'Create Hospital Training Program'}
          description={v2 ? 'A course in the training catalogue: life support, NABH, infection control or CME.' : 'Define a new clinical life support, NABH accreditation, or CME course in the academy catalog.'}
          onClose={() => setShowCreateProgramModal(false)}
          footer={
            <>
              <HmsButton variant="secondary" onClick={() => setShowCreateProgramModal(false)}>Cancel</HmsButton>
              <HmsButton variant="primary" submit form="create-program-form" disabled={busy}>
                {busy ? 'Creating...' : 'Create Program'}
              </HmsButton>
            </>
          }
        >
          <form id="create-program-form" onSubmit={handleCreateProgram} style={COL}>
            <div style={GRID2}>
              <HmsField label="Program Title" required>
                <input
                  style={INPUT}
                  value={programForm.title}
                  onChange={(e) => setProgramForm({ ...programForm, title: e.target.value })}
                  placeholder="e.g. Advanced Cardiac Life Support (ACLS)"
                  required
                />
              </HmsField>
              <HmsField label="Program Code">
                <input
                  style={INPUT}
                  value={programForm.code}
                  onChange={(e) => setProgramForm({ ...programForm, code: e.target.value })}
                  placeholder="e.g. TRN-ACLS-01"
                />
              </HmsField>
            </div>

            <div style={GRID2}>
              <HmsField label="Category" required>
                <select
                  style={INPUT}
                  value={programForm.category}
                  onChange={(e) => setProgramForm({ ...programForm, category: e.target.value })}
                >
                  <option value="CLINICAL_CME">Clinical & CME Credits</option>
                  <option value="EMERGENCY_CODES">Emergency Codes & Life Support (BLS/ACLS)</option>
                  <option value="NABH_COMPLIANCE">NABH & Statutory Accreditation</option>
                  <option value="SAFETY_INFECTION">Infection Control & Bio-Medical Waste</option>
                  <option value="SOFT_SKILLS">Patient Communication & Soft Skills</option>
                  <option value="EQUIPMENT">Biomedical Equipment & Technical Operation</option>
                </select>
              </HmsField>

              <HmsField label="CME Credit Hours" required>
                <input
                  type="number"
                  step="0.5"
                  style={INPUT}
                  value={programForm.creditHours}
                  onChange={(e) => setProgramForm({ ...programForm, creditHours: e.target.value })}
                  required
                />
              </HmsField>
            </div>

            <div style={GRID2}>
              <HmsField label="Certification Validity (Months)" required>
                <input
                  type="number"
                  style={INPUT}
                  value={programForm.validityMonths}
                  onChange={(e) => setProgramForm({ ...programForm, validityMonths: Number(e.target.value) })}
                  required
                />
              </HmsField>
              <HmsField label="Passing Score (%)" required>
                <input
                  type="number"
                  style={INPUT}
                  value={programForm.passingScore}
                  onChange={(e) => setProgramForm({ ...programForm, passingScore: e.target.value })}
                  required
                />
              </HmsField>
            </div>

            <HmsField label="Description & Learning Objectives">
              <textarea
                style={TEXTAREA}
                rows={3}
                value={programForm.description}
                onChange={(e) => setProgramForm({ ...programForm, description: e.target.value })}
              />
            </HmsField>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <input
                type="checkbox"
                id="is-mandatory"
                checked={programForm.isMandatory}
                onChange={(e) => setProgramForm({ ...programForm, isMandatory: e.target.checked })}
              />
              <label htmlFor="is-mandatory" style={{ fontSize: '13px', color: '#1e293b' }}>
                Mandatory for clinical hospital staff (tracked for compliance audits)
              </label>
            </div>
          </form>
        </HmsModal>
      )}

      {/* ------------------------------------------------------------- MODAL: SCHEDULE SESSION */}
      {showScheduleSessionModal && (
        <HmsModal
          title="Schedule Training Session"
          description="Allocate auditorium or simulation lab seats, trainer, and schedule."
          onClose={() => setShowScheduleSessionModal(false)}
          footer={
            <>
              <HmsButton variant="secondary" onClick={() => setShowScheduleSessionModal(false)}>Cancel</HmsButton>
              <HmsButton variant="primary" submit form="schedule-session-form" disabled={busy}>
                {busy ? 'Scheduling...' : 'Schedule Session'}
              </HmsButton>
            </>
          }
        >
          <form id="schedule-session-form" onSubmit={handleScheduleSession} style={COL}>
            <HmsField label="Training Program" required>
              <select
                style={INPUT}
                value={sessionForm.programId}
                onChange={(e) => setSessionForm({ ...sessionForm, programId: e.target.value })}
                required
              >
                <option value="">Select a training program...</option>
                {programs.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title} [{p.code}] ({p.creditHours} CME hrs)
                  </option>
                ))}
              </select>
            </HmsField>

            <div style={GRID2}>
              <HmsField label="Trainer / Faculty Name" required>
                <input
                  style={INPUT}
                  value={sessionForm.trainerName}
                  onChange={(e) => setSessionForm({ ...sessionForm, trainerName: e.target.value })}
                  placeholder="e.g. Dr. A. Sharma"
                  required
                />
              </HmsField>
              <HmsField label="Venue" required>
                <input
                  style={INPUT}
                  value={sessionForm.venue}
                  onChange={(e) => setSessionForm({ ...sessionForm, venue: e.target.value })}
                  required
                />
              </HmsField>
            </div>

            <div style={GRID2}>
              <HmsField label="Start Date & Time" required>
                <input
                  type="datetime-local"
                  style={INPUT}
                  value={sessionForm.startDatetime}
                  onChange={(e) => setSessionForm({ ...sessionForm, startDatetime: e.target.value })}
                  required
                />
              </HmsField>
              <HmsField label="End Date & Time" required>
                <input
                  type="datetime-local"
                  style={INPUT}
                  value={sessionForm.endDatetime}
                  onChange={(e) => setSessionForm({ ...sessionForm, endDatetime: e.target.value })}
                  required
                />
              </HmsField>
            </div>

            <HmsField label="Seat Quota" required>
              <input
                type="number"
                style={INPUT}
                min={1}
                value={sessionForm.maxSeats || ''}
                onChange={(e) => setSessionForm({ ...sessionForm, maxSeats: Number(e.target.value) })}
                required
              />
            </HmsField>
          </form>
        </HmsModal>
      )}

      {/* ------------------------------------------------------------- MODAL: MANAGE ATTENDEES */}
      {selectedSession && !v2 && (
        <HmsModal
          title={`Session Attendees · ${selectedSession.sessionCode}`}
          description={`${selectedSession.programTitle} — Trainer: ${selectedSession.trainerName}`}
          onClose={() => setSelectedSession(null)}
          footer={
            <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%' }}>
              <HmsButton variant="primary" onClick={() => setShowEnrollModal(true)}>
                <Plus size={14} style={{ marginRight: '6px' }} /> Enroll Worker
              </HmsButton>
              <HmsButton variant="secondary" onClick={() => setSelectedSession(null)}>Close</HmsButton>
            </div>
          }
          width={800}
        >
          <div style={COL}>
            <div style={{ padding: '10px 14px', backgroundColor: '#eff6ff', borderRadius: '6px', fontSize: '13px', color: '#1e40af', border: '1px solid #bfdbfe' }}>
              Passing a certified session automatically issues a completion credential and auto-renews statutory compliance records in Phase 5.
            </div>

            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
              <thead>
                <tr style={{ backgroundColor: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569' }}>
                  <th style={{ padding: '8px 12px' }}>Worker</th>
                  <th style={{ padding: '8px 12px' }}>Department</th>
                  <th style={{ padding: '8px 12px' }}>Pre-Score</th>
                  <th style={{ padding: '8px 12px' }}>Post-Score</th>
                  <th style={{ padding: '8px 12px' }}>Status</th>
                  <th style={{ padding: '8px 12px', textAlign: 'right' }}>Grade / Certify</th>
                </tr>
              </thead>
              <tbody>
                {sessionEnrollments.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ padding: '24px', textAlign: 'center', color: '#64748b' }}>
                      No workers enrolled in this session yet.
                    </td>
                  </tr>
                ) : (
                  sessionEnrollments.map((enr) => {
                    const meta = ENROLLMENT_STATUS_META[enr.status] || { label: enr.status, color: '#64748b', bg: '#f1f5f9', border: '#cbd5e1' };
                    return (
                      <tr key={enr.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '8px 12px' }}>
                          <div style={{ fontWeight: 600 }}>{enr.workerName}</div>
                          <div style={{ fontSize: '11px', color: '#64748b' }}>{enr.workerCode}</div>
                        </td>
                        <td style={{ padding: '8px 12px', color: '#475569' }}>{enr.department || 'General'}</td>
                        <td style={{ padding: '8px 12px' }}>{enr.preScore !== null ? `${enr.preScore}%` : '—'}</td>
                        <td style={{ padding: '8px 12px', fontWeight: 600, color: enr.postScore !== null ? '#16a34a' : '#94a3b8' }}>
                          {enr.postScore !== null ? `${enr.postScore}%` : '—'}
                        </td>
                        <td style={{ padding: '8px 12px' }}>
                          <span style={{
                            fontSize: '11px', fontWeight: 600, padding: '2px 6px', borderRadius: '4px',
                            backgroundColor: meta.bg, color: meta.color, border: `1px solid ${meta.border}`
                          }}>
                            {meta.label}
                          </span>
                        </td>
                        <td style={{ padding: '8px 12px', textAlign: 'right' }}>
                          <HmsButton
                            variant="secondary"
                            onClick={() => {
                              setShowCertifyModal(enr);
                              setCertifyForm({
                                status: enr.status === 'ENROLLED' ? '' : enr.status,
                                preScore: enr.preScore ? String(enr.preScore) : '',
                                postScore: enr.postScore ? String(enr.postScore) : '',
                                remarks: enr.remarks || '',
                              });
                            }}
                          >
                            Grade & Certify
                          </HmsButton>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </HmsModal>
      )}

      {/* ------------------------------------------------------------- MODAL: ENROLL WORKER */}
      {showEnrollModal && (
        <HmsModal
          title="Enroll Staff in Training Session"
          description={`Session: ${selectedSession?.sessionCode} (${selectedSession?.availableSeats} seats remaining)`}
          onClose={() => setShowEnrollModal(false)}
          footer={
            <>
              <HmsButton variant="secondary" onClick={() => setShowEnrollModal(false)}>Cancel</HmsButton>
              <HmsButton variant="primary" submit form="enroll-worker-form" disabled={busy || !enrollWorkerId}>
                {busy ? 'Enrolling...' : 'Confirm Enrollment'}
              </HmsButton>
            </>
          }
        >
          <form id="enroll-worker-form" onSubmit={handleEnrollWorker} style={COL}>
            <HmsField label="Select Worker" required>
              <select
                style={INPUT}
                value={enrollWorkerId}
                onChange={(e) => setEnrollWorkerId(e.target.value)}
                required
              >
                <option value="">Choose an active hospital employee...</option>
                {workers.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.fullName} [{w.workerCode}] — {w.department?.name || 'General'} ({w.designation || w.role || 'Staff'})
                  </option>
                ))}
              </select>
            </HmsField>
          </form>
        </HmsModal>
      )}

      {/* ------------------------------------------------------------- MODAL: CERTIFY / GRADE ATTENDEE */}
      {showCertifyModal && (
        <HmsModal
          title={`Grade & Certify · ${showCertifyModal.workerName}`}
          description={`Session: ${showCertifyModal.sessionCode} — ${showCertifyModal.programTitle}`}
          onClose={() => setShowCertifyModal(null)}
          footer={
            <>
              <HmsButton variant="secondary" onClick={() => setShowCertifyModal(null)}>Cancel</HmsButton>
              <HmsButton variant="primary" submit form="certify-form" disabled={busy}>
                {busy ? (v2 ? 'Saving…' : 'Saving...') : v2 ? (certifyForm.status === 'PASSED' ? 'Save and issue the certificate' : 'Save the grade') : 'Issue Certificate & Renew Credential'}
              </HmsButton>
            </>
          }
        >
          <form id="certify-form" onSubmit={handleCertifyEnrollment} style={COL}>
            <div style={GRID3}>
              <HmsField label="Evaluation Status" required>
                <select
                  style={INPUT}
                  aria-label="Evaluation status"
                  value={certifyForm.status}
                  onChange={(e) => setCertifyForm({ ...certifyForm, status: e.target.value })}
                  required
                >
                  <option value="" disabled>Choose…</option>
                  <option value="PASSED">Passed & Certified</option>
                  <option value="ATTENDED">Attended (No Cert)</option>
                  <option value="FAILED">Failed / Retake Required</option>
                  <option value="ABSENT">Absent</option>
                </select>
              </HmsField>

              <HmsField label="Pre-Assessment Score (%)">
                <input
                  type="number"
                  step="0.5"
                  style={INPUT}
                  value={certifyForm.preScore}
                  onChange={(e) => setCertifyForm({ ...certifyForm, preScore: e.target.value })}
                />
              </HmsField>

              <HmsField label="Post-Assessment Score (%)">
                <input
                  type="number"
                  step="0.5"
                  style={INPUT}
                  value={certifyForm.postScore}
                  onChange={(e) => setCertifyForm({ ...certifyForm, postScore: e.target.value })}
                />
              </HmsField>
            </div>

            <HmsField label="Certification Remarks / Trainer Notes">
              <textarea
                style={TEXTAREA}
                rows={3}
                value={certifyForm.remarks}
                onChange={(e) => setCertifyForm({ ...certifyForm, remarks: e.target.value })}
              />
            </HmsField>
          </form>
        </HmsModal>
      )}
    </>
  );

  if (v2) {
    const tabs = hrGrowthTabs(caps);
    const has = (c: string) => !!caps?.includes(c);
    const canAppraise = has('hr.manage_appraisals');
    const canTrain = has('hr.manage_training');
    const q = search.trim().toLowerCase();
    const day = (d?: string | null) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
    const at = (d?: string | null) => (d ? new Date(d).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
    const rate = (n: number | null) => (n !== null && n !== undefined ? String(n) : '—');
    const TEXT: React.CSSProperties = { fontSize: '14px', lineHeight: 1.5, whiteSpace: 'pre-wrap' };
    const MUTED: React.CSSProperties = { fontSize: '13px', color: T['text-secondary'] };
    const cycle = cycles.find((c) => c.id === selectedCycleId);
    const onChip = (k: string) => { setGrowth(k as HrGrowthTab); setPicked(null); setPill('all'); setSearch(''); };
    const refresh = () => {
      if (tabs.includes('analytics')) void loadAnalytics();
      if (growth === 'appraisals') { void loadCycles(); void loadAppraisals(); }
      if (growth === 'sessions' || growth === 'programmes') void loadProgramsAndSessions();
      notify('Refreshed.', 'success');
    };

    let body: React.ReactNode = null;
    if (!growth) {
      body = <HmsEmpty>Appraisals and training are not open to your role.</HmsEmpty>;
    } else if (growth === 'analytics') {
      if (!analytics) body = <HmsEmpty>{busy ? 'Loading…' : 'Workforce analytics could not be loaded.'}</HmsEmpty>;
      else {
        const a = analytics;
        const eng = a.headcount.byEngagement;
        type Fig = { key: string; label: string; value: string; note: string; tag?: React.ReactNode };
        const figs: Fig[] = [
          { key: 'active', label: 'Active workforce', value: String(a.headcount.totalActive), note: `${eng.permanent ?? 0} permanent · ${eng.contract ?? 0} contract · ${eng.visiting ?? 0} visiting` },
          { key: 'retention', label: 'Retention', value: `${a.retention.retentionRate}%`, note: `${a.retention.annualExits} left in 12 months · attrition ${a.retention.attritionRate}%`,
            tag: a.retention.retentionRate >= 85 ? <HrTag tone="green">85% or more</HrTag> : <HrTag tone="amber">Below 85%</HrTag> },
          { key: 'absent', label: 'Absenteeism this month', value: `${a.attendance.absenteeismRate}%`, note: `${a.attendance.totalLopDays} loss-of-pay days`,
            tag: a.attendance.absenteeismRate <= 5 ? <HrTag tone="green">5% or less</HrTag> : <HrTag tone="red">Above 5%</HrTag> },
          { key: 'cme', label: 'CME hours delivered', value: `${a.trainingCompliance.cmeCreditsDelivered} h`, note: `${a.trainingCompliance.certifiedEnrollments} certified of ${a.trainingCompliance.totalEnrollments} enrolments` },
          { key: 'rating', label: 'Average appraisal rating', value: a.performance.averageRating !== null ? `${a.performance.averageRating} / 5` : '—',
            note: `${a.performance.completionRate}% complete · ${a.performance.finalizedCount} of ${a.performance.totalEvaluations} signed off` },
          { key: 'verified', label: 'Credentials verified', value: String(a.trainingCompliance.verifiedCredentials), note: 'Licences and certificates checked by HR' },
          { key: 'pending', label: 'Credentials waiting for verification', value: String(a.trainingCompliance.pendingVerifications), note: 'In the verification queue',
            tag: a.trainingCompliance.pendingVerifications ? <HrTag tone="amber">To verify</HrTag> : undefined },
          { key: 'expired', label: 'Credentials expired', value: String(a.trainingCompliance.expiredCredentials), note: 'Renew before the staff member works again',
            tag: a.trainingCompliance.expiredCredentials ? <HrTag tone="red">Expired</HrTag> : undefined },
        ];
        const figCols: HmsColumn<Fig>[] = [
          { key: 'label', header: 'Measure', render: (f) => <span style={{ fontWeight: 600 }}>{f.label}</span> },
          { key: 'value', header: 'Figure', align: 'right', mono: true, render: (f) => f.value },
          { key: 'note', header: 'Detail', render: (f) => <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>{f.tag}<span style={MUTED}>{f.note}</span></span> },
        ];
        const finals = Math.max(a.performance.finalizedCount, 1);
        const d = a.performance.ratingDistribution;
        type Band = { key: string; label: string; range: string; count: number };
        const bands: Band[] = [
          { key: 'o', label: 'Outstanding', range: '4.5 – 5.0', count: d.outstanding },
          { key: 'e', label: 'Exceeds expectations', range: '3.8 – 4.4', count: d.exceeds },
          { key: 'm', label: 'Meets expectations', range: '3.0 – 3.7', count: d.meets },
          { key: 'd', label: 'Developing', range: '2.0 – 2.9', count: d.developing },
          { key: 'n', label: 'Needs improvement', range: 'below 2.0', count: d.needs_improvement },
        ];
        const bandCols: HmsColumn<Band>[] = [
          { key: 'label', header: 'Rating band', render: (b) => <span style={{ fontWeight: 600 }}>{b.label}</span> },
          { key: 'range', header: 'Ratings', render: (b) => <span style={{ whiteSpace: 'nowrap' }}>{b.range}</span> },
          { key: 'count', header: 'Staff', align: 'right', mono: true, render: (b) => String(b.count) },
          { key: 'share', header: 'Share', align: 'right', mono: true, render: (b) => `${Math.round((b.count / finals) * 100)}%` },
        ];
        type Dept = WorkforceAnalytics['headcount']['departments'][number];
        const deptCols: HmsColumn<Dept>[] = [
          { key: 'name', header: 'Department', render: (x) => <span style={{ fontWeight: 600 }}>{x.name}</span> },
          { key: 'code', header: 'Code', mono: true, render: (x) => x.code },
          { key: 'n', header: 'Staff', align: 'right', mono: true, render: (x) => String(x.headcount) },
          { key: 'share', header: 'Share', align: 'right', mono: true, render: (x) => `${Math.round((x.headcount / Math.max(a.headcount.totalActive, 1)) * 100)}%` },
        ];
        type Reason = { reason: string; count: number };
        const reasonCols: HmsColumn<Reason>[] = [
          { key: 'reason', header: 'Reason for leaving', render: (x) => x.reason },
          { key: 'count', header: 'Staff', align: 'right', mono: true, render: (x) => String(x.count) },
        ];
        body = (
          <div style={COL}>
            <HmsTable<Fig> caption="Workforce figures" showCaption columns={figCols} rows={figs} rowKey={(f) => f.key} empty="No figures." />
            <div style={GRID2}>
              <HmsTable<Band> caption={`Appraisal ratings (${a.performance.finalizedCount} signed off)`} showCaption columns={bandCols} rows={bands} rowKey={(b) => b.key} empty="No ratings." />
              <HmsTable<Dept> caption={`Staff by department (${a.headcount.departments.length})`} showCaption columns={deptCols} rows={a.headcount.departments} rowKey={(x) => x.code}
                empty="No departments with active staff." />
            </div>
            <HmsTable<Reason> caption="Why staff left (last 12 months)" showCaption columns={reasonCols} rows={a.retention.exitReasons} rowKey={(x) => x.reason}
              empty="No one left in the last 12 months." />
          </div>
        );
      }
    } else if (growth === 'appraisals') {
      const countOf = (st: string) => appraisals.filter((x) => x.status === st).length;
      const shown = appraisals
        .filter((x) => pill === 'all' || x.status === pill)
        .filter((x) => !q || `${x.workerName} ${x.workerCode} ${x.department || ''} ${x.managerName || ''}`.toLowerCase().includes(q));
      const stageTag = (x: WorkerAppraisal) => { const st = hrAppraisalStage(x.status); return <HrTag tone={st.tone}>{st.label}</HrTag>; };
      const list: HmsListRow[] = shown.map((x) => ({
        key: x.id, title: x.workerName, sub: x.workerCode,
        metaLeft: `${x.department || 'General'} · ${x.managerName ? `reviewer ${x.managerName}` : 'no reviewer yet'}`,
        metaRight: `Self ${rate(x.selfRating)} · manager ${rate(x.managerRating)} · final ${rate(x.finalRating)}`,
        badge: stageTag(x),
      }));
      const activeKey = resolveActiveKey(list, picked);
      const x = appraisals.find((a) => a.id === activeKey);
      body = (
        <HmsMasterDetail listId="hr-appraisals" title={cycle ? cycle.title : 'Appraisals'} total={appraisals.length} rows={list}
          description="Each staff member's appraisal in this cycle: self-review, manager review, then the committee signs it off."
          search={search} onSearch={setSearch} searchPlaceholder="Search staff, code, department or reviewer"
          pills={[
            { key: 'all', label: 'All', count: appraisals.length },
            ...HR_APPRAISAL_STATUSES.filter((st) => countOf(st) > 0 || st === pill).map((st) => {
              const n = countOf(st);
              return { key: st, label: hrAppraisalStage(st).label, count: n, tone: n && st === 'REVIEWED' ? 'amber' as const : undefined };
            }),
          ]}
          activePill={pill} onPill={(k) => { setPill(k); setPicked(null); }} selectedKey={activeKey} onSelect={setPicked}
          headerAction={canAppraise ? <div style={{ display: 'flex', gap: '8px' }}>
            {cycle && <HmsButton variant="ghost" onClick={() => setShowCycleStatusModal(cycle)}>Change stage</HmsButton>}
            {cycle && <HmsButton variant="ghost" icon={Users} onClick={() => void handleInitializeAppraisals(cycle.id)} disabled={busy}>Start reviews</HmsButton>}
            <HmsButton icon={Plus} onClick={() => setShowCreateCycleModal(true)}>New cycle</HmsButton>
          </div> : undefined}
          leftExtra={<div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ display: 'flex' }}>
              <select aria-label="Appraisal cycle" value={selectedCycleId} onChange={(e) => { setSelectedCycleId(e.target.value); setPicked(null); setPill('all'); }}
                style={{ ...INPUT, width: 'auto', minWidth: '260px' }} disabled={cycles.length === 0}>
                {cycles.length === 0 && <option value="">No appraisal cycles yet</option>}
                {cycles.map((c) => <option key={c.id} value={c.id}>{c.title} · {hrCycleStage(c.status)}</option>)}
              </select>
            </div>
            {cycle && <div style={MUTED}>
              {hrCycleStage(cycle.status)} · self-review by {day(cycle.selfAppraisalDeadline)} · manager review by {day(cycle.managerReviewDeadline)} · {cycle.finalizedAppraisals} of {cycle.totalAppraisals} signed off
            </div>}
          </div>}
          layout="table" tableHeaders={{ title: 'Staff member', metaLeft: 'Department · reviewer', metaRight: 'Ratings out of 5', badge: 'Stage' }}
          primaryLabel="open" detailLabel="Appraisal"
          emptyText={busy && !appraisals.length ? 'Loading…' : !cycle ? 'No appraisal cycle yet.' : q || pill !== 'all' ? 'No appraisals match this search or filter.'
            : canAppraise ? 'No appraisals in this cycle yet. Start reviews to add one for each active worker.' : 'No appraisals in this cycle yet.'}
          renderDetail={() => {
            if (!x) return <HmsEmpty>{list.length ? 'Select an appraisal.' : 'Nothing to show.'}</HmsEmpty>;
            return (
              <>
                <HmsDetailHeader icon={Award} title={x.workerName} badge={stageTag(x)} subtitle={[x.workerCode, x.department || 'General', x.cycleTitle].join(' · ')} />
                <HmsDetailBody>
                  <HmsSection title="Ratings (out of 5)">
                    <HmsRow label="Self" hint={x.submittedSelfAt ? `Sent ${day(x.submittedSelfAt)}` : 'Not sent yet'} value={rate(x.selfRating)} />
                    <HmsRow label="Manager" hint={x.managerName ? `${x.managerName}${x.reviewedByManagerAt ? ` · ${day(x.reviewedByManagerAt)}` : ''}` : 'No reviewer yet'} value={rate(x.managerRating)} />
                    <HmsRow label="Final" hint={x.finalizedBy ? `Signed off by ${x.finalizedBy} · ${day(x.finalizedAt)}` : 'Not signed off'} value={rate(x.finalRating)} last />
                  </HmsSection>
                  {x.selfComments && <HmsSection title="Self-review"><div style={TEXT}>{x.selfComments}</div></HmsSection>}
                  {x.managerComments && <HmsSection title="Manager's comments"><div style={TEXT}>{x.managerComments}</div></HmsSection>}
                  {x.committeeComments && <HmsSection title="Committee's comments"><div style={TEXT}>{x.committeeComments}</div></HmsSection>}
                  {x.developmentPlan && <HmsSection title="Development plan and recommended CME"><div style={TEXT}>{x.developmentPlan}</div></HmsSection>}
                  {x.competencies.length > 0 && (
                    <HmsSection title="Competencies">
                      {x.competencies.map((c, i) => <HmsRow key={`${i}-${c.name}`} last={i === x.competencies.length - 1} label={c.name} hint={c.comments || c.description || undefined}
                        value={`Self ${c.selfRating ?? '—'} · manager ${c.mgrRating ?? '—'}`} />)}
                    </HmsSection>
                  )}
                  {x.goalsReview.length > 0 && (
                    <HmsSection title="Goals">
                      {x.goalsReview.map((g, i) => <HmsRow key={`${i}-${g.goal}`} last={i === x.goalsReview.length - 1} label={g.goal} hint={g.evaluation || undefined} value={g.status ? hrSentence(g.status) : '—'} />)}
                    </HmsSection>
                  )}
                </HmsDetailBody>
                {canAppraise && x.status !== 'FINALIZED' && (
                  <HmsDetailFooter>
                    <HmsButton variant="primary" icon={CheckCircle2} onClick={() => {
                      setShowFinalizeModal(x);
                      setFinalizeForm({
                        finalRating: x.managerRating || x.selfRating ? String(x.managerRating || x.selfRating) : '',
                        committeeComments: x.committeeComments || '',
                      });
                    }}>Sign off</HmsButton>
                  </HmsDetailFooter>
                )}
              </>
            );
          }}
        />
      );
    } else if (growth === 'sessions') {
      const countOf = (st: string) => sessions.filter((x) => x.status === st).length;
      const sessTag = (x: TrainingSession) => { const m = TRAINING_SESSION_STATUS_META[x.status]; return <HrTag tone={m?.tone || 'gray'}>{hrSentence(m?.label || x.status)}</HrTag>; };
      const list: HmsListRow[] = shownSessions.map((x) => ({
        key: x.id, title: x.programTitle, sub: x.sessionCode,
        metaLeft: `${x.trainerName} · ${x.venue}`,
        metaRight: `${at(x.startDatetime)} · ${x.enrolledCount} of ${x.maxSeats} seats`,
        badge: sessTag(x),
      }));
      const x = sessions.find((y) => y.id === v2SessionId);
      const prog = x ? programs.find((p) => p.id === x.programId) : undefined;
      const loaded = !!x && enrolLoadedFor === x.id && selectedSession?.id === x.id;
      body = (
        <HmsMasterDetail listId="hr-training-sessions" title="Training sessions" total={sessions.length} rows={list}
          description="Scheduled classes and skills-lab sessions, with who attended and their grades."
          search={search} onSearch={setSearch} searchPlaceholder="Search programme, session, trainer or venue"
          pills={[
            { key: 'all', label: 'All', count: sessions.length },
            ...(['SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] as const).filter((st) => countOf(st) > 0 || st === pill)
              .map((st) => ({ key: st, label: hrSentence(TRAINING_SESSION_STATUS_META[st].label), count: countOf(st) })),
          ]}
          activePill={pill} onPill={(k) => { setPill(k); setPicked(null); }} selectedKey={v2SessionId} onSelect={setPicked}
          headerAction={canTrain ? <HmsButton icon={Calendar} onClick={() => setShowScheduleSessionModal(true)} disabled={programs.length === 0}
            title={programs.length === 0 ? 'Add a training programme first.' : undefined}>Schedule a session</HmsButton> : undefined}
          layout="table" tableHeaders={{ title: 'Programme', metaLeft: 'Trainer · venue', metaRight: 'When · seats', badge: 'Status' }}
          primaryLabel="open" detailLabel="Session"
          emptyText={busy && !sessions.length ? 'Loading…' : q || pill !== 'all' ? 'No sessions match this search or filter.' : 'No training sessions scheduled.'}
          renderDetail={() => {
            if (!x) return <HmsEmpty>{list.length ? 'Select a session.' : 'Nothing to show.'}</HmsEmpty>;
            return (
              <>
                <HmsDetailHeader icon={GraduationCap} title={x.programTitle} badge={sessTag(x)}
                  subtitle={[x.sessionCode, hrSentence(TRAINING_CATEGORY_LABELS[x.programCategory] || x.programCategory)].join(' · ')} />
                <HmsDetailBody>
                  {prog?.linkedCredentialTypeName && <HmsNotice tone="blue">Passing renews the staff member's {prog.linkedCredentialTypeName} and issues a certificate.</HmsNotice>}
                  <HmsSection title="Session">
                    <HmsRow label="Trainer" value={x.trainerName} />
                    <HmsRow label="Starts" value={at(x.startDatetime)} />
                    <HmsRow label="Ends" value={at(x.endDatetime)} />
                    <HmsRow label="Venue" value={x.venue} />
                    <HmsRow label="Seats" hint={`${x.availableSeats} left`} value={`${x.enrolledCount} of ${x.maxSeats}`} last={!x.notes} />
                    {x.notes && <HmsRow label="Notes" hint={x.notes} value="" last />}
                  </HmsSection>
                  <HmsSection title={loaded ? `Attendees (${sessionEnrollments.length})` : 'Attendees'}>
                    {!loaded ? <HmsEmpty>Loading…</HmsEmpty> : sessionEnrollments.length === 0 ? <HmsEmpty>No one enrolled yet.</HmsEmpty> : sessionEnrollments.map((enr, i) => {
                      const m = ENROLLMENT_STATUS_META[enr.status];
                      return (
                        <HmsRow key={enr.id} last={i === sessionEnrollments.length - 1} label={enr.workerName}
                          hint={`${enr.workerCode} · ${enr.department || 'General'} · before ${enr.preScore !== null ? `${enr.preScore}%` : '—'} · after ${enr.postScore !== null ? `${enr.postScore}%` : '—'}${enr.certificateNumber ? ` · certificate ${enr.certificateNumber}` : ''}`}
                          value={<span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                            <HrTag tone={m?.tone || 'gray'}>{hrSentence(m?.label || enr.status)}</HrTag>
                            {canTrain && (
                              <HmsButton size="sm" variant="ghost" onClick={() => {
                                setShowCertifyModal(enr);
                                setCertifyForm({
                                  status: enr.status === 'ENROLLED' ? '' : enr.status,
                                  preScore: enr.preScore ? String(enr.preScore) : '',
                                  postScore: enr.postScore ? String(enr.postScore) : '',
                                  remarks: enr.remarks || '',
                                });
                              }}>Grade</HmsButton>
                            )}
                          </span>} />
                      );
                    })}
                  </HmsSection>
                </HmsDetailBody>
                {x.status === 'SCHEDULED' && (canTrain || !!myDepartments?.length) && (
                  <HmsDetailFooter>
                    <HmsButton variant="primary" icon={Plus} disabled={!loaded || x.availableSeats <= 0} title={x.availableSeats <= 0 ? 'Every seat is taken.' : undefined}
                      onClick={() => setShowEnrollModal(true)}>Enrol staff</HmsButton>
                  </HmsDetailFooter>
                )}
              </>
            );
          }}
        />
      );
    } else {
      const progCols: HmsColumn<TrainingProgram>[] = [
        { key: 'title', header: 'Programme', render: (p) => <div><div style={{ fontWeight: 600 }}>{p.title}</div><div style={{ ...MUTED, fontSize: '12px' }}>{p.code}</div></div> },
        { key: 'cat', header: 'Category', render: (p) => hrSentence(TRAINING_CATEGORY_LABELS[p.category] || p.category) },
        { key: 'hours', header: 'CME hours', align: 'right', mono: true, render: (p) => String(p.creditHours) },
        { key: 'valid', header: 'Valid for', render: (p) => <span style={{ whiteSpace: 'nowrap' }}>{p.validityMonths} months</span> },
        { key: 'pass', header: 'Pass mark', align: 'right', mono: true, render: (p) => `${p.passingScore}%` },
        { key: 'sessions', header: 'Sessions', align: 'right', mono: true, render: (p) => String(p.totalSessions) },
        { key: 'mand', header: 'Mandatory', render: (p) => (p.isMandatory ? <HrTag tone="red">Mandatory</HrTag> : <span style={MUTED}>No</span>) },
        { key: 'renews', header: 'Renews credential', render: (p) => p.linkedCredentialTypeName || <span style={MUTED}>—</span> },
      ];
      body = <HmsTable<TrainingProgram> caption={`Training programmes (${programs.length})`} showCaption columns={progCols} rows={programs} rowKey={(p) => p.id}
        loading={busy && !programs.length} empty="No training programmes yet." />;
    }

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', minWidth: 0 }}>
        {error && <HmsNotice tone="red">{error}</HmsNotice>}
        {tabs.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
            <HmsCountChips label="Appraisals and training lists" value={growth || ''} onChange={onChip} items={[
              ...(tabs.includes('analytics') ? [{ key: 'analytics', label: 'Workforce analytics' }] : []),
              ...(tabs.includes('appraisals') ? [{ key: 'appraisals', label: 'Appraisals', count: cycle ? cycle.totalAppraisals : cycles.length || busy ? null : 0 }] : []),
              ...(tabs.includes('sessions') ? [{ key: 'sessions', label: 'Training sessions', count: sessions.length }, { key: 'programmes', label: 'Programmes', count: programs.length }] : []),
            ]} />
            <div style={{ display: 'flex', gap: '8px' }}>
              <HmsButton variant="ghost" icon={RefreshCw} onClick={refresh} disabled={busy}>Refresh</HmsButton>
              {growth === 'programmes' && canTrain && <HmsButton icon={Plus} onClick={() => setShowCreateProgramModal(true)}>New programme</HmsButton>}
            </div>
          </div>
        )}
        {body}
        {dialogs}
      </div>
    );
  }
  return (
    <div style={COL}>
      {/* View Header with Sub-Navigation Tabs */}
      <div style={{ ...PANEL, padding: '16px 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            onClick={() => setActiveTab('analytics')}
            style={{
              padding: '8px 16px', borderRadius: '6px', border: 'none', cursor: 'pointer',
              fontWeight: 600, fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px',
              backgroundColor: activeTab === 'analytics' ? '#2563eb' : 'transparent',
              color: activeTab === 'analytics' ? '#ffffff' : '#475569',
            }}
          >
            <BarChart3 size={16} /> Workforce Analytics
          </button>
          <button
            onClick={() => setActiveTab('appraisals')}
            style={{
              padding: '8px 16px', borderRadius: '6px', border: 'none', cursor: 'pointer',
              fontWeight: 600, fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px',
              backgroundColor: activeTab === 'appraisals' ? '#2563eb' : 'transparent',
              color: activeTab === 'appraisals' ? '#ffffff' : '#475569',
            }}
          >
            <Sparkles size={16} /> Appraisal Cycles & Reviews
          </button>
          <button
            onClick={() => setActiveTab('trainings')}
            style={{
              padding: '8px 16px', borderRadius: '6px', border: 'none', cursor: 'pointer',
              fontWeight: 600, fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px',
              backgroundColor: activeTab === 'trainings' ? '#2563eb' : 'transparent',
              color: activeTab === 'trainings' ? '#ffffff' : '#475569',
            }}
          >
            <GraduationCap size={16} /> CME & Hospital Training
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <HmsButton
            variant="secondary"
            onClick={() => {
              loadAnalytics();
              if (activeTab === 'appraisals') loadAppraisals();
              if (activeTab === 'trainings') loadProgramsAndSessions();
              notify('Refreshed data.', 'success');
            }}
            disabled={busy}
          >
            <RefreshCw size={14} style={{ marginRight: '6px' }} /> Refresh
          </HmsButton>
        </div>
      </div>

      {error && <HmsNotice tone="red">{error}</HmsNotice>}

      {/* ------------------------------------------------------------- TAB 1: WORKFORCE ANALYTICS */}
      {activeTab === 'analytics' && analytics && (
        <div style={COL}>
          {/* Executive Stat Strip */}
          <HmsStatStrip
            items={[
              {
                label: 'Active Workforce',
                value: analytics.headcount.totalActive,
                note: `${analytics.headcount.byEngagement.permanent} Perm · ${analytics.headcount.byEngagement.contract} Contract · ${analytics.headcount.byEngagement.visiting} Visiting`,
                tone: 'default',
              },
              {
                label: 'Retention Rate',
                value: `${analytics.retention.retentionRate}%`,
                note: `${analytics.retention.annualExits} exits (Attrition: ${analytics.retention.attritionRate}%)`,
                tone: analytics.retention.retentionRate >= 85 ? 'green' : 'amber',
              },
              {
                label: 'Monthly Absenteeism',
                value: `${analytics.attendance.absenteeismRate}%`,
                note: `${analytics.attendance.totalLopDays} LOP days across workforce`,
                tone: analytics.attendance.absenteeismRate <= 5 ? 'green' : 'red',
              },
              {
                label: 'CME Training Credits',
                value: `${analytics.trainingCompliance.cmeCreditsDelivered} hrs`,
                note: `${analytics.trainingCompliance.certifiedEnrollments} certified hospital enrollments`,
                tone: 'green',
              },
            ]}
          />

          <div style={GRID2}>
            {/* Performance Bell Curve Distribution */}
            <div style={{ ...PANEL, padding: '20px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 600, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Sparkles size={18} color="#7c3aed" /> Performance Rating Distribution
                </h3>
                <HmsBadge tone="blue">
                  Avg Rating: {analytics.performance.averageRating !== null ? `${analytics.performance.averageRating} / 5.0` : 'Pending Cycle'}
                </HmsBadge>
              </div>

              <div style={COL}>
                {[
                  { label: 'Outstanding (4.5 - 5.0)', count: analytics.performance.ratingDistribution.outstanding, color: '#16a34a' },
                  { label: 'Exceeds Expectations (3.8 - 4.4)', count: analytics.performance.ratingDistribution.exceeds, color: '#2563eb' },
                  { label: 'Meets Expectations (3.0 - 3.7)', count: analytics.performance.ratingDistribution.meets, color: '#0284c7' },
                  { label: 'Developing (2.0 - 2.9)', count: analytics.performance.ratingDistribution.developing, color: '#d97706' },
                  { label: 'Needs Improvement (< 2.0)', count: analytics.performance.ratingDistribution.needs_improvement, color: '#dc2626' },
                ].map((band) => {
                  const total = Math.max(analytics.performance.finalizedCount, 1);
                  const pct = Math.round((band.count / total) * 100);
                  return (
                    <div key={band.label} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', color: '#334155' }}>
                        <span>{band.label}</span>
                        <span style={{ fontWeight: 600 }}>{band.count} staff ({pct}%)</span>
                      </div>
                      <div style={{ width: '100%', height: '8px', backgroundColor: '#e2e8f0', borderRadius: '4px', overflow: 'hidden' }}>
                        <div style={{ width: `${pct}%`, height: '100%', backgroundColor: band.color, borderRadius: '4px' }} />
                      </div>
                    </div>
                  );
                })}
              </div>

              <div style={{ marginTop: '16px', fontSize: '12px', color: '#64748b', display: 'flex', justifyContent: 'space-between' }}>
                <span>Cycle Completion Rate: <strong>{analytics.performance.completionRate}%</strong></span>
                <span>Total Evaluations: <strong>{analytics.performance.totalEvaluations}</strong></span>
              </div>
            </div>

            {/* Departmental Workforce Distribution */}
            <div style={{ ...PANEL, padding: '20px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 600, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Users size={18} color="#0284c7" /> Departmental Headcount Allocation
                </h3>
                <span style={{ fontSize: '12px', color: '#64748b' }}>Top Departments</span>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {analytics.headcount.departments.map((dept) => {
                  const pct = Math.round((dept.headcount / Math.max(analytics.headcount.totalActive, 1)) * 100);
                  return (
                    <div key={dept.code} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 12px', backgroundColor: '#f8fafc', borderRadius: '6px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ fontWeight: 600, fontSize: '13px', color: '#1e293b' }}>{dept.name}</span>
                        <span style={{ fontSize: '11px', color: '#64748b', backgroundColor: '#e2e8f0', padding: '2px 6px', borderRadius: '4px' }}>{dept.code}</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        <span style={{ fontSize: '13px', fontWeight: 700, color: '#0f172a' }}>{dept.headcount}</span>
                        <span style={{ fontSize: '12px', color: '#64748b', width: '45px', textAlign: 'right' }}>{pct}%</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Statutory Credential & Attrition Deep-Dive */}
          <div style={GRID2}>
            <div style={{ ...PANEL, padding: '20px' }}>
              <h3 style={{ margin: '0 0 14px 0', fontSize: '15px', fontWeight: 600, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <ShieldCheck size={18} color="#059669" /> Statutory Accreditation & Licences (Phase 5 Link)
              </h3>
              <div style={GRID3}>
                <div style={{ padding: '12px', backgroundColor: '#ecfdf5', borderRadius: '8px', border: '1px solid #a7f3d0' }}>
                  <div style={{ fontSize: '12px', color: '#047857', fontWeight: 500 }}>Verified Credentials</div>
                  <div style={{ fontSize: '20px', fontWeight: 700, color: '#065f46', marginTop: '4px' }}>
                    {analytics.trainingCompliance.verifiedCredentials}
                  </div>
                </div>
                <div style={{ padding: '12px', backgroundColor: '#fffbeb', borderRadius: '8px', border: '1px solid #fde68a' }}>
                  <div style={{ fontSize: '12px', color: '#b45309', fontWeight: 500 }}>Pending Verification</div>
                  <div style={{ fontSize: '20px', fontWeight: 700, color: '#92400e', marginTop: '4px' }}>
                    {analytics.trainingCompliance.pendingVerifications}
                  </div>
                </div>
                <div style={{ padding: '12px', backgroundColor: '#fef2f2', borderRadius: '8px', border: '1px solid #fecaca' }}>
                  <div style={{ fontSize: '12px', color: '#b91c1c', fontWeight: 500 }}>Expired Licences</div>
                  <div style={{ fontSize: '20px', fontWeight: 700, color: '#991b1b', marginTop: '4px' }}>
                    {analytics.trainingCompliance.expiredCredentials}
                  </div>
                </div>
              </div>
            </div>

            <div style={{ ...PANEL, padding: '20px' }}>
              <h3 style={{ margin: '0 0 14px 0', fontSize: '15px', fontWeight: 600, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <TrendingUp size={18} color="#d97706" /> Annual Exit & Resignation Analysis
              </h3>
              {analytics.retention.exitReasons.length === 0 ? (
                <div style={{ color: '#64748b', fontSize: '13px', fontStyle: 'italic', padding: '12px 0' }}>
                  No worker resignations recorded in the current rolling 12-month window.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {analytics.retention.exitReasons.map((r) => (
                    <div key={r.reason} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', padding: '6px 0', borderBottom: '1px solid #f1f5f9' }}>
                      <span style={{ color: '#334155' }}>{r.reason}</span>
                      <span style={{ fontWeight: 600, color: '#0f172a' }}>{r.count} workers</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- TAB 2: APPRAISAL CYCLES & REVIEWS */}
      {activeTab === 'appraisals' && (
        <div style={COL}>
          {/* Cycle Toolbar */}
          <div style={{ ...PANEL, padding: '16px 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <label style={{ fontSize: '13px', fontWeight: 600, color: '#334155' }}>Active Cycle:</label>
              <select
                style={{ ...INPUT, width: '260px' }}
                value={selectedCycleId}
                onChange={(e) => setSelectedCycleId(e.target.value)}
              >
                {cycles.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title} [{c.code}] — {c.status}
                  </option>
                ))}
              </select>

              {cycles.find((c) => c.id === selectedCycleId) && (
                <HmsButton
                  variant="secondary"
                  onClick={() => setShowCycleStatusModal(cycles.find((c) => c.id === selectedCycleId) || null)}
                >
                  Change Status
                </HmsButton>
              )}
            </div>

            <div style={{ display: 'flex', gap: '10px' }}>
              {selectedCycleId && (
                <HmsButton
                  variant="secondary"
                  onClick={() => handleInitializeAppraisals(selectedCycleId)}
                  disabled={busy}
                >
                  <Users size={14} style={{ marginRight: '6px' }} /> Initialize Staff Appraisals
                </HmsButton>
              )}
              <HmsButton variant="primary" onClick={() => setShowCreateCycleModal(true)}>
                <Plus size={14} style={{ marginRight: '6px' }} /> New Appraisal Cycle
              </HmsButton>
            </div>
          </div>

          {/* Filter Bar */}
          <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
            <span style={{ fontSize: '13px', color: '#64748b' }}>Filter by Status:</span>
            <select
              style={{ ...INPUT, width: '200px' }}
              value={appraisalStatusFilter}
              onChange={(e) => setAppraisalStatusFilter(e.target.value)}
            >
              <option value="">All Review Stages</option>
              <option value="PENDING_SELF">Pending Self-Appraisal</option>
              <option value="SUBMITTED_SELF">Submitted by Staff</option>
              <option value="REVIEWED">Reviewed by Manager</option>
              <option value="FINALIZED">Finalized & Signed Off</option>
            </select>
          </div>

          {/* Appraisals Table */}
          <div style={{ ...PANEL, overflow: 'hidden' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
              <thead>
                <tr style={{ backgroundColor: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569' }}>
                  <th style={{ padding: '12px 16px' }}>Worker & Department</th>
                  <th style={{ padding: '12px 16px' }}>Reviewer / Manager</th>
                  <th style={{ padding: '12px 16px' }}>Self Rating</th>
                  <th style={{ padding: '12px 16px' }}>Manager Rating</th>
                  <th style={{ padding: '12px 16px' }}>Final Rating</th>
                  <th style={{ padding: '12px 16px' }}>Status</th>
                  <th style={{ padding: '12px 16px', textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {appraisals.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ padding: '36px', textAlign: 'center', color: '#64748b' }}>
                      <HmsEmpty>No Appraisals Initialized. Click &apos;Initialize Staff Appraisals&apos; above to populate evaluation records for this cycle.</HmsEmpty>
                    </td>
                  </tr>
                ) : (
                  appraisals.map((a) => {
                    const meta = APPRAISAL_STATUS_META[a.status] || { label: a.status, color: '#64748b', bg: '#f1f5f9', border: '#cbd5e1' };
                    return (
                      <tr key={a.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '12px 16px' }}>
                          <div style={{ fontWeight: 600, color: '#0f172a' }}>{a.workerName}</div>
                          <div style={{ fontSize: '12px', color: '#64748b' }}>{a.workerCode} · {a.department || 'General'}</div>
                        </td>
                        <td style={{ padding: '12px 16px', color: '#334155' }}>
                          {a.managerName || <span style={{ color: '#94a3b8', fontStyle: 'italic' }}>Pending HOD assignment</span>}
                        </td>
                        <td style={{ padding: '12px 16px', fontWeight: 600, color: a.selfRating ? '#2563eb' : '#94a3b8' }}>
                          {a.selfRating !== null ? `${a.selfRating} / 5` : '—'}
                        </td>
                        <td style={{ padding: '12px 16px', fontWeight: 600, color: a.managerRating ? '#7c3aed' : '#94a3b8' }}>
                          {a.managerRating !== null ? `${a.managerRating} / 5` : '—'}
                        </td>
                        <td style={{ padding: '12px 16px', fontWeight: 700, color: a.finalRating ? '#16a34a' : '#94a3b8' }}>
                          {a.finalRating !== null ? `${a.finalRating} / 5` : '—'}
                        </td>
                        <td style={{ padding: '12px 16px' }}>
                          <span style={{
                            fontSize: '11px', fontWeight: 600, padding: '3px 8px', borderRadius: '4px',
                            backgroundColor: meta.bg, color: meta.color, border: `1px solid ${meta.border}`
                          }}>
                            {meta.label}
                          </span>
                        </td>
                        <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                            <HmsButton variant="secondary" onClick={() => setSelectedAppraisal(a)}>
                              <Eye size={13} style={{ marginRight: '4px' }} /> View
                            </HmsButton>
                            {a.status !== 'FINALIZED' && (
                              <HmsButton
                                variant="primary"
                                onClick={() => {
                                  setShowFinalizeModal(a);
                                  setFinalizeForm({
                                    finalRating: a.managerRating || a.selfRating ? String(a.managerRating || a.selfRating) : '',
                                    committeeComments: a.committeeComments || '',
                                  });
                                }}
                              >
                                Sign Off
                              </HmsButton>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- TAB 3: TRAINING CATALOG & CME */}
      {activeTab === 'trainings' && (
        <div style={COL}>
          {/* Programs Catalog Strip */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 600, color: '#0f172a' }}>
                Hospital Training Programs & CME Catalog
              </h3>
              <p style={{ margin: '4px 0 0 0', fontSize: '13px', color: '#64748b' }}>
                Statutory accreditation, infection control, resuscitation codes, and role-mandated certifications.
              </p>
            </div>
            <div style={{ display: 'flex', gap: '10px' }}>
              <HmsButton variant="secondary" onClick={() => setShowScheduleSessionModal(true)}>
                <Calendar size={14} style={{ marginRight: '6px' }} /> Schedule Training Session
              </HmsButton>
              <HmsButton variant="primary" onClick={() => setShowCreateProgramModal(true)}>
                <Plus size={14} style={{ marginRight: '6px' }} /> New Training Program
              </HmsButton>
            </div>
          </div>

          {/* Program Cards Grid */}
          <div style={GRID3}>
            {programs.map((p) => (
              <div key={p.id} style={{ ...PANEL, padding: '18px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <span style={{ fontSize: '11px', fontWeight: 600, color: '#2563eb', backgroundColor: '#eff6ff', padding: '2px 6px', borderRadius: '4px' }}>
                    {p.code}
                  </span>
                  {p.isMandatory && (
                    <span style={{ fontSize: '11px', fontWeight: 600, color: '#b91c1c', backgroundColor: '#fef2f2', padding: '2px 6px', borderRadius: '4px', border: '1px solid #fecaca' }}>
                      Mandatory
                    </span>
                  )}
                </div>

                <div style={{ fontWeight: 600, fontSize: '14px', color: '#0f172a', lineHeight: 1.3 }}>
                  {p.title}
                </div>

                <div style={{ fontSize: '12px', color: '#64748b' }}>
                  {TRAINING_CATEGORY_LABELS[p.category] || p.category}
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: '#475569', paddingTop: '8px', borderTop: '1px solid #f1f5f9' }}>
                  <span>CME Credits: <strong>{p.creditHours} hrs</strong></span>
                  <span>Validity: <strong>{p.validityMonths} mos</strong></span>
                  <span>Pass Score: <strong>{p.passingScore}%</strong></span>
                </div>

                {p.linkedCredentialTypeName && (
                  <div style={{ fontSize: '11px', color: '#047857', backgroundColor: '#ecfdf5', padding: '4px 8px', borderRadius: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <CheckCircle2 size={12} /> Auto-renews: {p.linkedCredentialTypeName}
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Scheduled Sessions Table */}
          <div style={{ marginTop: '16px' }}>
            <h3 style={{ margin: '0 0 12px 0', fontSize: '15px', fontWeight: 600, color: '#0f172a' }}>
              Scheduled Classroom & Skills Lab Sessions
            </h3>
            <div style={{ ...PANEL, overflow: 'hidden' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
                <thead>
                  <tr style={{ backgroundColor: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569' }}>
                    <th style={{ padding: '12px 16px' }}>Session Code & Program</th>
                    <th style={{ padding: '12px 16px' }}>Trainer / Faculty</th>
                    <th style={{ padding: '12px 16px' }}>Date & Time</th>
                    <th style={{ padding: '12px 16px' }}>Venue</th>
                    <th style={{ padding: '12px 16px' }}>Seat Capacity</th>
                    <th style={{ padding: '12px 16px' }}>Status</th>
                    <th style={{ padding: '12px 16px', textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {sessions.length === 0 ? (
                    <tr>
                      <td colSpan={7} style={{ padding: '36px', textAlign: 'center', color: '#64748b' }}>
                        <HmsEmpty>No Sessions Scheduled. Schedule a new training session for clinical staff using the button above.</HmsEmpty>
                      </td>
                    </tr>
                  ) : (
                    sessions.map((s) => {
                      const meta = TRAINING_SESSION_STATUS_META[s.status] || { label: s.status, color: '#64748b', bg: '#f1f5f9', border: '#cbd5e1' };
                      return (
                        <tr key={s.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                          <td style={{ padding: '12px 16px' }}>
                            <div style={{ fontWeight: 600, color: '#0f172a' }}>{s.programTitle}</div>
                            <div style={{ fontSize: '12px', color: '#64748b' }}>{s.sessionCode}</div>
                          </td>
                          <td style={{ padding: '12px 16px', color: '#334155' }}>{s.trainerName}</td>
                          <td style={{ padding: '12px 16px', fontSize: '12px', color: '#475569' }}>
                            {new Date(s.startDatetime).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                          </td>
                          <td style={{ padding: '12px 16px', color: '#475569' }}>{s.venue}</td>
                          <td style={{ padding: '12px 16px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <span style={{ fontWeight: 600 }}>{s.enrolledCount} / {s.maxSeats}</span>
                              <span style={{ fontSize: '11px', color: s.availableSeats > 0 ? '#16a34a' : '#dc2626' }}>
                                ({s.availableSeats} left)
                              </span>
                            </div>
                          </td>
                          <td style={{ padding: '12px 16px' }}>
                            <span style={{
                              fontSize: '11px', fontWeight: 600, padding: '3px 8px', borderRadius: '4px',
                              backgroundColor: meta.bg, color: meta.color, border: `1px solid ${meta.border}`
                            }}>
                              {meta.label}
                            </span>
                          </td>
                          <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                            <HmsButton variant="secondary" onClick={() => handleOpenSessionEnrollments(s)}>
                              Manage Attendees
                            </HmsButton>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {dialogs}
    </div>
  );
};
