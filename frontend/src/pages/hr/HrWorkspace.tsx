// HR workspace, Phase 1 & Phase 2 (hr-plan §10, §11):
// Overview, Directory with Employee Master details, Worker Documents, Onboarding Pipeline & Checklist Gate,
// Joining Requests approval, Restricted Identity / Bank, and HR Authority with interim-admin handover.
import { DutyTypeSection } from '../setup/DutyTypeSection';
import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { RoleType } from '../../types';
import {
  AlertTriangle, ArrowRight, Award, BadgeCheck, Briefcase, Calendar, Check, CheckCircle, ClipboardList, Clock, Contact, Copy, Download,
  Eye, FileText, KeyRound, LayoutDashboard, Link2, Lock, LogOut, Pencil, Plus, RefreshCw, ShieldCheck,
  Trash2, Upload, UserCheck, UserPlus, Users, X, Sparkles
} from 'lucide-react';
import { LeaveHolidaysView } from './LeaveHolidaysView';
import { AttendanceTrackingView } from './AttendanceTrackingView';
import { CredentialComplianceView } from './CredentialComplianceView';
import { RecruitmentWorkspaceView } from './RecruitmentWorkspaceView';
import { ExitClearanceView } from './ExitClearanceView';
import { PostingRequestsView } from './PostingRequestsView';
import { PayrollManagementView } from './PayrollManagementView';
import { AppraisalTrainingAnalyticsView } from './AppraisalTrainingAnalyticsView';
import { HrShellV2 } from './HrShellV2';
import { HrTodayV2 } from './HrTodayV2';
import { FinanceLoginsPanel } from './FinanceLoginsPanel';
import { hrAttention, hrGrantPill, hrGrantState, hrMainAction, hrTag, hrTodoFromRows, hrWorkRows } from './hrRules';
import type { HrWorkCounts } from './hrRules';
import { accessRequestService } from '../../services/accessRequestService';
import { useUiPrefs } from '../../styles/useUiPrefs';
import { HrTag } from './hrUi';
import { T } from '../../styles/tokens';
import {
  HMS, PANEL, HmsBadge, HmsButton, HmsCountChips, HmsDetailBody, HmsDetailFooter, HmsDetailHeader, HmsEmpty, HmsField, HmsKpiRow, HmsMasterDetail, HmsModal,
  HmsNotice, HmsPageHeader, HmsRow, HmsSection, HmsShell, HmsStatStrip, HmsTable, HmsToast, INPUT, TEXTAREA, resolveActiveKey, useHmsToast,
} from '../../components/hms';
import type { HmsColumn, HmsListRow, HmsNavGroup, HmsTone } from '../../components/hms';
import { SelfJoinChoice } from '../../components/staff/SelfJoinChoice';
import { EMPTY_SELF_PICK, selfPickReady } from '../../components/staff/selfJoin';
import type { SelfJoinPick } from '../../components/staff/selfJoin';
import api from '../../services/api';
import {
  DOCUMENT_KINDS, EMPLOYMENT, ENGAGEMENTS, ONBOARDING_STATUSES, hrService, serverMessage,
} from '../../services/hrService';
import type {
  Bank, HrAuthority, HrJoiningRequest, HrOverview, Identity, OnboardingProgress, OnboardingTask, StaffLogin, Worker, WorkerDocument,
} from '../../services/hrService';

type Notify = (m: string, tone?: 'success' | 'error') => void;
const ERR: React.CSSProperties = { color: '#dc2626', fontSize: '13px' };
const COL: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: '14px' };
const GRID2: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px' };
const STATUS_TONE: Record<string, HmsTone> = { DRAFT: 'amber', ACTIVE: 'green', ARCHIVED: 'gray' };
const ONBOARD_TONE: Record<string, HmsTone> = { PENDING: 'amber', IN_PROGRESS: 'blue', COMPLETED: 'green', NOT_APPLICABLE: 'gray' };
const when = (s?: string | null) => (s ? new Date(s).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const fileSize = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const useBusy = () => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn: () => Promise<unknown>, fallback: string) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      return true;
    } catch (e) {
      setError(serverMessage(e, fallback));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
};

const useDepartments = () => {
  const [d, setD] = useState<{ code: string; name: string }[]>([]);
  useEffect(() => { api.get<{ code: string; name: string }[]>('/organization/departments').then((r) => setD(r.data)).catch(() => setD([])); }, []);
  return d;
};

/* ------------------------------------------------------------------ dialogs */

const GeneralDialog: React.FC<{ worker?: Worker; onClose: () => void; onDone: (w: Worker, m: string) => void }> = ({ worker, onClose, onDone }) => {
  const depts = useDepartments();
  const [f, setF] = useState({
    fullName: worker?.fullName || '', engagementType: worker?.engagementType || 'TO_CONFIRM', employmentStatus: worker?.employmentStatus || 'UNKNOWN',
    departmentCode: worker?.department?.code || '', grade: worker?.grade || '', workPhone: worker?.workPhone || '', workEmail: worker?.workEmail || '', notes: worker?.notes || '',
    employeeCode: worker?.employeeCode || '', designation: worker?.designation || '', qualification: worker?.qualification || '',
    joiningDate: worker?.joiningDate || '', emergencyContact: worker?.emergencyContact || '',
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const { busy, error, run } = useBusy();
  const save = () => void run(async () => {
    const w = worker ? await hrService.update(worker.id, f) : await hrService.create(f);
    onDone(w, worker ? 'Employee master details saved.' : `${w.workerCode} created.`);
    onClose();
  }, 'It could not be saved.');
  return (
    <HmsModal title={worker ? `Edit ${worker.workerCode} · ${worker.fullName}` : 'New worker without a login'} onClose={onClose} busy={busy} width={680}
      description={worker ? 'Authoritative HR Employee Master. Updates will sync automatically with the staff profile.' : 'For example a visiting consultant paid per case. A login can be linked later.'}
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" disabled={busy || f.fullName.trim().length < 2} onClick={save}>{busy ? 'Saving…' : 'Save details'}</HmsButton></>}>
      <div style={COL}>
        <HmsField label="Full name" htmlFor="g-n" required><input id="g-n" style={INPUT} value={f.fullName} onChange={set('fullName')} disabled={!!worker?.hasLogin} /></HmsField>
        {worker?.hasLogin && <HmsNotice tone="blue">The name is linked to the login account.</HmsNotice>}
        
        <HmsSection title="Employment Master">
          <div style={GRID2}>
            <HmsField label="Employee code" htmlFor="g-ec" hint="e.g. EMP-1042 or BIL-009"><input id="g-ec" style={INPUT} value={f.employeeCode} onChange={set('employeeCode')} /></HmsField>
            <HmsField label="Designation" htmlFor="g-des" hint="e.g. Senior Medical Officer"><input id="g-des" style={INPUT} value={f.designation} onChange={set('designation')} /></HmsField>
            <HmsField label="Qualification" htmlFor="g-qual" hint="e.g. MBBS, MD (General Medicine)"><input id="g-qual" style={INPUT} value={f.qualification} onChange={set('qualification')} /></HmsField>
            <HmsField label="Date of joining" htmlFor="g-jd"><input id="g-jd" type="date" style={INPUT} value={f.joiningDate} onChange={set('joiningDate')} /></HmsField>
          </div>
          <HmsField label="Emergency contact" htmlFor="g-emc" hint="Name, relation and phone number"><input id="g-emc" style={INPUT} value={f.emergencyContact} onChange={set('emergencyContact')} /></HmsField>
        </HmsSection>

        <HmsSection title="Engagement & Department">
          <div style={GRID2}>
            <HmsField label="Engagement type" htmlFor="g-e" required><select id="g-e" style={INPUT} value={f.engagementType} onChange={set('engagementType')}>{ENGAGEMENTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></HmsField>
            <HmsField label="Employment status" htmlFor="g-s" required><select id="g-s" style={INPUT} value={f.employmentStatus} onChange={set('employmentStatus')}>{EMPLOYMENT.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></HmsField>
            <HmsField label="Primary department" htmlFor="g-d"><select id="g-d" style={INPUT} value={f.departmentCode} onChange={set('departmentCode')}><option value="">— to confirm</option>{depts.map((d) => <option key={d.code} value={d.code}>{d.name}</option>)}</select></HmsField>
            <HmsField label="Grade" htmlFor="g-g"><input id="g-g" style={INPUT} value={f.grade} onChange={set('grade')} /></HmsField>
            {!worker?.hasLogin && <HmsField label="Work phone" htmlFor="g-p"><input id="g-p" style={INPUT} value={f.workPhone} onChange={set('workPhone')} /></HmsField>}
            {!worker?.hasLogin && <HmsField label="Work e-mail" htmlFor="g-m"><input id="g-m" style={INPUT} value={f.workEmail} onChange={set('workEmail')} /></HmsField>}
          </div>
          <HmsField label="Notes" htmlFor="g-no"><textarea id="g-no" style={TEXTAREA} value={f.notes} onChange={set('notes')} /></HmsField>
        </HmsSection>
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};

const LinkDialog: React.FC<{ worker: Worker; onClose: () => void; onDone: (w: Worker, m: string) => void }> = ({ worker, onClose, onDone }) => {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<StaffLogin[] | null>(null);
  const { busy, error, run } = useBusy();
  return (
    <HmsModal title={`Link a login to ${worker.fullName}`} onClose={onClose} busy={busy} description="Only a staff login that has no worker record yet can be linked."
      footer={<HmsButton onClick={onClose} disabled={busy}>Close</HmsButton>}>
      <div style={COL}>
        <div style={{ display: 'flex', gap: '8px' }}>
          <input aria-label="Search logins" style={INPUT} placeholder="Name or e-mail" value={q} onChange={(e) => setQ(e.target.value)} />
          <HmsButton onClick={() => void hrService.logins(q).then(setRows).catch(() => setRows([]))}>Search</HmsButton>
        </div>
        {rows && (rows.length === 0 ? <HmsEmpty>No staff login matches.</HmsEmpty> : rows.map((u, i) => (
          <HmsRow key={u.id} last={i === rows.length - 1} label={u.name} hint={`${u.email} · ${u.role}`}
            value={u.hasWorker ? <HrTag tone="gray">HAS A RECORD</HrTag>
              : <HmsButton size="sm" icon={Link2} disabled={busy} onClick={() => void run(async () => { onDone(await hrService.act(worker.id, 'link-login', { userId: u.id }), 'Login linked.'); onClose(); }, 'The login could not be linked.')}>Link</HmsButton>} />
        )))}
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};

/* ------------------------------------------------------------------ Phase 2 Documents */

const DocumentsPanel: React.FC<{ worker: Worker; notify?: Notify }> = ({ worker, notify }) => {
  const [docs, setDocs] = useState<WorkerDocument[] | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [withdrawId, setWithdrawId] = useState<string | null>(null);
  const [withdrawReason, setWithdrawReason] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [kind, setKind] = useState('IDENTITY_PROOF');
  const [note, setNote] = useState('');
  const { busy, error, run } = useBusy();
  const can = worker.can;

  const load = useCallback(() => {
    if (can?.viewDocuments) {
      hrService.documents(worker.id).then(setDocs).catch(() => setDocs([]));
    }
  }, [worker.id, can?.viewDocuments]);

  useEffect(() => { load(); }, [load]);

  if (!can?.viewDocuments) return null;

  const handleUpload = () => void run(async () => {
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    fd.append('kind', kind);
    fd.append('note', note.trim());
    await hrService.uploadDocument(worker.id, fd);
    setUploadOpen(false);
    setFile(null);
    setNote('');
    notify?.('Document uploaded and checksummed.');
    load();
  }, 'Failed to upload document.');

  const handleWithdraw = () => void run(async () => {
    if (!withdrawId) return;
    await hrService.withdrawDocument(withdrawId, withdrawReason.trim());
    setWithdrawId(null);
    setWithdrawReason('');
    notify?.('Document withdrawn with audit trail.');
    load();
  }, 'Failed to withdraw document.');

  const activeDocs = docs?.filter((d) => !d.withdrawn) || [];
  const withdrawnDocs = docs?.filter((d) => d.withdrawn) || [];

  return (
    <HmsSection title="Documents" right={can.uploadDocuments ? (
      <HmsButton size="sm" icon={Upload} onClick={() => setUploadOpen(true)}>Upload document</HmsButton>
    ) : undefined}>
      {docs === null ? <HmsEmpty>Loading documents…</HmsEmpty> : activeDocs.length === 0 ? (
        <HmsEmpty>No active documents uploaded for this worker.</HmsEmpty>
      ) : (
        activeDocs.map((d, i) => (
          <HmsRow key={d.id} last={i === activeDocs.length - 1}
            label={<span style={{ display: 'inline-flex', gap: '8px', alignItems: 'center' }}>
              <FileText size={16} /> <strong>{d.name}</strong>
              <HrTag tone="blue">{d.kind.replace('_', ' ')}</HrTag>
              <span style={{ fontSize: '12px', color: '#64748b' }}>({fileSize(d.size)})</span>
            </span>}
            hint={`Uploaded by ${d.uploadedBy} on ${when(d.uploadedAt)}${d.note ? ` · ${d.note}` : ''}`}
            value={<div style={{ display: 'flex', gap: '8px' }}>
              <a href={`/api/v1/documents/files/${d.id}/content/`} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'none' }}>
                <HmsButton size="sm" icon={Download}>View</HmsButton>
              </a>
              {can.uploadDocuments && (
                <HmsButton size="sm" variant="danger" icon={Trash2} onClick={() => { setWithdrawId(d.id); setWithdrawReason(''); }}>Withdraw</HmsButton>
              )}
            </div>}
          />
        ))
      )}

      {withdrawnDocs.length > 0 && (
        <div style={{ marginTop: '12px' }}>
          <span style={{ fontSize: '13px', fontWeight: 600, color: '#64748b' }}>Withdrawn document history ({withdrawnDocs.length})</span>
          {withdrawnDocs.map((d) => (
            <HmsRow key={d.id}
              label={<span style={{ textDecoration: 'line-through', color: '#94a3b8' }}>{d.name}</span>}
              hint={`Withdrawn on ${when(d.withdrawnAt)}: ${d.withdrawReason}`}
              value={<HrTag tone="gray">WITHDRAWN</HrTag>}
            />
          ))}
        </div>
      )}

      {uploadOpen && (
        <HmsModal title={`Upload document · ${worker.fullName}`} onClose={() => setUploadOpen(false)} busy={busy}
          footer={<><HmsButton onClick={() => setUploadOpen(false)} disabled={busy}>Cancel</HmsButton>
            <HmsButton variant="primary" icon={Upload} disabled={busy || !file} onClick={handleUpload}>{busy ? 'Uploading…' : 'Upload'}</HmsButton></>}>
          <div style={COL}>
            <HmsField label="Document category" htmlFor="doc-cat" required>
              <select id="doc-cat" style={INPUT} value={kind} onChange={(e) => setKind(e.target.value)}>
                {DOCUMENT_KINDS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
              </select>
            </HmsField>
            <HmsField label="Choose file (PDF, JPG, PNG up to 25 MB)" htmlFor="doc-f" required>
              <input id="doc-f" type="file" accept=".pdf,.jpg,.jpeg,.png" style={INPUT} onChange={(e) => setFile(e.target.files?.[0] || null)} />
            </HmsField>
            <HmsField label="Note or reference" htmlFor="doc-n">
              <input id="doc-n" style={INPUT} placeholder="e.g. Signed Offer Letter 2026, Degree certificate" value={note} onChange={(e) => setNote(e.target.value)} />
            </HmsField>
            {error && <div role="alert" style={ERR}>{error}</div>}
          </div>
        </HmsModal>
      )}

      {withdrawId && (
        <HmsModal title="Withdraw document" onClose={() => setWithdrawId(null)} busy={busy}
          description="A withdrawn file is marked invalid with an audit reason and preserved in the audit log."
          footer={<><HmsButton onClick={() => setWithdrawId(null)} disabled={busy}>Cancel</HmsButton>
            <HmsButton variant="danger" disabled={busy || withdrawReason.trim().length < 5} onClick={handleWithdraw}>{busy ? 'Saving…' : 'Confirm withdrawal'}</HmsButton></>}>
          <HmsField label="Withdrawal reason" htmlFor="w-r" required hint="At least 5 characters explaining why this file is withdrawn">
            <textarea id="w-r" style={TEXTAREA} value={withdrawReason} onChange={(e) => setWithdrawReason(e.target.value)} />
          </HmsField>
          {error && <div role="alert" style={ERR}>{error}</div>}
        </HmsModal>
      )}
    </HmsSection>
  );
};

/* ------------------------------------------------------------------ Phase 2 Onboarding Checklist */

const OnboardingChecklistPanel: React.FC<{ worker: Worker; notify?: Notify; onUpdated: () => void }> = ({ worker, notify, onUpdated }) => {
  const [data, setData] = useState<OnboardingProgress | null>(null);
  const [tempPass, setTempPass] = useState<string | null>(null);
  const [editTask, setEditTask] = useState<OnboardingTask | null>(null);
  const [taskNotes, setTaskNotes] = useState('');
  const { busy, error, run } = useBusy();
  const can = worker.can;

  const load = useCallback(() => {
    hrService.onboarding(worker.id).then(setData).catch(() => setData(null));
  }, [worker.id]);

  useEffect(() => { load(); }, [load]);

  if (!data || worker.onboardingStatus === 'NOT_APPLICABLE') return null;

  const toggleTaskStatus = (t: OnboardingTask, nextStatus: 'PENDING' | 'COMPLETED' | 'WAIVED') => void run(async () => {
    await hrService.updateTask(t.id, { status: nextStatus });
    notify?.(`Task "${t.title}" marked ${nextStatus.toLowerCase()}.`);
    load();
  }, 'Failed to update task.');

  const completeOnboardingFlow = () => void run(async () => {
    const res = await hrService.completeOnboarding(worker.id);
    if (res.temporaryPassword) {
      setTempPass(res.temporaryPassword);
    }
    notify?.('Onboarding completed! Worker confirmed and login activated.');
    load();
    onUpdated();
  }, 'Could not complete onboarding.');

  const saveTaskNotes = () => void run(async () => {
    if (!editTask) return;
    await hrService.updateTask(editTask.id, { notes: taskNotes });
    setEditTask(null);
    notify?.('Task notes saved.');
    load();
  }, 'Failed to save notes.');

  return (
    <HmsSection title="Onboarding Checklist & Gate" right={<div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
      <HrTag tone={ONBOARD_TONE[data.onboardingStatus]}>{data.onboardingLabel.toUpperCase()}</HrTag>
      <span style={{ fontSize: '13px', fontWeight: 700 }}>{data.progressPct}%</span>
    </div>}>
      <div style={{ marginBottom: '14px' }}>
        <div style={{ height: '8px', backgroundColor: '#e2e8f0', borderRadius: '4px', overflow: 'hidden' }}>
          <div style={{ height: '100%', width: `${data.progressPct}%`, backgroundColor: data.progressPct === 100 ? '#16a34a' : '#2563eb', transition: 'width 0.3s ease' }} />
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '6px', fontSize: '12px', color: '#64748b' }}>
          <span>{data.completed} of {data.total} tasks verified</span>
          {data.mandatoryPending > 0 ? (
            <span style={{ color: '#b45309', fontWeight: 600 }}>{data.mandatoryPending} mandatory task(s) remaining before login activation</span>
          ) : (
            <span style={{ color: '#16a34a', fontWeight: 600 }}>All mandatory tasks completed</span>
          )}
        </div>
      </div>

      <div style={COL}>
        {data.tasks.map((t, idx) => (
          <div key={t.id} style={{ padding: '10px 12px', backgroundColor: t.status === 'COMPLETED' ? '#f0fdf4' : t.status === 'WAIVED' ? '#f8fafc' : '#ffffff', border: '1px solid #e2e8f0', borderRadius: '8px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <span style={{ fontWeight: 600, fontSize: '14px', color: '#1e293b' }}>{idx + 1}. {t.title}</span>
                <span style={{ marginLeft: '8px' }}>
                  {t.isMandatory ? <HrTag tone="amber">MANDATORY</HrTag> : <HrTag tone="gray">OPTIONAL</HrTag>}
                </span>
                <div style={{ fontSize: '13px', color: '#64748b', marginTop: '2px' }}>{t.description}</div>
                {t.notes && <div style={{ fontSize: '12px', color: '#0369a1', marginTop: '4px', fontStyle: 'italic' }}>Note: {t.notes}</div>}
                {t.completedBy && <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '2px' }}>Verified by {t.completedBy} on {when(t.completedAt)}</div>}
              </div>
              <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                {can?.manageOnboarding && (
                  <>
                    {t.status !== 'COMPLETED' && (
                      <HmsButton size="sm" variant="primary" icon={Check} onClick={() => toggleTaskStatus(t, 'COMPLETED')} disabled={busy}>Done</HmsButton>
                    )}
                    {t.status === 'COMPLETED' && (
                      <HmsButton size="sm" onClick={() => toggleTaskStatus(t, 'PENDING')} disabled={busy}>Reset</HmsButton>
                    )}
                    {t.status !== 'WAIVED' && !t.isMandatory && (
                      <HmsButton size="sm" onClick={() => toggleTaskStatus(t, 'WAIVED')} disabled={busy}>Waive</HmsButton>
                    )}
                    <HmsButton size="sm" icon={Pencil} onClick={() => { setEditTask(t); setTaskNotes(t.notes || ''); }} disabled={busy} title="Add task note" />
                  </>
                )}
                <HrTag tone={t.status === 'COMPLETED' ? 'green' : t.status === 'WAIVED' ? 'gray' : 'amber'}>
                  {t.status}
                </HrTag>
              </div>
            </div>
          </div>
        ))}
      </div>

      {data.canComplete && (
        <div style={{ marginTop: '16px', padding: '14px', backgroundColor: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontWeight: 700, color: '#166534' }}>All onboarding requirements verified!</div>
            <div style={{ fontSize: '13px', color: '#15803d' }}>Ready to activate employee login, assign role, and confirm employment master.</div>
          </div>
          {can?.manageOnboarding && (
            <HmsButton variant="primary" icon={BadgeCheck} onClick={completeOnboardingFlow} disabled={busy}>
              {busy ? 'Activating…' : 'Complete Onboarding & Activate Login'}
            </HmsButton>
          )}
        </div>
      )}

      {tempPass && (
        <HmsModal title={`Login activated · ${worker.fullName}`} onClose={() => setTempPass(null)}
          description="Give this temporary password to the new joiner privately. They will be prompted to change it at their first login."
          footer={<HmsButton variant="primary" onClick={() => setTempPass(null)}>Done</HmsButton>}>
          <HmsSection title="Sign-in Credentials">
            <HmsRow label="Email / Username" value={worker.email} />
            <HmsRow label="Temporary password" value={<span style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <code style={{ fontSize: '16px', fontWeight: 700, color: '#1e40af' }}>{tempPass}</code>
              <HmsButton size="sm" icon={Copy} aria-label="Copy password" onClick={() => void navigator.clipboard?.writeText(tempPass)} />
            </span>} last />
          </HmsSection>
        </HmsModal>
      )}

      {editTask && (
        <HmsModal title={`Task note · ${editTask.title}`} onClose={() => setEditTask(null)} busy={busy}
          footer={<><HmsButton onClick={() => setEditTask(null)}>Cancel</HmsButton><HmsButton variant="primary" onClick={saveTaskNotes}>Save note</HmsButton></>}>
          <HmsField label="Verification note" htmlFor="t-nt">
            <textarea id="t-nt" style={TEXTAREA} value={taskNotes} onChange={(e) => setTaskNotes(e.target.value)} placeholder="e.g. Verified registration certificate on Delhi Medical Council portal" />
          </HmsField>
        </HmsModal>
      )}
      {error && <div role="alert" style={ERR}>{error}</div>}
    </HmsSection>
  );
};

/* ------------------------------------------------------------------ Identity & Bank Panels */

const IdentityPanel: React.FC<{ worker: Worker; notify?: Notify }> = ({ worker, notify }) => {
  const [data, setData] = useState<Identity | null>(null);
  const [edit, setEdit] = useState(false);
  const [f, setF] = useState<Record<string, string>>({});
  const { busy, error, run } = useBusy();
  const can = worker.can;
  if (!can?.viewIdentity) return null;
  const load = () => void run(async () => setData(await hrService.identity(worker.id)), 'Could not load.');
  return (
    <HmsSection title="Identity (restricted)" right={<div style={{ display: 'flex', gap: '6px' }}>
      {!data && <HmsButton size="sm" icon={Eye} disabled={busy} onClick={load}>Show</HmsButton>}
      {data && can.editIdentity && !edit && <HmsButton size="sm" icon={Pencil} onClick={() => { setF({ dateOfBirth: data.dateOfBirth || '', gender: data.gender, address: data.address, pan: data.pan, aadhaarLast4: data.aadhaarLast4, personalPhone: data.personalPhone, personalEmail: data.personalEmail }); setEdit(true); }}>Edit</HmsButton>}</div>}>
      {!data ? <HmsRow label={<span style={{ display: 'inline-flex', gap: '6px', alignItems: 'center' }}><Lock size={14} aria-hidden /> Hidden until you open it</span>} hint="Opening it is recorded in the audit trail." />
        : edit ? (
          <div style={COL}>
            <div style={GRID2}>
              <HmsField label="Date of birth" htmlFor="i-d"><input id="i-d" type="date" style={INPUT} value={f.dateOfBirth} onChange={(e) => setF((x) => ({ ...x, dateOfBirth: e.target.value }))} /></HmsField>
              <HmsField label="Gender" htmlFor="i-g"><input id="i-g" style={INPUT} value={f.gender} onChange={(e) => setF((x) => ({ ...x, gender: e.target.value }))} /></HmsField>
              <HmsField label="PAN" htmlFor="i-p" hint="e.g. ABCDE1234F"><input id="i-p" style={INPUT} value={f.pan} onChange={(e) => setF((x) => ({ ...x, pan: e.target.value.toUpperCase() }))} /></HmsField>
              <HmsField label="Aadhaar — last 4 digits only" htmlFor="i-a" hint="The full number is never stored"><input id="i-a" inputMode="numeric" maxLength={4} style={INPUT} value={f.aadhaarLast4} onChange={(e) => setF((x) => ({ ...x, aadhaarLast4: e.target.value.replace(/\D/g, '').slice(0, 4) }))} /></HmsField>
              <HmsField label="Personal phone" htmlFor="i-ph"><input id="i-ph" style={INPUT} value={f.personalPhone} onChange={(e) => setF((x) => ({ ...x, personalPhone: e.target.value }))} /></HmsField>
              <HmsField label="Personal e-mail" htmlFor="i-m"><input id="i-m" style={INPUT} value={f.personalEmail} onChange={(e) => setF((x) => ({ ...x, personalEmail: e.target.value }))} /></HmsField>
            </div>
            <HmsField label="Address" htmlFor="i-ad"><textarea id="i-ad" style={TEXTAREA} value={f.address} onChange={(e) => setF((x) => ({ ...x, address: e.target.value }))} /></HmsField>
            <div style={{ display: 'flex', gap: '8px' }}>
              <HmsButton onClick={() => setEdit(false)} disabled={busy}>Cancel</HmsButton>
              <HmsButton variant="primary" disabled={busy} onClick={() => void run(async () => { setData(await hrService.setIdentity(worker.id, f)); setEdit(false); notify?.('Identity saved.'); }, 'Could not save.')}>Save</HmsButton>
            </div>
          </div>
        ) : (
          <>
            <HmsRow label="Date of birth" value={data.dateOfBirth || '—'} />
            <HmsRow label="Gender" value={data.gender || '—'} />
            <HmsRow label="PAN" value={data.pan || '—'} />
            <HmsRow label="Aadhaar" value={data.aadhaarLast4 ? `XXXX XXXX ${data.aadhaarLast4}` : '—'} />
            <HmsRow label="Personal contact" value={[data.personalPhone, data.personalEmail].filter(Boolean).join(' · ') || '—'} />
            <HmsRow label="Address" hint={data.address || '—'} last />
          </>
        )}
      {error && <div role="alert" style={ERR}>{error}</div>}
    </HmsSection>
  );
};

const BankPanel: React.FC<{ worker: Worker; notify?: Notify }> = ({ worker, notify }) => {
  const [data, setData] = useState<Bank | null>(null);
  const [edit, setEdit] = useState(false);
  const [f, setF] = useState<Record<string, string>>({});
  const [verify, setVerify] = useState(false);
  const { busy, error, run } = useBusy();
  const can = worker.can;
  if (!can?.viewBank) return null;
  return (
    <HmsSection title="Bank (restricted)" right={<div style={{ display: 'flex', gap: '6px' }}>
      {!data && <HmsButton size="sm" icon={Eye} disabled={busy} onClick={() => void run(async () => setData(await hrService.bank(worker.id)), 'Could not load.')}>Show</HmsButton>}
      {data && can.editBank && !edit && <HmsButton size="sm" icon={Pencil} onClick={() => { setF({ accountHolder: data.accountHolder, bankName: data.bankName, branch: data.branch, ifsc: data.ifsc, accountNumber: data.accountNumber }); setEdit(true); }}>Edit</HmsButton>}</div>}>
      {!data ? <HmsRow label={<span style={{ display: 'inline-flex', gap: '6px', alignItems: 'center' }}><Lock size={14} aria-hidden /> Hidden until you open it</span>} hint="Opening it is recorded in the audit trail." />
        : edit ? (
          <div style={COL}>
            <div style={GRID2}>
              <HmsField label="Account holder" htmlFor="b-h"><input id="b-h" style={INPUT} value={f.accountHolder} onChange={(e) => setF((x) => ({ ...x, accountHolder: e.target.value }))} /></HmsField>
              <HmsField label="Bank" htmlFor="b-b"><input id="b-b" style={INPUT} value={f.bankName} onChange={(e) => setF((x) => ({ ...x, bankName: e.target.value }))} /></HmsField>
              <HmsField label="Branch" htmlFor="b-br"><input id="b-br" style={INPUT} value={f.branch} onChange={(e) => setF((x) => ({ ...x, branch: e.target.value }))} /></HmsField>
              <HmsField label="IFSC" htmlFor="b-i" hint="e.g. SBIN0001234"><input id="b-i" style={INPUT} value={f.ifsc} onChange={(e) => setF((x) => ({ ...x, ifsc: e.target.value.toUpperCase() }))} /></HmsField>
              <HmsField label="Account number" htmlFor="b-a"><input id="b-a" inputMode="numeric" style={INPUT} value={f.accountNumber} onChange={(e) => setF((x) => ({ ...x, accountNumber: e.target.value.replace(/\D/g, '') }))} /></HmsField>
            </div>
            <label style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '14px' }}><input type="checkbox" checked={verify} onChange={(e) => setVerify(e.target.checked)} /> Verified against a cancelled cheque or bank letter</label>
            <div style={{ display: 'flex', gap: '8px' }}>
              <HmsButton onClick={() => setEdit(false)} disabled={busy}>Cancel</HmsButton>
              <HmsButton variant="primary" disabled={busy} onClick={() => void run(async () => { setData(await hrService.setBank(worker.id, { ...f, verified: verify })); setEdit(false); notify?.('Bank details saved.'); }, 'Could not save.')}>Save</HmsButton>
            </div>
          </div>
        ) : (
          <>
            <HmsRow label="Account" value={data.accountNumber || '—'} hint={[data.accountHolder, data.bankName, data.branch].filter(Boolean).join(' · ')} />
            <HmsRow label="IFSC" value={data.ifsc || '—'} />
            <HmsRow label="Verified" value={data.verifiedAt ? <HrTag tone="green">{`${data.verifiedBy}, ${when(data.verifiedAt)}`}</HrTag> : <HrTag tone="amber">NOT VERIFIED</HrTag>} last />
          </>
        )}
      {error && <div role="alert" style={ERR}>{error}</div>}
    </HmsSection>
  );
};

/* ------------------------------------------------------------------ Views */

const OverviewView: React.FC<{ ov: HrOverview | null; failed: string; onNavigate: (t: string, f?: string) => void; notify: Notify }> = ({ ov, failed, onNavigate, notify }) => {
  const { busy, run } = useBusy();
  const v2 = useUiPrefs().theme === 'v2';
  if (failed) return <HmsNotice tone="red">{failed}</HmsNotice>;
  if (!ov) return <HmsEmpty>Loading…</HmsEmpty>;
  const eng = ENGAGEMENTS.map(([k, l]) => [l, ov.byEngagement[k] || 0] as const);

  const runSync = () => void run(async () => {
    const res = await hrService.syncProfiles();
    notify(v2 ? `${res.synced} worker records brought in step with the staff profiles.` : `Synchronized ${res.synced} worker records with StaffProfile.`, 'success');
  }, 'Sync failed.');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {ov.summaryOnly && <HmsNotice tone="blue">You see the HR summary. Individual records are for HR (and, read only, for the department admins of their own staff).</HmsNotice>}
      
      {/* Onboarding & Actionable Bar */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '16px' }}>
        <div style={{ ...PANEL, padding: '18px 20px', borderLeft: '4px solid #2563eb' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div style={{ fontSize: '13px', fontWeight: 600, color: '#64748b' }}>{v2 ? 'Onboarding' : 'ONBOARDING PIPELINE'}</div>
              <div style={{ fontSize: '24px', fontWeight: 700, color: '#1e293b', marginTop: '4px' }}>
                {(ov.byOnboarding?.IN_PROGRESS || 0) + (ov.byOnboarding?.PENDING || 0)}
              </div>
              <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                {ov.byOnboarding?.IN_PROGRESS || 0} in progress · {ov.byOnboarding?.PENDING || 0} pending
              </div>
            </div>
            <HmsButton size="sm" icon={ArrowRight} onClick={() => onNavigate('onboarding')}>View</HmsButton>
          </div>
        </div>

        <div style={{ ...PANEL, padding: '18px 20px', borderLeft: '4px solid #f59e0b' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div style={{ fontSize: '13px', fontWeight: 600, color: '#64748b' }}>{v2 ? 'New joiner requests' : 'NEW JOINER REQUESTS'}</div>
              <div style={{ fontSize: '24px', fontWeight: 700, color: '#1e293b', marginTop: '4px' }}>
                {ov.pendingJoiningRequests || 0}
              </div>
              <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                Waiting for HR review & onboarding
              </div>
            </div>
            <HmsButton size="sm" icon={ArrowRight} onClick={() => onNavigate('onboarding')}>Review</HmsButton>
          </div>
        </div>

        <div style={{ ...PANEL, padding: '18px 20px', borderLeft: '4px solid #10b981' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div style={{ fontSize: '13px', fontWeight: 600, color: '#64748b' }}>{v2 ? 'Staff profiles' : 'MASTER SYNC'}</div>
              <div style={{ fontSize: '14px', fontWeight: 600, color: '#1e293b', marginTop: '6px' }}>
                {v2 ? 'Worker records and staff profiles' : 'Staff Profile Integration'}
              </div>
              <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                {v2 ? 'Bring both in step after changes' : 'Keep employee master bidirectionally synced'}
              </div>
            </div>
            {!ov.summaryOnly && (
              <HmsButton size="sm" icon={RefreshCw} onClick={runSync} disabled={busy}>{busy ? 'Syncing…' : 'Sync now'}</HmsButton>
            )}
          </div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '16px' }}>
        <div style={{ ...PANEL, padding: '18px 20px' }}>
          <HmsSection title="Records by status" right={!ov.summaryOnly ? <HmsButton size="sm" onClick={() => onNavigate('directory')}>Open directory</HmsButton> : undefined}>
            <HmsRow label="Drafts to complete" hint="Created automatically from existing logins: engagement and status to confirm" value={<HmsBadge tone={ov.byStatus.DRAFT ? 'amber' : 'green'}>{String(ov.byStatus.DRAFT || 0)}</HmsBadge>} />
            <HmsRow label="Confirmed workers" value={String(ov.byStatus.ACTIVE || 0)} />
            <HmsRow label="Without a department" value={String(ov.noDepartment)} />
            <HmsRow label="Without a login" hint="e.g. visiting consultants" value={String(ov.noLogin)} last />
          </HmsSection>
        </div>
        <div style={{ ...PANEL, padding: '18px 20px' }}>
          <HmsSection title="Engagement types">
            {eng.map(([l, n], i) => <HmsRow key={l} label={l} value={String(n)} last={i === eng.length - 1} />)}
          </HmsSection>
        </div>
      </div>
      {ov.loginsWithoutWorker > 0 && <HmsNotice tone="amber">{ov.loginsWithoutWorker} staff login{ov.loginsWithoutWorker === 1 ? '' : 's'} without a worker record. {v2 ? 'Ask the system administrator to draft worker records for them (preview first).' : 'HR runs the backfill (dry run first) to draft them.'}</HmsNotice>}
    </div>
  );
};

const DirectoryView: React.FC<{ notify: Notify; refresh: () => void; filter?: string; canAdd?: boolean }> = ({ notify, refresh, filter, canAdd }) => {
  // new look (H3): a table with the worker panel at the side; the header's Add worker replaces the list's New worker
  const v2 = useUiPrefs().theme === 'v2';
  const [rows, setRows] = useState<Worker[] | null>(null);
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState(filter || 'all');
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<Worker | null>(null);
  const [dialog, setDialog] = useState<'new' | 'edit' | 'link' | null>(null);
  const [failed, setFailed] = useState('');
  const { busy, error, run } = useBusy();
  const load = useCallback(() => hrService.workers({}).then((r) => { setRows(r); setFailed(''); }).catch((e) => { setRows([]); setFailed(serverMessage(e, 'Could not load.')); }), []);
  useEffect(() => { void load(); }, [load]);
  const all = rows || [];
  const sets: Record<string, Worker[]> = {
    all, draft: all.filter((w) => w.recordStatus === 'DRAFT'), active: all.filter((w) => w.recordStatus === 'ACTIVE'),
    onboarding: all.filter((w) => w.onboardingStatus === 'IN_PROGRESS' || w.onboardingStatus === 'PENDING'),
    nologin: all.filter((w) => !w.hasLogin), nodept: all.filter((w) => !w.department)
  };
  const shown = (sets[pill] || all).filter((w) => !search || `${w.fullName} ${w.workerCode} ${w.email} ${w.employeeCode || ''} ${w.designation || ''}`.toLowerCase().includes(search.toLowerCase()));
  const list: HmsListRow[] = shown.map((w) => ({
    key: w.id, title: w.fullName, badge: <HrTag tone={STATUS_TONE[w.recordStatus]}>{w.recordStatus === 'DRAFT' ? 'DRAFT' : w.recordStatus === 'ACTIVE' ? 'CONFIRMED' : 'ARCHIVED'}</HrTag>,
    sub: `${w.workerCode}${w.employeeCode ? ` · ${w.employeeCode}` : ''} · ${w.designation || w.engagementLabel}${w.role ? ` · ${v2 ? hrTag('gray', w.role).label : w.role}` : ' · no login'}`,
    metaLeft: w.department?.name || 'Department to confirm',
    metaRight: w.onboardingStatus && w.onboardingStatus !== 'NOT_APPLICABLE' ? `Onboarding: ${w.onboardingLabel}` : w.hasLogin ? (w.loginActive ? 'Login on' : 'Login off') : '',
  }));
  const activeKey = resolveActiveKey(list, selected);
  useEffect(() => { if (activeKey) hrService.worker(activeKey).then(setDetail).catch(() => setDetail(null)); }, [activeKey, rows]);
  const w = detail && detail.id === activeKey ? detail : null;
  const done = (x: Worker, m: string) => { notify(m); setDetail(x); void load(); refresh(); };
  const canEdit = !!w?.can?.edit;
  return (
    <>
      {failed && <HmsNotice tone="red">{failed}</HmsNotice>}
      <HmsMasterDetail listId="hr-dir" title="Workers" total={all.length} rows={list} search={search} onSearch={setSearch}
        description="One record per person, linked to their staff login. Employee master fields are owned by HR and synced with departmental staff profiles."
        searchPlaceholder="Search name, code, designation, department or e-mail"
        pills={[
          { key: 'all', label: 'All', count: all.length },
          { key: 'draft', label: 'Drafts', count: sets.draft.length, tone: sets.draft.length ? 'amber' : undefined },
          { key: 'onboarding', label: v2 ? 'In onboarding' : 'In Onboarding', count: sets.onboarding.length, tone: sets.onboarding.length ? 'amber' : undefined },
          { key: 'active', label: 'Confirmed', count: sets.active.length },
          { key: 'nologin', label: 'No login', count: sets.nologin.length },
          { key: 'nodept', label: 'No department', count: sets.nodept.length }
        ]}
        activePill={pill} onPill={(k) => { setPill(k); setSelected(null); }} selectedKey={activeKey} onSelect={setSelected}
        headerAction={v2 && !canAdd ? undefined : <HmsButton variant="primary" icon={UserPlus} onClick={() => setDialog('new')}>New worker</HmsButton>}
        {...(v2 ? { layout: 'table' as const, tableHeaders: { title: 'Worker', metaLeft: 'Department', metaRight: 'Login / onboarding', badge: 'Record' } } : {})}
        primaryLabel="open" detailLabel="Worker profile" emptyText={rows === null ? 'Loading…' : 'No workers.'}
        renderDetail={() => {
          if (!w) return <HmsEmpty>{activeKey ? 'Loading…' : 'Select a worker.'}</HmsEmpty>;
          const sp = w.login?.staffProfile;
          return (
            <>
              <HmsDetailHeader icon={Contact} title={w.fullName} badge={<HrTag tone={STATUS_TONE[w.recordStatus]}>{w.recordStatus === 'DRAFT' ? 'DRAFT' : 'CONFIRMED'}</HrTag>}
                subtitle={`${w.workerCode}${w.employeeCode ? ` · ${w.employeeCode}` : ''} · ${w.designation || w.engagementLabel} · ${w.employmentLabel}`} />
              <HmsStatStrip items={[
                { label: 'Department', value: w.department?.name || '—', tone: w.department ? 'default' : 'amber' },
                { label: 'Employee ID', value: w.employeeCode || w.workerCode },
                { label: 'Engagement', value: w.engagementLabel, tone: w.engagementType === 'TO_CONFIRM' ? 'amber' : 'default' },
                { label: 'Status', value: w.employmentLabel, tone: w.employmentStatus === 'UNKNOWN' ? 'amber' : 'default' },
                { label: 'Onboarding', value: w.onboardingLabel || '—', tone: w.onboardingStatus === 'COMPLETED' ? 'green' : w.onboardingStatus === 'IN_PROGRESS' ? 'amber' : 'default' },
                { label: 'Login Access', value: w.login ? (w.login.active ? 'Active' : 'Disabled') : 'None' },
              ]} />
              <HmsDetailBody>
                {w.recordStatus === 'DRAFT' && <HmsNotice tone="amber">Draft: set the engagement type and the employment status, then confirm. Nothing here was guessed.</HmsNotice>}
                
                {/* Onboarding Checklist Gate (Phase 2) */}
                <OnboardingChecklistPanel key={`ob-${w.id}`} worker={w} notify={notify} onUpdated={() => { void hrService.worker(w.id).then(setDetail); void load(); }} />

                <DutyTypeSection key={`duty-${w.id}`} workerId={w.id} canEdit={canEdit} notify={notify} />

                <HmsSection title="Employee Master Details" right={canEdit ? <HmsButton size="sm" icon={Pencil} onClick={() => setDialog('edit')}>Edit</HmsButton> : undefined}>
                  <HmsRow label="Employee Code" value={w.employeeCode || '— (not assigned)'} />
                  <HmsRow label="Designation" value={w.designation || '—'} />
                  <HmsRow label="Qualification" value={w.qualification || '—'} />
                  <HmsRow label="Date of Joining" value={w.joiningDate || '—'} />
                  <HmsRow label="Emergency Contact" value={w.emergencyContact || '—'} />
                  <HmsRow label="Grade" value={w.grade || '—'} />
                  <HmsRow label="Reporting Manager" value={w.reportingManager?.name || '—'} />
                  {!w.hasLogin && <HmsRow label="Work Contact" value={[w.workPhone, w.workEmail].filter(Boolean).join(' · ') || '—'} />}
                  <HmsRow label="Record History" hint={`Created ${when(w.createdAt)}${w.createdBy ? ` by ${w.createdBy}` : ''}${w.confirmedAt ? ` · confirmed ${when(w.confirmedAt)} by ${w.confirmedBy}` : ''}`} value={w.source.replace('_', ' ').toLowerCase()} last />
                </HmsSection>

                {/* Worker Documents (Phase 2) */}
                <DocumentsPanel key={`doc-${w.id}`} worker={w} notify={notify} />

                {w.login ? (
                  <HmsSection title="Staff Login & Department Postings">
                    <HmsRow label={w.login.email} hint={`${w.login.roleLabel} · ${w.login.departments.join(', ') || 'no posting'}`} value={<HrTag tone={w.login.active ? 'green' : 'gray'}>{w.login.active ? 'ACTIVE' : 'INACTIVE'}</HrTag>} />
                    <HmsRow label="Synced Staff Profile" hint={sp ? [sp.employeeCode, sp.designation, sp.qualification, sp.registrationNo && `reg. ${sp.registrationNo}`, sp.joiningDate && `joined ${sp.joiningDate}`].filter(Boolean).join(' · ') || 'Empty' : 'None yet'}
                      value="Synced" />
                    <HmsRow label="Credentials" hint={w.login.credentials.nextExpiry ? `Next expiry: ${w.login.credentials.nextKind} on ${w.login.credentials.nextExpiry}` : 'No expiry recorded'} value={String(w.login.credentials.count)} last />
                  </HmsSection>
                ) : <HmsNotice tone="blue">No login: this worker cannot sign in. Link a login if they will use the HMS.</HmsNotice>}
                
                <IdentityPanel key={`id-${w.id}`} worker={w} notify={notify} />
                <BankPanel key={`bk-${w.id}`} worker={w} notify={notify} />
                {error && <div role="alert" style={ERR}>{error}</div>}
              </HmsDetailBody>
              {(canEdit || w.can?.confirm) && (
                <HmsDetailFooter>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    {canEdit && <HmsButton icon={Pencil} onClick={() => setDialog('edit')}>Edit details</HmsButton>}
                    {canEdit && !w.hasLogin && <HmsButton icon={Link2} onClick={() => setDialog('link')}>Link a login</HmsButton>}
                    {w.can?.confirm && w.recordStatus === 'DRAFT' && <HmsButton variant="primary" icon={BadgeCheck} disabled={busy}
                      onClick={() => void run(async () => done(await hrService.act(w.id, 'confirm'), `${w.workerCode} confirmed.`), 'It could not be confirmed.')}>Confirm record</HmsButton>}
                  </div>
                </HmsDetailFooter>
              )}
            </>
          );
        }} />
      {dialog === 'new' && <GeneralDialog onClose={() => setDialog(null)} onDone={(x, m) => { done(x, m); setSelected(x.id); }} />}
      {dialog === 'edit' && w && <GeneralDialog worker={w} onClose={() => setDialog(null)} onDone={done} />}
      {dialog === 'link' && w && <LinkDialog worker={w} onClose={() => setDialog(null)} onDone={done} />}
    </>
  );
};

/* ------------------------------------------------------------------ Phase 2 Onboarding Workspace Tab */

const OnboardingWorkspaceView: React.FC<{ notify: Notify; onNavigate: (t: string) => void; filter?: string }> = ({ notify, onNavigate, filter }) => {
  const v2 = useUiPrefs().theme === 'v2';
  const [tab, setTab] = useState<'pipeline' | 'requests'>(filter === 'requests' ? 'requests' : 'pipeline');
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const [pipeline, setPipeline] = useState<Worker[] | null>(null);
  const [requests, setRequests] = useState<HrJoiningRequest[] | null>(null);
  const [selectedReq, setSelectedReq] = useState<HrJoiningRequest | null>(null);
  const [reqDecision, setReqDecision] = useState<{ approve: boolean; note: string } | null>(null);
  // Step 19 B1: a self-asked request (from the sign-in page) is approved with the department and role HR chooses
  const [selfPick, setSelfPick] = useState<SelfJoinPick>(EMPTY_SELF_PICK);
  const choosing = !!selectedReq && !!reqDecision?.approve && selectedReq.source === 'SELF';
  const closeDecision = () => { setSelectedReq(null); setReqDecision(null); setSelfPick(EMPTY_SELF_PICK); };
  const { busy, error, run } = useBusy();

  const load = useCallback(() => {
    hrService.pipeline().then(setPipeline).catch(() => setPipeline([]));
    hrService.joiningRequests('PENDING').then(setRequests).catch(() => setRequests([]));
  }, []);

  useEffect(() => { load(); }, [load]);

  const handleDecide = () => void run(async () => {
    if (!selectedReq || !reqDecision) return;
    await hrService.decideJoining(selectedReq.id, reqDecision.approve, reqDecision.note, true, choosing ? selfPick : undefined);
    notify(reqDecision.approve ? `Approved request for ${selectedReq.name} and initiated onboarding pipeline!` : `Rejected joining request for ${selectedReq.name}.`);
    closeDecision();
    load();
  }, 'Failed to submit decision.');

  const decisionModal = selectedReq && reqDecision && (
    <HmsModal title={`${reqDecision.approve ? 'Approve & Initiate Onboarding' : 'Reject Request'} · ${selectedReq.name}`}
      onClose={closeDecision} busy={busy}
      description={reqDecision.approve ? `Pre-creates user login as inactive, copies designation (${selectedReq.designation || 'Staff'}), and provisions standard onboarding checklist.` : 'State the reason for rejection.'}
      footer={<><HmsButton onClick={closeDecision} disabled={busy}>Cancel</HmsButton>
        <HmsButton variant={reqDecision.approve ? 'primary' : 'danger'} disabled={busy || (!reqDecision.approve && reqDecision.note.trim().length < 5) || (choosing && !selfPickReady(selfPick))} onClick={handleDecide}>
          {busy ? 'Submitting…' : reqDecision.approve ? 'Confirm & Start Onboarding' : 'Reject Request'}
        </HmsButton></>}>
      <div style={COL}>
        <HmsSection title="Candidate Details">
          <HmsRow label="Candidate Name" value={selectedReq.name} />
          <HmsRow label="Email / Username" value={selectedReq.email} />
          <HmsRow label="Target Role" value={selectedReq.roleLabel || 'Not chosen yet'} />
          <HmsRow label="Department" value={selectedReq.departmentName || 'Not chosen yet'} />
          <HmsRow label="Proposed Designation" value={selectedReq.designation || '—'} />
          <HmsRow label="Employee Code" value={selectedReq.employeeCode || '—'} />
          <HmsRow label="Qualification" value={selectedReq.qualification || '—'} last />
        </HmsSection>
        {choosing && <SelfJoinChoice choices={selectedReq.selfRoles} value={selfPick} onChange={setSelfPick} designation={selectedReq.designation} idPrefix="hr-jd" />}
        <HmsField label={reqDecision.approve ? 'Note (optional)' : 'Reason for rejection'} htmlFor="dec-n" required={!reqDecision.approve} hint={reqDecision.approve ? 'e.g. Headcount approved, offer letter BIL-2026-41' : 'At least 5 characters'}>
          <textarea id="dec-n" style={TEXTAREA} value={reqDecision.note} onChange={(e) => setReqDecision((x) => x ? ({ ...x, note: e.target.value }) : null)} />
        </HmsField>
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );

  // New look (H3): one table with the two lists as filter chips; choosing a row opens its panel, where the actions sit.
  if (v2) {
    const q = search.toLowerCase();
    const people = (pipeline || []).filter((w) => !q || `${w.fullName} ${w.workerCode} ${w.employeeCode || ''} ${w.designation || ''}`.toLowerCase().includes(q));
    const asks = (requests || []).filter((r) => !q || `${r.name} ${r.roleLabel} ${r.departmentName} ${r.designation || ''}`.toLowerCase().includes(q));
    const list: HmsListRow[] = tab === 'pipeline'
      ? people.map((w) => ({ key: w.id, title: w.fullName, sub: `${w.workerCode}${w.employeeCode ? ` · ${w.employeeCode}` : ''}`,
        metaLeft: w.department?.name || 'Department to confirm', metaRight: w.designation || w.role || 'New staff',
        badge: <HrTag tone={ONBOARD_TONE[w.onboardingStatus || 'PENDING']}>{w.onboardingLabel || 'IN PROGRESS'}</HrTag> }))
      : asks.map((r) => ({ key: r.id, title: r.name, sub: r.roleLabel, metaLeft: r.departmentName,
        metaRight: `${r.raisedBy} · ${when(r.raisedAt)}`, badge: <HrTag tone="amber">To review</HrTag> }));
    const activeKey = resolveActiveKey(list, picked);
    const worker = tab === 'pipeline' ? (pipeline || []).find((w) => w.id === activeKey) : undefined;
    const ask = tab === 'requests' ? (requests || []).find((r) => r.id === activeKey) : undefined;
    return (
      <>
        <HmsMasterDetail listId="hr-onboarding" title={tab === 'pipeline' ? 'Active onboarding' : 'New joiner requests'}
          total={tab === 'pipeline' ? (pipeline?.length || 0) : (requests?.length || 0)} rows={list} search={search} onSearch={setSearch}
          description={tab === 'pipeline' ? 'Documents, medical licence, induction and safety training are checked before the login is switched on.' : 'Department admins ask for staff; HR approves and starts onboarding.'}
          searchPlaceholder="Search name, code, role or department"
          pills={[
            { key: 'pipeline', label: 'Active onboarding', count: pipeline?.length || 0 },
            { key: 'requests', label: 'New joiner requests', count: requests?.length || 0, tone: requests?.length ? 'amber' : undefined },
          ]}
          activePill={tab} onPill={(k) => { setTab(k as 'pipeline' | 'requests'); setPicked(null); }} selectedKey={activeKey} onSelect={setPicked}
          layout="table" tableHeaders={tab === 'pipeline' ? { title: 'Worker', metaLeft: 'Department', metaRight: 'Designation', badge: 'Onboarding' } : { title: 'Candidate', metaLeft: 'Department', metaRight: 'Requested by', badge: 'Status' }}
          primaryLabel="open" detailLabel={tab === 'pipeline' ? 'Onboarding' : 'Joining request'}
          emptyText={(tab === 'pipeline' ? pipeline : requests) === null ? 'Loading…' : tab === 'pipeline' ? 'No one is in onboarding.' : 'No new joiner requests.'}
          renderDetail={() => {
            if (worker) return (
              <>
                <HmsDetailHeader icon={UserCheck} title={worker.fullName} badge={<HrTag tone={ONBOARD_TONE[worker.onboardingStatus || 'PENDING']}>{worker.onboardingLabel || 'IN PROGRESS'}</HrTag>}
                  subtitle={`${worker.workerCode}${worker.employeeCode ? ` · ${worker.employeeCode}` : ''}`} />
                <HmsDetailBody>
                  <HmsSection title="Worker">
                    <HmsRow label="Designation" value={worker.designation || worker.role || 'New staff'} />
                    <HmsRow label="Department" value={worker.department?.name || 'To confirm'} last />
                  </HmsSection>
                  <HmsNotice tone="blue">The checklist, documents and login switch-on are in the worker's record in the employee master.</HmsNotice>
                </HmsDetailBody>
                <HmsDetailFooter>
                  <HmsButton variant="primary" icon={ArrowRight} onClick={() => onNavigate('directory')}>Open employee master</HmsButton>
                </HmsDetailFooter>
              </>
            );
            if (ask) return (
              <>
                <HmsDetailHeader icon={ClipboardList} title={ask.name} badge={<HrTag tone="amber">To review</HrTag>} subtitle={`${ask.roleLabel} · ${ask.departmentName}`} />
                <HmsDetailBody>
                  <HmsSection title="Candidate">
                    <HmsRow label="E-mail / username" value={ask.email} />
                    <HmsRow label="Role" value={ask.roleLabel} />
                    <HmsRow label="Department" value={ask.departmentName} />
                    <HmsRow label="Designation" value={ask.designation || '—'} />
                    <HmsRow label="Employee code" value={ask.employeeCode || '—'} />
                    <HmsRow label="Qualification" value={ask.qualification || '—'} />
                    <HmsRow label="Requested" hint={`by ${ask.raisedBy}`} value={when(ask.raisedAt)} last />
                  </HmsSection>
                </HmsDetailBody>
                <HmsDetailFooter>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    {ask.canDecide ? <>
                      <HmsButton variant="primary" icon={Check} onClick={() => { setSelectedReq(ask); setReqDecision({ approve: true, note: '' }); }}>Approve & start onboarding</HmsButton>
                      <HmsButton variant="danger" icon={X} onClick={() => { setSelectedReq(ask); setReqDecision({ approve: false, note: '' }); }}>Reject</HmsButton>
                    </> : <span style={{ fontSize: '13px', color: T['text-secondary'] }}>{ask.status === 'PENDING' ? 'Waiting for HR or the Hospital Admin to decide (not the person who raised it).' : 'Already decided.'}</span>}
                  </div>
                </HmsDetailFooter>
              </>
            );
            return <HmsEmpty>{list.length ? 'Select a row.' : 'Nothing to show.'}</HmsEmpty>;
          }} />
        {decisionModal}
      </>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={{ display: 'flex', gap: '8px', borderBottom: '1px solid #e2e8f0', paddingBottom: '12px' }}>
        <HmsButton variant={tab === 'pipeline' ? 'primary' : undefined} icon={UserCheck} onClick={() => setTab('pipeline')}>
          Active Onboarding ({pipeline?.length || 0})
        </HmsButton>
        <HmsButton variant={tab === 'requests' ? 'primary' : undefined} icon={ClipboardList} onClick={() => setTab('requests')}>
          New Joiner Requests ({requests?.length || 0})
        </HmsButton>
      </div>

      {tab === 'pipeline' && (
        <div style={{ ...PANEL, padding: '18px 20px' }}>
          <div style={{ fontSize: '13px', color: '#64748b', marginBottom: '14px' }}>Verification of documents, medical licence, induction, and safety training before login activation.</div>
          <HmsSection title="Workers in Onboarding Pipeline">
            {pipeline === null ? <HmsEmpty>Loading candidates…</HmsEmpty> : pipeline.length === 0 ? (
              <HmsEmpty>No candidates currently undergoing onboarding.</HmsEmpty>
            ) : (
              pipeline.map((w, i) => (
                <HmsRow key={w.id} last={i === pipeline.length - 1}
                  label={<span><strong>{w.fullName}</strong> · {w.workerCode} {w.employeeCode ? `(${w.employeeCode})` : ''}</span>}
                  hint={`${w.designation || w.role || 'New staff'} · ${w.department?.name || 'Department to confirm'}`}
                  value={<div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <HrTag tone={ONBOARD_TONE[w.onboardingStatus || 'PENDING']}>{w.onboardingLabel || 'IN PROGRESS'}</HrTag>
                    <HmsButton size="sm" icon={ArrowRight} onClick={() => onNavigate('directory')}>Review in directory</HmsButton>
                  </div>}
                />
              ))
            )}
          </HmsSection>
        </div>
      )}

      {tab === 'requests' && (
        <div style={{ ...PANEL, padding: '18px 20px' }}>
          <div style={{ fontSize: '13px', color: '#64748b', marginBottom: '14px' }}>Department admins request staffing; HR approves and initiates the onboarding process.</div>
          <HmsSection title="Department Joining Requests">
            {requests === null ? <HmsEmpty>Loading requests…</HmsEmpty> : requests.length === 0 ? (
              <HmsEmpty>No pending new joiner requests.</HmsEmpty>
            ) : (
              requests.map((r, i) => (
                <HmsRow key={r.id} last={i === requests.length - 1}
                  label={<span><strong>{r.name}</strong> · {r.roleLabel}</span>}
                  hint={`Department: ${r.departmentName} · Requested by ${r.raisedBy} on ${when(r.raisedAt)}${r.designation ? ` · Designation: ${r.designation}` : ''}`}
                  value={<div style={{ display: 'flex', gap: '8px' }}>
                    <HmsButton size="sm" variant="primary" icon={Check} onClick={() => { setSelectedReq(r); setReqDecision({ approve: true, note: '' }); }}>Approve & Start Onboarding</HmsButton>
                    <HmsButton size="sm" variant="danger" icon={X} onClick={() => { setSelectedReq(r); setReqDecision({ approve: false, note: '' }); }}>Reject</HmsButton>
                  </div>}
                />
              ))
            )}
          </HmsSection>
        </div>
      )}

      {decisionModal}
    </div>
  );
};

/* ------------------------------------------------------------------ Authority & Handover View */

const GrantDialog: React.FC<{ auth: HrAuthority; onClose: () => void; onDone: (a: HrAuthority, m: string) => void }> = ({ auth, onClose, onDone }) => {
  const [q, setQ] = useState('');
  const [people, setPeople] = useState<StaffLogin[] | null>(null);
  const [userId, setUser] = useState('');
  const [caps, setCaps] = useState<string[]>(['hr.view_general']);
  const [reason, setReason] = useState('');
  const { busy, error, run } = useBusy();
  const v2 = useUiPrefs().theme === 'v2';
  return (
    <HmsModal title="Grant HR authority" onClose={onClose} busy={busy} width={640} description="Nobody grants authority to themselves. Identity, bank, payroll and grant-management rights are granted only by the HR Admin. The Hospital Admin never gets payroll or salary access."
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton>
        <HmsButton variant="primary" disabled={busy || !userId || !caps.length || reason.trim().length < 5}
          onClick={() => void run(async () => { onDone(await hrService.authorityAct({ action: 'grant', userId, capabilities: caps, reason }), 'Authority granted.'); onClose(); }, 'It could not be granted.')}>{busy ? 'Saving…' : 'Grant'}</HmsButton></>}>
      <div style={COL}>
        <div style={{ display: 'flex', gap: '8px' }}>
          <input aria-label="Search staff" style={INPUT} placeholder="Name or e-mail" value={q} onChange={(e) => setQ(e.target.value)} />
          <HmsButton onClick={() => void hrService.logins(q).then(setPeople).catch(() => setPeople([]))}>Search</HmsButton>
        </div>
        {people && people.slice(0, 8).map((u) => <HmsRow key={u.id} label={u.name} hint={`${u.email} · ${v2 ? hrTag('gray', u.role).label : u.role}`}
          value={<HmsButton size="sm" variant={userId === u.id ? 'primary' : undefined} onClick={() => setUser(u.id)}>{userId === u.id ? 'Chosen' : 'Choose'}</HmsButton>} />)}
        <HmsSection title="Capabilities">
          {auth.capabilities.map((c) => (
            <label key={c.key} style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '14px', padding: '4px 0' }}>
              <input type="checkbox" checked={caps.includes(c.key)} onChange={(e) => setCaps((x) => (e.target.checked ? [...x, c.key] : x.filter((y) => y !== c.key)))} />
              {c.label}{c.restricted && <HrTag tone="red">RESTRICTED</HrTag>}
            </label>
          ))}
        </HmsSection>
        <HmsField label="Reason" htmlFor="gr-r" required hint="At least 5 characters"><textarea id="gr-r" style={TEXTAREA} value={reason} onChange={(e) => setReason(e.target.value)} /></HmsField>
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};

const AuthorityView: React.FC<{ notify: Notify; refresh: () => void; filter?: string }> = ({ notify, refresh, filter }) => {
  const v2 = useUiPrefs().theme === 'v2';
  const [a, setA] = useState<HrAuthority | null>(null);
  const [failed, setFailed] = useState('');
  const [dialog, setDialog] = useState<'grant' | 'handover' | { end: string } | null>(null);
  const [text, setText] = useState('');
  const [hrAdmins, setHrAdmins] = useState<StaffLogin[]>([]);
  // new look: Grants / Who holds what chips, grant pills, the grant open in the side panel
  const [view, setView] = useState<'grants' | 'holders'>('grants');
  const [pill, setPill] = useState<string>(() => hrGrantPill(filter));
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const { busy, error, run } = useBusy();
  const load = useCallback(() => hrService.authority().then((x) => { setA(x); setFailed(''); }).catch((e) => setFailed(serverMessage(e, 'Could not load.'))), []);
  useEffect(() => { void load(); }, [load]);
  if (failed) return <HmsNotice tone="red">{failed}</HmsNotice>;
  if (!a) return <HmsEmpty>Loading…</HmsEmpty>;
  const active = a.grants.filter((g) => !g.endedAt);
  const interim = active.filter((g) => g.interim);
  const openHandover = () => { setDialog('handover'); void hrService.logins('').then((r) => setHrAdmins(r.filter((u) => u.role === 'HR_ADMIN'))); };
  const dialogs = (
    <>
      {dialog === 'grant' && <GrantDialog auth={a} onClose={() => setDialog(null)} onDone={(x, m) => { setA(x); notify(m); refresh(); }} />}
      {dialog && typeof dialog === 'object' && (
        <HmsModal title="End this grant" onClose={() => setDialog(null)} busy={busy}
          footer={<><HmsButton onClick={() => setDialog(null)} disabled={busy}>Back</HmsButton><HmsButton variant="danger" disabled={busy || text.trim().length < 5}
            onClick={() => void run(async () => { setA(await hrService.authorityAct({ action: 'end', grantId: dialog.end, reason: text })); setDialog(null); notify('Grant ended.'); refresh(); }, 'It could not be ended.')}>End grant</HmsButton></>}>
          <HmsField label="Reason" htmlFor="en-r" required><textarea id="en-r" style={TEXTAREA} value={text} onChange={(e) => setText(e.target.value)} /></HmsField>
          {error && <div role="alert" style={ERR}>{error}</div>}
        </HmsModal>
      )}
      {dialog === 'handover' && (
        <HmsModal title="Hand over to the HR Admin" onClose={() => setDialog(null)} busy={busy}
          description="Every interim grant ends at once, in one recorded step. Create the HR Admin's login first (Hospital Admin › Staff, role HR Admin)."
          footer={<HmsButton onClick={() => setDialog(null)} disabled={busy}>Close</HmsButton>}>
          {hrAdmins.length === 0 ? <HmsEmpty>No HR Admin login yet.</HmsEmpty> : hrAdmins.map((u) => <HmsRow key={u.id} label={u.name} hint={u.email}
            value={<HmsButton size="sm" variant="primary" icon={KeyRound} disabled={busy} onClick={() => void run(async () => {
              await hrService.authorityAct({ action: 'handover', userId: u.id }).catch((e) => { if ((e as { response?: { status?: number } })?.response?.status !== 403) throw e; });
              setDialog(null); notify(`Handed over to ${u.name}.`); void load(); refresh();
            }, 'The handover failed.')}>Hand over</HmsButton>} />)}
          {error && <div role="alert" style={ERR}>{error}</div>}
        </HmsModal>
      )}
    </>
  );
  if (v2) {
    type Grant = HrAuthority['grants'][number];
    type Cap = HrAuthority['capabilities'][number];
    const restricted = new Set(a.capabilities.filter((c) => c.restricted).map((c) => c.key));
    const q = search.trim().toLowerCase();
    const countOf = (k: string) => a.grants.filter((g) => hrGrantState(g).key === k).length;
    const shown = a.grants
      .filter((g) => pill === 'all' || (pill === 'active' ? !g.endedAt : hrGrantState(g).key === pill))
      .filter((g) => !q || `${g.user.name} ${g.label} ${g.reason} ${g.grantedBy}`.toLowerCase().includes(q));
    const stateTag = (g: Grant) => { const st = hrGrantState(g); return <HrTag tone={st.tone}>{st.label}</HrTag>; };
    const list: HmsListRow[] = shown.map((g) => ({
      key: g.id, title: g.user.name, sub: hrTag('gray', g.user.role).label,
      metaLeft: g.label,
      metaRight: g.endedAt ? `Ended ${when(g.endedAt)}` : `Since ${when(g.grantedAt)} · by ${g.grantedBy}`,
      badge: stateTag(g),
    }));
    const activeKey = resolveActiveKey(list, picked);
    const g = a.grants.find((x) => x.id === activeKey);
    const capCols: HmsColumn<Cap>[] = [
      { key: 'label', header: 'Authority', width: '42%', render: (c) => <span style={{ display: 'inline-flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}><span style={{ fontWeight: 600 }}>{c.label}</span>{c.restricted && <HrTag tone="red">Restricted</HrTag>}</span> },
      { key: 'n', header: 'People', align: 'right', mono: true, render: (c) => String(c.holders.length) },
      { key: 'who', header: 'Held by', render: (c) => (c.holders.length ? c.holders.map((h) => `${h.name} (${h.via})`).join(' · ') : <span style={{ color: T['text-secondary'] }}>Nobody</span>) },
    ];
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', minWidth: 0 }}>
        {interim.length > 0 && <HmsNotice tone="amber" action={a.canManage ? <HmsButton size="sm" onClick={openHandover}>Hand over</HmsButton> : undefined}>
          Interim HR admin: {[...new Set(interim.map((x) => x.user.name))].join(', ')} since {when(interim[interim.length - 1].grantedAt)}. Hand over when an HR admin joins.</HmsNotice>}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
          <HmsCountChips label="HR authority lists" value={view} onChange={(k) => { setView(k as 'grants' | 'holders'); setPicked(null); }} items={[
            { key: 'grants', label: 'Grants', count: active.length, state: interim.length ? 'waiting' : undefined },
            { key: 'holders', label: 'Who holds what', count: a.capabilities.length },
          ]} />
          {a.canManage && <HmsButton icon={Plus} onClick={() => setDialog('grant')}>Grant authority</HmsButton>}
        </div>
        {view === 'holders' ? (
          <HmsTable<Cap> caption={`Who holds what (${a.capabilities.length})`} showCaption columns={capCols} rows={a.capabilities} rowKey={(c) => c.key} empty="No HR authority defined." />
        ) : (
          <HmsMasterDetail listId="hr-grants" title="Grants" total={a.grants.length} rows={list}
            description="HR authority given to a person on top of their role, and interim HR admins."
            search={search} onSearch={setSearch} searchPlaceholder="Search person, authority, reason or who granted it"
            pills={[
              { key: 'active', label: 'Active', count: active.length },
              ...(countOf('interim') || pill === 'interim' ? [{ key: 'interim', label: 'Interim', count: countOf('interim'), tone: countOf('interim') ? 'amber' as const : undefined }] : []),
              ...(countOf('ended') || pill === 'ended' ? [{ key: 'ended', label: 'Ended', count: countOf('ended') }] : []),
              { key: 'all', label: 'All', count: a.grants.length },
            ]}
            activePill={pill} onPill={(k) => { setPill(k); setPicked(null); }} selectedKey={activeKey} onSelect={setPicked}
            layout="table" tableHeaders={{ title: 'Person', metaLeft: 'Authority', metaRight: 'Granted', badge: 'State' }}
            primaryLabel="open" detailLabel="Grant"
            emptyText={q ? 'No grants match this search.' : pill === 'active' ? 'No grants in force. People hold HR authority through their role (see Who holds what).' : 'No grants yet.'}
            renderDetail={() => {
              if (!g) return <HmsEmpty>{list.length ? 'Select a grant.' : 'Nothing to show.'}</HmsEmpty>;
              return (
                <>
                  <HmsDetailHeader icon={ShieldCheck} title={g.user.name} badge={stateTag(g)} subtitle={`${hrTag('gray', g.user.role).label} · ${g.label}`} />
                  <HmsDetailBody>
                    {restricted.has(g.capability) && <HmsNotice tone="red">Restricted authority: identity, bank or salary details.</HmsNotice>}
                    {g.interim && !g.endedAt && <HmsNotice tone="amber">Interim HR admin. Hand over when an HR admin joins: every interim grant then ends at once.</HmsNotice>}
                    <HmsSection title="Grant">
                      <HmsRow label="Authority" value={g.label} />
                      <HmsRow label="Granted by" hint={when(g.grantedAt)} value={g.grantedBy} />
                      <HmsRow label="Reason" hint={g.reason || '—'} value="" last={!g.endedAt} />
                      {g.endedAt && <HmsRow label="Ended by" hint={when(g.endedAt)} value={g.endedBy || '—'} />}
                      {g.endedAt && <HmsRow label="Why it ended" hint={g.endReason || '—'} value="" last />}
                    </HmsSection>
                  </HmsDetailBody>
                  {a.canManage && !g.endedAt && (
                    <HmsDetailFooter>
                      <HmsButton variant="danger" onClick={() => { setText(''); setDialog({ end: g.id }); }}>End grant</HmsButton>
                    </HmsDetailFooter>
                  )}
                </>
              );
            }}
          />
        )}
        {dialogs}
      </div>
    );
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {interim.length > 0 && <HmsNotice tone="amber" action={a.canManage ? <HmsButton size="sm" onClick={openHandover}>Hand over</HmsButton> : undefined}>
        Interim HR Admin: {[...new Set(interim.map((g) => g.user.name))].join(', ')} since {when(interim[interim.length - 1].grantedAt)}. Hand over when an HR Admin joins.</HmsNotice>}
      <div style={{ ...PANEL, padding: '18px 20px' }}>
        <HmsSection title="Who holds what" right={a.canManage ? <HmsButton size="sm" variant="primary" icon={Plus} onClick={() => setDialog('grant')}>Grant</HmsButton> : undefined}>
          {a.capabilities.map((c, i) => <HmsRow key={c.key} last={i === a.capabilities.length - 1} label={<span style={{ display: 'inline-flex', gap: '6px', alignItems: 'center' }}>{c.label}{c.restricted && <HrTag tone="red">RESTRICTED</HrTag>}</span>}
            hint={c.holders.map((h) => `${h.name} (${h.via})`).join(' · ') || 'Nobody'} />)}
        </HmsSection>
      </div>
      <div style={{ ...PANEL, padding: '18px 20px' }}>
        <HmsSection title="Grants">
          {a.grants.length === 0 ? <HmsEmpty>No grants yet.</HmsEmpty> : a.grants.map((g, i) => <HmsRow key={g.id} last={i === a.grants.length - 1}
            label={`${g.user.name} · ${g.label}`} hint={`${g.reason} · by ${g.grantedBy}, ${when(g.grantedAt)}${g.endedAt ? ` · ended ${when(g.endedAt)} by ${g.endedBy}: ${g.endReason}` : ''}`}
            value={g.endedAt ? <HmsBadge tone="gray">ENDED</HmsBadge> : <div style={{ display: 'flex', gap: '6px' }}>{g.interim && <HmsBadge tone="amber">INTERIM</HmsBadge>}
              {a.canManage && <HmsButton size="sm" onClick={() => { setText(''); setDialog({ end: g.id }); }}>End</HmsButton>}</div>} />)}
        </HmsSection>
      </div>
      {dialogs}
    </div>
  );
};

/* ------------------------------------------------------------------ Workspace Shell */

const TAB_HEADER_META: Record<string, { title: string; description: string; crumb: string }> = {
  overview: {
    title: 'Workforce Overview & Key Indicators',
    description: 'Real-time staff metrics, draft record verifications, active onboarding pipelines, and department health indicators.',
    crumb: 'Overview',
  },
  directory: {
    title: 'Authoritative Employee Master Directory',
    description: 'Complete employee census, worker profiles, contract details, emergency contacts, and secure document vault.',
    crumb: 'Employee Master',
  },
  recruitment: {
    title: 'Recruitment & Applicant Tracking System',
    description: 'Department job requisitions, candidate screening stages, interview scheduling, and offer letter generation.',
    crumb: 'Recruitment & ATS',
  },
  onboarding: {
    title: 'Employee Onboarding & Verification Pipeline',
    description: 'Joining checklists, mandatory document collection gates, department approvals, and employee profile activations.',
    crumb: 'Onboarding Pipeline',
  },
  leave: {
    title: 'Leave & Public Holidays Management',
    description: 'Statutory leave policies, employee leave applications, supervisor approvals, balance ledgers, and holiday calendars.',
    crumb: 'Leave & Holidays',
  },
  attendance: {
    title: 'Attendance & Biometric Shift Tracking',
    description: 'Daily shift punches, biometric capture logs, shift roster schedules, late marks, and attendance regularization.',
    crumb: 'Attendance & Tracking',
  },
  credentials: {
    title: 'Staff Credentials & Statutory Compliance',
    description: 'Medical council registrations, nursing licenses, BLS/ACLS certificates, expiry alerts, and compliance matrix.',
    crumb: 'Credentials & Compliance',
  },
  postings: {
    title: 'Posting Requests',
    description: 'Ask the Hospital Admin for a new posting, a change of job or the end of a posting: who works in which department, and as what.',
    crumb: 'Posting requests',
  },
  exits: {
    title: 'Employee Separations & Exit Clearances',
    description: 'Resignation requests, multi-department NOC clearance checklists, asset recoveries, and full & final settlement.',
    crumb: 'Exit & Clearances',
  },
  payroll: {
    title: 'Payroll & Accounts Integration',
    description: 'Salary structures, monthly pay runs, attendance loss-of-pay pro-rata deductions, and General Ledger posting.',
    crumb: 'Payroll & Accounts',
  },
  appraisals: {
    title: 'Appraisals, Mandatory Training & Analytics',
    description: 'Annual performance appraisal cycles, mandatory training certifications, and hospital-wide workforce analytics.',
    crumb: 'Appraisals & Analytics',
  },
  authority: {
    title: 'HR Authority, Delegations & Interim Handover',
    description: 'Statutory HR authority delegation register, emergency administrative rights, and interim administrator handovers.',
    crumb: 'HR Authority',
  },
};

export const HrWorkspace: React.FC = () => {
  const { role } = useAuth();
  const [params, setParams] = useSearchParams();
  const [ov, setOv] = useState<HrOverview | null>(null);
  const [failed, setFailed] = useState('');
  const { toast, show, clear } = useHmsToast();
  // New look (section 24, H2): the waiting work behind "Today's HR work", the rail counts and the attention chip, read
  // from the list calls the sections already make, only for what this person may open and act on. Old look: unused.
  const v2 = useUiPrefs().theme === 'v2';
  const [work, setWork] = useState<(HrWorkCounts & { credentialsExpiring: number }) | null>(null);
  const [lastSync, setLastSync] = useState<Date | null>(null);
  const [newWorker, setNewWorker] = useState(false);
  const [dirKey, setDirKey] = useState(0);   // a worker added from the header shows in the list straight away
  const loadWork = useCallback(async (o: HrOverview) => {
    const open = (k: string) => o.mySections.includes(k);
    const has = (k: string) => o.myCapabilities.includes(k);
    const num = (p: Promise<number>) => p.catch(() => 0);
    const [matrix, leave, corrections, requisitions, payroll, postings, exits] = await Promise.all([
      open('credentials') ? hrService.complianceMatrix().catch(() => null) : Promise.resolve(null),
      open('leave') && has('hr.manage_leave') ? num(hrService.escalatedLeaves().then((r) => r.length)) : 0,
      open('attendance') && has('hr.manage_attendance') ? num(hrService.attendanceCorrections().then((r) => r.filter((x) => x.status === 'PENDING').length)) : 0,
      open('recruitment') && has('hr.approve_headcount') ? num(hrService.recruitmentOverview().then((r) => r.kpis.pendingSanction)) : 0,
      open('payroll') && has('hr.approve_payroll') ? num(hrService.payrollOverview().then((r) => r.kpis.reviewedRuns)) : 0,
      open('postings') ? num(accessRequestService.list().then((d) => d.requests.filter((x) => x.status === 'PENDING').length)) : 0,
      open('exits') && has('hr.manage_exits') ? num(hrService.exitOverview().then((r) => r.kpis.clearancePending)) : 0,
    ]);
    const sum = (f: (c: { expiredCount: number; expiringCount: number }) => number) => (matrix?.rows || []).reduce((n, r) => n + f(r.compliance), 0);
    setWork({
      drafts: o.byStatus.DRAFT || 0, joining: o.pendingJoiningRequests || 0, leaveEscalations: leave, corrections,
      credentialsToVerify: matrix?.kpis.pendingVerifications || 0, credentialsExpired: sum((c) => c.expiredCount), credentialsExpiring: sum((c) => c.expiringCount),
      payrollToApprove: payroll, requisitionsToSanction: requisitions, postingsWaiting: postings, exitsInClearance: exits,
    });
    setLastSync(new Date());
  }, []);
  const load = useCallback(() => hrService.overview().then((x) => { setOv(x); setFailed(''); if (v2) void loadWork(x); }).catch((e) => setFailed(serverMessage(e, 'HR could not be loaded.'))), [v2, loadWork]);
  useEffect(() => { void load(); }, [load]);
  // The menu is the server's list of sections this person may open (hr/access.py sections()), built from their HR
  // capabilities and department scope, never from the job title. Each endpoint still checks permissions itself.
  const sections = ov?.mySections || ['overview'];
  const can = (key: string) => sections.includes(key);
  const defaultTab = 'overview';
  const rawTab = params.get('tab') || defaultTab;
  const active = can(rawTab) ? rawTab : defaultTab;
  const goTo = (t: string, filter?: string) => setParams(t === defaultTab && !filter ? {} : { tab: t, ...(filter ? { f: filter } : {}) });

  const onboardingCount = (ov?.byOnboarding?.IN_PROGRESS || 0) + (ov?.pendingJoiningRequests || 0);
  const ITEMS: Record<string, HmsNavGroup['items'][number]> = {
    overview: { key: 'overview', label: 'Overview', icon: LayoutDashboard },
    directory: { key: 'directory', label: 'Employee Master', icon: Users, count: ov?.total, alert: !!ov?.byStatus.DRAFT },
    recruitment: { key: 'recruitment', label: 'Recruitment & ATS', icon: Briefcase },
    onboarding: { key: 'onboarding', label: 'Onboarding & Joining', icon: UserCheck, count: onboardingCount, alert: !!ov?.pendingJoiningRequests },
    postings: { key: 'postings', label: 'Posting requests', icon: ShieldCheck },
    leave: { key: 'leave', label: 'Leave & Holidays', icon: Calendar },
    attendance: { key: 'attendance', label: 'Attendance', icon: Clock },
    credentials: { key: 'credentials', label: 'Credentials & Compliance', icon: Award },
    exits: { key: 'exits', label: 'Exit & Clearances', icon: LogOut },
    payroll: { key: 'payroll', label: 'Payroll & Accounts', icon: Calendar },
    appraisals: { key: 'appraisals', label: 'Appraisals & Training', icon: Sparkles },
    authority: { key: 'authority', label: 'HR Authority & Handover', icon: ShieldCheck },
  };
  const GROUPS: [string, string[]][] = [
    ['Overview', ['overview']],
    ['Workforce', ['directory', 'recruitment', 'onboarding', 'postings', 'exits']],
    ['Time & leave', ['attendance', 'leave']],
    ['Compliance & growth', ['credentials', 'appraisals']],
    ['Pay', ['payroll']],
    ['Governance', ['authority']],
  ];
  const navGroups: HmsNavGroup[] = GROUPS
    .map(([label, keys]) => ({ label, items: keys.filter(can).map((k) => ITEMS[k]) }))
    .filter((g) => g.items.length > 0);

  // Identity text only (who is signed in); it never decides what can be opened.
  const IDENTITY: Partial<Record<RoleType, { badge: string; name: string; label: string }>> = {
    [RoleType.HR_ADMIN]: { badge: 'HR ADMIN', name: 'HR Admin', label: 'HR Admin' },
    [RoleType.HR_EXECUTIVE]: { badge: 'HR EXEC', name: 'HR Executive', label: 'HR Executive' },
    [RoleType.PAYROLL_OFFICER]: { badge: 'PAYROLL', name: 'Payroll Officer', label: 'Payroll Officer' },
    [RoleType.DEPARTMENT_ADMIN]: { badge: 'DEPT ADMIN', name: 'Department Admin (own department)', label: 'Department Admin' },
    [RoleType.FINANCE_CONTROLLER]: { badge: 'FINANCE', name: 'Finance Controller (payroll approval)', label: 'Finance Controller' },
    [RoleType.CFO]: { badge: 'FINANCE', name: 'CFO (payroll approval)', label: 'CFO' },
    [RoleType.HOSPITAL_ADMIN]: { badge: 'OVERSIGHT', name: 'Hospital Admin (HR summaries)', label: 'Hospital Admin' },
  };
  const who = IDENTITY[role] || { badge: 'HR', name: 'HR access', label: 'HR' };
  const profile = {
    department: {
      name: 'Human Resources',
      scope: 'Workforce · Leave · Attendance · Compliance · Pay',
      roleBadge: who.badge,
      roleName: who.name,
      responsibility: `${sections.length} section${sections.length === 1 ? '' : 's'} open to you`,
    },
    roleLabel: who.label,
    crumb: 'Human Resources',
    navGroups,
  };

  const currentTabMeta = TAB_HEADER_META[active] || TAB_HEADER_META.overview;
  const pageTitle = active === 'overview' ? profile.department.name : currentTabMeta.title;
  const pageDescription = active === 'overview' ? profile.department.responsibility : currentTabMeta.description;
  const crumbText = active === 'overview' ? profile.crumb : `${profile.crumb} · ${currentTabMeta.crumb}`;

  const kpis = ov ? (
    <HmsKpiRow items={[
      { key: 'total', label: 'Workers', value: ov.total, unit: 'records', caption: `${ov.noLogin} without login`, onOpen: () => goTo('directory'), title: 'Open workers' },
      { key: 'draft', label: 'Drafts to confirm', value: ov.byStatus.DRAFT || 0, unit: 'records', alert: !!ov.byStatus.DRAFT,
        badge: ov.byStatus.DRAFT ? { text: v2 ? 'To confirm' : 'TO CONFIRM', tone: 'amber' } : { text: v2 ? 'Done' : 'DONE', tone: 'green' }, caption: 'Draft records awaiting confirmation', onOpen: () => goTo('directory'), title: 'Open drafts' },
      { key: 'onboard', label: v2 ? 'In onboarding' : 'In Onboarding', value: (ov.byOnboarding?.IN_PROGRESS || 0), unit: 'candidates',
        badge: (ov.byOnboarding?.IN_PROGRESS || 0) ? { text: v2 ? 'Active' : 'ACTIVE', tone: 'blue' } : undefined,
        caption: `${ov.pendingJoiningRequests || 0} joining requests waiting`, onOpen: () => goTo('onboarding'), title: 'Open onboarding pipeline' },
      { key: 'missing', label: 'Unlinked logins', value: ov.loginsWithoutWorker, unit: 'logins',
        badge: ov.loginsWithoutWorker ? { text: v2 ? 'To link' : 'BACKFILL', tone: 'amber' } : { text: v2 ? 'None' : 'NONE', tone: 'green' }, caption: v2 ? 'Logins with no worker record yet' : 'Run hr_backfill (dry run first)', onOpen: () => goTo('overview'), title: 'Overview' },
    ]} />
  ) : null;
  const content = (
    <>
      {active === 'directory' && <DirectoryView key={`${params.get('f') || ''}-${dirKey}`} notify={show} refresh={() => void load()} filter={params.get('f') || undefined}
        canAdd={!!ov?.myCapabilities.includes('hr.edit_general') && hrMainAction(role, sections, ov?.myCapabilities || [])?.key !== 'addWorker'} />}
      {active === 'recruitment' && <RecruitmentWorkspaceView key={params.get('f') || ''} notify={show} filter={params.get('f') || undefined} caps={ov?.myCapabilities} myDepartments={ov?.myDepartments} />}
      {active === 'onboarding' && <OnboardingWorkspaceView key={params.get('f') || ''} notify={show} onNavigate={goTo} filter={params.get('f') || undefined} />}
      {active === 'leave' && <LeaveHolidaysView notify={show} canDecide={!!ov?.myCapabilities.includes('hr.manage_leave')} />}
      {active === 'attendance' && <AttendanceTrackingView key={params.get('f') || ''} notify={show} filter={params.get('f') || undefined} caps={ov?.myCapabilities} myDepartments={ov?.myDepartments} />}
      {active === 'credentials' && <CredentialComplianceView key={params.get('f') || ''} notify={show} filter={params.get('f') || undefined} caps={ov?.myCapabilities} myDepartments={ov?.myDepartments} />}
      {active === 'exits' && <ExitClearanceView notify={show} caps={ov?.myCapabilities} />}
      {active === 'postings' && <PostingRequestsView key={params.get('f') || ''} notify={show} filter={params.get('f') || undefined} />}
      {active === 'payroll' && <PayrollManagementView key={params.get('f') || ''} notify={show} filter={params.get('f') || undefined} caps={ov?.myCapabilities}
        runInHeader={hrMainAction(role, sections, ov?.myCapabilities || [])?.key === 'runPayroll'} onRunDone={() => goTo('payroll')} />}
      {active === 'appraisals' && <AppraisalTrainingAnalyticsView key={params.get('f') || ''} notify={show} filter={params.get('f') || undefined} caps={ov?.myCapabilities} myDepartments={ov?.myDepartments} />}
      {active === 'authority' && <AuthorityView key={params.get('f') || ''} notify={show} refresh={() => void load()} filter={params.get('f') || undefined} />}
    </>
  );

  if (v2) {
    const caps = ov?.myCapabilities || [];
    const rows = ov && work ? hrWorkRows(work, sections, caps) : null;
    const attention = ov && work ? hrAttention({
      credentialsExpired: work.credentialsExpired, credentialsExpiring: work.credentialsExpiring,
      loginsWithoutWorker: ov.loginsWithoutWorker, noDepartment: ov.noDepartment, interim: ov.interim,
    }, sections) : [];
    const mainAction = hrMainAction(role, sections, caps);
    const onMainAction = () => {
      if (!mainAction) return;
      if (mainAction.key === 'addWorker') setNewWorker(true);
      else goTo(mainAction.tab, mainAction.filter);
    };
    const refresh = () => void load().then(() => show('Refreshed'));
    const syncChip = (
      <button type="button" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', height: '40px', padding: '0 12px', border: `1px solid ${HMS.border}`,
        borderRadius: '10px', fontSize: '13px', color: failed ? T['st-danger-text'] : HMS.label, background: T.surface, whiteSpace: 'nowrap', cursor: 'pointer' }}
        onClick={refresh} title="Refresh data (Alt+R)" aria-keyshortcuts="Alt+R">
        <RefreshCw size={16} />
        {failed ? 'Not loaded' : lastSync ? `Synced ${lastSync.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Syncing…'}
      </button>
    );
    return (
      <HrShellV2
        activeTab={active}
        mySections={sections}
        todo={rows ? hrTodoFromRows(rows) : {}}
        attention={attention}
        goTo={goTo}
        mainAction={mainAction}
        onMainAction={onMainAction}
        syncChip={syncChip}
        department={profile.department}
        roleLabel={profile.roleLabel}
        altShortcuts={{ KeyR: refresh }}
        kpis={kpis}
      >
        <HmsToast toast={toast} onClose={clear} />
        {active === 'overview' && (failed ? <HmsNotice tone="red">{failed}</HmsNotice> : <HrTodayV2 rows={rows} onOpen={goTo} />)}
        {active === 'overview' && (role === RoleType.HR_ADMIN || role === RoleType.SUPER_ADMIN) && <FinanceLoginsPanel />}
        {active === 'overview' && !failed && <OverviewView ov={ov} failed={failed} onNavigate={goTo} notify={show} />}
        {content}
        {newWorker && <GeneralDialog onClose={() => setNewWorker(false)} onDone={(_w, m) => { show(m); void load(); setDirKey((k) => k + 1); goTo('directory'); }} />}
      </HrShellV2>
    );
  }

  return (
    <HmsShell
      navLabel="HR navigation"
      navGroups={profile.navGroups}
      activeKey={active}
      onNavigate={goTo}
      department={profile.department}
      roleLabel={profile.roleLabel}
      crumb={crumbText}
      crumbChip={<span style={{ marginLeft: '8px' }}><HmsBadge tone={failed ? 'red' : ov ? 'green' : 'gray'} dot>{failed ? 'Not loaded' : ov ? 'Live' : 'Loading'}</HmsBadge></span>}
      altShortcuts={{ KeyR: () => void load().then(() => show('Refreshed')) }}
      shortcutHelp={[['Alt+R', 'Refresh']]}
    >
      <HmsToast toast={toast} onClose={clear} />
      <HmsPageHeader
        title={pageTitle}
        description={pageDescription}
        actions={[{ label: 'Refresh', icon: RefreshCw, onClick: () => void load().then(() => show('Refreshed')), shortcutKey: 'R' }]}
      />
      {ov && ov.interim.length > 0 && <HmsNotice tone="amber">Interim HR Admin: {ov.interim.join(', ')} (until an HR Admin joins).</HmsNotice>}
      {active === 'overview' && kpis}
      {active === 'overview' && <OverviewView ov={ov} failed={failed} onNavigate={goTo} notify={show} />}
      {content}
    </HmsShell>
  );
};

export default HrWorkspace;
